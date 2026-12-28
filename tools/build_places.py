"""Writes js/places.js: roughly where each time zone is, from the public-domain tz database. Run again only if zones change."""
import re, pathlib
Z = pathlib.Path('/usr/share/zoneinfo'); R = pathlib.Path(__file__).resolve().parent.parent
def deg(t):
    sign, n = (-1 if t[0] == '-' else 1), t[1:]; d = len(n) - (4 if len(n) > 5 else 2)
    return round(sign * (int(n[:d]) + int(n[d:d+2]) / 60))
at = {}
for l in (Z/'zone.tab').read_text().splitlines():
    if l.startswith('#'): continue
    _, c, name = l.split('\t')[:3]; at[name] = tuple(map(deg, re.match(r'([+-]\d+)([+-]\d+)', c).groups()))
# Browsers still report some older names, such as Asia/Calcutta.
for l in (Z/'tzdata.zi').read_text().splitlines():
    p = l.split()
    if p and p[0] == 'L' and '/' in p[2] and p[1] in at and p[2] not in at and not p[2].startswith(('Etc/', 'US/')): at[p[2]] = at[p[1]]
areas = {}
for name, (a, b) in sorted(at.items()): area, city = name.split('/', 1); areas.setdefault(area, []).append(f'{city} {a} {b}')
out = "// Roughly where each time zone is: city, latitude, longitude, in whole degrees. Made by tools/build_places.py from the public-domain tz database.\nexport default {\n" + ''.join(f"  {k}: '{','.join(v)}',\n" for k, v in areas.items()) + '};\n'
(R/'js/places.js').write_text(out); print(len(at), 'zones,', len(out), 'bytes')
