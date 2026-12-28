#!/usr/bin/env python3
"""Quire bridge: connects the reader to AI tools on this computer. Python 3.9+, no dependencies.

  python3 tools/quire_bridge.py            serve the app, notes sync, AI proxy and MCP (http://localhost:8321/mcp)
  python3 tools/quire_bridge.py --open     the same, and opens Quire in your browser
  python3 tools/quire_bridge.py --install  the same, and on a Mac adds a Start bridge button to Quire (--uninstall removes it)
  python3 tools/quire_bridge.py --stdio    the same, speaking MCP over stdio for clients that launch it themselves

It listens on this computer only. A copy of your notes for AI tools is kept in ~/.quire/bridge.sqlite3;
the originals are the Markdown files in your book folder.
"""
import argparse, http.client, json, mimetypes, os, plistlib, queue, re, shlex, shutil, sqlite3, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request, uuid, webbrowser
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


# ---------- Claude Code and Codex ----------
# Both are used as installed, with the sign-in they already have. Quire asks each whether it is signed in and never reads
# passwords or tokens. Text from a book could try to give orders, so neither gets tools: no files, commands, apps or web.
PLACES = [str(Path(p).expanduser()) for p in ('~/.local/bin', '~/.claude/local', '/opt/homebrew/bin', '/usr/local/bin', '~/.npm-global/bin',
          '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin', '/Applications/Codex.app/Contents/Resources')]
ENV = {**{k: v for k, v in os.environ.items() if k != 'CLAUDECODE'}, 'PATH': os.pathsep.join([os.environ.get('PATH', ''), *PLACES])}
CODEX_OFF = set("""apps plugins remote_plugin multi_agent image_generation goals browser_use browser_use_external browser_use_full_cdp_access
  computer_use shell_tool unified_exec code_mode_host tool_suggest hooks view_image sleep_tool workspace_dependencies model_catalog_lookup
  model_catalog_in_context skill_mcp_dependency_install in_app_browser in_app_local_automation shell_snapshot daemon_auto_start
  defer_async_user_messaging""".split())
CODEX_MUST = {'apps', 'shell_tool', 'code_mode_host'}
AGENTS = {
    'claude': {'name': 'Claude Code', 'models': {'sonnet': 'Claude Sonnet', 'opus': 'Claude Opus', 'haiku': 'Claude Haiku'}},
    'codex': {'name': 'Codex', 'models': {'codex': 'ChatGPT'}},
}
checked, check_lock, turns = {}, threading.Lock(), threading.BoundedSemaphore(3)

def ask_cli(*cmd):
    r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=15, env=ENV, stdin=subprocess.DEVNULL, cwd=tempfile.gettempdir())
    return r.returncode, r.stdout, r.stderr

def check(id):
    exe = shutil.which(id, path=ENV['PATH'])
    if not exe: return {'state': 'missing'}
    try:
        if id == 'claude':
            d = json.loads(ask_cli(exe, 'auth', 'status')[1])
            if not d.get('loggedIn'): return {'state': 'signed-out'}
            plan = d.get('subscriptionType') if d.get('authMethod') == 'claude.ai' else None
            return {'state': 'ready', 'exe': exe, 'plan': f'your {plan.title()} plan' if plan else 'your API account'}
        code, out, err = ask_cli(exe, 'login', 'status')
        if code: return {'state': 'signed-out'}
        have = {l.split()[0] for l in ask_cli(exe, 'features', 'list')[1].splitlines() if l.strip()}
        if not CODEX_MUST <= have: return {'state': 'unsupported'}
        return {'state': 'ready', 'exe': exe, 'off': sorted(CODEX_OFF & have), 'plan': 'your ChatGPT plan' if 'ChatGPT' in out + err else 'your API account'}
    except (OSError, subprocess.SubprocessError, ValueError, AttributeError): return {'state': 'unsupported'}

def agent(id):
    with check_lock:
        when, got = checked.get(id, (0, None))
        if not got or time.monotonic() - when > (120 if got['state'] == 'ready' else 8):
            got = check(id); checked[id] = (time.monotonic(), got)
        return got

def agents():
    return [{'id': id, 'name': a['name'], 'state': (s := agent(id))['state'], 'plan': s.get('plan')} for id, a in AGENTS.items()]

def agent_command(id, model, system, folder):
    a = agent(id)
    if id == 'claude':
        return [a['exe'], '-p', '--model', model, '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--safe-mode', '--disable-slash-commands',
                '--no-session-persistence', '--system-prompt', system, '--output-format', 'stream-json', '--verbose', '--include-partial-messages']
    off = [x for f in a['off'] for x in ('--disable', f)]
    return [a['exe'], 'exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '-s', 'read-only', *off,
            '-c', 'web_search="disabled"', '-c', 'approval_policy="never"', '-C', folder, '-']

def agent_event(id, d):
    """What one line of output means: ('text', words), ('error', message), ('end', None) or None."""
    kind = d.get('type')
    if id == 'claude':
        e = d.get('event') or {}
        if kind == 'stream_event' and e.get('type') == 'content_block_delta' and e['delta'].get('type') == 'text_delta': return 'text', e['delta']['text']
        if kind == 'result': return ('error', d.get('result') or 'Claude Code stopped with an error.') if d.get('is_error') else ('end', None)
        return None
    item = d.get('item') or {}
    if kind == 'item.completed' and item.get('type') == 'agent_message': return None if item.get('phase') == 'commentary' else ('text', item.get('text', ''))
    if kind in ('item.started', 'item.completed') and item.get('type') not in ('agent_message', 'reasoning', 'error'): return 'error', 'Codex tried to use a tool instead of answering, so Quire stopped it. Try asking again.'
    if kind == 'turn.failed': return 'error', (d.get('error') or {}).get('message') or 'Codex stopped with an error.'
    return ('end', None) if kind == 'turn.completed' else None

def conversation(messages):
    said = [(m['role'], str(m['content'])) for m in messages]
    system = '\n\n'.join(t for r, t in said if r == 'system')
    rest = [(r, t) for r, t in said if r in ('user', 'assistant')]
    if len(rest) == 1: return system, rest[0][1]
    return system, 'The conversation so far:\n\n' + '\n\n'.join(f"{'Reader' if r == 'user' else 'You'}: {t}" for r, t in rest) + '\n\nAnswer the last message from the reader. Write only the answer.'

def agent_answer(id, model, messages):
    """Yields ('text' | 'error', words) as they come, and None now and then so the caller can notice that the reader has left."""
    system, prompt = conversation(messages)
    system += '\n\nYou have no tools. Answer in plain text only.'
    if id == 'codex': prompt = f'{system}\n\n{prompt}'
    with tempfile.TemporaryDirectory(prefix='quire-') as folder:
        p = subprocess.Popen(agent_command(id, model, system, folder), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, cwd=folder, env=ENV, text=True, encoding='utf-8', errors='replace')
        lines = queue.Queue()
        def listen():
            for l in p.stdout: lines.put(l)
            lines.put(None)
        def tell():
            try: p.stdin.write(prompt); p.stdin.close()
            except OSError: pass
        for job in (listen, tell): threading.Thread(target=job, daemon=True).start()
        stop = time.monotonic() + 300
        try:
            while True:
                try: line = lines.get(timeout=1)
                except queue.Empty:
                    if time.monotonic() > stop: yield 'error', f"{AGENTS[id]['name']} took too long to answer."; return
                    yield None; continue
                if line is None: yield 'error', f"{AGENTS[id]['name']} stopped before it finished."; return
                try: got = agent_event(id, json.loads(line))
                except ValueError: continue
                if not got: continue
                if got[0] == 'end': return
                yield got
                if got[0] == 'error': return
        finally:
            p.kill(); p.wait()


# ---------- The Start bridge button (Mac) ----------
# A web page cannot start a program. It can open a link that belongs to an app, once the reader agrees, so --install makes a small app
# for quire-bridge: links. It ignores what the link says and only runs this file in Terminal, so a link from another page can do no more.
STARTER, SCHEME = Path.home() / 'Applications' / 'Quire Bridge.app', 'quire-bridge'
LSREGISTER = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister'

def command():
    me = str(Path(__file__).resolve())
    return f'py "{me}"' if os.name == 'nt' else f'python3 {shlex.quote(me)}'

def ours(app, scheme):
    try: return plistlib.loads((app / 'Contents' / 'Info.plist').read_bytes())['CFBundleURLTypes'][0]['CFBundleURLSchemes'] == [scheme]
    except (OSError, ValueError, KeyError, IndexError, TypeError): return False

def install(app=STARTER, scheme=SCHEME, run=None):
    if app.exists() and not ours(app, scheme): sys.exit(f'{app} is a different app, so nothing was changed.')
    files = {
        'MacOS/start': '#!/bin/sh\nexec /usr/bin/open -a Terminal "$(dirname "$0")/../Resources/Quire Bridge.command"\n',
        'Resources/Quire Bridge.command': f'#!/bin/sh\nclear\nexec {run or command()}\n',
    }
    for name, text in files.items():
        f = app / 'Contents' / name; f.parent.mkdir(parents=True, exist_ok=True); f.write_text(text); f.chmod(0o755)
    (app / 'Contents' / 'Info.plist').write_bytes(plistlib.dumps({
        'CFBundleIdentifier': f'io.github.myominnoo.{scheme}', 'CFBundleName': app.stem, 'CFBundleExecutable': 'start', 'CFBundlePackageType': 'APPL',
        'CFBundleShortVersionString': '1.0', 'CFBundleVersion': '1', 'LSUIElement': True,
        'CFBundleURLTypes': [{'CFBundleURLName': app.stem, 'CFBundleURLSchemes': [scheme]}]}))
    subprocess.run([LSREGISTER, '-f', str(app)], check=True)

def uninstall(app=STARTER, scheme=SCHEME):
    if not ours(app, scheme): return False
    subprocess.run([LSREGISTER, '-u', str(app)]); shutil.rmtree(app); return True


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
            if path == '/api/ai/agents': return self.json({'agents': agents()})
            if path.startswith('/api/ai/'): return self.proxy(path[len('/api/ai/'):], body)
            if path == '/api/hello': return self.json({'app': 'quire-bridge', 'id': self.store.get('id'), 'command': command(), 'starter': ours(STARTER, SCHEME)})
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

    # Claude Code and Codex, in the same form as the local AI servers.
    def agent(self, id, rest, body):
        a, name = agent(id), AGENTS[id]['name']
        if a['state'] != 'ready': return self.json({'error': f'{name} is not installed or not signed in.'}, 404)
        if rest == 'models': return self.json({'data': [{'id': m, 'name': n} for m, n in AGENTS[id]['models'].items()]})
        data = json.loads(body or b'')
        if data['model'] not in AGENTS[id]['models']: return self.json({'error': 'Unknown model.'}, 400)
        conversation(data['messages'])  # Finds a malformed request before the answer starts.
        if not turns.acquire(blocking=False): return self.json({'error': 'Three questions are already being answered. Wait for one to finish.'}, 429)
        answer = agent_answer(id, data['model'], data['messages'])
        try:
            self.head(200, 'text/event-stream')
            for got in answer:
                if got is None: self.wfile.write(b':\n\n')
                else: self.wfile.write(b'data: ' + json.dumps({'choices': [{'delta': {'content': got[1]}}]} if got[0] == 'text' else {'error': {'message': got[1]}}).encode() + b'\n\n')
                self.wfile.flush()
            self.wfile.write(b'data: [DONE]\n\n')
        finally: answer.close(); turns.release()

    def proxy(self, rest, body):
        port, _, rest = rest.partition('/v1/')
        if rest not in ('models', 'chat/completions'): return self.json({'error': 'Not found'}, 404)
        if port in AGENTS: return self.agent(port, rest, body)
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


def running(port):
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/api/hello', timeout=3) as r: return json.load(r).get('app') == 'quire-bridge'
    except (OSError, ValueError, AttributeError, http.client.HTTPException): return False

def report():
    say = {'ready': 'ready, uses {}', 'signed-out': 'found, but not signed in', 'missing': 'not found'}
    for a in agents(): print(f"{a['name']}: {say.get(a['state'], 'found, but this version does not work with Quire').format(a['plan'])}", flush=True)

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--stdio', action='store_true', help='speak MCP over stdio')
    ap.add_argument('--open', action='store_true', help='open Quire in the browser')
    ap.add_argument('--install', action='store_true', help='add a Start bridge button to Quire (Mac)')
    ap.add_argument('--uninstall', action='store_true', help='remove the Start bridge button')
    ap.add_argument('--port', type=int, default=8321)
    ap.add_argument('--ai', help='OpenAI-compatible address, e.g. http://127.0.0.1:1234/v1 (default: find Llama, Ollama and LM Studio)')
    ap.add_argument('--data', type=Path, default=Path.home() / '.quire' / 'bridge.sqlite3')
    o = ap.parse_args()
    if (o.install or o.uninstall) and sys.platform != 'darwin': sys.exit('The Start bridge button works on a Mac only.')
    if o.uninstall: print('Removed the Start bridge button.' if uninstall() else 'There was no Start bridge button to remove.'); return
    if o.install:
        try: install()
        except (OSError, subprocess.SubprocessError) as e: sys.exit(f'The Start bridge button could not be added ({e}).')
        print(f'Added the Start bridge button. It uses {STARTER}.', flush=True)
    Handler.store, Handler.ai = Store(o.data), o.ai and o.ai.rstrip('/')
    try: server = ThreadingHTTPServer(('127.0.0.1', o.port), Handler)
    except OSError as e:
        # Another bridge already serves the app; both share the same database.
        if not o.stdio and running(o.port):
            print(f'Quire is already running at http://localhost:{o.port}')
            if o.open: webbrowser.open(f'http://localhost:{o.port}/')
            return
        if not o.stdio: sys.exit(f'Port {o.port} is in use ({e}). Stop the other server or pass --port.')
        server = None
    if not o.stdio:
        print(f'Quire: http://localhost:{o.port}\nMCP:   http://localhost:{o.port}/mcp\nKeep this window open while you read. Press Control-C to stop.', flush=True)
        threading.Thread(target=report, daemon=True).start()
        if o.open: webbrowser.open(f'http://localhost:{o.port}/')
        try: server.serve_forever()
        except KeyboardInterrupt: return
    if server: threading.Thread(target=server.serve_forever, daemon=True).start()
    for line in sys.stdin:
        if not line.strip(): continue
        try: r = mcp(Handler.store, json.loads(line))
        except ValueError: r = {'jsonrpc': '2.0', 'id': None, 'error': {'code': -32700, 'message': 'Parse error'}}
        if r: print(json.dumps(r), flush=True)

if __name__ == '__main__': main()
