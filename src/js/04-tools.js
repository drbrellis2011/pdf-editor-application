// ================= tools & interaction =================
const RECTY = /^(hl|white|redact|box|ellipse|check|cross|img|stamp)$/;
const HINTS = {
  select: 'Click an item to select it. Drag to move (snaps to guides; hold Alt to skip), corner dot resizes, double-click text to edit.',
  edit: 'Click any highlighted line of text to change it.',
  text: 'Click on the page where you want new text.',
  hl: 'Drag across what you want to highlight.', white: 'Drag over anything you want to cover up.',
  redact: 'Drag over anything you want gone for good. Redacted pages are flattened when you save, so nothing underneath survives.',
  ink: 'Draw freehand on the page.', shape: 'Drag on the page to draw the shape.',
  stamp: 'Click where the stamp should go.', sig: 'Click where your signature should go.',
  note: 'Click to drop a sticky note, then type your comment.', crop: 'Drag the area to keep on this page. A single click clears the crop.'
};
function setTool(t){
  tool = t; commitEdit(); closeBubble();
  document.querySelectorAll('[data-t]').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t));
  $('bShapes').setAttribute('aria-pressed', t === 'shape'); $('bStamp').setAttribute('aria-pressed', t === 'stamp');
  setToolClass(); pages.forEach((p, i) => drawRuns(i));
  hint(HINTS[t] || '');
  if (t === 'edit') pages.forEach(p => { if (p.sid && !runsCache[pageKey(p)]) ensureRuns(p).then(() => pages.forEach((q, i) => q === p && drawRuns(i))); });
}
function setToolClass(){ document.querySelectorAll('.ov').forEach(o => { o.classList.toggle('draw', !/select|edit/.test(tool)); o.classList.toggle('mode-edit', tool === 'edit'); }); }
document.querySelectorAll('[data-t]').forEach(b => b.onclick = () => {
  if (b.dataset.t === 'sig' && !getSig()) { setupSignature().then(ok => ok && setTool('sig')); return; }
  setTool(b.dataset.t);
});
$('mShapes').addEventListener('click', e => { const b = e.target.closest('[data-shape]'); if (!b) return; shape = b.dataset.shape; $('shapeLbl').textContent = b.textContent.replace(/^\S+\s/, ''); closeMenus(); setTool('shape'); });
$('mStamp').addEventListener('click', async e => {
  const b = e.target.closest('[data-stamp]'); if (!b) return; closeMenus();
  if (b.dataset.stamp === 'custom') {
    const v = await modal('Custom stamp', `<label class="fl" for="sT">Stamp text</label><input type="text" id="sT" name="t" maxlength="40" value="INITIALS"><label class="fl" for="sC">Colour</label><input type="color" id="sC" name="c" value="#2563c9"><p>Tip: type {date} to include today’s date.</p>`, {ok: 'Use stamp', validate: v => !v.t.trim() && 'Type some text for the stamp.'});
    if (!v) return; stampPreset = [v.t.trim().toUpperCase().replace('{DATE}', '{date}'), v.c];
  } else stampPreset = b.dataset.stamp.split('|');
  setTool('stamp');
});

// ---------- selection & properties ----------
function findObj(id){ for (let i = 0; i < pages.length; i++) { const o = pages[i].objs.find(o => o.id === id); if (o) return [o, i]; } return [null, -1]; }
function select(o, pi){
  const prev = sel; sel = o ? {id: o.id, page: pi} : null;
  if (prev && pages[prev.page]) drawObjs(prev.page);
  if (o && (!prev || prev.page !== pi)) drawObjs(pi);
  syncProps(); updBtns();
}
function syncProps(){
  if (!sel) return; const [o] = findObj(sel.id); if (!o) return;
  if (o.font) $('pFont').value = o.font;
  if (o.size) $('pSize').value = Math.round(o.size * 10) / 10;
  if (o.bold != null) $('pBold').setAttribute('aria-pressed', o.bold);
  if (o.color) $('pColor').value = o.color;
  if (o.width) $('pWidth').value = o.width;
}
function applyProp(k, v){
  props[k] = v;
  if (!sel) return; const [o, pi] = findObj(sel.id); if (!o || !(k in o) || o[k] === v) return;
  pushUndo(); o[k] = v; if (k === 'font' || k === 'bold') delete o.ff; drawObjs(pi);
}
$('pFont').onchange = e => applyProp('font', e.target.value);
$('pSize').onchange = e => applyProp('size', Math.max(4, +e.target.value || 14));
$('pBold').onclick = e => { const v = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', v); applyProp('bold', v); };
$('pColor').onchange = e => applyProp('color', e.target.value);
$('pWidth').onchange = e => applyProp('width', Math.max(.5, +e.target.value || 2));
function delSel(){
  if (!sel) return; const [o, pi] = findObj(sel.id); if (!o) return;
  pushUndo(); pages[pi].objs = pages[pi].objs.filter(x => x !== o); sel = null; closeBubble(); drawObjs(pi); updBtns();
}
function shiftObj(o, dx, dy){
  if (o.pts) o.pts = o.pts.map(q => [q[0] + dx, q[1] + dy]);
  else if ('x1' in o) { o.x1 += dx; o.x2 += dx; o.y1 += dy; o.y2 += dy; }
  else { o.x += dx; o.y += dy; }
}
function copySel(){ if (!sel) return false; const [o] = findObj(sel.id); if (!o) return false; clip = JSON.parse(JSON.stringify(o)); return true; }
function paste(dupe){
  if (!clip) return; const o = JSON.parse(JSON.stringify(clip)); o.id = nid(); delete o.run;
  const pi = dupe && sel ? sel.page : cur; shiftObj(o, 12, 12); clip = JSON.parse(JSON.stringify(o));
  pushUndo(); pages[pi].objs.push(o); select(o, pi); toast(dupe ? 'Duplicated.' : 'Pasted.');
}
$('bDel').onclick = delSel;
$('bDup').onclick = () => { if (copySel()) paste(true); };

// pointer -> page-local points (accounts for page rotation)
function local(pg, e){
  const p = pages[+pg.dataset.i], r = pg.getBoundingClientRect();
  const dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
  const a = -p.rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return [(dx * c - dy * s + p.w * zoom / 2) / zoom, (dx * s + dy * c + p.h * zoom / 2) / zoom];
}

// ---------- editing text ----------
let editing = null;
function startEdit(o, pi){
  commitEdit();
  const el = ovEl(pi)?.querySelector(`.o[data-id="${o.id}"]`); if (!el) return;
  editing = {o, pi, el, before: o.text};
  el.contentEditable = 'plaintext-only';
  if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
  el.focus();
  const rg = document.createRange(); rg.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(rg);
  el.oninput = () => { o.text = el.innerText.replace(/\n$/, ''); };
  el.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); commitEdit(); } e.stopPropagation(); };
  el.onblur = () => setTimeout(() => { if (editing && editing.el === el && document.activeElement !== el) commitEdit(); }, 0);
}
function commitEdit(){
  if (!editing) return; const {o, pi, el, before, fresh} = editing; editing = null;
  el.removeAttribute('contenteditable'); o.text = el.innerText.replace(/\n$/, '');
  if (!o.text.trim() && o.run == null) {
    pages[pi].objs = pages[pi].objs.filter(x => x !== o); if (fresh) undoS.pop(); sel = null; updBtns();
  } else if (o.text !== before && !fresh) {
    const s = JSON.parse(snap()), so = s.pages[pi].objs.find(x => x.id === o.id); if (so) so.text = before;
    undoS.push(JSON.stringify(s)); redoS = []; setDirty(true); updBtns();
  }
  drawObjs(pi); if (findState.q) refreshFind();
}
// colours behind and inside a run, sampled from the rendered page
function sample(pi, r){
  try {
    const cv = pgEl(pi).querySelector('canvas'), ctx = cv.getContext('2d', {willReadFrequently: true}), k = zoom * DPR;
    if (!cv.width) return ['#ffffff', '#000000'];
    const b = ctx.getImageData(Math.max(0, Math.floor((r.x - 2) * k)), Math.max(0, Math.floor((r.base - r.size * .5) * k)), 1, 1).data, bg = [b[0], b[1], b[2]];
    const d = ctx.getImageData(Math.floor(r.x * k), Math.floor((r.base - r.size * .8) * k), Math.max(1, Math.floor(r.w * k)), Math.max(1, Math.floor(r.size * .9 * k))).data;
    let best = 0, fg = [0, 0, 0];
    for (let j = 0; j < d.length; j += 16) { const dist = Math.abs(d[j] - bg[0]) + Math.abs(d[j + 1] - bg[1]) + Math.abs(d[j + 2] - bg[2]); if (dist > best) { best = dist; fg = [d[j], d[j + 1], d[j + 2]]; } }
    return [rgbHex(...bg), best > 60 ? rgbHex(...fg) : '#000000'];
  } catch (e) { return ['#ffffff', '#000000']; }
}
// Use the PDF's own embedded font for an edited line, when it holds every glyph we need
async function matchFont(p, r){
  if (!r.fn || r.ocr) return null;
  try {
    const f = await fontObj(p, r.fn); if (!f?.data || f.missingFile) return null;
    const key = p.sid + '|' + r.fn;
    if (!fontReg[key]) { const fk = await lib('fontkit'); fontReg[key] = {family: f.loadedName, data: f.data, fk: fk.create(f.data)}; }
    return key;
  } catch (e) { return null; }
}
function fontCovers(key, text){
  const r = fontReg[key]; if (!r?.fk) return false;
  try { for (const ch of text) { if (/\s/.test(ch)) continue; if (!r.fk.hasGlyphForCodePoint(ch.codePointAt(0))) return false; } return true; } catch (e) { return false; }
}
function makeEdit(pi, r, text){
  const p = pages[pi], [bg, fg] = sample(pi, r), pad = r.size * .12;
  const cover = {id: nid(), type: 'white', x: r.x - pad, y: r.base - r.size * .92, w: r.w + pad * 2, h: r.size * 1.18, color: bg, run: r.k};
  const t = {id: nid(), type: 'text', x: r.x, y: r.base - BASE[r.fam] * r.size, size: Math.round(r.size * 10) / 10, font: r.fam, bold: r.bold, color: fg, text: text ?? r.str, run: r.k};
  p.objs.push(cover, t);
  matchFont(p, r).then(key => { if (key) { t.ff = key; if (fontReg[key]) fontReg[key].ok = true; const [o, i] = findObj(t.id); if (o && !(editing && editing.o === o)) drawObjs(i); } });
  return t;
}
async function fontObj(p, fn){
  const pg = await sources[p.sid].pdf.getPage(p.src + 1);
  if (!pg.commonObjs.has(fn)) { try { await pg.getOperatorList(); } catch (e) {} }
  return pg.commonObjs.has(fn) ? pg.commonObjs.get(fn) : null;
}
async function refineRun(p, r){
  if (!r.fn || r.refined) return r;
  try {
    const f = await fontObj(p, r.fn);
    if (f) { const n = f.name || ''; r.bold = !!f.bold || /bold|black|heavy|semibold/i.test(n); if (/times|serif|roman|georgia|garamond|minion|cambria/i.test(n) && !/sans/i.test(n)) r.fam = 'Times'; else if (/courier|mono|consol/i.test(n)) r.fam = 'Courier'; else if (/helvetica|arial|sans/i.test(n)) r.fam = 'Helvetica'; r.refined = true; }
  } catch (e) {}
  return r;
}
async function editRun(pi, k){
  const r = pageRuns(pages[pi]).find(x => String(x.k) === String(k)); if (!r) return;
  await refineRun(pages[pi], r);
  pushUndo(); const t = makeEdit(pi, r); sel = {id: t.id, page: pi}; drawObjs(pi); syncProps(); startEdit(t, pi);
}

// ---------- snapping ----------
function objBounds(o, pi){
  if (o.w != null) return [o.x, o.y, o.w, o.h];
  if (o.type === 'text') { const el = ovEl(pi)?.querySelector(`.o[data-id="${o.id}"]`); return [o.x, o.y, (el?.offsetWidth || 0) / zoom, (el?.offsetHeight || 0) / zoom]; }
  return null;
}
function snapTo(pi, o, x, y, w, h){
  const p = pages[pi], th = 6 / zoom, xs = [0, p.w / 2, p.w], ys = [0, p.h / 2, p.h];
  p.objs.forEach(q => { if (q === o) return; const b = objBounds(q, pi); if (!b) return; xs.push(b[0], b[0] + b[2] / 2, b[0] + b[2]); ys.push(b[1], b[1] + b[3] / 2, b[1] + b[3]); });
  const best = (pos, size, cands) => { let r = null; for (const off of [0, size / 2, size]) for (const c of cands) { const d = c - (pos + off); if (Math.abs(d) < th && (!r || Math.abs(d) < Math.abs(r.d))) r = {d, line: c}; } return r; };
  const bx = best(x, w, xs), by = best(y, h, ys);
  return {x: x + (bx?.d || 0), y: y + (by?.d || 0), gx: bx?.line, gy: by?.line};
}
function showGuides(pi, g){
  const ov = ovEl(pi); if (!ov) return; ov.querySelectorAll('.guide').forEach(e => e.remove());
  if (g.gx != null) ov.insertAdjacentHTML('beforeend', `<div class="guide v" style="left:${g.gx * zoom}px"></div>`);
  if (g.gy != null) ov.insertAdjacentHTML('beforeend', `<div class="guide hz" style="top:${g.gy * zoom}px"></div>`);
}

// ---------- sticky-note bubble ----------
let bubble = null;
function openBubble(o, pi){
  closeBubble();
  const el = document.createElement('div'); el.className = 'bubble';
  const left = Math.min(o.x * zoom + 26, pages[pi].w * zoom - 230);
  el.style.left = Math.max(4, left) + 'px'; el.style.top = Math.max(4, o.y * zoom) + 'px';
  el.innerHTML = `<small>Note · saved as a PDF comment</small><textarea aria-label="Note text" placeholder="Type your comment"></textarea>`;
  const ta = el.querySelector('textarea'); ta.value = o.text || '';
  let changed = false;
  ta.oninput = () => { if (!changed) { pushUndo(); changed = true; } o.text = ta.value; };
  ta.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') closeBubble(); };
  el.addEventListener('pointerdown', e => e.stopPropagation());
  bubble = {el, page: pi, id: o.id}; ovEl(pi)?.append(el); setTimeout(() => ta.focus(), 0);
}
function closeBubble(){
  if (!bubble) return; const b = bubble; bubble = null; b.el.remove();
  const [o, pi] = findObj(b.id); if (o && !o.text?.trim()) { pages[pi].objs = pages[pi].objs.filter(x => x !== o); if (sel?.id === o.id) sel = null; drawObjs(pi); updBtns(); }
}

// ---------- pointer interactions ----------
let drag = null;
$('pages').addEventListener('pointerdown', e => {
  const pg = e.target.closest('.pg'); if (!pg || e.button > 0) return;
  if (e.target.closest('.fld,.bubble')) return;
  const pi = +pg.dataset.i; if (pi !== cur) setCur(pi);
  if (e.target.closest('[contenteditable]')) return;
  const [x, y] = local(pg, e), p = pages[pi];
  const runEl = e.target.closest('.run');
  if (runEl && tool === 'edit') { e.preventDefault(); commitEdit(); editRun(pi, runEl.dataset.k); return; }
  commitEdit(); closeBubble();
  const oEl = e.target.closest('.o');
  if (tool === 'select' || (tool === 'edit' && oEl)) {
    if (!oEl) { select(null); return; }
    const [o] = findObj(oEl.dataset.id); if (!o) return;
    select(o, pi); e.preventDefault();
    if (o.type === 'note') { openBubble(o, pi); }
    const end = e.target.dataset?.end;
    drag = {kind: end ? 'end' + end : e.target.classList.contains('h') ? 'resize' : 'move', o, pi, sx: x, sy: y, orig: JSON.parse(JSON.stringify(o)), moved: false, pg};
    pg.setPointerCapture?.(e.pointerId); return;
  }
  e.preventDefault(); select(null);
  if (tool === 'text') {
    pushUndo();
    const t = {id: nid(), type: 'text', x, y: y - props.size * .6, size: props.size, font: props.font, bold: props.bold, color: props.color, text: 'Type here'};
    p.objs.push(t); sel = {id: t.id, page: pi}; drawObjs(pi); startEdit(t, pi); editing.fresh = true; return;
  }
  if (tool === 'note') { pushUndo(); const o = {id: nid(), type: 'note', x: x - 11, y: y - 11, text: '', color: '#ffe066'}; p.objs.push(o); sel = {id: o.id, page: pi}; drawObjs(pi); openBubble(o, pi); return; }
  if (tool === 'stamp' && stampPreset) {
    const txt = stampPreset[0].replace('{date}', today()), h = 30, w = Math.max(60, txt.length * h * .6 + 22);
    pushUndo(); const o = {id: nid(), type: 'stamp', x: Math.max(4, Math.min(x - w / 2, p.w - w - 4)), y: Math.max(4, Math.min(y - h / 2, p.h - h - 4)), w, h, text: txt, color: stampPreset[1]}; p.objs.push(o); select(o, pi); return;
  }
  if (tool === 'sig') {
    const s = getSig(); if (!s) return; const id = 'img' + (uid++); images[id] = {data: s.data};
    const w = Math.min(180, p.w * .35), h = w * s.h / s.w;
    pushUndo(); const o = {id: nid(), type: 'img', img: id, x: Math.max(0, Math.min(x - w / 2, p.w - w)), y: Math.max(0, Math.min(y - h / 2, p.h - h)), w, h, sig: true}; p.objs.push(o); select(o, pi);
    hint('Signature placed. Drag to adjust, corner dot to resize.'); return;
  }
  let o;
  if (tool === 'ink') o = {id: nid(), type: 'ink', pts: [[x, y]], color: props.color, width: props.width};
  else if (tool === 'shape' && (shape === 'line' || shape === 'arrow')) o = {id: nid(), type: shape, x1: x, y1: y, x2: x, y2: y, color: props.color, width: props.width};
  else {
    const type = tool === 'shape' ? shape : tool === 'crop' ? 'box' : tool;
    const color = tool === 'hl' ? '#f7e463' : tool === 'white' ? '#ffffff' : tool === 'redact' ? '#000000' : tool === 'crop' ? '#e0a062' : props.color;
    o = {id: nid(), type, x, y, w: 0, h: 0, color, width: tool === 'crop' ? 1 : props.width};
  }
  undoS.push(snap()); redoS = [];
  p.objs.push(o); drag = {kind: 'create', o, pi, sx: x, sy: y, pg, crop: tool === 'crop'};
  pg.setPointerCapture?.(e.pointerId); drawObjs(pi);
});
$('pages').addEventListener('dblclick', e => {
  const oEl = e.target.closest('.o.text'); if (!oEl) return;
  const [o, pi] = findObj(oEl.dataset.id); if (o) startEdit(o, pi);
});
addEventListener('pointermove', e => {
  if (!drag) return;
  const [x, y] = local(drag.pg, e), {o} = drag, p = pages[drag.pi];
  const cx = Math.min(Math.max(x, 0), p.w), cy = Math.min(Math.max(y, 0), p.h);
  const begin = () => { if (!drag.moved) { const s = JSON.parse(snap()), arr = s.pages[drag.pi].objs, j = arr.findIndex(q => q.id === o.id); if (j >= 0) arr[j] = drag.orig; undoS.push(JSON.stringify(s)); redoS = []; setDirty(true); } drag.moved = true; };
  if (drag.kind === 'create') {
    if (o.type === 'ink') o.pts.push([+cx.toFixed(2), +cy.toFixed(2)]);
    else if ('x1' in o) { o.x2 = cx; o.y2 = cy; if (e.shiftKey) { if (Math.abs(cx - o.x1) > Math.abs(cy - o.y1)) o.y2 = o.y1; else o.x2 = o.x1; } }
    else {
      let w = Math.abs(cx - drag.sx), h = Math.abs(cy - drag.sy);
      if (e.shiftKey && /ellipse|check|cross|box/.test(o.type)) w = h = Math.max(w, h);
      o.x = cx < drag.sx ? drag.sx - w : drag.sx; o.y = cy < drag.sy ? drag.sy - h : drag.sy; o.w = w; o.h = h;
    }
  } else if (drag.kind === 'move') {
    const dx = x - drag.sx, dy = y - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) * zoom < 3) return;
    begin();
    const ob = JSON.parse(JSON.stringify(drag.orig)); shiftObj(ob, dx, dy);
    Object.assign(o, ob);
    const b = objBounds(o, drag.pi);
    if (b && !e.altKey) { const s = snapTo(drag.pi, o, b[0], b[1], b[2], b[3]); o.x = s.x; o.y = s.y; drawObjs(drag.pi); showGuides(drag.pi, s); return; }
  } else if (drag.kind === 'resize') {
    begin();
    o.w = Math.max(4, drag.orig.w + x - drag.sx);
    o.h = (o.type === 'img' || o.type === 'stamp') && !e.shiftKey ? o.w * drag.orig.h / drag.orig.w : Math.max(4, drag.orig.h + y - drag.sy);
  } else if (drag.kind === 'end1' || drag.kind === 'end2') {
    begin(); const n = drag.kind.slice(3); o['x' + n] = cx; o['y' + n] = cy;
  }
  drawObjs(drag.pi);
});
addEventListener('pointerup', () => {
  if (!drag) return; const {o, pi, kind} = drag, crop = drag.crop; drag = null;
  ovEl(pi)?.querySelectorAll('.guide').forEach(g => g.remove());
  if (kind !== 'create') return;
  const tiny = o.type === 'ink' ? o.pts.length < 2 : 'x1' in o ? Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < 3 : o.w < 3 || o.h < 3;
  pages[pi].objs = pages[pi].objs.filter(x => !(crop && x === o));
  if (crop) {
    if (tiny) { if (pages[pi].crop) { pages[pi].crop = null; buildPages(); toast('Crop cleared.'); } else undoS.pop(); }
    else { pages[pi].crop = {x: o.x, y: o.y, w: o.w, h: o.h}; setDirty(true); buildPages(); toast('Page cropped. Undo or click the page with Crop to clear it.'); }
    updBtns(); return;
  }
  if (tiny) { pages[pi].objs = pages[pi].objs.filter(x => x !== o); undoS.pop(); }
  else { setDirty(true); if (o.type === 'redact') hint('Redaction added. It becomes permanent when you save.'); }
  drawObjs(pi); updBtns();
});

// ---------- images & signature ----------
async function readImage(f){
  let data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); });
  const im = new Image(); im.src = data; await im.decode().catch(() => {});
  if (!/image\/(png|jpeg)/.test(f.type)) { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0); data = c.toDataURL('image/png'); }
  return {data, w: im.naturalWidth || 200, h: im.naturalHeight || 100};
}
$('bImg').onclick = () => $('fImg').click();
$('fImg').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const im = await readImage(f), id = 'img' + (uid++); images[id] = {data: im.data};
  const p = pages[cur], w = Math.min(p.w * .4, im.w * .75), h = w * im.h / im.w;
  pushUndo(); const o = {id: nid(), type: 'img', img: id, x: (p.w - w) / 2, y: (p.h - h) / 3, w, h};
  p.objs.push(o); setTool('select'); select(o, cur); pgEl(cur)?.scrollIntoView({block: 'nearest'});
  toast('Image added. Drag to place it, use the corner dot to resize.');
};
function getSig(){ try { return JSON.parse(localStorage.getItem('moosepdf.sig') || 'null'); } catch (e) { return null; } }
// trim transparent/white edges so the signature sits snugly
function trimCanvas(c){
  const ctx = c.getContext('2d'), {width: w, height: h} = c, d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (d[i + 3] > 20 && (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  if (x1 < 0) return null;
  const pad = 6, o = document.createElement('canvas'); o.width = x1 - x0 + pad * 2; o.height = y1 - y0 + pad * 2;
  const oc = o.getContext('2d'), src = ctx.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  for (let i = 0; i < src.data.length; i += 4) if (src.data[i] > 235 && src.data[i + 1] > 235 && src.data[i + 2] > 235) src.data[i + 3] = 0;   // white -> transparent
  oc.putImageData(src, pad, pad);
  return {data: o.toDataURL('image/png'), w: o.width, h: o.height};
}
async function setupSignature(){
  let mode = 'draw', upload = null;
  const html = `<div class="tabs" role="tablist"><button type="button" data-m="draw" aria-pressed="true">Draw</button><button type="button" data-m="type" aria-pressed="false">Type</button><button type="button" data-m="upload" aria-pressed="false">Upload</button></div>
    <div data-p="draw"><canvas class="pad" id="sigPad" width="900" height="300" aria-label="Signature pad"></canvas><div class="row" style="justify-content:space-between;margin-top:6px"><span class="lbl">Sign with your mouse, finger or stylus</span><button type="button" id="sigClear">Clear</button></div></div>
    <div data-p="type" hidden><label class="fl" for="sigName">Your name</label><input type="text" id="sigName" autocomplete="name"><div class="sigprev" style="margin-top:10px"><canvas id="sigTyped" width="900" height="200" style="width:100%"></canvas></div></div>
    <div data-p="upload" hidden><button type="button" id="sigUp">Choose an image of your signature…</button><div class="sigprev" style="margin-top:10px" id="sigUpPrev"><span style="color:#666">No image yet</span></div></div>
    <p>Your signature stays in this browser only, so you can stamp it with one click next time.</p>`;
  const v = await modal(getSig() ? 'Change my signature' : 'Set up my signature', html, {ok: 'Save signature', onOpen: b => {
    const pad = b.querySelector('#sigPad'), ctx = pad.getContext('2d'); let down = false, last;
    ctx.lineWidth = 5; ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = '#1a1f6b';
    const pt = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; };
    pad.onpointerdown = e => { down = true; last = pt(e); pad.setPointerCapture(e.pointerId); };
    pad.onpointermove = e => { if (!down) return; const q = pt(e); ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...q); ctx.stroke(); last = q; };
    pad.onpointerup = () => down = false;
    b.querySelector('#sigClear').onclick = () => ctx.clearRect(0, 0, pad.width, pad.height);
    const typed = b.querySelector('#sigTyped'), tc = typed.getContext('2d');
    const drawTyped = () => { tc.clearRect(0, 0, 900, 200); tc.fillStyle = '#1a1f6b'; tc.font = '600 110px Caveat, cursive'; tc.textBaseline = 'middle'; tc.fillText(b.querySelector('#sigName').value, 20, 100); };
    b.querySelector('#sigName').oninput = drawTyped; document.fonts?.load('600 110px Caveat').then(drawTyped).catch(() => {});
    b.querySelector('#sigUp').onclick = () => $('fSig').click();
    $('fSig').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; const im = new Image(); im.src = (await readImage(f)).data; await im.decode().catch(() => {}); const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0); upload = c; b.querySelector('#sigUpPrev').innerHTML = ''; b.querySelector('#sigUpPrev').append(im); };
    b.querySelectorAll('[data-m]').forEach(t => t.onclick = () => { mode = t.dataset.m; b.querySelectorAll('[data-m]').forEach(x => x.setAttribute('aria-pressed', x === t)); b.querySelectorAll('[data-p]').forEach(p => p.hidden = p.dataset.p !== mode); });
  }, validate: () => {
    const c = mode === 'draw' ? $('sigPad') : mode === 'type' ? $('sigTyped') : upload;
    const t = c && trimCanvas(c); if (!t) return mode === 'upload' ? 'Choose an image first.' : 'Sign or type your name first.';
    try { localStorage.setItem('moosepdf.sig', JSON.stringify(t)); } catch (e) { return 'This browser won\u2019t store it. Use Image to insert a signature picture instead.'; }
  }});
  if (v) toast('Signature saved. Pick Sign, then click where it goes.');
  return !!v;
}

// ---------- page operations ----------
function pageOp(fn){ commitEdit(); closeBubble(); pushUndo(); fn(); sel = null; buildPages(); setCur(Math.min(cur, pages.length - 1)); }
$('bRotL').onclick = () => pageOp(() => pages[cur].rot = (pages[cur].rot + 270) % 360);
$('bRotR').onclick = () => pageOp(() => pages[cur].rot = (pages[cur].rot + 90) % 360);
$('bUp').onclick = () => { if (cur > 0) pageOp(() => { [pages[cur - 1], pages[cur]] = [pages[cur], pages[cur - 1]]; cur--; }); };
$('bDown').onclick = () => { if (cur < pages.length - 1) pageOp(() => { [pages[cur + 1], pages[cur]] = [pages[cur], pages[cur + 1]]; cur++; }); };
$('bBlank').onclick = () => pageOp(() => { const p = pages[cur], w = p.baseRot % 180 ? p.h : p.w, h = p.baseRot % 180 ? p.w : p.h; pages.splice(cur + 1, 0, {id: 'p' + (uid++), sid: null, src: null, w, h, m: [1, 0, 0, -1, 0, h], baseRot: 0, rot: 0, objs: [], crop: null}); cur++; });
$('bDelPage').onclick = () => { if (pages.length > 1) pageOp(() => pages.splice(cur, 1)); };
$('thumbs').addEventListener('click', e => { const b = e.target.closest('.th'); if (b) setCur(+b.dataset.i, true); });
$('thumbs').addEventListener('keydown', e => { const b = e.target.closest('.th'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setCur(+b.dataset.i, true); } });
