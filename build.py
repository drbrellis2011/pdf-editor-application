#!/usr/bin/env python3
"""Stitch src/ into one self-contained dist/MoosePDF.html (and index.html for GitHub Pages)."""
import base64, glob, os
here = os.path.dirname(os.path.abspath(__file__))
src = lambda *p: open(os.path.join(here, 'src', *p), encoding='utf-8').read()
b64 = lambda name: base64.b64encode(open(os.path.join(here, 'src', name), 'rb').read()).decode()
logo = 'data:image/webp;base64,' + b64('logo.webp')
favicon = 'data:image/png;base64,' + b64('favicon.png')
js = '\n'.join(open(f, encoding='utf-8').read() for f in sorted(glob.glob(os.path.join(here, 'src', 'js', '*.js'))))
html = (src('shell.html')
        .replace('{{CSS}}', src('style.css').replace('{{LOGO}}', logo))
        .replace('{{FAVICON}}', favicon)
        .replace('{{JS}}', js))
os.makedirs(os.path.join(here, 'dist'), exist_ok=True)
out = os.path.join(here, 'dist', 'MoosePDF.html')
open(out, 'w', encoding='utf-8').write(html)
open(os.path.join(here, 'index.html'), 'w', encoding='utf-8').write(html)  # for GitHub Pages
print(out, len(html.encode()), 'bytes')
