// ============================================================
// GEMCOR ERP — Catmon Plant Monitoring v1.0
// Dashboard (SOF Monitoring) + listahan ng JO lines + Import mula sa CATMON PLANT MONITORING sheet.
//
// Data: erp_plant_lines (isang row = isang JO line item)  ← import ng tab "2026 PRODUCTION DASHBOARD V2"
// SOF Amount: erp_sof_summary (Total Amount ng SOF Summary)  ← pareho sa Project Costing
//
// Mga stage (rule-based, para madaling ipaliwanag at i-check):
//   DELIVERED = may delivered date O "SERVED" ang Logistics remarks
//   FINISHED GOODS = tapos na (may Date of Completion) pero hindi pa delivered
//   WORK IN PROGRESS = hindi pa tapos, pero may natapos nang kahit isang production department
//   PRE-PRODUCTION = wala pang natapos na production department (Program / materials / hold)
//   CANCELLED = CANCELLED / REMOVED (hindi binibilang)
// ============================================================

var PM_NEAR_AGE_DAYS = 14;      // FG na lampas dito ang edad ng completion nang walang delivery record = "needs update"
var PM_SUSPECT_DAYS = 400;      // dept finished date na lampas dito mula SOF received = kahina-hinalang petsa (typo sa taon)
var PM_STALE_DAYS = 2;          // gaano katagal bago ituring na lumang data ang huling import
var PM_PAGE = 50;

var PM = {
  lines: [], byKey: {}, sofAmt: {}, sofInfo: {}, sofMeta: { count: 0, minSof: null }, tableMissing: false,
  asOf: null, lastSync: null, loading: false,
  f: { month: '', sof: '', client: '', project: '' },
  list: { q: '', show: 'active', sort: 'oldest', page: 1 },
  imp: null
};

// ───────────── utils ─────────────
function pmEsc(s) { return (typeof erpEsc === 'function') ? erpEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function pmNum(n) { n = Number(n); return isFinite(n) ? n.toLocaleString('en-PH') : '0'; }
function pmPeso(n) { n = Number(n); if (!isFinite(n)) n = 0; return '\u20B1' + n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function pmPesoShort(n) {
  n = Number(n) || 0; var a = Math.abs(n);
  if (a >= 1e9) return '\u20B1' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '\u20B1' + (n / 1e6).toFixed(2) + 'M';
  if (a >= 1e3) return '\u20B1' + (n / 1e3).toFixed(1) + 'K';
  return '\u20B1' + n.toFixed(0);
}
function pmPct(n, d) { return (isFinite(n) ? n : 0).toFixed(d == null ? 1 : d) + '%'; }
function pmDayNum(iso) { if (!iso) return null; var p = String(iso).slice(0, 10).split('-'); return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000); }
function pmIsoFromDay(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
function pmFmtDate(iso, withYear) {
  if (!iso) return '\u2014';
  var d = new Date(pmDayNum(iso) * 86400000);
  return d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: withYear === false ? undefined : 'numeric' });
}
function pmTodayIso() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }); }
function pmMonthLabel(ym) { var p = ym.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, 1)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', year: 'numeric' }); }
function pmCanImport() { var r = ''; try { r = localStorage.getItem('ivm_userRole') || ''; } catch (e) {} return r === 'warehouse' || r === 'management'; }

// ═══════════════════════════════════════════════════════════
// IMPORT PARSER — binabasa ang columns ayon sa pangalan ng header (hindi sa posisyon)
// ═══════════════════════════════════════════════════════════
var PM_FIELDS = [
  { c: 'jo_no', m: 'eq:jo', t: 'txt', req: 1 },
  { c: 'sof_no', m: 'eq:sof', t: 'txt', req: 1 },
  { c: 'po_no', m: 'eq:po', t: 'txt' },
  { c: 'qty', m: 'eq:qty', t: 'num' },
  { c: 'unit', m: 'eq:unit', t: 'txt' },
  { c: 'profile', m: 'eq:profile', t: 'txt' },
  { c: 'classification', m: 'eq:classification', t: 'txt' },
  { c: 'client_project', m: 'st:clientprojectname', t: 'txt' },
  { c: 'item_no', m: 'st:itemno', t: 'txt' },
  { c: 'description', m: 'eq:description', t: 'txt' },
  { c: 'sof_received', m: 'st:sofreceived', t: 'date', req: 1 },
  { c: 'hold_date', m: 'st:hold', t: 'date' },
  { c: 'requested_delivery', m: 'st:requesteddelivery', t: 'date' },
  { c: 'date_committed', m: 'st:datecommit', t: 'date' },
  { c: 'prog_received', m: 'st:receivedsdfrom', t: 'date' },
  { c: 'prog_deadline', m: 'st:programdeadline', t: 'date' },
  { c: 'prog_finished', m: 'st:datefinishedprogram', t: 'date' },
  { c: 'designation', m: 'st:designation', t: 'txt' },
  { c: 'eng_remarks', m: 'st:remarkseng', t: 'txt' },
  { c: 'mach_remarks', m: 'st:remarksmachin', t: 'txt' },
  { c: 'mach_finished', m: 'st:datefinishedmachin', t: 'date' },
  { c: 'fab_remarks', m: 'st:remarksfabrication', t: 'txt' },
  { c: 'fab_finished', m: 'st:datefinishedfabrication', t: 'date' },
  { c: 'bus_remarks', m: 'eq:remarks', g: 'busbarring', t: 'txt' },
  { c: 'comp_remarks', m: 'st:componentsremarks', t: 'txt' },
  { c: 'bus_finished', m: 'st:overalldatefinishedbusbarring', t: 'date' },
  { c: 'pc_remarks', m: 'st:remarkspowdercoating', t: 'txt' },
  { c: 'pc_finished', m: 'st:datefinishedpowdercoating', t: 'date' },
  { c: 'fa_remarks', m: 'st:remarksfinalassembly', t: 'txt' },
  { c: 'fa_finished', m: 'st:datefinishedfinalassembly', t: 'date' },
  { c: 'wir_remarks', m: 'st:remarkswir', t: 'txt' },
  { c: 'wir_finished', m: 'st:datefinishedwir', t: 'date' },
  { c: 'qc_status', m: 'st:qcstatus', t: 'txt' },
  { c: 'overall_finished', m: 'st:overallfinished', t: 'txt' },
  { c: 'fgts_no', m: 'st:fgts', t: 'txt' },
  { c: 'completion_date', m: 'st:dateofcompletion', t: 'date', note: 'completion_note' },
  { c: 'logistics_received', m: 'eq:received', t: 'date' },
  { c: 'dr_no', m: 'st:drinvoice', t: 'txt' },
  { c: 'logistics_remarks', m: 'eq:remarks', g: 'logistics', t: 'txt' },
  { c: 'delivered_date', m: 'eq:delivered', t: 'date', note: 'delivered_note' }
];
var PM_LABELS = { jo_no: 'JO#', sof_no: 'SOF#', sof_received: 'SOF RECEIVED', date_committed: 'DATE COMMITED', completion_date: 'DATE OF COMPLETION', delivered_date: 'DELIVERED', logistics_remarks: 'REMARKS (Logistics)', bus_remarks: 'REMARKS (Busbarring)', sheet_status: 'STATUS (column after ACTUAL DELIVERY)' };

function pmNorm(v) { return String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]/g, ''); }
function pmClean(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return isFinite(v) ? String(v) : '';
  if (v instanceof Date) return '';
  var s = String(v).replace(/\r/g, '').trim();
  if (/^#(VALUE|REF|N\/A|DIV\/0|NAME|NUM|NULL)[!?]?$/i.test(s)) return '';
  return s;
}
function pmTxt(v) {
  if (typeof v === 'number') return isFinite(v) ? (Math.floor(v) === v ? String(v) : String(v)) : null;
  var s = pmClean(v); return s === '' ? null : s;
}
function pmNumber(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  var s = pmClean(v).replace(/[^0-9.\-]/g, ''); if (!s || s === '-' || s === '.') return null;
  var n = parseFloat(s); return isNaN(n) ? null : n;
}
var PM_MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function pmIso(y, m, d) {
  if (y < 100) y += 2000;
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  var dt = new Date(Date.UTC(y, m - 1, d)); if (dt.getUTCMonth() !== m - 1) return null;
  return dt.toISOString().slice(0, 10);
}
// → { iso } kung petsa, { text } kung may nakasulat na hindi petsa, {} kung blangko
function pmDate(v) {
  if (v === null || v === undefined || v === '') return {};
  if (v instanceof Date) { var iso0 = isNaN(v) ? null : pmIso(v.getFullYear(), v.getMonth() + 1, v.getDate()); return iso0 ? { iso: iso0 } : {}; }
  if (typeof v === 'number') {
    if (v > 20000 && v < 80000) { var iso1 = new Date(Math.round((Math.floor(v) - 25569) * 86400000)).toISOString().slice(0, 10); var y1 = +iso1.slice(0, 4); return (y1 >= 2000 && y1 <= 2100) ? { iso: iso1 } : { text: 'Invalid date (' + v + ')' }; }
    return { text: String(v) };
  }
  var s = pmClean(v); if (!s) return {};
  if (/^(-+|n\/?a|tba|none|false|true|0)$/i.test(s)) return {};      // placeholder lang ("-", "N/A", "TBA") = walang petsa, hindi mali
  s = s.replace(/[+*`\]\[]+$/g, '').trim();
  var m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { var a = pmIso(+m[1], +m[2], +m[3]); return a ? { iso: a } : { text: s }; }
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/))) { var b = pmIso(+m[3], +m[1], +m[2]); return b ? { iso: b } : { text: s }; }    // M/D/YYYY (US, tulad ng sheet)
  if ((m = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*\.?[-\s,]*(\d{2,4})$/))) { var mo = PM_MON[m[2].toLowerCase()]; var c = mo ? pmIso(+m[3], mo, +m[1]) : null; return c ? { iso: c } : { text: s }; }
  if ((m = s.match(/^([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/))) { var mo2 = PM_MON[m[1].toLowerCase()]; var d2 = mo2 ? pmIso(+m[3], mo2, +m[2]) : null; return d2 ? { iso: d2 } : { text: s }; }
  return { text: s };
}

function pmFindCol(heads, spec, groups, used) {
  var parts = spec.m.split(':'), mode = parts[0], key = parts[1], hits = [];
  for (var i = 0; i < heads.length; i++) {
    if (!heads[i]) continue;
    var ok = mode === 'eq' ? heads[i] === key : heads[i].indexOf(key) === 0;
    if (ok && !used[i]) hits.push(i);
  }
  if (!hits.length) return -1;
  if (spec.g) { for (var j = 0; j < hits.length; j++) if ((groups[hits[j]] || '').indexOf(spec.g) === 0) return hits[j]; return -2; }   // -2 = may header pero hindi malaman ang department
  return hits[0];
}

// aoa = array of rows. Returns { error } o { rows, stats, missing, notes }
function pmParseMaster(aoa) {
  var hdr = -1, heads = [];
  for (var r = 0; r < Math.min(aoa.length, 15); r++) {
    var h = (aoa[r] || []).map(pmNorm);
    if (h.indexOf('jo') !== -1 && h.indexOf('sof') !== -1 && h.some(function (x) { return x.indexOf('itemno') === 0; })) { hdr = r; heads = h; break; }
  }
  if (hdr === -1) return { error: 'Hindi nahanap ang header row (JO#, SOF#, ITEM No.). Siguraduhing ang tab na "2026 PRODUCTION DASHBOARD V2" ang gamit mo.' };

  // department group labels (nasa row sa itaas ng header): MACHINERIES, FABRICATION, BUSBARRING ...
  var groups = [], cur = '', gr = hdr > 0 ? (aoa[hdr - 1] || []) : [];
  for (var i = 0; i < heads.length; i++) {
    var lab = gr[i];
    if (typeof lab === 'string' && pmNorm(lab)) cur = pmNorm(lab);
    groups[i] = cur;
  }
  var used = {}, col = {}, missing = [], notes = [];
  PM_FIELDS.forEach(function (sp) {
    var idx = pmFindCol(heads, sp, groups, used);
    if (idx === -2) {   // duplicate na "REMARKS": una = Busbarring, huli = Logistics
      var all = []; heads.forEach(function (x, k) { if (x === 'remarks') all.push(k); });
      idx = sp.g === 'busbarring' ? all[0] : all[all.length - 1];
      if (idx !== undefined) notes.push('Column "REMARKS" ay itinalaga ayon sa pagkakasunod (' + sp.g + ').'); else idx = -1;
    }
    if (idx >= 0) { col[sp.c] = idx; used[idx] = 1; } else if (sp.req) { missing.push(sp.c); } else { missing.push(sp.c); }
  });
  var reqMissing = PM_FIELDS.filter(function (sp) { return sp.req && col[sp.c] === undefined; }).map(function (sp) { return PM_LABELS[sp.c] || sp.c; });
  if (reqMissing.length) return { error: 'Kulang ang kailangang column: ' + reqMissing.join(', ') };

  // STATUS column (walang header sa sheet): dalawang column pagkatapos ng "ACTUAL DELIVERY"
  var statusCol = -1, ad = heads.indexOf('actualdelivery');
  if (ad !== -1) {
    var cand = ad + 2, tot = 0, okc = 0;
    for (var rr = hdr + 1; rr < aoa.length; rr++) {      // buong tab: ang CANCELLED ay kakaunti at nasa ibaba rin
      var cv = pmClean((aoa[rr] || [])[cand]); if (!cv) continue; tot++;
      if (/COMPLETED|ON PROCESS|CANCEL|REMOV|REW/i.test(cv)) okc++;
    }
    if (tot >= 3 && okc / tot >= 0.8) statusCol = cand;
  }
  if (statusCol === -1) notes.push('Hindi nahanap ang STATUS column (ON PROCESS / COMPLETED / CANCELLED). Ang CANCELLED ay huhulihin na lang mula sa Logistics/QC remarks.');

  var out = [], seen = {}, st = { read: 0, jos: {}, sofs: {}, cancelled: 0, delivered: 0, completed: 0, dupKeys: 0, badDates: 0, skipped: 0, minRec: null, maxRec: null };
  for (var k = hdr + 1; k < aoa.length; k++) {
    var row = aoa[k] || [];
    var joRaw = pmTxt(row[col.jo_no]);
    if (!joRaw) continue;
    var jo = joRaw.replace(/\.0+$/, '');
    if (!/\d/.test(jo)) { st.skipped++; continue; }
    var rec = { line_key: '', jo_no: jo };
    PM_FIELDS.forEach(function (sp) {
      if (sp.c === 'jo_no') return;
      var ci = col[sp.c], v = ci === undefined ? undefined : row[ci];
      if (sp.t === 'date') {
        var d = pmDate(v);
        rec[sp.c] = d.iso || null;
        if (sp.note) rec[sp.note] = d.text || null;
        else if (d.text) st.badDates++;
      } else if (sp.t === 'num') rec[sp.c] = pmNumber(v);
      else {
        var t = pmTxt(v);
        if ((sp.c === 'sof_no' || sp.c === 'item_no' || sp.c === 'po_no') && t) t = t.replace(/\.0+$/, '');
        rec[sp.c] = t;
      }
    });
    rec.sheet_status = statusCol >= 0 ? pmTxt(row[statusCol]) : null;
    var base = jo + '|' + (rec.item_no || ''), key = base, n = 1;
    while (seen[key]) { n++; key = base + '#' + n; }
    if (n > 1) st.dupKeys++;
    seen[key] = 1; rec.line_key = key;
    out.push(rec); st.read++; st.jos[jo] = 1; if (rec.sof_no) st.sofs[rec.sof_no] = 1;
    if (rec.sof_received) { if (!st.minRec || rec.sof_received < st.minRec) st.minRec = rec.sof_received; if (!st.maxRec || rec.sof_received > st.maxRec) st.maxRec = rec.sof_received; }
  }
  var asOf = pmTodayIso();
  out.forEach(function (x) { var d = pmDerive(x, asOf); if (d.stage === 'CANCELLED') st.cancelled++; else if (d.stage === 'DELIVERED') st.delivered++; if (d.completed) st.completed++; });
  st.jos = Object.keys(st.jos).length; st.sofs = Object.keys(st.sofs).length;
  return { rows: out, stats: st, missing: missing, notes: notes };
}

// ═══════════════════════════════════════════════════════════
// ENGINE — stage, aging, overdue, data checks (per line) at aggregate (per filter)
// ═══════════════════════════════════════════════════════════
var PM_DEPTS = [
  { id: 'prog', label: 'Program', fin: 'prog_finished', rem: 'eng_remarks', prod: false },
  { id: 'mach', label: 'Machineries', fin: 'mach_finished', rem: 'mach_remarks', prod: true },
  { id: 'fab', label: 'Fabrication', fin: 'fab_finished', rem: 'fab_remarks', prod: true },
  { id: 'bus', label: 'Busbarring', fin: 'bus_finished', rem: 'bus_remarks', rem2: 'comp_remarks', prod: true },
  { id: 'pc', label: 'Powder Coating', fin: 'pc_finished', rem: 'pc_remarks', prod: true },
  { id: 'fa', label: 'Final Assembly', fin: 'fa_finished', rem: 'fa_remarks', prod: true },
  { id: 'wir', label: 'Wiring', fin: 'wir_finished', rem: 'wir_remarks', prod: true }
];
var PM_STAGES = {
  PRE: { label: 'PRE-PRODUCTION', short: 'Pre-production', color: '#a78bfa' },
  WIP: { label: 'WORK IN PROGRESS', short: 'Work in progress', color: '#38bdf8' },
  FG: { label: 'FINISHED GOODS', short: 'Finished goods', color: '#fbbf24' },
  DELIVERED: { label: 'DELIVERED', short: 'Delivered', color: '#34d399' },
  CANCELLED: { label: 'CANCELLED', short: 'Cancelled', color: '#94a3b8' }
};
// Mga "needs update" check — owner = sinong department ang dapat mag-update
var PM_CHECKS = [
  { id: 'NO_DELIVERY', label: 'Finished, but no delivery record', owner: 'Logistics', hint: 'Tapos na ang line nang higit ' + PM_NEAR_AGE_DAYS + ' araw pero walang delivered date / SERVED sa Logistics.' },
  { id: 'DELIV_MISMATCH', label: 'Delivered date, status still UNSERVED', owner: 'Logistics', hint: 'May delivered date pero UNSERVED pa rin ang Logistics remarks.' },
  { id: 'OVERDUE', label: 'Past committed date, not finished', owner: 'Production', hint: 'Lampas na ang committed date (o requested delivery kung wala) pero hindi pa tapos.' },
  { id: 'NO_COMMIT', label: 'No committed date', owner: 'Sales / Planning', hint: 'Walang DATE COMMITED ang line.' },
  { id: 'DATE_ODD', label: 'Suspicious dates', owner: 'Concerned department', hint: 'May finished date na mas maaga sa SOF received, o higit ' + PM_SUSPECT_DAYS + ' araw pagkatapos nito (posibleng typo sa taon).' },
  { id: 'NO_AMOUNT', label: 'SOF has no amount', owner: 'Sales / Admin', hint: 'Walang Total Amount ang SOF sa SOF Summary, kaya hindi mabibilang ang halaga nito.' }
];

function pmSofNum(s) { var n = parseInt(String(s || '').replace(/[^0-9]/g, ''), 10); return isNaN(n) ? null : n; }

function pmDerive(l, asOf) {
  var asDay = pmDayNum(asOf);
  var ls = String(l.logistics_remarks || '').toUpperCase().trim(), ss = String(l.sheet_status || '').toUpperCase(), qc = String(l.qc_status || '').toUpperCase();
  var cancelled = /CANCEL|REMOV/.test(ss) || /^CANCEL/.test(ls) || /CANCEL/.test(qc);
  var delivered = !!l.delivered_date || /^SERVED/.test(ls);
  var partial = !delivered && /^PARTIAL/.test(ls);
  var completed = !!l.completion_date;
  var prodFin = PM_DEPTS.some(function (d) { return d.prod && l[d.fin]; });
  var stage = cancelled ? 'CANCELLED' : delivered ? 'DELIVERED' : completed ? 'FG' : prodFin ? 'WIP' : 'PRE';
  var recDay = pmDayNum(l.sof_received), compDay = pmDayNum(l.completion_date);
  var commitIso = l.date_committed || l.requested_delivery || null, commitDay = pmDayNum(commitIso);
  var d = { stage: stage, cancelled: cancelled, delivered: delivered, partial: partial, completed: completed, prodFin: prodFin,
            commit: commitIso, commitFallback: !l.date_committed && !!l.requested_delivery, age: null, overdue: 0, verdict: null, late: 0, flags: [], w: 0 };
  if (recDay !== null) {
    if (stage === 'PRE' || stage === 'WIP' || stage === 'FG') d.age = Math.max(0, asDay - recDay);
    else if (stage === 'DELIVERED' && l.delivered_date) d.age = Math.max(0, pmDayNum(l.delivered_date) - recDay);   // cycle time
  }
  if ((stage === 'PRE' || stage === 'WIP') && commitDay !== null && asDay > commitDay) d.overdue = asDay - commitDay;
  if (completed && !cancelled) {
    if (commitDay !== null) { d.late = compDay - commitDay; d.verdict = compDay <= commitDay ? 'ON_TIME' : 'DELAYED'; } else d.verdict = 'NO_COMMIT';
  }
  if (!cancelled) {
    if (stage === 'FG' && compDay !== null && asDay - compDay > PM_NEAR_AGE_DAYS) d.flags.push('NO_DELIVERY');
    if (l.delivered_date && /^UNSERVED/.test(ls)) d.flags.push('DELIV_MISMATCH');
    if (d.overdue > 0) d.flags.push('OVERDUE');
    if (!l.date_committed) d.flags.push('NO_COMMIT');
    if (recDay !== null) {
      var odd = false, cols = ['prog_finished', 'mach_finished', 'fab_finished', 'bus_finished', 'pc_finished', 'fa_finished', 'wir_finished', 'completion_date'];
      for (var i = 0; i < cols.length; i++) { var x = pmDayNum(l[cols[i]]); if (x !== null && (x < recDay - 1 || x > recDay + PM_SUSPECT_DAYS)) { odd = true; break; } }
      if (odd) d.flags.push('DATE_ODD');
    }
  }
  return d;
}

// Pagkatapos ma-load: derive lahat, hatiin ang SOF amount sa mga active line ng SOF (pantay-pantay), at i-tag ang client/project
function pmAnalyzeAll() {
  var asOf = PM.asOf = pmTodayIso();
  var act = {};
  PM.lines.forEach(function (l) { l._st = null; l._d = pmDerive(l, asOf); if (!l._d.cancelled && l.sof_no) act[l.sof_no] = (act[l.sof_no] || 0) + 1; });
  var hasSummary = PM.sofMeta.count > 0, minSof = PM.sofMeta.minSof;
  PM.lines.forEach(function (l) {
    var d = l._d, amt = l.sof_no && PM.sofAmt.hasOwnProperty(l.sof_no) ? PM.sofAmt[l.sof_no] : 0;
    d.amt = amt > 0 ? amt : 0;
    d.w = (d.amt > 0 && act[l.sof_no]) ? d.amt / act[l.sof_no] : 0;
    var info = PM.sofInfo[l.sof_no];
    l._client = (info && info.client) || l.client_project || '';
    l._project = (info && info.project) || '';
    l._month = l.sof_received ? l.sof_received.slice(0, 7) : '';
    if (!d.cancelled && hasSummary && !(d.amt > 0)) {
      var n = pmSofNum(l.sof_no);
      if (n !== null && minSof !== null && n >= minSof) d.flags.push('NO_AMOUNT');     // mas lumang SOF kaysa sa SOF Summary = hindi flag
    }
    d.hay = [l.sof_no, l.jo_no, l.po_no, l._client, l._project, l.client_project, l.description, l.item_no].join(' ').toLowerCase();
  });
}

function pmAggregate(lines) {
  var A = { total: lines.length, active: 0, cancelled: 0, sofs: {}, amount: 0, partial: 0,
            st: { DELIVERED: { n: 0, sofs: {}, amt: 0 }, FG: { n: 0, sofs: {}, amt: 0 }, WIP: { n: 0, sofs: {}, amt: 0 }, PRE: { n: 0, sofs: {}, amt: 0 } },
            undelSofs: {}, ageSum: 0, ageN: 0, oldest: 0, cycleSum: 0, cycleN: 0,
            buckets: [{ l: '0\u201314', max: 14, n: 0, amt: 0 }, { l: '15\u201330', max: 30, n: 0, amt: 0 }, { l: '31\u201360', max: 60, n: 0, amt: 0 }, { l: '61\u201390', max: 90, n: 0, amt: 0 }, { l: '90+', max: 1e9, n: 0, amt: 0 }],
            ontime: 0, delayed: 0, noCommit: 0, lateSum: 0, overdue: 0, overdueSofs: {}, dept: { qc: 0, completed: 0, delivered: 0 }, noAmtSofs: {} };
  PM_DEPTS.forEach(function (d) { A.dept[d.id] = 0; });
  lines.forEach(function (l) {
    var d = l._d;
    if (d.cancelled) { A.cancelled++; return; }
    A.active++; if (l.sof_no) A.sofs[l.sof_no] = 1;
    var s = A.st[d.stage]; s.n++; if (l.sof_no) s.sofs[l.sof_no] = 1; s.amt += d.w; A.amount += d.w;
    if (d.partial) A.partial++;
    if (d.stage !== 'DELIVERED') {
      if (l.sof_no) A.undelSofs[l.sof_no] = 1;
      if (d.age !== null) {
        A.ageSum += d.age; A.ageN++; if (d.age > A.oldest) A.oldest = d.age;
        for (var b = 0; b < A.buckets.length; b++) if (d.age <= A.buckets[b].max) { A.buckets[b].n++; A.buckets[b].amt += d.w; break; }
      }
    } else if (d.age !== null) { A.cycleSum += d.age; A.cycleN++; }
    if (d.verdict === 'ON_TIME') A.ontime++; else if (d.verdict === 'DELAYED') { A.delayed++; A.lateSum += d.late; } else if (d.verdict === 'NO_COMMIT') A.noCommit++;
    if (d.overdue > 0) { A.overdue++; if (l.sof_no) A.overdueSofs[l.sof_no] = 1; }
    PM_DEPTS.forEach(function (x) { if (l[x.fin]) A.dept[x.id]++; });
    if (/PASS|^DONE/i.test(l.qc_status || '')) A.dept.qc++;
    if (d.completed) A.dept.completed++;
    if (d.stage === 'DELIVERED') A.dept.delivered++;
  });
  A.sofCount = Object.keys(A.sofs).length; A.undelCount = Object.keys(A.undelSofs).length;
  ['DELIVERED', 'FG', 'WIP', 'PRE'].forEach(function (k) { A.st[k].sofCount = Object.keys(A.st[k].sofs).length; });
  A.undelAmt = A.st.FG.amt + A.st.WIP.amt + A.st.PRE.amt;
  A.avgAge = A.ageN ? A.ageSum / A.ageN : 0;
  return A;
}

// ═══════════════════════════════════════════════════════════
// LOAD
// ═══════════════════════════════════════════════════════════
async function pmLoad(silent) {
  if (PM.loading) return;
  PM.loading = true;
  try {
    var lines = null;
    try { lines = await erpFetchAll('erp_plant_lines', 'select=*&order=line_key.asc'); PM.tableMissing = false; }
    catch (e) { PM.tableMissing = true; console.warn('[PlantMonitor] erp_plant_lines not available:', e); }
    PM.lines = lines || [];
    PM.lastSync = null;
    PM.lines.forEach(function (l) { if (l.synced_at && (!PM.lastSync || l.synced_at > PM.lastSync)) PM.lastSync = l.synced_at; });

    // SOF Amount / Client / Project — mula sa SOF Summary (parehong source ng Project Costing)
    PM.sofAmt = {}; PM.sofInfo = {}; PM.sofMeta = { count: 0, minSof: null };
    try {
      var sum = await erpFetchAll('erp_sof_summary', 'select=sof_no,total_amount,client_name,project_name&order=sof_no.asc') || [];
      sum.forEach(function (r) {
        var k = String(r.sof_no || '').trim(); if (!k) return;
        var n = Number(r.total_amount);
        if (isFinite(n) && n > 0) PM.sofAmt[k] = n;
        PM.sofInfo[k] = { client: String(r.client_name || '').trim(), project: String(r.project_name || '').trim() };
        var sn = pmSofNum(k); if (sn !== null && (PM.sofMeta.minSof === null || sn < PM.sofMeta.minSof)) PM.sofMeta.minSof = sn;
      });
      PM.sofMeta.count = sum.length;
    } catch (e) { console.warn('[PlantMonitor] SOF Summary not available:', e); }

    pmAnalyzeAll();
    pmRenderAll();
  } catch (err) {
    console.error('[PlantMonitor] load failed:', err);
    if (!silent && typeof erpShowToast === 'function') erpShowToast('Could not load plant data: ' + (err.message || err), 'danger');
  } finally { PM.loading = false; }
}

// ═══════════════════════════════════════════════════════════
// FILTERS (Month / SOF / Client / Project) — pareho ng dashboard sa sheet
// ═══════════════════════════════════════════════════════════
function pmDash(l) {
  var f = PM.f;
  if (f.month && l._month !== f.month) return false;
  if (f.sof && l.sof_no !== f.sof) return false;
  if (f.client && l._client !== f.client) return false;
  if (f.project && l._project !== f.project) return false;
  return true;
}
function pmDashLines(ignoreMonth) {
  var f = PM.f;
  return PM.lines.filter(function (l) {
    if (!ignoreMonth && f.month && l._month !== f.month) return false;
    if (f.sof && l.sof_no !== f.sof) return false;
    if (f.client && l._client !== f.client) return false;
    if (f.project && l._project !== f.project) return false;
    return true;
  });
}
function pmUniqSorted(arr, desc) {
  var seen = {}, out = [];
  arr.forEach(function (x) { if (x && !seen[x]) { seen[x] = 1; out.push(x); } });
  out.sort(function (a, b) { return desc ? (a < b ? 1 : -1) : a.localeCompare(b, undefined, { numeric: true }); });
  return out;
}
function pmFillFilters() {
  var f = PM.f;
  var months = pmUniqSorted(PM.lines.map(function (l) { return l._month; }), true);
  var selM = document.getElementById('pmFMonth');
  selM.innerHTML = '<option value="">ALL</option>' + months.map(function (m) { return '<option value="' + m + '">' + pmEsc(pmMonthLabel(m)) + '</option>'; }).join('');
  selM.value = f.month;
  var clients = pmUniqSorted(PM.lines.map(function (l) { return l._client; }));
  var selC = document.getElementById('pmFClient');
  selC.innerHTML = '<option value="">ALL</option>' + clients.map(function (c) { return '<option value="' + pmEsc(c) + '">' + pmEsc(c) + '</option>'; }).join('');
  selC.value = f.client;
  var projects = pmUniqSorted(PM.lines.filter(function (l) { return !f.client || l._client === f.client; }).map(function (l) { return l._project; }));
  var selP = document.getElementById('pmFProject');
  selP.innerHTML = '<option value="">ALL</option>' + projects.map(function (p) { return '<option value="' + pmEsc(p) + '">' + pmEsc(p) + '</option>'; }).join('');
  selP.value = f.project;
  var sofs = pmUniqSorted(PM.lines.filter(function (l) {
    return (!f.month || l._month === f.month) && (!f.client || l._client === f.client) && (!f.project || l._project === f.project);
  }).map(function (l) { return l.sof_no; }), true).sort(function (a, b) { return (pmSofNum(b) || 0) - (pmSofNum(a) || 0); });
  document.getElementById('pmSofList').innerHTML = sofs.slice(0, 3000).map(function (s) { return '<option value="' + pmEsc(s) + '">'; }).join('');
  document.getElementById('pmFSof').value = f.sof;
}
function pmOnFilter(which) {
  var f = PM.f;
  if (which === 'month') f.month = document.getElementById('pmFMonth').value;
  else if (which === 'client') { f.client = document.getElementById('pmFClient').value; f.project = ''; if (f.sof) { var s0 = PM.lines.filter(function (l) { return l.sof_no === f.sof; })[0]; if (!s0 || (f.client && s0._client !== f.client)) f.sof = ''; } }
  else if (which === 'project') { f.project = document.getElementById('pmFProject').value; if (f.sof) { var s1 = PM.lines.filter(function (l) { return l.sof_no === f.sof; })[0]; if (!s1 || (f.project && s1._project !== f.project)) f.sof = ''; } }
  else if (which === 'sof') {
    var v = document.getElementById('pmFSof').value.trim().replace(/\.0+$/, '');
    if (v === f.sof) return;                 // walang pagbabago (hal. blur lang) — huwag nang i-render ulit, para hindi mawala ang click sa row
    if (!v) f.sof = '';
    else {
      var hit = PM.lines.filter(function (l) { return l.sof_no === v; })[0];
      if (!hit) { if (typeof erpShowToast === 'function') erpShowToast('SOF ' + v + ' is not in the plant data.', 'warning'); document.getElementById('pmFSof').value = f.sof; return; }
      f.sof = v; f.client = hit._client; f.project = hit._project; f.month = '';        // ang SOF ang nagdidikta ng client at project (tulad ng sheet)
    }
  }
  PM.list.page = 1;
  pmRenderAll();
}
function pmResetFilters() { PM.f = { month: '', sof: '', client: '', project: '' }; PM.list.q = ''; PM.list.show = 'active'; PM.list.page = 1; var q = document.getElementById('pmSearch'); if (q) q.value = ''; pmRenderAll(); }
function pmFilterDesc() {
  var f = PM.f, p = [];
  p.push('Month: ' + (f.month ? pmMonthLabel(f.month) : 'ALL'));
  if (f.sof) p.push('SOF: ' + f.sof);
  if (f.client) p.push('Client: ' + f.client);
  if (f.project) p.push('Project: ' + f.project);
  return p.join(' \u2022 ');
}

// ═══════════════════════════════════════════════════════════
// DASHBOARD RENDER
// ═══════════════════════════════════════════════════════════
function pmSet(id, html) { var e = document.getElementById(id); if (e) e.innerHTML = html; }
function pmText(id, t) { var e = document.getElementById(id); if (e) e.textContent = t; }

function pmRenderAll() {
  var has = PM.lines.length > 0;
  document.getElementById('pmEmpty').style.display = has ? 'none' : '';
  document.getElementById('pmMain').style.display = has ? '' : 'none';
  var imp = document.getElementById('pmBtnImport'); if (imp) imp.style.display = pmCanImport() ? '' : 'none';
  pmRenderFresh();
  if (!has) { pmRenderEmpty(); return; }
  pmFillFilters();
  pmRenderDash();
  pmRenderChecks();
  pmRenderList();
}

function pmRenderEmpty() {
  var canI = pmCanImport();
  pmSet('pmEmpty',
    '<div class="pm-empty-ic"><i class="bi bi-diagram-3"></i></div>' +
    '<h3>' + (PM.tableMissing ? 'Plant Monitoring is not set up yet' : 'No plant data yet') + '</h3>' +
    '<p>' + (PM.tableMissing
      ? 'The <code>erp_plant_lines</code> table does not exist in Supabase. Run <code>plant-monitor-table.sql</code> once, then import the CATMON PLANT MONITORING sheet.'
      : 'Import the <b>2026 PRODUCTION DASHBOARD V2</b> tab of the CATMON PLANT MONITORING sheet to fill the dashboard. You can import again anytime \u2014 existing lines are updated.') + '</p>' +
    (canI ? '<button class="btn btn-primary" onclick="pmOpenImport()"><i class="bi bi-upload me-1"></i>Import plant sheet</button>' : '<p class="text-muted small">Ask Warehouse or Management to import the sheet.</p>'));
}

function pmRenderFresh() {
  var el = document.getElementById('pmFresh'); if (!el) return;
  pmText('pmAsOf', PM.asOf ? pmFmtDate(PM.asOf) : pmFmtDate(pmTodayIso()));
  if (!PM.lastSync) { el.innerHTML = ''; return; }
  var d = new Date(PM.lastSync), days = (Date.now() - d.getTime()) / 86400000;
  var when = d.toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  el.innerHTML = '<i class="bi bi-cloud-check me-1"></i>Last import: <b>' + pmEsc(when) + '</b> \u2022 ' + pmNum(PM.lines.length) + ' lines' +
    (days > PM_STALE_DAYS ? ' <span class="pm-stale"><i class="bi bi-exclamation-triangle-fill"></i> ' + Math.floor(days) + ' days old \u2014 import the latest sheet</span>' : '');
}

function pmBar(label, val, max, color, right, title) {
  var w = max > 0 ? Math.max(val > 0 ? 2 : 0, Math.min(100, val / max * 100)) : 0;
  return '<div class="pm-brow"' + (title ? ' title="' + pmEsc(title) + '"' : '') + '><div class="pm-blabel">' + pmEsc(label) + '</div>' +
    '<div class="pm-btrack"><div class="pm-bfill" style="width:' + w.toFixed(1) + '%;background:' + color + '"></div></div>' +
    '<div class="pm-bval">' + right + '</div></div>';
}

function pmRenderDash() {
  var lines = pmDashLines(false), A = pmAggregate(lines);
  PM.A = A;
  var jos = {}; lines.forEach(function (l) { if (!l._d.cancelled) jos[l.jo_no] = 1; });
  var amt = A.amount, pct = function (v) { return amt > 0 ? v / amt * 100 : 0; };
  var withAmt = 0; Object.keys(A.sofs).forEach(function (s) { if (PM.sofAmt.hasOwnProperty(s)) withAmt++; });

  // KPI 1-3
  pmText('pmKSofs', pmNum(A.sofCount));
  var nJo = Object.keys(jos).length;
  pmText('pmKSofsSub', pmNum(A.active) + (A.active === 1 ? ' line' : ' lines') + ' \u2022 ' + pmNum(nJo) + (nJo === 1 ? ' JO' : ' JOs'));
  pmText('pmKAmt', pmPeso(amt));
  pmText('pmKAmtSub', PM.sofMeta.count ? (pmNum(withAmt) + ' of ' + pmNum(A.sofCount) + ' SOFs have an amount') : 'SOF Summary has no data yet');
  pmText('pmKDelAmt', pmPeso(A.st.DELIVERED.amt));
  pmText('pmKDelPct', pmPct(pct(A.st.DELIVERED.amt), 2));
  pmText('pmKDelSub', pmNum(A.st.DELIVERED.n) + (A.st.DELIVERED.n === 1 ? ' line' : ' lines') + ' \u2022 ' + pmNum(A.st.DELIVERED.sofCount) + (A.st.DELIVERED.sofCount === 1 ? ' SOF' : ' SOFs'));
  // KPI 4: undelivered table
  var rows = [['PRE', 'PRE-PRODUCTION'], ['WIP', 'WORK IN PROGRESS'], ['FG', 'FINISHED GOODS']].map(function (x) {
    var s = A.st[x[0]];
    return '<div class="pm-urow" title="' + pmNum(s.n) + ' lines"><span class="pm-udot" style="background:' + PM_STAGES[x[0]].color + '"></span><span class="pm-uname">' + x[1] + '</span><span class="pm-ucnt">' + pmNum(s.sofCount) + '</span><span class="pm-uamt">' + pmPeso(s.amt) + '</span><span class="pm-upct">' + pmPct(pct(s.amt), 2) + '</span></div>';
  }).join('');
  pmSet('pmUndelRows', rows);
  pmText('pmUndelTotAmt', pmPeso(A.undelAmt));
  pmText('pmUndelTotPct', pmPct(pct(A.undelAmt), 2));
  pmText('pmUndelTotCnt', pmNum(A.undelCount));
  // KPI 5: aging
  pmText('pmKAge', A.ageN ? String(Math.round(A.avgAge)) : '\u2014');
  pmText('pmKAgeSub', A.ageN ? 'avg days since SOF received \u2022 oldest ' + pmNum(A.oldest) + ' d' : 'nothing undelivered');

  pmRenderStagePanel(A);
  pmRenderPipeline(A);
  pmRenderAging(A);
  pmRenderPerf(A);
  pmRenderMonthChart();
  pmText('pmFilterDesc', pmFilterDesc());
}

function pmRenderStagePanel(A) {
  var byAmt = PM.metric !== 'lines';
  var keys = ['DELIVERED', 'FG', 'WIP', 'PRE'];
  var vals = keys.map(function (k) { return byAmt ? A.st[k].amt : A.st[k].n; });
  var tot = vals.reduce(function (a, b) { return a + b; }, 0);
  var seg = keys.map(function (k, i) {
    var w = tot > 0 ? vals[i] / tot * 100 : 0;
    return w > 0 ? '<div class="pm-seg" style="width:' + w.toFixed(2) + '%;background:' + PM_STAGES[k].color + '" title="' + pmEsc(PM_STAGES[k].short + ': ' + (byAmt ? pmPeso(vals[i]) : pmNum(vals[i]) + ' lines') + ' (' + w.toFixed(1) + '%)') + '"></div>' : '';
  }).join('') || '<div class="pm-seg pm-seg-empty" style="width:100%"></div>';
  var legend = keys.map(function (k, i) {
    var w = tot > 0 ? vals[i] / tot * 100 : 0;
    return '<div class="pm-leg"><span class="pm-udot" style="background:' + PM_STAGES[k].color + '"></span><span class="pm-legname">' + PM_STAGES[k].short + '</span><b>' + (byAmt ? pmPesoShort(vals[i]) : pmNum(vals[i])) + '</b><span class="pm-legpct">' + pmPct(w, 1) + '</span></div>';
  }).join('');
  pmSet('pmStageBody', '<div class="pm-stack">' + seg + '</div><div class="pm-legs">' + legend + '</div>' +
    (byAmt && A.amount <= 0 ? '<div class="pm-note">No SOF amounts for this selection \u2014 switch to <b>Lines</b>.</div>' : ''));
  var a = document.getElementById('pmMetricAmt'), b = document.getElementById('pmMetricLines');
  if (a && b) { a.classList.toggle('on', byAmt); b.classList.toggle('on', !byAmt); }
}
function pmSetMetric(m) { PM.metric = m; if (PM.A) pmRenderStagePanel(PM.A); }

function pmRenderPipeline(A) {
  var n = A.active || 1, rows = [];
  PM_DEPTS.forEach(function (d) { rows.push([d.label, A.dept[d.id], '#818cf8']); });
  rows.push(['QC passed', A.dept.qc, '#22d3ee']);
  rows.push(['Completed', A.dept.completed, '#fbbf24']);
  rows.push(['Delivered', A.dept.delivered, '#34d399']);
  pmSet('pmPipeBody', rows.map(function (r) { return pmBar(r[0], r[1], n, r[2], pmNum(r[1]) + ' <span class="pm-dim">' + pmPct(r[1] / n * 100, 0) + '</span>', r[0] + ': ' + r[1] + ' of ' + A.active + ' lines have a finished date'); }).join(''));
}
function pmRenderAging(A) {
  var max = Math.max.apply(null, A.buckets.map(function (b) { return b.n; }).concat([1]));
  var colors = ['#34d399', '#a3e635', '#fbbf24', '#fb923c', '#f87171'];
  pmSet('pmAgeBody', A.buckets.map(function (b, i) { return pmBar(b.l + ' d', b.n, max, colors[i], pmNum(b.n) + (b.amt > 0 ? ' <span class="pm-dim">' + pmPesoShort(b.amt) + '</span>' : ''), 'Undelivered lines aged ' + b.l + ' days since SOF received'); }).join(''));
}
function pmRenderPerf(A) {
  var done = A.ontime + A.delayed, rate = done ? A.ontime / done * 100 : 0;
  var stack = done ? '<div class="pm-stack pm-stack-sm"><div class="pm-seg" style="width:' + rate.toFixed(2) + '%;background:#34d399"></div><div class="pm-seg" style="width:' + (100 - rate).toFixed(2) + '%;background:#f87171"></div></div>' : '<div class="pm-stack pm-stack-sm"><div class="pm-seg pm-seg-empty" style="width:100%"></div></div>';
  pmSet('pmPerfBody',
    '<div class="pm-perf-big"><b>' + (done ? pmPct(rate, 0) : '\u2014') + '</b><span>completed on time</span></div>' + stack +
    '<div class="pm-perf-grid">' +
    '<div><b class="pm-ok">' + pmNum(A.ontime) + '</b><span>on time / ahead</span></div>' +
    '<div><b class="pm-bad">' + pmNum(A.delayed) + '</b><span>delayed' + (A.delayed ? ' \u2022 avg ' + (A.lateSum / A.delayed).toFixed(1) + ' d late' : '') + '</span></div>' +
    '<div><b class="' + (A.overdue ? 'pm-bad' : '') + '">' + pmNum(A.overdue) + '</b><span>overdue now \u2022 ' + pmNum(Object.keys(A.overdueSofs).length) + ' SOFs</span></div>' +
    '<div><b>' + (A.cycleN ? (A.cycleSum / A.cycleN).toFixed(0) + ' d' : '\u2014') + '</b><span>avg SOF \u2192 delivery</span></div>' +
    '</div>' + (A.partial ? '<div class="pm-note">' + pmNum(A.partial) + ' line(s) partially delivered \u2014 counted as undelivered.</div>' : ''));
}
function pmRenderMonthChart() {
  var lines = pmDashLines(true), by = {}, max = 0;
  lines.forEach(function (l) {
    if (l._d.cancelled || !l._month) return;
    var o = by[l._month] || (by[l._month] = { DELIVERED: 0, FG: 0, WIP: 0, PRE: 0, t: 0 });
    o[l._d.stage]++; o.t++; if (o.t > max) max = o.t;
  });
  var months = Object.keys(by).sort();
  if (!months.length) { pmSet('pmMonthBody', '<div class="pm-note">No data.</div>'); return; }
  pmSet('pmMonthBody', '<div class="pm-mchart">' + months.map(function (m) {
    var o = by[m], sel = PM.f.month === m;
    var segs = ['PRE', 'WIP', 'FG', 'DELIVERED'].map(function (k) { return o[k] ? '<div style="height:' + (o[k] / max * 100).toFixed(2) + '%;background:' + PM_STAGES[k].color + '"></div>' : ''; }).join('');
    var tip = pmMonthLabel(m) + ' \u2014 ' + o.t + ' lines: delivered ' + o.DELIVERED + ', finished goods ' + o.FG + ', WIP ' + o.WIP + ', pre-production ' + o.PRE;
    return '<div class="pm-mcol' + (sel ? ' sel' : '') + '" title="' + pmEsc(tip) + '" onclick="pmPickMonth(\'' + m + '\')"><div class="pm-mbar">' + segs + '</div><div class="pm-mlab">' + pmEsc(pmMonthLabel(m).replace(' 20', " '")) + '</div></div>';
  }).join('') + '</div>');
}
function pmPickMonth(m) { PM.f.month = PM.f.month === m ? '' : m; PM.list.page = 1; pmRenderAll(); }

// ═══════════════════════════════════════════════════════════
// NEEDS UPDATE — sino ang dapat mag-update (accountability ng bawat department)
// ═══════════════════════════════════════════════════════════
function pmCheckCounts(lines) {
  var c = {}; PM_CHECKS.forEach(function (k) { c[k.id] = { n: 0, sofs: {} }; });
  lines.forEach(function (l) { l._d.flags.forEach(function (f) { if (c[f]) { c[f].n++; if (l.sof_no) c[f].sofs[l.sof_no] = 1; } }); });
  return c;
}
function pmRenderChecks() {
  var lines = pmDashLines(false), c = pmCheckCounts(lines);
  var tot = 0; PM_CHECKS.forEach(function (k) { tot += c[k.id].n; });
  var ownerColor = { 'Logistics': '#0ea5e9', 'Production': '#f97316', 'Sales / Planning': '#8b5cf6', 'Concerned department': '#64748b', 'Sales / Admin': '#14b8a6' };
  pmSet('pmChecksBody', PM_CHECKS.map(function (k) {
    var x = c[k.id], on = x.n > 0;
    return '<div class="pm-chk' + (on ? '' : ' ok') + '"><div class="pm-chk-ic"><i class="bi ' + (on ? 'bi-exclamation-circle-fill' : 'bi-check-circle-fill') + '"></i></div>' +
      '<div class="pm-chk-main"><div class="pm-chk-title">' + pmEsc(k.label) + '</div><div class="pm-chk-hint">' + pmEsc(k.hint) + '</div></div>' +
      '<span class="pm-owner" style="background:' + (ownerColor[k.owner] || '#64748b') + '1f;color:' + (ownerColor[k.owner] || '#64748b') + '">' + pmEsc(k.owner) + '</span>' +
      '<div class="pm-chk-n"><b>' + pmNum(x.n) + '</b><span>' + pmNum(Object.keys(x.sofs).length) + ' SOFs</span></div>' +
      (on ? '<button class="btn btn-sm btn-outline-primary py-0" onclick="pmViewCheck(\'' + k.id + '\')">View</button>' : '<span class="pm-chk-ok">Clear</span>') + '</div>';
  }).join(''));
  pmText('pmChecksTotal', tot ? (tot === 1 ? '1 item needs an update' : pmNum(tot) + ' items need an update') : 'Everything is up to date');
}
function pmViewCheck(id) {
  PM.list.show = 'chk_' + id; PM.list.page = 1; pmRenderList();
  var el = document.getElementById('pmListCard'); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function pmToggleDefs() { var e = document.getElementById('pmDefs'); if (e) e.style.display = e.style.display === 'none' ? '' : 'none'; }

// ═══════════════════════════════════════════════════════════
// LIST
// ═══════════════════════════════════════════════════════════
function pmShowOptions() {
  var lines = pmDashLines(false), cnt = { active: 0, PRE: 0, WIP: 0, FG: 0, DELIVERED: 0, CANCELLED: 0 };
  lines.forEach(function (l) { cnt[l._d.stage]++; if (!l._d.cancelled) cnt.active++; });
  var c = pmCheckCounts(lines), cur = PM.list.show;
  var h = '<optgroup label="Stage">' +
    '<option value="active">All active lines (' + pmNum(cnt.active) + ')</option>' +
    '<option value="pre">Pre-production (' + pmNum(cnt.PRE) + ')</option>' +
    '<option value="wip">Work in progress (' + pmNum(cnt.WIP) + ')</option>' +
    '<option value="fg">Finished goods \u2014 not delivered (' + pmNum(cnt.FG) + ')</option>' +
    '<option value="delivered">Delivered (' + pmNum(cnt.DELIVERED) + ')</option>' +
    '<option value="cancelled">Cancelled (' + pmNum(cnt.CANCELLED) + ')</option></optgroup><optgroup label="Needs update">' +
    PM_CHECKS.map(function (k) { return '<option value="chk_' + k.id + '">' + pmEsc(k.label) + ' (' + pmNum(c[k.id].n) + ')</option>'; }).join('') + '</optgroup>' +
    (typeof pmfShowOptions === 'function' ? pmfShowOptions(lines) : '');
  var sel = document.getElementById('pmShow'); sel.innerHTML = h; sel.value = cur; if (sel.value !== cur) { PM.list.show = 'active'; sel.value = 'active'; }
}
function pmListLines() {
  var tokens = PM.list.q.trim().toLowerCase().split(/\s+/).filter(Boolean), show = PM.list.show;
  var rows = pmDashLines(false).filter(function (l) {
    var d = l._d;
    if (show === 'active') { if (d.cancelled) return false; }
    else if (show === 'pre') { if (d.stage !== 'PRE') return false; }
    else if (show === 'wip') { if (d.stage !== 'WIP') return false; }
    else if (show === 'fg') { if (d.stage !== 'FG') return false; }
    else if (show === 'delivered') { if (d.stage !== 'DELIVERED') return false; }
    else if (show === 'cancelled') { if (!d.cancelled) return false; }
    else if (show.indexOf('wait_') === 0) { if (typeof pmfReady !== 'function' || !pmfReady(l, show.slice(5))) return false; }
    else if (show.indexOf('chk_') === 0) { if (d.cancelled || d.flags.indexOf(show.slice(4)) === -1) return false; }
    for (var i = 0; i < tokens.length; i++) if (d.hay.indexOf(tokens[i]) === -1) return false;
    return true;
  });
  var s = PM.list.sort, num = function (v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; };
  rows.sort(function (a, b) {
    var da = a._d, db = b._d;
    if (s === 'newest') return (b.sof_received || '').localeCompare(a.sof_received || '') || num(b.jo_no) - num(a.jo_no);
    if (s === 'overdue') return (db.overdue - da.overdue) || ((db.age || 0) - (da.age || 0));
    if (s === 'aging') return (db.age === null ? -1 : db.age) - (da.age === null ? -1 : da.age);
    if (s === 'sof') return (pmSofNum(b.sof_no) || 0) - (pmSofNum(a.sof_no) || 0) || num(a.item_no) - num(b.item_no);
    return (a.sof_received || '').localeCompare(b.sof_received || '') || num(a.jo_no) - num(b.jo_no) || num(a.item_no) - num(b.item_no);   // oldest
  });
  return rows;
}
function pmHas(v) { var s = String(v == null ? '' : v).trim().toUpperCase(); return !!s && s !== '-' && s !== 'N/A' && s !== 'NA' && s !== 'NONE' && s !== 'FALSE'; }
function pmDots(l) {
  var d = l._d, out = '';
  PM_DEPTS.forEach(function (x) {
    var fin = l[x.fin], part = !fin && (pmHas(l[x.rem]) || (x.rem2 && pmHas(l[x.rem2])));
    out += '<span class="pm-dot' + (fin ? ' on' : part ? ' part' : '') + '" title="' + pmEsc(x.label + ': ' + (fin ? 'finished ' + pmFmtDate(fin) : part ? 'has remarks, no finished date' : 'no record')) + '"></span>';
  });
  var qc = /PASS|^DONE/i.test(l.qc_status || '');
  out += '<span class="pm-dot' + (qc ? ' on' : '') + ' pm-dot-qc" title="' + pmEsc('QC: ' + (l.qc_status || 'no record')) + '"></span>';
  out += '<span class="pm-dot' + (d.delivered ? ' on' : d.partial ? ' part' : '') + ' pm-dot-del" title="' + pmEsc('Delivery: ' + (d.delivered ? (l.delivered_date ? 'delivered ' + pmFmtDate(l.delivered_date) : 'SERVED') : d.partial ? 'partial' : 'not delivered')) + '"></span>';
  return '<div class="pm-dots">' + out + '</div>';
}
function pmStageBadge(l) {
  var d = l._d, st = PM_STAGES[d.stage];
  var h = '<span class="pm-badge pm-st-' + d.stage + '">' + pmEsc(st.short) + '</span>';
  if (d.partial) h += ' <span class="pm-badge pm-b-warn">Partial</span>';
  return h;
}
function pmRenderList() {
  pmShowOptions();
  var rows = pmListLines(), total = rows.length, pages = Math.max(1, Math.ceil(total / PM_PAGE));
  if (PM.list.page > pages) PM.list.page = pages;
  var from = (PM.list.page - 1) * PM_PAGE, slice = rows.slice(from, from + PM_PAGE);
  pmText('pmListCount', pmNum(total) + ' line' + (total === 1 ? '' : 's'));
  document.getElementById('pmSort').value = PM.list.sort;
  if (!slice.length) { pmSet('pmBody', '<tr><td colspan="8" class="erp-empty">No lines match the current filters.</td></tr>'); pmSet('pmPager', ''); return; }
  var canSel = typeof pmCanEditAny === 'function' && pmCanEditAny();
  var hc = document.getElementById('pmSelPage'); if (hc) hc.style.display = canSel ? '' : 'none';
  pmSet('pmBody', slice.map(function (l) {
    var d = l._d, ageTxt = '\u2014';
    if (d.age !== null) ageTxt = d.stage === 'DELIVERED' ? '<span class="pm-dim" title="Days from SOF received to delivery">' + d.age + ' d cycle</span>' : '<b>' + d.age + ' d</b>';
    if (d.overdue > 0) ageTxt += '<div class="pm-bad small">+' + d.overdue + ' d overdue</div>';
    else if (d.verdict === 'DELAYED') ageTxt += '<div class="pm-dim small">finished ' + d.late + ' d late</div>';
    var fl = d.flags.filter(function (f) { return f !== 'NO_COMMIT'; });
    var flTitle = d.flags.map(function (f) { return pmCheckLabel(f); }).join('\n');
    var key = encodeURIComponent(l.line_key).replace(/'/g, '%27');
    return '<tr class="pm-row' + (d.cancelled ? ' pm-cancelled' : '') + '" onclick="pmOpenLine(\'' + key + '\')">' +
      '<td>' + (canSel ? '<input type="checkbox" class="pm-rowsel" ' + (PM_SEL[l.line_key] ? 'checked ' : '') + 'onclick="event.stopPropagation()" onchange="pmSelToggle(\'' + key + '\', this.checked)">' : '') + '<b>' + pmEsc(l.sof_no || '\u2014') + '</b><div class="pm-sub">JO ' + pmEsc(l.jo_no) + (typeof pmfRowBadge === 'function' ? pmfRowBadge(l) : '') + '</div></td>' +
      '<td class="pm-clip"><div>' + pmEsc(l._client || '\u2014') + '</div>' + (l._project ? '<div class="pm-sub">' + pmEsc(l._project) + '</div>' : '') + '</td>' +
      '<td class="pm-clip pm-item"><div><span class="pm-itno">#' + pmEsc(l.item_no || '\u2014') + '</span> ' + pmEsc(l.description || '') + '</div><div class="pm-sub">' + pmEsc((l.qty != null ? pmNum(l.qty) : '') + ' ' + (l.unit || '') + (l.profile ? ' \u2022 ' + l.profile : '')) + '</div></td>' +
      '<td class="pm-nowrap">' + pmFmtDate(l.sof_received, false) + '<div class="pm-sub" title="' + (d.commitFallback ? 'No committed date \u2014 using requested delivery' : 'Committed date') + '">\u2192 ' + (d.commit ? pmFmtDate(d.commit, false) + (d.commitFallback ? '*' : '') : '\u2014') + '</div></td>' +
      '<td>' + pmDots(l) + '</td>' +
      '<td>' + pmStageBadge(l) + (typeof pmfNowText === 'function' ? pmfNowText(l) : '') + '</td>' +
      '<td class="pm-nowrap">' + ageTxt + '</td>' +
      '<td class="text-center">' + (fl.length ? '<span class="pm-flag" title="' + pmEsc(flTitle) + '"><i class="bi bi-exclamation-circle-fill"></i> ' + fl.length + '</span>' : '<span class="pm-dim">\u2014</span>') + '</td></tr>';
  }).join(''));
  if (typeof pmRenderBulkBar === 'function') pmRenderBulkBar();
  pmSet('pmPager', '<div class="pm-pager-info">Showing ' + pmNum(from + 1) + '\u2013' + pmNum(Math.min(from + PM_PAGE, total)) + ' of ' + pmNum(total) + '</div>' +
    '<div class="pm-pager-btns"><button class="btn btn-sm btn-outline-secondary" ' + (PM.list.page <= 1 ? 'disabled' : '') + ' onclick="pmPage(-1)"><i class="bi bi-chevron-left"></i></button>' +
    '<span>Page ' + PM.list.page + ' / ' + pages + '</span>' +
    '<button class="btn btn-sm btn-outline-secondary" ' + (PM.list.page >= pages ? 'disabled' : '') + ' onclick="pmPage(1)"><i class="bi bi-chevron-right"></i></button></div>');
}
function pmCheckLabel(id) { for (var i = 0; i < PM_CHECKS.length; i++) if (PM_CHECKS[i].id === id) return PM_CHECKS[i].label; return id; }
function pmPage(d) { PM.list.page += d; pmRenderList(); var el = document.getElementById('pmListCard'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }
function pmOnList(which) {
  if (which === 'q') PM.list.q = document.getElementById('pmSearch').value;
  else if (which === 'show') PM.list.show = document.getElementById('pmShow').value;
  else if (which === 'sort') PM.list.sort = document.getElementById('pmSort').value;
  PM.list.page = 1; pmRenderList();
}

// ═══════════════════════════════════════════════════════════
// LINE DETAIL (timeline ng bawat department)
// ═══════════════════════════════════════════════════════════
function pmOpenLine(encKey) {
  var key = decodeURIComponent(encKey), l = null;
  for (var i = 0; i < PM.lines.length; i++) if (PM.lines[i].line_key === key) { l = PM.lines[i]; break; }
  if (!l) return;
  if (typeof pmfOpen === 'function') { pmfOpen(l); return; }
  var d = l._d, rec = pmDayNum(l.sof_received);
  var since = function (iso) { var x = pmDayNum(iso); if (x === null || rec === null) return ''; var n = x - rec; return (n < 0 ? '\u2212' : '+') + Math.abs(n) + ' d'; };
  document.getElementById('pmModalTitle').innerHTML = 'SOF ' + pmEsc(l.sof_no || '\u2014') + ' \u2022 JO ' + pmEsc(l.jo_no) + ' \u2022 Item ' + pmEsc(l.item_no || '\u2014');
  document.getElementById('pmModalSub').textContent = (l.description || '') + (l.qty != null ? '  (' + pmNum(l.qty) + ' ' + (l.unit || '') + ')' : '');

  var amtTxt = d.amt > 0 ? pmPeso(d.amt) + ' <span class="pm-dim">(this line \u2248 ' + pmPeso(d.w) + ')</span>' : '<span class="pm-dim">no amount in SOF Summary</span>';
  var facts = [
    ['Client', l._client || '\u2014'], ['Project', l._project || '\u2014'], ['PO#', l.po_no || '\u2014'], ['Profile', (l.profile || '\u2014') + (l.classification ? ' \u2022 ' + l.classification : '')],
    ['SOF received', pmFmtDate(l.sof_received)], ['Requested delivery', pmFmtDate(l.requested_delivery)],
    ['Committed', d.commit ? pmFmtDate(d.commit) + (d.commitFallback ? ' (requested)' : '') : '\u2014'], ['Hold (date proceed)', pmFmtDate(l.hold_date)],
    ['Completed', l.completion_date ? pmFmtDate(l.completion_date) : (l.completion_note || '\u2014')], ['Delivered', l.delivered_date ? pmFmtDate(l.delivered_date) : (l.delivered_note || (d.delivered ? 'SERVED' : '\u2014'))],
    [d.stage === 'DELIVERED' ? 'Cycle time' : 'Age', d.age !== null ? d.age + ' days' : '\u2014'], ['SOF amount', amtTxt]
  ];
  var sameSof = PM.lines.filter(function (x) { return x.sof_no === l.sof_no && !x._d.cancelled; }), sc = {};
  sameSof.forEach(function (x) { sc[x._d.stage] = (sc[x._d.stage] || 0) + 1; });
  var scTxt = Object.keys(sc).map(function (k) { return sc[k] + ' ' + PM_STAGES[k].short.toLowerCase(); }).join(', ');

  var tl = [];
  tl.push(['SOF received', l.sof_received, 'start', l.sof_received ? '' : '', 'plan']);
  var depRow = function (x, extra) {
    var fin = l[x.fin], rem = [l[x.rem], x.rem2 ? l[x.rem2] : null].filter(pmHas).join('\n');
    tl.push([x.label, fin, fin ? 'done' : (rem ? 'part' : 'none'), (extra ? extra + '\n' : '') + rem, x.id]);
  };
  depRow(PM_DEPTS[0], [l.prog_received ? 'SD received ' + pmFmtDate(l.prog_received) : '', l.prog_deadline ? 'deadline ' + pmFmtDate(l.prog_deadline) : '', l.designation ? 'machine: ' + l.designation : ''].filter(Boolean).join(' \u2022 '));
  for (var k = 1; k < PM_DEPTS.length; k++) depRow(PM_DEPTS[k], '');
  var qcOk = /PASS|^DONE/i.test(l.qc_status || '');
  tl.push(['Quality Control', null, qcOk ? 'done' : (pmHas(l.qc_status) ? 'part' : 'none'), [l.qc_status, l.overall_finished ? 'Overall finished: ' + l.overall_finished : '', l.fgts_no ? 'FGTS#: ' + l.fgts_no : ''].filter(pmHas).join('\n'), 'qc']);
  tl.push(['Completion', l.completion_date, l.completion_date ? 'done' : 'none', l.completion_note || '', 'done']);
  tl.push(['Logistics / Delivery', l.delivered_date, d.delivered ? 'done' : (d.partial ? 'part' : 'none'), [l.logistics_received ? 'Received ' + pmFmtDate(l.logistics_received) : '', l.dr_no ? 'DR/Invoice: ' + l.dr_no : '', l.logistics_remarks ? 'Status: ' + l.logistics_remarks : '', l.delivered_note || ''].filter(Boolean).join('\n'), 'logi']);
  var ico = { done: '<i class="bi bi-check-circle-fill pm-ok"></i>', part: '<i class="bi bi-dash-circle-fill pm-warn"></i>', none: '<i class="bi bi-circle pm-dim"></i>', start: '<i class="bi bi-flag-fill pm-info"></i>' };
  var tlHtml = tl.map(function (r) {
    return '<tr><td class="pm-tl-ic">' + ico[r[2]] + '</td><td class="pm-nowrap"><b>' + pmEsc(r[0]) + '</b></td><td class="pm-nowrap">' + (r[1] ? pmFmtDate(r[1]) : '<span class="pm-dim">\u2014</span>') +
      '</td><td class="pm-dim pm-nowrap">' + (r[1] && r[2] !== 'start' ? since(r[1]) : '') + '</td><td class="pm-remark">' + pmEsc(r[3] || '') + '</td><td class="pm-tl-act">' + (r[4] && typeof pmCanEdit === 'function' && pmCanEdit(r[4]) ? '<button class="btn btn-sm btn-outline-primary" onclick="pmEditOpen(\'' + r[4] + '\',\'' + encKey.replace(/'/g, '%27') + '\')"><i class="bi bi-pencil"></i> Update</button>' : '') + '</td></tr>';
  }).join('');

  var fl = d.flags.filter(function (f) { return f !== 'SHARED'; });
  var flHtml = fl.length ? '<div class="pm-mflags">' + fl.map(function (f) { var c = PM_CHECKS.filter(function (x) { return x.id === f; })[0]; return '<div><i class="bi bi-exclamation-circle-fill pm-warn"></i> <b>' + pmEsc(c.label) + '</b> <span class="pm-dim">\u2014 ' + pmEsc(c.owner) + '</span></div>'; }).join('') + '</div>' : '';

  pmSet('pmModalBody',
    '<div id="pmEditHost"></div><div class="pm-mhead">' + pmStageBadge(l) + (d.overdue > 0 ? ' <span class="pm-badge pm-b-bad">' + d.overdue + ' d overdue</span>' : '') +
    (d.verdict === 'DELAYED' ? ' <span class="pm-badge pm-b-bad">finished ' + d.late + ' d late</span>' : d.verdict === 'ON_TIME' ? ' <span class="pm-badge pm-b-ok">finished on time</span>' : '') +
    (l.sheet_status ? ' <span class="pm-dim small ms-2">sheet status: ' + pmEsc(l.sheet_status) + '</span>' : '') + '</div>' + flHtml +
    '<div class="pm-facts">' + facts.map(function (f) { return '<div><span>' + pmEsc(f[0]) + '</span><b>' + (f[0] === 'SOF amount' ? f[1] : pmEsc(f[1])) + '</b></div>'; }).join('') + '</div>' +
    '<div class="pm-sofline"><i class="bi bi-collection me-1"></i>This SOF has <b>' + sameSof.length + '</b> active line' + (sameSof.length === 1 ? '' : 's') + (scTxt ? ' (' + pmEsc(scTxt) + ')' : '') + '</div>' +
    '<h6 class="mt-3 mb-2"><i class="bi bi-diagram-3 me-1"></i>Department progress</h6>' +
    '<div class="erp-table-wrap"><table class="erp-table pm-tl"><tbody>' + tlHtml + '</tbody></table></div>' +
    (typeof pmCanCancel === 'function' && pmCanCancel() ? '<div class="mt-2"><button class="btn btn-sm btn-outline-danger" onclick="pmCancelLine(\'' + encKey.replace(/'/g, '%27') + '\',' + (d.cancelled ? 'true' : 'false') + ')">' + (d.cancelled ? 'Restore this line' : 'Cancel this line') + '</button></div>' : '') +
    '<div id="pmHist"></div>');
  if (typeof pmLoadHistory === 'function') pmLoadHistory(l.line_key);
  var btn = document.getElementById('pmModalSofBtn'); btn.onclick = function () { bootstrap.Modal.getInstance(document.getElementById('pmModal')).hide(); document.getElementById('pmFSof').value = l.sof_no; pmOnFilter('sof'); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  bootstrap.Modal.getOrCreateInstance(document.getElementById('pmModal')).show();
}

// ═══════════════════════════════════════════════════════════
// IMPORT — CATMON PLANT MONITORING (Excel / CSV) → erp_plant_lines
// ═══════════════════════════════════════════════════════════
function pmOpenImport() {
  PM.imp = null;
  document.getElementById('pmImpFile').value = '';
  document.getElementById('pmImpPreview').innerHTML = '';
  document.getElementById('pmImpGo').disabled = true;
  bootstrap.Modal.getOrCreateInstance(document.getElementById('pmImportModal')).show();
}
function pmImpMsg(html) { document.getElementById('pmImpPreview').innerHTML = html; }
function pmImportFile(input) {
  var f = input.files && input.files[0];
  var go = document.getElementById('pmImpGo'); go.disabled = true; PM.imp = null;
  if (!f) { pmImpMsg(''); return; }
  if (typeof XLSX === 'undefined') { pmImpMsg('<div class="text-danger small">The Excel library did not load. Check your internet and refresh the page.</div>'); return; }
  pmImpMsg('<div class="text-muted small"><span class="spinner-border spinner-border-sm me-2"></span>Reading ' + pmEsc(f.name) + ' (' + (f.size / 1048576).toFixed(1) + ' MB)\u2026 a full workbook can take 10\u201320 seconds.</div>');
  var rd = new FileReader();
  rd.onerror = function () { pmImpMsg('<div class="text-danger small">Could not read the file.</div>'); };
  rd.onload = function (ev) {
    setTimeout(function () {
      try {
        var buf = new Uint8Array(ev.target.result), isCsv = /\.csv$/i.test(f.name), names, pick;
        if (isCsv) { names = ['CSV']; pick = 'CSV'; }
        else {
          names = XLSX.read(buf, { type: 'array', bookSheets: true }).SheetNames || [];
          pick = null;
          names.forEach(function (n) { if (!pick && /2026\s*production\s*dashboard\s*v2/i.test(n)) pick = n; });
          names.forEach(function (n) { if (!pick && /production\s*dashboard/i.test(n) && !/copy|2025|v1/i.test(n)) pick = n; });
          if (!pick && names.length === 1) pick = names[0];
        }
        PM.imp = { name: f.name, buf: buf, csv: isCsv, names: names, sheet: pick };
        if (!pick) {   // walang tab na "2026 PRODUCTION DASHBOARD V2" — huwag manghula; ipakita ang mga tab at hayaang pumili
          pmImpMsg('<div class="text-danger small mb-2"><i class="bi bi-x-circle me-1"></i>The tab <b>2026 PRODUCTION DASHBOARD V2</b> was not found in <b>' + pmEsc(f.name) + '</b>. This may not be the CATMON PLANT MONITORING workbook. Tabs in this file: ' + pmEsc(names.join(', ')) + '.</div>' +
            '<div class="small">If the data is under another tab name, pick it here: <select class="form-select form-select-sm d-inline-block w-auto" onchange="if(this.value)pmImpPickSheet(this)"><option value="">\u2014 choose a tab \u2014</option>' +
            names.map(function (n) { return '<option>' + pmEsc(n) + '</option>'; }).join('') + '</select></div>');
          return;
        }
        pmParseSheet(pick);
      } catch (err) { pmImpMsg('<div class="text-danger small"><i class="bi bi-x-circle me-1"></i>' + pmEsc(err.message || err) + '</div>'); }
    }, 40);
  };
  rd.readAsArrayBuffer(f);
}
function pmImpPickSheet(sel) { if (!PM.imp) return; PM.imp.sheet = sel.value; pmImpMsg('<div class="text-muted small"><span class="spinner-border spinner-border-sm me-2"></span>Reading sheet\u2026</div>'); setTimeout(function () { pmParseSheet(PM.imp.sheet); }, 40); }
async function pmParseSheet(sheetName) {
  var imp = PM.imp, go = document.getElementById('pmImpGo'); go.disabled = true; imp.rows = null;
  try {
    var wb = XLSX.read(imp.buf, imp.csv ? { type: 'array' } : { type: 'array', sheets: [sheetName], dense: true, cellFormula: false, cellStyles: false, cellHTML: false, cellNF: false });
    var wsName = imp.csv ? wb.SheetNames[0] : sheetName;
    var ws = wb.Sheets[wsName];
    if (!ws) throw new Error('Hindi mabasa ang tab "' + sheetName + '".');
    var aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    var out = pmParseMaster(aoa);
    var picker = (!imp.csv && imp.names.length > 1) ? '<div class="mb-2 small">Tab: <select class="form-select form-select-sm d-inline-block w-auto" onchange="pmImpPickSheet(this)">' +
      imp.names.map(function (n) { return '<option' + (n === sheetName ? ' selected' : '') + '>' + pmEsc(n) + '</option>'; }).join('') + '</select> <span class="text-muted">(only this tab is read)</span></div>' : '';
    if (out.error) { pmImpMsg(picker + '<div class="text-danger small"><i class="bi bi-x-circle me-1"></i>' + pmEsc(out.error) + '</div>'); return; }
    if (!out.rows.length) { pmImpMsg(picker + '<div class="text-danger small">No JO lines were found in this tab.</div>'); return; }
    // ihambing sa laman ng system
    var existing = null, existErr = '';
    try { try { existing = await erpFetchAll('erp_plant_lines', 'select=line_key,app_updated_at&order=line_key.asc') || []; } catch (e0) { existing = await erpFetchAll('erp_plant_lines', 'select=line_key&order=line_key.asc') || []; } } catch (e) { existErr = 'The table <code>erp_plant_lines</code> does not exist yet \u2014 run <code>plant-monitor-table.sql</code> in Supabase first.'; }
    var inFile = {}; out.rows.forEach(function (r) { inFile[r.line_key] = 1; });
    var have = {}, notInFile = 0, fresh = 0, edited = {}, editedInFile = 0;
    (existing || []).forEach(function (e) { have[e.line_key] = 1; if (e.app_updated_at) { edited[e.line_key] = 1; if (inFile[e.line_key]) editedInFile++; } if (!inFile[e.line_key]) notInFile++; });
    out.rows.forEach(function (r) { if (!have[r.line_key]) fresh++; });
    var asOf = pmTodayIso(), sc = { PRE: 0, WIP: 0, FG: 0, DELIVERED: 0, CANCELLED: 0 };
    out.rows.forEach(function (r) { sc[pmDerive(r, asOf).stage]++; });
    imp.rows = out.rows; imp.notInFile = notInFile; imp.stats = out.stats; imp.edited = edited;
    var st = out.stats;
    pmImpMsg(picker + '<div class="border rounded p-2 small">' +
      '<div class="mb-1"><i class="bi bi-check-circle text-success me-1"></i><b>' + pmNum(out.rows.length) + '</b> lines \u2022 <b>' + pmNum(st.jos) + '</b> JOs \u2022 <b>' + pmNum(st.sofs) + '</b> SOFs</div>' +
      '<div>SOF received: <b>' + pmFmtDate(st.minRec) + '</b> to <b>' + pmFmtDate(st.maxRec) + '</b></div>' +
      '<div class="mt-1">' + ['PRE', 'WIP', 'FG', 'DELIVERED', 'CANCELLED'].map(function (k) { return '<span class="pm-badge pm-st-' + k + ' me-1">' + PM_STAGES[k].short + ' ' + pmNum(sc[k]) + '</span>'; }).join('') + '</div>' +
      (existErr ? '<div class="text-danger mt-2">' + existErr + '</div>' : '<div class="mt-2">In the system now: <b>' + pmNum((existing || []).length) + '</b> lines \u2022 this file adds <b>' + pmNum(fresh) + '</b> new and updates <b>' + pmNum(out.rows.length - fresh) + '</b>.</div>') +
      (editedInFile ? '<div class="mt-2 p-2 rounded" style="background:rgba(37,99,235,.08)"><i class="bi bi-shield-check me-1"></i><b>' + pmNum(editedInFile) + '</b> line(s) were updated by departments inside the system. They will be <b>kept as they are</b> (not overwritten by this file).' +
        '<div class="form-check mt-1"><input class="form-check-input" type="checkbox" id="pmImpOverwrite"><label class="form-check-label" for="pmImpOverwrite">Overwrite them with the file anyway</label></div></div>' : '') +
      (st.dupKeys ? '<div class="text-muted">' + pmNum(st.dupKeys) + ' line(s) share the same JO + item no. and were kept as separate lines (#2, #3\u2026).</div>' : '') +
      (st.badDates ? '<div class="text-warning-emphasis">' + pmNum(st.badDates) + ' unreadable date value(s) were left blank.</div>' : '') +
      (out.missing.length ? '<div class="text-warning-emphasis">Columns not found (left blank): ' + pmEsc(out.missing.map(function (c) { return PM_LABELS[c] || c; }).join(', ')) + '</div>' : '') +
      out.notes.map(function (n) { return '<div class="text-warning-emphasis">' + pmEsc(n) + '</div>'; }).join('') + '</div>' +
      (notInFile > 0 && !existErr ? '<div class="form-check mt-2 small"><input class="form-check-input" type="checkbox" id="pmImpRemove"><label class="form-check-label" for="pmImpRemove">Remove the <b>' + pmNum(notInFile) + '</b> line(s) in the system that are not in this file' + (out.rows.length < (existing || []).length * 0.5 ? ' <span class="text-danger">(this file is much smaller than the system \u2014 be careful)</span>' : '') + '</label></div>' : ''));
    go.disabled = !!existErr;
  } catch (err) { pmImpMsg('<div class="text-danger small"><i class="bi bi-x-circle me-1"></i>' + pmEsc(err.message || err) + '</div>'); }
}
async function pmDoImport() {
  var imp = PM.imp; if (!imp || !imp.rows || !imp.rows.length) return;
  var go = document.getElementById('pmImpGo'), orig = go.innerHTML, rem = document.getElementById('pmImpRemove');
  var removeOld = !!(rem && rem.checked);
  go.disabled = true; go.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Importing\u2026';
  try {
    var ow = document.getElementById('pmImpOverwrite'), keepEdited = !(ow && ow.checked), skipped = 0;
    var src = imp.rows.filter(function (x) { if (keepEdited && imp.edited && imp.edited[x.line_key]) { skipped++; return false; } return true; });
    var batch = new Date().toISOString(), rows = src.map(function (x) { var o = {}; for (var k in x) o[k] = x[k]; o.synced_at = batch; return o; });
    for (var i = 0; i < rows.length; i += 300) {
      go.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>' + Math.min(i + 300, rows.length) + ' / ' + rows.length;
      var res = await fetch(erpUrl('erp_plant_lines') + '?on_conflict=line_key', { method: 'POST', headers: erpHeaders({ 'Prefer': 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify(rows.slice(i, i + 300)) });
      if (!res.ok) {
        var t = await res.text();
        throw new Error(res.status === 404 || /PGRST205|relation|schema cache/i.test(t) ? 'Ang table na erp_plant_lines ay wala pa sa Supabase. I-run muna ang plant-monitor-table.sql.' : 'Import failed (' + res.status + '): ' + t.slice(0, 220));
      }
    }
    var removed = 0;
    if (removeOld && imp.notInFile > 0) {     // burahin lang pagkatapos magtagumpay ang lahat ng upsert
      var dr = await fetch(erpUrl('erp_plant_lines') + '?synced_at=lt.' + encodeURIComponent(batch), { method: 'DELETE', headers: erpHeaders({ 'Prefer': 'return=minimal' }) });
      if (!dr.ok) throw new Error('Imported, but removing old lines failed (' + dr.status + ').');
      removed = imp.notInFile;
    }
    bootstrap.Modal.getInstance(document.getElementById('pmImportModal')).hide();
    erpShowToast('\u2705 Plant data imported \u2014 ' + pmNum(rows.length) + ' lines' + (skipped ? ' (' + pmNum(skipped) + ' system-updated lines kept)' : '') + (removed ? ', ' + pmNum(removed) + ' old lines removed' : ''), 'success');
    PM.loading = false; await pmLoad();
  } catch (err) { erpShowToast(String(err.message || err), 'danger'); }
  finally { go.innerHTML = orig; go.disabled = !(PM.imp && PM.imp.rows); }
}

// ═══════════════════════════════════════════════════════════
// EXPORT (Excel) — sumusunod sa kasalukuyang filter / search / Show
// ═══════════════════════════════════════════════════════════
function pmExportExcel() {
  if (typeof XLSX === 'undefined') { erpShowToast('Excel library did not load. Check your internet and refresh the page.', 'warning'); return; }
  var rows = pmListLines(); if (!rows.length) { erpShowToast('Nothing to export for the current filter.', 'warning'); return; }
  var A = pmAggregate(pmDashLines(false)), PHP = '#,##0.00';
  var head = ['SOF', 'JO', 'Client', 'Project', 'PO#', 'Item', 'Description', 'Qty', 'Unit', 'Stage', 'SOF received', 'Committed', 'Completed', 'Delivered', 'Age / cycle (days)', 'Days overdue', 'Finish verdict', 'Line amount share', 'Needs update'];
  var data = rows.map(function (l) {
    var d = l._d;
    return [l.sof_no || '', l.jo_no, l._client, l._project, l.po_no || '', l.item_no || '', l.description || '', l.qty, l.unit || '', PM_STAGES[d.stage].short, l.sof_received || '', d.commit || '', l.completion_date || '', l.delivered_date || '', d.age === null ? '' : d.age, d.overdue || '', d.verdict === 'ON_TIME' ? 'On time' : d.verdict === 'DELAYED' ? 'Delayed ' + d.late + ' d' : '', d.w || '', d.flags.filter(function (f) { return f !== 'SHARED'; }).map(pmCheckLabel).join('; ')];
  });
  var ws = XLSX.utils.aoa_to_sheet([head].concat(data));
  for (var r = 1; r <= data.length; r++) { var c = ws[XLSX.utils.encode_cell({ r: r, c: 17 })]; if (c && typeof c.v === 'number') c.z = PHP; }
  ws['!cols'] = [8, 8, 30, 28, 14, 6, 40, 6, 7, 16, 12, 12, 12, 12, 10, 9, 14, 16, 50].map(function (w) { return { wch: w }; });
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: data.length, c: head.length - 1 } }) };
  var cc = pmCheckCounts(pmDashLines(false));
  var sum = [['GEMCOR ERP \u2014 Catmon Plant Monitoring'], ['As of', pmFmtDate(PM.asOf)], ['Filter', pmFilterDesc() + ' \u2022 ' + document.getElementById('pmShow').selectedOptions[0].textContent.replace(/\s*\(\d[\d,]*\)$/, '')], ['Lines in list', rows.length], [],
    ['DASHBOARD (all lines of the filter above)', ''], ['Total SOFs', A.sofCount], ['Total SOF amount', A.amount], ['Delivered amount', A.st.DELIVERED.amt], ['Undelivered amount', A.undelAmt],
    ['  Pre-production', A.st.PRE.amt], ['  Work in progress', A.st.WIP.amt], ['  Finished goods', A.st.FG.amt], ['Average age of undelivered (days)', Math.round(A.avgAge)], [],
    ['NEEDS UPDATE', 'Lines', 'Owner']].concat(PM_CHECKS.map(function (k) { return [k.label, cc[k.id].n, k.owner]; }));
  var wsS = XLSX.utils.aoa_to_sheet(sum); wsS['!cols'] = [{ wch: 46 }, { wch: 34 }, { wch: 22 }];
  [7, 8, 9, 10, 11, 12].forEach(function (r) { var x = wsS[XLSX.utils.encode_cell({ r: r, c: 1 })]; if (x && typeof x.v === 'number') x.z = PHP; });
  var wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, wsS, 'Summary'); XLSX.utils.book_append_sheet(wb, ws, 'Lines');
  XLSX.writeFile(wb, 'Catmon-Plant-Monitoring_' + pmTodayIso() + '.xlsx');
  erpShowToast('Exported ' + rows.length + ' lines', 'success');
}

// ═══════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', function () {
  PM.metric = 'amt';
  pmHealth();
  pmLoad();
  setInterval(function () { if (!document.hidden && !document.querySelector('.modal.show')) pmLoad(true); }, 300000);
});
async function pmHealth() {
  var badge = document.getElementById('erpHealthBadge'); if (!badge) return;
  var text = document.getElementById('erpHealthText'), dot = badge.querySelector('.dot');
  try { var r = await erpHealthCheck(); dot.className = 'dot ' + (r.success ? 'dot-ok' : 'dot-error'); text.textContent = r.success ? 'Connected (' + r.latency + 'ms)' : 'Offline'; }
  catch (e) { dot.className = 'dot dot-error'; text.textContent = 'Error'; }
}
