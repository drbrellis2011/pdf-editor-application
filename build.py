#!/usr/bin/env python3
"""Stitch src/ into one self-contained dist/MoosePDF.html (and index.html for GitHub Pages)."""
import glob, os, urllib.parse
here = os.path.dirname(os.path.abspath(__file__))
src = lambda *p: open(os.path.join(here, 'src', *p), encoding='utf-8').read()
logo = src('logo.svg').strip()
js = '\n'.join(open(f, encoding='utf-8').read() for f in sorted(glob.glob(os.path.join(here, 'src', 'js', '*.js'))))
html = (src('shell.html')
        .replace('{{CSS}}', src('style.css'))
        .replace('{{LOGO_URI}}', urllib.parse.quote(logo))
        .replace('{{LOGO}}', logo)
        .replace('{{JS}}', js))
os.makedirs(os.path.join(here, 'dist'), exist_ok=True)
out = os.path.join(here, 'dist', 'MoosePDF.html')
open(out, 'w', encoding='utf-8').write(html)
open(os.path.join(here, 'index.html'), 'w', encoding='utf-8').write(html)  # for GitHub Pages
print(out, len(html.encode()), 'bytes')
