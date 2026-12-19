// ============================================================
// GEMCOR ERP — Access Guard (v3 — role-based)
// Warehouse: full access
// Production: restricted to specific pages
// ============================================================

(function() {
  'use strict';

  var RETURN_KEY = 'ivm_erpReturnUrl';
  var MAIN_LOGIN = '../index.html';

  // Management = may-ari ng negosyo: buong access sa lahat ng business pages (puwedeng mag-message, mag-edit, mag-approve).
  // Technical pages (User Management, Supabase Admin, System Health) ay para sa Dev (IT) pa rin.
  // Gusto mo bang ibalik sa view-only? Gawing true ang linyang ito.
  var MANAGEMENT_READ_ONLY = false;

  // Pages na pwedeng i-access ng production users
  var PRODUCTION_ALLOWED = [
    'my-requests.html',
    'new-mrif.html',
    'new-mrs.html',
    'new-mrif-manual.html',
    'chat.html',
    'new-mrs-manual.html',
    'project-costing.html',
    'mrif-budget.html',  // MRIF Material Budget: status of requests, approval requests (approver decides)
    'block-blast.html',  // Break Room (laro)
    'about.html',        // About / FAQs / Process flow
    'sof-tracker.html',  // SOF Tracker (view-only for production)
    'plant-monitor.html', // Catmon Plant Monitoring (Production/Warehouse/Management nag-a-update; iba view-only; import = Warehouse/Management)
    'item-catalog.html', // Item Catalog (read-only: code, description, category, unit)
    'capex.html',        // CAPEX: employee files own request, sees only own (see capex.js)
    'room-reservation.html', // Room Reservation: lahat ng department nakakakita at nakaka-request
    'tickets.html'       // Tickets: report a bug / request a function, sees only own tickets (see tickets.js)
  ];
  
  // ── Department roles (per plant access matrix) ───────────────────────────────
  // Lahat ay may Messaging + (Help: About / Tickets / Break Room). Ang iba ay depende sa departamento.
  var COMMON_PAGES = ['chat.html', 'about.html', 'block-blast.html', 'tickets.html', 'room-reservation.html'];
  var DEPT_PAGES = {
    engineering: ['my-requests.html', 'new-mrif.html', 'new-mrif-manual.html', 'mrif-budget.html', 'item-catalog.html', 'project-costing.html', 'imported-monitor.html', 'capex.html', 'plant-monitor.html'],
    logistics:   ['my-requests.html', 'new-mrif.html', 'new-mrif-manual.html', 'mrif-budget.html', 'item-catalog.html', 'capex.html', 'plant-monitor.html'],
    qc:          ['my-requests.html', 'new-mrif.html', 'new-mrif-manual.html', 'mrif-budget.html', 'new-mrs.html', 'new-mrs-manual.html', 'item-catalog.html', 'capex.html', 'plant-monitor.html'],
    qcas:        ['my-requests.html', 'new-mrif.html', 'new-mrif-manual.html', 'mrif-budget.html', 'new-mrs.html', 'new-mrs-manual.html', 'item-catalog.html', 'capex.html', 'plant-monitor.html'],
    hr:          ['capex.html'],
    gpiivm:      ['item-catalog.html']
  };
  // Mga page na VIEW-ONLY para sa isang department role (hindi sila puwedeng magsulat dito)
  var DEPT_READONLY_PAGES = {
    production:  ['sof-tracker.html'],
    engineering: ['project-costing.html', 'imported-monitor.html']
  };
  var DEPT_HOME = { engineering: 'my-requests.html', logistics: 'my-requests.html', qc: 'my-requests.html', qcas: 'my-requests.html', hr: 'capex.html', gpiivm: 'item-catalog.html' };

  // Procurement / Finance: read-only, specific pages only
  var VIEWER_PAGES = {
    procurement: ['mrr-monitoring.html', 'prf-monitor.html', 'capex.html', 'replenishment.html', 'imported-monitor.html', 'plant-monitor.html', 'item-catalog.html', 'chat.html', 'about.html', 'block-blast.html', 'tickets.html', 'room-reservation.html'],
    finance: ['management-dashboard.html', 'mrif-monitoring.html', 'project-costing.html', 'mrif-budget.html', 'plant-monitor.html', 'scrap-monitor.html', 'fixed-assets.html', 'capex.html', 'item-catalog.html', 'chat.html', 'about.html', 'block-blast.html', 'tickets.html', 'room-reservation.html']
  };
  var VIEWER_HOME = { procurement: 'mrr-monitoring.html', finance: 'mrif-monitoring.html' };

  // Write-actions hidden for read-only roles (matched by onclick text)
  var READONLY_WRITE_FNS = [
    'openTransmittalModal', 'trnReleaseMrr', 'trnReleaseAll', 'trnAddMrr', 'openEditPrfItems', 'openEditPrfNo', 'bulkUpdateStatus',
    'prfSyncAndRecompute', 'savePoEdit', 'openPoEditModal', 'saveEditPrfItems', 'saveEditedPrfNo',
    'prfCancel', 'addEditPrfItem', 'editPrfRemoveItem', 'sofOpenManual', 'sofReleaseItem', 'sofManualSubmit', 'pmOpenImport'
  ];

  function _applyReadOnly(role) {
    try {
      var css = READONLY_WRITE_FNS.map(function(f) {
        return '[onclick*="' + f + '"]';
      }).join(',') + ',.item-select-cb,#selectAllItems,#bulkActionsBar,.bulk-status-btn,.erp-readonly-hide{display:none!important}' +
        '.erp-readonly-badge{position:fixed;right:14px;bottom:14px;z-index:9999;background:#1e3a5f;color:#fff;font:600 12px/1 system-ui,sans-serif;padding:7px 12px;border-radius:20px;opacity:.9;pointer-events:none}';
      if (_getCurrentPage() === 'sof-tracker.html') css += 'a[href="stock-monitor.html"]{display:none!important}';
      // Procurement only needs the PRFs tab of Replenishment (Needs tab = create PRFs → hidden)
      if (_getCurrentPage() === 'replenishment.html') {
        css += '.rp-tabs,#rpTabNeeds,#rpBtnExport{display:none!important}';
        if (location.hash !== '#prfs') { try { history.replaceState(null, '', location.pathname + location.search + '#prfs'); } catch (e) {} }
      }
      var st = document.createElement('style');
      st.id = 'erp-readonly-css';
      st.textContent = css;
      (document.head || document.documentElement).appendChild(st);

      // Block any write request (defense in depth). Read RPCs (POST /rpc/...) and
      // housekeeping tables (notifications / chat / presence / locks) stay allowed.
      var _fetch = window.fetch;
      var SAFE = /\/rest\/v1\/rpc\/(get_|erp_get_|erp_sof_get_|list_|search_|verify_|erp_search)|\/rest\/v1\/messages|notif|alert|chat|presence|heartbeat|avatar|profile|password|setting|log_|erp_doc_open/i;
      window.fetch = function(input, init) {
        try {
          var url = (typeof input === 'string') ? input : (input && input.url) || '';
          var m = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
          // Scrap Monitoring: AR No. is now entered by Warehouse (a full-access role), so no read-only exception is needed here anymore
          var scrapAr = false;
          // CAPEX: an approver's decision is a PATCH on the request + a POST to the approval log (the database enforces the order Dept Manager -> Asset Manager -> Top Management). No create / delete.
          var capexPatch = _getCurrentPage() === 'capex.html' && ((m === 'PATCH' && /\/rest\/v1\/erp_capex_(requests|lines|settings)\?/.test(url)) || (m === 'POST' && /\/rest\/v1\/erp_capex_approvals(\?|$)/.test(url)));
          // ASSET MANAGEMENT: Finance may update asset details (PATCH on erp_items) — no create / delete
          var faPatch = _getCurrentPage() === 'fixed-assets.html' && m === 'PATCH' && /\/rest\/v1\/erp_items\?/.test(url);
          // E-PRF: Procurement (read-only role) may ACKNOWLEDGE an emergency PRF — PATCH on prf_documents with the two ack fields only
          var _body = (init && typeof init.body === 'string') ? init.body : '';
          // MRIF BUDGET: requesters ask for approval and the approver decides (who may decide is checked in the page); plant-monitor comments are open to every role
          var mbWrite = (m === 'POST' || m === 'PATCH') && /\/rest\/v1\/erp_mrif_budget_(requests|log|sof)/.test(url);
          var plantCm = (m === 'POST' || m === 'DELETE') && /\/rest\/v1\/erp_plant_comments/.test(url);
          var eprfAck = m === 'PATCH' && /\/rest\/v1\/prf_documents\?id=eq\./.test(url) && /^\{\s*"emergency_ack_by"\s*:\s*"[^"]*"\s*,\s*"emergency_ack_at"\s*:\s*"[^"]*"\s*\}$/.test(_body);
          // PRF APPROVAL (paperless): a read-only role that is the IVM Head / Plant Manager may sign or reject on PRF Monitor.
          // Only the approval fields of one PRF may be written (never items, quantities or the requestor signature) + the approval log.
          var prfApproval = false;
          if (_getCurrentPage() === 'prf-monitor.html') {
            if (m === 'POST' && /\/rest\/v1\/erp_prf_approvals(\?|$)/.test(url)) prfApproval = true;
            else if (m === 'PATCH' && /\/rest\/v1\/prf_documents\?id=eq\./.test(url)) {
              try {
                var PA_OK = ['head_signature', 'head_approved_at', 'head_approved_by', 'noted_by', 'pm_signature', 'pm_approved_at', 'pm_approved_by', 'approved_by', 'approval_status', 'approval_note', 'rejected_stage', 'approval_decided_at'];
                var pb = JSON.parse(_body || '{}'); var ks = Object.keys(pb);
                prfApproval = ks.length > 0 && ks.every(function(k) { return PA_OK.indexOf(k) !== -1; });
              } catch (pe) { prfApproval = false; }
            }
          }
          // TICKETS: any role may file a ticket and comment (POST only). Status changes (PATCH) are Dev-only and Dev is never read-only on tickets.html.
          // ROOM RESERVATION: read-only roles (Procurement / Finance) may still request a room and cancel their own request
          var rsvWrite = _getCurrentPage() === 'room-reservation.html' && (m === 'POST' || m === 'PATCH') && /\/rest\/v1\/erp_room_reservations/.test(url);
          var ticketPost = m === 'POST' && /\/rest\/v1\/erp_ticket(s|_comments)(\?|$)/.test(url);
          if (m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS' && url.indexOf('/rest/v1/') !== -1 && !SAFE.test(url) && !scrapAr && !capexPatch && !faPatch && !eprfAck && !prfApproval && !mbWrite && !plantCm && !ticketPost && !rsvWrite) {
            console.warn('[ERP Guard] Read-only role blocked ' + m + ' ' + url);
            _viewOnlyToast(role);
            return Promise.resolve(new Response(JSON.stringify({ error: 'Read-only access' }), { status: 403, headers: { 'Content-Type': 'application/json' } }));
          }
        } catch (e) {}
        return _fetch.apply(this, arguments);
      };

      document.addEventListener('DOMContentLoaded', function() {
        var b = document.createElement('div');
        b.className = 'erp-readonly-badge';
        b.textContent = _getCurrentPage() === 'tickets.html' ? role.toUpperCase() + ' · can report & reply only' : (role === 'management' || role === 'dev') ? 'VIEW ONLY · ' + role.toUpperCase() : _getCurrentPage() === 'scrap-monitor.html' ? role.toUpperCase() + ' · VIEW ONLY' : (_getCurrentPage() === 'fixed-assets.html' ? role.toUpperCase() + ' · asset details update only' : _getCurrentPage() === 'capex.html' ? role.toUpperCase() + ' · PRF / PO entry & approval only' : (_getCurrentPage() === 'tickets.html' ? role.toUpperCase() + ' · can report & reply only' : 'READ-ONLY · ' + role.toUpperCase()));
        if (_getCurrentPage() === 'room-reservation.html') b.textContent = role.toUpperCase() + ' · reserve & view';
        document.body.appendChild(b);
      });
    } catch (e) {}
  }

  // ✅ NEW: Admin-only pages
  var ADMIN_ONLY_PAGES = [
    'admin-users.html',
    'warehouse-kpi.html',
    'system-docs.html'
  ];

  // Technical pages: Dev (IT) only. Dev sees every business page VIEW-ONLY; Management has full access (see MANAGEMENT_READ_ONLY).
  var TECH_PAGES = ['admin-users.html', 'admin-supabase.html', 'system-health.html'];
  var ROLE_HOME_G = { procurement: 'mrr-monitoring.html', finance: 'mrif-monitoring.html', production: 'my-requests.html', engineering: 'my-requests.html', logistics: 'my-requests.html', qc: 'my-requests.html', qcas: 'my-requests.html', hr: 'capex.html', gpiivm: 'item-catalog.html', management: 'management-dashboard.html', dev: 'admin-users.html', warehouse: 'management-dashboard.html' };
  function _viewOnlyToast(role) {
    try {
      var t = document.getElementById('erpViewOnlyToast');
      if (!t) {
        t = document.createElement('div'); t.id = 'erpViewOnlyToast';
        t.style.cssText = 'position:fixed;left:50%;bottom:60px;transform:translateX(-50%);z-index:100000;background:#1e3a5f;color:#fff;font:600 13px system-ui,sans-serif;padding:10px 18px;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.25);display:none';
        (document.body || document.documentElement).appendChild(t);
      }
      t.textContent = 'View only — ' + (role ? role.charAt(0).toUpperCase() + role.slice(1) : 'your role') + ' cannot make changes here.';
      t.style.display = 'block'; clearTimeout(t._h); t._h = setTimeout(function () { t.style.display = 'none'; }, 3000);
    } catch (e) {}
  }

  function _redirectToLogin(reason) {
    try {
      sessionStorage.setItem(RETURN_KEY, window.location.href);
    } catch(e) {}
    console.warn('[ERP Guard] Access denied:', reason);
    window.location.replace(MAIN_LOGIN);
  }

  function _getCurrentPage() {
    var path = window.location.pathname;
    return path.substring(path.lastIndexOf('/') + 1);
  }

  function _checkAccess() {
    var role = '';
    var username = '';

    try {
      role = localStorage.getItem('ivm_userRole') || '';
      username = localStorage.getItem('ivm_username') || '';
    } catch(e) {
      _redirectToLogin('localStorage unavailable');
      return;
    }

       if (!username || !role) {
      _redirectToLogin('No session');
      return;
    }

    var currentPage = _getCurrentPage();

    // Technical pages (User Management, Supabase Admin, System Health): Dev (IT) role only
    if (TECH_PAGES.indexOf(currentPage) !== -1 && role !== 'dev') {
      console.warn('[ERP Guard] Technical page blocked for role ' + role);
      window.location.replace(ROLE_HOME_G[role] || MAIN_LOGIN);
      return;
    }
    // Dev: full access on technical pages, view-only on every business page
    if (role === 'dev') {
      if (TECH_PAGES.indexOf(currentPage) === -1 && currentPage !== 'tickets.html') _applyReadOnly('dev');   // Dev manages tickets on tickets.html
      return;
    }
    // Management: every business page. Full access by default (see MANAGEMENT_READ_ONLY above).
    if (role === 'management') {
      if (MANAGEMENT_READ_ONLY) {
        _applyReadOnly('management');
        console.log('[ERP Guard] ✓ Management (view only): ' + currentPage);
      } else {
        console.log('[ERP Guard] ✓ Management (full access): ' + currentPage);
      }
      return;
    }

    // ✅ NEW: Check admin-only pages
    if (ADMIN_ONLY_PAGES.indexOf(currentPage) !== -1) {
      var isAdmin = localStorage.getItem('ivm_isAdmin') === 'true';
      if (!isAdmin) {
        console.warn('[ERP Guard] Admin-only page blocked for non-admin: ' + username);
        window.location.replace('management-dashboard.html');
        return;
      }
      console.log('[ERP Guard] ✓ Admin access granted for ' + username);
      return;
    }

    // Procurement / Finance: read-only, whitelisted pages
    if (VIEWER_PAGES[role]) {
      if (VIEWER_PAGES[role].indexOf(currentPage) !== -1) {
        _applyReadOnly(role);
        console.log('[ERP Guard] ✓ Read-only ' + role + ': ' + currentPage);
        return;
      }
      window.location.replace(VIEWER_HOME[role]);
      return;
    }

    // Warehouse: full access
    if (role === 'warehouse') {
      console.log('[ERP Guard] ✓ Warehouse access for ' + username);
      return;
    }

       // Production: only whitelisted pages
      // Production: only whitelisted pages
  if (role === 'production') {
    if (PRODUCTION_ALLOWED.indexOf(currentPage) !== -1) {
      // SOF Tracker is view-only for production: hides Manual Allocate / Release and blocks writes on this page
      if (DEPT_READONLY_PAGES.production.indexOf(currentPage) !== -1) _applyReadOnly('production');   // plant-monitor: Production ang nag-a-update ng sarili nilang department
      console.log('[ERP Guard] ✓ Production access: ' + currentPage);
      return;
    }
    // Redirect production to their home page
    console.warn('[ERP Guard] Production not allowed on ' + currentPage + ' — redirecting to My Requests');
    window.location.replace('my-requests.html');
    return;
  }

  // Engineering / Logistics / QC / QCAS / HR / GPI-IVM: whitelisted pages only (Production-style)
  if (DEPT_PAGES[role]) {
    if (DEPT_PAGES[role].concat(COMMON_PAGES).indexOf(currentPage) !== -1) {
      if ((DEPT_READONLY_PAGES[role] || []).indexOf(currentPage) !== -1) _applyReadOnly(role);
      console.log('[ERP Guard] ✓ ' + role + ' access: ' + currentPage);
      return;
    }
    console.warn('[ERP Guard] ' + role + ' not allowed on ' + currentPage + ' — redirecting home');
    window.location.replace(DEPT_HOME[role]);
    return;
  }

  _redirectToLogin('Unknown role: ' + role);
}  // ✅ IDINAGDAG — closing brace para sa _checkAccess() function

  _checkAccess();
})();
