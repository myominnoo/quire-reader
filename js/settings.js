// The Settings window. Each control is wired where its setting lives (app.js, chat.js, plain.js, folder.js); this file opens the
// window, moves between its parts, and fills in what only it shows. On a phone the list of parts comes first.
import { glide } from './motion.js';
const $ = s => document.querySelector(s), box = $('#settings'), nav = $('#set-nav'), tabs = [...nav.querySelectorAll('[data-part]')];
const small = matchMedia('(max-width:699px)');

export function initSettings({ folder, before, ai }) {
  let part = 'reading';
  function go(name) {
    part = name; box.classList.add('in');
    for (const b of tabs) { const on = b.dataset.part === name; b.toggleAttribute('aria-current', on); if (on) { b.setAttribute('aria-current', 'true'); $('#set-name').textContent = b.textContent.trim(); } }
    for (const s of $('#set-body').children) s.hidden = s.dataset.page !== name;
    $('#set-body').scrollTop = 0; if (name === 'ai') ai(); if (name === 'library') library(); if (name === 'about') version();
  }
  function open(name) {
    before(); go(name || part); if (!name && small.matches) box.classList.remove('in');
    if (!box.open) box.showModal(); focus();
  }
  const focus = () => (small.matches && box.classList.contains('in') ? $('#set-back') : tabs.find(b => b.dataset.part === part)).focus({ preventScroll: true });
  const close = () => box.close();
  // Opens at a part, or closes when that part is already showing.
  const toggle = name => box.open && (!name || part === name && (!small.matches || box.classList.contains('in'))) ? close() : open(name);

  async function library() {
    const how = await folder.access(), name = folder.name(), n = $('#folder-info').textContent;
    $('#set-folder').textContent = name || 'No folder chosen'; $('#set-count').textContent = name ? n : 'Quire can keep your books, notes and reading places together in one folder.';
    $('#set-dir span').textContent = name ? 'Choose another folder' : 'Choose folder'; $('#set-forget').hidden = !name;
    $('#set-saved').textContent = {
      granted: 'Highlights and notes are saved as a Markdown file beside each book, with the book’s own name. Reading places and settings are in the .quire folder there.',
      prompt: 'Notes are saved beside each book. The browser will ask you to allow the folder again before Quire can save.',
      none: 'Choose a folder to write notes. Each book gets its own Markdown file there.',
      unsupported: 'This browser can’t save files into a folder, so notes can’t be kept here. Use Chrome or Edge on a computer.',
    }[how];
  }
  // The offline copy in use is named after its version (sw.js).
  async function version() {
    const all = await globalThis.caches?.keys().catch(() => []) || [], v = all.map(k => /^quire-(\d+(?:\.\d+)+)$/.exec(k)?.[1]).filter(Boolean).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
    $('#set-version').textContent = v ? `Version ${v}, saved for use offline.` : 'Not saved for use offline yet.';
  }
  nav.onclick = e => { const b = e.target.closest('[data-part]'); if (b) { go(b.dataset.part); focus(); } };
  nav.onkeydown = e => { const k = tabs.indexOf(document.activeElement), to = { ArrowDown: k + 1, ArrowUp: k - 1, Home: 0, End: -1 }[e.key]; if (k < 0 || to === undefined) return; e.preventDefault(); const b = tabs.at(to % tabs.length); b.focus(); if (!small.matches) go(b.dataset.part); };
  $('#set-back').onclick = () => { box.classList.remove('in'); tabs.find(b => b.dataset.part === part).focus(); };
  $('#set-close').onclick = close; box.onclick = e => { if (e.target === box) close(); };
  addEventListener('hashchange', close);
  document.querySelectorAll('[data-settings]').forEach(b => b.onclick = () => open(b.dataset.settings));
  glide(nav, '[aria-current=true]');
  return { open, close, toggle, refresh: () => { if (box.open && part === 'library') library(); }, get isOpen() { return box.open; } };
}
