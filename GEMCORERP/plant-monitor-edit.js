// =====================================================================
// GEMCOR ERP — Catmon Plant Monitoring: DEPARTMENT UPDATES
//
// Dito nag-a-update ang bawat department ng sarili nilang status (kapalit ng pag-fill sa Google Sheet):
//   • Isang line:  buksan ang line  →  "Update" sa row ng department
//   • Marami:      i-tick ang mga line sa listahan  →  "Update selected"
// Bawat pagbabago ay may record kung sino at kailan (table erp_plant_log).
//
// Sino ang puwedeng mag-update — palitan dito kung kailangan:
// =====================================================================
var PM_EDIT_ROLES = {
  production: ['production', 'management'],   // Program, Machineries, Fabrication, Busbarring, Powder Coating, Final Assy, Wiring, QC, Completion
  logistics:  ['warehouse', 'logistics', 'management'],    // Logistics / Delivery
  planning:   ['management']                  // Committed date, requested delivery, hold, cancel
};

var PM_SECTIONS = {
  plan: { label: 'Planning / dates', grp: 'planning', fields: [
    { c: 'date_committed', t: 'date', l: 'Date committed' }, { c: 'requested_delivery', t: 'date', l: 'Requested delivery' }, { c: 'hold_date', t: 'date', l: 'Hold (date proceed)' } ] },
  prog: { label: 'Program', grp: 'production', fields: [ { c: 'st_prog', t: 'state', l: 'Status' },
    { c: 'prog_received', t: 'date', l: 'SD received' }, { c: 'prog_deadline', t: 'date', l: 'Program deadline' }, { c: 'prog_finished', t: 'date', l: 'Date finished', fin: 1 },
    { c: 'designation', t: 'txt', l: 'Machine / designation' }, { c: 'eng_remarks', t: 'txt', l: 'Remarks' } ] },
  mach: { label: 'Machineries', grp: 'production', fields: [ { c: 'st_mach', t: 'state', l: 'Status' },
    { c: 'mach_finished', t: 'date', l: 'Date finished', fin: 1 }, { c: 'mach_remarks', t: 'txt', l: 'Remarks' } ] },
  fab: { label: 'Fabrication', grp: 'production', fields: [ { c: 'st_fab', t: 'state', l: 'Status' },
    { c: 'fab_finished', t: 'date', l: 'Date finished', fin: 1 }, { c: 'fab_remarks', t: 'txt', l: 'Remarks' } ] },
  bus: { label: 'Busbarring', grp: 'production', fields: [ { c: 'st_bus', t: 'state', l: 'Status' },
    { c: 'bus_finished', t: 'date', l: 'Date finished', fin: 1 }, { c: 'bus_remarks', t: 'txt', l: 'Remarks' }, { c: 'comp_remarks', t: 'txt', l: 'Components remarks' } ] },
  pc: { label: 'Powder Coating', grp: 'production', fields: [ { c: 'st_pc', t: 'state', l: 'Status' },
    { c: 'pc_finished', t: 'date', l: 'Date finished', fin: 1 }, { c: 'pc_remarks', t: 'txt', l: 'Remarks' } ] },
  fa: { label: 'Final Assembly', grp: 'production', fields: [ { c: 'st_fa', t: 'state', l: 'Status' },
    { c: 'fa_finished', t: 'date', l: 'Date finished', fin: 1 }, { c: 'fa_remarks', t: 'txt', l: 'Remarks' } ] },
  wir: { label: 'Wiring', grp: 'production', fields: [ { c: 'st_wir', t: 'state', l: 'Status' },
    { c: 'wir_finished', t: 'date', l: 'Date finished', fin: 1 }, { c: 'wir_remarks', t: 'txt', l: 'Remarks' } ] },
  qc: { label: 'Quality Control', grp: 'production', fields: [ { c: 'st_qc', t: 'state', l: 'Status' },
    { c: 'qc_status', t: 'txt', l: 'QC status', list: ['PASSED', 'DONE', 'NO TRANSFER FROM PRODUCTION', 'ON HOLD', 'FAILED'] } ] },
  done: { label: 'Completion (FGTS)', grp: 'production', fields: [ { c: 'st_done', t: 'state', l: 'Status' },
    { c: 'completion_date', t: 'date', l: 'Date of completion', fin: 1, clears: 'completion_note' }, { c: 'fgts_no', t: 'txt', l: 'FGTS#' } ] },
  logi: { label: 'Logistics / Delivery', grp: 'logistics', fields: [ { c: 'st_logi', t: 'state', l: 'Status' },
    { c: 'logistics_received', t: 'date', l: 'Received (logistics)' }, { c: 'dr_no', t: 'txt', l: 'DR# / Invoice#' },
    { c: 'logistics_remarks', t: 'sel', l: 'Delivery status', opts: ['', 'SERVED', 'PARTIAL', 'UNSERVED'] },
    { c: 'delivered_date', t: 'date', l: 'Date delivered', fin: 1, clears: 'delivered_note' } ] }
};
var PM_SECTION_ORDER = ['prog', 'mach', 'fab', 'bus', 'pc', 'fa', 'wir', 'qc', 'done', 'logi', 'plan'];

function pmRole() { try { return localStorage.getItem('ivm_userRole') || ''; } catch (e) { return ''; } }
function pmUserName() { try { return localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || ''; } catch (e) { return ''; } }
// Karagdagang role na may sariling section (per plant access matrix). Production ay nakakapag-update pa rin ng lahat ng production sections.
var PM_EDIT_EXTRA = {
  prog: ['engineering'],          // Program = Engineering
  qc:   ['qc', 'qcas']            // Quality Control = QC / QCAS
};
function pmCanEdit(secId) {
  var s = PM_SECTIONS[secId]; if (!s) return false;
  var r = pmRole();
  return PM_EDIT_ROLES[s.grp].indexOf(r) !== -1 || (PM_EDIT_EXTRA[secId] || []).indexOf(r) !== -1;
}
function pmEditableSections() { return PM_SECTION_ORDER.filter(pmCanEdit); }
function pmCanEditAny() { return pmEditableSections().length > 0; }
function pmCanCancel() { return PM_EDIT_ROLES.planning.indexOf(pmRole()) !== -1; }

function pmFindLine(key) { for (var i = 0; i < PM.lines.length; i++) if (PM.lines[i].line_key === key) return PM.lines[i]; return null; }
function pmIsoDate(v) { return v ? String(v).slice(0, 10) : ''; }
function pmFieldId(c) { return 'pmE_' + c; }

// ───────────── tulong sa pag-validate ─────────────
// Ibinabalik ang { patch, error, warn[] } mula sa laman ng form (o ng bulk form).  vals: { field: string }
function pmBuildPatch(sec, vals, lines) {
  var patch = {}, warn = [], today = pmTodayIso(), todayN = pmDayNum(today);
  for (var i = 0; i < sec.fields.length; i++) {
    var f = sec.fields[i];
    if (!(f.c in vals)) continue;
    var v = String(vals[f.c] == null ? '' : vals[f.c]).trim();
    if (f.t === 'state') {
      if (v && ['NA', 'PENDING', 'WIP', 'DONE'].indexOf(v) === -1) return { error: 'Invalid status.' };
      patch[f.c] = v || null; continue;
    }
    if (f.t === 'date') {
      if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: f.l + ': invalid date.' };
      if (v && f.fin && pmDayNum(v) > todayN) return { error: f.l + ' cannot be in the future (today is ' + pmFmtDate(today, true) + ').' };
      if (v && f.fin) {
        var early = lines.filter(function (l) { var r = pmDayNum(l.sof_received); return r !== null && pmDayNum(v) < r - 1; }).length;
        if (early) warn.push(f.l + ' ' + pmFmtDate(v, true) + ' is earlier than the SOF received date on ' + early + ' line' + (early === 1 ? '' : 's') + '.');
        if (pmDayNum(v) !== null && todayN - pmDayNum(v) > 120) warn.push(f.l + ' ' + pmFmtDate(v, true) + ' is more than 120 days ago.');
      }
      patch[f.c] = v || null;
    } else patch[f.c] = v || null;
  }
  // ── status ng department: awtomatikong kasabay na pagbabago (petsa / QC status / delivery)
  var secId = null; for (var sid in PM_SECTIONS) if (PM_SECTIONS[sid] === sec) secId = sid;
  var stF = sec.fields.filter(function (f) { return f.t === 'state'; })[0];
  if (stF) {
    var haveCols = lines.length && (stF.c in lines[0]);
    if (!haveCols) { delete patch[stF.c]; }
    else {
      var finF = sec.fields.filter(function (f) { return f.fin; })[0], st = patch[stF.c] || null;
      var touched = function (c) { return c in patch; };
      var noneHas = function (c) { return lines.every(function (l) { return !l[c]; }); };
      var anyHas = function (c) { return lines.some(function (l) { return !!l[c]; }); };
      if ((secId === 'done' || secId === 'logi') && st === 'NA') return { error: 'This step cannot be "Not included".' };
      if (finF && touched(finF.c)) {                        // petsa ang binago → sundin ang petsa
        if (patch[finF.c]) patch[stF.c] = 'DONE'; else if (!st) patch[stF.c] = 'PENDING';
      } else if (st && finF && secId !== 'logi') {          // status lang ang binago
        if (st === 'DONE') { if (noneHas(finF.c)) patch[finF.c] = today; }
        else if (anyHas(finF.c)) patch[finF.c] = null;
      }
      if (secId === 'qc') {
        if (st && !touched('qc_status')) patch.qc_status = st === 'DONE' ? 'PASSED' : st === 'WIP' ? 'ONGOING' : st === 'NA' ? 'CANCELLED' : null;
        else if (!st && touched('qc_status')) patch[stF.c] = null;
      }
      if (secId === 'logi') {
        var hasD = touched('delivered_date');
        if (st && !hasD && !touched('logistics_remarks')) {
          if (st === 'DONE') { if (noneHas('delivered_date')) patch.delivered_date = today; patch.logistics_remarks = 'SERVED'; }
          else { if (anyHas('delivered_date')) patch.delivered_date = null; patch.logistics_remarks = st === 'WIP' ? 'PARTIAL' : 'UNSERVED'; }
        } else if (!st && (hasD || touched('logistics_remarks'))) {
          if (!hasD || !patch.delivered_date) { if (!touched(stF.c)) patch[stF.c] = null; }
          if (hasD && patch.delivered_date) patch[stF.c] = 'DONE';
        }
      }
    }
  }
  // delivery rules
  if (sec === PM_SECTIONS.logi) {
    var hasDate = 'delivered_date' in patch, hasSt = 'logistics_remarks' in patch;
    if (hasDate && patch.delivered_date && !patch.logistics_remarks && (!hasSt || !vals.logistics_remarks)) { patch.logistics_remarks = 'SERVED'; }
    if (hasDate && patch.delivered_date === null && !hasSt && lines.every(function (l) { return /^SERVED/i.test(l.logistics_remarks || ''); })) patch.logistics_remarks = 'UNSERVED';
    if (hasSt && patch.logistics_remarks === 'SERVED' && !patch.delivered_date) {
      var missing = lines.filter(function (l) { return !(hasDate ? patch.delivered_date : l.delivered_date); }).length;
      if (missing) return { error: 'SERVED needs a delivered date.' };
    }
  }
  // kapag may bagong petsa, burahin ang lumang note na galing sa sheet ("N/A", "-" etc.)
  sec.fields.forEach(function (f) { if (f.clears && patch[f.c]) patch[f.clears] = null; });
  return { patch: patch, warn: warn };
}

// ───────────── PATCH sa Supabase + log ─────────────
async function pmApplyPatch(lines, patch, secId) {
  var by = pmUserName(), role = pmRole(), nowIso = new Date().toISOString();
  var body = {}; for (var k in patch) body[k] = patch[k];
  body.app_updated_at = nowIso; body.app_updated_by = by;
  var keys = lines.map(function (l) { return l.line_key; }), done = 0, logRows = [], byKey = {};
  PM.lines.forEach(function (l) { byKey[l.line_key] = l; });
  for (var i = 0; i < keys.length; i += 40) {
    var chunk = keys.slice(i, i + 40);
    var filter = chunk.length === 1 ? 'line_key=eq.' + encodeURIComponent(chunk[0])
      : 'line_key=in.(' + chunk.map(function (x) { return encodeURIComponent('"' + x.replace(/"/g, '\\"') + '"'); }).join(',') + ')';
    var res = await fetch(erpUrl('erp_plant_lines') + '?' + filter, { method: 'PATCH', headers: erpHeaders({ 'Prefer': 'return=representation' }), body: JSON.stringify(body) });
    if (!res.ok) {
      var t = await res.text();
      throw new Error(/app_updated_at|PGRST204|column/i.test(t) ? /st_[a-z]+/.test(t) ? 'The status buttons need a one-time database update \u2014 run plant-monitor-flow.sql in Supabase first.' : 'The database needs the new columns \u2014 run the updated plant-monitor-table.sql in Supabase first.' : 'Save failed (' + res.status + '): ' + t.slice(0, 200));
    }
    var back = await res.json();
    if (!back.length) throw new Error('These lines no longer exist (they may have been removed by an import). Refresh the page.');
    back.forEach(function (row) { var l = byKey[row.line_key]; if (l) { for (var c in patch) { if (String(l[c] == null ? '' : l[c]) !== String(row[c] == null ? '' : row[c])) logRows.push({ line_key: l.line_key, sof_no: l.sof_no, jo_no: l.jo_no, dept: secId, field: c, old_value: l[c] == null ? null : String(l[c]), new_value: row[c] == null ? null : String(row[c]), changed_by: by, changed_role: role, changed_at: nowIso }); } for (var c2 in row) l[c2] = row[c2]; l._st = null; } });
    done += back.length;
  }
  if (logRows.length) {
    try {
      for (var j = 0; j < logRows.length; j += 300) {
        var lr = await fetch(erpUrl('erp_plant_log'), { method: 'POST', headers: erpHeaders({ 'Prefer': 'return=minimal' }), body: JSON.stringify(logRows.slice(j, j + 300)) });
        if (!lr.ok) throw new Error('log ' + lr.status);
      }
    } catch (e) { erpShowToast('Saved, but the update history could not be recorded (run plant-monitor-table.sql).', 'warning'); }
  }
  return done;
}

function pmAfterSave(openKey) {
  pmAnalyzeAll(); pmRenderAll();
  if (openKey) pmOpenLine(encodeURIComponent(openKey).replace(/'/g, '%27'));
}

// ───────────── ISANG LINE ─────────────
function pmFieldsOf(sec) {   // itago ang Status field kung wala pa ang st_ columns sa database
  var has = PM.lines.length && ('st_prog' in PM.lines[0]);
  return sec.fields.filter(function (f) { return f.t !== 'state' || has; });
}
function pmEditInput(f, val, pre) {
  var id = (pre || 'pmE_') + f.c, v = val == null ? '' : String(val);
  if (f.t === 'state') {
    var os = [['PENDING', 'Pending'], ['WIP', 'In progress'], ['DONE', 'Done']];
    if (f.c !== 'st_done' && f.c !== 'st_logi') os.push(['NA', 'Not included']);
    return '<select class="form-select form-select-sm" id="' + id + '">' + (pre === 'pmB_' ? '<option value="">\u2014 leave as is \u2014</option>' : '') +
      os.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === v ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>';
  }
  if (f.t === 'date') return '<input type="date" class="form-control form-control-sm" id="' + id + '" value="' + pmEsc(pmIsoDate(v)) + '"' + (f.fin ? ' max="' + pmTodayIso() + '"' : '') + '>';
  if (f.t === 'sel') {
    var opts = f.opts.slice(); if (v && opts.indexOf(v.toUpperCase()) === -1) opts.push(v);
    return '<select class="form-select form-select-sm" id="' + id + '">' + opts.map(function (o) { return '<option value="' + pmEsc(o) + '"' + (o.toUpperCase() === v.toUpperCase() ? ' selected' : '') + '>' + pmEsc(o || '— not set —') + '</option>'; }).join('') + '</select>';
  }
  return '<input type="text" class="form-control form-control-sm" id="' + id + '" value="' + pmEsc(v) + '"' + (f.list ? ' list="' + id + '_l"' : '') + ' maxlength="300">' +
    (f.list ? '<datalist id="' + id + '_l">' + f.list.map(function (o) { return '<option value="' + pmEsc(o) + '">'; }).join('') + '</datalist>' : '');
}
function pmEditOpen(secId, encKey) {
  var l = pmFindLine(decodeURIComponent(encKey)), sec = PM_SECTIONS[secId], host = document.getElementById('pmf-form-' + secId) || document.getElementById('pmEditHost');
  if (!l || !sec || !host || !pmCanEdit(secId)) return;
  pmEditClose();
  var eff = typeof pmfStates === 'function' ? pmfStates(l)[secId] : null;
  host.innerHTML = '<div class="pm-edit"><div class="pm-edit-h"><b><i class="bi bi-pencil-square me-1"></i>Update \u2014 ' + pmEsc(sec.label) + '</b>' +
    '<span class="pm-dim small ms-2">leave a box empty to clear it</span></div><div class="pm-edit-grid">' +
    pmFieldsOf(sec).map(function (f) { return '<label><span>' + pmEsc(f.l) + '</span>' + pmEditInput(f, f.t === 'state' ? (eff ? eff.s : 'PENDING') : l[f.c]) + '</label>'; }).join('') + '</div>' +
    '<div class="pm-edit-act"><button class="btn btn-sm btn-primary" id="pmEditSave" onclick="pmEditSave(\'' + secId + '\',\'' + encKey + '\')"><i class="bi bi-check2 me-1"></i>Save</button> ' +
    '<button class="btn btn-sm btn-outline-secondary" onclick="pmEditClose()">Cancel</button>' +
    (sec.fields.some(function (f) { return f.fin; }) && secId !== 'logi' && secId !== 'done' ? ' <button class="btn btn-sm btn-outline-success ms-2" onclick="pmEditToday(\'' + secId + '\')" title="Set the finished date to today"><i class="bi bi-calendar-check me-1"></i>Finished today</button>' : '') +
    '</div></div>';
  host.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function pmEditToday(secId) { PM_SECTIONS[secId].fields.forEach(function (f) { if (f.fin) { var e = document.getElementById(pmFieldId(f.c)); if (e) e.value = pmTodayIso(); } }); }
function pmEditClose() { var h = document.getElementById('pmEditHost'); if (h) h.innerHTML = ''; document.querySelectorAll('.pmf-form').forEach(function (e) { e.innerHTML = ''; }); }
async function pmEditSave(secId, encKey) {
  var l = pmFindLine(decodeURIComponent(encKey)), sec = PM_SECTIONS[secId]; if (!l || !pmCanEdit(secId)) return;
  var vals = {}; sec.fields.forEach(function (f) { var e = document.getElementById(pmFieldId(f.c)); if (!e) return; var cur = f.t === 'date' ? pmIsoDate(l[f.c]) : f.t === 'state' ? (typeof pmfStates === 'function' ? pmfStates(l)[secId].s : '') : String(l[f.c] == null ? '' : l[f.c]); if (String(e.value).trim() !== cur.trim()) vals[f.c] = e.value; });
  if (!Object.keys(vals).length) { erpShowToast('No changes to save.', 'info'); return; }
  var b = pmBuildPatch(sec, vals, [l]);
  if (b.error) { erpShowToast(b.error, 'warning'); return; }
  if (b.warn.length && !confirm(b.warn.join('\n') + '\n\nSave anyway?')) return;
  var btn = document.getElementById('pmEditSave'); btn.disabled = true;
  try { await pmApplyPatch([l], b.patch, secId); erpShowToast('✅ ' + sec.label + ' updated', 'success'); pmAfterSave(l.line_key); }
  catch (e) { erpShowToast(String(e.message || e), 'danger'); btn.disabled = false; }
}

// Cancel / ibalik ang isang line (Management)
async function pmCancelLine(encKey, undo) {
  var l = pmFindLine(decodeURIComponent(encKey)); if (!l || !pmCanCancel()) return;
  if (!confirm(undo ? 'Restore this line (remove the CANCELLED status)?' : 'Mark this line as CANCELLED? It will no longer count in the dashboard.')) return;
  try {
    await pmApplyPatch([l], { sheet_status: undo ? null : 'CANCELLED' }, 'plan');
    erpShowToast(undo ? 'Line restored' : 'Line cancelled', 'success'); pmAfterSave(l.line_key);
  } catch (e) { erpShowToast(String(e.message || e), 'danger'); }
}

// ───────────── HISTORY ng line ─────────────
async function pmLoadHistory(key) {
  var host = document.getElementById('pmHist'); if (!host) return;
  try {
    var res = await fetch(erpUrl('erp_plant_log') + '?select=dept,field,old_value,new_value,changed_by,changed_at&line_key=eq.' + encodeURIComponent(key) + '&order=changed_at.desc&limit=25', { headers: erpHeaders() });
    if (!res.ok) { host.innerHTML = ''; return; }
    var rows = await res.json();
    if (!rows.length) { host.innerHTML = '<div class="pm-dim small mt-3"><i class="bi bi-clock-history me-1"></i>No updates made in the system yet.</div>'; return; }
    var lbl = function (c) { for (var s in PM_SECTIONS) for (var i = 0; i < PM_SECTIONS[s].fields.length; i++) if (PM_SECTIONS[s].fields[i].c === c) return PM_SECTIONS[s].label + ' • ' + PM_SECTIONS[s].fields[i].l; return c === 'sheet_status' ? 'Status' : c; };
    var show = function (c, v) { return v == null || v === '' ? '<span class="pm-dim">—</span>' : pmEsc(/^\d{4}-\d{2}-\d{2}$/.test(v) ? pmFmtDate(v, true) : (/^st_/.test(c) && typeof PMF_STATE !== 'undefined' && PMF_STATE[v] ? PMF_STATE[v].label : v)); };
    host.innerHTML = '<h6 class="mt-3 mb-2"><i class="bi bi-clock-history me-1"></i>Update history</h6><div class="erp-table-wrap"><table class="erp-table pm-tl"><tbody>' + rows.map(function (r) {
      return '<tr><td class="pm-nowrap pm-dim">' + pmEsc(new Date(r.changed_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '</td><td class="pm-nowrap"><b>' + pmEsc(r.changed_by || '—') + '</b></td><td>' + pmEsc(lbl(r.field)) + '</td><td>' + show(r.field, r.old_value) + ' → <b>' + show(r.field, r.new_value) + '</b></td></tr>';
    }).join('') + '</tbody></table></div>';
  } catch (e) { host.innerHTML = ''; }
}

// ───────────── MARAMING LINE (bulk) ─────────────
var PM_SEL = {};
function pmSelCount() { return Object.keys(PM_SEL).length; }
function pmSelToggle(encKey, on) { var k = decodeURIComponent(encKey); if (on) PM_SEL[k] = 1; else delete PM_SEL[k]; pmRenderBulkBar(); }
function pmSelPage(on) {
  var rows = pmListLines(), from = (PM.list.page - 1) * PM_PAGE;
  rows.slice(from, from + PM_PAGE).forEach(function (l) { if (on) PM_SEL[l.line_key] = 1; else delete PM_SEL[l.line_key]; });
  pmRenderList(); pmRenderBulkBar();
}
function pmSelAllFiltered() { pmListLines().forEach(function (l) { PM_SEL[l.line_key] = 1; }); pmRenderList(); pmRenderBulkBar(); }
function pmSelClear() { PM_SEL = {}; pmRenderList(); pmRenderBulkBar(); }
function pmRenderBulkBar() {
  var bar = document.getElementById('pmBulkBar'); if (!bar) return;
  var n = pmSelCount();
  if (!pmCanEditAny() || !n) { bar.style.display = 'none'; bar.innerHTML = ''; return; }
  var total = pmListLines().length;
  bar.style.display = '';
  bar.innerHTML = '<span><i class="bi bi-check2-square me-1"></i><b>' + pmNum(n) + '</b> line' + (n === 1 ? '' : 's') + ' selected</span>' +
    '<button class="btn btn-sm btn-primary" onclick="pmBulkOpen()"><i class="bi bi-pencil-square me-1"></i>Update selected</button>' +
    (n < total ? '<button class="btn btn-sm btn-outline-secondary" onclick="pmSelAllFiltered()">Select all ' + pmNum(total) + ' in this list</button>' : '') +
    '<button class="btn btn-sm btn-link" onclick="pmSelClear()">Clear</button>';
}
function pmBulkOpen() {
  var secs = pmEditableSections().filter(function (s) { return s !== 'plan'; }).concat(pmCanEdit('plan') ? ['plan'] : []);
  if (!pmSelCount() || !secs.length) return;
  document.getElementById('pmBulkSec').innerHTML = secs.map(function (s) { return '<option value="' + s + '">' + pmEsc(PM_SECTIONS[s].label) + '</option>'; }).join('');
  pmBulkFields();
  document.getElementById('pmBulkCount').textContent = pmNum(pmSelCount());
  bootstrap.Modal.getOrCreateInstance(document.getElementById('pmBulkModal')).show();
}
function pmBulkFields() {
  var sec = PM_SECTIONS[document.getElementById('pmBulkSec').value];
  document.getElementById('pmBulkFields').innerHTML = pmFieldsOf(sec).map(function (f) { return '<label><span>' + pmEsc(f.l) + '</span>' + pmEditInput(f, '', 'pmB_') + '</label>'; }).join('');
  if (sec.fields.some(function (f) { return f.fin; }) && document.getElementById('pmBulkSec').value !== 'logi' && document.getElementById('pmBulkSec').value !== 'done')
    document.getElementById('pmBulkFields').insertAdjacentHTML('beforeend', '<div><button class="btn btn-sm btn-outline-success" type="button" onclick="pmBulkToday()">Finished today</button></div>');
  document.getElementById('pmBulkNote').textContent = 'Only the boxes you fill in are applied to every selected line. Empty boxes are left as they are.';
}
function pmBulkToday() { var sec = PM_SECTIONS[document.getElementById('pmBulkSec').value]; sec.fields.forEach(function (f) { if (f.fin) { var e = document.getElementById('pmB_' + f.c); if (e) e.value = pmTodayIso(); } }); }
async function pmBulkSave() {
  var secId = document.getElementById('pmBulkSec').value, sec = PM_SECTIONS[secId]; if (!pmCanEdit(secId)) return;
  var lines = Object.keys(PM_SEL).map(pmFindLine).filter(Boolean), vals = {};
  sec.fields.forEach(function (f) { var e = document.getElementById('pmB_' + f.c); if (e && String(e.value).trim() !== '') vals[f.c] = e.value; });
  if (!Object.keys(vals).length) { erpShowToast('Fill in at least one box.', 'warning'); return; }
  if (!lines.length) { erpShowToast('The selected lines are no longer available. Refresh the page.', 'warning'); return; }
  var b = pmBuildPatch(sec, vals, lines);
  if (b.error) { erpShowToast(b.error, 'warning'); return; }
  var msg = 'Update ' + pmNum(lines.length) + ' line' + (lines.length === 1 ? '' : 's') + ' — ' + sec.label + ':\n' + sec.fields.filter(function (f) { return f.c in vals; }).map(function (f) { return '  ' + f.l + ' = ' + (f.t === 'date' ? pmFmtDate(vals[f.c], true) : vals[f.c]); }).join('\n') + (b.warn.length ? '\n\n⚠ ' + b.warn.join('\n⚠ ') : '') + '\n\nContinue?';
  if (!confirm(msg)) return;
  var btn = document.getElementById('pmBulkGo'), orig = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Saving…';
  try {
    var n = await pmApplyPatch(lines, b.patch, secId);
    bootstrap.Modal.getInstance(document.getElementById('pmBulkModal')).hide();
    erpShowToast('✅ ' + sec.label + ' updated on ' + pmNum(n) + ' line' + (n === 1 ? '' : 's'), 'success');
    PM_SEL = {}; pmAfterSave(null); pmRenderBulkBar();
  } catch (e) { erpShowToast(String(e.message || e), 'danger'); }
  finally { btn.innerHTML = orig; btn.disabled = false; }
}
