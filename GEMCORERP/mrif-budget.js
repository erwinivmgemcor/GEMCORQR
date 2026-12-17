// ============================================================
// GEMCOR ERP — MRIF Material Budget Lock  (shared module, window.MB)
//
//   Budget for COGS      = SOF Amount - GP Amount            (GP Amount is entered per SOF; blank = default GP % of the SOF Amount)
//   Labor & overhead     = 26% of the FabMat/Consu amount     (entered per SOF; components carry NO 26%)
//   Budget for MATERIALS = Budget for COGS - Labor & overhead
//   Example (Lomarkeen SOF 13564): 5,650,000 - 1,193,892.31 = 4,456,107.69 COGS; 26% of 1,400,000 = 364,000; materials budget = 4,092,107.69
//   A SOF whose FabMat/Consu amount is not entered yet is NOT locked (status "Needs budget details").
//
//   What counts as "used":   Project Cost of the SOF (MRIF issued - MRS returned, all JOs, from v_project_costing)
//                          + open balance of MRIFs still PENDING / PARTIAL (requested - issued) x unit cost
//                          + the value of the request being made now (qty x unit cost)
//
//   below 90%      normal
//   90% and up     warning (Production and the Plant Manager are notified); the request can still go through
//   100% and up    LOCKED. The requester can ask for approval; the Plant Manager (approvers list) approves.
//                  After approval the SOF is open again, every request made under it is logged.
//
//   Used by: new-mrif.js, new-mrif-manual.js (gate before saving) and mrif-budget.html (approvals / overview / log / settings).
//   Tables:  erp_mrif_budget_settings, erp_mrif_budget_requests, erp_mrif_budget_log  (mrif-budget.sql)
//   Fails open: if the tables do not exist yet, or the check cannot run, the MRIF is NOT blocked (a warning is shown / logged to console).
// ============================================================
(function () {
  'use strict';

  var DEF = { gp: 20, oh: 26, warn: 90, lock: 100, approvers: ['YHET'], mgmtApprove: false };
  var _cfg = null, _cfgAt = 0, _last = null;

  // ───────────── helpers ─────────────
  function esc(s) { return typeof erpEsc === 'function' ? erpEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function peso(n) { return typeof erpPeso === 'function' ? erpPeso(n) : '₱' + Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 }); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function key(v) { return String(v == null ? '' : v).trim(); }
  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function me() {
    var o = { role: '', user: '', name: '' };
    try { o.role = localStorage.getItem('ivm_userRole') || ''; o.user = localStorage.getItem('ivm_username') || ''; o.name = localStorage.getItem('ivm_userFullname') || o.user; } catch (e) {}
    return o;
  }
  function who() { var m = me(); return m.name || m.user || 'UNKNOWN'; }
  function inList(vals) { return vals.map(function (v) { return '"' + String(v).replace(/"/g, '') + '"'; }).join(','); }
  function chunks(arr, n) { var out = []; for (var i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; }
  function toast(msg, type) { if (typeof erpShowToast === 'function') erpShowToast(msg, type || 'info'); }

  // ───────────── settings ─────────────
  async function config(force) {
    if (!force && _cfg && Date.now() - _cfgAt < 60000) return _cfg;
    var c = { gp: DEF.gp, oh: DEF.oh, warn: DEF.warn, lock: DEF.lock, approvers: DEF.approvers.slice(), mgmtApprove: DEF.mgmtApprove, ready: true, enabled: false };
    try {
      var rows = await erpFetch('erp_mrif_budget_settings', 'select=key,value&limit=50') || [], m = {};
      rows.forEach(function (r) { m[r.key] = r.value; });
      var f = function (k, d, lo, hi) { var n = parseFloat(m[k]); return isFinite(n) && n >= lo && n <= hi ? n : d; };
      c.gp = f('gp_pct', DEF.gp, 0, 95); c.oh = f('overhead_pct', DEF.oh, 0, 90);
      c.warn = f('warn_pct', DEF.warn, 1, 500); c.lock = f('lock_pct', DEF.lock, 1, 500);
      if (c.warn >= c.lock) c.warn = Math.max(1, c.lock - 10);
      if (m.approvers != null) c.approvers = String(m.approvers).split(/[,;\n]+/).map(function (x) { return x.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
      c.mgmtApprove = /^(yes|true|1|oo)$/i.test(String(m.management_can_approve || ''));
      c.enabled = /^(yes|true|1|on)$/i.test(String(m.enabled || ''));   // master switch: OFF until Management turns it on
    } catch (e) {
      c.ready = false; c.error = String(e && e.message || e);
      console.warn('[MRIF budget] settings table not available — run mrif-budget.sql. The budget lock is OFF until then.', c.error);
    }
    _cfg = c; _cfgAt = Date.now();
    return c;
  }
  function isApprover(cfg) {
    var m = me(), list = (cfg.approvers || []).map(norm);
    if (list.indexOf(norm(m.user)) !== -1 || (m.name && list.indexOf(norm(m.name)) !== -1)) return true;
    return !!(cfg.mgmtApprove && m.role === 'management');
  }
  function canEditSettings() { var r = me().role; return r === 'management' || r === 'dev' || localStorage.getItem('ivm_isAdmin') === 'true'; }

  // ───────────── the formula ─────────────
  // det = { fab: number|null, gp: number|null }  → null when the FabMat/Consu amount is not entered yet
  function budgetOf(amount, det, cfg) {
    if (!(amount > 0) || !det || det.fab == null) return null;
    var gp = det.gp != null ? det.gp : amount * cfg.gp / 100, cogs = amount - gp, oh = det.fab * cfg.oh / 100, bud = cogs - oh;
    if (!(bud > 0)) return null;
    return { gp: gp, gpDefault: det.gp == null, cogs: cogs, fab: det.fab, oh: oh, budget: bud };
  }
  async function loadDetails(list) {
    var map = {}, add = function (rows) { (rows || []).forEach(function (r) { var k = key(r.sof_no); if (k) map[k] = { fab: r.fabmat_amount == null ? null : num(r.fabmat_amount), gp: r.gp_amount == null ? null : num(r.gp_amount), by: r.updated_by, at: r.updated_at }; }); };
    try {
      if (list) { for (var i = 0, parts = chunks(list, 80); i < parts.length; i++) add(await erpFetchAll('erp_mrif_budget_sof', 'select=sof_no,fabmat_amount,gp_amount,updated_by,updated_at&sof_no=in.(' + encodeURIComponent(inList(parts[i])) + ')&order=sof_no.asc')); }
      else add(await erpFetchAll('erp_mrif_budget_sof', 'select=sof_no,fabmat_amount,gp_amount,updated_by,updated_at&order=sof_no.asc'));
    } catch (e) { console.warn('[MRIF budget] erp_mrif_budget_sof not available — run the updated mrif-budget.sql', e && e.message); }
    return map;
  }
  function canEditDetails(cfg) { return canEditSettings() || isApprover(cfg); }
  async function saveDetails(sof, fab, gp, amount) {
    var cfg = await config(true);
    if (!canEditDetails(cfg)) throw new Error('Only Management, Dev or the approver can change the budget details.');
    if (!(fab >= 0)) throw new Error('Enter the FabMat/Consu amount (0 if the SOF is components only).');
    if (gp != null && !(gp >= 0 && (!(amount > 0) || gp < amount))) throw new Error('The GP amount must be between 0 and the SOF amount.');
    if (amount > 0) { var b = budgetOf(amount, { fab: fab, gp: gp }, cfg); if (!b) throw new Error('With these numbers the material budget would be zero or negative.'); }
    var old = (await loadDetails([key(sof)]))[key(sof)];
    await erpFetch('erp_mrif_budget_sof', 'on_conflict=sof_no', { method: 'POST', headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
      body: { sof_no: key(sof), fabmat_amount: fab, gp_amount: gp, updated_by: who(), updated_at: new Date().toISOString() } });
    await log('BUDGET_SET', { sof: key(sof), note: 'FabMat/Consu ' + peso(fab) + (gp != null ? ', GP ' + peso(gp) : ', default GP') + (old && old.fab != null ? ' (was FabMat ' + peso(old.fab) + (old.gp != null ? ', GP ' + peso(old.gp) : '') + ')' : '') });
  }

  // ───────────── data ─────────────
  async function loadAmounts(list) {
    var src = 'summary', col = 'total_amount', table = 'erp_sof_summary';
    try { var probe = await erpFetch('erp_sof_summary', 'select=sof_no&limit=1'); if (!probe || !probe.length) { src = 'cache'; } } catch (e) { src = 'cache'; }
    if (src === 'cache') { table = 'erp_sof_cache'; col = 'sof_amount'; }
    var map = {}, add = function (rows) {
      (rows || []).forEach(function (r) { var k = key(r.sof_no); if (!k) return; var n = Number(r[col]); if (!isFinite(n) || n <= 0) return; if (!map.hasOwnProperty(k) || n > map[k]) map[k] = n; });
    };
    if (list) { for (var i = 0, parts = chunks(list, 80); i < parts.length; i++) add(await erpFetchAll(table, 'select=sof_no,' + col + '&sof_no=in.(' + encodeURIComponent(inList(parts[i])) + ')&order=sof_no.asc')); }
    else add(await erpFetchAll(table, 'select=sof_no,' + col + '&order=sof_no.asc'));
    return { map: map, source: src === 'summary' ? 'SOF Summary' : 'SOF Monitoring' };
  }
  async function loadUsed(list) {
    var map = {}, add = function (rows) { (rows || []).forEach(function (r) { var k = key(r.sof_no); if (!k) return; map[k] = (map[k] || 0) + num(r.net_cost); }); };
    if (list) { for (var i = 0, parts = chunks(list, 80); i < parts.length; i++) add(await erpFetchAll('v_project_costing', 'select=sof_no,net_cost,project_key&sof_no=in.(' + encodeURIComponent(inList(parts[i])) + ')&order=project_key.asc')); }
    else add(await erpFetchAll('v_project_costing', 'select=sof_no,net_cost,project_key&order=project_key.asc'));
    return map;
  }
  async function loadCosts(codes) {
    var map = {}, uniq = {}; codes.forEach(function (c) { if (c) uniq[c] = 1; });
    var list = Object.keys(uniq);
    for (var i = 0, parts = chunks(list, 60); i < parts.length; i++) {
      var rows = await erpFetchAll('erp_items', 'select=item_code,unit_cost&item_code=in.(' + encodeURIComponent(inList(parts[i])) + ')&order=item_code.asc');
      (rows || []).forEach(function (r) { map[r.item_code] = num(r.unit_cost); });
    }
    return map;
  }
  // open balance (requested - issued) of MRIFs that are still PENDING / PARTIAL
  async function loadOpen(list) {
    var q = 'select=id,doc_no,sof_no&doc_type=eq.MRIF&status=in.(PENDING,PARTIAL)&sof_no=not.is.null&order=id.asc', docs = [];
    if (list) { for (var i = 0, parts = chunks(list, 80); i < parts.length; i++) docs = docs.concat(await erpFetchAll('documents', q + '&sof_no=in.(' + encodeURIComponent(inList(parts[i])) + ')') || []); }
    else docs = await erpFetchAll('documents', q) || [];
    var bySof = {}, byId = {}; docs.forEach(function (d) { byId[d.id] = key(d.sof_no); });
    var ids = Object.keys(byId), lines = [];
    for (var j = 0, ps = chunks(ids, 80); j < ps.length; j++) {
      lines = lines.concat(await erpFetchAll('doc_items', 'select=document_id,item_code,requested_qty,issued_qty,line_no&document_id=in.(' + ps[j].join(',') + ')&order=document_id.asc,line_no.asc') || []);
    }
    var costs = await loadCosts(lines.map(function (l) { return l.item_code; }));
    lines.forEach(function (l) {
      var bal = Math.max(0, num(l.requested_qty) - num(l.issued_qty)), sof = byId[l.document_id];
      if (!sof || bal <= 0) return;
      bySof[sof] = (bySof[sof] || 0) + bal * (costs[l.item_code] || 0);
    });
    return bySof;
  }
  async function loadRequests(list, status) {
    var q = 'select=*&order=created_at.desc&limit=500';
    if (status) q += '&status=in.(' + status + ')';
    if (list) q += '&sof_no=in.(' + encodeURIComponent(inList(list)) + ')';
    return await erpFetch('erp_mrif_budget_requests', q) || [];
  }

  // ───────────── the check ─────────────
  function stateOf(pct, cfg, approved) {
    if (pct >= cfg.lock) return approved ? 'APPROVED' : 'LOCK';
    if (pct >= cfg.warn) return 'WARN';
    return 'OK';
  }
  // items: [{code, qty}]  → { state, sof, budget, amount, used, open, req, projected, pct, pctNow, approval, pending, noCost[] }
  async function check(sofNo, items) {
    var cfg = await config(), sof = key(sofNo), out = { sof: sof, cfg: cfg, items: items || [] };
    if (!cfg.ready || !cfg.enabled) { out.state = 'OFF'; return out; }   // lock switched off: nothing is checked, warned or blocked
    if (!sof) { out.state = 'NOSOF'; return out; }
    var res = await Promise.all([loadAmounts([sof]), loadUsed([sof]), loadOpen([sof]), loadRequests([sof], 'PENDING,APPROVED'), loadDetails([sof])]);
    var amount = res[0].map[sof] || 0;
    out.amount = amount; out.source = res[0].source;
    out.used = res[1][sof] || 0; out.open = res[2][sof] || 0;
    var reqs = res[3];
    out.approval = reqs.filter(function (r) { return r.status === 'APPROVED'; })[0] || null;
    out.pending = reqs.filter(function (r) { return r.status === 'PENDING'; })[0] || null;
    var costs = items && items.length ? await loadCosts(items.map(function (i) { return i.code; })) : {};
    out.req = 0; out.noCost = [];
    (items || []).forEach(function (i) { var c = costs[i.code] || 0; if (!(c > 0)) out.noCost.push(i.code); out.req += num(i.qty) * c; });
    if (!(amount > 0)) { out.state = 'NOBUDGET'; return out; }
    var bd = budgetOf(amount, res[4][sof], cfg);
    if (!bd) { out.state = 'NODETAILS'; out.details = res[4][sof] || null; return out; }
    out.bd = bd; out.budget = bd.budget;
    out.projected = out.used + out.open + out.req;
    out.pct = out.projected / out.budget * 100;
    out.pctNow = (out.used + out.open) / out.budget * 100;
    out.state = stateOf(out.pct, cfg, !!out.approval);
    return out;
  }

  // ───────────── log + requests ─────────────
  async function log(event, o) {
    o = o || {}; var m = me();
    try {
      await erpFetch('erp_mrif_budget_log', '', { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: { event: event, sof_no: o.sof || null, jo_no: o.jo || null, doc_no: o.doc || null,
        by_user: who(), by_role: m.role, pct: o.pct == null ? null : Math.round(o.pct * 10) / 10, budget: o.budget == null ? null : Math.round(o.budget * 100) / 100, used: o.used == null ? null : Math.round(o.used * 100) / 100, note: o.note || null } });
    } catch (e) { console.warn('[MRIF budget] log failed', e && e.message); }
  }
  async function createRequest(r, reason, jo, dept, items, approveNow) {
    var m = me(), body = { sof_no: r.sof, jo_no: key(jo) || null, requested_by: who(), requested_role: m.role, department: dept || null, reason: reason,
      budget: Math.round(r.budget * 100) / 100, used: Math.round((r.used + r.open) * 100) / 100, request_value: Math.round(r.req * 100) / 100, pct: Math.round(r.pct * 10) / 10,
      items: (items || []).map(function (i) { return { code: i.code, description: i.description || '', qty: i.qty, unit: i.unit || '' }; }), status: approveNow ? 'APPROVED' : 'PENDING' };
    if (approveNow) { body.decided_by = who(); body.decided_at = new Date().toISOString(); body.decision_note = 'Approved by the approver while creating the request'; }
    var rows = await erpFetch('erp_mrif_budget_requests', '', { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: body });
    await log(approveNow ? 'APPROVED' : 'REQUESTED', { sof: r.sof, jo: jo, pct: r.pct, budget: r.budget, used: r.used + r.open, note: reason });
    return rows && rows[0];
  }
  async function decide(id, status, note, sof, pct) {
    if (status !== 'APPROVED' && status !== 'REJECTED' && status !== 'REVOKED') throw new Error('Invalid decision');
    var cfg = await config(true);
    if (!isApprover(cfg)) throw new Error('Only the approver can do this.');
    await erpFetch('erp_mrif_budget_requests', 'id=eq.' + Number(id), { method: 'PATCH', headers: { 'Prefer': 'return=representation' },
      body: { status: status, decided_by: who(), decided_at: new Date().toISOString(), decision_note: note || null } });
    await log(status, { sof: sof, pct: pct, note: note });
  }

  // ───────────── UI: small budget card ─────────────
  var CLR = { OK: '#16a34a', WARN: '#d97706', LOCK: '#dc2626', APPROVED: '#7c3aed' };
  function bar(r) {
    var pct = Math.max(0, r.pct == null ? r.pctNow : r.pct), w = Math.min(100, pct), c = pct >= r.cfg.lock ? (r.approval ? CLR.APPROVED : CLR.LOCK) : pct >= r.cfg.warn ? CLR.WARN : CLR.OK;
    return '<div style="position:relative;height:10px;border-radius:6px;background:#e2e8f0;overflow:visible;margin:6px 0 2px">' +
      '<div style="height:100%;width:' + w.toFixed(1) + '%;border-radius:6px;background:' + c + '"></div>' +
      '<span title="Warning at ' + r.cfg.warn + '%" style="position:absolute;left:' + Math.min(100, r.cfg.warn / Math.max(r.cfg.lock, 100) * 100) + '%;top:-3px;height:16px;border-left:2px dashed #94a3b8"></span></div>';
  }
  var STATE_TXT = {
    OK: ['bi-check-circle-fill', 'Within the material budget'],
    WARN: ['bi-exclamation-triangle-fill', 'Near the material budget limit'],
    LOCK: ['bi-lock-fill', 'Material budget reached — locked'],
    APPROVED: ['bi-unlock-fill', 'Over budget — approved by the Plant Manager']
  };
  function cardHtml(r, withReq) {
    if (r.state === 'OFF') return '';
    if (r.state === 'NOSOF') return '<div class="small text-muted"><i class="bi bi-info-circle me-1"></i>No SOF No. — the material budget cannot be checked.</div>';
    if (r.state === 'NOBUDGET') return '<div class="small text-muted"><i class="bi bi-info-circle me-1"></i>SOF ' + esc(r.sof) + ' has no SOF Amount on the ' + esc(r.source || 'SOF') + ' sheet — the material budget cannot be checked.</div>';
    if (r.state === 'NODETAILS') return '<div class="small" style="border:1px solid #d9770655;background:#d9770612;border-radius:10px;padding:8px 12px"><b style="color:#b45309"><i class="bi bi-exclamation-triangle me-1"></i>Material budget not set for SOF ' + esc(r.sof) + '</b><div class="text-muted">The FabMat/Consu amount of this SOF is not entered yet, so the budget lock is not active. Management or the Plant Manager can enter it on the MRIF Material Budget page.</div></div>';
    var t = STATE_TXT[r.state], c = CLR[r.state], pct = withReq ? r.pct : r.pctNow;
    return '<div class="small" style="border:1px solid ' + c + '55;background:' + c + '12;border-radius:10px;padding:8px 12px">' +
      '<div class="d-flex justify-content-between flex-wrap gap-2"><b style="color:' + c + '"><i class="bi ' + t[0] + ' me-1"></i>' + t[1] + '</b><span>Material budget <b>' + peso(r.budget) + '</b> &middot; SOF ' + esc(r.sof) + '</span></div>' +
      bar({ pct: pct, pctNow: pct, cfg: r.cfg, approval: r.approval }) +
      (r.bd ? '<div class="text-muted" style="font-size:.72rem">SOF ' + peso(r.amount) + ' \u2212 GP ' + peso(r.bd.gp) + ' = COGS ' + peso(r.bd.cogs) + ' \u2212 ' + r.cfg.oh + '% of FabMat/Consu ' + peso(r.bd.fab) + ' (' + peso(r.bd.oh) + ') = materials ' + peso(r.bd.cogs - r.bd.oh) + '</div>' : '') +
      '<div class="d-flex justify-content-between flex-wrap gap-2 text-muted"><span>Used <b>' + peso(r.used + r.open) + '</b> (' + r.pctNow.toFixed(1) + '%)' + (withReq && r.req > 0 ? ' + this request <b>' + peso(r.req) + '</b> = ' + r.pct.toFixed(1) + '%' : '') + '</span>' +
      '<span>Remaining <b>' + peso(Math.max(0, r.budget - r.used - r.open - (withReq ? r.req : 0))) + '</b></span></div></div>';
  }
  async function showCard(elId, sofNo) {
    var el = document.getElementById(elId); if (!el) return;
    var sof = key(sofNo), tok = (showCard._t = (showCard._t || 0) + 1);
    if (!sof) { el.innerHTML = ''; return; }
    try {
      var r = await check(sof, []);
      if (tok !== showCard._t) return;   // a newer lookup is running
      el.innerHTML = cardHtml(r, false);
    } catch (e) { el.innerHTML = ''; console.warn('[MRIF budget] card', e && e.message); }
  }

  // ───────────── UI: the gate (warning / lock modal) ─────────────
  function modal(html) {
    var old = document.getElementById('mbModal'); if (old) old.remove();
    var el = document.createElement('div'); el.className = 'modal fade'; el.id = 'mbModal'; el.tabIndex = -1; el.setAttribute('data-bs-backdrop', 'static');
    el.innerHTML = '<div class="modal-dialog modal-dialog-centered"><div class="modal-content" style="border-radius:16px;overflow:hidden">' + html + '</div></div>';
    document.body.appendChild(el);
    var m = new bootstrap.Modal(el); m.show();
    el.addEventListener('hidden.bs.modal', function () { el.remove(); });
    return { el: el, close: function () { m.hide(); } };
  }
  function moneyRow(r) {
    return '<div class="row text-center g-2 my-2">' +
      '<div class="col-4"><div class="small text-muted">Material budget</div><div class="fw-bold">' + peso(r.budget) + '</div></div>' +
      '<div class="col-4"><div class="small text-muted">Used (incl. open requests)</div><div class="fw-bold">' + peso(r.used + r.open) + '</div></div>' +
      '<div class="col-4"><div class="small text-muted">This request</div><div class="fw-bold">' + peso(r.req) + '</div></div></div>' +
      bar(r) + '<div class="small text-muted text-center">' + r.pct.toFixed(1) + '% of the material budget after this request</div>' +
      (r.noCost.length ? '<div class="small text-warning mt-2"><i class="bi bi-exclamation-triangle me-1"></i>No unit cost yet for ' + esc(r.noCost.slice(0, 5).join(', ')) + (r.noCost.length > 5 ? ' +' + (r.noCost.length - 5) : '') + ' — not counted in this request.</div>' : '');
  }

  // opts: { sofNo, joNo, department, items:[{code,description,qty,unit}] }  → Promise<boolean>  (true = go ahead and save the MRIF)
  var _gating = false;
  async function gate(opts) {
    if (_gating) return false;        // a check or window is already open (double click)
    _gating = true;
    try { return await gate2(opts); } finally { _gating = false; }
  }
  async function gate2(opts) {
    _last = null;
    var r;
    try { r = await check(opts.sofNo, opts.items); }
    catch (e) { console.warn('[MRIF budget] check failed — MRIF not blocked', e && e.message); toast('The material budget could not be checked right now. The MRIF will still be saved.', 'warning'); return true; }
    _last = { r: r, jo: opts.joNo };
    if (r.state === 'OFF' || r.state === 'NOSOF') return true;
    if (r.state === 'NOBUDGET') { toast('SOF ' + r.sof + ' has no SOF Amount — the material budget was not checked.', 'warning'); return true; }
    if (r.state === 'NODETAILS') { toast('SOF ' + r.sof + ': the FabMat/Consu amount is not entered yet, so the material budget was not checked.', 'warning'); return true; }
    if (r.state === 'OK' || r.state === 'APPROVED') return true;

    var cfg = r.cfg, am = isApprover(cfg);
    if (r.state === 'WARN') {
      return new Promise(function (resolve) {
        var done = false, mm = modal(
          '<div class="modal-header" style="background:#fffbeb;border-bottom:1px solid #fde68a"><h5 class="modal-title" style="color:#b45309"><i class="bi bi-exclamation-triangle-fill me-2"></i>Material budget warning</h5></div>' +
          '<div class="modal-body"><div>SOF <b>' + esc(r.sof) + '</b> will reach <b>' + r.pct.toFixed(0) + '%</b> of its material budget with this request.</div>' + moneyRow(r) +
          '<div class="small text-muted mt-2">At ' + cfg.lock + '% the SOF is locked and new requests need approval from the Plant Manager. Production and the Plant Manager are being notified.</div></div>' +
          '<div class="modal-footer"><button class="btn btn-outline-secondary" id="mbCancel">Go back</button><button class="btn btn-warning fw-semibold" id="mbGo">Continue and submit</button></div>');
        var fin = function (v) { if (done) return; done = true; mm.close(); resolve(v); };
        mm.el.querySelector('#mbCancel').onclick = function () { fin(false); };
        mm.el.querySelector('#mbGo').onclick = function () { log('WARNING', { sof: r.sof, jo: opts.joNo, pct: r.pct, budget: r.budget, used: r.used + r.open, note: 'Request of ' + peso(r.req) + ' submitted at ' + r.pct.toFixed(1) + '%' }); fin(true); };
      });
    }
    // LOCK
    log('LOCKED', { sof: r.sof, jo: opts.joNo, pct: r.pct, budget: r.budget, used: r.used + r.open, note: 'Blocked a request of ' + peso(r.req) });
    return new Promise(function (resolve) {
      var done = false, pend = r.pending;
      var body = '<div class="modal-header" style="background:#fef2f2;border-bottom:1px solid #fecaca"><h5 class="modal-title" style="color:#b91c1c"><i class="bi bi-lock-fill me-2"></i>Material budget reached — locked</h5></div>' +
        '<div class="modal-body"><div>SOF <b>' + esc(r.sof) + '</b> has used its material budget. This request would bring it to <b>' + r.pct.toFixed(0) + '%</b>, so it cannot be submitted without approval.</div>' + moneyRow(r) +
        (pend ? '<div class="alert alert-info small mt-3 mb-0"><i class="bi bi-hourglass-split me-1"></i>An approval request is already waiting for the Plant Manager (sent by <b>' + esc(pend.requested_by || '—') + '</b>, ' + new Date(pend.created_at).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + '). You will get a notification when it is decided.</div>'
          : '<div class="mt-3"><label class="form-label small fw-semibold">Why do you need more materials for this SOF? <span class="text-danger">*</span></label>' +
            '<textarea id="mbReason" class="form-control" rows="3" maxlength="500" placeholder="e.g. revision from the client, additional panel, material wastage…"></textarea></div>') + '</div>' +
        '<div class="modal-footer"><button class="btn btn-outline-secondary" id="mbCancel">Close</button>' +
        (pend ? '' : (am ? '<button class="btn btn-success fw-semibold" id="mbSelf"><i class="bi bi-unlock me-1"></i>Approve and continue</button>' : '') + '<button class="btn btn-danger fw-semibold" id="mbAsk"><i class="bi bi-send me-1"></i>Request approval</button>') + '</div>';
      var mm = modal(body), fin = function (v) { if (done) return; done = true; mm.close(); resolve(v); };
      mm.el.querySelector('#mbCancel').onclick = function () { fin(false); };
      var ask = mm.el.querySelector('#mbAsk'), self = mm.el.querySelector('#mbSelf');
      function reasonOk() { var t = (mm.el.querySelector('#mbReason').value || '').trim(); if (t.length < 5) { toast('Please write the reason (at least a few words).', 'warning'); return null; } return t; }
      if (ask) ask.onclick = async function () {
        var t = reasonOk(); if (!t) return; ask.disabled = true;
        try { await createRequest(r, t, opts.joNo, opts.department, opts.items, false); toast('Approval request sent to the Plant Manager. You will be notified.', 'success'); fin(false); }
        catch (e) { ask.disabled = false; toast('Could not send the request: ' + (e && e.message || e), 'danger'); }
      };
      if (self) self.onclick = async function () {
        var t = reasonOk(); if (!t) return; self.disabled = true;
        try { await createRequest(r, t, opts.joNo, opts.department, opts.items, true); _last.r.state = 'APPROVED'; _last.approvedNow = true; toast('Approved. You can submit the MRIF.', 'success'); fin(true); }
        catch (e) { self.disabled = false; toast('Could not approve: ' + (e && e.message || e), 'danger'); }
      };
    });
  }
  // after the MRIF is saved: record requests that were made over budget under an approval
  async function noteSubmitted(docNo) {
    try {
      if (!_last || !_last.r) return;
      var r = _last.r;
      if (r.state === 'APPROVED' || _last.approvedNow) await log('SUBMITTED_OVER_BUDGET', { sof: r.sof, jo: _last.jo, doc: docNo, pct: r.pct, budget: r.budget, used: r.used + r.open, note: 'MRIF ' + docNo + ' (' + peso(r.req) + ') created under approval' + (r.approval && r.approval.decided_by ? ' by ' + r.approval.decided_by : '') });
      _last = null;
    } catch (e) { console.warn('[MRIF budget] noteSubmitted', e && e.message); }
  }

  // ───────────── overview of all SOFs (mrif-budget.html) ─────────────
  async function overview() {
    var cfg = await config(true); if (!cfg.ready) return { cfg: cfg, rows: [] };
    var res = await Promise.all([loadAmounts(null), loadUsed(null), loadOpen(null), loadRequests(null, 'PENDING,APPROVED'), erpFetchAll('v_project_costing', 'select=sof_no,jo_no,project_name,client_name,project_key&order=project_key.asc').catch(function () { return []; }), loadDetails(null)]);
    var amounts = res[0].map, used = res[1], open = res[2], reqs = res[3], dets = res[5], info = {};
    (res[4] || []).forEach(function (p) { var k = key(p.sof_no); if (!k) return; var i = info[k] || (info[k] = { jos: {}, client: '', project: '' }); if (p.jo_no) i.jos[p.jo_no] = 1; if (!i.client && p.client_name) i.client = p.client_name; if (!i.project && p.project_name) i.project = p.project_name; });
    var sofs = {}; [used, open].forEach(function (m) { Object.keys(m).forEach(function (k) { sofs[k] = 1; }); });
    var appr = {}, pend = {}; reqs.forEach(function (q) { if (q.status === 'APPROVED' && !appr[q.sof_no]) appr[q.sof_no] = q; if (q.status === 'PENDING' && !pend[q.sof_no]) pend[q.sof_no] = q; });
    Object.keys(appr).concat(Object.keys(pend)).forEach(function (k) { sofs[k] = 1; });
    var rows = Object.keys(sofs).map(function (k) {
      var amt = amounts[k] || 0, bd = budgetOf(amt, dets[k], cfg), bud = bd ? bd.budget : null, u = used[k] || 0, o = open[k] || 0, pct = bud ? (u + o) / bud * 100 : null, i = info[k] || { jos: {} };
      return { sof: k, amount: amt, bd: bd, det: dets[k] || null, budget: bud, used: u, open: o, pct: pct, client: i.client || '', project: i.project || '', jos: Object.keys(i.jos || {}),
        state: bud ? stateOf(pct, cfg, !!appr[k]) : (amt > 0 ? 'NODETAILS' : 'NOBUDGET'), approval: appr[k] || null, pending: pend[k] || null };
    });
    rows.sort(function (a, b) { return (b.pct == null ? -1 : b.pct) - (a.pct == null ? -1 : a.pct); });
    return { cfg: cfg, rows: rows, source: res[0].source };
  }

  async function saveSettings(vals) {
    var rows = Object.keys(vals).map(function (k) { return { key: k, value: String(vals[k]), updated_by: who(), updated_at: new Date().toISOString() }; });
    await erpFetch('erp_mrif_budget_settings', 'on_conflict=key', { method: 'POST', headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' }, body: rows });
    _cfg = null;
  }

  // Master switch (Management / Dev only). OFF = MRIF requests are never checked, warned or blocked.
  async function setEnabled(on) {
    if (!canEditSettings()) throw new Error('Only Management or Dev can switch the budget lock.');
    await saveSettings({ enabled: on ? 'yes' : 'no' });
    await log('SWITCH', { note: 'Budget lock turned ' + (on ? 'ON' : 'OFF') });
  }

  window.MB = { setEnabled: setEnabled, config: config, isApprover: isApprover, canEditSettings: canEditSettings, check: check, gate: gate, noteSubmitted: noteSubmitted, showCard: showCard,
    cardHtml: cardHtml, overview: overview, budgetOf: budgetOf, saveDetails: saveDetails, canEditDetails: canEditDetails, modal: modal, decide: decide, saveSettings: saveSettings, loadRequests: loadRequests, log: log, peso: peso, esc: esc, me: me, who: who };
})();
