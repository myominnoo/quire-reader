// Small helpers for the reader's own folder. Paths are written from its top, like "610 Medicine/Book.pdf".
export const nameOf = path => path.split('/').pop();
export const dirOf = path => path.split('/').slice(0, -1).join('/');
export const join = (dir, name) => dir ? `${dir}/${name}` : name;
export const stemOf = name => name.replace(/\.[^.]+$/, '');
const missing = e => e.name === 'NotFoundError' || e.name === 'TypeMismatchError';

export async function dirAt(root, path, create = false) {
  let d = root;
  for (const p of path.split('/').filter(Boolean)) d = await d.getDirectoryHandle(p, { create });
  return d;
}
export const fileAt = async (root, path, create = false) =>
  (await dirAt(root, dirOf(path), create)).getFileHandle(nameOf(path), { create });
export async function find(root, path) {
  try { return await fileAt(root, path); } catch (e) {
    if (missing(e)) return null;
    throw e;
  }
}
export async function taken(root, path) {
  let d;
  try { d = await dirAt(root, dirOf(path)); } catch (e) {
    if (missing(e)) return false;
    throw e;
  }
  try {
    await d.getFileHandle(nameOf(path));
    return true;
  } catch (e) {
    if (e.name === 'TypeMismatchError') return true;
    if (missing(e)) return false;
    throw e;
  }
}
// A path nothing else uses: "Book.pdf", then "Book (2).pdf". `also` holds paths already promised to other files.
export async function free(root, path, also = new Set()) {
  const name = nameOf(path), stem = stemOf(name), ext = name.slice(stem.length);
  let now = path;
  for (let n = 2; also.has(fold(now)) || await taken(root, now); n++) now = join(dirOf(path), `${stem} (${n})${ext}`);
  return now;
}
// Two names that a Mac or Windows folder would treat as the same.
export const fold = path => path.normalize('NFC').toLowerCase();

export async function write(root, path, data) {
  const w = await (await fileAt(root, path, true)).createWritable();
  try {
    await w.write(data);
    await w.close();
  } catch (e) {
    await w.abort().catch(() => {});
    throw e;
  }
}
// null when there is no such file. A file that cannot be understood is an error, so it is never written over.
export async function readJSON(root, path) {
  const h = await find(root, path), text = h ? await (await h.getFile()).text() : '';
  return text.trim() ? JSON.parse(text) : null;
}
// Moves a file in one step. Nothing is copied or deleted, and an existing file is never replaced.
export async function move(root, from, to) {
  const h = await fileAt(root, from), dir = await dirAt(root, dirOf(to), true), name = nameOf(to);
  if (!h.move) throw new Error('This browser cannot move files. Use a current version of Chrome or Edge.');
  if (await taken(root, to)) {
    // Only the capitals or accents change: a Mac or Windows folder finds this same file, so go by way of a spare name.
    let other = fold(from) !== fold(to);
    if (!other) for await (const n of dir.keys()) if (n === name) other = true;
    if (other) throw new Error(`“${name}” already exists there.`);
    const spare = `${stemOf(name)} ~${Date.now().toString(36)}${name.slice(stemOf(name).length)}`;
    await h.move(dir, spare);
    return void await (await dir.getFileHandle(spare)).move(dir, name);
  }
  await h.move(dir, name);
}
// The fingerprint that identifies a book wherever its file goes.
export async function mark(file) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
  return [...hash.slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
}
