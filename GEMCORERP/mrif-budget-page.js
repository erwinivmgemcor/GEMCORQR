// ============================================================
// GEMCOR ERP — MRIF Material Budget page
//   Approvals  → pending requests (approver: Approve / Reject), open approvals (Revoke), recent decisions
//   SOF budgets → every SOF: budget, used, open requests, %, state
//   Log        → warnings, locks, requests, approvals, requests made under an approval
//   Settings   → GP %, material %, warning %, lock %, approvers   (Management / Dev / admin)
// Rules and data are in mrif-budget.js (window.MB).
// ============================================================
var _mbp = { ov: null, cfg: null, reqs: [], log: [], tab: 'approvals', filter: 'all', q: '', amApprover: false, loading: false };

document.addEventListener('DOMContentLoaded', function () {
  document.querySelectorAll('#mbpTabs a[data-tab]').forEach(function (a) {
    a.addEventListener('click', function (e) { e.preventDefault(); mbpTab(a.getAttribute('data-tab')); history.replaceState(null, '', '#' + a.getAttribute('data-tab')); });
  });
  var h = (location.hash || '').replace('#', '');
  if (['approvals', 'budgets', 'log', 'settings'].indexOf(h) !== -1) _mbp.tab = h;
  mbpLoad();
});

function mbpTab(t) {
  _mbp.tab = t;
  document.querySelectorAll('#mbpTabs a[data-tab]').forEach(function (a) { a.classList.toggle('active', a.getAttribute('data-tab') === t); });
  var panes = { approvals: 'mbpPaneApprovals', budgets: 'mbpPaneBudgets', log: 'mbpPaneLog', settings: 'mbpPaneSettings' };
  Object.keys(panes).forEach(function (k) { document.getElementById(panes[k]).style.display = k === t ? '' : 'none'; });
}
function mbpEsc(s) { return MB.esc(s); }
function mbpDT(ts) { return ts ? new Date(ts).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'; }

async function mbpLoad() {
  if (_mbp.loading) return; _mbp.loading = true;
  try {
    var cfg = await MB.config(true); _mbp.cfg = cfg; _mbp.amApprover = MB.isApprover(cfg);
    document.getElementById('mbpTabSettings').style.display = (MB.canEditSettings() || _mbp.amApprover) ? '' : 'none';
    document.getElementById('mbpFormula').innerHTML = 'Materials budget = (SOF Amount &minus; GP Amount) &minus; ' + cfg.oh + '% of FabMat/Consu &middot; components carry no ' + cfg.oh + '% &middot; warning at ' + cfg.warn + '% &middot; lock at ' + cfg.lock + '%';
    if (!cfg.ready) {
      document.getElementById('mbpBanner').innerHTML = '<div class="alert alert-warning"><i class="bi bi-exclamation-triangle-fill me-1"></i><b>The budget lock is not active yet.</b> Run <code>mrif-budget.sql</code> in the Supabase SQL Editor, then refresh. Until then MRIF requests are not blocked.</div>';
      ['mbpKLock', 'mbpKWarn', 'mbpKAppr', 'mbpKPend'].forEach(function (id) { document.getElementById(id).textContent = '—'; });
      ['mbpPaneApprovals', 'mbpPaneBudgets', 'mbpPaneLog'].forEach(function (id) { document.getElementById(id).innerHTML = ''; });
      mbpRenderSettings(); mbpTab(_mbp.tab === 'settings' ? 'settings' : 'approvals'); return;
    }
    document.getElementById('mbpBanner').innerHTML = cfg.enabled ? '' :
      '<div class="alert alert-secondary d-flex flex-wrap align-items-center gap-2"><i class="bi bi-toggle-off fs-4"></i><div class="flex-grow-1"><b>The budget lock is OFF.</b> MRIF requests are not checked, warned or blocked. You can still enter the FabMat/Consu and GP amounts of each SOF so everything is ready.</div>' +
      (MB.canEditSettings() ? '<button class="btn btn-success btn-sm" onclick="mbpSwitch(true)"><i class="bi bi-toggle-on me-1"></i>Turn ON</button>' : '') + '</div>';
    ['mbpPaneApprovals', 'mbpPaneBudgets', 'mbpPaneLog'].forEach(function (id) { var e = document.getElementById(id); if (!e.innerHTML) e.innerHTML = '<div class="erp-empty"><div class="erp-spinner"></div><div class="mt-2">Loading…</div></div>'; });
    var res = await Promise.all([MB.overview(), MB.loadRequests(null, null), erpFetch('erp_mrif_budget_log', 'select=*&order=created_at.desc&limit=300')]);
    _mbp.ov = res[0]; _mbp.reqs = res[1] || []; _mbp.log = res[2] || [];
    mbpRenderKpis(); mbpRenderApprovals(); mbpRenderBudgets(); mbpRenderLog(); mbpRenderSettings();
    mbpTab(_mbp.tab);
  } catch (e) {
    console.error('[MRIF budget page]', e);
    document.getElementById('mbpBanner').innerHTML = '<div class="alert alert-danger">Could not load the budget data: ' + mbpEsc(e && e.message || e) + '</div>';
  } finally { _mbp.loading = false; }
}

function mbpRenderKpis() {
  var rows = _mbp.ov.rows, c = function (s) { return rows.filter(function (r) { return r.state === s; }).length; };
  var pend = _mbp.reqs.filter(function (r) { return r.status === 'PENDING'; }).length;
  document.getElementById('mbpKLock').textContent = c('LOCK');
  document.getElementById('mbpKWarn').textContent = c('WARN');
  document.getElementById('mbpKAppr').textContent = c('APPROVED');
  document.getElementById('mbpKPend').textContent = pend;
  var b = document.getElementById('mbpPendBadge'); b.style.display = pend ? '' : 'none'; b.textContent = pend;
}

// ───────────── Approvals ─────────────
function mbpReqCard(r) {
  var items = (r.items || []).slice(0, 12).map(function (i) { return mbpEsc(i.code) + ' &times; ' + mbpEsc(i.qty) + (i.unit ? ' ' + mbpEsc(i.unit) : ''); }).join(' &middot; ');
  var more = (r.items || []).length > 12 ? ' &middot; +' + ((r.items || []).length - 12) + ' more' : '';
  return '<div class="mbp-req">' +
    '<div class="d-flex justify-content-between flex-wrap gap-2"><div><b style="font-size:1.05rem">SOF ' + mbpEsc(r.sof_no) + '</b>' + (r.jo_no ? ' <span class="text-muted">&middot; JO ' + mbpEsc(r.jo_no) + '</span>' : '') +
    '</div><div class="text-muted small">' + mbpEsc(r.requested_by || '—') + (r.department ? ' &middot; ' + mbpEsc(r.department) : '') + ' &middot; ' + mbpDT(r.created_at) + '</div></div>' +
    '<div class="mt-2"><i class="bi bi-chat-left-text me-1 text-muted"></i>' + mbpEsc(r.reason || '—') + '</div>' +
    '<div class="mbp-nums"><div>Material budget<b>' + MB.peso(r.budget) + '</b></div><div>Used (incl. open requests)<b>' + MB.peso(r.used) + '</b></div><div>This request<b>' + MB.peso(r.request_value) + '</b></div><div>After this request<b>' + (r.pct == null ? '—' : Number(r.pct).toFixed(1) + '%') + '</b></div></div>' +
    (items ? '<div class="small text-muted mb-2"><i class="bi bi-box-seam me-1"></i>' + items + more + '</div>' : '') +
    (_mbp.amApprover
      ? '<div class="d-flex flex-wrap gap-2 align-items-center"><input type="text" id="mbpNote' + r.id + '" class="form-control form-control-sm" style="max-width:340px" placeholder="Note (required when rejecting)">' +
        '<button class="btn btn-success btn-sm fw-semibold" onclick="mbpDecide(' + r.id + ',\'APPROVED\')"><i class="bi bi-unlock me-1"></i>Approve &amp; open SOF</button>' +
        '<button class="btn btn-outline-danger btn-sm" onclick="mbpDecide(' + r.id + ',\'REJECTED\')">Reject</button></div>'
      : '<div class="small text-muted"><i class="bi bi-hourglass-split me-1"></i>Waiting for approval from ' + mbpEsc((_mbp.cfg.approvers || []).join(', ') || 'the Plant Manager') + '.</div>') + '</div>';
}
function mbpRenderApprovals() {
  var pend = _mbp.reqs.filter(function (r) { return r.status === 'PENDING'; }), appr = _mbp.reqs.filter(function (r) { return r.status === 'APPROVED'; });
  var done = _mbp.reqs.filter(function (r) { return r.status === 'REJECTED' || r.status === 'REVOKED'; }).slice(0, 15);
  var h = '<h6 class="mb-2"><i class="bi bi-hourglass-split me-1"></i>Waiting for approval (' + pend.length + ')</h6>' +
    (pend.length ? pend.map(mbpReqCard).join('') : '<div class="text-muted small mb-3">No requests are waiting.</div>');
  h += '<h6 class="mt-4 mb-2"><i class="bi bi-unlock-fill me-1"></i>Open by approval (' + appr.length + ')</h6>';
  if (!appr.length) h += '<div class="text-muted small mb-3">No SOF is currently open by approval.</div>';
  else h += '<div class="erp-table-wrap"><table class="erp-table"><thead><tr><th>SOF</th><th>Requested by</th><th>Reason</th><th>Approved by</th><th>When</th><th></th></tr></thead><tbody>' + appr.map(function (r) {
    return '<tr><td><b>' + mbpEsc(r.sof_no) + '</b></td><td>' + mbpEsc(r.requested_by || '—') + '</td><td>' + mbpEsc(r.reason || '') + '</td><td>' + mbpEsc(r.decided_by || '—') + '</td><td class="text-nowrap">' + mbpDT(r.decided_at) + '</td><td class="text-end">' +
      (_mbp.amApprover ? '<button class="btn btn-sm btn-outline-secondary" onclick="mbpDecide(' + r.id + ',\'REVOKED\')" title="Lock this SOF again">Re-lock</button>' : '') + '</td></tr>';
  }).join('') + '</tbody></table></div>';
  if (done.length) h += '<h6 class="mt-4 mb-2"><i class="bi bi-clock-history me-1"></i>Recently decided</h6><div class="erp-table-wrap"><table class="erp-table"><thead><tr><th>SOF</th><th>Requested by</th><th>Result</th><th>By</th><th>When</th><th>Note</th></tr></thead><tbody>' + done.map(function (r) {
    return '<tr><td><b>' + mbpEsc(r.sof_no) + '</b></td><td>' + mbpEsc(r.requested_by || '—') + '</td><td><span class="mbp-pill ' + (r.status === 'REJECTED' ? 'mbp-LOCK' : 'mbp-NOBUDGET') + '">' + mbpEsc(r.status) + '</span></td><td>' + mbpEsc(r.decided_by || '—') + '</td><td class="text-nowrap">' + mbpDT(r.decided_at) + '</td><td>' + mbpEsc(r.decision_note || '') + '</td></tr>';
  }).join('') + '</tbody></table></div>';
  document.getElementById('mbpPaneApprovals').innerHTML = h;
}
async function mbpDecide(id, status) {
  var r = _mbp.reqs.filter(function (x) { return x.id === id; })[0]; if (!r) return;
  var noteEl = document.getElementById('mbpNote' + id), note = noteEl ? noteEl.value.trim() : '';
  if (status === 'REJECTED' && note.length < 3) { erpShowToast('Please write a short note when rejecting.', 'warning'); return; }
  var msg = status === 'APPROVED' ? 'Approve and open SOF ' + r.sof_no + '?\n\nThis lets Production and the others request materials for this SOF beyond its material budget. Every request made under it is logged.'
    : status === 'REJECTED' ? 'Reject this request for SOF ' + r.sof_no + '?' : 'Lock SOF ' + r.sof_no + ' again? New requests will need a new approval.';
  if (!confirm(msg)) return;
  try { await MB.decide(id, status, note, r.sof_no, r.pct); erpShowToast(status === 'APPROVED' ? 'SOF ' + r.sof_no + ' is open.' : status === 'REJECTED' ? 'Request rejected.' : 'SOF ' + r.sof_no + ' is locked again.', 'success'); await mbpLoad(); }
  catch (e) { erpShowToast(String(e && e.message || e), 'danger'); }
}

// ───────────── SOF budgets ─────────────
var MBP_LBL = { OK: 'Normal', WARN: 'Warning', LOCK: 'Locked', APPROVED: 'Open by approval', NODETAILS: 'Needs budget details', NOBUDGET: 'No SOF amount' };
function mbpSetFilter(f) { _mbp.filter = f; mbpRenderBudgets(); }
function mbpSearch(v) { _mbp.q = String(v || '').toLowerCase(); mbpRenderBudgets(true); }
function mbpRenderBudgets(keepFocus) {
  var rows = _mbp.ov.rows, cnt = { all: rows.length };
  Object.keys(MBP_LBL).forEach(function (k) { cnt[k] = rows.filter(function (r) { return r.state === k; }).length; });
  var shown = rows.filter(function (r) {
    if (_mbp.filter !== 'all' && r.state !== _mbp.filter) return false;
    if (_mbp.q && (r.sof + ' ' + r.client + ' ' + r.project + ' ' + r.jos.join(' ')).toLowerCase().indexOf(_mbp.q) === -1) return false;
    return true;
  });
  var chips = [['all', 'All']].concat(Object.keys(MBP_LBL).map(function (k) { return [k, MBP_LBL[k]]; })).map(function (c) {
    return '<button class="mbp-chip' + (_mbp.filter === c[0] ? ' on' : '') + '" onclick="mbpSetFilter(\'' + c[0] + '\')">' + c[1] + ' (' + (cnt[c[0]] || 0) + ')</button>';
  }).join(' ');
  var h = '<div class="d-flex flex-wrap gap-2 align-items-center mb-3">' + chips + '<input id="mbpQ" class="form-control form-control-sm ms-auto" style="max-width:260px" placeholder="Search SOF, JO, client, project…" value="' + mbpEsc(_mbp.q) + '" oninput="mbpSearch(this.value)"></div>' +
    '<div class="erp-table-wrap"><table class="erp-table"><thead><tr><th>SOF</th><th>Client / Project</th><th class="text-end">SOF Amount</th><th class="text-end">GP</th><th class="text-end">FabMat/Consu</th><th class="text-end">Material budget</th><th class="text-end">Used</th><th class="text-end">Open requests</th><th style="min-width:140px">% of budget</th><th>Status</th><th></th></tr></thead><tbody>' +
    (shown.length ? shown.slice(0, 400).map(function (r) {
      var pct = r.pct, c = r.state === 'LOCK' ? '#dc2626' : r.state === 'APPROVED' ? '#7c3aed' : r.state === 'WARN' ? '#d97706' : '#16a34a';
      return '<tr><td><b>' + mbpEsc(r.sof) + '</b>' + (r.jos.length ? '<div class="small text-muted">JO ' + mbpEsc(r.jos.slice(0, 3).join(', ')) + (r.jos.length > 3 ? ' +' + (r.jos.length - 3) : '') + '</div>' : '') + '</td>' +
        '<td>' + mbpEsc(r.client || '—') + (r.project ? '<div class="small text-muted">' + mbpEsc(r.project) + '</div>' : '') + '</td>' +
        '<td class="text-end">' + (r.amount ? MB.peso(r.amount) : '—') + '</td>' +
        '<td class="text-end">' + (r.bd ? MB.peso(r.bd.gp) + (r.bd.gpDefault ? '<div class="small text-muted">default ' + _mbp.cfg.gp + '%</div>' : '') : '—') + '</td>' +
        '<td class="text-end">' + (r.det && r.det.fab != null ? (r.det.fab === 0 ? '<span class="text-muted">components</span>' : MB.peso(r.det.fab)) : '—') + '</td>' +
        '<td class="text-end">' + (r.budget ? MB.peso(r.budget) + '<div class="small text-muted">COGS ' + MB.peso(r.bd.cogs) + ' &minus; ' + MB.peso(r.bd.oh) + '</div>' : '—') + '</td><td class="text-end">' + MB.peso(r.used) + '</td><td class="text-end">' + (r.open ? MB.peso(r.open) : '—') + '</td>' +
        '<td>' + (pct == null ? '<span class="text-muted">—</span>' : '<div class="small fw-semibold">' + pct.toFixed(1) + '%</div><div class="mbp-bar"><i style="width:' + Math.min(100, pct).toFixed(1) + '%;background:' + c + '"></i></div>') + '</td>' +
        '<td><span class="mbp-pill mbp-' + r.state + '">' + MBP_LBL[r.state] + '</span>' + (r.pending ? '<div class="small text-muted mt-1">approval requested</div>' : '') + '</td>' +
        '<td>' + (r.amount && MB.canEditDetails(_mbp.cfg) ? '<button class="btn btn-sm btn-outline-primary" onclick="mbpEditSof(\'' + mbpEsc(r.sof) + '\')"><i class="bi bi-pencil-square me-1"></i>' + (r.det && r.det.fab != null ? 'Edit' : 'Set') + '</button>' : '') + '</td></tr>';
    }).join('') : '<tr><td colspan="11" class="erp-empty">No SOFs match.</td></tr>') + '</tbody></table></div>' +
    '<div class="small text-muted mt-2">Budget = (SOF Amount &minus; GP) &minus; ' + _mbp.cfg.oh + '% of FabMat/Consu. A SOF stays unlocked until its FabMat/Consu amount is entered (enter 0 if it is components only). Used = MRIF issued minus MRS returned, all JOs of the SOF (same as Project Costing). Open requests = MRIFs still PENDING / PARTIAL, valued at the item unit cost. Amounts come from the ' + mbpEsc(_mbp.ov.source || 'SOF') + ' sheet.' + (shown.length > 400 ? ' Showing the first 400.' : '') + '</div>';
  document.getElementById('mbpPaneBudgets').innerHTML = h;
  if (keepFocus) { var q = document.getElementById('mbpQ'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
}

// ───────────── Budget details of one SOF (FabMat/Consu + GP) ─────────────
function mbpEditSof(sof) {
  var r = _mbp.ov.rows.filter(function (x) { return x.sof === sof; })[0]; if (!r) return;
  var c = _mbp.cfg, old = document.getElementById('mbpEdit'); if (old) old.remove();
  var fab = r.det && r.det.fab != null ? r.det.fab : '', gp = r.det && r.det.gp != null ? r.det.gp : '';
  var d = document.createElement('div'); d.id = 'mbpEdit';
  d.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:2000;display:flex;align-items:center;justify-content:center;padding:16px';
  d.innerHTML = '<div style="background:#fff;border-radius:14px;max-width:520px;width:100%;padding:20px 22px;box-shadow:0 20px 60px rgba(0,0,0,.3)">' +
    '<div class="d-flex justify-content-between align-items-start mb-2"><div><div class="fw-bold" style="font-size:1.05rem">Material budget · SOF ' + mbpEsc(sof) + '</div><div class="small text-muted">' + mbpEsc(r.client || '') + ' · SOF Amount <b>' + MB.peso(r.amount) + '</b></div></div><button class="btn-close" onclick="document.getElementById(\'mbpEdit\').remove()"></button></div>' +
    '<label class="form-label small fw-semibold mt-2 mb-1">FabMat/Consu amount</label>' +
    '<input type="number" id="mbeFab" class="form-control" min="0" step="0.01" placeholder="e.g. 1400000 — enter 0 if components only" value="' + fab + '" oninput="mbpEditCalc()">' +
    '<div class="small text-muted mb-2">The ' + c.oh + '% labor &amp; overhead is taken from this amount only. Components = 0 (no ' + c.oh + '%).</div>' +
    '<label class="form-label small fw-semibold mb-1">GP amount</label>' +
    '<input type="number" id="mbeGp" class="form-control" min="0" step="0.01" placeholder="blank = ' + c.gp + '% of the SOF Amount (' + MB.peso(r.amount * c.gp / 100) + ')" value="' + gp + '" oninput="mbpEditCalc()">' +
    '<div id="mbeCalc" class="mt-3 small" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px"></div>' +
    '<div class="d-flex justify-content-end gap-2 mt-3"><button class="btn btn-light" onclick="document.getElementById(\'mbpEdit\').remove()">Cancel</button><button class="btn btn-primary" id="mbeSave" onclick="mbpEditSave(\'' + mbpEsc(sof) + '\')"><i class="bi bi-check2 me-1"></i>Save</button></div></div>';
  document.body.appendChild(d); d._amt = r.amount; mbpEditCalc();
}
function mbpEditRead() {
  var f = document.getElementById('mbeFab').value.trim(), g = document.getElementById('mbeGp').value.trim();
  return { fab: f === '' ? null : parseFloat(f), gp: g === '' ? null : parseFloat(g), amt: document.getElementById('mbpEdit')._amt };
}
function mbpEditCalc() {
  var v = mbpEditRead(), c = _mbp.cfg, box = document.getElementById('mbeCalc'), btn = document.getElementById('mbeSave');
  if (v.fab == null || isNaN(v.fab) || v.fab < 0) { box.innerHTML = '<span class="text-muted">Enter the FabMat/Consu amount to see the material budget.</span>'; btn.disabled = true; return; }
  var b = MB.budgetOf(v.amt, { fab: v.fab, gp: (v.gp == null || isNaN(v.gp)) ? null : v.gp }, c);
  if (!b || (v.gp != null && (v.gp < 0 || v.gp >= v.amt))) { box.innerHTML = '<span class="text-danger">These numbers give no material budget. Check the GP and FabMat/Consu amounts.</span>'; btn.disabled = true; return; }
  btn.disabled = false;
  box.innerHTML = '<div class="d-flex justify-content-between"><span>SOF Amount</span><b>' + MB.peso(v.amt) + '</b></div>' +
    '<div class="d-flex justify-content-between"><span>GP Amount' + (b.gpDefault ? ' (default ' + c.gp + '%)' : '') + '</span><b>&minus; ' + MB.peso(b.gp) + '</b></div>' +
    '<div class="d-flex justify-content-between border-top mt-1 pt-1"><span>Budget for COGS</span><b>' + MB.peso(b.cogs) + '</b></div>' +
    '<div class="d-flex justify-content-between"><span>' + c.oh + '% labor &amp; overhead of FabMat/Consu ' + MB.peso(b.fab) + '</span><b>&minus; ' + MB.peso(b.oh) + '</b></div>' +
    '<div class="d-flex justify-content-between border-top mt-1 pt-1" style="font-size:1rem"><span class="fw-semibold">Budget for materials</span><b style="color:#15803d">' + MB.peso(b.budget) + '</b></div>' +
    '<div class="text-muted mt-1">Warning at ' + MB.peso(b.budget * c.warn / 100) + ' · locked at ' + MB.peso(b.budget * c.lock / 100) + '</div>';
}
async function mbpEditSave(sof) {
  var v = mbpEditRead();
  try { await MB.saveDetails(sof, v.fab, (v.gp == null || isNaN(v.gp)) ? null : v.gp, v.amt); document.getElementById('mbpEdit').remove(); erpShowToast('Budget saved for SOF ' + sof + '.', 'success'); await mbpLoad(); }
  catch (e) { erpShowToast(String(e && e.message || e), 'danger'); }
}

// ───────────── Log ─────────────
var MBP_EV = { SWITCH: ['mbp-NOBUDGET', 'Lock on/off'], BUDGET_SET: ['mbp-APPROVED', 'Budget set'], WARNING: ['mbp-WARN', 'Warning'], LOCKED: ['mbp-LOCK', 'Locked'], REQUESTED: ['mbp-NOBUDGET', 'Approval requested'], APPROVED: ['mbp-APPROVED', 'Approved'], REJECTED: ['mbp-LOCK', 'Rejected'], REVOKED: ['mbp-NOBUDGET', 'Re-locked'], SUBMITTED_OVER_BUDGET: ['mbp-APPROVED', 'MRIF under approval'] };
function mbpRenderLog() {
  var rows = _mbp.log;
  document.getElementById('mbpPaneLog').innerHTML = '<div class="erp-table-wrap"><table class="erp-table"><thead><tr><th>When</th><th>Event</th><th>SOF</th><th>JO</th><th>MRIF</th><th>By</th><th class="text-end">%</th><th>Note</th></tr></thead><tbody>' +
    (rows.length ? rows.map(function (r) {
      var e = MBP_EV[r.event] || ['mbp-NOBUDGET', r.event];
      return '<tr><td class="text-nowrap">' + mbpDT(r.created_at) + '</td><td><span class="mbp-pill ' + e[0] + '">' + mbpEsc(e[1]) + '</span></td><td><b>' + mbpEsc(r.sof_no || '—') + '</b></td><td>' + mbpEsc(r.jo_no || '—') + '</td><td>' + mbpEsc(r.doc_no || '—') + '</td><td>' + mbpEsc(r.by_user || '—') + '</td><td class="text-end">' + (r.pct == null ? '—' : Number(r.pct).toFixed(1)) + '</td><td>' + mbpEsc(r.note || '') + '</td></tr>';
    }).join('') : '<tr><td colspan="8" class="erp-empty">Nothing logged yet.</td></tr>') + '</tbody></table></div><div class="small text-muted mt-2">Showing the latest 300 events.</div>';
}

// ───────────── Settings ─────────────
async function mbpSwitch(on) {
  if (!confirm(on ? 'Turn the budget lock ON? From now on new MRIF requests are checked: warning at the warning %, locked at the lock %, until the Plant Manager approves.' : 'Turn the budget lock OFF? MRIF requests will not be checked or blocked anymore. Nothing is deleted.')) return;
  try { await MB.setEnabled(on); erpShowToast('Budget lock turned ' + (on ? 'ON' : 'OFF') + '.', 'success'); await mbpLoad(); }
  catch (e) { erpShowToast(String(e && e.message || e), 'danger'); }
}
function mbpRenderSettings() {
  var c = _mbp.cfg, can = MB.canEditSettings();
  var exFab = 1400000, exAmt = 5650000, exGp = 1193892.31, exCogs = exAmt - exGp, exOh = exFab * c.oh / 100, ex = exCogs - exOh;
  document.getElementById('mbpPaneSettings').innerHTML =
    '<div class="erp-card" style="padding:18px 20px;max-width:760px">' +
    '<div class="d-flex flex-wrap align-items-center gap-3 mb-3 p-3" style="border-radius:12px;border:1px solid ' + (c.enabled ? '#16a34a55' : '#94a3b855') + ';background:' + (c.enabled ? '#16a34a10' : '#f1f5f9') + '"><i class="bi ' + (c.enabled ? 'bi-toggle-on text-success' : 'bi-toggle-off text-secondary') + '" style="font-size:2rem"></i>' +
    '<div class="flex-grow-1"><div class="fw-bold">Budget lock: ' + (c.enabled ? '<span class="text-success">ON</span>' : '<span class="text-secondary">OFF</span>') + '</div><div class="small text-muted">' + (c.enabled ? 'New MRIF requests are checked. Warning and lock apply.' : 'MRIF requests are not checked or blocked. Production can request freely.') + '</div></div>' +
    (can ? '<button class="btn ' + (c.enabled ? 'btn-outline-secondary' : 'btn-success') + '" onclick="mbpSwitch(' + (!c.enabled) + ')">Turn ' + (c.enabled ? 'OFF' : 'ON') + '</button>' : '') + '</div>' +
    '<div class="mbp-formula mb-3">Example: SOF <b>' + MB.peso(exAmt) + '</b> &minus; GP ' + MB.peso(exGp) + ' = COGS <b>' + MB.peso(exCogs) + '</b> &minus; ' + c.oh + '% of FabMat/Consu ' + MB.peso(exFab) + ' (' + MB.peso(exOh) + ') = <b>' + MB.peso(ex) + '</b> material budget. Warning at <b>' + MB.peso(ex * c.warn / 100) + '</b>, locked at <b>' + MB.peso(ex * c.lock / 100) + '</b>. Components-only SOFs: FabMat/Consu = 0, so the whole COGS is the material budget.</div>' +
    '<div class="row g-3">' +
    '<div class="col-6 col-md-3"><label class="form-label small fw-semibold">Default GP % (if no GP amount)</label><input type="number" id="mbsGp" class="form-control" min="0" max="95" step="0.5" value="' + c.gp + '"' + (can ? '' : ' disabled') + '></div>' +
    '<div class="col-6 col-md-3"><label class="form-label small fw-semibold">Labor &amp; overhead % (of FabMat/Consu)</label><input type="number" id="mbsMat" class="form-control" min="0" max="90" step="0.5" value="' + c.oh + '"' + (can ? '' : ' disabled') + '></div>' +
    '<div class="col-6 col-md-3"><label class="form-label small fw-semibold">Warning at %</label><input type="number" id="mbsWarn" class="form-control" min="1" max="500" value="' + c.warn + '"' + (can ? '' : ' disabled') + '></div>' +
    '<div class="col-6 col-md-3"><label class="form-label small fw-semibold">Lock at %</label><input type="number" id="mbsLock" class="form-control" min="1" max="500" value="' + c.lock + '"' + (can ? '' : ' disabled') + '></div>' +
    '<div class="col-12"><label class="form-label small fw-semibold">Approvers (login usernames, separated by commas)</label><input type="text" id="mbsAppr" class="form-control" value="' + mbpEsc((c.approvers || []).join(', ')) + '"' + (can ? '' : ' disabled') + '></div>' +
    '<div class="col-12"><div class="form-check"><input class="form-check-input" type="checkbox" id="mbsMgmt"' + (c.mgmtApprove ? ' checked' : '') + (can ? '' : ' disabled') + '><label class="form-check-label small" for="mbsMgmt">Management role can also approve</label></div></div></div>' +
    (can ? '<div class="mt-3"><button class="btn btn-primary" onclick="mbpSaveSettings()"><i class="bi bi-check2 me-1"></i>Save settings</button></div>' : '<div class="small text-muted mt-3">Only Management or Dev can change these settings.</div>') + '</div>';
}
async function mbpSaveSettings() {
  var v = function (id) { return document.getElementById(id).value.trim(); };
  var gp = parseFloat(v('mbsGp')), mat = parseFloat(v('mbsMat')), warn = parseFloat(v('mbsWarn')), lock = parseFloat(v('mbsLock')), ap = v('mbsAppr');
  if (!(gp >= 0 && gp <= 95) || !(mat >= 0 && mat <= 90) || !(warn >= 1) || !(lock >= 1)) { erpShowToast('Please check the numbers.', 'warning'); return; }
  if (warn >= lock) { erpShowToast('The warning % must be lower than the lock %.', 'warning'); return; }
  if (!ap) { erpShowToast('Add at least one approver (a login username).', 'warning'); return; }
  if (!confirm('Save the budget settings? They apply to every new MRIF request right away.')) return;
  try {
    await MB.saveSettings({ gp_pct: gp, overhead_pct: mat, warn_pct: warn, lock_pct: lock, approvers: ap, management_can_approve: document.getElementById('mbsMgmt').checked ? 'yes' : 'no' });
    erpShowToast('Settings saved.', 'success'); await mbpLoad();
  } catch (e) { erpShowToast('Could not save: ' + (e && e.message || e), 'danger'); }
}
