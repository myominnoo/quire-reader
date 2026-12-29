// The Organise page: suggestions to check, duplicates, the archive, and a history that can be undone. Every move goes through mover.js.
import { $, $$, el, icon } from './dom.js';
import * as catalog from './catalog.js';
import { run, undo, history, notesOf } from './mover.js';
import { entry } from './vault.js';
import * as prefs from './prefs.js';
import { nameOf, dirOf, stemOf, join, fold } from './disk.js';
import { GENERAL, isDewey, explain, folderFor } from './dewey.js';
import { pickFolder } from './picker.js';
import { safe, guess, fileName } from './names.js';
import { ARCHIVE } from './folder.js';
import { BOOK } from './book.js';
import { ask, flip, glide } from '../lib/shared-ui/js/index.js';
const button = (cls, i, text, act, label) => {
  const b = el('button', cls);
  b.type = 'button';
  b.innerHTML = i ? icon(i) : '';
  if (text) b.append(el('span', '', text));
  if (label) {
    b.title = label;
    b.setAttribute('aria-label', label);
  }
  b.onclick = act;
  return b;
};
const many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;
const size = n => n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;

export function initOrganise({ folder, chat, toast, picture, openPath }) {
  const page = $('#organise'),
    body = $('#org-body'),
    bar = $('#org-bar'),
    opt = { online: true, every: false, auto: false, ...prefs.get('organise', {}) };
  let tab = 'review',
    rows = [],
    edits = new Map(),
    groups = null,
    chosen = new Map(),
    job = null,
    model = null,
    seen = 0,
    looked = false;
  const root = () => folder.root(), shown = () => !page.hidden;

  /* One job at a time, with its progress in the bar */
  async function work(text, fn, stop = true) {
    if (job) return toast('Quire is still busy with the last step.');
    const mine = job = new AbortController();
    state(text, stop);
    try { return await fn(mine.signal, t => state(t, stop)); } catch (e) {
      if (e.name !== 'AbortError') {
        console.error(e);
        toast(e.message);
      }
    } finally {
      job = null;
      if (shown()) await draw();
      else state();
    }
  }
  // Quick work is over before its progress would be worth showing.
  let slow = 0;
  function state(text, stop) {
    if (text) {
      $('#org-say').textContent = text;
      bar.classList.add('busy');
      $('#org-do').hidden = true;
      $('#org-stop').hidden = !stop;
      if (bar.hidden) slow ||= setTimeout(() => { bar.hidden = false; }, 350);
      return;
    }
    clearTimeout(slow);
    slow = 0;
    bar.classList.remove('busy');
    $('#org-stop').hidden = true;
    const n = tab === 'review' && shown() ? rows.filter(r => r.tick).length : 0;
    bar.hidden = !n;
    if (n) {
      $('#org-say').textContent = `${many(n, 'book')} ticked`;
      $('#org-do').hidden = false;
    }
  }
  $('#org-stop').onclick = () => job?.abort();
  $('#org-do').onclick = () => {
    const list = rows.filter(r => r.tick);
    if (list.length) apply(list, 'file');
  };

  async function move(kind, jobs, signalText = 'Moving', told) {
    const { batch, done, failed } = await run(root(), kind, jobs, (n, of) => state(`${signalText} ${n} of ${of}…`));
    await catalog.carry(done);
    groups = null;
    await folder.moved(done.map(m => [m.from, m.to]));
    const left = done.filter(m => m.error).length;
    if (told && done.length && !left) toast(told, { label: 'Undo', run: () => back(batch) });
    else toast(
      failed.length
        ? `${many(failed.length, 'book')} could not be moved: ${failed[0].error} See History.`
        : left
        ? `${many(left, 'book')} moved without ${left === 1 ? 'its' : 'their'} notes. See History.`
        : kind === 'archive'
        ? `Archived ${many(done.length, 'book')}. You can restore ${done.length === 1 ? 'it' : 'them'} at any time.`
        : kind === 'restore'
        ? `Restored ${many(done.length, 'book')}.`
        : kind === 'auto'
        ? `Filed ${many(done.length, 'new book')}. You can undo this in History.`
        : `${many(done.length, 'book')} renamed or moved. You can undo this in History.`
    );
    return batch;
  }
  const apply = (list, kind) =>
    work('Moving…', () => move(kind, list.map(r => ({ file: r.f, to: join(r.dir, r.name), set: details(r) }))), false);
  // A name the reader changed says more than the details it was made from.
  function details(r) {
    if (r.name === r.first) return r.set;
    const g = guess(r.name);
    return { ...r.set, title: g.title, author: g.author };
  }

  /* One book, changed from the library */
  const clash = (to, path) => folder.all().some(x => x.path !== path && fold(x.path) === fold(to));
  const change = (f, to, set, told) =>
    work('Saving…', () => move('edit', [{ file: f, to, set }], 'Moving', told), false);
  // The subject number follows the folder, unless a finer number that belongs there is known.
  const number = (dir, ...known) => {
    const top = dir.split('/')[0];
    return isDewey(top)
      ? known.find(n => n && folderFor(n, folder.dirs().map(d => d.split('/')[0])) === top) || top.slice(0, 3)
      : '';
  };
  async function file(f, dir) {
    if (dirOf(f.path) === dir) return toast(`It is already in ${dir}.`);
    const to = join(dir, nameOf(f.path));
    if (clash(to, f.path)) return toast(`${dir} already has a book with this name. Look in Duplicates.`);
    await change(f, to, { ddc: number(dir, entry(f.path)?.ddc) }, `Moved to ${dir}.`);
  }
  // Asks an AI about one book. Gives { title, author, ddc, dir, summary }, each only if it could be checked, or null when the reader says no.
  async function fill(f, signal) {
    if (!model) await find();
    if (!model) throw new Error('No AI was found. Start Llama, Ollama or LM Studio.');
    if (!catalog.loaded()) await catalog.load();
    if ((model.cloud || model.agent) && !await consent(1)) return null;
    let bad;
    await catalog.catalogue([{ path: f.path, f }], folder, async (m, o) => {
      try { return await chat.complete(model, m, o); } catch (e) {
        bad = e;
        throw e;
      }
    }, model.name || model.id.split('/').pop(), signal, () => {});
    signal.throwIfAborted();
    const got = catalog.found(f.path);
    if (!got || got.failed) throw new Error(
      bad?.message || 'The AI’s answer could not be used. Try again, or choose another model.'
    );
    return { ...got, dir: got.ddc ? folderFor(got.ddc, folder.dirs().map(d => d.split('/')[0])) : '' };
  }
  const consent = n =>
    ask(
      {
        title: `Send ${many(n, 'book')} to ${chat.owner(model)}?`,
        text: 'The file name and up to 3,500 characters from the first pages of each book are sent. This may count towards your plan or cost money. A model on this computer keeps them here.',
        yes: 'Send',
        icon: 'sparkles'
      }
    );
  // Which AI would be used, in words; empty when there is none.
  async function helperName() {
    if (!model) await find();
    return model
      ? `${model.name || model.id.split('/').pop()}, ${model.cloud || model.agent ? `online through ${chat.owner(model)}` : 'on this computer'}`
      : '';
  }

  /* To review */
  function suggest() {
    const dirs = folder.dirs(),
      all = folder.all().filter(f => !folder.stored(f.path)),
      out = all.map(f => catalog.suggest(f, dirs.map(d => d.split('/')[0]), opt.every));
    // Two books cannot have one name, so a clash is left for the reader: it is often a duplicate.
    const names = Map.groupBy([
      ...all.map(f => ({ to: fold(f.path), path: f.path })),
      ...out.filter(r => r.change).map(r => ({ to: fold(join(r.dir, r.name)), path: r.path }))
    ], x => x.to);
    for (const r of out) if (
      r.change && !r.doubt && names.get(fold(join(r.dir, r.name))).some(x => x.path !== r.path)
    ) {
      r.doubt = 'Another book has this name, so look in Duplicates first';
      r.sure = r.gap = false;
    }
    seen = out.length;
    const want = out.filter(r => (r.change || r.doubt === 'The title is not clear') && !r.declined);
    rows = want.map(
      r => {
        const was = edits.get(r.path);
        r.first = r.name;
        r.tick = !r.doubt && r.change;
        if (was && was.base === join(r.dir, r.name)) Object.assign(r, was.now);
        r.base = was?.base ?? join(r.dir, r.first);
        return r;
      }
    ).sort((a, b) => b.inbox - a.inbox || !!a.doubt - !!b.doubt || a.path.localeCompare(b.path, undefined, { numeric: true }));
    count();
    return out;
  }
  function count() {
    const n = folder.all().filter(f => folder.waiting(f.path)).length, c = $('#org-count');
    c.textContent = n || '';
    c.hidden = !n;
    c.setAttribute('aria-label', `${many(n, 'book')} in the Inbox`);
  }
  const remember = (r, now) => {
    Object.assign(r, now);
    edits.set(r.path, { base: r.base, now: { ...edits.get(r.path)?.now, ...now } });
    state();
  };
  function check() {
    return work('Checking your books…', async (signal, tell) => {
      looked = true;
      const all = suggest();
      if (opt.online) await catalog.lookup(all, signal, (n, of) => tell(`Looking up ${n} of ${of} on Open Library…`));
    });
  }
  function row(r) {
    const li = el('li', 'job');
    li.dataset.id = r.path;
    const ext = r.path.slice(stemOf(r.path).length), what = r.f.title || nameOf(r.path);
    const tick = el('label', 'check'), box = el('input');
    box.type = 'checkbox';
    box.checked = r.tick;
    box.setAttribute('aria-label', `Rename or move ${what}`);
    box.onchange = () => remember(r, { tick: box.checked });
    tick.append(box);
    const name = el('textarea');
    name.rows = 1;
    name.value = stemOf(r.name);
    name.spellcheck = false;
    name.setAttribute('aria-label', `New name for ${what}`);
    name.onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        name.blur();
      }
    };
    name.onchange = () => {
      const t = safe(name.value) || stemOf(r.first);
      name.value = t;
      remember(r, { name: t + ext, tick: true });
      box.checked = true;
    };
    const dir = button('choice', 'tag', r.dir || 'Top of the folder', () => pickFolder(dir, {
      folders: folder.dirs(),
      current: r.dir,
      onPick: d => {
        dir.querySelector('span').textContent = d;
        remember(r, { dir: d, tick: true });
        box.checked = true;
      }
    }));
    dir.setAttribute('aria-label', `Folder for ${what}: ${r.dir || 'top of the folder'}`);
    dir.setAttribute('aria-haspopup', 'listbox');
    dir.insertAdjacentHTML('beforeend', icon('chevron-down'));
    const mid = el('div', 'mid'), was = el('p', 'was'), now = el('div', 'to');
    was.append(el('span', '', 'Now'), r.path);
    now.append(name, dir);
    mid.append(now, was);
    if (r.doubt || r.from.length) {
      const p = el('p', 'why');
      if (r.doubt) {
        const b = el('b', 'needs', 'Needs you');
        p.append(b, `${r.doubt}. `);
      }
      if (r.from.length) p.append(`From ${r.from.join(', ')}.`);
      mid.append(p);
    }
    const end = el('div', 'end');
    if (!r.f.shut && BOOK.test(r.path)) end.append(button('', 'sparkles', '', () => work(
      `Reading ${what}…`,
      async signal => {
        const got = await fill(r.f, signal);
        if (!got) return;
        const t = got.title || r.set.title, a = got.author || r.set.author;
        Object.assign(r.set, { title: t, author: a, ...got.ddc && { ddc: got.ddc } });
        remember(r, {
          ...(got.title || got.author) && { name: fileName(a, t, ext.toLowerCase()) },
          ...got.dir && { dir: got.dir },
          tick: true
        });
      }
    ), `Suggest a name and folder for ${what} with AI`));
    if (!r.f.shut) end.append(button('', 'book-open', '', () => openPath(r.f), `Open ${what}`));
    end.append(button('', 'x', '', async () => {
      await catalog.decline([r]);
      edits.delete(r.path);
      draw();
      toast('Quire will not suggest that again.');
    }, `Do not suggest this for ${what}`));
    li.append(tick, picture(r.f), mid, end);
    return li;
  }
  const checkbox = (key, text) => {
    const l = el('label', 'check'), b = el('input');
    b.type = 'checkbox';
    b.checked = opt[key];
    b.onchange = () => {
      opt[key] = b.checked;
      prefs.save('organise', opt);
      if (key === 'every') draw();
    };
    l.append(b, text);
    return l;
  };
  function review() {
    const all = suggest(),
      gaps = all.filter(r => r.gap && !r.declined && (r.look ? looked || !opt.online : true)),
      top = el('div', 'lead split'),
      left = el('div'),
      acts = el('div', 'acts'),
      out = [top],
      zone = el('button', 'dropbox'),
      words = el('span');
    words.append(
      el('b', '', 'Drop books here, or click to choose'),
      el(
        'small',
        '',
        'EPUB, PDF and other ebook files. They are copied to the Inbox, and the originals stay where they are.'
      )
    );
    zone.innerHTML = icon('inbox');
    zone.append(words);
    zone.onclick = () => $('#file').click();
    top.append(zone, left);
    left.append(
      el(
        'p',
        '',
        'Quire suggests a name, “Author - Title”, and a Dewey subject folder for each book. Nothing moves until you tick it and choose Rename and file. Notes and your reading place move with the book.'
      ),
      acts
    );
    acts.append(
      button('solid', 'search', looked ? 'Check again' : 'Check my books', check),
      button('quiet', 'circle-question-mark', 'About Dewey numbers', () => explain(folder.dirs()))
    );
    const opts = el('div', 'opts');
    opts.append(
      checkbox('online', 'Look up titles on Open Library (only the title is sent)'),
      checkbox('every', 'Also check books that already have a Dewey folder'),
      checkbox('auto', 'File new books automatically when Quire is sure')
    );
    left.append(opts);
    if (gaps.length) out.push(helper(gaps));
    const inbox = rows.filter(r => r.inbox),
      rest = rows.filter(r => !r.inbox),
      list = (title, some) => {
        if (!some.length) return;
        const h = el('div', 'lines'), on = some.every(r => r.tick);
        h.append(el('h3', '', `${title} (${some.length})`), button('link', '', on ? 'Untick all' : 'Tick all', () => {
          some.forEach(r => remember(r, { tick: !on }));
          draw();
        }));
        const ul = el('ul', 'jobs');
        ul.append(...some.map(row));
        out.push(h, ul);
      };
    list('New in the Inbox', inbox);
    list('Books to rename or move', rest);
    if (!rows.length) out.push(
      nothing(
        'circle-check',
        looked
          ? 'Every name and folder looks right.'
          : seen
          ? 'No changes to suggest from the file names. Check your books to look for more.'
          : 'Add books to the folder, or drop them on this page.'
      )
    );
    if (catalog.declined()) out.push(button(
      'link',
      'undo-2',
      `Bring back ${many(catalog.declined(), 'suggestion')} you turned down`,
      async () => {
        await catalog.again();
        draw();
      }
    ));
    return out;
  }
  const nothing = (i, text) => {
    const p = el('p', 'nothing');
    p.innerHTML = icon(i);
    p.append(text);
    return p;
  };

  /* AI for the gaps. A model on this computer unless the reader picks another. */
  let models = null;
  let looking = null;
  const find = () => looking ??= seek().finally(() => { looking = null; });
  async function seek() {
    models = await chat.models().catch(() => []);
    if (!models.includes(model)) model = models.find(m => m.id === model?.id && m.base === model?.base) || chat.local();
    if (shown() && tab === 'review' && !job) draw();
  }
  function helper(gaps) {
    const box = el('section', 'help'),
      h = el('h3', '', `${many(gaps.length, 'book')} ${gaps.length === 1 ? 'has' : 'have'} gaps`),
      line = el('div', 'acts');
    box.append(h);
    if (!models) {
      box.append(el('p', '', 'Looking for an AI on this computer…'));
      find();
      return box;
    }
    if (!models.length) {
      box.append(
        el(
          'p',
          '',
          'An AI can read the first pages and fill in the title, author and subject. None was found. Start Llama, Ollama or LM Studio, then look again.'
        ),
        line
      );
      line.append(button('quiet', 'refresh-cw', 'Look again', () => {
        models = null;
        draw();
      }));
      return box;
    }
    const far = model && (model.cloud || model.agent);
    box.append(
      el(
        'p',
        '',
        `The title, author or subject could not be found. An AI can read the first pages and suggest them. Quire checks each answer against the book. ${!model ? 'Choose an AI first.' : far ? `The first pages of each book go to ${chat.owner(model)}.` : 'The pages stay on this computer.'}`
      ),
      line
    );
    const pick = el('select');
    pick.setAttribute('aria-label', 'AI to use');
    if (!model) pick.append(new Option('Choose an AI', ''));
    for (const [server, list] of Map.groupBy(models, m => m.server)) {
      const g = el('optgroup');
      g.label = server;
      g.append(...list.map(m => new Option(m.name || m.id.split('/').pop(), models.indexOf(m))));
      pick.append(g);
    }
    pick.value = model ? models.indexOf(model) : '';
    pick.onchange = () => {
      model = models[pick.value];
      draw();
    };
    const go = button('solid', 'sparkles', `Fill ${many(gaps.length, 'gap')} with AI`, async () => {
      if (far && !await consent(gaps.length)) return;
      const by = model.name || model.id.split('/').pop();
      work('Reading the first pages…', async (signal, tell) => {
        const n = await catalog.catalogue(
          gaps,
          folder,
          (m, o) => chat.complete(model, m, o),
          by,
          signal,
          (n, of, r) => tell(`Reading ${n} of ${of}: ${r.title || nameOf(r.path)}`)
        );
        toast(
          n ? `Filled in what could be checked for ${many(n, 'book')}.` : 'The AI gave no answer that could be used.'
        );
      });
    });
    go.disabled = !model;
    line.append(pick, go);
    return box;
  }

  /* Duplicates */
  const TITLES = {
    same: ['Identical files', 'These files are the same, byte for byte. Keep one and archive the rest.'],
    alike: ['Probably the same book', 'The titles match but the files differ. Open them if you are not sure.'],
    formats: [
      'One book, two formats',
      'Both are worth keeping: EPUB text fits any screen, and PDF keeps the printed pages.'
    ]
  };
  const compare = () => work('Comparing your books…', async (signal, tell) => {
    const got = await catalog.duplicates(
      folder.all().filter(f => !folder.stored(f.path)),
      folder,
      signal,
      (n, of) => tell(`Comparing ${n} of ${of}…`)
    );
    if (signal.aborted) return;
    for (const g of got) for (const f of g.files) f.noted = (
      await notesOf(root(), f, entry(f.path)).catch(() => [])
    ).length > 0;
    groups = got;
    chosen.clear();
  });
  const worth = f => {
    const b = entry(f.path) || {};
    return (f.noted ? 100 : 0)
      + (b.opened ? 10 : 0)
      + (b.pct || 0) * 10
      + (isDewey(f.path) && !f.path.startsWith(GENERAL) ? 4 : 0)
      + (guess(f.path, f).tidy ? 3 : 0)
      + (folder.waiting(f.path) ? -5 : 0)
      + (f.cover ? 1 : 0);
  };
  function group(g, k) {
    const li = el('li', 'twins'), head = el('div', 'about2'), key = g.files.map(f => f.path).join('\n');
    li.dataset.id = key;
    if (!chosen.has(key)) chosen.set(key, g.files.toSorted((a, b) => worth(b) - worth(a))[0].path);
    head.append(el('h3', '', TITLES[g.kind][0]), el('p', '', TITLES[g.kind][1]));
    const set = el('div', 'pair');
    set.setAttribute('role', 'radiogroup');
    set.setAttribute('aria-label', 'Copy to keep');
    set.append(...g.files.map(f => {
      const l = el('label', 'copy'), r = el('input'), t = el('div'), b = entry(f.path) || {};
      r.type = 'radio';
      r.name = `keep-${k}`;
      r.checked = chosen.get(key) === f.path;
      r.onchange = () => chosen.set(key, f.path);
      const facts = [
        size(f.size),
        b.pct ? `${Math.round(b.pct * 100)}% read` : 'Not started',
        f.noted ? 'Has notes' : 'No notes',
        `Changed ${new Date(f.time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
      ];
      t.append(
        el('b', '', nameOf(f.path)),
        el('small', '', dirOf(f.path) || 'Top of the folder'),
        el('small', '', facts.join(' · '))
      );
      l.append(r, picture(f), t);
      if (!f.shut) l.append(button('', 'book-open', '', e => {
        e.preventDefault();
        openPath(f);
      }, `Open ${nameOf(f.path)}`));
      return l;
    }));
    const acts = el('div', 'acts'),
      rest = () => g.files.filter(f => f.path !== chosen.get(key)),
      both = g.kind === 'formats';
    const store = button(
      both ? 'quiet' : 'solid',
      'archive',
      g.files.length > 2 ? 'Keep one, archive the rest' : 'Keep one, archive the other',
      async () => {
        const go = rest();
        if (g.files.filter(f => f.noted).length > 1 && !await ask({
          title: 'More than one copy has notes',
          text: 'The notes of an archived copy go with it to the Archive. They are not joined to the copy you keep.',
          yes: 'Archive',
          icon: 'archive'
        })) return;
        archive(go);
      }
    );
    const leave = button(both ? 'solid' : 'quiet', 'check', g.files.length > 2 ? 'Keep all' : 'Keep both', async () => {
      await catalog.separate(g.files).catch(e => toast(e.message));
      groups = groups.filter(x => x !== g);
      draw();
    });
    if (g.kind === 'same') acts.append(store);
    else acts.append(...both ? [leave, store] : [store, leave]);
    li.append(head, set, acts);
    return li;
  }
  function twins() {
    const top = el('div', 'lead'), acts = el('div', 'acts');
    top.append(
      el(
        'p',
        '',
        'Quire compares files of the same size byte by byte, then looks for matching titles. Archived copies move to the Archive folder. Quire never deletes a book file.'
      ),
      acts
    );
    acts.append(button('quiet', 'refresh-cw', 'Compare again', compare));
    if (!groups) {
      if (!job) queueMicrotask(compare);
      return [top];
    }
    if (!groups.length) return [top, nothing('circle-check', 'No duplicates found.')];
    const ul = el('ul', 'jobs');
    ul.append(...groups.map(group));
    return [top, ul];
  }

  /* Archive */
  const archive = files =>
    work(
      'Archiving…',
      () => move('archive', files.map(f => ({ file: f, to: `${ARCHIVE}/${f.path}` })), 'Archiving'),
      false
    );
  async function archived() {
    const list = folder.all().filter(f => folder.stored(f.path)), top = el('div', 'lead');
    top.append(
      el(
        'p',
        '',
        'Archived books stay in your folder, inside Archive, but out of the library. Their notes and your place are kept. You can restore any of them.'
      )
    );
    if (!list.length) return [top, nothing('archive', 'Nothing is archived.')];
    const past = (await history()).flatMap(b => b.moves).filter(m => m.state === 'done'),
      from = f => past.findLast(m => m.to === f.path)?.from || f.path.slice(ARCHIVE.length + 1),
      ul = el('ul', 'jobs');
    ul.append(...list.map(f => {
      const li = el('li', 'job'), mid = el('div', 'mid'), end = el('div', 'end'), home = from(f);
      li.dataset.id = f.path;
      mid.append(
        el('b', '', nameOf(f.path)),
        el('p', 'was', `From ${dirOf(home) || 'the top of the folder'}, ${size(f.size)}`)
      );
      if (!f.shut && /\.(epub|pdf)$/i.test(f.path)) end.append(
        button('', 'book-open', '', () => openPath(f), `Open ${nameOf(f.path)}`)
      );
      end.append(
        button(
          'quiet',
          'archive-restore',
          'Restore',
          () => work('Restoring…', () => move('restore', [{ file: f, to: home }], 'Restoring'), false)
        )
      );
      li.append(picture(f), mid, end);
      return li;
    }));
    return [top, ul];
  }

  /* History */
  const KIND = {
    file: ['folder-pen', 'Renamed or moved'],
    auto: ['wand-sparkles', 'Filed from the Inbox'],
    archive: ['archive', 'Archived'],
    edit: ['pencil', 'Edited'],
    restore: ['archive-restore', 'Restored']
  };
  const back = (b, one) => work('Putting books back…', async () => {
    const { done, failed } = await undo(root(), b.id, one, (n, of) => state(`Putting back ${n} of ${of}…`));
    groups = null;
    await catalog.carry(done.map(m => ({ from: m.to, to: m.from })));
    await folder.moved(done.map(m => [m.to, m.from]));
    toast(
      failed.length
        ? `${many(failed.length, 'book')} could not be put back: ${failed[0].error}`
        : `Put back ${many(done.length, 'book')}.`
    );
  }, false);
  const open = new Set();
  async function past() {
    const list = (await history()).toReversed(), top = el('div', 'lead');
    top.append(
      el('p', '', 'Every change Quire has made to your book files, newest first. Undo one book, or a whole step.')
    );
    if (!list.length) return [top, nothing('history', 'No changes yet.')];
    const ul = el('ul', 'jobs');
    ul.append(...list.map(b => {
      const li = el('li', 'batch'),
        d = el('details'),
        s = el('summary'),
        left = b.moves.filter(m => m.state === 'done').length,
        bad = b.moves.filter(m => m.state === 'failed').length,
        [i, what] = KIND[b.kind] || KIND.file,
        text = el('div'),
        acts = el('div', 'acts');
      li.dataset.id = b.id;
      s.innerHTML = icon(i);
      text.append(el('b', '', `${what}: ${many(b.moves.length, 'book')}`), el('small', '', [
        new Date(b.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
        !left && !bad ? 'undone' : left && left < b.moves.length - bad ? `${b.moves.length - bad - left} undone` : '',
        bad ? `${bad} not moved` : ''
      ].filter(Boolean).join(' · ')));
      s.append(text);
      s.insertAdjacentHTML('beforeend', '<svg class="fold" aria-hidden="true"><use href="#i-chevron-down"/></svg>');
      d.open = open.has(b.id);
      d.ontoggle = () => { d.open ? open.add(b.id) : open.delete(b.id); };
      const moves = el('ul');
      moves.append(...b.moves.map((m, k) => {
        const x = el('li'), t = el('div');
        t.append(el('span', 'was', m.from), el('span', '', m.to === m.from ? 'Details changed' : m.to));
        if (m.error) t.append(el('small', '', m.error));
        x.append(t);
        if (m.state === 'done') x.append(
          button('link', 'undo-2', 'Undo', () => back(b, k), `Undo for ${nameOf(m.to)}`)
        );
        else if (m.state === 'undone') x.append(el('small', '', 'Undone'));
        return x;
      }));
      d.append(s, moves);
      li.append(d);
      if (left) {
        acts.append(button('quiet', 'undo-2', left > 1 ? `Undo all ${left}` : 'Undo', () => back(b)));
        li.append(acts);
      }
      return li;
    }));
    return [top, ul];
  }

  /* The page */
  let turn = 0;
  async function draw() {
    const mine = ++turn;
    $$('[data-org]').forEach(b => b.setAttribute('aria-pressed', b.dataset.org === tab));
    const access = await folder.access();
    let parts;
    if (access !== 'granted') {
      const p = el('div', 'lead'),
        text = {
          unsupported: 'Renaming and filing need a browser that can change files in a folder. Open Quire in Chrome or Edge on a computer.',
          none: 'Choose the folder where you keep your books. Quire can then suggest names and folders, find duplicates and keep an archive.',
          prompt: `Allow access to “${folder.name()}” to organise the books in it.`
        }[access];
      p.append(el('p', '', text));
      const acts = el('div', 'acts');
      if (access !== 'unsupported') acts.append(button(
        'solid',
        'folder-open',
        access === 'none' ? 'Choose folder' : 'Allow',
        async () => {
          if (access === 'none') $('#pick-dir').click();
          else await folder.ready();
          draw();
        }
      ));
      acts.append(button('quiet', 'circle-question-mark', 'About Dewey numbers', () => explain(folder.dirs())));
      p.append(acts);
      parts = [p];
    } else {
      if (!catalog.loaded()) await catalog.load();
      parts = await { review, twins, archived, past }[tab]();
      const kept = tab === 'review' ? await folder.kept() : [];
      if (kept.length) {
        const s = el('section', 'help'), a = el('div', 'acts');
        s.append(
          el('h3', '', `${many(kept.length, 'book')} still kept in this browser`),
          el(
            'p',
            '',
            `Move ${kept.length === 1 ? 'it' : 'them'} into the folder’s Inbox, with your reading place. Each copy is checked before the browser’s one is removed.`
          ),
          a
        );
        a.append(
          button(
            'quiet',
            'inbox',
            'Move into the folder',
            () => work('Moving books into the folder…', () => folder.bringIn(), false)
          )
        );
        parts.splice(1, 0, s);
      }
    }
    if (mine !== turn) return;
    const at = document.activeElement?.closest?.('#org-body [data-id]')?.dataset.id;
    flip(body, 'id', () => body.replaceChildren(...parts));
    if (at) body.querySelector(`[data-id="${CSS.escape(at)}"] button`)?.focus({ preventScroll: true });
    if (!job) state();
  }
  $$('[data-org]').forEach(b => b.onclick = () => {
    tab = b.dataset.org;
    if (tab === 'twins') groups = null;
    $('#shelf-scroll').scrollTop = 0;
    draw();
  });
  glide($('#org-tabs'), '[aria-pressed=true]');
  prefs.on('organise', v => Object.assign(opt, v));
  // Books that have just come in. Sure ones are filed at once when the reader has asked for that.
  async function arrive(paths) {
    count();
    if (job) return;
    if (!catalog.loaded()) await catalog.load();
    const fresh = () => suggest().filter(r => paths.includes(r.path));
    let filed = 0;
    await work('Preparing the new books…', async (signal, tell) => {
      if (opt.online) await catalog.lookup(
        fresh(),
        signal,
        (n, of) => tell(`Looking up ${n} of ${of} on Open Library…`)
      ).catch(e => console.warn(e));
      const sure = opt.auto ? fresh().filter(r => r.sure && r.change && !r.declined) : [];
      if (sure.length && !signal.aborted) {
        await move('auto', sure.map(r => ({ file: r.f, to: join(r.dir, r.name), set: r.set })), 'Filing');
        filed = sure.length;
      }
    });
    const left = paths.length - filed;
    if (!shown() && left) toast(
      `${many(left, 'new book')} in the Inbox. Check ${left === 1 ? 'it' : 'them'} in Organise.`
    );
  }
  return {
    draw,
    count,
    arrive,
    archive,
    file,
    fill,
    clash,
    helper: helperName,
    change: (f, to, set, ddc) => {
      const moved = dirOf(to) !== dirOf(f.path);
      return change(
        f,
        to,
        { ...set, ...moved && { ddc: number(dirOf(to), ddc, entry(f.path)?.ddc) } },
        moved ? `Saved in ${dirOf(to)}.` : 'Saved.'
      );
    },
    tab: t => { tab = t; },
    close: () => {
      page.hidden = true;
      if (!job) state();
    }
  };
}
