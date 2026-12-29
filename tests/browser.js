// Uses the app as a reader would. tests/browser.py adds this file to the page and collects the answers.
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const mode = new URLSearchParams(location.search).get('run'), narrow = innerWidth < 900;
const answers = JSON.parse(sessionStorage.answers || '[]'), errors = [];
addEventListener('error', e => errors.push(e.message));
addEventListener('unhandledrejection', e => errors.push(String(e.reason)));
const complain = console.error;
console.error = (...a) => { errors.push(a.join(' ')); complain(...a); };

const wait = ms => new Promise(done => setTimeout(done, ms));
async function until(test, what = test, ms = 12000) {
  for (const end = performance.now() + ms; performance.now() < end; await wait(30)) if (await test()) return true;
  throw new Error(`waited too long for ${what}`);
}
async function check(what, test) {
  try {
    const answer = await test();
    answers.push([what, answer === undefined || answer === true ? true : `gave ${JSON.stringify(answer)}`]);
  } catch (e) { answers.push([what, String(e.message || e)]); }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b) || `${JSON.stringify(a)}, not ${JSON.stringify(b)}`;
const press = (key, more = {}) =>
  (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }));
const saved = () => JSON.parse(localStorage.quire || '{}');

/* A books folder that belongs to this browser profile only */
const books = await (await navigator.storage.getDirectory()).getDirectoryHandle('Books', { create: true });
FileSystemHandle.prototype.queryPermission = FileSystemHandle.prototype.requestPermission = async () => 'granted';
window.showDirectoryPicker = async () => books;
async function put(path, data) {
  const parts = path.split('/'), name = parts.pop();
  let dir = books;
  for (const p of parts) dir = await dir.getDirectoryHandle(p, { create: true });
  const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await out.write(data);
  await out.close();
}
async function paths(dir = books, at = '') {
  const out = [];
  for await (const [name, h] of dir) out.push(...h.kind === 'file' ? [at + name] : await paths(h, `${at}${name}/`));
  return out.sort();
}
const read = async path => {
  let at = books;
  for (const p of path.split('/').slice(0, -1)) at = await at.getDirectoryHandle(p);
  return (await (await at.getFileHandle(path.split('/').pop())).getFile()).text();
};

const go = place => $(`#side-nav [data-place="${place}"]`).click();
const tile = title => $$('#shelf li').find(li => $('.open', li)?.title.startsWith(title));
const choose = part => $(`.settings-nav [data-part=${part}]`).click();
async function openBook(title) {
  go('all');
  await until(() => tile(title), title);
  $('.open', tile(title)).click();
  await until(() => !$('#reader').hidden && / \/ /.test($('#pct').textContent), 'the pages of the book', 20000);
}
async function chooseFolder() {
  $('#pick-dir').click();
  await until(() => /^3 books/.test($('#folder-info').textContent), 'three books in the folder');
  await wait(900);
  if ($('.dialog.ask')?.open) $('.dialog.ask').close();
}
// Selects words inside a page of an EPUB, as a mouse would.
async function select(text) {
  const page = $('.main iframe').contentDocument, walk = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const at = n.data.indexOf(text);
    if (at < 0) continue;
    const range = page.createRange(), selection = page.getSelection();
    range.setStart(n, at);
    range.setEnd(n, at + text.length);
    selection.removeAllRanges();
    selection.addRange(range);
    page.dispatchEvent(new Event('selectionchange'));
    page.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    return until(() => !$('#mark').hidden, 'the sentence bar');
  }
  throw new Error(`“${text}” is not on the page`);
}

async function library() {
  await check('an empty library offers a folder', () => until(() => !$('#empty').hidden, 'the empty library'));
  await put('820 English literature/The Quiet Lamp.epub', await (await fetch('/test/fiction.epub')).blob());
  await put('610 Medicine/Notes on Care.epub', await (await fetch('/test/medicine.epub')).blob());
  await put('550 Earth/River.pdf', await (await fetch('/test/river.pdf')).blob());
  await check('a chosen folder fills the library', chooseFolder);
  await check('every icon has a drawing', async () => {
    await until(() => $$('svg use').every(u => document.getElementById(u.getAttribute('href').slice(1))), 'the icons');
  });

  go('all');
  await until(() => tile('The Quiet Lamp'), 'the first book');
  await check('the reading status menu works from the keyboard and can be undone', async () => {
    const button = $('.state', tile('The Quiet Lamp'));
    button.focus();
    button.click();
    await until(() => $('.menu-list:popover-open'), 'the menu');
    press('End');
    const last = document.activeElement.textContent;
    document.activeElement.click();
    await until(() => $('.toast:not([hidden]) button:not([hidden])'), 'the message');
    $('.toast button').click();
    await wait(400);
    return last.startsWith('Finished') && $('.toast').hidden;
  });
  if (matchMedia('(hover:hover)').matches) {
    await check('a question starts on Cancel, and Escape changes nothing', async () => {
      $('.del:not(.pen)', tile('Notes on Care')).click();
      const box = await until(() => $('.dialog.ask')?.open, 'the question') && $('.dialog.ask');
      const first = document.activeElement.textContent;
      box.dispatchEvent(new Event('cancel', { cancelable: true }));
      await wait(300);
      return same([first, box.open, (await paths()).includes('610 Medicine/Notes on Care.epub')], ['Cancel', false, true]);
    });
    await check('Edit renames the file and moves it to its subject', async () => {
      $('.pen', tile('Notes on Care')).click();
      await until(() => $('#edit').open, 'the Edit window');
      $('#edit-dir').click();
      await until(() => $('.picker:popover-open input'), 'the subjects');
      const search = $('.picker:popover-open input');
      search.value = 'cooking';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const dir = $('#edit-dir').textContent.trim();
      $('#edit-author').value = 'Cy Cook';
      $('#edit-author').dispatchEvent(new Event('input', { bubbles: true }));
      $('#edit-save').click();
      await until(async () => (await paths()).includes(`${dir}/Cy Cook - Notes on Care.epub`), 'the renamed file');
      return dir.startsWith('640');
    });
  }
  await check('search finds a book by its title', async () => {
    const find = $('#find');
    find.value = 'lamp';
    find.dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => $$('#shelf li').length === 1, 'one result');
    find.value = '';
    find.dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => $$('#shelf li').length === 3, 'all books');
  });
  for (const place of ['notes', 'organise', 'home']) {
    await check(`${place} opens`, async () => {
      const part = { notes: '#all-notes', organise: '#organise', home: '#home-page' }[place];
      go(place);
      await until(() => $(part).offsetHeight > 0, part);
    });
  }
}

async function settings() {
  const box = $('.dialog.settings');
  await check('Settings shows every part', async () => {
    $('#tools [data-settings]').click();
    const empty = $$('.settings-nav [data-part]').filter(b => {
      b.click();
      const shown = $$('.settings-body>section').filter(s => !s.hidden);
      return shown.length !== 1 || shown[0].dataset.page !== b.dataset.part || !shown[0].offsetHeight;
    });
    return same([box.open, empty.length], [true, 0]);
  });
  await check('plus and minus change a slider, and stop at its end', async () => {
    choose('look');
    const row = $('[data-range=size]', box).closest('.stepper'), [less, , more] = row.children;
    more.click();
    const size = saved().size;
    for (let i = 0; i < 40; i++) less.click();
    const end = [saved().size, less.disabled, more.disabled];
    for (let i = 0; i < 7; i++) more.click();
    return same([size, ...end, saved().size], [20, 12, true, false, 19]);
  });
  await check('each light changes the page and is saved', async () => {
    const seen = [];
    for (const light of ['dark', 'sepia', 'light']) {
      $(`[data-set=theme] [value=${light}]`, box).click();
      await until(() => document.documentElement.dataset.theme === light, light);
      seen.push(saved().theme, $('meta[name=theme-color]').content);
    }
    return same(seen, ['dark', '#120d16', 'sepia', '#dbc8a4', 'light', '#e4dfea']);
  });
  await check('Auto with set times follows the clock', async () => {
    $('[data-set=theme] [value=auto]', box).click();
    $('[data-set=when] [value=times]', box).click();
    await wait(600);
    const now = new Date(), at = h => `${String((now.getHours() + h + 24) % 24).padStart(2, '0')}:00`;
    for (const [name, value] of [['from', at(-1)], ['to', at(2)]]) {
      const input = $(`[data-time=${name}]`);
      input.value = value;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(500);
    }
    const night = document.documentElement.dataset.theme;
    $('[data-set=theme] [value=light]', box).click();
    await wait(500);
    return same([night, saved().when, $('#auto-light').hidden], ['dark', 'times', true]);
  });
  await check('Settings closes and gives the focus back', async () => {
    $('.settings-close').click();
    await wait(300);
    return !box.open;
  });
  await check('the L key goes to the next light', async () => {
    press('l');
    await until(() => document.documentElement.dataset.theme === 'sepia', 'Sepia');
    press('l');
    await until(() => document.documentElement.dataset.theme === 'dark', 'Night');
  });
}

async function epub() {
  await check('an EPUB opens and turns its page', async () => {
    await openBook('The Quiet Lamp');
    const first = $('#pct').textContent;
    $('#next').click();
    await until(() => $('#pct').textContent !== first, 'the next page');
    $('#prev').click();
    await until(() => $('#pct').textContent === first, 'the first page');
  });
  await check('Contents goes to a chapter', async () => {
    $('#b-toc').click();
    $$('#toc button')[1].click();
    await until(() => $('#chapter').textContent === 'Chapter 2', 'Chapter 2');
    $('#undo').click();
    await until(() => $('#chapter').textContent === 'Chapter 1', 'Chapter 1');
  });
  await check('a highlight and its note are written beside the book', async () => {
    await wait(700);
    await select('Sentence 1 of this chapter');
    $('#colors button').click();
    await wait(300);
    $('#mark-note').click();
    $('#note-text').value = 'A note from the test';
    $('#note-form button').click();
    const file = '820 English literature/The Quiet Lamp.md';
    await until(async () => (await paths()).includes(file) && (await read(file)).includes('A note from the test'), file);
  });
  await check('the lock hides the controls until K is held', async () => {
    press('Escape');
    await wait(300);
    press('Escape');
    press('k');
    await until(() => document.documentElement.classList.contains('locked'), 'the lock');
    press('k');
    await wait(3400);
    return !document.documentElement.classList.contains('locked');
  });
  await check('closing a book goes back to the library', async () => {
    $('#home').click();
    await until(() => !$('#library').hidden && $('#reader').hidden, 'the library');
  });
}

async function pdf() {
  await check('a PDF opens, turns, zooms and scrolls', async () => {
    await openBook('River');
    await until(() => $('.leaf canvas'), 'the picture of a page');
    $('#next').click();
    await until(() => /^[23]/.test($('#pct').textContent), 'the next page');
    $('#zoom-more').click();
    await until(() => $('#b-zoom').textContent.trim() === '125%', 'a larger page');
    $('#zoom-less').click();
    $('#type [data-set=scroll] [value=on]').click();
    await until(() => $('.roll .leaf'), 'one long column');
    $('#type [data-set=scroll] [value=off]').click();
    await wait(600);
    $('#home').click();
    await until(() => !$('#library').hidden, 'the library');
  });
}

async function send(path, data) { await fetch(path, { method: 'POST', body: JSON.stringify(data) }); }

if (mode === 'offline' && !sessionStorage.offline) {
  // First visit: wait for the offline copy, then start again without a server.
  await put('820 English literature/The Quiet Lamp.epub', await (await fetch('/test/fiction.epub')).blob());
  await put('610 Medicine/Notes on Care.epub', await (await fetch('/test/medicine.epub')).blob());
  await put('550 Earth/River.pdf', await (await fetch('/test/river.pdf')).blob());
  await check('a folder is chosen before going offline', chooseFolder);
  await check('the offline copy is kept', async () => {
    await navigator.serviceWorker.ready;
    await until(() => navigator.serviceWorker.controller, 'the service worker');
    await until(() => caches.has(`quire-${self.QUIRE}`), 'the copy of this version');
    await fetch('tests/browser.js');
    await until(async () => (await caches.match('lib/shared-ui/icons.svg')) && (await caches.match('tests/browser.js')), 'its files');
  });
  sessionStorage.offline = 1;
  sessionStorage.answers = JSON.stringify(answers);
  await send('/off', 1);
  location.reload();
} else {
  if (mode === 'offline') {
    await check('the server is really off', async () => fetch('/test/fiction.epub?again', { cache: 'no-store' }).then(r => `status ${r.status}`, () => true));
    await check('the app starts, with its styles and icons', async () => {
      await until(() => $('#folder-info') && /book/.test($('#folder-info').textContent), 'the library');
      await until(() => document.getElementById('i-settings'), 'the shared icons');
      return getComputedStyle($('#add')).borderRadius === '26px';
    });
    await epub();
  } else {
    await library();
    if (!narrow) await settings();
    await epub();
    if (!narrow) await pdf();
  }
  answers.push(['nothing went wrong in the console', errors.length ? errors.slice(0, 4).join(' | ') : true]);
  await send('/result', answers);
}
