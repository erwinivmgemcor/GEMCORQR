// ============================================================
// GEMCOR ERP — Project Costing v1.1
// Reads: v_project_costing, v_project_cost_items, v_project_cost_moves, erp_sof_cache
// v1.1: Discrepancy monitor (flags, filter chips, findings per project),
//       Excel export at Print report. Read-only. Para sa warehouse at production.
// ============================================================

// Mga threshold (palitan dito kung gusto)
var PC_NEAR_PCT = 90;            // ≥ nito ng SOF Amount na nagamit = "Near limit"
var PC_HIGH_RETURN_PCT = 30;     // returned ≥ nito ng issued = "High returns"
var PC_ITEM_REFRESH_MS = 15 * 60 * 1000;   // gaano kadalas ulitin ang item-level checks (mabigat na query)

var _pc = {
  amtSystemic: false, sofStats: null, src: 'summary', srcNote: '', syncedAt: null,
  rows: [], timer: null, loading: false, sof: {}, sofMissing: false,
  filter: 'all', itemFlags: {}, itemsReady: false, itemsAt: 0, itemsLoading: false, modalItems: []
};

// sev: danger = mali/kailangang ayusin • warn = kulang na data o malapit na • info = detalye • note = paalala lang
var PC_FLAGS = {
  OVER:      { sev: 'danger', short: 'Over SOF',     label: 'Over the SOF Amount' },
  NEG_NET:   { sev: 'danger', short: 'Net below 0',  label: 'Returns exceed issued' },
  NEAR:      { sev: 'warn',   short: 'Near limit',   label: 'Near the SOF Amount' },
  NO_SOF:    { sev: 'warn',   short: 'No SOF No.',   label: 'No SOF No.' },
  NO_AMT:    { sev: 'warn',   short: 'No SOF Amt',   label: 'No SOF Amount' },
  ZERO_COST: { sev: 'warn',   short: 'Zero cost',    label: 'Issued but \u20B10 cost' },
  NO_UC:     { sev: 'warn',   short: 'No unit cost', label: 'Items without unit cost' },
  RET_ITEM:  { sev: 'warn',   short: 'Return > issue', label: 'Return without matching issue' },
  HIGH_RET:  { sev: 'info',   short: 'High returns', label: 'High returns' },
  NO_JO:     { sev: 'info',   short: 'No JO No.',    label: 'No JO No.' },
  NO_CLIENT: { sev: 'info',   short: 'No client',    label: 'No client' },
  NO_NAME:   { sev: 'info',   short: 'No project',   label: 'No project name' },
  SHARED:    { sev: 'note',   short: 'Shared SOF',   label: 'Shared SOF (several JOs)' }
};
// Kapag mas marami sa 25% ng mga project ang walang SOF Amount, problema ito ng data/sync (hindi ng bawat project),
// kaya "info" lang ang bawat isa at may iisang babala sa itaas.
function pcSev(flag) {
  if (flag === 'NO_AMT' && _pc.amtSystemic) return 'info';
  return PC_FLAGS[flag].sev;
}
var PC_ORDER = ['OVER', 'NEG_NET', 'NEAR', 'NO_SOF', 'NO_AMT', 'ZERO_COST', 'NO_UC', 'RET_ITEM', 'HIGH_RET', 'NO_JO', 'NO_CLIENT', 'NO_NAME', 'SHARED'];
var PC_GROUPS = [
  { id: 'all',       label: 'All',                   sev: 'all' },
  { id: 'attention', label: 'Needs attention',       sev: 'danger' },
  { id: 'over',      label: 'Over SOF Amount',       sev: 'danger', flags: ['OVER'] },
  { id: 'near',      label: 'Near limit',            sev: 'warn',   flags: ['NEAR'] },
  { id: 'sof',       label: 'Missing SOF / Amount',  sev: 'warn',   flags: ['NO_SOF', 'NO_AMT'] },
  { id: 'cost',      label: 'Cost data gaps',        sev: 'warn',   flags: ['ZERO_COST', 'NO_UC'] },
  { id: 'returns',   label: 'Return issues',         sev: 'warn',   flags: ['NEG_NET', 'RET_ITEM', 'HIGH_RET'] },
  { id: 'details',   label: 'Missing details',       sev: 'info',   flags: ['NO_JO', 'NO_CLIENT', 'NO_NAME'] },
  { id: 'clean',     label: 'Clean',                 sev: 'ok' }
];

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
    // item-level checks (walang unit cost / return na walang issue) — hindi hinaharang ang page, at hindi inuulit tuwing 3 min
    if (!silent || !_pc.itemsReady || Date.now() - _pc.itemsAt > PC_ITEM_REFRESH_MS) pcLoadItemFlags();
    var up = document.getElementById('pcUpdated');
    if (up) up.textContent = 'Updated ' + new Date().toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila' }) + ' • auto-refresh every 3 min';
  } catch (err) {
    console.error('[ProjectCosting]', err);
    var msg = String(err && err.message || err);
    var hint = /v_project_costing|404|PGRST205|relation/i.test(msg)
      ? 'PROJECT_COSTING.sql has not been run in Supabase yet.' : msg;
    document.getElementById('pcBody').innerHTML =
      '<tr><td colspan="12" class="erp-empty text-danger">' + erpEsc(hint) + '</td></tr>';
    if (!silent && typeof erpShowToast === 'function') erpShowToast('Failed to load: ' + hint, 'danger');
  } finally { _pc.loading = false; }
}

// SOF Amount — pinagkukunan:
//   1) erp_sof_summary  ← Google Sheet "SOF SUMMARY 2026" (Sales Order No → Total Amount)   [BAGONG SOURCE]
//   2) erp_sof_cache    ← "SOF MONITORING 2026" (luma). Gagamitin lang kung hindi pa na-setup / walang laman pa ang erp_sof_summary.
function pcSofKey(v) { return String(v == null ? '' : v).trim(); }
function pcSofAmount(r) {
  var k = pcSofKey(r && r.sof_no);
  return k && _pc.sof.hasOwnProperty(k) ? _pc.sof[k] : null;
}
function pcMoney(v) { return v === null || v === undefined ? '\u2014' : erpPeso(v); }
function pcSrcName() { return _pc.src === 'summary' ? 'SOF Summary' : 'SOF Monitoring'; }
function pcCanImport() {
  var r = ''; try { r = localStorage.getItem('ivm_userRole') || ''; } catch (e) {}
  return r === 'warehouse' || r === 'management';
}

// Kunin ang amount ng mga SOF na kailangan lang (in chunks, may order=) — walang pagination na walang order
async function pcFetchAmounts(table, col, list) {
  var map = {}, found = {}, CH = 80;
  for (var i = 0; i < list.length; i += CH) {
    var part = list.slice(i, i + CH).map(function (k) { return '"' + k.replace(/"/g, '') + '"'; }).join(',');
    var rows = await erpFetchAll(table, 'select=sof_no,' + col + '&sof_no=in.(' + encodeURIComponent(part) + ')&order=sof_no.asc');
    (rows || []).forEach(function (r) {
      var k = pcSofKey(r.sof_no);
      if (!k) return;
      found[k] = 1;
      var v = r[col];
      if (v === null || v === undefined || v === '') return;
      var n = Number(v);
      if (isNaN(n)) return;
      if (!map.hasOwnProperty(k) || n > map[k]) map[k] = n;   // kung may duplicate na SOF, kunin ang pinakamalaki
    });
  }
  return { map: map, found: found };
}

async function pcLoadSofAmounts() {
  try {
    var wanted = {}, list = [];
    _pc.rows.forEach(function (r) { var k = pcSofKey(r.sof_no); if (k && !wanted[k]) { wanted[k] = 1; list.push(k); } });

    // Alin ang source? Subukan muna ang SOF Summary (table + may laman).
    var src = 'summary', note = '', syncedAt = null;
    try {
      var probe = await erpFetch('erp_sof_summary', 'select=sof_no,synced_at&order=synced_at.desc&limit=1');
      if (probe && probe.length) syncedAt = probe[0].synced_at;
      else { src = 'cache'; note = 'empty'; }
    } catch (e) { src = 'cache'; note = 'missing'; }

    var res = await pcFetchAmounts(src === 'summary' ? 'erp_sof_summary' : 'erp_sof_cache', src === 'summary' ? 'total_amount' : 'sof_amount', list);
    _pc.sof = res.map;
    _pc.sofMissing = false;
    _pc.src = src; _pc.srcNote = note; _pc.syncedAt = syncedAt;
    var withAmt = Object.keys(res.map).filter(function (k) { return res.map[k] > 0; }).length;
    _pc.sofStats = { requested: list.length, inCache: Object.keys(res.found).length, withAmount: withAmt };
    console.info('[ProjectCosting] SOF Amount source: ' + (src === 'summary' ? 'erp_sof_summary' : 'erp_sof_cache (' + note + ')') + ' \u2014 ' + withAmt + ' of ' + list.length + ' SOFs have an amount');
  } catch (err) {
    console.warn('[ProjectCosting] SOF amount not available:', err);
    _pc.sof = {};
    _pc.sofMissing = true;
    _pc.sofStats = null;
  }
}

// ═══════════════════════════════════════════════════════════
// IMPORT — SOF SUMMARY 2026 (CSV / Excel) → erp_sof_summary
// Binabasa ang columns ayon sa pangalan ng header (hindi sa posisyon): "Sales Order No" at "Total Amount"
// ═══════════════════════════════════════════════════════════
function pcNormHead(v) { return String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]/g, ''); }
function pcHeadIdx(heads, prefix) {
  for (var i = 0; i < heads.length; i++) if (heads[i].indexOf(prefix) === 0) return i;
  return -1;
}
function pcCleanSofNo(v) {
  if (typeof v === 'number') return (isFinite(v) && v > 0 && Math.floor(v) === v) ? String(v) : '';
  var s = String(v == null ? '' : v).trim().replace(/\.0+$/, '');
  return /\d/.test(s) ? s : '';
}
function pcToAmount(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  var s = String(v == null ? '' : v).trim();
  if (!s) return null;
  var neg = /^\(.*\)$/.test(s) || /^-/.test(s);
  s = s.replace(/[^0-9.]/g, '');
  if (!s || s === '.') return null;
  var n = parseFloat(s);
  return isNaN(n) ? null : (neg ? -n : n);
}
function pcTxt(v) { return String(v == null ? '' : v).trim(); }

// aoa = array of rows (galing sa sheet). Hinahanap ang header row sa unang 15 rows (may totals sa row 1 ng sheet).
function pcParseSummary(aoa) {
  var hdr = -1, c = {};
  for (var r = 0; r < Math.min(aoa.length, 15); r++) {
    var heads = (aoa[r] || []).map(pcNormHead);
    var so = pcHeadIdx(heads, 'salesorder'), am = pcHeadIdx(heads, 'totalamount');
    if (so !== -1 && am !== -1) {
      hdr = r;
      c = { so: so, am: am, po: pcHeadIdx(heads, 'pono'), jo: pcHeadIdx(heads, 'jono'), client: pcHeadIdx(heads, 'clientname'), project: pcHeadIdx(heads, 'projectname') };
      break;
    }
  }
  if (hdr === -1) return { error: 'Hindi nahanap ang header na "Sales Order No" at "Total Amount". Siguraduhing ang SOF SUMMARY 2026 tab ang gamit mo.' };

  var map = {}, order = [], st = { read: 0, withAmount: 0, blank: 0, zero: 0, duplicates: 0, skipped: 0, total: 0 };
  for (var i = hdr + 1; i < aoa.length; i++) {
    var row = aoa[i] || [];
    var rawSo = row[c.so];
    if (rawSo === '' || rawSo === null || rawSo === undefined) continue;          // walang SOF = hindi data row
    var sof = pcCleanSofNo(rawSo);
    if (!sof) { st.skipped++; continue; }
    var amt = pcToAmount(row[c.am]);
    var rec = { sof_no: sof, po_no: c.po === -1 ? '' : pcTxt(row[c.po]), jo_no: c.jo === -1 ? '' : pcTxt(row[c.jo]),
                client_name: c.client === -1 ? '' : pcTxt(row[c.client]), project_name: c.project === -1 ? '' : pcTxt(row[c.project]), total_amount: amt };
    st.read++;
    if (map.hasOwnProperty(sof)) {
      st.duplicates++;
      var old = map[sof];
      if ((rec.total_amount === null ? -Infinity : rec.total_amount) > (old.total_amount === null ? -Infinity : old.total_amount)) map[sof] = rec;   // pinakamalaki ang panalo
    } else { map[sof] = rec; order.push(sof); }
  }
  var rows = order.map(function (k) { return map[k]; });
  rows.forEach(function (x) {
    if (x.total_amount === null) st.blank++;
    else if (x.total_amount === 0) st.zero++;
    else { st.withAmount++; st.total += x.total_amount; }
  });
  st.total = Math.round(st.total * 100) / 100;
  return { rows: rows, stats: st };
}

var _pcImp = { rows: null, stats: null };
function pcOpenImport() {
  _pcImp = { rows: null, stats: null };
  document.getElementById('pcImpFile').value = '';
  document.getElementById('pcImpPreview').innerHTML = '';
  document.getElementById('pcImpGo').disabled = true;
  bootstrap.Modal.getOrCreateInstance(document.getElementById('pcImportModal')).show();
}

function pcImportFile(input) {
  var f = input.files && input.files[0];
  var box = document.getElementById('pcImpPreview'), go = document.getElementById('pcImpGo');
  go.disabled = true; _pcImp = { rows: null, stats: null };
  if (!f) { box.innerHTML = ''; return; }
  if (typeof XLSX === 'undefined') { box.innerHTML = '<div class="text-danger small">The Excel library did not load. Check your internet and refresh the page.</div>'; return; }
  box.innerHTML = '<div class="text-muted small">Reading ' + erpEsc(f.name) + '\u2026</div>';
  var rd = new FileReader();
  rd.onerror = function () { box.innerHTML = '<div class="text-danger small">Could not read the file.</div>'; };
  rd.onload = function (ev) {
    try {
      var wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
      var names = wb.SheetNames || [], pick = null, i;
      for (i = 0; i < names.length; i++) if (/sof\s*summary/i.test(names[i])) { pick = names[i]; break; }
      if (!pick && names.length === 1) pick = names[0];
      if (!pick) throw new Error('Walang tab na "SOF SUMMARY 2026" sa file. Mga tab na nakita: ' + names.slice(0, 8).join(', '));
      var aoa = XLSX.utils.sheet_to_json(wb.Sheets[pick], { header: 1, raw: true, defval: '' });
      var out = pcParseSummary(aoa);
      if (out.error) throw new Error(out.error);
      if (!out.rows.length) throw new Error('Walang SOF row na nabasa sa tab na "' + pick + '".');
      _pcImp = out;
      var st = out.stats;
      var sample = out.rows.slice(0, 3).map(function (x) { return erpEsc(x.sof_no) + ' \u2014 ' + erpEsc(x.client_name || '\u2014') + ' \u2014 ' + (x.total_amount === null ? 'no amount' : erpPeso(x.total_amount)); }).join('<br>');
      box.innerHTML =
        '<div class="border rounded p-2 small">' +
        '<div class="mb-1"><i class="bi bi-check-circle text-success me-1"></i>Tab: <b>' + erpEsc(pick) + '</b></div>' +
        '<div><b>' + erpNum(out.rows.length) + '</b> SOFs found \u2022 <b>' + erpNum(st.withAmount) + '</b> with an amount' +
          (st.blank + st.zero ? ' \u2022 <span class="text-warning-emphasis">' + erpNum(st.blank + st.zero) + ' blank or 0</span>' : '') + '</div>' +
        '<div>Total Amount: <b>' + erpPeso(st.total) + '</b> <span class="text-muted">(compare with the total at the top of the sheet)</span></div>' +
        (st.duplicates ? '<div class="text-warning-emphasis">' + erpNum(st.duplicates) + ' duplicate SOF row(s) \u2014 the larger amount is used.</div>' : '') +
        (st.skipped ? '<div class="text-muted">' + erpNum(st.skipped) + ' row(s) skipped (no valid SOF number).</div>' : '') +
        '<div class="text-muted mt-1" style="font-size:.74rem">' + sample + '</div></div>';
      go.disabled = false;
    } catch (err) {
      box.innerHTML = '<div class="text-danger small"><i class="bi bi-x-circle me-1"></i>' + erpEsc(err.message || err) + '</div>';
    }
  };
  rd.readAsArrayBuffer(f);
}

async function pcDoImport() {
  if (!_pcImp.rows || !_pcImp.rows.length) return;
  var go = document.getElementById('pcImpGo'), orig = go.innerHTML;
  go.disabled = true; go.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Importing\u2026';
  try {
    var now = new Date().toISOString(), rows = _pcImp.rows.map(function (x) { var o = {}; for (var k in x) o[k] = x[k]; o.synced_at = now; return o; });
    for (var i = 0; i < rows.length; i += 400) {
      var res = await fetch(erpUrl('erp_sof_summary') + '?on_conflict=sof_no', {
        method: 'POST', headers: erpHeaders({ 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(rows.slice(i, i + 400))
      });
      if (!res.ok) {
        var t = await res.text();
        throw new Error(res.status === 404 || /PGRST205|relation|schema cache/i.test(t)
          ? 'Ang table na erp_sof_summary ay wala pa sa Supabase. I-run muna ang sof-summary-table.sql.'
          : 'Import failed (' + res.status + '): ' + t.slice(0, 200));
      }
    }
    bootstrap.Modal.getInstance(document.getElementById('pcImportModal')).hide();
    erpShowToast('\u2705 SOF Summary imported \u2014 ' + rows.length + ' SOFs', 'success');
    await pcLoad();
  } catch (err) {
    erpShowToast(String(err.message || err), 'danger');
  } finally { go.innerHTML = orig; go.disabled = !_pcImp.rows; }
}

// ═══════════════════════════════════════════════════════════
// DISCREPANCY ENGINE — kinakalkula ang flags ng bawat project
// Ang SOF Amount ay hati ng lahat ng JO sa iisang SOF, kaya ang % ay base sa TOTAL ng SOF.
// ═══════════════════════════════════════════════════════════
function pcAnalyze() {
  var rows = _pc.rows, bySof = {};
  rows.forEach(function (r) {
    var k = pcSofKey(r.sof_no);
    if (!k) return;
    var g = bySof[k] || (bySof[k] = { cost: 0, n: 0, jos: [] });
    g.cost += pcNum(r.net_cost); g.n++; g.jos.push(r.jo_no || '—');
  });
  _pc.sofAgg = bySof;
  var withIssued = rows.filter(function (r) { return pcNum(r.issued_cost) > 0; });
  var noAmt = withIssued.filter(function (r) { var k = pcSofKey(r.sof_no); return k && !(pcSofAmount(r) > 0); }).length;
  _pc.amtSystemic = !_pc.sofMissing && withIssued.length > 0 && noAmt / withIssued.length > 0.25;
  _pc.noAmtCount = noAmt;

  rows.forEach(function (r) {
    var k = pcSofKey(r.sof_no), amt = pcSofAmount(r), g = k ? bySof[k] : null;
    var issued = pcNum(r.issued_cost), returned = pcNum(r.returned_cost), net = pcNum(r.net_cost), items = pcNum(r.item_count);
    var it = _pc.itemFlags[r.project_key] || null;
    var a = { flags: [], sofKey: k, amt: amt, shared: !!(g && g.n > 1), sharedJos: g ? g.jos : [], noCost: it ? it.noCost : 0, negQty: it ? it.negQty : 0 };
    a.sofUsed = g ? g.cost : net;
    a.pct = (amt !== null && amt > 0) ? a.sofUsed / amt * 100 : null;
    a.variance = (amt !== null && amt > 0) ? amt - a.sofUsed : null;     // negatibo = lampas sa SOF Amount
    a.returnPct = issued > 0 ? returned / issued * 100 : 0;

    var add = function (f) { a.flags.push(f); };
    if (!_pc.sofMissing && a.pct !== null) { if (a.pct > 100) add('OVER'); else if (a.pct >= PC_NEAR_PCT) add('NEAR'); }
    if (net < -0.005) add('NEG_NET');
    if (!k && issued > 0) add('NO_SOF');
    if (k && !_pc.sofMissing && !(amt > 0) && issued > 0) add('NO_AMT');
    if (items > 0 && issued <= 0) add('ZERO_COST');
    if (a.noCost > 0) add('NO_UC');
    if (a.negQty > 0) add('RET_ITEM');
    if (issued > 0 && a.returnPct >= PC_HIGH_RETURN_PCT && net >= 0) add('HIGH_RET');
    if (k && !r.jo_no) add('NO_JO');
    if (!r.client_name) add('NO_CLIENT');
    if (!r.project_name) add('NO_NAME');
    if (a.shared) add('SHARED');
    a.flags.sort(function (x, y) { return PC_ORDER.indexOf(x) - PC_ORDER.indexOf(y); });
    a.score = a.flags.reduce(function (sc, f) { var v = pcSev(f); return sc + (v === 'danger' ? 100 : v === 'warn' ? 10 : v === 'info' ? 1 : 0); }, 0);
    r._a = a;
  });
}

function pcInGroup(r, id) {
  var f = (r._a && r._a.flags) || [];
  if (id === 'all') return true;
  if (id === 'attention') return f.some(function (x) { return pcSev(x) === 'danger' || pcSev(x) === 'warn'; });
  if (id === 'clean') return !f.some(function (x) { return pcSev(x) !== 'note'; });
  var g = PC_GROUPS.filter(function (x) { return x.id === id; })[0];
  return !!g && f.some(function (x) { return g.flags.indexOf(x) !== -1; });
}
function pcGroupLabel(g) { return g.id === 'near' ? 'Near limit (\u2265' + PC_NEAR_PCT + '%)' : g.label; }

// Maikling paliwanag ng bawat flag (plain text — gamit sa modal at sa Excel)
function pcFlagText(r, flag, stats) {
  var a = r._a || {}, k = a.sofKey, st = stats || {};
  var noCost = st.noCost !== undefined ? st.noCost : a.noCost, negQty = st.negQty !== undefined ? st.negQty : a.negQty;
  var codes = function (arr) { return arr && arr.length ? ' (' + arr.slice(0, 5).join(', ') + (arr.length > 5 ? ' +' + (arr.length - 5) + ' more' : '') + ')' : ''; };
  switch (flag) {
    case 'OVER': return 'SOF ' + k + ' has used ' + erpPeso(a.sofUsed) + ' of ' + erpPeso(a.amt) + ' (' + a.pct.toFixed(1) + '%) \u2014 ' + erpPeso(Math.abs(a.variance)) + ' over the SOF Amount.' + (a.shared ? ' Shared by ' + a.sharedJos.length + ' JOs: ' + a.sharedJos.join(', ') + '.' : '');
    case 'NEAR': return 'SOF ' + k + ' is at ' + a.pct.toFixed(1) + '% of its SOF Amount \u2014 only ' + erpPeso(a.variance) + ' left.';
    case 'NO_SOF': return 'Materials worth ' + erpPeso(r.issued_cost) + ' were issued but there is no SOF No., so there is no budget to compare with. Check the SOF No. on the MRIF.';
    case 'NO_AMT': return 'SOF ' + k + ' has no SOF Amount on the ' + pcSrcName() + ' sheet. Fill in the Total Amount so the budget check can run.';
    case 'ZERO_COST': return 'Items were issued but the project cost is \u20B10 \u2014 the items have no unit cost in the Inventory Master.';
    case 'NO_UC': return pcNum(noCost) + ' issued item(s) have no unit cost, so the project cost is understated' + codes(st.noCostCodes) + '. Set the unit cost in Stock Monitor or on the MRR.';
    case 'NEG_NET': return 'Returned (MRS) ' + erpPeso(r.returned_cost) + ' is more than issued (MRIF) ' + erpPeso(r.issued_cost) + ', so the net cost is negative. The MRS may be posted to the wrong JO/SOF.';
    case 'RET_ITEM': return pcNum(negQty) + ' item(s) have more returned than issued (net qty below 0)' + codes(st.negCodes) + '. The MRS may belong to another project, or the MRIF is missing.';
    case 'HIGH_RET': return 'Returned ' + a.returnPct.toFixed(0) + '% of what was issued \u2014 large returns can mean the project was over-issued.';
    case 'NO_JO': return 'This SOF has issued materials but no JO No. on the MRIF.';
    case 'NO_CLIENT': return 'No client name is recorded for this project.';
    case 'NO_NAME': return 'No project name is recorded for this project.';
    case 'SHARED': return 'SOF ' + k + ' is shared by ' + a.sharedJos.length + ' JOs (' + a.sharedJos.join(', ') + '). The SOF Amount is shared, so % uses the total of all JOs.';
  }
  return '';
}

// Item-level checks para sa lahat ng project (isang query; hindi hinaharang ang page)
async function pcLoadItemFlags() {
  if (_pc.itemsLoading) return;
  _pc.itemsLoading = true;
  pcRenderMonitor();
  try {
    var rows = await erpFetchAll('v_project_cost_items', 'select=project_key,issued_qty,net_qty,avg_unit_cost') || [];
    var m = {};
    rows.forEach(function (i) {
      var o = m[i.project_key] || (m[i.project_key] = { noCost: 0, negQty: 0 });
      if (pcNum(i.issued_qty) > 0 && !(pcNum(i.avg_unit_cost) > 0)) o.noCost++;
      if (pcNum(i.net_qty) < 0) o.negQty++;
    });
    _pc.itemFlags = m; _pc.itemsReady = true; _pc.itemsAt = Date.now();
  } catch (err) {
    console.warn('[ProjectCosting] item-level checks not available:', err);
    _pc.itemsReady = false;
  } finally {
    _pc.itemsLoading = false;
    pcRender();
  }
}

function pcSetFilter(id) { _pc.filter = id || 'all'; pcRender(); }

function pcFilterDesc() {
  var g = PC_GROUPS.filter(function (x) { return x.id === _pc.filter; })[0];
  var q = (document.getElementById('pcSearch').value || '').trim();
  var parts = [g ? pcGroupLabel(g) : 'All'];
  if (q) parts.push('Search: ' + q);
  return parts.join(' \u2022 ');
}

function pcFiltered() {
  var q = (document.getElementById('pcSearch').value || '').trim().toLowerCase();
  var rows = _pc.rows.filter(function (r) {
    if (!pcInGroup(r, _pc.filter)) return false;
    if (!q) return true;
    return [r.jo_no, r.sof_no, r.project_name, r.client_name].join(' ').toLowerCase().indexOf(q) !== -1;
  });
  var sort = document.getElementById('pcSort').value;
  rows.sort(function (a, b) {
    if (sort === 'cost') return pcNum(b.net_cost) - pcNum(a.net_cost);
    if (sort === 'sof') return pcNum(pcSofAmount(b)) - pcNum(pcSofAmount(a));
    if (sort === 'pct') return (b._a.pct === null ? -1 : b._a.pct) - (a._a.pct === null ? -1 : a._a.pct);
    if (sort === 'over') return (a._a.variance === null ? 1e15 : a._a.variance) - (b._a.variance === null ? 1e15 : b._a.variance);
    if (sort === 'flags') return b._a.score - a._a.score || pcNum(b.net_cost) - pcNum(a.net_cost);
    if (sort === 'jo') return String(a.jo_no || a.sof_no || '').localeCompare(String(b.jo_no || b.sof_no || ''), undefined, { numeric: true });
    return new Date(b.last_activity || 0) - new Date(a.last_activity || 0);
  });
  return rows;
}

// Monitor: isang linya ng buod + "Show" dropdown (may bilang). Walang chips para hindi magulo.
function pcRenderMonitor() {
  var sel = document.getElementById('pcShow'), strip = document.getElementById('pcMonStrip'), banner = document.getElementById('pcAmtBanner');
  if (!sel || !strip) return;
  var all = _pc.rows, n = all.length, counts = {};
  PC_GROUPS.forEach(function (g) { counts[g.id] = all.filter(function (r) { return pcInGroup(r, g.id); }).length; });

  // dropdown: All + Needs attention + ang mga grupong may laman lang
  sel.innerHTML = PC_GROUPS.filter(function (g) {
    return g.id !== 'clean' && (g.id === 'all' || g.id === 'attention' || counts[g.id] > 0 || _pc.filter === g.id);
  }).map(function (g) {
    return '<option value="' + g.id + '">' + (g.id === 'all' ? 'All projects' : pcGroupLabel(g)) + ' (' + counts[g.id] + ')</option>';
  }).join('');
  sel.value = _pc.filter;
  if (sel.value !== _pc.filter) { _pc.filter = 'all'; sel.value = 'all'; }

  var overSofs = 0, overAmt = 0, seen = {}, noUcItems = 0;
  all.forEach(function (r) {
    var a = r._a; if (!a) return;
    noUcItems += a.noCost || 0;
    if (a.sofKey && !seen[a.sofKey] && a.variance !== null && a.variance < 0 && !_pc.sofMissing) { seen[a.sofKey] = 1; overSofs++; overAmt += -a.variance; }
  });
  var bits = [];
  if (overSofs) bits.push('<b class="text-danger">' + overSofs + ' SOF' + (overSofs === 1 ? '' : 's') + ' over the SOF Amount (' + erpPeso(overAmt) + ')</b>');
  if (counts.near) bits.push(counts.near + ' near the limit');
  if (counts.returns && (_pc.rows.some(function (r) { return r._a.flags.indexOf('NEG_NET') !== -1 || r._a.flags.indexOf('RET_ITEM') !== -1; }))) bits.push('return issues');
  if (noUcItems) bits.push(erpNum(noUcItems) + ' issued item' + (noUcItems === 1 ? '' : 's') + ' without unit cost');
  if (_pc.itemsLoading) bits.push('<span class="text-muted">checking items\u2026</span>');
  if (!n) { strip.style.display = 'none'; }
  else {
    strip.style.display = '';
    strip.innerHTML = bits.length
      ? '<i class="bi bi-exclamation-circle text-danger me-1"></i>' + bits.join(' <span class="text-muted">\u2022</span> ')
      : '<i class="bi bi-check-circle text-success me-1"></i><span class="text-success">No budget, cost or return discrepancies found</span>' + (_pc.amtSystemic ? ' <span class="text-muted">(SOF Amount incomplete \u2014 see below)</span>' : '');
  }

  // Babala tungkol sa source ng SOF Amount (hindi na kailangang i-flag ang bawat project)
  if (banner) {
    var st = _pc.sofStats, btn = pcCanImport() ? ' <button type="button" class="btn btn-sm btn-outline-dark py-0 ms-1" onclick="pcOpenImport()"><i class="bi bi-upload me-1"></i>Import SOF Summary</button>' : '';
    if (_pc.src !== 'summary' && st) {
      banner.style.display = '';
      banner.innerHTML = '<i class="bi bi-exclamation-triangle-fill me-1"></i><b>The SOF Summary source is not ready yet</b> \u2014 ' +
        (_pc.srcNote === 'missing' ? 'the <code>erp_sof_summary</code> table does not exist in Supabase (run <code>sof-summary-table.sql</code>)' : 'the table has no data yet') +
        '. Showing the old SOF Monitoring amounts for now (' + erpNum(st.withAmount) + ' of ' + erpNum(st.requested) + ' SOFs have an amount).' + btn;
    } else if (_pc.amtSystemic && st) {
      var missing = st.requested - st.withAmount, notIn = st.requested - st.inCache, blank = st.inCache - st.withAmount;
      banner.style.display = '';
      banner.innerHTML = '<i class="bi bi-exclamation-triangle-fill me-1"></i><b>SOF Amount is missing for ' + erpNum(missing) + ' of ' + erpNum(st.requested) + ' SOFs</b>, so the budget % cannot be checked for them. ' +
        (notIn > 0 ? '<b>' + erpNum(notIn) + '</b> are not on the SOF Summary sheet' : '') + (notIn > 0 && blank > 0 ? ' and ' : '') +
        (blank > 0 ? '<b>' + erpNum(blank) + '</b> are on the sheet but the Total Amount is blank or 0' : '') +
        '. Check the SOF SUMMARY 2026 tab, then sync or import it again.' + btn;
    } else banner.style.display = 'none';
  }
}

function pcFlagBadges(r) {
  var f = r._a.flags.filter(function (x) { return pcSev(x) !== 'note'; });
  if (!f.length) return '<span class="text-success small"><i class="bi bi-check-circle"></i></span>';
  var top = f[0], sev = pcSev(top);
  var html = '<span class="badge ' + (sev === 'danger' ? 'bg-danger' : sev === 'warn' ? 'bg-warning text-dark' : 'bg-light text-secondary border') + '" style="font-weight:600;" title="' + erpEsc(pcFlagText(r, top)) + '">' + erpEsc(PC_FLAGS[top].short) + '</span>';
  if (f.length > 1) html += ' <span class="text-muted small" title="' + erpEsc(f.slice(1).map(function (x) { return PC_FLAGS[x].label; }).join(', ')) + '">+' + (f.length - 1) + '</span>';
  return html;
}

function pcPctCell(r) {
  var a = r._a;
  if (a.pct === null) return '<span class="text-muted">\u2014</span>';
  var cls = a.pct > 100 ? 'danger' : (a.pct >= PC_NEAR_PCT ? 'warning' : 'success');
  var tip = (a.variance < 0 ? 'Over by ' + erpPeso(-a.variance) : 'Left: ' + erpPeso(a.variance)) + (a.shared ? ' \u2022 SOF total of ' + a.sharedJos.length + ' JOs (' + a.sharedJos.join(', ') + ')' : '');
  return '<div style="min-width:78px" title="' + erpEsc(tip) + '">' +
    '<div class="fw-semibold ' + (cls === 'danger' ? 'text-danger' : '') + '">' + a.pct.toFixed(0) + '%' + (a.shared ? ' <i class="bi bi-diagram-2 text-muted" style="font-size:.7rem"></i>' : '') + '</div>' +
    '<div class="progress" style="height:4px"><div class="progress-bar bg-' + cls + '" style="width:' + Math.min(100, Math.max(0, a.pct)).toFixed(1) + '%"></div></div></div>';
}

function pcRender() {
  pcAnalyze();
  pcRenderMonitor();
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
  if (sofEl) sofEl.textContent = _pc.sofMissing ? '\u2014' : erpPeso(sofTotal);
  if (sofSub) sofSub.textContent = _pc.sofMissing
    ? 'No SOF Amount in the database yet'
    : withSof + ' of ' + Object.keys(_pc.sofAgg || {}).length + ' SOFs have an amount' +
      (sofTotal > 0 ? ' \u2022 Cost ' + (costVsSof / sofTotal * 100).toFixed(1) + '% of those' : '');
  var srcEl = document.getElementById('pcKpiSofSrc');
  if (srcEl) {
    var when = '', stale = false;
    if (_pc.src === 'summary' && _pc.syncedAt) {
      var d = new Date(_pc.syncedAt);
      when = ' \u2022 synced ' + d.toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      stale = (Date.now() - d.getTime()) > 3 * 24 * 3600 * 1000;
    }
    srcEl.textContent = _pc.sofMissing ? '' : (_pc.src === 'summary' ? 'Source: SOF Summary sheet' + when + (stale ? ' (over 3 days old)' : '')
      : 'Source: SOF Monitoring (old) \u2014 SOF Summary not ready');
    srcEl.style.color = (stale || _pc.src !== 'summary') ? '#b45309' : '';
  }
  var impBtn = document.getElementById('pcImportBtn');
  if (impBtn) impBtn.style.display = pcCanImport() ? '' : 'none';
  document.getElementById('pcKpiNet').textContent = erpPeso(sum('net_cost'));
  document.getElementById('pcKpiIssued').textContent = erpPeso(sum('issued_cost'));
  document.getElementById('pcKpiReturned').textContent = erpPeso(sum('returned_cost'));
  document.getElementById('pcCount').textContent = rows.length + ' project' + (rows.length === 1 ? '' : 's');

  var body = document.getElementById('pcBody');
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="12" class="erp-empty">' +
      (all.length ? 'No projects match the current filter.' : 'No MRIF with a JO# or SOF# yet.') + '</td></tr>';
    return;
  }
  body.innerHTML = rows.map(function (r) {
    var a = r._a, hasDanger = a.flags.some(function (x) { return pcSev(x) === 'danger'; });
    var hasWarn = a.flags.some(function (x) { return pcSev(x) === 'warn'; });
    var bar = hasDanger ? '#dc2626' : (hasWarn ? '#f59e0b' : 'transparent');
    return '<tr style="cursor:pointer" onclick="pcOpen(\'' + encodeURIComponent(r.project_key) + '\')">' +
      '<td style="border-left:4px solid ' + bar + '"><strong>' + erpEsc(r.jo_no || '\u2014') + '</strong></td>' +
      '<td>' + erpEsc(r.sof_no || '\u2014') + '</td>' +
      '<td>' + erpEsc(r.project_name || '\u2014') + '</td>' +
      '<td class="text-end">' + pcMoney(pcSofAmount(r)) + '</td>' +
      '<td>' + erpEsc(r.client_name || '\u2014') + '</td>' +
      '<td class="text-center">' + erpNum(r.item_count) + '</td>' +
      '<td class="text-end">' + erpPeso(r.issued_cost) + '</td>' +
      '<td class="text-end">' + erpPeso(r.returned_cost) + '</td>' +
      '<td class="text-end"><strong>' + erpPeso(r.net_cost) + '</strong></td>' +
      '<td>' + pcPctCell(r) + '</td>' +
      '<td style="min-width:150px">' + pcFlagBadges(r) + '</td>' +
      '<td>' + pcDate(r.last_activity) + '</td></tr>';
  }).join('');
}

function pcClear() {
  document.getElementById('pcSearch').value = '';
  document.getElementById('pcSort').value = 'activity';
  _pc.filter = 'all';
  pcRender();
}

// ═══════════════════════════════════════════════════════════
// REPORT — Excel export at Print (sumusunod sa kasalukuyang filter / search)
// ═══════════════════════════════════════════════════════════
function pcStampManila() {
  return new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function pcSheet(header, rows, fmt, widths) {
  var ws = XLSX.utils.aoa_to_sheet([header].concat(rows));
  Object.keys(fmt || {}).forEach(function (col) {
    for (var r = 1; r <= rows.length; r++) { var cell = ws[XLSX.utils.encode_cell({ r: r, c: Number(col) })]; if (cell && typeof cell.v === 'number') cell.z = fmt[col]; }
  });
  ws['!cols'] = widths.map(function (w) { return { wch: w }; });
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(rows.length, 1), c: header.length - 1 } }) };
  return ws;
}

function pcExportExcel() {
  if (typeof XLSX === 'undefined') { erpShowToast('Excel library did not load. Check your internet and refresh the page.', 'warning'); return; }
  var rows = pcFiltered();
  if (!rows.length) { erpShowToast('Nothing to export for the current filter.', 'warning'); return; }
  var PHP = '#,##0.00', PCT = '0.0';
  var sevLabel = { danger: 'High', warn: 'Medium', info: 'Low', note: 'Note' };

  var projRows = rows.map(function (r) {
    var a = r._a;
    return [r.jo_no || '', r.sof_no || '', r.project_name || '', r.client_name || '',
      a.amt === null ? '' : a.amt, a.sofKey ? a.sofUsed : '', a.variance === null ? '' : a.variance, a.pct === null ? '' : Math.round(a.pct * 10) / 10,
      pcNum(r.item_count), pcNum(r.issued_cost), pcNum(r.returned_cost), pcNum(r.net_cost),
      a.flags.filter(function (f) { return pcSev(f) !== 'note'; }).map(function (f) { return PC_FLAGS[f].label; }).join('; '),
      r.last_activity ? String(r.last_activity).slice(0, 10) : ''];
  });
  var exRows = [];
  rows.forEach(function (r) {
    r._a.flags.forEach(function (f) {
      if (pcSev(f) === 'note') return;
      exRows.push([sevLabel[pcSev(f)], PC_FLAGS[f].label, r.jo_no || '', r.sof_no || '', r.project_name || '', r.client_name || '', pcNum(r.net_cost), pcFlagText(r, f)]);
    });
  });
  var sevOrder = { High: 0, Medium: 1, Low: 2 };
  exRows.sort(function (x, y) { return (sevOrder[x[0]] - sevOrder[y[0]]) || (y[6] - x[6]); });

  // Summary
  var seen = {}, sofAmt = 0, sofUsed = 0;
  rows.forEach(function (r) { var a = r._a; if (a.sofKey && a.amt > 0 && !seen[a.sofKey]) { seen[a.sofKey] = 1; sofAmt += a.amt; sofUsed += a.sofUsed; } });
  var sum = function (k) { return rows.reduce(function (t, r) { return t + pcNum(r[k]); }, 0); };
  var sumData = [
    ['GEMCOR ERP \u2014 Project Costing: Discrepancy Report'],
    ['Generated', pcStampManila() + ' (Asia/Manila)'],
    ['Filter', pcFilterDesc()],
    ['Projects in report', rows.length],
    [],
    ['TOTALS', 'PHP'],
    ['Issued (MRIF)', sum('issued_cost')], ['Returned (MRS)', sum('returned_cost')], ['Project Cost (Issued \u2212 Returned)', sum('net_cost')],
    ['SOF Amount (SOFs with an amount, each counted once)', sofAmt], ['Used on those SOFs', sofUsed], ['Used % of SOF Amount', sofAmt > 0 ? Math.round(sofUsed / sofAmt * 1000) / 10 : ''],
    [],
    ['ISSUES FOUND', 'Severity', 'Projects']
  ];
  PC_ORDER.forEach(function (f) {
    if (pcSev(f) === 'note') return;
    var c = rows.filter(function (r) { return r._a.flags.indexOf(f) !== -1; }).length;
    if (c) sumData.push([PC_FLAGS[f].label, sevLabel[pcSev(f)], c]);
  });
  if (!_pc.itemsReady) sumData.push([], ['Note', 'Item-level checks (no unit cost / return without issue) were not available when this report was made.']);
  var wsSum = XLSX.utils.aoa_to_sheet(sumData);
  wsSum['!cols'] = [{ wch: 52 }, { wch: 34 }, { wch: 12 }];
  [6, 7, 8, 9, 10].forEach(function (r) { var c = wsSum[XLSX.utils.encode_cell({ r: r, c: 1 })]; if (c && typeof c.v === 'number') c.z = PHP; });

  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsSum, 'Summary');
  XLSX.utils.book_append_sheet(wb, pcSheet(['Severity', 'Issue', 'JO No.', 'SOF No.', 'Project', 'Client', 'Project Cost', 'What to check'], exRows, { 6: PHP }, [10, 28, 10, 10, 34, 30, 16, 110]), 'Exceptions');
  XLSX.utils.book_append_sheet(wb, pcSheet(['JO No.', 'SOF No.', 'Project', 'Client', 'SOF Amount', 'SOF Used (all JOs)', 'Variance (SOF \u2212 Used)', '% of SOF Used', 'Items', 'Issued (MRIF)', 'Returned (MRS)', 'Project Cost', 'Issues', 'Last Activity'],
    projRows, { 4: PHP, 5: PHP, 6: PHP, 7: PCT, 9: PHP, 10: PHP, 11: PHP }, [10, 10, 34, 30, 16, 18, 20, 12, 8, 16, 16, 16, 60, 13]), 'Projects');
  XLSX.writeFile(wb, 'Project-Costing_' + new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) + '.xlsx');
  erpShowToast('Report exported (' + rows.length + ' projects, ' + exRows.length + ' issues)', 'success');
}

function pcPrint() {
  var h = document.getElementById('pcPrintHead');
  if (h) h.innerHTML = '<div style="font-size:16pt;font-weight:700">GEMCOR ERP \u2014 Project Costing Report</div>' +
    '<div style="font-size:9pt">' + erpEsc(pcFilterDesc()) + ' \u2022 ' + document.getElementById('pcCount').textContent + ' \u2022 Printed ' + erpEsc(pcStampManila()) + '</div>' +
    '<div style="font-size:9pt;margin-bottom:6px">' + erpEsc((document.getElementById('pcMonStrip').textContent || '').trim()) + '</div>';
  window.print();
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
    html += '<div class="border rounded p-2 text-muted small">No SOF Amount recorded for SOF ' + erpEsc(sofKey) + ' on the ' + pcSrcName() + ' sheet.</div>';
  } else {
    // other JOs under the same SOF also spend from this SOF Amount
    var sameSof = _pc.rows.filter(function (r) { return pcSofKey(r.sof_no) === sofKey; });
    var sofCost = sameSof.reduce(function (sm, r) { return sm + pcNum(r.net_cost); }, 0);
    var others = sameSof.filter(function (r) { return r.project_key !== proj.project_key; });
    var otherCost = sofCost - net;
    var pct = sofCost / sofAmt * 100, left = sofAmt - sofCost;
    var barCls = pct > 100 ? 'bg-danger' : (pct >= 90 ? 'bg-warning' : 'bg-success');
    html += '<div class="d-flex flex-wrap gap-2 mb-2">' +
      pcStat('SOF Amount', erpPeso(sofAmt), 'Total Amount on the ' + pcSrcName() + ' sheet') +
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

// Mga natuklasan para sa isang project (nasa itaas ng detail window)
function pcFindingsHtml(proj, stats) {
  var a = proj._a;
  if (!a) return '';
  var fl = a.flags.filter(function (f) { return pcSev(f) !== 'note'; });
  var note = a.flags.indexOf('SHARED') !== -1 ? '<div class="small text-muted mt-1"><i class="bi bi-diagram-2 me-1"></i>' + erpEsc(pcFlagText(proj, 'SHARED')) + '</div>' : '';
  if (stats) {
    // may eksaktong item data na (galing sa detail window) — palitan ang item-level flags
    fl = fl.filter(function (f) { return f !== 'NO_UC' && f !== 'RET_ITEM'; });
    if (stats.noCost > 0) fl.push('NO_UC');
    if (stats.negQty > 0) fl.push('RET_ITEM');
    fl.sort(function (x, y) { return PC_ORDER.indexOf(x) - PC_ORDER.indexOf(y); });
  }
  var head = '<div class="small fw-semibold text-uppercase text-muted mb-1">Discrepancy check</div>';
  if (!fl.length) return head + '<div class="border border-success rounded p-2 mb-3 small text-success bg-success bg-opacity-10"><i class="bi bi-check-circle me-1"></i>No discrepancies found for this project.' +
    (_pc.itemsReady || stats ? '' : ' <span class="text-muted">(item-level checks not available)</span>') + '</div>' + note;
  var ico = { danger: 'bi-x-octagon-fill text-danger', warn: 'bi-exclamation-triangle-fill text-warning', info: 'bi-info-circle-fill text-secondary' };
  return head + '<div class="border rounded mb-3">' + fl.map(function (f, i) {
    var sev = pcSev(f);
    return '<div class="d-flex gap-2 p-2' + (i ? ' border-top' : '') + '"><i class="bi ' + ico[sev] + ' mt-1"></i>' +
      '<div><div class="fw-semibold small">' + erpEsc(PC_FLAGS[f].label) + '</div><div class="small text-muted">' + erpEsc(pcFlagText(proj, f, stats)) + '</div></div></div>';
  }).join('') + '</div>' + note;
}

// Item table sa detail window — naka-highlight ang may problema
function pcRenderModalItems() {
  var only = document.getElementById('pcItemsOnlyIssues') && document.getElementById('pcItemsOnlyIssues').checked;
  var list = _pc.modalItems.filter(function (i) { return !only || i._noCost || i._neg; });
  var projCost = _pc.modalProjCost;
  document.getElementById('pcItemsBody').innerHTML = list.length ? list.map(function (i) {
    var tag = (i._noCost ? ' <span class="badge bg-warning text-dark" title="Issued but no unit cost \u2014 cost is understated">No unit cost</span>' : '') +
              (i._neg ? ' <span class="badge bg-danger" title="More returned than issued">Return &gt; issue</span>' : '');
    return '<tr' + (i._neg ? ' style="background:#fef2f2"' : (i._noCost ? ' style="background:#fffbeb"' : '')) + '><td><strong>' + erpEsc(i.item_code) + '</strong>' + tag + '</td><td>' + erpEsc(i.description || '') +
      '</td><td>' + erpEsc(i.unit || '') + '</td>' +
      '<td class="text-end">' + pcQty(i.issued_qty) + '</td>' +
      '<td class="text-end">' + pcQty(i.returned_qty) + '</td>' +
      '<td class="text-end' + (i._neg ? ' text-danger fw-bold' : '') + '">' + pcQty(i.net_qty) + '</td>' +
      '<td class="text-end' + (i._noCost ? ' text-warning-emphasis fw-bold' : '') + '">' + erpPeso(i.avg_unit_cost) + '</td>' +
      '<td class="text-end"><strong>' + erpPeso(i.net_cost) + '</strong></td>' +
      '<td class="text-end text-muted">' + (projCost ? (pcNum(i.net_cost) / projCost * 100).toFixed(1) + '%' : '\u2014') + '</td></tr>';
  }).join('') : '<tr><td colspan="9" class="erp-empty">' + (only ? 'No items with issues.' : 'No items.') + '</td></tr>';
}

async function pcOpen(encKey) {
  var key = decodeURIComponent(encKey);
  var proj = _pc.rows.filter(function (r) { return r.project_key === key; })[0] || {};
  document.getElementById('pcModalTitle').textContent =
    (proj.jo_no ? 'JO ' + proj.jo_no : '') + (proj.jo_no && proj.sof_no ? ' • ' : '') + (proj.sof_no ? 'SOF ' + proj.sof_no : '');
  document.getElementById('pcModalSub').textContent =
    [proj.project_name, proj.client_name].filter(Boolean).join(' — ');
  document.getElementById('pcModalFindings').innerHTML = pcFindingsHtml(proj);
  document.getElementById('pcModalTotals').innerHTML = pcSummaryHtml(proj);
  var onlyBox = document.getElementById('pcItemsOnlyIssues'); if (onlyBox) onlyBox.checked = false;
  _pc.modalItems = []; _pc.modalProjCost = pcNum(proj.net_cost);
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
    var noCostCodes = [], negCodes = [];
    items.forEach(function (i) {
      i._noCost = pcNum(i.issued_qty) > 0 && !(pcNum(i.avg_unit_cost) > 0);
      i._neg = pcNum(i.net_qty) < 0;
      if (i._noCost) noCostCodes.push(i.item_code);
      if (i._neg) negCodes.push(i.item_code);
    });
    _pc.modalItems = items;
    pcRenderModalItems();
    // eksaktong item-level findings (kasama ang item codes na may problema)
    document.getElementById('pcModalFindings').innerHTML = pcFindingsHtml(proj, { noCost: noCostCodes.length, negQty: negCodes.length, noCostCodes: noCostCodes, negCodes: negCodes });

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
