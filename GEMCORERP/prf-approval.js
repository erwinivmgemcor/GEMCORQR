// ============================================================
// GEMCOR ERP — Paperless PRF Approval (v1.0 · CL-014)
//   Requestor e-signature  ->  Head (Noted By)  ->  Plant Manager (Approved By)
// Used by: replenishment.html (requestor signs when creating a PRF),
//          prf-monitor.html   (Head / Plant Manager approve, badges, gate, resubmit),
//          prf-print.js       (signatures + names on the printed form).
// Needs prf-approval.sql. Until that SQL is run the module stays OFF and every PRF behaves as before.
// Legacy PRFs (created before this release) are APPROVED on paper and are never asked for e-signatures.
// ============================================================
(function () {
  'use strict';
  if (window.PrfApproval) return;

  // true = Procurement/Warehouse cannot change item status on a PRF until it is fully approved
  var REQUIRE_APPROVAL_FOR_STATUS = true;

  var STAGES = {
    REQ:  { k: 'REQ',  label: 'Requestor',     form: 'Prepared By', caption: 'Signature Over Printed Name' },
    HEAD: { k: 'HEAD', label: 'IVM Head',      form: 'Noted By',    caption: 'IVM-Head' },
    PM:   { k: 'PM',   label: 'Plant Manager', form: 'Approved By', caption: 'Plant Manager' }
  };
  var S = { ready: false, head: '', pm: '', names: {}, settingsOk: false, loadedAt: 0, cache: {}, onChange: null, busy: false };

  // ── helpers ─────────────────────────────────────────────
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s || '').trim().replace(/\s+/g, ' '); }
  function list(v) { return String(v || '').split(/[,;]+/).map(function (x) { return norm(x).toLowerCase(); }).filter(Boolean); }
  function lsGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function user() { return lsGet('ivm_username'); }
  function full() { return lsGet('ivm_userFullname') || user(); }
  function role() { return lsGet('ivm_userRole').toLowerCase(); }
  function isAdmin() { return lsGet('ivm_isAdmin') === 'true'; }
  function isMe(l) { var u = user().toLowerCase(), f = norm(full()).toLowerCase(); return l.some(function (x) { return x === u || x === f; }); }
  function sigKey() { return 'cx_sig_' + user().toLowerCase(); }   // same saved signature as CAPEX
  function toast(msg) {
    if (typeof window.erpShowToast === 'function') { try { window.erpShowToast(msg, 'info'); return; } catch (e) {} }
    alert(msg);
  }
  function fmt(iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function readOnlyRole() { return ['procurement', 'finance'].indexOf(role()) !== -1; }

  // ── status model ────────────────────────────────────────
  // No approval_status on the row (SQL not run yet) = treated as approved, so nothing changes until the SQL is installed.
  function status(p) { return (p && p.approval_status) ? String(p.approval_status).toUpperCase() : 'APPROVED'; }
  // Canceled PRFs need no signature and show no approval badge
  function isCancelled(p) { return !!(p && (p.cancelled_at || String(p._status || '').toUpperCase() === 'CANCELED')); }
  function isLegacy(p) { return !!(p && p.approval_legacy); }
  function isApproved(p) { return status(p) === 'APPROVED'; }
  function curStage(p) { var s = status(p); return s === 'PENDING_HEAD' ? 'HEAD' : s === 'PENDING_PM' ? 'PM' : null; }
  function approversOf(stage) { return list(stage === 'HEAD' ? S.head : S.pm); }
  function nameOf(u) { var k = norm(u).toLowerCase(); return S.names[k] || norm(u); }
  function approverNames(stage) { var l = approversOf(stage); return l.map(nameOf).join(' / '); }
  // Until an approver is set for a stage, only an admin may approve it (so a PRF is never stuck)
  function canApprove(p) {
    var st = curStage(p); if (!S.ready || !st || isCancelled(p)) return false;
    if (!p.requester_signature) return false;   // the requestor must sign first (the database enforces this too)
    var l = approversOf(st); return l.length ? isMe(l) : isAdmin();
  }
  function isApproverAny() { return S.ready && (isMe(approversOf('HEAD')) || isMe(approversOf('PM'))); }
  function canSetApprovers() { return isAdmin() || role() === 'dev'; }

  // The requestor = the person who prepared the PRF
  function isRequester(p) {
    var u = user().toLowerCase(), f = norm(full()).toLowerCase(), a = norm(p && p.prepared_by).toLowerCase(), b = norm(p && p.requestor).toLowerCase();
    return !!((f && (a === f || b === f)) || (u && (a === u || b === u)));
  }
  // Created but not yet signed by the requestor (e.g. made on the computer, to be signed on the tablet)
  function needsReqSig(p) { return !!(S.ready && p && !isLegacy(p) && !isCancelled(p) && !p.requester_signature && status(p) === 'PENDING_HEAD'); }

  // ── load settings + probe ───────────────────────────────
  async function init(force) {
    if (!force && S.loadedAt && Date.now() - S.loadedAt < 45000) return S.ready;
    S.loadedAt = Date.now();
    try { await erpFetch('prf_documents', 'select=approval_status,requester_signature&limit=1'); S.ready = true; }
    catch (e) { S.ready = false; return false; }
    try {
      var rows = await erpFetch('erp_prf_settings', 'select=key,value&key=in.(head,plant_manager)'), m = {};
      (rows || []).forEach(function (x) { m[x.key] = x.value || ''; });
      S.head = m.head || ''; S.pm = m.plant_manager || ''; S.settingsOk = true;
    } catch (e) { S.head = ''; S.pm = ''; S.settingsOk = false; }
    try {   // usernames -> full names (screen + print only)
      var want = {}; list(S.head).concat(list(S.pm)).forEach(function (u) { want[u] = 1; });
      var us = Object.keys(want).filter(function (u) { return /^[a-z0-9._-]+$/i.test(u); });
      if (us.length) {
        var urows = await erpFetch('users', 'select=*&username=in.(' + us.map(encodeURIComponent).join(',') + ')') || [];
        urows.forEach(function (u) { var nm = u.full_name || u.fullname || u.name || u.display_name || ''; if (nm && u.username) S.names[String(u.username).toLowerCase()] = norm(nm); });
      }
    } catch (e) { /* the username is shown instead */ }
    return true;
  }

  function track(rows) { (rows || []).forEach(function (p) { if (p && p.id != null) S.cache[p.id] = p; }); }

  // ── look & feel (injected, no CSS file to upload) ───────
  (function injectCss() {
    var css =
      '.pa-badge{display:inline-flex;align-items:center;gap:4px;font-size:.66rem;font-weight:700;padding:1px 7px;border-radius:10px;white-space:nowrap;vertical-align:middle}' +
      '.pa-badge.wait{background:#fef3c7;color:#92400e}.pa-badge.ok{background:#dcfce7;color:#166534}.pa-badge.rej{background:#fee2e2;color:#991b1b}.pa-badge.me{background:#2563eb;color:#fff;animation:paPulse 1.6s ease-in-out infinite}' +
      '@keyframes paPulse{50%{opacity:.55}}' +
      '.pa-sigbox{position:relative;border:2px dashed #94a3b8;border-radius:12px;background:#fff;overflow:hidden;max-width:640px;width:100%}.pa-sigbox canvas{display:block;width:100%;touch-action:none;cursor:crosshair}' +
      '.pa-sigline{position:absolute;left:6%;right:6%;bottom:26%;border-top:1px solid #cbd5e1;pointer-events:none}' +
      '.pa-sighint{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:.9rem;pointer-events:none}' +
      '.pa-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 12px}@media(max-width:640px){.pa-steps{grid-template-columns:1fr}}' +
      '.pa-step{border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;font-size:.8rem;background:#fff;color:#0f172a}' +
      '.pa-step b{display:block;font-size:.82rem}.pa-step .s{color:#64748b;font-size:.72rem}' +
      '.pa-step.done{border-color:#86efac;background:#f0fdf4}.pa-step.now{border-color:#fcd34d;background:#fffbeb}.pa-step.rej{border-color:#fca5a5;background:#fef2f2}' +
      '.pa-thumb{display:block;max-height:42px;max-width:100%;margin-top:4px;object-fit:contain;background:#fff;border-radius:4px}' +
      '.pa-bar{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;border:1px solid #e2e8f0;border-radius:10px;padding:8px 12px;margin-bottom:12px;font-size:.82rem;background:#f8fafc;color:#0f172a}' +
      '.pa-bar.setup{background:#fffbeb;border-color:#fcd34d;color:#92400e}' +
      ':root[data-theme="dark"] .pa-step,:root[data-theme="dark"] .pa-bar{background:#1e293b;color:#e2e8f0;border-color:#334155}' +
      ':root[data-theme="dark"] .pa-step.done{background:#052e16}:root[data-theme="dark"] .pa-step.now{background:#422006}:root[data-theme="dark"] .pa-step.rej{background:#450a0a}';
    var st = document.createElement('style'); st.textContent = css; (document.head || document.documentElement).appendChild(st);
  })();

  // ── badges + stepper ────────────────────────────────────
  function badge(p) {
    if (!S.ready || isLegacy(p) || isCancelled(p)) return '';
    var s = status(p), mine = canApprove(p);
    if (needsReqSig(p)) {
      return isRequester(p)
        ? '<span class="pa-badge me" title="Pirmahan mo ito (puwede sa tablet: Sign PRF)"><i class="bi bi-pen-fill"></i> Sign needed (you)</span>'
        : '<span class="pa-badge wait" title="Hindi pa pumipirma ang requestor"><i class="bi bi-hourglass-split"></i> Waiting: Requestor signature</span>';
    }
    if (s === 'APPROVED') return '<span class="pa-badge ok" title="Fully approved (Head + Plant Manager)"><i class="bi bi-patch-check-fill"></i> Approved</span>';
    if (s === 'REJECTED') return '<span class="pa-badge rej" title="' + esc((STAGES[p.rejected_stage] ? STAGES[p.rejected_stage].label + ': ' : '') + (p.approval_note || '')) + '"><i class="bi bi-x-circle-fill"></i> Rejected</span>';
    var st = curStage(p), n = approverNames(st);
    if (mine) return '<span class="pa-badge me" title="Naghihintay ng pirma mo"><i class="bi bi-pen-fill"></i> For your signature</span>';
    return '<span class="pa-badge wait" title="Naghihintay: ' + esc(STAGES[st].label + (n ? ' (' + n + ')' : '')) + '"><i class="bi bi-hourglass-split"></i> Waiting: ' + esc(STAGES[st].label) + '</span>';
  }

  function step(cls, label, form, who, sub, sig) {
    return '<div class="pa-step ' + cls + '"><b>' + esc(label) + ' <span class="s">· ' + esc(form) + '</span></b>' +
      (who ? '<div>' + esc(who) + '</div>' : '') + (sub ? '<div class="s">' + esc(sub) + '</div>' : '') +
      (sig ? '<img class="pa-thumb" alt="signature" src="' + esc(sig) + '">' : '') + '</div>';
  }

  function detailHtml(p) {
    if (!S.ready) return '';
    if (isCancelled(p)) return '<div class="small text-muted mb-2"><i class="bi bi-slash-circle me-1"></i>Canceled — walang kailangang approval.</div>';
    if (isLegacy(p)) return '<div class="small text-muted mb-2"><i class="bi bi-file-earmark-check me-1"></i>Pinirmahan sa papel bago ang e-approval (legacy PRF).</div>';
    var s = status(p), rejStage = s === 'REJECTED' ? p.rejected_stage : null, cur = curStage(p), h = '';
    var reqDone = !!p.requester_signature;
    h += '<div class="pa-steps">';
    h += step(reqDone ? 'done' : 'now', STAGES.REQ.label, STAGES.REQ.form, p.prepared_by || p.requestor || '', reqDone ? 'Signed ' + fmt(p.requester_signed_at) : 'Hindi pa pumipirma — puwede sa tablet (menu: Sign PRF)', p.requester_signature);
    h += step(p.head_approved_at ? 'done' : rejStage === 'HEAD' ? 'rej' : cur === 'HEAD' ? 'now' : '', STAGES.HEAD.label, STAGES.HEAD.form,
      p.head_approved_by || approverNames('HEAD') || '', p.head_approved_at ? 'Signed ' + fmt(p.head_approved_at) : rejStage === 'HEAD' ? 'Rejected' : cur === 'HEAD' ? 'Waiting for signature' : '', p.head_signature);
    h += step(p.pm_approved_at ? 'done' : rejStage === 'PM' ? 'rej' : cur === 'PM' ? 'now' : '', STAGES.PM.label, STAGES.PM.form,
      p.pm_approved_by || approverNames('PM') || '', p.pm_approved_at ? 'Signed ' + fmt(p.pm_approved_at) : rejStage === 'PM' ? 'Rejected' : cur === 'PM' ? 'Waiting for signature' : '', p.pm_signature);
    h += '</div>';
    if (s === 'REJECTED') {
      h += '<div class="alert alert-danger small py-2"><b>Rejected</b> ni ' + esc(STAGES[rejStage] ? STAGES[rejStage].label : '—') + (p.approval_decided_at ? ' · ' + esc(fmt(p.approval_decided_at)) : '') +
        '<br><b>Dahilan:</b> ' + esc(p.approval_note || '—') + '</div>';
      if (!readOnlyRole()) h += '<button class="btn btn-sm btn-warning mb-2" onclick="PrfApproval.act(\'resubmit\',' + p.id + ')"><i class="bi bi-arrow-repeat me-1"></i>Resubmit for approval</button> <span class="small text-muted">I-edit muna ang items kung kailangan; kusang mauulit ang approval.</span>';
    } else if (!reqDone && cur && !readOnlyRole()) {
      h += '<div class="alert alert-warning small py-2">Walang e-signature ang requestor — kailangan itong pirmahan bago makapag-approve ang Head.</div>' +
        '<button class="btn btn-sm btn-primary mb-2" onclick="PrfApproval.act(\'signreq\',' + p.id + ')"><i class="bi bi-pen me-1"></i>Sign as Requestor</button>';
    } else if (canApprove(p)) {
      h += '<div class="d-flex flex-wrap gap-2 mb-2"><button class="btn btn-success btn-sm" onclick="PrfApproval.act(\'approve\',' + p.id + ')"><i class="bi bi-pen me-1"></i>Sign &amp; Approve — ' + esc(STAGES[cur].label) + '</button>' +
        '<button class="btn btn-outline-danger btn-sm" onclick="PrfApproval.act(\'reject\',' + p.id + ')"><i class="bi bi-x-circle me-1"></i>Reject</button></div>';
    } else if (cur) {
      h += '<div class="small text-muted mb-2"><i class="bi bi-hourglass-split me-1"></i>Naghihintay ng pirma ng ' + esc(STAGES[cur].label) + (approverNames(cur) ? ' (' + esc(approverNames(cur)) + ')' : (isAdmin() ? '' : ' — wala pang naka-set na approver')) + '.</div>';
    }
    return h;
  }

  // ── e-signature pad ─────────────────────────────────────
  function Pad(host, maxH) {
    this.maxH = maxH || 220; this.host = host; this.dirty = false; this.drawing = false; this.last = null; this.mid = null; this.w = 0;
    host.innerHTML = '<div class="pa-sigbox"><canvas></canvas><div class="pa-sigline"></div><div class="pa-sighint"><i class="bi bi-pen"></i>&nbsp;Pumirma dito (mouse, daliri o stylus)</div></div>';
    this.box = host.firstChild; this.cv = this.box.querySelector('canvas'); this.hint = this.box.querySelector('.pa-sighint');
    var self = this, cv = this.cv;
    function pos(e) { var b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }
    cv.addEventListener('pointerdown', function (e) {
      if (!self.ensure()) return; e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) {}
      var p = pos(e); self.drawing = true; self.last = p; self.mid = p;
      self.ctx.beginPath(); self.ctx.arc(p.x, p.y, self.ctx.lineWidth / 2, 0, 6.2832); self.ctx.fill();
      self.dirty = true; self.hint.style.display = 'none';
    });
    cv.addEventListener('pointermove', function (e) {
      if (!self.drawing) return; e.preventDefault();
      var evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [e]; if (!evs.length) evs = [e];
      evs.forEach(function (ev) {
        var p = pos(ev), l = self.last, mid = { x: (l.x + p.x) / 2, y: (l.y + p.y) / 2 };
        self.ctx.beginPath(); self.ctx.moveTo(self.mid.x, self.mid.y); self.ctx.quadraticCurveTo(l.x, l.y, mid.x, mid.y); self.ctx.stroke();
        self.last = p; self.mid = mid;
      });
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { cv.addEventListener(n, function () { self.drawing = false; }); });
    if (window.ResizeObserver) { try { new ResizeObserver(function () { self.ensure(); }).observe(this.box); } catch (e) {} }
  }
  // size the canvas once the box is visible (a modal is hidden until shown)
  Pad.prototype.ensure = function (force) {
    var w = this.box.clientWidth; if (!w) return false;
    if (!force && this.w === w) return true;
    if (this.dirty && this.w && !force) return true;   // keep the drawing if the box only resized
    var dpr = Math.max(window.devicePixelRatio || 1, 2), h = Math.max(150, Math.min(this.maxH, Math.round(w * 0.3))), cv = this.cv;
    cv.style.width = w + 'px'; cv.style.height = h + 'px'; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    var ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 3.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#050a2b'; ctx.fillStyle = '#050a2b';   // dark ballpen ink
    this.ctx = ctx; this.w = w; this.dirty = false; this.hint.style.display = '';
    return true;
  };
  Pad.prototype.clear = function () {
    if (!this.ensure(true)) return;
    var c = this.cv; this.ctx.save(); this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.clearRect(0, 0, c.width, c.height); this.ctx.restore();
    this.dirty = false; this.hint.style.display = '';
  };
  Pad.prototype.useSaved = function () {
    var saved = lsGet(sigKey()); if (!saved || !this.ensure()) return false;
    var self = this, img = new Image();
    img.onload = function () {
      self.clear(); var cw = self.cv.clientWidth, ch = self.cv.clientHeight, k = Math.min(cw * 0.9 / img.width, ch * 0.9 / img.height);
      self.ctx.drawImage(img, (cw - img.width * k) / 2, (ch - img.height * k) / 2, img.width * k, img.height * k); self.dirty = true; self.hint.style.display = 'none';
    };
    img.src = saved; return true;
  };
  Pad.prototype.hasSaved = function () { return !!lsGet(sigKey()); };
  // crop to the ink, scale down (small file), PNG with transparent background; null if too little ink
  Pad.prototype.exportPng = function () {
    if (!this.dirty || !this.ctx) return null;
    var c = this.cv, w = c.width, h = c.height, d = this.ctx.getImageData(0, 0, w, h).data, x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 20) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (n < 40) return null;
    var pad = 10; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
    var cw = x1 - x0 + 1, chh = y1 - y0 + 1, k = Math.min(1, 1000 / cw, 360 / chh), o = document.createElement('canvas');
    o.width = Math.max(1, Math.round(cw * k)); o.height = Math.max(1, Math.round(chh * k));
    o.getContext('2d').drawImage(c, x0, y0, cw, chh, 0, 0, o.width, o.height);
    return o.toDataURL('image/png');
  };
  function rememberSig(sig) { try { localStorage.setItem(sigKey(), sig); } catch (e) {} }

  // Inline pad (used by Replenishment when the requestor creates a PRF)
  function mountPad(hostId) {
    var host = document.getElementById(hostId); if (!host) return null;
    if (!host._pad) host._pad = new Pad(host, 200);
    return host._pad;
  }

  // ── approver modal ──────────────────────────────────────
  var M = { pad: null, opts: null, busy: false };
  function ensureModal() {
    if (document.getElementById('paSignModal')) return;
    var d = document.createElement('div');
    d.innerHTML =
      '<div class="modal fade" id="paSignModal" tabindex="-1" data-bs-backdrop="static"><div class="modal-dialog modal-dialog-centered"><div class="modal-content">' +
      '<div class="modal-header"><h5 class="modal-title"><i class="bi bi-pen me-2"></i><span id="paTitle">Pirmahan</span></h5><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div>' +
      '<div class="modal-body"><div class="small mb-2" id="paInfo"></div><div id="paPadHost"></div>' +
      '<div class="d-flex justify-content-between align-items-center mt-2"><button type="button" class="btn btn-sm btn-outline-secondary" id="paClear"><i class="bi bi-eraser"></i> Clear</button>' +
      '<button type="button" class="btn btn-sm btn-outline-primary" id="paUseSaved" style="display:none"><i class="bi bi-person-check"></i> Gamitin ang naka-save kong pirma</button></div>' +
      '<label class="form-label small fw-bold mt-3" for="paNote">Comment (optional)</label><input type="text" id="paNote" class="form-control form-control-sm" maxlength="300">' +
      '<div class="form-check mt-3"><input class="form-check-input" type="checkbox" id="paAgree"><label class="form-check-label small" for="paAgree" id="paAgreeLbl"></label></div>' +
      '<div class="form-check mt-1"><input class="form-check-input" type="checkbox" id="paSave"><label class="form-check-label small" for="paSave">I-save ang pirma ko sa device na ito para sa susunod</label></div></div>' +
      '<div class="modal-footer"><button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancel</button><button type="button" class="btn btn-success" id="paGo"><i class="bi bi-check-circle"></i> <span id="paGoLbl">Pirmahan at i-Approve</span></button></div>' +
      '</div></div></div>';
    document.body.appendChild(d.firstChild);
    document.getElementById('paClear').onclick = function () { if (M.pad) M.pad.clear(); };
    document.getElementById('paUseSaved').onclick = function () { if (M.pad) M.pad.useSaved(); };
    document.getElementById('paGo').onclick = submitSign;
  }
  function openSign(opts) {
    ensureModal(); M.opts = opts; M.busy = false;
    document.getElementById('paTitle').textContent = opts.title;
    document.getElementById('paInfo').innerHTML = opts.info || '';
    document.getElementById('paAgreeLbl').textContent = opts.agree;
    document.getElementById('paGoLbl').textContent = opts.okLabel || 'Pirmahan at i-Approve';
    document.getElementById('paNote').value = ''; document.getElementById('paAgree').checked = false; document.getElementById('paSave').checked = false;
    var el = document.getElementById('paSignModal');
    if (!M.pad) M.pad = new Pad(document.getElementById('paPadHost'), 260);
    document.getElementById('paUseSaved').style.display = M.pad.hasSaved() ? '' : 'none';
    el.addEventListener('shown.bs.modal', function once() { el.removeEventListener('shown.bs.modal', once); M.pad.clear(); }, { once: true });
    bootstrap.Modal.getOrCreateInstance(el).show();
  }
  async function submitSign() {
    if (M.busy || !M.opts) return;
    if (!M.pad.dirty) return toast('Pumirma muna sa box.');
    var sig = M.pad.exportPng(); if (!sig) return toast('Masyadong maliit ang pirma — ulitin.');
    if (!document.getElementById('paAgree').checked) return toast('I-check muna ang confirmation.');
    M.busy = true; var go = document.getElementById('paGo'); go.disabled = true;
    try {
      if (document.getElementById('paSave').checked) rememberSig(sig);
      var ok = await M.opts.onSubmit(sig, norm(document.getElementById('paNote').value));
      if (ok) { try { bootstrap.Modal.getOrCreateInstance(document.getElementById('paSignModal')).hide(); } catch (e) {} }
    } finally { M.busy = false; go.disabled = false; }
  }

  // ── database writes ─────────────────────────────────────
  async function logRow(p, stage, decision, by, sig, note) {
    try { await erpFetch('erp_prf_approvals', '', { method: 'POST', body: { prf_id: p.id, prf_no: p.prf_no, stage: stage, decision: decision, by_user: user() || null, by_name: by, signature: sig || null, note: note || null } }); }
    catch (e) { console.warn('[PRF approval] log failed', e); }
  }
  function changed(msg) { if (msg) toast(msg); if (typeof S.onChange === 'function') { try { S.onChange(); } catch (e) {} } }

  // Requestor signs when the PRF is created (called by Replenishment right after erp_create_prf succeeds)
  async function signCreated(prfs, sig) {
    var now = new Date().toISOString(), failed = 0, who = norm(full());
    for (var i = 0; i < (prfs || []).length; i++) {
      var cp = prfs[i], filter = cp.id ? 'id=eq.' + encodeURIComponent(cp.id) : 'prf_no=eq.' + encodeURIComponent(cp.prf_no);
      try {
        var rows = await erpFetch('prf_documents', filter, { method: 'PATCH', body: { requester_signature: sig, requester_signed_at: now, approval_status: 'PENDING_HEAD' } });
        if (!rows || !rows.length) { failed++; continue; }
        await logRow(rows[0], 'REQUESTER', 'SIGNED', who, sig, null);
      } catch (e) { console.warn('[PRF approval] requester sign failed', e); failed++; }
    }
    return failed;
  }

  async function apply(p, stage, decision, note, sig) {
    var now = new Date().toISOString(), who = norm(full()) || user(), body = {}, filter = 'id=eq.' + p.id;
    if (decision === 'APPROVED' && stage === 'HEAD') {
      filter += '&approval_status=eq.PENDING_HEAD&head_approved_at=is.null';
      body = { head_signature: sig, head_approved_at: now, head_approved_by: who, noted_by: who, approval_status: 'PENDING_PM', approval_note: null, rejected_stage: null };
    } else if (decision === 'APPROVED' && stage === 'PM') {
      filter += '&approval_status=eq.PENDING_PM&pm_approved_at=is.null&head_approved_at=not.is.null';
      body = { pm_signature: sig, pm_approved_at: now, pm_approved_by: who, approved_by: who, approval_status: 'APPROVED', approval_decided_at: now };
    } else {
      filter += '&approval_status=eq.' + (stage === 'HEAD' ? 'PENDING_HEAD' : 'PENDING_PM');
      body = { approval_status: 'REJECTED', rejected_stage: stage, approval_note: note, approval_decided_at: now };
    }
    try {
      var rows = await erpFetch('prf_documents', filter, { method: 'PATCH', body: body });
      if (!rows || !rows.length) { toast('May nauna nang nag-decide sa PRF na ito. Nire-refresh ko.'); changed(); return false; }
      Object.assign(p, rows[0]);
      await logRow(p, stage, decision, who, sig, note);
      changed(decision === 'REJECTED' ? 'PRF ' + p.prf_no + ' rejected.' : stage === 'PM' ? '✅ ' + p.prf_no + ' fully approved — puwede nang i-process ng Procurement.' : '✅ Na-approve — susunod: ' + STAGES.PM.label + (approverNames('PM') ? ' (' + approverNames('PM') + ')' : ''));
      return true;
    } catch (e) { toast('Failed: ' + (e && e.message || e)); return false; }
  }

  function approve(p) {
    var st = curStage(p);
    if (!st) return toast('Hindi na naghihintay ng approval ang PRF na ito.');
    if (!canApprove(p)) return toast('Hindi ikaw ang susunod na approver (' + STAGES[st].label + ').');
    openSign({
      title: 'Pirmahan — ' + STAGES[st].label + ' (' + STAGES[st].form + ')',
      info: '<b>' + esc(p.prf_no) + '</b> · ' + esc(p.category || '') + ' · ' + (p.total_items || 0) + ' item(s) · ' + esc(p.requestor || p.prepared_by || '') +
        '<br><span class="text-muted">Pipirma ka bilang <b>' + esc(norm(full())) + '</b>.</span>',
      agree: 'Ako mismo ang pumirma at inaaprubahan ko ang PRF na ito. Ang pirma ko ay ilalagay sa form.',
      okLabel: 'Pirmahan at i-Approve',
      onSubmit: function (sig, note) { if (!canApprove(p)) { toast('Hindi ka na ang susunod na approver.'); return false; } return apply(p, st, 'APPROVED', note, sig); }
    });
  }
  async function reject(p) {
    var st = curStage(p);
    if (!st) return toast('Hindi na naghihintay ng approval ang PRF na ito.');
    if (!canApprove(p)) return toast('Hindi ikaw ang susunod na approver (' + STAGES[st].label + ').');
    var note = prompt('REJECT ' + p.prf_no + ' bilang ' + STAGES[st].label + '.\nIsulat ang dahilan (kailangan):', '');
    if (note === null) return;
    if (!norm(note)) return toast('Kailangan ng dahilan sa pag-reject.');
    return apply(p, st, 'REJECTED', norm(note), null);
  }

  // Void the Head / Plant Manager signatures and send the PRF back to the Head.
  async function resetApproval(p, reason) {
    var body = { approval_status: 'PENDING_HEAD', head_signature: null, head_approved_at: null, head_approved_by: null, pm_signature: null, pm_approved_at: null, pm_approved_by: null,
      rejected_stage: null, approval_note: null, approval_decided_at: null };
    var rows = await erpFetch('prf_documents', 'id=eq.' + p.id, { method: 'PATCH', body: body });
    if (rows && rows[0]) Object.assign(p, rows[0]); else Object.assign(p, body);
    await logRow(p, 'ALL', 'RESET', norm(full()) || user(), null, reason || null);
  }
  // After items of a non-legacy PRF were edited: earlier approvals no longer apply. Returns true if they were voided.
  async function afterEdit(p, reason) {
    if (!S.ready || !p || isLegacy(p)) return false;
    if (!(p.head_approved_at || p.pm_approved_at || status(p) === 'REJECTED' || status(p) === 'APPROVED')) return false;
    try { await resetApproval(p, 'Items edited' + (reason ? ': ' + reason : '')); return true; }
    catch (e) { console.warn('[PRF approval] reset after edit failed', e); toast('Na-save ang edit pero hindi na-reset ang approval. Sabihan ang Dev.'); return false; }
  }
  function editWarning(p) {
    if (!S.ready || !p || isLegacy(p)) return '';
    if (p.head_approved_at || p.pm_approved_at || status(p) === 'APPROVED') return '\n\n⚠ Mawawalang-bisa ang pirma ng Head at Plant Manager — kailangan nilang pumirma ulit.';
    return '';
  }
  async function resubmit(p) {
    if (status(p) !== 'REJECTED') return;
    if (!confirm('I-resubmit ang ' + p.prf_no + ' para sa approval ng ' + STAGES.HEAD.label + '?')) return;
    try { await resetApproval(p, 'Resubmitted after rejection'); changed('↻ ' + p.prf_no + ' ay naipasa ulit sa ' + STAGES.HEAD.label + '.'); }
    catch (e) { toast('Failed: ' + (e && e.message || e)); }
  }
  // Fallback: requestor signs a PRF that was created without a signature
  function signReq(p) {
    if (status(p) === 'APPROVED' || p.requester_signature) return;
    if (!isRequester(p) && !confirm('Ang requestor ng ' + p.prf_no + ' ay si "' + (p.prepared_by || p.requestor || '—') + '".\nIkaw ba mismo ang pipirma para sa kanya?')) return;
    openSign({
      title: 'Pirmahan — ' + STAGES.REQ.label + ' (' + STAGES.REQ.form + ')',
      info: '<b>' + esc(p.prf_no) + '</b> · ' + esc(p.category || '') + ' · ' + (p.total_items || 0) + ' item(s)<br><span class="text-muted">Pipirma ka bilang <b>' + esc(norm(full())) + '</b>.</span>',
      agree: 'Ako mismo ang pumirma at humihiling ako ng PRF na ito. Ang pirma ko ay ilalagay sa form.',
      okLabel: 'Pirmahan',
      onSubmit: async function (sig) {
        var f = await signCreated([p], sig);
        if (f) { toast('Hindi na-save ang pirma. Subukan ulit.'); return false; }
        changed('✅ Naka-sign na ang requestor — makikita na ito ng Head.'); return true;
      }
    });
  }
  function act(kind, id) {
    var p = S.cache[id]; if (!p) return toast('PRF not found — i-refresh ang page.');
    if (kind === 'approve') return approve(p);
    if (kind === 'reject') return reject(p);
    if (kind === 'resubmit') return resubmit(p);
    if (kind === 'signreq') return signReq(p);
  }

  // Gate: item status changes wait for full approval (legacy / SQL-not-run PRFs are always allowed)
  function gate(p) {
    if (!REQUIRE_APPROVAL_FOR_STATUS || !S.ready || !p || isApproved(p)) return true;
    toast(p.prf_no + ' ay hindi pa fully approved (' + (status(p) === 'REJECTED' ? 'Rejected' : 'naghihintay ng ' + STAGES[curStage(p)].label) + '). Hindi pa ito puwedeng i-process.');
    return false;
  }

  // ── approvers bar + setup window (PRF Monitor) ──────────
  function renderBar(host, prfs) {
    if (!host) return;
    if (!S.ready) {
      host.innerHTML = '<div class="pa-bar setup"><i class="bi bi-exclamation-triangle-fill"></i><span><b>E-approval not installed</b> — patakbuhin ang <code>prf-approval.sql</code> sa Supabase SQL Editor (isang beses). Hangga\'t hindi pa, gumagana ang PRF gaya ng dati.</span></div>';
      return;
    }
    var mine = (prfs || []).filter(function (p) { return !isLegacy(p) && canApprove(p); }).length;
    var mySign = (prfs || []).filter(function (p) { return needsReqSig(p) && isRequester(p); }).length;
    var wait = (prfs || []).filter(function (p) { return !isLegacy(p) && !isCancelled(p) && curStage(p); }).length;
    host.innerHTML = '<div class="pa-bar"><span><i class="bi bi-person-check me-1"></i><b>PRF approval</b> · Requestor → Head: <b>' + esc(approverNames('HEAD') || '(not set)') + '</b> → Plant Manager: <b>' + esc(approverNames('PM') || '(not set)') + '</b></span>' +
      '<span class="text-muted">' + wait + ' waiting</span>' +
      (mySign ? '<a class="btn btn-sm btn-warning" href="prf-sign.html"><i class="bi bi-tablet me-1"></i>' + mySign + ' PRF to sign (tablet)</a>' : '') +
      (mine ? '<button class="btn btn-sm btn-primary" onclick="PrfApproval.showMine()"><i class="bi bi-pen me-1"></i>' + mine + ' for my signature</button>' : '') +
      (canSetApprovers() ? '<a href="#" onclick="PrfApproval.openSettings();return false">Set approvers</a>' : '') + '</div>';
  }
  function showMine() { if (typeof S.onShowMine === 'function') S.onShowMine(); }

  function openSettings() {
    if (!canSetApprovers()) return;
    var el = document.getElementById('paSetModal');
    if (!el) {
      var d = document.createElement('div');
      d.innerHTML =
        '<div class="modal fade" id="paSetModal" tabindex="-1"><div class="modal-dialog modal-dialog-centered"><div class="modal-content">' +
        '<div class="modal-header"><h5 class="modal-title"><i class="bi bi-person-gear me-2"></i>PRF approvers</h5><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div>' +
        '<div class="modal-body"><p class="small text-muted">Ilagay ang <b>username</b> (puwedeng higit sa isa, pinaghiwalay ng comma). Kapag blangko, admin lang ang puwedeng pumirma sa stage na iyon.</p>' +
        '<label class="form-label small fw-bold">IVM Head (Noted By)</label><input id="paSetHead" class="form-control mb-3" placeholder="username">' +
        '<label class="form-label small fw-bold">Plant Manager (Approved By)</label><input id="paSetPm" class="form-control" placeholder="username"></div>' +
        '<div class="modal-footer"><button class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancel</button><button class="btn btn-primary" id="paSetSave">Save</button></div></div></div></div>';
      document.body.appendChild(d.firstChild); el = document.getElementById('paSetModal');
      document.getElementById('paSetSave').onclick = saveSettings;
    }
    document.getElementById('paSetHead').value = S.head || ''; document.getElementById('paSetPm').value = S.pm || '';
    bootstrap.Modal.getOrCreateInstance(el).show();
  }
  async function saveSettings() {
    var now = new Date().toISOString(), by = norm(full()), set = [['head', norm(document.getElementById('paSetHead').value)], ['plant_manager', norm(document.getElementById('paSetPm').value)]];
    try {
      for (var i = 0; i < set.length; i++) {
        var rows = await erpFetch('erp_prf_settings', 'key=eq.' + set[i][0], { method: 'PATCH', body: { value: set[i][1], updated_by: by, updated_at: now } });
        if (!rows || !rows.length) throw new Error('walang row na "' + set[i][0] + '" — patakbuhin ang prf-approval.sql');
      }
      bootstrap.Modal.getOrCreateInstance(document.getElementById('paSetModal')).hide();
      await init(true); changed('✅ Naka-save ang mga approver');
    } catch (e) { toast('Failed: ' + (e && e.message || e)); }
  }

  // ── data for the printed form ───────────────────────────
  function printInfo(p) {
    if (!S.ready || !p || isLegacy(p) || !p.approval_status) return { legacy: true };
    var s = status(p);
    function single(stage) { var l = approversOf(stage); return l.length === 1 ? nameOf(l[0]) : ''; }
    return {
      legacy: false, status: s, approved: s === 'APPROVED',
      reqSig: p.requester_signature || '',
      headSig: p.head_signature || '', headName: p.head_approved_by || single('HEAD'),
      pmSig: p.pm_signature || '', pmName: p.pm_approved_by || single('PM')
    };
  }

  window.PrfApproval = {
    init: init, track: track, status: status, isLegacy: isLegacy, isApproved: isApproved, curStage: curStage,
    isCancelled: isCancelled, canApprove: canApprove, isApproverAny: isApproverAny, isRequester: isRequester, needsReqSig: needsReqSig, canSetApprovers: canSetApprovers,
    badge: badge, detailHtml: detailHtml, renderBar: renderBar, showMine: showMine, openSettings: openSettings,
    mountPad: mountPad, signCreated: signCreated, rememberSig: rememberSig, afterEdit: afterEdit, editWarning: editWarning, gate: gate, act: act,
    printInfo: printInfo, isReady: function () { return S.ready; },
    set onChange(fn) { S.onChange = fn; }, set onShowMine(fn) { S.onShowMine = fn; },
    STAGES: STAGES
  };
})();
