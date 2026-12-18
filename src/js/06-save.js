// ================= building the output PDF =================
// pdf.js's viewport maths at scale 1: page box + rotation -> transform from user space to top-left points
function vpOf(box, rotation){
  const [x0, y0, x1, y1] = box, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = ((rotation % 360) + 360) % 360;
  const [a, b, c, d] = r === 90 ? [0, 1, 1, 0] : r === 180 ? [-1, 0, 0, 1] : r === 270 ? [0, -1, -1, 0] : [1, 0, 0, -1];
  const turned = a === 0, w = turned ? Math.abs(y1 - y0) : Math.abs(x1 - x0), h = turned ? Math.abs(x1 - x0) : Math.abs(y1 - y0);
  const ox = turned ? Math.abs(cy - y0) : Math.abs(cx - x0), oy = turned ? Math.abs(cx - x0) : Math.abs(cy - y0);
  return {transform: [a, b, c, d, ox - a * cx - c * cy, oy - b * cx - d * cy], width: w, height: h};
}
const toPdfM = (m, x, y) => { const [a, b, c, d, e, f] = m, det = a * d - b * c; return [(d * (x - e) - c * (y - f)) / det, (-b * (x - e) + a * (y - f)) / det]; };
const ASCII = {'\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"', '\u2013': '-', '\u2014': '-', '\u2026': '...', '\u00a0': ' ', '\u2022': '-'};

function fillForm(doc, vals){
  if (!vals) return;
  let form; try { form = doc.getForm(); } catch (e) { return; }
  for (const [name, v] of Object.entries(vals)) {
    try {
      const f = form.getField(name);
      if (f instanceof PL.PDFTextField) f.setText(String(v ?? ''));
      else if (f instanceof PL.PDFCheckBox) v ? f.check() : f.uncheck();
      else if (f instanceof PL.PDFRadioGroup) { if (v) f.select(String(v)); else f.clear(); }
      else if (f instanceof PL.PDFDropdown || f instanceof PL.PDFOptionList) { if (v) f.select(String(v)); else f.clear(); }
    } catch (e) { console.warn('form field', name, e); }
  }
}
function flattenForm(doc){ try { const f = doc.getForm(); if (f.getFields().length) f.flatten(); } catch (e) { console.warn('flatten', e); } }
function hasRedaction(p){ return p.objs.some(o => o.type === 'redact'); }

// render a page to a JPEG, burning in redactions, so nothing beneath survives
async function rasterPage(p, scale, quality, burn){
  const pg = await sources[p.sid].pdf.getPage(p.src + 1), vp = pg.getViewport({scale});
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await pg.render({canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE}).promise;
  if (burn) { ctx.fillStyle = '#000'; p.objs.filter(o => o.type === 'redact').forEach(o => ctx.fillRect(o.x * scale, o.y * scale, o.w * scale, o.h * scale)); }
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', quality));
  c.width = c.height = 0;
  return new Uint8Array(await blob.arrayBuffer());
}

async function buildPdf({only, progress = true} = {}){
  commitEdit();
  if (stillLocked) throw new Error('This file is still encrypted. ' + NEEDS_APP);
  const list = (only || pages.map((_, i) => i)).map(i => pages[i]);
  const doc = await PL.PDFDocument.load(sources[primary].bytes, {updateMetadata: false, ignoreEncryption: true});
  if (window.fontkit) doc.registerFontkit(window.fontkit);
  fillForm(doc, forms[primary]);
  if (settings.flatten) flattenForm(doc);
  // other source documents: fill and flatten their forms before copying pages over
  const sec = {};
  for (const p of list) if (p.sid && p.sid !== primary && !sec[p.sid]) {
    sec[p.sid] = await PL.PDFDocument.load(sources[p.sid].bytes, {updateMetadata: false, ignoreEncryption: true});
    fillForm(sec[p.sid], forms[p.sid]); flattenForm(sec[p.sid]);
  }
  // decide where every output page comes from
  const orig = doc.getPages(), used = new Set(), plan = list.map(p => {
    if (p.sid && hasRedaction(p)) return {p, kind: 'raster'};
    if (p.sid === primary && !used.has(p.src)) { used.add(p.src); return {p, kind: 'orig', page: orig[p.src]}; }
    if (p.sid) return {p, kind: 'copy'};
    return {p, kind: 'blank'};
  });
  const want = {};
  plan.filter(x => x.kind === 'copy').forEach(x => (want[x.p.sid] ||= []).push(x));
  for (const sid in want) {
    const from = sid === primary ? doc : sec[sid], got = await doc.copyPages(from, want[sid].map(x => x.p.src));
    want[sid].forEach((x, j) => x.page = got[j]);
  }
  // fields whose widgets live only on dropped pages would dangle: remove them
  if (!settings.flatten) {
    try {
      const keep = new Set(); plan.forEach(x => { if (x.kind === 'orig') { const a = x.page.node.Annots(); a?.asArray().forEach(r => keep.add(String(r))); } });
      const form = doc.getForm();
      for (const f of form.getFields()) { const refs = f.acroField.getWidgets().map(w => String(doc.context.getObjectRef(w.dict))); if (refs.length && !refs.some(r => keep.has(r))) form.removeField(f); }
    } catch (e) { console.warn('field cleanup', e); }
  }
  for (let i = doc.getPageCount() - 1; i >= 0; i--) doc.removePage(i);

  const fonts = {}, embedded = {};
  const stdFont = async (fam, bold) => {
    const SF = PL.StandardFonts, key = fam + (bold ? 'B' : '');
    return fonts[key] ||= await doc.embedFont({Helvetica: bold ? SF.HelveticaBold : SF.Helvetica, Times: bold ? SF.TimesRomanBold : SF.TimesRoman, Courier: bold ? SF.CourierBold : SF.Courier}[fam]);
  };
  const safe = (font, s) => [...s].map(ch => { try { font.encodeText(ch); return ch; } catch (e) { return ASCII[ch] || '?'; } }).join('');

  for (let n = 0; n < plan.length; n++) {
    const x = plan[n], p = x.p;
    if (progress && plan.length > 8) busy(`Building page ${n + 1} of ${plan.length}\u2026`, n / plan.length);
    let pg, m = p.m, baseRot = p.baseRot;
    if (x.kind === 'raster') {
      const jpg = await doc.embedJpg(await rasterPage(p, 2.5, .9, true));
      pg = doc.addPage([p.w, p.h]); pg.drawImage(jpg, {x: 0, y: 0, width: p.w, height: p.h});
      m = [1, 0, 0, -1, 0, p.h]; baseRot = 0;
    } else if (x.kind === 'blank') { pg = doc.addPage([p.w, p.h]); m = [1, 0, 0, -1, 0, p.h]; baseRot = 0; }
    else pg = doc.addPage(x.page);
    pg.setRotation(PL.degrees((baseRot + p.rot) % 360));
    const R = PL.degrees(baseRot), at = (vx, vy) => { const [a, b] = toPdfM(m, vx, vy); return {x: a, y: b}; };

    // invisible text: OCR results on scans, and on redacted pages every word outside the black boxes
    let oc = p.sid && x.kind !== 'raster' && ocrData[pageKey(p)];
    if (x.kind === 'raster') {
      const boxes = p.objs.filter(o => o.type === 'redact'), edited = new Set(p.objs.filter(o => o.run != null).map(o => String(o.run)));
      const hit = r => boxes.some(b => r.x < b.x + b.w && r.x + r.w > b.x && r.base - r.size * .8 < b.y + b.h && r.base + r.size * .2 > b.y);
      oc = (await ensureRuns(p)).filter(r => !edited.has(String(r.k)) && !hit(r));
    }
    if (oc?.length) {
      const f = await stdFont('Helvetica', false);
      pg.pushOperators(PL.pushGraphicsState(), PL.setTextRenderingMode(PL.TextRenderingMode.Invisible));
      oc.forEach(r => { const t = safe(f, r.str); if (!t.trim()) return; const w = f.widthOfTextAtSize(t, r.size) || 1; pg.pushOperators(PL.setCharacterSqueeze(Math.max(10, Math.min(400, 100 * r.w / w)))); pg.drawText(t, {...at(r.x, r.base), size: r.size, font: f, rotate: R}); });
      pg.pushOperators(PL.popGraphicsState());
    }

    for (const o of p.objs) {
      const c = o.color ? PL.rgb(...hex2rgb(o.color)) : undefined;
      if (o.type === 'redact') continue;   // already burned in
      if (o.type === 'text') {
        let f;
        if (o.ff && fontReg[o.ff] && fontCovers(o.ff, o.text)) { try { f = embedded['f' + o.ff] ||= await doc.embedFont(fontReg[o.ff].data, {subset: false}); } catch (e) { f = null; } }
        const emb = !!f; f ||= await stdFont(o.font, o.bold);
        o.text.split('\n').forEach((ln, j) => {
          if (!ln) return; const by = o.y + o.size * (BASE[o.font] + j * 1.2);
          if (!emb) { pg.drawText(safe(f, ln), {...at(o.x, by), size: o.size, font: f, color: c, rotate: R}); return; }
          // converted embedded fonts often carry an odd space advance, so place each word ourselves
          let sp = o.size * .25; try { const w = f.widthOfTextAtSize(' ', o.size); if (w > 0 && w < o.size * .4) sp = w; } catch (e) {}
          let cx = o.x;
          for (const w of ln.split(/( +)/)) { if (!w) continue; if (/^ +$/.test(w)) { cx += sp * w.length; continue; } pg.drawText(w, {...at(cx, by), size: o.size, font: f, color: c, rotate: R}); cx += f.widthOfTextAtSize(w, o.size); }
        });
      } else if (o.type === 'ink') {
        for (let j = 1; j < o.pts.length; j++) pg.drawLine({start: at(...o.pts[j - 1]), end: at(...o.pts[j]), thickness: o.width, color: c, lineCap: PL.LineCapStyle.Round});
      } else if (o.type === 'line' || o.type === 'arrow') {
        const ln = (a, b) => pg.drawLine({start: at(...a), end: at(...b), thickness: o.width, color: c, lineCap: PL.LineCapStyle.Round});
        ln([o.x1, o.y1], [o.x2, o.y2]);
        if (o.type === 'arrow') { const h = arrowHead(o, 1); ln(h[0], h[1]); ln(h[2], h[1]); }
      } else if (o.type === 'check' || o.type === 'cross') {
        const P = (px, py) => [o.x + o.w * px / 100, o.y + o.h * py / 100], th = Math.max(1, o.width * 1.6);
        const segs = o.type === 'check' ? [[P(8, 55), P(38, 85)], [P(38, 85), P(92, 12)]] : [[P(12, 12), P(88, 88)], [P(88, 12), P(12, 88)]];
        segs.forEach(([a, b]) => pg.drawLine({start: at(...a), end: at(...b), thickness: th, color: c, lineCap: PL.LineCapStyle.Round}));
      } else if (o.type === 'img') {
        const im = images[o.img]; if (!im) continue;
        const emb = embedded[o.img] ||= /image\/png/.test(im.data) ? await doc.embedPng(b64bytes(im.data)) : await doc.embedJpg(b64bytes(im.data));
        pg.drawImage(emb, {...at(o.x, o.y + o.h), width: o.w, height: o.h, rotate: R});
      } else if (o.type === 'ellipse') {
        pg.drawEllipse({...at(o.x + o.w / 2, o.y + o.h / 2), xScale: o.w / 2, yScale: o.h / 2, borderColor: c, borderWidth: o.width, rotate: R});
      } else if (o.type === 'stamp') {
        const f = await stdFont('Helvetica', true), t = safe(f, o.text), fs = o.h * .46, tw = f.widthOfTextAtSize(t, fs);
        pg.drawRectangle({...at(o.x, o.y + o.h), width: o.w, height: o.h, borderColor: c, borderWidth: 2.5, rotate: R});
        pg.drawText(t, {...at(o.x + (o.w - tw) / 2, o.y + o.h / 2 + fs * .36), size: fs, font: f, color: c, rotate: R});
      } else if (o.type === 'note') {
        const a = toPdfM(m, o.x, o.y), b = toPdfM(m, o.x + 22, o.y + 22);
        const annot = doc.context.obj({Type: 'Annot', Subtype: 'Text', Rect: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])], Contents: PL.PDFHexString.fromText(o.text || ''), Name: 'Comment', C: [1, .85, .3], T: PL.PDFHexString.fromText('MoosePDF'), M: PL.PDFString.fromDate(new Date()), F: 4, Open: false});
        pg.node.addAnnot(doc.context.register(annot));
      } else {
        const base = {...at(o.x, o.y + o.h), width: o.w, height: o.h, rotate: R};
        if (o.type === 'hl') pg.drawRectangle({...base, color: c, opacity: .4, blendMode: PL.BlendMode.Multiply});
        if (o.type === 'white') pg.drawRectangle({...base, color: c});
        if (o.type === 'box') pg.drawRectangle({...base, borderColor: c, borderWidth: o.width});
      }
    }
    // crop
    if (p.crop) { const a = toPdfM(m, p.crop.x, p.crop.y), b = toPdfM(m, p.crop.x + p.crop.w, p.crop.y + p.crop.h); pg.setCropBox(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])); }
    // resize to a standard paper size: scale the content to fit and centre it
    if (settings.size && SIZES[settings.size]) {
      const cb = pg.getCropBox(), turned = baseRot % 180 !== 0;
      let [W, H] = SIZES[settings.size]; const vw = turned ? cb.height : cb.width, vh = turned ? cb.width : cb.height;
      if (vw > vh) [W, H] = [H, W];
      const Wu = turned ? H : W, Hu = turned ? W : H, s = Math.min(Wu / cb.width, Hu / cb.height);
      const dx = (Wu - cb.width * s) / 2 - cb.x * s, dy = (Hu - cb.height * s) / 2 - cb.y * s;
      pg.scaleContent(s, s); pg.scaleAnnotations(s, s); pg.translateContent(dx, dy);
      try { pg.node.Annots()?.asArray().forEach(r => { const a = doc.context.lookup(r), rc = a?.lookup(PL.PDFName.of('Rect')); if (rc) { const v = rc.asArray().map(q => q.asNumber()); a.set(PL.PDFName.of('Rect'), doc.context.obj([v[0] + dx, v[1] + dy, v[2] + dx, v[3] + dy])); } }); } catch (e) {}
      pg.contentStream = undefined; pg.contentStreamRef = undefined;
      pg.setMediaBox(0, 0, Wu, Hu); pg.setCropBox(0, 0, Wu, Hu); try { pg.setTrimBox(0, 0, Wu, Hu); pg.setBleedBox(0, 0, Wu, Hu); } catch (e) {}
    }
    // header, footer and watermark sit on the final page box
    const slots = hfSlots(pages.indexOf(p)), wm = settings.wm;
    if (slots || wm?.text) {
      const cb = pg.getCropBox(), vp = vpOf([cb.x, cb.y, cb.x + cb.width, cb.y + cb.height], baseRot);
      const m2 = vp.transform, at2 = (vx, vy) => { const [a, b] = toPdfM(m2, vx, vy); return {x: a, y: b}; };
      const f = await stdFont('Helvetica', false);
      if (slots) {
        const fs = settings.hf.size, col = PL.rgb(.25, .25, .25);
        for (const where of ['header', 'footer']) for (const al of ['left', 'center', 'right']) {
          const t = safe(f, slots[where][al]); if (!t) continue;
          const tw = f.widthOfTextAtSize(t, fs), xx = al === 'left' ? 36 : al === 'right' ? vp.width - 36 - tw : (vp.width - tw) / 2;
          const yy = where === 'header' ? 24 + fs * .8 : vp.height - 24 - fs * .2;
          pg.drawText(t, {...at2(xx, yy), size: fs, font: f, color: col, rotate: PL.degrees(baseRot)});
        }
      }
      if (wm?.text) {
        const fb = await stdFont('Helvetica', true), t = safe(fb, wm.text), tw = fb.widthOfTextAtSize(t, wm.size), a = wm.angle * Math.PI / 180;
        const cx = vp.width / 2 - Math.cos(a) * tw / 2 + Math.sin(a) * wm.size * .35, cy = vp.height / 2 + Math.sin(a) * tw / 2 + Math.cos(a) * wm.size * .35;
        pg.drawText(t, {...at2(cx, cy), size: wm.size, font: fb, color: PL.rgb(...hex2rgb(wm.color)), opacity: wm.opacity, rotate: PL.degrees(baseRot + wm.angle)});
      }
    }
  }
  for (const pg of doc.getPages()) {
    const a = pg.node.Annots(); if (!a) continue;
    const keep = a.asArray().filter(r => !(r instanceof PL.PDFRef) || doc.context.lookup(r));
    if (keep.length !== a.size()) keep.length ? pg.node.set(PL.PDFName.of('Annots'), doc.context.obj(keep)) : pg.node.delete(PL.PDFName.of('Annots'));
  }
  const meta = settings.meta;
  if (meta) { doc.setTitle(meta.title || ''); doc.setAuthor(meta.author || ''); doc.setSubject(meta.subject || ''); doc.setKeywords((meta.keywords || '').split(',').map(s => s.trim()).filter(Boolean)); }
  doc.setProducer('MoosePDF'); doc.setModificationDate(new Date());
  let out;
  try { out = await doc.save({useObjectStreams: true}); }
  catch (e) { out = await doc.save({useObjectStreams: true, updateFieldAppearances: false}); }
  if (progress) busyEnd();
  return out;
}

// ================= writing files =================
const MIME = {pdf: 'application/pdf', zip: 'application/zip', txt: 'text/plain', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', png: 'image/png', jpg: 'image/jpeg', html: 'text/html'};
async function saveBlob(name, data, handle){
  const ext = name.split('.').pop().toLowerCase(), blob = data instanceof Blob ? data : new Blob([data], {type: MIME[ext] || 'application/octet-stream'});
  try {
    if (handle) { const w = await handle.createWritable(); await w.write(blob); await w.close(); }
    else if (dl) await dl.save({filename: name, data: blob});
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
    return true;
  } catch (e) {
    if (e?.name === 'AbortError' || e?.code === 'declined') { hint('Save cancelled.'); return false; }
    toast(e?.code === 'host_unavailable' ? 'This app can\u2019t save files. Open MoosePDF in a browser to save.' : 'Save failed: ' + (e.message || e.code || e), true); return false;
  }
}
async function writeOut(name, handle){
  let bytes;
  try { busy('Moose is putting your PDF together\u2026', 0); bytes = await buildPdf(); }
  catch (e) { busyEnd(); toast(e.message?.includes(NEEDS_APP) ? e.message : 'Could not build the PDF: ' + (e.message || e), true); console.error(e); return false; }
  busyEnd();
  if (!(await saveBlob(name, bytes, handle))) return false;
  fileName = name; $('fname').textContent = name; $('fname').title = name; setDirty(false);
  $('saved').textContent = 'Saved ' + new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
  toast('Saved ' + name); hint('Saved. Keep editing, or open another file.'); autosaveSoon();
  return true;
}
async function askName(def, title = 'Save as', note = 'Your file will download with this name.'){
  const v = await modal(title, `<label class="fl" for="nm">File name</label><input type="text" id="nm" name="n" value="${esc(def)}" autocomplete="off" spellcheck="false"><p>${esc(note)}</p>`, {ok: 'Save', validate: v => !v.n.trim() && 'Give the file a name.'});
  return v && v.n.trim();
}
async function save(){
  if (fileHandle) return writeOut(fileName, fileHandle);
  if (dl || !window.showSaveFilePicker) return writeOut(fileName);
  return saveAs();
}
async function saveAs(){
  if (window.showSaveFilePicker && window.self === window.top && !dl) {
    try { const h = await showSaveFilePicker({suggestedName: fileName, types: [{description: 'PDF', accept: {'application/pdf': ['.pdf']}}]}); if (await writeOut(h.name, h)) fileHandle = h; return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const n = await askName(baseName() + ' (edited).pdf');
  if (n) writeOut(/\.pdf$/i.test(n) ? n : n + '.pdf');
}
const pdfName = n => /\.pdf$/i.test(n) ? n : n + '.pdf';

// ---------- extract & split ----------
async function extractPages(){
  const v = await modal('Extract pages', `<label class="fl" for="rg">Pages to keep in the new file</label><input type="text" id="rg" name="r" value="${cur + 1}" placeholder="e.g. 1-3, 5, 8-"><p>The new PDF includes your edits. Your open document stays as it is.</p><label class="fl" for="nm">File name</label><input type="text" id="nm" name="n" value="${esc(baseName())} (pages).pdf">`, {ok: 'Extract', validate: v => !parseRange(v.r, pages.length) && `Use page numbers between 1 and ${pages.length}, like 1-3, 5.`});
  if (!v) return;
  try { busy('Extracting pages\u2026', 0); const b = await buildPdf({only: parseRange(v.r, pages.length)}); busyEnd(); if (await saveBlob(pdfName(v.n), b)) toast('Extracted pages saved.'); }
  catch (e) { busyEnd(); toast('Could not extract: ' + e.message, true); }
}
async function splitDoc(){
  const v = await modal('Split into separate files', `<div class="opts">
    <label class="opt"><input type="radio" name="mode" value="every" checked><span>Every <input type="number" name="k" value="1" min="1" max="${pages.length}" style="width:70px;min-height:32px"> page(s)<small>Makes a new PDF for each chunk.</small></span></label>
    <label class="opt"><input type="radio" name="mode" value="ranges"><span>Custom ranges<small>Separate files with semicolons, e.g. 1-3; 4-6; 7-</small><input type="text" name="r" placeholder="1-3; 4-6; 7-" style="margin-top:6px"></span></label></div>
    <p>You’ll get a .zip with one PDF per part, all including your edits.</p>`, {ok: 'Split', validate: v => {
      if (v.mode === 'ranges') { const parts = v.r.split(';').filter(s => s.trim()); if (!parts.length || parts.some(s => !parseRange(s, pages.length))) return `Use ranges between 1 and ${pages.length}, like 1-3; 4-6.`; }
      else if (!(+v.k >= 1)) return 'Choose how many pages go in each file.';
    }});
  if (!v) return;
  const groups = v.mode === 'ranges' ? v.r.split(';').filter(s => s.trim()).map(s => parseRange(s, pages.length)) : Array.from({length: Math.ceil(pages.length / +v.k)}, (_, g) => Array.from({length: Math.min(+v.k, pages.length - g * +v.k)}, (_, j) => g * +v.k + j));
  try {
    const JSZip = await lib('jszip'), zip = new JSZip();
    for (let g = 0; g < groups.length; g++) {
      busy(`Making file ${g + 1} of ${groups.length}\u2026`, g / groups.length);
      const a = groups[g][0] + 1, b = groups[g][groups[g].length - 1] + 1;
      zip.file(`${baseName()} p${a}${b !== a ? '-' + b : ''}.pdf`, await buildPdf({only: groups[g], progress: false}));
    }
    busyEnd(); if (await saveBlob(baseName() + ' (split).zip', await zip.generateAsync({type: 'uint8array'}))) toast(`Split into ${groups.length} files.`);
  } catch (e) { busyEnd(); toast('Could not split: ' + e.message, true); }
}

// ---------- compress ----------
async function rasterizePdf(bytes, dpi, quality){
  const src = await pdfjsLib.getDocument({data: bytes.slice(0), isEvalSupported: false}).promise, out = await PL.PDFDocument.create();
  for (let i = 1; i <= src.numPages; i++) {
    busy(`Compressing page ${i} of ${src.numPages}\u2026`, (i - 1) / src.numPages);
    const pg = await src.getPage(i), vp1 = pg.getViewport({scale: 1}), vp = pg.getViewport({scale: dpi / 72});
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await pg.render({canvasContext: ctx, viewport: vp}).promise;
    const jpg = await out.embedJpg(new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', quality))).arrayBuffer()));
    c.width = c.height = 0;
    out.addPage([vp1.width, vp1.height]).drawImage(jpg, {x: 0, y: 0, width: vp1.width, height: vp1.height});
  }
  await src.destroy();
  return out.save({useObjectStreams: true});
}
async function compress(){
  const v = await modal('Compress', `<div class="opts">
    <label class="opt"><input type="radio" name="lvl" value="light" checked><span><b>Light</b><small>Keeps text sharp and selectable. Best for documents.</small></span></label>
    <label class="opt"><input type="radio" name="lvl" value="medium"><span><b>Medium</b><small>Pages become 150 dpi images. Big savings on scans and photos.</small></span></label>
    <label class="opt"><input type="radio" name="lvl" value="strong"><span><b>Strong</b><small>Pages become 100 dpi images. Smallest file; text is no longer selectable.</small></span></label></div>`, {ok: 'Compress'});
  if (!v) return;
  try {
    busy('Moose is squeezing your PDF\u2026', 0);
    const before = await buildPdf({progress: false}); let after = before, how = '';
    if (v.lvl === 'light') {
      try { after = await runQpdf(before, ['--object-streams=generate', '--compress-streams=y', '--recompress-flate', '--compression-level=9', '--optimize-images', '/in.pdf', '/out.pdf']); how = ' with deep compression'; }
      catch (e) { try { after = await runQpdf(before, ['--object-streams=generate', '--recompress-flate', '--compression-level=9', '/in.pdf', '/out.pdf']); how = ' with deep compression'; } catch (e2) { how = ''; } }
    } else after = await rasterizePdf(before, v.lvl === 'medium' ? 150 : 100, v.lvl === 'medium' ? .72 : .55);
    busyEnd();
    const orig = sources[primary].bytes.length, pct = Math.round((1 - after.length / orig) * 100);
    const ok = await modal('Compression result', `<p style="font-size:17px;color:var(--ink)">${fmtSize(orig)} \u2192 <b>${fmtSize(after.length)}</b> ${pct > 0 ? `(${pct}% smaller)` : '(no smaller, the file was already lean)'}</p>${v.lvl === 'light' && !how ? `<p class="note-warn">For deeper compression, use the offline app. ${esc(NEEDS_APP)}</p>` : ''}<label class="fl" for="nm">Save as</label><input type="text" id="nm" name="n" value="${esc(baseName())} (compressed).pdf">`, {ok: 'Save compressed copy'});
    if (ok && await saveBlob(pdfName(ok.n), after)) toast('Compressed copy saved.');
  } catch (e) { busyEnd(); toast('Could not compress: ' + e.message, true); }
}

// ---------- password protection ----------
async function protect(){
  const v = await modal('Protect with a password', `<label class="fl" for="p1">Password to open the file</label><input type="password" id="p1" name="p1" autocomplete="new-password">
    <label class="fl" for="p2">Type it again</label><input type="password" id="p2" name="p2" autocomplete="new-password">
    <label class="fl">People who open it may…</label>
    <label class="ck"><input type="checkbox" name="print" checked> Print</label>
    <label class="ck"><input type="checkbox" name="copy" checked> Copy text</label>
    <label class="ck"><input type="checkbox" name="edit"> Edit and fill</label>
    <p>Uses AES-256, the strongest standard PDF encryption. Keep the password somewhere safe: nobody can recover it for you.</p>`, {ok: 'Protect & save', validate: v => !v.p1 ? 'Choose a password.' : v.p1 !== v.p2 ? 'The two passwords don\u2019t match.' : null});
  if (!v) return;
  try {
    busy('Locking your PDF\u2026', 0);
    const plain = await buildPdf({progress: false});
    const owner = v.p1 + '#' + Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
    let enc;
    try { enc = await runQpdf(plain, ['--encrypt', v.p1, owner, '256', '--print=' + (v.print ? 'full' : 'none'), '--extract=' + (v.copy ? 'y' : 'n'), '--modify=' + (v.edit ? 'all' : 'none'), '--', '/in.pdf', '/out.pdf']); }
    catch (e) { busyEnd(); await info('Password protection needs the offline app', `<p>${esc(NEEDS_APP)}</p>`); return; }
    busyEnd();
    const n = await askName(baseName() + ' (protected).pdf', 'Save protected copy', 'The copy will ask for your password when opened. Your open document stays unlocked.');
    if (n && await saveBlob(pdfName(n), enc)) toast('Protected copy saved.');
  } catch (e) { busyEnd(); toast('Could not protect: ' + e.message, true); }
}

// ---------- document info ----------
async function docInfo(){
  let m = settings.meta;
  if (!m) { try { const i = (await sources[primary].pdf.getMetadata()).info || {}; m = {title: i.Title || '', author: i.Author || '', subject: i.Subject || '', keywords: i.Keywords || ''}; } catch (e) { m = {}; } }
  const v = await modal('Document info', `<label class="fl" for="mt">Title</label><input type="text" id="mt" name="title" value="${esc(m.title || '')}"><label class="fl" for="ma">Author</label><input type="text" id="ma" name="author" value="${esc(m.author || '')}"><label class="fl" for="ms">Subject</label><input type="text" id="ms" name="subject" value="${esc(m.subject || '')}"><label class="fl" for="mk">Keywords</label><input type="text" id="mk" name="keywords" value="${esc(m.keywords || '')}" placeholder="comma, separated"><p>Saved into the PDF’s properties. The title shows in browser tabs and PDF readers.</p>`, {ok: 'Apply'});
  if (!v) return; pushUndo(); settings.meta = v; toast('Document info updated. Save to keep it.');
}

// ---------- export ----------
async function finalDoc(){ const b = await buildPdf({progress: false}); return pdfjsLib.getDocument({data: b, isEvalSupported: false}).promise; }
async function exportImages(){
  const v = await modal('Export pages as images', `<div class="grid2"><div><label class="fl" for="xf">Format</label><select id="xf" name="f"><option value="png">PNG (sharp)</option><option value="jpg">JPG (smaller)</option></select></div><div><label class="fl" for="xd">Resolution</label><select id="xd" name="d"><option value="96">Screen (96 dpi)</option><option value="150" selected>Standard (150 dpi)</option><option value="300">Print (300 dpi)</option></select></div></div><label class="fl" for="xr">Pages</label><input type="text" id="xr" name="r" value="1-${pages.length}"><p>One page saves as a single image; more come as a .zip.</p>`, {ok: 'Export', validate: v => !parseRange(v.r, pages.length) && `Use page numbers between 1 and ${pages.length}.`});
  if (!v) return;
  try {
    busy('Preparing pages\u2026', 0);
    const idx = parseRange(v.r, pages.length), d = await finalDoc(), files = [];
    for (let j = 0; j < idx.length; j++) {
      busy(`Drawing page ${idx[j] + 1}\u2026`, j / idx.length);
      const pg = await d.getPage(idx[j] + 1), vp = pg.getViewport({scale: +v.d / 72}), c = document.createElement('canvas');
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height); const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await pg.render({canvasContext: ctx, viewport: vp}).promise;
      files.push([`${baseName()} p${idx[j] + 1}.${v.f}`, await new Promise(r => c.toBlob(r, v.f === 'png' ? 'image/png' : 'image/jpeg', .9))]);
      c.width = c.height = 0;
    }
    await d.destroy();
    if (files.length === 1) { busyEnd(); if (await saveBlob(...files[0])) toast('Image saved.'); return; }
    const JSZip = await lib('jszip'), zip = new JSZip(); files.forEach(([n, b]) => zip.file(n, b));
    busyEnd(); if (await saveBlob(baseName() + ' (images).zip', await zip.generateAsync({type: 'uint8array'}))) toast(`${files.length} images saved.`);
  } catch (e) { busyEnd(); toast('Could not export: ' + e.message, true); }
}
// text as lines with size info, page by page
async function docLines(){
  const d = await finalDoc(), out = [];
  for (let i = 1; i <= d.numPages; i++) {
    const pg = await d.getPage(i), vp = pg.getViewport({scale: 1}), tc = await pg.getTextContent(), items = [];
    tc.items.forEach(it => { if (!it.str) return; const t = pdfjsLib.Util.transform(vp.transform, it.transform); items.push({x: t[4], y: t[5], s: Math.hypot(t[2], t[3]), str: it.str}); });
    items.sort((a, b) => Math.abs(a.y - b.y) < 2 ? a.x - b.x : a.y - b.y);
    const lines = [];
    items.forEach(it => { const L = lines[lines.length - 1]; if (L && Math.abs(L.y - it.y) < Math.max(2, it.s * .3)) { L.str += (it.x - L.end > it.s * .2 && !/\s$/.test(L.str) ? ' ' : '') + it.str; L.end = it.x + it.str.length * it.s * .5; } else lines.push({y: it.y, s: it.s, str: it.str, end: it.x + it.str.length * it.s * .5}); });
    out.push(lines.map(l => ({...l, str: l.str.trim()})).filter(l => l.str));
  }
  await d.destroy(); return out;
}
async function exportText(){
  try { busy('Gathering the text\u2026', 0); const pgs = await docLines(); busyEnd();
    const txt = pgs.map((ls, i) => `--- Page ${i + 1} ---\n` + ls.map(l => l.str).join('\n')).join('\n\n');
    if (!txt.replace(/--- Page \d+ ---/g, '').trim()) return info('No text found', '<p>This PDF looks like scanned images. Run Tools › Recognize text (OCR) first, then export again.</p>');
    if (await saveBlob(baseName() + '.txt', txt)) toast('Text saved.');
  } catch (e) { busyEnd(); toast('Could not export text: ' + e.message, true); }
}
async function exportDocx(){
  try {
    busy('Building your Word document\u2026', 0);
    const pgs = await docLines(), sizes = pgs.flat().map(l => l.s).sort((a, b) => a - b), body = sizes[Math.floor(sizes.length / 2)] || 11;
    if (!sizes.length) { busyEnd(); return info('No text found', '<p>This PDF looks like scanned images. Run Tools › Recognize text (OCR) first, then export again.</p>'); }
    const x = s => esc(s).replace(/&#39;/g, '&apos;');
    const para = (t, s) => { const head = s > body * 1.25; return `<w:p>${head ? '<w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr>' : ''}<w:r>${head ? `<w:rPr><w:b/><w:sz w:val="${Math.round(Math.min(s, 36) * 2)}"/></w:rPr>` : ''}<w:t xml:space="preserve">${x(t)}</w:t></w:r></w:p>`; };
    let xml = '';
    pgs.forEach((ls, i) => {
      let buf = null;
      ls.forEach((l, j) => {
        const prev = ls[j - 1], newPara = !buf || !prev || l.y - prev.y > Math.max(prev.s, l.s) * 1.65 || Math.abs(l.s - buf.s) > 1 || buf.s > body * 1.25;
        if (newPara) { if (buf) xml += para(buf.t, buf.s); buf = {t: l.str, s: l.s}; } else buf.t += (/-$/.test(buf.t) ? '' : ' ') + l.str;
      });
      if (buf) xml += para(buf.t, buf.s);
      if (i < pgs.length - 1) xml += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    });
    const JSZip = await lib('jszip'), zip = new JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${xml}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`);
    busyEnd(); if (await saveBlob(baseName() + '.docx', await zip.generateAsync({type: 'uint8array'}))) toast('Word document saved. Layout is simplified; the words are all there.');
  } catch (e) { busyEnd(); toast('Could not export to Word: ' + e.message, true); }
}
async function getApp(){
  try {
    const r = await fetch(location.href.split('#')[0], {cache: 'no-store'}); const t = await r.text();
    if (!r.ok || !t.includes('MoosePDF')) throw 0;
    if (await saveBlob('MoosePDF.html', t)) info('MoosePDF is downloaded', '<p>Open <b>MoosePDF.html</b> by double-clicking it. It runs in Chrome or Edge, works with your files directly, and unlocks extras like password protection, deep compression and OCR (it needs the internet the first time you use those).</p>');
  } catch (e) { info('Download from the conversation', '<p>Moose couldn\u2019t fetch his own file from here. Ask Claude in the conversation for the MoosePDF file instead.</p>'); }
}
