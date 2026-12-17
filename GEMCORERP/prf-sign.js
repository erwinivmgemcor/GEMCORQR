// ============================================================
// GEMCOR ERP — Sign PRF (tablet page) · CL-015
// The requestor creates the PRF on the computer, then signs here on the tablet.
// Lists the PRFs that still have no requestor e-signature; tapping Sign opens a large signature pad.
// ============================================================
var PS = { rows: [], all: false, open: {} };

document.addEventListener('DOMContentLoaded', function () { psLoad(); });

function psEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

async function psLoad() {
  var list = document.getElementById('psList'), notice = document.getElementById('psNotice');
  try {
    // wait for the deferred scripts (config, supabase, approval module)
    for (var i = 0; i < 60 && !(window.PrfApproval && typeof erpFetch === 'function'); i++) await new Promise(function (r) { setTimeout(r, 100); });
    var ready = await PrfApproval.init(true);
    if (!ready) {
      notice.innerHTML = '<div class="alert alert-warning">Hindi pa naka-install ang e-approval. Patakbuhin muna ang <code>prf-approval.sql</code> sa Supabase.</div>';
      list.innerHTML = ''; return;
    }
    notice.innerHTML = '';
    var rows = await erpFetch('prf_documents',
      'select=*&approval_legacy=eq.false&approval_status=eq.PENDING_HEAD&requester_signature=is.null&cancelled_at=is.null&order=created_at.desc&limit=200') || [];
    PS.rows = rows; PrfApproval.track(rows);
    PrfApproval.onChange = function () { psLoad(); };
    psRender();
  } catch (e) {
    list.innerHTML = '<div class="alert alert-danger">Hindi ma-load: ' + psEsc(e && e.message || e) + '</div>';
  }
}

function psToggleAll() { PS.all = !PS.all; psRender(); }

function psRender() {
  var mine = PS.rows.filter(function (p) { return PrfApproval.isRequester(p); });
  var shown = PS.all ? PS.rows : mine;
  var btn = document.getElementById('psShowAll');
  btn.textContent = PS.all ? 'Ipakita lang ang PRF ko' : 'Hindi makita ang PRF ko? Ipakita lahat ng walang pirma';
  btn.style.display = PS.rows.length > mine.length || PS.all ? '' : 'none';
  var list = document.getElementById('psList');
  if (!shown.length) {
    list.innerHTML = '<div class="ps-empty"><i class="bi bi-check2-circle" style="font-size:2.4rem;color:#16a34a"></i><div class="mt-2 fw-bold">Wala kang PRF na hinihintay na pirmahan.</div><div class="small">Kapag gumawa ka ng PRF sa computer at nilaktawan ang pirma, lalabas ito dito.</div></div>';
    return;
  }
  list.innerHTML = shown.map(function (p) {
    var when = p.created_at ? new Date(p.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    var other = !PrfApproval.isRequester(p);
    return '<div class="ps-card">' +
      '<div class="d-flex justify-content-between align-items-start gap-2 flex-wrap">' +
        '<div><div class="no">' + psEsc(p.prf_no) + (p.is_emergency ? ' <span class="badge bg-danger">E-PRF</span>' : '') + '</div>' +
        '<div class="meta">' + psEsc(p.category || '') + ' · ' + (p.total_items || 0) + ' item(s) · ' + psEsc(when) + '</div>' +
        '<div class="meta">Requestor: <b>' + psEsc(p.prepared_by || p.requestor || '—') + '</b>' + (other ? ' <span class="badge bg-warning text-dark">hindi ikaw</span>' : '') + '</div></div>' +
        '<div class="d-flex gap-2 flex-wrap">' +
          '<button class="btn btn-outline-secondary" onclick="psItems(' + p.id + ')"><i class="bi bi-list-ul"></i> Items</button>' +
          '<button class="btn btn-primary ps-sign" onclick="PrfApproval.act(\'signreq\',' + p.id + ')"><i class="bi bi-pen me-1"></i>Sign</button>' +
        '</div>' +
      '</div>' +
      '<div class="ps-items" id="psItems' + p.id + '" style="display:none"></div>' +
    '</div>';
  }).join('');
}

// Show what the requestor is about to sign
async function psItems(id) {
  var box = document.getElementById('psItems' + id); if (!box) return;
  if (box.style.display !== 'none') { box.style.display = 'none'; return; }
  box.style.display = ''; box.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
  try {
    var items = await erpFetch('prf_items', 'select=item_code,description,qty_for_order,unit&prf_id=eq.' + id + '&order=id.asc&limit=100') || [];
    box.innerHTML = items.length ? items.map(function (it) {
      return '<div><span><code>' + psEsc(it.item_code) + '</code> ' + psEsc(it.description || '') + '</span><b>' + psEsc(it.qty_for_order) + ' ' + psEsc(it.unit || '') + '</b></div>';
    }).join('') : '<span class="text-muted">Walang item.</span>';
  } catch (e) { box.innerHTML = '<span class="text-danger">Hindi ma-load ang items.</span>'; }
}
