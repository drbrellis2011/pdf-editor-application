<p align="center"><img src="assets/moosepdf-badge.png" width="160" alt="MoosePDF badge: a brown miniature schnauzer in a green circle"></p>

<h1 align="center">MoosePDF</h1>

<p align="center"><b>A friendly, free PDF editor that runs right in your browser.</b><br>
Edit text, fill forms, sign, redact, merge, OCR, remove passwords and turn Word docs, spreadsheets and photos into PDFs, all without uploading your files anywhere. 🐾</p>

---

## Why MoosePDF?

If you're like me, you've lost far too many minutes to a PDF that needed *one* tiny fix. Maybe it was a typo on a flyer, a form to sign, or a password you already know but have to type every single time. MoosePDF handles those jobs fast, and it does it without accounts, subscriptions or sending your files to someone else's server.

Three big reasons to give it a try:

1. **It's private.** Your PDFs never leave your computer. Everything happens inside your browser.
2. **It's one file.** Download `MoosePDF.html`, double-click it, and you're editing.
3. **It's free.** MIT licensed. Use it, share it with your team, make it your own.

## Getting started

- **Use it online:** open `index.html` through this repo's GitHub Pages site (if it's turned on).
- **Use it offline:** download [`dist/MoosePDF.html`](dist/MoosePDF.html) and open it in Chrome or Edge.

The first time you open it, MoosePDF shows a six-page quick-start guide. It walks through every feature, has spots to practise each tool and ends with a real practice form. Mark it up all you like before you touch your own files!

## What it can do

**Convert to PDF**
- **Open a Word doc (.docx) and it becomes a PDF that looks like Word.** Fonts, sizes, colours, centring, spacing, borders, headings, lists, tables, pictures, page size, margins, headers and footers all come along for the ride.
- **Excel, CSV and OpenDocument spreadsheets** turn into neat, bordered tables, one section per sheet.
- **Photos and images** (JPG, PNG, WebP, GIF, BMP, SVG) land one per page. Pick a handful at once and you get a single PDF.
- **Text files and web pages** convert too.
- The result is real, searchable text, so you can **Edit text**, find and replace, or sign it right away. Use **File › Convert Word, Excel, images… to PDF**, or just drop the file on the window.

**Edit and mark up**
- **Edit text:** click any line and retype it. MoosePDF matches the original font whenever it can.
- **Add text, highlight, whiteout, draw, shapes and stamps:** APPROVED, DRAFT, CONFIDENTIAL, dates or your own wording.
- **Sign:** draw, type or upload your signature once, and MoosePDF remembers it.
- **Sticky notes:** these save as real PDF comments.
- **Copy, paste and duplicate**, with snap guides to line everything up.

**Forms and privacy**
- **Fill in forms**, then flatten them so the answers can't be changed.
- **Real redaction:** the hidden text is removed from the file, not just covered with a black box.
- **Remove a password** from a file you can already open, or **add one** to protect it.

**Pages and documents**
- **Merge** PDFs, **extract** pages or **split** a file into several.
- **Drag thumbnails** to reorder pages. Rotate, crop, resize, add blank pages or delete them.
- **Headers, footers and page numbers**, plus **watermarks**.
- **Compress** big files. Edit **document info** (title, author, subject).

**Search, OCR and export**
- **Find and replace** across the whole document (Ctrl+F).
- **OCR** turns scanned pages into searchable, editable text in six languages.
- **Export** pages as images, plain text or a Word document.

**Peace of mind**
- **Autosave and crash recovery:** if your browser closes, MoosePDF offers to pick up right where you left off.
- **Big files are no problem.** A 300-page document opens in under a second.

## Good to know

- **Some features need the downloaded file or the GitHub Pages version.** Password removal and protection, deep compression and OCR load extra tools from the web. They don't work inside a locked-down preview such as a Claude artifact.
- **Redacted pages turn into images.** That's how the hidden text truly disappears. An invisible text layer keeps the rest of the page searchable.
- **Word fonts:** Calibri and Cambria are swapped for free look-alikes (Carlito and Caladea) that have the exact same letter widths, so lines break where Word breaks them. Other fonts, such as Aptos, become Arial, Times New Roman or Courier New, so a line or two may wrap a little differently. Text boxes and charts are left out.
- **Slide decks and older formats** (.pptx, .doc, .rtf, .odt) don't convert yet. Save them as PDF or .docx from PowerPoint, Word or Google, then open that here.
- **Word export keeps your words and headings but simplifies the layout.** Think editable draft, not pixel-perfect copy.

## For tinkerers

The code lives in `src/` as plain HTML, CSS and JavaScript, split into numbered modules. A tiny Python script stitches it all into one file:

```bash
python3 build.py
```

That writes `dist/MoosePDF.html` and `index.html`. No npm, no frameworks, no build headaches.

MoosePDF stands on the shoulders of some great open-source projects: [pdf.js](https://github.com/mozilla/pdf.js), [pdf-lib](https://github.com/Hopding/pdf-lib), [Tesseract.js](https://github.com/naptha/tesseract.js), [qpdf](https://github.com/qpdf/qpdf) (via WebAssembly), [JSZip](https://github.com/Stuk/jszip), [Mammoth](https://github.com/mwilliamson/mammoth.js) (Word files) and [SheetJS](https://sheetjs.com) (spreadsheets).

## Say hello

Found a bug? Have an idea that would make your day easier? Open an issue. I'd love to hear how you're using MoosePDF! 🐶

---

<sub>Released under the [MIT License](LICENSE).</sub>
