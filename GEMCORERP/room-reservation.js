// ============================================================
// GEMCOR ERP — Room Reservation (v1.0)
// Meeting Room / Board Room. Lahat ng department nakakakita ng calendar at nakaka-request;
// HR (at Management) ang nag-a-approve o nagre-reject. Table: erp_room_reservations (room-reservation.sql)
// ============================================================
var ROOMS = { MEETING: 'Meeting Room', BOARD: 'Board Room' };
var DEPT_LABEL = { hr: 'HR', qc: 'QC', qcas: 'QCAS', gpiivm: 'GPI-IVM' };
var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var RV = { role: '', user: '', full: '', dept: '', canDecide: false, month: null, room: '', rows: [], tab: 'cal', reqF: 'PENDING', charts: {}, rejId: null };

function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function p2(n) { return (n < 10 ? '0' : '') + n; }
function dkey(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
function tfmt(d) { return d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }); }
function toast(m) { var el = $('erpToast'); if (!el) return alert(m); $('erpToastBody').textContent = m; try { bootstrap.Toast.getOrCreateInstance(el, { delay: 3500 }).show(); } catch (e) { alert(m); } }
function hrs(r) { return (new Date(r.end_at) - new Date(r.start_at)) / 3600000; }
function live(r) { return r.status === 'APPROVED' || r.status === 'PENDING'; }
function mine(r) { return String(r.requested_by || '').toLowerCase() === RV.user.toLowerCase(); }

document.addEventListener('DOMContentLoaded', function () {
  RV.role = (localStorage.getItem('ivm_userRole') || '').toLowerCase();
  RV.user = localStorage.getItem('ivm_username') || '';
  RV.full = localStorage.getItem('ivm_userFullname') || RV.user;
  RV.dept = DEPT_LABEL[RV.role] || (RV.role.charAt(0).toUpperCase() + RV.role.slice(1));
  RV.canDecide = RV.role === 'hr' || RV.role === 'management';
  var n = new Date(); RV.month = new Date(n.getFullYear(), n.getMonth(), 1);
  $('rvReqLabel').textContent = RV.canDecide ? 'Requests (HR)' : 'My Requests';
  $('rvDow').innerHTML = DOW.map(function (d) { return '<div class="rv-dow">' + d + '</div>'; }).join('');
  document.querySelectorAll('#rvTabs a').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); rvTab(a.dataset.tab); }; });
  (async function () { try { var r = await erpHealthCheck(); var b = $('erpHealthBadge'); b.querySelector('.dot').className = 'dot ' + (r.success ? 'dot-ok' : 'dot-error'); $('erpHealthText').textContent = r.success ? 'Connected (' + r.latency + 'ms)' : 'Offline'; } catch (e) {} })();
  rvLoad();
  setInterval(function () { if (!document.hidden && !document.querySelector('.modal.show')) rvLoad(true); }, 60000);
});

async function rvLoad() {
  try {
    var from = new Date(Date.now() - 150 * 86400000).toISOString();
    RV.rows = await erpFetch('erp_room_reservations', 'select=*&start_at=gte.' + encodeURIComponent(from) + '&order=start_at.asc&limit=3000');
    $('rvSetup').style.display = 'none';
  } catch (e) {
    RV.rows = [];
    $('rvSetup').style.display = '';
    $('rvSetup').innerHTML = '<b>Setup needed:</b> run <code>room-reservation.sql</code> once in the Supabase SQL Editor. <span class="text-muted">(' + esc(e.message).slice(0, 120) + ')</span>';
  }
  rvRender();
}

function rvTab(t) {
  RV.tab = t;
  document.querySelectorAll('#rvTabs a').forEach(function (a) { a.classList.toggle('active', a.dataset.tab === t); });
  $('paneCal').style.display = t === 'cal' ? '' : 'none';
  $('paneReq').style.display = t === 'req' ? '' : 'none';
  $('paneMon').style.display = t === 'mon' ? '' : 'none';
  rvRender();
}
function rvMonth(d) { var n = new Date(); RV.month = d === 0 ? new Date(n.getFullYear(), n.getMonth(), 1) : new Date(RV.month.getFullYear(), RV.month.getMonth() + d, 1); rvRender(); }
function rvRoom(el) { RV.room = el.dataset.room; document.querySelectorAll('.rv-chipbtn[data-room]').forEach(function (c) { c.classList.toggle('on', c === el); }); rvRender(); }

function rvRender() {
  rvKpis(); rvPendBadge();
  if (RV.tab === 'cal') rvCalendar(); else if (RV.tab === 'req') rvRequests(); else rvCharts();
}

function inMonth(r) { var d = new Date(r.start_at); return d.getFullYear() === RV.month.getFullYear() && d.getMonth() === RV.month.getMonth(); }
function roomOk(r) { return !RV.room || r.room === RV.room; }
function workdays(y, m) { var c = 0, n = new Date(y, m + 1, 0).getDate(); for (var i = 1; i <= n; i++) { var w = new Date(y, m, i).getDay(); if (w !== 0 && w !== 6) c++; } return c; }

function rvKpis() {
  var pend = RV.rows.filter(function (r) { return r.status === 'PENDING'; }).length;
  var appr = RV.rows.filter(function (r) { return r.status === 'APPROVED' && inMonth(r) && roomOk(r); });
  var h = appr.reduce(function (s, r) { return s + hrs(r); }, 0);
  var cap = workdays(RV.month.getFullYear(), RV.month.getMonth()) * 8 * (RV.room ? 1 : 2);
  var now = new Date();
  $('kPend').textContent = pend;
  $('kAppr').textContent = appr.length;
  $('kApprSub').textContent = h.toFixed(1) + ' hours booked';
  $('kUtil').textContent = cap ? Math.min(100, Math.round(h / cap * 100)) + '%' : '—';
  $('kMine').textContent = RV.rows.filter(function (r) { return mine(r) && live(r) && new Date(r.end_at) >= now; }).length;
}
function rvPendBadge() {
  var n = RV.canDecide ? RV.rows.filter(function (r) { return r.status === 'PENDING'; }).length : 0;
  var b = $('rvPendBadge'); b.textContent = n; b.style.display = n ? '' : 'none';
}

function rvCalendar() {
  var y = RV.month.getFullYear(), m = RV.month.getMonth();
  $('rvMonthLabel').textContent = RV.month.toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
  var map = {};
  RV.rows.filter(function (r) { return live(r) && roomOk(r); }).forEach(function (r) { var k = dkey(new Date(r.start_at)); (map[k] = map[k] || []).push(r); });
  var first = new Date(y, m, 1), start = new Date(y, m, 1 - first.getDay()), today = dkey(new Date()), html = '';
  for (var i = 0; i < 42; i++) {
    var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), k = dkey(d), list = map[k] || [];
    if (i >= 35 && d.getMonth() !== m) break;
    var cls = 'rv-day' + (d.getMonth() !== m ? ' out' : '') + (k === today ? ' today' : '') + (k < today ? ' past' : '');
    html += '<div class="' + cls + '" onclick="rvDay(\'' + k + '\')"><div class="n"><span>' + d.getDate() + '</span>' + (list.length ? '<span class="badge bg-light text-dark border">' + list.length + '</span>' : '') + '</div>';
    list.slice(0, 3).forEach(function (r) {
      html += '<span class="rv-chip rv-' + r.room + ' rv-' + r.status + '" title="' + esc(ROOMS[r.room] + ' · ' + tfmt(new Date(r.start_at)) + '–' + tfmt(new Date(r.end_at)) + ' · ' + r.department + ' · ' + r.title + (r.status === 'PENDING' ? ' (pending)' : '')) + '">' + tfmt(new Date(r.start_at)) + ' ' + esc(r.department) + '</span>';
    });
    if (list.length > 3) html += '<div class="rv-more">+' + (list.length - 3) + ' more</div>';
    html += '</div>';
  }
  $('rvGrid').innerHTML = html;
}

function rvDay(k) {
  var list = RV.rows.filter(function (r) { return live(r) && dkey(new Date(r.start_at)) === k; });
  var d = new Date(k + 'T00:00:00'), past = k < dkey(new Date());
  $('rvDayTitle').textContent = d.toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  $('rvDayBody').innerHTML = list.length ? list.map(function (r) {
    return '<div class="rv-slot ' + r.room + ' ' + r.status + '"><div style="min-width:112px"><b>' + tfmt(new Date(r.start_at)) + ' – ' + tfmt(new Date(r.end_at)) + '</b><div class="text-muted" style="font-size:.72rem">' + ROOMS[r.room] + '</div></div><div class="flex-grow-1"><div class="fw-semibold">' + esc(r.title) + '</div><div class="text-muted" style="font-size:.75rem">' + esc(r.department) + ' · ' + esc(r.requested_name || r.requested_by) + '</div></div><span class="rv-pill rv-s-' + r.status + '">' + (r.status === 'PENDING' ? 'Pending' : 'Reserved') + '</span></div>';
  }).join('') : '<div class="text-center text-muted py-4"><i class="bi bi-calendar-check fs-2 d-block mb-1"></i>No reservations yet. Both rooms are free.</div>';
  var b = $('rvDayBtn'); b.disabled = past; b.textContent = past ? 'Past date' : 'Reserve this day'; b.onclick = function () { bootstrap.Modal.getInstance($('rvDayModal')).hide(); rvOpenForm(k); };
  bootstrap.Modal.getOrCreateInstance($('rvDayModal')).show();
}

// ---------- Reserve form ----------
function rvOpenForm(dateStr) {
  var t = dkey(new Date());
  $('fDate').min = t; $('fDate').value = dateStr && dateStr >= t ? dateStr : t;
  $('fRoom').value = RV.room || 'MEETING'; $('fDept').value = RV.dept;
  $('fTitle').value = ''; $('fAtt').value = ''; $('fNote').value = ''; $('fFrom').value = '09:00'; $('fTo').value = '10:00';
  rvCheck(); bootstrap.Modal.getOrCreateInstance($('rvModal')).show();
}
function rvRange() {
  var d = $('fDate').value, a = $('fFrom').value, b = $('fTo').value;
  if (!d || !a || !b) return null;
  return { s: new Date(d + 'T' + a), e: new Date(d + 'T' + b), d: d };
}
// Returns { err, warn } for the chosen slot
function rvCheck() {
  var r = rvRange(), room = $('fRoom').value, info = '', err = '', warn = '';
  if (r) {
    var day = RV.rows.filter(function (x) { return live(x) && x.room === room && dkey(new Date(x.start_at)) === r.d; });
    info = day.length ? '<div class="small"><span class="text-muted">Already on this day:</span> ' + day.map(function (x) { return '<span class="rv-pill rv-s-' + x.status + ' me-1">' + tfmt(new Date(x.start_at)) + '–' + tfmt(new Date(x.end_at)) + (x.status === 'PENDING' ? ' (pending)' : '') + '</span>'; }).join('') + '</div>' : '<div class="small text-success"><i class="bi bi-check-circle"></i> ' + ROOMS[room] + ' is free all day.</div>';
    if (r.e <= r.s) err = 'End time must be after the start time.';
    else if ($('fFrom').value < '06:00' || $('fTo').value > '20:00') err = 'Rooms can be reserved from 6:00 AM to 8:00 PM only.';
    else if (r.s < new Date()) err = 'That time has already passed.';
    else {
      var hit = day.filter(function (x) { return new Date(x.start_at) < r.e && new Date(x.end_at) > r.s; });
      var ap = hit.filter(function (x) { return x.status === 'APPROVED'; });
      if (ap.length) err = 'Already reserved by ' + ap[0].department + ' (' + tfmt(new Date(ap[0].start_at)) + '–' + tfmt(new Date(ap[0].end_at)) + '). Please pick another time.';
      else if (hit.length) warn = 'Another request for this time is still pending. HR will decide which one is approved.';
    }
  }
  $('fDayInfo').innerHTML = info;
  $('fMsg').innerHTML = err ? '<div class="alert alert-danger py-2 small m-0">' + esc(err) + '</div>' : (warn ? '<div class="alert alert-warning py-2 small m-0">' + esc(warn) + '</div>' : '');
  $('fSubmit').disabled = !!err || !r;
  return err;
}
async function rvSubmit() {
  var title = $('fTitle').value.trim();
  if (rvCheck()) return;
  if (!title) { $('fMsg').innerHTML = '<div class="alert alert-danger py-2 small m-0">Please enter a meeting title.</div>'; return; }
  var r = rvRange(), btn = $('fSubmit'); btn.disabled = true;
  try {
    await erpFetch('erp_room_reservations', '', { method: 'POST', body: {
      room: $('fRoom').value, title: title, purpose: $('fNote').value.trim() || null, attendees: parseInt($('fAtt').value, 10) || null,
      department: RV.dept, requested_by: RV.user, requested_name: RV.full, start_at: r.s.toISOString(), end_at: r.e.toISOString(), status: 'PENDING' } });
    bootstrap.Modal.getInstance($('rvModal')).hide();
    toast('Request sent to HR. You can follow it in My Requests.');
    await rvLoad();
  } catch (e) {
    $('fMsg').innerHTML = '<div class="alert alert-danger py-2 small m-0">' + (/ROOM_TAKEN/.test(e.message) ? 'Someone just reserved that time. Please pick another.' : 'Could not save: ' + esc(e.message).slice(0, 140)) + '</div>';
    await rvLoad(); btn.disabled = false;
  }
}

// ---------- Requests (HR inbox / my requests) ----------
function rvRequests() {
  var ST = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ALL'];
  var base = RV.rows.filter(function (r) { return RV.canDecide || mine(r); });
  $('rvReqFilters').innerHTML = ST.map(function (s) {
    var n = s === 'ALL' ? base.length : base.filter(function (r) { return r.status === s; }).length;
    return '<span class="rv-chipbtn' + (RV.reqF === s ? ' on' : '') + '" onclick="RV.reqF=\'' + s + '\';rvRequests()">' + (s === 'ALL' ? 'All' : s.charAt(0) + s.slice(1).toLowerCase()) + ' (' + n + ')</span>';
  }).join('');
  var list = base.filter(function (r) { return RV.reqF === 'ALL' || r.status === RV.reqF; });
  list.sort(function (a, b) { return RV.reqF === 'PENDING' ? new Date(a.start_at) - new Date(b.start_at) : new Date(b.start_at) - new Date(a.start_at); });
  var now = new Date();
  $('rvReqList').innerHTML = list.length ? list.map(function (r) {
    var s = new Date(r.start_at), e = new Date(r.end_at), acts = '';
    var future = e >= now;
    if (RV.canDecide && r.status === 'PENDING') acts += '<button class="btn btn-success btn-sm me-1" onclick="rvApprove(\'' + r.id + '\')"><i class="bi bi-check-lg"></i> Approve</button><button class="btn btn-outline-danger btn-sm me-1" onclick="rvReject(\'' + r.id + '\')"><i class="bi bi-x-lg"></i> Reject</button>';
    if ((mine(r) || RV.canDecide) && live(r) && future) acts += '<button class="btn btn-outline-secondary btn-sm" onclick="rvCancel(\'' + r.id + '\')">Cancel</button>';
    return '<div class="rv-slot ' + r.room + ' ' + r.status + ' flex-wrap"><div style="min-width:150px"><b>' + s.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' }) + '</b><div>' + tfmt(s) + ' – ' + tfmt(e) + '</div><div class="text-muted" style="font-size:.72rem">' + ROOMS[r.room] + '</div></div>' +
      '<div class="flex-grow-1"><div class="fw-semibold">' + esc(r.title) + '</div><div class="text-muted" style="font-size:.75rem">' + esc(r.department) + ' · ' + esc(r.requested_name || r.requested_by) + (r.attendees ? ' · ' + r.attendees + ' pax' : '') + '</div>' +
      (r.purpose ? '<div style="font-size:.75rem">' + esc(r.purpose) + '</div>' : '') + (r.decision_note ? '<div class="text-danger" style="font-size:.75rem">HR: ' + esc(r.decision_note) + '</div>' : '') + '</div>' +
      '<span class="rv-pill rv-s-' + r.status + '">' + r.status.charAt(0) + r.status.slice(1).toLowerCase() + '</span><div>' + acts + '</div></div>';
  }).join('') : '<div class="text-center text-muted py-4">Nothing here.</div>';
}
async function rvPatch(id, body) {
  try { await erpFetch('erp_room_reservations', 'id=eq.' + id, { method: 'PATCH', body: body }); await rvLoad(); return true; }
  catch (e) { toast(/exclusion|overlap|conflict|23P01/i.test(e.message) ? 'Cannot approve: an approved booking already covers that time.' : 'Failed: ' + e.message.slice(0, 120)); await rvLoad(); return false; }
}
function rvStamp(extra) { var o = { decided_by: RV.user, decided_at: new Date().toISOString() }; for (var k in extra) o[k] = extra[k]; return o; }
async function rvApprove(id) {
  var r = RV.rows.find(function (x) { return x.id === id; }); if (!r) return;
  var clash = RV.rows.find(function (x) { return x.id !== id && x.status === 'APPROVED' && x.room === r.room && new Date(x.start_at) < new Date(r.end_at) && new Date(x.end_at) > new Date(r.start_at); });
  if (clash) return toast('Cannot approve: ' + clash.department + ' already has that time.');
  if (await rvPatch(id, rvStamp({ status: 'APPROVED', decision_note: null }))) toast('Approved. It now shows on everyone\'s calendar.');
}
function rvReject(id) { RV.rejId = id; $('rejNote').value = ''; $('rejBtn').onclick = async function () { var n = $('rejNote').value.trim(); if (!n) return toast('Please give a reason.'); bootstrap.Modal.getInstance($('rvRejModal')).hide(); if (await rvPatch(RV.rejId, rvStamp({ status: 'REJECTED', decision_note: n }))) toast('Request rejected.'); }; bootstrap.Modal.getOrCreateInstance($('rvRejModal')).show(); }
async function rvCancel(id) { if (confirm('Cancel this reservation? The time will be free again.') && await rvPatch(id, { status: 'CANCELLED', decided_by: RV.user, decided_at: new Date().toISOString() })) toast('Reservation cancelled.'); }

// ---------- Monitoring ----------
function rvCharts() {
  if (typeof Chart === 'undefined') return;
  var month = RV.rows.filter(function (r) { return inMonth(r) && roomOk(r); });
  var appr = month.filter(function (r) { return r.status === 'APPROVED'; });
  $('monSub1').textContent = RV.month.toLocaleDateString('en-PH', { month: 'long', year: 'numeric' }) + ' · approved bookings';
  var depts = {}; appr.forEach(function (r) { var d = depts[r.department] = depts[r.department] || { MEETING: 0, BOARD: 0 }; d[r.room] += hrs(r); });
  var dn = Object.keys(depts).sort(function (a, b) { return (depts[b].MEETING + depts[b].BOARD) - (depts[a].MEETING + depts[a].BOARD); });
  mk('chDept', 'bar', dn, [{ label: 'Meeting Room', data: dn.map(function (d) { return +depts[d].MEETING.toFixed(1); }), backgroundColor: '#2563eb' }, { label: 'Board Room', data: dn.map(function (d) { return +depts[d].BOARD.toFixed(1); }), backgroundColor: '#7c3aed' }], { scales: { x: { stacked: true }, y: { stacked: true, title: { display: true, text: 'hours' } } } });
  var dw = { MEETING: [0, 0, 0, 0, 0, 0, 0], BOARD: [0, 0, 0, 0, 0, 0, 0] }; appr.forEach(function (r) { dw[r.room][new Date(r.start_at).getDay()] += hrs(r); });
  mk('chDow', 'bar', DOW, [{ label: 'Meeting Room', data: dw.MEETING.map(function (v) { return +v.toFixed(1); }), backgroundColor: '#2563eb' }, { label: 'Board Room', data: dw.BOARD.map(function (v) { return +v.toFixed(1); }), backgroundColor: '#7c3aed' }], { scales: { y: { title: { display: true, text: 'hours' } } } });
  var sts = ['APPROVED', 'PENDING', 'REJECTED', 'CANCELLED'], cols = ['#16a34a', '#f59e0b', '#dc2626', '#94a3b8'];
  mk('chStatus', 'doughnut', ['Approved', 'Pending', 'Rejected', 'Cancelled'], [{ data: sts.map(function (s) { return month.filter(function (r) { return r.status === s; }).length; }), backgroundColor: cols }], {});
  var hrsArr = [], lab = []; for (var h = 6; h < 20; h++) { lab.push((h % 12 || 12) + (h < 12 ? 'AM' : 'PM')); hrsArr.push(appr.filter(function (r) { var s = new Date(r.start_at), e = new Date(r.end_at), a = s.getHours() + s.getMinutes() / 60, b = e.getHours() + e.getMinutes() / 60; return a < h + 1 && b > h; }).length); }
  mk('chHour', 'bar', lab, [{ label: 'Bookings', data: hrsArr, backgroundColor: '#1e3a5f' }], { plugins: { legend: { display: false } }, scales: { y: { ticks: { precision: 0 } } } });
}
function mk(id, type, labels, datasets, opt) {
  if (RV.charts[id]) RV.charts[id].destroy();
  var o = { responsive: true, maintainAspectRatio: false }; for (var k in opt) o[k] = opt[k];
  RV.charts[id] = new Chart($(id), { type: type, data: { labels: labels, datasets: datasets }, options: o });
}
