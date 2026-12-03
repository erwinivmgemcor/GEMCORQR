// ============================================================
// GEMCOR ERP — Process MRS (Material Return Slip) — Warehouse
// v1.1 — rebuilt (the old file was an accidental copy of process-mrs.html,
//        which is why the page stayed on "Loading...")
//
// Flow: warehouse verifies the ACTUAL returned qty per line (<= requested qty),
// then one RPC (erp_process_mrs_verification) saves the lines, puts the returned qty back
// to on-hand via the stock ledger, and marks the MRS processed (one-shot).
// Stock rules live in the database — this page never writes stock directly.
// ============================================================

var _process = {
  docNo: '',
  docType: 'MRS',
  doc: null,
  items: [],
  scanner: null,
  scannerActive: false,
  currentQtyItem: null,
  isSubmitting: false
};

// ═══════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', function () {
  console.log('[Process MRS] Initializing v1.1...');

  var urlParams = new URLSearchParams(window.location.search);
  _process.docNo = (urlParams.get('doc') || '').trim();

  if (!_process.docNo) {
    document.getElementById('docNoTitle').innerHTML = '<i class="bi bi-exclamation-triangle text-danger me-2"></i>No document specified';
    document.getElementById('docMetaInfo').textContent = 'Please select a document from All Requests';
    return;
  }

  processCheckHealth();
  loadDocument();

  var manualInput = document.getElementById('manualItemInput');
  if (manualInput) {
    manualInput.addEventListener('keypress', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); manualItemVerify(); }
    });
  }
  var qtyModalInput = document.getElementById('qtyModalInput');
  if (qtyModalInput) {
    qtyModalInput.addEventListener('keypress', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); confirmQty(); }
    });
  }
  var batchInput = document.getElementById('batchQtyInput');
  if (batchInput) {
    batchInput.addEventListener('keypress', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); confirmBatchVerify(); }
    });
  }
});

async function processCheckHealth() {
  try {
    if (typeof erpHealthCheck !== 'function') return;
    var result = await erpHealthCheck();
    var badge = document.getElementById('erpHealthBadge');
    if (!badge) return;
    var text = document.getElementById('erpHealthText');
    var dot = badge.querySelector('.dot');
    if (result.success) {
      dot.className = 'dot dot-ok';
      text.textContent = 'Connected (' + result.latency + 'ms)';
    } else {
      dot.className = 'dot dot-error';
      text.textContent = 'Offline';
    }
  } catch (e) {}
}

// ═══════════════════════════════════════════════════════════
// LOAD DOCUMENT + ITEMS
// ═══════════════════════════════════════════════════════════
function showLoadError(title, detail) {
  var t = document.getElementById('docNoTitle');
  if (t) t.innerHTML = '<i class="bi bi-exclamation-triangle text-danger me-2"></i>' + erpEsc(title);
  var m = document.getElementById('docMetaInfo');
  if (m) m.textContent = detail || '';
  var body = document.getElementById('itemsBody');
  if (body) body.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-danger">' + erpEsc(detail || title) + '</td></tr>';
}

async function loadDocument() {
  try {
    var docRes = await erpFetch('documents', 'doc_no=eq.' + encodeURIComponent(_process.docNo) + '&limit=1');
    if (!docRes || docRes.length === 0) {
      showLoadError('Document not found', _process.docNo + ' does not exist.');
      erpShowToast('Document not found', 'danger');
      return;
    }
    _process.doc = docRes[0];

    var docType = String(_process.doc.doc_type || '').toUpperCase();
    if (docType && docType !== 'MRS') {
      // wrong page — send to the right one
      var target = docType === 'MRIF' ? 'process-mrif.html' : (docType === 'MRR' ? 'process-mrr.html' : null);
      if (target) { window.location.replace(target + '?doc=' + encodeURIComponent(_process.docNo)); return; }
    }

    var status = String(_process.doc.status || '').toUpperCase();

    if (status === 'CANCELLED') {
      showLoadError(_process.docNo + ' — CANCELLED', 'This MRS is cancelled and can no longer be processed.');
      erpShowToast(_process.docNo + ' ay CANCELLED na at hindi na maipoproseso.', 'warning');
      setTimeout(function () { window.location.href = 'all-requests.html'; }, 1800);
      return;
    }

    // MRS is one-shot: once processed it must not be processed again (would double the on-hand)
    if (_process.doc.processed_at) {
      renderDocInfo();
      showLoadError(_process.docNo + ' — already processed', 'This MRS was already verified/processed' +
        (_process.doc.processed_by ? ' by ' + _process.doc.processed_by : '') + '.');
      erpShowToast(_process.docNo + ' ay processed na.', 'warning');
      var btnDone = document.getElementById('btnSubmitProcess');
      if (btnDone) { btnDone.disabled = true; btnDone.innerHTML = '<i class="bi bi-check-circle me-1"></i>Already processed'; }
      return;
    }

    // lock: stop two staff from processing the same MRS
    if ((status === 'PENDING' || status === 'PARTIAL') && window.erpDocLock) {
      var gotLock = await erpDocLock.guard(_process.docNo);
      if (!gotLock) return;
    }

    var itemsRes = await erpFetch('doc_items', 'doc_no=eq.' + encodeURIComponent(_process.docNo) + '&order=line_no.asc');

    _process.items = (itemsRes || []).map(function (it) {
      var req = Number(it.requested_qty != null ? it.requested_qty : (it.qty || 0));
      return {
        id: it.id,
        lineNo: it.line_no,
        itemCode: it.item_code || '',
        description: it.description || '',
        requestedQty: req,
        returnedQty: req,            // default shown in the popup = requested qty
        unit: it.unit || 'PIECE',
        remarks: it.remarks || '',
        verified: false,
        selected: false,
        scanned: false
      };
    });

    renderDocInfo();
    renderItems();
    console.log('[Process MRS] Loaded', _process.docNo, 'items:', _process.items.length);

  } catch (err) {
    console.error('[loadDocument]', err);
    showLoadError('Failed to load', err.message);
    erpShowToast('Failed to load: ' + err.message, 'danger');
  }
}

function renderDocInfo() {
  var doc = _process.doc;
  if (!doc) return;

  document.getElementById('docNoTitle').innerHTML =
    '<i class="bi bi-arrow-counterclockwise me-2"></i>' + erpEsc(doc.doc_no);

  var metaParts = [];
  if (doc.requestor) metaParts.push('<i class="bi bi-person me-1"></i>' + erpEsc(doc.requestor));
  if (doc.department) metaParts.push('<i class="bi bi-building me-1"></i>' + erpEsc(doc.department));
  if (doc.jo_no) metaParts.push('<i class="bi bi-hash me-1"></i>JO ' + erpEsc(doc.jo_no));
  if (doc.gem_so_no) metaParts.push('<i class="bi bi-file-text me-1"></i>' + erpEsc(doc.gem_so_no));
  if (doc.client_name) metaParts.push('<i class="bi bi-shop me-1"></i>' + erpEsc(doc.client_name));
  if (doc.project) metaParts.push('<i class="bi bi-geo-alt me-1"></i>' + erpEsc(doc.project));
  document.getElementById('docMetaInfo').innerHTML = metaParts.join(' &nbsp;·&nbsp; ') || '—';

  var status = String(doc.status || 'PENDING').toUpperCase();
  var badge = document.getElementById('docStatusBadge');
  badge.textContent = status;
  badge.className = 'badge';
  if (status === 'COMPLETED') badge.className += ' bg-success';
  else if (status === 'PARTIAL') badge.className += ' bg-info text-dark';
  else if (status === 'PENDING') badge.className += ' bg-warning text-dark';
  else badge.className += ' bg-secondary';

  document.title = 'Process ' + doc.doc_no + ' — GEMCOR ERP';
}

function renderItems() {
  var tbody = document.getElementById('itemsBody');
  if (!tbody) return;

  if (_process.items.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-muted">No items found</td></tr>';
    updateProgress();
    return;
  }

  var html = '';
  _process.items.forEach(function (it, idx) {
    var rowStyle = '';
    if (it.verified) rowStyle = 'style="background:#ecfdf5;"';
    else if (it.scanned) rowStyle = 'style="background:#fffbeb;"';

    var shown = it.verified ? it.returnedQty : '—';
    var cls = it.verified
      ? (it.returnedQty < it.requestedQty ? 'text-warning fw-bold' : 'text-success fw-bold')
      : 'text-muted';

    html += '<tr ' + rowStyle + ' data-idx="' + idx + '">' +
      '<td><input type="checkbox" class="item-select-cb" data-idx="' + idx + '"' + (it.selected ? ' checked' : '') +
        ' onchange="toggleItemSelect(' + idx + ', this.checked)"></td>' +
      '<td>' + (idx + 1) + '</td>' +
      '<td><code>' + erpEsc(it.itemCode) + '</code></td>' +
      '<td>' + erpEsc(it.description || '—') + '</td>' +
      '<td class="text-center">' + it.requestedQty + '</td>' +
      '<td class="text-center ' + cls + '">' + shown + '</td>' +
      '<td class="text-center">' + erpEsc(it.unit) + '</td>' +
      '<td>' +
        '<input type="text" class="form-control form-control-sm item-remarks" data-idx="' + idx + '" value="' + erpEsc(it.remarks) +
          '" placeholder="Optional" onchange="updateRemarks(' + idx + ', this.value)">' +
        '<button class="btn btn-sm btn-outline-primary w-100 mt-1 py-1" style="font-size:0.75rem;" onclick="openQtyModal(' + idx + ')">' +
          '<i class="bi bi-pencil-square me-1"></i> ' + (it.verified ? 'Edit' : 'Verify') +
        '</button>' +
      '</td>' +
    '</tr>';
  });
  tbody.innerHTML = html;

  var lbl = document.getElementById('itemsCountLabel');
  if (lbl) lbl.textContent = '(' + _process.items.length + ' items)';
  updateProgress();
}

function toggleItemSelect(idx, checked) {
  if (_process.items[idx]) _process.items[idx].selected = checked;
}

function updateRemarks(idx, value) {
  if (_process.items[idx]) _process.items[idx].remarks = value;
}

// ═══════════════════════════════════════════════════════════
// SCANNER
// ═══════════════════════════════════════════════════════════
function toggleScanner() {
  if (_process.scannerActive) stopScanner();
  else startScanner();
}

function startScanner() {
  if (_process.scanner) return;
  if (typeof Html5Qrcode === 'undefined') {
    erpShowToast('Scanner library not loaded. Use Manual Input.', 'warning');
    return;
  }
  var reader = document.getElementById('reader');
  if (!reader) return;

  _process.scanner = new Html5Qrcode('reader');
  Html5Qrcode.getCameras().then(function (cameras) {
    if (!cameras || cameras.length === 0) {
      erpShowToast('No camera found', 'warning');
      _process.scanner = null;
      return;
    }
    var back = cameras.find(function (c) { return String(c.label || '').toLowerCase().indexOf('back') !== -1; });
    var camId = (back || cameras[0]).id;

    _process.scanner.start(camId, { fps: 10, qrbox: { width: 250, height: 250 } }, onScanSuccess, function () {})
      .then(function () {
        _process.scannerActive = true;
        var b = document.getElementById('btnToggleScanner');
        b.innerHTML = '<i class="bi bi-x-circle me-1"></i>Stop Camera';
        b.className = 'btn btn-sm btn-danger';
      }).catch(function (err) {
        _process.scanner = null;
        erpShowToast('Camera error: ' + err, 'danger');
      });
  }).catch(function () {
    _process.scanner = null;
    erpShowToast('Camera access denied', 'danger');
  });
}

function stopScanner() {
  if (!_process.scanner) return;
  _process.scanner.stop().then(function () {
    _process.scanner.clear();
    _process.scanner = null;
    _process.scannerActive = false;
    var b = document.getElementById('btnToggleScanner');
    b.innerHTML = '<i class="bi bi-camera-video me-1"></i>Start Camera';
    b.className = 'btn btn-sm btn-outline-secondary';
  }).catch(function () {});
}

var _lastScan = { code: '', at: 0 };
function onScanSuccess(decodedText) {
  var code = extractItemCode(decodedText);
  if (!code) { updateScanStatus('Not an item QR: ' + decodedText, 'danger'); return; }
  // the camera fires many times per second — ignore the same code for 3s
  var now = Date.now();
  if (code === _lastScan.code && now - _lastScan.at < 3000) return;
  _lastScan = { code: code, at: now };
  processScannedItem(code);
}

function extractItemCode(text) {
  if (!text) return '';
  var raw = String(text).trim().replace(/^["'\s]+|["'\s]+$/g, '');
  var m = raw.match(/[?&](?:code|item|id|inventory)=([^&\s]+)/i);
  if (m) return decodeURIComponent(m[1]).trim();
  if (/[?&]doc=/i.test(raw)) return '';
  return raw;
}

function processScannedItem(code) {
  var up = String(code).toUpperCase();
  var matchIdx = -1;
  for (var i = 0; i < _process.items.length; i++) {
    if (String(_process.items[i].itemCode).toUpperCase() === up) { matchIdx = i; break; }
  }
  if (matchIdx === -1) {
    updateScanStatus('Item not in this MRS: ' + code, 'danger');
    playErrorBeep();
    return;
  }
  _process.items[matchIdx].scanned = true;
  updateScanStatus('Scanned: ' + code, 'success');
  playSuccessBeep();
  openQtyModal(matchIdx);
}

function updateScanStatus(msg, type) {
  var el = document.getElementById('scanStatus');
  if (!el) return;
  el.className = 'alert alert-' + type + ' py-2 small mb-0';
  el.innerHTML = '<i class="bi bi-info-circle me-1"></i><span id="scanStatusText">' + erpEsc(msg) + '</span>';
}

function manualItemVerify() {
  var input = document.getElementById('manualItemInput');
  if (!input) return;
  var code = (input.value || '').trim();
  if (!code) return;
  input.value = '';
  processScannedItem(code);
}

// ═══════════════════════════════════════════════════════════
// QTY MODAL  (process-unit-edit.js wraps openQtyModal/confirmQty — keep them global)
// ═══════════════════════════════════════════════════════════
function openQtyModal(idx) {
  var item = _process.items[idx];
  if (!item) return;
  _process.currentQtyItem = { idx: idx, item: item };

  document.getElementById('qtyModalItemCode').textContent = item.itemCode;
  document.getElementById('qtyModalItemDesc').textContent = item.description || '—';
  document.getElementById('qtyModalExpected').value = item.requestedQty + ' ' + item.unit;
  document.getElementById('qtyModalInput').value = item.verified ? item.returnedQty : item.requestedQty;
  document.getElementById('qtyModalRemarks').value = item.remarks || '';

  bootstrap.Modal.getOrCreateInstance(document.getElementById('qtyModal')).show();
  setTimeout(function () {
    var input = document.getElementById('qtyModalInput');
    input.focus();
    input.select();
  }, 300);
}

function confirmQty() {
  if (!_process.currentQtyItem) return;
  var item = _process.currentQtyItem.item;

  var raw = document.getElementById('qtyModalInput').value;
  var qty = parseFloat(raw);
  var remarks = (document.getElementById('qtyModalRemarks').value || '').trim();

  if (raw === '' || isNaN(qty) || qty < 0) {
    erpShowToast('Enter a valid quantity (0 or more)', 'warning');
    return;
  }
  if (qty > item.requestedQty) {
    erpShowToast('Qty cannot exceed requested return qty (' + item.requestedQty + ')', 'warning');
    return;
  }

  item.returnedQty = qty;
  item.remarks = remarks;
  item.verified = true;
  item.scanned = false;

  var inst = bootstrap.Modal.getInstance(document.getElementById('qtyModal'));
  if (inst) inst.hide();
  renderItems();
  erpShowToast('✓ ' + item.itemCode + ' verified', 'success');
}

// ═══════════════════════════════════════════════════════════
// SELECT + BATCH VERIFY
// ═══════════════════════════════════════════════════════════
function selectAllItems() {
  _process.items.forEach(function (it) { it.selected = true; });
  var cb = document.getElementById('selectAllCheckbox'); if (cb) cb.checked = true;
  renderItems();
}

function deselectAllItems() {
  _process.items.forEach(function (it) { it.selected = false; });
  var cb = document.getElementById('selectAllCheckbox'); if (cb) cb.checked = false;
  renderItems();
}

// called as onchange="toggleSelectAllCheckbox(this)" → receives the checkbox element
function toggleSelectAllCheckbox(el) {
  var checked = (el && typeof el === 'object') ? !!el.checked : !!el;
  _process.items.forEach(function (it) { it.selected = checked; });
  renderItems();
}

function openBatchVerify() {
  var n = _process.items.filter(function (it) { return it.selected; }).length;
  if (n === 0) { erpShowToast('Select at least one item', 'warning'); return; }
  document.getElementById('batchCount').textContent = n;
  document.getElementById('batchQtyInput').value = '';
  bootstrap.Modal.getOrCreateInstance(document.getElementById('batchModal')).show();
  setTimeout(function () { document.getElementById('batchQtyInput').focus(); }, 300);
}

// Blank = each line's requested qty. A number = that qty, capped at each line's requested qty.
function confirmBatchVerify() {
  var raw = document.getElementById('batchQtyInput').value;
  var useRequested = (raw === '');
  var qty = parseFloat(raw);
  if (!useRequested && (isNaN(qty) || qty < 0)) {
    erpShowToast('Enter a valid quantity (or leave blank to use requested qty)', 'warning');
    return;
  }
  var applied = 0;
  _process.items.forEach(function (it) {
    if (!it.selected) return;
    it.returnedQty = useRequested ? it.requestedQty : Math.min(qty, it.requestedQty);
    it.verified = true;
    it.selected = false;
    applied++;
  });
  var inst = bootstrap.Modal.getInstance(document.getElementById('batchModal'));
  if (inst) inst.hide();
  var cb = document.getElementById('selectAllCheckbox'); if (cb) cb.checked = false;
  renderItems();
  erpShowToast('✓ ' + applied + ' item(s) verified', 'success');
}

// ═══════════════════════════════════════════════════════════
// PROGRESS
// ═══════════════════════════════════════════════════════════
function processGetSummary() {
  var total = _process.items.length, unverified = 0, short = 0;
  _process.items.forEach(function (it) {
    if (!it.verified) unverified++;
    else if (Number(it.returnedQty) < Number(it.requestedQty)) short++;
  });
  return { total: total, unverified: unverified, short: short, ready: total > 0 && unverified === 0 };
}

function updateProgress() {
  var s = processGetSummary();
  var verified = s.total - s.unverified;
  var lbl = document.getElementById('progressLabel');
  if (lbl) lbl.textContent = verified + ' / ' + s.total + ' verified';

  var btn = document.getElementById('btnSubmitProcess');
  if (!btn || _process.isSubmitting) return;

  if (s.total === 0 || !s.ready) {
    btn.disabled = true;
    btn.className = 'btn btn-success btn-lg';
    btn.innerHTML = '<i class="bi bi-check-circle me-1"></i>' +
      (s.total === 0 ? 'No items' : 'Verify all items first (' + s.unverified + ' left)');
  } else if (s.short > 0) {
    btn.disabled = false;
    btn.className = 'btn btn-warning btn-lg';
    btn.innerHTML = '<i class="bi bi-exclamation-circle me-1"></i>Submit (' + s.short + ' with less than requested)';
  } else {
    btn.disabled = false;
    btn.className = 'btn btn-success btn-lg';
    btn.innerHTML = '<i class="bi bi-check-circle me-1"></i>Submit (' + s.total + ')';
  }
}

// ═══════════════════════════════════════════════════════════
// SUBMIT  → rpc/erp_process_mrs_verification   (stock is handled inside the database)
// ═══════════════════════════════════════════════════════════
async function submitProcess() {
  if (_process.isSubmitting) return;
  var s = processGetSummary();
  if (!s.ready) { erpShowToast('Verify all items first', 'warning'); return; }

  if (window.erpDocLock && !(await erpDocLock.verify(_process.docNo))) return;

  var totalReturn = _process.items.reduce(function (a, it) { return a + Number(it.returnedQty || 0); }, 0);
  var msg = 'Submit ' + _process.docNo + '?\n\n• Lines: ' + s.total +
    (s.short ? '\n• Lines with LESS than requested: ' + s.short : '') +
    '\n\nThe verified returned qty will be added back to ON-HAND.' +
    '\nThis is final — the MRS will leave the queue even if the returned qty is less than requested.' +
    (totalReturn === 0 ? '\n\n⚠ All returned quantities are 0 — nothing will be added to stock.' : '');
  if (!confirm(msg)) return;

  _process.isSubmitting = true;
  var btn = document.getElementById('btnSubmitProcess');
  var originalHtml = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Submitting...';

  try {
    var currentUser = localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || 'WAREHOUSE';

    var itemsPayload = _process.items.map(function (it) {
      return { id: it.id, issued_qty: Number(it.returnedQty), remarks: it.remarks || '' };
    });

    var res = await fetch(erpUrl('rpc/erp_process_mrs_verification'), {
      method: 'POST',
      headers: erpHeaders(),
      body: JSON.stringify({
        p_doc_no: _process.docNo,
        p_items: itemsPayload,
        p_processed_by: currentUser
      })
    });

    var text = await res.text(), data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) {}

    if (!res.ok) {
      var m = (data && [data.message, data.details, data.hint].filter(Boolean).join(' | ')) || text || ('HTTP ' + res.status);
      if (res.status === 404 || /could not find the function|PGRST202/i.test(m)) {
        throw new Error('Wala pa sa Supabase ang function erp_process_mrs_verification (o iba ang parameters). Walang nabago sa stock. — ' + m);
      }
      console.error('[erp_process_mrs_verification] HTTP ' + res.status, itemsPayload, text);
      throw new Error(m);
    }
    if (!data || data.success === false) {
      throw new Error((data && (data.error || data.message)) || 'Failed to process MRS');
    }

    if (window.erpDocLock) { try { erpDocLock.release(_process.docNo); } catch (e) {} }

    document.getElementById('successDocNo').textContent = _process.docNo;
    document.getElementById('successStatus').textContent = data.status || (s.short ? 'PROCESSED (partial return)' : 'COMPLETED');
    bootstrap.Modal.getOrCreateInstance(document.getElementById('successModal')).show();

  } catch (err) {
    console.error('[submitProcess] ERROR:', err);
    erpShowToast('Submit failed: ' + err.message, 'danger');
    alert('Submit failed:\n\n' + err.message);
    btn.disabled = false;
    btn.innerHTML = originalHtml;
  } finally {
    _process.isSubmitting = false;
    if (!document.getElementById('successModal').classList.contains('show')) updateProgress();
  }
}

function cancelProcess() {
  if (!confirm('Cancel and return to queue?')) return;
  var go = function () { window.location.href = 'all-requests.html'; };
  if (window.erpDocLock) { erpDocLock.release(_process.docNo).then(go, go); setTimeout(go, 1500); }
  else go();
}

// ═══════════════════════════════════════════════════════════
// BEEPS
// ═══════════════════════════════════════════════════════════
var _audioCtx = null;
function _getAudioCtx() {
  if (!_audioCtx) {
    try { _audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
  }
  return _audioCtx;
}
function playSuccessBeep() {
  try {
    var ctx = _getAudioCtx(); if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    var osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.1);
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
    osc.start(); osc.stop(ctx.currentTime + 0.3);
  } catch (e) {}
}
function playErrorBeep() {
  try {
    var ctx = _getAudioCtx(); if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    var osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type = 'square';
    osc.frequency.setValueAtTime(200, ctx.currentTime);
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
    osc.start(); osc.stop(ctx.currentTime + 0.4);
  } catch (e) {}
}

// ═══════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════
function erpEsc(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function erpShowToast(msg, type) {
  var toastEl = document.getElementById('erpToast');
  if (!toastEl || typeof bootstrap === 'undefined') { console.log('[Toast]', type, msg); return; }
  document.getElementById('erpToastBody').textContent = msg;
  bootstrap.Toast.getOrCreateInstance(toastEl, { delay: 4000 }).show();
}

console.log('✅ process-mrs.js v1.1 loaded');
