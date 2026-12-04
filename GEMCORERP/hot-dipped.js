// ============================================================
// GEMCOR ERP — Hot Dipped Monitoring (v1.1)
//
// WHAT IT TRACKS: items sent to a hot dip galvanizing supplier and when they come back.
//   PT No. = Production Transfer  (items received from production)
//   AR No. = Acknowledgement Receipt (items released from the plant to the supplier)
//   DR No. = Delivery Receipt (items returned by the supplier)
//
// SOURCE: the AR. Every AR (erp_ar_forms / erp_ar_lines) whose Purpose is FOR HOT DIPPED appears here automatically:
//   supplier = AR "TO", qty = AR line qty, date delivered = AR date, SOF / client = AR header.
// ADDED BY THIS MODULE (hot-dipped-monitoring.sql): erp_hotdip_returns (every DR), erp_hotdip_pt (PT per AR).
// Click any row to open its details and actions (record / edit / void a DR, edit PT No.).
// MONITORING ONLY — never changes stock, cost, the ledger, or the AR itself.
// ============================================================

var HD_RE = /hot[\s\-_.]*dip|\bhdg\b/i;          // Standard value is FOR HOT DIPPED; older spellings (HOT DIPPED, HOTDIP, HDG ...) are still recognised
var HD_WARN_DAYS = 14, HD_LATE_DAYS = 21;         // days at the supplier before a pending line turns amber / red (adjust here)
var HD_STATUS = {
  PENDING:   { t: 'Pending Return', c: '#d97706' },
  PARTIAL:   { t: 'Partial Return', c: '#2563eb' },
  COMPLETED: { t: 'Completed',      c: '#059669' }
};
var HD = {
  forms: [], rets: [], pts: {}, lines: [], orphans: 0,
  view: 'sof', status: 'open', supplier: '', q: '', page: 1, open: {}, canEdit: false, role: '', setup: false, loadId: 0,
  ret: null, ptAr: null, voidIds: [], edit: null, act: null, curSofs: [], curLines: []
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
function hdShort(iso) { var d = hdDate(iso); return d ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getDate() : ''; }
function hdRange(a, b) {       // 'Nov 10 – Nov 21, 2026' (or one date when both are the same)
  if (!a) return ''; if (!b || a === b) return hdFmt(a);
  var da = hdDate(a), db = hdDate(b);
  return (da && db && da.getFullYear() === db.getFullYear()) ? hdShort(a) + ' – ' + hdFmt(b) : hdFmt(a) + ' – ' + hdFmt(b);
}
function hdArList(ars) { var a = Object.keys(ars).sort(function (x, y) { return Number(y) - Number(x); }); return a.length <= 3 ? a.join(', ') : a.slice(0, 3).join(', ') + ' +' + (a.length - 3); }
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
    var setup = false, rets = [], pts = [];
    try { rets = await erpFetchAll('erp_hotdip_returns', 'select=*&order=id.asc'); } catch (e) { setup = true; console.warn('[HD] returns', e); }
    try { pts = await erpFetchAll('erp_hotdip_pt', 'select=*&order=ar_no.asc'); } catch (e) { setup = true; console.warn('[HD] pt', e); }
    if (my !== HD.loadId) return;
    HD.forms = forms || []; HD.rets = rets || []; HD.setup = setup;
    HD.rets.forEach(function (r) { if (r.dr_no == null && r.tr_no != null) r.dr_no = r.tr_no; });   // tolerate the old column name until the SQL is re-run
    HD.pts = {}; (pts || []).forEach(function (p) { HD.pts[p.ar_no] = p; });
    hdBuild(); hdRender();
  } catch (e) {
    console.error('[HD]', e);
    var s = hdId('hdSummary'); s.style.display = ''; s.className = 'hd-summary warn';
    s.innerHTML = '<i class="bi bi-exclamation-triangle-fill"></i><div><b>Could not load.</b> ' + hdEsc(hdErr(e)) + '</div>';
    hdId('hdSofBody').innerHTML = '<tr><td colspan="14" class="erp-empty text-danger">Could not load Hot Dipped data.</td></tr>';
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
    if (!g) { g = map[l.sof] = { sof: l.sof, clients: {}, suppliers: {}, ars: {}, lines: [], sent: 0, returned: 0, pending: 0, oldest: null, last: '', from: '', to: '', over: false }; order.push(g); }
    g.lines.push(l); g.sent += l.qty; g.returned += l.returned; g.pending += l.pending; g.ars[l.ar_no] = 1; g.suppliers[l.supplier] = 1;
    if (l.client) g.clients[l.client] = (g.clients[l.client] || 0) + 1;
    if (l.pending > 0 && l.daysOut != null && (g.oldest == null || l.daysOut > g.oldest)) g.oldest = l.daysOut;
    if (l.last > g.last) g.last = l.last;
    if (l.over) g.over = true;
    if (l.ar_date) { if (!g.from || l.ar_date < g.from) g.from = l.ar_date; if (!g.to || l.ar_date > g.to) g.to = l.ar_date; }
  });
  order.forEach(function (g) {
    var best = '', n = 0; Object.keys(g.clients).forEach(function (c) { if (g.clients[c] > n) { n = g.clients[c]; best = c; } });
    g.client = best;
    g.status = (g.sent > 0 && g.pending <= 0) ? 'COMPLETED' : (g.returned > 0 ? 'PARTIAL' : 'PENDING');
    g.pct = g.sent > 0 ? Math.min(100, Math.round(g.returned / g.sent * 100)) : 0;
  });
  return order;
}


// ═══════════════ CLOSE OLD ITEMS (bulk) ═══════════════
// For old records that are already done but were never recorded: books the pending qty as returned under DR "AUTO-CLOSED"
// so they turn COMPLETED. Undo = delete the rows where dr_no = 'AUTO-CLOSED' (see hot-dipped-purpose.sql).
async function hdCloseOld() {
  if (!HD.canEdit || HD.setup) return;
  var ans = window.prompt('Mark as COMPLETED every pending item that is older than how many days?\n\nUse this only for old records that are already done.', '23');
  if (ans === null) return;
  var days = parseInt(ans, 10);
  if (!(days >= 7)) return hdToast('Enter at least 7 days.');
  var rows = [], ars = {}, sofs = {}, pcs = 0;
  HD.lines.forEach(function (l) {
    if (l.pending > 0 && l.daysOut != null && l.daysOut >= days) {
      rows.push({ ar_no: Number(l.ar_no), line_no: l.line_no, item_desc: l.desc.slice(0, 500), dr_no: 'AUTO-CLOSED', qty: l.pending, date_received: hdTodayIso(),
        remarks: 'Closed in bulk: old record, already done (older than ' + days + ' days)', created_by: hdUser() });
      ars[l.ar_no] = 1; sofs[l.sof] = 1; pcs += l.pending;
    }
  });
  if (!rows.length) return hdToast('No pending items older than ' + days + ' days.');
  var arList = Object.keys(ars).sort(function (a, b) { return Number(b) - Number(a); });
  if (!window.confirm('Mark as COMPLETED?\n\n' + rows.length + ' item line' + (rows.length === 1 ? '' : 's') + ' · ' + hdNum(pcs) + ' pcs\n' + arList.length + ' AR (' + arList.join(', ') + ')\n' + Object.keys(sofs).length + ' SOF\n\nThey will be recorded as returned under DR "AUTO-CLOSED".')) return;
  var btn = hdId('hdCloseOldBtn'); if (btn) btn.disabled = true;
  var saved = 0;
  try {
    for (var i = 0; i < rows.length; i += 200) {
      var part = rows.slice(i, i + 200), res = await erpFetch('erp_hotdip_returns', '', { method: 'POST', body: part });
      if (!res || res.length !== part.length) throw new Error('Only ' + (res ? res.length : 0) + ' of ' + part.length + ' entries were saved in this batch.');
      saved += part.length;
    }
    hdToast(saved + ' item line' + (saved === 1 ? '' : 's') + ' marked COMPLETED (' + hdNum(pcs) + ' pcs)');
  } catch (e) { console.error('[HD] close old', e); hdToast('Stopped after ' + saved + ' of ' + rows.length + ': ' + hdErr(e)); }
  finally { if (btn) btn.disabled = false; await hdLoad(); }
}

// ═══════════════ FILTERS ═══════════════
function hdLineHay(l) {
  return [l.sof, l.client, l.ar_no, l.supplier, l.desc, l.item_no, l.pt ? l.pt.pt_no : '', l.rets.map(function (r) { return r.dr_no; }).join(' ')].join(' ').toLowerCase();
}
function hdMatchStatus(st) { return HD.status === 'all' || (HD.status === 'open' ? st !== 'COMPLETED' : st === HD.status); }
function hdLatestAr(g) { var m = 0; Object.keys(g.ars).forEach(function (k) { if (Number(k) > m) m = Number(k); }); return m; }
function hdSofSort(a, b) {   // open SOFs first; newest AR on top
  var ao = a.status === 'COMPLETED' ? 1 : 0, bo = b.status === 'COMPLETED' ? 1 : 0;
  if (ao !== bo) return ao - bo;
  var d = String(b.to || '').localeCompare(String(a.to || '')); if (d) return d;
  d = hdLatestAr(b) - hdLatestAr(a); if (d) return d;
  return String(b.sof).localeCompare(String(a.sof), undefined, { numeric: true });
}
function hdLineSort(a, b) {  // open items first; newest AR on top
  var ao = a.status === 'COMPLETED' ? 1 : 0, bo = b.status === 'COMPLETED' ? 1 : 0;
  if (ao !== bo) return ao - bo;
  var d = String(b.ar_date || '').localeCompare(String(a.ar_date || '')); if (d) return d;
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
  var cb = hdId('hdCloseOldBtn'); if (cb) cb.style.display = (HD.canEdit && !HD.setup) ? '' : 'none';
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
  var sent = 0, ret = 0, pend = 0, ars = {}, sofs = {}, openLines = 0, oldest = null, drs = {};
  HD.lines.forEach(function (l) {
    sent += l.qty; ret += l.returned; pend += l.pending; ars[l.ar_no] = 1;
    if (l.pending > 0) { openLines++; sofs[l.sof] = 1; if (l.daysOut != null && (!oldest || l.daysOut > oldest.daysOut)) oldest = l; }
    l.rets.forEach(function (r) { drs[r.dr_no] = 1; });
  });
  var n = function (o) { return Object.keys(o).length; };
  hdId('hdKpiPending').textContent = hdNum(pend);
  hdId('hdKpiPendingSub').textContent = openLines + ' item' + (openLines === 1 ? '' : 's') + ' · ' + n(sofs) + ' SOF' + (n(sofs) === 1 ? '' : 's') + ' at supplier';
  hdId('hdKpiSent').textContent = hdNum(sent);
  hdId('hdKpiSentSub').textContent = n(ars) + ' AR' + (n(ars) === 1 ? '' : 's') + ' released to suppliers';
  hdId('hdKpiRet').textContent = hdNum(ret);
  hdId('hdKpiRetSub').textContent = (sent > 0 ? Math.min(100, Math.round(ret / sent * 100)) : 0) + '% of sent · ' + n(drs) + ' DR' + (n(drs) === 1 ? '' : 's');
  hdId('hdKpiOld').textContent = oldest ? oldest.daysOut + (oldest.daysOut === 1 ? ' day' : ' days') : '—';
  hdId('hdKpiOldSub').textContent = oldest ? 'AR ' + oldest.ar_no + ' · ' + oldest.supplier + (oldest.sof ? ' · SOF ' + oldest.sof : '') : 'Nothing pending';
}

function hdRenderNotice() {
  var s = hdId('hdSummary'), msgs = [], over = HD.lines.filter(function (l) { return l.over; }).length;
  if (HD.setup) msgs.push('<b>Setup needed.</b> Run <code>hot-dipped-monitoring.sql</code> once in the Supabase SQL Editor, then refresh. Until then you can see what was sent, but deliveries (DR) cannot be recorded.');
  if (HD.orphans) msgs.push('<b>' + HD.orphans + ' return entr' + (HD.orphans === 1 ? 'y does' : 'ies do') + ' not match any hot dipped AR line.</b> The AR may have been edited, voided, or its Purpose changed.');
  if (over) msgs.push('<b>' + over + ' item' + (over === 1 ? ' was' : 's were') + ' returned more than the quantity sent.</b> Please check the AR quantity or the DR entry.');
  if (!msgs.length && !HD.lines.length) msgs.push('<b>No hot dipped AR yet.</b> Create an AR in <a href="ar-form.html">AR (Acknowledgement Receipt)</a> and set the Purpose to <b>FOR HOT DIPPED</b> — it appears here automatically.');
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
    return '<span class="hd-chip" title="' + hdEsc((r.remarks || '') + ' · recorded by ' + (r.created_by || '')) + '">DR ' + hdEsc(r.dr_no) + ' · ' + hdNum(r.qty) + ' · ' + hdEsc(hdFmt(r.date_received)) + '</span>';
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
  return '<tr class="hd-click' + (l.status === 'COMPLETED' ? ' hd-done' : '') + '" data-key="' + hdEsc(l.key) + '" onclick="hdRowClick(event, \'line\', this.dataset.key)">' +
    (withSof ? '<td><b>' + hdEsc(l.sof || '—') + '</b><div class="small text-muted hd-cl">' + hdEsc(l.client) + '</div></td>' : '') +
    '<td><b>' + hdEsc(l.ar_no) + '</b></td><td>' + hdPtCell(l) + '</td>' +
    '<td class="hd-desc">' + hdEsc(l.desc) + (l.over ? ' <span class="hd-over" title="Returned more than sent">!</span>' : '') + '</td>' +
    '<td>' + hdEsc(l.supplier) + '</td>' +
    '<td class="text-end">' + hdNum(l.qty) + (l.unit ? ' <small class="text-muted">' + hdEsc(l.unit) + '</small>' : '') + '</td>' +
    '<td>' + hdEsc(hdFmt(l.ar_date)) + '</td>' +
    '<td class="text-end">' + hdNum(l.returned) + '</td><td class="text-end"><b>' + hdNum(l.pending) + '</b></td>' +
    '<td>' + hdAge(l) + '</td><td class="hd-trs">' + hdChips(l) + '</td><td>' + hdBadge(l.status) + '</td><td class="text-end">' + hdRetBtn(l, l.sof) + '</td></tr>';
}
var HD_LINE_HEAD = '<th>AR No.</th><th>PT No.</th><th>Item Description</th><th>Supplier</th><th class="text-end">Sent</th><th>Date Delivered</th><th class="text-end">Returned</th><th class="text-end">Pending</th><th>Days</th><th>Returns (DR)</th><th>Status</th><th></th>';

function hdRenderSofs(rows) {
  var body = hdId('hdSofBody');
  if (!rows.length) { body.innerHTML = '<tr><td colspan="14" class="erp-empty text-muted">' + (HD.lines.length ? 'No SOF matches the current filters.' : 'No hot dipped items yet.') + '</td></tr>'; return; }
  body.innerHTML = rows.map(function (g) {
    var open = !!HD.open[g.sof], sup = Object.keys(g.suppliers).sort().join(', ');
    var oldest = g.pending > 0 && g.oldest != null ? '<span class="hd-age ' + (g.oldest >= HD_LATE_DAYS ? 'late' : (g.oldest >= HD_WARN_DAYS ? 'warn' : 'ok')) + '" title="Oldest item still at the supplier">' + g.oldest + ' d</span>' : '<span class="text-muted">—</span>';
    var act = (HD.canEdit && !HD.setup && g.pending > 0) ? '<button type="button" class="btn btn-sm btn-primary hd-act" data-sof="' + hdEsc(g.sof) + '" onclick="hdOpenReturn(this.dataset.sof, \'\')"><i class="bi bi-box-arrow-in-down"></i> Record Return</button>' : '';
    var arAll = Object.keys(g.ars).sort(function (a, b) { return Number(a) - Number(b); }).join(', ');
    var html = '<tr class="hd-sof hd-click' + (open ? ' open' : '') + '" data-k="' + hdEsc(g.sof) + '" onclick="hdRowClick(event, \'sof\', this.dataset.k)"><td><button type="button" class="hd-caret" data-k="' + hdEsc(g.sof) + '" onclick="hdToggle(this.dataset.k)" title="Show / hide items"><i class="bi bi-chevron-' + (open ? 'down' : 'right') + '"></i></button></td>' +
      '<td><b>' + hdEsc(g.sof || '—') + '</b></td>' +
      '<td>' + hdEsc(g.client) + '</td><td>' + hdEsc(sup) + '</td>' +
      '<td title="' + hdEsc(arAll) + '">' + hdEsc(hdArList(g.ars)) + '</td>' +
      '<td class="hd-nowrap">' + hdEsc(hdRange(g.from, g.to) || '—') + '</td>' +
      '<td class="text-end">' + hdNum(g.sent) + '</td><td class="text-end">' + hdNum(g.returned) + '</td><td class="text-end"><b>' + hdNum(g.pending) + '</b></td>' +
      '<td><div class="hd-bar" title="' + g.pct + '% returned"><i style="width:' + g.pct + '%"></i></div><small class="text-muted">' + g.pct + '%</small></td>' +
      '<td>' + oldest + '</td><td class="hd-nowrap">' + (g.last ? hdEsc(hdFmt(g.last)) : '<span class="text-muted">—</span>') + '</td>' +
      '<td>' + hdBadge(g.status) + (g.over ? ' <span class="hd-over" title="Some items were returned more than sent">!</span>' : '') + '</td><td class="text-end">' + act + '</td></tr>';
    if (open) {
      html += '<tr class="hd-detail"><td></td><td colspan="13"><div class="erp-table-wrap"><table class="erp-table hd-sub"><thead><tr>' + HD_LINE_HEAD + '</tr></thead><tbody>' +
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
function hdOpenReturn(sof, lineKey, ar) {
  if (!HD.canEdit || HD.setup) return;
  var open = HD.lines.filter(function (l) { return l.pending > 0; });
  if (!open.length) return hdToast('Nothing is pending — all items have been returned.');
  var target = lineKey ? open.filter(function (l) { return l.key === lineKey; })[0] : null;
  var sofLines = sof !== '' && sof != null ? open.filter(function (l) { return l.sof === sof; }) : [];
  var supplier = target ? target.supplier : (sofLines[0] ? sofLines[0].supplier : (HD.supplier || ''));
  if (!supplier) { var cnt = {}; open.forEach(function (l) { cnt[l.supplier] = (cnt[l.supplier] || 0) + 1; }); supplier = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; })[0]; }
  HD.ret = { supplier: supplier, sof: (sof == null ? '' : sof), ar: target ? String(target.ar_no) : (ar ? String(ar) : ''), q: '', qty: {}, focus: target ? target.key : '', groups: [] };
  hdId('hdRetDr').value = ''; hdId('hdRetDate').value = hdTodayIso(); hdId('hdRetNotes').value = ''; hdId('hdRetSearch').value = '';
  hdRetFill(); hdRetDraw(); hdModal('hdRetModal');
  setTimeout(function () { if (HD.ret && HD.ret.focus) { var el = document.querySelector('#hdRetBody input[data-key="' + HD.ret.focus + '"]'); if (el) { el.focus(); el.scrollIntoView({ block: 'center' }); } } else hdId('hdRetDr').focus(); }, 350);
}
function hdRetOpenLines() { return HD.lines.filter(function (l) { return l.pending > 0; }); }
function hdRetFill() {   // supplier + SOF + AR dropdowns
  var open = hdRetOpenLines(), sup = {}; open.forEach(function (l) { sup[l.supplier] = 1; });
  var names = Object.keys(sup).sort();
  if (names.indexOf(HD.ret.supplier) === -1) HD.ret.supplier = names[0] || '';
  hdId('hdRetSupplier').innerHTML = names.map(function (s) { return '<option value="' + hdEsc(s) + '"' + (s === HD.ret.supplier ? ' selected' : '') + '>' + hdEsc(s) + '</option>'; }).join('');
  var sofs = {}; open.filter(function (l) { return l.supplier === HD.ret.supplier; }).forEach(function (l) { sofs[l.sof] = 1; });
  var sn = Object.keys(sofs).sort(function (a, b) { return String(b).localeCompare(String(a), undefined, { numeric: true }); });
  if (HD.ret.sof !== '' && sn.indexOf(HD.ret.sof) === -1) HD.ret.sof = '';
  hdId('hdRetSof').innerHTML = '<option value="">All SOFs</option>' + sn.map(function (s) { return '<option value="' + hdEsc(s) + '"' + (s === HD.ret.sof ? ' selected' : '') + '>' + hdEsc(s || '(No SOF)') + '</option>'; }).join('');
  var ars = {};
  open.filter(function (l) { return l.supplier === HD.ret.supplier && (HD.ret.sof === '' || l.sof === HD.ret.sof); }).forEach(function (l) {
    var a = ars[l.ar_no] = ars[l.ar_no] || { ar: l.ar_no, date: l.ar_date, pend: 0 }; a.pend += l.pending;
  });
  var an = Object.keys(ars).sort(function (a, b) { return Number(b) - Number(a); });
  if (HD.ret.ar !== '' && an.indexOf(String(HD.ret.ar)) === -1) HD.ret.ar = '';
  hdId('hdRetAr').innerHTML = '<option value="">All ARs (grouped below)</option>' + an.map(function (k) {
    var a = ars[k]; return '<option value="' + hdEsc(k) + '"' + (String(HD.ret.ar) === k ? ' selected' : '') + '>AR ' + hdEsc(k) + (a.date ? ' · ' + hdEsc(hdShort(a.date)) : '') + ' · ' + hdNum(a.pend) + ' pending</option>';
  }).join('');
}
function hdRetVisible() {
  var q = HD.ret.q.toLowerCase().trim();
  return hdRetOpenLines().filter(function (l) {
    return l.supplier === HD.ret.supplier && (HD.ret.sof === '' || l.sof === HD.ret.sof) && (HD.ret.ar === '' || String(l.ar_no) === String(HD.ret.ar)) && (!q || hdLineHay(l).indexOf(q) !== -1);
  }).sort(function (a, b) { return String(b.sof).localeCompare(String(a.sof), undefined, { numeric: true }) || (Number(b.ar_no) - Number(a.ar_no)) || (a.line_no - b.line_no); });
}
function hdRetSupplierChanged() { HD.ret.supplier = hdId('hdRetSupplier').value; HD.ret.sof = ''; HD.ret.ar = ''; hdRetFill(); hdRetDraw(); }
function hdRetSofChanged() { HD.ret.sof = hdId('hdRetSof').value; HD.ret.ar = ''; hdRetFill(); hdRetDraw(); }
function hdRetArChanged() { HD.ret.ar = hdId('hdRetAr').value; hdRetDraw(); }
function hdRetSearchChanged() { HD.ret.q = hdId('hdRetSearch').value; hdRetDraw(); }
function hdRetDraw() {
  var rows = hdRetVisible(), groups = [], gi = {};
  rows.forEach(function (l) {
    var k = l.sof + '|' + l.ar_no;
    if (!(k in gi)) { gi[k] = groups.length; groups.push({ sof: l.sof, ar: l.ar_no, date: l.ar_date, lines: [] }); }
    groups[gi[k]].lines.push(l);
  });
  HD.ret.groups = groups;
  hdId('hdRetBody').innerHTML = groups.length ? groups.map(function (g, i) {
    var pend = g.lines.reduce(function (a, l) { return a + l.pending; }, 0);
    var head = '<tr class="hd-grp"><td colspan="3"><b>AR ' + hdEsc(g.ar) + '</b>' + (g.sof ? ' &nbsp;·&nbsp; SOF ' + hdEsc(g.sof) : '') + (g.date ? ' &nbsp;·&nbsp; released ' + hdEsc(hdShort(g.date)) : '') +
      ' &nbsp;·&nbsp; ' + g.lines.length + ' item' + (g.lines.length === 1 ? '' : 's') + ' &nbsp;·&nbsp; ' + hdNum(pend) + ' pending</td>' +
      '<td class="text-end"><span class="hd-grp-sel" id="hdGrpSel' + i + '"></span></td>' +
      '<td class="text-end hd-nowrap"><button type="button" class="btn btn-sm btn-success" onclick="hdRetFillGrp(' + i + ')"><i class="bi bi-check2-all"></i> Receive all of AR ' + hdEsc(g.ar) + '</button> ' +
      '<button type="button" class="btn btn-sm btn-light" onclick="hdRetClearGrp(' + i + ')">Clear</button></td></tr>';
    return head + g.lines.map(function (l) {
      var v = HD.ret.qty[l.key] != null ? HD.ret.qty[l.key] : '';
      return '<tr class="' + (Number(v) > 0 ? 'hd-picked' : '') + '"><td class="hd-desc">' + hdEsc(l.desc) + '</td>' +
        '<td class="text-end">' + hdNum(l.qty) + '</td><td class="text-end">' + hdNum(l.returned) + '</td><td class="text-end"><b>' + hdNum(l.pending) + '</b></td>' +
        '<td><div class="d-flex gap-1"><input type="number" class="form-control form-control-sm hd-qty" min="0" max="' + l.pending + '" step="any" data-key="' + hdEsc(l.key) + '" value="' + hdEsc(v) + '" oninput="hdRetQty(this)" onkeydown="hdRetKey(event, this)" placeholder="0">' +
        '<button type="button" class="btn btn-sm btn-outline-success hd-all" title="Receive the full pending qty (' + hdNum(l.pending) + ')" onclick="hdRetFillOne(this)" data-key="' + hdEsc(l.key) + '">All</button></div></td></tr>';
    }).join('');
  }).join('') : '<tr><td colspan="5" class="erp-empty text-muted">No pending items for this selection.</td></tr>';
  hdRetInfo();
}
function hdRetQty(el) {
  HD.ret.qty[el.dataset.key] = el.value; el.closest('tr').classList.toggle('hd-picked', Number(el.value) > 0); hdRetInfo();
}
function hdRetKey(ev, el) {   // Enter = jump to the next quantity box
  if (ev.key !== 'Enter') return; ev.preventDefault();
  var all = Array.prototype.slice.call(document.querySelectorAll('#hdRetBody input.hd-qty')), i = all.indexOf(el);
  if (all[i + 1]) { all[i + 1].focus(); all[i + 1].select(); }
}
function hdRetFillOne(btn) {
  var l = HD.lines.filter(function (x) { return x.key === btn.dataset.key; })[0]; if (!l) return;
  HD.ret.qty[l.key] = String(l.pending);
  var inp = btn.parentNode.querySelector('input'); inp.value = l.pending; hdRetQty(inp);
}
function hdRetFillGrp(i) { var g = HD.ret.groups[i]; if (!g) return; g.lines.forEach(function (l) { HD.ret.qty[l.key] = String(l.pending); }); hdRetDraw(); }
function hdRetClearGrp(i) { var g = HD.ret.groups[i]; if (!g) return; g.lines.forEach(function (l) { delete HD.ret.qty[l.key]; }); hdRetDraw(); }
function hdRetClearAll() { HD.ret.qty = {}; hdRetDraw(); }
function hdRetInfo() {
  var byKey = {}, perAr = {}, order = [], n = 0, pcs = 0;
  HD.lines.forEach(function (l) { byKey[l.key] = l; });
  Object.keys(HD.ret.qty).forEach(function (k) {
    var v = Number(HD.ret.qty[k]), l = byKey[k]; if (!(v > 0) || !l) return;
    var a = perAr[l.ar_no]; if (!a) { a = perAr[l.ar_no] = { items: 0, pcs: 0 }; order.push(l.ar_no); }
    a.items++; a.pcs += v; n++; pcs += v;
  });
  order.sort(function (a, b) { return Number(a) - Number(b); });
  var el = hdId('hdRetInfo');
  if (!n) { el.className = 'hd-sum'; el.innerHTML = 'Nothing entered yet. Type a quantity, or press <b>All</b> on an item.'; }
  else {
    el.className = 'hd-sum hd-sum-on';
    el.innerHTML = '<div class="mb-1"><b>This DR will record ' + n + ' item' + (n === 1 ? '' : 's') + ' · ' + hdNum(pcs) + ' pcs</b></div>' +
      order.map(function (k) { var a = perAr[k]; return '<span class="hd-sum-ar">AR ' + hdEsc(k) + ': ' + a.items + ' item' + (a.items === 1 ? '' : 's') + ', ' + hdNum(a.pcs) + ' pcs</span>'; }).join('');
  }
  (HD.ret.groups || []).forEach(function (g, i) {
    var c = 0, p = 0; g.lines.forEach(function (l) { var v = Number(HD.ret.qty[l.key]); if (v > 0) { c++; p += v; } });
    var s = hdId('hdGrpSel' + i); if (s) s.textContent = c ? c + ' item' + (c === 1 ? '' : 's') + ' · ' + hdNum(p) + ' pcs entered' : '';
  });
}
async function hdRetSave() {
  if (!HD.canEdit || !HD.ret) return;
  var dr = hdNorm(hdId('hdRetDr').value), date = hdId('hdRetDate').value, notes = hdNorm(hdId('hdRetNotes').value);
  if (!dr) return hdToast('Enter the DR No. (Delivery Receipt No.) first.');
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
    rows.push({ ar_no: Number(l.ar_no), line_no: l.line_no, item_desc: l.desc.slice(0, 500), dr_no: dr, qty: v, date_received: date, remarks: notes || null, created_by: hdUser() });
  });
  if (bad) return hdToast(bad);
  if (!rows.length) return hdToast('Enter a returned quantity for at least one item.');
  var btn = hdId('hdRetSaveBtn'); btn.disabled = true;
  try {
    var res = await erpFetch('erp_hotdip_returns', '', { method: 'POST', body: rows });
    if (!res || res.length !== rows.length) throw new Error('Only ' + (res ? res.length : 0) + ' of ' + rows.length + ' entries were saved. Please refresh and check.');
    var pcs = rows.reduce(function (a, r) { return a + r.qty; }, 0);
    hdModal('hdRetModal', false); HD.ret = null;
    hdToast('DR ' + dr + ' saved — ' + rows.length + ' item' + (rows.length === 1 ? '' : 's') + ', ' + hdNum(pcs) + ' pcs returned');
    await hdLoad();
  } catch (e) { console.error('[HD] return', e); hdToast('Failed: ' + hdErr(e)); }
  finally { btn.disabled = false; }
}

// ═══════════════ VOID A DR (one entry, or every entry of a DR) ═══════════════
function hdOpenVoid(ids) {
  ids = (Array.isArray(ids) ? ids : [ids]).map(String);
  var rs = HD.rets.filter(function (x) { return ids.indexOf(String(x.id)) !== -1 && x.status !== 'VOID'; }); if (!rs.length) return;
  HD.voidIds = rs.map(function (r) { return r.id; });
  var pcs = rs.reduce(function (a, r) { return a + (Number(r.qty) || 0); }, 0);
  hdId('hdVoidInfo').innerHTML = rs.length === 1
    ? 'Void <b>DR ' + hdEsc(rs[0].dr_no) + '</b> — ' + hdNum(rs[0].qty) + ' pcs received ' + hdEsc(hdFmt(rs[0].date_received)) + ' (AR ' + hdEsc(rs[0].ar_no) + ')?'
    : 'Void <b>DR ' + hdEsc(rs[0].dr_no) + '</b> — ' + rs.length + ' items, ' + hdNum(pcs) + ' pcs received ' + hdEsc(hdFmt(rs[0].date_received)) + '?';
  hdId('hdVoidInfo').innerHTML += '<br><span class="text-muted small">The items go back to Pending. The entry is kept in history, not deleted.</span>';
  hdId('hdVoidReason').value = ''; hdModal('hdVoidModal');
}
async function hdVoidGo() {
  var reason = hdNorm(hdId('hdVoidReason').value);
  if (!reason) return hdToast('Enter the reason for voiding.');
  if (!HD.voidIds.length) return;
  try {
    var res = await erpFetch('erp_hotdip_returns', 'id=in.(' + HD.voidIds.join(',') + ')&status=eq.ACTIVE',
      { method: 'PATCH', body: { status: 'VOID', void_reason: reason, voided_by: hdUser(), voided_at: new Date().toISOString() } });
    if (!res || res.length !== HD.voidIds.length) throw new Error('Only ' + (res ? res.length : 0) + ' of ' + HD.voidIds.length + ' entries were voided. Please refresh and check.');
    hdModal('hdVoidModal', false); hdToast(HD.voidIds.length === 1 ? 'DR entry voided' : 'DR voided (' + HD.voidIds.length + ' items)'); HD.voidIds = []; await hdLoad();
  } catch (e) { console.error('[HD] void', e); hdToast('Failed: ' + hdErr(e)); }
}

// ═══════════════ EDIT A DR (one entry, or the DR No. / date of a whole DR) ═══════════════
function hdOpenEdit(mode, ids) {
  ids = (Array.isArray(ids) ? ids : [ids]).map(String);
  var rs = HD.rets.filter(function (x) { return ids.indexOf(String(x.id)) !== -1 && x.status !== 'VOID'; }); if (!rs.length) return;
  HD.edit = { mode: mode, ids: rs.map(function (r) { return r.id; }) };
  var r0 = rs[0], one = mode === 'entry';
  hdId('hdEdInfo').innerHTML = one ? 'Edit this DR entry — AR <b>' + hdEsc(r0.ar_no) + '</b> · ' + hdEsc(String(r0.item_desc || '').slice(0, 80))
                                   : 'Edit <b>DR ' + hdEsc(r0.dr_no) + '</b> — the new DR No. and date apply to all <b>' + rs.length + '</b> item' + (rs.length === 1 ? '' : 's') + ' on this DR.';
  hdId('hdEdDr').value = r0.dr_no || ''; hdId('hdEdDate').value = String(r0.date_received || '').slice(0, 10);
  hdId('hdEdQty').value = one ? r0.qty : ''; hdId('hdEdNotes').value = one ? (r0.remarks || '') : '';
  hdId('hdEdQtyWrap').style.display = one ? '' : 'none'; hdId('hdEdNotesWrap').style.display = one ? '' : 'none';
  hdModal('hdEditModal'); setTimeout(function () { hdId('hdEdDr').focus(); }, 350);
}
async function hdEditSave() {
  if (!HD.canEdit || !HD.edit) return;
  var dr = hdNorm(hdId('hdEdDr').value), date = hdId('hdEdDate').value, one = HD.edit.mode === 'entry';
  if (!dr) return hdToast('Enter the DR No.');
  if (!date) return hdToast('Enter the date received.');
  if (date > hdTodayIso()) return hdToast('Date received cannot be in the future.');
  var body = { dr_no: dr, date_received: date, edited_by: hdUser(), edited_at: new Date().toISOString() };
  if (one) {
    var r = HD.rets.filter(function (x) { return String(x.id) === String(HD.edit.ids[0]); })[0], qty = Number(hdId('hdEdQty').value);
    var l = HD.lines.filter(function (x) { return String(x.ar_no) === String(r.ar_no) && x.line_no === Number(r.line_no); })[0];
    if (!qty || qty <= 0) return hdToast('Enter a returned quantity greater than 0.');
    if (l) { var max = l.qty - (l.returned - (Number(r.qty) || 0)); if (qty > max + 1e-9) return hdToast('Quantity cannot be more than ' + hdNum(max) + ' (sent ' + hdNum(l.qty) + ', other returns ' + hdNum(l.returned - (Number(r.qty) || 0)) + ').'); }
    body.qty = qty; body.remarks = hdNorm(hdId('hdEdNotes').value) || null;
  }
  try {
    var res = await erpFetch('erp_hotdip_returns', 'id=in.(' + HD.edit.ids.join(',') + ')&status=eq.ACTIVE', { method: 'PATCH', body: body });
    if (!res || res.length !== HD.edit.ids.length) throw new Error('Only ' + (res ? res.length : 0) + ' of ' + HD.edit.ids.length + ' entries were updated. Please refresh and check.');
    hdModal('hdEditModal', false); HD.edit = null; hdToast('DR ' + dr + ' updated'); await hdLoad();
  } catch (e) { console.error('[HD] edit', e); hdToast('Failed: ' + hdErr(e)); }
}

// ═══════════════ ROW PANEL: click any row for its details and actions ═══════════════
function hdRowClick(ev, kind, key) {
  if (ev && ev.target && ev.target.closest && ev.target.closest('button, a, select, input, textarea, label')) return;   // the row's own buttons keep their job
  hdOpenAct(kind, key);
}
function hdKv(label, val) { return '<div class="hd-kv"><span>' + label + '</span><b>' + val + '</b></div>'; }
function hdActGo(fn) {   // close the panel, and open the next dialog only after it is fully closed (fallback timer if the event never fires)
  var el = hdId('hdActModal'), done = false;
  var run = function () { if (done) return; done = true; el.removeEventListener('hidden.bs.modal', run); fn(); };
  el.addEventListener('hidden.bs.modal', run); hdModal('hdActModal', false); setTimeout(run, 700);
}
function hdActRun(el) {   // buttons inside the panel
  var a = el.dataset.a, v = el.dataset.v || '', ids = (el.dataset.ids || '').split(',').filter(Boolean);
  if (a === 'return') hdActGo(function () { hdOpenReturn(el.dataset.sof || '', v); });
  else if (a === 'returnar') hdActGo(function () { hdOpenReturn(el.dataset.sof || '', '', v); });
  else if (a === 'pt') hdActGo(function () { hdOpenPt(v); });
  else if (a === 'edit') hdActGo(function () { hdOpenEdit('entry', ids); });
  else if (a === 'editdr') hdActGo(function () { hdOpenEdit('group', ids); });
  else if (a === 'void') hdActGo(function () { hdOpenVoid(ids); });
}
function hdOpenAct(kind, key) {
  var html = '', title = '', foot = '', can = HD.canEdit && !HD.setup;
  if (kind === 'line') {
    var l = HD.lines.filter(function (x) { return x.key === key; })[0]; if (!l) return;
    var all = HD.rets.filter(function (r) { return String(r.ar_no) === String(l.ar_no) && Number(r.line_no) === l.line_no; }).sort(function (a, b) { return a.id - b.id; });
    title = 'AR ' + l.ar_no + ' · item ' + l.line_no;
    html = '<div class="hd-act-desc">' + hdEsc(l.desc) + '</div><div class="hd-kvs">' +
      hdKv('SOF', hdEsc(l.sof || '—') + (l.client ? '<small>' + hdEsc(l.client) + '</small>' : '')) + hdKv('Supplier', hdEsc(l.supplier)) +
      hdKv('PT No.', l.pt && l.pt.pt_no ? hdEsc(l.pt.pt_no) + (l.pt.pt_date ? '<small>' + hdEsc(hdFmt(l.pt.pt_date)) + '</small>' : '') : '—') +
      hdKv('Date Delivered', hdEsc(hdFmt(l.ar_date) || '—')) + hdKv('Sent', hdNum(l.qty) + (l.unit ? ' ' + hdEsc(l.unit) : '')) + hdKv('Returned', hdNum(l.returned)) +
      hdKv('Pending', hdNum(l.pending)) + hdKv(l.pending > 0 ? 'Days at supplier' : 'Turnaround', (l.pending > 0 ? l.daysOut : l.tat) == null ? '—' : (l.pending > 0 ? l.daysOut : l.tat) + ' days') + hdKv('Status', hdBadge(l.status)) + '</div>' +
      '<h6 class="hd-act-h">Deliveries from supplier (DR)</h6>';
    html += all.length ? '<div class="erp-table-wrap"><table class="erp-table hd-sub"><thead><tr><th>DR No.</th><th>Date Received</th><th class="text-end">Qty</th><th>Recorded by</th><th>Remarks</th><th></th></tr></thead><tbody>' +
      all.map(function (r) {
        var v = r.status === 'VOID';
        return '<tr class="' + (v ? 'hd-voided' : '') + '"><td><b>' + hdEsc(r.dr_no) + '</b></td><td>' + hdEsc(hdFmt(r.date_received)) + '</td><td class="text-end">' + hdNum(r.qty) + '</td>' +
          '<td>' + hdEsc(r.created_by || '') + (r.edited_by ? '<div class="small text-muted">edited by ' + hdEsc(r.edited_by) + '</div>' : '') + '</td>' +
          '<td>' + (v ? 'VOID: ' + hdEsc(r.void_reason || '') + ' (' + hdEsc(r.voided_by || '') + ')' : hdEsc(r.remarks || '')) + '</td><td class="text-end hd-nowrap">' +
          (can && !v ? '<button type="button" class="btn btn-sm btn-outline-secondary hd-act" data-a="edit" data-ids="' + r.id + '" onclick="hdActRun(this)"><i class="bi bi-pencil"></i> Edit</button> <button type="button" class="btn btn-sm btn-outline-danger hd-act" data-a="void" data-ids="' + r.id + '" onclick="hdActRun(this)"><i class="bi bi-x-circle"></i> Void</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="text-muted small">No delivery received from the supplier yet.</div>';
    if (can) foot = (l.pending > 0 ? '<button type="button" class="btn btn-primary" data-a="return" data-sof="' + hdEsc(l.sof) + '" data-v="' + hdEsc(l.key) + '" onclick="hdActRun(this)"><i class="bi bi-box-arrow-in-down"></i> Record Return (DR)</button> ' : '') +
      '<button type="button" class="btn btn-outline-secondary" data-a="pt" data-v="' + l.ar_no + '" onclick="hdActRun(this)"><i class="bi bi-arrow-left-right"></i> ' + (l.pt && l.pt.pt_no ? 'Edit' : 'Add') + ' PT No.</button>';
  } else {
    var lines = HD.lines.filter(function (x) { return x.sof === key; }); if (!lines.length) return;
    var g = hdGroup(lines)[0], arMap = {}, drMap = {}, drOrder = [];
    lines.forEach(function (l) {
      var a = arMap[l.ar_no] = arMap[l.ar_no] || { ar_no: l.ar_no, supplier: l.supplier, date: l.ar_date, pt: l.pt, n: 0, sent: 0, ret: 0, pend: 0 };
      a.n++; a.sent += l.qty; a.ret += l.returned; a.pend += l.pending;
      l.rets.forEach(function (r) {
        var k = r.dr_no + '|' + String(r.date_received).slice(0, 10), d = drMap[k];
        if (!d) { d = drMap[k] = { dr: r.dr_no, date: String(r.date_received).slice(0, 10), ids: [], items: 0, pcs: 0, by: r.created_by }; drOrder.push(d); }
        d.ids.push(r.id); d.items++; d.pcs += Number(r.qty) || 0;
      });
    });
    title = 'SOF ' + (g.sof || '—') + (g.client ? ' · ' + g.client : '');
    html = '<div class="hd-kvs">' + hdKv('Supplier', hdEsc(Object.keys(g.suppliers).sort().join(', '))) + hdKv('Date Delivered', hdEsc(hdRange(g.from, g.to) || '—')) +
      hdKv('Last Received', hdEsc(g.last ? hdFmt(g.last) : '—')) + hdKv('Sent', hdNum(g.sent)) + hdKv('Returned', hdNum(g.returned)) + hdKv('Pending', hdNum(g.pending)) +
      hdKv('Oldest pending', g.pending > 0 && g.oldest != null ? g.oldest + ' days' : '—') + hdKv('Progress', g.pct + '%') + hdKv('Status', hdBadge(g.status)) + '</div>' +
      '<h6 class="hd-act-h">Released to supplier (AR)</h6><div class="erp-table-wrap"><table class="erp-table hd-sub"><thead><tr><th>AR No.</th><th>Supplier</th><th>Date Delivered</th><th>PT No.</th><th class="text-end">Items</th><th class="text-end">Sent</th><th class="text-end">Returned</th><th class="text-end">Pending</th><th></th></tr></thead><tbody>' +
      Object.keys(arMap).sort(function (a, b) { return Number(b) - Number(a); }).map(function (k) {
        var a = arMap[k], has = a.pt && a.pt.pt_no;
        return '<tr><td><b>' + hdEsc(a.ar_no) + '</b></td><td>' + hdEsc(a.supplier) + '</td><td>' + hdEsc(hdFmt(a.date)) + '</td><td>' + (has ? hdEsc(a.pt.pt_no) : '—') + '</td><td class="text-end">' + a.n + '</td><td class="text-end">' + hdNum(a.sent) + '</td><td class="text-end">' + hdNum(a.ret) + '</td><td class="text-end"><b>' + hdNum(a.pend) + '</b></td><td class="text-end">' +
          (can ? (a.pend > 0 ? '<button type="button" class="btn btn-sm btn-primary hd-act" data-a="returnar" data-sof="' + hdEsc(g.sof) + '" data-v="' + a.ar_no + '" onclick="hdActRun(this)"><i class="bi bi-box-arrow-in-down"></i> Record Return</button> ' : '') + '<button type="button" class="btn btn-sm btn-outline-secondary hd-act" data-a="pt" data-v="' + a.ar_no + '" onclick="hdActRun(this)"><i class="bi bi-arrow-left-right"></i> ' + (has ? 'Edit' : 'Add') + ' PT</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div><h6 class="hd-act-h">Deliveries from supplier (DR)</h6>';
    html += drOrder.length ? '<div class="erp-table-wrap"><table class="erp-table hd-sub"><thead><tr><th>DR No.</th><th>Date Received</th><th class="text-end">Items</th><th class="text-end">Pcs</th><th>Recorded by</th><th></th></tr></thead><tbody>' +
      drOrder.map(function (d) {
        return '<tr><td><b>' + hdEsc(d.dr) + '</b></td><td>' + hdEsc(hdFmt(d.date)) + '</td><td class="text-end">' + d.items + '</td><td class="text-end">' + hdNum(d.pcs) + '</td><td>' + hdEsc(d.by || '') + '</td><td class="text-end hd-nowrap">' +
          (can ? '<button type="button" class="btn btn-sm btn-outline-secondary hd-act" data-a="editdr" data-ids="' + d.ids.join(',') + '" onclick="hdActRun(this)"><i class="bi bi-pencil"></i> Edit DR</button> <button type="button" class="btn btn-sm btn-outline-danger hd-act" data-a="void" data-ids="' + d.ids.join(',') + '" onclick="hdActRun(this)"><i class="bi bi-x-circle"></i> Void DR</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="small text-muted mt-1">To change the quantity of one item, click that item’s row and choose Edit.</div>' : '<div class="text-muted small">No delivery received from the supplier yet.</div>';
    if (can && g.pending > 0) foot = '<button type="button" class="btn btn-primary" data-a="return" data-sof="' + hdEsc(g.sof) + '" data-v="" onclick="hdActRun(this)"><i class="bi bi-box-arrow-in-down"></i> Record Return (all ARs of this SOF)</button>';
  }
  hdId('hdActTitle').textContent = title; hdId('hdActBody').innerHTML = html; hdId('hdActFoot').innerHTML = foot;
  hdModal('hdActModal');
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

// ═══════════════ EXPORT ═══════════════
function hdCsv(rows) { return '\ufeff' + rows.map(function (r) { return r.map(function (c) { c = String(c == null ? '' : c); return /[",\n\r]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\r\n'); }
function hdDownload(name, text) {
  var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(a.href); }, 500);
}
function hdExport() {
  var r = hdCompute(), rows;
  if (HD.view === 'sof') {
    rows = [['SOF No.', 'Client', 'Supplier(s)', 'AR No(s).', 'Date Delivered (first)', 'Date Delivered (last)', 'Sent', 'Returned', 'Pending', '% Returned', 'Oldest Pending (days)', 'Last Received', 'Status']];
    r.sofs.forEach(function (g) { rows.push([g.sof, g.client, Object.keys(g.suppliers).sort().join(' / '), Object.keys(g.ars).sort(function (a, b) { return Number(a) - Number(b); }).join(' / '), g.from, g.to, g.sent, g.returned, g.pending, g.pct, g.oldest == null ? '' : g.oldest, g.last, HD_STATUS[g.status].t]); });
  } else {
    rows = [['SOF No.', 'Client', 'AR No.', 'PT No.', 'PT Date', 'Item Description', 'Supplier', 'Sent', 'Unit', 'Date Delivered', 'Returned', 'Pending', 'Days at Supplier', 'Turnaround (days)', 'DR No.', 'Date Received (last)', 'Status']];
    r.items.forEach(function (l) { rows.push([l.sof, l.client, l.ar_no, l.pt ? l.pt.pt_no || '' : '', l.pt && l.pt.pt_date ? l.pt.pt_date : '', l.desc, l.supplier, l.qty, l.unit, l.ar_date, l.returned, l.pending,
      l.daysOut == null ? '' : l.daysOut, l.tat == null ? '' : l.tat, l.rets.map(function (x) { return x.dr_no + ' (' + x.qty + ')'; }).join('; '), l.last, HD_STATUS[l.status].t]); });
  }
  hdDownload('hot-dipped-' + (HD.view === 'sof' ? 'by-sof' : 'items') + '-' + hdTodayIso() + '.csv', hdCsv(rows));
}
