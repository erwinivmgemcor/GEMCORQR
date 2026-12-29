// Ipinapakita sa Process MRIF ang napirmahan na ng tatanggap. Walang binabago sa processing.
window.addEventListener('load', async function () {
  var doc = new URLSearchParams(location.search).get('doc');
  if (!doc) return;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  var box = document.createElement('details');
  box.open = true;
  box.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:1040;max-width:420px;max-height:45vh;overflow:auto;background:#fff;color:#111827;border:2px solid #15803d;border-radius:12px;padding:10px 14px;font-size:14px';
  async function load() {
    try {
      var res = await fetch(erpUrl('rpc/erp_mrif_signed'), { method: 'POST', headers: erpHeaders(), body: JSON.stringify({ p_doc: doc }) });
      if (!res.ok) throw new Error(res.status);
      var rows = await res.json();
      box.innerHTML = '<summary><b>Pirmado ng tatanggap (' + rows.length + ')</b></summary>' + (rows.map(function (r) {
        return '<div><b>' + esc(r.item_code) + '</b> × ' + esc(r.received_qty) + ' ' + esc(r.unit) + ' · ' + esc(r.receiver_name) + (r.remarks ? ' · ' + esc(r.remarks) : '') + '</div>';
      }).join('') || '<div>Wala pang pirma.</div>');
    } catch (e) { box.innerHTML = '<summary>Hindi ma-load ang pirma</summary>'; }
  }
  document.body.appendChild(box);
  await load();
  window.addEventListener('focus', load);
});
