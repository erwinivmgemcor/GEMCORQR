// ============================================================
// GEMCOR ERP — MRIF Monitoring (v1.0)
// Real-time monitoring of all MRIF items with status flags
// ============================================================

var _mrifMon = {
  allItems: [],
  filteredItems: [],
  currentPage: 1,
  pageSize: 50,
  searchTimer: null,
  autoRefreshTimer: null,
  autoRefreshEnabled: true,
  REFRESH_INTERVAL: 180000,  // 3 minutes (dati 30 s — bawas egress)
  activeStatusFilter: '',
  // Process date ng bawat item (kung kelan lumabas sa warehouse papunta sa production)
  procMap: {},          // 'MRIFNO|ITEMCODE' -> [{ts, qty}]
  procRefIndex: {},     // 'ITEMCODE' -> [reference_doc, ...]
  procDocMap: {},       // 'MRIFNO' -> processed_at ng document (fallback)
  procLoadedAt: 0,
  PROC_TTL: 120000      // i-refresh ang ledger lookup kada 2 minuto
};

// ═══════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', function() {
  console.log('[MRIF Monitoring v1.0] Initializing...');

  mrifMonCheckHealth();
  mrifMonLoad();
  mrifMonPopulateFilters();

  // Start auto-refresh
  mrifMonStartAutoRefresh();

  // Pause auto-refresh when tab hidden
  document.addEventListener('visibilitychange', function() {
    if (document.hidden) {
      mrifMonStopAutoRefresh();
    } else {
      mrifMonStartAutoRefresh();
    }
  });
});

async function mrifMonCheckHealth() {
  var badge = document.getElementById('erpHealthBadge');
  if (!badge) return;
  var text = document.getElementById('erpHealthText');
  var dot = badge.querySelector('.dot');
  try {
    var result = await erpHealthCheck();
    if (result.success) {
      dot.className = 'dot dot-ok';
      text.textContent = 'Connected (' + result.latency + 'ms)';
    } else {
      dot.className = 'dot dot-error';
      text.textContent = 'Offline';
    }
  } catch(err) {
    dot.className = 'dot dot-error';
    text.textContent = 'Error';
  }
}

// ═══════════════════════════════════════════════════════════
// LOAD DATA FROM SUPABASE VIEW
// ═══════════════════════════════════════════════════════════
async function mrifMonLoad() {
  var tbody = document.getElementById('mrifMonTableBody');
  if (tbody && _mrifMon.allItems.length === 0) {
    tbody.innerHTML = '<tr><td colspan="15" class="erp-empty">' +
      '<div class="erp-spinner"></div>' +
      '<div class="mt-2">Loading MRIF items...</div></td></tr>';
  }

  try {
    var t0 = Date.now();

    // ═══ Query the view v_mrif_monitoring ═══
    // Order by needs_attention DESC (unserved first), then created_at DESC
    // NOTE: Supabase/PostgREST silently caps a single request at 1,000 rows (max_rows), so
    // limit=10000 does NOT work — rows beyond #1000 were dropped. erpFetchAll pages through
    // everything. mrif_no is added to the order so paging is stable (no skipped / repeated rows).
    var rows = await erpFetchAll('v_mrif_monitoring',
      'select=*&order=needs_attention.desc,request_date.desc,mrif_no.asc,line_no.asc');

    _mrifMon.allItems = await mrifMonMergeCancelled(rows || []);   // kasama ang CANCELLED para sa series tracking
    mrifMonCheckGaps().catch(function (e) { console.warn('[MRIF gaps]', e); });   // babala kung may nawawalang numero sa series

    var elapsed = Date.now() - t0;
    console.log('[MRIF Monitoring] Loaded ' + _mrifMon.allItems.length + ' items in ' + elapsed + 'ms');

    mrifMonComputeKPIs();
    mrifMonApplyFilters();

    // Hiwalay na load para hindi maantala ang unang labas ng table
    mrifMonLoadProcessDates(false).then(function(changed) {
      if (changed) mrifMonRender();
    });

  } catch(err) {
    console.error('[mrifMonLoad]', err);
    if (tbody) {
      tbody.innerHTML = '<tr><td colspan="15" class="erp-empty text-danger">' +
        '<i class="bi bi-exclamation-triangle-fill me-2"></i>Failed: ' + erpEsc(err.message) + '</td></tr>';
    }
  }
}

// ═══════════════════════════════════════════════════════════
// CANCELLED MRIF — kasama sa monitoring para tuloy-tuloy ang series number
// Hindi nawawala ang numero ng na-cancel na MRIF (hal. MRIF0022348): lalabas ito
// na may CANCELLED status at ang reason ng pag-cancel (hover sa Remarks).
// Source: documents (doc_type=MRIF, status=CANCELLED) + doc_items.
// ═══════════════════════════════════════════════════════════
function mrifMonFillFromAudit(info, docNo) {
  var a = _mrifMon.cancelAudit && _mrifMon.cancelAudit[docNo]; if (!a) return info;
  if (!info.reason) info.reason = String(a.reason || '').trim();
  if (!info.by) info.by = String(a.edited_by || '').trim();
  if (!info.at) info.at = String(a.created_at || a.edited_at || a.updated_at || '').trim();
  return info;
}
function mrifMonCancelInfo(doc) {
  doc = doc || {};
  var out = { reason: '', by: '', at: '' };
  Object.keys(doc).forEach(function(k) {
    var v = doc[k];
    if (v === null || v === undefined || String(v).trim() === '') return;
    if (!/cancel|void/i.test(k)) return;
    if (/reason|remark|note/i.test(k)) { if (!out.reason) out.reason = String(v).trim(); }
    else if (/by$|user|login/i.test(k)) { if (!out.by) out.by = String(v).trim(); }
    else if (/_at$|date|time/i.test(k)) { if (!out.at) out.at = String(v).trim(); }
  });
  if (!out.reason && /cancel|void/i.test(String(doc.remarks || ''))) out.reason = String(doc.remarks).trim();
  return out;
}

// Hindi dapat masira ang buong page kung pumalya ang cancelled lookup — babalik lang sa dating listahan
async function mrifMonMergeCancelled(rows) {
  try {
    return await mrifMonMergeCancelledInner(rows);
  } catch (err) {
    console.warn('[MRIF Monitoring] cancelled merge failed — ipinapakita ang listahan nang walang CANCELLED', err);
    return rows;
  }
}

async function mrifMonMergeCancelledInner(rows) {
  var docs = [];
  try {
    docs = await erpFetchAll('documents', 'select=*&doc_type=eq.MRIF&or=(status.ilike.cancel*,status.ilike.void*)&order=doc_no.asc') || [];   // CANCELLED / CANCELED / VOID, any case
  } catch (err) {
    console.warn('[MRIF Monitoring] cancelled MRIF lookup failed — hindi isasama ang CANCELLED', err);
    return rows;
  }
  if (!docs.length) return rows;

  // reason / who / when of each cancel: erp_cancel_mrif writes them to erp_manual_edits_audit
  _mrifMon.cancelAudit = {};
  try {
    var aud = await erpFetchAll('erp_manual_edits_audit', 'select=*&source=in.(MRIF_CANCEL,MRIF_CANCEL_ISSUED,MRIF_VOID_GAP)&order=id.asc') || [];
    aud.forEach(function (r) { if (r.item_code) _mrifMon.cancelAudit[r.item_code] = r; });   // latest wins
  } catch (e) { console.warn('[MRIF Monitoring] cancel audit lookup failed', e); }

  var docMap = {};
  docs.forEach(function(d) { docMap[d.doc_no] = d; });

  // 1) kung kasama na pala sa view ang cancelled, i-mark lang
  var present = {};
  rows.forEach(function(it) {
    var d = docMap[it.mrif_no];
    if (!d) return;
    present[it.mrif_no] = true;
    it.item_status = 'CANCELLED';
    it.doc_status = 'CANCELLED';
    it.needs_attention = false;
    it.cancel_info = mrifMonFillFromAudit(mrifMonCancelInfo(d), d.doc_no);
  });

  // 2) idagdag ang wala pa sa view (kunin ang items sa doc_items)
  var missing = docs.filter(function(d) { return !present[d.doc_no]; });
  var itemsByDoc = {};
  if (missing.length) {
    var chunks = [];
    for (var i = 0; i < missing.length; i += 60) chunks.push(missing.slice(i, i + 60));
    try {
      var res = await Promise.all(chunks.map(function(ch) {
        var list = ch.map(function(d) { return encodeURIComponent(d.doc_no); }).join(',');
        return erpFetchAll('doc_items', 'select=*&doc_no=in.(' + list + ')&order=doc_no.asc,line_no.asc');
      }));
      res.forEach(function(arr) { (arr || []).forEach(function(r) { (itemsByDoc[r.doc_no] = itemsByDoc[r.doc_no] || []).push(r); }); });
    } catch (err) {
      console.warn('[MRIF Monitoring] cancelled doc_items lookup failed', err);
    }
  }

  var extra = [];
  missing.forEach(function(d) {
    var info = mrifMonFillFromAudit(mrifMonCancelInfo(d), d.doc_no);
    var base = {
      mrif_no: d.doc_no,
      request_date: d.date_prepared || d.created_at || null,
      so_no: d.gem_so_no || d.sof_no || '',
      client_name: d.client_name || '',
      requestor: d.requestor || '',
      department: d.department || '',
      jo_no: d.jo_no || '',
      project: d.project || '',
      issued_qty: 0, remaining_qty: 0,
      item_status: 'CANCELLED', doc_status: 'CANCELLED',
      needs_attention: false,
      cancel_info: info
    };
    var its = itemsByDoc[d.doc_no] || [];
    if (!its.length) {
      // walang item — ipakita pa rin ang numero ng MRIF
      extra.push(Object.assign({}, base, { line_no: null, item_code: '—', description: '(walang item)', requested_qty: 0, unit: '', remarks: mrifCleanRemarks(d.remarks) }));
    } else {
      its.forEach(function(r) {
        extra.push(Object.assign({}, base, {
          line_no: r.line_no, item_code: r.item_code, description: r.description || '',
          requested_qty: Number(r.requested_qty || 0), unit: r.unit || '', remarks: mrifCleanRemarks(r.remarks)
        }));
      });
    }
  });
  if (!extra.length) return rows;

  // 3) ayusin ang pagkakasunod gaya ng view: needs_attention, petsa (bago→luma), MRIF no., line no.
  var all = rows.concat(extra);
  var ts = function(x) { var t = x.request_date ? Date.parse(x.request_date) : NaN; return isNaN(t) ? 0 : t; };
  all.sort(function(a, b) {
    var na = (b.needs_attention ? 1 : 0) - (a.needs_attention ? 1 : 0);
    if (na) return na;
    var dt = ts(b) - ts(a);
    if (dt) return dt;
    var m = String(a.mrif_no || '').localeCompare(String(b.mrif_no || ''), undefined, { numeric: true });
    if (m) return m;
    return Number(a.line_no || 0) - Number(b.line_no || 0);
  });
  return all;
}

// ═══════════════════════════════════════════════════════════
// SERIES GAP CHECK — babala kapag may MRIF number na wala sa documents (hindi na-save / nabura).
// Ang "Mark as VOID" ay gumagawa ng CANCELLED na placeholder para tuloy-tuloy ang series at may nakatalang dahilan.
// ═══════════════════════════════════════════════════════════
async function mrifMonCheckGaps() {
  var docs = await erpFetchAll('documents', 'select=doc_no&doc_type=eq.MRIF&order=doc_no.asc') || [];
  var nums = {}, min = Infinity, max = 0;
  docs.forEach(function (d) { var m = /^MRIF(\d+)/i.exec(String(d.doc_no || '')); if (!m) return; var n = parseInt(m[1], 10); nums[n] = true; if (n < min) min = n; if (n > max) max = n; });
  var gaps = [];
  if (isFinite(min)) for (var n = min; n <= max; n++) if (!nums[n]) gaps.push(n);
  _mrifMon.gaps = gaps;
  var host = document.getElementById('mrifMonGapBanner');
  if (!host) {
    var anchor = document.getElementById('mrifMonSearchInput'); anchor = anchor && anchor.closest('.erp-card'); if (!anchor) return;
    host = document.createElement('div'); host.id = 'mrifMonGapBanner'; anchor.parentNode.insertBefore(host, anchor);
  }
  if (!gaps.length) { host.innerHTML = ''; return; }
  var pad = function (n) { return 'MRIF' + String(n).padStart(7, '0'); };
  var canFix = (localStorage.getItem('ivm_userRole') || '') === 'warehouse';
  host.innerHTML = '<div class="alert alert-warning d-flex flex-wrap align-items-center gap-2 py-2" style="margin-bottom:16px">' +
    '<i class="bi bi-exclamation-triangle-fill"></i><div class="flex-grow-1"><b>' + gaps.length + ' nawawalang MRIF number</b> sa series: ' +
    gaps.slice(-12).map(pad).join(', ') + (gaps.length > 12 ? ' … (+' + (gaps.length - 12) + ' mas luma)' : '') +
    '<div class="small text-muted">Ang numero ay nagamit pero walang nakasave na dokumento. Alamin muna kung bakit bago i-VOID.</div></div>' +
    (canFix ? '<button class="btn btn-sm btn-outline-dark" onclick="mrifMonVoidGaps()"><i class="bi bi-x-octagon"></i> Mark as VOID</button>' : '') + '</div>';
}
async function mrifMonVoidGaps() {
  var gaps = (_mrifMon.gaps || []).slice(); if (!gaps.length) return;
  var reason = prompt(gaps.length + ' numero ang gagawing VOID (CANCELLED placeholder, may audit).\nDahilan:', 'Number issued but the form was not saved');
  if (reason === null) return; reason = String(reason).trim() || 'Number issued but the form was not saved';
  var user = localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || '';
  try {
    var res = await fetch(erpUrl('rpc/erp_void_missing_mrif'), { method: 'POST', headers: erpHeaders(), body: JSON.stringify({ p_numbers: gaps, p_reason: reason, p_user: user }) });
    var out = await res.json().catch(function () { return null; });
    if (!res.ok || !out || !out.success) throw new Error((out && (out.error || out.message)) || ('Error ' + res.status + ' — pinatakbo mo na ba ang mrif-atomic-create.sql?'));
    alert('VOID na: ' + (out.voided || []).length + ' / ' + gaps.length + ((out.skipped || []).length ? '\n\nHindi isinama:\n' + out.skipped.join('\n') : ''));
  } catch (e) { alert('Failed: ' + (e && e.message || e)); return; }
  if (typeof mrifMonLoad === 'function') mrifMonLoad(true);
}

// ═══════════════════════════════════════════════════════════
// PROCESS DATE — kung kelan binigay sa production ang item
// Source: erp_stock_ledger (OUT entries na may reference na MRIF), per MRIF + item code.
// Fallback: processed_at ng mismong document (kapag walang ledger match).
// ═══════════════════════════════════════════════════════════
function _procNorm(v) { return String(v == null ? '' : v).trim().toUpperCase(); }

async function mrifMonLoadProcessDates(force) {
  if (!force && _mrifMon.procLoadedAt && (Date.now() - _mrifMon.procLoadedAt) < _mrifMon.PROC_TTL) return false;
  try {
    var res = await Promise.all([
      erpFetchAll('erp_stock_ledger',
        'select=item_code,qty_out,reference_doc,transaction_date' +
        '&reference_doc=ilike.*MRIF*&qty_out=gt.0' +
        '&order=transaction_date.asc,item_code.asc,reference_doc.asc'),
      erpFetchAll('erp_documents',
        'select=doc_no,processed_at&doc_type=eq.MRIF&processed_at=not.is.null&order=doc_no.asc')
        .catch(function() { return []; })
    ]);

    var map = {}, refIdx = {}, docMap = {};
    (res[0] || []).forEach(function(r) {
      if (!r.reference_doc || !r.item_code || !r.transaction_date) return;
      var ref = _procNorm(r.reference_doc), code = _procNorm(r.item_code);
      var k = ref + '|' + code;
      if (!map[k]) {
        map[k] = [];
        (refIdx[code] = refIdx[code] || []).push(ref);
      }
      map[k].push({ ts: new Date(r.transaction_date).getTime(), qty: Number(r.qty_out || 0) });
    });
    (res[1] || []).forEach(function(d) {
      if (d.doc_no && d.processed_at) docMap[_procNorm(d.doc_no)] = new Date(d.processed_at).getTime();
    });

    _mrifMon.procMap = map;
    _mrifMon.procRefIndex = refIdx;
    _mrifMon.procDocMap = docMap;
    _mrifMon.procLoadedAt = Date.now();
    console.log('[MRIF Monitoring] Process dates loaded:', Object.keys(map).length, 'item issuances,', Object.keys(docMap).length, 'docs');
    return true;
  } catch (err) {
    console.warn('[mrifMonLoadProcessDates]', err);
    return false;   // hindi kritikal — "—" ang lalabas
  }
}

// Ibabalik: { ts, count, list:[{ts,qty}], source:'ledger'|'doc' } o null
function mrifMonGetProcess(it) {
  var no = _procNorm(it.mrif_no), code = _procNorm(it.item_code);
  if (!no || !code) return null;

  var list = _mrifMon.procMap[no + '|' + code];
  if (!list) {
    // fallback: baka may prefix/suffix ang reference_doc
    var refs = _mrifMon.procRefIndex[code] || [];
    for (var i = 0; i < refs.length; i++) {
      if (refs[i].indexOf(no) !== -1) { list = _mrifMon.procMap[refs[i] + '|' + code]; break; }
    }
  }
  if (list && list.length) {
    var last = list.reduce(function(m, x) { return x.ts > m ? x.ts : m; }, 0);
    return { ts: last, count: list.length, list: list, source: 'ledger' };
  }
  if (Number(it.issued_qty || 0) > 0 && _mrifMon.procDocMap[no]) {
    return { ts: _mrifMon.procDocMap[no], count: 1, list: [], source: 'doc' };
  }
  return null;
}

function mrifMonProcessCell(it) {
  var pr = mrifMonGetProcess(it);
  if (!pr) return '<span class="text-muted">—</span>';

  var fmtD = function(t) { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' }); };
  var fmtFull = function(t) {
    var d = new Date(t);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + ' ' +
           d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  };

  var tip, extra = '';
  if (pr.source === 'ledger') {
    var sorted = pr.list.slice().sort(function(a, b) { return a.ts - b.ts; });
    tip = 'Binigay sa production:\n' + sorted.map(function(x) { return fmtFull(x.ts) + ' — ' + erpNum(x.qty) + ' ' + (it.unit || ''); }).join('\n');
    if (pr.count > 1) extra = ' <span class="badge bg-light text-dark border" style="font-size:0.65rem;">×' + pr.count + '</span>';
  } else {
    tip = 'Petsa ng pag-process ng document (walang per-item record)';
    extra = ' <i class="bi bi-info-circle text-muted" style="font-size:0.7rem;"></i>';
  }
  return '<span title="' + erpEsc(tip) + '" style="white-space:nowrap;">' + erpEsc(fmtD(pr.ts)) + extra + '</span>';
}

function mrifMonComputeKPIs() {
  var items = _mrifMon.allItems;
  var totalDocs = {};
  var unserved = 0, partial = 0, served = 0;

  var cancelledDocs = {}, cancelledRows = 0;

  items.forEach(function(it) {
    var status = String(it.item_status || '').toUpperCase();
    if (status === 'CANCELLED') {            // hindi bilang sa Total / Items KPI
      cancelledRows++;
      if (it.mrif_no) cancelledDocs[it.mrif_no] = true;
      return;
    }
    if (it.mrif_no) totalDocs[it.mrif_no] = true;

    if (status === 'UNSERVED') unserved++;
    else if (status === 'PARTIAL') partial++;
    else if (status === 'SERVED') served++;
  });

  var totalDocsCount = Object.keys(totalDocs).length;

  // Update KPIs
  var el;
  el = document.getElementById('mrifMonKpiTotal');
  if (el) el.textContent = erpNum(totalDocsCount);
  
  el = document.getElementById('mrifMonKpiUnserved');
  if (el) el.textContent = erpNum(unserved);
  
  el = document.getElementById('mrifMonKpiPartial');
  if (el) el.textContent = erpNum(partial);
  
  el = document.getElementById('mrifMonKpiServed');
  if (el) el.textContent = erpNum(served);
  
  el = document.getElementById('mrifMonKpiItems');
  if (el) el.textContent = erpNum(items.length - cancelledRows);

  var nCancelled = Object.keys(cancelledDocs).length;
  el = document.getElementById('mrifMonKpiTotalSub');
  if (el) el.textContent = nCancelled ? 'excl. ' + nCancelled + ' cancelled' : 'All documents';

  // Update chip counts
  el = document.getElementById('chipCountAll');
  if (el) el.textContent = items.length;
  
  el = document.getElementById('chipCountUnserved');
  if (el) el.textContent = unserved;
  
  el = document.getElementById('chipCountPartial');
  if (el) el.textContent = partial;
  
  el = document.getElementById('chipCountServed');
  if (el) el.textContent = served;

  el = document.getElementById('chipCountCancelled');
  if (el) el.textContent = cancelledRows;
}

// ═══════════════════════════════════════════════════════════
// FILTERS
// ═══════════════════════════════════════════════════════════
function mrifMonApplyFilters() {
  var search = (document.getElementById('mrifMonSearchInput') ? document.getElementById('mrifMonSearchInput').value : '').toLowerCase().trim();
  var docStatus = (document.getElementById('mrifMonDocStatusFilter') ? document.getElementById('mrifMonDocStatusFilter').value : '');
  var requestor = (document.getElementById('mrifMonRequestorFilter') ? document.getElementById('mrifMonRequestorFilter').value : '');
  var client = (document.getElementById('mrifMonClientFilter') ? document.getElementById('mrifMonClientFilter').value : '');
  var dateFrom = (document.getElementById('mrifMonDateFrom') ? document.getElementById('mrifMonDateFrom').value : '');
  var dateTo = (document.getElementById('mrifMonDateTo') ? document.getElementById('mrifMonDateTo').value : '');

  var searchTokens = search ? search.split(/\s+/).filter(Boolean) : [];

  _mrifMon.filteredItems = _mrifMon.allItems.filter(function(it) {
    // Status filter (from chips)
    if (_mrifMon.activeStatusFilter) {
      var status = String(it.item_status || '').toUpperCase();
      if (status !== _mrifMon.activeStatusFilter) return false;
    }

    // Doc status filter — ang "UNSERVED" ay item-level status (item_status), ang iba ay doc_status
    if (docStatus === 'UNSERVED') {
      if (String(it.item_status || '').toUpperCase() !== 'UNSERVED') return false;
    } else if (docStatus && String(it.doc_status || '').toUpperCase() !== docStatus) return false;

    // Requestor filter
    if (requestor && String(it.requestor || '') !== requestor) return false;

    // Client filter
    if (client && String(it.client_name || '') !== client) return false;

    // Date range filter
    if (dateFrom || dateTo) {
      var reqDate = it.request_date ? new Date(it.request_date) : null;
      if (reqDate) {
        if (dateFrom) {
          var fromD = new Date(dateFrom + 'T00:00:00');
          if (reqDate < fromD) return false;
        }
        if (dateTo) {
          var toD = new Date(dateTo + 'T23:59:59');
          if (reqDate > toD) return false;
        }
      }
    }

    // Search filter — multi-word: lahat ng salita ay dapat nasa MRIF no., SO no., item code,
    // description, requestor, client, remarks, JO o project (hal. "truss tetanized")
    if (searchTokens.length) {
      var hay = [it.mrif_no, it.so_no, it.item_code, it.description, it.requestor,
                 it.client_name, it.remarks, it.jo_no, it.project].join(' ').toLowerCase();
      for (var t = 0; t < searchTokens.length; t++) {
        if (hay.indexOf(searchTokens[t]) === -1) return false;
      }
    }

    return true;
  });

  _mrifMon.currentPage = 1;
  mrifMonRender();
}

function mrifMonFilterStatus(status) {
  _mrifMon.activeStatusFilter = status;
  
  // Update chip UI
  document.querySelectorAll('.filter-chip').forEach(function(chip) {
    chip.classList.toggle('active', chip.getAttribute('data-status') === status);
  });

  // Update doc status filter to match
  var docStatusFilter = document.getElementById('mrifMonDocStatusFilter');
  if (docStatusFilter) {
    if (status === 'SERVED') docStatusFilter.value = 'COMPLETED';
    else if (status === 'PARTIAL') docStatusFilter.value = 'PARTIAL';
    else if (status === 'UNSERVED') docStatusFilter.value = 'UNSERVED';
    else docStatusFilter.value = '';
  }

  mrifMonApplyFilters();
}

function mrifMonFilterStatusChip(btn, status) {
  _mrifMon.activeStatusFilter = status;
  document.querySelectorAll('.filter-chip').forEach(function(chip) {
    chip.classList.remove('active');
  });
  if (btn) btn.classList.add('active');

  // Huwag magkasalungat ang chip at ang "UNSERVED" sa Doc Status dropdown
  var ds = document.getElementById('mrifMonDocStatusFilter');
  if (ds) {
    if (status === 'UNSERVED') ds.value = 'UNSERVED';
    else if (ds.value === 'UNSERVED') ds.value = '';
  }
  mrifMonApplyFilters();
}

// Doc Status dropdown — kapag UNSERVED ang pinili, sabay ding mag-highlight ang Unserved chip
function mrifMonOnDocStatusChange() {
  var ds = document.getElementById('mrifMonDocStatusFilter');
  var v = ds ? ds.value : '';
  var chipStatus = _mrifMon.activeStatusFilter;
  if (v === 'UNSERVED') chipStatus = 'UNSERVED';
  else if (chipStatus === 'UNSERVED') chipStatus = '';   // umalis sa UNSERVED → balik sa All
  _mrifMon.activeStatusFilter = chipStatus;
  document.querySelectorAll('.filter-chip').forEach(function(chip) {
    chip.classList.toggle('active', chip.getAttribute('data-status') === chipStatus);
  });
  mrifMonApplyFilters();
}

function mrifMonOnSearch() {
  clearTimeout(_mrifMon.searchTimer);
  _mrifMon.searchTimer = setTimeout(function() {
    mrifMonApplyFilters();
  }, 300);
}

function mrifMonClearFilters() {
  var s = document.getElementById('mrifMonSearchInput');
  var ds = document.getElementById('mrifMonDocStatusFilter');
  var r = document.getElementById('mrifMonRequestorFilter');
  var c = document.getElementById('mrifMonClientFilter');
  var df = document.getElementById('mrifMonDateFrom');
  var dt = document.getElementById('mrifMonDateTo');
  
  if (s) s.value = '';
  if (ds) ds.value = '';
  if (r) r.value = '';
  if (c) c.value = '';
  if (df) df.value = '';
  if (dt) dt.value = '';
  
  _mrifMon.activeStatusFilter = '';
  document.querySelectorAll('.filter-chip').forEach(function(chip) {
    chip.classList.toggle('active', chip.getAttribute('data-status') === '');
  });
  
  mrifMonApplyFilters();
}

async function mrifMonPopulateFilters() {
  // Populate requestors
  try {
    var rows = await erpFetchAll('v_mrif_monitoring', 'select=requestor&requestor=not.is.null&order=requestor.asc,mrif_no.asc,line_no.asc');
    var seen = {};
    var reqs = [];
    (rows || []).forEach(function(r) {
      var v = String(r.requestor || '').trim();
      if (v && !seen[v]) { seen[v] = true; reqs.push(v); }
    });
    var sel = document.getElementById('mrifMonRequestorFilter');
    reqs.sort().forEach(function(v) {
      var opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      sel.appendChild(opt);
    });
  } catch(e) { console.warn('Requestor filter:', e.message); }

  // Populate clients
  try {
    var rows2 = await erpFetchAll('v_mrif_monitoring', 'select=client_name&client_name=not.is.null&order=client_name.asc,mrif_no.asc,line_no.asc');
    var seen2 = {};
    var clients = [];
    (rows2 || []).forEach(function(r) {
      var v = String(r.client_name || '').trim();
      if (v && !seen2[v]) { seen2[v] = true; clients.push(v); }
    });
    var sel2 = document.getElementById('mrifMonClientFilter');
    clients.sort().forEach(function(v) {
      var opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      sel2.appendChild(opt);
    });
  } catch(e) { console.warn('Client filter:', e.message); }
}


// ═══════════════════════════════════════════════════════════
// TOTAL ISSUED (filtered rows only, per unit, cancelled excluded)
// ═══════════════════════════════════════════════════════════
function mrifMonIssuedTotals() {
  var byUnit = {}, order = [];
  _mrifMon.filteredItems.forEach(function(it) {
    if (String(it.item_status || '').toUpperCase() === 'CANCELLED') return;
    var q = Number(it.issued_qty || 0);
    if (!(q > 0)) return;
    var u = String(it.unit || '').trim() || '(no unit)';
    if (!(u in byUnit)) { byUnit[u] = 0; order.push(u); }
    byUnit[u] += q;
  });
  return order.map(function(u) { return { unit: u, qty: Math.round(byUnit[u] * 1000) / 1000 }; });
}

// ═══════════════════════════════════════════════════════════
// TOTAL UNSERVED (filtered rows) — sumusunod sa search / filters,
// kaya kapag nag-search ng specific item, makikita agad kung ilan ang unserved nito
// ═══════════════════════════════════════════════════════════
function mrifMonUnservedTotals() {
  var rows = 0, docs = {}, byUnit = {}, order = [];
  _mrifMon.filteredItems.forEach(function(it) {
    if (String(it.item_status || '').toUpperCase() !== 'UNSERVED') return;
    rows++;
    if (it.mrif_no) docs[it.mrif_no] = true;
    var q = Number(it.remaining_qty || 0);
    if (!(q > 0)) q = Number(it.requested_qty || 0) - Number(it.issued_qty || 0);
    if (!(q > 0)) return;
    var u = String(it.unit || '').trim() || '(no unit)';
    if (!(u in byUnit)) { byUnit[u] = 0; order.push(u); }
    byUnit[u] += q;
  });
  return {
    rows: rows,
    docs: Object.keys(docs).length,
    qty: order.map(function(u) { return { unit: u, qty: Math.round(byUnit[u] * 1000) / 1000 }; })
  };
}

function mrifMonRenderUnservedTotals() {
  var txt = document.getElementById('mrifMonUnservedText');
  var scope = document.getElementById('mrifMonUnservedScope');
  if (!txt) return;
  var t = mrifMonUnservedTotals();

  var v = function(id) { var e = document.getElementById(id); return e ? e.value : ''; };
  var filtered = !!(v('mrifMonSearchInput').trim() || v('mrifMonDocStatusFilter') || v('mrifMonRequestorFilter') ||
                    v('mrifMonClientFilter') || v('mrifMonDateFrom') || v('mrifMonDateTo') || _mrifMon.activeStatusFilter);
  if (scope) scope.textContent = filtered ? '(sa kasalukuyang search / filter)' : '(lahat ng items)';

  var out = erpNum(t.rows) + ' unserved item' + (t.rows === 1 ? '' : 's') + ' • ' +
            erpNum(t.docs) + ' MRIF';
  if (t.qty.length) {
    out += ' • Remaining: ' + t.qty.map(function(x) { return erpNum(x.qty) + ' ' + x.unit; }).join('  |  ');
  }
  // kung may search/filter, ipakita rin ang kabuuang unserved ng buong system
  if (filtered) {
    var all = 0;
    _mrifMon.allItems.forEach(function(it) { if (String(it.item_status || '').toUpperCase() === 'UNSERVED') all++; });
    out += '   (kabuuan sa lahat: ' + erpNum(all) + ')';
  }
  txt.textContent = out;
  txt.style.color = t.rows > 0 ? '#b91c1c' : '#64748b';
}

function mrifMonRenderTotals() {
  var box = document.getElementById('mrifMonTotals');
  var txt = document.getElementById('mrifMonTotalsText');
  if (!box || !txt) return;
  var t = mrifMonIssuedTotals();
  if (!t.length) { box.style.display = 'none'; return; }
  txt.textContent = t.map(function(x) { return erpNum(x.qty) + ' ' + x.unit; }).join('  |  ');
  box.style.display = '';
}

// ═══════════════════════════════════════════════════════════
// RENDER
// ═══════════════════════════════════════════════════════════
function mrifMonRender() {
  var tbody = document.getElementById('mrifMonTableBody');
  if (!tbody) return;

  var total = _mrifMon.filteredItems.length;
  var start = (_mrifMon.currentPage - 1) * _mrifMon.pageSize;
  var end = Math.min(start + _mrifMon.pageSize, total);
  var pageItems = _mrifMon.filteredItems.slice(start, end);
  mrifMonRenderTotals();
  mrifMonRenderUnservedTotals();

  // Update pagination
  var el;
  el = document.getElementById('mrifMonTableCount'); if (el) el.textContent = total + ' items';
  el = document.getElementById('mrifMonPageTotal'); if (el) el.textContent = total;
  el = document.getElementById('mrifMonPageStart'); if (el) el.textContent = total > 0 ? start + 1 : 0;
  el = document.getElementById('mrifMonPageEnd'); if (el) el.textContent = end;
  el = document.getElementById('mrifMonPageLabel'); if (el) el.textContent = 'Page ' + _mrifMon.currentPage;
  el = document.getElementById('mrifMonBtnPrev'); if (el) el.disabled = (_mrifMon.currentPage <= 1);
  el = document.getElementById('mrifMonBtnNext'); if (el) el.disabled = (end >= total);

  if (pageItems.length === 0) {
    tbody.innerHTML = '<tr><td colspan="15" class="erp-empty">' +
      '<i class="bi bi-inbox fs-2 d-block mb-2"></i>' +
      'No items match your filters.</td></tr>';
    return;
  }

  var html = '';
  pageItems.forEach(function(it) {
    var itemStatus = String(it.item_status || 'UNSERVED').toUpperCase();
    var rowClass = '';
    var statusBadge = '';
    
    var isCancelled = (itemStatus === 'CANCELLED');
    if (isCancelled) {
      rowClass = 'cancelled-row';
      statusBadge = '<span class="badge bg-secondary"><i class="bi bi-x-octagon-fill me-1"></i>CANCELLED</span>';
    } else if (itemStatus === 'UNSERVED') {
      rowClass = 'needs-attention';
      statusBadge = '<span class="badge bg-danger"><i class="bi bi-exclamation-triangle-fill me-1"></i>UNSERVED</span>';
    } else if (itemStatus === 'PARTIAL') {
      rowClass = 'partial-attention';
      statusBadge = '<span class="badge bg-warning text-dark"><i class="bi bi-hourglass-split me-1"></i>PARTIAL</span>';
    } else {
      rowClass = 'served-row';
      statusBadge = '<span class="badge bg-success"><i class="bi bi-check-circle-fill me-1"></i>SERVED</span>';
    }

    var dateStr = it.request_date ? new Date(it.request_date).toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', year: '2-digit'
    }) : '—';

    var requestedQty = Number(it.requested_qty || 0);
    var issuedQty = Number(it.issued_qty || 0);
    var remainingQty = Number(it.remaining_qty || 0);
    var remainingClass = remainingQty > 0 ? 'text-danger fw-bold' : 'text-muted';

    // Remarks — para sa CANCELLED, ang reason ng pag-cancel ang ipapakita
    var remarksCell;
    if (isCancelled) {
      var ci = it.cancel_info || {};
      var cWhen = ci.at ? (isNaN(new Date(ci.at).getTime()) ? ci.at : new Date(ci.at).toLocaleString()) : '';
      var cTip = 'CANCELLED' + (ci.by ? ' by ' + ci.by : '') + (cWhen ? ' · ' + cWhen : '') + '\nReason: ' + (ci.reason || '—');
      remarksCell = '<td title="' + erpEsc(cTip) + '" style="color:#b91c1c;"><i class="bi bi-x-octagon-fill me-1"></i>' +
        erpEsc(truncate(ci.reason || 'walang naka-save na reason', 30)) + '</td>';
    } else {
      remarksCell = '<td title="' + erpEsc(it.remarks || '') + '">' + erpEsc(truncate(it.remarks || '', 30)) + '</td>';
    }

    html += '<tr class="' + rowClass + '">' +
      '<td><code>' + erpEsc(it.mrif_no) + '</code></td>' +
      '<td>' + erpEsc(dateStr) + '</td>' +
      '<td>' + erpEsc(it.so_no || '—') + '</td>' +
      '<td>' + erpEsc(truncate(it.client_name || '—', 20)) + '</td>' +
      '<td class="text-center">' + (it.line_no || '—') + '</td>' +
      '<td><code style="font-size:0.72rem;">' + erpEsc(it.item_code) + '</code></td>' +
      '<td title="' + erpEsc(it.description || '') + '">' + erpEsc(truncate(it.description || '—', 50)) + '</td>' +
      '<td class="text-center">' + erpNum(requestedQty) + '</td>' +
      '<td class="text-center">' + (!isCancelled && issuedQty > 0 ? '<strong>' + erpNum(issuedQty) + '</strong>' : '—') + '</td>' +
      '<td class="text-center ' + remainingClass + '">' + (!isCancelled && remainingQty > 0 ? erpNum(remainingQty) : '—') + '</td>' +
      '<td class="text-center">' + mrifMonProcessCell(it) + '</td>' +
      '<td class="text-center">' + erpEsc(it.unit || '—') + '</td>' +
      '<td class="text-center">' + statusBadge + '</td>' +
      '<td>' + erpEsc(truncate(it.requestor || '—', 20)) + '</td>' +
      remarksCell +
    '</tr>';
  });
  tbody.innerHTML = html;
}

// ═══════════════════════════════════════════════════════════
// AUTO-REFRESH
// ═══════════════════════════════════════════════════════════
function mrifMonStartAutoRefresh() {
  if (!_mrifMon.autoRefreshEnabled) return;
  mrifMonStopAutoRefresh();
  _mrifMon.autoRefreshTimer = setInterval(function() {
    if (!document.hidden && _mrifMon.autoRefreshEnabled) {
      console.log('[MRIF Monitoring] Auto-refreshing...');
      mrifMonLoad();
    }
  }, _mrifMon.REFRESH_INTERVAL);
  console.log('[MRIF Monitoring] Auto-refresh started (every ' + (_mrifMon.REFRESH_INTERVAL/1000) + 's)');
}

function mrifMonStopAutoRefresh() {
  if (_mrifMon.autoRefreshTimer) {
    clearInterval(_mrifMon.autoRefreshTimer);
    _mrifMon.autoRefreshTimer = null;
  }
}

function mrifMonToggleAuto() {
  _mrifMon.autoRefreshEnabled = !_mrifMon.autoRefreshEnabled;
  var icon = document.getElementById('autoToggleIcon');
  var textEl = document.getElementById('liveUpdateText');
  
  if (_mrifMon.autoRefreshEnabled) {
    if (icon) icon.className = 'bi bi-pause-fill';
    if (textEl) textEl.textContent = 'Live';
    mrifMonStartAutoRefresh();
    erpShowToast('✅ Auto-refresh ON', 'success');
  } else {
    if (icon) icon.className = 'bi bi-play-fill';
    if (textEl) textEl.textContent = 'Paused';
    mrifMonStopAutoRefresh();
    erpShowToast('⏸️ Auto-refresh OFF', 'info');
  }
}

// ═══════════════════════════════════════════════════════════
// PAGINATION
// ═══════════════════════════════════════════════════════════
function mrifMonPagePrev() {
  if (_mrifMon.currentPage > 1) {
    _mrifMon.currentPage--;
    mrifMonRender();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function mrifMonPageNext() {
  var maxPage = Math.ceil(_mrifMon.filteredItems.length / _mrifMon.pageSize);
  if (_mrifMon.currentPage < maxPage) {
    _mrifMon.currentPage++;
    mrifMonRender();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

// ═══════════════════════════════════════════════════════════
// REFRESH
// ═══════════════════════════════════════════════════════════
function mrifMonRefresh() {
  erpShowToast('Refreshing...', 'info');
  mrifMonLoad();
  mrifMonCheckHealth();
}

// ═══════════════════════════════════════════════════════════
// EXPORT
// ═══════════════════════════════════════════════════════════
function mrifMonExport() {
  if (_mrifMon.filteredItems.length === 0) {
    erpShowToast('No data to export', 'warning');
    return;
  }

  var headers = [
    'MRIF No.', 'Date', 'SO No.', 'Client Name', 'Item#', 'Item Code',
    'Description', 'Req Qty', 'Issued Qty', 'Remaining', 'Process Date (Given to Production)', 'Unit',
    'Item Status', 'Requestor', 'Department', 'JO No.', 'Project', 'Remarks'
  ];

  var rows = _mrifMon.filteredItems.map(function(it) {
    return [
      it.mrif_no || '',
      it.request_date ? new Date(it.request_date).toLocaleDateString() : '',
      it.so_no || '',
      it.client_name || '',
      it.line_no || '',
      it.item_code || '',
      it.description || '',
      it.requested_qty || 0,
      it.issued_qty || 0,
      it.remaining_qty || 0,
      (function() {
        var pr = mrifMonGetProcess(it);
        if (!pr) return '';
        var d = new Date(pr.ts).toLocaleDateString() + ' ' + new Date(pr.ts).toLocaleTimeString();
        return pr.count > 1 ? d + ' (last of ' + pr.count + ' issuances)' : d;
      })(),
      it.unit || '',
      it.item_status || '',
      it.requestor || '',
      it.department || '',
      it.jo_no || '',
      it.project || '',
      (String(it.item_status || '').toUpperCase() === 'CANCELLED' ? 'CANCELLED: ' + ((it.cancel_info && it.cancel_info.reason) || '') : (it.remarks || ''))
    ];
  });

  var csv = headers.map(_csvEscMrifMon).join(',') + '\n';
  rows.forEach(function(row) { csv += row.map(_csvEscMrifMon).join(',') + '\n'; });

  // TOTAL rows (one per unit) under the Issued Qty column
  var _tot = mrifMonIssuedTotals();
  if (_tot.length) {
    csv += '\n';
    _tot.forEach(function(x) {
      var r = new Array(headers.length).fill('');
      r[6] = 'TOTAL ISSUED (' + x.unit + ')';
      r[8] = x.qty;
      r[11] = x.unit;
      csv += r.map(_csvEscMrifMon).join(',') + '\n';
    });
  }

  var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  var link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'MRIF_Monitoring_' + new Date().toISOString().slice(0, 10) + '.csv';
  link.click();
  erpShowToast('✅ Exported ' + rows.length + ' rows', 'success');
}

function _csvEscMrifMon(val) {
  if (val === null || val === undefined) return '';
  var s = String(val);
  if (s.indexOf(',') !== -1 || s.indexOf('"') !== -1 || s.indexOf('\n') !== -1) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

// ═══════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════
function erpNum(n) {
  if (n === null || n === undefined || isNaN(n)) return '0';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
}


// Remarks na system-default lang ("PENDING", "SERVED"...) ay hindi ipinapakita — manual input lang ng user ang lalabas
function mrifCleanRemarks(v) {
  var s = String(v == null ? '' : v).trim(); if (!s) return '';
  s = s.replace(/\s*\((SERVED|PENDING|PARTIAL|COMPLETE|COMPLETED|BALANCED)\)\s*/gi, ' ');
  s = s.replace(/\b(SERVED|PENDING|PARTIAL|COMPLETE|COMPLETED|BALANCED)\b/gi, '');
  return s.replace(/\s*\|\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
}
function truncate(str, max) {
  if (!str) return '';
  if (str.length <= max) return str;
  return str.substring(0, max) + '…';
}

function erpEsc(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function erpShowToast(msg, type) {
  var toastEl = document.getElementById('erpToast');
  if (!toastEl) { console.log('[Toast]', type, msg); return; }
  document.getElementById('erpToastBody').textContent = msg;
  bootstrap.Toast.getOrCreateInstance(toastEl, { delay: 3000 }).show();
}

console.log('✅ mrif-monitoring.js v1.0 loaded');
