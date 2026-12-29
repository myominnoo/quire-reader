"""Checks Quire Reader in Chrome. Run: python3 tests/browser.py

First it reads the files: every import, icon and offline file must exist. Then it opens the app in headless Chrome with an
empty profile, a pretend books folder and books made here, and uses it as a reader would (browser.js). It needs only Python 3
and Chrome, and touches no real books. Set CHROME to use a different program.
"""
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHROME = os.environ.get('CHROME', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
RUNS = {
    'desktop': ('Large window', '--window-size=1440,900'),
    'phone': ('Narrow window', '--window-size=500,850'),
    'calm': ('Reduce Motion', '--window-size=1100,800', '--force-prefers-reduced-motion'),
    'offline': ('Offline start', '--window-size=1440,900'),
}


def epub(title, author, chapters=3):
    """A small EPUB with a list of contents."""
    text = ''.join(f'<p>Sentence {n} of this chapter is short. The lamp by the window was lit before evening came.</p>' for n in range(1, 40))
    page = '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>{0}</title></head><body>{1}</body></html>'
    names = range(1, chapters + 1)
    files = {f'c{n}.xhtml': page.format(f'Chapter {n}', f'<h1>Chapter {n}</h1>{text}') for n in names}
    files['nav.xhtml'] = page.format('Contents', '<nav epub:type="toc"><ol>' + ''.join(f'<li><a href="c{n}.xhtml">Chapter {n}</a></li>' for n in names) + '</ol></nav>')
    files['book.opf'] = (
        '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">'
        '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
        f'<dc:identifier id="id">test-{title}</dc:identifier><dc:title>{title}</dc:title><dc:creator>{author}</dc:creator><dc:language>en</dc:language></metadata>'
        '<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
        + ''.join(f'<item id="c{n}" href="c{n}.xhtml" media-type="application/xhtml+xml"/>' for n in names)
        + '</manifest><spine>' + ''.join(f'<itemref idref="c{n}"/>' for n in names) + '</spine></package>')
    files['META-INF/container.xml'] = (
        '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>'
        '<rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as z:
        z.writestr('mimetype', 'application/epub+zip')
        for name, body in files.items():
            z.writestr(name, body, zipfile.ZIP_DEFLATED)
    return out.getvalue()


def pdf(pages=6):
    """A small PDF with real text."""
    kids = ' '.join(f'{4 + 2 * n} 0 R' for n in range(pages))
    objects = ['<< /Type /Catalog /Pages 2 0 R >>', f'<< /Type /Pages /Kids [{kids}] /Count {pages} >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
    for n in range(pages):
        words = f'BT /F1 20 Tf 72 700 Td (Page {n + 1} of a test book.) Tj 0 -40 Td (The river moved slowly past the houses.) Tj ET'
        objects.append(f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {5 + 2 * n} 0 R /Resources << /Font << /F1 3 0 R >> >> >>')
        objects.append(f'<< /Length {len(words)} >>\nstream\n{words}\nendstream')
    out, at = b'%PDF-1.4\n', []
    for n, body in enumerate(objects, 1):
        at.append(len(out))
        out += f'{n} 0 obj\n{body}\nendobj\n'.encode()
    table = ''.join(f'{x:010} 00000 n \n' for x in at)
    return out + f'xref\n0 {len(at) + 1}\n0000000000 65535 f \n{table}trailer\n<< /Size {len(at) + 1} /Root 1 0 R >>\nstartxref\n{len(out)}\n%%EOF'.encode()


BOOKS = {
    '/test/fiction.epub': epub('The Quiet Lamp', 'Ann Writer'),
    '/test/medicine.epub': epub('Notes on Care', 'Bo Healer'),
    '/test/river.pdf': pdf(),
}


def files_agree():
    """Mistakes that a page only shows when that part is used, or when there is no network."""
    wrong = []
    scripts = {p.relative_to(ROOT).as_posix(): p.read_text('utf-8') for p in [*ROOT.glob('js/*.js'), *ROOT.glob('lib/shared-ui/js/*.js')]}
    page, worker = (ROOT / 'index.html').read_text('utf-8'), (ROOT / 'sw.js').read_text('utf-8')
    gives = {name: set(re.findall(r'^export (?:async )?(?:const|let|function|class) ([\w$]+)', code, re.M)) for name, code in scripts.items()}
    for name, code in scripts.items():
        for names in re.findall(r'^export \{([^}]*)\}', code, re.M):
            gives[name] |= {n.split(' as ')[-1].strip() for n in names.split(',')}
        for more in re.findall(r'^export const (.*?);$', code, re.M | re.S):
            gives[name] |= set(re.findall(r',\s+([A-Z_]+) = ', more))
        gives[name] |= set(re.findall(r'^export \* as (\w+)', code, re.M)) | ({'default'} if 'export default' in code else set())
    for name, code in scripts.items():
        for names, wanted in re.findall(r"^(?:import|export)\b([^;]*?) from '(\.[^']+)'", code, re.M):
            other = os.path.relpath((ROOT / name).parent / wanted, ROOT)
            if other not in gives:
                wrong.append(f'{name} imports {wanted}, which does not exist')
                continue
            braces = re.search(r'\{([^}]*)\}', names)
            asked = {n.split(' as ')[0].strip() for n in braces[1].split(',') if n.strip()} if braces else set()
            star = re.match(r'\s*\* as (\w+)', names)
            if star:
                asked |= set(re.findall(r'(?<![\w./])' + star[1] + r'\.(\w+)', code))
            wrong += [f'{name} uses {n} from {wanted}, which does not give it' for n in sorted(asked - gives[other] - {'js'})]
    offline = set(re.findall(r"'([\w./-]+\.\w+)'", worker[worker.index('const SHELL'):worker.index('];')]))
    offline |= {f'lib/shared-ui/{f}' for f in json.loads((ROOT / 'lib/shared-ui/files.json').read_text('utf-8'))}
    wrong += [f'sw.js does not keep {name} for offline use' for name in scripts if name not in offline]
    wrong += [f'sw.js lists {name}, which does not exist' for name in offline if not (ROOT / name).is_file()]
    code = re.sub(r'^\s*//.*', '', '\n'.join(scripts.values()), flags=re.M)
    symbols = set(re.findall(r'<symbol id="i-([\w-]+)"', page + (ROOT / 'lib/shared-ui/icons.svg').read_text('utf-8')))
    used = set(re.findall(r'#i-([\w-]+)', page + code)) | set(re.findall(r"\bicon(?:: |\()'([\w-]+)'", code))
    wrong += [f'the icon {name} does not exist' for name in used - symbols]
    ids = re.findall(r'\sid="([\w-]+)"', page)
    wrong += [f'index.html has the ID {name} more than once' for name in set(ids) if ids.count(name) > 1]
    return wrong


def server(result):
    class Handler(SimpleHTTPRequestHandler):
        online = True

        def __init__(self, *args):
            super().__init__(*args, directory=str(ROOT))

        def log_message(self, *args):
            pass

        def reply(self, kind, body):
            self.send_response(200)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split('?')[0]
            if not Handler.online:
                self.close_connection = True
            elif path == '/':
                page = (ROOT / 'index.html').read_text('utf-8')
                self.reply('text/html; charset=utf-8', page.replace('</body>', '<script type="module" src="tests/browser.js"></script></body>').encode())
            elif path in BOOKS:
                self.reply('application/octet-stream', BOOKS[path])
            else:
                super().do_GET()

        def do_POST(self):
            body = self.rfile.read(int(self.headers['Content-Length']))
            self.send_response(204)
            self.end_headers()
            if self.path == '/off':
                Handler.online = False
            else:
                result.append(json.loads(body))
                done.set()

    done = threading.Event()
    http = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=http.serve_forever, daemon=True).start()
    return http, done


def run(name):
    title, *flags = RUNS[name]
    result = []
    http, done = server(result)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        address = f'http://localhost:{http.server_port}/?run={name}'
        chrome = subprocess.Popen(
            [CHROME, '--headless=new', f'--user-data-dir={profile}', '--no-first-run', '--no-default-browser-check', *flags, address],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        done.wait(75)
        chrome.terminate()
        chrome.wait()
    http.shutdown()
    checks = result[0] if result else [['gives a result within 75 seconds', 'no answer']]
    bad = [c for c in checks if c[1] is not True]
    return len(bad), [f'{title}: {len(checks) - len(bad)} of {len(checks)} checks passed', *(f'  FAIL  {what}: {why}' for what, why in bad)]


if __name__ == '__main__':
    began = time.monotonic()
    wrong = files_agree()
    print('Files: ' + ('all agree' if not wrong else f'{len(wrong)} problems'))
    for line in wrong:
        print('  FAIL  ' + line)
    failed = len(wrong)
    with ThreadPoolExecutor(len(RUNS)) as pool:
        for bad, lines in pool.map(run, sys.argv[1:] or RUNS):
            failed += bad
            print('\n'.join(lines))
    print(f'{time.monotonic() - began:.0f} seconds')
    sys.exit(bool(failed))
