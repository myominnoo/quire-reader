// The Edit dialog: a book's title, author and subject folder, typed by hand or suggested by an AI and then checked by the reader.
import { $ } from './dom.js';
import { entry } from './vault.js';
import { guess, fileName, safe } from './names.js';
import { nameOf, dirOf, join } from './disk.js';
import { pickFolder } from './picker.js';
const box = $('#edit');

export function initEdit({ folder, toast, organise }) {
  let f = null, first, dir, ai = null, job = null;
  const title = $('#edit-name'),
    author = $('#edit-author'),
    say = (t, bad) => {
      const p = $('#edit-say');
      p.textContent = t;
      p.hidden = !t;
      p.classList.toggle('bad', !!bad);
    };
  const ext = () => f.path.slice(f.path.lastIndexOf('.')).toLowerCase(),
    touched = () => title.value.trim() !== first.title || author.value.trim() !== first.author;
  // Only a changed title or author renames the file.
  const name = () => touched() ? fileName(safe(author.value), safe(title.value), ext()) : nameOf(f.path);
  function show() {
    $('#edit-dir span').textContent = dir || 'Top of the folder';
    $('#edit-file').textContent = join(dir, name());
    const to = join(dir, name()), other = title.value.trim() && organise().clash(to, f.path);
    $('#edit-save').disabled = !title.value.trim() || !!other || !!job;
    if (other) say('Another book already has this name in that folder. It may be a duplicate.', true);
    else if ($('#edit-say').classList.contains('bad')) say('');
  }
  async function open(file) {
    if (!await folder.ready()) return;
    f = file;
    const b = entry(f.path) || {}, g = guess(f.path, f);
    ai = null;
    stop();
    title.value = b.title || g.title;
    author.value = b.author || g.author;
    first = { title: title.value.trim(), author: author.value.trim() };
    dir = dirOf(f.path);
    say(b.summary || '');
    $('#edit-ai').hidden = !!f.shut;
    $('#edit-ai-note').textContent = f.shut ? 'This kind of file cannot be read by an AI.' : '';
    show();
    box.showModal();
    title.focus();
    title.select();
    if (!f.shut) {
      const who = await organise().helper();
      if (box.open && f === file) {
        $('#edit-ai').disabled = !who;
        $('#edit-ai-note').textContent = who || 'No AI was found. Start Llama, Ollama or LM Studio to use this.';
      }
    }
  }
  function stop() {
    job?.abort();
    job = null;
    $('#edit-ai').classList.remove('wait');
    $('#edit-ai span').textContent = 'Suggest with AI';
  }
  $('#edit-ai').onclick = async () => {
    if (job) {
      stop();
      say('Stopped.');
      return show();
    }
    const mine = job = new AbortController(), file = f;
    $('#edit-ai').classList.add('wait');
    $('#edit-ai span').textContent = 'Stop';
    say('Reading the first pages…');
    show();
    try {
      const got = await organise().fill(file, mine.signal);
      if (job !== mine) return;
      stop();
      if (!got) {
        say('');
        return show();
      }
      ai = got;
      if (got.title) title.value = got.title;
      if (got.author) author.value = got.author;
      if (got.dir) dir = got.dir;
      const gaps = [!got.title && 'title', !got.author && 'author', !got.dir && 'subject'].filter(Boolean).join(' or ');
      say([
        gaps
          ? `The AI found no ${gaps} it could prove from the book.`
          : 'Suggested by the AI. Check it before you save.',
        got.summary
      ].filter(Boolean).join(' '));
    } catch (e) {
      if (job !== mine) return;
      stop();
      if (e.name === 'AbortError') return;
      console.error(e);
      say(e.message, true);
    }
    show();
  };
  $('#edit-dir').onclick = e => pickFolder(e.currentTarget, {
    folders: folder.dirs(),
    current: dir,
    onPick: d => {
      dir = d;
      show();
    }
  });
  title.oninput = author.oninput = show;
  $('#edit-form').onsubmit = async e => {
    e.preventDefault();
    show();
    if ($('#edit-save').disabled) return;
    const to = join(dir, name()),
      file = f,
      set = { title: title.value.trim(), author: author.value.trim() },
      moved = dir !== dirOf(f.path);
    close();
    if (to !== file.path || touched()) await organise().change(file, to, set, moved && (ai?.dir === dir ? ai.ddc : ''));
  };
  function close() {
    stop();
    box.close();
  }
  $('#edit-no').onclick = $('#edit-close').onclick = close;
  box.oncancel = stop;
  box.onclick = e => { if (e.target === box) close(); };
  addEventListener('hashchange', () => { if (box.open) close(); });
  return { open };
}
