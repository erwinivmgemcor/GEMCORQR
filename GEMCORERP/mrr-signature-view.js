// Pen button sa tabi ng bawat MRR number para makita ang pirma ng gumawa
(function () {
  function add() {
    document.querySelectorAll('td').forEach(function (td) {
      var m = !td.dataset.sig && td.textContent.match(/MRR\d{7}/);
      if (!m) return;
      td.dataset.sig = 1;
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-sm btn-link p-0 ms-1'; b.textContent = '✒️'; b.title = 'View signature';
      b.onclick = function (e) { e.stopPropagation(); view(m[0]); };
      td.appendChild(b);
    });
  }
  async function view(doc) {
    var res = await fetch(erpUrl('rpc/erp_mrr_signature'), { method: 'POST', headers: erpHeaders(), body: JSON.stringify({ p_doc: doc }) });
    var s = res.ok ? await res.json() : null;
    if (!s) return alert(doc + (res.ok ? ': walang e-signature.' : ': hindi ma-load ang signature.'));
    var d = document.createElement('dialog');
    d.innerHTML = '<h6></h6><img alt="signature" style="max-width:min(600px,80vw);border:1px solid #ccc;background:#fff"><p></p><form method="dialog"><button class="btn btn-primary">Close</button></form>';
    d.querySelector('h6').textContent = doc;
    d.querySelector('img').src = s.signature;
    d.querySelector('p').textContent = s.creator_name + ' · ' + new Date(s.signed_at).toLocaleString();
    d.onclose = function () { d.remove(); };
    document.body.appendChild(d); d.showModal();
  }
  window.addEventListener('load', function () { add(); new MutationObserver(add).observe(document.body, { childList: true, subtree: true }); });
})();
