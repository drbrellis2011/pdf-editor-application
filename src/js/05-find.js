// ================= find & replace (also plain search) =================
const findState = {q: '', cs: false, matches: [], idx: -1, gen: 0};
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function openFind(){ $('find').hidden = false; $('qFind').focus(); $('qFind').select(); if ($('qFind').value) refreshFind(); }
function closeFind(){ $('find').hidden = true; findState.q = ''; findState.matches = []; redrawAll(); }
$('bFind').onclick = () => $('find').hidden ? openFind() : closeFind();
$('bFindX').onclick = closeFind;
let fT; $('qFind').oninput = () => { clearTimeout(fT); fT = setTimeout(refreshFind, 220); };
$('qCase').onchange = refreshFind;
$('qFind').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') closeFind(); };
$('qNext').onclick = () => stepFind(1); $('qPrev').onclick = () => stepFind(-1);

async function refreshFind(){
  const q = $('find').hidden ? '' : $('qFind').value, cs = $('qCase').checked, gen = ++findState.gen;
  Object.assign(findState, {q, cs, matches: []});
  if (!q) { $('qCount').textContent = 'Type to search'; $('qList').innerHTML = ''; redrawAll(); return; }
  const re = new RegExp(reEsc(q), cs ? 'g' : 'gi'), out = [];
  for (let pi = 0; pi < pages.length; pi++) {
    const p = pages[pi];
    if (pages.length > 20 && pi % 10 === 0) $('qCount').textContent = `Searching page ${pi + 1} of ${pages.length}\u2026`;
    const runs = await ensureRuns(p); if (gen !== findState.gen) return;
    const used = new Set(p.objs.filter(o => o.run != null).map(o => String(o.run)));
    runs.forEach(r => { if (used.has(String(r.k))) return; for (const m of r.str.matchAll(re)) out.push({pi, run: r, start: m.index, len: m[0].length, str: r.str}); });
    p.objs.forEach(o => { if (o.type !== 'text') return; for (const m of o.text.matchAll(re)) out.push({pi, obj: o.id, start: m.index, len: m[0].length, str: o.text}); });
  }
  findState.matches = out; findState.idx = out.length ? Math.min(Math.max(findState.idx, 0), out.length - 1) : -1;
  $('qCount').textContent = out.length ? `${findState.idx + 1} of ${out.length} match${out.length > 1 ? 'es' : ''}` : 'No matches';
  $('qList').innerHTML = out.slice(0, 300).map((m, j) => { const a = Math.max(0, m.start - 24); return `<li data-j="${j}" class="${j === findState.idx ? 'on' : ''}">p.${m.pi + 1} · ${a ? '\u2026' : ''}${esc(m.str.slice(a, m.start))}<b>${esc(m.str.substr(m.start, m.len))}</b>${esc(m.str.slice(m.start + m.len, m.start + m.len + 30))}</li>`; }).join('');
  redrawAll();
}
$('qList').onclick = e => { const li = e.target.closest('li'); if (li) { findState.idx = +li.dataset.j; showMatch(); } };
function stepFind(d){ const n = findState.matches.length; if (!n) return; findState.idx = (findState.idx + d + n) % n; showMatch(); }
function showMatch(){
  const m = findState.matches[findState.idx]; if (!m) return;
  $('qCount').textContent = `${findState.idx + 1} of ${findState.matches.length} matches`;
  $('qList').querySelectorAll('li').forEach(li => li.classList.toggle('on', +li.dataset.j === findState.idx));
  $('qList').querySelector('li.on')?.scrollIntoView({block: 'nearest'});
  setCur(m.pi); redrawAll();
  requestAnimationFrame(() => ovEl(m.pi)?.querySelector('.hit.on')?.scrollIntoView({block: 'center'}));
}
function hitRect(m, pi){
  if (m.run) { const r = m.run, cw = r.w / Math.max(1, r.str.length); return [r.x + cw * m.start, r.base - r.size * .9, cw * m.len, r.size * 1.15]; }
  const [o] = findObj(m.obj); if (!o) return null;
  const el = ovEl(pi)?.querySelector(`.o[data-id="${o.id}"]`), lines = o.text.split('\n');
  let line = 0, off = m.start; while (line < lines.length && off > lines[line].length) { off -= lines[line].length + 1; line++; }
  const lw = (el?.offsetWidth || 100) / zoom / Math.max(1, Math.max(...lines.map(l => l.length)));
  return [o.x + lw * off, o.y + line * o.size * 1.2, lw * m.len, o.size * 1.2];
}
function drawHits(i, ov){
  if (!findState.q) return;
  findState.matches.forEach((m, j) => {
    if (m.pi !== i) return; const r = hitRect(m, i); if (!r) return;
    const d = document.createElement('div'); d.className = 'hit' + (j === findState.idx ? ' on' : '');
    Object.assign(d.style, {left: r[0] * zoom + 'px', top: r[1] * zoom + 'px', width: r[2] * zoom + 'px', height: r[3] * zoom + 'px'});
    ov.append(d);
  });
}
function replaceIn(str, all, m, rep){
  if (!all) return str.slice(0, m.start) + rep + str.slice(m.start + m.len);
  return str.replace(new RegExp(reEsc(findState.q), findState.cs ? 'g' : 'gi'), () => rep);
}
async function applyReplace(m, all, rep){
  if (m.run) { await refineRun(pages[m.pi], m.run); makeEdit(m.pi, m.run, replaceIn(m.run.str, all, m, rep)); return; }
  const [o] = findObj(m.obj); if (o) o.text = replaceIn(o.text, all, m, rep);
}
$('qOne').onclick = async () => {
  const m = findState.matches[findState.idx]; if (!m) return;
  commitEdit(); pushUndo(); await applyReplace(m, false, $('qRepl').value); drawObjs(m.pi); await refreshFind(); toast('Replaced 1 match.');
};
$('qAll').onclick = async () => {
  const ms = findState.matches; if (!ms.length) return;
  commitEdit(); pushUndo();
  const seen = new Set(); let n = 0;
  for (const m of ms) { const key = m.pi + '|' + (m.run ? 'r' + m.run.k : m.obj); n++; if (seen.has(key)) continue; seen.add(key); await applyReplace(m, true, $('qRepl').value); }
  redrawAll(); await refreshFind(); toast(`Replaced ${n} match${n > 1 ? 'es' : ''}.`);
};
