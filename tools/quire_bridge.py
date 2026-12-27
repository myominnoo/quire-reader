#!/usr/bin/env python3
"""Quire bridge: connects the reader to AI tools on this computer. Python 3.9+, no dependencies.

  python3 tools/quire_bridge.py            serve the app, notes sync, AI proxy and MCP (http://localhost:8321/mcp)
  python3 tools/quire_bridge.py --stdio    the same, speaking MCP over stdio for clients that launch it themselves

It listens on this computer only. A copy of your notes for AI tools is kept in ~/.quire/bridge.sqlite3;
the originals are the Markdown files in your book folder.
"""
import argparse, http.client, json, mimetypes, re, sqlite3, subprocess, sys, threading, time, urllib.error, urllib.request, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
COLORS = ('amber', 'moss', 'sky', 'rose')
SITES = {'https://myominnoo.github.io'}
LOCAL = re.compile(r'https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?')
FIELDS = ('id', 'book', 'i', 's', 'e', 'quote', 'color', 'note', 'created', 'updated', 'deleted', 'by')
VERSIONS = ('2025-06-18', '2025-03-26', '2024-11-05')
now = lambda: int(time.time() * 1000)


class Store:
    def __init__(self, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path = str(path)
        with self.tx() as c:
            c.executescript('''PRAGMA journal_mode=WAL;
              CREATE TABLE IF NOT EXISTS notes(id TEXT PRIMARY KEY, book TEXT, seq INTEGER, updated INTEGER, body TEXT);
              CREATE INDEX IF NOT EXISTS by_seq ON notes(seq);
              CREATE TABLE IF NOT EXISTS books(id TEXT PRIMARY KEY, title TEXT, author TEXT);
              CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);''')
            c.execute('INSERT OR IGNORE INTO kv VALUES("id", ?)', (uuid.uuid4().hex,))

    def tx(self):
        store = self
        class Tx:
            def __enter__(s):
                s.c = sqlite3.connect(store.path, timeout=10, isolation_level=None); s.c.execute('BEGIN IMMEDIATE') if store.__dict__.get('ready') else None
                return s.c
            def __exit__(s, kind, *_):
                if s.c.in_transaction: s.c.execute('ROLLBACK' if kind else 'COMMIT')
                s.c.close(); store.ready = True
        return Tx()

    def get(self, k):
        with self.tx() as c:
            r = c.execute('SELECT v FROM kv WHERE k=?', (k,)).fetchone()
        return r and r[0]

    def set(self, k, v):
        with self.tx() as c: c.execute('INSERT OR REPLACE INTO kv VALUES(?,?)', (k, v))

    # The reader's Markdown file is the original; this is a copy for AI tools. seq > 0 marks a change made here
    # that the reader has not yet written to the file.
    def put(self, n):
        with self.tx() as c: c.execute('INSERT OR REPLACE INTO notes VALUES(?,?,1,?,?)', (n['id'], n['book'], n['updated'], json.dumps(n)))

    def exchange(self, book, notes, taken):
        with self.tx() as c:
            for id, updated in taken: c.execute('UPDATE notes SET seq=0 WHERE id=? AND updated<=?', (id, updated))
            c.execute('DELETE FROM notes WHERE book=? AND seq=0', (book,))
            pending = [json.loads(b) for b, in c.execute('SELECT body FROM notes WHERE book=?', (book,)).fetchall()]
            for n in pending:
                if n.get('deleted'): c.execute('DELETE FROM notes WHERE id=?', (n['id'],))
            pending = [n for n in pending if not n.get('deleted')]
            waiting = {n['id'] for n in pending}
            for raw in notes:
                n = {k: raw[k] for k in FIELDS if raw.get(k) is not None}
                if not isinstance(n.get('id'), str) or n['id'] in waiting: continue
                n['book'] = book; n['updated'] = n['updated'] if isinstance(n.get('updated'), int) else 0
                c.execute('INSERT OR REPLACE INTO notes VALUES(?,?,0,?,?)', (n['id'], book, n['updated'], json.dumps(n)))
        return pending

    def notes(self):
        with self.tx() as c: rows = c.execute('SELECT body FROM notes').fetchall()
        return [n for n in (json.loads(b) for b, in rows) if not n.get('deleted')]

    def books(self, add=()):
        with self.tx() as c:
            for b in add: c.execute('INSERT OR REPLACE INTO books VALUES(?,?,?)', (str(b['id']), str(b.get('title', '')), str(b.get('author', ''))))
            return [dict(zip(('id', 'title', 'author'), r)) for r in c.execute('SELECT * FROM books ORDER BY title')]


# ---------- MCP ----------
def tool(name, about, props=None, need=()):
    return {'name': name, 'description': about, 'inputSchema': {'type': 'object', 'properties': props or {}, 'required': list(need)}}
TEXT, COLOR = {'type': 'string'}, {'type': 'string', 'enum': list(COLORS)}
TOOLS = [
    tool('current_page', 'What the reader has open in Quire: book, chapter, the text of the visible page and any sentence they have selected.'),
    tool('list_books', 'Books known to the bridge, with their ids and highlight counts.'),
    tool('search_notes', 'Find highlights and notes. Leave query empty to list the newest.', {'query': TEXT, 'book': {**TEXT, 'description': 'Book id'}, 'limit': {'type': 'integer', 'minimum': 1, 'maximum': 200}}),
    tool('add_highlight', 'Highlight a sentence, optionally with a note. The quote must be copied exactly from the book. Defaults to the open book.', {'quote': TEXT, 'note': TEXT, 'color': COLOR, 'book': {**TEXT, 'description': 'Book id'}}, ('quote',)),
    tool('edit_note', 'Change the note or colour of an existing highlight.', {'id': TEXT, 'note': TEXT, 'color': COLOR}, ('id',)),
]

def call(store, name, a):
    page = json.loads(store.get('page') or 'null')
    show = lambda n: {k: n.get(k) for k in ('id', 'book', 'quote', 'note', 'color')}
    if name == 'current_page': return page or 'No book is open, or Quire is not connected to the bridge.'
    if name == 'list_books':
        ns = store.notes()
        return [{**b, 'highlights': sum(n['book'] == b['id'] for n in ns)} for b in store.books()]
    if name == 'search_notes':
        q = str(a.get('query') or '').lower()
        hits = [n for n in store.notes() if (not a.get('book') or n['book'] == a['book']) and q in f"{n.get('quote', '')} {n.get('note', '')}".lower()]
        return [show(n) for n in sorted(hits, key=lambda n: -n['updated'])[:max(1, min(200, int(a.get('limit') or 50)))]]
    color = a.get('color')
    if color and color not in COLORS: raise ValueError('color must be one of ' + ', '.join(COLORS))
    if name == 'add_highlight':
        quote, book = str(a.get('quote') or '').strip(), a.get('book') or (page or {}).get('book_id')
        if not quote: raise ValueError('quote is required')
        if book not in {b['id'] for b in store.books()}: raise ValueError('Unknown book. Open it in Quire, or pass an id from list_books.')
        t = now(); n = {'id': uuid.uuid4().hex, 'book': book, 'quote': quote, 'note': str(a.get('note') or ''), 'color': color or 'sky', 'created': t, 'updated': t, 'by': 'ai'}
        store.put(n); return {**show(n), 'status': 'Quire writes it to the notes file the next time the book is open.'}
    if name == 'edit_note':
        n = next((n for n in store.notes() if n['id'] == a.get('id')), None)
        if not n: raise ValueError('No highlight has that id.')
        if 'note' in a: n['note'] = str(a['note'])
        if color: n['color'] = color
        n['updated'] = max(now(), n['updated'] + 1); store.put(n); return show(n)
    raise ValueError(f'Unknown tool: {name}')

def mcp(store, m):
    """Returns a JSON-RPC response, or None for notifications."""
    if not isinstance(m, dict) or 'method' not in m: return {'jsonrpc': '2.0', 'id': None, 'error': {'code': -32600, 'message': 'Invalid request'}}
    if 'id' not in m: return None
    p, method, out = m.get('params') or {}, m['method'], {'jsonrpc': '2.0', 'id': m['id']}
    if method == 'initialize':
        v = p.get('protocolVersion')
        return {**out, 'result': {'protocolVersion': v if v in VERSIONS else VERSIONS[0], 'capabilities': {'tools': {}}, 'serverInfo': {'name': 'quire', 'version': '1.0.0'},
                'instructions': 'Quire is an EPUB and PDF reader. Use current_page to see what the reader is looking at. Quote sentences exactly when highlighting.'}}
    if method == 'ping': return {**out, 'result': {}}
    if method == 'tools/list': return {**out, 'result': {'tools': TOOLS}}
    if method == 'tools/call':
        try: body, bad = call(store, p.get('name'), p.get('arguments') or {}), False
        except (ValueError, TypeError) as e: body, bad = str(e), True
        return {**out, 'result': {'content': [{'type': 'text', 'text': body if isinstance(body, str) else json.dumps(body, ensure_ascii=False, indent=1)}], 'isError': bad}}
    return {**out, 'error': {'code': -32601, 'message': f'Unknown method: {method}'}}


# ---------- Finding AI servers ----------
# Usual ports: Llama app, llama.cpp, Ollama, LM Studio. lsof (macOS, most Linux) also finds llama servers on any other port.
AI_PORTS = (9931, 8080, 11434, 1234)
seen = (0, AI_PORTS)

def ai_ports():
    global seen
    if time.monotonic() - seen[0] < 3 and seen[0]: return seen[1]
    try: out = subprocess.run(['lsof', '-nP', '-a', '-iTCP', '-sTCP:LISTEN', '-c', 'llama', '-c', 'ollama', '-FpRn'], capture_output=True, text=True, timeout=3).stdout
    except (OSError, subprocess.SubprocessError): out = ''
    procs, pid = {}, None
    for line in out.splitlines():
        if line[0] == 'p': pid = line[1:]; procs[pid] = ['', []]
        elif line[0] == 'R': procs[pid][0] = line[1:]
        elif line[0] == 'n' and (m := re.search(r':(\d+)$', line)): procs[pid][1].append(int(m[1]))
    # A server that manages several models starts a child per model; only the parent should be used.
    found = [p for parent, ports in procs.values() if parent not in procs for p in ports]
    child = {p for parent, ports in procs.values() if parent in procs for p in ports}
    seen = (time.monotonic(), tuple(dict.fromkeys([*(p for p in AI_PORTS if p not in child), *found])))
    return seen[1]


# ---------- HTTP ----------
class Handler(BaseHTTPRequestHandler):
    store = ai = None
    def log_message(self, *a): pass

    def origin_ok(self):
        # The Host check stops DNS rebinding; the Origin check stops other websites reading or writing notes.
        host = self.headers.get('Host', '')
        origin = self.headers.get('Origin')
        return bool(LOCAL.fullmatch('http://' + host)) and (not origin or origin in SITES or bool(LOCAL.fullmatch(origin)))

    def head(self, code, kind, size=None):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        if size is not None: self.send_header('Content-Length', str(size))
        self.send_header('Cache-Control', 'no-cache'); self.send_header('X-Content-Type-Options', 'nosniff'); self.send_header('Vary', 'Origin')
        o = self.headers.get('Origin')
        if o and self.origin_ok():
            self.send_header('Access-Control-Allow-Origin', o)
            self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Protocol-Version, Mcp-Session-Id'); self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.end_headers()

    def json(self, body, code=200):
        b = json.dumps(body, ensure_ascii=False).encode(); self.head(code, 'application/json', len(b)); self.wfile.write(b)

    def do_OPTIONS(self): self.head(204 if self.origin_ok() else 403, 'text/plain', 0)
    def do_GET(self): self.route(None)
    def do_POST(self):
        size = int(self.headers.get('Content-Length') or 0)
        if size > 20_000_000: return self.json({'error': 'Too large'}, 413)
        self.route(self.rfile.read(size))

    def route(self, body):
        path = unquote(urlsplit(self.path).path)
        if not self.origin_ok(): return self.json({'error': 'This site may not use the bridge.'}, 403)
        try:
            if path == '/api/ai/servers': return self.json({'servers': ['custom'] if self.ai else list(ai_ports())})
            if path.startswith('/api/ai/'): return self.proxy(path[len('/api/ai/'):], body)
            if path == '/api/hello': return self.json({'app': 'quire-bridge', 'id': self.store.get('id')})
            if path == '/mcp':
                if body is None: return self.json({'error': 'POST only'}, 405)
                r = mcp(self.store, json.loads(body))
                return self.json(r) if r else self.head(202, 'application/json', 0)
            if body is None: return self.static(path)
            data = json.loads(body)
            if path == '/api/notes':
                self.store.books(data.get('books') or [])
                return self.json({'pending': self.store.exchange(data['book'], data['notes'], data.get('taken') or []) if data.get('book') else []})
            if path == '/api/page': self.store.set('page', json.dumps(data)); return self.json({})
            self.json({'error': 'Not found'}, 404)
        except (ValueError, KeyError, TypeError, AttributeError) as e: self.json({'error': f'Bad request: {e}'}, 400)
        except (BrokenPipeError, ConnectionResetError): pass

    def static(self, path):
        f = (ROOT / (path.lstrip('/') or 'index.html')).resolve()
        ok = f.is_relative_to(ROOT) and not any(p.startswith('.') for p in f.relative_to(ROOT).parts) and f.is_file()
        if not ok: return self.json({'error': 'Not found'}, 404)
        kind = {'.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.epub': 'application/epub+zip', '.mjs': 'text/javascript', '.wasm': 'application/wasm'}.get(f.suffix) or mimetypes.guess_type(f.name)[0] or 'application/octet-stream'
        b = f.read_bytes(); self.head(200, kind, len(b)); self.wfile.write(b)

    def proxy(self, rest, body):
        port, _, rest = rest.partition('/v1/')
        if rest not in ('models', 'chat/completions'): return self.json({'error': 'Not found'}, 404)
        # Only AI servers are reachable, never any other port on this computer.
        if port == 'custom' and self.ai: base = self.ai
        elif not self.ai and port.isdecimal() and int(port) in ai_ports(): base = f'http://127.0.0.1:{int(port)}/v1'
        else: return self.json({'error': 'No AI server is known at that address.'}, 404)
        req = urllib.request.Request(f'{base}/{rest}', body, {'Content-Type': 'application/json'})
        try: r = urllib.request.urlopen(req, timeout=600 if body else 5)
        except urllib.error.HTTPError as e: r = e
        except (OSError, http.client.HTTPException): return self.json({'error': 'The local AI is not answering. Check that it is still running.'}, 502)
        with r:
            self.head(r.status, r.headers.get('Content-Type', 'application/json'))
            while chunk := r.read1(65536): self.wfile.write(chunk); self.wfile.flush()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--stdio', action='store_true', help='speak MCP over stdio')
    ap.add_argument('--port', type=int, default=8321)
    ap.add_argument('--ai', help='OpenAI-compatible address, e.g. http://127.0.0.1:1234/v1 (default: find Llama, Ollama and LM Studio)')
    ap.add_argument('--data', type=Path, default=Path.home() / '.quire' / 'bridge.sqlite3')
    o = ap.parse_args()
    Handler.store, Handler.ai = Store(o.data), o.ai and o.ai.rstrip('/')
    try: server = ThreadingHTTPServer(('127.0.0.1', o.port), Handler)
    except OSError as e:
        # Another bridge already serves the app; both share the same database.
        if not o.stdio: sys.exit(f'Port {o.port} is in use ({e}). Stop the other server or pass --port.')
        server = None
    if not o.stdio:
        print(f'Quire: http://localhost:{o.port}\nMCP:   http://localhost:{o.port}/mcp\nPress Control-C to stop.', flush=True)
        try: server.serve_forever()
        except KeyboardInterrupt: return
    if server: threading.Thread(target=server.serve_forever, daemon=True).start()
    for line in sys.stdin:
        if not line.strip(): continue
        try: r = mcp(Handler.store, json.loads(line))
        except ValueError: r = {'jsonrpc': '2.0', 'id': None, 'error': {'code': -32700, 'message': 'Parse error'}}
        if r: print(json.dumps(r), flush=True)

if __name__ == '__main__': main()
