// ================= page layout & rendering =================
const widgetCache = {};   // 'sid:src' -> form widgets on that page
let io, ioFar;
function pageBox(p){ return p.rot % 180 ? [p.h * zoom, p.w * zoom] : [p.w * zoom, p.h * zoom]; }
function pgEl(i){ return $('pages').children[i]; }
function ovEl(i){ return pgEl(i)?.querySelector('.ov'); }

function buildPages(){
  const wrap = $('pages'); wrap.innerHTML = ''; io?.disconnect(); ioFar?.disconnect();
  for (const k in rendered) delete rendered[k];
  io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) renderPage(+e.target.dataset.i); }), {root: $('view'), rootMargin: '700px 0px'});
  // free the canvas memory of pages far off screen (keeps 500-page files smooth)
  ioFar = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) { const i = +e.target.dataset.i, cv = e.target.querySelector('canvas'); if (cv && rendered[i]) { cv.width = cv.height = 0; rendered[i] = null; } } }), {root: $('view'), rootMargin: '3000px 0px'});
  const frag = document.createDocumentFragment();
  pages.forEach((p, i) => {
    const [bw, bh] = pageBox(p);
    const pg = document.createElement('div'); pg.className = 'pg' + (i === cur ? ' cur' : ''); pg.dataset.i = i;
    pg.style.width = bw + 'px'; pg.style.height = bh + 'px';
    const tag = p.sid && p.sid !== primary ? `<i>${esc(sources[p.sid]?.name || '')}</i>` : p.sid ? '' : '<i>blank</i>';
    pg.innerHTML = `<span class="pnum">Page ${i + 1}${tag}</span><div class="inner" style="width:${p.w * zoom}px;height:${p.h * zoom}px;transform:translate(-50%,-50%) rotate(${p.rot}deg)"><canvas width="0" height="0"></canvas><div class="ov"></div></div>`;
    frag.append(pg);
  });
  wrap.append(frag);
  [...wrap.children].forEach((pg, i) => { io.observe(pg); ioFar.observe(pg); drawObjs(i); });
  buildThumbs(); updBtns(); setToolClass();
}
async function renderPage(i){
  const p = pages[i]; if (!p) return;
  const key = p.id + '@' + zoom; if (rendered[i] === key) return; rendered[i] = key;
  const cv = pgEl(i)?.querySelector('canvas'); if (!cv) return;
  cv.width = Math.round(p.w * zoom * DPR); cv.height = Math.round(p.h * zoom * DPR);
  const ctx = cv.getContext('2d', {willReadFrequently: true});
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  if (!p.sid) return;
  const pg = await sources[p.sid].pdf.getPage(p.src + 1);
  try { await pg.render({canvasContext: ctx, viewport: pg.getViewport({scale: zoom * DPR}), annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS}).promise; }
  catch (e) { rendered[i] = null; return; }
  const k = pageKey(p);
  if (!widgetCache[k]) { widgetCache[k] = await getWidgets(pg); if (widgetCache[k].length) drawObjs(i); }
  if (!runsCache[k]) { runsCache[k] = await getRuns(pg, p.sid); drawRuns(i); if (findState.q) refreshFind(); }
}

// ---------- form widgets (from pdf.js annotations) ----------
async function getWidgets(pg){
  let anns = []; try { anns = await pg.getAnnotations({intent: 'display'}); } catch (e) {}
  return anns.filter(a => a.subtype === 'Widget' && a.fieldName && !a.pushButton && a.fieldType !== 'Sig' && !a.hidden).map(a => ({
    name: a.fieldName, type: a.fieldType, rect: a.rect, check: !!a.checkBox, radio: !!a.radioButton,
    on: a.checkBox ? a.exportValue : a.buttonValue, value: a.fieldValue, multi: !!a.multiLine, combo: !!a.combo,
    options: (a.options || []).map(o => ({v: o.exportValue ?? o.displayValue, t: o.displayValue ?? o.exportValue})),
    ro: !!a.readOnly, max: a.maxLen || null, fs: a.defaultAppearanceData?.fontSize || 0
  }));
}
async function allWidgets(){
  // make sure every page's widgets are known (for the forms dialog and for saving)
  for (const p of pages) { if (!p.sid) continue; const k = pageKey(p); if (!widgetCache[k]) widgetCache[k] = await getWidgets(await sources[p.sid].pdf.getPage(p.src + 1)); }
}
function fieldValue(sid, w){
  const v = forms[sid]?.[w.name];
  if (w.check) return v != null ? !!v : !!w.value && w.value !== 'Off' && w.value === w.on;
  if (w.radio) return v != null ? v : w.value;
  if (v != null) return v;
  return Array.isArray(w.value) ? (w.value[0] ?? '') : (w.value ?? '');
}
function vpRect(p, r){
  const [a, b, c, d, e, f] = p.m, pt = (x, y) => [a * x + c * y + e, b * x + d * y + f];
  const q = [pt(r[0], r[1]), pt(r[2], r[3])];
  const x = Math.min(q[0][0], q[1][0]), y = Math.min(q[0][1], q[1][1]);
  return {x, y, w: Math.abs(q[0][0] - q[1][0]), h: Math.abs(q[0][1] - q[1][1])};
}
function drawFields(i, ov){
  const p = pages[i], ws = p.sid && widgetCache[pageKey(p)]; if (!ws?.length) return;
  const z = zoom;
  ws.forEach((w, n) => {
    const r = vpRect(p, w.rect), val = fieldValue(p.sid, w); let el;
    if (w.check || w.radio) {
      el = document.createElement('input'); el.type = w.check ? 'checkbox' : 'radio'; el.name = 'f_' + p.id + '_' + w.name;
      el.checked = w.check ? val : val === w.on && w.on != null;
    } else if (w.type === 'Ch') {
      el = document.createElement('select'); if (!w.combo) el.size = Math.max(2, Math.floor(r.h / 14));
      el.innerHTML = (w.combo ? '<option value=""></option>' : '') + w.options.map(o => `<option value="${esc(o.v)}">${esc(o.t)}</option>`).join('');
      el.value = val;
    } else {
      el = document.createElement(w.multi ? 'textarea' : 'input'); if (!w.multi) el.type = 'text';
      el.value = val; if (w.max) el.maxLength = w.max;
      el.style.fontSize = (w.fs || Math.min(12, r.h * .62)) * z + 'px';
    }
    el.className = 'fld'; el.disabled = w.ro; el.title = w.name; el.dataset.f = n; el.setAttribute('aria-label', w.name);
    const sz = (w.check || w.radio) ? Math.min(r.w, r.h) : 0;
    Object.assign(el.style, sz ? {left: (r.x + (r.w - sz) / 2) * z + 'px', top: (r.y + (r.h - sz) / 2) * z + 'px', width: sz * z + 'px', height: sz * z + 'px'} : {left: r.x * z + 'px', top: r.y * z + 'px', width: r.w * z + 'px', height: r.h * z + 'px'});
    el.onchange = () => {
      pushUndo(); const f = forms[p.sid] ||= {};
      f[w.name] = w.check ? el.checked : w.radio ? w.on : el.value;
      // keep twins (same field on other pages / radio groups) in step
      pages.forEach((q, j) => { if (q.sid === p.sid && j !== i) drawObjs(j); });
      if (w.radio || w.check) drawObjs(i);
    };
    ov.append(el);
  });
}

// ---------- editable text runs ----------
async function getRuns(pg, sid){
  const tc = await pg.getTextContent(), vp = pg.getViewport({scale: 1}), out = [];
  for (const it of tc.items) {
    if (!it.str) continue;
    const t = pdfjsLib.Util.transform(vp.transform, it.transform);
    if (Math.abs(t[1]) > .01 || Math.abs(t[2]) > .01) continue;   // skip rotated/skewed text
    const fh = Math.hypot(t[2], t[3]) || Math.abs(t[0]); if (fh < 2) continue;
    const st = tc.styles[it.fontName] || {};
    let fam = /mono|courier/i.test(st.fontFamily) ? 'Courier' : /serif/i.test(st.fontFamily) && !/sans/i.test(st.fontFamily) ? 'Times' : 'Helvetica', bold = false;
    try { if (pg.commonObjs.has(it.fontName)) { const f = pg.commonObjs.get(it.fontName), n = f.name || ''; bold = !!f.bold || /bold|black|heavy|semibold/i.test(n); if (/times|serif|roman|georgia|garamond|minion|cambria/i.test(n) && !/sans/i.test(n)) fam = 'Times'; if (/courier|mono|consol/i.test(n)) fam = 'Courier'; } } catch (e) {}
    out.push({x: t[4], base: t[5], w: it.width * Math.abs(vp.transform[0] || vp.transform[1]) || it.width, size: fh, str: it.str, fam, bold, fn: it.fontName});
  }
  out.sort((a, b) => Math.abs(a.base - b.base) < 1.5 ? a.x - b.x : a.base - b.base);
  const runs = [];
  for (const r of out) {
    const L = runs[runs.length - 1];
    if (L && Math.abs(L.base - r.base) < Math.max(1.5, r.size * .2) && Math.abs(L.size - r.size) < 1 && r.x - (L.x + L.w) < r.size * .6 && r.x >= L.x - 1) {
      const gap = r.x - (L.x + L.w);
      L.str += (gap > r.size * .15 && !/\s$/.test(L.str) && !/^\s/.test(r.str) ? ' ' : '') + r.str;
      L.w = r.x + r.w - L.x;
    } else if (r.str.trim()) runs.push({...r});
  }
  const res = runs.map((r, k) => ({...r, str: r.str.replace(/\s+$/, ''), k}));
  return res;
}
// runs for a page, including OCR results for scanned pages
function pageRuns(p){
  if (!p.sid) return [];
  const k = pageKey(p), base = runsCache[k] || [], o = ocrData[k];
  return o?.length ? base.concat(o.map((r, j) => ({...r, k: 'ocr' + j, ocr: true}))) : base;
}
async function ensureRuns(p){
  const k = pageKey(p);
  if (p.sid && !runsCache[k]) runsCache[k] = await getRuns(await sources[p.sid].pdf.getPage(p.src + 1), p.sid);
  return pageRuns(p);
}
function drawRuns(i){
  const p = pages[i], ov = ovEl(i); if (!ov) return;
  ov.querySelectorAll('.run').forEach(e => e.remove());
  if (tool !== 'edit' || !p.sid) return;
  const used = new Set(p.objs.filter(o => o.run != null).map(o => String(o.run))), frag = document.createDocumentFragment();
  pageRuns(p).forEach(r => {
    if (used.has(String(r.k))) return;
    const d = document.createElement('div'); d.className = 'run'; d.dataset.k = r.k;
    Object.assign(d.style, {left: (r.x - 1) * zoom + 'px', top: (r.base - r.size * .9) * zoom + 'px', width: (r.w + 2) * zoom + 'px', height: r.size * 1.15 * zoom + 'px'});
    d.title = 'Click to edit'; frag.append(d);
  });
  ov.prepend(frag);
}

// ---------- overlay drawing ----------
function redrawAll(){ pages.forEach((p, i) => drawObjs(i)); }
function drawObjs(i){
  const p = pages[i], ov = ovEl(i); if (!ov || !p) return;
  ov.querySelectorAll('.o,.fld,.hfp,.wmp,.crop,.hit,.guide').forEach(e => e.remove());
  drawPreviews(i, ov);
  drawFields(i, ov);
  p.objs.forEach(o => ov.append(objEl(o)));
  if (tool === 'edit') drawRuns(i);
  drawHits(i, ov);
  if (bubble && bubble.page === i) ov.append(bubble.el);
}
const STROKE = o => `stroke="${esc(o.color)}" stroke-width="${o.width * zoom}" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
function arrowHead(o, z){
  const a = Math.atan2(o.y2 - o.y1, o.x2 - o.x1), L = Math.max(8, o.width * 4);
  const p = s => [(o.x2 - L * Math.cos(a + s)) * z, (o.y2 - L * Math.sin(a + s)) * z];
  return [p(.45), [o.x2 * z, o.y2 * z], p(-.45)];
}
function objEl(o){
  const z = zoom, d = document.createElement('div'); d.className = 'o ' + o.type; d.dataset.id = o.id;
  const isSel = sel && sel.id === o.id;
  if (o.type === 'ink' || o.type === 'line' || o.type === 'arrow') {
    d.classList.add('full');
    let inner;
    if (o.type === 'ink') inner = `<polyline ${STROKE(o)} points="${o.pts.map(q => q[0] * z + ',' + q[1] * z).join(' ')}"/>`;
    else {
      inner = `<line ${STROKE(o)} x1="${o.x1 * z}" y1="${o.y1 * z}" x2="${o.x2 * z}" y2="${o.y2 * z}"/><line stroke="transparent" stroke-width="14" x1="${o.x1 * z}" y1="${o.y1 * z}" x2="${o.x2 * z}" y2="${o.y2 * z}"/>`;
      if (o.type === 'arrow') inner += `<polyline ${STROKE(o)} points="${arrowHead(o, z).map(q => q.join(',')).join(' ')}"/>`;
    }
    d.innerHTML = `<svg>${inner}</svg>`;
    if (isSel && o.type !== 'ink') d.insertAdjacentHTML('beforeend', `<span class="hp" data-end="1" style="left:${o.x1 * z}px;top:${o.y1 * z}px"></span><span class="hp" data-end="2" style="left:${o.x2 * z}px;top:${o.y2 * z}px"></span>`);
  } else {
    d.style.left = o.x * z + 'px'; d.style.top = o.y * z + 'px';
    if (o.type === 'text') {
      const fr = o.ff && fontReg[o.ff];
      Object.assign(d.style, {fontFamily: (fr?.ok ? `"${fr.family}",` : '') + CSSF[o.font], fontSize: o.size * z + 'px', fontWeight: o.bold && !fr?.ok ? 700 : 400, color: o.color});
      d.textContent = o.text;
    } else if (o.type === 'note') {
      d.innerHTML = `<svg viewBox="0 0 24 24"><path d="M3 3h18v13l-5 5H3z" fill="${esc(o.color)}" stroke="#7a6410" stroke-width="1.2"/><path d="M16 21v-5h5" fill="#e9d36a" stroke="#7a6410" stroke-width="1.2"/><path d="M7 8h10M7 12h7" stroke="#7a6410" stroke-width="1.5"/></svg>`;
      d.title = o.text || 'Note';
    } else {
      d.style.width = o.w * z + 'px'; d.style.height = o.h * z + 'px';
      if (o.type === 'hl') { d.style.background = o.color; d.style.opacity = .4; d.style.mixBlendMode = 'multiply'; }
      if (o.type === 'white') d.style.background = o.color;
      if (o.type === 'box') d.style.border = `${Math.max(1, o.width * z)}px solid ${o.color}`;
      if (o.type === 'ellipse') { d.style.border = `${Math.max(1, o.width * z)}px solid ${o.color}`; d.style.borderRadius = '50%'; }
      if (o.type === 'check' || o.type === 'cross') d.innerHTML = `<svg class="fill" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${o.type === 'check' ? 'M8 55 L38 85 L92 12' : 'M12 12 L88 88 M88 12 L12 88'}" stroke="${esc(o.color)}" stroke-width="${Math.max(6, o.width * 4)}" fill="none" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" style="stroke-width:${Math.max(2, o.width * 1.6) * z}px"/></svg>`;
      if (o.type === 'stamp') { Object.assign(d.style, {color: o.color, borderColor: o.color, borderWidth: Math.max(1, 2.5 * z) + 'px', fontSize: o.h * .46 * z + 'px'}); d.textContent = o.text; }
      if (o.type === 'img') { const im = new Image(); im.src = images[o.img]?.data || ''; im.alt = ''; d.append(im); }
    }
  }
  if (isSel) { d.classList.add('sel'); if (/hl|white|redact|box|ellipse|img|check|cross|stamp/.test(o.type)) d.insertAdjacentHTML('beforeend', '<span class="h"></span>'); }
  return d;
}

// ---------- header/footer, watermark, crop previews ----------
function hfText(t, i){ return String(t || '').replace(/\{n\}/g, i + (settings.hf?.start || 1)).replace(/\{N\}/g, pages.length - 1 + (settings.hf?.start || 1)).replace(/\{date\}/g, today()).replace(/\{file\}/g, baseName()); }
function hfSlots(i){
  const h = settings.hf; if (!h || (h.skipFirst && i === 0)) return null;
  const s = {header: {left: '', center: '', right: ''}, footer: {left: '', center: '', right: ''}};
  const put = (where, al, t) => { if (t) s[where][al] = s[where][al] ? s[where][al] + '   ' + t : t; };
  put('header', h.hAlign, hfText(h.hText, i)); put('footer', h.fAlign, hfText(h.fText, i));
  if (h.num) put(h.numWhere, h.numAlign, hfText(h.num, i));
  return s;
}
function drawPreviews(i, ov){
  const p = pages[i], z = zoom, s = hfSlots(i);
  if (s) for (const where of ['header', 'footer']) {
    const t = s[where]; if (!t.left && !t.center && !t.right) continue;
    const d = document.createElement('div'); d.className = 'hfp';
    const fs = settings.hf.size; Object.assign(d.style, {fontSize: fs * z + 'px', padding: `0 ${36 * z}px`, [where === 'header' ? 'top' : 'bottom']: (24 * z) + 'px'});
    ['left', 'center', 'right'].forEach(al => { const sp = document.createElement('span'); sp.style.flex = '1'; sp.style.textAlign = al; sp.textContent = t[al]; d.append(sp); });
    ov.append(d);
  }
  const w = settings.wm;
  if (w?.text) {
    const d = document.createElement('div'); d.className = 'wmp'; d.textContent = w.text;
    Object.assign(d.style, {fontSize: w.size * z + 'px', color: w.color, opacity: w.opacity, transform: `translate(-50%,-50%) rotate(${-w.angle}deg)`});
    ov.append(d);
  }
  if (p.crop) {
    const c = p.crop, d = document.createElement('div'); d.className = 'crop';
    const R = (x, y, ww, hh) => `<i style="left:${x * z}px;top:${y * z}px;width:${ww * z}px;height:${hh * z}px"></i>`;
    d.innerHTML = R(0, 0, p.w, c.y) + R(0, c.y + c.h, p.w, p.h - c.y - c.h) + R(0, c.y, c.x, c.h) + R(c.x + c.w, c.y, p.w - c.x - c.w, c.h) + `<b style="left:${c.x * z}px;top:${c.y * z}px;width:${c.w * z}px;height:${c.h * z}px"></b>`;
    ov.append(d);
  }
}

// ---------- thumbnails (lazy, drag to reorder) ----------
let thumbIO;
function buildThumbs(){
  const a = $('thumbs'); a.innerHTML = ''; thumbIO?.disconnect();
  thumbIO = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { thumbIO.unobserve(e.target); drawThumb(+e.target.dataset.i, e.target); } }), {root: a, rootMargin: '300px 0px'});
  pages.forEach((p, i) => {
    const s = 110 / Math.max(p.w, p.h), b = document.createElement('div');
    b.className = 'th' + (i === cur ? ' cur' : ''); b.dataset.i = i; b.draggable = true; b.tabIndex = 0; b.setAttribute('role', 'button'); b.setAttribute('aria-label', 'Page ' + (i + 1) + '. Drag to reorder.');
    const r = p.rot % 180 !== 0, bw = (r ? p.h : p.w) * s, bh = (r ? p.w : p.h) * s;
    b.innerHTML = `<span class="tb" style="width:${bw + 4}px;height:${bh + 4}px"><canvas width="${Math.round(p.w * s * DPR)}" height="${Math.round(p.h * s * DPR)}" style="width:${p.w * s}px;height:${p.h * s}px;transform:rotate(${p.rot}deg)"></canvas></span>${i + 1}`;
    a.append(b); thumbIO.observe(b);
  });
}
function drawThumb(i, b){
  const p = pages[i]; if (!p?.sid) return;
  const s = 110 / Math.max(p.w, p.h);
  sources[p.sid].pdf.getPage(p.src + 1).then(pg => pg.render({canvasContext: b.querySelector('canvas').getContext('2d'), viewport: pg.getViewport({scale: s * DPR})}).promise).catch(() => {});
}
let dragThumb = null;
$('thumbs').addEventListener('dragstart', e => { const b = e.target.closest('.th'); if (!b) return; dragThumb = +b.dataset.i; b.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'page'); });
$('thumbs').addEventListener('dragover', e => {
  if (dragThumb == null) return; e.preventDefault(); e.stopPropagation();
  const b = e.target.closest('.th'); $('thumbs').querySelectorAll('.over-a,.over-b').forEach(x => x.classList.remove('over-a', 'over-b'));
  if (b) { const r = b.getBoundingClientRect(); b.classList.add(e.clientY < r.top + r.height / 2 ? 'over-a' : 'over-b'); }
});
$('thumbs').addEventListener('drop', e => {
  if (dragThumb == null) return; e.preventDefault(); e.stopPropagation();
  const b = e.target.closest('.th'); let to = pages.length;
  if (b) { const r = b.getBoundingClientRect(); to = +b.dataset.i + (e.clientY < r.top + r.height / 2 ? 0 : 1); }
  const from = dragThumb; dragThumb = null;
  if (to === from || to === from + 1) { buildThumbs(); return; }
  pageOp(() => { const [pg] = pages.splice(from, 1); const t = to > from ? to - 1 : to; pages.splice(t, 0, pg); cur = t; });
});
$('thumbs').addEventListener('dragend', () => { dragThumb = null; $('thumbs').querySelectorAll('.drag,.over-a,.over-b').forEach(x => x.classList.remove('drag', 'over-a', 'over-b')); });

function setCur(i, scroll){
  if (i < 0 || i >= pages.length) return;
  cur = i;
  [...$('pages').children].forEach((e, k) => e.classList.toggle('cur', k === i));
  [...$('thumbs').children].forEach((e, k) => e.classList.toggle('cur', k === i));
  if (scroll) pgEl(i)?.scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  $('thumbs').children[i]?.scrollIntoView({block: 'nearest'});
  updBtns();
}
function setZoom(z){
  const v = $('view'), ratio = (v.scrollTop + v.clientHeight / 2) / (v.scrollHeight || 1);
  zoom = Math.min(4, Math.max(.25, Math.round(z * 100) / 100)); $('zoomv').textContent = Math.round(zoom * 100) + '%';
  closeBubble(); buildPages(); v.scrollTop = ratio * v.scrollHeight - v.clientHeight / 2;
}
function fitWidth(){
  const maxW = Math.max(...pages.map(p => p.rot % 180 ? p.h : p.w), 1);
  setZoom(Math.min(1.5, ($('view').clientWidth - 48) / maxW));
}
$('view').addEventListener('scroll', () => {
  const v = $('view'), mid = v.scrollTop + v.clientHeight / 3;
  let best = cur; [...$('pages').children].forEach((e, k) => { if (e.offsetTop <= mid) best = k; });
  if (best !== cur) setCur(best);
}, {passive: true});
