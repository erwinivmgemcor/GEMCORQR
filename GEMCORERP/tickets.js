// ============================================================
// GEMCOR ERP — Tickets (v1.0)
// Bug / bagong function / tanong, may documentation (hindi na lang pasalita).
//   Dev        : Inbox ng lahat ng ticket, status, sagot, "needs info", resolution note, export
//   Management : Inbox ng lahat (view only) — puwede pa ring mag-report at mag-comment sa sarili niyang ticket
//   Iba pa     : My Tickets lang (sarili nilang ticket)
// Tables: erp_tickets, erp_ticket_comments (tickets.sql). Hindi ginagalaw ang business data.
// ============================================================

var TK_TYPES = {
  BUG:      { t: 'Bug',          i: 'bi-bug',             c: '#dc2626', bg: '#fee2e2' },
  FEATURE:  { t: 'New function', i: 'bi-lightbulb',       c: '#1d4ed8', bg: '#e0ecff' },
  QUESTION: { t: 'Question',     i: 'bi-question-circle', c: '#6d28d9', bg: '#ede9fe' }
};
var TK_STATUS_LIST = ['NEW', 'ACKNOWLEDGED', 'IN PROGRESS', 'NEEDS INFO', 'DONE', 'WONT DO', 'DUPLICATE'];
var TK_STATUS_LABEL = { 'NEW': 'New', 'ACKNOWLEDGED': 'Acknowledged', 'IN PROGRESS': 'In Progress', 'NEEDS INFO': 'Needs Info', 'DONE': 'Done', 'WONT DO': "Won't Do", 'DUPLICATE': 'Duplicate' };
var TK_CLOSED = ['DONE', 'WONT DO', 'DUPLICATE'];
var TK_PRIO_LABEL = { LOW: 'Low', NORMAL: 'Normal', URGENT: 'Urgent' };

var TK = { role: '', user: '', full: '', isDev: false, seeAll: false, tab: 'mine', all: [], view: [], loadId: 0, timer: null, searchTimer: null,
           cur: null, comments: [], busy: false, preset: '' };

function tkEsc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function tkId(x) { return document.getElementById(x); }
function tkSame(a, b) { return String(a || '').trim().toUpperCase() === String(b || '').trim().toUpperCase() && String(a || '').trim() !== ''; }
function tkClosed(t) { return TK_CLOSED.indexOf(t.status) !== -1; }
function tkMine(t) { return tkSame(t.created_by, TK.user); }
function tkToast(msg) {
  var el = tkId('erpToast'); if (!el) return alert(msg);
  tkId('erpToastBody').textContent = msg;
  try { bootstrap.Toast.getOrCreateInstance(el, { delay: 3500 }).show(); } catch (e) { alert(msg); }
}
function tkDate(iso) {
  if (!iso) return '—';
  var d = new Date(iso); if (isNaN(d)) return '—';
  return d.toLocaleString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function tkAgo(iso) {
  var d = new Date(iso), s = (Date.now() - d.getTime()) / 1000;
  if (isNaN(s)) return '—';
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 86400 * 7) return Math.floor(s / 86400) + 'd ago';
  return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}
// May kailangan bang aksyon mula sa taong ito? Dev: may bago/sagot ang user. User: humihingi ng info si Dev.
function tkAttention(t) {
  if (tkClosed(t)) return false;
  if (TK.isDev) return t.needs_dev === true;
  return tkMine(t) && t.status === 'NEEDS INFO';
}

document.addEventListener('DOMContentLoaded', function () {
  TK.role = (localStorage.getItem('ivm_userRole') || '').toLowerCase();
  TK.user = localStorage.getItem('ivm_username') || '';
  TK.full = localStorage.getItem('ivm_userFullname') || TK.user;
  TK.isDev = TK.role === 'dev';
  TK.seeAll = TK.role === 'dev' || TK.role === 'management';
  TK.tab = TK.seeAll ? 'inbox' : 'mine';

  if (TK.seeAll) { tkId('tkTabInboxLi').style.display = ''; tkId('tkExportBtn').style.display = ''; }
  else { tkId('tkTitle').textContent = 'My Tickets'; document.querySelector('.tk-table').classList.add('tk-hide-by'); }

  if (window.ErpReport) window.ErpReport.onCreated = function () { tkLoad(); };
  tkHealth();
  tkLoad();
  tkTab(TK.tab, true);

  window.addEventListener('hashchange', tkOpenFromHash);
  TK.timer = setInterval(function () { if (!document.hidden && !TK.busy && !document.querySelector('.modal.show')) tkLoad(true); }, 60000);
});

async function tkHealth() {
  var badge = tkId('erpHealthBadge'); if (!badge) return;
  var text = tkId('erpHealthText'), dot = badge.querySelector('.dot');
  try { var r = await erpHealthCheck(); if (r.success) { dot.className = 'dot dot-ok'; text.textContent = 'Connected (' + r.latency + 'ms)'; } else { dot.className = 'dot dot-error'; text.textContent = 'Offline'; } }
  catch (e) { dot.className = 'dot dot-error'; text.textContent = 'Error'; }
}

// ═══════════════════════════════════════════════════════════
// LOAD
// ═══════════════════════════════════════════════════════════
async function tkLoad(quiet) {
  var myId = ++TK.loadId, body = tkId('tkBody');
  if (!quiet) body.innerHTML = '<tr><td colspan="8" class="erp-empty"><div class="erp-spinner"></div><div class="mt-2">Loading…</div></td></tr>';
  try {
    var q = 'select=*&order=id.desc';
    if (!TK.seeAll) q += '&created_by=eq.' + encodeURIComponent(TK.user);
    var rows = await erpFetchAll('erp_tickets', q);
    if (myId !== TK.loadId) return;
    TK.all = rows || [];
    tkId('tkSetup').style.display = 'none';
    tkFillPages();
    tkApply();
    if (!quiet) tkOpenFromHash();
  } catch (e) {
    console.error('[Tickets]', e);
    var msg = String((e && e.message) || e);
    var setup = /42P01|PGRST205|erp_tickets/i.test(msg) && /exist|schema cache|PGRST205|42P01/i.test(msg);
    var s = tkId('tkSetup'); s.style.display = '';
    s.innerHTML = setup
      ? '<b>Setup needed.</b> Patakbuhin ang <code>tickets.sql</code> nang isang beses sa Supabase SQL Editor, tapos i-refresh ito.'
      : '<b>Hindi ma-load ang tickets.</b> ' + tkEsc(msg.slice(0, 200));
    body.innerHTML = '<tr><td colspan="8" class="erp-empty text-danger">Could not load tickets.</td></tr>';
  }
}

// ═══════════════════════════════════════════════════════════
// TABS / FILTERS / LIST
// ═══════════════════════════════════════════════════════════
function tkTab(t, silent) {
  TK.tab = (t === 'inbox' && TK.seeAll) ? 'inbox' : 'mine';
  tkId('tkTabInbox').classList.toggle('active', TK.tab === 'inbox');
  tkId('tkTabMine').classList.toggle('active', TK.tab === 'mine');
  var tbl = document.querySelector('.tk-table');
  if (TK.seeAll) tbl.classList.toggle('tk-hide-by', TK.tab === 'mine');
  tkId('tkTableTitle').textContent = TK.tab === 'inbox' ? 'All Tickets' : 'My Tickets';
  if (!silent) tkApply();
}

function tkFillPages() {
  var sel = tkId('tkFPage'), cur = sel.value, seen = {};
  TK.all.forEach(function (t) { if (t.page) seen[t.page] = 1; });
  sel.innerHTML = '<option value="">All Pages</option>' + Object.keys(seen).sort().map(function (p) { return '<option value="' + tkEsc(p) + '">' + tkEsc(p) + '</option>'; }).join('');
  sel.value = seen[cur] ? cur : '';
}

function tkOnSearch() { clearTimeout(TK.searchTimer); TK.searchTimer = setTimeout(tkApply, 200); }
function tkClear() {
  tkId('tkSearch').value = ''; ['tkFStatus', 'tkFType', 'tkFPrio', 'tkFPage'].forEach(function (i) { tkId(i).value = ''; });
  TK.preset = ''; tkApply();
}

function tkScope() { return TK.tab === 'inbox' ? TK.all : TK.all.filter(tkMine); }

function tkApply() {
  var q = tkId('tkSearch').value.trim().toLowerCase(), fs = tkId('tkFStatus').value, ft = tkId('tkFType').value, fp = tkId('tkFPrio').value, fg = tkId('tkFPage').value;
  var list = tkScope().filter(function (t) {
    if (TK.preset === 'attention' && !tkAttention(t)) return false;
    if (TK.preset === 'urgent' && !(t.priority === 'URGENT' && !tkClosed(t))) return false;
    if (TK.preset === 'done30' && !(t.status === 'DONE' && t.resolved_at && Date.now() - new Date(t.resolved_at).getTime() <= 30 * 86400000)) return false;
    if (fs === 'OPEN' ? tkClosed(t) : (fs && t.status !== fs)) return false;
    if (ft && t.type !== ft) return false;
    if (fp && t.priority !== fp) return false;
    if (fg && t.page !== fg) return false;
    if (q) {
      var hay = [t.ticket_no, t.title, t.description, t.created_by_name, t.created_by, t.page, t.page_title].join(' ').toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });
  list.sort(function (a, b) {
    var aa = tkAttention(a) ? 1 : 0, bb = tkAttention(b) ? 1 : 0;
    if (aa !== bb) return bb - aa;
    return new Date(b.last_activity_at || b.created_at) - new Date(a.last_activity_at || a.created_at);
  });
  TK.view = list;
  tkRenderKpis(); tkRenderRows();
  tkId('tkCntInbox').textContent = TK.all.length;
  tkId('tkCntMine').textContent = TK.all.filter(tkMine).length;
}

function tkChip(map, key, label) {
  var m = map[key] || { c: '#475569', bg: '#e2e8f0' };
  return '<span class="tk-chip" style="color:' + m.c + ';background:' + m.bg + '">' + (m.i ? '<i class="bi ' + m.i + '"></i> ' : '') + tkEsc(label || key) + '</span>';
}
function tkStatusChip(s) { return '<span class="tk-st st-' + String(s).replace(/\s+/g, '') + '">' + tkEsc(TK_STATUS_LABEL[s] || s) + '</span>'; }
function tkPrioChip(p) { return '<span class="tk-pr pr-' + tkEsc(p) + '">' + tkEsc(TK_PRIO_LABEL[p] || p) + '</span>'; }

function tkRenderRows() {
  var body = tkId('tkBody');
  tkId('tkCount').textContent = TK.view.length + ' ticket' + (TK.view.length === 1 ? '' : 's');
  if (!TK.view.length) {
    body.innerHTML = '<tr><td colspan="8" class="erp-empty"><i class="bi bi-inbox" style="font-size:1.6rem;opacity:.5"></i><div class="mt-1">' +
      (TK.all.length ? 'Walang tumugma sa filter.' : (TK.tab === 'inbox' ? 'Wala pang ticket.' : 'Wala ka pang ticket. Pindutin ang <b>New Ticket</b> kapag may bug o request.')) + '</div></td></tr>';
    return;
  }
  body.innerHTML = TK.view.map(function (t) {
    var attn = tkAttention(t), ty = TK_TYPES[t.type] || TK_TYPES.BUG;
    var excerpt = String(t.description || '').replace(/\s+/g, ' ').slice(0, 90);
    return '<tr class="' + (attn ? 'tk-attn' : '') + '" onclick="tkOpen(' + t.id + ')">' +
      '<td><span class="tk-no">' + tkEsc(t.ticket_no) + '</span>' + (attn ? ' <span class="tk-dot" title="' + (TK.isDev ? 'May bago / sagot mula sa user' : 'Humihingi ng info si Dev') + '"></span>' : '') + '</td>' +
      '<td>' + tkChip(TK_TYPES, t.type, ty.t) + '</td>' +
      '<td><div class="tk-ttl">' + tkEsc(t.title) + '</div><div class="tk-ex">' + tkEsc(excerpt) + '</div></td>' +
      '<td>' + tkPrioChip(t.priority) + '</td>' +
      '<td>' + tkStatusChip(t.status) + '</td>' +
      '<td><code class="tk-pg">' + tkEsc(t.page || '—') + '</code></td>' +
      '<td class="tk-by-col">' + tkEsc(t.created_by_name || t.created_by) + '<div class="tk-ex">' + tkEsc(t.created_role || '') + '</div></td>' +
      '<td title="' + tkEsc(tkDate(t.last_activity_at || t.created_at)) + '">' + tkAgo(t.last_activity_at || t.created_at) + '</td></tr>';
  }).join('');
}

function tkKpi(cls, icon, label, value, sub, preset) {
  return '<div class="erp-kpi-card ' + cls + (preset ? ' tk-kpi-click' : '') + '"' + (preset ? ' onclick="tkPreset(\'' + preset + '\')"' : '') + '><div class="kpi-icon"><i class="bi ' + icon + '"></i></div><div class="kpi-content">' +
    '<div class="kpi-label">' + label + '</div><div class="kpi-value">' + value + '</div><div class="kpi-sub">' + sub + '</div></div></div>';
}
function tkPreset(p) {
  TK.preset = (TK.preset === p) ? '' : p;
  ['tkFStatus', 'tkFType', 'tkFPrio', 'tkFPage'].forEach(function (i) { tkId(i).value = ''; });
  tkId('tkSearch').value = '';
  tkApply();
}
function tkRenderKpis() {
  var sc = tkScope(), open = sc.filter(function (t) { return !tkClosed(t); });
  var inprog = sc.filter(function (t) { return t.status === 'IN PROGRESS'; }).length;
  var done30 = sc.filter(function (t) { return t.status === 'DONE' && t.resolved_at && Date.now() - new Date(t.resolved_at).getTime() <= 30 * 86400000; }).length;
  var urgent = open.filter(function (t) { return t.priority === 'URGENT'; }).length;
  var attn = sc.filter(tkAttention).length;
  var h;
  if (TK.isDev) {
    h = tkKpi('kpi-red', 'bi-bell-fill', 'Needs your attention', attn, 'Bago o may sagot ang user', 'attention') +
        tkKpi('kpi-amber', 'bi-exclamation-octagon', 'Urgent (open)', urgent, 'Nahihinto ang trabaho', 'urgent') +
        tkKpi('kpi-blue', 'bi-tools', 'In Progress', inprog, open.length + ' open in total', '') +
        tkKpi('kpi-green', 'bi-check2-circle', 'Done (30 days)', done30, 'Natapos nitong nakaraang buwan', 'done30');
  } else if (TK.seeAll) {
    h = tkKpi('kpi-blue', 'bi-folder2-open', 'Open tickets', open.length, sc.length + ' total', '') +
        tkKpi('kpi-amber', 'bi-exclamation-octagon', 'Urgent (open)', urgent, 'Nahihinto ang trabaho', 'urgent') +
        tkKpi('kpi-blue', 'bi-tools', 'In Progress', inprog, 'Ginagawa ngayon', '') +
        tkKpi('kpi-green', 'bi-check2-circle', 'Done (30 days)', done30, 'Natapos nitong nakaraang buwan', 'done30');
  } else {
    var waiting = sc.filter(function (t) { return t.status === 'NEEDS INFO'; }).length;
    h = tkKpi('kpi-blue', 'bi-folder2-open', 'My open tickets', open.length, sc.length + ' total', '') +
        tkKpi('kpi-red', 'bi-chat-left-dots', 'Waiting for you', waiting, 'May tanong si Dev', 'attention') +
        tkKpi('kpi-blue', 'bi-tools', 'In Progress', inprog, 'Ginagawa ngayon', '') +
        tkKpi('kpi-green', 'bi-check2-circle', 'Done (30 days)', done30, 'Natapos na', 'done30');
  }
  tkId('tkKpis').innerHTML = h;
}

// ═══════════════════════════════════════════════════════════
// NEW TICKET
// ═══════════════════════════════════════════════════════════
function tkNew() {
  if (!window.ErpReport) { tkToast('Hindi pa na-load ang form. I-refresh ang page.'); return; }
  var ref = '';
  try { if (document.referrer && new URL(document.referrer).origin === location.origin) { ref = new URL(document.referrer).pathname.split('/').pop(); } } catch (e) {}
  ErpReport.open({ page: (ref && ref !== 'tickets.html') ? ref : '', pageTitle: '' });
}

// ═══════════════════════════════════════════════════════════
// DETAIL
// ═══════════════════════════════════════════════════════════
function tkOpenFromHash() {
  var h = decodeURIComponent((location.hash || '').replace(/^#/, ''));
  if (!h) return;
  var t = TK.all.filter(function (x) { return x.ticket_no === h; })[0];
  if (t) { tkOpen(t.id); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} }
}

async function tkOpen(id) {
  var t = TK.all.filter(function (x) { return x.id === id; })[0]; if (!t) return;
  TK.cur = t; TK.comments = [];
  tkRenderModal(true);
  bootstrap.Modal.getOrCreateInstance(tkId('tkModal')).show();
  try {
    TK.comments = await erpFetchAll('erp_ticket_comments', 'select=*&ticket_id=eq.' + id + '&order=created_at.asc,id.asc') || [];
  } catch (e) { console.warn('[Tickets] comments', e); TK.comments = null; }
  if (TK.cur && TK.cur.id === id) tkRenderModal(false);
}

function tkRenderModal(loading) {
  var t = TK.cur; if (!t) return;
  var ty = TK_TYPES[t.type] || TK_TYPES.BUG, closed = tkClosed(t);
  tkId('tkMNo').innerHTML = tkEsc(t.ticket_no) + ' &nbsp;' + tkChip(TK_TYPES, t.type, ty.t) + ' ' + tkPrioChip(t.priority) + ' ' + tkStatusChip(t.status);
  tkId('tkMTitle').textContent = t.title;

  var meta =
    '<div class="tk-meta">' +
      '<div><span>Created by</span><b>' + tkEsc(t.created_by_name || t.created_by) + '</b> <small>(' + tkEsc(t.created_role || '—') + ')</small></div>' +
      '<div><span>Created</span><b>' + tkEsc(tkDate(t.created_at)) + '</b></div>' +
      '<div><span>Page</span><b>' + tkEsc(t.page_title || t.page || '—') + '</b> <code class="tk-pg">' + tkEsc(t.page || '') + '</code></div>' +
      '<div><span>Browser</span><b>' + tkEsc(t.browser || '—') + '</b></div>' +
      '<div><span>App version</span><b>' + tkEsc(t.app_version || '—') + '</b></div>' +
      (closed ? '<div><span>Closed</span><b>' + tkEsc(tkDate(t.resolved_at)) + '</b> <small>by ' + tkEsc(t.resolved_by || '—') + '</small></div>' : '') +
    '</div>';

  var res = '';
  if (closed && (t.resolution_note || t.duplicate_of)) {
    res = '<div class="tk-res"><b><i class="bi bi-check2-circle me-1"></i>' + (t.status === 'DUPLICATE' ? 'Duplicate of ' + tkEsc(t.duplicate_of) : (t.status === 'WONT DO' ? "Won't Do — reason" : 'Resolution')) + '</b>' +
      (t.resolution_note ? '<div>' + tkEsc(t.resolution_note) + '</div>' : '') + '</div>';
  }

  var tl;
  if (loading) tl = '<div class="text-muted small"><div class="erp-spinner" style="margin:0 8px 0 0;display:inline-block"></div>Loading history…</div>';
  else if (TK.comments === null) tl = '<div class="text-danger small">Hindi na-load ang history.</div>';
  else if (!TK.comments.length) tl = '<div class="text-muted small">Wala pang sagot o comment.</div>';
  else tl = TK.comments.map(tkRenderComment).join('');

  tkId('tkMBody').innerHTML = meta +
    '<div class="tk-sec">Description</div><div class="tk-desc">' + tkEsc(t.description) + '</div>' + res +
    '<div class="tk-sec">History</div><div class="tk-tl">' + tl + '</div>';

  tkRenderFooter();
  var tlEl = document.querySelector('.tk-tl'); if (tlEl && !loading) { var mb = tkId('tkMBody'); mb.scrollTop = mb.scrollHeight; }
}

function tkRenderComment(c) {
  if (c.kind === 'STATUS') {
    var lines = String(c.body || '').split('\n'), head = lines.shift(), note = lines.join('\n').trim();
    return '<div class="tk-ev"><i class="bi bi-arrow-right-circle"></i><div><b>' + tkEsc(c.author_name || c.author) + '</b> · ' + tkEsc(head) +
      (note ? '<div class="tk-ev-note">' + tkEsc(note) + '</div>' : '') + '<small>' + tkEsc(tkDate(c.created_at)) + '</small></div></div>';
  }
  var info = c.kind === 'INFO_REQUEST';
  return '<div class="tk-msg' + (c.is_dev ? ' dev' : '') + (info ? ' info' : '') + '">' +
    '<div class="tk-msg-h"><b>' + tkEsc(c.author_name || c.author) + '</b>' + (c.is_dev ? ' <span class="tk-devtag">DEV</span>' : ' <small>(' + tkEsc(c.author_role || '') + ')</small>') +
    (info ? ' <span class="tk-infotag"><i class="bi bi-question-circle"></i> Needs more info</span>' : '') +
    '<small class="ms-auto">' + tkEsc(tkDate(c.created_at)) + '</small></div>' +
    '<div class="tk-msg-b">' + tkEsc(c.body) + '</div></div>';
}

function tkRenderFooter() {
  var t = TK.cur, f = tkId('tkMFoot'), closed = tkClosed(t), mine = tkMine(t);
  var h = '';
  if (TK.isDev) {
    h += '<div class="tk-dev">' +
      '<div class="tk-dev-row">' +
        '<div><label>Status</label><select id="tkDStatus" class="form-select form-select-sm" onchange="tkDevToggle()">' +
          TK_STATUS_LIST.map(function (s) { return '<option value="' + s + '"' + (s === t.status ? ' selected' : '') + '>' + tkEsc(TK_STATUS_LABEL[s]) + '</option>'; }).join('') + '</select></div>' +
        '<div><label>Priority</label><select id="tkDPrio" class="form-select form-select-sm">' +
          ['LOW', 'NORMAL', 'URGENT'].map(function (p) { return '<option value="' + p + '"' + (p === t.priority ? ' selected' : '') + '>' + TK_PRIO_LABEL[p] + '</option>'; }).join('') + '</select></div>' +
        '<div class="align-self-end"><button class="btn btn-sm btn-primary w-100" id="tkDSave" onclick="tkSaveStatus()"><i class="bi bi-check2"></i> Save</button></div>' +
      '</div>' +
      '<div id="tkDNoteWrap" style="display:none"><label id="tkDNoteLbl">Resolution note</label><textarea id="tkDNote" class="form-control form-control-sm" rows="2" placeholder="Ano ang inayos / bakit hindi gagawin, at anong version / petsa">' + tkEsc(t.resolution_note || '') + '</textarea></div>' +
      '<div id="tkDDupWrap" style="display:none"><label>Duplicate of (ticket no.)</label><input id="tkDDup" class="form-control form-control-sm" placeholder="TKT-26-0001" value="' + tkEsc(t.duplicate_of || '') + '"></div>' +
    '</div>';
  }
  var canComment = TK.isDev || (mine && !closed);
  if (canComment) {
    h += '<div class="tk-reply"><textarea id="tkReply" class="form-control" rows="2" placeholder="' + (TK.isDev ? 'Sagot kay ' + tkEsc(t.created_by_name || t.created_by) + '…' : 'Magdagdag ng sagot o detalye…') + '"></textarea>' +
      '<div class="tk-reply-btns">' +
        (TK.isDev && !closed ? '<button class="btn btn-sm btn-outline-warning" id="tkBtnInfo" onclick="tkSendComment(\'INFO_REQUEST\')"><i class="bi bi-question-circle"></i> Ask for info</button>' : '') +
        '<button class="btn btn-sm btn-primary" id="tkBtnSend" onclick="tkSendComment(\'COMMENT\')"><i class="bi bi-send"></i> Send reply</button>' +
      '</div></div>';
  } else if (closed && mine) {
    h += '<div class="tk-closed-note"><i class="bi bi-lock me-1"></i>Sarado na ang ticket na ito. Kung may mali pa rin, gumawa ng bagong ticket at banggitin ang <b>' + tkEsc(t.ticket_no) + '</b>.' +
      ' <button class="btn btn-sm btn-outline-primary ms-2" onclick="bootstrap.Modal.getInstance(tkId(\'tkModal\')).hide();tkNew()">New ticket</button></div>';
  } else if (!mine && !TK.isDev) {
    h += '<div class="tk-closed-note"><i class="bi bi-eye me-1"></i>View only — ticket ito ni ' + tkEsc(t.created_by_name || t.created_by) + '.</div>';
  }
  f.innerHTML = h;
  if (TK.isDev) tkDevToggle();
}

function tkDevToggle() {
  var s = tkId('tkDStatus') ? tkId('tkDStatus').value : '';
  var note = tkId('tkDNoteWrap'), dup = tkId('tkDDupWrap'); if (!note) return;
  note.style.display = (s === 'DONE' || s === 'WONT DO') ? '' : 'none';
  // Ang resolution note ay isinusulat lang kasabay ng pagbabago ng status (para laging nakatala)
  if (tkId('tkDNote')) tkId('tkDNote').disabled = !!(TK.cur && s === TK.cur.status);
  if (tkId('tkDDup')) tkId('tkDDup').disabled = !!(TK.cur && s === TK.cur.status);
  tkId('tkDNoteLbl').textContent = s === 'WONT DO' ? "Reason (required)" : 'Resolution note (required)';
  dup.style.display = s === 'DUPLICATE' ? '' : 'none';
}

// ═══════════════════════════════════════════════════════════
// WRITES
// ═══════════════════════════════════════════════════════════
async function tkRefreshCurrent() {
  var id = TK.cur.id;
  var rows = await erpFetch('erp_tickets', 'select=*&id=eq.' + id);
  if (rows && rows[0]) {
    var i = TK.all.findIndex(function (x) { return x.id === id; });
    if (i !== -1) TK.all[i] = rows[0]; else TK.all.unshift(rows[0]);
    TK.cur = rows[0];
  }
  TK.comments = await erpFetchAll('erp_ticket_comments', 'select=*&ticket_id=eq.' + id + '&order=created_at.asc,id.asc') || [];
  tkApply(); tkRenderModal(false);
}

async function tkSendComment(kind) {
  if (TK.busy || !TK.cur) return;
  var ta = tkId('tkReply'), body = ta ? ta.value.trim() : '';
  if (!body) { tkToast(kind === 'INFO_REQUEST' ? 'Isulat muna ang tanong mo sa user.' : 'Isulat muna ang sagot.'); if (ta) ta.focus(); return; }
  TK.busy = true;
  ['tkBtnSend', 'tkBtnInfo'].forEach(function (i) { var b = tkId(i); if (b) b.disabled = true; });
  try {
    await erpFetch('erp_ticket_comments', '', { method: 'POST', body: {
      ticket_id: TK.cur.id, kind: kind, body: body, author: TK.user, author_name: TK.full, author_role: TK.role, is_dev: TK.isDev } });
    await tkRefreshCurrent();
    tkToast(kind === 'INFO_REQUEST' ? 'Naipadala ang tanong. Status: Needs Info.' : 'Naipadala ang sagot.');
  } catch (e) {
    console.error('[Tickets] comment', e);
    tkToast('Hindi naipadala: ' + String((e && e.message) || e).replace(/^ERP API \w+ failed:\s*/, '').slice(0, 160));
    ['tkBtnSend', 'tkBtnInfo'].forEach(function (i) { var b = tkId(i); if (b) b.disabled = false; });
  } finally { TK.busy = false; }
}

async function tkSaveStatus() {
  if (TK.busy || !TK.cur || !TK.isDev) return;
  var t = TK.cur, st = tkId('tkDStatus').value, pr = tkId('tkDPrio').value;
  var note = (tkId('tkDNote').value || '').trim(), dup = (tkId('tkDDup').value || '').trim().toUpperCase();
  var statusChanged = st !== t.status, prioChanged = pr !== t.priority;
  if (!statusChanged && !prioChanged) { tkToast('Walang binago.'); return; }
  if ((st === 'DONE' || st === 'WONT DO') && !note) { tkToast(st === 'WONT DO' ? 'Kailangan ng dahilan kapag Won\'t Do.' : 'Kailangan ng resolution note kapag Done.'); tkId('tkDNote').focus(); return; }
  if (st === 'DUPLICATE') {
    if (!/^TKT-\d{2}-\d{4}$/.test(dup)) { tkToast('Ilagay ang ticket no. (hal. TKT-26-0001).'); tkId('tkDDup').focus(); return; }
    if (dup === t.ticket_no) { tkToast('Hindi puwedeng duplicate ng sarili.'); return; }
  }
  TK.busy = true; var btn = tkId('tkDSave'); btn.disabled = true;
  try {
    // Priority muna (para malog nang hiwalay), saka status
    if (prioChanged) await erpFetch('erp_tickets', 'id=eq.' + t.id, { method: 'PATCH', body: { priority: pr, updated_by: TK.user } });
    if (statusChanged) {
      var b = { status: st, updated_by: TK.user };
      if (st === 'DONE' || st === 'WONT DO') b.resolution_note = note;
      if (st === 'DUPLICATE') b.duplicate_of = dup;
      await erpFetch('erp_tickets', 'id=eq.' + t.id, { method: 'PATCH', body: b });
    }
    await tkRefreshCurrent();
    tkToast('Na-update: ' + t.ticket_no);
  } catch (e) {
    console.error('[Tickets] status', e);
    var m = String((e && e.message) || e);
    var hit = m.match(/"message":"([^"]+)"/);
    tkToast('Hindi na-save: ' + (hit ? hit[1] : m.slice(0, 160)));
    btn.disabled = false;
  } finally { TK.busy = false; }
}

// ═══════════════════════════════════════════════════════════
// EXPORT (CSV — bubukas sa Excel)
// ═══════════════════════════════════════════════════════════
function tkExport() {
  if (!TK.view.length) { tkToast('Walang ma-e-export.'); return; }
  var cols = [
    ['Ticket', 'ticket_no'], ['Type', 'type'], ['Title', 'title'], ['Description', 'description'], ['Priority', 'priority'], ['Status', 'status'],
    ['Page', 'page'], ['Created by', 'created_by_name'], ['Username', 'created_by'], ['Role', 'created_role'], ['Created', 'created_at'],
    ['Last activity', 'last_activity_at'], ['Closed', 'resolved_at'], ['Closed by', 'resolved_by'], ['Resolution note', 'resolution_note'],
    ['Duplicate of', 'duplicate_of'], ['App version', 'app_version'], ['Browser', 'browser']
  ];
  var dateCols = { created_at: 1, last_activity_at: 1, resolved_at: 1 };
  var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
  var lines = [cols.map(function (c) { return q(c[0]); }).join(',')];
  TK.view.forEach(function (t) {
    lines.push(cols.map(function (c) { var v = t[c[1]]; if (dateCols[c[1]] && v) v = tkDate(v); if (c[1] === 'status') v = TK_STATUS_LABEL[v] || v; return q(v); }).join(','));
  });
  var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a'), d = new Date();
  a.href = URL.createObjectURL(blob);
  a.download = 'GEMCOR-tickets-' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
}
