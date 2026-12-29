// The focus timer: a stretch of reading, then a short break. It never interrupts a page. When the time is up it waits for the
// next page turn before it says so. It stops and asks when nothing has moved for a while, or when the book is closed.
import { $ } from './dom.js';
import { ask } from '../lib/shared-ui/js/index.js';
const MIN = 60000, SAVE = 'quireFocus', WAIT = 3 * MIN, QUIET = 5 * MIN;
const many = n => `${n} minute${n === 1 ? '' : 's'}`;

export function initFocus({ goals, lock, reading, ready, close }) {
  const b = $('#b-focus'), ring = b.querySelector('circle + circle'), card = $('#rest');
  let s = { phase: 'idle' }, clock, ours = false, moved = Date.now(), asking = false, waiting = false;
  try {
    const old = JSON.parse(sessionStorage[SAVE] || 'null');
    if (old?.phase) s = old;
  } catch {}
  const left = () => Math.max(0, s.paused ?? s.end - Date.now()),
    running = () => s.phase === 'read' || s.phase === 'rest';
  function to(next) {
    s = next;
    if (s.phase === 'idle') delete sessionStorage[SAVE];
    else sessionStorage[SAVE] = JSON.stringify(s);
    clearInterval(clock);
    if (s.phase !== 'idle') clock = setInterval(tick, 500);
    draw();
  }
  // Five minutes without a sign of the reader. The time after that is not counted, however long the computer slept.
  function quiet() {
    const at = moved + QUIET;
    if (s.phase !== 'read' || s.paused != null || Date.now() < at || at >= s.end) return;
    to({ ...s, paused: s.end - at });
    waiting = true;
  }
  const carryOn = () => {
    waiting = false;
    moved = Date.now();
    if (s.paused != null) pause();
  };
  async function question(q) {
    if (asking || ask.isOpen()) return false;
    asking = true;
    const now = s, was = ours && lock().on;
    if (was) lock().unlock();
    close();
    const a = await ask(q);
    asking = waiting = false;
    moved = Date.now();
    if (s !== now) return;
    if (a === 'other') stop();
    else if (a === q.go) {
      carryOn();
      if (was && reading()) lock().lock();
      else ours = false;
    } else ours = false;
  }
  const time = () => many(Math.ceil(left() / MIN));
  // While the reader has locked the screen, the question waits. Turning a page answers it.
  const held = () => lock().on && !ours,
    still = () => {
      if (waiting && !held()) question({
        title: 'Are you still reading?',
        text: `Nothing has moved for five minutes, so the focus timer is paused with ${time()} left.`,
        yes: 'Still reading',
        no: 'Keep it paused',
        other: 'End timer',
        go: true
      });
    };
  function closed() {
    if (s.phase !== 'read' || s.paused != null || left() <= 0) return;
    to({ ...s, paused: left() });
    question({
      title: 'Pause the focus timer?',
      text: `You left your book with ${time()} still to read.`,
      yes: 'Pause',
      icon: 'pause',
      no: 'Keep it running',
      other: 'End timer',
      go: false
    });
  }
  // quiet() comes first, so that waking the computer does not hide how long it slept.
  const stir = () => {
    quiet();
    if (!waiting) moved = Date.now();
    else if (held()) carryOn();
  };
  function tick() {
    quiet();
    if (waiting) still();
    if (running() && s.paused == null && left() <= 0) {
      if (s.phase === 'rest') {
        to({ phase: 'over', total: s.total });
        return over();
      }
      to({ phase: 'due', total: s.total, since: Date.now() });
    }
    // In the library there is no page to finish. A page left open for minutes will not be turned soon either.
    if (s.phase === 'due' && !s.told && (!reading() || Date.now() - s.since > WAIT)) due();
    draw();
  }
  function start(minutes = goals().focus) {
    moved = Date.now();
    waiting = false;
    card.hidden = true;
    to({ phase: 'read', total: minutes * MIN, end: Date.now() + minutes * MIN });
    close();
    if (goals().lock && reading() && !lock().on) {
      ours = true;
      lock().lock();
    }
  }
  function rest() {
    card.hidden = true;
    const m = goals().rest;
    to({ phase: 'rest', total: m * MIN, end: Date.now() + m * MIN });
    close();
  }
  function stop() {
    card.hidden = true;
    free();
    to({ phase: 'idle' });
  }
  const free = () => {
    if (ours && lock().on) lock().unlock();
    ours = false;
  };
  const pause = () => {
    moved = Date.now();
    waiting = false;
    to(s.paused == null ? { ...s, paused: left() } : { ...s, paused: undefined, end: Date.now() + s.paused });
  };
  function say(sign, title, text, [yes, go], [no, or]) {
    card.querySelector('use').setAttribute('href', '#i-' + sign);
    card.querySelector('b').textContent = title;
    card.querySelector('small').textContent = text;
    $('#rest-yes').textContent = yes;
    $('#rest-yes').onclick = go;
    $('#rest-no').textContent = no;
    $('#rest-no').onclick = or;
    card.hidden = false;
  }
  function due() {
    to({ ...s, told: true });
    free();
    say(
      'coffee',
      'Time for a break',
      `You read for ${many(Math.round(s.total / MIN))}.`,
      [`Take ${many(goals().rest)}`, rest],
      ['5 more minutes', () => start(5)]
    );
  }
  function over() {
    say(
      'timer',
      'Break over',
      `Ready for another ${many(goals().focus)}?`,
      ['Start reading', () => start()],
      ['Done', stop]
    );
  }
  // The minutes and seconds left, with a few words under them. Only the words are read aloud, and only when they change.
  function clockFace(m, now) {
    const t = $('#focus-left'),
      p = $('#focus-now p'),
      secs = Math.ceil(left() / 1000),
      words = running()
        ? s.paused != null ? 'Paused' : s.phase === 'rest' ? 'left of your break' : 'left to read'
        : now;
    t.hidden = !running();
    if (running()) {
      t.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      t.setAttribute('aria-label', `${many(m)} left`);
    }
    $('#focus-now').classList.toggle('held', s.paused != null);
    if (p.textContent !== words) p.textContent = words;
  }
  function draw() {
    const on = s.phase !== 'idle', part = running() ? 1 - left() / s.total : on ? 1 : 0, m = Math.ceil(left() / MIN);
    b.classList.toggle('going', on);
    b.classList.toggle('resting', s.phase === 'rest');
    b.classList.toggle('due', s.phase === 'due');
    b.classList.toggle('paused', s.paused != null);
    b.querySelector('use').setAttribute(
      'href',
      '#i-' + (s.paused != null ? 'pause' : s.phase === 'rest' || s.phase === 'over' ? 'coffee' : 'timer')
    );
    ring.style.strokeDashoffset = 100 - part * 100;
    const now = {
      idle: 'Focus timer',
      read: s.paused != null ? `Paused, ${many(m)} left` : `${many(m)} left to read`,
      due: 'Reading time is up',
      rest: `Break, ${many(m)} left`,
      over: 'Break over'
    }[s.phase];
    b.title = `${now} (P)`;
    b.setAttribute('aria-label', now === 'Focus timer' ? now : `Focus timer. ${now}`);
    $('#focus-now').hidden = !on;
    clockFace(m, now);
    $('#focus-set').hidden = on;
    $('#focus-go').hidden = on;
    $('#focus-go span').textContent = `Read for ${many(goals().focus)}`;
    $('#focus-pause').hidden = !running();
    $('#focus-pause span').textContent = s.paused != null ? 'Carry on' : 'Pause';
    $('#focus-pause use').setAttribute('href', s.paused != null ? '#i-play' : '#i-pause');
    $('#focus-stop').hidden = !on;
  }
  $('#focus-go').onclick = () => start();
  $('#focus-pause').onclick = pause;
  $('#focus-stop').onclick = stop;
  $('#rest-x').onclick = stop;
  // A reload carries on with the same stretch.
  ready.then(() => {
    if (s.phase !== 'idle') {
      if (s.phase === 'over') over();
      else if (s.told) s.told = false;
      to(s);
      tick();
    } else draw();
  });
  // A book opened while the timer is paused offers to carry on.
  const opened = say => {
    moved = Date.now();
    if (s.phase === 'read' && s.paused != null && !waiting) say(
      `The focus timer is paused with ${time()} left.`,
      { label: 'Carry on', run: () => { if (s.paused != null) carryOn(); } }
    );
  };
  return {
    draw,
    stir,
    closed,
    opened,
    turned: () => {
      stir();
      if (s.phase === 'due' && !s.told) due();
    },
    get phase() { return s.phase; }
  };
}
