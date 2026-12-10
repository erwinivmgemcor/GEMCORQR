// ============================================================
// GEMCOR ERP — E-PRF (Emergency PRF)
//  • Mga style ng E-PRF (badge / row) — gamit sa PRF Monitor
//  • Banner sa Replenishment (kung nasaan ang Procurement): lahat ng bukas na E-PRF, may Acknowledge
//  • window.erpEprfOpenList() — ginagamit din ng notification bell
// Kailangan: eprf-columns.sql (prf_documents.is_emergency, emergency_*)
// ============================================================
(function () {
  var css =
    '.prf-eprf-badge{display:inline-flex;align-items:center;gap:3px;background:#dc2626;color:#fff;font-size:.68rem;font-weight:700;letter-spacing:.3px;padding:1px 7px;border-radius:10px;vertical-align:middle;white-space:nowrap}' +
    '.prf-eprf-new{display:inline-block;background:#fef08a;color:#854d0e;font-size:.62rem;font-weight:800;padding:1px 6px;border-radius:8px;vertical-align:middle;animation:eprfBlink 1.2s ease-in-out infinite}' +
    '.rp-eprf-box{border:1px solid #e2e8f0;border-left:5px solid #94a3b8;border-radius:10px;padding:12px 16px}.rp-eprf-box.on{border-left-color:#dc2626;background:#fff7f7}' +
    ':root[data-theme="dark"] .rp-eprf-box.on{background:#2a1111}' +
    '@keyframes eprfBlink{50%{opacity:.35}}' +
    'tr.prf-row-eprf>td{background:#fef2f2!important}' +
    'tr.prf-row-eprf>td:first-child{box-shadow:inset 4px 0 0 #dc2626}' +
    '.eprf-banner{border:1px solid #fecaca;border-left:6px solid #dc2626;background:#fef2f2;border-radius:10px;padding:12px 16px;margin-bottom:16px}' +
    '.eprf-banner .eb-h{display:flex;align-items:center;gap:8px;font-weight:700;color:#991b1b}' +
    '.eprf-banner .eb-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:8px 0;border-top:1px dashed #fecaca;font-size:.88rem}' +
    '.eprf-banner .eb-row:first-of-type{margin-top:8px}' +
    '.eprf-banner .eb-no{font-weight:700;color:#7f1d1d}' +
    '.eprf-banner .eb-reason{flex:1 1 260px;color:#450a0a}' +
    '.eprf-banner .eb-meta{color:#7f1d1d;font-size:.78rem}' +
    '.eprf-banner.eb-ok{border-color:#bbf7d0;border-left-color:#16a34a;background:#f0fdf4}' +
    '.eprf-banner.eb-ok .eb-h{color:#166534}' +
    '@media (prefers-color-scheme: dark){:root:not([data-theme="light"]) .eprf-banner{background:#2a1111;border-color:#7f1d1d;color:#fecaca}:root:not([data-theme="light"]) .eprf-banner .eb-reason,:root:not([data-theme="light"]) .eprf-banner .eb-no,:root:not([data-theme="light"]) .eprf-banner .eb-meta{color:#fecaca}:root:not([data-theme="light"]) tr.prf-row-eprf>td{background:#2a1111!important}}' +
    ':root[data-theme="dark"] .eprf-banner{background:#2a1111;border-color:#7f1d1d}:root[data-theme="dark"] .eprf-banner .eb-reason,:root[data-theme="dark"] .eprf-banner .eb-no,:root[data-theme="dark"] .eprf-banner .eb-meta{color:#fecaca}:root[data-theme="dark"] tr.prf-row-eprf>td{background:#2a1111!important}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var ROLE = (localStorage.getItem('ivm_userRole') || '').toLowerCase();
  var VIEW_ROLES = ['procurement', 'management', 'dev', 'warehouse'];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // Bukas na E-PRF = hindi cancelled at may item pang UNSERVED / STAGGERED (huling 60 araw)
  async function openList() {
    try {
      var since = new Date(Date.now() - 60 * 86400000).toISOString();
      var docs = await erpFetch('prf_documents',
        'select=id,prf_no,category,requestor,emergency_reason,emergency_by,emergency_at,emergency_ack_by,emergency_ack_at,date_needed,total_items,created_at,cancelled_at' +
        '&is_emergency=eq.true&cancelled_at=is.null&created_at=gte.' + encodeURIComponent(since) + '&order=created_at.desc&limit=100') || [];
      if (!docs.length) return [];
      var ids = docs.map(function (d) { return d.id; }).join(',');
      var items = await erpFetch('prf_items', 'select=prf_id,status&prf_id=in.(' + ids + ')&limit=5000') || [];
      var openBy = {};
      items.forEach(function (i) { var s = String(i.status || 'UNSERVED').toUpperCase(); if (s === 'UNSERVED' || s === 'STAGGERED') openBy[i.prf_id] = true; });
      return docs.filter(function (d) { return openBy[d.id]; });
    } catch (e) { return []; }   // columns wala pa (hindi pa na-run ang SQL) → walang E-PRF
  }
  window.erpEprfOpenList = openList;

  function fmtDate(iso) { if (!iso) return '—'; var d = new Date(String(iso).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? '—' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
  function ago(ts) { var m = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000)); return m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' hr ago' : Math.round(m / 1440) + ' day(s) ago'; }

  async function render() {
    var host = document.getElementById('eprfBanner');
    if (!host) return;
    var list = await openList();
    if (!list.length) { host.innerHTML = ''; host.style.display = 'none'; return; }
    var canAck = ROLE !== 'warehouse';
    var unack = list.filter(function (d) { return !d.emergency_ack_at; });
    var html = '<div class="eprf-banner' + (unack.length ? '' : ' eb-ok') + '">' +
      '<div class="eb-h"><i class="bi ' + (unack.length ? 'bi-lightning-charge-fill' : 'bi-check-circle-fill') + '"></i>' +
      (unack.length ? unack.length + ' E-PRF na kailangan agad' : list.length + ' E-PRF — acknowledged na, hinihintay pa ang item') +
      '<span class="ms-auto small fw-normal">' + list.length + ' bukas</span></div>';
    list.slice(0, 6).forEach(function (d) {
      html += '<div class="eb-row">' +
        '<span class="prf-eprf-badge"><i class="bi bi-lightning-charge-fill"></i> E-PRF</span>' +
        '<span class="eb-no">' + esc(d.prf_no) + '</span>' +
        '<span class="eb-reason">' + esc(d.emergency_reason || '—') + '</span>' +
        '<span class="eb-meta">' + esc(d.category || '') + ' · ' + (d.total_items || 0) + ' item(s) · kailangan sa <b>' + esc(fmtDate(d.date_needed)) + '</b> · ' + esc(d.emergency_by || '—') + ' · ' + esc(d.emergency_at ? ago(d.emergency_at) : '') + '</span>' +
        (d.emergency_ack_at
          ? '<span class="eb-meta text-success"><i class="bi bi-check-circle-fill"></i> ' + esc(d.emergency_ack_by || '') + '</span>'
          : (canAck ? '<button class="btn btn-sm btn-danger" data-eprf-ack="' + d.id + '"><i class="bi bi-hand-thumbs-up me-1"></i>Acknowledge</button>' : '<span class="prf-eprf-new">WAITING</span>')) +
        '<button class="btn btn-sm btn-outline-secondary" data-eprf-open="' + d.id + '">Open</button></div>';
    });
    if (list.length > 6) html += '<div class="eb-meta pt-2">+ ' + (list.length - 6) + ' pang E-PRF — tingnan sa PRFs tab (filter: E-PRF only).</div>';
    html += '</div>';
    host.innerHTML = html; host.style.display = '';
    host.querySelectorAll('[data-eprf-ack]').forEach(function (b) { b.onclick = function () { ack(b.getAttribute('data-eprf-ack'), b); }; });
    host.querySelectorAll('[data-eprf-open]').forEach(function (b) { b.onclick = function () {
      try { if (typeof rpSwitchTab === 'function') rpSwitchTab('prfs'); } catch (e) {}
      try { var f = document.getElementById('rpPrfFrame'); var go = function () { try { f.contentWindow.viewPrfDetails(Number(b.getAttribute('data-eprf-open'))); } catch (e) {} }; setTimeout(go, 1200); } catch (e) {}
    }; });
  }

  async function ack(id, btn) {
    try {
      if (btn) btn.disabled = true;
      var who = localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || '';
      var res = await fetch(erpUrl('prf_documents?id=eq.' + encodeURIComponent(id)), {
        method: 'PATCH', headers: erpHeaders({ 'Prefer': 'return=representation' }),
        body: JSON.stringify({ emergency_ack_by: who, emergency_ack_at: new Date().toISOString() })
      });
      var out = null; try { out = await res.json(); } catch (e) {}
      if (!res.ok || !out || !out.length) throw new Error(res.ok ? 'hindi pinayagan ng database' : 'HTTP ' + res.status);
      erpShowToast('E-PRF acknowledged — makikita ito ng Warehouse', 'success');
      try { if (window._rp) window._rp.prfsChanged = true; } catch (e) {}
      render();
    } catch (e) { if (btn) btn.disabled = false; erpShowToast('Hindi na-acknowledge: ' + e.message, 'danger'); }
  }

  window.erpEprfRefresh = render;
  function start() {
    if (VIEW_ROLES.indexOf(ROLE) === -1) return;
    render(); setInterval(render, 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) render(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
