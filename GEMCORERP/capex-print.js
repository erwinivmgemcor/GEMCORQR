// ============================================================
// GEMCOR ERP — CAPEX print engine
//   • CAPEX Requisition Form (F-PUR-003b Rev. 0 03/01/22)  — one full page
//   • Accountability Form    (F-IVM-006  Rev. 0 03/01/22)  — 2 copies on ONE whole sheet, or HALF-sheet pages
// Blank forms: pass null as the record. Same values are used on every copy.
// ============================================================

var CXP_PAPER = {            // mm
  a4:     { w: 210,   h: 297,   name: 'A4' },
  letter: { w: 215.9, h: 279.4, name: 'Letter (short bond)' },
  legal:  { w: 215.9, h: 355.6, name: 'Legal (long bond)' }
};
var CXP_CAPEX_TYPES = ['Laptop', 'Software', 'Motor Vehicle', 'Desktop', 'Printer', 'Cellphone', 'Office Furniture']   // printed: Laptop|Software|Motor Vehicle / Desktop|Printer|Others / Cellphone|Office Furniture;   // printed order: 3 columns
var CXP_REQ_TYPES = ['New', 'Replacement', 'Upgrade'];

function cxpEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function cxpDate(iso) {
  if (!iso) return '';
  var p = String(iso).slice(0, 10).split('-'); if (p.length < 3) return String(iso);
  return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(p[1]) - 1] + ' ' + Number(p[2]) + ', ' + p[0];
}
function cxpNum(n) { if (n == null || n === '') return ''; var v = Number(n); return isNaN(v) ? String(n) : v.toLocaleString('en-US', { maximumFractionDigits: 3 }); }

// ─────────────── CSS ───────────────
function cxpCss() {
  return '' +
  '*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff}' +
  'body{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
  '.sheet{position:relative;overflow:hidden;page-break-after:always;break-after:page}.sheet:last-child{page-break-after:auto;break-after:auto}' +
  '.slot{position:absolute;left:0;right:0;overflow:hidden}' +
  '.cut{position:absolute;left:6mm;right:6mm;border-top:1px dashed #777;height:0}.cut span{position:absolute;left:50%;top:-6px;transform:translateX(-50%);background:#fff;padding:0 6px;font-size:8px;color:#777;letter-spacing:.1em}' +
  /* shared */
  '.f img.logo{display:block;height:15mm;width:auto}' +
  '.dot{border-bottom:1px dotted #000;min-height:4.4mm;padding:0 1mm;font-size:10.5pt;line-height:4.4mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  /* ---------- CAPEX ---------- */
  '.cx .box{border:1px solid #000;padding:2mm 3mm;margin-bottom:3mm}' +
  '.cx .top{position:relative}.cx h1{margin:0;text-align:center;font-weight:400;font-size:17pt;text-decoration:underline;font-family:"Times New Roman",Times,serif}' +
  '.cx .hd{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:1mm}' +
  '.cx .row{display:flex;align-items:flex-end;gap:2mm;font-size:10pt;margin-top:1.2mm}.cx .row .l{white-space:nowrap}.cx .row .dot{flex:1}' +
  '.cx .crf{font-size:20pt;font-weight:400;line-height:1;margin-left:1mm;min-width:22mm;border-bottom:1px dotted #000;text-align:center}' +
  '.cx .two{display:flex;gap:6mm}.cx .two>div{flex:1}' +
  '.cx .chk{display:inline-flex;align-items:center;gap:1.6mm;font-size:10pt;margin-right:7mm;white-space:nowrap}' +
  '.cx .cb{display:inline-block;width:4.2mm;height:4.2mm;border:1px solid #000;border-radius:1.2mm;text-align:center;font-size:9pt;line-height:3.8mm;font-weight:700}' +
  '.cx .grid3{display:grid;grid-template-columns:34mm repeat(3,1fr);row-gap:2.2mm;align-items:center;font-size:10pt}' +
  '.cx h2{font-size:10.5pt;margin:2mm 0 1.2mm;font-weight:700}' +
  '.cx table.lines{width:100%;border-collapse:collapse;table-layout:fixed}' +
  '.cx table.lines th{background:#0b5cab;color:#fff;font-size:10pt;padding:.8mm 1mm;border:1px solid #fff;font-weight:700}' +
  '.cx table.lines td{height:6.3mm;border-bottom:1px dotted #000;border-right:1px dotted #000;padding:0 1.2mm;font-size:10pt;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}' +
  '.cx table.lines td:last-child{border-right:none}.cx table.lines td.c{text-align:center}' +
  '.cx .purpose{display:flex;gap:2mm;font-size:10pt;margin-top:1.5mm;align-items:flex-end}.cx .purpose .dot{flex:1;white-space:normal;line-height:4.6mm;height:auto;min-height:9mm}' +
  '.cx table.sig{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:4mm;border:1px solid #000}' +
  '.cx table.sig th{background:#0b5cab;color:#fff;font-size:10pt;font-weight:700;padding:1.2mm;border:1px solid #fff;line-height:1.15}' +
  '.cx table.sig td{border:1px solid #000;font-size:7.5pt;text-align:center;padding:.6mm}.cx table.sig td.s{height:13mm;vertical-align:bottom;font-size:9pt;font-weight:600}' +
  '.cx table.sig td.s img.sg{display:block;margin:0 auto -1.5mm;max-height:11mm;max-width:92%;object-fit:contain;filter:contrast(1.6) brightness(.55) drop-shadow(0 0 .35px #000)}' +
  '.cx .foot{font-family:Arial,sans-serif;font-size:8pt;margin-top:3mm}' +
  /* ---------- ACCOUNTABILITY ---------- */
  '.ac{border:1.4px solid #000;padding:2.2mm 3.5mm 2mm;font-size:9.5pt;background:#fff}' +
  '.ac .hd{display:flex;justify-content:space-between;align-items:flex-start}.ac .ttl{text-align:right;padding-top:.5mm}.ac .ttl b{display:block;font-size:11pt;letter-spacing:.01em}.ac .ttl .no{font-size:17pt;font-weight:700;color:#e11d1d;line-height:1.05}' +
  '.ac .meta{display:grid;grid-template-columns:1fr 1fr;column-gap:5mm;row-gap:1mm;margin-top:1.5mm}' +
  '.ac .fld{display:flex;align-items:flex-end;gap:1.5mm}.ac .fld .l{white-space:nowrap;font-size:9.5pt}.ac .fld .u{flex:1;border-bottom:1px solid #000;min-height:4.4mm;padding:0 1mm;line-height:4.4mm;font-size:10pt;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}' +
  '.ac .fld.r{justify-content:flex-end}.ac .crf{color:#e11d1d;font-weight:700}' +
  '.ac table.it{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:1.5mm}' +
  '.ac table.it th{border:1px solid #000;font-size:9.5pt;font-weight:700;padding:.4mm;text-align:center}' +
  '.ac table.it td{border:1px solid #000;height:var(--rh,5.9mm);padding:0 1.2mm;font-size:9.5pt;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.ac table.it td.c{text-align:center}' +
  '.ac table.it td.d{white-space:normal;line-height:3.7mm;font-size:9pt;text-overflow:clip;padding-top:.3mm;padding-bottom:.3mm}' +
  '.ac .cond{border:1px solid #000;border-top:none;padding:1.2mm 2mm;font-size:8.4pt;line-height:1.5}.ac .cond b{font-size:8.6pt}' +
  '.ac .sg{display:grid;grid-template-columns:1fr 1fr 1fr;column-gap:6mm;margin-top:1.8mm;font-size:9.5pt}.ac .sg b{font-size:10pt}.ac .sg .nm{min-height:4.6mm;font-size:9.5pt}.ac .sg .sl{font-size:9pt;border-top:1px solid #000;margin-top:5mm;padding-top:.4mm}' +
  '.ac .ft{font-size:6.5pt;line-height:1.25;margin-top:1.2mm}';
}

function cxpSig(d) { return d && /^data:image\/(png|jpeg);base64,/.test(d) ? '<img class="sg" src="' + d + '" alt="">' : ''; }

// ─────────────── CAPEX REQUISITION FORM (one A4 page worth of content) ───────────────
function cxpCapexForm(r, lines, logo) {
  r = r || {}; lines = lines || [];
  var rows = Math.max(22, lines.length), body = '';
  for (var i = 0; i < rows; i++) {
    var l = lines[i];
    body += '<tr><td class="c">' + (l ? (i + 1) : '') + '</td><td>' + (l ? cxpEsc(l.description) : '') + '</td><td class="c">' + (l ? cxpEsc(cxpNum(l.qty)) : '') + '</td><td class="c">' + (l ? cxpEsc(l.unit || '') : '') + '</td><td>' + (l ? cxpEsc(l.remarks || '') : '') + '</td></tr>';
  }
  var cb = function (on) { return '<span class="cb">' + (on ? '✓' : '') + '</span>'; };
  var rt = String(r.request_type || '').toLowerCase(), ct = String(r.capex_type || '').toLowerCase();
  var types = CXP_CAPEX_TYPES.map(function (t) { return '<span class="chk">' + cb(ct === t.toLowerCase()) + t + '</span>'; });
  var others = ct === 'others' || (r.capex_type_other && ct !== '' && CXP_CAPEX_TYPES.map(function (x) { return x.toLowerCase(); }).indexOf(ct) === -1);
  return '<div class="f cx">' +
    '<div class="hd"><img class="logo" src="' + cxpEsc(logo) + '" alt="GEMCOR" style="height:17mm"></div>' +
    '<div class="box"><h1>CAPEX REQUISITION FORM</h1>' +
      '<div class="two"><div><div class="row"><span class="l">Name</span><span class="dot">' + cxpEsc(r.requested_by || '') + '</span></div>' +
        '<div class="row"><span class="l">Primary Location / SOF #:</span><span class="dot">' + cxpEsc(r.location_sof || '') + '</span></div></div>' +
        '<div style="max-width:66mm"><div class="row" style="justify-content:flex-end;margin-top:-5mm"><span class="l">CRF No.</span><span class="crf">' + cxpEsc(r.crf_no || '') + '</span></div>' +
        '<div class="row"><span class="l" style="min-width:24mm;text-align:right">Date Requested</span><span class="dot">' + cxpEsc(cxpDate(r.date_requested)) + '</span></div>' +
        '<div class="row"><span class="l" style="min-width:24mm;text-align:right">Date Needed</span><span class="dot">' + cxpEsc(cxpDate(r.date_needed)) + '</span></div></div></div></div>' +
    '<div class="box"><div class="grid3"><span>Type Of Request</span>' + CXP_REQ_TYPES.map(function (t) { return '<span class="chk">' + cb(rt === t.toLowerCase()) + t + '</span>'; }).join('') + '</div></div>' +
    '<div class="box"><div class="grid3"><span>Type of CAPEX</span>' + types[0] + types[1] + types[2] +
      '<span></span>' + types[3] + types[4] + '<span class="chk">' + cb(others) + 'Others (Please Specify)</span>' +
      '<span></span>' + types[5] + types[6] + '<span class="dot" style="display:block;margin-right:4mm">' + cxpEsc(others ? (r.capex_type_other || '') : '') + '</span></div></div>' +
    '<h2>DETAILS OF REQUEST</h2>' +
    '<table class="lines"><colgroup><col style="width:11%"><col style="width:41%"><col style="width:9%"><col style="width:9%"><col style="width:30%"></colgroup>' +
      '<thead><tr><th>ITEM</th><th>DESCRIPTION</th><th>QTY</th><th>UNIT</th><th>REMARKS</th></tr></thead><tbody>' + body + '</tbody></table>' +
    '<div class="purpose"><span>Purpose:</span><span class="dot">' + cxpEsc(r.purpose || '') + '</span></div>' +
    '<table class="sig"><thead><tr><th>Requested by:</th><th>Checked By:<br>(Department Manager)</th><th>Noted by:<br>(Asset Manager)</th><th>Approved by<br>(Top Management)</th></tr></thead><tbody>' +
      '<tr><td class="s">' + cxpSig(r.requester_signature) + cxpEsc(r.requested_by || '') + '</td><td class="s">' + cxpSig(r.dept_signature) + cxpEsc(r.checked_by || '') + '</td><td class="s">' + cxpSig(r.am_signature) + cxpEsc(r.noted_by || '') + '</td><td class="s">' + cxpSig(r.top_signature) + cxpEsc(r.approved_by || '') + '</td></tr>' +
      '<tr><td>Signature over printed name/date</td><td>Signature over printed name/date</td><td>Signature over printed name/date</td><td>Signature over printed name/date</td></tr></tbody></table>' +
    '<div class="foot">F-PUR-003b Rev. 0 03/01/22</div></div>';
}

// ─────────────── ACCOUNTABILITY FORM (one copy) ───────────────
function cxpAccForm(a, lines, logo, rowH) {
  a = a || {}; lines = lines || [];
  var rows = Math.max(8, lines.length), body = '';
  for (var i = 0; i < rows; i++) {
    var l = lines[i];
    body += '<tr><td class="c">' + (l ? (i + 1) : '') + '</td><td class="c">' + (l ? cxpEsc(l.scan_code || l.item_code || '') : '') + '</td><td class="d">' + (l ? cxpEsc(l.description) : '') + '</td><td>' + (l ? cxpEsc(l.model || '') : '') + '</td><td>' + (l ? cxpEsc(l.serial_no || '') : '') + '</td><td class="c">' + (l ? cxpEsc(cxpNum(l.qty)) : '') + '</td></tr>';
  }
  return '<div class="f ac" style="--rh:' + (rowH || 5.9) + 'mm">' +
    '<div class="hd"><img class="logo" src="' + cxpEsc(logo) + '" alt="GEMCOR"><div class="ttl"><b>ACCOUNTABILITY FORM</b><span class="no">NO: ' + cxpEsc(a.af_no == null ? '' : a.af_no) + '</span></div></div>' +
    '<div class="meta">' +
      '<div class="fld"><span class="l">NAME:</span><span class="u">' + cxpEsc(a.issued_to || '') + '</span></div>' +
      '<div class="fld r"><span class="l">Date Issued:</span><span class="u">' + cxpEsc(cxpDate(a.date_issued)) + '</span></div>' +
      '<div class="fld"><span class="l">SECTION:</span><span class="u" style="max-width:34mm">' + cxpEsc(a.section || '') + '</span><span class="l crf">CRF:</span><span class="u" style="max-width:24mm">' + cxpEsc(a.crf_no || '') + '</span></div>' +
      '<div class="fld r"><span class="l">Previous Owner:</span><span class="u">' + cxpEsc(a.previous_owner || '') + '</span></div></div>' +
    '<table class="it"><colgroup><col style="width:8%"><col style="width:15%"><col style="width:29%"><col style="width:18%"><col style="width:22%"><col style="width:8%"></colgroup>' +
      '<thead><tr><th>ITEM</th><th>SCAN CODE</th><th>DESCRIPTION</th><th>MODEL</th><th>SN</th><th>QTY</th></tr></thead><tbody>' + body + '</tbody></table>' +
    '<div class="cond"><b>Mga Kondisyon:</b> Nauunawaan ko ang mga sumusunod:<br>1. Pag-iingatan ko ang mga gamit na nakasulat sa itaas.<br>' +
      '2. Kung ito man ay kailangan na palitan dahil nasira o di na mapakinabangan sa kalumaan, isusurender ko ang<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;lumang gamit upang mapalitan.<br>' +
      '3. Kung ito naman ay nasira dahil sa kawalang-ingat ng aking paggamit, aking pananagutan ang pag-papakumpuni o<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;pagpapalit nito.<br>' +
      '4. Kung ito ay mawala bunga ng aking kawalang-ingat, aking pananagutan ang pagpapalit nito.</div>' +
    '<div class="sg"><div><b>Prepared By:</b><div class="nm">' + cxpEsc(a.prepared_by || '') + '</div><div class="sl">Signature Over Printed Name</div></div>' +
      '<div><b>Noted By:</b><div class="nm">' + cxpEsc(a.noted_by || '') + '</div><div class="sl">Signature Over Printed Name</div></div>' +
      '<div><b>Received By:</b><div class="nm">' + cxpEsc(a.issued_to || '') + '</div><div class="sl">Signature Over Printed Name/Date</div></div></div>' +
    '<div class="ft">F-IVM-006<br>Rev. 0 03/01/22</div></div>';
}

// ─────────────── page assembly ───────────────
// Each .fitbox gets a size (mm). The script below shrinks (zoom) any form taller than its box, so nothing is ever cut off.
function cxpBox(wmm, hmm, inner, extra) {
  return '<div class="fitbox" style="width:' + wmm + 'mm;height:' + hmm + 'mm;overflow:hidden;' + (extra || '') + '"><div class="fitin" style="width:' + wmm + 'mm">' + inner + '</div></div>';
}
function cxpFitScript() {
  return '<script>(function(){function fit(){var mm=96/25.4;document.querySelectorAll(".fitbox").forEach(function(b){var i=b.firstElementChild;i.style.zoom=1;var h=i.scrollHeight,H=b.clientHeight;if(h>H-3)i.style.zoom=Math.max((H-3)/h,0.4);});}' +
    'function go(){fit();setTimeout(function(){window.focus();window.print();},150);}' +
    'var imgs=[].slice.call(document.images),n=imgs.filter(function(m){return !m.complete}).length;if(!n){go();}else{imgs.forEach(function(m){m.onload=m.onerror=function(){if(--n===0)go();};});setTimeout(function(){if(n>0){n=-99;go();}},2500);}' +
    '})();<\/script>';
}
function cxpDoc(title, pageCss, bodyHtml) {
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + cxpEsc(title) + '</title><style>' + cxpCss() + pageCss + '</style></head><body>' + bodyHtml + cxpFitScript() + '</body></html>';
}
function cxpOpen(html) {
  var w = window.open('', '_blank');
  if (!w) { alert('I-allow ang pop-ups para ma-print ang form.'); return false; }
  w.document.open(); w.document.write(html); w.document.close(); return true;
}
function cxpLogo() { return new URL('../gemcor-logo.png', window.location.href).href; }

// CAPEX form: opts = { paper:'a4'|'letter'|'legal', copies:n }
function cxpPrintCapex(r, lines, opts) {
  opts = opts || {}; var p = CXP_PAPER[opts.paper] || CXP_PAPER.a4, m = 8, copies = Math.max(1, Math.min(10, parseInt(opts.copies, 10) || 1)), html = '';
  var form = cxpCapexForm(r, lines, cxpLogo());
  for (var c = 0; c < copies; c++) html += '<div class="sheet" style="width:' + p.w + 'mm;height:' + p.h + 'mm;padding:' + m + 'mm ' + (m + 2) + 'mm">' + cxpBox(p.w - 2 * (m + 2), p.h - 2 * m, form) + '</div>';
  return cxpOpen(cxpDoc('CAPEX Requisition Form ' + ((r && r.crf_no) || ''), '@page{size:' + p.w + 'mm ' + p.h + 'mm;margin:0}', html));
}

// Accountability form: opts = { layout:'two'|'half', paper, copies }
//   'two'  → ONE whole sheet carries two identical copies (top + bottom, dashed cut line between)
//   'half' → each page is HALF a sheet (A4→A5 landscape, Letter→8.5×5.5 in, Legal→8.5×7 in); one copy per page, `copies` pages
function cxpPrintAcc(a, lines, opts) {
  opts = opts || {}; var p = CXP_PAPER[opts.paper] || CXP_PAPER.a4, logo = cxpLogo(), html = '', css = '';
  var form = function (rh) { return cxpAccForm(a, lines, logo, rh); };
  if (opts.layout === 'half') {
    var W = p.w, H = p.h / 2, m = 5, copies = Math.max(1, Math.min(10, parseInt(opts.copies, 10) || 2));
    for (var c = 0; c < copies; c++) html += '<div class="sheet" style="width:' + W + 'mm;height:' + H + 'mm;padding:' + m + 'mm ' + (m + 3) + 'mm">' + cxpBox(W - 2 * (m + 3), H - 2 * m, form(5.6)) + '</div>';
    css = '@page{size:' + W + 'mm ' + H + 'mm;margin:0}';
  } else {
    var m2 = 5, gap = 3, slotH = (p.h - 2 * m2 - gap) / 2, sw = p.w - 2 * (m2 + 3), sheets = Math.max(1, Math.min(10, parseInt(opts.sheets, 10) || 1));
    for (var k = 0; k < sheets; k++) html += '<div class="sheet" style="width:' + p.w + 'mm;height:' + p.h + 'mm">' +
      '<div class="slot" style="top:' + m2 + 'mm;padding:0 ' + (m2 + 3) + 'mm">' + cxpBox(sw, slotH, form(5.6)) + '</div>' +
      '<div class="cut" style="top:' + (p.h / 2) + 'mm"><span>✂</span></div>' +
      '<div class="slot" style="top:' + (m2 + slotH + gap) + 'mm;padding:0 ' + (m2 + 3) + 'mm">' + cxpBox(sw, slotH, form(5.6)) + '</div></div>';
    css = '@page{size:' + p.w + 'mm ' + p.h + 'mm;margin:0}';
  }
  return cxpOpen(cxpDoc('Accountability Form ' + ((a && a.af_no) || ''), css, html));
}
