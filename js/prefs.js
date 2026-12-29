// The reader's preferences. They live in the books folder (.quire/settings.json) so they follow it to another computer.
// This browser keeps a copy, because the page needs them before it may read the folder. API keys are never written here.
import { vault, read, edit } from './vault.js';
const FILE = 'settings.json',
  KEY = {
    reading: 'quire',
    prompts: 'quirePrompts',
    style: 'quireStyle',
    sort: 'quireSort',
    organise: 'quireOrganise',
    goals: 'quireGoals',
    lookup: 'quireLookup'
  },
  TIMES = 'quireSaved';
const parse = (t, no) => { try { return JSON.parse(t) ?? no; } catch { return no; } };
const times = () => parse(localStorage[TIMES], {}), hooks = {};
let timer;
const dirty = new Set();
export const get = (name, no) => parse(localStorage[KEY[name]], no);
export const on = (name, fn) => { hooks[name] = fn; };
export function save(name, value) {
  localStorage[KEY[name]] = JSON.stringify(value);
  localStorage[TIMES] = JSON.stringify({ ...times(), [name]: Date.now() });
  dirty.add(name);
  clearTimeout(timer);
  timer = setTimeout(push, 1500);
}
export async function push() {
  if (!vault.on || !dirty.size) return;
  const names = [...dirty];
  dirty.clear();
  try {
    await edit(
      FILE,
      d => ({ ...d, ...Object.fromEntries(names.map(n => [n, { at: times()[n] || 0, value: get(n) }])) })
    );
  } catch (e) {
    console.warn(e);
  }
}
// Called when a folder opens. The newer of the two copies wins.
export async function load() {
  const d = await read(FILE).catch(e => {
    console.warn(e);
    return null;
  });
  const at = times();
  for (const n of Object.keys(KEY)) {
    const theirs = d?.[n];
    if (theirs && theirs.at > (at[n] || 0)) {
      localStorage[KEY[n]] = JSON.stringify(theirs.value);
      at[n] = theirs.at;
      hooks[n]?.(theirs.value);
    } else if (localStorage[KEY[n]] && (!theirs || (at[n] || 0) > theirs.at)) dirty.add(n);
  }
  localStorage[TIMES] = JSON.stringify(at);
  await push();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) push(); });
