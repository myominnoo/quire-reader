// The reading lock. Pages still turn, and nothing else answers until the Unlock button is held down for a second, or K for three.
// It guards against stray taps and keys. A web page cannot stop someone from switching to another app.
import { $ } from './dom.js';
const root = document.documentElement, HOLD = 1000, HOLD_K = 3000;
const HIDE = [
  '#reader>header', '#dock', '#side', '#need', '#margin', '#contents', '#type', '#zooms', '#focus', '#mark'
];

export function initLock({ reader, before, after }) {
  const b = $('#unlock'), ring = b.querySelector('circle');
  let on = false, filled = null, timer, idle, awake = null, ours = false, handled = false, keyed = false;
  const show = () => {
    if (!on) return;
    b.classList.add('near');
    clearTimeout(idle);
    idle = setTimeout(() => b.classList.remove('near'), 2600);
  };
  // Keeps the screen lit. The browser drops this whenever the page is hidden.
  const wake = async () => {
    try {
      const w = await navigator.wakeLock?.request('screen');
      if (on) awake = w;
      else w?.release();
    } catch {}
  };
  async function lock() {
    if (on) return;
    on = true;
    handled = false;
    before();
    reader.locked = true;
    root.classList.add('locked');
    b.hidden = false;
    for (const s of HIDE) $(s).inert = true;
    for (const d of [document, reader.doc]) d?.getSelection()?.removeAllRanges();
    b.focus({ preventScroll: true });
    show();
    wake();
    if (document.fullscreenEnabled && !document.fullscreenElement) {
      ours = true;
      await root.requestFullscreen().catch(() => { ours = false; });
    }
    // Chrome and Edge then ask for Esc to be held, too.
    if (on && document.fullscreenElement) navigator.keyboard?.lock?.(['Escape']).catch(() => {});
  }
  function unlock() {
    if (!on) return;
    on = false;
    let go = false;
    release();
    clearTimeout(idle);
    reader.locked = false;
    root.classList.remove('locked');
    b.hidden = true;
    for (const s of HIDE) $(s).inert = ['#contents', '#type', '#zooms', '#focus'].includes(s);
    awake?.release().catch(() => {});
    awake = null;
    navigator.keyboard?.unlock?.();
    go = ours && document.fullscreenElement;
    ours = false;
    if (go) document.exitFullscreen().catch(() => {});
    after();
  }
  function hold(ms = HOLD) {
    if (timer) return;
    show();
    clearTimeout(idle);
    b.classList.add('held');
    filled = ring.animate({ strokeDashoffset: [100, 0] }, { duration: ms, fill: 'forwards' });
    timer = setTimeout(unlock, ms);
  }
  function release() {
    clearTimeout(timer);
    timer = null;
    keyed = false;
    filled?.cancel();
    filled = null;
    b.classList.remove('held');
    setTimeout(() => { handled = false; }, 60);
    if (on) show();
  }
  b.onpointerdown = e => {
    if (e.button) return;
    handled = true;
    b.setPointerCapture(e.pointerId);
    hold();
  };
  b.onpointerup = b.onpointercancel = b.onblur = release;
  b.onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) press();
    }
  };
  b.onkeyup = () => { if (keyed) release(); };
  // A screen reader presses buttons without a pointer or a key, and cannot hold one.
  b.onclick = () => { if (!handled) unlock(); };
  b.oncontextmenu = e => e.preventDefault();
  for (
    const t of ['pointermove', 'pointerdown', 'touchstart']
  ) addEventListener(t, () => on && show(), { passive: true });
  document.addEventListener('visibilitychange', () => { if (on && !document.hidden) wake(); });
  addEventListener('blur', () => { if (on) release(); });
  // Enter and K work wherever the focus is; the button takes it so that it also sees the key come up. K takes longer, because it
  // also locks. Holding it down after locking does nothing until it is let go.
  function press(ms) {
    if (timer) return;
    b.focus({ preventScroll: true });
    handled = true;
    hold(ms);
    keyed = true;
  }
  return { lock, unlock, show, press, pressK: () => press(HOLD_K), get on() { return on; } };
}
