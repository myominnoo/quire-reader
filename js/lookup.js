// Look up: opens a selected word in an online dictionary, in a small window beside the book. Only that word is sent, and only
// when the reader asks. The same window is used again for the next word.
import { $, $$ } from './dom.js';
import * as prefs from './prefs.js';
const USUAL = { on: true, url: 'https://myordbok.com/definition?q=%s' };
// A word or a short phrase, without the marks around it. A sentence is not something a dictionary has.
function wordOf(quote) {
  const t = quote.replace(/\u00ad/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}]+$/gu, '');
  return t.length <= 60 && t.split(' ').length <= 4 ? t : '';
}
function usable(url) {
  try { return url.includes('%s') && new URL(url.replace('%s', 'word')).protocol === 'https:'; } catch { return false; }
}

export function initLookup({ toast }) {
  const conf = { ...USUAL, ...prefs.get('lookup', {}) }, b = $('#mark-look'), box = $('#look-url');
  let now = '';
  const site = () => new URL(conf.url.replace('%s', '')).hostname.replace(/^www\./, '');
  function draw() {
    b.hidden = !conf.on || !now;
    b.title = `Look up “${now}” on ${site()} (D)`;
    $('#look-row').hidden = !conf.on;
    $$('#look-on button').forEach(x => x.setAttribute('aria-pressed', x.value === String(conf.on)));
    if (document.activeElement !== box) box.value = conf.url;
  }
  const keep = change => {
    Object.assign(conf, change);
    prefs.save('lookup', conf);
    draw();
  };
  prefs.on('lookup', v => {
    if (usable(v.url)) Object.assign(conf, v);
    draw();
  });
  if (!usable(conf.url)) conf.url = USUAL.url;
  b.onclick = () => {
    const w = 460, h = Math.min(760, screen.availHeight), x = Math.max(0, screenX + outerWidth - w), y = screenY + 60;
    const win = open(
      conf.url.replace('%s', () => encodeURIComponent(now)),
      'quire-lookup',
      `popup,width=${w},height=${h},left=${x},top=${y}`
    );
    if (win) win.focus();
    else toast('The browser blocked the dictionary window. Allow pop-ups for Quire, then try again.');
  };
  $('#look-on').onclick = e => {
    const x = e.target.closest('button');
    if (x) keep({ on: x.value === 'true' });
  };
  box.onchange = () => {
    const url = box.value.trim() || USUAL.url, ok = usable(url);
    $('#look-bad').hidden = ok;
    box.setAttribute('aria-invalid', !ok);
    if (ok) {
      box.value = url;
      keep({ url });
    }
  };
  draw();
  return { show: a => {
    now = a ? wordOf(a.quote) : '';
    draw();
  } };
}
