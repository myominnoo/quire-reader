// A PDF as a book: every page is one part. Mozilla's PDF.js reads the file; it is only loaded once a PDF is opened.
const LIB = new URL('../lib/pdfjs-6.5.438/', import.meta.url).href;
let lib, worker;
async function engine() {
  try { lib ??= await import(LIB + 'pdf.min.mjs'); } catch (e) {
    console.error(e);
    throw new Error('The PDF viewer could not be loaded. Check your connection, then reload.');
  }
  lib.GlobalWorkerOptions.workerSrc = LIB + 'pdf.worker.min.mjs';
  if (!worker || worker.destroyed) worker = new lib.PDFWorker();
  return lib;
}
export const textLayer = options => new lib.TextLayer(options);

// Titles that programs fill in by themselves say less than the file's own name.
const JUNK = /^(microsoft (word|powerpoint|excel|publisher)\b.*|untitled.*|document\d*|slide \d+|powerpoint presentation|title|none|[\d\s._-]*|.*\.(docx?|rtf|odt|pptx?|xlsx?|indd|qxd|qxp|tex|dvi|ps|pdf|pages|html?|cdr|ai|fm|p65))$/i;
const neat = s => typeof s === 'string' ? s.replace(/\0/g, '').replace(/\s+/g, ' ').trim() : '';

/* Text. A page is one string: its pieces in reading order, with a line break after each line. */
const pageString = items =>
  items.filter(t => t.str !== undefined).map(t => t.str + (t.hasEOL ? '\n' : '')).join('');
// What a reader would write down: lines joined, and words split at a line's end made whole.
export const tidy = t =>
  t.replace(/(\p{L})[-\u00ad\u2010]\s*\n\s*(?=\p{Ll})/gu, '$1')
    .replace(/([\u3000-\u9fff\uff00-\uffef])\n(?=[\u3000-\u9fff\uff00-\uffef])/g, '$1')
    .replace(/[\ufb50-\ufdff\ufe70-\ufefc]+/g, s => s.normalize('NFKC'))
    .replace(/\s+/g, ' ')
    .trim();

// A PDF has no paragraphs, only lines at positions. Finds them by spacing, indents, letter size and columns.
function paragraphs(items) {
  const lines = [];
  let at = 0, now = null;
  for (const t of items) {
    if (t.str === undefined) continue;
    const size = Math.hypot(t.transform[2], t.transform[3]) || t.height, x = t.transform[4], y = t.transform[5];
    if (t.str.trim()) {
      now ??= { s: at, x, right: x, y, size: 0, sizes: new Map() };
      now.right = Math.max(now.right, x + t.width);
      now.x = Math.min(now.x, x);
      now.sizes.set(size, (now.sizes.get(size) || 0) + t.str.length);
    }
    at += t.str.length + (t.hasEOL ? 1 : 0);
    if (t.hasEOL && now) {
      lines.push(now);
      now.e = at;
      now = null;
    }
  }
  if (now) {
    now.e = at;
    lines.push(now);
  }
  const text = pageString(items);
  for (const l of lines) {
    l.size = [...l.sizes].sort((a, b) => b[1] - a[1])[0][0];
    l.text = text.slice(l.s, l.e).trim();
  }
  const steps = lines.slice(1)
    .map((l, k) => (lines[k].y - l.y) / l.size)
    .filter(d => d > .8 && d < 3)
    .sort((a, b) => a - b),
    usual = steps[steps.length >> 1] || 1.3;
  const out = [];
  let left = 0, right = 0;
  lines.forEach((l, k) => {
    const p = lines[k - 1],
      drop = p && (p.y - l.y) / Math.max(l.size, p.size),
      ended = p && /[.!?:\u3002\uff01\uff1f]["'\u201d\u2019)\]\d]*$/.test(p.text);
    let fresh = !p;
    if (p && Math.abs(drop) < .7) fresh = l.x - p.right > 3 * l.size; // still the same line, unless far apart
    else if (p && drop < 0) fresh = ended || !/^[\p{Ll}\d(]/u.test(l.text); // on to the next column
    else if (p) fresh = drop > usual * 1.3
      || p.s === out.at(-1)[0]
        && p.right - p.x < .6 * (l.right - l.x)
        && /^\p{Lu}/u.test(l.text) // a short heading || Math.abs(l.size - p.size) > .12 * p.size
      || /^([\u2022\u25aa\u25e6\u25cf\u2013\u2014-]\s|\(?\d{1,3}[.)]\s)/.test(l.text)
      || ended && (l.x - left > .7 * l.size || right - p.right > 2 * l.size);
    if (fresh) {
      out.push([l.s, l.e]);
      left = l.x;
      right = l.right;
    } else {
      out.at(-1)[1] = l.e;
      if (drop < 0) left = l.x;
      left = Math.min(left, l.x);
      right = Math.max(right, l.right);
    }
  });
  return out;
}
// Spacing, hyphens and quote style vary between a quotation and the page, so none of them count.
function bare(s) {
  let text = '';
  const map = [];
  for (let k = 0; k < s.length; k++) {
    if (/[\s\-\u00ad\u2010\u2011]/.test(s[k])) continue;
    const c = /[\u2018\u2019]/.test(s[k])
      ? "'"
      : /[\u201c\u201d]/.test(s[k])
      ? '"'
      : /[\ufb50-\ufdff\ufe70-\ufefc]/.test(s[k])
      ? s[k].normalize('NFKC')
      : s[k];
    text += c;
    for (const _ of c.split('')) map.push(k);
  }
  return { text, map };
}

export class Pdf {
  fixed = true;
  static async open(blob, name, metaOnly) {
    const m = await engine(), b = new Pdf();
    // Reads only the parts of the file it needs, so a large book opens quickly.
    const range = new m.PDFDataRangeTransport(blob.size, new Uint8Array(await blob.slice(0, 1 << 16).arrayBuffer()));
    let lost;
    const gone = new Promise((_, no) => lost = no);
    gone.catch(() => {});
    range.requestDataRange = (from, to) => blob.slice(from, to).arrayBuffer().then(
      a => range.onDataRange(from, new Uint8Array(a)),
      e => {
        console.error(e);
        lost(new Error('This file could not be read. It may have moved.'));
      }
    );
    b.task = m.getDocument({
      range,
      worker,
      rangeChunkSize: 1 << 18,
      disableAutoFetch: true,
      disableStream: true,
      enableXfa: false,
      verbosity: 0,
      cMapUrl: LIB + 'cmaps/',
      standardFontDataUrl: LIB + 'standard_fonts/',
      wasmUrl: LIB + 'wasm/',
      iccUrl: LIB + 'iccs/'
    });
    try { b.doc = await Promise.race([b.task.promise, gone]); } catch (e) {
      b.close();
      if (e.name === 'PasswordException') throw new Error(
        'This PDF is locked with a password, so it cannot be opened here.'
      );
      if (e.name === 'InvalidPDFException') throw new Error('This PDF is damaged and cannot be opened.');
      throw e;
    }
    const { info = {}, metadata } = await b.doc.getMetadata().catch(() => ({}));
    const title = [metadata?.get('dc:title'), info.Title].map(neat).find(t => t.length > 2 && !JUNK.test(t));
    b.title = title || neat(name.replace(/\.pdf$/i, '').replace(/_/g, ' ')) || 'Untitled';
    b.author = [
      [metadata?.get('dc:creator')].flat().map(neat).filter(Boolean).join(', '),
      neat(info.Author)
    ].find(a => a && !/^(user|admin(istrator)?|owner|unknown|author|none|anonymous)$/i.test(a)) || '';
    b.lang = /^[a-z]{2,3}(-[a-z\d]+)*$/i.test(info.Language || '') ? info.Language : '';
    if (metaOnly) return b;
    b.spine = Array.from({ length: b.doc.numPages }, (_, n) => ({ path: `page-${n + 1}`, n, size: 1 }));
    b.total = b.spine.length;
    b.sheets = new Map();
    const labels = await b.doc.getPageLabels().catch(() => null);
    b.labels = labels?.some((l, i) => l && l !== String(i + 1)) ? labels : null;
    b.toc = await b.outline().catch(e => {
      console.error(e);
      return [];
    });
    return b;
  }
  // Drawn as if for print, which also works while the window is hidden.
  async cover() {
    const page = await this.doc.getPage(1),
      one = page.getViewport({ scale: 1 }),
      viewport = page.getViewport({ scale: Math.min(360 / one.width, 720 / one.height) });
    let canvas = Object.assign(
      document.createElement('canvas'),
      { width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) }
    );
    try {
      await page.render({ canvas, viewport, intent: 'print' }).promise;
      // A wide page, like a slide, sits whole on a cover of its own colour.
      if (canvas.width > canvas.height * .85) {
        const wide = canvas,
          c = (canvas = Object.assign(document.createElement('canvas'), { width: 360, height: 540 })).getContext('2d'),
          high = 360 * wide.height / wide.width;
        c.fillStyle = `rgb(${wide.getContext('2d').getImageData(2, 2, 1, 1).data.slice(0, 3).join()})`;
        c.fillRect(0, 0, 360, 540);
        c.drawImage(wide, 0, (540 - high) / 2, 360, high);
        wide.width = 0;
      }
      return await new Promise(ok => canvas.toBlob(ok, 'image/webp', .85));
    } catch (e) {
      console.error(e);
      return null;
    } finally {
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
  }
  async outline() {
    const out = [], jobs = [];
    const walk = (list, depth) => list.forEach(t => {
      const entry = { label: neat(t.title) || 'Untitled', index: -1, hash: '', depth };
      out.push(entry);
      if (t.dest) jobs.push(this.target(t.dest).then(i => { entry.index = i; }));
      if (depth < 8) walk(t.items || [], depth + 1);
    });
    walk(await this.doc.getOutline() || [], 0);
    await Promise.all(jobs);
    return out;
  }
  // The page a link or contents entry leads to, or -1.
  async target(dest) {
    try {
      const to = typeof dest === 'string' ? await this.doc.getDestination(dest) : dest, page = to?.[0];
      const i = Number.isInteger(page) ? page : page ? await this.doc.getPageIndex(page) : -1;
      return i < this.spine.length ? i : -1;
    } catch { return -1; }
  }
  async read(i) {
    const page = await this.doc.getPage(i + 1), content = await page.getTextContent();
    return { page, content, text: pageString(content.items) };
  }
  // A page ready to show. The last few are kept.
  sheet(i) {
    let s = this.sheets.get(i);
    this.sheets.delete(i);
    s ??= this.read(i).then(r => ({ ...r, blocks: paragraphs(r.content.items) }));
    s.catch(() => this.sheets.delete(i));
    this.sheets.set(i, s);
    if (this.sheets.size > 12) this.sheets.delete(this.sheets.keys().next().value);
    return s;
  }
  async links(page) {
    return (await page.getAnnotations()).filter(a => a.subtype === 'Link' && (a.url || a.dest));
  }
  async text(i) { return (await this.read(i)).text; }
  // The page's printed number, when the PDF gives one.
  pageName(i) {
    const l = this.labels?.[i];
    return l && l !== String(i + 1) ? `${l} (${i + 1} of ${this.total})` : `${i + 1} of ${this.total}`;
  }
  // Finds a quotation. Returns { i, s, e } or null.
  async find(quote, near = 0) {
    const want = bare(quote).text;
    if (!want) return null;
    for (const i of [near, ...this.spine.keys()].filter((x, k) => x < this.total && (!k || x !== near))) {
      const { text, map } = bare(await this.text(i)), at = text.indexOf(want);
      if (at >= 0) return { i, s: map[at], e: map[at + want.length - 1] + 1 };
    }
    return null;
  }
  close() {
    this.sheets?.clear();
    this.task?.destroy().catch(() => {});
  }
}
