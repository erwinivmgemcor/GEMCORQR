// ============================================================
// GEMCOR ERP — Project Costing v1.0
// Reads: v_project_costing, v_project_cost_items, v_project_cost_moves
// Read-only. Para sa warehouse at production.
// ============================================================

var _pc = { rows: [], timer: null, loading: false, sof: {}, sofMissing: false };

document.addEventListener('DOMContentLoaded', function () {
  var role = '';
  try { role = localStorage.getItem('ivm_userRole') || ''; } catch (e) {}
  var back = document.getElementById('pcBackLink');
  if (back && role === 'production') back.setAttribute('href', 'my-requests.html');
  pcHealth();
  pcLoad();
  _pc.timer = setInterval(function () { if (!document.hidden) pcLoad(true); }, 180000);
});

async function pcHealth() {
  var badge = document.getElementById('erpHealthBadge');
  if (!badge) return;
  var text = document.getElementById('erpHealthText');
  var dot = badge.querySelector('.dot');
  try {
    var r = await erpHealthCheck();
    dot.className = 'dot ' + (r.success ? 'dot-ok' : 'dot-error');
    text.textContent = r.success ? 'Connected (' + r.latency + 'ms)' : 'Offline';
  } catch (e) { dot.className = 'dot dot-error'; text.textContent = 'Error'; }
}

function pcNum(n) { return Number(n || 0); }
function pcDate(s) {
  if (!s) return '—';
  var d = new Date(s);
  if (isNaN(d)) return '—';
  return d.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', year: 'numeric', month: 'short', day: 'numeric' });
}
function pcQty(n) {
  return Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 3 });
}

async function pcLoad(silent) {
  if (_pc.loading) return;
  _pc.loading = true;
  try {
    _pc.rows = await erpFetchAll('v_project_costing', 'select=*');
    await pcLoadSofAmounts();
    pcRender();
    var up = document.getElementById('pcUpdated');
    if (up) up.textContent = 'Updated ' + new Date().toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila' }) + ' • auto-refresh every 3 min';
  } catch (err) {
    console.error('[ProjectCosting]', err);
    var msg = String(err && err.message || err);
    var hint = /v_project_costing|404|PGRST205|relation/i.test(msg)
      ? 'PROJECT_COSTING.sql has not been run in Supabase yet.' : msg;
    document.getElementById('pcBody').innerHTML =
      '<tr><td colspan="10" class="erp-empty text-danger">' + erpEsc(hint) + '</td></tr>';
    if (!silent && typeof erpShowToast === 'function') erpShowToast('Failed to load: ' + hint, 'danger');
  } finally { _pc.loading = false; }
}

// SOF Amount: galing sa Google Sheet (SOF MONITORING 2026 → column "SOF AMOUNT"), na naka-sync sa erp_sof_cache.
// Kapag wala pa ang column na sof_amount sa database, hindi masisira ang page: "—" lang ang ipapakita.
function pcSofKey(v) { return String(v == null ? '' : v).trim(); }
function pcSofAmount(r) {
  var k = pcSofKey(r && r.sof_no);
  return k && _pc.sof.hasOwnProperty(k) ? _pc.sof[k] : null;
}
function pcMoney(v) { return v === null || v === undefined ? '—' : erpPeso(v); }

async function pcLoadSofAmounts() {
  try {
    var rows = await erpFetchAll('erp_sof_cache', 'select=sof_no,sof_amount');
    var map = {};
    (rows || []).forEach(function (r) {
      var k = pcSofKey(r.sof_no);
      if (!k || r.sof_amount === null || r.sof_amount === undefined || r.sof_amount === '') return;
      var n = Number(r.sof_amount);
      if (isNaN(n)) return;
      if (!map.hasOwnProperty(k) || n > map[k]) map[k] = n;   // kung may duplicate na SOF, kunin ang pinakamalaki
    });
    _pc.sof = map;
    _pc.sofMissing = false;
  } catch (err) {
    console.warn('[ProjectCosting] SOF amount not available:', err);
    _pc.sof = {};
    _pc.sofMissing = true;
  }
}

function pcFiltered() {
  var q = (document.getElementById('pcSearch').value || '').trim().toLowerCase();
  var rows = _pc.rows.filter(function (r) {
    if (!q) return true;
    return [r.jo_no, r.sof_no, r.project_name, r.client_name].join(' ').toLowerCase().indexOf(q) !== -1;
  });
  var sort = document.getElementById('pcSort').value;
  rows.sort(function (a, b) {
    if (sort === 'cost') return pcNum(b.net_cost) - pcNum(a.net_cost);
    if (sort === 'sof') return pcNum(pcSofAmount(b)) - pcNum(pcSofAmount(a));
    if (sort === 'jo') return String(a.jo_no || a.sof_no || '').localeCompare(String(b.jo_no || b.sof_no || ''), undefined, { numeric: true });
    return new Date(b.last_activity || 0) - new Date(a.last_activity || 0);
  });
  return rows;
}

function pcRender() {
  var rows = pcFiltered();
  var all = _pc.rows;
  var sum = function (k) { return all.reduce(function (s, r) { return s + pcNum(r[k]); }, 0); };
  document.getElementById('pcKpiProjects').textContent = erpNum(all.length);
  // Total SOF Amount: bawat SOF ay isang beses lang binibilang (maraming JO ang puwedeng may iisang SOF)
  // Ang "Cost % ng SOF" ay para lang sa mga project na may SOF Amount na higit sa 0 (para pantay ang paghahambing)
  var seen = {}, sofTotal = 0, withSof = 0, costVsSof = 0;
  all.forEach(function (r) {
    var k = pcSofKey(r.sof_no), a = pcSofAmount(r);
    if (!k || a === null) return;
    if (a > 0) costVsSof += pcNum(r.net_cost);
    if (seen[k]) return;
    seen[k] = 1; sofTotal += a; if (a > 0) withSof++;
  });
  var sofEl = document.getElementById('pcKpiSof'), sofSub = document.getElementById('pcKpiSofSub');
  if (sofEl) sofEl.textContent = _pc.sofMissing ? '—' : erpPeso(sofTotal);
  if (sofSub) sofSub.textContent = _pc.sofMissing
    ? 'No SOF Amount in the database yet'
    : withSof + ' SOF' + (withSof === 1 ? '' : 's') + ' with an amount • Cost ' +
      (sofTotal > 0 ? (costVsSof / sofTotal * 100).toFixed(1) + '% of SOF Amount' : '—');
  document.getElementById('pcKpiNet').textContent = erpPeso(sum('net_cost'));
  document.getElementById('pcKpiIssued').textContent = erpPeso(sum('issued_cost'));
  document.getElementById('pcKpiReturned').textContent = erpPeso(sum('returned_cost'));
  document.getElementById('pcCount').textContent = rows.length + ' project' + (rows.length === 1 ? '' : 's');

  var body = document.getElementById('pcBody');
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="10" class="erp-empty">' +
      (all.length ? 'No projects match your search.' : 'No MRIF with a JO# or SOF# yet.') + '</td></tr>';
    return;
  }
  body.innerHTML = rows.map(function (r) {
    return '<tr style="cursor:pointer" onclick="pcOpen(\'' + encodeURIComponent(r.project_key) + '\')">' +
      '<td><strong>' + erpEsc(r.jo_no || '—') + '</strong></td>' +
      '<td>' + erpEsc(r.sof_no || '—') + '</td>' +
      '<td>' + erpEsc(r.project_name || '—') + '</td>' +
      '<td class="text-end">' + pcMoney(pcSofAmount(r)) + '</td>' +
      '<td>' + erpEsc(r.client_name || '—') + '</td>' +
      '<td class="text-center">' + erpNum(r.item_count) + '</td>' +
      '<td class="text-end">' + erpPeso(r.issued_cost) + '</td>' +
      '<td class="text-end">' + erpPeso(r.returned_cost) + '</td>' +
      '<td class="text-end"><strong>' + erpPeso(r.net_cost) + '</strong></td>' +
      '<td>' + pcDate(r.last_activity) + '</td></tr>';
  }).join('');
}

function pcClear() {
  document.getElementById('pcSearch').value = '';
  document.getElementById('pcSort').value = 'activity';
  pcRender();
}

// Clear cost breakdown for the detail window:
//   Issued (MRIF)  −  Returned (MRS)  =  Project Cost, then how much of the SOF Amount is used.
function pcStat(label, value, sub, extra) {
  return '<div class="border rounded p-2 flex-fill ' + (extra || '') + '" style="min-width:170px">' +
    '<div class="small text-muted">' + label + '</div>' +
    '<div class="fw-bold fs-5">' + value + '</div>' +
    (sub ? '<div class="small text-muted">' + sub + '</div>' : '') + '</div>';
}
function pcPlural(n, one, many) { return erpNum(n) + ' ' + (pcNum(n) === 1 ? one : many); }

function pcSummaryHtml(proj) {
  var issued = pcNum(proj.issued_cost), returned = pcNum(proj.returned_cost), net = pcNum(proj.net_cost);

  var html = '<div class="small fw-semibold text-uppercase text-muted mb-1">Cost breakdown</div>' +
    '<div class="d-flex flex-wrap align-items-center gap-2 mb-2">' +
      pcStat('Issued (MRIF)', erpPeso(issued), pcPlural(proj.mrif_count, 'MRIF document', 'MRIF documents') + ' — materials released to this project') +
      '<div class="fs-3 text-muted px-1">−</div>' +
      pcStat('Returned (MRS)', erpPeso(returned), pcPlural(proj.mrs_count, 'MRS document', 'MRS documents') + ' — unused materials sent back to the warehouse') +
      '<div class="fs-3 text-muted px-1">=</div>' +
      pcStat('Project Cost (net)', erpPeso(net), 'The material cost this project actually consumed', 'border-success bg-success bg-opacity-10') +
    '</div>';

  if (returned === 0) {
    html += '<div class="small text-muted mb-3"><i class="bi bi-info-circle me-1"></i>No returns (MRS) recorded for this project, so Project Cost equals Issued. ' +
            'It goes down automatically when an MRS is posted.</div>';
  } else {
    html += '<div class="mb-3"></div>';
  }

  // ---- SOF budget ----
  var sofKey = pcSofKey(proj.sof_no), sofAmt = pcSofAmount(proj);
  html += '<div class="small fw-semibold text-uppercase text-muted mb-1">SOF budget' + (sofKey ? ' — SOF ' + erpEsc(sofKey) : '') + '</div>';
  if (_pc.sofMissing) {
    html += '<div class="border rounded p-2 text-muted small">SOF Amount data is not available yet.</div>';
  } else if (!sofKey) {
    html += '<div class="border rounded p-2 text-muted small">This project has no SOF No., so there is no SOF Amount to compare against.</div>';
  } else if (sofAmt === null || !(sofAmt > 0)) {
    html += '<div class="border rounded p-2 text-muted small">No SOF Amount recorded for SOF ' + erpEsc(sofKey) + ' in the SOF Monitoring sheet.</div>';
  } else {
    // other JOs under the same SOF also spend from this SOF Amount
    var sameSof = _pc.rows.filter(function (r) { return pcSofKey(r.sof_no) === sofKey; });
    var sofCost = sameSof.reduce(function (sm, r) { return sm + pcNum(r.net_cost); }, 0);
    var others = sameSof.filter(function (r) { return r.project_key !== proj.project_key; });
    var otherCost = sofCost - net;
    var pct = sofCost / sofAmt * 100, left = sofAmt - sofCost;
    var barCls = pct > 100 ? 'bg-danger' : (pct >= 90 ? 'bg-warning' : 'bg-success');
    html += '<div class="d-flex flex-wrap gap-2 mb-2">' +
      pcStat('SOF Amount', erpPeso(sofAmt), 'Amount on the SOF Monitoring sheet') +
      pcStat('Used', erpPeso(sofCost), others.length ? 'Project Cost of all ' + (others.length + 1) + ' JOs on this SOF' : 'Project Cost of this JO') +
      pcStat(left < 0 ? 'Over SOF Amount' : 'Remaining', erpPeso(Math.abs(left)), 'SOF Amount − Used', left < 0 ? 'border-danger text-danger' : '') +
      pcStat('% Used', pct.toFixed(1) + '%', pct > 100 ? 'Over the SOF Amount' : (pct >= 90 ? 'Almost fully used' : 'Within the SOF Amount')) +
    '</div>' +
    '<div class="progress mb-1" style="height:10px" title="' + pct.toFixed(1) + '% of SOF Amount used">' +
      '<div class="progress-bar ' + barCls + '" style="width:' + Math.min(100, Math.max(0, pct)).toFixed(1) + '%"></div></div>';
    if (others.length) {
      html += '<div class="small text-muted"><i class="bi bi-info-circle me-1"></i>This JO: <b>' + erpPeso(net) + '</b> + ' +
        pcPlural(others.length, 'other JO', 'other JOs') + ' on SOF ' + erpEsc(sofKey) + ' (' +
        others.map(function (r) { return erpEsc(r.jo_no || '—'); }).join(', ') + '): <b>' + erpPeso(otherCost) + '</b></div>';
    }
  }
  return html + '<div class="mb-3"></div>';
}

async function pcOpen(encKey) {
  var key = decodeURIComponent(encKey);
  var proj = _pc.rows.filter(function (r) { return r.project_key === key; })[0] || {};
  document.getElementById('pcModalTitle').textContent =
    (proj.jo_no ? 'JO ' + proj.jo_no : '') + (proj.jo_no && proj.sof_no ? ' • ' : '') + (proj.sof_no ? 'SOF ' + proj.sof_no : '');
  document.getElementById('pcModalSub').textContent =
    [proj.project_name, proj.client_name].filter(Boolean).join(' — ');
  document.getElementById('pcModalTotals').innerHTML = pcSummaryHtml(proj);
  document.getElementById('pcItemsBody').innerHTML = '<tr><td colspan="9" class="erp-empty">Loading...</td></tr>';
  document.getElementById('pcDocsBody').innerHTML = '';
  var modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('pcModal'));
  modal.show();

  try {
    var k = encodeURIComponent(key);
    var res = await Promise.all([
      erpFetchAll('v_project_cost_items', 'select=*&project_key=eq.' + k + '&order=net_cost.desc'),
      erpFetchAll('v_project_cost_moves', 'select=doc_no,doc_type,transaction_date,net_cost&project_key=eq.' + k)
    ]);
    var items = res[0] || [], moves = res[1] || [];
    var projCost = pcNum(proj.net_cost);
    document.getElementById('pcItemsBody').innerHTML = items.length ? items.map(function (i) {
      return '<tr><td><strong>' + erpEsc(i.item_code) + '</strong></td><td>' + erpEsc(i.description || '') +
        '</td><td>' + erpEsc(i.unit || '') + '</td>' +
        '<td class="text-end">' + pcQty(i.issued_qty) + '</td>' +
        '<td class="text-end">' + pcQty(i.returned_qty) + '</td>' +
        '<td class="text-end">' + pcQty(i.net_qty) + '</td>' +
        '<td class="text-end">' + erpPeso(i.avg_unit_cost) + '</td>' +
        '<td class="text-end"><strong>' + erpPeso(i.net_cost) + '</strong></td>' +
        '<td class="text-end text-muted">' + (projCost ? (pcNum(i.net_cost) / projCost * 100).toFixed(1) + '%' : '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="9" class="erp-empty">No items.</td></tr>';

    var docs = {};
    moves.forEach(function (m) {
      var d = docs[m.doc_no] || (docs[m.doc_no] = { doc_no: m.doc_no, type: m.doc_type, date: m.transaction_date, cost: 0 });
      d.cost += pcNum(m.net_cost);
      if (new Date(m.transaction_date) > new Date(d.date)) d.date = m.transaction_date;
    });
    var list = Object.keys(docs).map(function (k2) { return docs[k2]; })
      .sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
    var docTotal = 0;
    var docRows = list.map(function (d) {
      var isMrs = /MRS/i.test(String(d.type || ''));
      var amt = isMrs ? -Math.abs(d.cost) : d.cost;          // returns always reduce the project cost
      docTotal += amt;
      return '<tr><td>' + erpEsc(d.doc_no) + '</td><td>' + erpEsc(d.type) + '</td><td>' + pcDate(d.date) + '</td>' +
        '<td>' + (isMrs ? '<span class="badge bg-secondary">Returned to warehouse</span>' : '<span class="badge bg-warning text-dark">Issued to project</span>') + '</td>' +
        '<td class="text-end' + (amt < 0 ? ' text-danger' : '') + '">' + (amt < 0 ? '−' + erpPeso(Math.abs(amt)) : erpPeso(amt)) + '</td></tr>';
    }).join('');
    document.getElementById('pcDocsBody').innerHTML = docRows +
      (list.length ? '<tr class="fw-bold"><td colspan="4" class="text-end">Total (= Project Cost)</td><td class="text-end">' + erpPeso(docTotal) + '</td></tr>' : '');
  } catch (err) {
    console.error('[ProjectCosting detail]', err);
    document.getElementById('pcItemsBody').innerHTML =
      '<tr><td colspan="9" class="erp-empty text-danger">' + erpEsc(String(err.message || err)) + '</td></tr>';
  }
}
