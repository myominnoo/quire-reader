// Whether it is dark outside, worked out on this computer from the clock and the time zone. The location of the person is never asked for.
import places from './places.js';
const RAD = Math.PI / 180, DAY = 86400000, STEP = 5 * 60000;
export function here(zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '') {
  const [area, ...rest] = zone.split('/'), city = rest.join('/'), found = places[area]?.split(',').map(p => p.split(' ')).find(p => p[0] === city);
  // A zone without a place, such as UTC: take the longitude from the clock and a middling latitude.
  return found ? { name: city.split('/').pop().replaceAll('_', ' '), lat: +found[1], lon: +found[2] } : { name: '', lat: 30, lon: -new Date(new Date().getFullYear(), 0, 1).getTimezoneOffset() / 4 };
}
// The height of the sun in degrees, good to about a quarter of a degree (Astronomical Almanac, low precision).
export function height(t, { lat, lon }) {
  const n = t / DAY - 10957.5, g = (357.528 + .9856003 * n) * RAD, long = (280.46 + .9856474 * n + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * RAD, tilt = 23.439 * RAD;
  const dec = Math.asin(Math.sin(tilt) * Math.sin(long)), ra = Math.atan2(Math.cos(tilt) * Math.sin(long), Math.cos(long)), hour = ((280.46062 + 360.98564737 * n + lon) * RAD) - ra;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(hour)) / RAD;
}
export const down = (t, at) => height(t, at) < -.833;
const minutes = v => { const [h, m] = String(v).split(':').map(Number); return h * 60 + m; };
export const between = (t, from, to) => { const d = new Date(t), n = d.getHours() * 60 + d.getMinutes(), a = minutes(from), b = minutes(to); return a <= b ? n >= a && n < b : n >= a || n < b; };
// Is it night by the rule of the person? when: both, system, sunset or times.
export const night = ({ when, from, to }, system, t = Date.now(), at = here()) => when === 'times' ? between(t, from, to) : when !== 'sunset' && system || when !== 'system' && down(t, at);
// The next sunset or sunrise, or null near the poles when there is none within a day.
export function next(t = Date.now(), at = here()) {
  const now = down(t, at); let a = t, b; for (b = t + STEP; b <= t + DAY; a = b, b += STEP) if (down(b, at) !== now) break; if (b > t + DAY) return null;
  while (b - a > 30000) { const m = (a + b) / 2; if (down(m, at) === now) a = m; else b = m; } return { at: b, rise: now };
}
