// ============================================================
// GEMCOR ERP — New MRR Creation (v5.0 - Direct Insert & Clean)
// ============================================================

var _mrrState = {
  poNo: '',
  sofNo: '',
  prfNo: '',
  client: '',
  vendor: '',
  receivingSite: 'GEMCOR CATMON',
  drNo: '',
  receivingDate: '',
  preparedBy: '',
  items: [],
  prfLines: [],
  isSubmitting: false,
  lastSubmittedAt: 0
};

// Auto-suggest cache
var _mrrInventoryCache = null;
var _mrrInventoryPromise = null;
var _mrrSearchTimers = {};

// ═══════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', function() {
  console.log('[New MRR v5.0] Initializing...');

  if (typeof resetFormSilent === 'function') {
    resetFormSilent();
  }

  mrrCheckHealth();

  var userFullname = localStorage.getItem('ivm_userFullname') ||
                     localStorage.getItem('ivm_username') || '';
  _mrrState.preparedBy = userFullname;
  document.getElementById('mrrPreparedBy').value = userFullname;

  var today = new Date().toISOString().split('T')[0];
  document.getElementById('mrrReceivingDate').value = today;
  _mrrState.receivingDate = today;

  renderItems();

  document.getElementById('mrrPoNo').addEventListener('keypress', function(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      lookupPoNo();
    }
  });

  // ═══ SOF No. SYNC — step 1 ↔ step 2 fields ═══
  var sofStep1 = document.getElementById('mrrSofNo');
  var sofStep2 = document.getElementById('mrrSofNoDisplay');
  if (sofStep1 && sofStep2) {
    sofStep1.addEventListener('input', function() { sofStep2.value = this.value; });
    sofStep2.addEventListener('input', function() { sofStep1.value = this.value; });
  }

  // Preload inventory cache in background
  setTimeout(function() {
    _mrrLoadInventory().then(function(items) {
      _mrrInventoryCache = items;
      console.log('[MRR v5.0] Inventory cache preloaded:', items.length, 'items');
    }).catch(function(err) {
      console.warn('[MRR v5.0] Preload failed:', err.message);
    });
  }, 500);

  console.log('[New MRR v5.0] Ready. Prepared By:', userFullname);
  setTimeout(_mrrLoadVendorList, 600);
});

async function mrrCheckHealth() {
  var badge = document.getElementById('erpHealthBadge');
  if (!badge) return;
  var text = document.getElementById('erpHealthText');
  var dot = badge.querySelector('.dot');
  try {
    var result = await erpHealthCheck();
    if (result.success) {
      dot.className = 'dot dot-ok';
      text.textContent = 'Connected (' + result.latency + 'ms)';
    } else {
      dot.className = 'dot dot-error';
      text.textContent = 'Offline';
    }
  } catch(err) {
    dot.className = 'dot dot-error';
    text.textContent = 'Error';
  }
}

// ═══════════════════════════════════════════════════════════
// PO LOOKUP — fills PRF No., SOF No., Supplier and items
// Sources: prf_items (PO linked to PRF) → erp_prf_po_cache (PO master sheet)
//          + earlier MRRs of the same PO (partial deliveries: SOF/supplier reused,
//            items default to what is still NOT received)
// Not found? Nothing is blocked: fill the details in by hand.
// ═══════════════════════════════════════════════════════════
function _mrrUnique(arr) {
  var seen = {}, out = [];
  arr.forEach(function(x) {
    x = String(x || '').trim();
    if (x && !seen[x]) { seen[x] = true; out.push(x); }
  });
  return out;
}

function _mrrSofFrom(rows) {
  var re = /SOF\s*#?\s*([A-Za-z0-9\-]+)/i;
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var fields = [r.sof_no, r.remarks, r.client, r.brand_note, r.requestor];
    for (var k = 0; k < fields.length; k++) {
      var f = fields[k];
      if (!f) continue;
      if (k === 0) return String(f).trim();           // a real sof_no column, if it exists
      var m = re.exec(String(f));
      if (m) return m[1];            // SOF is stored as the bare number (e.g. 12897)
    }
  }
  return '';
}

// Earlier MRRs for this PO → received qty per item + SOF/supplier/PRF to reuse
async function _mrrPriorReceipts(poNo) {
  var out = { docs: [], received: {}, sof: '', vendor: '', prf: '' };
  try {
    var docs = await erpFetch('documents',
      'doc_type=eq.MRR&po_no=eq.' + encodeURIComponent(poNo) +
      '&status=in.(COMPLETED,PARTIAL)&select=doc_no,sof_no,vendor,prf_no,created_at&order=created_at.desc&limit=200');
    out.docs = docs || [];
    if (out.docs.length === 0) return out;
    for (var i = 0; i < out.docs.length; i++) {
      var d = out.docs[i];
      if (!out.sof && d.sof_no) out.sof = d.sof_no;
      if (!out.vendor && d.vendor) out.vendor = d.vendor;
      if (!out.prf && d.prf_no) out.prf = d.prf_no;
    }
    var nos = out.docs.map(function(d) { return encodeURIComponent(d.doc_no); }).join(',');
    var lines = await erpFetch('doc_items', 'doc_no=in.(' + nos + ')&select=item_code,issued_qty&limit=5000');
    (lines || []).forEach(function(l) {
      out.received[l.item_code] = (out.received[l.item_code] || 0) + Number(l.issued_qty || 0);
    });
  } catch(e) {
    console.warn('[MRR prior receipts]', e.message);
  }
  return out;
}

async function lookupPoNo() {
  var poNo = (window.erpFmtPo || function(v) { return v; })(document.getElementById('mrrPoNo').value.trim());
  document.getElementById('mrrPoNo').value = poNo;
  var statusEl = document.getElementById('poStatus');
  var resultEl = document.getElementById('poLookupResult');

  if (!poNo) {
    statusEl.innerHTML = '<span class="text-warning"><i class="bi bi-exclamation-triangle"></i> Please enter a PO No.</span>';
    return;
  }

  statusEl.innerHTML = '<span class="text-muted"><i class="bi bi-hourglass-split"></i> Looking up...</span>';
  resultEl.className = 'alert alert-info mb-0 py-2';
  resultEl.innerHTML = '<span class="small">Searching...</span>';

  try {
    var enc = encodeURIComponent(poNo);
    var rows = await erpFetch('prf_items', 'po_no=eq.' + enc + '&order=prf_no.asc,line_no.asc&limit=500');
    var source = 'prf_items';

    var cacheRows = [];
    try {
      cacheRows = await erpFetch('erp_prf_po_cache', 'po_no=eq.' + enc + '&order=item_no.asc&limit=500') || [];
    } catch(cacheErr) {
      console.warn('[MRR Lookup] po_cache query failed:', cacheErr.message);
    }

    if ((!rows || rows.length === 0) && cacheRows.length > 0) {
      rows = cacheRows.map(function(r) {
        return {
          prf_no: r.prf_no || '',
          item_code: r.inventory_id || '',
          description: r.description || '',
          qty_for_order: Number(r.qty || 0),
          unit: r.unit || 'PCS',
          line_no: r.item_no || 0,
          po_supplier: r.supplier || ''
        };
      });
      source = 'PO master sheet';
    }

    var prior = await _mrrPriorReceipts(poNo);

    if ((!rows || rows.length === 0) && prior.docs.length === 0) {
      statusEl.innerHTML = '<span class="text-warning"><i class="bi bi-exclamation-triangle"></i> PO No. not found</span>';
      resultEl.className = 'alert alert-warning mb-0 py-2';
      resultEl.innerHTML = '<span class="small"><i class="bi bi-exclamation-triangle me-1"></i>' +
        'PO No. <strong>' + erpEsc(poNo) + '</strong> is not in the PRF records or the PO master. ' +
        'No problem — fill in the PRF No. (if any), supplier and items below. The MRR will still be saved.</span>';
      return;
    }

    rows = rows || [];
    var prfNos = _mrrUnique(rows.map(function(r) { return r.prf_no; }));
    var prfText = prfNos.length ? prfNos.join(', ') : prior.prf;
    var supplier = _mrrUnique(rows.map(function(r) { return r.po_supplier; }))[0] || prior.vendor || '';
    var sof = prior.sof || _mrrSofFrom(cacheRows);

    _mrrState.poNo = poNo;
    _mrrState.prfNo = prfText;
    _mrrState.client = supplier;
    _mrrState.vendor = supplier;

    if (prfText) document.getElementById('mrrPrfNo').value = prfText;
    if (supplier) document.getElementById('mrrVendor').value = supplier;
    if (sof) {
      document.getElementById('mrrSofNo').value = sof;
      document.getElementById('mrrSofNoDisplay').value = sof;
    }

    // items: PO qty vs. what earlier MRRs already received (oldest line first)
    var pool = {};
    Object.keys(prior.received).forEach(function(k) { pool[k] = prior.received[k]; });
    var items = [], fullyReceived = 0, partlyReceived = 0;
    rows.forEach(function(r, i) {
      var qty = Number(r.qty_for_order || 0);
      var take = Math.min(pool[r.item_code] || 0, qty);
      pool[r.item_code] = (pool[r.item_code] || 0) - take;
      var remaining = qty - take;
      if (qty > 0 && remaining <= 0) { fullyReceived++; return; }
      if (take > 0) partlyReceived++;
      items.push({
        itemCode: r.item_code || '',
        description: r.description || '',
        requestedQty: qty,
        issuedQty: remaining,
        unit: r.unit || 'PCS',
        unitCost: '',
        remarks: '',
        itemNo: r.line_no || (i + 1)
      });
    });
    _mrrState.items = items;
    renderItems();

    var note = '';
    if (prior.docs.length) {
      note += '<br><span class="text-muted">Earlier MRR(s) for this PO: ' + erpEsc(prior.docs.map(function(d) { return d.doc_no; }).join(', ')) +
        (fullyReceived ? ' — ' + fullyReceived + ' line(s) already fully received (not listed)' : '') +
        (partlyReceived ? ' — ' + partlyReceived + ' line(s) partly received (ATL Qty = still to receive)' : '') + '</span>';
    }
    var warnSof = sof ? '' : '<br><span class="text-muted">SOF No. not found for this PO — type it in if there is one.</span>';

    statusEl.innerHTML = '<span class="text-success"><i class="bi bi-check-circle-fill"></i> PO No. found</span>';
    resultEl.className = 'alert alert-success mb-0 py-2';
    resultEl.innerHTML = '<span class="small"><i class="bi bi-check-circle me-1"></i>' +
      'Found in <em>' + erpEsc(source) + '</em>: PRF <strong>' + erpEsc(prfText || '—') + '</strong>' +
      ' · SOF <strong>' + erpEsc(sof || '—') + '</strong>' +
      ' · Supplier <strong>' + erpEsc(supplier || '—') + '</strong>' +
      ' · ' + items.length + ' item(s) loaded' + note + warnSof + '</span>';

    erpShowToast('PO No. found. ' + items.length + ' item(s) loaded.', 'success');
    checkPrfInfo();

    setTimeout(function() {
      var dr = document.getElementById('mrrDrNo');
      if (dr) dr.focus();
    }, 300);

  } catch(err) {
    console.error('[lookupPoNo]', err);
    statusEl.innerHTML = '<span class="text-danger"><i class="bi bi-x-circle"></i> Lookup failed</span>';
    resultEl.className = 'alert alert-danger mb-0 py-2';
    resultEl.innerHTML = '<span class="small">' + erpEsc(err.message) +
      ' — you can still fill in the details below by hand.</span>';
  }
}

// ═══════════════════════════════════════════════════════════
// PRF DETECTION — shows what this MRR will update in PRF Monitor
// ═══════════════════════════════════════════════════════════
function _mrrPrfList(raw) {
  var parts = String(raw || '').split(/[,;&\/]+|\s+and\s+/i);   // accepts "PRF#26-1189 & 26-1190"
  if (typeof window.erpFmtPrf === 'function') parts = parts.map(window.erpFmtPrf);   // → PRF#26-878
  return _mrrUnique(parts);
}

async function checkPrfInfo() {
  var el = document.getElementById('mrrPrfInfo');
  if (!el) return;
  var list = _mrrPrfList(document.getElementById('mrrPrfNo').value);
  _mrrState.prfLines = [];
  if (list.length === 0) { el.innerHTML = ''; return; }
  document.getElementById('mrrPrfNo').value = list.join(', ');   // show the standard format

  el.innerHTML = '<span class="text-muted"><i class="bi bi-hourglass-split"></i> Checking PRF...</span>';
  try {
    var q = 'prf_no=in.(' + list.map(encodeURIComponent).join(',') + ')&select=*&order=prf_no.asc,line_no.asc&limit=2000';
    var lines = await erpFetch('prf_items', q) || [];
    _mrrState.prfLines = lines;

    var html = '';
    list.forEach(function(p) {
      var mine = lines.filter(function(l) { return l.prf_no === p; });
      if (mine.length === 0) {
        html += '<div class="text-warning"><i class="bi bi-exclamation-triangle me-1"></i><strong>' + erpEsc(p) +
          '</strong> not found in PRF records — the MRR will be saved, but no PRF will be updated.</div>';
        return;
      }
      var c = { UNSERVED: 0, STAGGERED: 0, SERVED: 0, CANCELED: 0 };
      mine.forEach(function(l) { var s = String(l.status || 'UNSERVED').toUpperCase(); if (c[s] !== undefined) c[s]++; });
      html += '<div class="text-success"><i class="bi bi-check-circle me-1"></i><strong>' + erpEsc(p) + '</strong>: ' + mine.length +
        ' line(s) — ' + c.UNSERVED + ' unserved, ' + c.STAGGERED + ' staggered, ' + c.SERVED + ' served' +
        (c.CANCELED ? ', ' + c.CANCELED + ' canceled' : '') +
        '. Saving this MRR updates their status automatically.</div>';
    });
    el.innerHTML = html;
  } catch(e) {
    el.innerHTML = '<span class="text-muted">Could not check the PRF (' + erpEsc(e.message) + ').</span>';
  }
}

// Fill the items table with the still-open lines of the typed PRF(s)
async function loadItemsFromPrf() {
  var list = _mrrPrfList(document.getElementById('mrrPrfNo').value);
  if (list.length === 0) { erpShowToast('Type a PRF No. first', 'warning'); return; }
  await checkPrfInfo();

  var open = (_mrrState.prfLines || []).filter(function(l) {
    var s = String(l.status || 'UNSERVED').toUpperCase();
    return s === 'UNSERVED' || s === 'STAGGERED';
  });
  if (open.length === 0) { erpShowToast('No open (unserved / staggered) lines on this PRF', 'warning'); return; }

  // remaining qty per line, if the database view exists; otherwise the full PRF qty
  var remaining = {};
  try {
    var ov = await erpFetch('erp_v_prf_open_lines',
      'prf_no=in.(' + list.map(encodeURIComponent).join(',') + ')&select=prf_item_id,open_qty&limit=2000');
    (ov || []).forEach(function(r) { remaining[r.prf_item_id] = Number(r.open_qty || 0); });
  } catch(e) { remaining = null; }

  if (_mrrState.items.length > 0 && !confirm('Replace the items already in the table with the PRF lines?')) return;

  _mrrState.items = open.map(function(l, i) {
    var qty = Number(l.qty_for_order || 0);
    var rem = remaining ? (remaining[l.id] !== undefined ? remaining[l.id] : qty) : qty;
    return {
      itemCode: l.item_code || '',
      description: l.description || '',
      requestedQty: qty,
      issuedQty: rem,
      unit: l.unit || 'PCS',
      unitCost: '',
      remarks: '',
      itemNo: l.line_no || (i + 1)
    };
  });
  renderItems();

  var vend = document.getElementById('mrrVendor');
  if (vend && !vend.value.trim()) {
    var sup = _mrrUnique(open.map(function(l) { return l.po_supplier; }))[0];
    if (sup) vend.value = sup;
  }
  var po = document.getElementById('mrrPoNo');
  if (po && !po.value.trim()) {
    var pos = _mrrUnique(open.map(function(l) { return l.po_no; }));
    if (pos.length === 1) po.value = pos[0];
  }
  erpShowToast(open.length + ' PRF line(s) loaded. Set the ATL Qty actually received.', 'success');
}
window.checkPrfInfo = checkPrfInfo;
window.loadItemsFromPrf = loadItemsFromPrf;

// ═══════════════════════════════════════════════════════════
// ITEMS MANAGEMENT
// ═══════════════════════════════════════════════════════════
function addItemRow() {
  _mrrState.items.push({
    itemCode: '',
    description: '',
    requestedQty: 0,
    issuedQty: 0,
    unit: 'PCS',
    unitCost: '',
    remarks: '',
    itemNo: _mrrState.items.length + 1
  });
  renderItems();

  var newIdx = _mrrState.items.length - 1;
  setTimeout(function() {
    var input = document.getElementById('mrrItemCode' + newIdx);
    if (input) input.focus();
  }, 150);
}

function renderItems() {
  var tbody = document.getElementById('itemsBody');
  if (!tbody) return;

  if (_mrrState.items.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted py-4">' +
      '<i class="bi bi-inbox fs-3 d-block mb-2 opacity-50"></i>' +
      'Click "+ Add Item", or enter a PO No. / PRF No. above to load items.</td></tr>';
    return;
  }

  var html = '';
  _mrrState.items.forEach(function(it, idx) {
    html += '<tr data-idx="' + idx + '">' +
      '<td class="text-center">' + (idx + 1) + '</td>' +
      '<td style="position:relative;">' +
        '<input type="text" ' +
          'class="form-control form-control-sm item-code-input" ' +
          'id="mrrItemCode' + idx + '" ' +
          'data-idx="' + idx + '" ' +
          'value="' + erpEsc(it.itemCode) + '" ' +
          'placeholder="Type to search..." ' +
          'autocomplete="off" ' +
          'oninput="onMrrItemCodeInput(' + idx + ', this.value)" ' +
          'onfocus="onMrrItemCodeInput(' + idx + ', this.value)" ' +
          'onblur="onMrrItemCodeBlur(' + idx + ')">' +
        '<div class="item-search-dropdown d-none" id="mrrDropdown' + idx + '"></div>' +
      '</td>' +
      '<td>' +
        '<input type="text" class="form-control form-control-sm" ' +
          'id="mrrItemDesc' + idx + '" ' +
          'value="' + erpEsc(it.description) + '" ' +
          'placeholder="Auto-filled" ' +
          'oninput="updateItem(' + idx + ', \'description\', this.value)">' +
      '</td>' +
      '<td>' +
        '<input type="number" class="form-control form-control-sm text-center" ' +
          'value="' + (it.requestedQty || 0) + '" ' +
          'min="0" step="0.01" ' +
          'oninput="updateItem(' + idx + ', \'requestedQty\', parseFloat(this.value)||0)">' +
      '</td>' +
      '<td>' +
        '<input type="number" class="form-control form-control-sm text-center item-qty-input" ' +
          'value="' + (it.issuedQty || 0) + '" ' +
          'min="0" step="0.01" ' +
          'oninput="updateItem(' + idx + ', \'issuedQty\', parseFloat(this.value)||0)">' +
      '</td>' +
      '<td>' +
        '<input type="text" class="form-control form-control-sm text-center" ' +
          'id="mrrItemUnit' + idx + '" ' +
          'value="' + erpEsc(it.unit || 'PCS') + '" ' +
          'oninput="updateItem(' + idx + ', \'unit\', this.value)">' +
      '</td>' +
      '<td>' +
        '<input type="text" inputmode="decimal" autocomplete="off" class="form-control form-control-sm text-end item-cost-input" ' +
          'id="mrrItemCost' + idx + '" ' +
          'value="' + erpEsc(_mrrGroup(it.unitCost)) + '" ' +
          'placeholder="0.00" ' +
          'oninput="_mrrCostInput(this, ' + idx + ')" onblur="_mrrCostBlur(this, ' + idx + ')">' +
        '<div class="small text-muted text-end" id="mrrCostHint' + idx + '" style="font-size:.7rem;line-height:1.1;margin-top:2px;"></div>' +
      '</td>' +
      '<td>' +
        '<input type="text" class="form-control form-control-sm" ' +
          'value="' + erpEsc(it.remarks) + '" ' +
          'placeholder="Optional" ' +
          'oninput="updateItem(' + idx + ', \'remarks\', this.value)">' +
      '</td>' +
      '<td class="text-center">' +
        '<button class="btn btn-sm btn-outline-danger" onclick="removeItem(' + idx + ')" title="Remove">' +
          '<i class="bi bi-trash"></i>' +
        '</button>' +
      '</td>' +
    '</tr>';
  });
  tbody.innerHTML = html;
  _mrrRefreshCosts();
}

// ═══════════════════════════════════════════════════════════
// UNIT COST — optional per received item; updates erp_items (Inventory Master / Stock Monitor)
// after the MRR is saved. NOT stored on the MRR document and NOT printed.
// ═══════════════════════════════════════════════════════════
function _mrrParseCost(v) {
  var s = String(v == null ? '' : v).trim().replace(/₱|php|pesos?|\s/gi, '').replace(/,/g, '');
  if (!/^[0-9]*\.?[0-9]+$/.test(s)) return NaN;
  return Number(s);
}
function _mrrPeso(n) {
  return '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

// ── Auto-comma while typing (10564 → 10,564). State keeps the plain number without commas. ──
function _mrrCleanNum(v) {
  var raw = String(v == null ? '' : v).replace(/[^0-9.]/g, '');
  var d = raw.indexOf('.');
  if (d !== -1) raw = raw.slice(0, d + 1) + raw.slice(d + 1).replace(/\./g, '').slice(0, 4);   // one dot, max 4 decimals
  return raw;
}
function _mrrGroup(v) {
  var raw = _mrrCleanNum(v), d = raw.indexOf('.');
  var ip = d === -1 ? raw : raw.slice(0, d), fp = d === -1 ? '' : raw.slice(d);
  ip = ip.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return ip + fp;
}
function _mrrCostInput(el, idx) {
  var pos = el.selectionStart == null ? el.value.length : el.selectionStart;
  var sig = el.value.slice(0, pos).replace(/[^0-9.]/g, '').length;        // digits/dot before the caret
  var out = _mrrGroup(el.value);
  el.value = out;
  var i = 0, n = 0;
  if (sig > 0) { for (; i < out.length; i++) { if (/[0-9.]/.test(out.charAt(i))) n++; if (n === sig) { i++; break; } } }
  try { el.setSelectionRange(i, i); } catch (e) {}
  updateItem(idx, 'unitCost', _mrrCleanNum(out));
  _mrrCostHint(idx);
}
function _mrrCostBlur(el, idx) {      // 10,564 → 10,564.00
  var raw = _mrrCleanNum(el.value);
  if (!raw || raw === '.') { el.value = ''; updateItem(idx, 'unitCost', ''); return; }
  var num = Number(raw);
  if (isNaN(num)) return;
  var dec = (raw.split('.')[1] || '').length;
  el.value = num.toLocaleString('en-US', { minimumFractionDigits: Math.max(2, dec), maximumFractionDigits: 4 });
  updateItem(idx, 'unitCost', String(num));
  _mrrCostHint(idx);
}

// Show "Current: ₱x" (or "No cost yet") under the input, and flag big changes
function _mrrCostHint(idx) {
  var it = _mrrState.items[idx], el = document.getElementById('mrrCostHint' + idx);
  if (!it || !el) return;
  if (!String(it.itemCode || '').trim() || it.currentCost === undefined) { el.textContent = ''; return; }
  var cur = Number(it.currentCost || 0), nw = _mrrParseCost(it.unitCost);
  var html = cur > 0 ? 'Current: ' + _mrrPeso(cur) : '<span class="text-primary">No cost on file — optional</span>';
  if (cur > 0 && nw > 0 && Math.abs(nw - cur) / cur >= 0.5) {
    var pct = Math.round((nw - cur) / cur * 100);
    html += ' <span class="text-danger fw-bold">' + (pct > 0 ? '▲ +' : '▼ ') + pct + '%</span>';
  }
  el.innerHTML = html;
}

// Fetch current unit_cost from the master for rows that don't have it yet (DOM-only update, no re-render)
async function _mrrRefreshCosts() {
  var need = [];
  _mrrState.items.forEach(function(it) {
    var c = String(it.itemCode || '').trim();
    if (c && it.currentCost === undefined && need.indexOf(c) === -1) need.push(c);
  });
  if (!need.length) { _mrrState.items.forEach(function(it, i) { _mrrCostHint(i); }); return; }
  try {
    var q = need.map(function(c) { return '"' + c.replace(/"/g, '') + '"'; }).map(encodeURIComponent).join(',');
    var rows = await erpFetch('erp_items', 'select=item_code,unit_cost&item_code=in.(' + q + ')&limit=1000') || [];
    var map = {};
    rows.forEach(function(r) { map[String(r.item_code).toUpperCase()] = Number(r.unit_cost || 0); });
    _mrrState.items.forEach(function(it, i) {
      var c = String(it.itemCode || '').trim().toUpperCase();
      if (c && it.currentCost === undefined && map[c] !== undefined) it.currentCost = map[c];
      _mrrCostHint(i);
    });
  } catch (e) { console.warn('[MRR] current cost lookup failed:', e.message); }
}

async function _mrrRpc(name, body) {
  var res = await fetch(erpUrl('rpc/' + name), { method: 'POST', headers: erpHeaders(), body: JSON.stringify(body) });
  var txt = await res.text(), data = null;
  try { data = txt ? JSON.parse(txt) : null; } catch (e) {}
  if (!res.ok) {
    var m = (data && (data.message || data.hint)) || txt || ('HTTP ' + res.status);
    if (/Could not find the function|PGRST202/i.test(m)) m = 'erp_apply_unit_cost_update is not installed in the database (run erp-bulk-price-update.sql).';
    throw new Error(m);
  }
  return data;
}

// Push the unit costs entered on this MRR into the Inventory Master (Stock Monitor reads the same table).
// Same audited function as Bulk Price Update → has batch no. + Undo. Returns { ok, msg }.
var _mrrPendingCost = null;
async function _mrrApplyCosts(docNo, rows, confirmWithoutFreeze) {
  if (!rows.length) return { ok: true, msg: '' };
  try {
    var prev = await _mrrRpc('erp_preview_unit_cost_update', { p_rows: rows });
    if (!prev || !prev.success) throw new Error('Cost check failed');
    var sm = prev.summary || {};
    if (!sm.change) return { ok: true, msg: 'Unit costs already up to date.' };
    if (sm.not_found || sm.invalid) console.warn('[MRR cost] skipped rows:', sm.not_found, sm.invalid);
    if (!prev.freeze_active && !confirmWithoutFreeze &&
        !confirm('WARNING: Ledger Cost Freeze is not installed.\n\nUpdating the unit cost will also change the cost of OLD projects / transactions.\n\nUpdate the Inventory Master cost anyway?')) {
      return { ok: false, msg: 'Unit cost NOT updated (cancelled).' };
    }
    var r = await _mrrRpc('erp_apply_unit_cost_update', {
      p_rows: rows, p_reason: 'MRR receipt ' + docNo, p_user: localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || 'WAREHOUSE'
    });
    if (!r || !r.success) throw new Error((r && r.error) || 'Update failed');
    return { ok: true, msg: r.items_updated + ' unit cost' + (r.items_updated === 1 ? '' : 's') + ' updated in Inventory Master (batch ' + r.batch_no + ').' };
  } catch (e) {
    console.error('[MRR cost update]', e);
    return { ok: false, msg: 'Unit cost NOT updated: ' + e.message };
  }
}

function _mrrCostResultHtml(res) {
  if (!res || !res.msg) return '';
  if (res.ok) return '<div class="alert alert-success py-2 small mb-2"><i class="bi bi-currency-exchange me-1"></i>' + erpEsc(res.msg) + '</div>';
  return '<div class="alert alert-danger py-2 small mb-2"><i class="bi bi-exclamation-triangle me-1"></i>' + erpEsc(res.msg) +
    ' The MRR itself was saved. <button type="button" class="btn btn-sm btn-outline-danger ms-1" onclick="mrrRetryCostUpdate(this)">Retry cost update</button></div>';
}

window.mrrRetryCostUpdate = async function(btn) {
  if (!_mrrPendingCost) return;
  btn.disabled = true; btn.textContent = 'Updating…';
  var res = await _mrrApplyCosts(_mrrPendingCost.docNo, _mrrPendingCost.rows, false);
  var box = btn.closest('.alert');
  if (res.ok) { _mrrPendingCost = null; if (box) box.outerHTML = _mrrCostResultHtml(res); erpShowToast('✅ ' + res.msg, 'success'); }
  else { btn.disabled = false; btn.textContent = 'Retry cost update'; erpShowToast(res.msg, 'danger'); }
};

function updateItem(idx, field, value) {
  if (_mrrState.items[idx]) {
    _mrrState.items[idx][field] = value;
  }
}

function removeItem(idx) {
  if (!confirm('Remove this item?')) return;
  _mrrState.items.splice(idx, 1);
  renderItems();
}

// ═══════════════════════════════════════════════════════════
// AUTO-SUGGEST
// ═══════════════════════════════════════════════════════════
// Vendor suggestions: gumagamit na ng erp-vendor-suggest.js (ranked, paged, cleaned)
function _mrrLoadVendorList() {
  if (window.ErpVendorSuggest) ErpVendorSuggest.attach('mrrVendor');
  else console.warn('[MRR] erp-vendor-suggest.js not loaded');
}

function onMrrItemCodeInput(idx, value) {
  var input = document.getElementById('mrrItemCode' + idx);
  var dropdown = document.getElementById('mrrDropdown' + idx);
  if (!input || !dropdown) return;

  var term = String(value || '').toLowerCase().trim();

  if (_mrrSearchTimers[idx]) clearTimeout(_mrrSearchTimers[idx]);

  if (!term || term.length < 2) {
    dropdown.classList.add('d-none');
    return;
  }

  dropdown.innerHTML = '<div class="item-search-item muted">' +
    '<i class="bi bi-hourglass-split me-2"></i>Searching...</div>';
  _positionMrrDropdown(dropdown, input);
  dropdown.classList.remove('d-none');

  _mrrSearchTimers[idx] = setTimeout(async function() {
    await _mrrSearchItems(idx, term);
  }, 200);
}

async function _mrrSearchItems(idx, term) {
  var input = document.getElementById('mrrItemCode' + idx);
  var dropdown = document.getElementById('mrrDropdown' + idx);
  if (!input || !dropdown) return;

  try {
    if (!_mrrInventoryCache) {
      if (_mrrInventoryPromise) {
        await _mrrInventoryPromise;
      } else {
        _mrrInventoryPromise = _mrrLoadInventory();
        _mrrInventoryCache = await _mrrInventoryPromise;
        _mrrInventoryPromise = null;
      }
    }

    var items = _mrrInventoryCache || [];

    var matches = items.filter(function(it) {
      var code = String(it.code || '').toLowerCase();
      var desc = String(it.description || '').toLowerCase();
      return code.indexOf(term) !== -1 || desc.indexOf(term) !== -1;
    }).slice(0, 30);

    matches.sort(function(a, b) {
      var aCode = String(a.code || '').toLowerCase();
      var bCode = String(b.code || '').toLowerCase();
      var aExact = aCode === term ? 0 : 1;
      var bExact = bCode === term ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      var aStart = aCode.indexOf(term) === 0 ? 0 : 1;
      var bStart = bCode.indexOf(term) === 0 ? 0 : 1;
      if (aStart !== bStart) return aStart - bStart;
      return aCode.localeCompare(bCode);
    });

    if (matches.length === 0) {
      dropdown.innerHTML = '<div class="item-search-item muted">' +
        '<i class="bi bi-x-circle me-2"></i>No matches found</div>';
      return;
    }

    var html = '';
    _mrrLastMatches[idx] = matches;   // the click handler looks the item up by position (descriptions may contain quotes)
    matches.forEach(function(it, n) {
      var code = String(it.code || '');
      var desc = String(it.description || '');
      var unit = String(it.unit || 'PIECE');
      var category = String(it.category || '');

      html += '<div class="item-search-item" ' +
        'onmousedown="event.preventDefault();_mrrPickItem(' + idx + ',' + n + ')">' +
        '<div class="item-code">' + erpEsc(code) + '</div>' +
        '<div class="item-desc">' + erpEsc(desc.substring(0, 100)) + (desc.length > 100 ? '…' : '') + '</div>' +
        '<div class="item-meta">' +
          '<span class="badge bg-light text-dark">' + erpEsc(unit) + '</span>' +
          (category ? '<span class="badge bg-secondary">' + erpEsc(category) + '</span>' : '') +
        '</div>' +
      '</div>';
    });
    dropdown.innerHTML = html;
    _positionMrrDropdown(dropdown, input);
    dropdown.classList.remove('d-none');

  } catch(err) {
    console.error('[_mrrSearchItems]', err);
    dropdown.innerHTML = '<div class="item-search-item muted" style="color:#dc2626;">' +
      '<i class="bi bi-exclamation-triangle me-2"></i>Search error</div>';
  }
}

var _mrrLastMatches = {};
function _mrrPickItem(idx, n) {
  var it = (_mrrLastMatches[idx] || [])[n];
  if (!it) return;
  selectMrrItem(idx, String(it.code || ''), String(it.description || ''), String(it.unit || 'PIECE'));
}
window._mrrPickItem = _mrrPickItem;

function selectMrrItem(idx, code, description, unit) {
  if (_mrrState.items[idx]) {
    if (_mrrState.items[idx].itemCode !== code) _mrrState.items[idx].currentCost = undefined;
    _mrrState.items[idx].itemCode = code;
    _mrrState.items[idx].description = description;
    _mrrState.items[idx].unit = unit;
    _mrrRefreshCosts();
  }

  var codeInput = document.getElementById('mrrItemCode' + idx);
  var descInput = document.getElementById('mrrItemDesc' + idx);
  var unitInput = document.getElementById('mrrItemUnit' + idx);

  if (codeInput) codeInput.value = code;
  if (descInput) descInput.value = description;
  if (unitInput) unitInput.value = unit;

  var dropdown = document.getElementById('mrrDropdown' + idx);
  if (dropdown) dropdown.classList.add('d-none');

  var row = document.querySelector('tr[data-idx="' + idx + '"]');
  if (row) {
    row.classList.add('selected-item-row');
    setTimeout(function() { row.classList.remove('selected-item-row'); }, 1500);
  }

  setTimeout(function() {
    var qtyInput = row ? row.querySelector('.item-qty-input') : null;
    if (qtyInput) {
      qtyInput.focus();
      qtyInput.select();
    }
  }, 100);
}

window.selectMrrItem = selectMrrItem;

function onMrrItemCodeBlur(idx) {
  setTimeout(function() {
    var dropdown = document.getElementById('mrrDropdown' + idx);
    if (dropdown) dropdown.classList.add('d-none');
  }, 200);
}

function _positionMrrDropdown(dropdown, input) {
  var rect = input.getBoundingClientRect();
  var spaceBelow = window.innerHeight - rect.bottom;
  var spaceAbove = rect.top;

  var width = Math.max(rect.width, 400);
  var maxWidth = window.innerWidth - rect.left - 20;
  if (width > maxWidth) width = maxWidth;

  dropdown.style.position = 'fixed';
  dropdown.style.left = rect.left + 'px';
  dropdown.style.width = width + 'px';
  dropdown.style.zIndex = '99999';

  if (spaceBelow < 320 && spaceAbove > spaceBelow) {
    dropdown.style.top = 'auto';
    dropdown.style.bottom = (window.innerHeight - rect.top + 4) + 'px';
    dropdown.style.maxHeight = Math.min(spaceAbove - 20, 320) + 'px';
  } else {
    dropdown.style.bottom = 'auto';
    dropdown.style.top = (rect.bottom + 4) + 'px';
    dropdown.style.maxHeight = Math.min(spaceBelow - 20, 320) + 'px';
  }
}

async function _mrrLoadInventory() {
  console.log('[MRR v5.0] Loading inventory for autocomplete...');
  try {
    if (typeof erpGetInventoryListForDropdown === 'function') {
      var list = await erpGetInventoryListForDropdown();
      console.log('[MRR v5.0] Inventory loaded (shared):', list.length, 'items');
      return list;
    }

    var allItems = [];
    var pageSize = 1000;
    var offset = 0;
    var hasMore = true;

    while (hasMore) {
      var query = 'select=item_code,description,base_unit,category,location' +
                  '&is_active=eq.true' +
                  '&is_deleted=eq.false' +
                  '&is_deprecated_2026=eq.false' +
                  '&order=item_code.asc' +
                  '&limit=' + pageSize +
                  '&offset=' + offset;

      var rows = await erpFetch('erp_items', query);
      if (!rows || rows.length === 0) break;

      allItems = allItems.concat(rows);
      offset += rows.length;
      if (rows.length < pageSize) hasMore = false;
    }

    var mapped = allItems.map(function(r) {
      return {
        code: r.item_code,
        description: r.description || '',
        unit: r.base_unit || 'PIECE',
        category: r.category || '',
        location: r.location || ''
      };
    });

    console.log('[MRR v5.0] Inventory loaded (fallback):', mapped.length, 'items');
    return mapped;
  } catch(err) {
    console.warn('[MRR v5.0] Inventory load failed:', err.message);
    return [];
  }
}

// ═══════════════════════════════════════════════════════════
// SUBMIT MRR (Direct Supabase Insert)
// ═══════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════
// PRE-SUBMIT CHECKS — keep manually typed data accurate
// ═══════════════════════════════════════════════════════════
function _mrrNorm(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

async function _mrrPreflight() {
  // --- Clean the header fields ---
  var fmtPo = window.erpFmtPo || function(v) { return v; };
  _mrrState.poNo = fmtPo(_mrrState.poNo);
  _mrrState.drNo = _mrrNorm(_mrrState.drNo).toUpperCase();
  _mrrState.vendor = _mrrNorm(_mrrState.vendor);
  _mrrState.receivingSite = _mrrNorm(_mrrState.receivingSite).toUpperCase();
  [['mrrPoNo', _mrrState.poNo], ['mrrDrNo', _mrrState.drNo], ['mrrVendor', _mrrState.vendor], ['mrrReceivingSite', _mrrState.receivingSite]]
    .forEach(function(p) { var el = document.getElementById(p[0]); if (el) el.value = p[1]; });

  // --- Receiving date: not in the future, warn if very old ---
  var now = new Date();
  var todayStr = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  if (_mrrState.receivingDate > todayStr) { erpShowToast('Receiving Date cannot be in the future', 'warning'); return false; }
  var ageDays = (new Date(todayStr) - new Date(_mrrState.receivingDate)) / 86400000;
  if (ageDays > 60 && !confirm('Receiving Date is ' + Math.round(ageDays) + ' days ago (' + _mrrState.receivingDate + ').\n\nIs this correct?')) return false;

  // --- Items: every code must exist in the inventory master ---
  var items = _mrrState.items, problems = [], warns = [], seen = {};
  var q = [];
  items.forEach(function(it) {
    var c = String(it.itemCode || '').trim();
    if (!c) return;
    [c, c.toUpperCase()].forEach(function(v) { var w = '"' + v.replace(/"/g, '') + '"'; if (q.indexOf(w) === -1) q.push(w); });
  });
  var rows = [];
  if (q.length) {
    try {
      rows = await erpFetch('erp_items',
        'select=item_code,description,base_unit,unit_cost,is_active,is_deprecated_2026&item_code=in.(' + q.map(encodeURIComponent).join(',') + ')&limit=1000') || [];
    } catch (e) { erpShowToast('Could not verify the item codes. Check your connection and try again.', 'warning'); return false; }
  }
  var master = {};
  rows.forEach(function(r) { master[String(r.item_code).toUpperCase()] = r; });

  var received = 0, costSeen = {};
  items.forEach(function(it, i) {
    var code = String(it.itemCode || '').trim();
    if (!code) return;
    var n = '#' + (i + 1) + ' ';
    var row = master[code.toUpperCase()];
    if (!row) { problems.push(n + '"' + code + '" is not in the inventory. Pick the item from the search list.'); return; }
    if (row.is_active === false || row.is_deprecated_2026 === true) { problems.push(n + row.item_code + ' is deactivated.'); return; }
    // Same item code may be entered on several lines (e.g. general-use items) as long as the
    // Remarks differ. Only an exact repeat (same code AND same remarks) is blocked as a likely double entry.
    var dupKey = row.item_code + '||' + String(it.remarks || '').trim().toUpperCase();
    if (seen[dupKey]) { problems.push(n + row.item_code + ' has the same Remarks as line #' + seen[dupKey] + '. Change the Remarks to tell them apart, or combine the quantities into one line.'); return; }
    seen[dupKey] = i + 1;

    // Use the master data so code / description / unit always match the inventory
    it.itemCode = row.item_code;
    it.description = row.description || it.description;
    it.unit = row.base_unit || it.unit;

    var req = Number(it.requestedQty) || 0, rec = Number(it.issuedQty) || 0;
    if (req < 0 || rec < 0) problems.push(n + row.item_code + ' has a negative quantity.');
    received += rec;
    if (req > 0 && rec > req) warns.push(n + row.item_code + ': received (' + rec + ') is more than the PO / requested qty (' + req + ').');
    var nc = _mrrParseCost(it.unitCost), oc = Number(row.unit_cost || 0);
    if (rec > 0 && oc > 0 && nc > 0 && Math.abs(nc - oc) / oc >= 0.5) {
      warns.push(n + row.item_code + ': new unit cost ' + _mrrPeso(nc) + ' is ' + Math.round((nc - oc) / oc * 100) + '% vs current ' + _mrrPeso(oc) + '. Typo?');
    }
    if (rec > 0 && nc > 0) {
      if (costSeen[row.item_code] && costSeen[row.item_code].cost !== nc) warns.push(n + row.item_code + ' has a different unit cost than line #' + costSeen[row.item_code].line + ' (' + _mrrPeso(costSeen[row.item_code].cost) + '). The last line (' + _mrrPeso(nc) + ') will be saved as the item cost.');
      costSeen[row.item_code] = { cost: nc, line: i + 1 };
    }
    if (/^(PIECE|PIECES|PCS|PC|UNIT|SET)$/i.test(String(it.unit || '')) && rec % 1 !== 0) warns.push(n + row.item_code + ': decimal quantity (' + rec + ') for unit ' + it.unit + '.');
  });

  if (problems.length) {
    alert('Please fix these before submitting:\n\n' + problems.slice(0, 8).join('\n') + (problems.length > 8 ? '\n…and ' + (problems.length - 8) + ' more' : ''));
    return false;
  }
  if (received <= 0) { erpShowToast('All received quantities are 0 — nothing to receive.', 'warning'); return false; }
  renderItems();   // show the corrected codes / units

  if (warns.length && !confirm('Please double-check:\n\n' + warns.slice(0, 8).join('\n') + '\n\nContinue anyway?')) return false;

  // --- Same DR No. already received? ---
  try {
    var dup = await erpFetch('documents',
      'select=doc_no,vendor,receiving_date&doc_type=eq.MRR&dr_no=eq.' + encodeURIComponent(_mrrState.drNo) + '&order=created_at.desc&limit=3');
    if (dup && dup.length) {
      var list = dup.map(function(d) { return d.doc_no + (d.vendor ? ' (' + d.vendor + ')' : ''); }).join(', ');
      if (!confirm('DR / S.I. No. ' + _mrrState.drNo + ' was already used in: ' + list + '.\n\nThis may be a duplicate receipt. Continue anyway?')) return false;
    }
  } catch (e) { /* check is optional — never block submit if it can't run */ }

  return true;
}

async function submitMrr() {
  if (!window.mrrSignature || !window.mrrSignature.get()) { erpShowToast('Pumirma at i-check ang declaration bago mag-submit.', 'warning'); return; }
  var mrrSig = window.mrrSignature.get();
  if (_mrrState.isSubmitting) return;

  // 1. Validation
  var drNo = document.getElementById('mrrDrNo').value.trim();
  if (!drNo) { erpShowToast('DR No. / S.I. No. is required', 'warning'); return; }
  _mrrState.drNo = drNo;

  var receivingDate = document.getElementById('mrrReceivingDate').value;
  if (!receivingDate) { erpShowToast('Receiving Date is required', 'warning'); return; }
  _mrrState.receivingDate = receivingDate;

  var receivingSite = document.getElementById('mrrReceivingSite').value.trim();
  if (!receivingSite) { erpShowToast('Receiving Site is required', 'warning'); return; }

  _mrrState.vendor = document.getElementById('mrrVendor').value.trim();
  _mrrState.poNo = document.getElementById('mrrPoNo').value.trim();   // typed by hand or from lookup
  _mrrState.receivingSite = receivingSite;
  var _fmtPrfList = window.erpFmtPrfList || function(v) { return v; };
  var _fmtSof = window.erpFmtSof || function(v) { return v; };
  _mrrState.prfNo = _fmtPrfList(document.getElementById('mrrPrfNo').value.trim());
  _mrrState.sofNo = _fmtSof(document.getElementById('mrrSofNoDisplay').value.trim() || document.getElementById('mrrSofNo').value.trim());

  if (_mrrState.items.length === 0) { erpShowToast('No items to submit', 'warning'); return; }

  if (!_mrrState.vendor) { erpShowToast('Vendor / Client is required', 'warning'); return; }

  // Unit Cost is OPTIONAL — an MRR can be saved without it (the item keeps its current cost in the Inventory Master).
  // Only a cost that is typed in (> 0) updates the master; an invalid/negative entry is rejected.
  for (var ci = 0; ci < _mrrState.items.length; ci++) {
    var cit = _mrrState.items[ci], raw = String(cit.unitCost == null ? '' : cit.unitCost).trim();
    if (raw && !(_mrrParseCost(cit.unitCost) > 0)) {
      erpShowToast('Item #' + (ci + 1) + (cit.itemCode ? ' (' + cit.itemCode + ')' : '') + ': Unit Cost must be more than 0, or leave it blank', 'warning');
      var cEl = document.getElementById('mrrItemCost' + ci);
      if (cEl) { cEl.focus(); cEl.classList.add('is-invalid'); setTimeout(function() { cEl.classList.remove('is-invalid'); }, 2500); }
      return;
    }
  }
  if (!(await _mrrPreflight())) return;

  var validItems = [];
  for (var i = 0; i < _mrrState.items.length; i++) {
    var it = _mrrState.items[i];
    if (!it.itemCode || !it.itemCode.trim()) { erpShowToast('Item #' + (i + 1) + ' is missing an item code', 'warning'); return; }
    
    if (!(Number(it.requestedQty) > 0) && !(Number(it.issuedQty) > 0)) { erpShowToast('Item #' + (i + 1) + ' has no quantity', 'warning'); return; }
    if (!_mrrState.vendor) { erpShowToast('Vendor / Client is required', 'warning'); return; }
    validItems.push({
      item_code: it.itemCode,
      description: it.description,
      qty: Number(it.requestedQty) > 0 ? Number(it.requestedQty) : Number(it.issuedQty),
      atl_qty: Number(it.issuedQty) || 0,
      unit: it.unit,
      remarks: it.remarks || ((Number(it.issuedQty) || 0) >= (Number(it.requestedQty) > 0 ? Number(it.requestedQty) : Number(it.issuedQty)) ? 'COMPLETE' : 'PARTIAL')
    });
  }

  // item code -> latest unit cost typed on this MRR (kept OUT of validItems, so it is never saved on / printed with the document)
  var costMap = {}, costRows = [];
  _mrrState.items.forEach(function(it) {
    var c = _mrrParseCost(it.unitCost);
    if (Number(it.issuedQty) > 0 && c > 0 && it.itemCode) costMap[it.itemCode] = c;
  });
  Object.keys(costMap).forEach(function(code, k) { costRows.push({ row: k + 1, item_code: code, unit_cost: costMap[code] }); });

  if (!confirm('Create MRR with ' + validItems.length + ' item(s)?' + (costRows.length ? '\n\nThe unit cost of ' + costRows.length + ' item(s) will also be updated in the Inventory Master / Stock Monitor.' : '\n\nNo unit cost entered — the Inventory Master costs will not be changed.'))) return;

  _mrrState.isSubmitting = true;
  var btn = document.getElementById('btnSubmitMrr');
  var originalHtml = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Creating...';

  try {
    // 2. Kunin lang ang Doc No
    var rpcRes = await fetch(erpUrl('rpc/get_next_doc_number'), {
      method: 'POST',
      headers: erpHeaders(),
      body: JSON.stringify({ p_prefix: 'MRR' })
    });

    if (!rpcRes.ok) throw new Error('RPC Doc Num failed');
    var nextNum = await rpcRes.json();
    var padded = String(nextNum).padStart(7, '0');
    var docNo = 'MRR' + padded;

    var currentUser = localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || 'WAREHOUSE';

    // 3. Tawagin ang RPC (Ito na ang bahala sa lahat ng Insert at Stock Update)
    var processRes = await fetch(erpUrl('rpc/erp_submit_mrr_signed'), {
      method: 'POST',
      headers: erpHeaders(),
      body: JSON.stringify({
        p_doc_no: docNo,
        p_doc_payload: {
          requestor: _mrrState.preparedBy,
          department: '',
          po_no: _mrrState.poNo || '',
          sof_no: _mrrState.sofNo || '',
          prf_no: _mrrState.prfNo,
          vendor: _mrrState.vendor,
          client_name: _mrrState.vendor || _mrrState.client || '',
          dr_no: _mrrState.drNo,
          receiving_site: _mrrState.receivingSite,
          receiving_date: _mrrState.receivingDate,
          date_prepared: new Date().toISOString().split('T')[0],
          prepared_by: _mrrState.preparedBy
        },
        p_items: validItems,
        p_processed_by: currentUser,
        p_signature: mrrSig,
        p_user: localStorage.getItem('ivm_username') || currentUser
      })
    });

    if (!processRes.ok) {
      var errText = await processRes.text();
      throw new Error('RPC Error: ' + processRes.status + ' ' + errText);
    }
    
    var data = await processRes.json();
    if (!data || !data.success) throw new Error(data.error || 'Unknown error');

    erpShowToast('✅ MRR created: ' + docNo, 'success');
    window.mrrSignature.clear();

    // Origin (LOCAL default / IMPORTED). Saved with a separate PATCH so it works even if erp_submit_mrr ignores unknown payload keys.
    var originEl = document.querySelector('input[name="mrrOrigin"]:checked');
    var origin = originEl ? originEl.value : 'LOCAL';
    if (origin === 'IMPORTED') {
      try {
        var oRes = await fetch(erpUrl('documents?doc_no=eq.' + encodeURIComponent(docNo)), {
          method: 'PATCH', headers: erpHeaders(), body: JSON.stringify({ origin: 'IMPORTED' })
        });
        if (!oRes.ok) throw new Error(oRes.status + ' ' + (await oRes.text()));
      } catch (oe) {
        console.error('[submitMrr] origin flag failed', oe);
        erpShowToast('MRR saved, but the Imported flag failed (run imported-origin.sql in Supabase first). Doc: ' + docNo, 'danger');
      }
    }

    // Update Inventory Master / Stock Monitor unit cost (latest cost; sets it if the item had none)
    var costRes = costRows.length ? await _mrrApplyCosts(docNo, costRows, false) : null;   // no cost typed → nothing to update
    _mrrPendingCost = (!costRes || costRes.ok) ? null : { docNo: docNo, rows: costRows };
    if (costRes && !costRes.ok) erpShowToast(costRes.msg, 'danger');

    var prfSummaryHtml = (costRes ? _mrrCostResultHtml(costRes) : '') + (await _mrrPrfSummary(_mrrState.prfNo, _mrrState.poNo));
    showSuccessModal(docNo, prfSummaryHtml);

  } catch(err) {
    console.error('[submitMrr]', err);
    erpShowToast('Failed: ' + err.message, 'danger');
  } finally {
    _mrrState.isSubmitting = false;
    btn.disabled = false;
    btn.innerHTML = originalHtml;
  }
}
// ═══════════════════════════════════════════════════════════
// SUCCESS MODAL
// ═══════════════════════════════════════════════════════════
// What PRF Monitor shows for the PRF(s) this MRR touched (read right after saving)
async function _mrrPrfSummary(prfText, poNo) {
  try {
    var list = _mrrPrfList(prfText);
    var q = list.length
      ? 'prf_no=in.(' + list.map(encodeURIComponent).join(',') + ')'
      : (poNo ? 'po_no=eq.' + encodeURIComponent(poNo) : '');
    if (!q) return '';
    var lines = await erpFetch('prf_items', q + '&select=prf_no,status&limit=2000') || [];
    if (lines.length === 0) return '<div class="text-muted"><i class="bi bi-info-circle me-1"></i>No PRF line is linked to this MRR.</div>';
    var by = {};
    lines.forEach(function(l) {
      var s = String(l.status || 'UNSERVED').toUpperCase();
      by[l.prf_no] = by[l.prf_no] || { UNSERVED: 0, STAGGERED: 0, SERVED: 0, CANCELED: 0 };
      if (by[l.prf_no][s] !== undefined) by[l.prf_no][s]++;
    });
    return '<div class="fw-bold mb-1"><i class="bi bi-file-earmark-text me-1"></i>PRF status now</div>' +
      Object.keys(by).map(function(p) {
        var c = by[p];
        return '<div><strong>' + erpEsc(p) + '</strong> — ' + c.SERVED + ' served · ' + c.STAGGERED + ' staggered · ' + c.UNSERVED + ' unserved' +
          (c.CANCELED ? ' · ' + c.CANCELED + ' canceled' : '') + '</div>';
      }).join('');
  } catch(e) { return ''; }
}

function showSuccessModal(docNo, prfInfoHtml) {
  document.getElementById('successDocNo').textContent = docNo;
  var infoEl = document.getElementById('successPrfInfo');
  if (infoEl) infoEl.innerHTML = prfInfoHtml || '';
  
  var base = window.location.origin + window.location.pathname.replace(/[^\/]*$/, '');
  var qrData = base + 'form.html?doc=' + encodeURIComponent(docNo);
  var qrUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=' + encodeURIComponent(qrData);
  document.getElementById('successQrImg').src = qrUrl;

  var modalEl = document.getElementById('successModal');
  var modal = new bootstrap.Modal(modalEl);
  modal.show();

  modalEl.addEventListener('hidden.bs.modal', function onHide() {
    modalEl.removeEventListener('hidden.bs.modal', onHide);
    resetFormSilent();
  }, { once: true });
}

// ═══════════════════════════════════════════════════════════
// RESET
// ═══════════════════════════════════════════════════════════
function resetFormSilent() {
  _mrrState.poNo = '';
  _mrrState.sofNo = '';
  _mrrState.prfNo = '';
  _mrrState.client = '';
  _mrrState.vendor = '';
  _mrrState.drNo = '';
  _mrrState.items = [];

  document.getElementById('mrrPoNo').value = '';
  document.getElementById('mrrPrfNo').value = '';
  document.getElementById('mrrVendor').value = '';
  document.getElementById('mrrDrNo').value = '';

  var sof1 = document.getElementById('mrrSofNo');
  var sof2 = document.getElementById('mrrSofNoDisplay');
  if (sof1) sof1.value = '';
  if (sof2) sof2.value = '';

  _mrrState.prfLines = [];
  var pi = document.getElementById('mrrPrfInfo'); if (pi) pi.innerHTML = '';
  document.getElementById('poStatus').innerHTML = '';
  document.getElementById('poLookupResult').className = 'alert alert-secondary mb-0 py-2';
  document.getElementById('poLookupResult').innerHTML = '<span class="text-muted small">Enter a PO No. and click Lookup, or skip it and fill in the details yourself.</span>';

  renderItems();

  console.log('[Reset MRR] Form cleared.');
}

function resetForm() {
  if (!confirm('Reset the form? All unsaved data will be lost.')) return;
  resetFormSilent();
  erpShowToast('Form reset', 'info');
}

function closeSuccessAndReset() {
  var modalEl = document.getElementById('successModal');
  var modal = bootstrap.Modal.getInstance(modalEl);
  if (modal) modal.hide();
}

// ═══════════════════════════════════════════════════════════
// GLOBAL: Hide dropdowns on outside click + scroll
// ═══════════════════════════════════════════════════════════
document.addEventListener('click', function(e) {
  if (!e.target.closest('.item-search-dropdown') &&
      !e.target.classList.contains('item-code-input')) {
    document.querySelectorAll('.item-search-dropdown').forEach(function(el) {
      el.classList.add('d-none');
    });
  }
});

window.addEventListener('scroll', function() {
  document.querySelectorAll('.item-search-dropdown:not(.d-none)').forEach(function(dropdown) {
    var idx = dropdown.id.replace('mrrDropdown', '');
    var input = document.getElementById('mrrItemCode' + idx);
    if (input) _positionMrrDropdown(dropdown, input);
  });
}, { passive: true });

window.addEventListener('resize', function() {
  document.querySelectorAll('.item-search-dropdown:not(.d-none)').forEach(function(el) {
    el.classList.add('d-none');
  });
});

// ═══════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════
function erpEsc(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function erpShowToast(msg, type) {
  var toastEl = document.getElementById('erpToast');
  if (!toastEl) { console.log('[Toast]', type, msg); return; }
  document.getElementById('erpToastBody').textContent = msg;
  var toast = bootstrap.Toast.getOrCreateInstance(toastEl, { delay: 3500 });
  toast.show();
}

console.log('✅ new-mrr.js v5.0 loaded (Direct Insert + Clean)');
