(function () {
  var $ = function (id) { return document.getElementById(id); };
  var pad = $('pad'), ctx = pad.getContext('2d'), drawing = false, signed = false, req, items = [], doc = '';
  var user = localStorage.getItem('ivm_username') || '', full = localStorage.getItem('ivm_userFullname') || '', role = localStorage.getItem('ivm_userRole') || '';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function show(id) { ['login', 'claim', 'done'].forEach(function (x) { $(x).hidden = x !== id; }); }
  function clearPad() { ctx.clearRect(0, 0, pad.width, pad.height); signed = false; }
  function point(e) { var r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; }
  pad.onpointerdown = function (e) { drawing = true; pad.setPointerCapture(e.pointerId); ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo.apply(ctx, point(e)); };
  pad.onpointermove = function (e) { if (!drawing) return; ctx.lineTo.apply(ctx, point(e)); ctx.stroke(); signed = true; };
  pad.onpointerup = pad.onpointercancel = function () { drawing = false; };

  async function rpc(fn, body) {
    var res = await fetch(erpUrl('rpc/' + fn), { method: 'POST', headers: erpHeaders(), body: JSON.stringify(body) });
    var data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || data.message || 'Request failed');
    return data;
  }
  function call(extra) { return rpc('erp_mrif_receive', Object.assign({ p_doc: doc, p_user: user, p_name: $('name').value || full }, extra)); }

  async function open(no) {
    try {
      doc = no;
      // Kapag warehouse ang naka-login, ang tatanggap mismo ang magta-type ng pangalan
      $('name').value = role === 'warehouse' ? '' : full;
      var d = await rpc('erp_mrif_receive', { p_doc: doc, p_user: user, p_name: full });
      items = d.items; req = crypto.randomUUID(); clearPad(); $('agree').checked = false;
      $('title').textContent = d.doc_no + ' · ' + d.status;
      $('items').innerHTML = items.map(function (it, i) {
        var left = Math.max(0, Number(it.max) - Number(it.received));
        var state = left <= 0 ? 'RECEIVED' : Number(it.received) > 0 ? 'PARTIALLY RECEIVED' : 'AWAITING PICKUP';
        return '<div class="row">' + (left > 0 ? '<input type="checkbox" id="c' + i + '"> ' : '') +
          '<b>' + esc(it.code) + '</b> ' + esc(it.desc) + '<br><small>Requested ' + esc(it.requested) + ' · Issued ' + esc(it.issued) +
          ' · Signed ' + esc(it.received) + ' · Remaining ' + left + ' ' + esc(it.unit) + ' · ' + state + '</small>' +
          (left > 0 ? '<br><input type="number" id="q' + i + '" min="0" max="' + left + '" step="any" value="' + left + '"> <input type="text" id="r' + i + '" placeholder="Remarks">' : '') + '</div>';
      }).join('') || '<p>No items to receive.</p>';
      if ($('items').querySelector('[id^="c"]')) $('items').insertAdjacentHTML('afterbegin', '<div class="row"><label><input type="checkbox" id="all"> <b>Select all items</b></label></div>');
      show('claim');
    } catch (e) { alert(e.message); }
  }

  async function loadList() {
    show('login');
    try {
      var rows = await rpc('erp_mrif_pending', {});
      if (role !== 'warehouse') rows = rows.filter(function (p) { return String(p.requestor).toUpperCase() === full.toUpperCase(); });
      $('list').innerHTML = rows.map(function (p) {
        return '<button data-doc="' + esc(p.doc_no) + '" style="display:block;width:100%;text-align:left"><b>' + esc(p.doc_no) + '</b><br><small>' + esc(p.requestor) + ' · ' + p.items + ' item(s)</small></button>';
      }).join('') || '<p>Walang MRIF na i-claim.</p>';
    } catch (e) { $('list').textContent = e.message; }
  }
  $('list').onclick = function (e) { var b = e.target.closest('[data-doc]'); if (b) open(b.dataset.doc); };
  // Select all: check o uncheck lahat; susunod ang "Select all" kapag may tinanggal na isa
  $('items').onchange = function (e) {
    var boxes = items.map(function (it, i) { return $('c' + i); }).filter(Boolean);
    if (e.target.id === 'all') boxes.forEach(function (c) { c.checked = e.target.checked; });
    else if ($('all')) $('all').checked = boxes.every(function (c) { return c.checked; });
  };
  $('clear').onclick = clearPad;
  $('cancel').onclick = $('next').onclick = function () { location.href = role === 'warehouse' ? 'all-requests.html' : 'my-requests.html'; };
  $('send').onclick = async function () {
    var lines = [];
    items.forEach(function (it, i) { if ($('c' + i) && $('c' + i).checked) lines.push({ id: it.id, qty: $('q' + i).value || '0', remarks: $('r' + i).value }); });
    if (!lines.length || !signed || !$('agree').checked || !$('name').value.trim()) return alert('Check items, enter name, sign, and tick the declaration.');
    this.disabled = true;
    try {
      var d = await call({ p_lines: lines, p_signature: pad.toDataURL('image/png'), p_request: req });
      $('ref').textContent = d.ref ? 'Signature reference: ' + d.ref : ''; show('done');
    } catch (e) { alert(e.message); }
    this.disabled = false;
  };

  var first = new URLSearchParams(location.search).get('doc');
  if (!user) $('list').textContent = 'Mag-log in muna sa ERP.';
  else if (first) open(first);
  else loadList();
})();
