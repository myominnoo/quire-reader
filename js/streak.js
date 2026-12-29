// Days, goals and streaks. Nothing here touches the page or a clock of its own, so it can be checked on any date.
// Days are local dates, "2026-12-27", and weeks start on Monday.
const two = n => String(n).padStart(2, '0');
export const day = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
export const date = k => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};
export const step = (k, n) => {
  const d = date(k);
  d.setDate(d.getDate() + n);
  return day(d);
};
export const weekday = k => (date(k).getDay() + 6) % 7;
export const monday = k => step(k, -weekday(k));
// The goal as it was on that day. A new goal counts from the day it is set, so it never rewrites the past.
export function rule(goals, k) {
  let r = goals.log?.[0] || goals;
  for (const e of goals.log || []) if (e.from <= k) r = e;
  return r;
}
export function logged(was, now, today) {
  const entry = (from, { minutes, days, free }) => ({ from, minutes, days, free }),
    old = (was.log?.length ? was.log : [entry('', was)]).filter(e => e.from < today);
  return [...old, entry(today, now)];
}
export const met = (goals, k, seconds) => {
  const r = rule(goals, k);
  return r.minutes > 0 && seconds >= r.minutes * 60;
};
// seconds: { day: seconds read }. A day that is not a reading day never breaks a streak, and adds to it when the goal is met.
// With `free`, one missed reading day in each week is forgiven. Today counts once its goal is met, and is never a miss.
export function streak(seconds, goals, today) {
  const first = Object.keys(seconds).filter(k => k <= today).sort()[0];
  let run = 0, best = 0, spent = '';
  for (let k = first; k && k <= today; k = step(k, 1)) {
    const r = rule(goals, k);
    if (!r.minutes) continue;
    if (met(goals, k, seconds[k] || 0)) {
      run++;
      best = Math.max(best, run);
      continue;
    }
    if (k === today || !run || !r.days.includes(weekday(k))) continue;
    if (r.free && spent !== monday(k)) spent = monday(k);
    else run = 0;
  }
  return { now: run, best };
}
// An estimate is not given to the minute.
export const about = s => s >= 7200 ? `${Math.round(s / 3600)} hours` : span(Math.max(300, Math.round(s / 300) * 300));
export const span = s => {
  const m = Math.round(s / 60);
  return m < 1
    ? s > 0 ? 'under a minute' : '0 min'
    : m < 60
    ? `${m} min`
    : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};
