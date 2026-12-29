// The library: every book on the shelf and in the chosen folder in one grid, plus all saved notes.
import { $, $$, el, icon } from './dom.js';
import * as store from './store.js';
import { rich } from './text.js';
import { ask, flip, menu } from '../lib/shared-ui/js/index.js';
import { arrive, RISE } from './arrive.js';
import * as prefs from './prefs.js';
import { entry, note } from './vault.js';
import { subject, isDewey } from './dewey.js';
import { pickFolder } from './picker.js';
import * as time from './time.js';
import { about } from './streak.js';
import * as shelf from './shelf.js';
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

// What each kind of book is called, and its icon.
const KINDS = { epub: { name: 'EPUB', icon: 'book-text' }, pdf: { name: 'PDF', icon: 'file-text' } };

// Drawn covers for books without a picture. The title picks the colours and shape, so a book always looks the same.
const INKS = [
  ['#b8452a', '#fff4ea', '#8f2f1a'],
  ['#24594f', '#eaf6ee', '#34715f'],
  ['#1f3f66', '#eaf2fb', '#3d6d9e'],
  ['#d8a63c', '#35230a', '#b9811d'],
  ['#4b3673', '#f3ecff', '#7a5fb0'],
  ['#262b33', '#eef2f5', '#5b8f7d'],
  ['#8b1e2d', '#ffecec', '#5f0f1c'],
  ['#e8dfcf', '#2f261b', '#c98f5b'],
  ['#5d6e38', '#fbfdef', '#4f5f2d'],
  ['#8fb0c4', '#14242f', '#5f889f'],
  ['#c98aa0', '#321320', '#a8627b']
];
const SHAPES = [
  'M0 190C50 150 90 230 200 170V300H0z',
  'M0 210L60 130L100 190L140 110L200 200V300H0z',
  'M0 180H200V200H0zM0 220H200V232H0zM0 252H200V260H0z',
  'M100 110A70 70 0 10100 250A70 70 0 10100 110zM100 135A45 45 0 11100 225A45 45 0 11100 135z',
  'M60 130H140V210H60z',
  'M0 300C20 200 60 160 100 150C140 160 180 200 200 300z',
  'M20 150H60V300H20zM70 180H120V300H70zM130 130H180V300H130z',
  'M100 300C60 240 60 180 100 110C140 180 140 240 100 300z'
];
function drawn(title, author) {
  let h = 7;
  for (const c of title + author) h = (h * 31 + c.codePointAt(0)) >>> 0;
  const [bg, fg, art] = INKS[h % INKS.length], box = el('span', 'cover');
  box.style.cssText = `background:${bg};color:${fg}`;
  box.innerHTML = `<svg viewBox="0 0 200 300" preserveAspectRatio="none" aria-hidden="true"><path fill="${art}" d="${SHAPES[(h >>> 8) % SHAPES.length]}"/></svg>`;
  box.append(el('b', '', title), el('small', '', author));
  return box;
}

// A small cover for lists.
const small = (f, url) => {
  const d = el('span', 'mini');
  if (url) {
    const i = el('img');
    i.alt = '';
    i.src = url;
    d.append(i);
  } else d.innerHTML = `<svg aria-hidden="true"><use href="#i-${/\.pdf$/i.test(f.path) ? 'file-text' : 'book-text'}"/></svg>`;
  return d;
};

export function initLibrary({ timepage, folder, savedNotes, openId, openNote, toast, organise, edit }) {
  const view = { place: 'home', status: 'all', sort: 'recent', q: '' };
  const SORTS = ['recent', 'title', 'author', 'subject'], sorted = v => { if (SORTS.includes(v)) view.sort = v; };
  sorted(prefs.get('sort'));
  prefs.on('sort', v => {
    sorted(v);
    draw();
  });
  let items = [], notes = null, job = 0, clicked = null, came = false;
  const urls = new Map(), tiles = new Map();
  // An unchanged cover keeps its address, so it does not blink when the library is read again.
  function picture(key, blob) {
    const had = urls.get(key);
    if (had?.size === blob.size) return had.url;
    if (had) URL.revokeObjectURL(had.url);
    const url = URL.createObjectURL(blob);
    urls.set(key, { url, size: blob.size });
    return url;
  }

  // Reads the shelf and folder again. A folder book that has been opened is the same item as its copy on the shelf.
  async function refresh() {
    const mine = ++job, recs = await store.list();
    if (mine !== job) return;
    const left = new Map(recs.map(r => [r.id, r])), inPlace = !!folder.root();
    const files = folder.files().map(f => {
      if (inPlace) return { file: f, rec: null, info: entry(f.path) || {} };
      const rec = left.get(f.book)
        || [...left.values()].find(
          r => r.name === f.path.split('/').pop() && r.title === f.title && r.author === f.author
        );
      if (rec) left.delete(rec.id);
      return { rec, file: f };
    });
    items = [...[...left.values()].map(rec => ({ rec })), ...files].map(({ rec, file, info = rec || {} }) => ({
      rec,
      file,
      info,
      id: info.id,
      key: rec?.id || file.path,
      title: info.title || file.title,
      author: info.author || file?.author || '',
      cover: rec?.cover || file?.cover,
      pct: info.pct || 0,
      begun: !!info.opened,
      type: rec?.type || (/\.pdf$/i.test(file?.path) ? 'pdf' : 'epub'),
      when: info.opened || rec?.added || 0,
      path: file?.path,
      ddc: info.ddc || file?.path.match(/^(\d{3}) /)?.[1] || '',
      lang: tongue(info.lang || file?.lang)
    }));
    const keys = new Set(items.map(b => b.key));
    for (const [k, u] of urls) if (!keys.has(k)) {
      URL.revokeObjectURL(u.url);
      urls.delete(k);
    }
    tiles.clear();
    notes = null;
    if (view.place.startsWith('dir:') && !places().includes(view.place)) view.place = 'all';
    draw();
  }
  const tops = () =>
    [...new Set(folder.files().filter(f => f.path.includes('/')).map(f => f.path.split('/')[0]))].sort(natural);
  const places = () => folder.name() ? ['dir:', ...tops().map(t => `dir:${t}/`)] : [];

  function go(change) {
    came = false;
    Object.assign(view, change);
    $('#library').classList.remove('menu');
    $('#b-menu').setAttribute('aria-expanded', false);
    draw();
    $('#shelf-scroll').scrollTop = 0;
  }
  function sidebar() {
    const now = view.place;
    $$('#side-nav [data-place]').forEach(b => b.setAttribute('aria-current', b.dataset.place === now));
    $('#folder-dirs').replaceChildren(...places().map(p => {
      const li = el('li'), b = el('button');
      b.innerHTML = `<svg><use href="#i-folder${p === view.place ? '-open' : ''}"/></svg>`;
      b.append(el('span', '', p.slice(4, -1) || folder.name()));
      b.title = p.slice(4, -1) || folder.name();
      if (p !== 'dir:') target(b, () => p.slice(4, -1));
      b.setAttribute('aria-current', p === view.place);
      if (p !== 'dir:') b.classList.add('sub');
      b.onclick = () => go({ place: p, status: 'all' });
      li.append(b);
      return li;
    }));
    fade();
    $$('[data-status]').forEach(b => b.setAttribute('aria-pressed', b.dataset.status === view.status));
    $('#library').dataset.place = now;
    $('#status').hidden = ['home', 'notes', 'organise'].includes(now);
    $('#library .pick').hidden = $('#status').hidden;
    $('#org-tabs').hidden = view.place !== 'organise';
    $('#sort').value = view.sort;
  }
  // "my" becomes "Burmese", so that a search finds it.
  let tongues;
  function tongue(code) {
    if (!code) return '';
    try { return (tongues ??= new Intl.DisplayNames('en', { type: 'language' })).of(code) || ''; } catch { return ''; }
  }
  // The folder list fades out where more of it is hidden.
  const strip = $('#folder-scroll'),
    fade = () => {
      strip.classList.toggle('up', strip.scrollTop > 4);
      strip.classList.toggle('down', strip.scrollHeight - strip.scrollTop - strip.clientHeight > 4);
    };
  strip.addEventListener('scroll', fade, { passive: true });
  new ResizeObserver(fade).observe(strip);
  new ResizeObserver(fade).observe($('#folder-dirs'));

  /* A cover can be dragged on to a folder in the sidebar */
  let held = null;
  function target(b, where) {
    b.ondragover = e => {
      if (!held) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      b.classList.add('over');
    };
    b.ondragleave = e => { if (!b.contains(e.relatedTarget)) b.classList.remove('over'); };
    b.ondrop = e => {
      if (!held) return;
      e.preventDefault();
      const f = held;
      b.classList.remove('over');
      const d = where();
      if (d) organise().file(f, d);
      else setTimeout(() => choose($('#folder h2'), f), 60);
    };
  }
  const choose = (anchor, f) => pickFolder(anchor, {
    folders: folder.dirs(),
    current: f.path.split('/').slice(0, -1).join('/'),
    onPick: async d => { if (await folder.ready()) organise().file(f, d); }
  });
  target($('#drop-other'), () => null);
  function lift(li, b) {
    li.draggable = true;
    li.ondragstart = e => {
      held = b.file;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/x-quire', b.path);
      const c = li.querySelector('.cover'), r = c.getBoundingClientRect();
      e.dataTransfer.setDragImage(
        c,
        Math.min(e.clientX - r.left, r.width),
        Math.max(0, Math.min(e.clientY - r.top, r.height))
      );
      // The page may change only once the drag has begun.
      setTimeout(() => {
        li.classList.add('held');
        $('#library').classList.add('dragging');
        $('#drop-other').hidden = false;
      });
    };
    li.ondragend = () => {
      held = null;
      li.classList.remove('held');
      $('#library').classList.remove('dragging');
      setTimeout(() => { $('#drop-other').hidden = true; }, 80);
      $$('.over').forEach(x => x.classList.remove('over'));
    };
  }
  const has = (q, ...texts) => texts.join(' ').toLowerCase().includes(q);
  function draw() {
    sidebar();
    const q = view.q.trim().toLowerCase(),
      inNotes = view.place === 'notes',
      tidying = view.place === 'organise',
      timing = view.place === 'home',
      dir = view.place.startsWith('dir:') ? view.place.slice(4) : null;
    const list = inNotes || tidying || timing
      ? []
      : items.filter(
        b =>
          (dir == null || b.path?.startsWith(dir))
            && (view.status === 'all' || stateOf(b) === view.status)
            && (!q || has(q, b.title, b.author, b.path, b.info.summary, b.info.year, subject(b.ddc), b.lang))
      );
    const by = {
      recent: (a, b) => b.when - a.when,
      author: (a, b) => natural(a.author || '\uffff', b.author || '\uffff'),
      title: () => 0,
      subject: (a, b) => (a.ddc || '999').localeCompare(b.ddc || '999')
    }[view.sort];
    list.sort((a, b) => by(a, b) || natural(a.title, b.title));
    const bare = !items.length && !folder.busy();
    const home = timing && !!items.length;
    $('#empty').hidden = !bare || inNotes || tidying;
    if (home && $('#home-page').hidden) arrive.again();
    if (home) homeNow();
    if ($('#home-page').hidden === home) {
      $('#home-page').hidden = !home;
      if (home) timepage().enter();
    } else if (home) timepage().draw();
    if (!tidying) organise().close();
    else if ($('#organise').hidden) {
      $('#organise').hidden = false;
      organise().draw();
    }
    flip($('#shelf'), 'key', () => $('#shelf').replaceChildren(...list.map(b => {
      if (!tiles.has(b.key)) tiles.set(b.key, tile(b));
      return tiles.get(b.key);
    })));
    const say = bare || inNotes || tidying || home || list.length
      ? ''
      : q
      ? 'No books match.'
      : folder.busy()
      ? 'Reading your folder…'
      : view.status === 'done'
      ? 'Books you finish appear here.'
      : view.status === 'reading'
      ? 'Books you have started appear here.'
      : 'No books found here.';
    $('#none').textContent = say;
    $('#none').hidden = !say;
    if (inNotes || q && !tidying && !timing) allNotes(q, inNotes);
    else { $('#all-notes').hidden = true; }
  }
  /* Not started, Reading or Finished: worked out from the reading place, unless the reader has said otherwise (mark). */
  const STATES = [
    { value: 'new', icon: 'circle', name: 'Not started', hint: 'Opens at the beginning' },
    { value: 'reading', icon: 'book-open', name: 'Reading', hint: 'Keeps your place' },
    { value: 'done', icon: 'circle-check', name: 'Finished', hint: 'Keeps your place' }
  ];
  const stateOf = b => b.info.mark || (b.pct >= .995 ? 'done' : b.begun ? 'reading' : 'new');
  async function setState(b, value) {
    if (!b.rec && !await folder.ready()) return;
    const was = Object.fromEntries(['mark', 'pos', 'pct', 'opened'].map(k => [k, b.info[k] ?? null])),
      put = async change => {
        // A folder book that was never opened has no fingerprint yet, so it is found by its path.
        if (b.id) await shelf.patch(b.id, change);
        else note(b.path, change);
        await refresh();
        tiles.get(b.key)?.querySelector('.state')?.focus({ preventScroll: true });
      };
    await put(value === 'new' ? { mark: null, pos: null, pct: 0, opened: 0 } : { mark: value });
    toast(`Marked as ${STATES.find(s => s.value === value).name.toLowerCase()}.`, {
      label: 'Undo',
      run: () => put(was).catch(e => {
        console.error(e);
        toast(e.message);
      })
    });
  }
  function coverOf(b) {
    if (!b.cover) return drawn(b.title, b.author);
    const cover = el('span', 'cover'), img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.draggable = false;
    img.src = picture(b.key, b.cover);
    img.onerror = () => cover.replaceWith(drawn(b.title, b.author));
    cover.append(img);
    return cover;
  }
  const start = (b, from) => {
    clicked = from;
    return b.rec ? openId(b.rec.id) : folder.open(b.file).catch(e => {
      console.error(e);
      toast(e.name === 'NotFoundError' ? 'That file has moved. Rescan the folder.' : e.message);
    });
  };
  const barOf = b => {
    const bar = el('progress');
    bar.value = b.pct;
    bar.setAttribute('aria-label', 'Read');
    return bar;
  };
  /* The top of Home: the book in hand, then the others being read */
  let drawnNow = '';
  function homeNow() {
    const list = items.filter(
      b => stateOf(b) === 'reading' && !(b.file?.error && !b.rec)
    ).sort((a, b) => b.when - a.when),
      b = list[0],
      card = el('div', 'next'),
      text = el('div'),
      also = $('#home-also');
    // Nothing is replaced while it would look the same, so the covers never blink.
    const same = JSON.stringify(
      list.slice(0, 9)
        .map(b => [b.key, b.title, b.author, b.pct, b.cover && picture(b.key, b.cover), b.id && time.left(b.id, b.pct)])
        .concat(list.length)
    ),
      kept = same === drawnNow;
    drawnNow = same;
    const enter = () => {
      arrive.play(`now ${b?.key}`, $('#home-now'), RISE);
      [...also.querySelectorAll('li')].forEach(
        (li, i) => arrive.play(`also ${li.dataset.key}`, li, RISE, { delay: 120 + i * 45 })
      );
      arrive.play('also', also.firstElementChild, RISE, { delay: 120 });
    };
    if (kept) return enter();
    if (b) {
      const open = el('button', 'open'),
        on = el('button', 'solid', 'Continue'),
        more = b.id && time.left(b.id, b.pct),
        how = el('div', 'how'),
        c = coverOf(b);
      card.dataset.key = b.key;
      open.append(c);
      open.tabIndex = -1;
      open.setAttribute('aria-hidden', true);
      open.onclick = on.onclick = () => start(b, open.firstChild);
      on.setAttribute('aria-label', `Continue ${b.title}`);
      how.append(barOf(b), el('span', '', `${Math.round(b.pct * 100)}%`));
      text.append(el('p', 'soft', 'Continue reading'), el('h3', '', b.title), el('p', 'soft by', b.author), how);
      if (more) text.append(el('p', 'soft', `About ${about(more)} left`));
      text.append(on);
      card.append(open, text);
    } else {
      const all = el('button', 'solid', 'See all books');
      all.onclick = () => go({ place: 'all', status: 'all' });
      text.append(
        el('h3', '', 'Choose your next book'),
        el('p', 'soft', 'The book you are reading appears here, ready to carry on.'),
        all
      );
      card.append(text);
    }
    $('#home-now').replaceChildren(card);
    const rest = list.slice(1, 9), ul = el('ul');
    also.hidden = !rest.length;
    ul.append(...rest.map(b => {
      const li = el('li'), o = el('button', 'open');
      li.dataset.key = b.key;
      o.append(coverOf(b));
      o.title = [b.title, b.author].filter(Boolean).join('\n');
      o.setAttribute('aria-label', `${b.title}, ${Math.round(b.pct * 100)}% read`);
      o.onclick = () => start(b, o.firstChild);
      li.append(o, barOf(b));
      return li;
    }));
    const head = el('div', 'lines');
    head.append(el('h3', '', 'Also reading'));
    if (list.length > 5) {
      const m = el('button', 'link', `Show all ${list.length}`);
      m.onclick = () => go({ place: 'all', status: 'reading' });
      head.append(m);
    }
    also.replaceChildren(head, ul);
    enter();
  }
  function tile(b) {
    const li = el('li'), open = el('button', 'open'), cover = coverOf(b);
    li.dataset.key = b.key;
    const kind = KINDS[b.type];
    open.title = [
      b.title,
      b.author,
      [kind.name, b.info.year, subject(b.ddc)].filter(Boolean).join(', '),
      b.info.summary
    ].filter(Boolean).join('\n');
    open.setAttribute('aria-label', [b.title, b.author, kind.name].filter(Boolean).join(', '));
    const bar = el('progress');
    bar.value = stateOf(b) === 'done' ? 1 : b.pct;
    bar.setAttribute('aria-label', 'Read');
    const about = el('div', 'about'), type = el('span');
    type.innerHTML = `<svg aria-hidden="true"><use href="#i-${kind.icon}"/></svg>${kind.name}`;
    type.setAttribute('aria-hidden', true);
    about.append(type, bar);
    if (b.rec || folder.root() && !b.file?.shut) {
      const now = STATES.find(s => s.value === stateOf(b)), set = el('button', 'state ' + now.value);
      set.innerHTML = `<svg aria-hidden="true"><use href="#i-${now.icon}"/></svg>`;
      set.title = `${now.name}. Change`;
      set.setAttribute('aria-label', `${b.title}: ${now.name}. Change`);
      set.setAttribute('aria-haspopup', 'menu');
      set.onclick = () => menu(set, {
        label: 'Reading status',
        options: STATES,
        current: now.value,
        onPick: v => setState(b, v).catch(e => {
          console.error(e);
          toast(e.message);
        })
      });
      about.append(set);
    }
    open.append(cover);
    li.append(open, about);
    if (b.file?.error && !b.rec) {
      open.disabled = true;
      li.append(el('p', 'error', b.file.error));
    }
    open.onclick = () => start(b, open.firstChild);
    // Without a mouse there is no hovering, so the same things are in a menu under the cover, clear of its title.
    const more = things => {
      const m = el('button', 'more');
      m.innerHTML = icon('ellipsis-vertical');
      m.title = 'More';
      m.setAttribute('aria-label', `More for ${b.title}`);
      m.setAttribute('aria-haspopup', 'menu');
      m.onclick = () =>
        menu(m, { label: b.title, options: things, onPick: v => things.find(t => t.value === v).run() });
      about.append(m);
    };
    if (b.rec) {
      const del = el('button', 'del g');
      del.innerHTML = '<svg><use href="#i-trash-2"/></svg>';
      del.title = 'Remove from library';
      del.setAttribute('aria-label', `Remove ${b.title} from the library`);
      del.onclick = () => remove(b);
      li.append(del);
      more([{ value: 'remove', icon: 'trash-2', name: 'Remove from library', hint: 'Asks first', run: del.onclick }]);
    } else if (folder.root()) {
      const put = el('button', 'del g');
      put.innerHTML = '<svg><use href="#i-archive"/></svg>';
      const change = el('button', 'del pen g');
      change.innerHTML = '<svg><use href="#i-pencil"/></svg>';
      change.title = 'Edit name and subject';
      change.setAttribute('aria-label', `Edit ${b.title}`);
      change.onclick = () => edit(b.file);
      li.append(change);
      const home = b.path.includes('/') ? b.path.split('/')[0] : '', tag = el('button', 'tag');
      tag.innerHTML = icon('tag');
      tag.append(el('span', '', isDewey(home) ? home : home || 'No subject'));
      tag.title = 'Change subject';
      tag.setAttribute('aria-label', `Subject of ${b.title}: ${home || 'none'}. Change`);
      tag.setAttribute('aria-haspopup', 'listbox');
      tag.onclick = () => choose(tag, b.file);
      li.append(tag);
      lift(li, b);
      put.title = 'Archive';
      put.setAttribute('aria-label', `Archive ${b.title}`);
      put.onclick = async () => {
        if (
          await ask(
            {
              title: `Archive “${b.title}”?`,
              text: 'The file moves to the Archive folder with its notes, and leaves your library. You can restore it in Organise.',
              yes: 'Archive',
              icon: 'archive'
            }
          )
        ) {
          if (await folder.ready()) organise().archive([b.file]);
        }
      };
      li.append(put);
      more([
        {
          value: 'edit',
          icon: 'pencil',
          name: 'Edit name and subject',
          hint: 'Title, author and folder',
          run: change.onclick
        },
        {
          value: 'archive',
          icon: 'archive',
          name: 'Archive',
          hint: 'Asks first. You can restore it',
          run: put.onclick
        }
      ]);
    }
    return li;
  }
  async function remove(b) {
    const old = await store.notes(b.rec.id);
    const kept = old.some(n => !n.deleted)
      ? 'Its notes have not been moved to a folder yet and will be deleted.'
      : 'Its notes file, if it has one, stays in your folder.';
    if (
      !await ask(
        {
          title: `Remove “${b.title}”?`,
          text: `This removes Quire’s copy and your place in the book. ${b.file ? 'The file in your folder is not touched. ' : ''}${kept}`,
          yes: 'Remove',
          icon: 'trash-2'
        }
      )
    ) return;
    await store.dropNotes(old.map(n => n.id));
    await store.remove(b.rec.id);
    refresh();
  }

  /* Notes from every book */
  async function allNotes(q, alone) {
    const mine = job, box = $('#all-notes');
    let got;
    try { got = await (notes ??= savedNotes()); } catch (e) {
      console.error(e);
      got = [];
    }
    if (mine !== job || q !== view.q.trim().toLowerCase() || alone !== (view.place === 'notes')) return;
    const found = got.map(
      b => ({ ...b, notes: b.notes.filter(n => !q || has(q, n.quote, n.note, b.title)) })
    ).filter(b => b.notes.length);
    const wait = alone && await folder.access() === 'prompt';
    box.hidden = !alone && !found.length;
    const parts = found.flatMap(b => [
      el('h3', '', b.title),
      ...b.notes.map(n => {
        const c = el('button', 'note'), t = el('q', '', n.quote);
        c.dataset.tone = n.color;
        c.append(t);
        if (n.note) c.append(rich(el('span'), n.note));
        c.onclick = () => openNote(b.id, n.id);
        return c;
      })
    ]);
    if (wait) {
      const p = el('p', 'soft', `Allow access to “${folder.name()}” to show the notes saved there.`),
        a = el('button', 'solid', 'Allow');
      a.onclick = () => folder.ready();
      parts.unshift(p, a);
    } else if (!parts.length) parts.push(el('p', 'soft', q ? 'No notes match.' : 'Sentences you highlight and notes you write while reading appear here.'));
    box.replaceChildren(el('h2', '', 'Notes'), ...parts);
  }

  $$('#side-nav [data-place]').forEach(b => b.onclick = () => go({ place: b.dataset.place, status: 'all' }));
  $$('[data-home]').forEach(b => b.onclick = () => {
    view.q = $('#find').value = '';
    go({ place: 'home', status: 'all' });
  });
  $$('[data-status]').forEach(b => b.onclick = () => go({ status: b.dataset.status }));
  // Home has nothing to search, so a search there looks through every book, and clearing it goes back.
  $('#find').oninput = e => {
    view.q = e.target.value;
    if (view.place === 'home' && view.q) {
      view.place = 'all';
      came = true;
    } else if (came && !view.q) {
      view.place = 'home';
      came = false;
    }
    draw();
  };
  $('#sort').onchange = e => {
    prefs.save('sort', e.target.value);
    go({ sort: e.target.value });
  };
  $('#b-menu').onclick = () => $('#b-menu').setAttribute('aria-expanded', $('#library').classList.toggle('menu'));
  $('#shelf-scroll').onclick = () => { if ($('#library').classList.contains('menu')) $('#b-menu').click(); };
  $('#library').onkeydown = e => {
    if (e.key === 'Escape' && $('#library').classList.contains('menu')) {
      $('#b-menu').click();
      $('#b-menu').focus();
    }
  };
  const tileOf = id => {
    const key = items.find(b => b.id === id || b.key === id)?.key;
    return view.place === 'home' && key ? $(`#home-page [data-key="${CSS.escape(key)}"]`) : tiles.get(key);
  };
  // The cover on screen for a book, so it can turn into the page and back.
  function cover(id) {
    const c = clicked?.isConnected ? clicked : tileOf(id)?.querySelector('.cover');
    clicked = null;
    const r = c?.isConnected && c.getBoundingClientRect();
    return r && r.width && r.bottom > 0 && r.top < innerHeight ? c : null;
  }
  // Has that cover ready to draw. Call it before a transition starts, because images do not load during one.
  const ready = id => {
    const img = tileOf(id)?.querySelector('.cover img');
    if (!img) return;
    img.loading = 'eager';
    return Promise.race([img.decode().catch(() => {}), new Promise(ok => setTimeout(ok, 150))]);
  };
  const face = f => small(f, f.cover && picture(f.path, f.cover));
  // The cover of any book, by what the shelf knows about it.
  const faceOf = (r, id) => {
    const f = r?.path ? folder.info(r.path) : r;
    return small({ path: r?.path || `x.${r?.type || 'epub'}` }, f?.cover && picture(r.path || id, f.cover));
  };
  return { refresh, cover, ready, face, faceOf, go };
}
