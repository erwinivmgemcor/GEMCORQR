// ═══════════════════════════════════════════════════════════
// HELPER: COUNT-UP ANIMATION
// ═══════════════════════════════════════════════════════════
function animateValue(el, start, end, duration, isPeso) {
  if (!el) return;
  let startTimestamp = null;
  const step = (timestamp) => {
    if (!startTimestamp) startTimestamp = timestamp;
    const progress = Math.min((timestamp - startTimestamp) / duration, 1);
    // Use easeOutQuart for smooth deceleration
    const easeOut = 1 - Math.pow(1 - progress, 4); 
    const current = Math.floor(easeOut * (end - start) + start);
    
    el.textContent = isPeso ? '₱' + current.toLocaleString() : current.toLocaleString();
    
    if (progress < 1) {
      window.requestAnimationFrame(step);
    } else {
      // Ensure final value is exactly the target
      el.textContent = isPeso ? '₱' + end.toLocaleString() : end.toLocaleString();
    }
  };
  window.requestAnimationFrame(step);
}

// ============================================================
// GEMCOR ERP — Management Dashboard
// Real-time inventory analytics with 8 KPIs + 4 charts
// ============================================================

var _mdash = {
  data: null,
  allItems: [],
  filteredItems: [],
  charts: {
    category: null,
    abc: null,
    movement: null,
    topValue: null
  },
  filters: {
    month: 'all',
    category: '',
    stockClass: '',
    location: ''
  },
  page: 1,
  pageSize: 200,        // 0 = lahat
  refreshTimer: null,
  searchTimer: null,
  REFRESH_INTERVAL: 5 * 60 * 1000  // 5 minutes
};

// ═══════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', function() {
  console.log('[Management Dashboard] Initializing...');

  mdashInjectStyles();
  mdashRenderActiveFilters();
  mdashCheckHealth();
  mdashSetAsOfDate();
  mdashPopulateFilterOptions().then(function() {
    mdashLoad();
  });

  // Attach filter listeners
  document.getElementById('mdashFilterMonth').addEventListener('change', mdashOnFilterChange);
  document.getElementById('mdashFilterCategory').addEventListener('change', mdashOnFilterChange);
  document.getElementById('mdashFilterStockClass').addEventListener('change', mdashOnFilterChange);
  document.getElementById('mdashFilterLocation').addEventListener('change', mdashOnFilterChange);
  document.getElementById('mdashTableSearch').addEventListener('input', mdashOnSearchInput);

  // Auto-refresh
  mdashStartAutoRefresh();
});

// ═══════════════════════════════════════════════════════════
// HEALTH CHECK
// ═══════════════════════════════════════════════════════════
async function mdashCheckHealth() {
  try {
    var result = await erpHealthCheck();
    var badge = document.getElementById('erpHealthBadge');
    if (!badge) return;
    var text = document.getElementById('erpHealthText');
    var dot = badge.querySelector('.dot');
    if (result.success) {
      dot.className = 'dot dot-ok';
      text.textContent = 'Connected (' + result.latency + 'ms)';
    } else {
      dot.className = 'dot dot-error';
      text.textContent = 'Offline';
    }
  } catch(e) {}
}

// ═══════════════════════════════════════════════════════════
// AS OF DATE
// ═══════════════════════════════════════════════════════════
function mdashSetAsOfDate() {
  var el = document.getElementById('mdashAsOfDate');
  if (!el) return;
  var now = new Date();
  var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  el.textContent = months[now.getMonth()] + ' ' + now.getDate() + ', ' + now.getFullYear();
}

// ═══════════════════════════════════════════════════════════
// POPULATE FILTERS
// ═══════════════════════════════════════════════════════════
async function mdashPopulateFilterOptions() {
  try {
    var result = await erpGetDashboardFilterOptions();
    if (!result.success) return;

    // Categories
    var catSel = document.getElementById('mdashFilterCategory');
    result.categories.forEach(function(c) {
      var opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      catSel.appendChild(opt);
    });

    // Stock Classes
    var classSel = document.getElementById('mdashFilterStockClass');
    result.stockClasses.forEach(function(c) {
      var opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      classSel.appendChild(opt);
    });

    // Locations
    var locSel = document.getElementById('mdashFilterLocation');
    result.locations.forEach(function(l) {
      var opt = document.createElement('option');
      opt.value = l;
      opt.textContent = l;
      locSel.appendChild(opt);
    });

    console.log('[Dashboard] Filters populated:', {
      categories: result.categories.length,
      stockClasses: result.stockClasses.length,
      locations: result.locations.length
    });
  } catch(err) {
    console.warn('[Dashboard] Filter populate failed:', err.message);
  }
}

// ═══════════════════════════════════════════════════════════
// MAIN LOAD
// ═══════════════════════════════════════════════════════════
async function mdashLoad() {
  mdashShowLoading();

  try {
    // Fetch dashboard data
    var data = await erpGetManagementDashboard({
      monthFilter: _mdash.filters.month,
      fromDate: _getDefaultFromDate(_mdash.filters.month),
      toDate: _getDefaultToDate(_mdash.filters.month),
      category: _mdash.filters.category || null,
      stockClass: _mdash.filters.stockClass || null,
      location: _mdash.filters.location || null
    });

    if (!data || !data.success) {
      throw new Error((data && data.error) || 'Dashboard load failed');
    }

    _mdash.data = data;

    // Load detailed items
    await mdashLoadItems();

    // Render everything
    mdashRenderKPIs(data);
    mdashRenderCharts(data);
    if (!_mdash.histRows) mdashLoadHistory();     // non-blocking; hindi nakakaapekto sa pag-load kung wala pa ang history

    console.log('[Dashboard] Loaded successfully');
  } catch(err) {
    console.error('[Dashboard] Load error:', err);
    mdashShowError(err.message);
  }
}

// ═══════════════════════════════════════════════════════════
// LOAD ITEMS (Detailed Table)
// ═══════════════════════════════════════════════════════════
async function mdashLoadItems() {
  try {
    var query = 'select=item_code,description,category,location,base_unit,unit_cost,on_hand,on_hand_cost,abc_classification,inventory_movement,stock_classification,buffer_stock,ave_monthly_consumption,active_consumption_months,is_active' +
                '&is_active=eq.true&is_deleted=eq.false&asset_type=is.null&order=on_hand_cost.desc,item_code.asc';

    if (_mdash.filters.category) {
      query += '&category=eq.' + encodeURIComponent(_mdash.filters.category);
    }
    if (_mdash.filters.stockClass) {
      query += '&stock_classification=eq.' + encodeURIComponent(_mdash.filters.stockClass);
    }
    if (_mdash.filters.location) {
      query += '&location=eq.' + encodeURIComponent(_mdash.filters.location);
    }

    var rows = await erpFetchAll('erp_items', query);
    // SOF allocation (remaining = allocated − used) para mahati ang cost: Available vs Allocated
    _mdash.allocMap = {};
    try {
      var al = await erpFetchAll('erp_sof_allocation_items', 'select=item_code,allocated_qty,used_qty');
      (al || []).forEach(function(a) {
        var rem = Number(a.allocated_qty || 0) - Number(a.used_qty || 0);
        if (rem > 0) _mdash.allocMap[a.item_code] = (_mdash.allocMap[a.item_code] || 0) + rem;
      });
    } catch (e) { console.warn('[Dashboard] allocation fetch failed', e.message); }
    _mdash.allItems = rows || [];
    mdashApplySearchFilter();
    mdashRenderTable();
  } catch(err) {
    console.error('[Dashboard] Items load error:', err);
  }
}

// ═══════════════════════════════════════════════════════════
// RENDER KPIs
// ═══════════════════════════════════════════════════════════
// Allocated qty (SOF remaining) na hindi lalagpas sa on-hand — para ang Available + Allocated = On-Hand Cost
function mdashAllocQty(it) {
  var a = Number((_mdash.allocMap || {})[it.item_code] || 0);
  return Math.min(a, Math.max(Number(it.on_hand || 0), 0));
}

function mdashRenderKPIs(data) {
  var s = data.summary || {};
  var t = data.turnover || {};
  var a = data.accuracy || {};
  var act = data.activity || {};

  // 1. Total Items
  var elTotalItems = document.getElementById('mdashKpiTotalItems');
  animateValue(elTotalItems, 0, s.total_items || 0, 1000, false);
  document.getElementById('mdashKpiTotalItemsSub').textContent = 'Active SKUs · as of now';

  // 2. Inventory Value
  var elValue = document.getElementById('mdashKpiValue');
  animateValue(elValue, 0, s.total_value || 0, 1500, true);
  mdashSetSibSub(elValue, 'Total on-hand value · as of now');

  // 3. Accuracy
  var accEl = document.getElementById('mdashKpiAccuracy');
  var accSubEl = document.getElementById('mdashKpiAccuracySub');
  if (a.has_data) {
    // Custom animation for percentage
    let start = 0;
    let end = Number(a.accuracy_pct || 0);
    let duration = 1500;
    let startTime = null;
    const step = (timestamp) => {
      if (!startTime) startTime = timestamp;
      const progress = Math.min((timestamp - startTime) / duration, 1);
      accEl.textContent = (progress * end).toFixed(2) + '%';
      if (progress < 1) window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);

    accEl.className = 'mdash-kpi-value kpi-value-sm';
    accSubEl.textContent = 'Count: ' + (a.count_no || '—');
  } else {
    accEl.textContent = 'N/A';
    accEl.className = 'mdash-kpi-value kpi-value-sm kpi-value-na';
    accSubEl.textContent = 'No count session yet';
  }

  // 4. Turnover
  mdashRenderTurnoverCard(data);

  // 5. MRR
  var elMrr = document.getElementById('mdashKpiMrr');
  animateValue(elMrr, 0, act.mrr_value || 0, 1200, true);
  document.getElementById('mdashKpiMrrSub').textContent = (act.mrr_count || 0) + ' docs received · ' + mdashPeriodLabel();

  // 6. MRIF
  var elMrif = document.getElementById('mdashKpiMrif');
  animateValue(elMrif, 0, act.mrif_value || 0, 1200, true);
  document.getElementById('mdashKpiMrifSub').textContent = (act.mrif_count || 0) + ' docs issued · ' + mdashPeriodLabel();

  // 7. Replenishment — STD (standard stock) lang ang binibilang; ang PROJ ay hindi nire-replenish
  mdashRenderReplenishCard(s);

  // 8. Out of Stock
  // STD lang ang binibilang; ang PROJ ay makikita sa pag-click ng card (tab na PROJ)
  mdashRenderOosCard(s);

  // 9. Beginning Inventory (Nov 1) — async, hindi hinaharang ang ibang cards
  mdashRenderBegCard();
}
// ═══════════════════════════════════════════════════════════
// RENDER CHARTS
// ═══════════════════════════════════════════════════════════
function mdashRenderCharts(data) {
  mdashRenderCategoryChart(data.categories || []);
  mdashRenderABCChart(data.abc || []);
  mdashRenderMovementChart(data.movement || []);
  mdashRenderTopValueChart();
  if (window.mdashExecRender) mdashExecRender();
}

// ─── Chart 1: Category Value (Doughnut) ───
function mdashRenderCategoryChart(categories) {
  var canvas = document.getElementById('mdashChartCategory');
  if (!canvas) return;

  if (_mdash.charts.category) _mdash.charts.category.destroy();

  var sorted = categories.slice().sort(function(a, b) {
    return Number(b.total_value || 0) - Number(a.total_value || 0);
  });
  var top = sorted.slice(0, 8);
  var rest = sorted.slice(8);

  var labels = top.map(function(c) { return c.category; });
  var values = top.map(function(c) { return Number(c.total_value || 0); });

  if (rest.length > 0) {
    var otherVal = rest.reduce(function(s, c) { return s + Number(c.total_value || 0); }, 0);
    labels.push('Others (' + rest.length + ')');
    values.push(otherVal);
  }

  var palette = ['#1e3a5f','#f59e0b','#10b981','#ef4444','#8b5cf6','#06b6d4','#ec4899','#84cc16','#6b7280'];

  _mdash.charts.category = new Chart(canvas.getContext('2d'), {
    type: 'doughnut',
    data: {
      labels: labels,
      datasets: [{
        data: values,
        backgroundColor: palette.slice(0, labels.length),
        borderColor: '#fff',
        borderWidth: 2
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '55%',
      animation: { duration: 1500, easing: 'easeOutQuart', delay: function(ctx) { return ctx.dataIndex * 100; } }, // ✅ ANIMATION
      plugins: {
        legend: {
          position: 'right',
          labels: { boxWidth: 10, boxHeight: 10, padding: 8, font: { size: 11 } }
        },
        tooltip: {
          callbacks: {
            label: function(ctx) {
              var total = ctx.dataset.data.reduce(function(a, b) { return a + b; }, 0);
              var pct = total > 0 ? ((ctx.parsed / total) * 100).toFixed(1) : '0';
              return ctx.label + ': ' + erpPeso(ctx.parsed) + ' (' + pct + '%)';
            }
          }
        }
      }
    }
  });
}

// ─── Chart 2: ABC Classification (Bar) ───
function mdashRenderABCChart(abc) {
  var canvas = document.getElementById('mdashChartABC');
  if (!canvas) return;

  if (_mdash.charts.abc) _mdash.charts.abc.destroy();

  var order = { A: 0, B: 1, C: 2 };
  var sorted = abc.slice().sort(function(a, b) {
    return (order[a.abc_class] || 99) - (order[b.abc_class] || 99);
  });

  var labels = sorted.map(function(a) { return 'Class ' + a.abc_class; });
  var values = sorted.map(function(a) { return Number(a.total_value || 0); });
  var colors = sorted.map(function(a) {
    if (a.abc_class === 'A') return '#ef4444';
    if (a.abc_class === 'B') return '#f59e0b';
    return '#6b7280';
  });

  _mdash.charts.abc = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [{ data: values, backgroundColor: colors, borderRadius: 6 }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 1500, easing: 'easeOutQuart', delay: function(ctx) { return ctx.dataIndex * 100; } }, // ✅ ANIMATION
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: function(ctx) { return erpPeso(ctx.parsed.y); } } }
      },
      scales: {
        y: { beginAtZero: true, ticks: { callback: function(v) { return erpPeso(v); }, font: { size: 10 } } },
        x: { ticks: { font: { size: 11, weight: '600' } } }
      }
    }
  });
}
// ─── Chart 3: Movement Classification (Horizontal Bar) ───
function mdashRenderMovementChart(movement) {
  var canvas = document.getElementById('mdashChartMovement');
  if (!canvas) return;

  if (_mdash.charts.movement) _mdash.charts.movement.destroy();

  var labels = movement.map(function(m) { return m.movement; });
  var values = movement.map(function(m) { return Number(m.total_value || 0); });

  var colorMap = {
    'FAST MOVING': '#10b981', 'MODERATE MOVING': '#06b6d4',
    'SLOW MOVING': '#f59e0b', 'NO MOVEMENT': '#6b7280', 'UNCLASSIFIED': '#9ca3af'
  };
  var colors = labels.map(function(l) { return colorMap[l] || '#6b7280'; });

  _mdash.charts.movement = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: { labels: labels, datasets: [{ data: values, backgroundColor: colors, borderRadius: 6 }] },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 1500, easing: 'easeOutQuart', delay: function(ctx) { return ctx.dataIndex * 100; } }, // ✅ ANIMATION
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: function(ctx) { return erpPeso(ctx.parsed.x); } } }
      },
      scales: {
        x: { beginAtZero: true, ticks: { callback: function(v) { return erpPeso(v); }, font: { size: 10 } } },
        y: { ticks: { font: { size: 10, weight: '600' } } }
      }
    }
  });
}

// ─── Chart 4: Top 10 Items by Value (Horizontal Bar) ───
function mdashRenderTopValueChart() {
  var canvas = document.getElementById('mdashChartTopValue');
  if (!canvas) return;

  if (_mdash.charts.topValue) _mdash.charts.topValue.destroy();

  var top = _mdash.allItems.slice().sort(function(a, b) {
    return Number(b.on_hand_cost || 0) - Number(a.on_hand_cost || 0);
  }).slice(0, 10);

  var labels = top.map(function(it) { return it.item_code; });
  var values = top.map(function(it) { return Number(it.on_hand_cost || 0); });
  var descriptions = top.map(function(it) { return String(it.description || '').substring(0, 40); });

  _mdash.charts.topValue = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: { labels: labels, datasets: [{ data: values, backgroundColor: '#1e3a5f', borderRadius: 6 }] },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 1500, easing: 'easeOutQuart', delay: function(ctx) { return ctx.dataIndex * 100; } }, // ✅ ANIMATION
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: function(ctx) { return ctx[0].label; },
            label: function(ctx) {
              var desc = descriptions[ctx.dataIndex] || '';
              return [desc, 'Value: ' + erpPeso(ctx.parsed.x)];
            }
          }
        }
      },
      scales: {
        x: { beginAtZero: true, ticks: { callback: function(v) { return erpPeso(v); }, font: { size: 10 } } },
        y: { ticks: { font: { size: 9, weight: '600' } } }
      }
    }
  });
}

// ═══════════════════════════════════════════════════════════
// RENDER TABLE
// ═══════════════════════════════════════════════════════════
function mdashRenderTable() {
  var tbody = document.getElementById('mdashTableBody');
  if (!tbody) return;

  var total = _mdash.filteredItems.length;
  var size = _mdash.pageSize > 0 ? _mdash.pageSize : (total || 1);
  var pages = Math.max(1, Math.ceil(total / size));
  if (_mdash.page > pages) _mdash.page = pages;
  if (_mdash.page < 1) _mdash.page = 1;
  var startIdx = (_mdash.page - 1) * size;
  var endIdx = Math.min(startIdx + size, total);

  var countEl = document.getElementById('mdashTableCount');
  if (countEl) {
    countEl.textContent = total === 0 ? 'No items' :
      'Showing ' + erpNum(startIdx + 1) + '–' + erpNum(endIdx) + ' of ' + erpNum(total) + ' items';
  }
  mdashRenderPager(total, pages, startIdx, endIdx);

  if (total === 0) {
    tbody.innerHTML = '<tr><td colspan="16" class="mdash-empty">' +
      '<i class="bi bi-inbox fs-2 d-block mb-2"></i>No items match your filters.</td></tr>';
    return;
  }

  var itemsToShow = _mdash.filteredItems.slice(startIdx, endIdx);
  var html = '';

  itemsToShow.forEach(function(it, idx) {
    var onHand = Number(it.on_hand || 0);
    var onHandCost = Number(it.on_hand_cost || 0);
    var unitCost = Number(it.unit_cost || 0);
    var allocQty = mdashAllocQty(it), allocCost = allocQty * unitCost, availCost = onHandCost - allocCost;

    var qtyClass = 'qty-ok';
    if (onHand === 0) qtyClass = 'qty-zero';

    var abcBadge = '';
    if (it.abc_classification) {
      abcBadge = '<span class="mdash-badge abc-' + erpEsc(it.abc_classification) + '">' + erpEsc(it.abc_classification) + '</span>';
    }

    var movBadge = '';
    if (it.inventory_movement) {
      var m = String(it.inventory_movement).toUpperCase();
      var mClass = 'mov-none';
      if (m.indexOf('FAST') !== -1) mClass = 'mov-fast';
      else if (m.indexOf('MODERATE') !== -1) mClass = 'mov-mod';
      else if (m.indexOf('SLOW') !== -1) mClass = 'mov-slow';
      var shortLabel = m.replace(' MOVING', '').replace('MOVEMENT', '').trim() || 'N/A';
      movBadge = '<span class="mdash-badge ' + mClass + '">' + erpEsc(shortLabel) + '</span>';
    }

    var statusBadge = '';
    if (onHand === 0) {
      statusBadge = '<span class="mdash-badge abc-A">OUT</span>';
    } else {
      statusBadge = '<span class="mdash-badge mov-fast">OK</span>';
    }

    html += '<tr>' +
      '<td>' + (startIdx + idx + 1) + '</td>' +
      '<td><code>' + erpEsc(it.item_code) + '</code></td>' +
      '<td title="' + erpEsc(it.description || '') + '">' + erpEsc(String(it.description || '—').substring(0, 60)) + '</td>' +
      '<td>' + erpEsc(it.category || '—') + '</td>' +
      '<td>' + erpEsc(it.location || '—') + '</td>' +
      '<td class="qty-cell ' + qtyClass + '">' + erpNum(onHand) + '</td>' +
      '<td>' + erpEsc(it.base_unit || '—') + '</td>' +
      '<td class="qty-cell">' + erpPeso(unitCost) + '</td>' +
      '<td class="value-cell">' + erpPeso(onHandCost) + '</td>' +
      '<td class="value-cell" style="color:#059669;" title="On-Hand ' + erpNum(onHand) + ' − Allocated ' + erpNum(allocQty) + '">' + erpPeso(availCost) + '</td>' +
      '<td class="value-cell" style="color:#d97706;" title="SOF Allocated ' + erpNum(allocQty) + ' × ' + erpPeso(unitCost) + '">' + (allocCost > 0 ? erpPeso(allocCost) : '—') + '</td>' +
      '<td style="text-align:center;">' + erpTurnoverBadge(onHand, it.ave_monthly_consumption) + '</td>' +
      '<td style="text-align:center;">' + erpInventoryRatioBadge(onHand, it.ave_monthly_consumption) + '</td>' +
      '<td style="text-align:center;">' + abcBadge + '</td>' +
      '<td style="text-align:center;">' + movBadge + '</td>' +
      '<td style="text-align:center;">' + statusBadge + '</td>' +
      '</tr>';
  });

  tbody.innerHTML = html;
}

// ─── Pager (Inventory Master) ───
function mdashRenderPager(total, pages, startIdx, endIdx) {
  var host = document.getElementById('mdashPager');
  if (!host) {
    var wrap = document.querySelector('.mdash-table-wrap');
    if (!wrap) return;
    host = document.createElement('div');
    host.id = 'mdashPager';
    host.className = 'mdash-pager';
    wrap.insertAdjacentElement('afterend', host);
  }
  var sizes = [100, 200, 500, 1000, 0];
  var sel = '<label class="mdash-pager-size">Rows per page ' +
    '<select onchange="mdashSetPageSize(this.value)">' +
    sizes.map(function(n) { return '<option value="' + n + '"' + (n === _mdash.pageSize ? ' selected' : '') + '>' + (n === 0 ? 'All' : n) + '</option>'; }).join('') +
    '</select></label>';
  var p = _mdash.page;
  var btn = function(label, target, disabled) {
    return '<button type="button" ' + (disabled ? 'disabled' : 'onclick="mdashGoPage(' + target + ')"') + '>' + label + '</button>';
  };
  host.innerHTML = sel +
    '<span class="mdash-pager-info">' + (total ? 'Page ' + p + ' of ' + pages : '') + '</span>' +
    '<span class="mdash-pager-btns">' +
      btn('« First', 1, p <= 1) + btn('‹ Prev', p - 1, p <= 1) +
      btn('Next ›', p + 1, p >= pages) + btn('Last »', pages, p >= pages) +
    '</span>';
}

window.mdashGoPage = function(n) {
  _mdash.page = Math.max(1, n);
  mdashRenderTable();
  var wrap = document.querySelector('.mdash-table-wrap');
  if (wrap) wrap.scrollTop = 0;
};

window.mdashSetPageSize = function(v) {
  _mdash.pageSize = parseInt(v, 10) || 0;
  _mdash.page = 1;
  mdashRenderTable();
};

// ═══════════════════════════════════════════════════════════
// SEARCH
// ═══════════════════════════════════════════════════════════
function mdashApplySearchFilter() {
  var inp = document.getElementById('mdashTableSearch');
  var term = ((inp && inp.value) || '').toLowerCase().trim();
  if (!term) {
    _mdash.filteredItems = _mdash.allItems.slice();
  } else {
    _mdash.filteredItems = _mdash.allItems.filter(function(it) {
      var code = String(it.item_code || '').toLowerCase();
      var desc = String(it.description || '').toLowerCase();
      return code.indexOf(term) !== -1 || desc.indexOf(term) !== -1;
    });
  }
}

function mdashOnSearchInput() {
  clearTimeout(_mdash.searchTimer);
  _mdash.searchTimer = setTimeout(function() {
    mdashApplySearchFilter();
    _mdash.page = 1;
    mdashRenderTable();
  }, 300);
}

// ═══════════════════════════════════════════════════════════
// PERIOD LABEL + ACTIVE FILTER BAR (may "back" / clear)
// ═══════════════════════════════════════════════════════════
function mdashPeriodLabel() {
  var m = _mdash.filters.month;
  if (!m || m === 'all') return 'Last 30 days';
  var p = m.split('-');
  var names = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  return (names[parseInt(p[1], 10) - 1] || p[1]) + ' ' + p[0];
}

function mdashSetSibSub(el, text) {
  if (!el) return;
  var sub = el.nextElementSibling;
  if (sub && sub.classList && sub.classList.contains('mdash-kpi-sub')) sub.textContent = text;
}

function mdashRenderActiveFilters() {
  var host = document.getElementById('mdashActiveFilters');
  if (!host) {
    var bar = document.querySelector('.mdash-filters');
    if (!bar) return;
    host = document.createElement('div');
    host.id = 'mdashActiveFilters';
    host.className = 'mdash-af';
    bar.insertAdjacentElement('afterend', host);
  }
  var f = _mdash.filters;
  var chips = [];
  function chip(label, value, key) {
    return '<span class="mdash-af-chip">' + erpEsc(label) + ': <b>' + erpEsc(value) + '</b>' +
      '<button type="button" title="Alisin ang filter na ito" onclick="mdashClearFilter(\'' + key + '\')">&times;</button></span>';
  }
  if (f.category)   chips.push(chip('Category', f.category, 'category'));
  if (f.stockClass) chips.push(chip('Stock class', f.stockClass, 'stockClass'));
  if (f.location)   chips.push(chip('Location', f.location, 'location'));
  var monthOn = f.month && f.month !== 'all';
  if (monthOn)      chips.push(chip('Period', mdashPeriodLabel(), 'month'));

  if (!chips.length) { host.innerHTML = ''; host.style.display = 'none'; return; }

  host.style.display = 'flex';
  host.innerHTML =
    '<span class="mdash-af-label"><i class="bi bi-funnel-fill"></i> Active filters</span>' + chips.join('') +
    '<button type="button" class="mdash-af-clear" onclick="mdashClearFilter(\'all\')"><i class="bi bi-arrow-counterclockwise me-1"></i>Clear all</button>' +
    (monthOn ? '<div class="mdash-af-note">Ang mga <b>transaction</b> (MRR, MRIF, turnover, issued/received lists at daily chart) ay <b>' + erpEsc(mdashPeriodLabel()) + ' lang</b>. ' +
      'Ang stock value, replenishment at out-of-stock ay <b>live balances ngayon</b>, hindi month-end.</div>' : '');
}

window.mdashClearFilter = function(key) {
  var map = { category: ['mdashFilterCategory', ''], stockClass: ['mdashFilterStockClass', ''],
              location: ['mdashFilterLocation', ''], month: ['mdashFilterMonth', 'all'] };
  var keys = key === 'all' ? Object.keys(map) : [key];
  keys.forEach(function(k) {
    var el = document.getElementById(map[k][0]);
    if (el) el.value = map[k][1];
  });
  mdashOnFilterChange();
};

function mdashInjectStyles() {
  if (document.getElementById('mdashExtraCss')) return;
  var st = document.createElement('style');
  st.id = 'mdashExtraCss';
  st.textContent =
    '.mdash-af{display:none;flex-wrap:wrap;align-items:center;gap:8px;margin:-4px 0 16px;padding:10px 14px;background:#fff7ed;border:1px solid #fed7aa;border-radius:12px}' +
    '.mdash-af-label{font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#9a3412}' +
    '.mdash-af-chip{display:inline-flex;align-items:center;gap:6px;background:#fff;border:1px solid #fdba74;border-radius:999px;padding:3px 5px 3px 12px;font-size:.8rem;color:#431407}' +
    '.mdash-af-chip button{border:0;background:#fed7aa;color:#9a3412;width:20px;height:20px;border-radius:50%;line-height:1;cursor:pointer;font-size:14px;padding:0}' +
    '.mdash-af-chip button:hover{background:#fb923c;color:#fff}' +
    '.mdash-af-clear{margin-left:auto;border:1px solid #fb923c;background:#fff;color:#c2410c;border-radius:8px;padding:4px 12px;font-size:.8rem;font-weight:600;cursor:pointer}' +
    '.mdash-af-clear:hover{background:#fb923c;color:#fff}' +
    '.mdash-af-note{flex-basis:100%;font-size:.78rem;color:#7c2d12}' +
    '.mdash-pager{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;justify-content:space-between;padding:12px 16px;border-top:1px solid #e2e8f0;font-size:.82rem;color:#475569}' +
    '.mdash-pager select{margin-left:6px;border:1px solid #cbd5e1;border-radius:8px;padding:3px 8px;font-size:.82rem}' +
    '.mdash-pager-btns{display:inline-flex;gap:6px}' +
    '.mdash-pager button{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:4px 12px;font-size:.8rem;font-weight:600;color:#1e3a5f;cursor:pointer}' +
    '.mdash-pager button:hover:not(:disabled){background:#1e3a5f;color:#fff;border-color:#1e3a5f}' +
    '.mdash-pager button:disabled{opacity:.4;cursor:not-allowed}';
  document.head.appendChild(st);
}

// ═══════════════════════════════════════════════════════════
// FILTER CHANGE
// ═══════════════════════════════════════════════════════════
function mdashOnFilterChange() {
  _mdash.filters.month = document.getElementById('mdashFilterMonth').value;
  _mdash.filters.category = document.getElementById('mdashFilterCategory').value;
  _mdash.filters.stockClass = document.getElementById('mdashFilterStockClass').value;
  _mdash.filters.location = document.getElementById('mdashFilterLocation').value;

  console.log('[Dashboard] Filters changed:', _mdash.filters);
  _mdash.page = 1;
  mdashRenderActiveFilters();
  mdashLoad();
}

// ═══════════════════════════════════════════════════════════
// REFRESH
// ═══════════════════════════════════════════════════════════
function mdashRefresh() {
  erpShowToast('Refreshing dashboard...', 'info');

  // Clear cache
  _dashboardCache = { data: null, timestamp: 0, ttl: 0 };
  if (window._xd) { _xd.ledger = null; }

  mdashLoad().then(function() {
    mdashCheckHealth();
    erpShowToast('✅ Dashboard refreshed', 'success');
  });
}

// ═══════════════════════════════════════════════════════════
// AUTO REFRESH
// ═══════════════════════════════════════════════════════════
function mdashStartAutoRefresh() {
  if (_mdash.refreshTimer) clearInterval(_mdash.refreshTimer);
  _mdash.refreshTimer = setInterval(function() {
    if (!document.hidden) {
      console.log('[Dashboard] Auto-refresh triggered');
      mdashLoad();
    }
  }, _mdash.REFRESH_INTERVAL);
}

// ═══════════════════════════════════════════════════════════
// EXPORT CSV
// ═══════════════════════════════════════════════════════════
function mdashExportCSV() {
  if (_mdash.filteredItems.length === 0) {
    erpShowToast('No data to export', 'warning');
    return;
  }

  var headers = [
    'Item Code', 'Description', 'Category', 'Location', 'Unit',
    'On-Hand', 'Unit Cost', 'On-Hand Cost', 'SOF Allocated Qty', 'Available Cost', 'Allocated Cost', 'Ave Monthly Consumption', 'Turnover (x/year)', 'Inventory Ratio (days)', 'ABC', 'Movement', 'Stock Class'
  ];

  var rows = _mdash.filteredItems.map(function(it) {
    return [
      it.item_code || '',
      it.description || '',
      it.category || '',
      it.location || '',
      it.base_unit || '',
      Number(it.on_hand || 0),
      Number(it.unit_cost || 0),
      Number(it.on_hand_cost || 0),
      mdashAllocQty(it),
      Number(it.on_hand_cost || 0) - mdashAllocQty(it) * Number(it.unit_cost || 0),
      mdashAllocQty(it) * Number(it.unit_cost || 0),
      Number(it.ave_monthly_consumption || 0),
      (function() { var t = erpItemTurnover(it.on_hand, it.ave_monthly_consumption); return t.ratio === null ? '' : Number(t.ratio.toFixed(2)); })(),
      (function() { var t = erpItemTurnover(it.on_hand, it.ave_monthly_consumption); return t.days === null ? '' : Math.round(t.days); })(),
      it.abc_classification || '',
      it.inventory_movement || '',
      it.stock_classification || ''
    ];
  });

  var csv = headers.map(_mdashCsvEsc).join(',') + '\n';
  rows.forEach(function(row) {
    csv += row.map(_mdashCsvEsc).join(',') + '\n';
  });

  var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  var link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'Management_Dashboard_' + new Date().toISOString().slice(0, 10) + '.csv';
  link.click();

  erpShowToast('✅ Exported ' + rows.length + ' items', 'success');
}

function _mdashCsvEsc(val) {
  if (val === null || val === undefined) return '';
  var s = String(val);
  if (s.indexOf(',') !== -1 || s.indexOf('"') !== -1 || s.indexOf('\n') !== -1) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

// ═══════════════════════════════════════════════════════════
// LOADING / ERROR STATE
// ═══════════════════════════════════════════════════════════
function mdashShowLoading() {
  var ids = ['mdashKpiTotalItems', 'mdashKpiValue', 'mdashKpiAccuracy', 'mdashKpiTurnover', 'mdashKpiInvRatio',
             'mdashKpiMrr', 'mdashKpiMrif', 'mdashKpiReplenish', 'mdashKpiOutOfStock', 'mdashKpiBeg'];
  ids.forEach(function(id) {
    var el = document.getElementById(id);
    if (el) el.textContent = '...';
  });
}

function mdashShowError(msg) {
  erpShowToast('Dashboard error: ' + msg, 'danger');
}

// ═══════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════
function erpNum(n) {
  if (n === null || n === undefined || isNaN(n)) return '0';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function erpPeso(n) {
  if (n === null || n === undefined || isNaN(n)) return '₱0';
  return '₱' + Number(n).toLocaleString('en-PH', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  });
}

function erpEsc(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function erpShowToast(msg, type) {
  var toastEl = document.getElementById('erpToast');
  if (!toastEl) { console.log('[Toast]', type, msg); return; }
  document.getElementById('erpToastBody').textContent = msg;
  bootstrap.Toast.getOrCreateInstance(toastEl, { delay: 3000 }).show();
}

// Pause auto-refresh when tab hidden
document.addEventListener('visibilitychange', function() {
  if (document.hidden) {
    if (_mdash.refreshTimer) {
      clearInterval(_mdash.refreshTimer);
      _mdash.refreshTimer = null;
    }
  } else {
    mdashStartAutoRefresh();
  }
});

// ═══════════════════════════════════════════════════════════
// ✅ REPLENISHMENT WIDGET
// ═══════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════
// STD-ONLY REPLENISHMENT (card + widget)
// Ang listahan ng "below buffer" ay galing pa rin sa database (erp_v_reorder_list),
// pero STD lang ang binibilang (Active Mo ≥ ERP_STD_MIN_MONTHS — tingnan ang erp-config.js).
// Ang PROJ (project stock) ay hindi isinasama dahil hindi naman nire-replenish.
// Halaga = (buffer − on-hand) × unit cost, para sa mga item na below buffer.
// ═══════════════════════════════════════════════════════════
var _mdashRep = { rows: null, items: null, at: 0, pending: null };

async function mdashLoadRepData(force) {
  if (!force && _mdashRep.rows && _mdashRep.items && Date.now() - _mdashRep.at < 60000) return _mdashRep;
  if (_mdashRep.pending) return _mdashRep.pending;     // iisang request kahit sabay tawag ng card at widget
  _mdashRep.pending = (async function() {
    try {
      var res = await Promise.all([
        erpFetch('erp_v_reorder_list', 'select=item_code,urgency,on_hand,buffer_stock&limit=5000'),
        erpFetchAll('erp_items', 'select=item_code,description,base_unit,category,location,stock_classification,unit_cost,on_hand,buffer_stock,active_consumption_months&is_active=eq.true&is_deleted=eq.false&is_deprecated_2026=eq.false&asset_type=is.null')
      ]);
      _mdashRep.rows = res[0] || [];
      _mdashRep.items = res[1] || [];
      _mdashRep.at = Date.now();
      return _mdashRep;
    } finally { _mdashRep.pending = null; }
  })();
  return _mdashRep.pending;
}

function mdashCalcRep(filters) {
  var map = {};
  (_mdashRep.items || []).forEach(function(it) { map[it.item_code] = it; });
  var out = { std: { count: 0, value: 0, critical: 0, urgent: 0 }, proj: { count: 0, value: 0 } };
  (_mdashRep.rows || []).forEach(function(r) {
    var it = map[r.item_code];
    if (!it) return;                                   // deactivated / wala sa active items
    if (filters) {
      if (filters.category && it.category !== filters.category) return;
      if (filters.location && it.location !== filters.location) return;
      if (filters.stockClass && it.stock_classification !== filters.stockClass) return;
    }
    var oh = Number(r.on_hand != null ? r.on_hand : it.on_hand || 0);
    var buf = Number(r.buffer_stock != null ? r.buffer_stock : it.buffer_stock || 0);
    var value = Math.max(buf - oh, 0) * Number(it.unit_cost || 0);
    var bucket = erpItemClass(it.active_consumption_months) === 'STD' ? out.std : out.proj;
    bucket.count++; bucket.value += value;
    if (bucket === out.std) {
      var u = String(r.urgency || '').toUpperCase();
      if (u === 'CRITICAL') out.std.critical++;
      else if (u === 'URGENT') out.std.urgent++;
    }
  });
  return out;
}

// ═══════════════════════════════════════════════════════════
// OUT OF STOCK — STD lang sa card. Click ang card para makita ang listahan;
// may tab na STD / PROJ / All kung kailangang ipakita ang project items.
// ═══════════════════════════════════════════════════════════
var _mdashOos = { std: [], proj: [], tab: 'STD', q: '' };

async function mdashRenderOosCard(s) {
  var el = document.getElementById('mdashKpiOutOfStock');
  if (!el) return;
  var card = el.parentElement;
  try {
    await mdashLoadRepData();
    var f = _mdash.filters || {}, std = [], proj = [];
    (_mdashRep.items || []).forEach(function(it) {
      if (f.category && it.category !== f.category) return;
      if (f.location && it.location !== f.location) return;
      if (f.stockClass && it.stock_classification !== f.stockClass) return;
      if (Number(it.on_hand || 0) > 0) return;
      (erpItemClass(it.active_consumption_months) === 'STD' ? std : proj).push(it);
    });
    _mdashOos.std = std; _mdashOos.proj = proj;
    animateValue(el, 0, std.length, 1000, false);
    mdashSetSibSub(el, 'STD items with zero stock · as of now' + (proj.length ? ' · +' + proj.length.toLocaleString() + ' PROJ hidden' : ''));
    card.classList.toggle('alert-pulse', std.length > 0);
    card.setAttribute('title', 'Click to see the list (STD / PROJ)');
  } catch (e) {
    console.warn('[Dashboard] STD out-of-stock unavailable, using database numbers:', e.message);
    animateValue(el, 0, s.out_of_stock_count || 0, 1000, false);
    mdashSetSibSub(el, 'Zero on-hand items · as of now');
  }
}

function mdashOosRows() {
  var t = _mdashOos.tab, rows = t === 'STD' ? _mdashOos.std : t === 'PROJ' ? _mdashOos.proj : _mdashOos.std.concat(_mdashOos.proj);
  var q = (_mdashOos.q || '').trim().toLowerCase();
  if (q) rows = rows.filter(function(it) { return ((it.item_code || '') + ' ' + (it.description || '')).toLowerCase().indexOf(q) !== -1; });
  return rows.slice().sort(function(a, b) { return String(a.item_code).localeCompare(String(b.item_code)); });
}

function mdashShowOosList(tab) {
  _mdashOos.tab = tab || 'STD'; _mdashOos.q = '';
  mdashOpenInfoModal('mdashOosModal', 'Out of Stock items', 'bi-x-circle-fill', '<div id="mdashOosBody"></div>');
  mdashOosShell();
}
function mdashOosSetTab(t) { _mdashOos.tab = t; mdashOosShell(); }
function mdashOosSearch(v) { _mdashOos.q = v; mdashOosTable(); }

function mdashOosShell() {
  var host = document.getElementById('mdashOosBody'); if (!host) return;
  var n = { STD: _mdashOos.std.length, PROJ: _mdashOos.proj.length };
  function tab(k, label, cnt) {
    var on = _mdashOos.tab === k;
    return '<button type="button" onclick="mdashOosSetTab(\'' + k + '\')" style="border:1px solid ' + (on ? '#1e3a5f' : '#cbd5e1') + ';background:' + (on ? '#1e3a5f' : '#fff') + ';color:' + (on ? '#fff' : '#334155') +
      ';padding:5px 14px;border-radius:999px;font-weight:700;font-size:.8rem;cursor:pointer;">' + label + ' <span style="opacity:.75">' + cnt.toLocaleString() + '</span></button>';
  }
  host.innerHTML =
    '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;">' +
      tab('STD', 'STD (standard)', n.STD) + tab('PROJ', 'PROJ (project)', n.PROJ) + tab('ALL', 'All', n.STD + n.PROJ) +
      '<input type="text" class="form-control form-control-sm" style="max-width:240px;margin-left:auto;" placeholder="Search code or description..." value="' + erpEsc(_mdashOos.q) + '" oninput="mdashOosSearch(this.value)">' +
      '<button type="button" class="btn btn-sm btn-outline-secondary" onclick="mdashOosExport()"><i class="bi bi-download"></i> CSV</button>' +
    '</div>' +
    '<div class="to-note" style="margin:0 0 8px;">STD = items with enough active months of usage (regular stock). PROJ = project stock, not replenished — hidden from the card.</div>' +
    '<div id="mdashOosTable"></div>';
  mdashOosTable();
}

function mdashOosTable() {
  var host = document.getElementById('mdashOosTable'); if (!host) return;
  var rows = mdashOosRows(), MAX = 300;
  if (!rows.length) { host.innerHTML = '<div class="text-center text-muted py-4">No items.</div>'; return; }
  var html = '<div style="max-height:55vh;overflow:auto;"><table class="table table-sm align-middle" style="font-size:.82rem;"><thead style="position:sticky;top:0;background:#f1f5f9;"><tr>' +
    '<th>Item Code</th><th>Description</th><th>Category</th><th>Location</th><th>Class</th><th class="text-end">Buffer</th><th class="text-end">Unit Cost</th></tr></thead><tbody>';
  rows.slice(0, MAX).forEach(function(it) {
    var cls = erpItemClass(it.active_consumption_months);
    html += '<tr><td><code>' + erpEsc(it.item_code) + '</code></td><td>' + erpEsc(it.description || '') + '</td><td>' + erpEsc(it.category || '') + '</td><td>' + erpEsc(it.location || '') + '</td>' +
      '<td><span class="badge" style="background:' + (cls === 'STD' ? '#d1fae5;color:#065f46' : '#fef3c7;color:#92400e') + '">' + cls + '</span></td>' +
      '<td class="text-end">' + (Number(it.buffer_stock) > 0 ? Number(it.buffer_stock).toLocaleString() : '—') + '</td><td class="text-end">' + mdashPesoFmt(Number(it.unit_cost || 0)) + '</td></tr>';
  });
  html += '</tbody></table></div><div class="to-note">Showing ' + Math.min(MAX, rows.length).toLocaleString() + ' of ' + rows.length.toLocaleString() + (rows.length > MAX ? ' — gamitin ang search o CSV para sa buong listahan' : '') + '</div>';
  host.innerHTML = html;
}

function mdashOosExport() {
  var rows = mdashOosRows(); if (!rows.length) return;
  var csv = '\uFEFF' + ['Item Code', 'Description', 'Category', 'Location', 'Class', 'On-Hand', 'Buffer', 'Unit Cost', 'Unit'].map(_mdashCsvEsc).join(',') + '\n';
  rows.forEach(function(it) {
    csv += [it.item_code, it.description, it.category, it.location, erpItemClass(it.active_consumption_months), it.on_hand, it.buffer_stock, it.unit_cost, it.base_unit].map(_mdashCsvEsc).join(',') + '\n';
  });
  var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  a.download = 'Out_of_Stock_' + _mdashOos.tab + '_' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
}

// ═══════════════════════════════════════════════════════════
// BEGINNING INVENTORY (Nov 1, 2026 = closing ng October)
// Beginning qty ng bawat item = On-Hand ngayon − (net ng lahat ng ledger movement mula Nov 1).
// Halaga = qty × kasalukuyang unit cost. Click ang card para sa breakdown at bridge papuntang kasalukuyang inventory.
// Palitan ang MDASH_BEG_DATE kung ibang buwan ang gusto.
// ═══════════════════════════════════════════════════════════
var MDASH_BEG_DATE = '2026-11-01';
var MDASH_BEG_LABEL = 'Nov 1, 2026';
var _mdashBeg = { raw: null, at: 0, pending: null, calc: null, tab: 'CAT', q: '' };

function mdashBegType(tx) {
  var t = (String(tx.transaction_type || '') + ' ' + String(tx.reference_doc || '')).toUpperCase();
  if (t.indexOf('MRIF') > -1) return 'MRIF';
  if (t.indexOf('MRR') > -1) return 'MRR';
  if (t.indexOf('MRS') > -1) return 'MRS';
  if (t.indexOf('ADJ') > -1) return 'ADJ';
  return 'OTHER';
}
function mdashSigned(v) { return (v > 0.005 ? '+' : v < -0.005 ? '−' : '') + mdashPesoFmt(Math.abs(v)); }

async function mdashLoadBegData(force) {
  if (!force && _mdashBeg.raw && Date.now() - _mdashBeg.at < 300000) return _mdashBeg.raw;
  if (_mdashBeg.pending) return _mdashBeg.pending;
  _mdashBeg.pending = (async function() {
    try {
      var res = await Promise.all([
        mdashLoadRepData(),
        erpFetchAll('erp_stock_ledger', 'select=item_code,transaction_type,reference_doc,qty_in,qty_out' +
          '&transaction_date=gte.' + encodeURIComponent(MDASH_BEG_DATE + 'T00:00:00') + '&order=transaction_date.asc,item_code.asc,reference_doc.asc')
      ]);
      _mdashBeg.raw = res[1] || []; _mdashBeg.at = Date.now();
      return _mdashBeg.raw;
    } finally { _mdashBeg.pending = null; }
  })();
  return _mdashBeg.pending;
}

function mdashCalcBeg() {
  var f = _mdash.filters || {}, items = _mdashRep.items || [], by = {}, net = {};
  function pass(it) {
    return !((f.category && it.category !== f.category) || (f.location && it.location !== f.location) || (f.stockClass && it.stock_classification !== f.stockClass));
  }
  items.forEach(function(it) { by[it.item_code] = it; });
  var br = { MRR: 0, MRS: 0, MRIF: 0, ADJ: 0, OTHER: 0 }, tx = 0;
  (_mdashBeg.raw || []).forEach(function(r) {
    var it = by[r.item_code]; if (!it || !pass(it)) return;
    var q = Number(r.qty_in || 0) - Number(r.qty_out || 0);
    net[r.item_code] = (net[r.item_code] || 0) + q;
    br[mdashBegType(r)] += q * Number(it.unit_cost || 0); tx++;
  });
  var rows = [], begTotal = 0, nowTotal = 0, nBeg = 0;
  items.forEach(function(it) {
    if (!pass(it)) return;
    var now = Number(it.on_hand || 0), open = now - (net[it.item_code] || 0), cost = Number(it.unit_cost || 0);
    if (!open && !now) return;
    var r = { code: it.item_code, desc: it.description || '', cat: it.category || 'Uncategorized', cls: erpItemClass(it.active_consumption_months), unit: it.base_unit || '',
      cost: cost, openQty: open, nowQty: now, begVal: open * cost, nowVal: now * cost };
    begTotal += r.begVal; nowTotal += r.nowVal; if (open > 0) nBeg++;
    rows.push(r);
  });
  return { rows: rows, begTotal: begTotal, nowTotal: nowTotal, nBeg: nBeg, bridge: br, tx: tx };
}

async function mdashRenderBegCard() {
  var el = document.getElementById('mdashKpiBeg'); if (!el) return;
  var dEl = document.getElementById('mdashBegDelta');
  try {
    await mdashLoadBegData();
    var c = _mdashBeg.calc = mdashCalcBeg();
    animateValue(el, 0, c.begTotal, 1200, true);
    mdashSetSibSub(el, 'As of ' + MDASH_BEG_LABEL + ' · closing of previous month');
    if (dEl) {
      var d = c.nowTotal - c.begTotal, pct = c.begTotal ? Math.abs(d / c.begTotal * 100) : 0;
      dEl.className = 'mdash-kpi-delta ' + (d >= 0 ? 'up' : 'down');
      dEl.textContent = (d >= 0 ? '▲ ' : '▼ ') + pct.toFixed(1) + '% to now';
      dEl.style.display = '';
    }
  } catch (e) {
    console.warn('[Dashboard] Beginning inventory unavailable:', e.message);
    el.textContent = '—'; mdashSetSibSub(el, 'Unavailable — ledger not loaded');
  }
}

function mdashShowBegInfo() {
  var c = _mdashBeg.calc;
  if (!c) { erpShowToast('Beginning inventory is still loading…', 'info'); return; }
  var d = c.nowTotal - c.begTotal, b = c.bridge;
  var adjOther = b.ADJ + b.OTHER;
  function line(lbl, v, strong, col) {
    return '<tr' + (strong ? ' style="font-weight:800;background:#f1f5f9;"' : '') + '><td>' + lbl + '</td><td class="text-end"' + (col ? ' style="color:' + col + '"' : '') + '>' + (strong ? mdashPesoFmt(v) : mdashSigned(v)) + '</td></tr>';
  }
  var html =
    '<div class="to-big">' +
      '<div><div class="l">Beginning · ' + MDASH_BEG_LABEL + '</div><div class="n">' + mdashPesoFmt(c.begTotal) + '</div><div class="to-note">' + c.nBeg.toLocaleString() + ' items with stock</div></div>' +
      '<div><div class="l">Inventory now</div><div class="n">' + mdashPesoFmt(c.nowTotal) + '</div><div class="to-note">as of now</div></div>' +
      '<div><div class="l">Change</div><div class="n" style="color:' + (d >= 0 ? '#166534' : '#b91c1c') + '">' + mdashSigned(d) + '</div><div class="to-note">' + (c.begTotal ? (d / c.begTotal * 100).toFixed(1) + '%' : '—') + ' since ' + MDASH_BEG_LABEL + '</div></div>' +
    '</div>' +
    '<div class="to-sec"><h6>How it got from then to now</h6><table class="table table-sm" style="max-width:520px;font-size:.85rem;"><tbody>' +
      line('Beginning inventory (' + MDASH_BEG_LABEL + ')', c.begTotal, true) +
      line('+ Received (MRR)', b.MRR, false, '#166534') + line('+ Returned to stock (MRS)', b.MRS, false, '#166534') +
      line('− Issued (MRIF)', b.MRIF, false, '#b91c1c') + line('± Adjustments / other', adjOther, false) +
      line('Inventory now', c.nowTotal, true) +
    '</tbody></table><div class="to-note">' + c.tx.toLocaleString() + ' ledger transactions since ' + MDASH_BEG_LABEL + '. Values use the current unit cost of each item, so a price update changes the figure.</div></div>' +
    '<div class="to-sec"><div id="mdashBegTabs"></div><div id="mdashBegList"></div></div>';
  _mdashBeg.tab = 'CAT'; _mdashBeg.q = '';
  mdashOpenInfoModal('mdashBegModal', 'Beginning Inventory · ' + MDASH_BEG_LABEL, 'bi-archive-fill', html);
  mdashBegRender();
}
function mdashBegTab(t) { _mdashBeg.tab = t; mdashBegRender(); }
function mdashBegSearch(v) { _mdashBeg.q = v; mdashBegList(); }

function mdashBegRender() {
  var host = document.getElementById('mdashBegTabs'); if (!host) return;
  function tab(k, label) {
    var on = _mdashBeg.tab === k;
    return '<button type="button" onclick="mdashBegTab(\'' + k + '\')" style="border:1px solid ' + (on ? '#1e3a5f' : '#cbd5e1') + ';background:' + (on ? '#1e3a5f' : '#fff') + ';color:' + (on ? '#fff' : '#334155') + ';padding:5px 14px;border-radius:999px;font-weight:700;font-size:.8rem;cursor:pointer;">' + label + '</button>';
  }
  host.innerHTML = '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;">' + tab('CAT', 'By category') + tab('CLS', 'STD vs PROJ') + tab('ITEM', 'By item') +
    (_mdashBeg.tab === 'ITEM' ? '<input type="text" class="form-control form-control-sm" style="max-width:240px;margin-left:auto;" placeholder="Search code or description..." value="' + erpEsc(_mdashBeg.q) + '" oninput="mdashBegSearch(this.value)">' : '') +
    (_mdashBeg.tab === 'ITEM' ? '<button type="button" class="btn btn-sm btn-outline-secondary" onclick="mdashBegExport()"><i class="bi bi-download"></i> CSV</button>' : '') + '</div>';
  mdashBegList();
}

function mdashBegGroup(keyFn) {
  var g = {};
  (_mdashBeg.calc.rows || []).forEach(function(r) {
    var k = keyFn(r), o = g[k] || (g[k] = { k: k, n: 0, beg: 0, now: 0 });
    if (r.openQty > 0) o.n++; o.beg += r.begVal; o.now += r.nowVal;
  });
  return Object.keys(g).map(function(k) { return g[k]; }).sort(function(a, b) { return b.beg - a.beg; });
}

function mdashBegList() {
  var host = document.getElementById('mdashBegList'); if (!host || !_mdashBeg.calc) return;
  var c = _mdashBeg.calc, html;
  if (_mdashBeg.tab === 'ITEM') {
    var q = (_mdashBeg.q || '').trim().toLowerCase(), MAX = 200;
    var rows = c.rows.filter(function(r) { return !q || (r.code + ' ' + r.desc).toLowerCase().indexOf(q) !== -1; }).sort(function(a, b) { return b.begVal - a.begVal; });
    html = '<div style="max-height:45vh;overflow:auto;"><table class="table table-sm align-middle" style="font-size:.8rem;"><thead style="position:sticky;top:0;background:#f1f5f9;"><tr><th>Item Code</th><th>Description</th><th>Class</th><th class="text-end">Beg. Qty</th><th class="text-end">Qty Now</th><th class="text-end">Beg. Value</th><th class="text-end">Value Now</th></tr></thead><tbody>' +
      rows.slice(0, MAX).map(function(r) {
        return '<tr><td><code>' + erpEsc(r.code) + '</code></td><td>' + erpEsc(r.desc) + '</td><td>' + r.cls + '</td><td class="text-end">' + erpNum(r.openQty) + ' ' + erpEsc(r.unit) + '</td><td class="text-end">' + erpNum(r.nowQty) + '</td><td class="text-end fw-bold">' + mdashPesoFmt(r.begVal) + '</td><td class="text-end">' + mdashPesoFmt(r.nowVal) + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="to-note">Showing ' + Math.min(MAX, rows.length).toLocaleString() + ' of ' + rows.length.toLocaleString() + ' (highest beginning value first) — CSV has the full list.</div>';
  } else {
    var grp = _mdashBeg.tab === 'CLS' ? mdashBegGroup(function(r) { return r.cls === 'STD' ? 'STD (standard)' : 'PROJ (project)'; }) : mdashBegGroup(function(r) { return r.cat; });
    html = '<table class="table table-sm align-middle" style="font-size:.85rem;"><thead style="background:#f1f5f9;"><tr><th>' + (_mdashBeg.tab === 'CLS' ? 'Class' : 'Category') + '</th><th class="text-end">Items</th><th class="text-end">Beginning</th><th class="text-end">Now</th><th class="text-end">Change</th><th class="text-end">%</th></tr></thead><tbody>' +
      grp.map(function(o) {
        var d = o.now - o.beg;
        return '<tr><td>' + erpEsc(o.k) + '</td><td class="text-end">' + o.n.toLocaleString() + '</td><td class="text-end fw-bold">' + mdashPesoFmt(o.beg) + '</td><td class="text-end">' + mdashPesoFmt(o.now) + '</td><td class="text-end" style="color:' + (d >= 0 ? '#166534' : '#b91c1c') + '">' + mdashSigned(d) + '</td><td class="text-end">' + (o.beg ? (d / o.beg * 100).toFixed(1) + '%' : '—') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  host.innerHTML = html;
}

function mdashBegExport() {
  var c = _mdashBeg.calc; if (!c) return;
  var csv = '\uFEFF' + ['Item Code', 'Description', 'Category', 'Class', 'Unit', 'Unit Cost', 'Beginning Qty (' + MDASH_BEG_LABEL + ')', 'Qty Now', 'Beginning Value', 'Value Now', 'Change'].map(_mdashCsvEsc).join(',') + '\n';
  c.rows.slice().sort(function(a, b) { return b.begVal - a.begVal; }).forEach(function(r) {
    csv += [r.code, r.desc, r.cat, r.cls, r.unit, r.cost, r.openQty, r.nowQty, r.begVal.toFixed(2), r.nowVal.toFixed(2), (r.nowVal - r.begVal).toFixed(2)].map(_mdashCsvEsc).join(',') + '\n';
  });
  var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  a.download = 'Beginning_Inventory_' + MDASH_BEG_DATE + '.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
}

async function mdashRenderReplenishCard(s) {
  var elRep = document.getElementById('mdashKpiReplenish');
  var elSub = document.getElementById('mdashKpiReplenishSub');
  if (!elRep || !elSub) return;
  try {
    await mdashLoadRepData();
    var c = mdashCalcRep({
      category: _mdash.filters.category || null,
      location: _mdash.filters.location || null,
      stockClass: _mdash.filters.stockClass || null
    });
    animateValue(elRep, 0, c.std.value, 1200, true);
    elSub.textContent = c.std.count + ' STD items below buffer · as of now';
    elSub.title = c.proj.count + ' PROJ (project stock, fewer than ' + ERP_STD_MIN_MONTHS + ' active months) are not counted' +
      ' — about ₱' + Math.round(c.proj.value).toLocaleString();
    console.log('[Dashboard] Replenishment STD:', c.std.count, '/ PROJ excluded:', c.proj.count,
      '| all-class value (computed): ₱' + Math.round(c.std.value + c.proj.value).toLocaleString(),
      '| database value: ₱' + Math.round(Number(s.replenishment_value || 0)).toLocaleString());
  } catch (e) {
    console.warn('[Dashboard] STD replenishment unavailable, using database numbers:', e.message);
    animateValue(elRep, 0, s.replenishment_value || 0, 1200, true);
    elSub.textContent = (s.replenishment_count || 0) + ' items below buffer · as of now';
  }
}

async function loadReplenishmentWidget() {
  try {
    await mdashLoadRepData();
    var c = mdashCalcRep(null);                          // widget = lahat ng STD, hindi sumusunod sa filters sa taas
    if (c.std.count === 0) {
      document.getElementById('replenishmentWidget').style.display = 'none';
      return;
    }
    document.getElementById('replenishmentTotal').textContent = c.std.count.toLocaleString();
    document.getElementById('replenishmentCritical').textContent = c.std.critical + ' critical';
    document.getElementById('replenishmentUrgent').textContent = c.std.urgent + ' urgent';
    var note = document.getElementById('replenishmentNote');
    if (note) note.textContent = c.proj.count ? c.proj.count + ' PROJ item' + (c.proj.count === 1 ? '' : 's') + ' not counted' : '';
    document.getElementById('replenishmentWidget').style.display = 'block';
  } catch(e) {
    console.warn('[Replenishment Widget]', e.message);
  }
}

// Call after dashboard loads
setTimeout(loadReplenishmentWidget, 1500);

console.log('✅ management-dashboard.js loaded');


// ═══════════════════════════════════════════════════════════
// TURNOVER RATIO — card + plain-English explainer
// Bands are rules of thumb. Adjust with management to match company targets.
// ═══════════════════════════════════════════════════════════
var MDASH_TURNOVER_BANDS = window.ERP_TURNOVER_BANDS || [
  { max: 2,        label: 'Very slow', cls: 'danger', meaning: 'Stock sits in the warehouse for most of the year. A lot of cash is tied up.' },
  { max: 4,        label: 'Slow',      cls: 'warn',   meaning: 'Stock moves, but slowly. There is room to reduce over-stocking.' },
  { max: 8,        label: 'Healthy',   cls: 'ok',     meaning: 'Stock moves at a good pace for a manufacturing operation.' },
  { max: Infinity, label: 'Fast',      cls: 'fast',   meaning: 'Stock moves very quickly. Check that buffers are enough to avoid stock-outs.' }
];

function mdashTurnoverBand(v) {
  for (var i = 0; i < MDASH_TURNOVER_BANDS.length; i++) if (v < MDASH_TURNOVER_BANDS[i].max) return { i: i, b: MDASH_TURNOVER_BANDS[i] };
  return { i: 3, b: MDASH_TURNOVER_BANDS[3] };
}

// ── Complete monthly history (legacy sheet Jan–Oct 2026 + live system data) — read-only, from erp_v_monthly_totals.
// Average per COMPLETE calendar month since Jan 2026 (current month excluded). Follows the dashboard category filter.
// Location / stock-class filters are not available in the history, so they do not apply to these two variables.
function mdashHistVars() {
  var rows = _mdash.histRows;
  if (!rows) return { issuedMo: 0, receivedMo: 0, months: 0 };
  var now = new Date(), y = 2026, m = 1, n = 0;
  while (y < now.getFullYear() || (y === now.getFullYear() && m < now.getMonth() + 1)) { n++; m++; if (m > 12) { m = 1; y++; } }
  var cutoff = now.getFullYear() + '-' + (now.getMonth() + 1 < 10 ? '0' : '') + (now.getMonth() + 1);
  var cat = _mdash.filters.category, a = 0, b = 0;
  rows.forEach(function(r) {
    if (String(r.month_start).slice(0, 7) >= cutoff) return;
    if (cat && r.category !== cat) return;
    a += Number(r.mrif_value || 0); b += Number(r.mrr_value || 0);
  });
  return { issuedMo: n ? a / n : 0, receivedMo: n ? b / n : 0, months: n };
}
async function mdashLoadHistory() {
  try {
    _mdash.histRows = await erpFetchAll('erp_v_monthly_totals', 'select=month_start,category,mrif_value,mrr_value&order=month_start.asc,category.asc');
  } catch (e) {
    console.warn('[Dashboard] monthly history unavailable (run erp-history-setup.sql)', e);
    _mdash.histRows = null; return;
  }
  window.dispatchEvent(new CustomEvent('erp-ratio-changed'));   // re-render cards that use the history variables
}
window.mdashHistVars = mdashHistVars;


// ── Plain-language helpers for management (no changes to any data) ──
function mdashGoLiveNote(f) {
  if (!f || !f.preGoLive) return '';
  return '<b>Heads up:</b> the selected period starts before the system went live (Nov 1, 2026). The system formula only sees stock-ledger movements from Nov 1, so this number is <b>understated</b>. ' +
    'For a fair figure choose <b>“Average monthly issuance × 12 ÷ Inventory — complete history”</b> in Ratio Settings.';
}
// How stock cover is spread across items (months = On-Hand ÷ average monthly usage — same as the Google Sheet)
function mdashCoverStats() {
  var items = _mdash.allItems || [];
  var defs = [ { k: 'u1', label: 'Up to 1 month', max: 1 }, { k: 'u3', label: '1 – 3 months', max: 3 }, { k: 'u6', label: '3 – 6 months', max: 6 }, { k: 'u12', label: '6 – 12 months', max: 12 }, { k: 'o12', label: 'More than 12 months', max: Infinity }, { k: 'nu', label: 'No recorded usage', max: null } ];
  var b = defs.map(function(d) { return { label: d.label, max: d.max, n: 0, v: 0 }; }), tot = 0, totN = 0, ratios = [];
  items.forEach(function(it) {
    var oh = Number(it.on_hand || 0); if (!(oh > 0)) return;
    var val = Number(it.on_hand_cost != null ? it.on_hand_cost : oh * Number(it.unit_cost || 0)) || 0, ave = Number(it.ave_monthly_consumption || 0);
    tot += val; totN++;
    if (!(ave > 0)) { b[5].n++; b[5].v += val; return; }
    var mo = oh / ave; ratios.push(mo);
    for (var i = 0; i < 5; i++) { if (mo <= b[i].max) { b[i].n++; b[i].v += val; break; } }
  });
  ratios.sort(function(x, y) { return x - y; });
  return { bands: b, totalValue: tot, totalItems: totN, median: ratios.length ? ratios[Math.floor(ratios.length / 2)] : 0 };
}
// Reconcile the dashboard card with the Google Sheet: the same item data, four different ways of getting "one number"
function mdashReconcileStats() {
  var items = _mdash.allItems || [];
  var r = { withStock: 0, withUsage: 0, noUsage: 0, zeroStockUsed: 0, ratios: [], ratiosAll: [], inv: 0, invUsed: 0, usageMo: 0, over60: 0, top: [] };
  items.forEach(function(it) {
    var oh = Number(it.on_hand || 0), ave = Number(it.ave_monthly_consumption || 0), uc = Number(it.unit_cost || 0);
    var val = Number(it.on_hand_cost != null ? it.on_hand_cost : oh * uc) || 0;
    r.inv += Math.max(val, 0);
    r.usageMo += ave * uc;
    if (oh > 0) r.withStock++;
    if (ave > 0) {
      r.withUsage++;
      if (oh > 0) { var mo = oh / ave; r.ratios.push(mo); r.ratiosAll.push(mo); r.invUsed += val; if (mo > 60) r.over60++; r.top.push({ code: it.item_code, mo: mo, val: val }); }
      else { r.ratiosAll.push(0); r.zeroStockUsed++; }
    } else if (oh > 0) r.noUsage++;
  });
  function mean(a) { return a.length ? a.reduce(function(x, y) { return x + y; }, 0) / a.length : null; }
  function median(a) { if (!a.length) return null; var b = a.slice().sort(function(x, y) { return x - y; }); return b[Math.floor(b.length / 2)]; }
  r.meanItems = mean(r.ratios); r.meanAll = mean(r.ratiosAll); r.median = median(r.ratios);
  r.weighted = r.usageMo > 0 ? r.inv / r.usageMo : null;            // Σ on-hand ₱ ÷ Σ monthly usage ₱ (all stock)
  r.weightedUsed = r.usageMo > 0 ? r.invUsed / r.usageMo : null;    // same, only stock of items that have usage
  r.top.sort(function(a, b) { return b.mo - a.mo; });
  return r;
}
function mdashReconcileSection(f) {
  var c = mdashReconcileStats(); if (!c.withUsage) return '';
  var fm = function(x) { return x === null ? '—' : x.toFixed(1) + ' mo'; };
  var cardMo = (f && f.daysOfStock) ? f.daysOfStock / 30.4 : null;
  var rows = [
    ['Card on the dashboard (this page)', cardMo, 'Stock-out in the stock ledger for the selected period × (365 ÷ days) ÷ current inventory, in pesos. Only sees ledger movements since Nov 1, 2026.'],
    ['Google Sheet style: simple average of the item ratios', c.meanItems, 'Every item counts the same, a ₱20 item and a ₱500,000 item alike. Items with stock and usage: ' + c.ratios.length.toLocaleString() + '.'],
    ['Same average, also counting items with usage but 0 stock', c.meanAll, 'Zero-stock items count as 0 months, which pulls the average down. Use this one if your Sheet column shows 0 for them.'],
    ['Typical item (median)', c.median, 'Half of the items have less cover than this, half have more.'],
    ['Whole warehouse by value, item averages', c.weighted, 'Total inventory ₱ ÷ total monthly usage ₱, using the same Ave/Mo as the Sheet. This is the fair “overall” number.'],
    ['Same, only items that have usage', c.weightedUsed, 'Leaves out stock that has never been used (dead stock).']
  ].map(function(x) {
    return '<tr><td>' + x[0] + '<div style="font-size:.7rem;color:#64748b;font-weight:400;">' + x[2] + '</div></td><td style="text-align:right;white-space:nowrap;"><b>' + fm(x[1]) + '</b></td></tr>';
  }).join('');
  var top = c.top.slice(0, 5).map(function(t) { return erpEsc(t.code) + ' (' + Math.round(t.mo).toLocaleString() + ' mo)'; }).join(', ');
  return '<div class="to-sec"><h6>Why the Google Sheet shows a different overall number</h6>' +
    '<div class="to-callout">Per item, this system and the Sheet use the <b>same formula</b>: On-Hand ÷ average monthly usage. The difference is only in how <b>one overall number</b> is made from thousands of item ratios. The table below uses the same items and Ave/Mo, but four different ways of combining them.</div>' +
    '<table class="table table-sm" style="font-size:.8rem;margin:8px 0 4px"><thead><tr><th>Method</th><th style="text-align:right">Months of stock</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<div class="to-note">' + c.withStock.toLocaleString() + ' items have stock: ' + c.withUsage.toLocaleString() + ' have recorded usage, ' + c.noUsage.toLocaleString() + ' have none. ' +
    c.over60.toLocaleString() + ' items have more than 60 months of cover' + (top ? ' (highest: ' + top + ')' : '') + ' — a few of these can pull a simple average up a lot while the total in pesos barely moves.</div></div>';
}

function mdashCoverSection() {
  var c = mdashCoverStats(); if (!c.totalItems) return '';
  var peso = mdashPesoFmt, pc = function(v) { return c.totalValue > 0 ? Math.round(v / c.totalValue * 100) : 0; };
  var rows = c.bands.map(function(x) {
    return '<tr><td>' + x.label + '</td><td style="text-align:right">' + x.n.toLocaleString() + '</td><td style="text-align:right">' + peso(x.v) + '</td><td style="text-align:right"><b>' + pc(x.v) + '%</b></td></tr>';
  }).join('');
  var o = c.bands[4], nu = c.bands[5];
  return '<div class="to-sec"><h6>Why item ratios can show years while this card shows days</h6>' +
    '<div class="to-callout">This card measures the <b>whole warehouse by value</b>: total inventory ÷ total usage, in pesos. Most of our money is in items that move, so the total is short. ' +
    'The Google Sheet and the item column look at <b>one item at a time</b>, so a cheap item with very little usage can show years of stock without affecting the total.</div>' +
    '<table class="table table-sm" style="font-size:.8rem;margin:8px 0 4px"><thead><tr><th>Stock cover (months)</th><th style="text-align:right">Items</th><th style="text-align:right">Value</th><th style="text-align:right">% of value</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<div class="to-note">Items with more than 12 months of stock: <b>' + o.n.toLocaleString() + '</b> (' + peso(o.v) + ', ' + pc(o.v) + '% of value). Items with stock but no recorded usage: <b>' + nu.n.toLocaleString() + '</b> (' + peso(nu.v) + ', ' + pc(nu.v) + '% of value). ' +
    'The typical (median) item has about <b>' + c.median.toFixed(1) + ' months</b> of stock. Months = On-Hand ÷ average monthly usage, the same as the “Inventory Ratio” column in the Google Sheet.</div></div>';
}


function mdashTargetSection(f) {
  if (!f || !(f.daysOfStock > 0)) return '';
  var T = erpRatioTargets(), st = erpDaysTargetStatus(f.daysOfStock), inv = Number(f.inv || 0), d = f.daysOfStock;
  var html = '<div class="to-sec"><h6>Target</h6><div class="to-callout">' +
    '<b>Target: ' + T.target.toFixed(1) + '× a year or more (≤ ' + Math.round(T.targetDays) + ' days of stock).</b> Minimum acceptable: ' + T.min.toFixed(1) + '× (≤ ' + Math.round(T.maxDays) + ' days). ' +
    'Management can change these in Ratio Settings. For reference, typical manufacturing runs about 4×–8× a year (roughly 45–90 days); fast-moving manufacturing 6× or more.<br><br>' +
    'Now: <b>' + Math.round(d).toLocaleString() + ' days</b> — <b>' + (st ? st.label : '') + '</b>.';
  if (inv > 0 && d > T.targetDays) html += ' At the target, inventory would be about <b>' + mdashPesoFmt(inv * (1 - T.targetDays / d)) + '</b> (' + Math.round((1 - T.targetDays / d) * 100) + '%) lower for the same usage.';
  return html + '</div></div>';
}

// Mga variable na magagamit sa formula (Ratio Settings) para sa overall Turnover / Inventory Ratio
function mdashRatioVars(data) {
  data = data || _mdash.data;
  if (!data) return null;
  var s = data.summary || {}, t = data.turnover || {}, act = data.activity || {};
  var usageMo = 0, invActive = 0;
  (_mdash.allItems || []).forEach(function(it) {
    var ave = Number(it.ave_monthly_consumption || 0);
    usageMo += ave * Number(it.unit_cost || 0);
    if (ave > 0) invActive += Number(it.on_hand_cost || 0);
  });
  var h = mdashHistVars();
  return { issuedMo: h.issuedMo, receivedMo: h.receivedMo, stockOut: Number(t.cogs || 0), issued: Number(act.mrif_value || 0), returned: Number(act.mrs_value || 0), inv: Number(s.total_value || 0), invActive: invActive, usageMo: usageMo,
           days: Number(t.days_in_period || 30), dpy: erpRatioGet().dpy };
}
function mdashServerTurnover(data) { return Number(((data || _mdash.data || {}).turnover || {}).turnover_annualized || 0); }
window.mdashRatioVars = mdashRatioVars;
window.mdashServerTurnover = mdashServerTurnover;

function mdashTurnoverFacts(data) {
  var s = data.summary || {}, t = data.turnover || {}, act = data.activity || {};
  var S = erpRatioGet();
  var vars = mdashRatioVars(data);
  var custom = S.overall.tMode === 'custom';
  var ratio = Number(t.turnover_annualized || 0);                 // 'system' mode: galing sa server (dating formula)
  if (custom) { var r = erpRatioEval('overall.turnover', vars); ratio = (r !== null && r > 0) ? r : 0; }
  var days = Number(t.days_in_period || 30);
  var f = { ratio: ratio, days: days, issued: Number(act.mrif_value || 0), inv: Number(s.total_value || 0), mrifCount: Number(act.mrif_count || 0), vars: vars, custom: custom };
  var dd = erpRatioEval('overall.invRatio', Object.assign({}, vars, { turnover: ratio }));
  f.daysOfStock = (dd !== null && dd > 0) ? dd : null;
  var mv = data.movement || [], tot = 0, nm = 0, sl = 0;
  mv.forEach(function(m) {
    var v = Number(m.total_value || 0), k = String(m.movement || '').toUpperCase();
    tot += v; if (k === 'NO MOVEMENT') nm += v; else if (k === 'SLOW MOVING') sl += v;
  });
  f.mvTotal = tot; f.noMove = nm; f.slow = sl;
  f.from = String(((data.filters || {}).from_date) || '');
  f.preGoLive = !!(f.from && f.from < '2026-11-01' && (!custom || /stockOut/.test(S.overall.turnover)));
  f.stockOut = Number(t.cogs || 0); f.invServer = Number(t.avg_inventory || 0);
  f.check = (!custom && ratio > 0 && f.stockOut > 0 && f.invServer > 0) ? ratio : null;
  return f;
}

function mdashRenderTurnoverCard(data) {
  var toEl = document.getElementById('mdashKpiTurnover');
  var subEl = document.getElementById('mdashKpiTurnoverSub');
  var pill = document.getElementById('mdashTurnoverPill');
  if (!toEl) return;
  var f = mdashTurnoverFacts(data);
  _mdash.turnoverFacts = f;
  animateValue(toEl, 0, f.ratio, 1200, false);
  toEl.classList.toggle('has-x', f.ratio > 0);
  subEl.textContent = 'times per year';
  if (f.ratio > 0) {
    var st = erpTurnoverTargetStatus(f.ratio);
    pill.innerHTML = '<span class="tp tp-' + st.cls + '">' + st.label + '</span>' +
      '<span class="tp-days">≈ ' + Math.round(f.daysOfStock) + ' days of stock on hand</span>';
  } else {
    pill.innerHTML = '<span class="tp-days">Not enough issuance data in this period</span>';
  }
  if (f.preGoLive) pill.innerHTML += '<span style="flex-basis:100%;color:#b45309;font-weight:600;font-size:.68rem;">⚠ Period starts before system go-live (Nov 1, 2026): understated. Tap for details.</span>';
  var tRef = document.getElementById('mdashTurnoverRef');
  if (tRef) {
    var T = erpRatioTargets(), h = '<div><b>Target: ' + T.target.toFixed(1) + '× or more</b> (≤ ' + Math.round(T.targetDays) + ' days) · minimum ' + T.min.toFixed(1) + '× (≤ ' + Math.round(T.maxDays) + ' days)</div>';
    if (f.ratio > 0) h += '<div>' + (f.ratio >= T.target ? 'At or above target.' : 'Gap to target: <b>' + (T.target - f.ratio).toFixed(1) + '×</b>' + (f.ratio < T.min ? ' · ' + (T.min - f.ratio).toFixed(1) + '× below the minimum' : '')) + '</div>';
    tRef.innerHTML = h;
  }
  mdashRenderInvRatioCard(f);
}

// ═══════════════════════════════════════════════════════════
// INVENTORY RATIO (days of stock on hand) — card + explainer
// Days of stock = 365 ÷ Turnover Ratio = Inventory ÷ average daily usage
// ═══════════════════════════════════════════════════════════
function mdashRenderInvRatioCard(f) {
  var vEl = document.getElementById('mdashKpiInvRatio');
  var sEl = document.getElementById('mdashKpiInvRatioSub');
  var pill = document.getElementById('mdashInvRatioPill');
  var ref = document.getElementById('mdashInvRatioRef');
  if (!vEl) return;
  var S = erpRatioGet(), months = S.overall.invUnit === 'months';
  var usesHist = /issuedMo|receivedMo/.test(S.overall.turnover + ' ' + S.overall.invRatio) && S.overall.tMode === 'custom';
  var src = usesHist ? 'complete history' : (S.overall.tMode === 'system' && erpRatioIsDefault('overall.invRatio') ? mdashPeriodLabel() + ' · system ledger' : mdashPeriodLabel() + ' · custom formula');
  if (f.daysOfStock) {
    vEl.setAttribute('data-unit', months ? 'months' : 'days');
    if (months) {
      vEl.textContent = (f.daysOfStock / 30.4).toFixed(1);
      sEl.textContent = '≈ ' + Math.round(f.daysOfStock).toLocaleString() + ' days of stock';
    } else {
      animateValue(vEl, 0, Math.round(f.daysOfStock), 1200, false);
      sEl.textContent = '≈ ' + (f.daysOfStock / 30.4).toFixed(1) + ' months of stock';
    }
    vEl.classList.add('has-days');
    // Status follows the DAYS of stock (same scale as the explainer), not only the turnover
    var band = erpDaysTargetStatus(f.daysOfStock);
    pill.innerHTML = '<span class="tp tp-' + band.cls + '">' + band.label + '</span>' +
      (erpRatioIsDefault('overall.invRatio') && !usesHist
        ? '<span class="tp-days">= ' + S.dpy + ' ÷ ' + f.ratio.toFixed(1) + '× turnover</span>'
        : '<span class="tp-days">' + (usesHist ? 'avg monthly issuance basis' : 'custom formula') + '</span>');
  } else {
    vEl.textContent = '—'; vEl.classList.remove('has-days');
    sEl.textContent = months ? 'months of stock on hand' : 'days of stock on hand';
    pill.innerHTML = '<span class="tp-days">Not enough issuance data in this period</span>';
  }

  // ── Reference lines: the same question answered from the complete history, and how many items are really overstocked
  if (ref) {
    var v = f.vars || {}, h = (v.issuedMo > 0 && v.inv > 0) ? S.dpy * v.inv / (v.issuedMo * 12) : null;
    var cs = mdashCoverStats(), o = cs.bands[4];
    var pI = cs.totalItems ? Math.round(o.n / cs.totalItems * 100) : 0, pV = cs.totalValue ? Math.round(o.v / cs.totalValue * 100) : 0;
    var T = erpRatioTargets(), html = '';
    if (f.daysOfStock) {
      html += '<div><b>Target: ≤ ' + Math.round(T.targetDays) + ' days</b> · limit ' + Math.round(T.maxDays) + ' days (' + T.target.toFixed(1) + '× / ' + T.min.toFixed(1) + '× a year)</div>';
      var inv = Number(f.inv || 0), d0 = f.daysOfStock;
      if (inv > 0 && d0 > T.targetDays) {
        var exT = inv * (1 - T.targetDays / d0), exM = d0 > T.maxDays ? inv * (1 - T.maxDays / d0) : 0;
        html += '<div class="warn">Stock above target: ≈ ' + mdashPesoFmt(exT) + ' (' + Math.round(exT / inv * 100) + '% of inventory)' + (exM > 0 ? ' · above the limit: ≈ ' + mdashPesoFmt(exM) : '') + '</div>';
      } else if (d0 > 0) html += '<div>Inventory is within target.</div>';
    }
    if (usesHist) html += '<div><b>Based on complete history:</b> average issuance per month since Jan 2026.</div>';
    else if (h !== null) html += '<div><b>Complete history (avg since Jan 2026): ≈ ' + Math.round(h).toLocaleString() + ' days</b> (' + (h / 30.4).toFixed(1) + ' months)</div>';
    else html += '<div class="mute">Complete history: not available yet (run the erp-history SQL).</div>';
    if (cs.totalItems) html += '<div title="Months of stock = On-Hand ÷ average monthly usage"><b>' + pI + '% of items</b> hold over 12 months of stock (<b>' + pV + '% of inventory value</b>)</div>';
    if (f.preGoLive) html += '<div class="warn">⚠ Period starts before system go-live (Nov 1, 2026); the system figure is understated.</div>';
    ref.innerHTML = html;
  }
}

// Kapag custom ang formula: ipakita ang mismong formula at ang halaga ng bawat variable (hindi yung default na step-by-step)
function mdashFormulaSection(kind, f) {
  var S = erpRatioGet(), peso = mdashPesoFmt, v = f.vars || {};
  var expr = kind === 'turnover' ? S.overall.turnover : S.overall.invRatio;
  var names = kind === 'turnover' ? ERP_RATIO_VARS['overall.turnover'] : ERP_RATIO_VARS['overall.invRatio'];
  var meaning = {
    issuedMo: ['Average value issued to production (MRIF) per complete month since Jan 2026 — legacy sheet + live system', peso(v.issuedMo)],
    receivedMo: ['Average value received (MRR) per complete month since Jan 2026', peso(v.receivedMo)],
    stockOut: ['Value of all stock taken out of the warehouse in the period (stock ledger)', peso(v.stockOut)],
    issued: ['Value issued to production (MRIF) in the selected period', peso(v.issued)],
    returned: ['Value of returns (MRS) in the selected period', peso(v.returned)],
    inv: ['Total value of inventory on hand', peso(v.inv)],
    invActive: ['Inventory value of items that have recorded usage only', peso(v.invActive)],
    usageMo: ['Average monthly usage value (Σ Ave/Mo × unit cost)', peso(v.usageMo)],
    days: ['Days in the selected period', String(v.days)],
    dpy: ['Days in a year (Ratio Settings)', String(v.dpy)],
    turnover: ['Turnover Ratio (card on the left)', f.ratio.toFixed(2) + '×']
  };
  var used = names.filter(function(n) { return new RegExp('\\b' + n + '\\b').test(expr); });
  var rows = used.map(function(n) { return '<tr><td>' + erpEsc(ERP_RATIO_NAMES[n] || n) + '</td><td>' + meaning[n][0] + '</td><td><b>' + meaning[n][1] + '</b></td></tr>'; }).join('');
  var res = kind === 'turnover'
    ? (f.ratio > 0 ? f.ratio.toFixed(2) + '× per year' : '—')
    : (f.daysOfStock ? Math.round(f.daysOfStock).toLocaleString() + ' days (≈ ' + (f.daysOfStock / 30.4).toFixed(1) + ' months)' : '—');
  return '<div class="to-sec"><h6>Formula in use <small class="text-muted">(set in Ratio Settings' + (erpRatioIsPreview() ? ' · preview, not saved yet' : '') + ')</small></h6>' +
    '<div class="to-callout"><b>' + erpEsc(erpRatioWords(expr)) + '</b></div>' +
    '<table class="to-tbl mt-2"><thead><tr><th>Item</th><th>Meaning</th><th>Current value</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<div class="to-step result mt-2"><div class="num"><i class="bi bi-check-lg"></i></div><div><div class="tt">Result on the dashboard</div><div class="vv">' + res + '</div></div></div></div>';
}

// Mga detalyeng dating nasa loob ng card (stock above target, complete history, % items > 12 months) — ngayon nasa popup na
function mdashCardSummary(refId, title) {
  var r = document.getElementById(refId);
  return (r && r.innerHTML) ? '<div class="to-sec"><h6>' + title + '</h6><div class="mdash-to-ref" style="border:0;padding:0;margin:0;font-size:.85rem;line-height:1.6;">' + r.innerHTML + '</div></div>' : '';
}

function mdashShowInventoryRatioInfo() {
  var f = _mdash.turnoverFacts;
  if (!f) return;
  var has = f.ratio > 0 && f.daysOfStock;
  var bi = has ? mdashTurnoverBand(f.ratio) : { i: -1, b: null };
  var d = has ? f.daysOfStock : 0;
  var period = erpEsc(mdashPeriodLabel());
  var I = mdashBandInfo(), DPY = I.dpy, r0 = Math.round;
  var pos = 0;
  if (has) pos = d < I.d1 ? d / I.d1 * 25 : d < I.d2 ? 25 + (d - I.d1) / (I.d2 - I.d1) * 25 : d < I.d3 ? 50 + (d - I.d2) / (I.d3 - I.d2) * 25 : Math.min(100, 75 + (d - I.d3) / I.d3 * 25);
  var B = MDASH_TURNOVER_BANDS;
  var scale = [ { b: B[3], rng: '< ' + r0(I.d1) + ' days', idx: 3 }, { b: B[2], rng: r0(I.d1) + ' – ' + r0(I.d2) + ' days', idx: 2 }, { b: B[1], rng: r0(I.d2) + ' – ' + r0(I.d3) + ' days', idx: 1 }, { b: B[0], rng: '> ' + r0(I.d3) + ' days', idx: 0 } ];
  var html = '';

  html += '<div class="to-hero blue"><div class="to-hero-n">' + (has ? Math.round(d) + '<small> days</small>' : '—') + '</div>' +
    '<div class="to-hero-t">' + (has
      ? 'In plain words: if we kept using stock at the usual pace and nothing new came in, what we have now would last about <b>' + Math.round(d) + ' days</b> (' + (d / 30.4).toFixed(1) + ' months). ' +
        'Status: <b>' + bi.b.label + '</b>. ' + bi.b.meaning
      : 'Not enough issuance data in this period to compute the Inventory Ratio.') + '</div></div>';

  if (f.preGoLive) html += '<div class="to-sec"><div class="to-callout" style="border-left-color:#f59e0b;background:#fffbeb">' + mdashGoLiveNote(f) + '</div></div>';
  html += mdashCardSummary('mdashInvRatioRef', 'Quick summary');
  html += mdashTargetSection(f);
  html += '<div class="to-sec"><h6>The idea in 20 seconds</h6><div class="to-analogy">' +
    'Think of the <b>fuel gauge</b> in a car. If the tank has <b>100 liters</b> and the car uses <b>2 liters a day</b>, the fuel lasts <b>50 days</b>.' +
    '<ul><li>Our warehouse is the <b>tank</b></li><li>Our daily usage is the <b>fuel burned per day</b></li><li>Inventory Ratio is the <b>number of days before the tank is empty</b></li></ul>' +
    '<b>Fewer days = stock moves fast. More days = stock sits in the warehouse and ties up cash.</b></div></div>';

  if (!erpRatioIsDefault('overall.invRatio')) html += mdashFormulaSection('inv', f); else
  html += '<div class="to-sec"><h6>How the number is worked out</h6><div class="to-steps">' +
    '<div class="to-step"><div class="num">1</div><div><div class="tt">Start with the Turnover Ratio</div><div class="vv">' + (has ? f.ratio.toFixed(1) + '× per year' : '—') + '</div>' +
    '<div class="dd">How many times a year our stock is used up and refilled (' + period + ', ' + f.days + '-day basis)</div></div></div>' +
    '<div class="to-step"><div class="num">2</div><div><div class="tt">Divide the days in a year by it</div><div class="vv">' + (has ? DPY + ' ÷ ' + f.ratio.toFixed(1) + ' = ' + Math.round(d) + ' days' : '—') + '</div>' +
    '<div class="dd">If stock is refilled ' + (has ? f.ratio.toFixed(1) : 'N') + ' times in ' + DPY + ' days, each "tankful" lasts ' + DPY + ' ÷ ' + (has ? f.ratio.toFixed(1) : 'N') + ' days</div></div></div>' +
    '<div class="to-step result"><div class="num"><i class="bi bi-check-lg"></i></div><div><div class="tt">Result on the dashboard</div><div class="vv">' + (has ? Math.round(d) + ' days (≈ ' + (d / 30.4).toFixed(1) + ' months)' : '—') + '</div></div></div>' +
    '</div><div class="to-note">Same thing, written another way: Inventory ÷ average daily usage.</div></div>';

  html += '<div class="to-sec"><h6>Where are we on the scale?</h6>' +
    '<div class="to-scale">' + (has ? '<div class="to-marker" style="left:' + pos + '%">' + Math.round(d) + ' d</div>' : '') +
    '<span class="s4"></span><span class="s3"></span><span class="s2"></span><span class="s1"></span></div>' +
    '<div class="to-scale-lbl">' + scale.map(function(s) { return '<span class="' + (s.idx === bi.i ? 'cur' : '') + '">' + s.b.label + '<br>' + s.rng + '</span>'; }).join('') + '</div></div>';

  html += '<div class="to-sec"><h6>Turnover and Inventory Ratio side by side</h6>' + mdashRefTable(bi.i, 'Turnover Ratio') +
    '<div class="to-note">These ranges are general rules of thumb. Management can adjust them to match company targets.</div></div>';

  html += '<div class="to-sec"><h6>Is fewer days always better?</h6><div class="to-callout">' +
    'Not always. If stock lasts <b>fewer days than our supplier lead time</b>, we risk running out before the next delivery arrives. ' +
    'Example: if a supplier takes 45 days to deliver but we only have 30 days of stock, production may stop. ' +
    'The goal is a healthy middle: not too many days (cash stuck), not too few (risk of stock-out).</div></div>';

  html += mdashReconcileSection(f);
  html += mdashCoverSection();
  html += '<div class="to-sec"><h6>See it per item</h6>Stock Monitor and the Inventory Master table below have an <b>Inventory Ratio</b> column for every item. ' +
    'Per item it is: <b>On-Hand ÷ average monthly usage</b>, shown in days (under 2 months), months or years. The months value is the same as the Inventory Ratio in the Google Sheet. Hover over a value to see the exact figures.</div>';

  html += '<div class="to-sec to-faq"><h6>Common questions</h6>' +
    '<details><summary>What does "No usage" mean in the item table?</summary><div>The item has stock, but no consumption has been recorded, so there is no usage rate to count days from. These are the first items to review.</div></details>' +
    '<details><summary>Why is the item column so much higher than this card?</summary><div>This card divides the <b>total peso value</b> of inventory by the <b>total peso value</b> of usage, so fast-moving, high-value items dominate. The item column is one item at a time, so slow, low-value items show long cover (even years) without moving the total. See the table above for how many items and how much value sit in each range.</div></details>' +
    '<details><summary>Which period is used?</summary><div>The period in the filter at the top (' + period + '), scaled to a full year.</div></details></div>';

  mdashOpenInfoModal('invRatioInfoModal', 'Inventory Ratio: how many days of stock do we have?', 'bi-calendar3', html);
}
window.mdashShowInventoryRatioInfo = mdashShowInventoryRatioInfo;


// ───────── Shared pieces for the two KPI explainers ─────────
function mdashOpenInfoModal(id, title, icon, html) {
  var el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    el.className = 'modal fade to-modal';
    el.tabIndex = -1;
    el.innerHTML = '<div class="modal-dialog modal-lg modal-dialog-scrollable"><div class="modal-content">' +
      '<div class="modal-header"><h5 class="modal-title"><i class="bi ' + icon + ' me-2"></i>' + title + '</h5>' +
      '<button type="button" class="btn-close" data-bs-dismiss="modal"></button></div>' +
      '<div class="modal-body"></div>' +
      '<div class="modal-footer"><button type="button" class="btn btn-secondary btn-sm" data-bs-dismiss="modal">Close</button></div>' +
      '</div></div>';
    document.body.appendChild(el);
  }
  el.querySelector('.modal-body').innerHTML = html;
  bootstrap.Modal.getOrCreateInstance(el).show();
}
function mdashPesoFmt(v) { return (typeof erpPeso === 'function') ? erpPeso(v) : '₱' + Math.round(v).toLocaleString(); }
var MDASH_BAND_COLORS = { danger: '#ef4444', warn: '#f59e0b', ok: '#22c55e', fast: '#3b82f6' };

// Reference table: turnover ↔ days of stock ↔ status. Highlights the current row.
// Saklaw ng bawat status batay sa thresholds at days-per-year ng Ratio Settings
function mdashBandInfo() {
  var S = erpRatioGet(), a = S.bands[0], b = S.bands[1], c = S.bands[2], dpy = S.dpy;
  var d1 = dpy / c, d2 = dpy / b, d3 = dpy / a;
  var mo = function(d) { return (Math.round(d / 30.4 * 10) / 10); };
  return { a: a, b: b, c: c, dpy: dpy, d1: d1, d2: d2, d3: d3, mo: mo };
}
function mdashRefTable(curIdx, firstCol) {
  var B = MDASH_TURNOVER_BANDS, I = mdashBandInfo(), r0 = Math.round;
  var rows = [
    { i: 3, t: I.c + '× or more',          d: 'less than ' + r0(I.d1) + ' days' },
    { i: 2, t: I.b + '× to ' + I.c + '×',  d: r0(I.d1) + ' to ' + r0(I.d2) + ' days (' + I.mo(I.d1) + ' to ' + I.mo(I.d2) + ' months)' },
    { i: 1, t: I.a + '× to ' + I.b + '×',  d: r0(I.d2) + ' to ' + r0(I.d3) + ' days (' + I.mo(I.d2) + ' to ' + I.mo(I.d3) + ' months)' },
    { i: 0, t: 'below ' + I.a + '×',       d: 'more than ' + r0(I.d3) + ' days (over ' + I.mo(I.d3) + ' months)' }
  ];
  return '<table class="to-tbl"><thead><tr><th>' + (firstCol || 'Turnover Ratio') + '</th><th>Stock lasts about</th><th>Status</th></tr></thead><tbody>' +
    rows.map(function(r) {
      var b = B[r.i];
      return '<tr class="' + (r.i === curIdx ? 'cur' : '') + '"><td>' + r.t + '</td><td>' + r.d + '</td>' +
        '<td><span class="dot" style="background:' + MDASH_BAND_COLORS[b.cls] + '"></span>' + b.label + (r.i === curIdx ? ' ← we are here' : '') + '</td></tr>';
    }).join('') + '</tbody></table>';
}

function mdashShowTurnoverInfo() {
  var f = _mdash.turnoverFacts;
  if (!f) return;
  var peso = mdashPesoFmt;
  var pct = function(x, y) { return y > 0 ? Math.round(x / y * 100) : 0; };
  var has = f.ratio > 0;
  var bi = has ? mdashTurnoverBand(f.ratio) : { i: -1, b: null };
  var period = erpEsc(mdashPeriodLabel());
  var html = '';

  // ── Hero: the answer first
  html += '<div class="to-hero"><div class="to-hero-n">' + (has ? f.ratio.toFixed(1) + '<small>×</small>' : '—') + '</div>' +
    '<div class="to-hero-t">' + (has
      ? 'In plain words: in a year, we use up and refill our inventory about <b>' + f.ratio.toFixed(1) + ' times</b>. ' +
        'That means our stock lasts around <b>' + Math.round(f.daysOfStock) + ' days</b> (' + (f.daysOfStock / 30.4).toFixed(1) + ' months). ' +
        'Status: <b>' + bi.b.label + '</b>. ' + bi.b.meaning
      : 'Not enough issuance data in this period to compute a turnover ratio.') + '</div></div>';

  // ── The idea
  if (f.preGoLive) html += '<div class="to-sec"><div class="to-callout" style="border-left-color:#f59e0b;background:#fffbeb">' + mdashGoLiveNote(f) + '</div></div>';
  html += mdashTargetSection(f);
  html += '<div class="to-sec"><h6>The idea in 20 seconds</h6><div class="to-analogy">' +
    'Imagine a shelf that holds <b>100 boxes</b> of an item.' +
    '<ul><li>If we use <b>400 boxes</b> in a year, we refill the shelf <b>4 times</b> → Turnover = <b>4×</b></li>' +
    '<li>If we use only <b>100 boxes</b> in a year, we refill it <b>once</b> → Turnover = <b>1×</b></li>' +
    '<li>If we use <b>nothing</b>, the shelf never gets refilled → Turnover = <b>0×</b></li></ul>' +
    '<b>More refills = stock is moving and our money is working. Few refills = stock is sitting and our money is stuck.</b></div></div>';

  // ── Steps
  if (f.custom) { html += mdashFormulaSection('turnover', f); } else {
  html += '<div class="to-sec"><h6>How the number is worked out</h6><div class="to-steps">';
  if (f.check) {
    var raw = f.stockOut / f.invServer;
    html += '<div class="to-step"><div class="num">1</div><div><div class="tt">What went out</div><div class="vv">' + peso(f.stockOut) + '</div>' +
      '<div class="dd">Value of all stock taken out of the warehouse in ' + period + ' (' + f.days + ' days), from the stock ledger (MRIF issuances and any other stock-out)</div></div></div>' +
      '<div class="to-step"><div class="num">2</div><div><div class="tt">What we keep in the warehouse</div><div class="vv">' + peso(f.invServer) + '</div>' +
      '<div class="dd">Current value of inventory on hand</div></div></div>' +
      '<div class="to-step"><div class="num">3</div><div><div class="tt">How many refills in ' + f.days + ' days?</div><div class="vv">' + peso(f.stockOut) + ' ÷ ' + peso(f.invServer) + ' = ' + raw.toFixed(2) + '</div>' +
      '<div class="dd">Step 1 divided by Step 2</div></div></div>' +
      '<div class="to-step"><div class="num">4</div><div><div class="tt">Scale it to a full year</div><div class="vv">' + raw.toFixed(2) + ' × (365 ÷ ' + f.days + ') ≈ ' + f.ratio.toFixed(1) + '×</div>' +
      '<div class="dd">So periods of different lengths can be compared fairly</div></div></div>' +
      '<div class="to-step result"><div class="num"><i class="bi bi-check-lg"></i></div><div><div class="tt">Result on the dashboard</div><div class="vv">' + f.ratio.toFixed(1) + '× per year</div></div></div>';
  } else {
    html += '<div class="to-step"><div class="num">1</div><div><div class="tt">What went out</div><div class="dd">Value of all stock taken out of the warehouse in ' + period + ' (' + f.days + ' days), from the stock ledger</div></div></div>' +
      '<div class="to-step"><div class="num">2</div><div><div class="tt">What we keep in the warehouse</div><div class="dd">Current value of inventory on hand</div></div></div>' +
      '<div class="to-step"><div class="num">3</div><div><div class="tt">Divide Step 1 by Step 2</div><div class="dd">This gives the number of refills in ' + f.days + ' days</div></div></div>' +
      '<div class="to-step"><div class="num">4</div><div><div class="tt">Scale it to a full year</div><div class="dd">Multiply by 365 ÷ ' + f.days + '</div></div></div>' +
      '<div class="to-step result"><div class="num"><i class="bi bi-check-lg"></i></div><div><div class="tt">Result on the dashboard</div><div class="vv">' + (has ? f.ratio.toFixed(1) + '× per year' : '—') + '</div>' +
      '<div class="dd">No stock-out recorded in this period.</div></div></div>';
  }
  html += '</div></div>';
  }

  // ── Meaning table
  html += '<div class="to-sec"><h6>What does the number mean?</h6>' + mdashRefTable(bi.i, 'Turnover Ratio') +
    '<div class="to-note">These ranges are general rules of thumb. The right target depends on our products and supplier lead times, and management can adjust them.</div></div>';

  // ── What is pulling it down
  if (f.mvTotal > 0) {
    html += '<div class="to-sec"><h6>What is affecting our number?</h6><div class="to-callout">' +
      '<b>' + pct(f.noMove, f.mvTotal) + '%</b> of our stock value (' + peso(f.noMove) + ') is in items with <b>no movement</b>, and ' +
      '<b>' + pct(f.slow, f.mvTotal) + '%</b> (' + peso(f.slow) + ') is in <b>slow-moving</b> items. ' +
      'Money sitting in items that are not being used is the main reason turnover stays low.</div></div>';
  }

  html += '<div class="to-sec"><h6>What can we do to improve it?</h6><ul class="mb-0">' +
    '<li>Stop or reduce re-ordering of <b>no-movement</b> and <b>slow-moving</b> items.</li>' +
    '<li>Use up, return to supplier, or dispose of stock that is no longer needed.</li>' +
    '<li>Order closer to actual consumption. Review buffer stock and PRF quantities.</li>' +
    '<li>Start with <b>Class A</b> items, since they hold the most value.</li></ul></div>';

  html += '<div class="to-sec to-faq"><h6>Common questions</h6>' +
    '<details><summary>Is a low number always bad?</summary><div>Not always. Some items must stay in stock even if they are rarely used, such as spare parts or safety stock. But a low number is a good reason to review whether we really need that much.</div></details>' +
    '<details><summary>Why is the Turnover column in the item tables different from this card?</summary><div>This card uses the <b>total value issued</b> versus the <b>total inventory value</b>. The item columns use each item\'s <b>average monthly usage × 12 ÷ its current on-hand</b>. Both measure the same idea, but they will not add up exactly. The item column is best for comparing one item against another.</div></details>' +
    '<details><summary>Which period is used?</summary><div>The period in the filter at the top (' + period + '). The result is always scaled to a full year so different periods can be compared.</div></details>' +
    '<details><summary>What is the difference with Inventory Ratio?</summary><div>Same information in a different form. Turnover says <b>how many times a year</b> stock is refilled. Inventory Ratio says <b>how many days</b> the stock will last.</div></details></div>';

  mdashOpenInfoModal('turnoverInfoModal', 'Turnover Ratio: how fast does our inventory move?', 'bi-arrow-repeat', html);
}
window.mdashShowTurnoverInfo = mdashShowTurnoverInfo;


// ═══════════════════════════════════════════════════════════
// RATIO SETTINGS CHANGED — i-update agad ang cards at tables (walang reload)
// ═══════════════════════════════════════════════════════════
window.addEventListener('erp-ratio-changed', function() {
  if (typeof _mdash === 'undefined' || !_mdash.data) return;
  try { mdashRenderTurnoverCard(_mdash.data); } catch (e) { console.warn('[Ratio] card render', e); }
  try { mdashApplySearchFilter(); mdashRenderTable(); } catch (e) { console.warn('[Ratio] table render', e); }
});
