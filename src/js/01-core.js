// ================= core: constants, state, helpers =================
const $ = id => document.getElementById(id);
const PL = window.PDFLib;
const BASE = {Helvetica: .9465, Times: .9375, Courier: .866};   // baseline offset / font size at line-height 1.2
const CSSF = {Helvetica: 'Arial,Helvetica,"Liberation Sans",sans-serif', Times: '"Times New Roman",Times,"Liberation Serif",serif', Courier: '"Courier New",Courier,"Liberation Mono",monospace'};
const DPR = Math.min(window.devicePixelRatio || 1, 2);
const LIBS = {
  jszip: ['https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', 'JSZip'],
  fontkit: ['https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js', 'fontkit'],
  tess: ['https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js', 'Tesseract']
};
const SIZES = {letter: [612, 792, 'US Letter'], a4: [595.28, 841.89, 'A4'], legal: [612, 1008, 'US Legal'], a5: [419.53, 595.28, 'A5'], tabloid: [792, 1224, 'Tabloid']};

// ---------- state ----------
let sources = {};          // sid -> {bytes, pdf (pdf.js), name, fields: [...]}
let primary = null;        // sid of the main document (keeps its form fields when saving)
let pages = [];            // {id, sid|null, src|null, w, h, m, baseRot, rot, objs: [], crop: null|{x,y,w,h}}
let settings = {meta: null, hf: null, wm: null, size: null, flatten: false};
let forms = {};            // sid -> {fieldName: value}
let images = {};           // imgId -> {data: dataURL}
let ocrData = {};          // 'sid:src' -> [{x, base, w, size, str}]
let fileName = 'document.pdf', fileHandle = null;
let zoom = 1, tool = 'select', cur = 0, sel = null, dirty = false;
let undoS = [], redoS = [], uid = 1;
const runsCache = {}, rendered = {}, fontReg = {};
const props = {font: 'Helvetica', size: 14, bold: false, color: '#000000', width: 2};
let shape = 'box', stampPreset = null, clip = null;
let dl = null;             // Claude downloads capability, when running inside Claude
let stillLocked = false;

// ---------- helpers ----------
const nid = () => 'o' + (uid++);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hex2rgb = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
const rgbHex = (r, g, b) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
const fmtSize = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const today = () => { const d = new Date(); return d.toLocaleDateString(undefined, {year: 'numeric', month: 'short', day: 'numeric'}); };
const baseName = () => fileName.replace(/\.pdf$/i, '');
const pageKey = p => p.sid + ':' + p.src;
function toast(msg, err){ const t = $('toast'); t.textContent = msg; t.className = 'on' + (err ? ' err' : ''); clearTimeout(t._t); t._t = setTimeout(() => t.className = err ? 'err' : '', err ? 5200 : 3200); }
function hint(msg){ $('hint').textContent = msg; }
function setDirty(v){ dirty = v; $('fname').classList.toggle('dirty', v); if (v) autosaveSoon(); }
function loadScript(src){ return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src)); document.head.append(s); }); }
async function lib(n){ const [u, g] = LIBS[n]; if (!window[g]) await loadScript(u); if (!window[g]) throw new Error(n + ' is unavailable'); return window[g]; }
function b64bytes(dataURL){ return Uint8Array.from(atob(dataURL.split(',')[1]), c => c.charCodeAt(0)); }
// parse "1-3, 5, 8-" into 0-based indices, in order, without duplicates
function parseRange(str, n){
  const out = [];
  for (const part of String(str).split(/[,;]+/)) {
    const m = part.trim().match(/^(\d*)\s*(?:-\s*(\d*))?$/); if (!m || (!m[1] && !m[2] && !part.includes('-'))) { if (part.trim()) return null; continue; }
    let a = m[1] ? +m[1] : 1, b = part.includes('-') ? (m[2] ? +m[2] : n) : a;
    if (a < 1 || b > n || a > b) return null;
    for (let i = a; i <= b; i++) if (!out.includes(i - 1)) out.push(i - 1);
  }
  return out.length ? out : null;
}

// ---------- undo / redo ----------
const snap = () => JSON.stringify({pages, settings, forms});
const layoutSig = () => pages.map(p => p.id + ':' + p.rot + ':' + JSON.stringify(p.crop)).join() + JSON.stringify(settings.size);
function pushUndo(){ undoS.push(snap()); if (undoS.length > 120) undoS.shift(); redoS = []; setDirty(true); updBtns(); }
function restore(s){
  const prev = layoutSig(), d = JSON.parse(s);
  pages = d.pages; settings = d.settings; forms = d.forms; sel = null; closeBubble();
  if (cur >= pages.length) cur = pages.length - 1;
  if (layoutSig() !== prev) buildPages(); else redrawAll();
  setDirty(true); updBtns(); syncProps(); refreshFind();
}
function undo(){ commitEdit(); if (!undoS.length) return; redoS.push(snap()); restore(undoS.pop()); }
function redo(){ commitEdit(); if (!redoS.length) return; undoS.push(snap()); restore(redoS.pop()); }
function updBtns(){
  $('bUndo').disabled = !undoS.length; $('bRedo').disabled = !redoS.length;
  $('bDel').disabled = $('bDup').disabled = !sel;
  $('bUp').disabled = cur <= 0; $('bDown').disabled = cur >= pages.length - 1;
  $('bDelPage').disabled = pages.length <= 1;
  $('pcount').textContent = pages.length ? `Page ${cur + 1} of ${pages.length}` : '';
}
// viewport points (top-left origin) -> PDF user space for a page
function toPdf(p, x, y){
  const [a, b, c, d, e, f] = p.m, det = a * d - b * c;
  return [(d * (x - e) - c * (y - f)) / det, (-b * (x - e) + a * (y - f)) / det];
}

// ---------- busy overlay ----------
function busy(msg, frac){
  $('loading').hidden = false; $('loadMsg').textContent = msg;
  $('loadBar').style.width = (frac == null ? 0 : Math.round(frac * 100)) + '%';
}
function busyEnd(){ $('loading').hidden = true; }

// ---------- dialogs ----------
// modal(title, html, opts) resolves to the form's values (by name) or null when cancelled
function modal(title, html, {ok = 'OK', cancel = 'Cancel', onOpen, validate, wide} = {}){
  return new Promise(res => {
    const d = $('dlg'); $('dlgT').textContent = title; $('dlgB').innerHTML = html;
    d.style.width = wide ? 'min(620px,94vw)' : '';
    $('dlgOk').textContent = ok || ''; $('dlgOk').hidden = !ok; $('dlgX').textContent = cancel;
    let result = null;
    const vals = () => { const v = {}; $('dlgB').querySelectorAll('[name]').forEach(e => { if (e.type === 'checkbox') v[e.name] = e.checked; else if (e.type === 'radio') { if (e.checked) v[e.name] = e.value; } else v[e.name] = e.value; }); return v; };
    $('dlgX').onclick = () => d.close();
    $('dlgF').onsubmit = e => {
      e.preventDefault(); const v = vals(), err = validate?.(v);
      if (err) { let p = $('dlgB').querySelector('.err'); if (!p) { p = document.createElement('p'); p.className = 'err'; p.style.color = '#ff9a86'; $('dlgB').append(p); } p.textContent = err; return; }
      result = v; d.close();
    };
    d.onclose = () => { $('dlgB').innerHTML = ''; res(result); };
    d.showModal(); onOpen?.($('dlgB'));
    $('dlgB').querySelector('input:not([type=checkbox]):not([type=radio]),select,textarea')?.focus();
  });
}
const confirmDlg = (title, msg, ok = 'Continue') => modal(title, `<p>${esc(msg)}</p>`, {ok}).then(v => !!v);
const info = (title, html) => modal(title, html, {ok: null, cancel: 'Close'});

// ---------- menus ----------
let openMenu = null;
function closeMenus(){ if (openMenu) { openMenu.hidden = true; openMenu = null; } }
document.addEventListener('click', e => {
  const b = e.target.closest('[data-menu]');
  if (b) {
    const m = $(b.dataset.menu), was = openMenu === m; closeMenus();
    if (!was) { const r = b.getBoundingClientRect(); m.hidden = false; m.style.left = Math.max(6, Math.min(r.left, innerWidth - m.offsetWidth - 6)) + 'px'; m.style.top = (r.bottom + 4) + 'px'; openMenu = m; m.querySelector('button')?.focus(); }
    return;
  }
  if (openMenu && !e.target.closest('.menu')) closeMenus();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && openMenu) { closeMenus(); e.stopPropagation(); } }, true);
