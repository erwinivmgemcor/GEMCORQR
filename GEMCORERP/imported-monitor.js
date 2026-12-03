// ============================================================
// GEMCOR ERP — Imported Items Monitor
// Source: v_imported_mrr_lines (MRRs flagged origin=IMPORTED)
//         v_item_movements   (In/Out ledger), erp_items (on-hand)
// Run imported-origin.sql in Supabase first.
// ============================================================
var _im = { lines: [], moves: {}, items: {}, rows: [], open: {} };

document.addEventListener('DOMContentLoaded', function () { imHealth(); w2Load(); });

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


// ============================================================
// IMPORTED STOCK — Warehouse 2 -> Warehouse 1 -> MRIF
//   erp_import_lines (delivered) · erp_import_pullouts (transfers Whse2->Whse1, record only)
//   Used via MRIF is AUTOMATIC (derived from erp_items.on_hand: normal first, then imported)
// Run imported-stock.sql then imported-usage.sql.
// ============================================================
var _w2 = { lines: [], pulls: [], items: {}, issues: {}, open: {} };

function imTab(t) {
  var w = t === 'w2';
  document.getElementById('imPaneW2').classList.toggle('d-none', !w);
  document.getElementById('imPaneMrr').classList.toggle('d-none', w);
  document.getElementById('imTabW2').classList.toggle('active', w);
  document.getElementById('imTabMrr').classList.toggle('active', !w);
  _im.tab = t;
  if (!w && !_im.mrrLoaded) { _im.mrrLoaded = true; imLoad(); }
}
function imRefreshAll() { if (_im.tab === 'mrr') imLoad(); else w2Load(); }
function imExportActive() { if (_im.tab === 'mrr') imExport(); else w2Export(); }

async function w2Load() {
  var body = document.getElementById('w2Body');
  body.innerHTML = '<tr><td colspan="13" class="erp-empty">Loading...</td></tr>';
  try {
    var r = await Promise.all([
      erpFetchAll('erp_import_lines', 'select=*&order=date_delivered.asc,po_no.asc,item_code.asc'),
      erpFetchAll('erp_import_pullouts', 'select=*&order=pullout_date.asc,id.asc')
    ]);
    _w2.lines = r[0] || []; _w2.pulls = r[1] || [];
    var codes = Array.from(new Set(_w2.lines.map(function (l) { return l.item_code; })));
    _w2.items = {}; _w2.issues = {};
    for (var i = 0; i < codes.length; i += 40) {
      var inList = encodeURIComponent('(' + codes.slice(i, i + 40).map(function (c) { return '"' + String(c).replace(/"/g, '') + '"'; }).join(',') + ')');
      var res = await Promise.all([
        erpFetchAll('erp_items', 'select=item_code,on_hand,base_unit&item_code=in.' + inList),
        erpFetchAll('v_item_movements', 'select=item_code,transaction_date,transaction_type,reference_doc,qty_out&qty_out=gt.0&item_code=in.' + inList + '&order=transaction_date.desc&limit=2000').catch(function () { return []; })
      ]);
      (res[0] || []).forEach(function (x) { _w2.items[x.item_code] = x; });
      (res[1] || []).forEach(function (m) { (_w2.issues[m.item_code] = _w2.issues[m.item_code] || []).push(m); });
    }
    var byP = {};
    _w2.pulls.forEach(function (p) { (byP[p.line_id] = byP[p.line_id] || []).push(p); });
    var sum = function (a) { return a.reduce(function (s, x) { return s + Number(x.qty || 0); }, 0); };

    // Per item: system on-hand (in the line UOM) = normal + imported remaining.
    // Normal stock is used first; imported is consumed only once on-hand < total imported delivered.
    // imported used (item) = max(0, delivered_total - on_hand), spread over lots oldest first (FIFO).
    var perItem = {};
    _w2.lines.forEach(function (l) { (perItem[l.item_code] = perItem[l.item_code] || []).push(l); });
    Object.keys(perItem).forEach(function (code) {
      var lines = perItem[code], it = _w2.items[code];
      var mm = Number(lines[0].unit_mm || 0), known = !!it;
      var onHand = known ? Number(it.on_hand || 0) : 0;
      if (known && mm && String(it.base_unit || '').toUpperCase() === 'MM') onHand = onHand / mm;   // item already kept in mm
      var D = lines.reduce(function (s, l) { return s + Number(l.delivered_qty || 0); }, 0);
      var usedLeft = known ? Math.min(D, Math.max(0, D - onHand)) : 0;
      var normal = known ? Math.max(0, onHand - D) : 0;
      lines.forEach(function (l) {
        l.pulls = byP[l.id] || [];
        l.dq = Number(l.delivered_qty || 0);
        l.tr = sum(l.pulls);
        l.used = Math.min(l.dq, usedLeft); usedLeft -= l.used;
        l.known = known; l.itemOnHand = onHand; l.normal = normal;
        l.wh2 = l.dq - l.tr;
        l.wh1 = l.tr - l.used;
        l.rem = l.dq - l.used;
        l.unitCost = l.dq > 0 ? Number(l.total_cost || 0) / l.dq : 0;
        l.remValue = l.rem * l.unitCost;
        l.mrifs = (_w2.issues[code] || []).filter(function (m) { return !l.date_delivered || String(m.transaction_date || '').slice(0, 10) >= String(l.date_delivered).slice(0, 10); });
      });
    });
    var pos = Array.from(new Set(_w2.lines.map(function (l) { return l.po_no; })));
    var sel = document.getElementById('w2Po'), cur = sel.value;
    sel.innerHTML = '<option value="">All POs</option>' + pos.map(function (p) { return '<option>' + imE(p) + '</option>'; }).join('');
    sel.value = cur;
    _w2.lines.sort(function (a, b) { return String(b.date_delivered || '').localeCompare(String(a.date_delivered || '')) || String(a.item_code).localeCompare(String(b.item_code)); });
    w2Render();
  } catch (e) {
    console.error('[w2Load]', e);
    var hint = /erp_import|42P01|PGRST205|404/.test(String(e.message)) ? ' — run imported-stock.sql in Supabase SQL Editor first.' : '';
    body.innerHTML = '<tr><td colspan="13" class="erp-empty text-danger"><i class="bi bi-exclamation-triangle-fill me-2"></i>Failed: ' + imE(e.message) + imE(hint) + '</td></tr>';
  }
}

function w2Filtered() {
  var q = (document.getElementById('w2Search').value || '').toLowerCase().trim();
  var po = document.getElementById('w2Po').value, st = document.getElementById('w2Stock').value;
  return _w2.lines.filter(function (l) {
    if (po && l.po_no !== po) return false;
    if (st === 'has' && !(l.rem > 0)) return false;
    if (st === 'zero' && l.rem > 0) return false;
    if (st === 'wh1' && !(l.wh1 > 0)) return false;
    if (st === 'wh2' && !(l.wh2 > 0)) return false;
    if (q && (l.item_code + ' ' + (l.description || '') + ' ' + l.po_no).toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
}
function w2M(l, qty) { return l.unit_mm ? imN(qty * Number(l.unit_mm)) + ' mm' : '—'; }

function w2Render() {
  var rows = w2Filtered(), body = document.getElementById('w2Body');
  var d = 0, w2 = 0, w1 = 0, u = 0, v = 0;
  rows.forEach(function (l) { d += l.dq; w2 += l.wh2; w1 += l.wh1; u += l.used; v += l.remValue; });
  document.getElementById('w2KpiItems').textContent = imN(rows.length);
  document.getElementById('w2KpiIn').textContent = imN(d);
  document.getElementById('w2KpiBal').textContent = imN(w2);
  document.getElementById('w2KpiWh1').textContent = imN(w1);
  document.getElementById('w2KpiOut').textContent = imN(u);
  document.getElementById('w2KpiVal').textContent = imN(Math.round(v));
  if (!rows.length) { body.innerHTML = '<tr><td colspan="13" class="erp-empty">' + (_w2.lines.length ? 'No items match the filters.' : 'No imported stock yet. Run imported-stock.sql, or add a delivery.') + '</td></tr>'; return; }
  body.innerHTML = rows.map(function (l) {
    var pct = l.dq > 0 ? Math.max(0, Math.min(100, l.rem / l.dq * 100)) : 0;
    var conflict = l.wh1 < 0;   // MRIF used more than the recorded transfer
    var tr = '<tr class="im-row" onclick="w2Toggle(' + l.id + ')">' +
      '<td class="im-code">' + imE(l.item_code) + (l.notes ? ' <i class="bi bi-info-circle text-warning" title="' + imE(l.notes) + '"></i>' : '') + (!l.known ? ' <i class="bi bi-question-circle text-danger" title="Item not found in Inventory Master"></i>' : '') + '</td>' +
      '<td>' + imE(l.description || '') + '</td><td>' + imE(l.po_no) + '</td><td>' + imD(l.date_delivered) + '</td>' +
      '<td class="im-num">' + imN(l.dq) + '</td>' +
      '<td class="im-num">' + imN(l.wh2) + '</td>' +
      '<td class="im-num ' + (conflict ? 'text-danger' : '') + '" style="' + (conflict ? '' : 'color:#2563eb;') + 'font-weight:700">' + imN(l.wh1) + (conflict ? ' <i class="bi bi-exclamation-triangle-fill" title="MRIF already used more than the transfer recorded to Whse 1 — record the transfer"></i>' : '') + '</td>' +
      '<td class="im-num im-out">' + imN(l.used) + '</td>' +
      '<td class="im-num"><b>' + imN(l.rem) + '</b> <span class="text-muted small">' + imE(l.uom || '') + '</span></td>' +
      '<td class="im-num" title="Normal (non-imported) stock in the system">' + imN(l.normal) + '</td>' +
      '<td><div class="progress" style="height:8px"><div class="progress-bar ' + (pct < 20 ? 'bg-danger' : pct < 50 ? 'bg-warning' : 'bg-success') + '" style="width:' + pct + '%"></div></div><span class="small text-muted">' + pct.toFixed(0) + '%</span></td>' +
      '<td class="im-num">' + w2M(l, l.rem) + '</td><td class="im-num">' + imN(Math.round(l.remValue)) + '</td></tr>';
    if (_w2.open[l.id]) {
      var trRows = l.pulls.slice().reverse().map(function (p) {
        return '<tr><td>' + imD(p.pullout_date) + '</td><td class="im-num">' + imN(p.qty) + '</td><td>' + w2M(l, p.qty) + '</td><td>' + imE(p.remarks || '') + '</td><td>' + imE(p.created_by || '') +
          '</td><td><button class="btn btn-sm btn-outline-danger py-0" onclick="event.stopPropagation();w2Del(' + p.id + ')"><i class="bi bi-trash"></i></button></td></tr>';
      }).join('');
      var inMm = String(((_w2.items[l.item_code] || {}).base_unit) || '').toUpperCase() === 'MM';
      var mrRows = l.mrifs.slice(0, 15).map(function (m) {
        return '<tr><td>' + imD(m.transaction_date) + '</td><td>' + imE(window.erpDisplayText ? erpDisplayText(m.reference_doc) : m.reference_doc) + '</td><td>' + imE(m.transaction_type || '') + '</td><td class="im-num im-out">' + imN(m.qty_out) + (inMm ? ' mm' : '') + '</td></tr>';
      }).join('');
      tr += '<tr class="im-detail"><td colspan="13"><div class="row g-3">' +
        '<div class="col-lg-6"><div class="im-sub">Transfers Warehouse 2 → Warehouse 1 (manual, record only)</div>' +
        (trRows ? '<table class="table table-sm mb-0"><thead><tr><th>Date</th><th class="im-num">Qty</th><th>mm</th><th>Remarks</th><th>By</th><th></th></tr></thead><tbody>' + trRows + '</tbody></table>' : '<div class="text-muted small">None yet.</div>') + '</div>' +
        '<div class="col-lg-6"><div class="im-sub">Issues (MRIF etc.) of this item since delivery — latest 15</div>' +
        (mrRows ? '<table class="table table-sm mb-0"><thead><tr><th>Date</th><th>Doc</th><th>Type</th><th class="im-num">Qty</th></tr></thead><tbody>' + mrRows + '</tbody></table>' : '<div class="text-muted small">No issues yet.</div>') + '</div></div>' +
        '<div class="small mt-2"><b>How Used is computed:</b> system on-hand ' + imN(l.itemOnHand) + ' ' + imE(l.uom || '') + ' = normal ' + imN(l.normal) + ' + imported ' + imN(Math.min(l.itemOnHand, l.dq)) + '. Normal stock goes first; imported is reduced only once on-hand falls below the imported delivered qty.</div>' +
        '<div class="small text-muted mt-1">Cost: ₱' + imN(l.total_cost) + ' total ÷ ' + imN(l.dq) + ' = ₱' + imN(l.unitCost.toFixed(2)) + ' per ' + imE(l.uom || '') + (l.notes ? ' · <b>Note:</b> ' + imE(l.notes) : '') + '</div></td></tr>';
    }
    return tr;
  }).join('');
}
function w2Toggle(id) { _w2.open[id] = !_w2.open[id]; w2Render(); }

function w2User() { return localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || 'WAREHOUSE'; }
function w2Modal(id) { return bootstrap.Modal.getOrCreateInstance(document.getElementById(id)); }

function w2Line(id) { return _w2.lines.find(function (x) { return String(x.id) === String(id); }); }
function w2OpenPullout() {
  var sel = document.getElementById('w2PoLine');
  sel.innerHTML = _w2.lines.filter(function (l) { return l.wh2 > 0; }).map(function (l) {
    return '<option value="' + l.id + '">' + imE(l.item_code + ' — ' + (l.description || '') + ' (' + l.po_no + ')') + '</option>';
  }).join('');
  if (!sel.options.length) { erpShowToast('Nothing left in Warehouse 2 to transfer.', 'warning'); return; }
  document.getElementById('w2PoDate').value = new Date().toISOString().slice(0, 10);
  document.getElementById('w2PoQty').value = ''; document.getElementById('w2PoRemarks').value = '';
  w2PoHint(); w2Modal('w2PoModal').show();
}
function w2PoHint() {
  var l = w2Line(document.getElementById('w2PoLine').value);
  document.getElementById('w2PoBal').textContent = l ? 'In Warehouse 2: ' + imN(l.wh2) + ' ' + (l.uom || '') + (l.unit_mm ? ' (' + w2M(l, l.wh2) + ')' : '') + ' · already in Warehouse 1: ' + imN(l.wh1) : '';
}
async function w2Post(table, body, btnId, modalId, okMsg, openId) {
  var btn = document.getElementById(btnId); btn.disabled = true;
  try {
    var res = await fetch(erpUrl(table), { method: 'POST', headers: erpHeaders(), body: JSON.stringify(body) });
    if (!res.ok) throw new Error(res.status + ' ' + await res.text());
    w2Modal(modalId).hide(); erpShowToast(okMsg, 'success'); _w2.open[openId] = true; await w2Load();
  } catch (e) { erpShowToast('Failed: ' + e.message, 'danger'); } finally { btn.disabled = false; }
}
async function w2SavePullout() {
  var l = w2Line(document.getElementById('w2PoLine').value);
  var qty = Number(document.getElementById('w2PoQty').value), date = document.getElementById('w2PoDate').value;
  if (!l) return;
  if (!(qty > 0)) { erpShowToast('Enter a quantity', 'warning'); return; }
  if (!date) { erpShowToast('Enter the date', 'warning'); return; }
  if (qty > l.wh2) { erpShowToast('Qty is more than what is in Warehouse 2 (' + imN(l.wh2) + ')', 'warning'); return; }
  await w2Post('erp_import_pullouts', { line_id: l.id, pullout_date: date, qty: qty, remarks: document.getElementById('w2PoRemarks').value.trim() || null, created_by: w2User() }, 'w2PoSave', 'w2PoModal', 'Transfer recorded', l.id);
}

async function w2Del(id) {
  if (!confirm('Delete this transfer entry? Whse 1 goes back down and Whse 2 back up.')) return;
  try {
    var res = await fetch(erpUrl('erp_import_pullouts?id=eq.' + id), { method: 'DELETE', headers: erpHeaders() });
    if (!res.ok) throw new Error(res.status + ' ' + await res.text());
    erpShowToast('Deleted', 'success'); await w2Load();
  } catch (e) { erpShowToast('Failed: ' + e.message, 'danger'); }
}

function w2OpenDelivery() {
  ['w2DCode', 'w2DDesc', 'w2DQty', 'w2DTotal', 'w2DNotes'].forEach(function (i) { document.getElementById(i).value = ''; });
  document.getElementById('w2DDate').value = new Date().toISOString().slice(0, 10);
  w2Modal('w2DelModal').show();
}
async function w2SaveDelivery() {
  var g = function (i) { return document.getElementById(i).value.trim(); };
  var po = g('w2DPo'), code = g('w2DCode'), qty = Number(g('w2DQty'));
  if (!po || !code || !(qty > 0)) { erpShowToast('PO, item code and qty are required', 'warning'); return; }
  var body = { po_no: po, item_code: code, description: g('w2DDesc') || null, uom: g('w2DUom') || 'LENGTH', unit_mm: g('w2DMm') ? Number(g('w2DMm')) : null,
    delivered_qty: qty, total_cost: g('w2DTotal') ? Number(g('w2DTotal')) : null, date_delivered: g('w2DDate') || null, notes: g('w2DNotes') || null };
  try {
    var res = await fetch(erpUrl('erp_import_lines'), { method: 'POST', headers: erpHeaders(), body: JSON.stringify(body) });
    if (!res.ok) { var t = await res.text(); throw new Error(/23505|duplicate/.test(t) ? 'That PO + item already exists' : res.status + ' ' + t); }
    w2Modal('w2DelModal').hide(); erpShowToast('Delivery line added', 'success'); await w2Load();
  } catch (e) { erpShowToast('Failed: ' + e.message, 'danger'); }
}

function w2Export() {
  var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
  var out = [['PO', 'Item Code', 'Description', 'UOM', 'Date Delivered', 'Delivered', 'In Whse 2', 'In Whse 1', 'Used (MRIF, auto)', 'Remaining', 'Normal stock', 'Remaining (mm)', 'Total Cost PHP', 'Cost per UOM PHP', 'Remaining Value PHP', 'Notes'].map(q).join(',')];
  w2Filtered().forEach(function (l) { out.push([l.po_no, l.item_code, l.description, l.uom, imD(l.date_delivered), l.dq, l.wh2, l.wh1, l.used, l.rem, l.normal, l.unit_mm ? l.rem * l.unit_mm : '', l.total_cost, l.unitCost.toFixed(2), l.remValue.toFixed(2), l.notes].map(q).join(',')); });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + out.join('\r\n')], { type: 'text/csv' }));
  a.download = 'imported-stock-' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
}
