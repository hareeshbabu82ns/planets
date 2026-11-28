// Fits a compact secular + slowly-varying residual model for each non-Galilean moon
// against JPL Horizons state vectors (1900–2100). Output: public/data/moonfit.json
// Run:  node scripts/fitmoons.ts
import fs from 'node:fs';
import { BODIES, BODY_MAP, J2000_JD } from '../src/bodies.ts';
import { frameBasis, astroTime } from '../src/ephemeris.ts';
import type { BodyDef } from '../src/bodies.ts';
import * as A from 'astronomy-engine';

const GM: Record<string, number> = { mars: 42828.37, jupiter: 126686534, saturn: 37931207.7, uranus: 5793951.3, neptune: 6835099.5, pluto: 975.5 };
const START = 1900, STOP = 2100; // years
const KNOT = 1; // years between knots
const DEG = 180 / Math.PI;
const wrap = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: number[]) => Math.hypot(a[0], a[1], a[2]);

const yearToJd = (y: number) => J2000_JD + (y - 2000) * 365.25;

async function fetchStates(def: BodyDef, stepDays: number) {
  const center = BODY_MAP[def.parent!].horizons;
  const stepMin = Math.round(stepDays * 1440);
  const out: { jd: number; r: number[]; v: number[] }[] = [];
  // split into chunks of <= 40000 lines
  const total = ((STOP - START) * 365.25) / (stepMin / 1440);
  const chunks = Math.ceil(total / 40000);
  const span = (STOP - START) / chunks;
  for (let c = 0; c < chunks; c++) {
    const s = yearToJd(START + c * span), e = yearToJd(START + (c + 1) * span);
    const q = new URLSearchParams({
      format: 'json', COMMAND: `'${def.horizons}'`, OBJ_DATA: 'NO', EPHEM_TYPE: 'VECTORS', CENTER: `'500@${center}'`,
      START_TIME: `'JD ${s}'`, STOP_TIME: `'JD ${e}'`, STEP_SIZE: `'${stepMin} m'`, REF_PLANE: 'ECLIPTIC', REF_SYSTEM: 'ICRF',
      OUT_UNITS: 'KM-S', VEC_TABLE: '2', CSV_FORMAT: 'YES', VEC_LABELS: 'NO',
    });
    const cacheFile = `.cache/fit_${def.id}_${c}_${stepMin}.txt`;
    let text: string;
    if (fs.existsSync(cacheFile)) text = fs.readFileSync(cacheFile, 'utf8');
    else {
      const r = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + q);
      text = ((await r.json()) as any).result;
      fs.mkdirSync('.cache', { recursive: true });
      fs.writeFileSync(cacheFile, text);
    }
    const a = text.indexOf('$$SOE'), b = text.indexOf('$$EOE');
    if (a < 0) throw new Error(def.id + ': ' + text.slice(0, 2000));
    for (const line of text.slice(a + 5, b).trim().split('\n')) {
      const f = line.split(',').map(Number);
      if (out.length && f[0] <= out[out.length - 1].jd) continue;
      out.push({ jd: f[0], r: [f[2], f[3], f[4]], v: [f[5], f[6], f[7]] });
    }
  }
  return out;
}

function linfit(x: number[], y: number[]) {
  const n = x.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i]; sxx += x[i] * x[i]; sxy += x[i] * y[i]; }
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  return { a: (sy - b * sx) / n, b };
}

function solve3(M: number[][], v: number[]) {
  // Cramer's rule
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M);
  return [0, 1, 2].map((k) => det(M.map((row, i) => row.map((x, j) => (j === k ? v[i] : x)))) / D);
}

function unwrapSeq(vals: number[], t: number[], rate: number) {
  const out = [vals[0]];
  for (let k = 1; k < vals.length; k++) {
    const pred = out[k - 1] + rate * (t[k] - t[k - 1]);
    out.push(pred + wrap(vals[k] - pred));
  }
  return out;
}

async function fitMoon(def: BodyDef) {
  const el = def.elements!;
  const P = def.orbitPeriodDays;
  const step = el.e > 0.3 ? Math.min(9.1234, P / 80) : 9.1234;
  const S = await fetchStates(def, step);
  const mu = GM[def.parent!];
  const ty: number[] = [], lam: number[] = [], Om: number[] = [], inc: number[] = [], rr: number[] = [];
  const nrm: number[][] = [], ecc: number[] = [], vpi: number[] = [];
  for (const s of S) {
    const time = astroTime(Date.UTC(2000, 0, 1, 12) + (s.jd - J2000_JD) * 86400000);
    const [bx, by, bz] = frameBasis(def, el, time);
    const r = [dot(s.r, bx), dot(s.r, by), dot(s.r, bz)];
    const v = [dot(s.v, bx), dot(s.v, by), dot(s.v, bz)];
    const h = cross(r, v);
    const N = h.map((x) => x / norm(h));
    let node = [-N[1], N[0], 0];
    const nl = norm(node);
    node = nl < 1e-12 ? [1, 0, 0] : node.map((x) => x / nl);
    const Q = cross(N, node);
    const Omega = Math.atan2(node[1], node[0]) * DEG;
    const u = Math.atan2(dot(r, Q), dot(r, node)) * DEG;
    const rm = norm(r);
    const v2 = dot(v, v);
    const rv = dot(r, v);
    const ev = r.map((x, i) => ((v2 - mu / rm) * x - rv * v[i]) / mu);
    ty.push((s.jd - J2000_JD) / 365.25);
    lam.push(Omega + u);
    Om.push(Omega);
    inc.push(Math.acos(N[2]) * DEG);
    rr.push(rm);
    nrm.push(N);
    ecc.push(norm(ev));
    vpi.push(Omega + Math.atan2(dot(ev, Q), dot(ev, node)) * DEG);
  }
  const n0 = (360 / P) * 365.25; // deg/yr
  // global node
  const sgn = Math.cos((el.i * Math.PI) / 180) >= 0 ? 1 : -1;
  const meanInc = inc.reduce((a, b) => a + b, 0) / inc.length;
  let O0 = 0, Od = 0;
  if (Math.abs(Math.sin(meanInc / DEG)) > 2e-3) {
    const rate0 = el.Pnode ? (-sgn * 360) / el.Pnode : 0;
    const Ou = unwrapSeq(Om, ty, rate0);
    const f = linfit(ty, Ou);
    O0 = f.a; Od = f.b;
  }
  // global eccentricity & periapsis
  const eMean = ecc.reduce((a, b) => a + b, 0) / ecc.length;
  let e = 0, w0 = 0, wd = 0;
  if (eMean > 0.003) {
    e = eMean;
    const rate0 = el.Papsis ? (sgn * 360) / el.Papsis : 0;
    const wu = unwrapSeq(vpi, ty, rate0);
    const f = linfit(ty, wu);
    w0 = f.a; wd = f.b;
  }
  // convert true longitude to mean longitude using global e, varpi
  const Lobs = lam.map((l, k) => {
    if (e === 0) return l;
    const w = w0 + wd * ty[k];
    const nu = (l - w) / DEG;
    const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
    return (E - e * Math.sin(E)) * DEG + w;
  });
  const Lu = unwrapSeq(Lobs, ty, n0);
  const g = linfit(ty, Lu);
  const L0 = g.a, n = g.b;
  // semi-major axis from mean radius
  const a = rr.reduce((x, y) => x + y, 0) / rr.length / (1 + (e * e) / 2);

  // knots
  const ks = START - 2000, nk = Math.round((STOP - START) / KNOT) + 1;
  const half = Math.max(0.5 * KNOT, (1.1 * P) / 365.25);
  const c: number[] = [], sa: number[] = [], sb: number[] = [], nx: number[] = [], ny: number[] = [], nz: number[] = [];
  let lo = 0;
  for (let k = 0; k < nk; k++) {
    const tk = ks + k * KNOT;
    while (lo < ty.length && ty[lo] < tk - half) lo++;
    const idx: number[] = [];
    for (let j = lo; j < ty.length && ty[j] <= tk + half; j++) idx.push(j);
    // pass 1: mean residual
    const res = idx.map((j) => Lu[j] - (L0 + n * ty[j]));
    const c1 = res.reduce((x, y) => x + y, 0) / res.length;
    let A = 0, B = 0, C = c1;
    if (e < 0.1 && idx.length > 8) {
      // pass 2: r = C + A sin x + B cos x
      const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], V = [0, 0, 0];
      idx.forEach((j, q) => {
        const x = (L0 + n * ty[j] + c1 - (w0 + wd * ty[j])) / DEG;
        const bvec = [1, Math.sin(x), Math.cos(x)];
        for (let p = 0; p < 3; p++) { V[p] += bvec[p] * res[q]; for (let s = 0; s < 3; s++) M[p][s] += bvec[p] * bvec[s]; }
      });
      [C, A, B] = solve3(M, V);
    }
    c.push(C); sa.push(A); sb.push(B);
    // mean normal, rotated by -Og
    let m = [0, 0, 0];
    for (const j of idx) {
      const Og = (O0 + Od * ty[j]) / DEG;
      const cg = Math.cos(-Og), sg = Math.sin(-Og);
      const Nn = nrm[j];
      m[0] += cg * Nn[0] - sg * Nn[1];
      m[1] += sg * Nn[0] + cg * Nn[1];
      m[2] += Nn[2];
    }
    const ml = norm(m);
    m = m.map((x) => x / ml);
    nx.push(m[0]); ny.push(m[1]); nz.push(m[2]);
  }
  const rd = (x: number, d: number) => Number(x.toFixed(d));
  return {
    L0: rd(L0, 6), n: rd(n, 6), a: rd(a, 1), e: rd(e, 6), w0: rd(w0, 4), wd: rd(wd, 6), O0: rd(O0, 4), Od: rd(Od, 6),
    ks, kd: KNOT,
    c: c.map((x) => rd(x, 3)), sa: sa.map((x) => rd(x, 3)), sb: sb.map((x) => rd(x, 3)),
    nx: nx.map((x) => rd(x, 6)), ny: ny.map((x) => rd(x, 6)), nz: nz.map((x) => rd(x, 7)),
  };
}

const only = process.argv[2];
const outFile = 'public/data/moonfit.json';
const result: Record<string, unknown> = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : {};
for (const b of BODIES) {
  if (b.kind !== 'moon' || b.model !== 'kepler') continue;
  if (only && b.id !== only) continue;
  process.stdout.write(b.id + ' ... ');
  try {
    result[b.id] = await fitMoon(b);
    console.log('ok');
  } catch (err) {
    console.log('FAILED', String(err).slice(0, 300));
  }
}
fs.writeFileSync(outFile, JSON.stringify(result));
console.log('wrote', outFile, fs.statSync(outFile).size, 'bytes');
void A;
