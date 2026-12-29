// Works out "Author - Title" from a file's name and the book's own details. Nothing here asks an AI or the internet.
import { stemOf, nameOf } from './disk.js';
const SOURCE = /z-?library\S*|z-lib\S*|1lib\S*|libgen\S*|annas?[- ]archive\S*|pdfdrive\S*/gi;
export const words = t =>
  new Set(
    String(t || '')
      .toLowerCase()
      .normalize('NFC')
      .split(/[^\p{L}\p{M}\p{N}]+/u)
      .filter(x => [...x].length > 2 || /^\d+$/.test(x))
  );
export const safe = t =>
  t.replace(/[\\/:*?"<>|\u0000-\u001f_]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 170).trim();
export const cleanText = t =>
  String(t || '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(SOURCE, ' ')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[\s,;.–—-]+$/, '')
    .trim();
export const noEdition = t =>
  t.replace(
    /[\s,;:(–-]*\b((\d+(st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|revised|updated|expanded|new|international|global)\s+)?(edition|ed\.)(\s+\d{4})?\)?\s*$/i,
    ''
  ).trim()
    || t;
const EMPTY = /^(author|title|name|unknown( author)?|various|anonymous|none|n\/?a|book|untitled|calibre|user|admin|owner)$/i;
export const blank = t => !t || EMPTY.test(t.trim());
// "Kahneman, Daniel" becomes "Daniel Kahneman"; "A. Smith, B. Jones and others" becomes "A. Smith".
export function firstAuthor(t) {
  const parts = String(t || '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\bet\.? al\.?|\betc\.?/gi, ' ')
    .split(/\s*[;&|/]\s*|\s+and\s+|\s+with\s+/i)[0].replace(/\s+/g, ' ')
    .trim()
    .split(',')
    .map(x => x.trim())
    .filter(Boolean);
  const one = parts.length >= 2 && !parts[0].includes(' ') && !/\s\S+\s/.test(parts[1]) && parts.length === 2
    ? `${parts[1]} ${parts[0]}`
    : parts[0] || '';
  return blank(one) || one.length > 60 || !/\p{L}{2}/u.test(one) ? '' : one;
}
// At least two real words, or one in a script without spaces; not a code such as 2ca15c7e-en or a web address slug.
export function sensible(t) {
  t = cleanText(t);
  if (blank(t)) return false;
  if (/^[0-9a-f-]{8,}([\s-]+[a-z]{2})?$/i.test(t.replace(/\s+/g, '')) && /\d/.test(t)) return false;
  if (/^[a-z\d]+(-[a-z\d]+){2,}$/.test(t)) return false;
  if (/[\u0e00-\u109f\u1780-\u17ff\u3040-\u9fff\uac00-\ud7af]{4}/.test(t)) return true;
  return t.split(/[\s\-.,:]+/).filter(w => /^[\p{L}\p{M}'’]{3,}$/u.test(w)).length >= 2;
}
// The share of words two texts have in common, from 0 to 1.
export function alike(a, b) {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return 2 * n / (x.size + y.size);
}
const shares = (a, b) => {
  const y = words(b);
  return [...words(a)].some(w => y.has(w));
};
// True when an answer can be found in the text it should come from.
export function grounded(answer, source) {
  const flat = t => t.normalize('NFC').toLowerCase().replace(/[\s\p{P}]+/gu, ''), a = flat(answer), s = flat(source);
  if (a.length > 3 && s.includes(a)) return true;
  const w = [...words(answer)], y = words(source);
  return w.length > 0 && w.filter(x => y.has(x)).length / w.length >= .75;
}
const person = t => {
  const w = t.split(' ');
  return w.length <= 4
    && t.length <= 45
    && !/\d/.test(t)
    && w.every(x => /^[\p{Lu}\p{Lo}]/u.test(x) || /^(de|van|von|der|la|le|bin|ibn|al|da|di|du)$/i.test(x));
};

// { author, title, tidy, clear }. tidy: the file's name already follows the pattern. clear: the title makes sense.
export function guess(path, inside = {}) {
  const raw = stemOf(nameOf(path)),
    stem = raw.replace(/\s+copy( \d+)?$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim(),
    own = {
      title: (sensible(inside.title) || firstAuthor(inside.author) && /^\p{L}{3,}$/u.test(inside.title || ''))
        && inside.title !== raw
        ? cleanText(inside.title)
        : '',
      author: firstAuthor(inside.author)
    };
  const cut = stem.match(/^(.+?)\s+[-–—]\s+(.+)$/), out = { author: '', title: '', tidy: false };
  if (cut) {
    const [, a, b] = cut,
      both = own.title && [...words(a), ...words(b)].every(w => words(own.title).has(w)),
      swapped = own.author && shares(own.author, b) && !shares(own.author, a);
    if (both && !(own.author && shares(own.author, a))) out.title = '';
    else if (swapped && words(b).size <= 5) Object.assign(out, { author: own.author, title: a });
    else if ((own.author && shares(own.author, a)) || person(firstAuthor(a)) && !(own.title && alike(own.title, a) > .6)) Object.assign(
      out,
      {
        author: own.author && shares(own.author, a) && !person(a) ? own.author : firstAuthor(a),
        title: b,
        tidy: firstAuthor(a) === a
      }
    );
  }
  if (!out.title) {
    const inBrackets = [...stem.matchAll(/\(([^)]*)\)/g)].map(m => m[1])
      .filter(t => !/edition|^\d|librar|z-?lib|1lib|volume|vol\b/i.test(t))
      .map(firstAuthor)
      .filter(a => a && person(a));
    Object.assign(out, { title: stem, author: own.author || inBrackets.at(-1) || '' });
  }
  const said = cleanText(out.title) || cleanText(stem), junk = said !== out.title;
  out.title = said;
  if (!sensible(said) && own.title) {
    out.title = own.title;
    out.tidy = false;
    out.inside = true;
  }
  // The book's own title is usually the fuller and better written one, when the file name is a shorter form of it.
  if (
    own.title
      && !out.tidy
      && own.title !== said
      && [...words(said)].length
      && [...words(said)].every(w => words(own.title).has(w))
  ) {
    out.title = own.title;
    out.inside = true;
  }
  // One word is enough when something else confirms it, such as an author.
  out.clear = sensible(out.title) || !!out.author && /^[\p{L}\p{M}'’]{3,}$/u.test(out.title) && !blank(out.title);
  if (junk || raw !== stem || !out.author) out.tidy = false;
  if (!out.tidy) out.title = noEdition(out.title);
  return out;
}
export const fileName = (author, title, ext) => safe([author, title].filter(Boolean).join(' - ')) + ext;
