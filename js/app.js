import { openBook as open, MIME } from './book.js';
import { viewer } from './view.js';
import { ZOOM } from './pages.js';
import * as store from './store.js';
import * as shelf from './shelf.js';
import * as prefs from './prefs.js';
import { flush } from './vault.js';
import { initFolder } from './folder.js';
import { initLibrary } from './library.js';
import { initNotes } from './annotate.js';
import { initChat } from './chat.js';
import { initOrganise } from './organise.js';
import { initEdit } from './edit.js';
import { swap, shift, glide } from './motion.js';
import { mac, mod, named } from './shortcuts.js';
import { initSettings } from './settings.js';
import { initLock } from './lock.js';
import * as sky from './sky.js';
import { initTime } from './timepage.js';
import { initFocus } from './focus.js';
import * as time from './time.js';
import { place } from './steps.js';
import { initLookup } from './lookup.js';
import { initBridge, sharePage, sync } from './bridge.js';

const $ = s => document.querySelector(s), root = document.documentElement;
const FACES = {
  book: ['As published', 'inherit'],
  serif: ['Old style', '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",serif'],
  georgia: ['Georgia', 'Georgia,serif'],
  times: ['Times', '"Times New Roman",Times,serif'],
  sans: ['Sans', 'system-ui,sans-serif'],
  verdana: ['Verdana', 'Verdana,Geneva,sans-serif'],
};
const system = matchMedia('(prefers-color-scheme:dark)');
const settings = { theme: 'auto', when: 'both', from: '20:00', to: '07:00', view: 'single', font: 'serif', size: 19, leading: 1.6, margin: 'on', fit: 'page', zoom: 1, turn: 'turn', scroll: 'off', edge: 'normal' };
// Before there was Auto, every change saved the light as well, chosen or not. One that only matched the computer becomes Auto.
const older = v => v && !v.when && v.theme === (system.matches ? 'dark' : 'light') ? { ...v, theme: 'auto' } : v;
Object.assign(settings, older(prefs.get('reading', {})));
prefs.on('reading', v => { Object.assign(settings, older(v)); showSettings(); if (book) reader.apply(full()); });
// The light on the page now: the one chosen, or the one that Auto gives.
const shown = () => settings.theme === 'auto' ? sky.night(settings, system.matches) ? 'dark' : 'light' : settings.theme;
const full = () => ({ ...settings, theme: shown(), stack: (FACES[settings.font] || FACES.serif)[1] });

const reader = viewer($('#stage'));
let book, bookId, marked, back, wanted, opening = 0, started = false;

let tt;
// act: an optional { label, run } shown as a button, such as Undo.
function toast(msg, act) {
  const t = $('#toast'), b = t.querySelector('button'); t.querySelector('span').textContent = msg; b.hidden = !act; if (act) { b.textContent = act.label; b.onclick = () => { t.hidden = true; act.run(); }; }
  // Above an open window too, such as Settings.
  t.popover = null; if (document.querySelector('dialog[open]')) { t.popover = 'manual'; t.hidden = false; t.showPopover(); }
  t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, act ? 9000 : 5000);
}

/* Settings */
for (const [k, [name, stack]] of Object.entries(FACES)) {
  document.querySelectorAll('.faces').forEach(g => { const b = document.createElement('button'); b.value = k; b.textContent = name; b.style.fontFamily = stack; g.append(b); });
}
// The button goes round Day, Sepia, Night and Auto. From Auto it goes to the light after the one on the page, so every press shows.
const turned = () => { const all = ['light', 'sepia', 'dark', 'auto'], now = settings.theme === 'auto' ? shown() : settings.theme; return all[(all.indexOf(now) + 1) % (settings.theme === 'auto' ? 3 : 4)]; };
function autoSay() {
  $('#auto-light').hidden = settings.theme !== 'auto'; $('#auto-times').hidden = settings.when !== 'times'; if (settings.theme !== 'auto') return;
  document.querySelectorAll('[data-time]').forEach(i => { if (i !== document.activeElement) i.value = settings[i.dataset.time]; });
  const at = sky.here(), n = sky.next(Date.now(), at), sun = n ? `${n.rise ? 'Sunrise' : 'Sunset'} is at about ${new Date(n.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : 'The sun does not rise or set today', from = at.name ? `, worked out from your time zone (${at.name}).` : ', worked out from your clock.';
  $('#auto-say').textContent = { both: `Night while your computer is set to dark, and from sunset to sunrise. ${sun}${from}`, system: 'Follows the light or dark setting of your computer.', sunset: `Night from sunset to sunrise. ${sun}${from}`, times: 'Night between these times, and Day the rest of the time.' }[settings.when];
}
function showSettings() {
  root.dataset.theme = shown(); root.dataset.mode = settings.theme; autoSay();
  $('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--desk').trim();
  const NAMES = { auto: 'Auto', light: 'Day', sepia: 'Sepia', dark: 'Night' }, next = `${NAMES[settings.theme]}. Change to ${NAMES[turned()]}`;
  document.querySelectorAll('[data-light]').forEach(b => { b.title = `${next} (L)`; b.setAttribute('aria-label', next); });
  document.querySelectorAll('[data-set] button').forEach(b => b.setAttribute('aria-pressed', String(settings[b.parentElement.dataset.set]) === b.value));
  document.querySelectorAll('[data-range]').forEach(r => place(r, settings[r.dataset.range]));
  document.querySelectorAll('[data-out]').forEach(o => { const v = settings[o.dataset.out]; o.textContent = o.dataset.out === 'leading' ? v.toFixed(1) : v; });
  Object.assign($('#set-sample').style, { fontFamily: settings.font === 'book' ? 'var(--serif)' : full().stack, fontSize: settings.size + 'px', lineHeight: settings.leading });
  { const z = $('#zoom'); z.value = Math.log(settings.zoom) / Math.log(ZOOM); z.style.setProperty('--at', z.value); const now = Math.round(settings.zoom * 100) + '%'; $('#zoom-out').textContent = $('#b-zoom span').textContent = now; z.setAttribute('aria-valuetext', now); $('#b-zoom').setAttribute('aria-label', `Zoom, ${now}`); $('#zoom-less').disabled = settings.zoom <= 1; $('#zoom-more').disabled = settings.zoom >= ZOOM; }
  $('#reader').classList.toggle('double', settings.view === 'double'); $('#reader').classList.toggle('scrolls', settings.scroll === 'on');
}
function set(change) {
  Object.assign(settings, change);
  prefs.save('reading', settings);
  showSettings();
  if (book) reader.apply(full());
}
// Larger or smaller: the text of an EPUB, or the page of a PDF. No direction means back to the usual size.
const STEPS = [1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, ZOOM];
const zoomBy = d => d > 0 ? STEPS.find(z => z > settings.zoom) || ZOOM : STEPS.findLast(z => z < settings.zoom) || 1;
const resize = d => set(book?.fixed ? d ? { zoom: zoomBy(d) } : { zoom: 1, fit: 'page' } : { size: d ? Math.max(12, Math.min(36, settings.size + d)) : 19 });
document.querySelectorAll('[data-set]').forEach(g => g.onclick = e => { const b = e.target.closest('button'); if (b) g.dataset.set === 'theme' ? light(() => b.value) : g.dataset.set === 'when' ? light(() => 'auto', { when: b.value }) : set({ [g.dataset.set]: g.dataset.set === 'zoom' ? +b.value : b.value, ...g.dataset.set === 'fit' && { zoom: 1 } }); });
document.querySelectorAll('[data-range]').forEach(r => r.oninput = () => set({ [r.dataset.range]: +r.value }));
$('#zoom-less').onclick = () => resize(-1); $('#zoom-more').onclick = () => resize(1);
$('#zoom').oninput = e => set({ zoom: Math.round(ZOOM ** e.target.value * 100) / 100 });
reader.addEventListener('zoom', e => set({ zoom: e.detail }));
const light = (pick, more) => swap('light', () => set({ theme: pick(), ...more })).catch(fail);
document.querySelectorAll('[data-light]').forEach(b => b.onclick = () => light(turned));
// Auto moves on by itself: when the computer changes, at sunset and sunrise, and after the computer wakes.
const follow = () => { if (settings.theme !== 'auto') return; if (shown() !== root.dataset.theme) swap('light', () => { showSettings(); if (book) reader.apply(full()); }).catch(fail); else autoSay(); };
system.addEventListener('change', follow); setInterval(follow, 30000); document.addEventListener('visibilitychange', () => { if (!document.hidden) follow(); });
document.querySelectorAll('[data-time]').forEach(i => i.onchange = () => { if (i.value) light(() => 'auto', { [i.dataset.time]: i.value }); else i.value = settings[i.dataset.time]; });

/* Panels */
const panels = { '#contents': '#b-toc', '#type': '#b-type', '#zooms': '#b-zoom', '#focus': '#b-focus' };
function panel(id) {
  let closed;
  for (const [p, b] of Object.entries(panels)) {
    const on = p === id && !$(p).classList.contains('on');
    if (!on && $(p).contains(document.activeElement)) closed = $(b);
    $(p).classList.toggle('on', on); $(p).inert = !on; $(b).setAttribute('aria-expanded', on);
  }
  closed?.focus();
  if (id === '#contents') $('#toc [aria-current]')?.scrollIntoView({ block: 'center' });
}
$('#b-toc').onclick = () => panel('#contents'); $('#b-type').onclick = () => panel('#type'); $('#b-zoom').onclick = () => panel('#zooms'); $('#b-focus').onclick = $('#type-focus').onclick = () => { goalpage.line(); panel('#focus'); };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => panel());
$('#stage').addEventListener('click', () => panel());
// The space around the page turns pages too.
$('#reader').onclick = e => {
  if (e.target !== $('#reader')) return;
  if (document.querySelector('#contents.on,#type.on,#zooms.on,#focus.on')) return panel();
  const r = $('#stage').getBoundingClientRect(); reader.tap(e.clientX < r.left + r.width / 2 ? 0 : r.width);
};

/* Side panel: Notes and Ask AI. Beside the page when there is room, over it when there is not. */
const roomy = () => innerWidth >= 1060;
function side(tab, keep = true) {
  const box = $('#side'), had = box.contains(document.activeElement);
  const change = () => { box.hidden = !tab; $('#reader').classList.toggle('sided', !!tab); $('#b-side').setAttribute('aria-expanded', !!tab); notes.place(); };
  // A closing panel keeps its contents until it has gone.
  if (tab) {
    $('#notes-pane').hidden = tab !== 'notes'; $('#ask-pane').hidden = tab !== 'ask';
    document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === tab));
  }
  if (box.hidden === !tab) change(); else shift([$('#stage'), $('#dock'), $('#need'), $('#mark')], change).then(() => { if (book) notes.place(); });
  if (keep && roomy()) { settings.side = tab || ''; prefs.save('reading', settings); }
  if (tab === 'notes') notes.list();
  if (!tab && had) $('#b-side').focus();
}
const sideTab = () => $('#side').hidden ? '' : $('#ask-pane').hidden ? 'notes' : 'ask';
const openSide = tab => { panel(); tab === 'ask' ? chat.open() : side(tab); };
$('#b-side').onclick = () => $('#side').hidden ? openSide(settings.side || 'notes') : side();
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => openSide(b.dataset.tab));
$('#side-close').onclick = () => side();
$('#side').onkeydown = e => { if (e.key === 'Escape' && !e.isComposing) { e.stopPropagation(); side(); } };

/* Reading */
async function openBook(id) {
  const job = ++opening;
  const enter = () => {
    $('#library').hidden = true; $('#reader').hidden = false; $('#wait').hidden = true; $('#stage').classList.add('busy');
    $('#title').textContent = $('#chapter').textContent = ''; $('#toc').replaceChildren(); $('#undo').hidden = true; back = null;
    side(roomy() ? settings.side || '' : '', false);
  };
  try {
    await folder.loaded; if (job !== opening) return;
    if (shelf.pathOf(id) && !await folder.wake()) { if (job === opening) leave(); return; }
    if (job !== opening) return;
    if ($('#library').hidden || !started) enter(); else await swap('open', enter, { from: () => library.cover(id), to: () => $('#stage') });
    if (job !== opening) return;
    const slow = setTimeout(() => { if (job === opening) $('#wait').hidden = false; }, 500);
    reader.addEventListener('moved', () => clearTimeout(slow), { once: true });
    const [rec, blob] = await Promise.all([shelf.get(id), shelf.file(id)]);
    if (!rec || !blob) throw new Error('That book is no longer in your library.');
    const b = await open(blob, { name: rec.name });
    if (job !== opening) return b.close();
    book?.close(); book = b; bookId = id; marked = rec.mark; document.title = `${rec.title || b.title} · Quire`; $('#title').textContent = rec.title || b.title;
    $('#reader').classList.toggle('pdf', !!b.fixed); $('#toc-none').hidden = b.toc.length > 0;
    $('#toc').replaceChildren(...b.toc.map(t => {
      const li = document.createElement('li'), btn = document.createElement('button');
      btn.textContent = t.label; btn.style.paddingLeft = 12 + t.depth * 18 + 'px'; btn.disabled = t.index < 0;
      btn.onclick = () => { panel(); jump(() => reader.show(t.index, { hash: t.hash })); };
      li.append(btn); return li;
    }));
    showSettings();
    const saved = await notes.peek(id, b).catch(() => []), tab = settings.side ?? (saved.length ? 'notes' : '');
    if (job !== opening) return;
    side(roomy() ? tab : '', false);
    await reader.open(b, full(), rec.pos || undefined, rec.count);
    if (job !== opening) return;
    await notes.load();
    if (sideTab() === 'ask') chat.link();
    shelf.patch(id, { opened: Date.now() }); time.begin(id, rec.title || b.title); time.reached(reader.progress(), 0); focus.opened(toast);
    if (wanted?.book === id) { const n = wanted.note; wanted = null; await notes.go(n); }
  } catch (e) { if (job === opening) { leave(); fail(e); } }
}
function fail(e) { console.error(e); toast(e.message || 'Something went wrong with this book.'); }
function mark(pos) { back = pos; $('#undo').hidden = false; }
function jump(go) { mark(reader.position()); return go().catch(fail); }
const stirred = () => { time.stir(); focus?.stir(); };
function leave() {
  time.end();
  lock.unlock();
  const id = bookId; browsing = null; bubble.hidden = true; $('#stage').classList.remove('browsing'); save(); notes.close(); chat.reset(); const job = ++opening; reader.job++; panel(); book?.close(); book = bookId = null; reader.shown = null;
  document.title = 'Quire Reader';
  if (document.fullscreenElement) document.exitFullscreen();
  if (location.hash) history.replaceState(null, '', location.pathname);
  const show = () => { if (book || opening !== job) return; $('#reader').hidden = true; $('#library').hidden = false; reader.clear?.(); showSettings(); };
  flush();
  library.refresh().then(() => library.ready(id)).catch(fail).then(() => { if (opening === job) return swap('close', show, { from: () => $('#stage'), to: () => library.cover(id) }); }).then(() => { if (!book && opening === job) focus.closed(); }).catch(fail);
}
let st;
function save() {
  clearTimeout(st);
  if (book && reader.shown === book) {
    // “Reading”, chosen by hand for a finished book, has done its work once the reader is back before the end.
    const pct = reader.progress(), clear = marked === 'reading' && pct < .995; if (clear) marked = null;
    return shelf.patch(bookId, { pos: reader.position(), pct, ...clear && { mark: null } });
  }
}
reader.addEventListener('loading', () => $('#stage').classList.add('busy'));
reader.addEventListener('moved', () => {
  $('#stage').classList.remove('busy'); $('#wait').hidden = true;
  const k = reader.tocIndex();
  scale(); time.reached(reader.progress(), (reader.last - reader.index + 1 || 2) / (+slider.max + 1)); focus.turned();
  $('#prev').disabled = reader.atStart; $('#next').disabled = reader.atEnd;
  [...$('#toc').children].forEach((li, i) => i === k ? li.firstChild.setAttribute('aria-current', 'true') : li.firstChild.removeAttribute('aria-current'));
  $('#chapter').textContent = book?.toc[k]?.label || '';
  clearTimeout(st); st = setTimeout(save, 400);
});
reader.addEventListener('scrolled', () => { stirred(); clearTimeout(st); st = setTimeout(save, 400); });
reader.addEventListener('jump', e => mark(e.detail));
reader.addEventListener('middle', () => panel());
reader.addEventListener('key', e => keys(e.detail));
$('#home').onclick = () => location.hash ? location.hash = '' : leave();
$('#prev').onclick = () => reader.turn(-1); $('#next').onclick = () => reader.turn(1);
$('#undo').onclick = () => { const p = back; back = null; $('#undo').hidden = true; if (p) reader.show(p.i, p).catch(fail); };

/* The page slider. One step is one page; pages slide along while it moves. */
const slider = $('#scrub'), track = $('#track'), bubble = $('#peek'), KNOB = 20;
let browsing = null, sizes = [], bt;
const leaf = n => `${reader.counted ? '' : 'About '}${reader.counted ? 'P' : 'p'}age${reader.name(n).includes('–') ? 's' : ''} ${reader.name(n)}`;
const along = n => +slider.max ? n / slider.max : 0;
const chapterAt = n => book.toc[reader.entryAt(reader.locate(n, sizes))]?.label || '';
function knob(n) {
  track.style.setProperty('--at', along(n)); slider.setAttribute('aria-valuetext', [leaf(n), chapterAt(n)].filter(Boolean).join(', '));
  const total = +slider.max + 1;
  $('#pct').textContent = reader.counted ? `${reader.name(n)} / ${reader.whole(total)}` : Math.round(along(n) * 100) + '%';
}
function scale() {
  if (browsing || !book || reader.shown !== book) return;
  sizes = reader.sizes(); const total = sizes.reduce((a, b) => a + b, 0), here = reader.here(sizes);
  slider.max = total - 1; slider.value = here; knob(here);
  // A gap in the bar where each main chapter starts, unless they would crowd together.
  const starts = [...new Set(book.toc.map((t, k) => t.depth || t.index < 1 ? 0 : sizes.slice(0, t.index).reduce((a, b) => a + b, 0) + (reader.count.toc[k] || 0)))].filter(Boolean);
  $('#ticks').replaceChildren(...(starts.length > track.clientWidth / 22 ? [] : starts).map(n => { const i = document.createElement('i'); i.style.setProperty('--at', along(n)); return i; }));
}
function peek(n) {
  clearTimeout(bt); $('#peek b').textContent = leaf(n); $('#peek span').textContent = chapterAt(n); bubble.hidden = false;
  const w = track.clientWidth, x = KNOB / 2 + (w - KNOB) * along(n), half = bubble.offsetWidth / 2, dock = $('#dock').clientWidth, off = track.offsetLeft;
  bubble.style.left = Math.max(half - off + 4, Math.min(dock - off - half - 4, x)) + 'px';
}
const unpeek = (ms = 0) => { clearTimeout(bt); bt = setTimeout(() => { bubble.hidden = true; }, ms); };
slider.onpointerdown = e => slider.setPointerCapture(e.pointerId);
slider.oninput = () => {
  const n = +slider.value;
  if (!browsing) { notes.close(); panel(); browsing = { from: reader.position(), start: reader.here(sizes) }; $('#stage').classList.add('browsing'); }
  browsing.n = n; knob(n); peek(n); reader.browse(reader.locate(n, sizes)).catch(fail);
};
async function browsed() {
  if (!browsing) return;
  const { from, start, n } = browsing, b = book; browsing = null;
  unpeek(900); await reader.hop?.catch(() => {});
  if (browsing || !b || book !== b || reader.shown !== b) return;
  $('#stage').classList.remove('browsing');
  if (Math.abs(n - start) > 1) mark(from);
  reader.paint(false, true);
}
slider.onchange = slider.onpointerup = slider.onpointercancel = slider.onblur = browsed;
track.onpointermove = e => {
  if (e.pointerType !== 'mouse' || browsing || !book) return;
  const r = track.getBoundingClientRect(); peek(Math.round(Math.max(0, Math.min(1, (e.clientX - r.left - KNOB / 2) / (r.width - KNOB))) * slider.max));
};
track.onpointerleave = () => { if (!browsing) unpeek(); };
reader.addEventListener('counted', e => { scale(); if (book && reader.shown === book) shelf.patch(bookId, { count: e.detail }); });
addEventListener('resize', scale);
if (!document.fullscreenEnabled) $('#full').hidden = true;
const fullscreen = () => document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen?.();
$('#full').onclick = fullscreen;
document.addEventListener('fullscreenchange', () => { const on = !!document.fullscreenElement; root.classList.toggle('is-full', on); const name = on ? 'Leave full screen' : 'Full screen'; $('#full').title = `${name} (F)`; $('#full').setAttribute('aria-label', name); });
/* Keyboard. The list readers see is in shortcuts.js. */
// Goes to the nearest entry in the contents that starts on a later or an earlier page.
function chapter(dir) {
  const at = reader.sizes(), here = reader.here(at);
  const starts = book.toc.map((t, k) => ({ t, page: t.index < 0 ? NaN : at.slice(0, t.index).reduce((a, b) => a + b, 0) + (t.hash ? reader.count.toc[k] || 0 : 0) }));
  const to = dir > 0 ? starts.find(s => s.page > here) : starts.findLast(s => s.page < here);
  if (to) jump(() => reader.show(to.t.index, { hash: to.t.hash }));
}
const ends = last => (last ? reader.atEnd : reader.atStart) || jump(() => reader.show(last ? book.spine.length - 1 : 0, { end: last }));
const picked = () => !$('#mark').hidden;
function highlight() {
  if (document.querySelector('#colors [aria-pressed=true]')) return;
  (document.querySelector(`#colors [data-color="${settings.color}"]`) || $('#colors button')).click();
}
$('#colors').addEventListener('click', e => { const c = e.target.closest('[data-color]')?.dataset.color; if (c) { settings.color = c; prefs.save('reading', settings); } });

function keys(e) {
  stirred();
  if (e.defaultPrevented || e.isComposing) return;
  const key = named(e), at = e.target, find = () => { $('#find').focus(); $('#find').select(); };
  const typing = /^(input|textarea|select|option)$/.test(at.localName), sliding = typing && at.type === 'range';
  let act, again = false; // again: holding the key down repeats it
  if (lock.on) {
    // Turning pages, and nothing else. Quire's own shortcuts and the browser's for zoom and Back are kept from doing anything.
    lock.show(); if (key === 'Enter') { e.preventDefault(); if (!e.repeat) lock.press(); return; }
    if (key === 'k' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); if (!e.repeat) lock.pressK(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) { if ('+=-0,/fo[]'.includes(key) || /^Arrow/.test(key)) e.preventDefault(); return; }
    const go = { ArrowRight: () => reader.turn(1), ArrowLeft: () => reader.turn(-1), PageDown: () => reader.forth(1), PageUp: () => reader.forth(-1), ' ': () => reader.forth(e.shiftKey ? -1 : 1), ...reader.tall && { ArrowDown: () => reader.scroll(90), ArrowUp: () => reader.scroll(-90) } }[key];
    if (key !== 'Tab') e.preventDefault(); return go?.();
  }
  if (document.querySelector('dialog[open]:not(#settings)')) return;
  if (mod(e) && key === '/') act = () => setup.toggle('help');
  else if (mod(e) && key === ',') act = () => setup.toggle();
  else if (setup.isOpen) { if (key !== '?' || typing) return; act = () => setup.toggle('help'); }
  else if (mod(e)) {
    act = !book ? { f: find, o: () => $('#file').click() }[key]
      : { '+': () => resize(1), '=': () => resize(1), '-': () => resize(-1), 0: () => resize(0) }[key];
    again = '+=-'.includes(key);
    if (book && !typing) {
      act ||= { Home: () => ends(false), End: () => ends(true), ...mac && { ArrowUp: () => ends(false), ArrowDown: () => ends(true), '[': () => $('#home').click() } }[key];
      // Selected words copy by themselves; a tapped sentence is not a selection, so copy it here.
      if (key === 'c' && picked() && !String(getSelection()) && !String(at.ownerDocument?.getSelection() || '')) act = () => $('#mark-copy').click();
    }
  } else if (e.altKey && !e.ctrlKey && !e.metaKey) { if (book && !mac && !typing && key === 'ArrowLeft') act = () => $('#home').click(); }
  else if (e.metaKey || e.ctrlKey || e.altKey || typing && !(sliding && key === 'Escape')) return;
  else if (key === '?') act = () => setup.toggle('help');
  else if (key === 'l') act = () => document.querySelector('[data-light]').click();
  else if (!book) act = { '/': find }[key];
  else {
    const turn = d => () => reader.turn(d), on = d => () => reader.forth(d), up = d => reader.tall && (() => reader.scroll(d * 90)), step = d => e.shiftKey ? String(at.ownerDocument?.getSelection() || '') ? null : () => chapter(d) : turn(d);
    // Inside a panel these scroll it, as they do anywhere else.
    const page = at.closest?.('#side,#contents,#type,#zooms,#focus') ? {} : { PageDown: on(1), PageUp: on(-1), ArrowDown: up(1), ArrowUp: up(-1), ' ': at.closest?.('button') ? null : on(e.shiftKey ? -1 : 1), Home: () => ends(false), End: () => ends(true) };
    act = { ...page, ArrowRight: step(1), ArrowLeft: step(-1), '+': () => resize(1), '=': () => resize(1), '-': () => resize(-1),
      f: fullscreen, p: () => $('#b-focus').click(), k: () => lock.lock(), t: () => panel('#contents'), m: pen, h: picked() ? highlight : null, d: picked() && !$('#mark-look').hidden ? () => $('#mark-look').click() : null,
      n: () => picked() ? $('#mark-note').click() : sideTab() === 'notes' ? side() : openSide('notes'),
      a: () => picked() ? $('#mark-ask').click() : sideTab() === 'ask' ? side() : openSide('ask'),
      Escape: () => { if (!notes.close()) panel(); } }[key];
    again = /^(Arrow|Page)|^[ +=-]$/.test(key) && !e.shiftKey;
  }
  if (!act) return;
  e.preventDefault(); if (!e.repeat || again) act();
}
addEventListener('keydown', keys);
document.addEventListener('visibilitychange', () => document.hidden && save());
addEventListener('pagehide', save);
// While the page is locked, the browser's Back button does not leave the book.
const route = () => { const id = location.hash.slice(1); if (lock.on && id !== bookId) return history.pushState(null, '', '#' + bookId); if (id) { if (id !== bookId) { save(); openBook(id); } } else if (!$('#reader').hidden) leave(); };
addEventListener('hashchange', route);

/* Highlights, notes and AI */
let chosen = null, pt;
const chapterName = () => $('#chapter').textContent;
const folder = initFolder({ addFiles, toast, arrived: list => organise.arrive(list.map(f => f.path)), openId: id => location.hash = id, listed: () => { organise.count(); setup.refresh(); library.refresh().catch(fail); }, changed: async () => { await moveNotes(); await notes.load(); if (!book) { await library.refresh(); if (!$('#organise').hidden) organise.draw(); } } });
shelf.use(folder);
const library = initLibrary({ timepage: () => goalpage, folder, toast, organise: () => organise, edit: f => edit.open(f).catch(e => { console.error(e); toast(e.message); }), openId: id => location.hash = id, savedNotes: () => notes.all(), openNote: (id, note) => { wanted = { book: id, note }; location.hash = id; } });
const lookup = initLookup({ toast });
const notes = initNotes({ look: lookup.show,
  folder, reader, toast, jump, sync: () => sync(), markers: () => settings.margin === 'on', reveal: () => { if (!roomy()) side(); }, current: () => ({ id: bookId, book }), ask: a => { panel(); chat.open(a); },
  picked: a => { chosen = a; if (a) { panel(); $('#toast').hidden = true; } share(); },
});
const chat = initChat({
  toast, show: () => side('ask'), online: s => { $('#ai-line').hidden = !s; $('#ai-line span').textContent = s ? s.split(' (')[0] : ''; $('#ai-line').title = s ? `${s} connected` : ''; },
  addNote: (a, text) => notes.addNote(a, text),
  context: a => ({ at: a, quote: a.quote, title: book.title, author: book.author, chapter: chapterName(), passage: reader.passage(a.s, a.i) }),
});
const goalpage = initTime({ toast, openId: id => location.hash = id, settings: part => setup.open(part), face: (r, id) => library.faceOf(r, id), changed: () => focus?.draw(), now: () => book && reader.shown === book && { id: bookId, pct: reader.progress() } });
const focus = initFocus({ goals: goalpage.goals, lock: () => lock, reading: () => !!book, ready: folder.loaded, close: () => panel() });
const setup = initSettings({ folder, before: () => panel(), ai: () => chat.link() });
let beside = '';
const lock = initLock({ reader, before: () => { notes.close(); panel(); beside = roomy() ? sideTab() : ''; side('', false); if (reader.marking) pen(); }, after: () => { if (beside && roomy()) side(beside, false); beside = ''; } });
reader.addEventListener('stir', () => { lock.show(); stirred(); }); for (const t of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(t, stirred, { passive: true, capture: true }); document.querySelectorAll('[data-lock]').forEach(b => b.onclick = lock.lock);
const edit = initEdit({ folder, toast, organise: () => organise });
const organise = initOrganise({ folder, chat, toast, picture: f => library.face(f), openPath: f => folder.open(f).catch(e => { console.error(e); toast(e.name === 'NotFoundError' ? 'That file has moved. Rescan the folder.' : e.message); }) });
function share() {
  clearTimeout(pt);
  pt = setTimeout(() => { if (book && reader.shown === book) sharePage({ book_id: bookId, title: book.title, author: book.author, chapter: chapterName(), percent: Math.round(reader.progress() * 100), selected: chosen?.quote || null, page_text: reader.pageText() }); }, 500);
}
initBridge({ book: () => book && { id: bookId, title: book.title, author: book.author }, share, refresh: notes.refresh, snapshot: notes.snapshot, merge: async more => { const ok = await notes.merge(more); share(); return ok; } });
document.addEventListener('visibilitychange', () => document.hidden || notes.refresh());
addEventListener('focus', () => notes.refresh());
// Notes an older version kept in the browser move to files as soon as there is a folder for them.
async function moveNotes() {
  if (await folder.access() !== 'granted') return;
  const all = await store.allNotes();
  await store.dropNotes(all.filter(n => n.deleted).map(n => n.id));
  for (const id of new Set(all.filter(n => !n.deleted).map(n => n.book))) {
    if (id === bookId) continue;
    const blob = await shelf.file(id);
    if (blob) try { const b = await open(blob, await shelf.get(id)); await notes.move(id, b); b.close(); } catch (e) { console.error(e); }
  }
  store.setKv('bridge');
}
reader.addEventListener('tap', e => {
  if (notes.close()) e.preventDefault();
  else if (!roomy() && sideTab()) { side(); e.preventDefault(); }
});
reader.addEventListener('moved', share);
function pen() { reader.marking = !reader.marking; $('#pen').setAttribute('aria-pressed', reader.marking); if (reader.marking) toast('Tap a sentence to mark it. Swipe or use the arrows to turn pages.'); else notes.close(); }
$('#pen').onclick = pen;
/* Adding books */
// With a folder, books are copied into its Inbox and wait in Organise. Without one, this browser keeps them.
async function addFiles(files, { here, show } = {}) {
  if (!here && folder.root()) {
    const got = await folder.take(files), fresh = got.filter(g => !g.had).map(g => g.path), had = got.filter(g => g.had);
    if (show && got.length === 1) return folder.open(folder.info(got[0].path));
    if (fresh.length) { if (!book) library.go({ place: 'organise', status: 'all' }); organise.tab('review'); await organise.arrive(fresh); }
    if (had.length) toast(had.length === 1 ? `You already have this book: ${had[0].path}` : `You already have ${had.length} of these books, so they were not copied.`);
    return;
  }
  let last, added = 0;
  for (const f of files) {
    try {
      const b = await open(f);
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()));
      const id = [...hash.slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
      if (await store.get(id)) await store.patch(id, { name: f.name });
      else await store.add({ id, name: f.name, title: b.title, author: b.author, cover: await b.cover(), ...b.fixed && { type: 'pdf' }, added: Date.now(), pct: 0 }, new Blob([f], { type: b.fixed ? MIME.pdf : MIME.epub }));
      b.close();
      last = id; added++;
    } catch (e) { console.error(e); toast(`${f.name}: ${e.message}`); }
  }
  if (added) navigator.storage?.persist?.();
  if (added === 1 && files.length === 1) location.hash = last; else await library.refresh();
  return last;
}
document.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => $('#file').click());
$('#file').onchange = async e => { const f = [...e.target.files]; e.target.value = ''; await addFiles(f); };
$('#sample').onclick = async () => {
  try { const r = await fetch('books/quire-guide.epub'); if (!r.ok) throw 0; await addFiles([new File([await r.blob()], 'Quire - A Short Guide.epub')], { show: true }); }
  catch { toast('The guide could not be loaded. Check your connection and try again.'); }
};
let drag = 0;
const hasFiles = e => !lock.on && e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (!hasFiles(e)) return; if (!drag++) { const to = folder.root() && folder.name(); $('#drop b').textContent = to ? 'Drop to add to the Inbox' : 'Drop to add to your library'; $('#drop small').textContent = to ? `Copied into “${to}”. The originals stay where they are.` : ''; } $('#drop').hidden = false; });
addEventListener('dragleave', e => { if (hasFiles(e) && --drag <= 0) { drag = 0; $('#drop').hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); drag = 0; $('#drop').hidden = true; if (!lock.on && e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });

/* PWA */
window.launchQueue?.setConsumer(async p => { if (p.files?.length) { await folder.loaded; addFiles(await Promise.all(p.files.map(h => h.getFile())), { show: true }); } });
let prompt;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; $('#install').hidden = false; });
$('#install').onclick = () => { prompt?.prompt(); $('#install').hidden = true; };
navigator.serviceWorker?.register('sw.js', { updateViaCache: 'none' }).catch(console.error);
// Keeps the PDF viewer for offline use, once everything else has settled.
navigator.serviceWorker?.ready.then(r => setTimeout(() => r.active?.postMessage('keep-pdf'), 4000));

showSettings(); library.refresh().catch(fail); route(); started = true;
glide($('#status'), '[aria-pressed=true]'); glide($('#side-tabs>div'), '[aria-pressed=true]'); glide($('#side-nav'), '[data-place][aria-current=true]'); glide($('#folder-scroll'), '[aria-current=true]');
