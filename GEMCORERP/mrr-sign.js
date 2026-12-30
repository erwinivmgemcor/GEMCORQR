// Signature pad ng gumawa ng MRR (Step 4)
(function () {
  var card = document.getElementById('step4Card');
  var box = document.createElement('div');
  box.innerHTML = '<p class="fw-bold mb-1">Signature of MRR creator: <span></span></p>' +
    '<canvas width="700" height="180" style="width:100%;max-width:700px;height:180px;border:2px dashed #6b7280;border-radius:10px;background:#fff;touch-action:none"></canvas>' +
    '<div><button type="button" class="btn btn-sm btn-outline-secondary">Clear signature</button></div>' +
    '<label class="my-2"><input type="checkbox"> I certify that this MRR is correct, and this is my electronic signature.</label>';
  card.insertBefore(box, card.firstChild);
  box.querySelector('span').textContent = localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || '';
  var pad = box.querySelector('canvas'), ctx = pad.getContext('2d'), agree = box.querySelector('input'), drawing = false, signed = false;
  function point(e) { var r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; }
  pad.onpointerdown = function (e) { drawing = true; pad.setPointerCapture(e.pointerId); ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = '#111'; ctx.beginPath(); ctx.moveTo.apply(ctx, point(e)); };
  pad.onpointermove = function (e) { if (!drawing) return; ctx.lineTo.apply(ctx, point(e)); ctx.stroke(); signed = true; };
  pad.onpointerup = pad.onpointercancel = function () { drawing = false; };
  function clear() { ctx.clearRect(0, 0, pad.width, pad.height); signed = false; agree.checked = false; }
  box.querySelector('button').onclick = clear;
  window.mrrSignature = { get: function () { return signed && agree.checked ? pad.toDataURL('image/png') : null; }, clear: clear };
})();
