// ================= autosave & crash recovery (IndexedDB, this browser only) =================
let idb = null, saveT = null, storedSids = new Set(), restoring = false;
function openDb(){
  if (idb !== null) return idb;
  idb = new Promise(res => {
    try {
      const r = indexedDB.open('moosepdf', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onblocked = () => res(null);
    } catch (e) { res(null); }
  });
  return idb;
}
async function kv(mode, fn){
  const db = await openDb(); if (!db) return null;
  return new Promise(res => { try { const tx = db.transaction('kv', mode), st = tx.objectStore('kv'), r = fn(st); tx.oncomplete = () => res(r?.result ?? true); tx.onerror = tx.onabort = () => res(null); } catch (e) { res(null); } });
}
const kvGet = k => kv('readonly', s => s.get(k));
const kvPut = (k, v) => kv('readwrite', s => s.put(v, k));
const kvClearSrc = keep => kv('readwrite', s => { const r = s.getAllKeys(); r.onsuccess = () => r.result.forEach(k => { if (String(k).startsWith('src:') && !keep.has(String(k).slice(4))) s.delete(k); }); });

async function autosaveSources(){
  if (restoring) return;
  const live = new Set(Object.keys(sources));
  if (![...storedSids].every(s => live.has(s))) { await kvClearSrc(live); storedSids = new Set([...storedSids].filter(s => live.has(s))); }
  for (const sid of live) if (!storedSids.has(sid)) { const s = sources[sid]; if (await kvPut('src:' + sid, {bytes: s.bytes, name: s.name, unlocked: s.unlocked, locked: s.locked})) storedSids.add(sid); }
}
function autosaveSoon(){
  if (restoring || !primary) return;
  clearTimeout(saveT);
  saveT = setTimeout(async () => {
    await autosaveSources();
    const ok = await kvPut('session', {sids: Object.keys(sources), primary, snapshot: snap(), images, ocrData, fileName, uid, dirty, savedAt: Date.now()});
    if (ok && dirty) $('saved').textContent = 'Autosaved ' + new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
  }, 1200);
}
async function tryRecover(){
  const s = await kvGet('session');
  if (!s || !s.dirty || !s.sids?.length) return false;
  const when = new Date(s.savedAt).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'});
  busyEnd();
  const ok = await modal('Pick up where you left off?', `<div style="display:flex;gap:14px;align-items:center"><span class="logo" style="width:64px;height:64px">${$('loading').querySelector('.logo').innerHTML}</span><p style="margin:0">Moose kept your unsaved work on <b>${esc(s.fileName)}</b> from ${esc(when)}.</p></div>`, {ok: 'Restore my work', cancel: 'Start fresh'});
  if (!ok) { await kvPut('session', {...s, dirty: false}); return false; }
  restoring = true;
  try {
    busy('Restoring your work\u2026', 0);
    const fresh = {};
    for (const sid of s.sids) {
      const r = await kvGet('src:' + sid); if (!r) continue;
      fresh[sid] = {bytes: r.bytes, name: r.name, unlocked: r.unlocked, locked: r.locked, pdf: await pdfjsLib.getDocument(pdfOpts(r.bytes.slice(0))).promise};
    }
    if (!fresh[s.primary]) throw new Error('missing file');
    sources = fresh; primary = s.primary; storedSids = new Set(Object.keys(fresh));
    const d = JSON.parse(s.snapshot); pages = d.pages; settings = d.settings; forms = d.forms;
    images = s.images || {}; ocrData = s.ocrData || {}; fileName = s.fileName; uid = Math.max(uid, s.uid || 1); stillLocked = !!fresh[primary].locked;
    undoS = []; redoS = []; sel = null; cur = 0;
    $('fname').textContent = fileName; $('fname').title = fileName; $('lock').classList.toggle('on', !!fresh[primary].unlocked);
    busyEnd(); restoring = false; setDirty(true); fitWidth(); $('view').scrollTop = 0; updBtns();
    toast('Welcome back! Your work is restored.'); hint('Restored. Save when you\u2019re ready.');
    return true;
  } catch (e) { restoring = false; busyEnd(); toast('Couldn\u2019t restore that session.', true); return false; }
}
