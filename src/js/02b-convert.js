// ================= convert other files (Word, Excel, images, text, web pages) to PDF =================
// Everything happens in this browser. Documents are laid out by the browser in a hidden, script-free
// frame, then drawn into a new PDF as real text (so Edit text, Find and OCR-free search all work).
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
  const doc = await PL.PDFDocument.create(), ctx = {doc, fonts: {}, imgs: 0};
  doc.setTitle(files[0].name.replace(/\.[^.]+$/, '')); doc.setCreator('MoosePDF'); doc.setProducer('MoosePDF');
  for (let i = 0; i < files.length; i++) {
    const f = files[i], k = convKind(f), tag = files.length > 1 ? ` (${i + 1} of ${files.length})` : '';
    busy(`Converting ${f.name} to PDF${tag}\u2026`, i / files.length);
    if (k === 'image') await imageToPages(ctx, f);
    else {
      const {html, css, landscape} = await toHtml(f, k);
      await htmlToPages(ctx, html, css, landscape, (a, b) => busy(`Converting ${f.name} to PDF${tag}\u2026 page ${a}`, (i + b) / files.length));
    }
  }
  if (!doc.getPageCount()) throw new Error('nothing to convert');
  return doc.save();
}

// ---------- each format becomes HTML ----------
async function toHtml(f, k){
  if (k === 'word') {
    const m = await lib('mammoth'), buf = await f.arrayBuffer();
    const r = await m.convertToHtml({arrayBuffer: buf}, {
      styleMap: ['br[type=\'page\'] => hr.mo-pb', 'p[style-name=\'Title\'] => h1.title:fresh', 'p[style-name=\'Subtitle\'] => p.subtitle:fresh', 'u => u', 'strike => s', 'r[style-name=\'Strong\'] => strong', 'p[style-name=\'Quote\'] => blockquote:fresh', 'p[style-name=\'Intense Quote\'] => blockquote:fresh']
    });
    return {html: await sizeWordImages(buf, r.value || '<p></p>'), css: DOC_CSS};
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
    return {html: html || '<p>This spreadsheet is empty.</p>', css: SHEET_CSS, landscape: widest > 6};
  }
  const text = await f.text();
  if (k === 'html') {
    const d = new DOMParser().parseFromString(text, 'text/html');
    d.querySelectorAll('script,noscript,iframe,object,embed,link[rel=import],meta[http-equiv],base,form button').forEach(e => e.remove());
    d.querySelectorAll('*').forEach(e => { for (const a of [...e.attributes]) if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) e.removeAttribute(a.name); });
    const styles = [...d.querySelectorAll('style')].map(s => s.textContent).join('\n');
    return {html: d.body.innerHTML, css: DOC_CSS + '\n' + styles};
  }
  return {html: `<pre>${esc(text.replace(/\r\n?/g, '\n').replace(/\t/g, '    '))}</pre>`, css: DOC_CSS + 'pre{font-size:10px;line-height:1.35}'};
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
img{max-width:100%;height:auto}hr{border:0;border-top:1px solid #999;margin:8px 0}hr.mo-pb{break-before:column;border:0;margin:0;height:0}a{color:#1a4fb4}pre,code{font-family:"Courier New","Liberation Mono",Courier,monospace;white-space:pre-wrap;word-break:break-word}
*{text-align:left!important}td p,th p,li p{margin:0}`;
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
// 1 CSS px is drawn as 1 PDF point. The frame flows content into page-sized columns,
// so the browser handles line wrapping and page breaks, and never splits a line across pages.
const FONT_SET = {sans: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'], serif: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'], mono: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique']};
const FONT_METRIC = {sans: [.905, .212], serif: [.891, .216], mono: [.833, .300]};   // ascent, descent of Arial / Times New Roman / Courier New
const fontFamilyKind = ff => /mono|courier|consol|menlo|code/i.test(ff) ? 'mono' : /^\s*"?(times|georgia|garamond|cambria|book|palatino|serif|liberation serif|baskerville|century)/i.test(ff) ? 'serif' : 'sans';
async function pdfFont(ctx, kind, bold, ital){
  const name = FONT_SET[kind][(bold ? 1 : 0) + (ital ? 2 : 0)];
  return ctx.fonts[name] ||= await ctx.doc.embedFont(PL.StandardFonts[name]);
}
// Standard PDF fonts only know Western characters: swap the common look-alikes, drop the rest.
const SUBS = {'\u2010': '-', '\u2011': '-', '\u2212': '-', '\u00a0': ' ', '\u2007': ' ', '\u2009': ' ', '\u200a': ' ', '\u202f': ' ', '\u2002': ' ', '\u2003': ' ', '\u25cf': '\u2022', '\u25e6': 'o', '\u25aa': '\u2022', '\u2192': '->', '\u2190': '<-', '\u2264': '<=', '\u2265': '>=', '\u2713': 'v', '\u2714': 'v', '\u2610': '[ ]', '\u2611': '[x]', '\u2612': '[x]'};
function safeText(font, s){
  const set = font._moSet ||= new Set(font.getCharacterSet());
  let out = '';
  for (const ch of s) { const c = SUBS[ch] ?? ch; for (const x of c) if (set.has(x.codePointAt(0))) out += x; else if (!/[\u200b-\u200d\ufeff\u00ad]/.test(x)) out += '?'; }
  return out;
}
function cssColor(s){
  const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null;
  const [r, g, b, a = 1] = m[1].split(/[ ,\/]+/).filter(Boolean).map(parseFloat);
  return a < .05 ? null : {c: PL.rgb(r / 255, g / 255, b / 255), a};
}

async function htmlToPages(ctx, html, css, landscape, progress){
  const [W, H] = landscape ? [792, 612] : [612, 792], M = landscape ? 36 : 72, CW = W - 2 * M, CH = H - 2 * M, GAP = 2 * M;
  const fr = document.createElement('iframe');
  fr.setAttribute('sandbox', 'allow-same-origin');   // no scripts ever run inside
  fr.style.cssText = `position:fixed;left:-20000px;top:0;width:${W}px;height:${H}px;border:0;visibility:hidden`;
  fr.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#fff}${css}
#mo-flow{width:${CW}px;height:${CH}px;column-width:${CW}px;column-gap:${GAP}px;column-fill:auto;margin:${M}px;overflow:visible}
#mo-flow img{max-height:${CH}px;break-inside:avoid}h1,h2,h3,h4,h5,h6{break-after:avoid}tr{break-inside:avoid}
li{list-style:none}li>.mo-mark{display:inline-block;min-width:18px;margin-left:-18px}
</style></head><body><div id="mo-flow">${html}</div></body></html>`;
  document.body.append(fr);
  try {
    await new Promise(r => { fr.onload = r; setTimeout(r, 8000); });
    const d = fr.contentDocument, win = fr.contentWindow, flow = d.getElementById('mo-flow');
    if (!flow) throw new Error('could not lay out this document');
    // list markers become real text, so they can be drawn and edited
    flow.querySelectorAll('li').forEach(li => {
      const p = li.parentElement, ol = p?.tagName === 'OL', depth = p?.parentElement?.closest('li') ? 1 : 0;
      const idx = [...p.children].filter(c => c.tagName === 'LI').indexOf(li) + (+p.getAttribute('start') || 1);
      const mk = d.createElement('span'); mk.className = 'mo-mark';
      mk.textContent = ol ? idx + '.' : (depth ? '\u25e6' : '\u2022');
      li.prepend(mk);
    });
    await Promise.all([...d.images].map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; setTimeout(r, 5000); })));
    await d.fonts?.ready;
    const fb = flow.getBoundingClientRect(), x0 = fb.left, y0 = fb.top, STEP = CW + GAP;
    const pageOf = r => Math.max(0, Math.floor((r.left - x0 + GAP / 2) / STEP));
    const local = (r, pi) => ({x: r.left - x0 - pi * STEP + M, top: r.top - y0 + M, w: r.width, h: r.height});
    const ops = [];  // {pi, kind, ...}

    // boxes: backgrounds and borders (tables, shaded paragraphs, rules)
    for (const el of flow.querySelectorAll('*')) {
      const cs = win.getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const bg = cssColor(cs.backgroundColor);
      const sides = ['Top', 'Right', 'Bottom', 'Left'].map(s => ({w: cs['border' + s + 'Style'] === 'none' ? 0 : parseFloat(cs['border' + s + 'Width']) || 0, col: cssColor(cs['border' + s + 'Color'])}));
      if (el.classList.contains('mo-pb')) continue;
      const collapsed = /^T[DH]$/.test(el.tagName) && cs.borderCollapse === 'collapse';
      if (el.tagName === 'HR') { for (const r of el.getClientRects()) { const pi = pageOf(r); ops.push({pi, kind: 'line', ...local(r, pi), side: 'mid', w0: Math.max(.75, r.height / 2), col: cssColor(cs.borderTopColor) || {c: PL.rgb(.6, .6, .6), a: 1}}); } continue; }
      if (!bg && !sides.some(s => s.w && s.col)) continue;
      for (const r of el.getClientRects()) {
        if (r.width < .5 || r.height < .5) continue;
        const pi = pageOf(r), L = local(r, pi);
        if (bg) ops.push({pi, kind: 'rect', ...L, col: bg});
        ['top', 'right', 'bottom', 'left'].forEach((side, i) => { const s = sides[i]; if (s.w && s.col) ops.push({pi, kind: 'line', ...L, side, w0: s.w, col: s.col, inset: collapsed ? 0 : s.w / 2}); });
      }
    }
    // images
    for (const im of flow.querySelectorAll('img')) {
      if (!im.naturalWidth) continue;
      for (const r of im.getClientRects()) { if (r.width < 1) continue; const pi = pageOf(r); ops.push({pi, kind: 'img', ...local(r, pi), im}); }
    }
    // text: group words that share a line and a style into runs
    const walker = d.createTreeWalker(flow, NodeFilter.SHOW_TEXT), range = d.createRange();
    let node, n = 0;
    while ((node = walker.nextNode())) {
      const el = node.parentElement, cs = win.getComputedStyle(el), text = node.data;
      if (!text.trim() || cs.visibility === 'hidden' || cs.display === 'none') continue;
      const kind = fontFamilyKind(cs.fontFamily), size = parseFloat(cs.fontSize), bold = (parseInt(cs.fontWeight) || 400) >= 600, ital = cs.fontStyle !== 'normal';
      const col = cssColor(cs.color) || {c: PL.rgb(0, 0, 0), a: 1}, deco = cs.textDecorationLine || '';
      const style = {kind, size, bold, ital, col, under: /underline/.test(deco) || !!el.closest('a'), strike: /line-through/.test(deco)};
      const pre = /pre/.test(cs.whiteSpace);
      let run = null;
      const flush = () => { if (run) ops.push(run); run = null; };
      const re = pre ? /[^\n]+/g : /\S+/g; let m;
      while ((m = re.exec(text))) {
        // in preformatted text keep inner spaces: split on line wraps by measuring each char span lazily (per word)
        const parts = pre ? m[0].split(/(?<= )/) : [m[0]];
        let off = m.index;
        for (const part of parts) {
          range.setStart(node, off); range.setEnd(node, off + part.length); off += part.length;
          const rs = [...range.getClientRects()].filter(r => r.width > 0);
          if (!rs.length) continue;
          const r = rs[0], last = rs[rs.length - 1], pi = pageOf(r), L = local(r, pi);
          if (rs.length > 1 && !pre) { flush(); for (const rr of rs) { const pj = pageOf(rr); ops.push({pi: pj, kind: 'text', ...local(rr, pj), str: part, style, right: local(rr, pj).x + rr.width}); } continue; }
          if (run && run.pi === pi && Math.abs(run.top - L.top) < size * .3 && L.x >= run.right - .5) {
            const gap = L.x - run.right; run.str += (pre ? '' : gap > size * .12 ? ' ' : '') + part; run.right = local(last, pi).x + last.width; run.h = Math.max(run.h, L.h);
          } else { flush(); run = {pi, kind: 'text', ...L, str: part, style, right: L.x + r.width}; }
        }
      }
      flush();
      if (++n % 400 === 0) await sleep(0);
    }

    // draw
    const nPages = Math.max(1, ...ops.map(o => o.pi + 1));
    const out = []; for (let i = 0; i < nPages; i++) out.push(ctx.doc.addPage([W, H]));
    const imgCache = new Map();
    const order = {rect: 0, img: 1, line: 2, text: 3};
    ops.sort((a, b) => order[a.kind] - order[b.kind]);
    for (const o of ops) {
      const pg = out[o.pi], Y = v => H - v;
      if (o.kind === 'rect') pg.drawRectangle({x: o.x, y: Y(o.top + o.h), width: o.w, height: o.h, color: o.col.c, opacity: o.col.a});
      else if (o.kind === 'line') {
        const t = o.w0, s = o.side, q = o.inset ?? t / 2;
        const [a, b] = s === 'top' ? [[o.x, o.top + q], [o.x + o.w, o.top + q]] : s === 'bottom' ? [[o.x, o.top + o.h - q], [o.x + o.w, o.top + o.h - q]]
          : s === 'left' ? [[o.x + q, o.top], [o.x + q, o.top + o.h]] : s === 'right' ? [[o.x + o.w - q, o.top], [o.x + o.w - q, o.top + o.h]] : [[o.x, o.top + o.h / 2], [o.x + o.w, o.top + o.h / 2]];
        pg.drawLine({start: {x: a[0], y: Y(a[1])}, end: {x: b[0], y: Y(b[1])}, thickness: t, color: o.col.c, opacity: o.col.a});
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
        if (e) pg.drawImage(e, {x: o.x, y: Y(o.top + o.h), width: o.w, height: o.h});
      } else {
        const st = o.style, f = await pdfFont(ctx, st.kind, st.bold, st.ital), str = safeText(f, o.str);
        if (!str.trim()) continue;
        const [asc, desc] = FONT_METRIC[st.kind], base = o.top + o.h - desc * st.size - Math.max(0, o.h - (asc + desc) * st.size) / 2;
        pg.drawText(str, {x: o.x, y: Y(base), size: st.size, font: f, color: st.col.c, opacity: st.col.a});
        const tw = f.widthOfTextAtSize(str, st.size);
        if (st.under) pg.drawLine({start: {x: o.x, y: Y(base + st.size * .12)}, end: {x: o.x + tw, y: Y(base + st.size * .12)}, thickness: Math.max(.5, st.size / 16), color: st.col.c});
        if (st.strike) pg.drawLine({start: {x: o.x, y: Y(base - st.size * .3)}, end: {x: o.x + tw, y: Y(base - st.size * .3)}, thickness: Math.max(.5, st.size / 16), color: st.col.c});
      }
    }
    progress?.(nPages, 1);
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
