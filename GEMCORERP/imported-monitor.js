// ============================================================
// GEMCOR ERP — Imported Items Monitor
// Source: v_imported_mrr_lines (MRRs flagged origin=IMPORTED)
//         v_item_movements   (In/Out ledger), erp_items (on-hand)
// Run imported-origin.sql in Supabase first.
// ============================================================
var _im = { lines: [], moves: {}, items: {}, rows: [], open: {} };

document.addEventListener('DOMContentLoaded', function () { imHealth(); imLoad(); });

async function imHealth() {
  var t = document.getElementById('erpHealthText'), b = document.getElementById('erpHealthBadge');
  if (!b || typeof erpHealthCheck !== 'function') return;
  var d = b.querySelector('.dot');
  try { var r = await erpHealthCheck(); d.className = 'dot ' + (r.success ? 'dot-ok' : 'dot-error'); t.textContent = r.success ? 'Connected (' + r.latency + 'ms)' : 'Offline'; }
  catch (e) { d.className = 'dot dot-error'; t.textContent = 'Error'; }
}

function imN(v) { var n = Number(v || 0); return n.toLocaleString(undefined, { maximumFractionDigits: 2 }); }
function imE(s) { return (window.erpEsc ? erpEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; })); }
function imD(s) { return s ? String(s).slice(0, 10) : '—'; }

async function imLoad() {
  var body = document.getElementById('imBody');
  body.innerHTML = '<tr><td colspan="9" class="erp-empty">Loading...</td></tr>';
  try {
    var lines = await erpFetchAll('v_imported_mrr_lines', 'select=*&order=receiving_date.asc,mrr_no.asc,line_no.asc');
    _im.lines = lines || [];
    var codes = Array.from(new Set(_im.lines.map(function (l) { return l.item_code; }).filter(Boolean)));
    _im.items = {}; _im.moves = {};
    for (var i = 0; i < codes.length; i += 40) {
      var list = codes.slice(i, i + 40).map(function (c) { return '"' + String(c).replace(/"/g, '') + '"'; });
      var inList = encodeURIComponent('(' + list.join(',') + ')');
      var res = await Promise.all([
        erpFetchAll('erp_items', 'select=item_code,description,base_unit,on_hand&item_code=in.' + inList),
        erpFetchAll('v_item_movements', 'select=item_code,transaction_date,direction,transaction_type,reference_doc,qty_in,qty_out&item_code=in.' + inList + '&order=transaction_date.asc')
      ]);
      (res[0] || []).forEach(function (r) { _im.items[r.item_code] = r; });
      (res[1] || []).forEach(function (m) { (_im.moves[m.item_code] = _im.moves[m.item_code] || []).push(m); });
    }
    imBuild(); imRender();
  } catch (e) {
    console.error('[imLoad]', e);
    var hint = /v_imported_mrr_lines|42P01|PGRST205|404/.test(String(e.message)) ? ' — run imported-origin.sql in Supabase SQL Editor first.' : '';
    body.innerHTML = '<tr><td colspan="9" class="erp-empty text-danger"><i class="bi bi-exclamation-triangle-fill me-2"></i>Failed: ' + imE(e.message) + imE(hint) + '</td></tr>';
  }
}

function imBuild() {
  var by = {};
  _im.lines.forEach(function (l) {
    var r = by[l.item_code] = by[l.item_code] || { code: l.item_code, desc: l.description, unit: l.unit, first: null, vendors: {}, docs: {}, inQty: 0, recv: [] };
    var d = l.receiving_date || '';
    if (!r.first || (d && d < r.first)) r.first = d;
    if (l.vendor) r.vendors[l.vendor] = 1;
    r.docs[l.mrr_no] = 1;
    r.inQty += Number(l.received_qty || 0);
    r.recv.push(l);
  });
  _im.rows = Object.keys(by).map(function (c) {
    var r = by[c], it = _im.items[c] || {};
    r.desc = it.description || r.desc; r.unit = it.base_unit || r.unit;
    r.onHand = Number(it.on_hand || 0);
    var cutoff = r.first ? r.first.slice(0, 10) : '';
    r.outs = (_im.moves[c] || []).filter(function (m) { return Number(m.qty_out || 0) > 0 && String(m.transaction_date || '').slice(0, 10) >= cutoff; });
    r.outQty = r.outs.reduce(function (a, m) { return a + Number(m.qty_out || 0); }, 0);
    r.lastOut = r.outs.length ? r.outs[r.outs.length - 1].transaction_date : null;
    return r;
  });
  _im.rows.sort(function (a, b) { return String(b.first || '').localeCompare(String(a.first || '')); });
}

function imFiltered() {
  var q = (document.getElementById('imSearch').value || '').toLowerCase().trim();
  var st = document.getElementById('imStock').value, f = document.getElementById('imFrom').value, t = document.getElementById('imTo').value;
  return _im.rows.filter(function (r) {
    if (q) {
      var hay = [r.code, r.desc, Object.keys(r.vendors).join(' '), Object.keys(r.docs).join(' ')].join(' ').toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    if (st === 'has' && !(r.onHand > 0)) return false;
    if (st === 'zero' && r.onHand > 0) return false;
    var fd = (r.first || '').slice(0, 10);
    if (f && fd < f) return false;
    if (t && fd > t) return false;
    return true;
  });
}

function imRender() {
  var rows = imFiltered(), body = document.getElementById('imBody');
  var docs = {}, tin = 0, tout = 0, ton = 0;
  rows.forEach(function (r) { Object.keys(r.docs).forEach(function (d) { docs[d] = 1; }); tin += r.inQty; tout += r.outQty; ton += r.onHand; });
  document.getElementById('imKpiItems').textContent = imN(rows.length);
  document.getElementById('imKpiDocs').textContent = imN(Object.keys(docs).length);
  document.getElementById('imKpiIn').textContent = imN(tin);
  document.getElementById('imKpiOut').textContent = imN(tout);
  document.getElementById('imKpiOn').textContent = imN(ton);
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="9" class="erp-empty">' + (_im.rows.length ? 'No items match the filters.' : 'No imported MRRs yet. Create an MRR and choose <b>Imported</b> under Origin of Goods.') + '</td></tr>';
    return;
  }
  body.innerHTML = rows.map(function (r, i) {
    var open = !!_im.open[r.code];
    return '<tr class="im-row" onclick="imToggle(\'' + String(r.code).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + '\')">' +
      '<td class="im-code">' + imE(r.code) + '</td><td>' + imE(r.desc || '—') + '</td><td>' + imE(r.unit || '') + '</td>' +
      '<td>' + imD(r.first) + '</td><td>' + imE(Object.keys(r.vendors).join(', ') || '—') + '</td>' +
      '<td class="im-num im-in">' + imN(r.inQty) + '</td><td class="im-num im-out">' + imN(r.outQty) + '</td>' +
      '<td class="im-num"><b>' + imN(r.onHand) + '</b></td><td>' + imD(r.lastOut) + '</td></tr>' +
      (open ? imDetail(r) : '');
  }).join('');
}

function imToggle(code) { _im.open[code] = !_im.open[code]; imRender(); }

function imDetail(r) {
  var inRows = r.recv.map(function (l) {
    return '<tr><td>' + imD(l.receiving_date) + '</td><td>' + imE(l.mrr_no) + '</td><td>' + imE(l.vendor || '') + '</td><td>' + imE(l.dr_no || '') + '</td><td>' + imE(l.po_no || '') + '</td><td class="im-num im-in">' + imN(l.received_qty) + '</td></tr>';
  }).join('');
  var outRows = r.outs.slice().reverse().map(function (m) {
    return '<tr><td>' + imD(m.transaction_date) + '</td><td>' + imE(m.transaction_type || m.direction || '') + '</td><td>' + imE(window.erpDisplayText ? erpDisplayText(m.reference_doc) : m.reference_doc) + '</td><td class="im-num im-out">' + imN(m.qty_out) + '</td></tr>';
  }).join('');
  return '<tr class="im-detail"><td colspan="9"><div class="row g-3">' +
    '<div class="col-lg-7"><div class="im-sub">Imported receipts (In)</div><table class="table table-sm mb-0"><thead><tr><th>Date</th><th>MRR</th><th>Vendor</th><th>DR/SI</th><th>PO</th><th class="im-num">Qty</th></tr></thead><tbody>' + inRows + '</tbody></table></div>' +
    '<div class="col-lg-5"><div class="im-sub">Issues since first import (Out)</div>' +
    (outRows ? '<table class="table table-sm mb-0"><thead><tr><th>Date</th><th>Type</th><th>Doc</th><th class="im-num">Qty</th></tr></thead><tbody>' + outRows + '</tbody></table>' : '<div class="text-muted small">No issues yet.</div>') +
    '<div class="mt-2"><a href="item-in-out.html?code=' + encodeURIComponent(r.code) + '">Full movement history <i class="bi bi-box-arrow-up-right"></i></a></div></div>' +
    '</div></td></tr>';
}

function imExport() {
  var rows = imFiltered();
  var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
  var out = [['Item Code', 'Description', 'Unit', 'First Received', 'Vendors', 'MRRs', 'Imported In', 'Out', 'On-hand', 'Last Out'].map(q).join(',')];
  rows.forEach(function (r) { out.push([r.code, r.desc, r.unit, imD(r.first), Object.keys(r.vendors).join('; '), Object.keys(r.docs).join('; '), r.inQty, r.outQty, r.onHand, imD(r.lastOut)].map(q).join(',')); });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + out.join('\r\n')], { type: 'text/csv' }));
  a.download = 'imported-items-' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
}
