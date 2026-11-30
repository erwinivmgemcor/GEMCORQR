// ============================================================
// GEMCOR ERP — Report a problem / Request  (v1.0)
// Isang maliit na tab sa gilid ng bawat page + ang "New Ticket" form.
// Nilo-load ng erp-nav.js (kaya nasa lahat ng page) at ng tickets.html.
// Isinusulat lang sa erp_tickets (tickets.sql). Hindi ginagalaw ang kahit anong business data.
// ============================================================
(function () {
  'use strict';
  if (window.ErpReport) return;

  var TYPES = [
    { k: 'BUG',      t: 'Bug / may mali',  d: 'May hindi gumagana o mali ang lumabas', i: 'bi-bug',             c: '#dc2626' },
    { k: 'FEATURE',  t: 'Bagong function', d: 'Gusto kong idagdag o baguhin',           i: 'bi-lightbulb',       c: '#2563eb' },
    { k: 'QUESTION', t: 'Tanong',          d: 'Paano gamitin / hindi ko maintindihan',  i: 'bi-question-circle', c: '#7c3aed' }
  ];
  var PRIORITIES = [
    { k: 'LOW',    t: 'Low — kaya pang maghintay' },
    { k: 'NORMAL', t: 'Normal' },
    { k: 'URGENT', t: 'Urgent — nahihinto ang trabaho' }
  ];

  function ls(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function $(id) { return document.getElementById(id); }
  function session() { return { user: ls('ivm_username'), full: ls('ivm_userFullname') || ls('ivm_username'), role: ls('ivm_userRole') }; }
  function curFile() { var p = location.pathname; return p.substring(p.lastIndexOf('/') + 1) || 'index.html'; }
  function curTitle() { return String(document.title || '').replace(/^GEMCOR ERP\s*[—–-]\s*/i, '').trim(); }

  function browserInfo() {
    var ua = navigator.userAgent || '', b = 'Browser', m;
    if ((m = ua.match(/Edg\/(\d+)/))) b = 'Edge ' + m[1];
    else if ((m = ua.match(/OPR\/(\d+)/))) b = 'Opera ' + m[1];
    else if ((m = ua.match(/Firefox\/(\d+)/))) b = 'Firefox ' + m[1];
    else if ((m = ua.match(/(?:Chrome|CriOS)\/(\d+)/))) b = 'Chrome ' + m[1];
    else if ((m = ua.match(/Version\/(\d+).*Safari/))) b = 'Safari ' + m[1];
    var os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iOS/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
    var pwa = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) ? ' · installed app' : '';
    return b + (os ? ' · ' + os : '') + ' · ' + window.innerWidth + '×' + window.innerHeight + pwa;
  }

  var state = { built: false, busy: false, done: false };

  function css() {
    if ($('erpReportCss')) return;
    var st = document.createElement('style'); st.id = 'erpReportCss';
    st.textContent =
      '#erpReportTab{position:fixed;right:0;top:46%;z-index:8000;background:#1e3a5f;color:#fff;border:0;border-radius:10px 0 0 10px;padding:12px 7px;font:700 12px/1 system-ui,sans-serif;letter-spacing:.06em;cursor:pointer;writing-mode:vertical-rl;box-shadow:-2px 2px 10px rgba(15,23,42,.25);opacity:.88;transition:opacity .15s,padding .15s}' +
      '#erpReportTab:hover,#erpReportTab:focus-visible{opacity:1;padding-right:11px}#erpReportTab i{margin-bottom:6px}' +
      '@media print{#erpReportTab,#erpReportOv{display:none!important}}' +
      '@media (max-width:640px){#erpReportTab{top:auto;bottom:74px;writing-mode:horizontal-tb;border-radius:20px 0 0 20px;padding:9px 12px 9px 14px}#erpReportTab i{margin:0 6px 0 0}}' +
      '#erpReportOv{position:fixed;inset:0;z-index:100001;background:rgba(15,23,42,.55);display:none;align-items:flex-start;justify-content:center;padding:4vh 12px;overflow:auto}' +
      '#erpReportOv.open{display:flex}' +
      '.erpr-box{background:#fff;border-radius:16px;width:100%;max-width:560px;box-shadow:0 24px 60px rgba(15,23,42,.35);font-family:Inter,system-ui,sans-serif;color:#0f172a}' +
      '.erpr-h{display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid #e5eaf2}' +
      '.erpr-h b{font-size:1.05rem}.erpr-x{border:0;background:none;font-size:1.4rem;line-height:1;color:#64748b;cursor:pointer}' +
      '.erpr-b{padding:18px 20px}.erpr-f{display:flex;justify-content:flex-end;gap:10px;padding:14px 20px;border-top:1px solid #e5eaf2;background:#f8fafc;border-radius:0 0 16px 16px}' +
      '.erpr-l{display:block;font-size:.78rem;font-weight:700;color:#475569;margin:14px 0 5px;text-transform:uppercase;letter-spacing:.04em}.erpr-l:first-child{margin-top:0}' +
      '.erpr-types{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}@media(max-width:480px){.erpr-types{grid-template-columns:1fr}}' +
      '.erpr-type{border:2px solid #e5eaf2;border-radius:12px;padding:10px;cursor:pointer;display:block;transition:border-color .12s,background .12s}' +
      '.erpr-type input{position:absolute;opacity:0;pointer-events:none}.erpr-type i{font-size:1.25rem}.erpr-type b{display:block;font-size:.86rem;margin-top:2px}.erpr-type small{display:block;color:#64748b;font-size:.72rem;line-height:1.25;margin-top:2px}' +
      '.erpr-type.on{border-color:#1e3a5f;background:#eef4ff}' +
      '.erpr-in{width:100%;border:1px solid #cbd5e1;border-radius:10px;padding:9px 12px;font:inherit;font-size:.92rem;background:#fff;color:#0f172a}.erpr-in:focus{outline:0;border-color:#1e3a5f;box-shadow:0 0 0 3px rgba(30,58,95,.15)}' +
      'textarea.erpr-in{min-height:120px;resize:vertical}' +
      '.erpr-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}@media(max-width:480px){.erpr-row{grid-template-columns:1fr}}' +
      '.erpr-auto{margin-top:14px;padding:9px 12px;background:#f1f5f9;border-radius:10px;font-size:.75rem;color:#475569;line-height:1.5}' +
      '.erpr-warn{margin-top:10px;font-size:.76rem;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:8px 12px}' +
      '.erpr-err{margin-top:10px;font-size:.82rem;color:#991b1b;background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:8px 12px;display:none}' +
      '.erpr-btn{border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:10px;padding:9px 18px;font:600 .88rem system-ui,sans-serif;cursor:pointer;text-decoration:none;display:inline-block}' +
      '.erpr-btn.p{background:#1e3a5f;border-color:#1e3a5f;color:#fff}.erpr-btn:disabled{opacity:.55;cursor:wait}' +
      '.erpr-ok{text-align:center;padding:26px 10px}.erpr-ok i{font-size:3rem;color:#16a34a}.erpr-ok .no{font-size:1.5rem;font-weight:800;color:#1e3a5f;margin:6px 0}';
    document.head.appendChild(st);
  }

  function build() {
    if (state.built) return; state.built = true; css();
    var ov = document.createElement('div'); ov.id = 'erpReportOv';
    ov.innerHTML =
      '<div class="erpr-box" role="dialog" aria-modal="true" aria-labelledby="erprTitle">' +
        '<div class="erpr-h"><b id="erprTitle"><i class="bi bi-life-preserver me-2"></i>Report a problem / Request</b><button class="erpr-x" type="button" id="erprX" aria-label="Close">&times;</button></div>' +
        '<div id="erprBody"></div>' +
      '</div>';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) tryClose(); });
    $('erprX').addEventListener('click', tryClose);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && ov.classList.contains('open')) tryClose(); });
  }

  function dirty() { var t = $('erprTitleIn'), d = $('erprDesc'); return !state.done && ((t && t.value.trim()) || (d && d.value.trim())); }
  function tryClose() { if (dirty() && !confirm('May laman pa ang form. Isara at itapon?')) return; close(); }
  function close() { var ov = $('erpReportOv'); if (ov) ov.classList.remove('open'); }

  function open(opts) {
    opts = opts || {};
    var s = session(); if (!s.user) return;
    build(); state.done = false; state.busy = false;
    var page = opts.page || curFile(), pt = opts.pageTitle || curTitle();
    $('erprBody').innerHTML =
      '<div class="erpr-b">' +
        '<label class="erpr-l">Ano ito?</label>' +
        '<div class="erpr-types" id="erprTypes">' + TYPES.map(function (t, i) {
          return '<label class="erpr-type' + (i === 0 ? ' on' : '') + '"><input type="radio" name="erprType" value="' + t.k + '"' + (i === 0 ? ' checked' : '') + '>' +
            '<i class="bi ' + t.i + '" style="color:' + t.c + '"></i><b>' + esc(t.t) + '</b><small>' + esc(t.d) + '</small></label>';
        }).join('') + '</div>' +
        '<label class="erpr-l" for="erprTitleIn">Title</label>' +
        '<input class="erpr-in" id="erprTitleIn" maxlength="150" placeholder="Maikling buod (hal. Mali ang total sa Stock Monitor)">' +
        '<label class="erpr-l" for="erprDesc">Description</label>' +
        '<textarea class="erpr-in" id="erprDesc" placeholder="Ano ang ginawa mo, ano ang inaasahan mo, at ano ang nangyari? Para sa bagong function: ano ang kailangan at bakit?"></textarea>' +
        '<div class="erpr-row">' +
          '<div><label class="erpr-l" for="erprPrio">Priority</label><select class="erpr-in" id="erprPrio">' +
            PRIORITIES.map(function (p) { return '<option value="' + p.k + '"' + (p.k === 'NORMAL' ? ' selected' : '') + '>' + esc(p.t) + '</option>'; }).join('') + '</select></div>' +
          '<div><label class="erpr-l" for="erprPage">Page / saan nangyari</label><input class="erpr-in" id="erprPage" maxlength="80" value="' + esc(page) + '"></div>' +
        '</div>' +
        '<div class="erpr-auto"><b>Awtomatikong nakukuha:</b> ' + esc(s.full) + ' (' + esc(s.role) + ') · ' + esc(pt || page) + '<br>' + esc(browserInfo()) + '</div>' +
        '<div class="erpr-warn"><i class="bi bi-shield-exclamation me-1"></i>Huwag maglagay ng password o sensitibong impormasyon sa ticket.</div>' +
        '<div class="erpr-err" id="erprErr"></div>' +
      '</div>' +
      '<div class="erpr-f"><button class="erpr-btn" type="button" id="erprCancel">Cancel</button><button class="erpr-btn p" type="button" id="erprSend"><i class="bi bi-send me-1"></i>Submit ticket</button></div>';
    $('erprTypes').addEventListener('change', function () {
      Array.prototype.forEach.call(document.querySelectorAll('#erprTypes .erpr-type'), function (l) { l.classList.toggle('on', l.querySelector('input').checked); });
    });
    $('erprCancel').addEventListener('click', tryClose);
    $('erprSend').addEventListener('click', submit);
    $('erpReportOv').classList.add('open');
    setTimeout(function () { var t = $('erprTitleIn'); if (t) t.focus(); }, 50);
  }

  function showErr(m) { var e = $('erprErr'); if (!e) return; e.textContent = m; e.style.display = m ? 'block' : 'none'; }

  async function submit() {
    if (state.busy) return;
    var s = session(), title = $('erprTitleIn').value.trim(), desc = $('erprDesc').value.trim();
    var typeEl = document.querySelector('input[name="erprType"]:checked');
    if (title.length < 3) { showErr('Lagyan ng title (kahit 3 letra).'); $('erprTitleIn').focus(); return; }
    if (desc.length < 5) { showErr('Ilarawan sandali ang nangyari o ang kailangan.'); $('erprDesc').focus(); return; }
    showErr('');
    state.busy = true; var btn = $('erprSend'); btn.disabled = true; btn.innerHTML = 'Sending…';
    var body = {
      type: typeEl ? typeEl.value : 'BUG', title: title, description: desc, priority: $('erprPrio').value,
      page: ($('erprPage').value.trim() || curFile()).slice(0, 80), page_title: curTitle().slice(0, 120), browser: browserInfo().slice(0, 200),
      app_version: (typeof ERP_APP_VERSION !== 'undefined') ? String(ERP_APP_VERSION) : null,
      created_by: s.user, created_by_name: s.full, created_role: s.role
    };
    try {
      var rows = await erpFetch('erp_tickets', '', { method: 'POST', body: body });
      var t = (rows && rows[0]) || {};
      state.done = true;
      $('erprBody').innerHTML =
        '<div class="erpr-b"><div class="erpr-ok"><i class="bi bi-check-circle-fill"></i><div class="no">' + esc(t.ticket_no || 'Ticket created') + '</div>' +
        '<div class="text-muted" style="color:#64748b">Natanggap na ng Dev. Makikita mo ang status at ang sagot sa <b>Tickets</b> page, at may notification ka kapag may update.</div></div></div>' +
        '<div class="erpr-f"><button class="erpr-btn" type="button" id="erprDone">Close</button><a class="erpr-btn p" href="tickets.html' + (t.ticket_no ? '#' + encodeURIComponent(t.ticket_no) : '') + '">Open ticket</a></div>';
      $('erprDone').addEventListener('click', close);
      try { if (typeof window.ErpReport.onCreated === 'function') window.ErpReport.onCreated(t); } catch (e) {}
    } catch (e) {
      var msg = String((e && e.message) || e);
      if (/42P01|PGRST205|erp_tickets.*(does not exist|schema cache)/i.test(msg)) msg = 'Hindi pa naka-install ang ticketing sa database. Sabihan ang Dev na patakbuhin ang tickets.sql.';
      else if (/403|401|Read-only/i.test(msg)) msg = 'Hindi pinayagan ang pag-save (permission). Subukan ulit o sabihan ang Dev.';
      else msg = 'Hindi na-submit: ' + msg.replace(/^ERP API erp_tickets failed:\s*/, '').slice(0, 220);
      showErr(msg); state.busy = false; btn.disabled = false; btn.innerHTML = '<i class="bi bi-send me-1"></i>Submit ticket';
    }
  }

  function addTab() {
    if (!session().user || !session().role) return;
    if ($('erpReportTab')) return;
    var f = curFile();
    if (/^(login|index|offline|tickets)\.html$/i.test(f) || f === '' || f === 'form.html') return;
    css();
    var b = document.createElement('button'); b.id = 'erpReportTab'; b.type = 'button';
    b.title = 'Report a problem o mag-request ng bagong function';
    b.innerHTML = '<i class="bi bi-life-preserver"></i>REPORT';
    b.addEventListener('click', function () { open(); });
    document.body.appendChild(b);
  }

  window.ErpReport = { open: open, close: close, onCreated: null, types: TYPES };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addTab); else addTab();
})();
