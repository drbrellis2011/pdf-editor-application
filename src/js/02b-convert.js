// ================= convert other files (Word, Excel, images, text, web pages) to PDF =================
// Everything happens in this browser. Documents are laid out by the browser in a hidden, script-free
// frame, then drawn into a new PDF as real text (so Edit text, Find and OCR-free search all work).
LIBS.docxPreview = ['https://cdn.jsdelivr.net/npm/docx-preview@0.4.1/dist/docx-preview.min.js', 'docx'];
LIBS.mammoth = ['https://cdn.jsdelivr.net/npm/mammoth@1.13.1/mammoth.browser.min.js', 'mammoth'];
LIBS.xlsx = ['https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js', 'XLSX'];

const CONV = {
  word: /\.(docx|docm|dotx)$/i, sheet: /\.(xlsx|xlsm|xls|ods|csv|tsv)$/i, image: /\.(png|jpe?g|jfif|webp|gif|bmp|avif|svg)$/i,
  text: /\.(txt|text|md|markdown|log|json|xml|ya?ml|ini|cfg|js|ts|py|java|c|cpp|h|cs|css|sql|sh|bat|ps1|rb|go|rs|php)$/i,
  html: /\.(html?|xhtml)$/i, slides: /\.(pptx|ppt|key|odp)$/i, oldWord: /\.(doc|rtf|odt|pages|wpd)$/i
};
const isPdf = f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
function convKind(f){
  for (const k of ['word', 'sheet', 'image', 'html', 'text', 'slides', 'oldWord']) if (CONV[k].test(f.name)) return k;
  if (/^image\//.test(f.type)) return 'image';
  if (/^text\//.test(f.type)) return 'text';
  return null;
}
const canOpen = f => isPdf(f) || ['word', 'sheet', 'image', 'html', 'text'].includes(convKind(f));
const PICK_TYPES = [
  {description: 'PDFs and files MoosePDF can convert', accept: {'application/pdf': ['.pdf'], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'], 'application/vnd.ms-excel': ['.xls'], 'text/csv': ['.csv'], 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'], 'text/plain': ['.txt', '.md'], 'text/html': ['.html', '.htm']}}
];
const asPdfName = n => n.replace(/\.[^.\/]+$/, '') + '.pdf';
function cantConvert(f){
  const k = convKind(f);
  if (k === 'slides') return `${f.name} is a slide deck. In PowerPoint, Keynote or Google Slides, choose File \u203a Save as (or Download) \u203a PDF, then open that PDF here.`;
  if (k === 'oldWord') return `${f.name} is an older or non-Word format. Open it in Word, Pages or Google Docs, save it as .docx (or PDF), then open that here.`;
  return `MoosePDF can\u2019t convert ${f.name}. It can open PDFs, Word (.docx), Excel and CSV files, images, text and web pages.`;
}

// Turn one or more non-PDF files into a single PDF. Returns bytes, or null.
async function convertFiles(files){
  const doc = await PL.PDFDocument.create(), ctx = {doc, fonts: {}, fontData: {}};
  doc.setTitle(files[0].name.replace(/\.[^.]+$/, '')); doc.setCreator('MoosePDF'); doc.setProducer('MoosePDF');
  for (let i = 0; i < files.length; i++) {
    const f = files[i], k = convKind(f), tag = files.length > 1 ? ` (${i + 1} of ${files.length})` : '';
    busy(`Converting ${f.name} to PDF${tag}\u2026`, i / files.length);
    if (k === 'image') await imageToPages(ctx, f);
    else await htmlToPages(ctx, await toHtml(f, k));
  }
  if (!doc.getPageCount()) throw new Error('nothing to convert');
  return doc.save();
}

// ---------- each format becomes HTML plus a page layout ----------
// A layout ("spec") is {html, css, W, H, M: {t, r, b, l}, S, cls, header, footer, headTop, footBottom, firstOnly}.
// W, H and margins are PDF points; S is points per CSS px (1 means "draw CSS px as points").
const letter = (land, m = 72) => land ? {W: 792, H: 612, M: {t: 36, r: 36, b: 36, l: 36}, S: 1} : {W: 612, H: 792, M: {t: m, r: m, b: m, l: m}, S: 1};
async function toHtml(f, k){
  if (k === 'word') {
    const buf = await f.arrayBuffer();
    try { return await wordLayout(buf); }
    catch (e) {   // fall back to a simpler, words-and-headings conversion
      console.warn('Word layout failed, using simple conversion', e);
      const m = await lib('mammoth');
      const r = await m.convertToHtml({arrayBuffer: buf}, {
        styleMap: ['br[type=\'page\'] => hr.mo-pb', 'p[style-name=\'Title\'] => h1.title:fresh', 'p[style-name=\'Subtitle\'] => p.subtitle:fresh', 'u => u', 'strike => s', 'r[style-name=\'Strong\'] => strong', 'p[style-name=\'Quote\'] => blockquote:fresh', 'p[style-name=\'Intense Quote\'] => blockquote:fresh']
      });
      return {html: await sizeWordImages(buf, r.value || '<p></p>'), css: DOC_CSS, ...letter(false)};
    }
  }
  if (k === 'sheet') {
    const X = await lib('xlsx');
    const wb = X.read(new Uint8Array(await f.arrayBuffer()), {type: 'array', cellDates: true, dense: true});
    let html = '', widest = 0;
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name]; if (!ws['!ref']) continue;
      const r = X.utils.decode_range(ws['!ref']); widest = Math.max(widest, r.e.c - r.s.c + 1);
      if (wb.SheetNames.length > 1) html += `<h2>${esc(name)}</h2>`;
      html += X.utils.sheet_to_html(ws, {header: '', footer: ''}).replace(/^[\s\S]*?<table/i, '<table').replace(/<\/table>[\s\S]*$/i, '</table>');
    }
    return {html: html || '<p>This spreadsheet is empty.</p>', css: SHEET_CSS, ...letter(widest > 6)};
  }
  const text = await f.text();
  if (k === 'html') {
    const d = new DOMParser().parseFromString(text, 'text/html');
    d.querySelectorAll('script,noscript,iframe,object,embed,link[rel=import],meta[http-equiv],base,form button').forEach(e => e.remove());
    d.querySelectorAll('*').forEach(e => { for (const a of [...e.attributes]) if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) e.removeAttribute(a.name); });
    const styles = [...d.querySelectorAll('style')].map(s => s.textContent).join('\n');
    return {html: d.body.innerHTML, css: DOC_CSS + '\n' + styles, ...letter(false)};
  }
  return {html: `<pre>${esc(text.replace(/\r\n?/g, '\n').replace(/\t/g, '    '))}</pre>`, css: DOC_CSS + 'pre{font-size:10px;line-height:1.35}', ...letter(false)};
}

// Word: docx-preview turns the file into styled HTML that keeps Word's fonts, sizes, colours,
// alignment, spacing, borders, tables, lists and pictures. Page size and margins come from the file.
async function wordLayout(buf){
  const JSZip = await lib('jszip'), D = await lib('docxPreview');
  const zip = await JSZip.loadAsync(buf), xml = await zip.file('word/document.xml')?.async('string') || '';
  const sect = (xml.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>(?![\s\S]*<w:sectPr\b)/) || [''])[0];
  const att = (tag, a, def) => { const m = sect.match(new RegExp(`<w:${tag}\\b[^>]*\\bw:${a}="(-?\\d+)"`)); return m ? +m[1] / 20 : def; };
  const W = att('pgSz', 'w', 612), H = att('pgSz', 'h', 792);
  const M = {t: Math.abs(att('pgMar', 'top', 72)), r: att('pgMar', 'right', 72), b: Math.abs(att('pgMar', 'bottom', 72)), l: att('pgMar', 'left', 72)};
  const headTop = att('pgMar', 'header', 36), footBottom = att('pgMar', 'footer', 36), firstOnly = /<w:titlePg(?!\w)(?![^>]*w:val="(0|false)")/.test(sect);

  const host = document.createElement('div'), styles = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-30000px;top:0;visibility:hidden';
  document.body.append(host);
  try {
    await D.renderAsync(buf, host, styles, {className: 'docx', inWrapper: false, ignoreWidth: false, ignoreHeight: true, ignoreFonts: true, breakPages: true,
      ignoreLastRenderedPageBreak: true, experimental: true, useBase64URL: true, renderHeaders: true, renderFooters: true, renderFootnotes: true, renderEndnotes: true, renderComments: false, renderChanges: false});
    const secs = [...host.querySelectorAll('section.docx')];
    if (!secs.length) throw new Error('nothing rendered');
    const part = (sec, tag) => sec.querySelector(':scope>' + tag)?.innerHTML || '';
    const html = secs.map(sec => [...sec.querySelectorAll(':scope>article')].map(a => a.innerHTML).join('')).join('<hr class="mo-pb">');
    const css = [...styles.querySelectorAll('style')].map(s => s.textContent).join('\n') +
      '\n.docx span{white-space:pre-wrap}.docx p{margin-top:0}.docx img{max-width:100%}';
    // on a "different first page" document, the first section's header belongs on page 1 only
    return {html, css, W, H, M, S: .75, cls: 'docx', header: part(secs[0], 'header'), footer: part(secs[0], 'footer'),
      header2: firstOnly ? part(secs[1] || secs[0], 'header') : null, footer2: firstOnly ? part(secs[1] || secs[0], 'footer') : null, headTop, footBottom};
  } finally { host.remove(); }
}

// Word remembers how big each picture should be; mammoth doesn't pass that on, so read it from the file.
async function sizeWordImages(buf, html){
  if (!/<img/i.test(html)) return html;
  try {
    const zip = await (await lib('jszip')).loadAsync(buf), xml = await zip.file('word/document.xml')?.async('string'); if (!xml) return html;
    const sizes = (xml.match(/<w:drawing>[\s\S]*?<\/w:drawing>/g) || []).filter(d => /<a:blip\b/.test(d)).map(d => { const e = d.match(/<wp:extent cx="(\d+)" cy="(\d+)"/); return e ? [e[1] / 12700, e[2] / 12700] : null; });
    let i = 0;
    return html.replace(/<img\b/g, tag => { const sz = sizes[i++]; return sz ? `${tag} style="width:${sz[0].toFixed(1)}px;aspect-ratio:${sz[0].toFixed(1)}/${sz[1].toFixed(1)}"` : tag; });
  } catch (e) { return html; }
}
const DOC_CSS = `body{font-family:Arial,"Liberation Sans",Helvetica,sans-serif;font-size:11px;line-height:1.35;color:#000}
h1{font-size:22px;margin:0 0 10px}h2{font-size:17px;margin:16px 0 8px}h3{font-size:14px;margin:14px 0 6px}h4,h5,h6{font-size:12px;margin:12px 0 6px}
h1.title{font-size:28px}.subtitle{font-size:15px;color:#555}
p{margin:0 0 8px}ul,ol{margin:0 0 8px;padding-left:24px}li{margin:0 0 3px}
blockquote{margin:0 0 8px 24px;font-style:italic;color:#333}
table{border-collapse:collapse;margin:0 0 10px;max-width:100%}td,th{border:.75px solid #888;padding:3px 5px;vertical-align:top;text-align:left}
img{max-width:100%;height:auto}hr{border:0;border-top:1px solid #999;margin:8px 0}a{color:#1a4fb4}pre,code{font-family:"Courier New","Liberation Mono",Courier,monospace;white-space:pre-wrap;word-break:break-word}
td p,th p,li p{margin:0}`;
const SHEET_CSS = `body{font-family:Arial,"Liberation Sans",Helvetica,sans-serif;font-size:8px;line-height:1.25;color:#000}
h2{font-size:13px;margin:12px 0 6px}table{border-collapse:collapse;margin:0 0 12px}
td,th{border:.5px solid #999;padding:2px 4px;vertical-align:top;text-align:left;overflow-wrap:anywhere}`;

// ---------- images: one page each, fitted on a letter page ----------
async function imageToPages(ctx, f){
  let bmp;
  try { bmp = await createImageBitmap(f); }
  catch (e) {   // SVG and a few others only load through an <img>
    const url = URL.createObjectURL(f);
    try { bmp = await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error('This image format isn\u2019t supported by your browser.')); im.src = url; }); }
    finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const w0 = bmp.width || 800, h0 = bmp.height || 600, s = Math.min(1, 3000 / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * s); c.height = Math.round(h0 * s);
  const g = c.getContext('2d'), png = /png|gif|svg|webp|avif/i.test(f.type || f.name);
  if (!png) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
  g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  const img = png ? await ctx.doc.embedPng(b64bytes(c.toDataURL('image/png'))) : await ctx.doc.embedJpg(b64bytes(c.toDataURL('image/jpeg', .92)));
  const land = c.width > c.height, [W, H] = land ? [792, 612] : [612, 792], m = 36;
  const k = Math.min((W - 2 * m) / c.width, (H - 2 * m) / c.height, 1.5 / s), w = c.width * k, h = c.height * k;
  ctx.doc.addPage([W, H]).drawImage(img, {x: (W - w) / 2, y: (H - h) / 2, width: w, height: h});
}

// ---------- documents: let the browser lay out pages, then draw them ----------
// The frame flows content into page-sized columns, so the browser does the line wrapping and page
// breaks and never splits a line across pages. Each line is then drawn into the PDF as real text,
// in a font with the same letter widths the browser used, so it lines up exactly.
const STD_FONTS = {sans: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'], serif: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'], mono: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique']};
const STD_CSS = {sans: 'Arial,"Liberation Sans",Arimo,Helvetica', serif: '"Times New Roman","Liberation Serif",Tinos,Times', mono: '"Courier New","Liberation Mono",Cousine,Courier'};
const STD_METRIC = {sans: [.905, .212], serif: [.891, .216], mono: [.833, .300]};   // ascent, descent of Arial / Times New Roman / Courier New
// Word's own fonts, swapped for free look-alikes with identical letter widths (so lines break where Word breaks them)
const GFONT = 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/', GFONT2 = 'https://raw.githubusercontent.com/google/fonts/main/ofl/';
const WEB_FONTS = {calibri: ['carlito/Carlito', 'sans'], cambria: ['caladea/Caladea', 'serif']};
const STD_NAMES = {arial: 'sans', helvetica: 'sans', 'liberation sans': 'sans', arimo: 'sans', 'times new roman': 'serif', times: 'serif', 'liberation serif': 'serif', tinos: 'serif', 'courier new': 'mono', courier: 'mono', 'liberation mono': 'mono', cousine: 'mono'};
const FACE = ['Regular', 'Bold', 'Italic', 'BoldItalic'];
const faceIx = (bold, ital) => (bold ? 1 : 0) + (ital ? 2 : 0);
const firstFamily = ff => String(ff).split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase();
const guessKind = ff => /mono|courier|consol|menlo|code|typewriter/i.test(ff) ? 'mono' : /times|georgia|garamond|cambria|book|palatino|serif|baskerville|century|minion|caslon|bodoni|didot|constantia/i.test(ff) && !/sans/i.test(ff) ? 'serif' : 'sans';
async function webFontBytes(ctx, key, ix){
  const id = key + ix;
  if (!(id in ctx.fontData)) ctx.fontData[id] = (async () => {
    for (const base of [GFONT, GFONT2]) {
      try { const r = await fetch(base + WEB_FONTS[key][0] + '-' + FACE[ix] + '.ttf'); if (r.ok) return new Uint8Array(await r.arrayBuffer()); } catch (e) {}
    }
    return null;
  })();
  return ctx.fontData[id];
}
async function pdfFont(ctx, fam, bold, ital){
  const ix = faceIx(bold, ital), id = fam + ix;
  if (ctx.fonts[id]) return ctx.fonts[id];
  if (STD_FONTS[fam]) return ctx.fonts[id] = await ctx.doc.embedFont(PL.StandardFonts[STD_FONTS[fam][ix]]);
  if (!ctx.fk) { ctx.doc.registerFontkit(await lib('fontkit')); ctx.fk = true; }
  // (not subset: fontkit's subsetter drops letters from these fonts)
  const f = await ctx.doc.embedFont(await webFontBytes(ctx, fam, ix), {subset: false, features: {liga: false, clig: false, calt: false, dlig: false, rlig: false}});
  const fk = f.embedder?.font;   // fontkit font: real ascent/descent for the baseline
  f._moMetric = fk ? [fk.ascent / fk.unitsPerEm, -fk.descent / fk.unitsPerEm] : STD_METRIC[WEB_FONTS[fam][1]];
  return ctx.fonts[id] = f;
}
// Standard PDF fonts only know Western characters: swap the common look-alikes, drop the rest.
const SUBS = {'\u2010': '-', '\u2011': '-', '\u2212': '-', '\u00a0': ' ', '\u2007': ' ', '\u2009': ' ', '\u200a': ' ', '\u202f': ' ', '\u2002': ' ', '\u2003': ' ', '\u25cf': '\u2022', '\u25e6': 'o', '\u25cb': 'o', '\u25aa': '\u2022', '\u25a0': '\u2022', '\u2192': '->', '\u2190': '<-', '\u2264': '<=', '\u2265': '>=', '\u2713': 'v', '\u2714': 'v', '\u2610': '[ ]', '\u2611': '[x]', '\u2612': '[x]', '\uf0b7': '\u2022', '\uf0a7': '\u2022', '\uf0d8': '>', '\uf0fc': 'v'};
function safeText(font, s){
  const set = font._moSet ||= new Set(font.getCharacterSet());
  let out = '';
  for (const ch of s) {
    if (/[\u200b-\u200d\ufeff\u00ad]/.test(ch)) continue;
    if (set.has(ch.codePointAt(0))) { out += ch; continue; }
    for (const x of SUBS[ch] ?? '?') out += set.has(x.codePointAt(0)) ? x : '?';
  }
  return out;
}
function cssColor(s){
  const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null;
  const [r, g, b, a = 1] = m[1].split(/[ ,\/]+/).filter(Boolean).map(parseFloat);
  return a < .05 ? null : {c: PL.rgb(r / 255, g / 255, b / 255), a};
}
// CSS list markers and Word numbering live in ::before. Turn them into real text, working out the counters.
function romanize(n){ let s = ''; for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v) { s += r; n -= v; } return s; }
function alpha(n){ let s = ''; while (n > 0) { n--; s = String.fromCharCode(97 + n % 26) + s; n = Math.floor(n / 26); } return s; }
function fmtCounter(n, st = 'decimal'){
  st = st.toLowerCase();
  if (st === 'none') return '';
  if (st === 'decimal-leading-zero') return String(n).padStart(2, '0');
  if (/lower-(alpha|latin)/.test(st)) return alpha(n);
  if (/upper-(alpha|latin)/.test(st)) return alpha(n).toUpperCase();
  if (st === 'lower-roman') return romanize(n);
  if (st === 'upper-roman') return romanize(n).toUpperCase();
  if (st === 'disc') return '\u2022'; if (st === 'circle') return '\u25e6'; if (st === 'square') return '\u25aa';
  return String(n);
}
const unCss = s => s.replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, '$1');
function pairs(v){ const out = [], t = String(v || '').trim().split(/\s+/); if (!t[0] || t[0] === 'none') return out; for (let i = 0; i < t.length; i++) { const n = +t[i + 1]; if (Number.isFinite(n)) { out.push([t[i], n]); i++; } else out.push([t[i], null]); } return out; }
function materializeMarkers(d, win, root){
  const ctr = {};
  for (const el of root.querySelectorAll('*')) {
    const cs = win.getComputedStyle(el);
    for (const [k, v] of pairs(cs.counterReset)) ctr[k] = v ?? 0;
    for (const [k, v] of pairs(cs.counterSet)) ctr[k] = v ?? 0;
    for (const [k, v] of pairs(cs.counterIncrement)) ctr[k] = (ctr[k] || 0) + (v ?? 1);
    let text = null, src = null;
    const b = win.getComputedStyle(el, '::before');
    if (b.content && b.content !== 'none' && b.content !== 'normal') {
      for (const [k, v] of pairs(b.counterReset)) ctr[k] = v ?? 0;
      for (const [k, v] of pairs(b.counterSet)) ctr[k] = v ?? 0;
      for (const [k, v] of pairs(b.counterIncrement)) ctr[k] = (ctr[k] || 0) + (v ?? 1);
      text = ''; src = b;
      const re = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|counters?\(\s*([\w-]+)\s*(?:,\s*([\w-]+)\s*)?\)/g; let m;
      while ((m = re.exec(b.content))) text += m[3] ? fmtCounter(ctr[m[3]] || 0, m[4]) : unCss(m[1] ?? m[2]);
    } else if (cs.display === 'list-item' && el.tagName === 'LI') {
      const p = el.parentElement, ol = p?.tagName === 'OL', type = cs.listStyleType;
      if (type !== 'none') {
        const idx = [...p.children].filter(c => c.tagName === 'LI').indexOf(el) + (+p.getAttribute('start') || 1);
        text = ol ? fmtCounter(idx, type === 'disc' ? 'decimal' : type) + '.' : fmtCounter(0, type || 'disc');
        el.classList.add('mo-li');
      }
    }
    if (text == null) continue;
    el.classList.add('mo-nobefore');
    if (!text) continue;
    const sp = d.createElement('span'); sp.className = 'mo-mark'; sp.textContent = text;
    if (src) for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'color']) sp.style[p] = src[p];
    el.prepend(sp);
  }
}

async function htmlToPages(ctx, spec){
  const {W, H, M, S = 1} = spec, px = v => v / S;
  const CW = px(W - M.l - M.r), CH = px(H - M.t - M.b), GAP = px(M.l + M.r), STEP = CW + GAP;
  const fr = document.createElement('iframe');
  fr.setAttribute('sandbox', 'allow-same-origin');   // no scripts ever run inside
  fr.style.cssText = `position:fixed;left:-30000px;top:0;width:${px(W)}px;height:${px(H)}px;border:0;visibility:hidden`;
  fr.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#fff}${spec.css}
*{font-variant-ligatures:none!important;font-feature-settings:"liga" 0,"clig" 0,"calt" 0!important;font-kerning:none!important}
#mo-flow{position:absolute;left:${px(M.l)}px;top:${px(M.t)}px;width:${CW}px;height:${CH}px;column-width:${CW}px;column-gap:${GAP}px;column-fill:auto;overflow:visible;box-sizing:content-box;padding:0;margin:0}
.mo-fixed{position:absolute;left:${px(M.l)}px;width:${CW}px}
#mo-flow img{max-height:${CH}px;break-inside:avoid}h1,h2,h3,h4,h5,h6{break-after:avoid}tr{break-inside:avoid}
hr.mo-pb{break-before:column;border:0;margin:0;height:0;display:block}
.mo-nobefore::before{content:none!important}.mo-li{list-style:none!important}.mo-li>.mo-mark{display:inline-block;min-width:1.5em;margin-left:-1.5em}
</style></head><body><div id="mo-flow" class="${esc(spec.cls || '')}">${spec.html}</div>
${[spec.header, spec.footer, spec.header2, spec.footer2].map((h, i) => h ? `<div id="mo-fix${i}" class="mo-fixed ${esc(spec.cls || '')}">${h}</div>` : '').join('')}</body></html>`;
  document.body.append(fr);
  try {
    await new Promise(r => { fr.onload = r; setTimeout(r, 8000); });
    const d = fr.contentDocument, win = fr.contentWindow, flow = d.getElementById('mo-flow');
    if (!flow) throw new Error('could not lay out this document');
    const roots = [flow, ...[0, 1, 2, 3].map(i => d.getElementById('mo-fix' + i)).filter(Boolean)];

    // 1. fonts: every piece of text must use a font we can also put in the PDF
    const used = new Set();
    for (const root of roots) for (const el of [root, ...root.querySelectorAll('*')]) {
      const cs = win.getComputedStyle(el), fam = firstFamily(cs.fontFamily);
      if (WEB_FONTS[fam]) used.add(fam + faceIx((parseInt(cs.fontWeight) || 400) >= 600, cs.fontStyle !== 'normal'));
      else if (!STD_NAMES[fam]) el.style.setProperty('font-family', STD_CSS[guessKind(cs.fontFamily)], 'important');
    }
    const faces = [];
    for (const id of used) {
      const fam = id.slice(0, -1), ix = +id.slice(-1), bytes = await webFontBytes(ctx, fam, ix);
      if (!bytes) { // couldn't download the look-alike: fall back to a standard font
        for (const root of roots) for (const el of [root, ...root.querySelectorAll('*')]) if (firstFamily(win.getComputedStyle(el).fontFamily) === fam) el.style.setProperty('font-family', STD_CSS[WEB_FONTS[fam][1]], 'important');
        continue;
      }
      let b = ''; for (let i = 0; i < bytes.length; i += 32768) b += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
      faces.push(`@font-face{font-family:"${fam}";src:url(data:font/ttf;base64,${btoa(b)}) format("truetype");font-weight:${ix & 1 ? 700 : 400};font-style:${ix & 2 ? 'italic' : 'normal'}}`);
    }
    if (faces.length) { const st = d.createElement('style'); st.textContent = faces.join('\n'); d.head.append(st); }

    // 2. bullets and numbering become real text; header and footer sit at their distances
    for (const root of roots) materializeMarkers(d, win, root);
    await Promise.all([...d.images].map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; setTimeout(r, 5000); })));
    try { await d.fonts.ready; await Promise.all([...d.fonts].map(f => f.load().catch(() => {}))); } catch (e) {}
    for (const i of [0, 2]) { const h = d.getElementById('mo-fix' + i); if (h) h.style.top = px(spec.headTop ?? 36) + 'px'; }
    for (const i of [1, 3]) { const f = d.getElementById('mo-fix' + i); if (f) f.style.top = (px(H - (spec.footBottom ?? 36)) - f.offsetHeight) + 'px'; }

    const ops = [];
    const pageOfFlow = r => Math.max(0, Math.floor((r.left - px(M.l) + GAP / 2) / STEP));
    // where each fixed block goes: 'all' pages, or first page only / every page but the first
    const fixedPages = {'mo-fix0': spec.header2 != null ? 'first' : 'all', 'mo-fix1': spec.footer2 != null ? 'first' : 'all', 'mo-fix2': 'rest', 'mo-fix3': 'rest'};
    let n = 0;
    for (const root of roots) {
      const fixed = root === flow ? null : fixedPages[root.id];
      const pageOf = r => fixed || pageOfFlow(r);
      const local = (r, pi) => ({x: r.left - (fixed ? 0 : pi * STEP), top: r.top, w: r.width, h: r.height});

      // boxes: backgrounds and borders (tables, shaded or bordered paragraphs, rules)
      for (const el of root.querySelectorAll('*')) {
        if (el.classList.contains('mo-pb')) continue;
        const cs = win.getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const bg = cssColor(cs.backgroundColor), collapsed = /^T[DH]$/.test(el.tagName) && cs.borderCollapse === 'collapse';
        const sides = ['Top', 'Right', 'Bottom', 'Left'].map(s => ({w: /none|hidden/.test(cs['border' + s + 'Style']) ? 0 : parseFloat(cs['border' + s + 'Width']) || 0, col: cssColor(cs['border' + s + 'Color']), dash: /dash|dot/.test(cs['border' + s + 'Style'])}));
        if (!bg && !sides.some(s => s.w && s.col)) continue;
        for (const r of el.getClientRects()) {
          if (r.width < .5 || r.height < .5) continue;
          const pi = pageOf(r), L = local(r, pi);
          if (bg) ops.push({pi, kind: 'rect', ...L, col: bg});
          ['top', 'right', 'bottom', 'left'].forEach((side, i) => { const s = sides[i]; if (s.w && s.col) ops.push({pi, kind: 'line', ...L, side, w0: s.w, col: s.col, dash: s.dash, inset: collapsed ? 0 : s.w / 2}); });
        }
      }
      // pictures
      for (const im of root.querySelectorAll('img')) {
        if (!im.naturalWidth) continue;
        for (const r of im.getClientRects()) { if (r.width < 1) continue; const pi = pageOf(r); ops.push({pi, kind: 'img', ...local(r, pi), im}); }
      }
      // text: each word is measured where the browser put it; words on one line in one style join into a run
      const walker = d.createTreeWalker(root, NodeFilter.SHOW_TEXT), range = d.createRange();
      let node, run = null;
      const flush = () => { if (run) ops.push(run); run = null; };
      while ((node = walker.nextNode())) {
        const el = node.parentElement, cs = win.getComputedStyle(el), text = node.data;
        if (!text.trim() || cs.visibility === 'hidden' || cs.display === 'none') { continue; }
        const famName = firstFamily(cs.fontFamily), fam = WEB_FONTS[famName] ? famName : (STD_NAMES[famName] || guessKind(cs.fontFamily));
        const size = parseFloat(cs.fontSize) * S, bold = (parseInt(cs.fontWeight) || 400) >= 600, ital = cs.fontStyle !== 'normal';
        let deco = ''; for (let a = el; a && a !== root; a = a.parentElement) { const c = win.getComputedStyle(a); deco += ' ' + (c.textDecorationLine || ''); if (!/inline/.test(c.display)) break; }
        const style = {fam, size, bold, ital, col: cssColor(cs.color) || {c: PL.rgb(0, 0, 0), a: 1}, under: /underline/.test(deco), strike: /line-through/.test(deco)};
        const font = await pdfFont(ctx, fam, bold, ital), spaceW = font.widthOfTextAtSize(' ', size) / S;
        const same = run && run.style.fam === fam && run.style.size === size && run.style.bold === bold && run.style.ital === ital && run.style.under === style.under && run.style.strike === style.strike && JSON.stringify(run.style.col) === JSON.stringify(style.col);
        if (!same) flush();
        const re = /\S+/g; let m;
        while ((m = re.exec(text))) {
          range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
          let rs = [...range.getClientRects()].filter(r => r.width > 0);
          if (!rs.length) continue;
          let pieces = [[m[0], rs[0]]];
          if (rs.length > 1) { // a long word the browser broke across lines: measure it letter by letter
            pieces = []; let cur = null;
            for (let j = 0; j < m[0].length; j++) {
              range.setStart(node, m.index + j); range.setEnd(node, m.index + j + 1);
              const r = range.getClientRects()[0]; if (!r) continue;
              if (cur && Math.abs(cur[1].top - r.top) < 1) { cur[0] += m[0][j]; cur[1] = {left: cur[1].left, top: cur[1].top, width: r.right - cur[1].left, height: Math.max(cur[1].height, r.height), right: r.right}; }
              else { cur = [m[0][j], {left: r.left, top: r.top, width: r.width, height: r.height, right: r.right}]; pieces.push(cur); }
            }
          }
          for (const [str, r] of pieces) {
            const pi = pageOf(r), L = local(r, pi), right = L.x + r.width;
            if (run && run.pi === pi && Math.abs(run.top - L.top) < 1.5 && Math.abs(run.h - L.h) < 1.5) {
              const gap = L.x - run.right, k = Math.round(gap / spaceW);
              if (gap > -.5 && k <= 3 && Math.abs(gap - k * spaceW) < Math.max(.6, spaceW * .15)) { run.str += ' '.repeat(Math.max(0, k)) + str; run.right = right; continue; }
            }
            flush(); run = {pi, kind: 'text', ...L, str, style, right};
          }
        }
        if (++n % 300 === 0) await sleep(0);
      }
      flush();
    }

    // draw (pi: a page number, or 'all' / 'first' / 'rest' for headers and footers)
    const flowPages = ops.filter(o => typeof o.pi === 'number').map(o => o.pi);
    const nPages = Math.max(1, ...flowPages.map(p => p + 1));
    const out = []; for (let i = 0; i < nPages; i++) out.push(ctx.doc.addPage([W, H]));
    const imgCache = new Map(), order = {rect: 0, img: 1, line: 2, text: 3};
    ops.sort((a, b) => order[a.kind] - order[b.kind]);
    const X = v => v * S, Y = v => H - v * S;
    for (const o of ops) {
      const targets = o.pi === 'all' ? out : o.pi === 'first' ? out.slice(0, 1) : o.pi === 'rest' ? out.slice(1) : [out[o.pi]];
      for (const pg of targets) {
        if (o.kind === 'rect') pg.drawRectangle({x: X(o.x), y: Y(o.top + o.h), width: X(o.w), height: X(o.h), color: o.col.c, opacity: o.col.a});
        else if (o.kind === 'line') {
          const t = o.w0, s = o.side, q = o.inset ?? t / 2;
          const [a, b] = s === 'top' ? [[o.x, o.top + q], [o.x + o.w, o.top + q]] : s === 'bottom' ? [[o.x, o.top + o.h - q], [o.x + o.w, o.top + o.h - q]]
            : s === 'left' ? [[o.x + q, o.top], [o.x + q, o.top + o.h]] : [[o.x + o.w - q, o.top], [o.x + o.w - q, o.top + o.h]];
          pg.drawLine({start: {x: X(a[0]), y: Y(a[1])}, end: {x: X(b[0]), y: Y(b[1])}, thickness: X(t), color: o.col.c, opacity: o.col.a, dashArray: o.dash ? [X(t) * 3, X(t) * 2] : undefined});
        } else if (o.kind === 'img') {
          let e = imgCache.get(o.im);
          if (e === undefined) {
            e = null;
            try {
              const sc = Math.min(1, 2400 / Math.max(o.im.naturalWidth, o.im.naturalHeight)), c = document.createElement('canvas');
              c.width = Math.max(1, Math.round(o.im.naturalWidth * sc)); c.height = Math.max(1, Math.round(o.im.naturalHeight * sc));
              const g = c.getContext('2d'), jpg = /^data:image\/jpe?g/i.test(o.im.src);
              if (jpg) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
              g.drawImage(o.im, 0, 0, c.width, c.height);
              e = jpg ? await ctx.doc.embedJpg(b64bytes(c.toDataURL('image/jpeg', .9))) : await ctx.doc.embedPng(b64bytes(c.toDataURL('image/png')));
            } catch (err) { console.warn('image skipped', err); }
            imgCache.set(o.im, e);
          }
          if (e) pg.drawImage(e, {x: X(o.x), y: Y(o.top + o.h), width: X(o.w), height: X(o.h)});
        } else {
          const st = o.style, f = await pdfFont(ctx, st.fam, st.bold, st.ital), str = safeText(f, o.str);
          if (!str.trim()) continue;
          const [asc, desc] = f._moMetric || STD_METRIC[st.fam];
          const base = Y(o.top + o.h * asc / (asc + desc));   // the baseline sits at the same share of the line's glyph box
          pg.drawText(str, {x: X(o.x), y: base, size: st.size, font: f, color: st.col.c, opacity: st.col.a});
          const tw = f.widthOfTextAtSize(str, st.size), th = Math.max(.5, st.size / 16);
          if (st.under) pg.drawLine({start: {x: X(o.x), y: base - st.size * .12}, end: {x: X(o.x) + tw, y: base - st.size * .12}, thickness: th, color: st.col.c});
          if (st.strike) pg.drawLine({start: {x: X(o.x), y: base + st.size * .3}, end: {x: X(o.x) + tw, y: base + st.size * .3}, thickness: th, color: st.col.c});
        }
      }
    }
  } finally { fr.remove(); }
}

// ---------- entry points used by Open, Merge and drag-and-drop ----------
// Splits a file list into PDFs and convertible files; reports the rest.
function sortFiles(files){
  const ok = [], bad = [];
  for (const f of files) (canOpen(f) ? ok : bad).push(f);
  if (bad.length) toast(cantConvert(bad[0]), true);
  return ok;
}
async function convertToBytes(files){
  try { const b = await convertFiles(files); busyEnd(); return new Uint8Array(b); }
  catch (e) {
    busyEnd(); console.error(e);
    const net = /Could not load|unavailable/i.test(e.message || '');
    toast(net ? 'Moose couldn\u2019t fetch the converter. Check your internet connection, or open MoosePDF directly in your browser.' : 'Could not convert ' + files[0].name + ': ' + (e.message || e), true);
    return null;
  }
}
