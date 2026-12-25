// Minimal EPUB 2/3 parser. No dependencies: unzips with the browser's DecompressionStream.
const td = new TextDecoder();
export const resolve = (href, base) => {
  const u = new URL(href, 'http://epub/' + base.split('/').map(encodeURIComponent).join('/'));
  return { path: decodeURIComponent(u.pathname.slice(1)), hash: decodeURIComponent(u.hash.slice(1)), external: u.host !== 'epub' };
};
const byName = (node, name) => [...node.getElementsByTagNameNS('*', name)];

class Zip {
  constructor(buf) {
    const v = new DataView(buf);
    let e = buf.byteLength - 22;
    const stop = Math.max(0, e - 65535);
    while (e >= stop && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < stop || e < 0) throw new Error('This file is not a valid EPUB.');
    this.buf = buf; this.v = v; this.files = new Map();
    let p = v.getUint32(e + 16, true);
    for (let n = v.getUint16(e + 10, true); n > 0; n--) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('This EPUB is damaged.');
      const nl = v.getUint16(p + 28, true);
      const name = td.decode(new Uint8Array(buf, p + 46, nl));
      this.files.set(name, { method: v.getUint16(p + 10, true), csize: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) });
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
  }
  async blob(name, type = '') {
    const f = this.files.get(name);
    if (!f) return null;
    const start = f.at + 30 + this.v.getUint16(f.at + 26, true) + this.v.getUint16(f.at + 28, true);
    const raw = new Blob([new Uint8Array(this.buf, start, f.csize)], { type });
    if (f.method === 0) return raw;
    if (f.method !== 8) throw new Error('This EPUB uses an unsupported compression method.');
    const out = await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    return new Blob([out], { type });
  }
  async text(name) { const b = await this.blob(name); return b && b.text(); }
}

const parseXML = s => new DOMParser().parseFromString(s, 'application/xml');
function parseDoc(s) {
  // Named HTML entities are illegal in bare XML, so fall back to the HTML parser when XHTML fails.
  const d = new DOMParser().parseFromString(s, 'application/xhtml+xml');
  return d.getElementsByTagName('parsererror').length ? new DOMParser().parseFromString(s, 'text/html') : d;
}

export class Epub {
  static async open(blob) {
    const b = new Epub();
    b.zip = new Zip(await blob.arrayBuffer());
    b.urls = new Map();
    const enc = await b.zip.text('META-INF/encryption.xml');
    if (enc && byName(parseXML(enc), 'EncryptionMethod').some(m => !/obfuscation|RC$/i.test(m.getAttribute('Algorithm') || '')))
      throw new Error('This book is copy-protected (DRM), so it cannot be opened here.');
    const container = await b.zip.text('META-INF/container.xml');
    const root = container && byName(parseXML(container), 'rootfile')[0]?.getAttribute('full-path');
    const opfText = root && await b.zip.text(root);
    if (!opfText) throw new Error('This file is not a valid EPUB.');
    const opf = parseXML(opfText);
    const meta = n => byName(opf, n).map(x => x.textContent.trim()).filter(Boolean);
    b.title = meta('title')[0] || 'Untitled';
    b.author = meta('creator').join(', ');
    b.lang = meta('language')[0] || '';
    b.types = new Map();
    const items = new Map();
    for (const it of byName(opf, 'item')) {
      const x = { path: resolve(it.getAttribute('href'), root).path, type: it.getAttribute('media-type') || '', props: (it.getAttribute('properties') || '').split(/\s+/) };
      items.set(it.getAttribute('id'), x);
      b.types.set(x.path, x.type);
    }
    b.spine = byName(opf, 'itemref').map(r => items.get(r.getAttribute('idref'))).filter(x => x && b.zip.files.has(x.path))
      .map(x => ({ path: x.path, size: Math.max(1, b.zip.files.get(x.path).size) }));
    if (!b.spine.length) throw new Error('This EPUB has no readable chapters.');
    b.total = b.spine.reduce((s, x) => s + x.size, 0);
    const all = [...items.values()];
    const coverId = byName(opf, 'meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content');
    const cover = all.find(x => x.props.includes('cover-image')) || items.get(coverId);
    b.coverItem = cover?.type.startsWith('image/') ? cover : null;
    const nav = all.find(x => x.props.includes('nav'));
    const ncx = items.get(byName(opf, 'spine')[0]?.getAttribute('toc')) || all.find(x => x.type === 'application/x-dtbncx+xml');
    b.toc = (nav && await b.readNav(nav.path)) || [];
    if (!b.toc.length && ncx) b.toc = await b.readNcx(ncx.path);
    if (!b.toc.length) b.toc = b.spine.map((_, i) => ({ label: `Section ${i + 1}`, index: i, hash: '', depth: 0 }));
    return b;
  }
  cover() { return this.coverItem ? this.zip.blob(this.coverItem.path, this.coverItem.type) : null; }
  indexOf(path) { return this.spine.findIndex(s => s.path === path); }
  entry(label, href, base, depth) {
    const r = href ? resolve(href, base) : { path: '', hash: '' };
    return { label: label.replace(/\s+/g, ' ').trim() || 'Untitled', index: this.indexOf(r.path), hash: r.hash, depth };
  }
  async readNav(path) {
    const text = await this.zip.text(path);
    if (!text) return [];
    const navs = byName(parseDoc(text), 'nav');
    const isToc = n => [...n.attributes].some(a => /(^|:)type$/.test(a.name) && /\btoc\b/.test(a.value));
    const nav = navs.find(isToc) || navs[0], out = [];
    const kids = (n, name) => [...n.children].filter(c => c.localName === name);
    const walk = (ol, depth) => kids(ol, 'li').forEach(li => {
      const a = kids(li, 'a')[0] || kids(li, 'span')[0];
      if (a) out.push(this.entry(a.textContent, a.getAttribute('href'), path, depth));
      kids(li, 'ol').forEach(o => walk(o, depth + 1));
    });
    if (nav) kids(nav, 'ol').forEach(o => walk(o, 0));
    return out;
  }
  async readNcx(path) {
    const text = await this.zip.text(path);
    if (!text) return [];
    const out = [];
    const walk = (n, depth) => [...n.children].filter(c => c.localName === 'navPoint').forEach(p => {
      const kid = name => [...p.children].find(c => c.localName === name);
      out.push(this.entry(kid('navLabel')?.textContent || '', kid('content')?.getAttribute('src'), path, depth));
      walk(p, depth + 1);
    });
    const map = byName(parseXML(text), 'navMap')[0];
    if (map) walk(map, 0);
    return out;
  }
  async url(path) {
    if (!this.urls.has(path)) this.urls.set(path, this.zip.blob(path, this.types.get(path) || '').then(b => b ? URL.createObjectURL(b) : ''));
    return this.urls.get(path);
  }
  async css(text, base, seen = new Set()) {
    const swap = async (s, re, fn) => {
      const hits = [...s.matchAll(re)], vals = await Promise.all(hits.map(fn));
      let i = 0; return s.replace(re, () => vals[i++]);
    };
    text = await swap(text, /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?[^;]*;/g, async m => {
      const r = resolve(m[1], base);
      if (r.external || seen.has(r.path)) return '';
      return this.css(await this.zip.text(r.path) || '', r.path, new Set([...seen, r.path]));
    });
    return swap(text, /url\(\s*(["']?)(.*?)\1\s*\)/g, async m => {
      if (/^(data:|blob:|#)/.test(m[2])) return m[0];
      const r = resolve(m[2], base);
      return `url("${r.external ? '' : await this.url(r.path)}")`;
    });
  }
  // Returns { css, body } with every resource pointing at a local blob.
  async chapter(i) {
    const path = this.spine[i].path;
    const doc = parseDoc(await this.zip.text(path));
    byName(doc, 'script').concat(['iframe', 'object', 'embed', 'base', 'form'].flatMap(n => byName(doc, n))).forEach(n => n.remove());
    let css = '';
    for (const n of [...doc.querySelectorAll('link, style')]) {
      if (n.localName === 'style') css += await this.css(n.textContent, path) + '\n';
      else if (/stylesheet/i.test(n.getAttribute('rel') || '') && !/alternate/i.test(n.getAttribute('rel'))) {
        const r = resolve(n.getAttribute('href') || '', path);
        if (!r.external) css += await this.css(await this.zip.text(r.path) || '', r.path) + '\n';
      }
      n.remove();
    }
    const body = doc.body || byName(doc, 'body')[0] || doc.documentElement;
    await Promise.all([body, ...body.querySelectorAll('*')].map(async el => {
      for (const a of [...el.attributes]) {
        if (/^on/i.test(a.name)) el.removeAttribute(a.name);
        else if (a.name === 'srcset') el.removeAttribute(a.name);
        else if (a.name === 'style' && /url\(/.test(a.value)) el.setAttribute('style', await this.css(a.value, path));
        else if ((a.localName === 'src' || a.name === 'poster' || (a.localName === 'href' && el.localName === 'image')) && !/^data:/.test(a.value)) {
          const r = resolve(a.value, path);
          a.value = r.external ? '' : await this.url(r.path);
        }
      }
    }));
    return { css, body, path };
  }
  close() { this.urls.forEach(p => p.then(u => u && URL.revokeObjectURL(u))); this.urls.clear(); }
}
