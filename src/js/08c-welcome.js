// ---------- welcome document: a quick-start guide you can practise on ----------
const WELCOME_NAME = 'Welcome to MoosePDF.pdf';

// the badge, taken from the app's own logo and turned into PNG bytes for pdf-lib
async function badgePng(){
  try {
    const m = /url\(["']?(data:[^"')]+)/.exec(getComputedStyle(document.querySelector('.logo')).backgroundImage);
    if (!m) return null;
    const bmp = await createImageBitmap(await (await fetch(m[1])).blob());
    const c = document.createElement('canvas'); c.width = c.height = 256;
    c.getContext('2d').drawImage(bmp, 0, 0, 256, 256);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch (e) { return null; }
}

async function sampleDoc(){
  const d = await PL.PDFDocument.create(), form = d.getForm();
  const H = await d.embedFont(PL.StandardFonts.Helvetica), HB = await d.embedFont(PL.StandardFonts.HelveticaBold), T = await d.embedFont(PL.StandardFonts.TimesRoman);
  const rgb = h => PL.rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
  const brown = rgb('#24170f'), pine = rgb('#1d3d2c'), pineL = rgb('#2f6b4c'), car = rgb('#e0a062'), carD = rgb('#9a5b22'),
    cream = rgb('#f5efe2'), ink = rgb('#2a1d14'), dim = rgb('#7a6352'), white = PL.rgb(1, 1, 1);
  const png = await badgePng(), badge = png ? await d.embedPng(png) : null;
  d.setTitle('Welcome to MoosePDF: Quick-Start Guide'); d.setAuthor('MoosePDF'); d.setSubject('How to get the most out of MoosePDF');

  const W = 612, X = 54, CW = 504, TOTAL = 6;
  let pg, y, n = 0;
  const wrap = (text, font, size, width) => {
    const out = []; let line = '';
    for (const w of text.split(' ')) {
      const t = line ? line + ' ' + w : w;
      if (font.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = w; } else line = t;
    }
    if (line) out.push(line); return out;
  };
  const page = (title, sub) => {
    pg = d.addPage([W, 792]); n++;
    const big = n === 1, bandH = big ? 150 : 92;
    pg.drawRectangle({x: 0, y: 792 - bandH, width: W, height: bandH, color: brown});
    pg.drawRectangle({x: 0, y: 792 - bandH - 5, width: W, height: 5, color: pine});
    if (badge) { const s = big ? 112 : 62; pg.drawImage(badge, {x: W - X - s, y: 792 - bandH / 2 - s / 2, width: s, height: s}); }
    pg.drawText(title, {x: X, y: 792 - (big ? 72 : 50), size: big ? 34 : 24, font: HB, color: white});
    pg.drawText(sub, {x: X, y: 792 - (big ? 102 : 72), size: big ? 14 : 12, font: H, color: car});
    pg.drawText('MoosePDF Quick-Start Guide', {x: X, y: 30, size: 9, font: H, color: dim});
    const pn = `Page ${n} of ${TOTAL}`; pg.drawText(pn, {x: W - X - H.widthOfTextAtSize(pn, 9), y: 30, size: 9, font: H, color: dim});
    pg.drawLine({start: {x: X, y: 44}, end: {x: W - X, y: 44}, thickness: .5, color: rgb('#d9cbbb')});
    y = 792 - bandH - 40;
  };
  const para = (text, {font = T, size = 12.5, color = ink, x = X, width = CW, gap = 8} = {}) => {
    for (const l of wrap(text, font, size, width)) { pg.drawText(l, {x, y, size, font, color}); y -= size * 1.45; }
    y -= gap;
  };
  const heading = text => { y -= 4; pg.drawText(text, {x: X, y, size: 16, font: HB, color: pine}); y -= 8; pg.drawRectangle({x: X, y, width: 36, height: 2.5, color: car}); y -= 20; };
  // a feature: bold name, optional shortcut chip, then the description
  const item = (name, key, desc) => {
    pg.drawText(name, {x: X, y, size: 12.5, font: HB, color: pine});
    let w = HB.widthOfTextAtSize(name, 12.5);
    if (key) { const kw = H.widthOfTextAtSize(key, 9.5) + 10; pg.drawRectangle({x: X + w + 8, y: y - 3.5, width: kw, height: 15, color: cream, borderColor: car, borderWidth: .75}); pg.drawText(key, {x: X + w + 13, y, size: 9.5, font: H, color: carD}); w += kw + 8; }
    const lines = wrap(desc, H, 11.5, CW - 18);
    y -= 15.5; for (const l of lines) { pg.drawText(l, {x: X + 18, y, size: 11.5, font: H, color: ink}); y -= 15.5; }
    y -= 6;
  };
  const box = (label, text, {fill = cream, edge = pineL} = {}) => {
    const lines = wrap(text, H, 12, CW - 36), h = 30 + lines.length * 17;
    pg.drawRectangle({x: X, y: y - h + 14, width: CW, height: h, color: fill, borderColor: edge, borderWidth: 1.5});
    pg.drawRectangle({x: X, y: y - h + 14, width: 6, height: h, color: edge});
    pg.drawText(label, {x: X + 20, y: y - 6, size: 12, font: HB, color: pine});
    let yy = y - 24; for (const l of lines) { pg.drawText(l, {x: X + 20, y: yy, size: 12, font: H, color: ink}); yy -= 17; }
    y -= h + 14;
  };

  // ---- 1. welcome ----
  page('Welcome to MoosePDF', 'Your quick-start guide to editing PDFs the friendly way');
  para('If you\u2019re like me, you\u2019ve lost far too many minutes to a PDF that needed one tiny fix. A typo on a flyer. A form to sign. A password you already know but have to type every single time. MoosePDF handles those jobs fast, and it never sends your files anywhere. Everything happens right here in your browser.', {size: 13.5});
  heading('Three things to know before you start');
  item('1.  This guide is a real PDF.', '', 'Go ahead and edit it, mark it up, even break it. Practise here, and your own files stay safe.');
  item('2.  Your work is saved as you go.', '', 'If your browser closes, MoosePDF offers to pick up right where you left off.');
  item('3.  Nothing leaves your computer.', '', 'No accounts, no uploads, no subscriptions. Your files stay yours.');
  heading('What\u2019s inside');
  for (const [t, p] of [['Edit and mark up', 2], ['Pages and files', 3], ['Forms, signatures and smart tools', 4], ['Practice form', 5], ['Tips, tricks and shortcuts', 6]]) {
    pg.drawText(t, {x: X + 18, y, size: 12.5, font: H, color: ink});
    const pt = 'Page ' + p, pw = H.widthOfTextAtSize(pt, 12.5), tw = H.widthOfTextAtSize(t, 12.5);
    pg.drawLine({start: {x: X + 24 + tw, y: y + 3}, end: {x: W - X - pw - 8, y: y + 3}, thickness: .75, color: rgb('#d9cbbb'), dashArray: [1.5, 3]});
    pg.drawText(pt, {x: W - X - pw, y, size: 12.5, font: H, color: dim}); y -= 21;
  }
  y -= 14;
  box('Try it now', 'Choose Edit text in the toolbar, then click this line and change it. Press Ctrl+Z if you change your mind.');

  // ---- 2. edit and mark up ----
  page('Edit and mark up', 'The tools you\u2019ll reach for most');
  para('Every tool lives in the toolbar at the top, and most have a one-letter shortcut. Pick a tool, then click or drag on the page.');
  item('Select', 'V', 'Click anything you\u2019ve added to move it, resize it, or change its colour and size.');
  item('Edit text', 'E', 'Click any highlighted line and retype it. MoosePDF matches the original font, size and colour whenever it can.');
  item('Add text', 'T', 'Click anywhere to type something new. Choose the font, size and colour in the toolbar.');
  item('Highlight', 'H', 'Drag across words to highlight them, just like a marker.');
  item('Whiteout', 'W', 'Cover something with a white box. Great for small fixes, but the words underneath are still in the file.');
  item('Redact', 'R', 'Need something gone for good? Redact removes it from the file when you save, not just from view.');
  item('Draw', 'D', 'Sketch freehand. Hold Shift for straight lines.');
  item('Shapes and Stamps', '', 'Boxes, circles, arrows, checkmarks and crosses, plus stamps like APPROVED, DRAFT, PAID or today\u2019s date.');
  item('Image and Note', 'N', 'Add a logo or photo, or leave a sticky-note comment that saves as a real PDF comment.');
  box('Try it', 'Press H and highlight this sentence. Then press R and redact this made-up code: 4417-MOOSE.');

  // ---- 3. pages and files ----
  page('Pages and files', 'Open, rearrange and share');
  para('PDFs rarely arrive exactly the way you need them. Here\u2019s how to reshape them, all from the File and Tools menus.');
  heading('Open and combine');
  item('Open', 'Ctrl+O', 'Open a PDF, or a Word file, spreadsheet, image, text file or web page. MoosePDF turns it into a PDF for you.');
  item('Merge', '', 'File > Add pages from another file. Or simply drag a file onto the window.');
  item('Locked PDFs', '', 'Type the password once, then save a copy that opens without it.');
  heading('Arrange pages');
  item('Reorder', '', 'Drag the page thumbnails on the left into any order.');
  item('Rotate, move, add, crop or delete', '', 'Use the page buttons at the end of the toolbar.');
  item('Extract or split', '', 'File menu. Pull out just the pages you need, or split one file into several.');
  heading('Finish and share');
  item('Headers, footers, page numbers, watermarks', '', 'Tools menu. Add them to every page in one step.');
  item('Compress, protect and export', '', 'File menu. Shrink big files, add a password, or export pages as images, text or a Word document.');

  // ---- 4. forms, signatures and smart tools ----
  page('Forms, signatures and smart tools', 'The time-savers');
  item('Fill in forms', '', 'Click into any field and type. Try it on the practice form on the next page.');
  item('Flatten answers', '', 'Tools > Form fields. Lock the answers into the page so no one can change them later.');
  item('Your signature', 'S', 'Tools > Set up my signature. Draw it, type it or upload a picture once, then press S to place it anywhere.');
  item('Find and replace', 'Ctrl+F', 'Search the whole document. Fix a misspelled name everywhere in one click.');
  item('Read scanned pages (OCR)', '', 'Tools > Recognize text in scans. Turns scanned pages into text you can search, copy and edit, in six languages.');
  item('Undo and redo', 'Ctrl+Z / Ctrl+Y', 'Experiment freely. You can always step back.');
  y -= 6;
  box('Whiteout or redact?', 'Whiteout covers. Redact removes. If it\u2019s private, like student information or phone numbers, use Redact. Redacted pages save as images with an invisible text layer, so they\u2019re still searchable.');

  // ---- 5. practice form ----
  page('Practice form', 'Real form fields, ready for you to try');
  para('This page has real form fields. Click in, type, pick and check. When you\u2019re done, try Tools > Form fields to flatten your answers into the page.');
  y -= 6;
  const fld = {borderColor: car, borderWidth: 1, backgroundColor: white};
  const lab = (t, yy) => pg.drawText(t, {x: X, y: yy, size: 12, font: HB, color: ink});
  lab('Your name', y); form.createTextField('name').addToPage(pg, {x: X + 150, y: y - 7, width: 300, height: 22, ...fld}); y -= 42;
  lab('Your role', y); const role = form.createDropdown('role'); role.addOptions(['Teacher', 'Administrator', 'Support staff', 'Other']); role.addToPage(pg, {x: X + 150, y: y - 7, width: 200, height: 22, ...fld}); y -= 42;
  lab('Favourite feature so far', y); const fav = form.createDropdown('favourite'); fav.addOptions(['Edit text', 'Forms', 'Signatures', 'Merge and split', 'Find and replace', 'OCR']); fav.addToPage(pg, {x: X + 200, y: y - 7, width: 200, height: 22, ...fld}); y -= 42;
  form.createCheckBox('ready').addToPage(pg, {x: X, y: y - 3, width: 16, height: 16, ...fld});
  pg.drawText('I\u2019m ready to try MoosePDF on my own files', {x: X + 26, y, size: 12, font: H, color: ink}); y -= 42;
  lab('What would make MoosePDF even better?', y); const q = form.createTextField('ideas'); q.enableMultiline(); q.addToPage(pg, {x: X, y: y - 118, width: CW, height: 104, ...fld}); y -= 160;
  lab('Signature', y); pg.drawLine({start: {x: X + 90, y: y - 4}, end: {x: X + 360, y: y - 4}, thickness: 1, color: ink});
  pg.drawText('Press S to place your signature here.', {x: X + 90, y: y - 20, size: 10, font: H, color: dim});

  // ---- 6. tips, tricks and shortcuts ----
  page('Tips, tricks and shortcuts', 'Get the most out of MoosePDF');
  heading('Six habits that save time');
  for (const [i, t] of ['Use Save as before big changes. Keep the original and experiment on the copy.',
    'Hold Shift while drawing for straight lines, perfect circles and squares. Hold Alt while dragging to turn off snapping.',
    'Press Ctrl+D to duplicate a stamp or checkmark instead of making a new one each time.',
    'Arrow keys nudge the selected item. Add Shift to move it 10 points at a time.',
    'Short on space? View > Toolbar buttons > Icons only.',
    'Download MoosePDF for offline use from the File menu. Password removal, OCR and compression work best there.'].entries()) {
    pg.drawText(`${i + 1}.`, {x: X, y, size: 12, font: HB, color: pineL});
    for (const l of wrap(t, H, 12, CW - 22)) { pg.drawText(l, {x: X + 22, y, size: 12, font: H, color: ink}); y -= 16.5; }
    y -= 5;
  }
  heading('Handy shortcuts');
  const keys = [['Ctrl+O', 'Open'], ['Ctrl+S', 'Save'], ['Ctrl+Z / Ctrl+Y', 'Undo / Redo'], ['Ctrl+F', 'Find and replace'], ['Ctrl+C / Ctrl+V', 'Copy / paste an item'], ['Ctrl+D', 'Duplicate'],
    ['V / E / T / H', 'Select, Edit text, Add text, Highlight'], ['W / R / D', 'Whiteout, Redact, Draw'], ['N / S', 'Note / Signature'], ['Delete / Esc', 'Delete item / Deselect']];
  for (const [i, [k, v]] of keys.entries()) {
    if (i % 2 === 0) pg.drawRectangle({x: X, y: y - 6, width: CW, height: 21, color: cream});
    pg.drawText(k, {x: X + 10, y, size: 11.5, font: HB, color: carD});
    pg.drawText(v, {x: X + 170, y, size: 11.5, font: H, color: ink}); y -= 21;
  }
  y -= 18;
  box('You\u2019re ready!', 'Open one of your own PDFs with File > Open, or drag it right onto this window. Questions or ideas? I\u2019d love to hear how you\u2019re using MoosePDF. Happy editing! Woof!', {fill: cream, edge: car});
  return d.save();
}
