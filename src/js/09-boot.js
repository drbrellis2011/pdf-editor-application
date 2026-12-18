// ================= wiring & boot =================
const ACTIONS = {
  open: pickOpen, add: () => $('fAdd').click(), save, saveas: saveAs, extract: extractPages, split: splitDoc,
  compress, protect, info: docInfo, exportimg: exportImages, exporttxt: exportText, exportdocx: exportDocx, getapp: getApp,
  hf: headerFooter, wm: watermark, pagesize: pageSize, forms: formsDialog, ocr: runOcr, sigset: setupSignature, shortcuts
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b) return; closeMenus(); commitEdit(); ACTIONS[b.dataset.act]?.(); });
$('fOpen').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
$('fAdd').onchange = e => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); };
$('bSave').onclick = save; $('bSaveAs').onclick = saveAs;
$('bUndo').onclick = undo; $('bRedo').onclick = redo;
$('bZin').onclick = () => setZoom(zoom * 1.2); $('bZout').onclick = () => setZoom(zoom / 1.2); $('bFit').onclick = fitWidth;

// drag & drop PDFs onto the window
let dc = 0;
addEventListener('dragenter', e => { if (dragThumb == null && [...e.dataTransfer.types].includes('Files')) { dc++; $('drop').classList.add('on'); e.preventDefault(); } });
addEventListener('dragleave', () => { if (--dc <= 0) { dc = 0; $('drop').classList.remove('on'); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', async e => {
  e.preventDefault(); dc = 0; $('drop').classList.remove('on');
  const fs = [...(e.dataTransfer?.files || [])].filter(f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
  if (!fs.length) { if (e.dataTransfer?.files?.length) toast('That isn\u2019t a PDF file.', true); return; }
  const fresh = !primary || (fileName === 'Welcome to MoosePDF.pdf' && !dirty);
  if (fresh) { await openFile(fs[0]); if (fs.length > 1) addFiles(fs.slice(1)); return; }
  const v = await modal('What should Moose do with it?', `<div class="opts"><label class="opt"><input type="radio" name="m" value="add" checked><span>Add its pages after page ${cur + 1}<small>Merges into the document you have open.</small></span></label><label class="opt"><input type="radio" name="m" value="open"><span>Open it instead<small>Closes the current document.</small></span></label></div>`, {ok: 'Go'});
  if (!v) return;
  if (v.m === 'add') addFiles(fs); else { await openFile(fs[0]); if (fs.length > 1) addFiles(fs.slice(1)); }
});

// keyboard
addEventListener('keydown', e => {
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), typing = e.target.closest?.('input,select,textarea,[contenteditable],dialog');
  if (mod && k === 's') { e.preventDefault(); e.shiftKey ? saveAs() : save(); return; }
  if (mod && k === 'o') { e.preventDefault(); pickOpen(); return; }
  if (mod && k === 'f') { e.preventDefault(); openFind(); return; }
  if (typing) return;
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); redo(); return; }
  if (mod && k === 'c') { if (copySel()) { e.preventDefault(); toast('Copied. Ctrl+V pastes it on the current page.'); } return; }
  if (mod && k === 'v') { if (clip) { e.preventDefault(); paste(false); } return; }
  if (mod && k === 'd') { e.preventDefault(); if (copySel()) paste(true); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); delSel(); return; }
  if (sel && e.key.startsWith('Arrow')) {
    const [o, pi] = findObj(sel.id); if (!o) return; e.preventDefault();
    const st = e.shiftKey ? 10 : 1;
    pushUndo(); shiftObj(o, e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0, e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0); drawObjs(pi); return;
  }
  if (mod || e.altKey) return;
  const t = {v: 'select', e: 'edit', t: 'text', h: 'hl', w: 'white', r: 'redact', d: 'ink', n: 'note', s: 'sig'}[k];
  if (t) { if (t === 'sig' && !getSig()) setupSignature().then(ok => ok && setTool('sig')); else setTool(t); }
  if (e.key === 'Escape') { closeBubble(); select(null); }
});
addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { closeMenus(); if (pages.length && $('view').clientWidth < pages[0].w * zoom + 48) fitWidth(); }, 200); });

// ---------- welcome document (a flyer and a real fillable form) ----------
async function sampleDoc(){
  const d = await PL.PDFDocument.create(), H = await d.embedFont(PL.StandardFonts.Helvetica), HB = await d.embedFont(PL.StandardFonts.HelveticaBold), T = await d.embedFont(PL.StandardFonts.TimesRoman);
  const brown = PL.rgb(.141, .09, .059), car = PL.rgb(.878, .627, .384), ink = PL.rgb(.2, .14, .1);
  d.setTitle('Welcome to MoosePDF');
  const pg = d.addPage([612, 792]);
  pg.drawRectangle({x: 0, y: 682, width: 612, height: 110, color: brown});
  pg.drawText('Staff Tech Night', {x: 54, y: 735, size: 32, font: HB, color: PL.rgb(1, 1, 1)});
  pg.drawText('A sample flyer for you to practise on', {x: 54, y: 706, size: 13, font: H, color: car});
  const lines = [['When: Thursday, 6:00 to 7:30 pm', HB, 15], ['Where: Library Learning Commons', HB, 15], ['', H, 10],
    ['Bring a device and a question. We\u2019ll explore three quick wins:', T, 14],
    ['1. Editing a PDF without retyping the whole thing', T, 14], ['2. Filling in forms and signing them in seconds', T, 14], ['3. Merging, splitting and shrinking files', T, 14], ['', H, 10],
    ['Try it: choose Edit text, then click this line and change it.', H, 13], ['Then try Find, Stamp, Sign and the File and Tools menus.', H, 13]];
  let y = 630; for (const [s, f, z] of lines) { if (s) pg.drawText(s, {x: 54, y, size: z, font: f, color: ink}); y -= z * 1.9; }
  pg.drawRectangle({x: 54, y: 110, width: 504, height: 96, borderColor: car, borderWidth: 2});
  pg.drawText('RSVP on page 2 so we can save you a seat.', {x: 72, y: 168, size: 14, font: HB, color: ink});
  pg.drawText('Questions? Stop by room 114.', {x: 72, y: 142, size: 12, font: H, color: ink});
  const p2 = d.addPage([612, 792]), form = d.getForm();
  p2.drawText('RSVP form', {x: 54, y: 720, size: 26, font: HB, color: ink});
  p2.drawText('This page has real form fields. Click into them and type.', {x: 54, y: 696, size: 12, font: H, color: ink});
  const lab = (t, yy) => p2.drawText(t, {x: 54, y: yy, size: 12, font: HB, color: ink});
  lab('Name', 650); const nm = form.createTextField('name'); nm.addToPage(p2, {x: 160, y: 642, width: 300, height: 22, borderColor: car, borderWidth: 1});
  lab('Grade / role', 610); const role = form.createDropdown('role'); role.addOptions(['Teacher', 'Administrator', 'Support staff', 'Other']); role.addToPage(p2, {x: 160, y: 602, width: 200, height: 22, borderColor: car, borderWidth: 1});
  lab('I\u2019ll attend', 570); const att = form.createCheckBox('attending'); att.addToPage(p2, {x: 160, y: 566, width: 16, height: 16, borderColor: car, borderWidth: 1});
  lab('Question for us', 530); const q = form.createTextField('question'); q.enableMultiline(); q.addToPage(p2, {x: 54, y: 420, width: 504, height: 100, borderColor: car, borderWidth: 1});
  lab('Signature', 380); p2.drawLine({start: {x: 160, y: 376}, end: {x: 420, y: 376}, thickness: 1, color: ink});
  return d.save();
}

(async () => {
  if (!window.pdfjsLib || !PL) { $('loadMsg').textContent = 'Moose couldn\u2019t fetch the PDF engine. Check your internet connection and reload.'; return; }
  setTool('select'); updBtns();
  try { dl = await Promise.race([window.claude?.use?.('downloads'), sleep(4000)]) || null; } catch (e) { dl = null; }
  if (await tryRecover()) return;
  await openBytes(await sampleDoc(), 'Welcome to MoosePDF.pdf');
  setTool('edit');
})();
