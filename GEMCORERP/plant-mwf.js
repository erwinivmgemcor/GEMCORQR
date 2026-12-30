// MWF Meeting View: open JOs, items, department status and meeting notes
(function () {
  var box, notes = {}, noteErr = '', limit = 20;
  // Usernames allowed to update ALL departments from this view (meeting facilitator)
  var FACILITATORS = ['erwin'], meetingEdit = false;
  function isFacilitator() { return FACILITATORS.indexOf(String(localStorage.getItem('ivm_username') || '').toLowerCase()) > -1; }
  function h(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function $(id) { return document.getElementById(id); }
  function due(l) { return l.date_committed || l.requested_delivery || ''; }
  function late(l) { var d = due(l); return d && !l.overall_finished && String(d).slice(0, 10) < new Date().toLocaleDateString('en-CA'); }

  async function loadNotes() {
    try {
      var rows = await erpFetchAll('erp_plant_comments', 'select=line_key,body,author,for_dept,created_at&order=created_at.desc,id.desc') || [];
      notes = {}; noteErr = '';
      rows.forEach(function (r) { (notes[r.line_key] = notes[r.line_key] || []).push(r); });
    } catch (e) { noteErr = 'Notes could not be loaded. Make sure plant-monitor-flow.sql has been run.'; }
  }

  var opened = {}, all = {};
  function open_(l) { var s = l._d && l._d.stage; return s === 'PRE' || s === 'WIP'; }
  function cell(l, d) {
    var rem = String(l[d.rem] || (d.rem2 && l[d.rem2]) || '').trim();
    if (rem === '0') rem = '';
    return '<td class="' + (l[d.fin] ? 'ok' : '') + '">' + (l[d.fin] ? '✔ ' : '') + h(rem || (l[d.fin] ? '' : '—')) + '</td>';
  }
  function row(l) {
    var n = (notes[l.line_key] || [])[0], k = encodeURIComponent(l.line_key);
    return '<tr><td><input type="checkbox" class="mwf-ck" value="' + k + '"></td><td><b>' + h(l.item_no) + '</b></td><td class="desc">' + h(l.description) + '</td><td>' + h(l.qty) + ' ' + h(l.unit) + '</td>' +
      '<td class="' + (late(l) ? 'mwf-late' : '') + '">' + h(due(l) || '—') + '</td>' + PM_DEPTS.map(function (d) { return cell(l, d); }).join('') +
      '<td class="note">' + (n ? '<div class="mwf-note">' + h(n.body) + '<br><i>' + h(n.author) + ', ' + new Date(n.created_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }) + '</i></div>' : '') + '</td>' +
      '<td><button data-act="open" data-key="' + k + '" class="alt">Open</button></td></tr>';
  }
  function inside(k) {
    return '<div class="mwf-add"><label><input type="checkbox" data-all> Select all items</label> <button data-act="update">Update status of selected</button><br>' +
      '<select><option value="">General note (note only)</option>' + PM_DEPTS.map(function (d) { return '<option value="' + d.id + '">' + h(d.label) + '</option>'; }).join('') + ['Engineering', 'QC', 'Logistics'].map(function (x) { return '<option value="note:' + x + '">' + x + ' (note only)</option>'; }).join('') + '</select>' +
      '<input class="txt" placeholder="Meeting note / remarks for selected items"><button data-act="save">Save</button></div>' +
      '<div style="overflow-x:auto"><table><tr><th></th><th>Item</th><th>Description</th><th>Qty</th><th>Due</th>' + PM_DEPTS.map(function (d) { return '<th>' + h(d.label) + '</th>'; }).join('') + '<th>Meeting note</th><th></th></tr>' +
      all[k].map(row).join('') + '</table></div>';
  }
  function fillMonths() {
    var m = {}, cur = $('mwfMonth').value;
    PM.lines.forEach(function (l) { if (open_(l) && l._month) m[l._month] = 1; });
    $('mwfMonth').innerHTML = '<option value="">All months (SOF received)</option>' + Object.keys(m).sort().reverse().map(function (x) {
      return '<option value="' + x + '">' + new Date(x + '-01T00:00:00').toLocaleDateString('en-PH', { month: 'long', year: 'numeric' }) + '</option>'; }).join('');
    $('mwfMonth').value = cur;
  }

  function draw() {
    var q = $('mwfQ').value.trim().toUpperCase(), dept = $('mwfDept').value, only = $('mwfLate').checked, month = $('mwfMonth').value;
    all = {};
    PM.lines.forEach(function (l) {
      if (l._d && l._d.stage === 'CANCELLED') return;
      var k = l.jo_no + '|' + l.sof_no;
      (all[k] = all[k] || []).push(l);
    });
    function lates(k) { return all[k].filter(function (l) { return open_(l) && late(l); }).length; }
    var keys = Object.keys(all).filter(function (k) {
      var items = all[k], f = items[0], pend = items.filter(open_);
      if (!pend.length) return false;
      if (q && [f.sof_no, f.jo_no, f._client, f._project].join(' ').toUpperCase().indexOf(q) < 0) return false;
      if (month && !pend.some(function (l) { return l._month === month; })) return false;
      if (dept && !pend.some(function (l) { return !l[dept]; })) return false;
      return !only || lates(k) > 0;
    }).sort(function (a, b) { return lates(b) - lates(a); });
    $('mwfBody').innerHTML = (noteErr ? '<p class="mwf-late">' + noteErr + '</p>' : '') + '<p><b>' + keys.length + ' open JO(s)</b>. Click a JO to view its items.</p>' +
      keys.slice(0, limit).map(function (k) {
        var f = all[k][0], done = all[k].filter(function (l) { return !open_(l); }).length, d = lates(k);
        return '<details data-jo="' + h(k) + '"' + (opened[k] ? ' open' : '') + '><summary><b>JO# ' + h(f.jo_no) + ' · SO# ' + h(f.sof_no) + '</b> — ' + h(f._client) + ' · ' + h(f._project) +
          '<span> ' + done + '/' + all[k].length + ' items completed' + (d ? ' · <b class="mwf-late">' + d + ' delayed</b>' : '') + '</span></summary>' + (opened[k] ? inside(k) : '') + '</details>';
      }).join('') + (keys.length > limit ? '<button id="mwfMore">Show more</button>' : '');
    $('mwfBody').querySelectorAll('details').forEach(function (el) {
      el.addEventListener('toggle', function () {
        var k = el.dataset.jo;
        if (el.open) { opened[k] = true; if (!el.querySelector('table')) el.insertAdjacentHTML('beforeend', inside(k)); }
        else delete opened[k];
      });
    });
  }

  async function onClick(e) {
    if (e.target.id === 'mwfClose') { box.hidden = true; return; }
    if (e.target.id === 'mwfMore') { limit += 20; return draw(); }
    if (e.target.hasAttribute('data-all')) return e.target.closest('details').querySelectorAll('.mwf-ck').forEach(function (c) { c.checked = e.target.checked; });
    var act = e.target.dataset.act; if (!act) return;
    if (act === 'open') { meetingEdit = true; return pmOpenLine(e.target.dataset.key); }
    var jo = e.target.closest('details');
    var keys = Array.from(jo.querySelectorAll('.mwf-ck:checked')).map(function (c) { return decodeURIComponent(c.value); });
    if (!keys.length) return erpShowToast('Select at least one item.', 'warning');
    if (act === 'update') {  // gamit ang dating bulk update at permissions nito
      if (!pmCanEditAny()) return erpShowToast('Your account is not allowed to update.', 'warning');
      Object.keys(PM_SEL).forEach(function (k) { delete PM_SEL[k]; });
      keys.forEach(function (k) { PM_SEL[k] = true; });
      meetingEdit = true;
      return pmBulkOpen();
    }
    var body = jo.querySelector('.txt').value.trim(); if (!body) return erpShowToast('Enter a note first.', 'warning');
    e.target.disabled = true;
    var lines = PM.lines.filter(function (l) { return keys.indexOf(l.line_key) > -1; });
    var choice = jo.querySelector('select').value, dept = PM_DEPTS.find(function (d) { return d.id === choice; });
    var label = dept ? dept.label : choice.replace('note:', '') || null;
    var updated = false, failed = '';
    if (dept) {  // write the text into the department column, with history log
      if (!isFacilitator() && !pmCanEdit(dept.id)) failed = 'Your account cannot update ' + dept.label + '.';
      else {
        var vals = {}; vals[dept.rem] = body;
        var built = pmBuildPatch(PM_SECTIONS[dept.id], vals, lines);
        if (built.error) failed = built.error;
        else try { await pmApplyPatch(lines, built.patch, dept.id); pmAfterSave(null); updated = true; }
        catch (err) { failed = String(err.message || err); }
      }
      if (failed) { e.target.disabled = false; return erpShowToast(failed, 'danger'); }
    }
    var rows = lines.map(function (l) {
      return { line_key: l.line_key, sof_no: l.sof_no, jo_no: l.jo_no, body: '[MWF] ' + body, for_dept: label,
        author: localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username'), author_role: localStorage.getItem('ivm_userRole'), author_dept: localStorage.getItem('ivm_userDepartment') }; });
    var res = await fetch(erpUrl('erp_plant_comments'), { method: 'POST', headers: erpHeaders({ 'Prefer': 'return=minimal' }), body: JSON.stringify(rows) });
    if (!res.ok) { e.target.disabled = false; return erpShowToast((updated ? label + ' was updated, but the ' : 'The ') + 'note was not saved (' + res.status + ').', 'danger'); }
    erpShowToast(updated ? label + ' updated and note saved.' : 'Note saved.', 'success');
    await loadNotes(); draw();
  }

  async function open() {
    if (!box) {
      var st = document.createElement('style');
      st.textContent = '#mwf{position:fixed;inset:0;z-index:1045;overflow:auto;background:#f3f4f6;color:#111827;font-size:18px;padding:16px}#mwf input,#mwf select,#mwf button{font-size:18px;min-height:48px;border-radius:8px;border:1px solid #6b7280;padding:0 12px;margin:4px}#mwf button{background:#1e3a8a;color:#fff}#mwf button.alt{background:#fff;color:#1e3a8a}#mwf input[type=checkbox]{min-height:24px;width:24px}#mwf section{background:#fff;border-radius:12px;padding:16px;margin:12px 0}.mwf-line{border-top:2px solid #e5e7eb;padding:12px 0}.mwf-chip{display:inline-block;border:2px solid #9ca3af;border-radius:8px;padding:4px 10px;margin:4px}.mwf-chip.ok{background:#dcfce7;border-color:#15803d}.mwf-chip small{display:block;max-width:220px}.mwf-late{color:#b91c1c;font-weight:700}.mwf-note{background:#fef9c3;padding:6px 10px;margin:4px 0;border-radius:6px}.mwf-add input.txt{width:min(420px,90%)}#mwf summary{cursor:pointer;font-size:19px;min-height:40px}#mwf summary span{display:block;font-size:16px}#mwf details{background:#fff;border-radius:12px;padding:14px;margin:10px 0}#mwf table{border-collapse:collapse;font-size:15px;width:100%}#mwf th,#mwf td{border:1px solid #d1d5db;padding:6px;vertical-align:top}#mwf th{background:#e5e7eb}#mwf td.ok{background:#dcfce7}#mwf td.desc{min-width:240px}#mwf td.note{min-width:160px}';
      document.head.appendChild(st);
      box = document.createElement('div'); box.id = 'mwf';
      box.innerHTML = '<button id="mwfClose">← Back to Plant Monitoring</button><h2>MWF Meeting View</h2>' +
        '<select id="mwfMonth"><option value="">All months</option></select><input id="mwfQ" placeholder="Search JO, SO, client"><select id="mwfDept"><option value="">All departments</option>' +
        PM_DEPTS.map(function (d) { return '<option value="' + d.fin + '">Not finished: ' + h(d.label) + '</option>'; }).join('') +
        '</select><label><input type="checkbox" id="mwfLate"> Delayed only</label><div id="mwfBody">Loading…</div>';
      document.body.appendChild(box);
      box.addEventListener('click', onClick);
      ['mwfMonth', 'mwfQ', 'mwfDept', 'mwfLate'].forEach(function (i) { $(i).addEventListener('input', function () { limit = 20; draw(); }); });
      document.addEventListener('hidden.bs.modal', function () { meetingEdit = false; if (!box.hidden) draw(); });
    }
    box.hidden = false;
    await loadNotes(); fillMonths(); draw();
  }

  window.addEventListener('load', function () {
    var baseCanEdit = window.pmCanEdit;
    window.pmCanEdit = function (id) { return (meetingEdit && isFacilitator()) || (!!baseCanEdit && baseCanEdit(id)); };
    var b = document.createElement('button');
    b.className = 'btn btn-primary btn-lg'; b.textContent = '📋 MWF Meeting View';
    b.style.cssText = 'position:fixed;right:24px;bottom:24px;z-index:1040';
    b.onclick = open;
    document.body.appendChild(b);
  });
})();
