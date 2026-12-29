// Writes highlights and notes as Markdown, each with its chapter, page and location:
// an EPUB CFI (the standard address inside an EPUB), or the page of a PDF.
// left out of the reader's text, so not counted
const GONE = new Set(['script', 'iframe', 'object', 'embed', 'base', 'form', 'link', 'style']);
const PAGE = 1800; // characters in an estimated page

function scan(doc, body) {
  const w = doc.createTreeWalker(body, 5, n => n.nodeType === 1 && GONE.has(n.localName) ? 2 : 1),
    nodes = [],
    breaks = [];
  let n, at = 0;
  while ((n = w.nextNode())) {
    if (n.nodeType === 3 || n.nodeType === 4) {
      nodes.push({ n, at });
      at += n.data.length;
      continue;
    }
    const type = n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || n.getAttribute('epub:type') || '';
    if (/\bpagebreak\b/.test(type) || n.getAttribute('role') === 'doc-pagebreak') {
      const label = (
        n.getAttribute('title') || n.getAttribute('aria-label') || n.textContent || n.id.match(/\d+$/)?.[0] || ''
      )
        .replace(/^\s*page\s+/i, '')
        .trim();
      if (label) breaks.push({ at, label });
    }
  }
  return { doc, body, nodes, breaks, length: at };
}
// Where an element begins, counted in the reader's characters.
function start(part, id) {
  const el = part.doc.getElementById(id) || part.doc.getElementsByName?.(id)[0];
  if (!el) return 0;
  return part.nodes.find(x => el.compareDocumentPosition(x.n) & 4)?.at ?? part.length;
}
// CFI steps: elements are even numbers, the text between them odd.
function steps(part, offset) {
  const { n, at } = part.nodes.findLast(x => x.at <= offset);
  let chars = offset - at, step = 1;
  for (let p = n.previousSibling; p; p = p.previousSibling) {
    if (p.nodeType === 1) step += 2;
    else if (step === 1 && (p.nodeType === 3 || p.nodeType === 4)) chars += p.data.length;
  }
  const out = [`/${step}:${chars}`];
  for (
    let el = n.parentNode; el?.parentElement; el = el.parentElement
  ) out.unshift('/' + 2 * ([...el.parentElement.children].indexOf(el) + 1));
  return out;
}
function cfi(book, part, i, s, e) {
  const a = steps(part, s), b = steps(part, e - 1);
  let k = 0;
  b.push(b.pop().replace(/\d+$/, d => +d + 1));
  while (k < a.length - 1 && k < b.length - 1 && a[k] === b[k]) k++;
  return `epubcfi(${book.spineStep}/${2 * (book.spine[i].n + 1)}!${a.slice(0, k).join('')},${a.slice(k).join('')},${b.slice(k).join('')})`;
}

// Markers let Quire read a notes file back. HTML comments stay invisible in Markdown viewers.
export const HEAD = '<!-- quire-notes ', LOST = '## Not found in the book', REST = '<!-- Your own text below this line is kept. -->';
export const INTRO = 'Highlights and notes from Quire. You can edit the notes here.';
const escape = t => t.replace(/<(?=\\*!--)/g, '<\\');
export const unescape = t => t.replace(/<\\(?=\\*!--)/g, '<');
const KEYS = ['id', 'color', 'i', 's', 'e', 'created', 'updated', 'by', 'lost'];
const json = o => JSON.stringify(o).replaceAll('>', '\\u003e');

const known = new WeakMap();
const survey = book => {
  if (!known.has(book)) known.set(book, study(book));
  return known.get(book);
};
async function study(book) {
  const parts = [], before = [];
  let total = 0;
  for (const i of book.spine.keys()) {
    const { doc, body } = await book.source(i);
    parts.push(scan(doc, body));
    before.push(total);
    total += parts[i].length;
  }
  for (const p of await book.pageList()) if (
    p.index >= 0 && !parts[p.index].breaks.some(b => b.label === p.label)
  ) parts[p.index].breaks.push({ at: p.hash ? start(parts[p.index], p.hash) : 0, label: p.label });
  parts.forEach(p => p.breaks.sort((a, b) => a.at - b.at));
  const toc = book.toc.filter(t => t.index >= 0).map(t => ({ ...t, at: t.hash ? start(parts[t.index], t.hash) : 0 }));
  return {
    parts,
    before,
    total,
    toc,
    printed: parts.some(p => p.breaks.length),
    pages: Math.max(1, Math.ceil(total / PAGE))
  };
}

// With an id, writes a notes file that can be read back; without one, a plain copy.
export async function markdown(book, notes, { id, tail = '' } = {}) {
  if (book.fixed) return write(
    book,
    notes,
    id,
    tail,
    {
      placed: n => n.i != null,
      chapter: n => chapterOf(book, n.i),
      where: n =>
        `- Page ${book.pageName(n.i)}, ${Math.round((n.i + 1) / book.total * 100)}% through the book\n- Location: \`#page=${n.i + 1}\``
    }
  );
  const { parts, before, total, toc, printed, pages } = await survey(book);
  const chapter = n => toc.findLast(t => t.index < n.i || (t.index === n.i && t.at <= n.s))?.label || '';
  function page(n) {
    for (let i = n.i; i >= 0; i--) {
      const b = parts[i].breaks.findLast(b => i < n.i || b.at <= n.s);
      if (b) return `Page ${b.label}`;
    }
    return printed
      ? 'Before the first numbered page'
      : `Page ${Math.floor((before[n.i] + n.s) / PAGE) + 1} of ${pages} (estimated)`;
  }
  return write(
    book,
    notes,
    id,
    tail,
    {
      chapter,
      placed: n => n.i != null && parts[n.i]?.nodes.length && n.s < parts[n.i].length,
      where: n =>
        `- ${page(n)}, ${Math.round((before[n.i] + n.s) / total * 100)}% through the book\n- Location: \`${cfi(book, parts[n.i], n.i, n.s, Math.min(n.e, parts[n.i].length))}\``
    }
  );
}
// The latest contents entry up to a page.
const chapterOf = (book, i) =>
  book.toc.reduce((h, t) => t.index >= 0 && t.index <= i && (!h || t.index >= h.index) ? t : h, null)?.label || '';
function write(book, notes, id, tail, { placed: found, chapter, where }) {
  const line = t => t.replace(/\s+/g, ' ').trim();
  const out = id
    ? [`${HEAD}${json({ book: id, title: book.title, ...book.fixed && { type: 'pdf' } })} -->`, `# ${line(book.title)}`]
    : [`# ${line(book.title)}`];
  if (book.author) out.push(line(book.author));
  out.push(
    id
      ? INTRO
      : `${notes.length} ${notes.length === 1 ? 'highlight' : 'highlights'}, exported from Quire on ${new Date().toLocaleDateString('en-CA')}.`
  );
  let head = null;
  for (const n of notes.toSorted((a, b) => (a.i ?? 1e9) - (b.i ?? 1e9) || a.s - b.s)) {
    const placed = found(n), name = placed ? chapter(n) : LOST.slice(3);
    if (name !== head && name) out.push(`## ${line(name)}`);
    head = name;
    if (id) out.push(`<!-- quire ${json(Object.fromEntries(KEYS.filter(k => n[k] != null).map(k => [k, n[k]])))} -->`);
    out.push(`> ${line(n.quote)}`);
    if (n.note) out.push(id ? escape(n.note.trim()) : n.note.trim());
    if (id) out.push('<!-- /quire -->');
    if (placed) out.push(where(n));
  }
  if (id) out.push(REST);
  if (tail) out.push(tail);
  return out.join('\n\n') + '\n';
}
