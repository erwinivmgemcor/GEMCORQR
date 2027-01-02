// ============================================================
// GEMCOR ERP — Print Preview System (Supabase-first)
// Reused from main system, adapted for ERP
// v1.0 — No GAS, pure Supabase reads
// ============================================================

// ═══════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════
function _printEsc(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _printQrData(docNo) {
  if (!docNo) return '';
  var base = window.location.origin + window.location.pathname.replace(/[^\/]*$/, '');
  return base + 'form.html?doc=' + encodeURIComponent(docNo);
}

function _printQrUrl(data, size) {
  size = size || 120;
  return 'https://api.qrserver.com/v1/create-qr-code/?size=' + size + 'x' + size +
         '&data=' + encodeURIComponent(data) +
         '&qzone=1&margin=0';
}

var _printQrDataUrlCache = {};

async function _printQrToDataUrl(data, size) {
  size = size || 120;
  var cacheKey = size + '_' + data;
  if (_printQrDataUrlCache[cacheKey]) return _printQrDataUrlCache[cacheKey];

  var url = _printQrUrl(data, size);
  try {
    var res = await fetch(url, { mode: 'cors', cache: 'force-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var blob = await res.blob();
    var dataUrl = await new Promise(function(resolve, reject) {
      var reader = new FileReader();
      reader.onloadend = function() { resolve(reader.result); };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    _printQrDataUrlCache[cacheKey] = dataUrl;
    return dataUrl;
  } catch(e) {
    console.warn('[QR] Could not embed QR for:', data, e.message);
    return '';
  }
}

async function _printEmbedQrInHtml(html) {
  if (!html) return html;

  var regex = /<img\s+([^>]*?)data-qr="([^"]*)"([^>]*?)data-qr-size="(\d+)"([^>]*?)>/g;
  var matches = [];
  var m;
  while ((m = regex.exec(html)) !== null) {
    matches.push({
      full: m[0],
      before: m[1],
      data: decodeURIComponent(m[2]),
      after: m[3],
      size: parseInt(m[4], 10) || 120,
      trailing: m[5]
    });
  }

  if (matches.length === 0) return html;

  var conversions = matches.map(function(match) {
    return _printQrToDataUrl(match.data, match.size).then(function(dataUrl) {
      if (!dataUrl) return null;
      var newImg = '<img ' + match.before +
        'src="' + dataUrl + '" ' +
        match.after +
        match.trailing +
        '>';
      return { old: match.full, new: newImg };
    });
  });

  var results = await Promise.all(conversions);

  results.forEach(function(r) {
    if (r && r.old && r.new) {
      html = html.split(r.old).join(r.new);
    }
  });

  return html;
}

// ═══════════════════════════════════════════════════════════
// CLEAN REMARKS
// ═══════════════════════════════════════════════════════════
function _cleanRemarksForPrint(remarks) {
  if (!remarks) return '';
  var s = String(remarks).trim();
  s = s.replace(/\s*\((SERVED|PENDING|PARTIAL|COMPLETE|BALANCED)\)\s*/gi, ' ');
  s = s.replace(/\b(SERVED|PENDING|PARTIAL|COMPLETE|BALANCED)\b/gi, '');
  s = s.replace(/\s*\|\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return s;
}

function _displayDocNoErp(docNo) {
  if (!docNo) return '';
  if (docNo.indexOf('Bal.') === 0) {
    var rest = docNo.substring(4);
    var cleaned = rest.replace(/-\w+$/, '');
    return 'Bal.' + cleaned;
  }
  return String(docNo).replace(/-\w+$/, '').replace(/-\w+-\w+$/, '');
}

// ═══════════════════════════════════════════════════════════
// BUILD MRIF HTML (adapted from main system)
// ═══════════════════════════════════════════════════════════
function buildErpMrifHtml(docNo, info, items) {
  var requestor = _printEsc(info.Requestor || info.requestor || '');
  var department = _printEsc(info.Department || info.department || '');
  
  // ✅ Multi-level fallback: Date → date_prepared → created_at → today
  var dateRaw = info.Date 
             || info.date 
             || info['Date Prepared'] 
             || info['date_prepared'] 
             || info.created_at 
             || new Date().toISOString();
  
  // ...
  var gemSo = _printEsc(info['GEM SO No.'] || info.gemSoNo || '');
  var joNo = _printEsc(info['JO No.'] || info.joNo || '');
  var client = _printEsc(info['Client Name'] || info.clientName || '');
  var project = _printEsc(info.Project || info.project || '');

  var isBal = docNo.indexOf('Bal.') === 0;
  var displayDocNo = _displayDocNoErp(docNo);
  var titleText = isBal ? 'MATERIALS REQUEST AND ISSUANCE FORM (BALANCE)' : 'MATERIALS REQUEST AND ISSUANCE FORM';

  var dateStr = dateRaw;
  try {
    var d = new Date(dateRaw);
    if (!isNaN(d.getTime()) && d.getFullYear() > 2000) {
      var months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
      dateStr = months[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    }
  } catch(e) {}
  dateStr = _printEsc(dateStr);

  var itemsHtml = '';
  if (items && items.length > 0) {
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var codeRaw = it.inventoryId || it.itemCode || it.code || '';
      var code = _printEsc(codeRaw);
      var desc = _printEsc(it.description || it.desc || '');
      var qty = it.expectedQty || it.qty || it.requestedQty || 0;
      var issued = it.actualQty || it.issuedQty || it.atlQty || 0;
      var issuedDisplay = (issued === 0 || issued === '') ? '' : issued;
      var unit = _printEsc(it.unit || 'PIECE');
      var remarks = _printEsc(_cleanRemarksForPrint(it.remarks || ''));

      itemsHtml += '<tr>' +
        '<td class="td-center">' + (i + 1) + '</td>' +
        '<td class="td-center">' + code + '</td>' +
        '<td class="td-center qr-cell"><img class="print-qr-sm" alt="" data-qr="' + encodeURIComponent(codeRaw) + '" data-qr-size="32"></td>' +
        '<td class="td-left">' + desc + '</td>' +
        '<td class="td-center">' + qty + '</td>' +
        '<td class="td-center">' + issuedDisplay + '</td>' +
        '<td class="td-center">' + unit + '</td>' +
        '<td class="td-center">' + remarks + '</td>' +
        '</tr>';
    }
  } else {
    itemsHtml += '<tr><td class="td-center" colspan="8" style="padding:20px;color:#999;font-style:italic;">No items found</td></tr>';
  }

  var docQrData = _printQrData(docNo);

  return '<div class="mrif-print-sheet">' +
    '<div class="mrif-header">' +
      '<div class="mrif-logo"><img src="../gemcor-logo.png" alt="GEMCOR"></div>' +
      '<div class="mrif-docno">' +
        '<div><span class="mrif-dn-label">MRIF No.:</span><span class="mrif-dn-box">' + _printEsc(displayDocNo) + '</span></div>' +
        '<div class="mrif-doc-qr"><img class="print-qr-lg" alt="MRIF QR" data-qr="' + encodeURIComponent(docQrData) + '" data-qr-size="62"></div>' +
      '</div>' +
    '</div>' +
    '<div class="mrif-title">' + titleText + '</div>' +
    '<table class="mrif-meta mrif-meta-grid">' +
      '<colgroup><col style="width:19%"><col style="width:31%"><col style="width:19%"><col style="width:31%"></colgroup>' +
      '<tr><td class="meta-label">REQUESTOR:</td><td class="meta-value">' + (requestor || '&nbsp;') + '</td><td class="meta-label">DEPT/SEC:</td><td class="meta-value">' + (department || '&nbsp;') + '</td></tr>' +
      '<tr><td class="meta-label">GEM SO No.:</td><td class="meta-value meta-strong">' + (gemSo || '&nbsp;') + '</td><td class="meta-label">JO No.:</td><td class="meta-value meta-strong">' + (joNo || '&nbsp;') + '</td></tr>' +
      '<tr><td class="meta-label">CLIENT NAME:</td><td class="meta-value">' + (client || '&nbsp;') + '</td><td class="meta-label">PROJECT:</td><td class="meta-value">' + (project || '&nbsp;') + '</td></tr>' +
      '<tr><td class="meta-label">DATE:</td><td class="meta-value meta-strong">' + (dateStr || '&nbsp;') + '</td><td class="meta-label"></td><td></td></tr>' +
    '</table>' +
    '<table class="mrif-items">' +
      '<thead><tr>' +
        '<th style="width:5%">ITEM<br>NO.</th>' +
        '<th style="width:14%">ITEM<br>CODE</th>' +
        '<th style="width:7%">QR<br>IMG</th>' +
        '<th style="width:35%">ITEM DESCRIPTION</th>' +
        '<th style="width:9%">REQ.<br>QTY</th>' +
        '<th style="width:9%">ISSUED<br>QTY</th>' +
        '<th style="width:7%">UNIT</th>' +
        '<th style="width:14%">REMARKS</th>' +
      '</tr></thead>' +
      '<tbody>' + itemsHtml + '</tbody>' +
    '</table>' +
    '<div class="mrif-sigs">' +
      '<div class="mrif-sig">' +
        '<div class="mrif-sig-name">ANGEL / JOMAR / RICHEL / ERWIN / MARCEL</div>' +
        '<div class="mrif-sig-line"></div>' +
        '<div class="mrif-sig-label">ISSUED BY</div>' +
      '</div>' +
      '<div class="mrif-sig">' +
        '<div class="mrif-sig-name">&nbsp;</div>' +
        '<div class="mrif-sig-line"></div>' +
        '<div class="mrif-sig-label">CHECKED BY</div>' +
      '</div>' +
      '<div class="mrif-sig">' +
        '<div class="mrif-sig-name">&nbsp;</div>' +
        '<div class="mrif-sig-line"></div>' +
        '<div class="mrif-sig-label">RECEIVED BY/DATE</div>' +
      '</div>' +
    '</div>' +
  '</div>';
}

// ═══════════════════════════════════════════════════════════
// BUILD MRR HTML
// ═══════════════════════════════════════════════════════════
function buildErpMrrHtml(docNo, info, items) {
  var receivingSite = _printEsc(info['Receiving Site'] || info.receivingSite || 'GEMCOR CATMON');
  var vendor = _printEsc(info['Vendor/Client'] || info.vendor || '');
  
  var datePrepared = info['Date Prepared'] 
                  || info['date_prepared'] 
                  || info.datePrepared 
                  || info.created_at 
                  || new Date().toISOString();
  
  var poNo = _printEsc(info['PO No.'] || info.poNo || '');
  var sofNo = _printEsc(info['SOF No.'] || info['sof_no'] || info.sofNo || '');
  var prfNo = _printEsc(info['PRF No.'] || info['prf_no'] || info.prfNo || '');   // ✅ NEW
  var drNo = _printEsc(info['DR No.'] || info.drNo || '');
  var receivingDate = info['Receiving Date'] || info.receivingDate || '';
  var preparedBy = _printEsc(info['Prepared By'] || info.preparedBy || '');

  // ═══════════════════════════════════════════════════════════
  // ✅ COMBINE: PO No. / SOF No. / PRF No. in one line
  // Example: "12345/SOF#12345/PRF#12345"
  // Auto-skip kung walang value
  // ═══════════════════════════════════════════════════════════
  var poSofPrfParts = [];
  if (poNo) poSofPrfParts.push(poNo);
  if (sofNo) poSofPrfParts.push(/^SOF/i.test(sofNo) ? sofNo : 'SOF#' + sofNo);
  if (prfNo) poSofPrfParts.push(prfNo);
  var poSofPrfCombined = poSofPrfParts.join('/');

  function fmtDate(val) {
    if (!val) return '';
    try {
      var d = new Date(val);
      if (!isNaN(d.getTime()) && d.getFullYear() > 2000) {
        var months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
        return months[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
      }
    } catch(e) {}
    return String(val);
  }

  var dateStr = _printEsc(fmtDate(datePrepared));
  var recDateStr = _printEsc(fmtDate(receivingDate));

  var itemsHtml = '';
  if (items && items.length > 0) {
    for (var idx = 0; idx < items.length; idx++) {
      var it = items[idx];
      var code = _printEsc(it.inventoryId || it.itemCode || '');
      var desc = _printEsc(it.description || '');
      var requestedQty = it.recQty || it.expectedQty || it.qty || 0;
      var receivedQty = it.atlQty || it.actualQty || it.issuedQty || 0;
      var receivedDisplay = (receivedQty === 0 || receivedQty === '') ? '' : receivedQty;
      var unit = _printEsc(it.unit || 'PIECE');
      var remarks = _printEsc(_cleanRemarksForPrint(it.remarks || ''));

      itemsHtml += '<tr>' +
        '<td class="td-center" style="width:5%">' + (idx + 1) + '</td>' +
        '<td class="td-center" style="width:16%">' + code + '</td>' +
        '<td class="td-left" style="width:35%">' + desc + '</td>' +
        '<td class="td-center" style="width:10%">' + requestedQty + '</td>' +
        '<td class="td-center" style="width:10%">' + receivedDisplay + '</td>' +
        '<td class="td-center" style="width:8%">' + unit + '</td>' +
        '<td class="td-center" style="width:16%">' + remarks + '</td>' +
        '</tr>';
    }
  } else {
    itemsHtml += '<tr><td class="td-center" colspan="7" style="padding:20px;color:#999;font-style:italic;">No items found</td></tr>';
  }

  var docQrData = _printQrData(docNo);

  return '<div class="mrr-print-sheet">' +
    '<div class="mrr-header">' +
      '<div class="mrr-logo"><img src="../gemcor-logo.png" alt="GEMCOR"></div>' +
      '<div class="mrr-docno">' +
        '<div><span class="mrr-dn-label">Receipt No.:</span><span class="mrr-dn-box">' + _printEsc(_displayDocNoErp(docNo)) + '</span></div>' +
        '<div class="mrr-doc-qr"><img class="print-qr-lg" alt="MRR QR" data-qr="' + encodeURIComponent(docQrData) + '" data-qr-size="62"></div>' +
      '</div>' +
    '</div>' +
    '<div class="mrr-title">MATERIALS RECEIVING REPORT</div>' +
    '<table class="mrr-meta-table">' +
          '<tr><td class="mrr-meta-label">RECEIVING SITE:</td><td class="mrr-meta-value" colspan="5">' + receivingSite + '</td><td class="mrr-meta-label-right">PO No. / SOF No.:</td><td class="mrr-meta-value-right">' + poSofPrfCombined + '</td></tr>' +
      '<tr><td class="mrr-meta-label">VENDOR:</td><td class="mrr-meta-value" colspan="5">' + vendor + '</td><td class="mrr-meta-label-right">DR No / SI No.:</td><td class="mrr-meta-value-right">' + drNo + '</td></tr>' +
      '<tr><td class="mrr-meta-label">DATE PREPARED:</td><td class="mrr-meta-value" colspan="2">' + dateStr + '</td><td class="mrr-meta-label-right">RECEIVING DATE:</td><td class="mrr-meta-value-right" colspan="4">' + recDateStr + '</td></tr>' +
    '</table>' +
    '<table class="mrr-items">' +
      '<thead><tr>' +
        '<th style="width:5%">ITEM<br>NO.</th>' +
        '<th style="width:16%">ITEM<br>CODE</th>' +
        '<th style="width:35%">ITEM DESCRIPTION</th>' +
        '<th style="width:10%">REQUESTED<br>QTY</th>' +
        '<th style="width:10%">RECEIVED<br>QTY</th>' +
        '<th style="width:8%">UNIT</th>' +
        '<th style="width:16%">REMARKS</th>' +
      '</tr></thead>' +
      '<tbody>' + itemsHtml + '</tbody>' +
    '</table>' +
    '<div class="mrr-checkboxes">' +
      '<div class="mrr-cb-section"><div class="mrr-cb-title">ISSUES IN SUPPLIER PERFORMANCE:</div>' +
        '<div class="mrr-cb-row">' +
          '<span class="mrr-cb-item"><span class="mrr-cb-circle">( )</span> PRODUCT/SERVICE</span>' +
          '<span class="mrr-cb-item"><span class="mrr-cb-circle">( )</span> DELIVERY</span>' +
          '<span class="mrr-cb-item"><span class="mrr-cb-circle">( )</span> CUSTOMER RELATIONS</span>' +
          '<span class="mrr-cb-item"><span class="mrr-cb-circle">( )</span> SUPPORT FUNCTION</span>' +
          '<span class="mrr-cb-item"><span class="mrr-cb-circle">( )</span> PRICE</span>' +
        '</div></div>' +
      '<div class="mrr-cb-section"><div class="mrr-cb-title">ACTION TAKEN IF REJECT / PARTIAL ACCEPTANCE:</div>' +
        '<div class="mrr-cb-row">' +
          '<span class="mrr-cb-item"><span class="mrr-cb-circle">( )</span> RETURN TO SUPPLIER</span>' +
          '<span class="mrr-cb-item"><span class="mrr-cb-circle">( )</span> ITEMS REPLACED BY SUPPLIER</span>' +
          '<span class="mrr-cb-item"><span class="mrr-cb-circle">( )</span> OTHERS</span>' +
        '</div></div>' +
    '</div>' +
    '<div class="mrr-sigs">' +
      '<div class="mrr-sig"><div class="mrr-sig-name">' + preparedBy + '</div><div class="mrr-sig-line"></div><div class="mrr-sig-label">PREPARED BY</div></div>' +
      '<div class="mrr-sig"><div class="mrr-sig-name">&nbsp;</div><div class="mrr-sig-line"></div><div class="mrr-sig-label">CHECKED BY</div></div>' +
      '<div class="mrr-sig"><div class="mrr-sig-name">&nbsp;</div><div class="mrr-sig-line"></div><div class="mrr-sig-label">RECEIVED BY / DATE</div></div>' +
    '</div>' +
  '</div>';
}

// ═══════════════════════════════════════════════════════════
// BUILD MRS HTML
// ═══════════════════════════════════════════════════════════
function buildErpMrsHtml(docNo, info, items) {
  var requestor = _printEsc(info.Requestor || info.requestor || '');
  var department = _printEsc(info.Department || info.department || '');
  
  // ✅ Multi-level fallback
  var dateRaw = info.Date 
             || info.date 
             || info['Date Prepared'] 
             || info['date_prepared'] 
             || info.created_at 
             || new Date().toISOString();
  
  // ...
  var gemSo = _printEsc(info['GEM SO No.'] || info.gemSoNo || '');
  var joNo = _printEsc(info['JO No.'] || info.joNo || '');
  var client = _printEsc(info['Client Name'] || info.clientName || '');
  var project = _printEsc(info.Project || info.project || '');

  var dateStr = dateRaw;
  try {
    var d = new Date(dateRaw);
    if (!isNaN(d.getTime()) && d.getFullYear() > 2000) {
      var months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
      dateStr = months[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    }
  } catch(e) {}
  dateStr = _printEsc(dateStr);

  var itemsHtml = '';
  if (items && items.length > 0) {
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var codeRaw = it.inventoryId || it.itemCode || it.code || '';
      var code = _printEsc(codeRaw);
      var desc = _printEsc(it.description || '');
      var qtyReturned = it.expectedQty || it.qty || it.requestedQty || 0;
      var actualReturned = it.actualQty || it.issuedQty || it.atlQty || 0;
      var actualDisplay = (actualReturned === 0 || actualReturned === '') ? '' : actualReturned;
      var unit = _printEsc(it.unit || 'PIECE');
      var remarks = _printEsc(_cleanRemarksForPrint(it.remarks || ''));

      itemsHtml += '<tr>' +
        '<td class="td-center">' + (i + 1) + '</td>' +
        '<td class="td-center">' + code + '</td>' +
        '<td class="td-center qr-cell"><img class="print-qr-sm" alt="" data-qr="' + encodeURIComponent(codeRaw) + '" data-qr-size="32"></td>' +
        '<td class="td-left">' + desc + '</td>' +
        '<td class="td-center">' + qtyReturned + '</td>' +
        '<td class="td-center">' + actualDisplay + '</td>' +
        '<td class="td-center">' + unit + '</td>' +
        '<td class="td-center">' + remarks + '</td>' +
        '</tr>';
    }
  } else {
    itemsHtml += '<tr><td class="td-center" colspan="8" style="padding:20px;color:#999;font-style:italic;">No items found</td></tr>';
  }

  var docQrData = _printQrData(docNo);

  return '<div class="mrif-print-sheet">' +
    '<div class="mrif-header">' +
      '<div class="mrif-logo"><img src="../gemcor-logo.png" alt="GEMCOR"></div>' +
      '<div class="mrif-docno">' +
        '<div><span class="mrif-dn-label">MRS No.:</span><span class="mrif-dn-box">' + _printEsc(_displayDocNoErp(docNo)) + '</span></div>' +
        '<div class="mrif-doc-qr"><img class="print-qr-lg" alt="MRS QR" data-qr="' + encodeURIComponent(docQrData) + '" data-qr-size="62"></div>' +
      '</div>' +
    '</div>' +
    '<div class="mrif-title">MATERIALS RETURN SLIP</div>' +
    '<table class="mrif-meta mrif-meta-grid">' +
      '<colgroup><col style="width:19%"><col style="width:31%"><col style="width:19%"><col style="width:31%"></colgroup>' +
      '<tr><td class="meta-label">REQUESTOR:</td><td class="meta-value">' + (requestor || '&nbsp;') + '</td><td class="meta-label">DEPT/SEC:</td><td class="meta-value">' + (department || '&nbsp;') + '</td></tr>' +
      '<tr><td class="meta-label">GEM SO No.:</td><td class="meta-value meta-strong">' + (gemSo || '&nbsp;') + '</td><td class="meta-label">JO No.:</td><td class="meta-value meta-strong">' + (joNo || '&nbsp;') + '</td></tr>' +
      '<tr><td class="meta-label">CLIENT NAME:</td><td class="meta-value">' + (client || '&nbsp;') + '</td><td class="meta-label">PROJECT:</td><td class="meta-value">' + (project || '&nbsp;') + '</td></tr>' +
      '<tr><td class="meta-label">DATE:</td><td class="meta-value meta-strong">' + (dateStr || '&nbsp;') + '</td><td class="meta-label"></td><td></td></tr>' +
    '</table>' +
    '<table class="mrif-items">' +
      '<thead><tr>' +
        '<th style="width:5%">ITEM<br>NO.</th>' +
        '<th style="width:14%">ITEM<br>CODE</th>' +
        '<th style="width:7%">QR<br>IMG</th>' +
        '<th style="width:35%">ITEM DESCRIPTION</th>' +
        '<th style="width:9%">QTY<br>RETURNED</th>' +
        '<th style="width:9%">ATL QTY<br>(Actual)</th>' +
        '<th style="width:7%">UNIT</th>' +
        '<th style="width:14%">REMARKS</th>' +
      '</tr></thead>' +
      '<tbody>' + itemsHtml + '</tbody>' +
    '</table>' +
    '<div class="mrif-sigs">' +
      '<div class="mrif-sig"><div class="mrif-sig-name">&nbsp;</div><div class="mrif-sig-line"></div><div class="mrif-sig-label">RETURNED BY</div></div>' +
      '<div class="mrif-sig"><div class="mrif-sig-name">&nbsp;</div><div class="mrif-sig-line"></div><div class="mrif-sig-label">CHECKED BY</div></div>' +
      '<div class="mrif-sig"><div class="mrif-sig-name">&nbsp;</div><div class="mrif-sig-line"></div><div class="mrif-sig-label">VALIDATED &amp; RECEIVED BY/DATE</div></div>' +
    '</div>' +
  '</div>';
}

// ═══════════════════════════════════════════════════════════
// MAIN: Open print preview
// ═══════════════════════════════════════════════════════════
async function erpOpenPrintPreview(docNo, docType) {
  if (!docNo) return;
  docType = String(docType || '').toUpperCase();
  
  // Auto-detect type from docNo
  if (!docType) {
    var upper = String(docNo).toUpperCase();
    if (upper.indexOf('MRIF') !== -1 || upper.indexOf('BAL.MRIF') !== -1) docType = 'MRIF';
    else if (upper.indexOf('MRR') !== -1 || upper.indexOf('BAL.MRR') !== -1) docType = 'MRR';
    else if (upper.indexOf('MRS') !== -1 || upper.indexOf('BAL.MRS') !== -1) docType = 'MRS';
    else docType = 'MRIF';
  }
  
  erpPrintShowToast('Loading document ' + docNo + '...');
  
  try {
    // Fetch doc + items from Supabase
    var result = await erpFetchDocWithItems(docNo, docType);
    if (!result.success) {
      erpPrintShowToast('Failed to load: ' + (result.error || 'Unknown error'));
      return;
    }
    
    var info = result.info || {};
    var items = result.items || [];
    
    // Build HTML based on type
    var html;
    if (docType === 'MRIF') html = buildErpMrifHtml(docNo, info, items);
    else if (docType === 'MRR') html = buildErpMrrHtml(docNo, info, items);
    else if (docType === 'MRS') html = buildErpMrsHtml(docNo, info, items);
    else { erpPrintShowToast('Unknown doc type: ' + docType); return; }
    
    // Embed QR codes
    html = await _printEmbedQrInHtml(html);
    
    // Open print modal
    erpShowPrintModal(html);
    
  } catch(err) {
    console.error('[erpOpenPrintPreview]', err);
    erpPrintShowToast('Error: ' + err.message);
  }
}

// ═══════════════════════════════════════════════════════════
// CANCEL / VOID INFO — reason, user at oras ng pag-cancel ng document
// Binabasa kahit ano ang pangalan ng column (cancel_reason, cancelled_by, cancelled_at,
// void_reason, voided_by, ...) para gumana sa MRIF / MRS / MRR / PRF.
// ═══════════════════════════════════════════════════════════
// Cancel info — binabasa ang documents.cancel_reason / cancelled_by / cancelled_at
function _printCancelInfo(doc) {
  doc = doc || {};
  var out = { reason: '', by: '', at: '' };
  Object.keys(doc).forEach(function(k) {
    var v = doc[k];
    if (v === null || v === undefined || String(v).trim() === '') return;
    if (!/cancel|void/i.test(k)) return;
    if (/reason|remark|note/i.test(k)) { if (!out.reason) out.reason = String(v).trim(); }
    else if (/by$|user|login/i.test(k)) { if (!out.by) out.by = String(v).trim(); }
    else if (/_at$|date|time/i.test(k)) { if (!out.at) out.at = String(v).trim(); }
  });
  if (!out.reason && /cancel|void/i.test(String(doc.remarks || ''))) out.reason = String(doc.remarks).trim();
  return out;
}

// Pulang banner na ipapasok sa details modal. Walang ibabalik kung hindi CANCELLED ang doc.
function erpCancelBannerHtml(doc) {
  if (!doc || String(doc.status || '').toUpperCase() !== 'CANCELLED') return '';
  var c = _printCancelInfo(doc), when = '';
  if (c.at) { var d = new Date(c.at); when = isNaN(d.getTime()) ? c.at : d.toLocaleString(); }
  var meta = [];
  if (c.by) meta.push('by <strong>' + _printEsc(c.by) + '</strong>');
  if (when) meta.push(_printEsc(when));
  return '<div style="background:#fef2f2;border:1px solid #fecaca;border-left:4px solid #dc2626;border-radius:8px;' +
    'padding:10px 14px;margin:0 0 14px;color:#7f1d1d;">' +
    '<div style="font-weight:700;"><i class="bi bi-x-octagon-fill me-1"></i>CANCELLED' +
    (meta.length ? ' <span style="font-weight:400;font-size:.85em;">· ' + meta.join(' · ') + '</span>' : '') + '</div>' +
    '<div style="margin-top:4px;"><strong>Reason:</strong> ' +
    (c.reason ? _printEsc(c.reason) : '<em>walang naka-save na reason</em>') + '</div></div>';
}
window.erpCancelBannerHtml = erpCancelBannerHtml;

// ═══════════════════════════════════════════════════════════
// FETCH DOC + ITEMS (from Supabase)
// ═══════════════════════════════════════════════════════════
async function erpFetchDocWithItems(docNo, docType) {
  try {
    // Fetch document metadata
    var docs = await erpFetch('documents',
      'doc_no=eq.' + encodeURIComponent(docNo) + '&limit=1');
    
    if (!docs || docs.length === 0) {
      return { success: false, error: 'Document not found: ' + docNo };
    }
    
    var doc = docs[0];
    
    // Fetch doc items
    var items = await erpFetch('doc_items',
      'doc_no=eq.' + encodeURIComponent(docNo) + '&order=line_no.asc');
    
    // Build info object (same structure as old GAS format)
          var info = {
      'Requestor': doc.requestor || '',
      'Department': doc.department || '',
      'JO No.': doc.jo_no || '',
      'GEM SO No.': doc.gem_so_no || doc.sof_no || '',   // SOF# ang GEM SO No.
      'Status': doc.status || '',
      'Date Created': doc.created_at || '',
      'Client Name': doc.client_name || '',
      'Project': doc.project || '',
      'Date': doc.date_prepared || '',
      'PO No.': doc.po_no || '',
      'SOF No.': doc.sof_no || '',
      'sof_no': doc.sof_no || '',
      'PRF No.': doc.prf_no || '',           // ✅ NEW
      'prf_no': doc.prf_no || '',            // ✅ NEW (lowercase key)
      'Vendor/Client': doc.vendor || '',
      'DR No.': doc.dr_no || '',
      'Receiving Site': doc.receiving_site || '',
      'Date Prepared': doc.date_prepared || '',
      'Receiving Date': doc.receiving_date || '',
      'Prepared By': doc.prepared_by || '',
      'Cancel Reason': _printCancelInfo(doc).reason,
      'Cancelled By': _printCancelInfo(doc).by,
      'Cancelled At': _printCancelInfo(doc).at,
      // ✅ NEW fallback fields:
      'date_prepared': doc.date_prepared || '',
      'created_at': doc.created_at || '',
      'updated_at': doc.updated_at || ''
    };
    
    // Build items array (same structure)
    var mappedItems = (items || []).map(function(it) {
      return {
        inventoryId: it.item_code,
        itemCode: it.item_code,
        code: it.item_code,
        description: it.description || '',
        expectedQty: Number(it.requested_qty || 0),
        recQty: Number(it.requested_qty || 0),
        requestedQty: Number(it.requested_qty || 0),
        qty: Number(it.requested_qty || 0),
        actualQty: Number(it.issued_qty || it.received_qty || it.returned_qty || 0),
        atlQty: Number(it.issued_qty || it.received_qty || it.returned_qty || 0),
        issuedQty: Number(it.issued_qty || it.received_qty || it.returned_qty || 0),
        unit: it.unit || 'PIECE',
        remarks: it.remarks || ''
      };
    });
    
    return { success: true, info: info, items: mappedItems, doc: doc };
  } catch(err) {
    console.error('[erpFetchDocWithItems]', err);
    return { success: false, error: err.message };
  }
}

// ═══════════════════════════════════════════════════════════
// PRINT MODAL
// ═══════════════════════════════════════════════════════════
function erpShowPrintModal(html) {
  // Remove existing modal
  var existing = document.getElementById('erpPrintModal');
  if (existing) existing.remove();
  
  var modalHtml = 
    '<div class="modal fade" id="erpPrintModal" tabindex="-1" data-bs-backdrop="static">' +
      '<div class="modal-dialog modal-lg modal-dialog-scrollable" style="max-width:900px;">' +
        '<div class="modal-content">' +
          '<div class="modal-header erp-modal-header">' +
            '<h5 class="modal-title"><i class="bi bi-printer me-2"></i>Print Preview</h5>' +
            '<button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>' +
          '</div>' +
          '<div class="modal-body p-0" style="background:#e5e5e5;">' +
            '<div id="erpPrintContent" style="padding:20px;">' + html + '</div>' +
          '</div>' +
          '<div class="modal-footer">' +
            '<div class="me-auto d-flex align-items-center gap-2 flex-wrap" id="erpPrintFitBox">' +
              '<label class="small fw-bold mb-0" for="erpPrintFit"><i class="bi bi-file-earmark-text me-1"></i>Paper</label>' +
              '<select id="erpPrintFit" class="form-select form-select-sm" style="width:auto;" onchange="erpOnPrintFitChange()">' +
                '<option value="auto">Auto — save paper (recommended)</option>' +
                '<option value="one">Fit to 1 page (Letter)</option>' +
                '<option value="normal">Normal (may use 2+ pages)</option>' +
              '</select>' +
              '<span id="erpPrintFitHint" class="small text-muted"></span>' +
            '</div>' +
            '<button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Close</button>' +
            '<button type="button" class="btn btn-primary" onclick="erpPrintNow()">' +
              '<i class="bi bi-printer me-2"></i>Print / Save PDF' +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  
  var wrapper = document.createElement('div');
  wrapper.innerHTML = modalHtml;
  document.body.appendChild(wrapper.firstChild);
  
  var modalEl = document.getElementById('erpPrintModal');
  var modal = new bootstrap.Modal(modalEl);
  modal.show();

  // Paper option: restore last choice, then show whether this document fits on one page
  try {
    var sel = document.getElementById('erpPrintFit');
    var saved = localStorage.getItem('erp_print_fit');
    if (sel && saved && /^(auto|one|normal)$/.test(saved)) sel.value = saved;
  } catch (e) {}
  modalEl.addEventListener('shown.bs.modal', function() { erpUpdatePrintFitHint(); });
  modalEl.addEventListener('change', function(ev) {            // e.g. bulk "Save paper" checkbox
    if (ev.target && ev.target.id === 'erpBulkCompact') erpUpdatePrintFitHint();
  });
  
  // Clean up on hide
  modalEl.addEventListener('hidden.bs.modal', function() {
    modalEl.remove();
  });
}

function erpPrintNow() {
  var content = document.getElementById('erpPrintContent');
  if (!content) return;
  erpPrintHtml(content.innerHTML);
}

// ═══════════════════════════════════════════════════════════
// PAPER FIT — Letter size, one page when it can fit
//   auto   : kapag lampas lang nang kaunti sa 1 pahina, paliliitin para magkasya (save paper)
//   one    : pilitin sa 1 pahina (hanggang 70% lang ang pinakamaliit, para mabasa pa)
//   normal : hindi gagalawin ang laki (puwedeng 2+ pahina)
// Sa lahat ng mode: hindi pinuputol ang row ng table at ang signature block.
// ═══════════════════════════════════════════════════════════
var ERP_PRINT_AVAIL_PX = 1000;      // Letter 11in - 2 x 0.25in margin = 1008px (96dpi), minus 8px safety
var ERP_PRINT_AUTO_MIN = 0.85;      // auto: huwag paliitin lampas dito
var ERP_PRINT_ONE_MIN = 0.70;       // "Fit to 1 page": huwag paliitin lampas dito (mas maliit pa dito, hindi na mabasa)
var ERP_FIT_SEL = '.bulk-print-page, .erp-fit-target';

function erpPrintStyles(opts) {
  opts = opts || {};
  return '@page { size: letter portrait; margin: 0.25in; }' +
    '* { box-sizing: border-box; }' +
    'body { margin: 0; padding: 0; font-family: Arial, sans-serif; font-size: 9pt; color: #000; }' +
    '.mrif-print-sheet, .mrr-print-sheet { width: 100%; max-width: 8in; margin: 0 auto; background: #fff; padding: 0.15in; }' +
    '.mrif-header, .mrr-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px; }' +
    '.mrif-logo img, .mrr-logo img { height: 42px; width: auto; }' +
    '.mrif-docno, .mrr-docno { text-align: right; }' +
    '.mrif-dn-label, .mrr-dn-label { font-weight: bold; font-size: 9pt; margin-right: 4px; }' +
    '.mrif-dn-box, .mrr-dn-box { display: inline-block; background: #f4cccc; border: 1px solid #e6b8b8; padding: 1px 8px; font-weight: bold; font-size: 10pt; }' +
    '.print-qr-sm { width: 32px; height: 32px; display: block; margin: 0 auto; }' +
    '.print-qr-lg { width: 62px; height: 62px; display: block; margin: 0 auto; }' +
    '.mrif-title, .mrr-title { text-align: center; font-size: 12pt; font-weight: bold; letter-spacing: 4px; margin: 6px 0 10px 0; text-transform: uppercase; }' +
    '.mrif-meta, .mrr-meta-table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 8pt; }' +
    '.mrif-meta td, .mrr-meta-table td { padding: 1px 4px; vertical-align: top; }' +
    '.meta-label, .meta-label-right, .mrr-meta-label, .mrr-meta-label-right { font-weight: bold; font-size: 8pt; }' +
    '.meta-value, .meta-value-right, .mrr-meta-value, .mrr-meta-value-right { border-bottom: 1px solid #000; }' +
    '.meta-blue { background: #cfe2f3; padding: 1px 5px; font-weight: bold; }' +
    '.mrif-meta-grid { table-layout: fixed; }' +
    '.mrif-meta-grid td { height: 16px; padding: 2px 4px; vertical-align: bottom; word-wrap: break-word; }' +
    '.mrif-meta-grid td.meta-value { border-bottom: 1px solid #999; }' +
    '.mrif-meta-grid td.meta-strong { font-weight: bold; }' +
    '.mrif-meta-grid td.meta-label { padding-right: 6px; white-space: nowrap; }' +
    '.mrif-items, .mrr-items { width: 100%; border-collapse: collapse; margin-bottom: 6px; font-size: 8pt; }' +
    '.mrif-items th, .mrif-items td, .mrr-items th, .mrr-items td { border: 1px solid #000; padding: 1px 3px; }' +
    '.mrif-items th, .mrr-items th { background: #fff; font-weight: bold; text-align: center; font-size: 7.5pt; }' +
    '.td-center { text-align: center; }' +
    '.td-left { text-align: left; }' +
    '.qr-cell { padding: 0 !important; line-height: 0; }' +
    '.mrif-sigs, .mrr-sigs { display: flex; justify-content: center; gap: 40px; margin-top: 16px; text-align: center; }' +
    '.mrif-sig, .mrr-sig { width: 26%; }' +
    '.mrif-sig-line, .mrr-sig-line { border-bottom: 1px solid #000; height: 22px; margin-bottom: 2px; }' +
    '.mrif-sig-label, .mrr-sig-label { font-size: 8pt; font-weight: bold; text-transform: uppercase; }' +
    '.mrif-sig-name, .mrr-sig-name { font-size: 8pt; font-weight: 600; margin-bottom: 4px; }' +
    // Bulk print: one document per page
    '.bulk-print-page { break-after: page; page-break-after: always; }' +
    '.bulk-print-page:last-child { break-after: auto; page-break-after: auto; }' +
    // Bulk "save paper" mode: several documents per page, never split a document across pages
    (opts.compact ? '.bulk-print-page { break-after: auto; page-break-after: auto; break-inside: avoid; page-break-inside: avoid; border-bottom: 1px dashed #888; padding-bottom: 4px; margin-bottom: 4px; }' +
                    '.bulk-print-page:last-child { border-bottom: 0; }' : '') +
    // Clean breaks: never split a row or the signature block, repeat the table header on the next page
    '.mrif-items tr, .mrr-items tr { break-inside: avoid; page-break-inside: avoid; }' +
    '.mrif-items thead, .mrr-items thead { display: table-header-group; }' +
    '.mrif-sigs, .mrr-sigs { break-inside: avoid; page-break-inside: avoid; }';
}

function erpGetPrintFitMode() {
  var sel = document.getElementById('erpPrintFit');
  if (sel && sel.value) return sel.value;
  try { var v = localStorage.getItem('erp_print_fit'); if (/^(auto|one|normal)$/.test(v)) return v; } catch (e) {}
  return 'auto';
}

function erpOnPrintFitChange() {
  try { localStorage.setItem('erp_print_fit', erpGetPrintFitMode()); } catch (e) {}
  erpUpdatePrintFitHint();
}

// Single document → one fit target. Bulk → every .bulk-print-page is its own target.
function erpFitWrap(html) {
  return html.indexOf('bulk-print-page') !== -1 ? html : '<div class="erp-fit-target">' + html + '</div>';
}

// Measure each document on a Letter page (8in wide print area) and work out the scale to fit one page.
// The result is verified on the real zoomed layout (borders and line heights do not shrink perfectly linearly).
// Returns a Promise of one plan per document: { h, fits, scale, possible, pages }
function erpFitPlan(html, opts, mode) {
  return new Promise(function(resolve) {
    var f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;top:-99999px;left:-99999px;width:768px;height:1400px;border:0;';
    document.body.appendChild(f);
    var d = f.contentWindow.document;
    d.open();
    d.write('<!DOCTYPE html><html><head><meta charset="utf-8"><style>' + erpPrintStyles(opts) + '</style></head><body>' + erpFitWrap(html) + '</body></html>');
    d.close();
    setTimeout(function() {
      var min = mode === 'one' ? ERP_PRINT_ONE_MIN : ERP_PRINT_AUTO_MIN;
      var plans = Array.prototype.map.call(d.querySelectorAll(ERP_FIT_SEL), function(el) {
        var h = el.offsetHeight, pl = erpPlanScale(h, mode);
        pl.h = h;
        if (pl.scale < 1) {
          var sc = pl.scale;
          for (var k = 0; k < 8; k++) {
            erpApplyFit(el, sc, h);
            var real = el.getBoundingClientRect().height;
            if (real <= ERP_PRINT_AVAIL_PX) break;
            sc = Math.floor(sc * (ERP_PRINT_AVAIL_PX / real) * 100 - 1) / 100;
            if (sc < min) { sc = 1; break; }
          }
          pl.scale = sc;
        }
        return pl;
      });
      if (f.parentNode) f.parentNode.removeChild(f);
      resolve(plans);
    }, 150);
  });
}

function erpPlanScale(h, mode) {
  if (!h || h <= ERP_PRINT_AVAIL_PX) return { scale: 1, fits: true, possible: 1 };
  var s = Math.floor(ERP_PRINT_AVAIL_PX / h * 100) / 100;
  var min = mode === 'one' ? ERP_PRINT_ONE_MIN : ERP_PRINT_AUTO_MIN;
  return { scale: (mode === 'normal' || s < min) ? 1 : s, fits: false, possible: s, pages: Math.ceil(h / ERP_PRINT_AVAIL_PX) };
}

function erpUpdatePrintFitHint() {
  var hint = document.getElementById('erpPrintFitHint'), content = document.getElementById('erpPrintContent');
  if (!hint || !content) return;
  var cmp = document.getElementById('erpBulkCompact');
  if (cmp && cmp.checked) { hint.textContent = 'Save paper mode is on: several documents per page.'; return; }
  var mode = erpGetPrintFitMode();
  erpFitPlan(content.innerHTML, {}, mode).then(function(plans) {
    if (!document.getElementById('erpPrintFitHint')) return;       // modal was closed meanwhile
    var pct = function(x) { return Math.round(x * 100) + '%'; };
    var txt = '', color = '#64748b';
    if (plans.length <= 1) {
      var p = plans[0] || { fits: true, scale: 1 };
      if (p.fits) { txt = '✓ Fits on 1 page'; color = '#15803d'; }
      else if (p.scale < 1) { txt = 'Will be shrunk to ' + pct(p.scale) + ' to fit on 1 page'; color = '#15803d'; }
      else if (p.possible >= ERP_PRINT_ONE_MIN) { txt = 'Just over 1 page. “Fit to 1 page” = about ' + pct(p.possible) + ' size'; color = '#b45309'; }
      else { txt = 'Too long for 1 page (about ' + p.pages + ' pages)'; color = '#b45309'; }
    } else {
      var over = plans.filter(function(p) { return !p.fits; }), shrunk = over.filter(function(p) { return p.scale < 1; }).length;
      if (!over.length) { txt = '✓ All ' + plans.length + ' documents fit on 1 page each'; color = '#15803d'; }
      else { txt = over.length + ' of ' + plans.length + ' documents are over 1 page' + (shrunk ? ' — ' + shrunk + ' will be shrunk to fit' : ''); color = '#b45309'; }
    }
    hint.textContent = txt; hint.style.color = color;
  });
}

function erpApplyFit(el, s, h) {
  el.style.marginBottom = '0';
  if ('zoom' in el.style) {
    el.style.zoom = s;
    // wider layout inside the zoom, so the page is used fully (never taller than what was measured)
    el.querySelectorAll('.mrif-print-sheet, .mrr-print-sheet').forEach(function(sh) { sh.style.maxWidth = (8 / s) + 'in'; });
  } else {
    el.style.transformOrigin = 'top left';
    el.style.transform = 'scale(' + s + ')';
    el.style.width = (100 / s) + '%';
    el.style.height = Math.ceil(h * s) + 'px';
    el.style.overflow = 'hidden';
  }
}

// Actual print worker — used by single print (erpPrintNow) and bulk print (bulk-print.js)
function erpPrintHtml(html, opts) {
  opts = opts || {};
  var mode = opts.fit || erpGetPrintFitMode();
  if (opts.compact) mode = 'normal';           // "Save paper" bulk mode already packs documents together
  if (mode === 'normal') { erpPrintFrame(html, opts, null, null); return; }
  erpFitPlan(html, opts, mode).then(function(plans) {
    erpPrintFrame(html, opts, plans.map(function(pl) { return pl.scale; }), plans.map(function(pl) { return pl.h; }));
  }).catch(function(e) {
    console.warn('[Print] fit measure failed, printing normally', e);
    erpPrintFrame(html, opts, null, null);
  });
}

function erpPrintFrame(html, opts, scales, heights) {
  var fullHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Print</title><style>' + erpPrintStyles(opts) + '</style></head><body>' + (scales ? erpFitWrap(html) : html) + '</body></html>';

  var iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.top = '-9999px';
  iframe.style.left = '-9999px';
  iframe.style.width = '0';
  iframe.style.height = '0';
  document.body.appendChild(iframe);

  var doc = iframe.contentWindow.document;
  doc.open();
  doc.write(fullHtml);
  doc.close();

  if (scales) {
    var targets = doc.querySelectorAll(ERP_FIT_SEL);
    for (var i = 0; i < targets.length; i++) {
      if (scales[i] && scales[i] < 1) erpApplyFit(targets[i], scales[i], heights ? heights[i] : 0);
    }
  }

  setTimeout(function() {
    try {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } catch(e) {
      console.error('Print error:', e);
    }
    setTimeout(function() {
      if (iframe.parentNode) document.body.removeChild(iframe);
    }, 3000);
  }, 400);
}

function erpPrintShowToast(msg) {
  var toastEl = document.getElementById('erpToast');
  if (!toastEl) { console.log('[Print]', msg); return; }
  document.getElementById('erpToastBody').textContent = msg;
  bootstrap.Toast.getOrCreateInstance(toastEl, { delay: 2500 }).show();
}

console.log('✅ prints-erp.js loaded');

// ═══════════════════════════════════════════════════════════
// MRIF E-SIGNATURES SA PRINT PREVIEW
// Partial: pirma sa Remarks ng item · Full: pirma sa RECEIVED BY · Warehouse: ISSUED BY
// ═══════════════════════════════════════════════════════════
(function () {
  var openPreview = window.erpOpenPrintPreview, showModal = window.erpShowPrintModal, docNo = '';
  window.erpOpenPrintPreview = function (no, type) { docNo = no; return openPreview.apply(this, arguments); };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function when(t) { return new Date(t).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }); }
  function img(src, h) { return /^data:image\/png;base64,[A-Za-z0-9+\/=]+$/.test(src) ? '<img src="' + src + '" style="height:' + h + 'px;max-width:100%;display:block;margin:0 auto">' : ''; }
  async function rpc(fn, body) {
    var res = await fetch(erpUrl('rpc/' + fn), { method: 'POST', headers: erpHeaders(), body: JSON.stringify(body) });
    var d = await res.json();
    if (!res.ok || (d && d.error)) throw new Error((d && (d.error || d.message)) || res.status);
    return d;
  }

  function decorate(html, d) {
    var box = document.createElement('div'); box.innerHTML = html;
    var sheet = box.querySelector('.mrif-print-sheet'); if (!sheet) return html;
    var need = function (it) { return Number((d.status === 'COMPLETED' ? it.issued : it.requested) || 0); };
    var of = function (it) { return d.receipts.filter(function (r) { return r.item === it.id; }); };
    var got = function (it) { return of(it).reduce(function (n, r) { return n + Number(r.qty); }, 0); };
    var full = d.receipts.length > 0 && d.items.every(function (it) { return got(it) >= need(it); });
    var sigs = sheet.querySelectorAll('.mrif-sig-name');
    if (d.issuer && sigs[0]) sigs[0].innerHTML = img(d.issuer.signature, 46) + esc(d.issuer.name) + '<br><small>' + when(d.issuer.at) + '</small>';
    if (full && sigs[2]) {
      var seen = {};
      sigs[2].innerHTML = d.receipts.filter(function (r) { return !seen[r.session] && (seen[r.session] = 1); }).map(function (r) {
        return '<div style="display:inline-block;margin:0 4px">' + img(r.signature, 46) + esc(r.name) + '<br><small>' + when(r.at) + '</small></div>'; }).join('');
    } else {
      var i = 0;
      sheet.querySelectorAll('tbody tr').forEach(function (tr) {
        var it = d.items[i];
        if (!it || !tr.cells[1] || tr.cells[1].textContent.trim() !== String(it.code).trim()) return;
        i++;
        if (!of(it).length) return;
        tr.cells[tr.cells.length - 1].insertAdjacentHTML('beforeend', of(it).map(function (r) {
          return '<div style="font-size:8px;text-align:center"><b>RECEIVED ' + esc(r.qty) + (got(it) < need(it) ? ' of ' + need(it) : '') + '</b>' + img(r.signature, 22) + esc(r.name) + ' · ' + when(r.at) + '</div>'; }).join(''));
      });
    }
    // CLOSED BALANCE: tatak para makita ng Finance ang series kahit unserved
    if (d.closed_at) {
      var served = d.items.some(function (it) { return Number(it.issued) > 0; });
      var stamp = document.createElement('div');
      stamp.style.cssText = 'border:3px solid #b91c1c;color:#b91c1c;text-align:center;padding:6px;margin:6px 0;font-weight:800;font-size:13pt;-webkit-print-color-adjust:exact;print-color-adjust:exact';
      stamp.innerHTML = (served ? 'CLOSED BALANCE — ISSUED QUANTITY ONLY' : 'CANCELLED SERIES — UNSERVED (NO STOCK)') +
        '<div style="font-size:9pt;font-weight:600">Closed: ' + esc(when(d.closed_at)) + (d.carried_to ? ' · Balance transferred to ' + esc(d.carried_to) : '') + '</div>';
      var table = sheet.querySelector('table:not(.mrif-sigs) tbody');
      var tbl = table && table.closest('table');
      if (tbl) tbl.parentNode.insertBefore(stamp, tbl); else sheet.insertBefore(stamp, sheet.firstChild);
      var n = 0;
      sheet.querySelectorAll('tbody tr').forEach(function (tr) {
        var it = d.items[n];
        if (!it || !tr.cells[1] || tr.cells[1].textContent.trim() !== String(it.code).trim()) return;
        n++;
        if (Number(it.issued || 0) < Number(it.requested || 0))
          tr.cells[tr.cells.length - 1].insertAdjacentHTML('beforeend', '<div style="font-size:8px;font-weight:700;color:#b91c1c;text-align:center">' + (Number(it.issued) > 0 ? 'BALANCE UNSERVED' : 'UNSERVED') + ' — NO STOCK</div>');
      });
    }

    // Pantay na signatories: pare-parehong taas, dikit sa ilalim ang pangalan at linya
    var set = function (el, css) { if (el) el.style.cssText += ';' + css; };
    set(sheet.querySelector('.mrif-sigs'), 'display:flex;align-items:stretch;justify-content:space-between;gap:24px');
    sheet.querySelectorAll('.mrif-sig').forEach(function (col) {
      set(col, 'display:flex;flex-direction:column;justify-content:flex-end;flex:1;min-height:72px;margin:0;padding-top:0;text-align:center');
      set(col.querySelector('.mrif-sig-name'), 'min-height:0;height:auto;margin:0;padding:0 0 2px;border:0');
      set(col.querySelector('.mrif-sig-line'), 'margin:0;height:0;width:100%');
      set(col.querySelector('.mrif-sig-label'), 'margin:2px 0 0');
    });
    return box.innerHTML;
  }

  function signPad() {
    var doc = docNo, dlg = document.createElement('dialog');
    dlg.innerHTML = '<h6>Warehouse signature (Issued By)</h6><canvas width="600" height="180" style="max-width:85vw;border:2px dashed #666;touch-action:none;background:#fff"></canvas><div><button data-b="save">Save</button> <button data-b="clear">Clear</button> <button data-b="cancel">Cancel</button></div>';
    var pad = dlg.querySelector('canvas'), ctx = pad.getContext('2d'), drawing = false, signed = false;
    function pt(e) { var r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; }
    pad.onpointerdown = function (e) { drawing = true; pad.setPointerCapture(e.pointerId); ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo.apply(ctx, pt(e)); };
    pad.onpointermove = function (e) { if (!drawing) return; ctx.lineTo.apply(ctx, pt(e)); ctx.stroke(); signed = true; };
    pad.onpointerup = pad.onpointercancel = function () { drawing = false; };
    dlg.onclick = async function (e) {
      var b = e.target.dataset.b; if (!b) return;
      if (b === 'clear') { ctx.clearRect(0, 0, 600, 180); signed = false; return; }
      if (b === 'save') {
        if (!signed) return alert('Please sign first.');
        e.target.disabled = true;
        try { await rpc('erp_mrif_issue_sign', { p_doc: doc, p_user: localStorage.getItem('ivm_username'), p_name: localStorage.getItem('ivm_userFullname'), p_signature: pad.toDataURL('image/png') }); }
        catch (err) { e.target.disabled = false; return alert(err.message); }
        dlg.close(); dlg.remove(); return window.erpOpenPrintPreview(doc, 'MRIF');
      }
      dlg.close(); dlg.remove();
    };
    document.body.appendChild(dlg); dlg.showModal();
  }

  window.erpShowPrintModal = async function (html) {
    var isMrif = html.indexOf('mrif-print-sheet') > -1 && /MRIF/i.test(docNo);
    if (isMrif) {
      try { html = decorate(html, await rpc('erp_mrif_print', { p_doc: docNo })); }
      catch (err) { console.warn('[MRIF signatures]', err.message); alert('Signatures did not load. Do not print yet: ' + err.message); }
    }
    showModal.call(this, html);
    var modal = document.getElementById('erpPrintModal');
    if (isMrif && modal && localStorage.getItem('ivm_userRole') === 'warehouse') {
      var btn = document.createElement('button');
      btn.type = 'button'; btn.textContent = '✒️ Sign as Issuer (Warehouse)';
      btn.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:100000;padding:12px 18px;background:#15803d;color:#fff;border:0;border-radius:10px';
      btn.onclick = signPad;
      modal.appendChild(btn);
    }
  };
})();
