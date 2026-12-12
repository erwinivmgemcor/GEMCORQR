// =====================================================================
// GEMCOR ERP — Catmon Plant Monitoring: PROJECT FLOW
//
//  • Status ng bawat department sa bawat line:  Done / In progress / Pending / Not included (N/A)
//      - blangko o "N/A" sa sheet  = Not included (walang kinalaman ang department sa project na ito)
//      - "0" o remarks na wala pang petsa = Pending (kasama, hindi pa tapos)
//    Puwedeng baguhin ng department mismo sa isang click (nakasulat sa st_<dept> columns).
//  • "Now at": saan na ang line ngayon, at sino ang susunod na mag-a-update
//  • Discussion (comments) para sa lahat ng user + activity ng bawat line
//  • Live Activity sa dashboard at "Who's up next" (queue ng bawat department)
//
// Kailangan: plant-monitor-flow.sql (st_ columns + erp_plant_comments). Kung wala pa, gumagana pa rin ang
// lahat ng dati; ang status buttons at comments ay may paalala na i-run ang SQL.
// =====================================================================

var PMF_ORDER = ['prog', 'mach', 'fab', 'bus', 'pc', 'fa', 'wir', 'qc', 'done', 'logi'];
var PMF_INFO = {
  prog: { label: 'Program',         owner: 'Engineering',  icon: 'bi-pc-display',            fin: 'prog_finished' },
  mach: { label: 'Machineries',     owner: 'Production',   icon: 'bi-gear-wide-connected',   fin: 'mach_finished' },
  fab:  { label: 'Fabrication',     owner: 'Production',   icon: 'bi-hammer',                fin: 'fab_finished' },
  bus:  { label: 'Busbarring',      owner: 'Production',   icon: 'bi-lightning-charge',      fin: 'bus_finished' },
  pc:   { label: 'Powder Coating',  owner: 'Production',   icon: 'bi-brush',                 fin: 'pc_finished' },
  fa:   { label: 'Final Assembly',  owner: 'Production',   icon: 'bi-boxes',                 fin: 'fa_finished' },
  wir:  { label: 'Wiring',          owner: 'Production',   icon: 'bi-plug',                  fin: 'wir_finished' },
  qc:   { label: 'Quality Control', owner: 'QC / QCAS',    icon: 'bi-patch-check',           fin: null },
  done: { label: 'Completion',      owner: 'Production',   icon: 'bi-flag',                  fin: 'completion_date' },
  logi: { label: 'Delivery',        owner: 'Logistics',    icon: 'bi-truck',                 fin: 'delivered_date' }
};
var PMF_STATE = {
  DONE:    { label: 'Done',          short: 'Done' },
  WIP:     { label: 'In progress',   short: 'In progress' },
  PENDING: { label: 'Pending',       short: 'Pending' },
  NA:      { label: 'Not included',  short: 'Not included' }
};
var PMF = { cm: {}, cmReady: true, logReady: true, poll: null, liveTimer: null, openKey: null, cols: true, histBy: {} };

// ───────────── status ng department (galing sa data, o sa pinili ng department) ─────────────
var PMF_NA = /^(n\/?a\b|na\b|-+\s*$|none\b|not (included|required|applicable|needed)|cancel|use stock|no (assembl|need|request)|buff?ing only|machinery only)/i;
var PMF_WIP = /ongoing|on-?going|in progress|\bwip\b|started|running|partial|balance|for line ?up/i;
var PMF_DONEX = /^(done|completed?|finished)\b/i;
var PMF_REMS = { prog: ['eng_remarks'], mach: ['mach_remarks'], fab: ['fab_remarks'], bus: ['bus_remarks', 'comp_remarks'], pc: ['pc_remarks'], fa: ['fa_remarks'], wir: ['wir_remarks'] };

function pmfTxt(v) { return String(v == null ? '' : v).trim(); }

function pmfDerive(l, id) {
  var info = PMF_INFO[id], d = l._d || {};
  if (id === 'qc') {
    var q = pmfTxt(l.qc_status).toUpperCase();
    if (/^(PASS|DONE)/.test(q)) return 'DONE';
    if (/^CANCEL/.test(q)) return 'NA';
    if (q && PMF_WIP.test(q)) return 'WIP';
    return 'PENDING';
  }
  if (id === 'logi') {
    if (d.cancelled) return 'NA';
    return d.delivered ? 'DONE' : d.partial ? 'WIP' : 'PENDING';
  }
  if (id === 'done') return l.completion_date ? 'DONE' : 'PENDING';
  if (info.fin && l[info.fin]) return 'DONE';
  var raw = (PMF_REMS[id] || []).map(function (c) { return pmfTxt(l[c]); }).filter(Boolean);
  var zero = raw.some(function (x) { return x === '0'; });
  var rems = raw.filter(function (x) { return x !== '0'; });
  if (!rems.length) return zero ? 'PENDING' : (id === 'prog' ? 'PENDING' : 'NA');
  if (rems.every(function (x) { return PMF_NA.test(x); })) return 'NA';
  if (rems.some(function (x) { return PMF_DONEX.test(x); })) return 'DONE';
  if (rems.some(function (x) { return PMF_WIP.test(x); })) return 'WIP';
  return 'PENDING';
}
// → { id: { s: 'DONE|WIP|PENDING|NA', explicit: bool, date: iso|null } }
function pmfStates(l) {
  if (l._st) return l._st;
  var out = {};
  PMF_ORDER.forEach(function (id) {
    var info = PMF_INFO[id], ex = pmfTxt(l['st_' + id]).toUpperCase(), derived = pmfDerive(l, id), s = derived, explicit = false;
    if (PMF_STATE[ex]) { explicit = true; s = ex; if (s !== 'DONE' && derived === 'DONE') s = 'DONE'; if (s !== 'DONE' && derived === 'DONE') explicit = false; }
    out[id] = { s: s, explicit: explicit, date: info.fin ? (l[info.fin] || null) : null };
  });
  l._st = out;
  return out;
}
function pmfLive(l) { return !(l._d && (l._d.cancelled || l._d.delivered)); }
// saan na ang line ngayon = ang susunod na hindi pa tapos pagkatapos ng pinakahuling Done (ang mga naiwan sa unahan ay "behind")
function pmfNow(l) {
  if (!pmfLive(l)) return null;
  var S = pmfStates(l), last = -1, i;
  for (i = 0; i < PMF_ORDER.length; i++) if (S[PMF_ORDER[i]].s === 'DONE') last = i;
  for (i = last + 1; i < PMF_ORDER.length; i++) { var s = S[PMF_ORDER[i]].s; if (s === 'PENDING' || s === 'WIP') return PMF_ORDER[i]; }
  for (i = 0; i <= last; i++) { var s2 = S[PMF_ORDER[i]].s; if (s2 === 'PENDING' || s2 === 'WIP') return PMF_ORDER[i]; }
  return null;
}
// "Ready" = ito na ang turn ng department, o naiwan na siya (may mas huling department na tapos na)
function pmfReady(l, id) {
  if (!pmfLive(l)) return false;
  var S = pmfStates(l), s = S[id] && S[id].s;
  if (s !== 'PENDING' && s !== 'WIP') return false;
  if (pmfNow(l) === id) return true;
  for (var i = PMF_ORDER.indexOf(id) + 1; i < PMF_ORDER.length; i++) if (S[PMF_ORDER[i]].s === 'DONE') return true;
  return false;
}
function pmfBehind(l, id) {   // naiwan: may mas huling department na tapos na pero ito hindi pa
  var S = pmfStates(l);
  for (var i = PMF_ORDER.indexOf(id) + 1; i < PMF_ORDER.length; i++) if (S[PMF_ORDER[i]].s === 'DONE') return true;
  return false;
}

// ───────────── tulong ─────────────
function pmfMe() {
  var r = '', n = '', dep = '';
  try { r = localStorage.getItem('ivm_userRole') || ''; n = localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || ''; dep = localStorage.getItem('ivm_userDepartment') || ''; } catch (e) {}
  return { role: r, name: n, dept: dep };
}
var PMF_ROLE_TAG = { production: 'Production', engineering: 'Engineering', qc: 'QC', qcas: 'QC', logistics: 'Logistics', warehouse: 'Logistics', procurement: 'Procurement', finance: 'Finance', management: 'Management', dev: 'Dev' };
function pmfRoleLabel(r) { return typeof erpRoleLabel === 'function' ? erpRoleLabel(r) : r; }
function pmfAgo(ts) {
  var t = new Date(ts).getTime(); if (isNaN(t)) return '';
  var s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 45) return 'just now'; var m = Math.round(s / 60); if (m < 60) return m + ' min ago';
  var h = Math.round(m / 60); if (h < 24) return h + ' hr ago';
  var d = Math.round(h / 24); if (d < 7) return d + ' day' + (d === 1 ? '' : 's') + ' ago';
  return new Date(t).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });
}
function pmfWhen(ts) { return new Date(ts).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
var PMF_COLORS = ['#6366f1', '#0ea5e9', '#14b8a6', '#f97316', '#ec4899', '#8b5cf6', '#22c55e', '#e11d48'];
function pmfAvatar(name, size) {
  var n = String(name || '?').trim(), parts = n.split(/\s+/), ini = ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase(), h = 0;
  for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  return '<span class="pmf-av" style="background:' + PMF_COLORS[h % PMF_COLORS.length] + ';' + (size ? 'width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size * .4) + 'px' : '') + '">' + pmEsc(ini) + '</span>';
}
function pmfKey(l) { return encodeURIComponent(l.line_key).replace(/'/g, '%27'); }
async function pmfGet(path) {
  try { var r = await fetch(erpUrl(path), { headers: erpHeaders() }); if (!r.ok) return null; return await r.json(); } catch (e) { return null; }
}
function pmfSecLabel(id) { return PMF_INFO[id] ? PMF_INFO[id].label : id === 'plan' ? 'Planning' : id; }
function pmfFieldMeta(c) { for (var s in PM_SECTIONS) for (var i = 0; i < PM_SECTIONS[s].fields.length; i++) if (PM_SECTIONS[s].fields[i].c === c) return PM_SECTIONS[s].fields[i]; return null; }
function pmfPretty(c, v) {
  if (v == null || v === '') return '—';
  if (/^st_/.test(c)) return PMF_STATE[v] ? PMF_STATE[v].label : v;
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return pmFmtDate(v, true);
  return v;
}
// log rows → events (isang save = isang event)
function pmfGroupLog(rows) {
  var map = {}, out = [];
  (rows || []).forEach(function (r) {
    var k = r.changed_at + '|' + r.dept + '|' + r.changed_by + '|' + (r.line_key || '');
    if (!map[k]) { map[k] = { t: 'l', ts: r.changed_at, by: r.changed_by, role: r.changed_role, dept: r.dept, line_key: r.line_key, sof_no: r.sof_no, jo_no: r.jo_no, rows: [] }; out.push(map[k]); }
    map[k].rows.push(r);
  });
  return out;
}
function pmfEventText(g) {
  var st = g.rows.filter(function (r) { return /^st_/.test(r.field); })[0], bits = [];
  if (st) bits.push('marked as <b>' + pmEsc(pmfPretty(st.field, st.new_value)) + '</b>');
  g.rows.filter(function (r) { return !/^st_/.test(r.field); }).slice(0, 3).forEach(function (r) {
    var f = pmfFieldMeta(r.field), lbl = f ? f.l : r.field === 'sheet_status' ? 'Line status' : r.field;
    bits.push(pmEsc(lbl) + ' → <b>' + pmEsc(String(pmfPretty(r.field, r.new_value)).slice(0, 60)) + '</b>');
  });
  return bits.join(' · ');
}

// ───────────── JOURNEY (modal ng isang line) ─────────────
function pmfOpen(l) {
  var d = l._d, S = pmfStates(l), me = pmfMe(), ek = pmfKey(l), rec = pmDayNum(l.sof_received);
  var modalEl = document.getElementById('pmModal'), mb = document.getElementById('pmModalBody');
  var keep = modalEl.classList.contains('show') && PMF.openKey === l.line_key ? mb.scrollTop : 0;
  PMF.openKey = l.line_key;
  PMF.cols = !PM.lines.length || ('st_prog' in PM.lines[0]);
  var since = function (iso) { var x = pmDayNum(iso); if (x === null || rec === null) return ''; var n = x - rec; return (n < 0 ? '−' : '+') + Math.abs(n) + ' d'; };
  var now = pmfNow(l), live = pmfLive(l);

  document.getElementById('pmModalTitle').innerHTML = 'SOF ' + pmEsc(l.sof_no || '—') + ' • JO ' + pmEsc(l.jo_no) + ' • Item ' + pmEsc(l.item_no || '—');
  document.getElementById('pmModalSub').textContent = (l.description || '') + (l.qty != null ? '  (' + pmNum(l.qty) + ' ' + (l.unit || '') + ')' : '');

  // ── anong nangyayari ngayon
  var nowHtml = '';
  var mine = PMF_ORDER.filter(function (id) { return pmCanEdit(id) && pmfReady(l, id); });
  if (d.cancelled) nowHtml = '<div class="pmf-now pmf-now-off"><i class="bi bi-slash-circle"></i><div><b>This line is cancelled</b><span>It no longer counts in the dashboard.</span></div></div>';
  else if (d.delivered) nowHtml = '<div class="pmf-now pmf-now-ok"><i class="bi bi-check-circle-fill"></i><div><b>Delivered' + (l.delivered_date ? ' ' + pmEsc(pmFmtDate(l.delivered_date, true)) : '') + '</b><span>' + (d.age !== null ? 'Cycle time ' + d.age + ' days from SOF received.' : '') + '</span></div></div>';
  else if (!now) nowHtml = '<div class="pmf-now pmf-now-ok"><i class="bi bi-box-seam"></i><div><b>All departments are done</b><span>Waiting for delivery details from Logistics.</span></div></div>';
  else {
    var ni = PMF_INFO[now], prevDate = null;
    for (var q = PMF_ORDER.indexOf(now) - 1; q >= 0; q--) { if (S[PMF_ORDER[q]].s === 'DONE' && S[PMF_ORDER[q]].date) { prevDate = S[PMF_ORDER[q]].date; break; } }
    var sinceIso = prevDate || l.sof_received, days = sinceIso ? Math.max(0, pmDayNum(pmTodayIso()) - pmDayNum(sinceIso)) : null;
    var also = PMF_ORDER.filter(function (id) { return id !== now && pmfReady(l, id); }).map(function (id) { return PMF_INFO[id].label; });
    var late = d.overdue > 0;
    nowHtml = '<div class="pmf-now' + (late ? ' pmf-now-late' : '') + '"><i class="bi ' + ni.icon + '"></i><div><b>Now at: ' + pmEsc(ni.label) + ' <small>(' + pmEsc(ni.owner) + ')</small></b>' +
      '<span>' + (S[now].s === 'WIP' ? 'In progress' : 'Waiting to start / finish') + (days !== null ? ' • ' + days + ' day' + (days === 1 ? '' : 's') + ' since ' + (prevDate ? 'the last step' : 'SOF received') : '') +
      (late ? ' • <em>' + d.overdue + ' d past the committed date</em>' : '') + (also.length ? ' • also behind: ' + pmEsc(also.join(', ')) : '') + '</span></div>' +
      (pmCanEdit(now) ? '<div class="pmf-now-act"><button class="btn btn-success btn-sm" onclick="pmfSet(\'' + ek + '\',\'' + now + '\',\'DONE\')"><i class="bi bi-check2-circle me-1"></i>Mark ' + pmEsc(ni.label) + ' done today</button></div>' : '') + '</div>';
  }
  var yourTurn = '';
  if (live && pmCanEditAny()) {
    if (mine.length) yourTurn = '<div class="pmf-yours"><i class="bi bi-hand-index-thumb"></i> <b>Your turn:</b> ' + mine.map(function (id) { return '<a href="#" onclick="pmfJump(\'' + id + '\');return false">' + pmEsc(PMF_INFO[id].label) + '</a>'; }).join(', ') + ' — use the buttons on the card below.</div>';
    else {
      var waiting = pmEditableSections().filter(function (id) { return PMF_INFO[id] && (S[id].s === 'PENDING' || S[id].s === 'WIP'); });
      if (waiting.length) yourTurn = '<div class="pmf-yours pmf-yours-wait"><i class="bi bi-hourglass-split"></i> Not your turn yet — <b>' + pmEsc(waiting.map(function (id) { return PMF_INFO[id].label; }).join(', ')) + '</b> will be ready after the previous step is finished.</div>';
      else yourTurn = '<div class="pmf-yours pmf-yours-none"><i class="bi bi-check2-all"></i> Nothing for your department to update on this line.</div>';
    }
  }

  // ── stepper
  var stepper = '<div class="pmf-steps">' + PMF_ORDER.map(function (id, i) {
    var s = S[id], info = PMF_INFO[id], sub = s.s === 'DONE' ? (s.date ? pmFmtDate(s.date, false) : 'done') : s.s === 'WIP' ? 'in progress' : s.s === 'PENDING' ? 'pending' : 'not included';
    var cur = live && now === id;
    return '<button type="button" class="pmf-step st-' + s.s + (cur ? ' cur' : '') + '" onclick="pmfJump(\'' + id + '\')" title="' + pmEsc(info.label + ' — ' + PMF_STATE[s.s].label) + '">' +
      '<span class="pmf-dotc">' + (s.s === 'DONE' ? '<i class="bi bi-check-lg"></i>' : s.s === 'NA' ? '<i class="bi bi-dash"></i>' : s.s === 'WIP' ? '<i class="bi bi-three-dots"></i>' : (i + 1)) + '</span>' +
      '<span class="pmf-sl">' + pmEsc(info.label) + '</span><span class="pmf-ss">' + pmEsc(sub) + '</span></button>';
  }).join('<span class="pmf-bar"></span>') + '</div>';

  // ── mga card (mga kasamang department lang)
  var canCol = PMF.cols;
  var cards = '', naChips = '';
  PMF_ORDER.forEach(function (id) {
    var s = S[id], info = PMF_INFO[id], edit = pmCanEdit(id) && !d.cancelled;
    if (s.s === 'NA') {
      naChips += '<span class="pmf-nachip">' + pmEsc(info.label) + (edit && canCol ? ' <a href="#" title="Include this department in the project" onclick="pmfSet(\'' + ek + '\',\'' + id + '\',\'PENDING\');return false"><i class="bi bi-plus-circle"></i> include</a>' : '') + '</span>';
      return;
    }
    cards += pmfCard(l, id, s, info, edit, ek, since, canCol);
  });

  var fl = d.flags.filter(function (f) { return f !== 'SHARED'; });
  var flHtml = fl.length ? '<div class="pm-mflags">' + fl.map(function (f) { var c = PM_CHECKS.filter(function (x) { return x.id === f; })[0]; return '<div><i class="bi bi-exclamation-circle-fill pm-warn"></i> <b>' + pmEsc(c.label) + '</b> <span class="pm-dim">— ' + pmEsc(c.owner) + '</span></div>'; }).join('') + '</div>' : '';

  var amtTxt = d.amt > 0 ? pmPeso(d.amt) + ' <span class="pm-dim">(this line ≈ ' + pmPeso(d.w) + ')</span>' : '<span class="pm-dim">no amount in SOF Summary</span>';
  var facts = [
    ['Client', l._client || '—'], ['Project', l._project || '—'], ['PO#', l.po_no || '—'], ['Profile', (l.profile || '—') + (l.classification ? ' • ' + l.classification : '')],
    ['SOF received', pmFmtDate(l.sof_received)], ['Requested delivery', pmFmtDate(l.requested_delivery)],
    ['Committed', d.commit ? pmFmtDate(d.commit) + (d.commitFallback ? ' (requested)' : '') : '—'], ['Hold (date proceed)', pmFmtDate(l.hold_date)],
    ['Completed', l.completion_date ? pmFmtDate(l.completion_date) : (l.completion_note || '—')], ['Delivered', l.delivered_date ? pmFmtDate(l.delivered_date) : (l.delivered_note || (d.delivered ? 'SERVED' : '—'))],
    [d.stage === 'DELIVERED' ? 'Cycle time' : 'Age', d.age !== null ? d.age + ' days' : '—'], ['SOF amount', amtTxt]
  ];
  var sameSof = PM.lines.filter(function (x) { return x.sof_no === l.sof_no && !x._d.cancelled; });
  var sofStrip = sameSof.length > 1 ? '<div class="pmf-sof"><div class="pmf-sec-h"><i class="bi bi-collection"></i> Other lines of SOF ' + pmEsc(l.sof_no) + '</div><div class="pmf-sof-chips">' + sameSof.slice(0, 40).map(function (x) {
    var nx = pmfNow(x), st = PM_STAGES[x._d.stage];
    return '<button type="button" class="pmf-sofchip' + (x.line_key === l.line_key ? ' me' : '') + '" onclick="pmOpenLine(\'' + pmfKey(x) + '\')" title="' + pmEsc((x.description || '') + ' — ' + st.short + (nx ? ' (at ' + PMF_INFO[nx].label + ')' : '')) + '"><i style="background:' + st.color + '"></i>JO ' + pmEsc(x.jo_no) + ' #' + pmEsc(x.item_no || '—') + '</button>';
  }).join('') + (sameSof.length > 40 ? '<span class="pm-dim small">+' + (sameSof.length - 40) + ' more</span>' : '') + '</div></div>' : '';

  var cancelBtn = pmCanCancel() ? '<div class="mt-3"><button class="btn btn-sm btn-outline-danger" onclick="pmCancelLine(\'' + ek + '\',' + (d.cancelled ? 'true' : 'false') + ')">' + (d.cancelled ? 'Restore this line' : 'Cancel this line') + '</button></div>' : '';
  var colsWarn = !canCol ? '<div class="alert alert-warning py-2 small"><i class="bi bi-exclamation-triangle me-1"></i>Status buttons need a one-time database update: run <code>plant-monitor-flow.sql</code> in Supabase.</div>' : '';

  pmSet('pmModalBody',
    '<div class="pmf-wrap"><div class="pmf-main">' +
      '<div class="pmf-chips">' + pmStageBadge(l) + (d.overdue > 0 ? ' <span class="pm-badge pm-b-bad">' + d.overdue + ' d overdue</span>' : '') +
      (d.verdict === 'DELAYED' ? ' <span class="pm-badge pm-b-bad">finished ' + d.late + ' d late</span>' : d.verdict === 'ON_TIME' ? ' <span class="pm-badge pm-b-ok">finished on time</span>' : '') +
      (l.sheet_status ? ' <span class="pm-dim small ms-2">sheet status: ' + pmEsc(l.sheet_status) + '</span>' : '') + '</div>' +
      colsWarn + nowHtml + yourTurn + flHtml + stepper +
      '<div class="pmf-cards">' + cards + '</div>' +
      (naChips ? '<div class="pmf-na"><span class="pmf-na-h"><i class="bi bi-slash-circle"></i> Not included in this project</span>' + naChips + '</div>' : '') +
      sofStrip +
      '<details class="pmf-facts" open><summary><i class="bi bi-info-circle me-1"></i>Project details</summary><div class="pm-facts mt-2">' + facts.map(function (f) { return '<div><span>' + pmEsc(f[0]) + '</span><b>' + (f[0] === 'SOF amount' ? f[1] : pmEsc(f[1])) + '</b></div>'; }).join('') + '</div></details>' +
      cancelBtn +
    '</div>' +
    '<aside class="pmf-side"><div class="pmf-disc"><div class="pmf-sec-h"><i class="bi bi-chat-dots"></i> Discussion <span class="pmf-live"><i></i>live</span></div>' +
      '<div class="pmf-new"><textarea id="pmfCmText" rows="2" maxlength="1000" placeholder="Write an update or question for everyone on this line…" onkeydown="if((event.ctrlKey||event.metaKey)&&event.key===\'Enter\'){pmfPost(\'' + ek + '\')}"></textarea>' +
      '<div class="pmf-new-row"><select id="pmfCmFor" title="Who should read this"><option value="">To: everyone</option>' + ['Production', 'Engineering', 'QC', 'Logistics', 'Procurement', 'Finance', 'Management'].map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select>' +
      '<button class="btn btn-primary btn-sm" id="pmfCmBtn" onclick="pmfPost(\'' + ek + '\')"><i class="bi bi-send me-1"></i>Post</button></div></div>' +
      '<div id="pmfFeed" class="pmf-feed"><div class="pm-dim small p-2"><span class="spinner-border spinner-border-sm me-2"></span>Loading…</div></div></div></aside></div>');

  var btn = document.getElementById('pmModalSofBtn'); btn.onclick = function () { bootstrap.Modal.getInstance(modalEl).hide(); document.getElementById('pmFSof').value = l.sof_no; pmOnFilter('sof'); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  bootstrap.Modal.getOrCreateInstance(modalEl).show();
  if (keep) { var sc = modalEl.querySelector('.modal-body'); if (sc) sc.scrollTop = keep; }
  pmfMarkSeen(l.line_key);
  pmfLoadFeed(l);
  if (!modalEl._pmfBound) { modalEl._pmfBound = 1; modalEl.addEventListener('hidden.bs.modal', function () { clearInterval(PMF.poll); PMF.poll = null; PMF.openKey = null; pmfRenderListOnly(); }); }
  clearInterval(PMF.poll); PMF.poll = setInterval(function () { var cur = pmFindLine(PMF.openKey); if (cur && !document.hidden) pmfLoadFeed(cur, true); }, 20000);
}

function pmfCard(l, id, s, info, edit, ek, since, canCol) {
  var d = l._d, st = s.s, lines = [];
  var dateTxt = info.fin ? (l[info.fin] ? '<b>' + pmEsc(pmFmtDate(l[info.fin], true)) + '</b> <small class="pm-dim">' + pmEsc(since(l[info.fin])) + '</small>' : '<span class="pm-dim">no finished date yet</span>') : '';
  var rem = (PMF_REMS[id] || []).map(function (c) { return pmfTxt(l[c]); }).filter(function (x) { return x && x !== '0'; });
  var extra = [];
  if (id === 'prog') { if (l.prog_received) extra.push('SD received ' + pmFmtDate(l.prog_received)); if (l.prog_deadline) extra.push('deadline ' + pmFmtDate(l.prog_deadline)); if (l.designation) extra.push('machine: ' + l.designation); }
  if (id === 'qc') { if (pmfTxt(l.qc_status)) extra.push('QC status: ' + l.qc_status); if (l.overall_finished) extra.push('Overall finished: ' + l.overall_finished); }
  if (id === 'done') { if (l.fgts_no) extra.push('FGTS#: ' + l.fgts_no); if (!l.completion_date && l.completion_note) extra.push(l.completion_note); }
  if (id === 'logi') { if (l.logistics_received) extra.push('Received ' + pmFmtDate(l.logistics_received)); if (l.dr_no) extra.push('DR/Invoice: ' + l.dr_no); if (l.logistics_remarks) extra.push('Status: ' + l.logistics_remarks); if (l.delivered_note && !l.delivered_date) extra.push(l.delivered_note); }
  var body = (dateTxt ? '<div class="pmf-cdate">' + dateTxt + '</div>' : '') + (id === 'qc' || id === 'logi' ? '' : '') +
    extra.map(function (t) { return '<div class="pmf-cx">' + pmEsc(t) + '</div>'; }).join('') +
    (rem.length ? '<div class="pmf-crem"><i class="bi bi-chat-left-text"></i> ' + pmEsc(rem.join(' • ')) + '</div>' : '');
  if (!body) body = '<div class="pmf-cx pm-dim">No update yet.</div>';

  var act = '';
  if (edit) {
    if (!canCol) act = '<div class="pmf-act"><button class="btn btn-sm btn-outline-secondary" onclick="pmEditOpen(\'' + id + '\',\'' + ek + '\')"><i class="bi bi-pencil"></i> Update details</button></div>';
    else {
      var primary = st === 'DONE'
        ? '<button class="btn btn-sm btn-outline-secondary" onclick="pmfSet(\'' + ek + '\',\'' + id + '\',\'PENDING\')" title="Not finished after all? Move it back to Pending"><i class="bi bi-arrow-counterclockwise me-1"></i>Reopen</button>'
        : '<button class="btn btn-sm btn-success" onclick="pmfSet(\'' + ek + '\',\'' + id + '\',\'DONE\')"><i class="bi bi-check2-circle me-1"></i>Done today</button>' +
          (st !== 'WIP' ? ' <button class="btn btn-sm btn-outline-primary" onclick="pmfSet(\'' + ek + '\',\'' + id + '\',\'WIP\')"><i class="bi bi-play-circle me-1"></i>In progress</button>' : '') +
          (st === 'WIP' ? ' <button class="btn btn-sm btn-outline-secondary" onclick="pmfSet(\'' + ek + '\',\'' + id + '\',\'PENDING\')">Back to pending</button>' : '');
      act = '<div class="pmf-act">' + primary +
        ' <button class="btn btn-sm btn-light" onclick="pmEditOpen(\'' + id + '\',\'' + ek + '\')" title="Pick another date, add remarks, FGTS#, DR# ..."><i class="bi bi-pencil"></i> Details</button>' +
        ' <button class="btn btn-sm btn-link text-muted" onclick="pmfSet(\'' + ek + '\',\'' + id + '\',\'NA\')" title="This department has nothing to do on this project">Not included</button></div>';
    }
  }
  var behind = st !== 'DONE' && pmfBehind(l, id);
  return '<div class="pmf-card st-' + st + '" id="pmf-card-' + id + '" data-sec="' + id + '">' +
    '<div class="pmf-ch"><span class="pmf-ci"><i class="bi ' + info.icon + '"></i></span><div class="pmf-ct"><b>' + pmEsc(info.label) + '</b><small>' + pmEsc(info.owner) + '</small></div>' +
    '<span class="pmf-pill st-' + st + '">' + pmEsc(PMF_STATE[st].label) + '</span></div>' +
    (behind ? '<div class="pmf-behind"><i class="bi bi-exclamation-triangle-fill"></i> Behind — a later step is already done</div>' : '') +
    '<div class="pmf-cb">' + body + '<div class="pmf-by" data-by="' + id + '"></div></div>' + act + '<div class="pmf-form" id="pmf-form-' + id + '"></div></div>';
}
function pmfJump(id) {
  var el = document.getElementById('pmf-card-' + id);
  if (!el) { erpShowToast(PMF_INFO[id].label + ' is not included in this project.', 'info'); return; }
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('pmf-flash'); void el.offsetWidth; el.classList.add('pmf-flash');
}

// ───────────── isang-click na status ─────────────
async function pmfSet(encKey, id, state) {
  var l = pmFindLine(decodeURIComponent(encKey)), sec = PM_SECTIONS[id]; if (!l || !sec || !pmCanEdit(id)) return;
  var stF = sec.fields.filter(function (f) { return f.t === 'state'; })[0]; if (!stF) return;
  var S = pmfStates(l)[id], finC = PMF_INFO[id].fin;
  if (S.s === state && S.explicit) return;
  if (state !== 'DONE' && finC && l[finC] && !confirm('This will clear the ' + PMF_INFO[id].label + ' date (' + pmFmtDate(l[finC], true) + ') and mark it ' + PMF_STATE[state].label + '.\n\nContinue?')) return;
  if (state === 'NA' && !confirm('Mark ' + PMF_INFO[id].label + ' as NOT INCLUDED in this project?\n\nIt will be hidden from the progress and nobody will be waiting on it.')) return;
  var vals = {}; vals[stF.c] = state;
  var b = pmBuildPatch(sec, vals, [l]);
  if (b.error) { erpShowToast(b.error, 'warning'); return; }
  if (b.warn.length && !confirm(b.warn.join('\n') + '\n\nSave anyway?')) return;
  try {
    await pmApplyPatch([l], b.patch, id);
    erpShowToast((state === 'DONE' ? '✅ ' : '') + PMF_INFO[id].label + ' → ' + PMF_STATE[state].label, 'success');
    pmAfterSave(l.line_key);
  } catch (e) { erpShowToast(String(e.message || e), 'danger'); }
}

// ───────────── discussion + activity ng line ─────────────
async function pmfLoadFeed(l, quiet) {
  var host = document.getElementById('pmfFeed'); if (!host || PMF.openKey !== l.line_key) return;
  var k = encodeURIComponent(l.line_key);
  var res = await Promise.all([
    pmfGet('erp_plant_comments?select=*&line_key=eq.' + k + '&order=created_at.desc&limit=100'),
    pmfGet('erp_plant_log?select=line_key,dept,field,old_value,new_value,changed_by,changed_role,changed_at&line_key=eq.' + k + '&order=changed_at.desc&limit=150')
  ]);
  if (PMF.openKey !== l.line_key) return;
  var cm = res[0], lg = res[1], me = pmfMe();
  PMF.cmReady = cm !== null; PMF.logReady = lg !== null;
  var ev = [];
  (cm || []).forEach(function (c) { ev.push({ t: 'c', ts: c.created_at, c: c }); });
  var groups = pmfGroupLog(lg);
  groups.forEach(function (g) { ev.push(g); });
  ev.sort(function (a, b) { return String(b.ts).localeCompare(String(a.ts)); });
  // "updated by" sa bawat card
  PMF.histBy = {};
  groups.forEach(function (g) { if (!PMF.histBy[g.dept]) PMF.histBy[g.dept] = g; });
  document.querySelectorAll('.pmf-by[data-by]').forEach(function (e) {
    var g = PMF.histBy[e.getAttribute('data-by')];
    e.innerHTML = g ? '<i class="bi bi-person-check"></i> Updated by <b>' + pmEsc(g.by || '—') + '</b> • ' + pmEsc(pmfAgo(g.ts)) : '';
  });
  var head = !PMF.cmReady ? '<div class="alert alert-warning py-2 small m-2"><i class="bi bi-exclamation-triangle me-1"></i>Comments need a one-time database update: run <code>plant-monitor-flow.sql</code> in Supabase.</div>' : '';
  var cmBtn = document.getElementById('pmfCmBtn'); if (cmBtn) cmBtn.disabled = !PMF.cmReady;
  if (!ev.length) { host.innerHTML = head + '<div class="pmf-empty"><i class="bi bi-chat-square-text"></i><div>No discussion yet.</div><small>Ask a question, share a delay or leave a note for the next department.</small></div>'; return; }
  host.innerHTML = head + ev.slice(0, 60).map(function (e) {
    if (e.t === 'c') {
      var c = e.c, mineC = c.author === me.name;
      return '<div class="pmf-msg' + (mineC ? ' mine' : '') + (c.for_dept && PMF_ROLE_TAG[me.role] === c.for_dept ? ' forme' : '') + '">' + pmfAvatar(c.author) +
        '<div class="pmf-bub"><div class="pmf-mh"><b>' + pmEsc(c.author || '—') + '</b><span class="pmf-role">' + pmEsc(pmfRoleLabel(c.author_role)) + '</span>' +
        (c.for_dept ? '<span class="pmf-for">→ ' + pmEsc(c.for_dept) + '</span>' : '') + '<time title="' + pmEsc(pmfWhen(c.created_at)) + '">' + pmEsc(pmfAgo(c.created_at)) + '</time>' +
        (mineC ? '<a href="#" class="pmf-del" title="Delete my comment" onclick="pmfDelete(' + Number(c.id) + ');return false"><i class="bi bi-trash"></i></a>' : '') + '</div>' +
        '<div class="pmf-mt">' + pmEsc(c.body).replace(/\n/g, '<br>') + '</div></div></div>';
    }
    return '<div class="pmf-sys"><i class="bi bi-arrow-repeat"></i><span><b>' + pmEsc(e.by || '—') + '</b> • ' + pmEsc(pmfSecLabel(e.dept)) + ': ' + pmfEventText(e) + '</span><time title="' + pmEsc(pmfWhen(e.ts)) + '">' + pmEsc(pmfAgo(e.ts)) + '</time></div>';
  }).join('');
}
async function pmfPost(encKey) {
  var l = pmFindLine(decodeURIComponent(encKey)), ta = document.getElementById('pmfCmText'); if (!l || !ta) return;
  var body = ta.value.trim(); if (!body) { erpShowToast('Write something first.', 'warning'); return; }
  var me = pmfMe(), btn = document.getElementById('pmfCmBtn'); btn.disabled = true;
  try {
    var r = await fetch(erpUrl('erp_plant_comments'), { method: 'POST', headers: erpHeaders({ 'Prefer': 'return=representation' }),
      body: JSON.stringify({ line_key: l.line_key, sof_no: l.sof_no, jo_no: l.jo_no, body: body, author: me.name, author_role: me.role, author_dept: me.dept, for_dept: (document.getElementById('pmfCmFor') || {}).value || null }) });
    if (!r.ok) throw new Error(r.status === 404 || r.status === 400 ? 'Comments need a one-time database update: run plant-monitor-flow.sql in Supabase.' : 'Could not post (' + r.status + ').');
    ta.value = '';
    await pmfLoadFeed(l); pmfLoadMeta();
  } catch (e) { erpShowToast(String(e.message || e), 'danger'); }
  finally { btn.disabled = !PMF.cmReady && false; }
}
async function pmfDelete(id) {
  if (!confirm('Delete this comment?')) return;
  try {
    var r = await fetch(erpUrl('erp_plant_comments?id=eq.' + Number(id)), { method: 'DELETE', headers: erpHeaders({ 'Prefer': 'return=minimal' }) });
    if (!r.ok) throw new Error('Could not delete (' + r.status + ').');
    var l = pmFindLine(PMF.openKey); if (l) pmfLoadFeed(l); pmfLoadMeta();
  } catch (e) { erpShowToast(String(e.message || e), 'danger'); }
}

// ───────────── bilang ng comments sa listahan (+ "bago" na hindi pa nababasa) ─────────────
function pmfSeenMap() { try { return JSON.parse(localStorage.getItem('pmf_seen') || '{}') || {}; } catch (e) { return {}; } }
function pmfMarkSeen(key) {
  try { var m = pmfSeenMap(); m[key] = new Date().toISOString(); var ks = Object.keys(m); if (ks.length > 600) ks.sort(function (a, b) { return m[a].localeCompare(m[b]); }).slice(0, ks.length - 500).forEach(function (k) { delete m[k]; }); localStorage.setItem('pmf_seen', JSON.stringify(m)); } catch (e) {}
}
async function pmfLoadMeta() {
  var rows = await pmfGet('erp_plant_comments?select=line_key,author,created_at&order=created_at.desc&limit=8000');
  if (rows === null) { PMF.cmReady = false; return; }
  PMF.cmReady = true; var m = {};
  rows.forEach(function (r) { var e = m[r.line_key]; if (!e) m[r.line_key] = { n: 1, last: r.created_at, by: r.author }; else e.n++; });
  PMF.cm = m; pmfRenderListOnly();
}
function pmfRowBadge(l) {
  var c = PMF.cm[l.line_key]; if (!c) return '';
  var seen = pmfSeenMap()[l.line_key], me = pmfMe().name, fresh = c.by !== me && (!seen || c.last > seen);
  return ' <span class="pmf-cmb' + (fresh ? ' new' : '') + '" title="' + c.n + ' comment' + (c.n === 1 ? '' : 's') + (fresh ? ' — new' : '') + '"><i class="bi bi-chat-dots-fill"></i> ' + c.n + '</span>';
}
function pmfNowText(l) {
  if (!pmfLive(l)) return '';
  var n = pmfNow(l); return n ? '<div class="pmf-at" title="Next department to update">at ' + pmEsc(PMF_INFO[n].label) + '</div>' : '<div class="pmf-at ok">ready for delivery</div>';
}
function pmfRenderListOnly() { if (PM.lines.length && typeof pmRenderList === 'function') pmRenderList(); }

// ───────────── list filter: "Waiting on <department>" ─────────────
function pmfWaitCounts(lines) {
  var c = {}; PMF_ORDER.forEach(function (id) { c[id] = 0; });
  lines.forEach(function (l) { if (!pmfLive(l)) return; PMF_ORDER.forEach(function (id) { if (pmfReady(l, id)) c[id]++; }); });
  return c;
}
function pmfShowOptions(lines) {
  var c = pmfWaitCounts(lines), mine = PMF_ORDER.filter(function (id) { return pmCanEdit(id); });
  var order = mine.concat(PMF_ORDER.filter(function (id) { return mine.indexOf(id) === -1; }));
  return '<optgroup label="Waiting for an update (ready now)">' + order.map(function (id) {
    return '<option value="wait_' + id + '">' + (mine.indexOf(id) !== -1 ? '★ ' : '') + 'Waiting on ' + pmEsc(PMF_INFO[id].label) + ' (' + pmNum(c[id]) + ')</option>';
  }).join('') + '</optgroup>';
}

// ───────────── "Who's up next" — queue ng bawat department ─────────────
function pmfRenderQueue() {
  var host = document.getElementById('pmQueue'); if (!host) return;
  var lines = pmDashLines(false).filter(pmfLive); if (!lines.length) { host.style.display = 'none'; return; }
  var c = pmfWaitCounts(lines), mine = PMF_ORDER.filter(function (id) { return pmCanEdit(id); });
  var order = mine.concat(PMF_ORDER.filter(function (id) { return mine.indexOf(id) === -1; })), max = 1;
  PMF_ORDER.forEach(function (id) { if (c[id] > max) max = c[id]; });
  var myTotal = mine.reduce(function (s, id) { return s + c[id]; }, 0);
  host.style.display = '';
  host.innerHTML = '<div class="pmq-h"><div><i class="bi bi-people me-2"></i><strong>Who’s up next</strong><span class="text-muted small ms-2">lines that are ready and waiting for each department</span></div>' +
    (mine.length ? '<span class="pmq-me ' + (myTotal ? '' : 'ok') + '">' + (myTotal ? '<i class="bi bi-hand-index-thumb"></i> ' + pmNum(myTotal) + ' waiting for your update' : '<i class="bi bi-check2-all"></i> You’re all caught up') + '</span>' : '') + '</div>' +
    '<div class="pmq-grid">' + order.map(function (id) {
      var isMine = mine.indexOf(id) !== -1, n = c[id], pct = Math.max(4, Math.round(n / max * 100));
      return '<button type="button" class="pmq-chip' + (isMine ? ' mine' : '') + (n ? '' : ' zero') + '" onclick="pmfShowWaiting(\'' + id + '\')" title="Show the lines waiting on ' + pmEsc(PMF_INFO[id].label) + '">' +
        '<span class="pmq-ic"><i class="bi ' + PMF_INFO[id].icon + '"></i></span><span class="pmq-t"><b>' + pmEsc(PMF_INFO[id].label) + '</b><small>' + pmEsc(PMF_INFO[id].owner) + (isMine ? ' • your turn' : '') + '</small></span>' +
        '<span class="pmq-n">' + pmNum(n) + '</span><span class="pmq-bar"><i style="width:' + (n ? pct : 0) + '%"></i></span></button>';
    }).join('') + '</div>';
}
function pmfShowWaiting(id) {
  PM.list.show = 'wait_' + id; PM.list.sort = 'oldest'; PM.list.page = 1; pmRenderList();
  var el = document.getElementById('pmListCard'); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ───────────── LIVE ACTIVITY (dashboard) ─────────────
async function pmfLiveRefresh() {
  var host = document.getElementById('pmLive'); if (!host || !PM.lines.length) return;
  var res = await Promise.all([
    pmfGet('erp_plant_log?select=line_key,sof_no,jo_no,dept,field,new_value,changed_by,changed_role,changed_at&order=changed_at.desc&limit=200'),
    pmfGet('erp_plant_comments?select=*&order=created_at.desc&limit=40')
  ]);
  if (res[0] === null && res[1] === null) { host.style.display = 'none'; return; }
  var ev = pmfGroupLog(res[0] || []);
  (res[1] || []).forEach(function (c) { ev.push({ t: 'c', ts: c.created_at, c: c, line_key: c.line_key, sof_no: c.sof_no, jo_no: c.jo_no }); });
  ev.sort(function (a, b) { return String(b.ts).localeCompare(String(a.ts)); });
  ev = ev.slice(0, 14);
  var me = pmfMe(), mytag = PMF_ROLE_TAG[me.role];
  host.style.display = '';
  pmSet('pmLiveBody', ev.length ? ev.map(function (e) {
    var by = e.t === 'c' ? e.c.author : e.by, role = e.t === 'c' ? e.c.author_role : e.role, key = e.line_key ? encodeURIComponent(e.line_key).replace(/'/g, '%27') : '';
    var what = e.t === 'c'
      ? 'commented' + (e.c.for_dept ? ' <span class="pmf-for">→ ' + pmEsc(e.c.for_dept) + '</span>' : '') + ': <i>“' + pmEsc(String(e.c.body).slice(0, 90)) + (String(e.c.body).length > 90 ? '…' : '') + '”</i>'
      : '<b>' + pmEsc(pmfSecLabel(e.dept)) + '</b> ' + pmfEventText(e);
    var forMe = e.t === 'c' && e.c.for_dept && e.c.for_dept === mytag && e.c.author !== me.name;
    return '<div class="pml-row' + (forMe ? ' forme' : '') + '"' + (key ? ' onclick="pmOpenLine(\'' + key + '\')"' : '') + '>' + pmfAvatar(by, 30) +
      '<div class="pml-t"><div><b>' + pmEsc(by || '—') + '</b> <span class="pmf-role">' + pmEsc(pmfRoleLabel(role)) + '</span> ' + what + (forMe ? ' <span class="pml-forme">for you</span>' : '') + '</div>' +
      '<small>SOF ' + pmEsc(e.sof_no || '—') + ' • JO ' + pmEsc(e.jo_no || '—') + '</small></div><time title="' + pmEsc(pmfWhen(e.ts)) + '">' + pmEsc(pmfAgo(e.ts)) + '</time></div>';
  }).join('') : '<div class="pmf-empty"><i class="bi bi-activity"></i><div>No department updates yet.</div><small>When Production, QC, Logistics and others update a line, it shows up here live.</small></div>');
  pmText('pmLiveStamp', 'updated ' + new Date().toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }));
}

// ───────────── hooks sa pangunahing page ─────────────
(function () {
  var _ra = pmRenderAll;
  pmRenderAll = function () { _ra(); if (PM.lines.length) { try { pmfRenderQueue(); } catch (e) { console.warn('[pmf queue]', e); } } };
  var _as = pmAfterSave;
  pmAfterSave = function (k) { _as(k); try { pmfLiveRefresh(); } catch (e) {} };
  var _al = pmLoad;
  pmLoad = async function (silent) { await _al(silent); if (PM.lines.length) { pmfLoadMeta(); pmfLiveRefresh(); } };
  document.addEventListener('DOMContentLoaded', function () {
    PMF.liveTimer = setInterval(function () { if (!document.hidden && PM.lines.length) pmfLiveRefresh(); }, 45000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden && PM.lines.length) { pmfLiveRefresh(); pmfLoadMeta(); } });
  });
})();

// dots sa listahan: Done / In progress / Pending / Not included (isang tingin lang, kita na kung sino ang kailangan)
pmDots = function (l) {
  var S = pmfStates(l), out = '';
  PMF_ORDER.forEach(function (id) {
    if (id === 'done') return;
    var s = S[id], cls = s.s === 'DONE' ? ' on' : s.s === 'WIP' ? ' part' : s.s === 'NA' ? ' na' : '';
    var extra = id === 'qc' ? ' pm-dot-qc' : id === 'logi' ? ' pm-dot-del' : '';
    out += '<span class="pm-dot' + cls + extra + '" title="' + pmEsc(PMF_INFO[id].label + ': ' + PMF_STATE[s.s].label + (s.s === 'DONE' && s.date ? ' (' + pmFmtDate(s.date) + ')' : '')) + '"></span>';
  });
  return '<div class="pm-dots">' + out + '</div>';
};
