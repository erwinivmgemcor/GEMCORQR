// MWF Meeting View: malalaking letra, bawat JO at line, status ng department at meeting notes
(function () {
  var box, notes = {}, noteErr = '', limit = 20;
  function h(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function $(id) { return document.getElementById(id); }
  function due(l) { return l.date_committed || l.requested_delivery || ''; }
  function late(l) { var d = due(l); return d && !l.overall_finished && String(d).slice(0, 10) < new Date().toLocaleDateString('en-CA'); }

  async function loadNotes() {
    try {
      var rows = await erpFetchAll('erp_plant_comments', 'select=line_key,body,author,for_dept,created_at&order=created_at.desc,id.desc') || [];
      notes = {}; noteErr = '';
      rows.forEach(function (r) { (notes[r.line_key] = notes[r.line_key] || []).push(r); });
    } catch (e) { noteErr = 'Hindi ma-load ang notes. Siguraduhing na-run ang plant-monitor-flow.sql.'; }
  }

  function card(l) {
    var key = encodeURIComponent(l.line_key);
    var chips = PM_DEPTS.map(function (d) {
      var ok = !!l[d.fin], rem = l[d.rem] || (d.rem2 && l[d.rem2]) || '';
      return '<span class="mwf-chip ' + (ok ? 'ok' : '') + '">' + (ok ? '✔ ' : '○ ') + h(d.label) + (rem ? '<small>' + h(rem) + '</small>' : '') + '</span>';
    }).join('');
    var list = (notes[l.line_key] || []).slice(0, 3).map(function (n) {
      return '<div class="mwf-note"><b>' + new Date(n.created_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }) + (n.for_dept ? ' · ' + h(n.for_dept) : '') + ':</b> ' + h(n.body) + ' <i>— ' + h(n.author) + '</i></div>';
    }).join('');
    return '<div class="mwf-line" data-key="' + key + '"><div><b>Line ' + h(l.item_no) + '</b> — ' + h(l.description) + ' (' + h(l.qty) + ' ' + h(l.unit) + ')</div>' +
      '<div class="' + (late(l) ? 'mwf-late' : '') + '">Due: ' + h(due(l) || 'walang petsa') + (late(l) ? ' · DELAYED' : '') + '</div>' +
      '<div>' + chips + '</div>' + list +
      '<div class="mwf-add"><select><option value="">Para kanino?</option>' + PM_DEPTS.map(function (d) { return '<option>' + h(d.label) + '</option>'; }).join('') + '<option>Engineering</option><option>QC</option><option>Logistics</option></select>' +
      '<input placeholder="Note mula sa meeting"><button data-act="save">Save note</button><button data-act="open" class="alt">Update status</button></div></div>';
  }

  function draw() {
    var q = $('mwfQ').value.trim().toUpperCase(), dept = $('mwfDept').value, only = $('mwfLate').checked, groups = {}, keys = [];
    PM.lines.forEach(function (l) {
      var st = l._d && l._d.stage;
      if (st !== 'PRE' && st !== 'WIP') return;
      if (q && [l.sof_no, l.jo_no, l._client, l._project].join(' ').toUpperCase().indexOf(q) < 0) return;
      if (dept && l[dept]) return;
      if (only && !late(l)) return;
      var k = l.jo_no + '|' + l.sof_no;
      if (!groups[k]) { groups[k] = []; keys.push(k); }
      groups[k].push(l);
    });
    keys.sort(function (a, b) { return groups[b].filter(late).length - groups[a].filter(late).length; });
    $('mwfBody').innerHTML = (noteErr ? '<p class="mwf-late">' + noteErr + '</p>' : '') + '<p>' + keys.length + ' JO na hindi pa tapos</p>' +
      keys.slice(0, limit).map(function (k) {
        var f = groups[k][0];
        return '<section><h3>JO ' + h(f.jo_no) + ' · SOF ' + h(f.sof_no) + '</h3><div>' + h(f._client) + ' — ' + h(f._project) + '</div>' + groups[k].map(card).join('') + '</section>';
      }).join('') + (keys.length > limit ? '<button id="mwfMore">Ipakita pa</button>' : '');
  }

  async function onClick(e) {
    if (e.target.id === 'mwfClose') { box.hidden = true; return; }
    if (e.target.id === 'mwfMore') { limit += 20; return draw(); }
    var act = e.target.dataset.act; if (!act) return;
    var row = e.target.closest('.mwf-line'), key = decodeURIComponent(row.dataset.key);
    if (act === 'open') return pmOpenLine(row.dataset.key);
    var body = row.querySelector('input').value.trim(), l = PM.lines.find(function (x) { return x.line_key === key; });
    if (!body || !l) return erpShowToast('Isulat muna ang note.', 'warning');
    e.target.disabled = true;
    var res = await fetch(erpUrl('erp_plant_comments'), { method: 'POST', headers: erpHeaders({ 'Prefer': 'return=minimal' }), body: JSON.stringify({
      line_key: key, sof_no: l.sof_no, jo_no: l.jo_no, body: '[MWF] ' + body, for_dept: row.querySelector('select').value || null,
      author: localStorage.getItem('ivm_userFullname') || localStorage.getItem('ivm_username'), author_role: localStorage.getItem('ivm_userRole'), author_dept: localStorage.getItem('ivm_userDepartment') }) });
    if (!res.ok) { e.target.disabled = false; return erpShowToast('Hindi na-save ang note (' + res.status + ').', 'danger'); }
    await loadNotes(); draw();
  }

  async function open() {
    if (!box) {
      var st = document.createElement('style');
      st.textContent = '#mwf{position:fixed;inset:0;z-index:1045;overflow:auto;background:#f3f4f6;color:#111827;font-size:18px;padding:16px}#mwf input,#mwf select,#mwf button{font-size:18px;min-height:48px;border-radius:8px;border:1px solid #6b7280;padding:0 12px;margin:4px}#mwf button{background:#1e3a8a;color:#fff}#mwf button.alt{background:#fff;color:#1e3a8a}#mwf input[type=checkbox]{min-height:24px;width:24px}#mwf section{background:#fff;border-radius:12px;padding:16px;margin:12px 0}.mwf-line{border-top:2px solid #e5e7eb;padding:12px 0}.mwf-chip{display:inline-block;border:2px solid #9ca3af;border-radius:8px;padding:4px 10px;margin:4px}.mwf-chip.ok{background:#dcfce7;border-color:#15803d}.mwf-chip small{display:block;max-width:220px}.mwf-late{color:#b91c1c;font-weight:700}.mwf-note{background:#fef9c3;padding:6px 10px;margin:4px 0;border-radius:6px}.mwf-add input{width:min(420px,90%)}';
      document.head.appendChild(st);
      box = document.createElement('div'); box.id = 'mwf';
      box.innerHTML = '<button id="mwfClose">← Bumalik sa Plant Monitoring</button><h2>MWF Meeting View</h2>' +
        '<input id="mwfQ" placeholder="Hanapin: JO, SOF, client"><select id="mwfDept"><option value="">Lahat ng department</option>' +
        PM_DEPTS.map(function (d) { return '<option value="' + d.fin + '">Hindi pa tapos sa ' + h(d.label) + '</option>'; }).join('') +
        '</select><label><input type="checkbox" id="mwfLate"> Delayed lang</label><div id="mwfBody">Loading…</div>';
      document.body.appendChild(box);
      box.addEventListener('click', onClick);
      ['mwfQ', 'mwfDept', 'mwfLate'].forEach(function (i) { $(i).addEventListener('input', function () { limit = 20; draw(); }); });
      document.addEventListener('hidden.bs.modal', function () { if (!box.hidden) draw(); });
    }
    box.hidden = false;
    await loadNotes(); draw();
  }

  window.addEventListener('load', function () {
    var b = document.createElement('button');
    b.className = 'btn btn-primary btn-lg'; b.textContent = '📋 MWF Meeting View';
    b.style.cssText = 'position:fixed;right:24px;bottom:24px;z-index:1040';
    b.onclick = open;
    document.body.appendChild(b);
  });
})();
