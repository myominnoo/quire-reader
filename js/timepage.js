// Reading time on the Home page (library.js adds the books above it), the goal controls in Settings, and today's line in the focus panel.
import { $, $$, el, icon } from './dom.js';
import * as time from './time.js';
import * as prefs from './prefs.js';
import * as shelf from './shelf.js';
import { setRange } from '../lib/shared-ui/js/index.js';
import { arrive, RISE } from './arrive.js';
import { day, date, step, weekday, monday, rule, met, streak, logged, span, about } from './streak.js';
const days = n => `${n} day${n === 1 ? '' : 's'}`;
const NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  long = k => date(k).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
  short = k => date(k).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const USUAL = {
  on: true,
  minutes: 20,
  days: [0, 1, 2, 3, 4, 5, 6],
  free: true,
  focus: 25,
  rest: 5,
  lock: false,
  log: []
};

export function initTime({ toast, openId, settings, face, changed, now }) {
  const goals = { ...USUAL, ...prefs.get('goals', {}) };
  let every = false, job = 0;
  prefs.on('goals', v => {
    Object.assign(goals, v);
    show();
  });
  const set = change => {
    const was = { ...goals };
    Object.assign(goals, change);
    if (['minutes', 'days', 'free'].some(k => k in change)) goals.log = logged(was, goals, day());
    prefs.save('goals', goals);
    show();
  };
  const today = () => {
    const s = time.all().days[day()] || 0, r = rule(goals, day());
    return { s, goal: r.minutes * 60, run: streak(time.all().days, goals, day()) };
  };
  time.setup({
    counting: () => goals.on,
    passed: (was, is) => {
      const goal = goals.minutes * 60;
      if (!goal || was >= goal || is < goal) return;
      const n = streak({ ...time.all().days, [day()]: is }, goals, day()).now;
      toast(`You reached today’s goal of ${goals.minutes} minutes.${n > 1 ? ` ${days(n)} in a row.` : ''}`);
    }
  });

  /* Settings, Goals */
  $$('[data-goal]').forEach(g => {
    const k = g.dataset.goal;
    if (g.localName === 'input') g.oninput = () => set({ [k]: g.type === 'checkbox' ? g.checked : +g.value });
    else g.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (k !== 'days') return set({ [k]: b.value === 'true' });
      const d = +b.value, next = goals.days.includes(d) ? goals.days.filter(x => x !== d) : [...goals.days, d].sort();
      if (next.length) set({ days: next });
      else toast('Keep at least one reading day.');
    };
  });
  $('#goals-days').append(...NAMES.map((n, i) => {
    const b = el('button', '', n);
    b.value = i;
    b.setAttribute('aria-label', date(step('2026-01-05', i)).toLocaleDateString(undefined, { weekday: 'long' }));
    return b;
  }));
  function controls() {
    $$('[data-goal]').forEach(
      g => {
        const v = goals[g.dataset.goal];
        if (g.type === 'checkbox') g.checked = v;
        else if (g.localName === 'input') {
          setRange(g, v);
          const t = !v ? 'No goal' : `${v} minutes`;
          g.setAttribute('aria-valuetext', t);
          g.closest('.slide').querySelector('output').textContent = t;
        } else g.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', g.dataset.goal === 'days' ? v.includes(+b.value) : String(v) === b.value));
      }
    );
  }

  function line() {
    const { s, goal, run } = today(), on = now(), more = on && time.left(on.id, on.pct);
    $('#focus-day').textContent = !goals.on ? 'Reading time is not being counted.' : [
      goal ? `${Math.floor(s / 60)} of ${goal / 60} minutes read today.` : `${span(s)} read today.`,
      run.now > 1 && `${days(run.now)} in a row.`,
      more && `About ${about(more)} left in this book.`
    ].filter(Boolean).join(' ');
    const c = $('#streak');
    c.textContent = goals.on && run.now > 1 ? run.now : '';
    c.hidden = !c.textContent;
    c.setAttribute('aria-label', `${days(run.now)} in a row`);
  }
  function show() {
    controls();
    line();
    changed();
    if (seen()) draw();
  }
  // Not while a book is open: Home is drawn again on the way back to it.
  const seen = () => !$('#home-page').hidden && !$('#library').hidden;
  let soon;
  time.onChange(() => {
    clearTimeout(soon);
    soon = setTimeout(() => {
      line();
      if (seen()) draw();
    }, 50);
  });

  /* The page */
  // With room for it, the books go in a panel of their own at the right (app.css has the same width), and the calendar shows a year.
  const page = $('#home-page'),
    beside = () => page.clientWidth >= 1060,
    main = () => page.clientWidth - (beside() ? Math.min(440, page.clientWidth * .3) + 20 : 0);
  const weeks = () => main() >= 1000 ? 52 : page.clientWidth >= 700 ? 26 : 12, shape = () => `${weeks()} ${beside()}`;
  let drawn = '', looks = '', share0 = 0;
  // The squares fill the width there is.
  const squares = most => {
    const m = page.querySelector('.heat');
    if (m) m.style.setProperty(
      '--cell',
      Math.max(
        12,
        Math.min(
          most,
          Math.floor((m.clientWidth - 40 - m.querySelector('.names').offsetWidth - 10 + 4) / weeks() * 4) / 4 - 4
        )
      )
        + 'px'
    );
  };
  // Beside the panel, Home is as tall as the window and does not scroll. In a low window it gives up room in steps until it fits:
  // smaller covers, then no other books (the panel has them), then smaller cards and squares, then no list of days.
  function fit() {
    const grid = $('#home-in'), days = page.querySelector('.by-day'), heat = page.querySelector('.heat');
    let step = beside() && days?.open ? 2 : 0;
    for (; ; step++) {
      grid.dataset.snug = step;
      squares(step > 2 ? 16 : 26);
      if (!beside() || step > 3) return;
      const last = heat || $('#home-also'),
        spare = grid.clientHeight - (
          last.offsetTop + last.offsetHeight + (days ? days.open ? 104 : 52 : 0) - grid.offsetTop
        );
      if (spare < 0) continue;
      if (step > 2 && heat) squares(Math.min(26, 16 + Math.floor(spare / 7)));
      return;
    }
  }
  new ResizeObserver(() => {
    if (!seen() || !page.clientWidth || !drawn) return;
    if (shape() !== drawn) draw();
    else fit();
  }).observe(page);
  new ResizeObserver(() => { if (seen() && drawn && shape() === drawn) fit(); }).observe($('#shelf-scroll'));
  async function draw() {
    const mine = ++job, { days: read, books } = time.all(), recs = await shelf.list().catch(() => []);
    if (mine !== job) return;
    const box = $('#time-body'),
      { s, goal, run } = today(),
      k0 = day(),
      free = !rule(goals, k0).days.includes(weekday(k0)),
      parts = [];
    const known = Object.values(books).filter(b => b.s >= 30).sort((a, b) => b.last.localeCompare(a.last) || b.s - a.s),
      faces = new Map(known.map(b => [b.id, face(recs.find(r => r.id === b.id), b.id)]));
    // Nothing is replaced while it would look the same.
    const look = JSON.stringify([
      k0,
      read,
      goals,
      every,
      shape(),
      known.map(b => {
        const r = recs.find(r => r.id === b.id);
        return [b, r?.title, r?.pct, r?.mark, r && time.left(b.id, r.pct || 0), faces.get(b.id).outerHTML];
      })
    ]);
    drawn = shape();
    if (look === looks && box.children.length) {
      fit();
      return enter(box, share0, share0);
    }
    looks = look;
    const scrolled = box.querySelector('.shelfful')?.scrollTop || 0;
    if (!goals.on) {
      const p = el('p', 'soft', 'Quire is not counting your reading time.'), b = el('button', 'quiet', 'Turn on');
      b.onclick = () => set({ on: true });
      const d = el('div', 'off');
      d.append(p, b);
      parts.push(d);
    }
    const any = Object.keys(read).length > 0;
    const top = el('div', 'today'), dial = el('div', 'dial'), share = goal ? Math.min(1, s / goal) : 0;
    dial.innerHTML = `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="53"/><circle cx="60" cy="60" r="53" pathLength="100" style="stroke-dashoffset:${100 - share * 100}"${share ? '' : ' hidden'}/></svg>`;
    const mid = el('p');
    mid.append(el('b', '', Math.floor(s / 60)), el('span', '', goal ? `of ${goal / 60} min` : 'minutes'));
    dial.append(mid);
    const say = el('div');
    say.append(
      el(
        'h3',
        '',
        !goal
          ? 'Read today'
          : s >= goal
          ? 'Goal reached'
          : free
          ? 'A day off'
          : `${Math.ceil((goal - s) / 60)} min to go today`
      ),
      el(
        'p',
        'soft',
        !goal
          ? 'Set a daily goal to keep a streak.'
          : s >= goal
          ? 'Anything more today is extra.'
          : free
          ? 'Your streak is safe. Reading today still counts towards it.'
          : run.now
          ? `Reach it to make ${days(run.now + 1)} in a row.`
          : 'Reach it to start a streak.'
      )
    );
    const stats = el('dl'),
      week = Object.entries(read).filter(([k]) => k >= monday(k0) && k <= k0).reduce((n, [, v]) => n + v, 0);
    for (const [i, name, v] of [
      ...goal ? [['flame', 'Streak', days(run.now)], ['circle-check', 'Longest', days(run.best)]] : [],
      ['clock', 'This week', span(week)]
    ]) {
      const d = el('div'), t = el('dt');
      t.innerHTML = icon(i);
      t.append(name);
      d.append(t, el('dd', '', v));
      stats.append(d);
    }
    say.append(stats);
    const set = el('button', 'quiet');
    set.innerHTML = icon('target') + 'Goals';
    set.onclick = () => settings('goals');
    top.append(dial, say, set);
    if (goals.on) parts.push(top);
    const was = share0;
    share0 = share;
    if (!any) {
      box.replaceChildren(...parts);
      fit();
      return enter(box, was, share);
    }

    const WEEKS = weeks();
    // One square for each day. Darker means closer to that day's goal.
    const start = step(monday(k0), -7 * (WEEKS - 1)),
      all = [...Array(WEEKS * 7).keys()].map(i => step(start, i)).filter(k => k <= k0),
      level = k => {
        const v = read[k] || 0, g = rule(goals, k).minutes * 60 || 1200;
        return !v ? 0 : v >= g ? 3 : v >= g / 2 ? 2 : 1;
      };
    const tell = k =>
      `${long(k)}: ${read[k] ? span(read[k]) : 'no reading'}${met(goals, k, read[k] || 0) ? ', goal reached' : ''}`;
    const head = el('div', 'lines'), out = el('p', 'soft');
    head.append(el('h3', '', `Last ${WEEKS} weeks`), out);
    const usual = `${days(all.filter(k => read[k]).length)} with reading`;
    out.textContent = usual;
    const map = el('div', 'heat'), grid = el('div', 'cells'), side = el('div', 'names'), over = el('div', 'months');
    grid.setAttribute('role', 'img');
    grid.setAttribute('aria-label', `Reading in the last ${WEEKS} weeks. ${usual}. The list below has each day.`);
    side.append(...NAMES.map((n, i) => el('span', '', i % 2 ? '' : n)));
    side.setAttribute('aria-hidden', true);
    over.setAttribute('aria-hidden', true);
    let had = '';
    for (let i = 0; i < WEEKS; i++) {
      const k = step(start, i * 7),
        m = date(k).toLocaleDateString(undefined, { month: 'short' }),
        last = i === WEEKS - 1;
      over.append(
        el('span', '', m !== had && !last && (i || date(step(k, 7)).getMonth() === date(k).getMonth()) ? m : '')
      );
      had = m;
    }
    grid.append(...all.map(k => {
      const c = el('i', k === k0 ? 'now' : '');
      c.dataset.level = level(k);
      c.dataset.day = k;
      return c;
    }));
    grid.onpointermove = grid.onpointerdown = e => {
      const c = e.target.closest('[data-day]');
      if (c) out.textContent = tell(c.dataset.day);
    };
    grid.onpointerleave = e => { if (e.pointerType === 'mouse') out.textContent = usual; };
    const key = el('div', 'key');
    key.append('Less', ...[0, 1, 2, 3].map(n => {
      const i = el('i');
      i.dataset.level = n;
      return i;
    }), goal ? 'Goal reached' : 'More');
    key.setAttribute('aria-hidden', true);
    map.append(over, side, grid, key);
    parts.push(head, map);
    const list = all.filter(k => read[k]).reverse();
    if (list.length) {
      const d = el('details', 'by-day'), h = el('summary', '', 'Show each day'), t = el('table');
      h.insertAdjacentHTML('beforeend', icon('chevron-down'));
      t.innerHTML = '<thead><tr><th scope="col">Day</th><th scope="col">Read</th><th scope="col">Goal</th></tr></thead><tbody></tbody>';
      t.tBodies[0].append(...list.map(k => {
        const r = el('tr');
        r.append(
          el('td', '', long(k)),
          el('td', '', span(read[k])),
          el('td', '', met(goals, k, read[k]) ? 'Reached' : '')
        );
        return r;
      }));
      d.append(h, t);
      d.ontoggle = fit;
      d.open = box.querySelector('.by-day')?.open || false;
      parts.push(d);
    }

    const panel = el('section', beside() ? 'books beside' : 'books'), roll = el('div', 'shelfful');
    panel.setAttribute('aria-label', 'Time for each book');
    panel.append(el('h3', '', 'Books'), roll);
    parts.push(panel);
    if (!known.length) roll.append(
      el(
        'p',
        'soft',
        'Books appear here once you have read them for a little while. Time counts while you turn pages, and stops after three quiet minutes.'
      )
    );
    const rows = el('ul', 'spent');
    rows.append(
      ...known.slice(0, every || beside() ? undefined : 8).map(
        b => {
          const r = recs.find(r => r.id === b.id),
            li = el('li'),
            go = el('button'),
            text = el('span', 'mid'),
            more = r && time.left(b.id, r.pct || 0),
            done = r && (r.mark === 'done' || !r.mark && r.pct >= .995),
            bar = el('i'),
            pct = done ? 1 : r?.pct || 0;
          bar.style.width = pct * 100 + '%';
          // The filled part is what has been read, and the rest is what is left. A book no longer here has no place to show.
          const track = el('span', 'length');
          track.append(bar);
          track.hidden = !r;
          text.append(el('b', '', r?.title || b.title || 'A book no longer here'), track, el('small', '', [
            `Last read ${short(b.last)}`,
            done ? 'finished' : r && `${Math.round(pct * 100)}% read`,
            !done && more ? `about ${about(more)} left` : ''
          ].filter(Boolean).join(', ')));
          go.append(faces.get(b.id), text, el('span', 'much', span(b.s)));
          go.disabled = !r;
          go.onclick = () => openId(b.id);
          li.append(go);
          return li;
        }
      )
    );
    roll.append(rows);
    if (known.length > 8 && !beside()) {
      const b = el('button', 'link', every ? 'Show fewer' : `Show all ${known.length}`);
      b.onclick = () => {
        every = !every;
        draw();
      };
      roll.append(b);
    }
    box.replaceChildren(...parts);
    fit();
    roll.scrollTop = scrolled;
    const fade = () => {
      roll.classList.toggle('up', roll.scrollTop > 4);
      roll.classList.toggle('down', roll.scrollHeight - roll.scrollTop - roll.clientHeight > 4);
    };
    roll.onscroll = fade;
    new ResizeObserver(fade).observe(roll);
    enter(box, was, share);
  }
  // Each part rises in turn, the ring and bars fill, and the calendar opens from left to right.
  function enter(box, was, share) {
    const all = s => [...box.querySelectorAll(s)],
      one = (part, s, delay) => all(s).forEach(e => arrive.play(part, e, RISE, { delay }));
    one('today', ':scope>:is(.today,.off)', 60);
    one('calendar', ':scope>:is(.lines,.heat,.by-day)', 180);
    const cells = box.querySelector('.cells'), books = box.querySelector('.books');
    if (cells) arrive.play(
      'cells',
      cells,
      { clipPath: ['inset(-4px 100% -4px -4px)', 'inset(-4px)'] },
      { delay: 260, duration: 1100 }
    );
    const ring = box.querySelector('.dial circle+circle'), to = 100 - share * 100;
    if (ring && share) {
      arrive.play('ring', ring, { strokeDashoffset: [100, to] }, { delay: 160, duration: 1100 });
      if (was && was !== share) arrive.play(
        `ring ${share}`,
        ring,
        { strokeDashoffset: [100 - was * 100, to] },
        { duration: 700 }
      );
    }
    if (books) arrive.play(
      'books',
      books,
      books.matches('.beside')
        ? [{ opacity: 0, transform: 'translateX(36px)' }, { opacity: 1, transform: 'none' }]
        : RISE,
      { delay: 120 }
    );
    all('.length i')
      .slice(0, 16)
      .forEach(
        (b, i) =>
          arrive.play(`bar ${i}`, b, { transform: ['scaleX(0)', 'none'] }, { delay: 240 + i * 40, duration: 900 })
      );
  }
  controls();
  time.load().catch(console.error).then(line);
  return {
    goals: () => goals,
    draw,
    line,
    enter: () => {
      draw();
      time.load().catch(console.error);
    }
  };
}
