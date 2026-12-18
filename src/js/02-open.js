// ================= opening files, passwords, qpdf =================
function askPw(name, wrong){
  return new Promise(res => {
    const d = $('dlgPw'); $('pwFile').textContent = name; $('iPw').value = '';
    $('pwNote').textContent = wrong ? 'That password didn\u2019t work. Check it and try again.' : 'Enter it once. MoosePDF removes it, so the copy you save opens without one.';
    $('pwNote').classList.toggle('bad', !!wrong);
    let v = null; d.showModal(); $('iPw').focus();
    $('bPwCancel').onclick = () => d.close();
    $('fPw').onsubmit = e => { e.preventDefault(); v = $('iPw').value; d.close(); };
    d.onclose = () => { $('iPw').value = ''; res(v); };
  });
}

// qpdf (WebAssembly) does decryption, encryption and deep compression.
// Loaded on demand; inside Claude's sandbox it can't load, and callers explain that.
let qpdfWasm = null;
async function getQpdf(){
  if (!window.Module) await loadScript('https://cdn.jsdelivr.net/npm/@neslinesli93/qpdf-wasm@0.3.1/dist/qpdf.js');
  if (!qpdfWasm) {
    const r = await fetch('https://cdn.jsdelivr.net/npm/@neslinesli93/qpdf-wasm@0.3.1/dist/qpdf.wasm');
    if (!r.ok) throw new Error('qpdf download failed');
    qpdfWasm = await r.arrayBuffer();
  }
  return window.Module({wasmBinary: qpdfWasm, noInitialRun: true, print: () => {}, printErr: () => {}});
}
async function runQpdf(bytes, args){
  const q = await getQpdf();
  q.FS.writeFile('/in.pdf', bytes);
  try { q.callMain(args); } catch (e) {}
  let out = null; try { out = q.FS.readFile('/out.pdf'); } catch (e) {}
  if (!out || out.length < 20) throw new Error('qpdf could not process this file');
  return new Uint8Array(out);
}
const decrypt = (bytes, pw) => runQpdf(bytes, [...(pw ? ['--password=' + pw] : []), '--decrypt', '/in.pdf', '/out.pdf']);
const NEEDS_APP = 'This needs MoosePDF opened directly in your browser. Use File \u203a Download MoosePDF for offline use, then open that file in Chrome or Edge.';

function isEncrypted(bytes){
  const tail = new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 4096)));
  if (/\/Encrypt\s/.test(tail)) return true;
  const all = new TextDecoder('latin1').decode(bytes.length > 3e7 ? bytes.subarray(0, 3e7) : bytes);
  return /\/Encrypt\s+\d+\s+\d+\s+R/.test(all);
}

const pdfOpts = data => ({data, isEvalSupported: false, fontExtraProperties: true});
// Load one PDF into the session. Returns the new source id, or null.
async function loadSource(bytes, name, isMain){
  let pw = null, task, doc, unlocked = false, locked = false;
  try {
    task = pdfjsLib.getDocument(pdfOpts(bytes.slice(0)));
    task.onProgress = p => { if (p.total) busy('Opening ' + name + '\u2026', p.loaded / p.total); };
    task.onPassword = async (cb, reason) => {
      busyEnd();
      const v = await askPw(name, reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD);
      if (v == null) { task.destroy(); return; }
      pw = v; busy('Unlocking\u2026'); cb(v);
    };
    busy('Opening ' + name + '\u2026', 0);
    doc = await task.promise;
    if (pw != null || isEncrypted(bytes)) {
      busy('Removing the password\u2026');
      let plain = null;
      try { plain = await decrypt(bytes, pw); } catch (e) {}
      if (plain) { bytes = plain; await doc.destroy(); doc = await pdfjsLib.getDocument(pdfOpts(bytes.slice(0))).promise; unlocked = true; }
      else locked = true;
    }
  } catch (e) {
    busyEnd();
    if (/destroy|terminated|aborted/i.test(e?.message || '')) { hint('Opening cancelled.'); return null; }
    toast('Could not open ' + name + ': ' + (e.message || e), true); return null;
  }
  if (locked && !isMain) { busyEnd(); await info('Can\u2019t add a locked PDF here', `<p>${esc(name)} is encrypted. ${esc(NEEDS_APP)}</p>`); await doc.destroy(); return null; }
  const sid = 's' + (uid++);
  sources[sid] = {bytes: bytes.slice(0), pdf: doc, name, unlocked, locked};
  return sid;
}
// Read page geometry for every page of a source, with progress for big files
async function sourcePages(sid){
  const doc = sources[sid].pdf, n = doc.numPages, out = [];
  for (let i = 0; i < n; i++) {
    const pg = await doc.getPage(i + 1), vp = pg.getViewport({scale: 1});
    out.push({id: 'p' + (uid++), sid, src: i, w: vp.width, h: vp.height, m: vp.transform.slice(), baseRot: pg.rotate || 0, rot: 0, objs: [], crop: null});
    if (n > 30 && i % 20 === 0) { busy(`Reading page ${i + 1} of ${n}\u2026`, i / n); await sleep(0); }
  }
  return out;
}

async function openBytes(bytes, name, handle, restoring){
  const sid = await loadSource(bytes, name, true); if (!sid) return false;
  const list = await sourcePages(sid);
  for (const s in sources) if (s !== sid) { try { sources[s].pdf.destroy(); } catch (e) {} delete sources[s]; }
  primary = sid; pages = list; settings = {meta: null, hf: null, wm: null, size: null, flatten: false}; forms = {}; images = {}; ocrData = {};
  undoS = []; redoS = []; sel = null; cur = 0; stillLocked = !!sources[sid].locked;
  for (const c of [runsCache, widgetCache, fontReg]) for (const k in c) delete c[k];
  fileName = name || 'document.pdf'; fileHandle = handle || null;
  $('fname').textContent = fileName; $('fname').title = fileName;
  const unlocked = sources[sid].unlocked;
  busyEnd();
  if (!restoring) { setDirty(unlocked); fitWidth(); $('view').scrollTop = 0; }
  updBtns(); closeFind();
  $('lock').classList.toggle('on', unlocked);
  hint(unlocked ? 'Password removed. Save, and the new copy will open without a password.' : 'Tip: pick Edit text, then click any line on the page to change it.');
  if (unlocked) toast('Unlocked. Your saved copy won\u2019t need a password.');
  if (stillLocked) { hint('You can view this file, but removing its password needs the offline app.'); toast('Opened for viewing only. ' + NEEDS_APP, true); }
  if (!restoring) { autosaveSources(); autosaveSoon(); }
  return true;
}
async function openFile(file, handle){
  if (!file) return;
  return openFiles([file], handle);
}
// Open one file, or several: PDFs open as they are, other files (Word, Excel, images, text...) become a PDF.
// Several images or documents chosen together become one PDF; extra PDFs are merged in after.
async function openFiles(files, handle){
  files = sortFiles(files); if (!files.length) return;
  if (dirty && !(await confirmDlg('Open another file?', 'Your unsaved changes to this document will be lost.'))) return;
  const first = files[0];
  if (isPdf(first)) {
    if (!(await openBytes(new Uint8Array(await first.arrayBuffer()), first.name, handle))) return;
    if (files.length > 1) await addFiles(files.slice(1));
    return;
  }
  const conv = [], rest = [];
  for (const f of files) (!isPdf(f) && !rest.length ? conv : rest).push(f);
  const bytes = await convertToBytes(conv); if (!bytes) return;
  if (!(await openBytes(bytes, asPdfName(first.name)))) return;
  setDirty(true);   // it's a new PDF that hasn't been saved yet
  hint('Converted to PDF. Edit it like any other PDF, then Save to keep it.');
  toast(conv.length > 1 ? `Moose combined ${conv.length} files into one PDF. Save to keep it.` : `Moose turned ${first.name} into a PDF. Save to keep it.`);
  if (rest.length) await addFiles(rest);
}
async function pickOpen(){
  if (window.showOpenFilePicker && window.self === window.top) {
    try { const hs = await showOpenFilePicker({multiple: true, types: PICK_TYPES}); const fs = await Promise.all(hs.map(h => h.getFile()));
      return fs.length === 1 && isPdf(fs[0]) ? openFiles(fs, hs[0]) : openFiles(fs); }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  $('fOpen').click();
}
// Merge: insert every page of other PDFs after the current page
async function addFiles(files){
  if (stillLocked) return toast(NEEDS_APP, true);
  files = sortFiles(files);
  let at = cur + 1, added = 0;
  for (const f of files) {
    let bytes = isPdf(f) ? new Uint8Array(await f.arrayBuffer()) : await convertToBytes([f]);
    if (!bytes) continue;
    const sid = await loadSource(bytes, isPdf(f) ? f.name : asPdfName(f.name), false); if (!sid) continue;
    const list = await sourcePages(sid);
    if (!added) pushUndo();
    pages.splice(at, 0, ...list); at += list.length; added += list.length;
    autosaveSources();
  }
  busyEnd();
  if (added) { buildPages(); setCur(at - added, true); toast(`Added ${added} page${added > 1 ? 's' : ''}. Drag thumbnails to reorder.`); }
}
