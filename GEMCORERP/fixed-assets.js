// ============================================================
// GEMCOR ERP — Asset Management (v2.0, formerly "Fixed Assets")
// Every item tagged in this module has a CLASSIFICATION (Fixed Asset or Non-Capitalized Asset, column erp_items.asset_class)
// and a CATEGORY (Tools & Equipment, IT & Computer Equipment, ... — column erp_items.asset_type).
// Run asset-management.sql once to add the asset_class column (until then the page still works and shows everything as Fixed Asset).
// Items tagged with erp_items.asset_type are FIXED ASSETS: they are excluded from
// Inventory Value / stock reports and shown only here.
// Old data: Repairs and Maintenance with asset_treatment <> 'CAPITAL' is treated as Non-Capitalized until it is re-classified.
// Reads erp_items + erp_stock_ledger. Writes ONLY asset_type / asset_class / asset_treatment (never stock, cost, or transactions).
// ============================================================

// Who may tag items (edit this list to change). Roles come from localStorage 'ivm_userRole'.
var FA_EDIT_ROLES = ['warehouse', 'finance'];
// Who may set an R&M item to CAPITAL (accounting decision). Narrow to ['finance'] if you want accounting only.
var FA_CAPITAL_ROLES = ['warehouse', 'finance'];

// Classification (manager's request): every asset is one of these two.
var FA_CLASSES = [
  { k: 'FIXED',           t: 'Fixed Asset',           i: 'bi-building-gear', c: '#2563eb', s: 'Capitalized' },
  { k: 'NON_CAPITALIZED', t: 'Non-Capitalized Asset', i: 'bi-box-seam',      c: '#d97706', s: 'Not capitalized · tracked only' }
];
var FA_CLASS_BY = {}; FA_CLASSES.forEach(function (c) { FA_CLASS_BY[c.k] = c; });

// Categories from the 2026 Asset Management masterfile. `legacy` = old categories that already-tagged items may
// still carry: they keep showing, but are no longer offered when tagging (re-categorize them with the pencil button).
var FA_TYPES = [
  { k: 'MACHINERY_PRODUCTION',  t: 'Machinery & Production Equipment', i: 'bi-gear-wide-connected', c: '#7c3aed' },
  { k: 'TOOLS_EQUIPMENT',       t: 'Tools & Equipment',                i: 'bi-tools',               c: '#2563eb' },
  { k: 'IT_COMPUTER_EQUIPMENT', t: 'IT & Computer Equipment',          i: 'bi-pc-display',          c: '#0891b2' },
  { k: 'FURNITURE_FIXTURES',    t: 'Furniture & Fixtures',             i: 'bi-lamp',                c: '#059669' },
  { k: 'MATERIAL_HANDLING',     t: 'Material Handling Equipment',      i: 'bi-boxes',               c: '#ca8a04' },
  { k: 'VEHICLES_TRANSPORT',    t: 'Vehicles & Transportation',        i: 'bi-truck',               c: '#ea580c' },
  { k: 'ELECTRICAL_UTILITY',    t: 'Electrical & Utility Equipment',   i: 'bi-lightning-charge',    c: '#dc2626' },
  { k: 'SAFETY_SECURITY',       t: 'Safety & Security Equipment',      i: 'bi-shield-check',        c: '#475569' },
  { k: 'TOOLS',                 t: 'Tools (old category)',                     i: 'bi-tools',               c: '#2563eb', legacy: true },
  { k: 'MACHINERIES_EQUIPMENT', t: 'Machineries and Equipment (old category)', i: 'bi-gear-wide-connected', c: '#7c3aed', legacy: true },
  { k: 'OFFICE_EQUIPMENT',      t: 'Office Equipment (old category)',          i: 'bi-pc-display',          c: '#0891b2', legacy: true },
  { k: 'OFFICE_FURNITURE',      t: 'Office Furniture (old category)',          i: 'bi-lamp',                c: '#059669', legacy: true },
  { k: 'OFFICE_FIXTURES',       t: 'Office Fixtures (old category)',            i: 'bi-columns-gap',         c: '#d97706', legacy: true },
  { k: 'REPAIRS_MAINTENANCE',   t: 'Repairs and Maintenance (old category)',   i: 'bi-wrench-adjustable',   c: '#dc2626', legacy: true }
];
var FA_BY = {}; FA_TYPES.forEach(function (t) { FA_BY[t.k] = t; });
var FA_PICK = FA_TYPES.filter(function (t) { return !t.legacy; });

// Reference guide taken from the manager's Excel (ASSET_MANAGEMENT_MODULE.xlsx): which kinds of items are Fixed vs Non-Capitalized.
var FA_GUIDE = [
  { k: 'MACHINERY_PRODUCTION',  fx: ['Turret Machine', 'Cutting and Bending Machine'], nc: [] },
  { k: 'TOOLS_EQUIPMENT',       fx: [], nc: ['Portable drills', 'Grinders', 'Torque wrenches', 'Hydraulic crimping tools', 'Multimeters', 'Insulation testers'],
    note: 'Depends on GEMCOR\'s capitalization threshold (about ₱3,000 — still being confirmed with Finance). Tools with a large amount are Fixed Assets.' },
  { k: 'IT_COMPUTER_EQUIPMENT', fx: ['Desktop computers', 'Laptops', 'Servers', 'Printers', 'Barcode scanners', 'Touchscreen All-in-One PCs', 'Network equipment'], nc: [] },
  { k: 'FURNITURE_FIXTURES',    fx: ['Office tables', 'Office chairs', 'Filing cabinets', 'Storage cabinets', 'Shelving and racks', 'Window Blinds'], nc: [] },
  { k: 'MATERIAL_HANDLING',     fx: ['Forklifts', 'Industrial trolleys'], nc: ['Pallet trucks', 'Hand pallet jacks', 'Platform carts', 'Hydraulic lift tables'] },
  { k: 'VEHICLES_TRANSPORT',    fx: ['Company service vehicles', 'Delivery trucks', 'Forklift vehicles', 'Utility vehicles', 'Motorcycles'], nc: [] },
  { k: 'ELECTRICAL_UTILITY',    fx: ['Generators', 'Transformers', 'UPS systems', 'Air-conditioning units', 'Industrial ventilation systems'], nc: [] },
  { k: 'SAFETY_SECURITY',       fx: ['CCTV systems', 'Fire extinguishers', 'Fire alarm systems', 'Access control systems', 'Emergency equipment'], nc: [] }
];

var FA = { items: [], recv: {}, holders: {}, view: [], type: '', cls: '', noClass: false, page: 1, pageSize: 100, timer: null, findTimer: null, loadId: 0, role: '' };

function faEsc(s) { return (window.erpEsc ? erpEsc(s) : String(s == null ? '' : s)); }
function faPeso(n) { return '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function faNum(n) { return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function faUser() { return localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || 'WAREHOUSE'; }
function faCan(list) { return list.indexOf(FA.role) !== -1; }
function faToast(msg) {
  var el = document.getElementById('erpToast'); if (!el) return alert(msg);
  document.getElementById('erpToastBody').textContent = msg;
  try { bootstrap.Toast.getOrCreateInstance(el, { delay: 3500 }).show(); } catch (e) { alert(msg); }
}
function faIsActive(it) { return it.is_active !== false; }
// Classification of an item. If none is saved yet (older tags / asset_class column not created yet):
// old Repairs and Maintenance that was not CAPITAL was an expense -> Non-Capitalized; everything else was a Fixed Asset.
function faClassOf(it) {
  if (it.asset_class === 'FIXED' || it.asset_class === 'NON_CAPITALIZED') return it.asset_class;
  return (it.asset_type === 'REPAIRS_MAINTENANCE' && it.asset_treatment !== 'CAPITAL') ? 'NON_CAPITALIZED' : 'FIXED';
}
// Only Fixed Assets count in "Total Fixed Assets".
function faIsCounted(it) { return faClassOf(it) === 'FIXED'; }

document.addEventListener('DOMContentLoaded', function () {
  FA.role = (localStorage.getItem('ivm_userRole') || '').toLowerCase();
  var opt = function (list, blank) { return '<option value="">' + blank + '</option>' + list.map(function (x) { return '<option value="' + x.k + '">' + faEsc(x.t) + '</option>'; }).join(''); };
  document.getElementById('faTypeSel').innerHTML = opt(FA_TYPES, 'All Categories');
  document.getElementById('faClassSel').innerHTML = opt(FA_CLASSES, 'All Classifications');
  document.getElementById('faTagType').innerHTML = opt(FA_PICK, '— Select category —');
  document.getElementById('faTagClass').innerHTML = opt(FA_CLASSES, '— Select classification —');
  faRenderGuide();
  if (!faCan(FA_EDIT_ROLES)) { document.querySelectorAll('.fa-edit-col').forEach(function (e) { e.style.display = 'none'; }); }
  else document.getElementById('faTagBtn').style.display = '';
  faHealth();
  faLoad();
});

async function faHealth() {
  var badge = document.getElementById('erpHealthBadge'); if (!badge) return;
  var text = document.getElementById('erpHealthText'), dot = badge.querySelector('.dot');
  try { var r = await erpHealthCheck(); if (r.success) { dot.className = 'dot dot-ok'; text.textContent = 'Connected (' + r.latency + 'ms)'; } else { dot.className = 'dot dot-error'; text.textContent = 'Offline'; } }
  catch (e) { dot.className = 'dot dot-error'; text.textContent = 'Error'; }
}

// ═══════════════════════════════════════════════════════════
// LOAD
// ═══════════════════════════════════════════════════════════
async function faLoad() {
  var myId = ++FA.loadId;
  var body = document.getElementById('faBody');
  body.innerHTML = '<tr><td colspan="12" class="erp-empty"><div class="erp-spinner"></div><div class="mt-2">Loading…</div></td></tr>';
  try {
    var cols = 'item_code,description,category,location,base_unit,unit_cost,on_hand,asset_type,asset_treatment,is_active';
    var itemsQ = function (withClass) { return 'select=' + cols + (withClass ? ',asset_class' : '') + '&asset_type=not.is.null&is_deleted=eq.false&order=item_code.asc'; };
    var items;
    try { items = await erpFetchAll('erp_items', itemsQ(true)); FA.noClass = false; }
    catch (e1) {
      // asset_class column not created yet -> keep working (everything counts as before) and tell the user to run the SQL
      if (/asset_class/i.test(String(e1 && e1.message || e1))) { FA.noClass = true; items = await erpFetchAll('erp_items', itemsQ(false)); }
      else throw e1;
    }
    if (myId !== FA.loadId) return;
    FA.items = items || [];

    // MRR receipts (live ledger) for the tagged items only — chunked to keep URLs short.
    FA.recv = {};
    var codes = FA.items.map(function (i) { return i.item_code; });
    for (var s = 0; s < codes.length; s += 60) {
      var chunk = codes.slice(s, s + 60).map(function (c) { return '"' + String(c).replace(/"/g, '') + '"'; }).join(',');
      try {
        var rows = await erpFetchAll('erp_stock_ledger',
          'select=item_code,qty_in,transaction_type,reference_doc,transaction_date&qty_in=gt.0&item_code=in.(' + encodeURIComponent(chunk) + ')&order=transaction_date.asc');
        (rows || []).forEach(function (tx) {
          var tag = (String(tx.transaction_type || '') + ' ' + String(tx.reference_doc || '')).toUpperCase();
          if (tag.indexOf('MRR') === -1 || tag.indexOf('MRIF') !== -1) return;
          (FA.recv[tx.item_code] = FA.recv[tx.item_code] || []).push({ q: Number(tx.qty_in || 0), d: String(tx.transaction_date || '').slice(0, 10), ref: tx.reference_doc || '' });
        });
      } catch (e) { console.warn('[FixedAssets] ledger chunk failed', e); }
    }
    // WHO IS ACCOUNTABLE (read-only): active Accountability Forms that list this item. Monitoring only — never deducts anything.
    FA.holders = {};
    try {
      var hl = await erpFetchAll('erp_accountability_lines',
        'select=item_code,qty,serial_no,erp_accountability!inner(af_no,issued_to,status,is_deleted)&item_code=not.is.null&erp_accountability.status=eq.ACTIVE&erp_accountability.is_deleted=eq.false&order=id.desc');
      (hl || []).forEach(function (h) {
        var a = h.erp_accountability || {}; (FA.holders[h.item_code] = FA.holders[h.item_code] || []).push({ name: a.issued_to || '', af: a.af_no, qty: Number(h.qty || 1), sn: h.serial_no || '' });
      });
    } catch (e) { console.info('[FixedAssets] accountability not available (run capex.sql):', e && e.message); }
    document.getElementById('faSummary').className = 'fa-summary';
    faApply();
  } catch (e) {
    console.error('[FixedAssets]', e);
    var msg = String(e && e.message || e);
    var setup = /asset_type|column|42703|400/i.test(msg);
    document.getElementById('faSummary').className = 'fa-summary warn';
    document.getElementById('faSummary').innerHTML = '<i class="bi bi-exclamation-triangle-fill"></i><div><b>' + (setup ? 'Setup needed' : 'Could not load') + '</b>' +
      '<span class="sub">' + (setup ? 'Run <code>fixed-assets.sql</code> once in the Supabase SQL Editor (it adds the asset_type column), then <code>asset-management.sql</code>, then refresh.' : faEsc(msg)) + '</span></div>';
    body.innerHTML = '<tr><td colspan="12" class="erp-empty text-danger">Could not load assets.</td></tr>';
  }
}

// ═══════════════════════════════════════════════════════════
// PERIOD + AGGREGATES
// ═══════════════════════════════════════════════════════════
function faRange() {
  var p = document.getElementById('faPeriod').value, now = new Date();
  var iso = function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  if (p === 'month') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), label: 'This month' };
  if (p === '30d')   return { from: iso(new Date(now.getTime() - 30 * 86400000)), label: 'Last 30 days' };
  if (p === 'year')  return { from: now.getFullYear() + '-01-01', label: 'This year' };
  return { from: '', label: 'All time' };
}
function faAgg(it, from) {
  var list = FA.recv[it.item_code] || [], q = 0, last = '', refs = [];
  list.forEach(function (r) { if (from && r.d < from) return; q += r.q; if (r.d > last) last = r.d; if (r.ref && refs.indexOf(r.ref) === -1) refs.push(r.ref); });
  var cost = Number(it.unit_cost || 0);
  return { qty: q, val: q * cost, last: last, refs: refs, onhandVal: Number(it.on_hand || 0) * cost };
}

function faApply() {
  var rg = faRange();
  document.getElementById('faPeriodSub').textContent = 'Acquisitions by MRR date · ' + rg.label;
  var terms = document.getElementById('faSearch').value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  var recvOnly = document.getElementById('faRecvOnly').checked;
  var showInactive = document.getElementById('faShowInactive').checked;
  var noHolder = document.getElementById('faNoHolder') && document.getElementById('faNoHolder').checked;

  // Per-item aggregates for the period
  FA.items.forEach(function (it) { it._a = faAgg(it, rg.from); });

  faRenderTop(rg);

  FA.view = FA.items.filter(function (it) {
    if (FA.type && it.asset_type !== FA.type) return false;
    if (FA.cls && faClassOf(it) !== FA.cls) return false;
    if (noHolder && (FA.holders[it.item_code] || []).length) return false;
    if (!showInactive && !faIsActive(it)) return false;
    if (recvOnly && !(it._a.qty > 0)) return false;
    if (!terms.length) return true;
    var hay = (it.item_code + ' ' + (it.description || '') + ' ' + faHolderTxt(it)).toLowerCase();
    return terms.every(function (t) { return hay.indexOf(t) !== -1; });
  }).sort(function (a, b) { return (b._a.val - a._a.val) || String(a.item_code).localeCompare(String(b.item_code), undefined, { numeric: true }); });

  FA.page = 1;
  faRenderTable();
}

function faRenderTop(rg) {
  var by = {}, cl = {};
  FA_TYPES.forEach(function (t) { by[t.k] = { n: 0, val: 0, oh: 0, fn: 0, fv: 0, nn: 0, nv: 0 }; });
  FA_CLASSES.forEach(function (c) { cl[c.k] = { n: 0, val: 0, oh: 0 }; });
  var actItems = FA.items.filter(faIsActive);
  actItems.forEach(function (it) {
    var isFix = faIsCounted(it), c = cl[faClassOf(it)], b = by[it.asset_type];
    c.n++; c.val += it._a.val; c.oh += it._a.onhandVal;
    if (!b) return;
    b.n++; b.val += it._a.val; b.oh += it._a.onhandVal;
    if (isFix) { b.fn++; b.fv += it._a.val; } else { b.nn++; b.nv += it._a.val; }
  });
  var fx = cl.FIXED, nc = cl.NON_CAPITALIZED;
  var plural = function (n) { return n === 1 ? '' : 's'; };
  document.getElementById('faKpiTotal').textContent = faPeso(fx.val);
  document.getElementById('faKpiTotalSub').textContent = fx.n + ' Fixed Asset item' + plural(fx.n) + ' · ' + rg.label;
  document.getElementById('faKpiItems').textContent = actItems.length.toLocaleString();
  document.getElementById('faKpiItemsSub').textContent = fx.n.toLocaleString() + ' fixed · ' + nc.n.toLocaleString() + ' non-capitalized';
  document.getElementById('faKpiNon').textContent = faPeso(nc.val);
  document.getElementById('faKpiNonSub').textContent = nc.n + ' item' + plural(nc.n) + ' · not capitalized';

  var sum = document.getElementById('faSummary');
  if (FA.noClass) {
    sum.className = 'fa-summary warn';
    sum.innerHTML = '<i class="bi bi-exclamation-triangle-fill"></i><div><b>Setup needed</b><span class="sub">Run <code>asset-management.sql</code> once in the Supabase SQL Editor to turn on the Fixed / Non-Capitalized classification, then refresh. Until then every asset is shown as a Fixed Asset.</span></div>';
  } else {
    sum.innerHTML = actItems.length
      ? '<i class="bi bi-building-gear"></i><div><b>' + faPeso(fx.val) + '</b> in Fixed Assets acquired (' + rg.label.toLowerCase() + ') across <b>' + fx.n + '</b> item' + plural(fx.n) + '. ' +
        'Fixed and Non-Capitalized assets are both kept out of the warehouse Inventory Value.<span class="sub">' + faPeso(nc.val) + ' across ' + nc.n + ' Non-Capitalized item' + plural(nc.n) + ' — tracked here, not counted as Fixed Assets.</span></div>'
      : '<i class="bi bi-info-circle"></i><div><b>No assets registered yet.</b><span class="sub">Choose a Classification and Category when you add an item, or use “Tag Items” to register existing items.</span></div>';
  }

  document.getElementById('faClasses').innerHTML = FA_CLASSES.map(function (c) {
    var b = cl[c.k];
    return '<div class="fa-type' + (FA.cls === c.k ? ' on' : '') + '" style="--c:' + c.c + '" onclick="faPickClass(\'' + c.k + '\')">' +
      '<div class="h"><i class="bi ' + c.i + '"></i>' + faEsc(c.t) + '</div>' +
      '<div class="v">' + faPeso(b.val) + '</div>' +
      '<div class="s"><b>' + b.n + '</b> item' + plural(b.n) + ' · on-hand value ' + faPeso(b.oh) + '<br>' + faEsc(c.s) + '</div></div>';
  }).join('');

  document.getElementById('faTypes').innerHTML = FA_TYPES.filter(function (t) { return !t.legacy || by[t.k].n > 0; }).map(function (t) {
    var b = by[t.k];
    return '<div class="fa-type' + (FA.type === t.k ? ' on' : '') + '" style="--c:' + t.c + '" onclick="faPickType(\'' + t.k + '\')">' +
      '<div class="h"><i class="bi ' + t.i + '"></i>' + faEsc(t.t) + '</div>' +
      '<div class="v">' + faPeso(b.val) + '</div>' +
      '<div class="s"><b>' + b.n + '</b> item' + plural(b.n) + ' · on-hand value ' + faPeso(b.oh) + '</div>' +
      '<div class="split"><span class="cap"><b>Fixed</b><br>' + faPeso(b.fv) + ' · ' + b.fn + '</span><span class="exp"><b>Non-Cap.</b><br>' + faPeso(b.nv) + ' · ' + b.nn + '</span></div>' +
      '</div>';
  }).join('');
}

// Reference guide (from the manager's Excel) shown under "How is this calculated?"
function faRenderGuide() {
  var box = document.getElementById('faGuideBody'); if (!box) return;
  var chips = function (arr, cls) { return arr.map(function (x) { return '<span class="fa-chip ' + cls + '">' + faEsc(x) + '</span>'; }).join(''); };
  box.innerHTML = FA_GUIDE.map(function (g) {
    var t = FA_BY[g.k];
    return '<div class="fa-guide-cat"><b style="color:' + t.c + '"><i class="bi ' + t.i + '"></i> ' + faEsc(t.t) + '</b><div>' +
      chips(g.fx, 'fx') + chips(g.nc, 'nc') + '</div>' + (g.note ? '<div class="small text-muted mt-1"><i class="bi bi-info-circle"></i> ' + faEsc(g.note) + '</div>' : '') + '</div>';
  }).join('');
}

function faPickType(k) { FA.type = (FA.type === k ? '' : k); document.getElementById('faTypeSel').value = FA.type; faApply(); }
function faPickClass(k) { FA.cls = (FA.cls === k ? '' : k); document.getElementById('faClassSel').value = FA.cls; faApply(); }
function faSetClassFromSelect() { FA.cls = document.getElementById('faClassSel').value; faApply(); }
function faSetTypeFromSelect() { FA.type = document.getElementById('faTypeSel').value; faApply(); }
function faOnSearch() { clearTimeout(FA.timer); FA.timer = setTimeout(faApply, 150); }
function faClear() { document.getElementById('faSearch').value = ''; document.getElementById('faRecvOnly').checked = false; document.getElementById('faShowInactive').checked = false; if (document.getElementById('faNoHolder')) document.getElementById('faNoHolder').checked = false; FA.type = ''; FA.cls = ''; document.getElementById('faTypeSel').value = ''; document.getElementById('faClassSel').value = ''; faApply(); }

function faHolderTxt(it) { return (FA.holders[it.item_code] || []).map(function (h) { return h.name + ' AF' + h.af + ' ' + h.sn; }).join(' '); }
function faHolderCell(it) {
  var hs = FA.holders[it.item_code] || [];
  if (!hs.length) return faCan(['warehouse']) ? '<a href="capex.html?assign=' + encodeURIComponent(it.item_code) + '" class="small text-decoration-none" title="Gumawa ng Accountability Form para sa item na ito"><i class="bi bi-person-plus"></i> Assign</a>' : '<span class="text-muted">—</span>';
  var tip = hs.map(function (h) { return h.name + ' · AF' + h.af + (h.qty !== 1 ? ' ×' + h.qty : '') + (h.sn ? ' · SN ' + h.sn : ''); }).join('\n');
  return '<a href="capex.html" class="text-decoration-none" title="' + faEsc(tip) + '"><b>' + faEsc(hs[0].name || '?') + '</b><small class="text-muted"> AF' + faEsc(hs[0].af) + '</small>' + (hs.length > 1 ? ' <span class="badge bg-light text-dark">+' + (hs.length - 1) + '</span>' : '') + '</a>';
}
function faBadge(it) {
  var t = FA_BY[it.asset_type]; if (!t) return it.asset_type ? '<span class="fa-badge">' + faEsc(it.asset_type) + '</span>' : '';
  return '<span class="fa-badge" style="--c:' + t.c + '">' + faEsc(t.t) + '</span>';
}
function faClassBadge(it) {
  var c = FA_CLASS_BY[faClassOf(it)];
  return '<span class="fa-badge" style="--c:' + c.c + '">' + faEsc(c.t) + '</span>';
}

function faRenderTable() {
  var body = document.getElementById('faBody'), canEdit = faCan(FA_EDIT_ROLES);
  document.getElementById('faCount').textContent = FA.view.length.toLocaleString() + ' of ' + (document.getElementById('faShowInactive').checked ? FA.items.length : FA.items.filter(faIsActive).length).toLocaleString() + ' items · ' + FA.view.filter(function (x) { return (FA.holders[x.item_code] || []).length; }).length + ' accounted';
  document.getElementById('faSubtitle').textContent = 'Highest acquired value first';
  if (!FA.view.length) { body.innerHTML = '<tr><td colspan="12" class="erp-empty text-muted">No asset items match.</td></tr>'; return; }
  var slice = FA.view.slice(0, FA.page * FA.pageSize);
  body.innerHTML = slice.map(function (it, i) {
    var a = it._a;
    return '<tr' + (faIsActive(it) ? '' : ' class="fa-off"') + '><td>' + (i + 1) + '</td>' +
      '<td><span class="fa-code">' + faEsc(it.item_code) + '</span></td>' +
      '<td>' + faEsc(it.description) + (it.is_active === false ? ' <span class="badge bg-secondary">inactive</span>' : '') + '</td>' +
      '<td>' + faBadge(it) + '</td>' +
      '<td>' + faClassBadge(it) + '</td>' +
      '<td class="text-end">' + faPeso(it.unit_cost) + '</td>' +
      '<td class="text-end">' + faNum(a.qty) + ' <small class="text-muted">' + faEsc(it.base_unit || '') + '</small></td>' +
      '<td class="text-end fw-bold">' + faPeso(a.val) + '</td>' +
      '<td class="text-end">' + faNum(it.on_hand) + '</td>' +
      '<td title="' + faEsc(a.refs.join(', ')) + '">' + (a.last || '—') + '</td>' +
      '<td>' + faHolderCell(it) + '</td>' +
      (canEdit ? '<td class="text-center text-nowrap"><button class="btn btn-sm btn-outline-secondary" title="Change or remove tag" onclick="faEditTag(\'' + faEsc(String(it.item_code).replace(/'/g, '')) + '\')"><i class="bi bi-pencil"></i></button> ' +
        (faIsActive(it)
          ? '<button class="btn btn-sm btn-outline-danger" title="Deactivate item" onclick="faSetActive(\'' + faEsc(String(it.item_code).replace(/'/g, '')) + '\',false)"><i class="bi bi-archive"></i></button>'
          : '<button class="btn btn-sm btn-outline-success" title="Reactivate item" onclick="faSetActive(\'' + faEsc(String(it.item_code).replace(/'/g, '')) + '\',true)"><i class="bi bi-arrow-counterclockwise"></i></button>') + '</td>' : '') +
      '</tr>';
  }).join('') + (FA.view.length > slice.length ? '<tr><td colspan="12" class="fa-pager"><button class="erp-btn-outline-dark" onclick="FA.page++;faRenderTable()">Show more</button></td></tr>' : '');
}

// ═══════════════════════════════════════════════════════════
// TAGGING (writes asset_type / asset_treatment only)
// ═══════════════════════════════════════════════════════════
var FA_MODAL = null, FA_EDITING = null;
function faOpenTagger() {
  FA_EDITING = null;
  document.getElementById('faFind').value = ''; document.getElementById('faFindRes').innerHTML = '<div class="p-3 text-muted small">Type at least 2 letters of the code or description.</div>';
  document.getElementById('faBulkMsg').textContent = ''; document.getElementById('faTagType').disabled = false; document.getElementById('faTagClass').disabled = !faCan(FA_CAPITAL_ROLES);
  faTab('one');
  FA_MODAL = bootstrap.Modal.getOrCreateInstance(document.getElementById('faModal')); FA_MODAL.show();
}
function faTab(w) {
  document.getElementById('faTabOne').classList.toggle('active', w === 'one'); document.getElementById('faTabBulk').classList.toggle('active', w === 'bulk');
  document.getElementById('faPaneOne').style.display = w === 'one' ? '' : 'none'; document.getElementById('faPaneBulk').style.display = w === 'bulk' ? '' : 'none';
}
function faFindDebounced() { clearTimeout(FA.findTimer); FA.findTimer = setTimeout(faFind, 250); }
async function faFind() {
  var q = document.getElementById('faFind').value.trim().replace(/[*,()%]/g, ' ').trim(), box = document.getElementById('faFindRes');
  if (q.length < 2) { box.innerHTML = '<div class="p-3 text-muted small">Type at least 2 letters of the code or description.</div>'; return; }
  box.innerHTML = '<div class="p-3"><div class="erp-spinner" style="margin:0"></div></div>';
  try {
    var enc = encodeURIComponent(q);
    var rows = await erpFetch('erp_items', 'select=item_code,description,category,base_unit,asset_type,asset_treatment' + (FA.noClass ? '' : ',asset_class') + '&is_deleted=eq.false&or=(item_code.ilike.*' + enc + '*,description.ilike.*' + enc + '*)&order=item_code.asc&limit=30');
    if (!rows || !rows.length) { box.innerHTML = '<div class="p-3 text-muted small">No items found.</div>'; return; }
    box.innerHTML = rows.map(function (r) {
      var code = String(r.item_code).replace(/'/g, '');
      return '<div class="row-it"><span class="fa-code">' + faEsc(r.item_code) + '</span><div class="d">' + faEsc(r.description) + '<small>' + faEsc(r.category || '') + '</small></div>' +
        (r.asset_type ? faBadge(r) + ' ' + faClassBadge(r) : '') +
        '<button class="btn btn-sm btn-primary" onclick="faTagOne(\'' + faEsc(code) + '\')">' + (r.asset_type ? 'Re-tag' : 'Tag') + '</button></div>';
    }).join('');
  } catch (e) { box.innerHTML = '<div class="p-3 text-danger small">Search failed: ' + faEsc(e.message) + '</div>'; }
}

function faCurrentTag() {
  var cls = document.getElementById('faTagClass').value, type = document.getElementById('faTagType').value;
  if (!cls)  { faToast('Choose a Classification first (Fixed Asset or Non-Capitalized Asset).'); return null; }
  if (!type) { faToast('Choose a Category first.'); return null; }
  if (!faCan(FA_CAPITAL_ROLES)) { faToast('Only authorized users can set the classification.'); return null; }
  return { asset_type: type, asset_class: cls, asset_treatment: null };
}
async function faPatch(filter, tag) {
  var body = { asset_type: tag.asset_type, asset_treatment: tag.asset_treatment, updated_at: new Date().toISOString(), updated_by: faUser() };
  if (FA.noClass) {
    // asset_class column does not exist yet: a Non-Capitalized tag can't be saved, so refuse instead of silently saving it as Fixed
    if (tag.asset_class === 'NON_CAPITALIZED') throw new Error('Run asset-management.sql once in the Supabase SQL Editor first (it adds the Classification column).');
  } else body.asset_class = tag.asset_class;
  var res = await fetch(erpUrl('erp_items?' + filter), { method: 'PATCH', headers: erpHeaders(), body: JSON.stringify(body) });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
  return await res.json();
}
function faTagLabel(tag) { return FA_CLASS_BY[tag.asset_class].t + ' · ' + FA_BY[tag.asset_type].t; }
async function faTagOne(code) {
  var tag = faCurrentTag(); if (!tag) return;
  try {
    var rows = await faPatch('item_code=eq.' + encodeURIComponent(code), tag);
    if (!rows || !rows.length) throw new Error('No item was updated');
    faToast(code + ' registered as ' + faTagLabel(tag)); faFind(); await faLoad();
  } catch (e) { faToast('Failed: ' + e.message); }
}
async function faBulkApply() {
  var tag = faCurrentTag(); if (!tag) return;
  var codes = document.getElementById('faBulkCodes').value.split(/[\s,;]+/).map(function (s) { return s.trim(); }).filter(Boolean);
  codes = codes.filter(function (c, i) { return codes.indexOf(c) === i; });
  var msg = document.getElementById('faBulkMsg');
  if (!codes.length) { msg.textContent = 'Paste at least one item code.'; return; }
  var done = 0, found = {};
  try {
    for (var s = 0; s < codes.length; s += 60) {
      var chunk = codes.slice(s, s + 60).map(function (c) { return '"' + c.replace(/"/g, '') + '"'; }).join(',');
      var rows = await faPatch('item_code=in.(' + encodeURIComponent(chunk) + ')&is_deleted=eq.false', tag);
      rows.forEach(function (r) { found[r.item_code] = 1; done++; });
    }
    var missing = codes.filter(function (c) { return !found[c]; });
    msg.className = 'small mt-2 ' + (missing.length ? 'text-warning' : 'text-success');
    msg.textContent = done + ' item(s) registered as ' + faTagLabel(tag) + (missing.length ? '. Not found: ' + missing.slice(0, 15).join(', ') + (missing.length > 15 ? '…' : '') : '.');
    await faLoad();
  } catch (e) { msg.className = 'small mt-2 text-danger'; msg.textContent = 'Failed: ' + e.message; }
}

// Deactivate / reactivate (is_active only — nothing is deleted; fully reversible)
async function faSetActive(code, active) {
  var it = FA.items.filter(function (x) { return x.item_code === code; })[0]; if (!it) return;
  var msg = active
    ? 'Reactivate ' + code + ' — ' + (it.description || '') + '?\n\nIt will count in Asset Management again.'
    : 'Deactivate ' + code + ' — ' + (it.description || '') + '?\n\n' +
      (Number(it.on_hand || 0) > 0 ? '⚠ It still has ' + faNum(it.on_hand) + ' ' + (it.base_unit || '') + ' on hand.\n\n' : '') +
      'It will be removed from the Asset Management totals and hidden from this list. You can bring it back with "Show deactivated items" → Reactivate.';
  if (!confirm(msg)) return;
  try {
    var res = await fetch(erpUrl('erp_items?item_code=eq.' + encodeURIComponent(code)), {
      method: 'PATCH', headers: erpHeaders(),
      body: JSON.stringify({ is_active: !!active, updated_at: new Date().toISOString(), updated_by: faUser() })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
    faToast(code + (active ? ' reactivated' : ' deactivated'));
    await faLoad();
  } catch (e) { faToast('Failed: ' + e.message); }
}

// Edit / remove the registration of an item already in the list (modal)
var FA_EDMODAL = null, FA_EDCODE = null;
function faEditTag(code) {
  var it = FA.items.filter(function (x) { return x.item_code === code; })[0]; if (!it) return;
  FA_EDCODE = code;
  document.getElementById('faEdItem').textContent = code + ' — ' + (it.description || '');
  var list = FA_PICK.slice();
  if (it.asset_type && !FA_PICK.some(function (t) { return t.k === it.asset_type; }) && FA_BY[it.asset_type]) list.unshift(FA_BY[it.asset_type]);   // keep an old category selectable until re-categorized
  document.getElementById('faEdType').innerHTML = '<option value="">— Select category —</option>' + list.map(function (t) { return '<option value="' + t.k + '">' + faEsc(t.t) + '</option>'; }).join('');
  document.getElementById('faEdClass').innerHTML = '<option value="">— Select classification —</option>' + FA_CLASSES.map(function (c) { return '<option value="' + c.k + '">' + faEsc(c.t) + '</option>'; }).join('');
  document.getElementById('faEdType').value = it.asset_type || '';
  document.getElementById('faEdClass').value = faClassOf(it);
  document.getElementById('faEdClass').disabled = !faCan(FA_CAPITAL_ROLES);
  FA_EDMODAL = bootstrap.Modal.getOrCreateInstance(document.getElementById('faEditModal')); FA_EDMODAL.show();
}
async function faEditSave() {
  var cls = document.getElementById('faEdClass').value, type = document.getElementById('faEdType').value;
  if (!cls)  { faToast('Choose a Classification.'); return; }
  if (!type) { faToast('Choose a Category.'); return; }
  if (!faCan(FA_CAPITAL_ROLES)) { faToast('Only authorized users can set the classification.'); return; }
  var tag = { asset_type: type, asset_class: cls, asset_treatment: null };
  try {
    var rows = await faPatch('item_code=eq.' + encodeURIComponent(FA_EDCODE), tag);
    if (!rows || !rows.length) throw new Error('No item was updated');
    if (FA_EDMODAL) FA_EDMODAL.hide();
    faToast(FA_EDCODE + ' updated — ' + faTagLabel(tag)); await faLoad();
  } catch (e) { faToast('Failed: ' + e.message); }
}
async function faEditRemove() {
  var code = FA_EDCODE; if (!code) return;
  if (!confirm('Remove ' + code + ' from Asset Management?\n\nThe item goes back to normal inventory (it will count in Inventory Value and the stock reports again).')) return;
  try {
    var rows = await faPatch('item_code=eq.' + encodeURIComponent(code), { asset_type: null, asset_class: null, asset_treatment: null });
    if (!rows || !rows.length) throw new Error('No item was updated');
    if (FA_EDMODAL) FA_EDMODAL.hide();
    faToast(code + ' removed from Asset Management'); await faLoad();
  } catch (e) { faToast('Failed: ' + e.message); }
}

// ═══════════════════════════════════════════════════════════
// EXPORT
// ═══════════════════════════════════════════════════════════
function faExport() {
  var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
  var rows = [['Item Code', 'Description', 'Classification', 'Category', 'Counted as Fixed Asset', 'Unit', 'Unit Cost', 'Received Qty', 'Acquired Value', 'On-Hand', 'Last MRR']];
  FA.view.forEach(function (it) {
    rows.push([it.item_code, it.description, FA_CLASS_BY[faClassOf(it)].t, (FA_BY[it.asset_type] || {}).t || it.asset_type, faIsCounted(it) ? 'Yes' : 'No',
      it.base_unit, it.unit_cost, it._a.qty, it._a.val.toFixed(2), it.on_hand, it._a.last]);
  });
  var blob = new Blob(['\ufeff' + rows.map(function (r) { return r.map(q).join(','); }).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'asset-management-' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
}
