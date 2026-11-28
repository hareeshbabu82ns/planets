import { BODIES, BODY_MAP, J2000_JD } from '../src/bodies.ts';
import { analyticPosition, astroTime, setMoonFits } from '../src/ephemeris.ts';
import fs from 'node:fs';
setMoonFits(JSON.parse(fs.readFileSync('public/data/moonfit.json','utf8')));
const onlyIds = process.argv[3]?.split(',');
const ms = process.argv[2] ? Date.parse(process.argv[2]) : Date.now();
const t = astroTime(ms);
const jd = t.tt + J2000_JD;
const centerOf = (id: string) => BODY_MAP[id].horizons.replace(';', '');
for (const b of BODIES) {
  if (!b.parent) continue;
  if (onlyIds && !onlyIds.includes(b.id)) continue;
  const center = centerOf(b.parent);
  const u = `http://127.0.0.1:5599/api/horizons?cmd=${encodeURIComponent(b.horizons)}&center=${center}&start=${jd}&stop=${jd + 1}&step=1440`;
  const r = await (await fetch(u)).json() as any;
  if (!r.v) { console.log(b.id, 'ERR', r.error); continue; }
  const h = r.v.slice(0, 3);
  const a = analyticPosition(b, t);
  const d = Math.hypot(a[0]-h[0], a[1]-h[1], a[2]-h[2]);
  const rr = Math.hypot(...h as [number,number,number]);
  const ang = Math.acos(Math.min(1,(a[0]*h[0]+a[1]*h[1]+a[2]*h[2])/(rr*Math.hypot(...a)))) * 180/Math.PI;
  console.log(b.id.padEnd(10), 'err km', d.toFixed(0).padStart(10), ' angle deg', ang.toFixed(3).padStart(8), ' r', rr.toExponential(3));
}
