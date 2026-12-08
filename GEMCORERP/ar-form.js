// ============================================================
// GEMCOR ERP — AR (Acknowledgement Receipt) monitoring + form (v1.0)
//   erp_ar_forms / erp_ar_lines / erp_ar_settings / erp_ar_log        (see SQL/ar-form.sql)
// • Ang AR No. ay ibinibigay ng DATABASE (erp_ar_create) — atomic, walang magkapareho kahit dalawang user ang sabay mag-save
// • Void lang (hindi burahin) para walang butas / walang reuse sa series; bawat create/edit/void ay nasa log
// • MONITORING ONLY — hindi ginagalaw ang stock, item cost, ledger o anumang transaksyon
// ============================================================

var AR_FORMS = 'erp_ar_forms', AR_SET = 'erp_ar_settings', AR_CNT = 'erp_ar_counter', AR_LOG = 'erp_ar_log';
var AR_UNITS = ['PCS', 'SETS', 'PAIRS', 'BOX', 'ROLL', 'LOT', 'KG', 'METERS', 'UNIT'];
var AR = { joId: 0, joTimer: null, sug: null, forms: [], st: null, year: new Date().getFullYear(), tab: 'ar', canEdit: false, user: '', full: '', role: '',
           rec: null, lines: [], snap: '', loadId: 0, next: null, pm: {}, draft: null, voidId: null, catTimer: null, prevTimer: null };

function arId(id) { return document.getElementById(id); }
function arEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function arNorm(s) { return String(s || '').trim().replace(/\s+/g, ' '); }
function arUser() { return localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || ''; }
function arIsAdmin() { try { return localStorage.getItem('ivm_isAdmin') === 'true'; } catch (e) { return false; } }
function arToday() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function arFmt(iso) { return typeof arpDate === 'function' ? arpDate(iso) : (iso || ''); }
function arNum(n) { return n == null || n === '' ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 }); }
function arSorted(lines) { return (lines || []).slice().sort(function (a, b) { return (a.line_no || 0) - (b.line_no || 0); }); }
function arYearOf(f) { return f.ar_date ? Number(String(f.ar_date).slice(0, 4)) : new Date().getFullYear(); }
function arToast(msg) {
  var el = arId('erpToast'); if (!el) return alert(msg);
  arId('erpToastBody').textContent = msg;
  try { bootstrap.Toast.getOrCreateInstance(el, { delay: 3500 }).show(); } catch (e) { alert(msg); }
}
function arModal(id, show) { var m = bootstrap.Modal.getOrCreateInstance(arId(id)); show === false ? m.hide() : m.show(); }
function arErr(e) { var m = String(e && e.message || e); var x = /"message":"([^"]+)"/.exec(m); return x ? x[1] : m; }

document.addEventListener('DOMContentLoaded', function () {
  AR.role = (localStorage.getItem('ivm_userRole') || '').toLowerCase();
  AR.user = localStorage.getItem('ivm_username') || ''; AR.full = localStorage.getItem('ivm_userFullname') || AR.user;
  AR.canEdit = AR.role === 'warehouse' || AR.role === 'management' || (arIsAdmin() && AR.role !== 'dev');
  if (!AR.canEdit) document.body.classList.add('ar-readonly');
  AR.st = arpDefaults();
  arHealth(); arLoad();
});
async function arHealth() {
  var badge = arId('erpHealthBadge'); if (!badge) return;
  var text = arId('erpHealthText'), dot = badge.querySelector('.dot');
  try { var r = await erpHealthCheck(); if (r.success) { dot.className = 'dot dot-ok'; text.textContent = 'Connected (' + r.latency + 'ms)'; } else { dot.className = 'dot dot-error'; text.textContent = 'Offline'; } }
  catch (e) { dot.className = 'dot dot-error'; text.textContent = 'Error'; }
}

// ═══════════════ LOAD ═══════════════
async function arLoad() {
  var my = ++AR.loadId, setup = arId('arSetup');
  try {
    var forms = await erpFetchAll(AR_FORMS, 'select=*,erp_ar_lines(*)&is_deleted=eq.false&order=id.desc');
    var set = [], cnt = [];
    try { set = await erpFetch(AR_SET, 'select=key,value&key=eq.layout') || []; } catch (e) { console.warn('[AR] settings', e); }
    try { cnt = await erpFetch(AR_CNT, 'select=last_no&id=eq.1') || []; } catch (e) { console.warn('[AR] counter', e); }
    if (my !== AR.loadId) return;
    AR.forms = (forms || []).map(function (f) { f.erp_ar_lines = arSorted(f.erp_ar_lines); return f; });
    AR.forms.sort(function (a, b) { return (b.ar_no || 0) - (a.ar_no || 0); });
    AR.st = arpMerge(set[0] && set[0].value);
    AR.next = cnt[0] ? Number(cnt[0].last_no) + 1 : null;
    setup.style.display = 'none';
    arBuildYears(); arRender();
  } catch (e) {
    console.error('[AR]', e);
    var msg = String(e && e.message || e), needSql = /erp_ar|42P01|PGRST|404|relation/i.test(msg);
    setup.style.display = '';
    setup.innerHTML = '<i class="bi bi-exclamation-triangle-fill me-1"></i><b>' + (needSql ? 'Setup needed' : 'Could not load') + '</b> — ' +
      (needSql ? 'Patakbuhin ang <code>SQL/ar-form.sql</code> sa Supabase SQL Editor (isang beses), tapos i-refresh.' : arEsc(msg));
    arId('arBody').innerHTML = '<tr><td colspan="10" class="erp-empty text-danger">Could not load AR.</td></tr>';
    arId('arItemBody').innerHTML = '<tr><td colspan="9" class="erp-empty text-danger">Could not load AR.</td></tr>';
  }
}
function arBuildYears() {
  var ys = {}; ys[new Date().getFullYear()] = 1; AR.forms.forEach(function (f) { ys[arYearOf(f)] = 1; });
  var list = Object.keys(ys).map(Number).sort(function (a, b) { return b - a; }), sel = arId('arYear');
  if (list.indexOf(AR.year) === -1) AR.year = list[0];
  sel.innerHTML = list.map(function (y) { return '<option value="' + y + '"' + (y === AR.year ? ' selected' : '') + '>' + y + '</option>'; }).join('');
}
function arSetYear() { AR.year = Number(arId('arYear').value); arRender(); }
function arSetTab(t) {
  AR.tab = t; arId('arPane_ar').style.display = t === 'ar' ? '' : 'none'; arId('arPane_items').style.display = t === 'items' ? '' : 'none';
  arId('arTab_ar').classList.toggle('active', t === 'ar'); arId('arTab_items').classList.toggle('active', t === 'items'); arRender();
}
function arClearFilters() { arId('arSearch').value = ''; arId('arStatus').value = ''; arId('arFrom').value = ''; arId('arTo').value = ''; arRender(); }

// ═══════════════ LIST ═══════════════
function arHay(f) {
  var parts = [f.ar_no, f.to_name, f.jo_no, f.sof_no, f.client_name, f.purpose, f.notes];
  Object.keys(f.extra || {}).forEach(function (k) { parts.push(f.extra[k]); });
  (f.erp_ar_lines || []).forEach(function (l) { parts.push(l.description, l.item_code, l.remarks, l.internal); });
  return parts.join(' ').toLowerCase();
}
function arFiltered() {
  var q = arNorm(arId('arSearch').value).toLowerCase(), stt = arId('arStatus').value, from = arId('arFrom').value, to = arId('arTo').value;
  return AR.forms.filter(function (f) {
    if (arYearOf(f) !== AR.year) return false;
    if (stt && f.status !== stt) return false;
    if (from && (f.ar_date || '') < from) return false;
    if (to && (f.ar_date || '') > to) return false;
    return !q || arHay(f).indexOf(q) !== -1;
  });
}
function arChips(lines) {
  if (!lines.length) return '<span class="text-muted small">—</span>';
  var out = lines.slice(0, 3).map(function (l) { var d = String(l.description || '').split('\n')[0]; return '<span class="ar-chip" title="' + arEsc(l.description) + '">' + arEsc(d) + (l.qty != null ? ' ×' + arEsc(arNum(l.qty)) : '') + '</span>'; }).join('');
  return out + (lines.length > 3 ? '<span class="ar-chip more">+' + (lines.length - 3) + ' more</span>' : '');
}
function arRender() {
  var yearForms = AR.forms.filter(function (f) { return arYearOf(f) === AR.year && f.status !== 'VOID'; });
  var mo = arToday().slice(0, 7), nowY = new Date().getFullYear();
  var monthForms = AR.forms.filter(function (f) { return f.status !== 'VOID' && String(f.ar_date || '').slice(0, 7) === mo; });
  var lines = 0; yearForms.forEach(function (f) { lines += (f.erp_ar_lines || []).length; });
  var voids = AR.forms.filter(function (f) { return arYearOf(f) === AR.year && f.status === 'VOID'; }).length;
  arId('arKpiYear').textContent = yearForms.length; arId('arKpiYearSub').textContent = AR.year + (voids ? ' · ' + voids + ' void' : '');
  arId('arKpiMonth').textContent = monthForms.length; arId('arKpiMonthSub').textContent = new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' });
  arId('arKpiLines').textContent = lines; arId('arKpiLinesSub').textContent = 'Active AR, ' + AR.year;
  arId('arKpiNext').textContent = AR.next != null ? AR.next : '—'; arId('arKpiNextSub').textContent = AR.year === nowY ? 'Auto-generated pagka-save' : 'Auto-generated';
  var rows = arFiltered();
  if (AR.tab === 'ar') arRenderList(rows); else arRenderItems(rows);
}
function arRenderList(rows) {
  arId('arCount').textContent = rows.length;
  var body = arId('arBody'), can = AR.canEdit;
  if (!rows.length) { body.innerHTML = '<tr><td colspan="10" class="erp-empty">Walang AR na tumugma.</td></tr>'; return; }
  body.innerHTML = rows.slice(0, 600).map(function (f) {
    var v = f.status === 'VOID';
    return '<tr class="' + (v ? 'ar-voidrow' : '') + '" onclick="arOpenForm(' + f.id + ')"><td class="ar-no">' + arEsc(f.ar_no) + '</td><td class="text-nowrap">' + arEsc(arFmt(f.ar_date)) + '</td>' +
      '<td>' + arEsc(f.to_name || '') + '</td><td>' + arEsc(f.jo_no || '') + '</td><td>' + arEsc(f.sof_no || '') + '</td><td>' + arEsc(f.client_name || '') + '</td><td>' + arEsc(f.purpose || '') + '</td>' +
      '<td>' + arChips(f.erp_ar_lines || []) + '</td><td><span class="ar-st ' + f.status + '" title="' + arEsc(v ? (f.void_reason || '') : '') + '">' + f.status + '</span></td>' +
      '<td class="text-center text-nowrap" onclick="event.stopPropagation()">' +
        '<button class="btn btn-sm btn-outline-secondary" title="Print (2 copies)" onclick="arPrintRow(' + f.id + ')"><i class="bi bi-printer"></i></button>' +
        (can && !v ? ' <button class="btn btn-sm btn-outline-danger" title="Void" onclick="arVoidRow(' + f.id + ')"><i class="bi bi-slash-circle"></i></button>' : '') + '</td></tr>';
  }).join('') + (rows.length > 600 ? '<tr><td colspan="10" class="erp-empty text-muted">Showing the first 600 — use the search box.</td></tr>' : '');
}
function arItemRows(rows) {   // katumbas ng "AR Summary" sheet — walang VOID
  var out = [];
  rows.forEach(function (f) {
    if (f.status === 'VOID') return;
    (f.erp_ar_lines || []).forEach(function (l, i) { out.push({ f: f, l: l, no: l.item_no || String(l.line_no || i + 1) }); });
  });
  return out;
}
function arRenderItems(rows) {
  var items = arItemRows(rows); arId('arItemCount').textContent = items.length;
  var body = arId('arItemBody');
  if (!items.length) { body.innerHTML = '<tr><td colspan="9" class="erp-empty">Walang item na tumugma.</td></tr>'; return; }
  body.innerHTML = items.slice(0, 1500).map(function (x) {
    return '<tr onclick="arOpenForm(' + x.f.id + ')"><td class="ar-no">' + arEsc(x.f.ar_no) + '</td><td class="text-nowrap">' + arEsc(arFmt(x.f.ar_date)) + '</td><td>' + arEsc(x.f.to_name || '') + '</td>' +
      '<td>' + arEsc(x.f.jo_no || '') + '</td><td>' + arEsc(x.f.sof_no || '') + '</td><td>' + arEsc(x.no) + '</td><td style="white-space:pre-line">' + arEsc(x.l.description || '') + '</td><td>' + arEsc(x.l.unit || '') + '</td><td class="num">' + arEsc(arNum(x.l.qty)) + '</td></tr>';
  }).join('') + (items.length > 1500 ? '<tr><td colspan="9" class="erp-empty text-muted">Showing the first 1500 — use the filters.</td></tr>' : '');
}
function arCsv(rows) { return '\ufeff' + rows.map(function (r) { return r.map(function (c) { c = String(c == null ? '' : c); return /[",\n\r]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\r\n'); }
function arDownload(name, text) {
  var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function arExport() {
  var rows = arFiltered(), out;
  if (AR.tab === 'ar') {
    out = [['AR No.', 'Date', 'To', 'JO No.', 'SOF No.', 'Client Name', 'Purpose', 'Items', 'Status', 'Void Reason']];
    rows.forEach(function (f) { out.push([f.ar_no, f.ar_date, f.to_name, f.jo_no, f.sof_no, f.client_name, f.purpose, (f.erp_ar_lines || []).map(function (l) { return String(l.description || '').replace(/\s*\n\s*/g, ' ') + ' x' + arNum(l.qty) + ' ' + (l.unit || ''); }).join(' | '), f.status, f.void_reason]); });
    arDownload('AR-monitoring-' + AR.year + '.csv', arCsv(out));
  } else {
    out = [['AR No.', 'Date', 'Supplier (To)', 'JO No.', 'SOF No.', 'Item No.', 'Item Description', 'Unit', 'Qty']];
    arItemRows(rows).forEach(function (x) { out.push([x.f.ar_no, x.f.ar_date, x.f.to_name, x.f.jo_no, x.f.sof_no, x.no, String(x.l.description || '').replace(/\s*\n\s*/g, ' '), x.l.unit, x.l.qty]); });
    arDownload('AR-item-summary-' + AR.year + '.csv', arCsv(out));
  }
}

// ═══════════════ AR MODAL ═══════════════
function arBlankLine() { return { item_no: '', item_code: null, description: '', qty: 1, unit: '', remarks: '', internal: '' }; }
function arFindForm(id) { return AR.forms.filter(function (x) { return Number(x.id) === Number(id); })[0]; }
function arColFor(span) { return 'col-md-' + Math.max(3, Math.min(12, span)); }
function arOpenForm(id) {
  var r = id ? arFindForm(id) : null; if (id && !r) return;
  var st = AR.st; AR.rec = r || null;
  arId('arTitle').textContent = r ? 'AR ' + r.ar_no + (r.status === 'VOID' ? ' — VOID' : '') : 'New AR';
  var locked = !AR.canEdit || (r && r.status === 'VOID');
  arId('arModal').classList.toggle('ar-locked', !!locked);
  var html = '<div class="col-md-3"><label class="form-label small fw-bold">AR No.</label><input type="text" id="arNoBox" class="form-control" readonly value="' + (r ? arEsc(r.ar_no) : '') + '" placeholder="' + (AR.next != null ? 'Auto — susunod: ' + AR.next : 'Auto') + '"></div>' +
    '<div class="col-md-3"><label class="form-label small fw-bold" for="arDate">' + arEsc(st.dateLabel || 'Date') + '</label><input type="date" id="arDate" class="form-control" value="' + arEsc(r ? (r.ar_date || '') : arToday()) + '"></div>';
  st.fields.filter(function (f) { return f.show; }).forEach(function (f) {
    var isX = f.key.indexOf('x_') === 0, v = r ? (isX ? (r.extra || {})[f.key] : r[f.key]) : '';
    var list = f.key === 'to_name' ? ' list="arToList"' : f.key === 'client_name' ? ' list="arClientList"' : '';
    html += '<div class="' + arColFor(f.span) + '"><label class="form-label small fw-bold" for="arF_' + arEsc(f.key) + '">' + arEsc(String(f.label).replace(/:\s*$/, '')) + '</label>' +
      (f.key === 'purpose' ? '<input type="text" class="form-control" id="arF_' + arEsc(f.key) + '" data-key="' + arEsc(f.key) + '" maxlength="300" list="arPurposeList" autocomplete="off" value="' + arEsc(v || '') + '">' +
          '<div class="form-text"><i class="bi bi-fire"></i> Choose <b>FOR HOT DIPPED</b> to track this AR in Hot Dipped Monitoring.</div>' :
        '<input type="text" class="form-control" id="arF_' + arEsc(f.key) + '" data-key="' + arEsc(f.key) + '" maxlength="200"' + list + ' autocomplete="off" value="' + arEsc(v || '') + '"' +
          (f.key === 'jo_no' ? ' oninput="arJoTyped()" onchange="arJoLookup()" onkeydown="if(event.key===\'Enter\'){event.preventDefault();arJoLookup();}"' : (f.key === 'sof_no' || f.key === 'client_name') ? ' oninput="this.dataset.auto=\'\'"' : '') + '>') +
      (f.key === 'jo_no' ? '<div class="form-text ar-jo-hint" id="arJoHint"></div>' : '') + '</div>';
  });
  var uniq = function (k) { var s = {}; AR.forms.forEach(function (f) { if (f[k]) s[f[k]] = 1; }); return Object.keys(s).sort().map(function (x) { return '<option value="' + arEsc(x) + '">'; }).join(''); };
  html += '<datalist id="arToList">' + uniq('to_name') + '</datalist><datalist id="arClientList">' + uniq('client_name') + '</datalist>';
  // Purpose suggestions: HOT DIPPED first (it feeds Hot Dipped Monitoring), then the other purposes already used
  var purposes = {}; AR.forms.forEach(function (f) { var p = arNorm(f.purpose); if (p && !/hot[\s\-_.]*dip|\bhdg\b/i.test(p)) purposes[p] = 1; });
  html += '<datalist id="arPurposeList"><option value="FOR HOT DIPPED">' + Object.keys(purposes).sort().map(function (x) { return '<option value="' + arEsc(x) + '">'; }).join('') + '</datalist>';
  arId('arHead').innerHTML = html;
  // signatures
  var sg = '';
  st.sigs.forEach(function (s, i) {
    if (!s.show) return;
    var v = r && r.sig_names && r.sig_names[i] != null ? r.sig_names[i] : s.name;
    if (!r && /^\s*item released/i.test(s.label)) v = String(AR.full || AR.user || '').toUpperCase();   // bagong AR: ang user na gumagawa ang "Released By" (hindi na fixed na pangalan)
    sg += '<div class="col-md-4"><label class="form-label small fw-bold" for="arSig' + i + '">' + arEsc(String(s.label).replace(/:\s*$/, '')) + ' — pangalan sa print</label><input type="text" class="form-control" id="arSig' + i + '" data-i="' + i + '" maxlength="80" value="' + arEsc(v || '') + '"></div>';
  });
  arId('arSigRow').innerHTML = sg;
  arId('arFromCo').value = r ? (r.from_company || '') : ''; arId('arFromCo').placeholder = st.company;
  arId('arNotes').value = r ? (r.notes || '') : '';
  AR.lines = r && (r.erp_ar_lines || []).length ? r.erp_ar_lines.map(function (l) { return { item_no: l.item_no || '', item_code: l.item_code || null, description: l.description || '', qty: l.qty, unit: l.unit || '', remarks: l.remarks || '', internal: l.internal || '' }; }) : [arBlankLine()];
  arId('arCat').value = ''; arId('arCatList').style.display = 'none';
  arRenderLines();
  var v = r && r.status === 'VOID';
  arId('arVoidInfo').style.display = v ? '' : 'none';
  if (v) arId('arVoidInfo').innerHTML = '<b>VOID</b> — ' + arEsc(r.void_reason || '') + ' <span class="text-muted">(' + arEsc(r.voided_by || '') + (r.voided_at ? ', ' + arEsc(arFmt(String(r.voided_at).slice(0, 10))) : '') + ')</span>';
  arId('arPrintBtn').style.display = r ? '' : 'none';
  arId('arVoidBtn').style.display = (r && !v && AR.canEdit) ? '' : 'none';
  arId('arSaveBtn').style.display = arId('arSavePrintBtn').style.display = (locked ? 'none' : '');
  [].forEach.call(arId('arModal').querySelectorAll('.modal-body input,.modal-body textarea,.modal-body select'), function (el) { if (el.id !== 'arNoBox' && el.id !== 'arCat') el.disabled = !!locked; });
  arId('arCat').disabled = !!locked;
  arId('arLogWrap').style.display = 'none';
  if (r) arLoadLog(r.ar_no);
  AR.snap = JSON.stringify(arCollect(true));
  arModal('arModal');
}
async function arLoadLog(no) {
  try {
    var rows = await erpFetch(AR_LOG, 'select=action,by_user,at,detail&ar_no=eq.' + no + '&action=neq.SERIES&order=id.desc&limit=20');
    if (!rows || !rows.length) return;
    arId('arLog').innerHTML = rows.map(function (x) { return '<div><b>' + arEsc(x.action) + '</b> · ' + arEsc(x.by_user || '') + ' · ' + arEsc(new Date(x.at).toLocaleString('en-PH')) + (x.action === 'VOID' && x.detail && x.detail.reason ? ' — ' + arEsc(x.detail.reason) : '') + '</div>'; }).join('');
    arId('arLogWrap').style.display = '';
  } catch (e) { /* log is optional */ }
}
function arRenderLines() {
  var st = AR.st, showRem = st.cols.remarks.show, locked = arId('arModal').classList.contains('ar-locked');
  arId('arThNo').textContent = st.cols.item.label; arId('arThRem').style.display = showRem ? '' : 'none';
  var units = {}; AR_UNITS.forEach(function (u) { units[u] = 1; }); AR.forms.forEach(function (f) { (f.erp_ar_lines || []).forEach(function (l) { if (l.unit) units[String(l.unit).toUpperCase()] = 1; }); });
  arId('arUnitList').innerHTML = Object.keys(units).sort().map(function (u) { return '<option value="' + arEsc(u) + '">'; }).join('');
  arId('arLines').innerHTML = AR.lines.map(function (l, i) {
    var rows = Math.max(1, Math.min(6, String(l.description || '').split('\n').length));
    return '<tr><td class="text-muted small">' + (i + 1) + '</td>' +
      '<td><input type="text" class="form-control" maxlength="12" placeholder="' + (i + 1) + '" value="' + arEsc(l.item_no) + '" oninput="arLineSet(' + i + ',\'item_no\',this.value)"></td>' +
      '<td><textarea class="form-control" rows="' + rows + '" maxlength="600" oninput="arLineSet(' + i + ',\'description\',this.value);this.rows=Math.max(1,Math.min(6,this.value.split(\'\\n\').length));arSugShow(this,' + i + ')" onkeydown="arSugKey(event,' + i + ')" onblur="arSugHideSoon()" autocomplete="off">' + arEsc(l.description) + '</textarea></td>' +
      '<td><input type="number" class="form-control" min="0" step="any" value="' + arEsc(l.qty == null ? '' : l.qty) + '" oninput="arLineSet(' + i + ',\'qty\',this.value)"></td>' +
      '<td><input type="text" class="form-control" list="arUnitList" maxlength="20" value="' + arEsc(l.unit) + '" oninput="arLineSet(' + i + ',\'unit\',this.value)" onkeydown="arUnitKey(event,' + i + ')"></td>' +
      (showRem ? '<td><input type="text" class="form-control" maxlength="200" value="' + arEsc(l.remarks) + '" oninput="arLineSet(' + i + ',\'remarks\',this.value)"></td>' : '') +
      '<td><input type="text" class="form-control" maxlength="200" value="' + arEsc(l.internal) + '" oninput="arLineSet(' + i + ',\'internal\',this.value)"></td>' +
      '<td class="ar-ops">' + (locked ? '' :
        '<button type="button" class="btn btn-outline-secondary" title="Move up" onclick="arMoveLine(' + i + ',-1)"' + (i === 0 ? ' disabled' : '') + '><i class="bi bi-arrow-up"></i></button> ' +
        '<button type="button" class="btn btn-outline-secondary" title="Move down" onclick="arMoveLine(' + i + ',1)"' + (i === AR.lines.length - 1 ? ' disabled' : '') + '><i class="bi bi-arrow-down"></i></button> ' +
        '<button type="button" class="btn btn-outline-primary" title="Insert row below" onclick="arInsertLine(' + i + ')"><i class="bi bi-plus"></i></button> ' +
        '<button type="button" class="btn btn-outline-danger" title="Delete row" onclick="arDelLine(' + i + ')"><i class="bi bi-trash"></i></button>') + '</td></tr>';
  }).join('');
  arLineInfo();
}
function arLineInfo() { var n = AR.lines.filter(function (l) { return arNorm(l.description); }).length; arId('arLineInfo').textContent = n + ' item' + (n === 1 ? '' : 's') + ' — ' + n + ' row' + (n === 1 ? '' : 's') + ' sa print'; }
function arLineSet(i, k, v) { if (AR.lines[i]) { AR.lines[i][k] = v; if (k === 'description') arLineInfo(); } }
function arAddLine() { AR.lines.push(arBlankLine()); arRenderLines(); var tas = arId('arLines').querySelectorAll('tr:last-child textarea'); if (tas[0]) tas[0].focus(); }
function arInsertLine(i) { AR.lines.splice(i + 1, 0, arBlankLine()); arRenderLines(); var tr = arId('arLines').children[i + 1]; if (tr) { var t = tr.querySelector('textarea'); if (t) t.focus(); } }
function arDelLine(i) { AR.lines.splice(i, 1); if (!AR.lines.length) AR.lines.push(arBlankLine()); arRenderLines(); }
function arMoveLine(i, d) { var j = i + d; if (j < 0 || j >= AR.lines.length) return; var t = AR.lines[i]; AR.lines[i] = AR.lines[j]; AR.lines[j] = t; arRenderLines(); }
function arUnitKey(e, i) { if (e.key === 'Enter' && i === AR.lines.length - 1) { e.preventDefault(); arAddLine(); } }


// ═══════════════ JO → SOF / CLIENT (parehong source ng MRIF: erp_sof_cache) ═══════════════
function arJoTyped() { clearTimeout(AR.joTimer); AR.joTimer = setTimeout(arJoLookup, 600); }
async function arJoLookup() {
  clearTimeout(AR.joTimer);
  var jo = arId('arF_jo_no'), hint = arId('arJoHint'); if (!jo || jo.disabled) return;
  var q = arNorm(jo.value), my = ++AR.joId;
  if (hint) hint.innerHTML = '';
  if (q.length < 4 || !/^[A-Za-z0-9\-\/]+$/.test(q)) return;       // "N/A", blangko, atbp. — hindi hahanapin
  if (hint) hint.innerHTML = '<span class="text-muted">Hinahanap sa SOF Monitoring…</span>';
  try {
    var rows = await erpFetch('erp_sof_cache', 'select=sof_no,client_name,project_name&jo_no=eq.' + encodeURIComponent(q) + '&limit=1');
    if (my !== AR.joId || arNorm(jo.value) !== q) return;           // may bago nang tinype
    if (!rows || !rows.length) { ['arF_sof_no', 'arF_client_name'].forEach(function (id) { var el = arId(id); if (el && el.dataset.auto === '1') { el.value = ''; el.dataset.auto = ''; } });   // alisin ang auto-fill ng nakaraang JO
      if (hint) hint.innerHTML = '<span class="text-warning"><i class="bi bi-exclamation-triangle"></i> JO ' + arEsc(q) + ' — wala sa SOF Monitoring. Puwede mong i-type ang SOF / Client.</span>'; return; }
    var s = rows[0], sof = arId('arF_sof_no'), cl = arId('arF_client_name'), filled = [];
    // pinupunan lang kung blangko, o kung galing din sa auto-fill (hindi ginagalaw ang manu-manong tinype)
    if (sof && s.sof_no && (!arNorm(sof.value) || sof.dataset.auto === '1')) { sof.value = s.sof_no; sof.dataset.auto = '1'; filled.push('SOF ' + s.sof_no); }
    if (cl && s.client_name && (!arNorm(cl.value) || cl.dataset.auto === '1')) { cl.value = s.client_name; cl.dataset.auto = '1'; filled.push(s.client_name); }
    if (hint) hint.innerHTML = '<span class="text-success"><i class="bi bi-check-circle-fill"></i> Nahanap: SOF# ' + arEsc(s.sof_no || '—') + ' — ' + arEsc(s.client_name || '') + '</span>';
  } catch (e) { console.warn('[AR] JO lookup', e); if (hint) hint.innerHTML = '<span class="text-muted">Hindi ma-check ang JO ngayon.</span>'; }
}

// ═══════════════ ITEM SUGGEST (galing sa history ng mga AR) ═══════════════
function arSugIndex() {
  if (AR.sugIdx && AR.sugFor === AR.forms) return AR.sugIdx;
  var map = {};
  AR.forms.forEach(function (f) {
    if (f.status === 'VOID') return;
    (f.erp_ar_lines || []).forEach(function (l) {
      var d = String(l.description || '').replace(/[ \t]+$/gm, '').trim(); if (!d) return;
      var k = d.toLowerCase().replace(/\s+/g, ' '), e = map[k] || (map[k] = { d: d, n: 0, u: {}, k: k, last: 0 });
      e.n++; if (l.unit) { var u = String(l.unit).trim(); e.u[u] = (e.u[u] || 0) + 1; }
      e.last = Math.max(e.last, f.ar_no || 0);
    });
  });
  AR.sugIdx = Object.keys(map).map(function (k) { var e = map[k], bu = '', bn = 0; Object.keys(e.u).forEach(function (u) { if (e.u[u] > bn) { bn = e.u[u]; bu = u; } }); e.unit = bu; return e; });
  AR.sugFor = AR.forms; return AR.sugIdx;
}
function arSugBox() {
  var b = arId('arSug'); if (b) return b;
  b = document.createElement('div'); b.id = 'arSug'; b.className = 'ar-sug'; b.style.display = 'none';
  b.addEventListener('mousedown', function (e) { var it = e.target.closest('[data-k]'); if (it) { e.preventDefault(); arSugPick(Number(it.dataset.k)); } });
  document.body.appendChild(b); return b;
}
function arSugShow(ta, i) {
  var q = arNorm(String(ta.value).split('\n')[0]).toLowerCase(), box = arSugBox();
  if (q.length < 2) return arSugClose();
  var toks = q.split(' '), res = arSugIndex().filter(function (e) { return e.k !== q && toks.every(function (t) { return e.k.indexOf(t) !== -1; }); });
  res.sort(function (a, b) { var ap = a.k.indexOf(q) === 0 ? 1 : 0, bp = b.k.indexOf(q) === 0 ? 1 : 0; return (bp - ap) || (b.n - a.n) || (b.last - a.last); });
  AR.sug = { i: i, rows: res.slice(0, 8), sel: -1 };
  if (!AR.sug.rows.length) return arSugClose();
  arSugDraw();
  var r = ta.getBoundingClientRect(), w = Math.max(r.width, 340);
  box.style.left = Math.max(6, Math.min(r.left, window.innerWidth - w - 6)) + 'px'; box.style.width = w + 'px';
  var below = window.innerHeight - r.bottom, h = Math.min(box.scrollHeight || 260, 280);
  box.style.top = (below >= h + 8 || below >= r.top ? r.bottom + 2 : Math.max(6, r.top - h - 2)) + 'px';
  box.style.display = '';
}
function arSugDraw() {
  var s = AR.sug; if (!s) return;
  arSugBox().innerHTML = '<div class="ar-sug-h">Mula sa mga nakaraang AR</div>' + s.rows.map(function (e, k) {
    return '<div class="ar-sug-i' + (k === s.sel ? ' on' : '') + '" data-k="' + k + '"><span class="d">' + arEsc(e.d.split('\n')[0]) + '</span><span class="m">' + (e.unit ? arEsc(e.unit) + ' · ' : '') + e.n + '×</span></div>';
  }).join('');
}
function arSugKey(ev, i) {
  var s = AR.sug, box = arId('arSug'); if (!s || !box || box.style.display === 'none' || s.i !== i) return;
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); var n = s.rows.length; s.sel = ev.key === 'ArrowDown' ? (s.sel + 1 >= n ? -1 : s.sel + 1) : (s.sel - 1 < -1 ? n - 1 : s.sel - 1); arSugDraw(); var on = box.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' }); }
  else if ((ev.key === 'Enter' || ev.key === 'Tab') && s.sel >= 0) { ev.preventDefault(); arSugPick(s.sel); }
  else if (ev.key === 'Escape') { ev.stopPropagation(); arSugClose(); }
}
function arSugPick(k) {
  var s = AR.sug; if (!s || !s.rows[k]) return; var e = s.rows[k], l = AR.lines[s.i]; if (!l) return;
  l.description = e.d; if (!arNorm(l.unit) && e.unit) l.unit = e.unit;
  arSugClose(); arRenderLines();
  var tr = arId('arLines').children[s.i]; if (tr) { var q = tr.querySelector('input[type=number]'); if (q) { q.focus(); q.select(); } }
}
function arSugClose() { AR.sug = null; var b = arId('arSug'); if (b) b.style.display = 'none'; }
function arSugHideSoon() { setTimeout(arSugClose, 150); }
document.addEventListener('scroll', function (e) { var b = arId('arSug'); if (b && e.target && (e.target === b || b.contains(e.target))) return; arSugClose(); }, true);

// Item Catalog lookup — optional; malayang mag-type ng sariling description
function arCatSearch(q) {
  clearTimeout(AR.catTimer); var box = arId('arCatList'); q = arNorm(q).replace(/[,()*%]/g, ' ').trim();
  if (q.length < 2) { box.style.display = 'none'; return; }
  AR.catTimer = setTimeout(async function () {
    try {
      var s = encodeURIComponent('*' + q + '*'), rows;
      try { rows = await erpFetch('erp_items', 'select=item_code,description,unit:base_unit&is_deleted=not.is.true&or=(item_code.ilike.' + s + ',description.ilike.' + s + ')&order=item_code.asc&limit=8'); }
      catch (e) { rows = await erpFetch('erp_items', 'select=item_code,description&is_deleted=not.is.true&or=(item_code.ilike.' + s + ',description.ilike.' + s + ')&order=item_code.asc&limit=8'); }
      AR.catRows = rows || [];
      box.innerHTML = AR.catRows.length ? AR.catRows.map(function (r, i) { return '<button type="button" onclick="arCatPick(' + i + ')"><b>' + arEsc(r.item_code) + '</b> — ' + arEsc(r.description || '') + (r.unit ? ' <span class="text-muted">(' + arEsc(r.unit) + ')</span>' : '') + '</button>'; }).join('') : '<div class="p-2 small text-muted">Walang nahanap — ok lang, mag-type ng sariling description.</div>';
      box.style.display = '';
    } catch (e) { box.style.display = 'none'; }
  }, 250);
}
function arCatPick(i) {
  var r = (AR.catRows || [])[i]; if (!r) return;
  var nl = { item_no: '', item_code: r.item_code, description: r.description || '', qty: 1, unit: String(r.unit || '').toUpperCase(), remarks: '', internal: '' };
  var last = AR.lines[AR.lines.length - 1];
  if (last && !arNorm(last.description)) AR.lines[AR.lines.length - 1] = nl; else AR.lines.push(nl);
  arId('arCat').value = ''; arId('arCatList').style.display = 'none'; arRenderLines();
}

// Kinukuha ang laman ng form. quiet=true → walang validation (pang-snapshot)
function arCollect(quiet) {
  var st = AR.st, r = AR.rec || {}, head = { ar_date: arId('arDate').value || arToday(), extra: Object.assign({}, r.extra || {}), sig_names: [] };
  ['to_name', 'purpose', 'jo_no', 'sof_no', 'client_name'].forEach(function (k) { head[k] = r[k] || ''; });   // nakatagong field → nananatili ang dating laman
  [].forEach.call(arId('arHead').querySelectorAll('input[data-key]'), function (el) {
    var k = el.dataset.key, v = arNorm(el.value); if (k.indexOf('x_') === 0) head.extra[k] = v; else head[k] = v;
  });
  if (/hot[\s\-_.]*dip|\bhdg\b/i.test(head.purpose || '')) head.purpose = 'FOR HOT DIPPED';   // any hot-dip spelling is saved in one standard form
  st.sigs.forEach(function (s, i) { var el = arId('arSig' + i); head.sig_names[i] = el ? arNorm(el.value) : (r.sig_names && r.sig_names[i] != null ? r.sig_names[i] : s.name); });
  head.from_company = arNorm(arId('arFromCo').value); head.notes = arNorm(arId('arNotes').value);
  var lines = AR.lines.filter(function (l) { return arNorm(l.description); }).map(function (l) {
    return { item_no: arNorm(l.item_no) || null, item_code: l.item_code || null, description: String(l.description).replace(/[ \t]+$/gm, '').trim(), qty: l.qty === '' || l.qty == null ? null : Number(l.qty), unit: arNorm(l.unit) || null, remarks: arNorm(l.remarks) || null, internal: arNorm(l.internal) || null };
  });
  return { head: head, lines: lines };
}
function arDirty() { return AR.snap !== JSON.stringify(arCollect(true)); }

async function arSave(andPrint) {
  if (!AR.canEdit) return arToast('View-only ang account mo.');
  var f = arCollect(), head = f.head, lines = f.lines, st = AR.st;
  var toShown = st.fields.some(function (x) { return x.key === 'to_name' && x.show; });
  if (toShown && !head.to_name) return arToast('Ilagay kung kanino / saan ang labas (TO).');
  if (!lines.length) return arToast('Maglagay ng kahit isang item.');
  if (lines.some(function (l) { return l.qty != null && (isNaN(l.qty) || l.qty < 0); })) return arToast('May maling Qty — dapat numero.');
  var btns = [arId('arSaveBtn'), arId('arSavePrintBtn')]; btns.forEach(function (b) { b.disabled = true; });
  try {
    var a = AR.rec, res;
    if (a) res = await erpFetch('rpc/erp_ar_update', '', { method: 'POST', body: { p_id: a.id, p_head: head, p_lines: lines, p_user: arUser() || null } });
    else res = await erpFetch('rpc/erp_ar_create', '', { method: 'POST', body: { p_head: head, p_lines: lines, p_user: arUser() || null } });
    if (res && res[0] && !res.id) res = res[0];
    var id = res && res.id, no = res && res.ar_no; if (!id) throw new Error('No id returned');
    arModal('arModal', false);
    arToast('✅ ' + (a ? 'AR ' + no + ' updated' : 'AR ' + no + ' saved') + (/hot[\s\-_.]*dip|\bhdg\b/i.test(head.purpose || '') ? ' · tracked in Hot Dipped Monitoring' : ''));
    await arLoad();
    if (andPrint) { var saved = arFindForm(id); if (saved) arPrintRec(saved, null); }
  } catch (e) { console.error('[AR] save', e); arToast('Failed: ' + arErr(e)); }
  finally { btns.forEach(function (b) { b.disabled = false; }); }
}

// ═══════════════ PRINT ═══════════════
function arRecForPrint(f) {   // walang petsa → petsa ng pagkaka-create (maliban sa galing Excel import, na hindi alam ang tunay na petsa)
  var o = Object.assign({}, f, { sig_names: f.sig_names });
  if (!o.ar_date && o.created_at && o.created_by !== 'Excel import') o.ar_date = String(o.created_at).slice(0, 10);
  return o;
}
function arPrintRow(id) { var f = arFindForm(id); if (f) arPrintDialog(arRecForPrint(f), arSorted(f.erp_ar_lines), false); }
function arPrintRec(f, opts) { arpPrint(arRecForPrint(f), arSorted(f.erp_ar_lines), opts || {}, AR.st); }
function arPrintFromModal() {
  var r = AR.rec; if (!r) return;
  if (arDirty()) { var c = arCollect(true); arToast('May hindi pa naka-save na pagbabago — ang ipi-print ay ang laman na nasa screen.'); var rec = Object.assign({}, r, c.head); arPrintDialog(rec, c.lines, false); return; }
  arPrintDialog(arRecForPrint(r), arSorted(r.erp_ar_lines), false);
}
function arPrintBlank() { arPrintDialog(null, [], true); }
function arPrintDialog(rec, lines, blank) {
  var p = AR.st.print; AR.pm = { rec: rec, lines: lines, blank: blank };
  arId('pmTitle').textContent = blank ? 'Print Blank AR Form' : 'Print AR ' + (rec && rec.ar_no != null ? rec.ar_no : '');
  var rad = document.querySelector('input[name="pmLayout"][value="' + p.layout + '"]'); if (rad) rad.checked = true;
  arId('pmPaper').value = p.paper; arId('pmCopies').value = p.copies;
  arPmLayout(); arModal('arPrintModal');
}
function arPmLayout() {
  var v = (document.querySelector('input[name="pmLayout"]:checked') || {}).value || 'auto';
  arId('pmCopiesWrap').style.display = (v === 'full' || v === 'half') ? '' : 'none';
  arId('pmHelp').textContent = v === 'two' || v === 'auto' ? 'Dalawang copy na magkapareho ang lalabas (1st copy at 2nd copy). Kung hahaba ang listahan, awtomatiko itong hahatiin sa susunod na pahina at pareho pa rin ang AR No.' : 'Ilagay sa printer ang tamang laki ng papel. Pareho ang laman ng bawat copy.';
}
function arPmGo() {
  var layout = (document.querySelector('input[name="pmLayout"]:checked') || {}).value || 'auto';
  var pm = AR.pm || {}, ok = arpPrint(pm.rec, pm.lines, { layout: layout, paper: arId('pmPaper').value, copies: arId('pmCopies').value }, AR.st);
  if (ok) arModal('arPrintModal', false);
}

// ═══════════════ VOID ═══════════════
function arVoidRow(id) { var f = arFindForm(id); if (!f || !AR.canEdit) return; AR.voidId = id; arId('vdNo').textContent = f.ar_no; arId('vdReason').value = ''; arModal('arVoidModal'); }
function arVoidFromModal() { if (!AR.rec) return; arModal('arModal', false); setTimeout(function () { arVoidRow(AR.rec.id); }, 300); }
async function arVoidGo() {
  var reason = arNorm(arId('vdReason').value); if (!reason) return arToast('Ilagay ang dahilan.');
  try {
    await erpFetch('rpc/erp_ar_void', '', { method: 'POST', body: { p_id: AR.voidId, p_reason: reason, p_user: arUser() || null } });
    arModal('arVoidModal', false); arToast('AR voided'); await arLoad();
  } catch (e) { arToast('Failed: ' + arErr(e)); }
}

// ═══════════════ FORM DESIGNER ═══════════════
function arClone(o) { return JSON.parse(JSON.stringify(o)); }
function arOpenDesigner() { if (!AR.canEdit) return; AR.draft = arClone(AR.st); arRenderDesigner(); arModal('arDesModal'); setTimeout(arDesPreview, 250); }
function arSet(path, val, kind) {
  var parts = path.split('.'), o = AR.draft, i;
  for (i = 0; i < parts.length - 1; i++) o = o[parts[i]];
  var k = parts[parts.length - 1];
  if (kind === 'n') val = val === '' ? '' : Number(val);
  o[k] = val; arDesPreviewSoon();
}
function arDesPreviewSoon() { clearTimeout(AR.prevTimer); AR.prevTimer = setTimeout(arDesPreview, 120); }
function arDesPreview() {
  var wrap = arId('arDesPrevWrap'), el = arId('arDesPrev'); if (!el || !AR.draft) return;
  var st = arpMerge(AR.draft), rec = { ar_no: AR.next != null ? AR.next : 2875, ar_date: arToday(), to_name: 'SAMPLE SUPPLIER', jo_no: '13553', sof_no: '13640', purpose: 'FOR HOT DIPPED', client_name: 'SAMPLE CLIENT', extra: {} };
  st.fields.forEach(function (f) { if (f.key.indexOf('x_') === 0) rec.extra[f.key] = 'sample'; });
  var lines = arpNumbered([{ description: 'CABLE TRAY LADDER TYPE (600 x 150 x 2400)\nW/ COVER', qty: 31, unit: 'SETS', remarks: 'sample' }, { description: 'CONNECTOR 200 x 137', qty: 88, unit: 'pcs', remarks: '' }, { item_no: '10', description: 'ANGLE BAR 50 x 50 x 6', qty: 13, unit: 'pcs', remarks: '' }]);
  el.innerHTML = '<style>' + arpFormCss(st) + '</style><div class="ar-sheet">' + arpForm(st, rec, lines, arpLogo(), null) + '</div>';
  var w = wrap.clientWidth - 24, base = 190 * 96 / 25.4; el.firstElementChild.nextElementSibling.style.zoom = Math.min(1.2, Math.max(0.3, w / base));
}
function arDesInp(label, path, val, opts) {
  opts = opts || {};
  return '<div class="' + (opts.col || 'mb-2') + '"><label class="form-label small fw-bold mb-1">' + label + '</label>' +
    '<input type="' + (opts.type || 'text') + '" class="form-control form-control-sm" ' + (opts.attr || '') + ' value="' + arEsc(val) + '" oninput="arSet(\'' + path + '\',this.value' + (opts.type === 'number' ? ',\'n\'' : '') + ')"></div>';
}
function arDesChk(label, path, val) { return '<label class="d-inline-flex align-items-center gap-1 small me-3"><input type="checkbox" ' + (val ? 'checked' : '') + ' onchange="arSet(\'' + path + '\',this.checked)">' + label + '</label>'; }
function arDesSel(label, path, val, list, col) {
  return '<div class="' + (col || 'mb-2') + '"><label class="form-label small fw-bold mb-1">' + label + '</label><select class="form-select form-select-sm" onchange="arSet(\'' + path + '\',this.value)">' +
    list.map(function (x) { return '<option value="' + arEsc(x[0]) + '"' + (String(x[0]) === String(val) ? ' selected' : '') + '>' + arEsc(x[1]) + '</option>'; }).join('') + '</select></div>';
}
function arRenderDesigner() {
  var d = AR.draft, h = '';
  h += '<div class="ar-sec" style="margin-top:0">Pamagat at teksto</div>' +
    arDesInp('Title ng form', 'title', d.title) +
    '<div class="row g-2">' + arDesInp('Label ng AR No.', 'noLabel', d.noLabel, { col: 'col-6' }) + arDesInp('Label ng Date', 'dateLabel', d.dateLabel, { col: 'col-6' }) + '</div>' +
    '<div class="mb-2">' + arDesChk('Ipakita ang logo', 'showLogo', d.showLogo) + arDesChk('Ipakita ang "RECEIPT DETAILS" band', 'showBand', d.showBand) + arDesChk('May border sa paligid', 'border', d.border) + '</div>' +
    arDesInp('Teksto ng band', 'band', d.band) +
    arDesInp('Teksto bago ang kumpanya', 'receivedText', d.receivedText) +
    arDesInp('Kumpanya (default sa "Received the following items from…")', 'company', d.company) +
    arDesInp('Footer text (optional — hal. form code / rev.)', 'footer', d.footer);

  h += '<div class="ar-sec">Mga field sa itaas (RECEIPT DETAILS)</div><div class="ar-dsg-list">' +
    d.fields.map(function (f, i) {
      var custom = f.key.indexOf('x_') === 0;
      return '<div class="ar-row" style="grid-template-columns:auto 1fr 64px auto">' +
        '<input type="checkbox" ' + (f.show ? 'checked' : '') + ' title="Ipakita" onchange="arSet(\'fields.' + i + '.show\',this.checked)">' +
        '<input type="text" class="form-control" value="' + arEsc(f.label) + '" oninput="arSet(\'fields.' + i + '.label\',this.value)">' +
        '<input type="number" class="form-control" min="1" max="12" title="Lapad (1–12 sa 12 na kolum)" value="' + f.span + '" oninput="arSet(\'fields.' + i + '.span\',this.value,\'n\')">' +
        '<span class="text-nowrap"><button class="btn btn-sm btn-outline-secondary py-0" onclick="arDesMove(\'fields\',' + i + ',-1)"' + (i === 0 ? ' disabled' : '') + '>↑</button> <button class="btn btn-sm btn-outline-secondary py-0" onclick="arDesMove(\'fields\',' + i + ',1)"' + (i === d.fields.length - 1 ? ' disabled' : '') + '>↓</button>' +
        (custom ? ' <button class="btn btn-sm btn-outline-danger py-0" onclick="arDesDel(\'fields\',' + i + ')">✕</button>' : '') + '</span></div>';
    }).join('') + '</div>' +
    '<button class="btn btn-sm btn-outline-primary" onclick="arDesAddField()"><i class="bi bi-plus-lg"></i> Magdagdag ng sariling field</button>' +
    '<div class="form-text">Ang lapad ay sa 12 kolum (6 = kalahati ng linya, 3 = isang-kapat). Ang mga field ay sumasalo sa susunod na linya kapag lumampas sa 12.</div>';

  h += '<div class="ar-sec">Table ng items</div><div class="ar-dsg-list">' +
    [['item', 'Item No.'], ['desc', 'Description'], ['qty', 'Quantity'], ['unit', 'Unit'], ['remarks', 'Remarks (dagdag)']].map(function (c) {
      var k = c[0], col = d.cols[k];
      return '<div class="ar-row" style="grid-template-columns:auto 1fr 64px"><input type="checkbox" ' + (col.show ? 'checked' : '') + (k === 'desc' ? ' disabled' : '') + ' onchange="arSet(\'cols.' + k + '.show\',this.checked)">' +
        '<input type="text" class="form-control" value="' + arEsc(col.label) + '" oninput="arSet(\'cols.' + k + '.label\',this.value)">' +
        '<input type="number" class="form-control" min="1" max="100" title="Relatibong lapad" value="' + col.w + '" oninput="arSet(\'cols.' + k + '.w\',this.value,\'n\')"></div>';
    }).join('') + '</div><div class="form-text">Check = ipakita sa print · pangalan ng column · lapad (relatibo).</div>' +
    '<div class="row g-2 mt-1">' + arDesInp('Taas ng row (mm)', 'rowMm', d.rowMm, { col: 'col-6', type: 'number', attr: 'min="4" max="20" step="0.5"' }) +
    arDesInp('Minimum na blangkong rows', 'blankRows', d.blankRows, { col: 'col-6', type: 'number', attr: 'min="0" max="30"' }) + '</div>' +
    '<div class="form-text">Minimum na rows = 0 → sakto lang sa dami ng items. Lagyan ng numero kung gusto mo ng dagdag na blangkong linya para sa sulat-kamay.</div>';

  h += '<div class="ar-sec">Mga pirma</div><div class="ar-dsg-list">' +
    d.sigs.map(function (s, i) {
      return '<div class="ar-row" style="grid-template-columns:auto 1fr 1fr auto"><input type="checkbox" ' + (s.show ? 'checked' : '') + ' onchange="arSet(\'sigs.' + i + '.show\',this.checked)">' +
        '<input type="text" class="form-control" placeholder="Label" value="' + arEsc(s.label) + '" oninput="arSet(\'sigs.' + i + '.label\',this.value)">' +
        '<input type="text" class="form-control" placeholder="Default na pangalan" value="' + arEsc(s.name) + '" oninput="arSet(\'sigs.' + i + '.name\',this.value)">' +
        '<span class="text-nowrap"><button class="btn btn-sm btn-outline-secondary py-0" onclick="arDesMove(\'sigs\',' + i + ',-1)"' + (i === 0 ? ' disabled' : '') + '>↑</button> <button class="btn btn-sm btn-outline-secondary py-0" onclick="arDesMove(\'sigs\',' + i + ',1)"' + (i === d.sigs.length - 1 ? ' disabled' : '') + '>↓</button> <button class="btn btn-sm btn-outline-danger py-0" onclick="arDesDel(\'sigs\',' + i + ')">✕</button></span></div>';
    }).join('') + '</div>' +
    '<button class="btn btn-sm btn-outline-primary mb-2" onclick="arDesAddSig()"><i class="bi bi-plus-lg"></i> Magdagdag ng pirma</button>' +
    arDesInp('Caption sa ilalim ng pirma', 'sigCaption', d.sigCaption) +
    '<div class="form-text">Ang pangalan sa bawat AR ay puwedeng palitan sa mismong form; ang nasa taas ay ang default. Ang "Item Released By" sa bagong AR ay awtomatikong ang pangalan ng user na gumagawa.</div>';

  h += '<div class="ar-sec">Itsura</div><div class="row g-2">' +
    arDesSel('Font', 'font', d.font, ARP_FONTS.map(function (f) { return [f, f]; }), 'col-6') +
    arDesInp('Laki ng letra (pt)', 'size', d.size, { col: 'col-6', type: 'number', attr: 'min="7" max="14" step="0.5"' }) +
    arDesInp('Laki ng title (pt)', 'titleSize', d.titleSize, { col: 'col-6', type: 'number', attr: 'min="10" max="30"' }) +
    arDesInp('Taas ng logo (mm)', 'logoMm', d.logoMm, { col: 'col-6', type: 'number', attr: 'min="10" max="40"' }) +
    arDesInp('Kulay ng band / header', 'bandColor', d.bandColor, { col: 'col-6', type: 'color' }) +
    arDesInp('Kulay ng AR No.', 'noColor', d.noColor, { col: 'col-6', type: 'color' }) + '</div>' +
    '<div class="form-text">Kung wala sa computer ang napiling font, gagamitin ang kapalit nito (Calibri/Arial).</div>';

  h += '<div class="ar-sec">Default sa pag-print</div><div class="row g-2">' +
    arDesSel('Layout', 'print.layout', d.print.layout, [['auto', 'Auto'], ['two', '2 copies sa isang bond'], ['full', 'Buong pahina bawat copy'], ['half', 'Half bond']], 'col-4') +
    arDesSel('Papel', 'print.paper', d.print.paper, [['a4', 'A4'], ['letter', 'Letter'], ['legal', 'Legal']], 'col-4') +
    arDesInp('Copies (full/half)', 'print.copies', d.print.copies, { col: 'col-4', type: 'number', attr: 'min="1" max="10"' }) + '</div>';

  h += '<div class="ar-sec">AR No. series</div><div class="d-flex gap-2 align-items-end"><div style="width:170px"><label class="form-label small fw-bold mb-1">Huling nagamit na AR No.</label><input type="number" id="arSeriesIn" class="form-control form-control-sm" value="' + (AR.next != null ? AR.next - 1 : '') + '"></div>' +
    '<button class="btn btn-sm btn-outline-primary" onclick="arSetSeries()">I-set</button></div>' +
    '<div class="form-text">Susunod na AR = huling nagamit + 1. Hindi puwedeng mas mababa sa pinakamataas na AR na nasa system. Ginagamit ito kung may AR na nagawa sa labas ng system.</div>';
  arId('arDesCtl').innerHTML = h;
  arDesPreviewSoon();
}
function arDesMove(list, i, d) { var a = AR.draft[list], j = i + d; if (j < 0 || j >= a.length) return; var t = a[i]; a[i] = a[j]; a[j] = t; arRenderDesigner(); }
function arDesDel(list, i) { AR.draft[list].splice(i, 1); arRenderDesigner(); }
function arDesAddField() { AR.draft.fields.push({ key: 'x_' + Date.now().toString(36), label: 'NEW FIELD', show: true, span: 6 }); arRenderDesigner(); }
function arDesAddSig() { AR.draft.sigs.push({ label: 'Noted By:', name: '', show: true }); arRenderDesigner(); }
function arDesReset() { if (!confirm('Ibalik ang form sa original na layout (kopya ng Excel AR form)? Mawawala ang mga binago mo sa Designer.')) return; AR.draft = arpDefaults(); arRenderDesigner(); }
async function arDesSave() {
  var clean = arpMerge(AR.draft);
  try {
    await erpFetch(AR_SET, 'on_conflict=key', { method: 'POST', headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' }, body: { key: 'layout', value: clean, updated_by: arUser() || null, updated_at: new Date().toISOString() } });
    AR.st = clean; arModal('arDesModal', false); arToast('✅ Layout saved — gagamitin na sa susunod na print');
  } catch (e) { console.error('[AR] layout', e); arToast('Failed: ' + arErr(e)); }
}
async function arSetSeries() {
  var v = parseInt(arId('arSeriesIn').value, 10); if (isNaN(v) || v < 0) return arToast('Maglagay ng tamang numero.');
  if (!confirm('Itakda na ang huling nagamit na AR No. ay ' + v + '? Ang susunod na AR ay ' + (v + 1) + '.')) return;
  try { await erpFetch('rpc/erp_ar_set_series', '', { method: 'POST', body: { p_last: v, p_user: arUser() || null } }); AR.next = v + 1; arToast('✅ Susunod na AR No.: ' + (v + 1)); arRender(); }
  catch (e) { arToast('Failed: ' + arErr(e)); }
}
