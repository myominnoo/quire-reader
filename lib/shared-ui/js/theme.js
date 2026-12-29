// The light of the page: Day, Sepia, Night, or Auto. The app keeps the choice. This file does not use storage.
import { icon } from './icons.js';
import { swap } from './motion.js';
import * as sky from './sky.js';
const NAMES = { auto: 'Auto', light: 'Day', sepia: 'Sepia', dark: 'Night' }, ICONS = { auto: 'sun-moon', light: 'sun', sepia: 'sunset', dark: 'moon' };
const system = matchMedia('(prefers-color-scheme:dark)'), state = { theme: 'auto', when: 'both', from: '20:00', to: '07:00' };
let app = {}, started = false, timer;

const take = change => { for (const k in state) if (change?.[k] !== undefined) state[k] = change[k]; };
// The light that the page must show now.
const shown = () => state.theme === 'auto' ? sky.night(state, system.matches) ? 'dark' : 'light' : state.theme;
// From Auto, the next light is the one after the light on the page. Thus each press shows a change.
const following = () => { const all = ['light', 'sepia', 'dark', 'auto'], auto = state.theme === 'auto'; return all[(all.indexOf(auto ? shown() : state.theme) + 1) % (auto ? 3 : 4)]; };

function paint() {
  const root = document.documentElement, mode = state.theme, light = shown(); root.dataset.theme = light; root.dataset.mode = mode;
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = getComputedStyle(root).getPropertyValue('--desk').trim();
  const label = `${NAMES[mode]}. Change to ${NAMES[following()]}`;
  for (const b of document.querySelectorAll('[data-light]')) {
    if (!b.querySelector('svg')) b.append(...Object.entries(ICONS).map(([k, name]) => { const svg = icon(name); svg.classList.add(`l-${k}`); return svg; }));
    b.title = app.hint ? `${label} (${app.hint})` : label; b.setAttribute('aria-label', label);
  }
  app.apply?.({ theme: light, mode }); app.say?.(theme.describe());
  // Auto light can change with the time. The other lights need no timer.
  clearInterval(timer); if (mode === 'auto') timer = setInterval(follow, 30000);
}
// The full-page change is only for a new light. If only the mode changes, the page stays the same and only the icon turns.
const show = () => shown() === document.documentElement.dataset.theme ? paint() : swap('light', paint);
function follow() {
  if (state.theme !== 'auto') return;
  if (shown() !== document.documentElement.dataset.theme) swap('light', paint).catch(console.warn); else app.say?.(theme.describe());
}

export const theme = {
  // get() gives { theme, when, from, to }. save(change) gets only the fields that changed.
  // Optional: apply({ theme, mode }) runs during each change of the light. say(text) gets the text about Auto. hint is a key name for the title.
  start({ get, save, apply, say, hint } = {}) {
    app = { get, save, apply, say, hint }; take(get?.()); paint();
    if (started) return; started = true;
    document.addEventListener('click', e => { if (e.target.closest?.('[data-light]')) theme.next(); });
    system.addEventListener('change', follow); document.addEventListener('visibilitychange', () => { if (!document.hidden) follow(); });
  },
  // Reads get() again, for example when settings arrive from a file. It does not save, and it has no motion.
  refresh() { take(app.get?.()); paint(); },
  async set(change) {
    const fresh = Object.fromEntries(Object.entries(change).filter(([k, v]) => k in state && v !== undefined && v !== state[k])); if (!Object.keys(fresh).length) return;
    take(fresh); app.save?.(fresh); await show();
  },
  next: () => theme.set({ theme: following() }),
  // One sentence or two about when Auto changes to Night.
  describe() {
    const at = sky.here(), n = sky.next(Date.now(), at), sun = n ? `${n.rise ? 'Sunrise' : 'Sunset'} is at about ${new Date(n.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : 'The sun does not rise or set today';
    const from = at.name ? `, worked out from your time zone (${at.name}).` : ', worked out from your clock.';
    return { both: `Night while your computer is set to dark, and from sunset to sunrise. ${sun}${from}`, system: 'Follows the light or dark setting of your computer.', sunset: `Night from sunset to sunrise. ${sun}${from}`, times: 'Night between these times, and Day the rest of the time.' }[state.when];
  },
};
