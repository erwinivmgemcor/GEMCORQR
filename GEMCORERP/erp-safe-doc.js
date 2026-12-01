// ============================================================
// GEMCOR ERP — Safe document numbering (v1.0)
// Problem it fixes: the form asked the database for the next MRIF number FIRST, then saved the document, then the items.
// If the connection dropped (or the tab was closed) in between, the number was used up but no document existed → a gap in the series.
// What this does instead:
//   1. The number that was obtained is remembered on this device (localStorage) until the document is fully saved.
//      The next submit REUSES that same number instead of taking a new one — so a failed save never burns a number.
//   2. The document and the items are saved with automatic retries. A retry never creates a duplicate (it looks for the number first).
//   3. If the header was saved but the items could not be, the document is marked CANCELLED ("AUTO-VOID") so the number stays
//      visible in MRIF Monitoring instead of leaving an invisible empty document.
// v1.1: for MRIF it first calls the database function erp_create_mrif() — number + document + items in ONE transaction (all-or-nothing).
//       The steps above are only the FALLBACK when that function is not installed yet.
// Usage:  var r = await ErpSafeDoc.create({ prefix:'MRIF', suffix:'busbarring', header:{...no doc_no...}, items:function(docId, docNo){ return [...]; } });
// ============================================================
(function () {
  if (window.ErpSafeDoc) return;
  var KEY = 'erp_pending_docno_', MAX_AGE = 48 * 3600 * 1000;

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function retry(fn, tries) {
    var last;
    for (var i = 1; i <= tries; i++) {
      try { return await fn(i); }
      catch (e) { last = e; if (e && e.noRetry) throw e; if (i < tries) await sleep(500 * i * i); }
    }
    throw last;
  }
  function readPending(prefix) { try { var p = JSON.parse(localStorage.getItem(KEY + prefix) || 'null'); return p && p.num && (Date.now() - p.ts) < MAX_AGE ? p : null; } catch (e) { return null; } }
  function writePending(prefix, num) { try { localStorage.setItem(KEY + prefix, JSON.stringify({ num: num, ts: Date.now(), user: localStorage.getItem('ivm_username') || '' })); } catch (e) {} }
  function clearPending(prefix) { try { localStorage.removeItem(KEY + prefix); } catch (e) {} }
  function pad(n) { return String(n).padStart(7, '0'); }

  async function getJson(table, query) {
    var res = await fetch(erpUrl(table) + '?' + query, { method: 'GET', headers: erpHeaders(), cache: 'no-store' });
    if (!res.ok) throw new Error('Lookup failed: ' + res.status);
    return res.json();
  }
  // Is there already a document with this number (any suffix, any status)?
  async function findDoc(prefix, num) {
    var rows = await getJson('documents', 'select=*&doc_no=like.' + encodeURIComponent(prefix + pad(num)) + '*&limit=1');
    return rows && rows[0] ? rows[0] : null;
  }
  async function nextNumber(prefix) {
    var p = readPending(prefix);
    if (p) {
      var used = null; try { used = await findDoc(prefix, p.num); } catch (e) { used = null; }
      if (!used) return { num: Number(p.num), reused: true };       // earlier attempt never produced a document → reuse its number
      clearPending(prefix);                                          // it was saved after all → take a fresh one
    }
    var n = await retry(async function () {
      var res = await fetch(erpUrl('rpc/get_next_doc_number'), { method: 'POST', headers: erpHeaders(), body: JSON.stringify({ p_prefix: prefix }) });
      if (!res.ok) throw new Error('Number request failed: ' + res.status);
      var v = await res.json();
      if (!v || typeof v !== 'number') throw new Error('Invalid number from database');
      return v;
    }, 3);
    writePending(prefix, n);                                         // remembered until the document is fully saved
    return { num: n, reused: false };
  }

  // ── Preferred path: one database transaction (needs mrif-atomic-create.sql) ──
  var KEYK = 'erp_create_key_';
  function newKey() { try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {} return 'k' + Date.now() + '-' + Math.random().toString(36).slice(2, 10); }
  async function createAtomic(opts) {
    var key = null; try { key = localStorage.getItem(KEYK + opts.prefix); } catch (e) {}
    if (!key) { key = newKey(); try { localStorage.setItem(KEYK + opts.prefix, key); } catch (e) {} }
    var itemsArr = opts.items(null, null).map(function (r) { return { item_code: r.item_code, description: r.description, requested_qty: r.requested_qty, issued_qty: r.issued_qty, unit: r.unit, remarks: r.remarks }; });
    var body = JSON.stringify({ p_header: opts.header, p_items: itemsArr, p_suffix: opts.suffix || '', p_client_key: key, p_user: localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username') || null });
    var lastErr = null;
    for (var i = 1; i <= 3; i++) {
      var res;
      try { res = await fetch(erpUrl('rpc/erp_create_mrif'), { method: 'POST', headers: erpHeaders(), body: body }); }
      catch (netErr) { lastErr = netErr; await sleep(600 * i); continue; }             // no response: same key → safe to try again, never a 2nd MRIF
      if (res.status === 404) return null;                                              // function not installed → use the fallback
      var out = null; try { out = await res.json(); } catch (e) {}
      if (res.ok && out && out.success) { try { localStorage.removeItem(KEYK + opts.prefix); } catch (e) {} return { docNo: out.doc_no, doc: { id: out.id, doc_no: out.doc_no }, reusedNumber: false, duplicate: !!out.duplicate }; }
      if (res.status >= 500 && i < 3) { lastErr = new Error('Server ' + res.status); await sleep(600 * i); continue; }
      // a definite answer from the database (validation / error): nothing was saved, nothing was used
      try { localStorage.removeItem(KEYK + opts.prefix); } catch (e) {}
      var msg = (out && (out.error || out.message)) || ('Save failed: ' + res.status);
      if (out && out.code === 'PGRST202') return null;                                  // function not found
      var er = new Error(msg + ' — Walang nasayang na numero at walang nasave.'); er.noRetry = true; throw er;
    }
    // no answer at all after 3 tries: keep the key so the next Submit cannot create a duplicate if it did go through
    var e2 = new Error((lastErr && lastErr.message || 'No connection') + ' — Hindi na-save. Walang nasayang na numero. Subukan ulit.'); throw e2;
  }

  async function create(opts) {
    if (opts.prefix === 'MRIF' && opts.atomic !== false) { var r0 = await createAtomic(opts); if (r0) return r0; }
    var prefix = opts.prefix, suffix = opts.suffix ? '-' + opts.suffix : '';
    var nn = await nextNumber(prefix), num = nn.num;
    var docNo = prefix + pad(num) + suffix, doc = null;

    // 1) header — retry; a retry first checks whether the earlier attempt actually went through
    try {
      doc = await retry(async function () {
        var found = await findDoc(prefix, num).catch(function () { return null; });
        if (found) return found;
        var body = Object.assign({}, opts.header, { doc_no: docNo });
        var res = await fetch(erpUrl('documents'), { method: 'POST', headers: erpHeaders({ 'Prefer': 'return=representation' }), body: JSON.stringify(body) });
        if (res.status === 409) { var again = await findDoc(prefix, num); if (again) return again; }
        if (!res.ok) { var t = ''; try { t = await res.text(); } catch (e) {} var er = new Error('Insert doc failed: ' + res.status + ' ' + t); if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429 && res.status !== 409) er.noRetry = true; throw er; }
        var arr = await res.json(); if (!arr || !arr[0] || !arr[0].id) throw new Error('No document ID returned');
        return arr[0];
      }, 3);
    } catch (e) {
      // Nothing was saved. The number stays reserved on this device and the next submit reuses it.
      e.message = (e.message || 'Save failed') + ' — Hindi nasayang ang number ' + prefix + pad(num) + '. Gagamitin ulit ito sa susunod na Submit.';
      throw e;
    }
    docNo = doc.doc_no || docNo;

    // 2) items — retry; skip if a previous attempt already saved them (one POST is all-or-nothing, so any row means complete)
    try {
      await retry(async function () {
        var have = await getJson('doc_items', 'select=id&document_id=eq.' + doc.id + '&limit=1');
        if (have && have.length) return true;
        var payload = opts.items(doc.id, docNo);
        var res = await fetch(erpUrl('doc_items'), { method: 'POST', headers: erpHeaders(), body: JSON.stringify(payload) });
        if (!res.ok) { var t = ''; try { t = await res.text(); } catch (e) {} throw new Error('Insert items failed: ' + res.status + ' ' + t); }
        return true;
      }, 3);
    } catch (e) {
      // Header exists but items do not → never leave an invisible empty document. Cancel it with the existing erp_cancel_mrif (reason goes to the audit table).
      try {
        await fetch(erpUrl('rpc/erp_cancel_mrif'), { method: 'POST', headers: erpHeaders(), body: JSON.stringify({ p_doc_no: docNo, p_reason: 'AUTO-VOID: items were not saved (' + String(e.message || '').slice(0, 100) + ')', p_user: 'SYSTEM', p_login: localStorage.getItem('ivm_username') || null }) });
      } catch (e2) {}
      clearPending(prefix);
      e.message = (e.message || 'Save failed') + ' — Na-void ang ' + docNo + ' (makikita sa MRIF Monitoring bilang CANCELLED). Gumawa ulit ng bagong request.';
      throw e;
    }
    clearPending(prefix);
    return { docNo: docNo, doc: doc, reusedNumber: nn.reused };
  }

  window.ErpSafeDoc = { create: create, pendingNumber: function (prefix) { var p = readPending(prefix); return p ? p.num : null; } };
})();
