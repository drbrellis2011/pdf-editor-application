// ================= document-wide tools =================
const sel3 = (name, val, opts) => `<select name="${name}">${opts.map(([v, t]) => `<option value="${esc(v)}"${v === val ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
const ALIGN = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']];
async function headerFooter(){
  const h = settings.hf || {hText: '', hAlign: 'center', fText: '', fAlign: 'left', num: 'Page {n} of {N}', numWhere: 'footer', numAlign: 'right', size: 10, start: 1, skipFirst: false};
  const v = await modal('Header, footer & page numbers', `
    <label class="fl">Header text</label><div class="grid2"><input type="text" name="hText" value="${esc(h.hText)}" placeholder="e.g. Staff Handbook 2026-27">${sel3('hAlign', h.hAlign, ALIGN)}</div>
    <label class="fl">Footer text</label><div class="grid2"><input type="text" name="fText" value="${esc(h.fText)}" placeholder="e.g. {file} · {date}">${sel3('fAlign', h.fAlign, ALIGN)}</div>
    <label class="fl">Page numbers</label>${sel3('num', h.num, [['', 'None'], ['{n}', '1'], ['Page {n}', 'Page 1'], ['Page {n} of {N}', 'Page 1 of 9'], ['{n} / {N}', '1 / 9']])}
    <div class="grid2" style="margin-top:8px">${sel3('numWhere', h.numWhere, [['footer', 'In the footer'], ['header', 'In the header']])}${sel3('numAlign', h.numAlign, ALIGN)}</div>
    <div class="grid2"><div><label class="fl">Text size</label><input type="number" name="size" min="6" max="24" value="${h.size}"></div><div><label class="fl">Start numbering at</label><input type="number" name="start" min="0" value="${h.start}"></div></div>
    <label class="ck" style="margin-top:8px"><input type="checkbox" name="skipFirst"${h.skipFirst ? ' checked' : ''}> Leave the first page (cover) blank</label>
    <p>Shortcuts you can type: {n} page number, {N} page count, {date} today, {file} file name.</p>`, {ok: 'Apply', wide: true});
  if (!v) return;
  pushUndo();
  settings.hf = (v.hText.trim() || v.fText.trim() || v.num) ? {...v, size: Math.max(6, +v.size || 10), start: +v.start || 1} : null;
  redrawAll(); toast(settings.hf ? 'Header & footer added to every page.' : 'Header & footer removed.');
}
async function watermark(){
  const w = settings.wm || {text: 'DRAFT', size: 72, color: '#c0392b', opacity: .18, angle: 45};
  const v = await modal('Watermark', `
    <label class="fl" for="wt">Watermark text</label><input type="text" id="wt" name="text" value="${esc(w.text)}" maxlength="40">
    <div class="grid2"><div><label class="fl">Size</label><input type="number" name="size" min="12" max="200" value="${w.size}"></div><div><label class="fl">Angle</label>${sel3('angle', String(w.angle), [['0', 'Flat'], ['30', 'Slight tilt'], ['45', 'Diagonal'], ['90', 'Vertical']])}</div></div>
    <div class="grid2"><div><label class="fl">Colour</label><input type="color" name="color" value="${esc(w.color)}"></div><div><label class="fl">Strength</label>${sel3('opacity', String(w.opacity), [['0.08', 'Faint'], ['0.18', 'Light'], ['0.3', 'Medium'], ['0.5', 'Strong']])}</div></div>
    <p>Leave the text empty to remove the watermark.</p>`, {ok: 'Apply'});
  if (!v) return;
  pushUndo(); settings.wm = v.text.trim() ? {text: v.text.trim(), size: +v.size || 72, color: v.color, opacity: +v.opacity, angle: +v.angle} : null;
  redrawAll(); toast(settings.wm ? 'Watermark added to every page.' : 'Watermark removed.');
}
async function pageSize(){
  const opts = [['', 'Keep each page’s own size'], ...Object.entries(SIZES).map(([k, s]) => [k, `${s[2]} (${(s[0] / 72).toFixed(2).replace(/\.?0+$/, '')} × ${(s[1] / 72).toFixed(2).replace(/\.?0+$/, '')} in)`])];
  const v = await modal('Page size', `<div class="opts">${opts.map(([k, t]) => `<label class="opt"><input type="radio" name="s" value="${k}"${(settings.size || '') === k ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div><p>Every page is scaled to fit the new size and centred. Landscape pages stay landscape. You’ll see the change in the saved file.</p>`, {ok: 'Apply'});
  if (!v) return; pushUndo(); settings.size = v.s || null; toast(settings.size ? `Pages will be ${SIZES[settings.size][2]} when you save.` : 'Original page sizes kept.');
}
async function formsDialog(){
  busy('Looking for form fields\u2026'); await allWidgets(); busyEnd();
  const rows = [], seen = new Set();
  pages.forEach((p, i) => (p.sid && widgetCache[pageKey(p)] || []).forEach(w => {
    const k = p.sid + '|' + w.name; if (seen.has(k)) return; seen.add(k);
    const v = fieldValue(p.sid, w), shown = w.check ? (v ? '☑' : '☐') : w.radio ? (v || '—') : (String(v) || '—');
    rows.push(`<tr><td>${esc(w.name)}</td><td>p.${i + 1}</td><td>${esc(shown)}</td></tr>`);
  }));
  if (!rows.length) return info('No fillable fields', '<p>This PDF has no form fields. You can still fill it in with Add text, Shapes › Checkmark and Sign.</p>');
  const v = await modal('Form fields', `<p style="margin-top:0">${rows.length} field${rows.length > 1 ? 's' : ''}. Click into any field on the page to fill it in.</p><div style="max-height:240px;overflow:auto;margin:10px 0"><table class="keys"><tbody>${rows.join('')}</tbody></table></div>
    <label class="ck"><input type="checkbox" name="flat"${settings.flatten ? ' checked' : ''}> Flatten when saving (answers become part of the page and can’t be changed)</label>
    <label class="ck"><input type="checkbox" name="clear"> Clear all my answers</label>`, {ok: 'Apply', wide: true});
  if (!v) return;
  pushUndo(); settings.flatten = v.flat; if (v.clear) forms = {}; redrawAll();
  toast(v.clear ? 'Answers cleared.' : v.flat ? 'Forms will be flattened when you save.' : 'Form fields stay fillable.');
}

// ---------- OCR ----------
async function runOcr(){
  const v = await modal('Recognize text (OCR)', `<div class="opts">
    <label class="opt"><input type="radio" name="scope" value="cur" checked><span>This page (${cur + 1})</span></label>
    <label class="opt"><input type="radio" name="scope" value="scans"><span>Pages with no text<small>Usually scanned pages.</small></span></label>
    <label class="opt"><input type="radio" name="scope" value="all"><span>Every page</span></label></div>
    <label class="fl">Language</label>${sel3('lang', 'eng', [['eng', 'English'], ['spa', 'Spanish'], ['fra', 'French'], ['deu', 'German'], ['por', 'Portuguese'], ['ita', 'Italian']])}
    <p>After OCR you can search, copy and edit the words, and the saved PDF gets a hidden text layer. It takes a few seconds per page.</p>`, {ok: 'Start'});
  if (!v) return;
  let worker;
  try {
    busy('Moose is learning to read\u2026 (first time takes a moment)', 0);
    const T = await lib('tess');
    worker = await Promise.race([T.createWorker(v.lang, 1, {logger: m => { if (m.status === 'recognizing text') $('loadBar').style.width = Math.round(m.progress * 100) + '%'; }}), sleep(60000).then(() => { throw new Error('timeout'); })]);
  } catch (e) { console.warn('OCR unavailable:', e); busyEnd(); try { worker?.terminate(); } catch (x) {} return info('OCR needs the offline app', `<p>${esc(NEEDS_APP)}</p>`); }
  let list = v.scope === 'cur' ? [cur] : pages.map((_, i) => i);
  if (v.scope === 'scans') { const keep = []; for (const i of list) { const p = pages[i]; if (p.sid && !(await ensureRuns(p)).some(r => !r.ocr)) keep.push(i); } list = keep; }
  list = list.filter(i => pages[i].sid);
  if (!list.length) { busyEnd(); worker.terminate(); return info('Nothing to read', '<p>Every page already has real text, so there’s nothing for OCR to add.</p>'); }
  let words = 0;
  try {
    for (let j = 0; j < list.length; j++) {
      const p = pages[list[j]]; busy(`Reading page ${list[j] + 1} (${j + 1} of ${list.length})\u2026`, 0);
      const pg = await sources[p.sid].pdf.getPage(p.src + 1), s = 2.5, vp = pg.getViewport({scale: s}), c = document.createElement('canvas');
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height); const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await pg.render({canvasContext: ctx, viewport: vp}).promise;
      const {data} = await worker.recognize(c); c.width = c.height = 0;
      const lines = (data.lines || []).filter(l => l.text.trim() && l.confidence > 30).map(l => {
        const b = l.bbox, hgt = (b.y1 - b.y0) / s;
        return {x: b.x0 / s, base: (l.baseline?.y0 ? Math.max(l.baseline.y0, l.baseline.y1) : b.y1 - hgt * .2 * s) / s, w: (b.x1 - b.x0) / s, size: Math.max(4, hgt * .78), str: l.text.trim(), fam: 'Helvetica', bold: false};
      });
      ocrData[pageKey(p)] = lines; words += lines.reduce((n, l) => n + l.str.split(/\s+/).length, 0);
    }
  } catch (e) { toast('OCR stopped: ' + e.message, true); }
  worker.terminate(); busyEnd(); setDirty(true); redrawAll(); autosaveSoon();
  toast(`Found about ${words} words on ${list.length} page${list.length > 1 ? 's' : ''}. Edit text and Find now work there.`);
}

function shortcuts(){
  const k = [['Ctrl O', 'Open'], ['Ctrl S / Ctrl ⇧ S', 'Save / Save as'], ['Ctrl Z / Ctrl Y', 'Undo / Redo'], ['Ctrl F', 'Find & replace'], ['Ctrl C / Ctrl V', 'Copy / paste an item'], ['Ctrl D', 'Duplicate'], ['Delete', 'Delete the selected item'], ['Arrows (⇧ for 10)', 'Nudge the selected item'], ['V E T H W R D', 'Select, Edit text, Add text, Highlight, Whiteout, Redact, Draw'], ['N / S', 'Note / Signature'], ['⇧ while drawing', 'Straight lines, perfect circles and squares'], ['Alt while dragging', 'Move without snapping'], ['Esc', 'Finish editing / deselect']];
  info('Keyboard shortcuts', `<table class="keys"><tbody>${k.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</tbody></table>`);
}
