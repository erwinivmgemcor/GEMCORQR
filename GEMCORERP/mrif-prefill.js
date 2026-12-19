// ============================================================
// GEMCOR ERP — MRIF prefill from the SOF Tracker (v1.0 · CL-020)
// The SOF Tracker stores the selected items + SOF details in sessionStorage and opens
//   new-mrif.html          (SOF has a JO No.)  or
//   new-mrif-manual.html   (no JO No.)
// This file runs on both pages, fills the form, and leaves the final check + Submit to the requestor.
// Nothing is created here: the MRIF is only created when the requestor presses Submit.
// ============================================================
(function () {
  'use strict';
  var KEY = 'erp_mrif_prefill';
  var MAX_AGE_MS = 30 * 60 * 1000;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(m, t) { if (typeof window.erpShowToast === 'function') window.erpShowToast(m, t || 'info'); }
  function $(id) { return document.getElementById(id); }

  function read() {
    var p = null;
    try { var raw = sessionStorage.getItem(KEY); if (raw) p = JSON.parse(raw); sessionStorage.removeItem(KEY); } catch (e) { return null; }   // one use only: a refresh will not add the items twice
    if (!p || !p.items || !p.items.length) return null;
    if (Date.now() - (p.ts || 0) > MAX_AGE_MS) return null;
    return p;
  }

  function setUnit(sel, unit) {
    if (!sel || !unit) return;
    var u = String(unit).toUpperCase(), found = false;
    for (var i = 0; i < sel.options.length; i++) { if (String(sel.options[i].value).toUpperCase() === u) { sel.value = sel.options[i].value; found = true; break; } }
    if (!found) { var o = document.createElement('option'); o.value = unit; o.textContent = unit; sel.appendChild(o); sel.value = unit; }
  }

  function addRows(items) {
    items.forEach(function (it) {
      window.addItemRow({ noFocus: true });
      var rows = document.querySelectorAll('.erp-item-row'), row = rows[rows.length - 1], idx = rows.length - 1;
      row.querySelector('.item-code-input').value = it.code || '';
      row.querySelector('.item-desc-input').value = it.description || '';
      var q = row.querySelector('.item-qty-input'); q.value = it.qty;
      if (it.maxQty) q.title = 'Natitirang allocation sa SOF: ' + it.maxQty;
      setUnit(row.querySelector('.item-unit-input'), it.unit);
      if (window._mrifState && _mrifState.items && _mrifState.items[idx]) {
        _mrifState.items[idx].code = it.code || ''; _mrifState.items[idx].description = it.description || '';
        _mrifState.items[idx].qty = it.qty; _mrifState.items[idx].unit = it.unit || 'PIECE';
      }
      if (window.erpStockAlerts && erpStockAlerts.noteRow) { try { erpStockAlerts.noteRow(row); } catch (e) {} }
    });
  }

  function banner(p, extra) {
    var host = document.querySelector('.erp-container') || document.body;
    var d = document.createElement('div');
    d.className = 'alert alert-info py-2 mb-3';
    d.innerHTML = '<i class="bi bi-lightning-charge-fill me-1"></i><b>Galing sa SOF Tracker</b> — SOF# <b>' + esc(p.sofNo) + '</b>' + (p.clientName ? ' · ' + esc(p.clientName) : '') +
      '<br><span class="small">' + p.items.length + ' item(s) ang naka-fill na (quantity = natitirang allocation). <b>I-check ang quantity</b>, alisin ang hindi kailangan, tapos i-Submit.' + (extra ? ' ' + extra : '') + '</span>';
    host.insertBefore(d, host.children.length > 1 ? host.children[1] : host.firstChild);
  }

  async function run() {
    var isJoPage = typeof window.lookupJoNo === 'function';
    if (typeof window.addItemRow !== 'function') return;
    var p = read(); if (!p) return;
    var extra = '';
    if (isJoPage) {
      $('mrifJoNo').value = p.joNo || '';
      if (p.joNo) {
        await window.lookupJoNo();
        if (!(window._mrifState && _mrifState.joNo)) extra = '<span class="text-danger">Hindi nahanap ang JO No. — ilagay ito at i-lookup ulit.</span>';
      }
    } else {
      var set = function (id, v) { var e = $(id); if (e && v) e.value = v; };
      set('mrifJoNo', p.joNo); set('mrifSofNo', p.sofNo); set('mrifClientName', p.clientName); set('mrifProject', p.project);
    }
    addRows(p.items);
    banner(p, extra);
    toast(p.items.length + ' item(s) galing sa SOF Tracker', 'success');
  }

  window.ErpMrifPrefill = { run: run };
  // the page's own scripts initialise first (they are listed before this file)
  document.addEventListener('DOMContentLoaded', function () { setTimeout(function () { run().catch(function (e) { console.warn('[MRIF prefill]', e); }); }, 350); });
})();
