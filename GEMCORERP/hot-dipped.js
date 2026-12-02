// ============================================================
// GEMCOR ERP — Hot Dipped Monitoring (v1.0)
//
// WHAT IT TRACKS: items sent to a hot dip galvanizing supplier and when they come back.
//   PT No. = Production Transfer  (items received from production)
//   AR No. = Acknowledgement Receipt (items released from the plant to the supplier)
//   TR No. = Transmittal (items returned by the supplier)
//
// SOURCE: the AR. Every AR (erp_ar_forms / erp_ar_lines) whose Purpose is HOT DIPPED appears here automatically:
//   supplier = AR "TO", qty = AR line qty, date delivered = AR date, SOF / client = AR header.
// ADDED BY THIS MODULE (hot-dipped-monitoring.sql): erp_hotdip_returns (every TR), erp_hotdip_pt (PT per AR), erp_hotdip_sof (customer status).
// MONITORING ONLY — never changes stock, cost, the ledger, or the AR itself.
// ============================================================

var HD_RE = /hot[\s\-_.]*dip|\bhdg\b/i;          // Purpose text that means "hot dipped" (HOT DIPPED, HOT-DIP, HOTDIP, HDG ...)
var HD_WARN_DAYS = 14, HD_LATE_DAYS = 21;         // days at the supplier before a pending line turns amber / red (adjust here)
var HD_STATUS = {
  PENDING:   { t: 'Pending Return', c: '#d97706' },
  PARTIAL:   { t: 'Partial Return', c: '#2563eb' },
  COMPLETED: { t: 'Completed',      c: '#059669' }
};
var HD = {
  forms: [], rets: [], pts: {}, sofMeta: {}, lines: [], retsByKey: {}, orphans: 0,
  view: 'sof', status: 'open', supplier: '', q: '', page: 1, open: {}, canEdit: false, role: '', setup: false, loadId: 0,
  ret: null, ptAr: null, voidId: null, curSofs: [], curLines: []
};

// ═══════════════ HELPERS ═══════════════
function hdId(id) { return document.getElementById(id); }
function hdEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function hdNorm(s) { return String(s == null ? '' : s).trim().replace(/\s+/g, ' '); }
function hdUser() { return localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || 'WAREHOUSE'; }
function hdIsAdmin() { try { return localStorage.getItem('ivm_isAdmin') === 'true'; } catch (e) { return false; } }
function hdNum(n) { return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 3 }); }
function hdToast(msg) {
  var el = hdId('erpToast'); if (!el) return alert(msg);
  hdId('erpToastBody').textContent = msg;
  try { bootstrap.Toast.getOrCreateInstance(el, { delay: 4000 }).show(); } catch (e) { alert(msg); }
}
function hdModal(id, show) { var m = bootstrap.Modal.getOrCreateInstance(hdId(id)); if (show === false) m.hide(); else m.show(); }
function hdErr(e) { var m = String(e && e.message || e); var x = /"message":"([^"]+)"/.exec(m); return x ? x[1] : m; }
function hdDate(iso) {            // 'YYYY-MM-DD' -> local Date (no timezone shift)
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
function hdFmt(iso) {
  var d = hdDate(iso); if (!d) return '';
  return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
}
function hdToday() { var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function hdTodayIso() { var d = hdToday(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function hdDays(a, b) { return Math.round((b - a) / 86400000); }
function hdSortLines(a) { return (a || []).slice().sort(function (x, y) { return (Number(x.line_no) || 0) - (Number(y.line_no) || 0) || (Number(x.id) || 0) - (Number(y.id) || 0); }); }

document.addEventListener('DOMContentLoaded', function () {
  HD.role = (localStorage.getItem('ivm_userRole') || '').toLowerCase();
  // same rule as the AR page: warehouse (or an admin who is not management / dev) can record; everyone else is view-only
  HD.canEdit = HD.role === 'warehouse' || (hdIsAdmin() && HD.role !== 'management' && HD.role !== 'dev');
  hdHealth(); hdLoad();
});
async function hdHealth() {
  var badge = hdId('erpHealthBadge'); if (!badge) return;
  var text = hdId('erpHealthText'), dot = badge.querySelector('.dot');
  try { var r = await erpHealthCheck(); if (r.success) { dot.className = 'dot dot-ok'; text.textContent = 'Connected (' + r.latency + 'ms)'; } else { dot.className = 'dot dot-error'; text.textContent = 'Offline'; } }
  catch (e) { dot.className = 'dot dot-error'; text.textContent = 'Error'; }
}

// ═══════════════ LOAD ═══════════════
async function hdLoad() {
  var my = ++HD.loadId;
  try {
    var forms = await erpFetchAll('erp_ar_forms',
      'select=*,erp_ar_lines(*)&is_deleted=eq.false&or=(purpose.ilike.*hot*dip*,purpose.ilike.*hdg*)&order=id.desc');
    var setup = false, rets = [], pts = [], sofs = [];
    try { rets = await erpFetchAll('erp_hotdip_returns', 'select=*&order=id.asc'); } catch (e) { setup = true; console.warn('[HD] returns', e); }
    try { pts = await erpFetchAll('erp_hotdip_pt', 'select=*&order=ar_no.asc'); } catch (e) { setup = true; console.warn('[HD] pt', e); }
    try { sofs = await erpFetchAll('erp_hotdip_sof', 'select=*&order=sof_no.asc'); } catch (e) { setup = true; console.warn('[HD] sof', e); }
    if (my !== HD.loadId) return;
    HD.forms = forms || []; HD.rets = rets || []; HD.setup = setup;
    HD.pts = {}; (pts || []).forEach(function (p) { HD.pts[p.ar_no] = p; });
    HD.sofMeta = {}; (sofs || []).forEach(function (s) { HD.sofMeta[s.sof_no] = s; });
    hdBuild(); hdRender();
  } catch (e) {
    console.error('[HD]', e);
    var s = hdId('hdSummary'); s.style.display = ''; s.className = 'hd-summary warn';
    s.innerHTML = '<i class="bi bi-exclamation-triangle-fill"></i><div><b>Could not load.</b> ' + hdEsc(hdErr(e)) + '</div>';
    hdId('hdSofBody').innerHTML = '<tr><td colspan="12" class="erp-empty text-danger">Could not load Hot Dipped data.</td></tr>';
  }
}

// ═══════════════ BUILD (one row per AR line) ═══════════════
function hdBuild() {
  var today = hdToday(), byKey = {}, lines = [], used = {};
  HD.rets.forEach(function (r) { if (r.status === 'VOID') return; var k = r.ar_no + '#' + r.line_no; (byKey[k] = byKey[k] || []).push(r); });
  HD.forms.forEach(function (f) {
    if (f.status === 'VOID' || f.is_deleted || !HD_RE.test(f.purpose || '')) return;
    var arDate = f.ar_date || (f.created_at ? String(f.created_at).slice(0, 10) : '');
    var sorted = hdSortLines(f.erp_ar_lines);
    sorted.forEach(function (l, idx) {
      if (!hdNorm(l.description)) return;
      var key = f.ar_no + '#' + (idx + 1), rets = byKey[key] || [], qty = Number(l.qty) || 0, ret = 0, last = '';
      used[key] = true;
      rets.forEach(function (r) { ret += Number(r.qty) || 0; if (String(r.date_received) > last) last = String(r.date_received).slice(0, 10); });
      var status = (qty > 0 && ret >= qty) ? 'COMPLETED' : (ret > 0 ? 'PARTIAL' : 'PENDING');
      var pending = Math.max(qty - ret, 0), d0 = hdDate(arDate), daysOut = null, tat = null;
      if (d0) { if (pending > 0) daysOut = Math.max(hdDays(d0, today), 0); else if (last) tat = Math.max(hdDays(d0, hdDate(last)), 0); }
      lines.push({
        key: key, ar_no: f.ar_no, line_no: idx + 1, ar_date: arDate, sof: hdNorm(f.sof_no), client: hdNorm(f.client_name),
        supplier: hdNorm(f.to_name).toUpperCase() || 'NO SUPPLIER', purpose: hdNorm(f.purpose),
        desc: hdNorm(l.description), item_no: hdNorm(l.item_no), unit: hdNorm(l.unit),
        qty: qty, returned: ret, pending: pending, over: ret > qty, status: status, rets: rets, last: last, daysOut: daysOut, tat: tat,
        pt: HD.pts[f.ar_no] || null
      });
    });
  });
  HD.lines = lines;
  HD.orphans = HD.rets.filter(function (r) { return r.status !== 'VOID' && !used[r.ar_no + '#' + r.line_no]; }).length;
}

function hdGroup(lines) {
  var map = {}, order = [];
  lines.forEach(function (l) {
    var g = map[l.sof];
    if (!g) { g = map[l.sof] = { sof: l.sof, clients: {}, suppliers: {}, ars: {}, lines: [], sent: 0, returned: 0, pending: 0, oldest: null, last: '', over: false }; order.push(g); }
    g.lines.push(l); g.sent += l.qty; g.returned += l.returned; g.pending += l.pending; g.ars[l.ar_no] = 1; g.suppliers[l.supplier] = 1;
    if (l.client) g.clients[l.client] = (g.clients[l.client] || 0) + 1;
    if (l.pending > 0 && l.daysOut != null && (g.oldest == null || l.daysOut > g.oldest)) g.oldest = l.daysOut;
    if (l.last > g.last) g.last = l.last;
    if (l.over) g.over = true;
  });
  order.forEach(function (g) {
    var best = '', n = 0; Object.keys(g.clients).forEach(function (c) { if (g.clients[c] > n) { n = g.clients[c]; best = c; } });
    g.client = best;
    g.status = (g.sent > 0 && g.pending <= 0) ? 'COMPLETED' : (g.returned > 0 ? 'PARTIAL' : 'PENDING');
    g.pct = g.sent > 0 ? Math.min(100, Math.round(g.returned / g.sent * 100)) : 0;
    g.meta = HD.sofMeta[g.sof] || null;
  });
  return order;
}

// ═══════════════ FILTERS ═══════════════
function hdLineHay(l) {
  return [l.sof, l.client, l.ar_no, l.supplier, l.desc, l.item_no, l.pt ? l.pt.pt_no : '', l.rets.map(function (r) { return r.tr_no; }).join(' ')].join(' ').toLowerCase();
}
function hdMatchStatus(st) { return HD.status === 'all' || (HD.status === 'open' ? st !== 'COMPLETED' : st === HD.status); }
function hdSofSort(a, b) {
  var ao = a.status === 'COMPLETED' ? 1 : 0, bo = b.status === 'COMPLETED' ? 1 : 0;
  if (ao !== bo) return ao - bo;
  if (!ao) { var d = (b.oldest || 0) - (a.oldest || 0); if (d) return d; }
  return String(b.sof).localeCompare(String(a.sof), undefined, { numeric: true });
}
function hdLineSort(a, b) {
  var ao = a.status === 'COMPLETED' ? 1 : 0, bo = b.status === 'COMPLETED' ? 1 : 0;
  if (ao !== bo) return ao - bo;
  if (!ao) { var d = (b.daysOut || 0) - (a.daysOut || 0); if (d) return d; }
  return (Number(b.ar_no) - Number(a.ar_no)) || (a.line_no - b.line_no);
}
function hdSuppliers() { var s = {}; HD.lines.forEach(function (l) { s[l.supplier] = 1; }); return Object.keys(s).sort(); }

// Returns what the current view should show + counts for the status pills (counts ignore the status pill itself)
function hdCompute() {
  var q = HD.q.toLowerCase().trim();
  var base = HD.lines.filter(function (l) { return !HD.supplier || l.supplier === HD.supplier; });
  var res = { counts: { open: 0, PENDING: 0, PARTIAL: 0, COMPLETED: 0, all: 0 } };
  var tally = function (st) { res.counts.all++; res.counts[st]++; if (st !== 'COMPLETED') res.counts.open++; };
  if (HD.view === 'sof') {
    var sofs = hdGroup(base).filter(function (g) {
      if (!q) return true;
      return String(g.sof).toLowerCase().indexOf(q) !== -1 || String(g.client).toLowerCase().indexOf(q) !== -1 || g.lines.some(function (l) { return hdLineHay(l).indexOf(q) !== -1; });
    });
    sofs.forEach(function (g) { tally(g.status); });
    res.sofs = sofs.filter(function (g) { return hdMatchStatus(g.status); }).sort(hdSofSort);
    res.total = res.sofs.length;
  } else {
    var items = base.filter(function (l) { return !q || hdLineHay(l).indexOf(q) !== -1; });
    items.forEach(function (l) { tally(l.status); });
    res.items = items.filter(function (l) { return hdMatchStatus(l.status); }).sort(hdLineSort);
    res.total = res.items.length;
  }
  return res;
}

// ═══════════════ RENDER ═══════════════
function hdRender() {
  hdRenderKpi(); hdRenderNotice();
  var sel = hdId('hdSupplier'), cur = HD.supplier;
  sel.innerHTML = '<option value="">All suppliers</option>' + hdSuppliers().map(function (s) { return '<option value="' + hdEsc(s) + '"' + (s === cur ? ' selected' : '') + '>' + hdEsc(s) + '</option>'; }).join('');
  hdId('hdReturnBtn').style.display = (HD.canEdit && !HD.setup) ? '' : 'none';
  hdId('hdTabSof').classList.toggle('on', HD.view === 'sof'); hdId('hdTabItem').classList.toggle('on', HD.view === 'item');
  hdId('hdSofWrap').style.display = HD.view === 'sof' ? '' : 'none'; hdId('hdItemWrap').style.display = HD.view === 'item' ? '' : 'none';
  var r = hdCompute(); HD.curSofs = r.sofs || []; HD.curLines = r.items || [];
  hdRenderPills(r.counts);
  var size = HD.view === 'sof' ? 20 : 50, pages = Math.max(1, Math.ceil(r.total / size));
  if (HD.page > pages) HD.page = pages;
  var from = (HD.page - 1) * size;
  if (HD.view === 'sof') hdRenderSofs(HD.curSofs.slice(from, from + size)); else hdRenderItems(HD.curLines.slice(from, from + size));
  hdId('hdCount').textContent = r.total + (HD.view === 'sof' ? ' SOF' : ' item') + (r.total === 1 ? '' : 's');
  hdId('hdPager').innerHTML = pages > 1
    ? '<button class="btn btn-sm btn-light" ' + (HD.page <= 1 ? 'disabled' : '') + ' onclick="hdPage(-1)"><i class="bi bi-chevron-left"></i></button> <span class="mx-2 small">Page ' + HD.page + ' of ' + pages + ' · ' + (from + 1) + '–' + Math.min(from + size, r.total) + ' of ' + r.total + '</span> <button class="btn btn-sm btn-light" ' + (HD.page >= pages ? 'disabled' : '') + ' onclick="hdPage(1)"><i class="bi bi-chevron-right"></i></button>'
    : '';
}
function hdPage(d) { HD.page += d; hdRender(); }

function hdRenderKpi() {
  var sent = 0, ret = 0, pend = 0, ars = {}, sofs = {}, openLines = 0, oldest = null, trs = {};
  HD.lines.forEach(function (l) {
    sent += l.qty; ret += l.returned; pend += l.pending; ars[l.ar_no] = 1;
    if (l.pending > 0) { openLines++; sofs[l.sof] = 1; if (l.daysOut != null && (!oldest || l.daysOut > oldest.daysOut)) oldest = l; }
    l.rets.forEach(function (r) { trs[r.tr_no] = 1; });
  });
  var n = function (o) { return Object.keys(o).length; };
  hdId('hdKpiPending').textContent = hdNum(pend);
  hdId('hdKpiPendingSub').textContent = openLines + ' item' + (openLines === 1 ? '' : 's') + ' · ' + n(sofs) + ' SOF' + (n(sofs) === 1 ? '' : 's') + ' at supplier';
  hdId('hdKpiSent').textContent = hdNum(sent);
  hdId('hdKpiSentSub').textContent = n(ars) + ' AR' + (n(ars) === 1 ? '' : 's') + ' released to suppliers';
  hdId('hdKpiRet').textContent = hdNum(ret);
  hdId('hdKpiRetSub').textContent = (sent > 0 ? Math.min(100, Math.round(ret / sent * 100)) : 0) + '% of sent · ' + n(trs) + ' TR' + (n(trs) === 1 ? '' : 's');
  hdId('hdKpiOld').textContent = oldest ? oldest.daysOut + (oldest.daysOut === 1 ? ' day' : ' days') : '—';
  hdId('hdKpiOldSub').textContent = oldest ? 'AR ' + oldest.ar_no + ' · ' + oldest.supplier + (oldest.sof ? ' · SOF ' + oldest.sof : '') : 'Nothing pending';
}

function hdRenderNotice() {
  var s = hdId('hdSummary'), msgs = [], over = HD.lines.filter(function (l) { return l.over; }).length;
  if (HD.setup) msgs.push('<b>Setup needed.</b> Run <code>hot-dipped-monitoring.sql</code> once in the Supabase SQL Editor, then refresh. Until then you can see what was sent, but returns cannot be recorded.');
  if (HD.orphans) msgs.push('<b>' + HD.orphans + ' return entr' + (HD.orphans === 1 ? 'y does' : 'ies do') + ' not match any hot dipped AR line.</b> The AR may have been edited, voided, or its Purpose changed.');
  if (over) msgs.push('<b>' + over + ' item' + (over === 1 ? ' was' : 's were') + ' returned more than the quantity sent.</b> Please check the AR quantity or the TR entry.');
  if (!msgs.length && !HD.lines.length) msgs.push('<b>No hot dipped AR yet.</b> Create an AR in <a href="ar-form.html">AR (Acknowledgement Receipt)</a> and set the Purpose to <b>HOT DIPPED</b> — it appears here automatically.');
  if (!msgs.length) { s.style.display = 'none'; s.innerHTML = ''; return; }
  s.style.display = ''; s.className = 'hd-summary' + ((HD.setup || over || HD.orphans) ? ' warn' : '');
  s.innerHTML = '<i class="bi ' + ((HD.setup || over || HD.orphans) ? 'bi-exclamation-triangle-fill' : 'bi-info-circle') + '"></i><div>' + msgs.join('<br>') + '</div>';
}

function hdRenderPills(c) {
  var P = [['open', 'Open', '#d97706', c.open], ['PENDING', 'Pending Return', '#b45309', c.PENDING], ['PARTIAL', 'Partial Return', '#2563eb', c.PARTIAL], ['COMPLETED', 'Completed', '#059669', c.COMPLETED], ['all', 'All', '#334155', c.all]];
  hdId('hdPills').innerHTML = P.map(function (p) {
    return '<button type="button" class="hd-pill' + (HD.status === p[0] ? ' on' : '') + '" style="--c:' + p[2] + '" onclick="hdSetStatus(\'' + p[0] + '\')">' + p[1] + ' <b>' + p[3] + '</b></button>';
  }).join('');
}
function hdSetStatus(k) { HD.status = k; HD.page = 1; hdRender(); }
function hdSetView(v) { HD.view = v; HD.page = 1; hdRender(); }
function hdSetSupplier() { HD.supplier = hdId('hdSupplier').value; HD.page = 1; hdRender(); }
function hdOnSearch() { clearTimeout(HD.st); HD.st = setTimeout(function () { HD.q = hdId('hdSearch').value; HD.page = 1; hdRender(); }, 200); }
function hdClear() { HD.q = ''; HD.supplier = ''; HD.status = 'open'; HD.page = 1; hdId('hdSearch').value = ''; hdRender(); }

function hdBadge(st) { var s = HD_STATUS[st]; return '<span class="hd-badge" style="--c:' + s.c + '">' + s.t + '</span>'; }
function hdAge(l) {
  if (l.pending > 0) {
    if (l.daysOut == null) return '<span class="text-muted">—</span>';
    var cls = l.daysOut >= HD_LATE_DAYS ? 'late' : (l.daysOut >= HD_WARN_DAYS ? 'warn' : 'ok');
    return '<span class="hd-age ' + cls + '" title="Days since delivered to the supplier">' + l.daysOut + ' d</span>';
  }
  return l.tat != null ? '<span class="hd-age done" title="Turnaround: delivered to supplier → last return received">' + l.tat + ' d</span>' : '<span class="text-muted">—</span>';
}
function hdChips(l) {
  if (!l.rets.length) return '<span class="text-muted">—</span>';
  return l.rets.map(function (r) {
    return '<span class="hd-chip" title="' + hdEsc((r.remarks || '') + ' · recorded by ' + (r.created_by || '')) + '">TR ' + hdEsc(r.tr_no) + ' · ' + hdNum(r.qty) + ' · ' + hdEsc(hdFmt(r.date_received)) +
      (HD.canEdit && !HD.setup ? ' <button type="button" class="hd-x" title="Void this return" data-id="' + r.id + '" onclick="hdOpenVoid(this.dataset.id)"><i class="bi bi-x"></i></button>' : '') + '</span>';
  }).join('');
}
function hdPtCell(l) {
  var p = l.pt, has = p && p.pt_no;
  var label = has ? '<span class="hd-pt" title="' + hdEsc(p.pt_date ? 'PT date: ' + hdFmt(p.pt_date) : '') + '">PT ' + hdEsc(p.pt_no) + '</span>' : '<span class="text-muted">—</span>';
  if (!HD.canEdit || HD.setup) return label;
  return label + ' <button type="button" class="hd-edit" title="' + (has ? 'Edit' : 'Add') + ' PT No. for AR ' + l.ar_no + '" data-ar="' + l.ar_no + '" onclick="hdOpenPt(this.dataset.ar)"><i class="bi bi-' + (has ? 'pencil' : 'plus-circle') + '"></i></button>';
}
function hdRetBtn(l, sof) {
  if (!HD.canEdit || HD.setup || l.pending <= 0) return '';
  return '<button type="button" class="btn btn-sm btn-outline-primary hd-act" title="Record return" data-sof="' + hdEsc(sof) + '" data-key="' + hdEsc(l.key) + '" onclick="hdOpenReturn(this.dataset.sof, this.dataset.key)"><i class="bi bi-box-arrow-in-down"></i> Return</button>';
}
function hdLineRow(l, withSof) {
  return '<tr' + (l.status === 'COMPLETED' ? ' class="hd-done"' : '') + '>' +
    (withSof ? '<td><b>' + hdEsc(l.sof || '—') + '</b><div class="small text-muted hd-cl">' + hdEsc(l.client) + '</div></td>' : '') +
    '<td><b>' + hdEsc(l.ar_no) + '</b></td><td>' + hdPtCell(l) + '</td>' +
    '<td class="hd-desc">' + hdEsc(l.desc) + (l.over ? ' <span class="hd-over" title="Returned more than sent">!</span>' : '') + '</td>' +
    '<td>' + hdEsc(l.supplier) + '</td>' +
    '<td class="text-end">' + hdNum(l.qty) + (l.unit ? ' <small class="text-muted">' + hdEsc(l.unit) + '</small>' : '') + '</td>' +
    '<td>' + hdEsc(hdFmt(l.ar_date)) + '</td>' +
    '<td class="text-end">' + hdNum(l.returned) + '</td><td class="text-end"><b>' + hdNum(l.pending) + '</b></td>' +
    '<td>' + hdAge(l) + '</td><td class="hd-trs">' + hdChips(l) + '</td><td>' + hdBadge(l.status) + '</td><td class="text-end">' + hdRetBtn(l, l.sof) + '</td></tr>';
}
var HD_LINE_HEAD = '<th>AR No.</th><th>PT No.</th><th>Item Description</th><th>Supplier</th><th class="text-end">Sent</th><th>Date Delivered</th><th class="text-end">Returned</th><th class="text-end">Pending</th><th>Days</th><th>Returns (TR)</th><th>Status</th><th></th>';

function hdRenderSofs(rows) {
  var body = hdId('hdSofBody');
  if (!rows.length) { body.innerHTML = '<tr><td colspan="12" class="erp-empty text-muted">' + (HD.lines.length ? 'No SOF matches the current filters.' : 'No hot dipped items yet.') + '</td></tr>'; return; }
  body.innerHTML = rows.map(function (g) {
    var open = !!HD.open[g.sof], sup = Object.keys(g.suppliers).sort().join(', ');
    var cust = g.meta && g.meta.customer_status || '';
    var custCell = HD.canEdit && !HD.setup
      ? '<select class="hd-sel" data-sof="' + hdEsc(g.sof) + '" onchange="hdSetCustomer(this.dataset.sof, this.value)"><option value="">—</option><option value="SERVED"' + (cust === 'SERVED' ? ' selected' : '') + '>Served</option><option value="UNSERVED"' + (cust === 'UNSERVED' ? ' selected' : '') + '>Unserved</option></select>'
      : (cust ? '<span class="hd-cust ' + cust.toLowerCase() + '">' + (cust === 'SERVED' ? 'Served' : 'Unserved') + '</span>' : '<span class="text-muted">—</span>');
    var oldest = g.pending > 0 && g.oldest != null ? '<span class="hd-age ' + (g.oldest >= HD_LATE_DAYS ? 'late' : (g.oldest >= HD_WARN_DAYS ? 'warn' : 'ok')) + '" title="Oldest item still at the supplier">' + g.oldest + ' d</span>' : '<span class="text-muted">—</span>';
    var act = (HD.canEdit && !HD.setup && g.pending > 0) ? '<button type="button" class="btn btn-sm btn-primary hd-act" data-sof="' + hdEsc(g.sof) + '" onclick="hdOpenReturn(this.dataset.sof, \'\')"><i class="bi bi-box-arrow-in-down"></i> Record Return</button>' : '';
    var html = '<tr class="hd-sof' + (open ? ' open' : '') + '"><td><button type="button" class="hd-caret" data-k="' + hdEsc(g.sof) + '" onclick="hdToggle(this.dataset.k)" title="Show items"><i class="bi bi-chevron-' + (open ? 'down' : 'right') + '"></i></button></td>' +
      '<td><b>' + hdEsc(g.sof || '—') + '</b><div class="small text-muted">' + Object.keys(g.ars).length + ' AR' + (Object.keys(g.ars).length === 1 ? '' : 's') + '</div></td>' +
      '<td>' + hdEsc(g.client) + '</td><td>' + hdEsc(sup) + '</td>' +
      '<td class="text-end">' + hdNum(g.sent) + '</td><td class="text-end">' + hdNum(g.returned) + '</td><td class="text-end"><b>' + hdNum(g.pending) + '</b></td>' +
      '<td><div class="hd-bar" title="' + g.pct + '% returned"><i style="width:' + g.pct + '%"></i></div><small class="text-muted">' + g.pct + '%</small></td>' +
      '<td>' + oldest + '</td><td>' + custCell + '</td><td>' + hdBadge(g.status) + (g.over ? ' <span class="hd-over" title="Some items were returned more than sent">!</span>' : '') + '</td><td class="text-end">' + act + '</td></tr>';
    if (open) {
      html += '<tr class="hd-detail"><td></td><td colspan="11"><div class="erp-table-wrap"><table class="erp-table hd-sub"><thead><tr>' + HD_LINE_HEAD + '</tr></thead><tbody>' +
        g.lines.slice().sort(hdLineSort).map(function (l) { return hdLineRow(l, false); }).join('') + '</tbody></table></div></td></tr>';
    }
    return html;
  }).join('');
}
function hdToggle(k) { HD.open[k] = !HD.open[k]; hdRender(); }

function hdRenderItems(rows) {
  var body = hdId('hdItemBody');
  if (!rows.length) { body.innerHTML = '<tr><td colspan="13" class="erp-empty text-muted">' + (HD.lines.length ? 'No item matches the current filters.' : 'No hot dipped items yet.') + '</td></tr>'; return; }
  body.innerHTML = rows.map(function (l) { return hdLineRow(l, true); }).join('');
}

// ═══════════════ RECORD RETURN (TR) ═══════════════
function hdOpenReturn(sof, lineKey) {
  if (!HD.canEdit || HD.setup) return;
  var open = HD.lines.filter(function (l) { return l.pending > 0; });
  if (!open.length) return hdToast('Nothing is pending — all items have been returned.');
  var target = lineKey ? open.filter(function (l) { return l.key === lineKey; })[0] : null;
  var sofLines = sof !== '' && sof != null ? open.filter(function (l) { return l.sof === sof; }) : [];
  var supplier = target ? target.supplier : (sofLines[0] ? sofLines[0].supplier : (HD.supplier || ''));
  if (!supplier) { var cnt = {}; open.forEach(function (l) { cnt[l.supplier] = (cnt[l.supplier] || 0) + 1; }); supplier = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; })[0]; }
  HD.ret = { supplier: supplier, sof: (sof == null ? '' : sof), q: '', qty: {}, focus: target ? target.key : '' };
  hdId('hdRetTr').value = ''; hdId('hdRetDate').value = hdTodayIso(); hdId('hdRetNotes').value = ''; hdId('hdRetSearch').value = '';
  hdRetFill(); hdRetDraw(); hdModal('hdRetModal');
  setTimeout(function () { if (HD.ret && HD.ret.focus) { var el = document.querySelector('#hdRetBody input[data-key="' + HD.ret.focus + '"]'); if (el) { el.focus(); el.scrollIntoView({ block: 'center' }); } } else hdId('hdRetTr').focus(); }, 350);
}
function hdRetOpenLines() { return HD.lines.filter(function (l) { return l.pending > 0; }); }
function hdRetFill() {   // supplier + SOF dropdowns
  var open = hdRetOpenLines(), sup = {}; open.forEach(function (l) { sup[l.supplier] = 1; });
  var names = Object.keys(sup).sort();
  if (names.indexOf(HD.ret.supplier) === -1) HD.ret.supplier = names[0] || '';
  hdId('hdRetSupplier').innerHTML = names.map(function (s) { return '<option value="' + hdEsc(s) + '"' + (s === HD.ret.supplier ? ' selected' : '') + '>' + hdEsc(s) + '</option>'; }).join('');
  var sofs = {}; open.filter(function (l) { return l.supplier === HD.ret.supplier; }).forEach(function (l) { sofs[l.sof] = 1; });
  var sn = Object.keys(sofs).sort(function (a, b) { return String(b).localeCompare(String(a), undefined, { numeric: true }); });
  if (HD.ret.sof !== '' && sn.indexOf(HD.ret.sof) === -1) HD.ret.sof = '';
  hdId('hdRetSof').innerHTML = '<option value="">All SOFs</option>' + sn.map(function (s) { return '<option value="' + hdEsc(s) + '"' + (s === HD.ret.sof ? ' selected' : '') + '>' + hdEsc(s || '(No SOF)') + '</option>'; }).join('');
}
function hdRetVisible() {
  var q = HD.ret.q.toLowerCase().trim();
  return hdRetOpenLines().filter(function (l) {
    return l.supplier === HD.ret.supplier && (HD.ret.sof === '' || l.sof === HD.ret.sof) && (!q || hdLineHay(l).indexOf(q) !== -1);
  }).sort(function (a, b) { return String(b.sof).localeCompare(String(a.sof), undefined, { numeric: true }) || (Number(a.ar_no) - Number(b.ar_no)) || (a.line_no - b.line_no); });
}
function hdRetSupplierChanged() { HD.ret.supplier = hdId('hdRetSupplier').value; HD.ret.sof = ''; hdRetFill(); hdRetDraw(); }
function hdRetSofChanged() { HD.ret.sof = hdId('hdRetSof').value; hdRetDraw(); }
function hdRetSearchChanged() { HD.ret.q = hdId('hdRetSearch').value; hdRetDraw(); }
function hdRetDraw() {
  var rows = hdRetVisible();
  hdId('hdRetBody').innerHTML = rows.length ? rows.map(function (l) {
    var v = HD.ret.qty[l.key] != null ? HD.ret.qty[l.key] : '';
    return '<tr class="' + (Number(v) > 0 ? 'hd-picked' : '') + '"><td>' + hdEsc(l.sof || '—') + '</td><td>' + hdEsc(l.ar_no) + '</td><td class="hd-desc">' + hdEsc(l.desc) + '</td>' +
      '<td class="text-end">' + hdNum(l.qty) + '</td><td class="text-end">' + hdNum(l.returned) + '</td><td class="text-end"><b>' + hdNum(l.pending) + '</b></td>' +
      '<td><input type="number" class="form-control form-control-sm hd-qty" min="0" max="' + l.pending + '" step="any" data-key="' + hdEsc(l.key) + '" value="' + hdEsc(v) + '" oninput="hdRetQty(this)" placeholder="0"></td></tr>';
  }).join('') : '<tr><td colspan="7" class="erp-empty text-muted">No pending items for this selection.</td></tr>';
  hdRetInfo();
}
function hdRetQty(el) {
  HD.ret.qty[el.dataset.key] = el.value; el.closest('tr').classList.toggle('hd-picked', Number(el.value) > 0); hdRetInfo();
}
function hdRetInfo() {
  var n = 0, pcs = 0; Object.keys(HD.ret.qty).forEach(function (k) { var v = Number(HD.ret.qty[k]); if (v > 0) { n++; pcs += v; } });
  hdId('hdRetInfo').innerHTML = n ? '<b>' + n + '</b> item' + (n === 1 ? '' : 's') + ' · <b>' + hdNum(pcs) + '</b> pcs to record' : 'Enter the quantity returned for each item on the TR.';
}
function hdRetFillAll() { hdRetVisible().forEach(function (l) { HD.ret.qty[l.key] = String(l.pending); }); hdRetDraw(); }
function hdRetClearAll() { hdRetVisible().forEach(function (l) { delete HD.ret.qty[l.key]; }); hdRetDraw(); }
async function hdRetSave() {
  if (!HD.canEdit || !HD.ret) return;
  var tr = hdNorm(hdId('hdRetTr').value), date = hdId('hdRetDate').value, notes = hdNorm(hdId('hdRetNotes').value);
  if (!tr) return hdToast('Enter the TR No. (Transmittal No.) first.');
  if (!date) return hdToast('Enter the date received.');
  if (date > hdTodayIso()) return hdToast('Date received cannot be in the future.');
  var byKey = {}; HD.lines.forEach(function (l) { byKey[l.key] = l; });
  var rows = [], bad = '';
  Object.keys(HD.ret.qty).forEach(function (k) {
    var raw = HD.ret.qty[k]; if (raw === '' || raw == null) return;
    var v = Number(raw), l = byKey[k]; if (!l) return;
    if (isNaN(v) || v < 0) { bad = 'Invalid quantity for AR ' + l.ar_no + ' — ' + l.desc.slice(0, 40); return; }
    if (v === 0) return;
    if (v > l.pending + 1e-9) { bad = 'AR ' + l.ar_no + ' — ' + l.desc.slice(0, 40) + ': returned ' + hdNum(v) + ' is more than the pending ' + hdNum(l.pending) + '.'; return; }
    rows.push({ ar_no: Number(l.ar_no), line_no: l.line_no, item_desc: l.desc.slice(0, 500), tr_no: tr, qty: v, date_received: date, remarks: notes || null, created_by: hdUser() });
  });
  if (bad) return hdToast(bad);
  if (!rows.length) return hdToast('Enter a returned quantity for at least one item.');
  var btn = hdId('hdRetSaveBtn'); btn.disabled = true;
  try {
    var res = await erpFetch('erp_hotdip_returns', '', { method: 'POST', body: rows });
    if (!res || res.length !== rows.length) throw new Error('Only ' + (res ? res.length : 0) + ' of ' + rows.length + ' entries were saved. Please refresh and check.');
    var pcs = rows.reduce(function (a, r) { return a + r.qty; }, 0);
    hdModal('hdRetModal', false); HD.ret = null;
    hdToast('TR ' + tr + ' saved — ' + rows.length + ' item' + (rows.length === 1 ? '' : 's') + ', ' + hdNum(pcs) + ' pcs returned');
    await hdLoad();
  } catch (e) { console.error('[HD] return', e); hdToast('Failed: ' + hdErr(e)); }
  finally { btn.disabled = false; }
}

// ═══════════════ VOID A RETURN ═══════════════
function hdOpenVoid(id) {
  var r = HD.rets.filter(function (x) { return String(x.id) === String(id); })[0]; if (!r) return;
  HD.voidId = r.id;
  hdId('hdVoidInfo').innerHTML = 'Void <b>TR ' + hdEsc(r.tr_no) + '</b> — ' + hdNum(r.qty) + ' pcs received ' + hdEsc(hdFmt(r.date_received)) + ' (AR ' + hdEsc(r.ar_no) + ')?<br><span class="text-muted small">The item goes back to Pending. The entry is kept in history, not deleted.</span>';
  hdId('hdVoidReason').value = ''; hdModal('hdVoidModal');
}
async function hdVoidGo() {
  var reason = hdNorm(hdId('hdVoidReason').value);
  if (!reason) return hdToast('Enter the reason for voiding.');
  try {
    var res = await erpFetch('erp_hotdip_returns', 'id=eq.' + encodeURIComponent(HD.voidId) + '&status=eq.ACTIVE',
      { method: 'PATCH', body: { status: 'VOID', void_reason: reason, voided_by: hdUser(), voided_at: new Date().toISOString() } });
    if (!res || res.length !== 1) throw new Error('The entry was not updated. Please refresh and try again.');
    hdModal('hdVoidModal', false); hdToast('Return entry voided'); await hdLoad();
  } catch (e) { console.error('[HD] void', e); hdToast('Failed: ' + hdErr(e)); }
}

// ═══════════════ PT NO. (per AR) ═══════════════
function hdOpenPt(arNo) {
  var ls = HD.lines.filter(function (l) { return String(l.ar_no) === String(arNo); }); if (!ls.length) return;
  HD.ptAr = Number(arNo); var p = HD.pts[arNo] || {};
  hdId('hdPtInfo').innerHTML = 'AR <b>' + hdEsc(arNo) + '</b> · ' + hdEsc(ls[0].supplier) + ' · ' + ls.length + ' item' + (ls.length === 1 ? '' : 's') + '<br><span class="text-muted small">Applies to all items in this AR. Use commas if the items came from more than one PT.</span>';
  hdId('hdPtNo').value = p.pt_no || ''; hdId('hdPtDate').value = p.pt_date ? String(p.pt_date).slice(0, 10) : '';
  hdModal('hdPtModal'); setTimeout(function () { hdId('hdPtNo').focus(); }, 350);
}
async function hdPtSave() {
  var no = hdNorm(hdId('hdPtNo').value), date = hdId('hdPtDate').value || null;
  try {
    var res = await erpFetch('erp_hotdip_pt', 'on_conflict=ar_no', { method: 'POST', headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
      body: { ar_no: HD.ptAr, pt_no: no || null, pt_date: date, updated_by: hdUser(), updated_at: new Date().toISOString() } });
    if (!res || !res.length) throw new Error('The PT No. was not saved.');
    hdModal('hdPtModal', false); hdToast('PT No. saved for AR ' + HD.ptAr); await hdLoad();
  } catch (e) { console.error('[HD] pt', e); hdToast('Failed: ' + hdErr(e)); }
}

// ═══════════════ CUSTOMER STATUS (per SOF) ═══════════════
async function hdSetCustomer(sof, value) {
  if (!HD.canEdit || HD.setup) return;
  try {
    var res = await erpFetch('erp_hotdip_sof', 'on_conflict=sof_no', { method: 'POST', headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
      body: { sof_no: sof, customer_status: value || null, updated_by: hdUser(), updated_at: new Date().toISOString() } });
    if (!res || !res.length) throw new Error('Not saved');
    HD.sofMeta[sof] = res[0]; hdToast('SOF ' + (sof || '(none)') + ': ' + (value ? (value === 'SERVED' ? 'Served' : 'Unserved') : 'status cleared'));
  } catch (e) { console.error('[HD] customer', e); hdToast('Failed: ' + hdErr(e)); await hdLoad(); }
}

// ═══════════════ EXPORT ═══════════════
function hdCsv(rows) { return '\ufeff' + rows.map(function (r) { return r.map(function (c) { c = String(c == null ? '' : c); return /[",\n\r]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\r\n'); }
function hdDownload(name, text) {
  var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(a.href); }, 500);
}
function hdExport() {
  var r = hdCompute(), rows;
  if (HD.view === 'sof') {
    rows = [['SOF No.', 'Client', 'Supplier(s)', 'AR Count', 'Sent', 'Returned', 'Pending', '% Returned', 'Oldest Pending (days)', 'Customer Status', 'Status']];
    r.sofs.forEach(function (g) { rows.push([g.sof, g.client, Object.keys(g.suppliers).sort().join(' / '), Object.keys(g.ars).length, g.sent, g.returned, g.pending, g.pct, g.oldest == null ? '' : g.oldest, g.meta && g.meta.customer_status || '', HD_STATUS[g.status].t]); });
  } else {
    rows = [['SOF No.', 'Client', 'AR No.', 'PT No.', 'PT Date', 'Item Description', 'Supplier', 'Sent', 'Unit', 'Date Delivered', 'Returned', 'Pending', 'Days at Supplier', 'Turnaround (days)', 'TR No.', 'Date Received (last)', 'Status']];
    r.items.forEach(function (l) { rows.push([l.sof, l.client, l.ar_no, l.pt ? l.pt.pt_no || '' : '', l.pt && l.pt.pt_date ? l.pt.pt_date : '', l.desc, l.supplier, l.qty, l.unit, l.ar_date, l.returned, l.pending,
      l.daysOut == null ? '' : l.daysOut, l.tat == null ? '' : l.tat, l.rets.map(function (x) { return x.tr_no + ' (' + x.qty + ')'; }).join('; '), l.last, HD_STATUS[l.status].t]); });
  }
  hdDownload('hot-dipped-' + (HD.view === 'sof' ? 'by-sof' : 'items') + '-' + hdTodayIso() + '.csv', hdCsv(rows));
}
