// ================= wiring & boot =================
const ACTIONS = {
  open: pickOpen, convert: pickOpen, add: () => $('fAdd').click(), save, saveas: saveAs, extract: extractPages, split: splitDoc,
  compress, protect, info: docInfo, exportimg: exportImages, exporttxt: exportText, exportdocx: exportDocx, getapp: getApp,
  hf: headerFooter, wm: watermark, pagesize: pageSize, forms: formsDialog, ocr: runOcr, sigset: setupSignature, shortcuts
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b) return; closeMenus(); commitEdit(); ACTIONS[b.dataset.act]?.(); });
$('fOpen').onchange = e => { const f = [...e.target.files]; e.target.value = ''; openFiles(f); };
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
  const fs = sortFiles([...(e.dataTransfer?.files || [])]);
  if (!fs.length) return;
  const fresh = !primary || (fileName === WELCOME_NAME && !dirty);
  if (fresh) return openFiles(fs);
  const v = await modal('What should Moose do with it?', `<div class="opts"><label class="opt"><input type="radio" name="m" value="add" checked><span>Add its pages after page ${cur + 1}<small>Other files are converted to PDF first. Merges into the document you have open.</small></span></label><label class="opt"><input type="radio" name="m" value="open"><span>Open it instead<small>Closes the current document.</small></span></label></div>`, {ok: 'Go'});
  if (!v) return;
  if (v.m === 'add') addFiles(fs); else openFiles(fs);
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

(async () => {
  if (!window.pdfjsLib || !PL) { $('loadMsg').textContent = 'Moose couldn\u2019t fetch the PDF engine. Check your internet connection and reload.'; return; }
  setTool('select'); updBtns();
  try { dl = await Promise.race([window.claude?.use?.('downloads'), sleep(4000)]) || null; } catch (e) { dl = null; }
  if (await tryRecover()) return;
  await openBytes(await sampleDoc(), WELCOME_NAME);
  setTool('edit');
})();
