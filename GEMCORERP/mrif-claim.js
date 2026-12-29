(function () {
  var $ = function (id) { return document.getElementById(id); };
  var pad = $('pad'), ctx = pad.getContext('2d'), drawing = false, signed = false, req, idle, items = [];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function show(id) { ['login', 'claim', 'done'].forEach(function (x) { $(x).hidden = x !== id; }); }
  function clearPad() { ctx.clearRect(0, 0, pad.width, pad.height); signed = false; }
  function reset() { $('pinbox').hidden = true; ['doc', 'emp', 'pin', 'new1', 'new2'].forEach(function (i) { $(i).value = ''; }); $('items').innerHTML = ''; $('agree').checked = false; items = []; clearPad(); show('login'); loadList(); }
  function touch() { clearTimeout(idle); idle = setTimeout(reset, 120000); }  // auto reset: 2 minutes na walang galaw
  ['pointerdown', 'input'].forEach(function (e) { document.addEventListener(e, touch); });

  function point(e) { var r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; }
  pad.onpointerdown = function (e) { drawing = true; pad.setPointerCapture(e.pointerId); ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo.apply(ctx, point(e)); };
  pad.onpointermove = function (e) { if (!drawing) return; ctx.lineTo.apply(ctx, point(e)); ctx.stroke(); signed = true; };
  pad.onpointerup = pad.onpointercancel = function () { drawing = false; };

  async function call(extra) {
    var body = Object.assign({ p_emp: $('emp').value, p_pin: $('pin').value, p_doc: $('doc').value }, extra);
    var res = await fetch(erpUrl('rpc/erp_mrif_claim'), { method: 'POST', headers: erpHeaders(), body: JSON.stringify(body) });
    var data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || data.message || 'Request failed');
    return data;
  }

  async function open() {
    try {
      var d = await call();
      items = d.items; req = crypto.randomUUID(); clearPad(); $('agree').checked = false;
      $('title').textContent = d.doc_no + ' · Warehouse: ' + d.status + ' · Receiver: ' + d.name;
      $('items').innerHTML = items.map(function (it, i) {
        var left = Math.max(0, Number(it.max) - Number(it.received));
        var state = left <= 0 ? 'RECEIVED' : Number(it.received) > 0 ? 'PARTIALLY RECEIVED' : 'AWAITING PICKUP';
        return '<div class="row">' + (left > 0 ? '<input type="checkbox" id="c' + i + '"> ' : '') +
          '<b>' + esc(it.code) + '</b> ' + esc(it.desc) + '<br><small>Requested ' + esc(it.requested) + ' · Issued ' + esc(it.issued) +
          ' · Signed ' + esc(it.received) + ' · Remaining ' + left + ' ' + esc(it.unit) + ' · ' + state + '</small>' +
          (left > 0 ? '<br><input type="number" id="q' + i + '" min="0" max="' + left + '" step="any" value="' + left + '"> <input type="text" id="r' + i + '" placeholder="Remarks">' : '') + '</div>';
      }).join('') || '<p>No items to receive.</p>';
      show('claim');
    } catch (e) {
      if (e.message !== 'CHANGE_PIN') return alert(e.message);
      $('pinbox').hidden = false; alert('Change your default PIN first.');
    }
  }

  var pending = [];
  function drawList() {
    var q = $('doc').value.trim().toUpperCase();
    var exact = pending.some(function (p) { return p.doc_no.toUpperCase() === q; });
    var rows = pending.filter(function (p) { return exact || (p.doc_no + ' ' + p.requestor + ' ' + p.department).toUpperCase().indexOf(q) > -1; });
    $('list').innerHTML = rows.map(function (p) {
      var on = p.doc_no.toUpperCase() === q;
      return '<button data-doc="' + esc(p.doc_no) + '" style="display:block;width:100%;text-align:left;border:2px solid ' + (on ? '#1e3a8a' : '#d1d5db') + ';background:' + (on ? '#dbeafe' : '#fff') + ';color:#111827;padding:10px 14px"><b>' +
        esc(p.doc_no) + '</b><br><small>' + esc(p.requestor) + ' · ' + esc(p.department) + ' · ' + p.items + ' item(s) to receive</small></button>';
    }).join('') || '<small>No MRIF waiting for pickup.</small>';
  }
  async function loadList() {
    try {
      var res = await fetch(erpUrl('rpc/erp_mrif_pending'), { method: 'POST', headers: erpHeaders(), body: '{}' });
      if (!res.ok) throw new Error(res.status);
      pending = await res.json(); drawList();
    } catch (e) { $('list').innerHTML = '<small>List did not load. Type the MRIF number.</small>'; }
  }
  $('list').onclick = function (e) { var b = e.target.closest('[data-doc]'); if (b) { $('doc').value = b.dataset.doc; drawList(); $('emp').focus(); } };
  $('doc').oninput = drawList;
  $('doc').value = new URLSearchParams(location.search).get('doc') || '';
  loadList();

  $('open').onclick = open;
  $('chg').onclick = function () { $('pinbox').hidden = false; };
  $('save').onclick = async function () {
    if ($('new1').value !== $('new2').value) return alert('New PINs do not match.');
    try {
      var res = await fetch(erpUrl('rpc/erp_mrif_change_pin'), { method: 'POST', headers: erpHeaders(), body: JSON.stringify({ p_emp: $('emp').value, p_pin: $('pin').value, p_new: $('new1').value }) });
      var d = await res.json();
      if (!res.ok || d.error) throw new Error(d.error || d.message);
      $('pin').value = $('new1').value = $('new2').value = ''; $('pinbox').hidden = true; alert('PIN changed. Enter your new PIN.');
    } catch (e) { alert(e.message); }
  };
  $('clear').onclick = clearPad;
  $('cancel').onclick = $('next').onclick = reset;
  $('send').onclick = async function () {
    var lines = [];
    items.forEach(function (it, i) { if ($('c' + i) && $('c' + i).checked) lines.push({ id: it.id, qty: $('q' + i).value || '0', remarks: $('r' + i).value }); });
    if (!lines.length || !signed || !$('agree').checked) return alert('Check items, sign, and tick the declaration.');
    this.disabled = true;
    try {
      var d = await call({ p_lines: lines, p_signature: pad.toDataURL('image/png'), p_request: req });
      reset(); $('ref').textContent = d.ref ? 'Signature reference: ' + d.ref : ''; show('done');
    } catch (e) { alert(e.message); }
    this.disabled = false;
  };
})();
