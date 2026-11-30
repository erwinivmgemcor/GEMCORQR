// ============================================================
// GEMCOR ERP — AR (Acknowledgement Receipt) print engine
//   • Sinusunod ang layout ng AR_Form_2026.xlsx (logo, title, AR No./Date, RECEIPT DETAILS, items table, 3 signature blocks)
//   • Palaging 2 copies na MAGKAPAREHO:  'two' = 2 copies sa isang buong bond (itaas/ibaba + cut line)
//                                         'full' = isang copy bawat buong pahina (× copies)   'half' = half-sheet bawat copy
//                                         'auto' = 'two' kung kasya ang laman, kung hindi 'full'
//   • Ang rows ay SAKTO sa dami ng items (walang sobrang blangko, maliban kung itinakda sa Form Designer)
//   • Kung mahaba ang listahan, awtomatikong hinahati sa ilang pahina ("Page 1/2") — pareho ang AR No.
//   • Lahat ng text/label/kulay/font ay galing sa settings (Form Designer) — arpDefaults() ang panimula
// ============================================================

var ARP_PAPER = {            // mm
  a4:     { w: 210,   h: 297,   name: 'A4' },
  letter: { w: 215.9, h: 279.4, name: 'Letter (short bond)' },
  legal:  { w: 215.9, h: 355.6, name: 'Legal (long bond)' }
};
var ARP_FONTS = ['Comic Sans MS', 'Calibri', 'Arial', 'Segoe UI', 'Lexend', 'Times New Roman', 'Verdana', 'Tahoma'];

function arpDefaults() {
  return {
    title: 'ACKNOWLEDGEMENT RECEIPT', noLabel: 'AR No.', dateLabel: 'DATE',
    showBand: true, band: 'RECEIPT DETAILS',
    receivedText: 'Received the following items from', company: 'GREENMETAL ELECTRIC MANUFACTURING CORPORATION',
    fields: [   // span = lapad sa 12-column grid; key na nagsisimula sa "x_" ay custom field (nasa extra)
      { key: 'to_name',     label: 'TO:',          show: true, span: 6 },
      { key: 'jo_no',       label: 'JO No.',       show: true, span: 3 },
      { key: 'sof_no',      label: 'SOF No.',      show: true, span: 3 },
      { key: 'purpose',     label: 'PURPOSE:',     show: true, span: 6 },
      { key: 'client_name', label: 'CLIENT NAME',  show: true, span: 6 }
    ],
    cols: {
      item:    { label: 'ITEM No.',         show: true,  w: 11 },
      desc:    { label: 'ITEM DESCRIPTION', show: true,  w: 51 },
      qty:     { label: 'QUANTITY',         show: true,  w: 13 },
      unit:    { label: 'UNIT',             show: true,  w: 13 },
      remarks: { label: 'REMARKS',          show: false, w: 20 }
    },
    sigs: [
      { label: 'Item Released By:', name: '', show: true },   // blangko — ang gumagawa ng AR ang awtomatikong inilalagay (tingnan ang ar-form.js)
      { label: 'Item Received By:', name: '',            show: true },
      { label: 'Item Received By:', name: '',            show: true }
    ],
    sigCaption: 'Signature Over Printed Name/Date',
    footer: '',
    font: 'Comic Sans MS', size: 9.5, titleSize: 19, bandColor: '#C9DAF8', noColor: '#dc2626',
    rowMm: 6, blankRows: 0, showLogo: true, logoMm: 15, border: true,
    print: { layout: 'auto', paper: 'a4', copies: 2 }
  };
}
// Pinagsasama ang naka-save na settings sa defaults (para kung may bagong option sa susunod na bersyon, hindi masira ang luma)
function arpMerge(saved) {
  var d = arpDefaults(); if (!saved || typeof saved !== 'object') return d;
  var o = JSON.parse(JSON.stringify(d)), k;
  ['title', 'noLabel', 'dateLabel', 'band', 'receivedText', 'company', 'sigCaption', 'footer', 'font', 'bandColor', 'noColor'].forEach(function (x) { if (typeof saved[x] === 'string') o[x] = saved[x]; });
  ['showBand', 'showLogo', 'border'].forEach(function (x) { if (typeof saved[x] === 'boolean') o[x] = saved[x]; });
  ['size', 'titleSize', 'rowMm', 'blankRows', 'logoMm'].forEach(function (x) { if (isFinite(Number(saved[x])) && saved[x] !== '' && saved[x] !== null) o[x] = Number(saved[x]); });
  if (Array.isArray(saved.fields) && saved.fields.length) o.fields = saved.fields.map(function (f) { return { key: String(f.key), label: String(f.label == null ? '' : f.label), show: f.show !== false, span: Math.max(1, Math.min(12, Number(f.span) || 6)) }; });
  if (saved.cols) for (k in o.cols) if (saved.cols[k]) { var c = saved.cols[k]; if (typeof c.label === 'string') o.cols[k].label = c.label; if (typeof c.show === 'boolean') o.cols[k].show = c.show; if (isFinite(Number(c.w)) && Number(c.w) > 0) o.cols[k].w = Number(c.w); }
  o.cols.desc.show = true;   // ang description ay laging naka-show
  if (Array.isArray(saved.sigs) && saved.sigs.length) o.sigs = saved.sigs.map(function (s) { return { label: String(s.label == null ? '' : s.label), name: String(s.name == null ? '' : s.name), show: s.show !== false }; });
  if (saved.print) { if (['auto', 'two', 'full', 'half'].indexOf(saved.print.layout) !== -1) o.print.layout = saved.print.layout; if (ARP_PAPER[saved.print.paper]) o.print.paper = saved.print.paper; if (Number(saved.print.copies) >= 1) o.print.copies = Math.min(10, Number(saved.print.copies)); }
  return o;
}

function arpEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function arpDate(iso) {
  if (!iso) return '';
  var p = String(iso).slice(0, 10).split('-'); if (p.length < 3) return String(iso);
  return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(p[1]) - 1] + ' ' + Number(p[2]) + ', ' + p[0];
}
function arpNum(n) { if (n == null || n === '') return ''; var v = Number(n); return isNaN(v) ? String(n) : v.toLocaleString('en-US', { maximumFractionDigits: 3 }); }
function arpColor(c, fb) { return /^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : fb; }
function arpFontCss(f) { return '"' + String(f || 'Calibri').replace(/["\\;<>]/g, '') + '",Calibri,Carlito,"Segoe UI",Arial,sans-serif'; }

// ─────────────── CSS (naka-scope sa .arf, kaya puwede ring gamitin sa preview) ───────────────
function arpFormCss(st) {
  var band = arpColor(st.bandColor, '#C9DAF8'), no = arpColor(st.noColor, '#dc2626');
  return '' +
  '.arf{box-sizing:border-box;font-family:' + arpFontCss(st.font) + ';font-size:' + st.size + 'pt;color:#000;background:#fff;padding:2.2mm 3.2mm 2mm;line-height:1.25;' + (st.border ? 'border:1.3px solid #000;' : '') + '-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
  '.arf *{box-sizing:border-box}' +
  '.arf .top{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:3mm}' +
  '.arf .top img{display:block;height:' + st.logoMm + 'mm;width:auto;max-width:100%;object-fit:contain;justify-self:start}' +
  '.arf .ttl{text-align:center;font-weight:700;font-size:' + st.titleSize + 'pt;line-height:1.1;letter-spacing:.02em}' +
  '.arf .rt{min-width:34mm;text-align:center;justify-self:end}.arf .rt .k{font-size:' + Math.max(7, st.size - 1) + 'pt;font-weight:700}.arf .rt .no{font-size:' + (st.titleSize - 1) + 'pt;font-weight:700;color:' + no + ';line-height:1.05}.arf .rt .dt{font-weight:700;border-bottom:1px solid #000;min-height:4.6mm;margin-top:.4mm}' +
  '.arf .band{background:' + band + ';font-weight:700;padding:.7mm 2mm;margin-top:2mm;border:1px solid #000}' +
  '.arf .fields{display:grid;grid-template-columns:repeat(12,1fr);column-gap:3mm;row-gap:1.3mm;margin-top:1.6mm}' +
  '.arf .fld{display:flex;align-items:flex-end;gap:1.5mm;min-width:0}.arf .fld .l{font-weight:700;white-space:nowrap}' +
  '.arf .fld .u{flex:1;min-width:0;border-bottom:1px solid #000;min-height:4.8mm;padding:0 1mm;white-space:pre-line;overflow-wrap:anywhere}' +
  '.arf .recv{margin:2mm 0 1.4mm;font-weight:700}' +
  '.arf table.it{width:100%;border-collapse:collapse;table-layout:fixed}' +
  '.arf table.it th{background:' + band + ';border:1px solid #000;font-weight:700;text-align:center;padding:.8mm .6mm}' +
  '.arf table.it td{border:1px solid #000;height:' + st.rowMm + 'mm;padding:.5mm 1.4mm;vertical-align:middle;overflow-wrap:anywhere}' +
  '.arf table.it td.c{text-align:center}.arf table.it td.d{white-space:pre-line;line-height:1.22}' +
  '.arf .sg{display:grid;gap:5mm;margin-top:2.2mm}' +
  '.arf .sg .lb{font-weight:700}.arf .sg .nm{height:12mm;display:flex;align-items:flex-end;justify-content:center;text-align:center;font-weight:700;border-bottom:1px solid #000;padding-bottom:.3mm;overflow-wrap:anywhere}' +
  '.arf .sg .cp{text-align:center;font-size:' + Math.max(6.5, st.size - 2) + 'pt}' +
  '.arf .ft{display:flex;justify-content:space-between;gap:4mm;font-size:' + Math.max(6.5, st.size - 3) + 'pt;margin-top:1.4mm}';
}
function arpDocCss() {
  return '*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
  '.sheet{position:relative;overflow:hidden;page-break-after:always;break-after:page}.sheet:last-child{page-break-after:auto;break-after:auto}' +
  '.slot{position:absolute;left:0;right:0;overflow:hidden}' +
  '.cut{position:absolute;left:6mm;right:6mm;border-top:1px dashed #777;height:0}.cut span{position:absolute;left:50%;top:-6px;transform:translateX(-50%);background:#fff;padding:0 6px;font-size:8px;color:#777;letter-spacing:.1em}';
}

// ─────────────── ISANG COPY ng form ───────────────
// rec = null para sa blangkong form. lines = mga item para sa pahinang ito. pg = { i, n } kung hinati sa ilang pahina
function arpForm(st, rec, lines, logo, pg) {
  rec = rec || {}; lines = lines || [];
  var extra = rec.extra || {}, cols = st.cols, order = ['item', 'desc', 'qty', 'unit', 'remarks'].filter(function (k) { return cols[k].show; });
  var tot = order.reduce(function (s, k) { return s + cols[k].w; }, 0) || 1;
  var colgroup = '<colgroup>' + order.map(function (k) { return '<col style="width:' + (cols[k].w * 100 / tot).toFixed(2) + '%">'; }).join('') + '</colgroup>';
  var th = order.map(function (k) { return '<th>' + arpEsc(cols[k].label) + '</th>'; }).join('');
  var minRows = rec && rec.__blank ? Math.max(10, st.blankRows) : st.blankRows, rows = Math.max(lines.length, minRows), body = '';
  for (var i = 0; i < rows; i++) {
    var l = lines[i], tds = '';
    order.forEach(function (k) {
      var v = '', cls = 'c';
      if (l) {
        if (k === 'item') v = l.item_no || l.__no || '';
        else if (k === 'desc') { v = l.description || ''; cls = 'd'; }
        else if (k === 'qty') v = arpNum(l.qty);
        else if (k === 'unit') v = l.unit || '';
        else if (k === 'remarks') { v = l.remarks || ''; cls = 'd'; }
      }
      tds += '<td class="' + cls + '">' + arpEsc(v) + '</td>';
    });
    body += '<tr>' + tds + '</tr>';
  }
  var fields = st.fields.filter(function (f) { return f.show; }).map(function (f) {
    var v = f.key.indexOf('x_') === 0 ? extra[f.key] : rec[f.key];
    return '<div class="fld" style="grid-column:span ' + f.span + '"><span class="l">' + arpEsc(f.label) + '</span><span class="u">' + arpEsc(v == null ? '' : v) + '</span></div>';
  }).join('');
  var company = rec.from_company || st.company;
  var sigsOn = st.sigs.map(function (s, i) { return { s: s, i: i }; }).filter(function (x) { return x.s.show; });
  var sigs = sigsOn.map(function (x) {
    var nm = rec.sig_names && rec.sig_names[x.i] != null ? rec.sig_names[x.i] : x.s.name;
    return '<div><div class="lb">' + arpEsc(x.s.label) + '</div><div class="nm">' + arpEsc(nm) + '</div><div class="cp">' + arpEsc(st.sigCaption) + '</div></div>';
  }).join('');
  var foot = (st.footer || (pg && pg.n > 1)) ? '<div class="ft"><span>' + arpEsc(st.footer) + '</span><span>' + (pg && pg.n > 1 ? 'Page ' + pg.i + '/' + pg.n : '') + '</span></div>' : '';
  return '<div class="arf">' +
    '<div class="top">' + (st.showLogo && logo ? '<img src="' + arpEsc(logo) + '" alt="GEMCOR">' : '<div></div>') +
      '<div class="ttl">' + arpEsc(st.title) + '</div>' +
      '<div class="rt"><div class="k">' + arpEsc(st.noLabel) + '</div><div class="no">' + arpEsc(rec.ar_no == null ? '' : rec.ar_no) + '</div><div class="k" style="margin-top:1mm">' + arpEsc(st.dateLabel) + '</div><div class="dt">' + arpEsc(arpDate(rec.ar_date)) + '</div></div></div>' +
    (st.showBand ? '<div class="band">' + arpEsc(st.band) + '</div>' : '') +
    (fields ? '<div class="fields">' + fields + '</div>' : '') +
    '<div class="recv">' + arpEsc(st.receivedText) + ' ' + arpEsc(company) + '</div>' +
    '<table class="it">' + colgroup + '<thead><tr>' + th + '</tr></thead><tbody>' + body + '</tbody></table>' +
    (sigs ? '<div class="sg" style="grid-template-columns:repeat(' + sigsOn.length + ',1fr)">' + sigs + '</div>' : '') + foot + '</div>';
}

// ─────────────── paghahati ng mga linya sa mga pahina (estimate; may fit-to-box safety pa rin sa print) ───────────────
function arpFixedMm(st) {
  var rowsF = 0, acc = 0;
  st.fields.filter(function (f) { return f.show; }).forEach(function (f) { if (acc + f.span > 12) { rowsF++; acc = 0; } acc += f.span; }); if (acc > 0) rowsF++;
  return (st.showLogo ? Math.max(st.logoMm, 19) : 17) + 5 + (st.showBand ? 7 : 0) + rowsF * 7 + 9 + 8 + (st.sigs.some(function (s) { return s.show; }) ? 31 : 0) + ((st.footer) ? 5 : 0) + 6;
}
function arpLineMm(st, l, widthMm) {
  var order = ['item', 'desc', 'qty', 'unit', 'remarks'].filter(function (k) { return st.cols[k].show; });
  var tot = order.reduce(function (s, k) { return s + st.cols[k].w; }, 0) || 1;
  var charW = st.size * 0.2, lineH = st.size * 0.44;
  function wrap(text, colKey) {
    var w = Math.max(10, (widthMm - 8) * st.cols[colKey].w / tot - 3), per = Math.max(4, Math.floor(w / charW)), n = 0;
    String(text || '').split('\n').forEach(function (p) { n += Math.max(1, Math.ceil(p.length / per)); }); return n;
  }
  var n = wrap(l.description, 'desc'); if (st.cols.remarks.show) n = Math.max(n, wrap(l.remarks, 'remarks'));
  return Math.max(st.rowMm, n * lineH + 1.8);
}
function arpChunks(st, lines, availMm, widthMm) {
  var out = [], cur = [], used = 0;
  lines.forEach(function (l) {
    var h = arpLineMm(st, l, widthMm);
    if (cur.length && used + h > availMm) { out.push(cur); cur = []; used = 0; }
    cur.push(l); used += h;
  });
  if (cur.length || !out.length) out.push(cur);
  return out;
}
function arpNumbered(lines) { return (lines || []).map(function (l, i) { var o = Object.assign({}, l); o.__no = String(i + 1); return o; }); }

// ─────────────── page assembly ───────────────
function arpBox(wmm, hmm, inner) {
  return '<div class="fitbox" style="width:' + wmm + 'mm;height:' + hmm + 'mm;overflow:hidden"><div class="fitin" style="width:' + wmm + 'mm">' + inner + '</div></div>';
}
function arpFitScript() {
  return '<script>(function(){function fit(){document.querySelectorAll(".fitbox").forEach(function(b){var i=b.firstElementChild;i.style.zoom=1;var h=i.scrollHeight,H=b.clientHeight;if(h>H-2)i.style.zoom=Math.max((H-2)/h,0.45);});}' +
    'function go(){fit();setTimeout(function(){window.focus();window.print();},150);}' +
    'var imgs=[].slice.call(document.images),n=imgs.filter(function(m){return !m.complete}).length;if(!n){go();}else{imgs.forEach(function(m){m.onload=m.onerror=function(){if(--n===0)go();};});setTimeout(function(){if(n>0){n=-99;go();}},2500);}' +
    '})();<\/script>';
}
function arpDoc(title, st, pageCss, bodyHtml, noAutoPrint) {
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + arpEsc(title) + '</title><style>' + arpDocCss() + arpFormCss(st) + pageCss + '</style></head><body>' + bodyHtml + (noAutoPrint ? '' : arpFitScript()) + '</body></html>';
}
function arpLogo() { try { return new URL('../gemcor-logo.png', window.location.href).href; } catch (e) { return ''; } }

// Bumubuo ng HTML ng buong print job. Ibinabalik { html, sheets, chunks, layout } — hiwalay para masubukan nang hindi nagbubukas ng window.
function arpBuild(rec, lines, opts, st, logo) {
  opts = opts || {}; st = st || arpDefaults();
  var layout = opts.layout || st.print.layout || 'auto', p = ARP_PAPER[opts.paper || st.print.paper] || ARP_PAPER.a4;
  var copies = Math.max(1, Math.min(10, parseInt(opts.copies != null ? opts.copies : st.print.copies, 10) || 2));
  var ls = arpNumbered(lines), fixed = arpFixedMm(st), html = '', css = '', sheets = 0, chunks;
  var m = 5, gap = 3, sw = p.w - 2 * (m + 3), slotH = (p.h - 2 * m - gap) / 2;
  var twoAvail = slotH / 0.8 - fixed, fullAvail = (p.h - 2 * m) - fixed, halfAvail = (p.h / 2 - 2 * m) / 0.85 - fixed;
  if (layout === 'auto') layout = arpChunks(st, ls, twoAvail, sw).length === 1 ? 'two' : 'full';
  var blank = !rec; var r = rec || { __blank: true };
  var logoUrl = logo == null ? arpLogo() : logo;
  if (layout === 'two') {
    chunks = arpChunks(st, ls, twoAvail, sw);
    chunks.forEach(function (ch, i) {
      var form = arpForm(st, r, ch, logoUrl, { i: i + 1, n: chunks.length });
      html += '<div class="sheet" style="width:' + p.w + 'mm;height:' + p.h + 'mm">' +
        '<div class="slot" style="top:' + m + 'mm;padding:0 ' + (m + 3) + 'mm">' + arpBox(sw, slotH, form) + '</div>' +
        '<div class="cut" style="top:' + (p.h / 2) + 'mm"><span>✂</span></div>' +
        '<div class="slot" style="top:' + (m + slotH + gap) + 'mm;padding:0 ' + (m + 3) + 'mm">' + arpBox(sw, slotH, form) + '</div></div>'; sheets++;
    });
    css = '@page{size:' + p.w + 'mm ' + p.h + 'mm;margin:0}';
  } else if (layout === 'half') {
    var W = p.w, H = p.h / 2, hw = W - 2 * (m + 3), hh = H - 2 * m;
    chunks = arpChunks(st, ls, halfAvail, hw);
    chunks.forEach(function (ch, i) {
      var form = arpForm(st, r, ch, logoUrl, { i: i + 1, n: chunks.length });
      for (var c = 0; c < copies; c++) { html += '<div class="sheet" style="width:' + W + 'mm;height:' + H + 'mm;padding:' + m + 'mm ' + (m + 3) + 'mm">' + arpBox(hw, hh, form) + '</div>'; sheets++; }
    });
    css = '@page{size:' + W + 'mm ' + H + 'mm;margin:0}';
  } else {
    var fw = p.w - 2 * (m + 3), fh = p.h - 2 * m;
    chunks = arpChunks(st, ls, fullAvail, fw);
    chunks.forEach(function (ch, i) {
      var form = arpForm(st, r, ch, logoUrl, { i: i + 1, n: chunks.length });
      for (var c = 0; c < copies; c++) { html += '<div class="sheet" style="width:' + p.w + 'mm;height:' + p.h + 'mm;padding:' + m + 'mm ' + (m + 3) + 'mm">' + arpBox(fw, fh, form) + '</div>'; sheets++; }
    });
    css = '@page{size:' + p.w + 'mm ' + p.h + 'mm;margin:0}';
  }
  return { html: arpDoc('AR ' + (rec && rec.ar_no != null ? rec.ar_no : '(blank)'), st, css, html, opts.noAutoPrint), sheets: sheets, chunks: chunks.length, layout: layout };
}
function arpPrint(rec, lines, opts, st) {
  var b = arpBuild(rec, lines, opts, st);
  var w = window.open('', '_blank');
  if (!w) { alert('I-allow ang pop-ups para ma-print ang form.'); return false; }
  w.document.open(); w.document.write(b.html); w.document.close(); return true;
}
