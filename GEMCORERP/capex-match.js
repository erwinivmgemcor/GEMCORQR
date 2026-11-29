/* GEMCOR ERP — CAPEX receiving matcher (shared by capex.js and notifications.js)
   Matches the items of MRRs that carry a CAPEX line's PO no. to the CAPEX lines, so a PO that is only
   partly delivered is shown as "3 of 5" instead of "received".  Pure functions, no DOM / network. */
(function (root) {
  'use strict';
  var STOP = { the: 1, and: 1, for: 1, with: 1, of: 1, a: 1, an: 1, to: 1, in: 1, pcs: 1, pc: 1, set: 1, unit: 1 };
  function tokens(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(function (t) { return t.length > 1 && !STOP[t]; });
  }
  function uniq(arr) { var o = {}; arr.forEach(function (t) { o[t] = 1; }); return Object.keys(o); }
  function score(a, b) {   // shared words / words of the shorter text (0..1)
    var A = uniq(tokens(a)), B = uniq(tokens(b)); if (!A.length || !B.length) return 0;
    var hit = A.filter(function (t) { return B.indexOf(t) !== -1; }).length;
    return hit / Math.min(A.length, B.length);
  }
  function itemQty(it) { return Number(it.received_qty || it.qty_received || it.requested_qty || it.qty || 0); }
  /* lines: [{id, description, qty}]   items: [{doc_no, description, <qty fields>, date}]
     -> { byLine: {id: {qty, docs:[], date}}, unmatched: [items] } */
  function allocate(lines, items) {
    var out = { byLine: {}, unmatched: [] };
    (lines || []).forEach(function (l) { out.byLine[l.id] = { qty: 0, docs: [], date: '' }; });
    function give(l, it) {
      var o = out.byLine[l.id]; o.qty += itemQty(it);
      if (it.doc_no && o.docs.indexOf(it.doc_no) === -1) o.docs.push(it.doc_no);
      if (it.date && it.date > o.date) o.date = it.date;
    }
    (items || []).forEach(function (it) {
      if (!(lines || []).length) return;
      if (lines.length === 1) return give(lines[0], it);        // one line on this PO: everything on the MRR is for it
      var best = null, bs = 0;
      lines.forEach(function (l) { var s = score(it.description, l.description); if (s > bs) { bs = s; best = l; } });
      if (best && bs >= 0.5) give(best, it); else out.unmatched.push(it);
    });
    // one leftover item and exactly one line that got nothing: they belong together
    if (out.unmatched.length === 1) {
      var zero = (lines || []).filter(function (l) { return out.byLine[l.id].qty === 0; });
      if (zero.length === 1) { give(zero[0], out.unmatched[0]); out.unmatched = []; }
    }
    return out;
  }
  root.CXMatch = { tokens: tokens, score: score, allocate: allocate, itemQty: itemQty };
  if (typeof module !== 'undefined') module.exports = root.CXMatch;
})(typeof window !== 'undefined' ? window : globalThis);
