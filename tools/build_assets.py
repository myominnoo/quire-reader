"""Generates the PNG icons and the bundled guide. Usage: python3 tools/build_assets.py"""
import struct, zipfile, zlib
from pathlib import Path
R = Path(__file__).resolve().parent.parent
SHAPES = [((139,122,150),[(256,150),(376,110),(376,340),(256,402)]), ((238,235,242),[(256,150),(136,110),(136,340),(256,402)]),
          ((232,104,63),[(300,135),(336,123),(336,262),(318,246),(300,274)])]
def inside(x, y, p):
    c = False
    for (x1,y1),(x2,y2) in zip(p, p[1:]+p[:1]):
        if (y1 > y) != (y2 > y) and x < (x2-x1)*(y-y1)/(y2-y1)+x1: c = not c
    return c
def color(x, y):
    c = (43,31,51)
    for f, p in SHAPES:
        if inside(x, y, p): c = f
    return c
def png(n):
    rows = b''
    for j in range(n):
        rows += b'\0'
        for i in range(n):
            s = [color((i+a)*512/n, (j+b)*512/n) for a in (.17,.5,.83) for b in (.17,.5,.83)]
            rows += bytes(sum(c[k] for c in s)//9 for k in range(3))
    ch = lambda t, d: struct.pack('>I', len(d))+t+d+struct.pack('>I', zlib.crc32(t+d))
    return b'\x89PNG\r\n\x1a\n'+ch(b'IHDR', struct.pack('>IIBBBBB', n, n, 8, 2, 0, 0, 0))+ch(b'IDAT', zlib.compress(rows, 9))+ch(b'IEND', b'')
CH = [
 ('Turning pages', '''<p>Tap or click the right side of the page to move forward and the left side to move back. Swiping, scrolling and the arrow keys work too. The padlock at the top hides everything but the page until you hold the Unlock button. The paper turns with you; choose <em>Slide</em> in Settings if you prefer. The middle of the page only closes whatever is open, so it is a safe place to rest a thumb.</p>
<p>The slider at the bottom covers the whole book, one step for each page. Drag it and the pages slide past; let go to stay where you are. After any long jump a <em>Return</em> button appears at the top, which takes you back to where you were reading.<a href="notes.xhtml#n1">[1]</a></p>
<h2 id="keys">Keyboard</h2><ul><li>Left and right arrows turn the page, and so does the space bar. Hold Shift with an arrow to move by chapter.</li><li>Command (Ctrl on Windows) with plus or minus changes the text size, and with zero restores it.</li><li>T opens the contents, N your notes and A Ask AI. M turns the pen on, L changes the light and F fills the screen. Escape closes panels.</li><li>Command and slash (Ctrl and slash on Windows) shows every shortcut.</li></ul>'''),
 ('Setting the type', '''<p>Open <em>Aa</em> to change how the page looks. Day, Sepia and Night recolour the page and the controls together. <em>Auto</em> changes to Night at sunset, or when your computer turns dark. Settings, under Appearance, can use times of your own. Sepia and Night also override colours set by the publisher, because dark text on a dark page helps nobody.</p>
<p>On a wide window you can lay out two pages side by side. Choose <em>As published</em> under Typeface if you would rather see the fonts the book came with.</p>
<h2 id="place">Keeping your place</h2><p>Quire remembers the first word on your page instead of a page number. When you change the size or rotate your phone, the pages are counted again and you stay with the same sentence.</p>'''),
 ('Reading PDFs', '''<p>A PDF keeps the layout it was made with, so its typeface cannot be changed. The magnifier at the top fits the whole page or its full width and zooms in. Under <em>Aa</em> you can put two pages side by side, or choose <em>Continuous</em> to scroll through the whole PDF. Pinch, or press Command (Ctrl on Windows) with plus and minus, to zoom while you read.</p>
<p>Highlights, notes and Ask AI work as they do here. A scanned PDF is only pictures of pages, so its words cannot be selected.</p>'''),
 ('Marking and asking', '''<p>Tap the pen at the top, then tap any sentence. Pick a colour to highlight it, write a note, or choose <em>Ask AI</em>. You can also select a few words without the pen. For a single word, <em>Look up</em> opens an online dictionary.</p>
<p>Every highlight is listed under Notes in the side panel, which opens from the button at the top right, and is saved as a Markdown file beside the book in your folder, with its chapter, page and exact place. Quire asks for the folder the first time. This needs Chrome or Edge on a computer. A small marker at the edge of the page also opens a note. You can hide the markers in Settings.</p>
<p>Ask AI talks to a model running on your own computer, such as Llama, Ollama or LM Studio, or to Claude or ChatGPT if you add your own API key in Settings, under AI. Quire looks for one when you open Ask AI. There you can also choose a model and change what Explain, Simplify and the other buttons ask for, or have answers written in plain English. The project’s README explains the setup.</p>'''),
 ('Your library', '''<p>Choose a folder to see every EPUB and PDF inside it, including subfolders. The search box finds books, subjects and your notes, and Notes in the sidebar gathers the notes from every book you have opened.</p>
<p>The round button under a cover shows whether the book is not started, being read or finished. Press it to change that.</p>
<p>In Chrome and Edge on a computer, books are opened where they are. Your notes, reading places and settings are kept in the same folder, so they go wherever the folder goes. Other browsers cannot write to a folder, so they keep their own copies. There, clearing the site data removes them.</p>
<p>Once Quire has loaded for the first time it works without a connection. Install it from the browser menu to give it its own window and icon.</p>
<figure><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120" role="img" aria-label="Five books on a shelf"><path fill="#2b1f33" d="M40 20h26v84H40z"/><path fill="#e8683f" d="M70 34h20v70H70z"/><path fill="#8b7a96" d="M94 14h30v90H94z"/><path fill="#c9a24a" d="M128 40h18v64h-18z"/><path fill="#4d6b63" d="M156 30l24-7 22 77-24 7z"/><path fill="#6d6175" d="M20 104h280v5H20z"/></svg></figure>'''),
 ('Reading time', '''<p>Quire counts the minutes you read while a book is in front, and pauses when you stop for a while. <em>Home</em> opens with the book you are reading, then shows today, your streak and the time spent on each book. Press the Quire icon to return there. Set a daily goal and your reading days in Settings, under Goals.</p>
<p>The timer at the top starts a stretch of reading and then a short break. It waits until you turn the page before it says that the time is up. If nothing moves for five minutes, it pauses and asks whether you are still reading. If you close the book, it asks whether to pause, keep running or end.</p>'''),
 ('Organising books', '''<p>Organise in the sidebar suggests a name and a subject folder for each book. Check the list, change what you like, then choose <em>Rename and file</em>. Your notes and reading place move with the book, and History can undo any change.</p>
<p>To change one book, use the pencil on its cover, or drag the cover on to a folder in the sidebar.</p>
<p>Drop new books on the window and they wait in the Inbox. Duplicates shows copies side by side, so you can keep one and archive the rest. Quire never deletes a book.</p>
<h2 id="dewey">Dewey numbers</h2><p>Folders start with a Dewey number, as shelves do in most public libraries. Each digit narrows the subject: 600 is technology, 610 is medicine and 616 is diseases. <em>About Dewey numbers</em> lists them all.</p>'''),
]
def guide():
    page = lambda t, b: f'<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>{t}</title><link rel="stylesheet" href="s.css"/></head><body>{b}</body></html>'
    f = {'META-INF/container.xml':'<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="b/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
         'b/s.css':'h1{font-size:1.9em;margin:0 0 1em}h2{font-size:1.25em;margin:1.6em 0 .5em}p{margin:0 0 .9em}figure{margin:2em 0}'}
    for i,(t,b) in enumerate(CH,1): f[f'b/c{i}.xhtml'] = page(t, f'<h1>{t}</h1>{b}')
    f['b/notes.xhtml'] = page('Notes', '<h1>Notes</h1><p id="n1">1. You just used a note link. Press Return at the top of the window to go back.</p>')
    lis = ''.join(f'<li><a href="c{i}.xhtml">{t}</a>{s}</li>' for i,((t,_),s) in enumerate(zip(CH, ['<ol><li><a href="c1.xhtml#keys">Keyboard</a></li></ol>','<ol><li><a href="c2.xhtml#place">Keeping your place</a></li></ol>','','','','','<ol><li><a href="c7.xhtml#dewey">Dewey numbers</a></li></ol>']),1))
    f['b/nav.xhtml'] = page('Contents', f'<nav epub:type="toc"><ol>{lis}<li><a href="notes.xhtml">Notes</a></li></ol></nav>')
    ids = ['c1','c2','c3','c4','c5','c6','c7','notes']
    f['b/book.opf'] = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">quire-guide</dc:identifier><dc:title>A Short Guide to Quire</dc:title><dc:creator>Quire</dc:creator><dc:language>en</dc:language><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="s.css" media-type="text/css"/>'+''.join(f'<item id="{x}" href="{x}.xhtml" media-type="application/xhtml+xml"{" properties=%ssvg%s" % (chr(34),chr(34)) if x=="c5" else ""}/>' for x in ids)+'</manifest><spine>'+''.join(f'<itemref idref="{x}"/>' for x in ids)+'</spine></package>'
    with zipfile.ZipFile(R/'books/quire-guide.epub','w') as z:
        z.writestr('mimetype','application/epub+zip')
        for k,v in f.items(): z.writestr(k, v, zipfile.ZIP_DEFLATED)
if __name__ == '__main__':
    for n in (180,192,512): (R/f'icons/icon-{n}.png').write_bytes(png(n))
    guide()
