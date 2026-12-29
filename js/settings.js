// Quire's part of the Settings window. Each control is wired where its setting lives (app.js, chat.js, plain.js, folder.js).
// This file fills in what only the window shows. lib/shared-ui opens it and moves between its parts.
import { $ } from './dom.js';
import './version.js';
import { settings } from '../lib/shared-ui/js/index.js';

export function initSettings({ folder, before, ai }) {
  async function library() {
    const how = await folder.access(), name = folder.name(), n = $('#folder-info').textContent;
    $('#set-folder').textContent = name || 'No folder chosen';
    $('#set-count').textContent = name
      ? n
      : 'Quire can keep your books, notes and reading places together in one folder.';
    $('#set-dir span').textContent = name ? 'Choose another folder' : 'Choose folder';
    $('#set-forget').hidden = !name;
    $('#set-saved').textContent = {
      granted: 'Highlights and notes are saved as a Markdown file beside each book, with the book’s own name. Reading places and settings are in the .quire folder there.',
      prompt: 'Notes are saved beside each book. The browser will ask you to allow the folder again before Quire can save.',
      none: 'Choose a folder to write notes. Each book gets its own Markdown file there.',
      unsupported: 'This browser can’t save files into a folder, so notes can’t be kept here. Use Chrome or Edge on a computer.',
    }[how];
  }
  // The version comes from the app itself. The offline copy is named after its own version (sw.js), which can be newer than this page.
  async function version() {
    const now = self.QUIRE,
      all = await globalThis.caches?.keys().catch(() => []) || [],
      order = (a, b) => a.localeCompare(b, undefined, { numeric: true });
    const saved = all.map(k => /^quire-(\d+(?:\.\d+)+)$/.exec(k)?.[1]).filter(Boolean).sort(order).at(-1);
    $(
      '#set-version'
    ).textContent = `Version ${now}. ${!saved ? 'Not saved for use offline yet.' : order(saved, now) > 0 ? `Version ${saved} is ready. Reload the page to use it.` : saved === now ? 'Saved for use offline.' : 'Still being saved for use offline.'}`;
  }
  const parts = { ai, library, about: version };
  const setup = settings($('#settings'), { before, onPart: name => parts[name]?.() });
  setup.refresh = () => { if (setup.isOpen && setup.part === 'library') library(); };
  return setup;
}
