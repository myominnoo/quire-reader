// One reader for the rest of the app: EPUBs go to the flowing page (reader.js), PDFs to the fixed one (pages.js).
import { Reader } from './reader.js';
import { Pages } from './pages.js';
export function viewer(stage) {
  const flowing = new Reader(stage), fixed = new Pages(stage), both = [flowing, fixed];
  let now = flowing;
  const own = {
    addEventListener: (...a) => both.forEach(v => v.addEventListener(...a)),
    open: (book, ...rest) => {
      const next = book.fixed ? fixed : flowing;
      if (next !== now) {
        now.retire();
        now = next;
      }
      return now.open(book, ...rest);
    },
  };
  return new Proxy(own, {
    get: (_, k) => {
      if (k in own) return own[k];
      const v = now[k];
      return typeof v === 'function' ? v.bind(now) : v;
    },
    set: (_, k, v) => {
      if (k === 'marking' || k === 'locked') both.forEach(b => { b[k] = v; });
      else now[k] = v;
      return true;
    },
  });
}
