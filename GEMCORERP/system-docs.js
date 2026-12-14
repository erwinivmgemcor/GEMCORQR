// ═══════════════════════════════════════════════════════════════════════
// System Documentation viewer — shows docs/SYSTEM_DOCUMENTATION.md and docs/CHANGELOG.md
// The two .md files live in the repository (GitHub renders them too); this page only displays them.
// To update the documentation: edit the .md files and upload them with the code — no change to this page is needed.
// ═══════════════════════════════════════════════════════════════════════
var SD = {
  files: { doc: 'docs/SYSTEM_DOCUMENTATION.md', log: 'docs/CHANGELOG.md' },
  names: { doc: 'GEMCOR-ERP-System-Documentation.md', log: 'GEMCOR-ERP-Change-Log.md' },
  text: {}, tab: 'doc', libs: null
};

function sdLoadScript(src) {
  return new Promise(function (resolve, reject) {
    var s = document.createElement('script'); s.src = src; s.onload = resolve; s.onerror = function () { reject(new Error('Cannot load ' + src)); };
    document.head.appendChild(s);
  });
}
function sdLibs() {
  if (!SD.libs) {
    SD.libs = Promise.all([
      window.marked ? 0 : sdLoadScript('https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js'),
      window.mermaid ? 0 : sdLoadScript('https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js')
    ]).then(function () { try { window.mermaid.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'strict', htmlLabels: false, flowchart: { htmlLabels: false, useMaxWidth: true, curve: 'basis' }, fontFamily: 'Inter, system-ui, Arial, sans-serif' }); } catch (e) {} });
  }
  return SD.libs;
}
async function sdFetch(key, force) {
  if (SD.text[key] && !force) return SD.text[key];
  var res = await fetch(SD.files[key] + '?v=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) throw new Error(SD.files[key] + ' — ' + res.status);
  return (SD.text[key] = await res.text());
}
function sdEsc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

// Version chip = latest "## [x.y.z] - date" line of the change log
function sdVersionChip(md) {
  var m = /^##\s*\[([^\]]+)\]\s*-\s*(.+)$/m.exec(md || '');
  var el = document.getElementById('sdVersion'); if (!el) return;
  el.textContent = m ? ('Release ' + m[1] + ' · ' + m[2].trim()) : 'Release —';
}

async function sdRender() {
  var body = document.getElementById('sdBody'), toc = document.getElementById('sdToc');
  try {
    var md = await sdFetch(SD.tab); await sdLibs();
    body.innerHTML = window.marked.parse(md, { mangle: false, headerIds: false });
    // mermaid code blocks → diagrams
    var blocks = body.querySelectorAll('pre > code.language-mermaid');
    blocks.forEach(function (code) { var d = document.createElement('div'); d.className = 'mermaid'; d.textContent = code.textContent; code.parentNode.replaceWith(d); });
    if (blocks.length) { try { await window.mermaid.run({ nodes: body.querySelectorAll('.mermaid') }); } catch (e) { console.warn('[Docs] mermaid', e); } }
    // table of contents from the level-2 headings
    var hs = body.querySelectorAll('h2'), html = '<div class="t-label">Contents</div>';
    hs.forEach(function (h, i) { h.id = 'sec-' + i; html += '<a href="#sec-' + i + '">' + sdEsc(h.textContent) + '</a>'; });
    toc.innerHTML = html; toc.style.display = hs.length > 2 ? '' : 'none';
    body.querySelectorAll('a[href$=".md"]').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); sdTab(/CHANGELOG/i.test(a.getAttribute('href')) ? 'log' : 'doc'); }); });
  } catch (e) {
    console.error('[Docs]', e);
    body.innerHTML = '<div class="alert alert-warning">Cannot load the document: ' + sdEsc(e.message) + '<br><small>Check that the <code>docs</code> folder was uploaded with the system files.</small></div>';
    toc.style.display = 'none';
  }
}
function sdTab(t) {
  SD.tab = t;
  document.getElementById('sdTabDoc').classList.toggle('active', t === 'doc');
  document.getElementById('sdTabLog').classList.toggle('active', t === 'log');
  window.scrollTo({ top: 0 });
  sdRender();
}
async function sdDownload() {
  try {
    var md = await sdFetch(SD.tab), a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    a.download = SD.names[SD.tab]; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  } catch (e) { alert('Download failed: ' + e.message); }
}
async function sdLoad(force) {
  SD.text = force ? {} : SD.text;
  try { sdVersionChip(await sdFetch('log', true)); } catch (e) {}
  sdRender();
}
document.addEventListener('DOMContentLoaded', function () { sdLoad(false); });
