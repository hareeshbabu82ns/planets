// Analytic ephemeris. All outputs are J2000 mean-ecliptic coordinates in km,
// relative to the body's parent (planets/dwarfs: Sun centre; moons: planet centre).
import * as A from 'astronomy-engine';
import { BODY_MAP, KM_PER_AU, J2000_JD } from './bodies.ts';
import type { BodyDef, MeanElements } from './bodies.ts';

export type V3 = [number, number, number];
const DEG = Math.PI / 180;

const R = A.Rotation_EQJ_ECL().rot;
/** Equatorial J2000 (EQJ) -> ecliptic J2000 (ECL) */
export function eqjToEcl(x: number, y: number, z: number): V3 {
  return [
    R[0][0] * x + R[1][0] * y + R[2][0] * z,
    R[0][1] * x + R[1][1] * y + R[2][1] * z,
    R[0][2] * x + R[1][2] * y + R[2][2] * z,
  ];
}
export function eclToEqj(x: number, y: number, z: number): V3 {
  return [
    R[0][0] * x + R[0][1] * y + R[0][2] * z,
    R[1][0] * x + R[1][1] * y + R[1][2] * z,
    R[2][0] * x + R[2][1] * y + R[2][2] * z,
  ];
}

/** Solve Kepler's equation, returns eccentric anomaly */
function kepler(M: number, e: number): number {
  let E = e < 0.8 ? M : Math.PI;
  for (let k = 0; k < 30; k++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

// Pole cache for "equatorial" frames (planet pole direction from IAU model via astronomy-engine)
const poleCache: Record<string, { tt: number; ra: number; dec: number }> = {};
function planetPole(parent: string, time: A.AstroTime): { ra: number; dec: number } {
  const c = poleCache[parent];
  if (c && Math.abs(c.tt - time.tt) < 30) return c;
  const def = BODY_MAP[parent];
  const ax = A.RotationAxis(def.astroBody as A.Body, time);
  const v = { tt: time.tt, ra: ax.ra * 15, dec: ax.dec };
  poleCache[parent] = v;
  return v;
}

/** Reference-plane basis vectors (expressed in ecliptic J2000) for a moon's element frame */
export function frameBasis(def: BodyDef, el: MeanElements, time: A.AstroTime): [V3, V3, V3] {
  if (el.frame === 'ecliptic') return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  let ra: number, dec: number;
  if (el.frame === 'laplace') {
    ra = el.poleRa!;
    dec = el.poleDec!;
  } else {
    const p = planetPole(def.parent!, time);
    ra = p.ra;
    dec = p.dec;
  }
  const cra = Math.cos(ra * DEG), sra = Math.sin(ra * DEG);
  const cd = Math.cos(dec * DEG), sd = Math.sin(dec * DEG);
  const z: V3 = [cd * cra, cd * sra, sd];
  const x: V3 = [-sra, cra, 0];
  const y: V3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return [eqjToEcl(...x), eqjToEcl(...y), eqjToEcl(...z)];
}

// ---------------------------------------------------------------------------------
// Fitted moon model (coefficients produced by scripts/fitmoons.ts from JPL Horizons)
export interface MoonFit {
  L0: number; n: number; a: number; e: number; w0: number; wd: number; O0: number; Od: number;
  ks: number; kd: number; c: number[]; sa: number[]; sb: number[]; nx: number[]; ny: number[]; nz: number[];
}
let FITS: Record<string, MoonFit> = {};
export function setMoonFits(f: Record<string, MoonFit>) {
  FITS = f;
}
export function hasFit(id: string) {
  return !!FITS[id];
}

function interpKnots(arr: number[], u: number): number {
  const n = arr.length;
  if (u <= 0) return arr[0];
  if (u >= n - 1) return arr[n - 1];
  const i = Math.floor(u);
  const f = u - i;
  // Catmull-Rom
  const p0 = arr[Math.max(0, i - 1)], p1 = arr[i], p2 = arr[i + 1], p3 = arr[Math.min(n - 1, i + 2)];
  return p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)));
}

/** Map mean longitude -> (true longitude, radius) for given e, varpi (radians) */
function keplerMap(L: number, e: number, w: number, a: number): [number, number] {
  if (e === 0) return [L, a];
  const M = L - w;
  const E = kepler(((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), e);
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  return [nu + w, a * (1 - e * Math.cos(E))];
}

function fittedPosition(def: BodyDef, f: MoonFit, time: A.AstroTime): V3 {
  const y = time.tt / 365.25; // years since J2000
  const u = (y - f.ks) / f.kd;
  const c = interpKnots(f.c, u);
  const w = (f.w0 + f.wd * y) * DEG;
  const Lm = (f.L0 + f.n * y) * DEG;
  const x = Lm + c * DEG - w;
  const L = Lm + (c + interpKnots(f.sa, u) * Math.sin(x) + interpKnots(f.sb, u) * Math.cos(x)) * DEG;
  const [lam, r] = keplerMap(L, f.e, w, f.a);
  // orbit normal: residual normal rotated by global node angle
  const Og = (f.O0 + f.Od * y) * DEG;
  let nx = interpKnots(f.nx, u), ny = interpKnots(f.ny, u), nz = interpKnots(f.nz, u);
  const nn = Math.hypot(nx, ny, nz);
  nx /= nn; ny /= nn; nz /= nn;
  const cg = Math.cos(Og), sg = Math.sin(Og);
  const Nx = cg * nx - sg * ny, Ny = sg * nx + cg * ny, Nz = nz;
  // node vector and in-plane basis
  let ex = -Ny, ey = Nx; // z × N  (ascending node direction)
  const el = Math.hypot(ex, ey);
  if (el < 1e-9) { ex = 1; ey = 0; } else { ex /= el; ey /= el; }
  const Omega = Math.atan2(ey, ex);
  // Q = N × node
  const qx = Ny * 0 - Nz * ey, qy = Nz * ex - Nx * 0, qz = Nx * ey - Ny * ex;
  const uarg = lam - Omega;
  const cu = Math.cos(uarg) * r, su = Math.sin(uarg) * r;
  const px = ex * cu + qx * su, py = ey * cu + qy * su, pz = qz * su;
  const [bx, by, bz] = frameBasis(def, def.elements!, time);
  return [
    bx[0] * px + by[0] * py + bz[0] * pz,
    bx[1] * px + by[1] * py + bz[1] * pz,
    bx[2] * px + by[2] * py + bz[2] * pz,
  ];
}

/** Position from mean elements, ecliptic km relative to parent */
export function keplerPosition(def: BodyDef, el: MeanElements, time: A.AstroTime): V3 {
  const jd = time.tt + J2000_JD;
  const dtDays = jd - el.epochJd;
  const dtYears = dtDays / 365.25;
  // Secular precession. Node regresses for prograde orbits (advances for retrograde).
  const sgn = Math.cos(el.i * DEG) >= 0 ? 1 : -1;
  const nodeRate = el.Pnode ? (-sgn * 360) / el.Pnode : 0; // deg/yr
  const apsRate = el.Papsis ? (sgn * 360) / el.Papsis : 0; // longitude of periapsis rate, deg/yr
  const node = el.node + nodeRate * dtYears;
  const w = el.w + (apsRate - nodeRate) * dtYears;
  // mean longitude advances at 360/P; M = L - varpi
  const M = (el.M + (360 / el.P) * dtDays - apsRate * dtYears) * DEG;

  const E = kepler(((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), el.e);
  const a = el.au ? el.a * KM_PER_AU : el.a;
  const xo = a * (Math.cos(E) - el.e);
  const yo = a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);
  const cO = Math.cos(node * DEG), sO = Math.sin(node * DEG);
  const cw = Math.cos(w * DEG), sw = Math.sin(w * DEG);
  const ci = Math.cos(el.i * DEG), si = Math.sin(el.i * DEG);
  const X = xo * (cO * cw - sO * sw * ci) - yo * (cO * sw + sO * cw * ci);
  const Y = xo * (sO * cw + cO * sw * ci) + yo * (cO * cw * ci - sO * sw);
  const Z = xo * (sw * si) + yo * (cw * si);

  if (el.frame === 'ecliptic') return [X, Y, Z];

  let ra: number, dec: number;
  if (el.frame === 'laplace') {
    ra = el.poleRa!;
    dec = el.poleDec!;
  } else {
    const p = planetPole(def.parent!, time);
    ra = p.ra;
    dec = p.dec;
  }
  // Basis of reference plane in EQJ: z = pole, x = ascending node of plane on ICRF equator
  const cra = Math.cos(ra * DEG), sra = Math.sin(ra * DEG);
  const cd = Math.cos(dec * DEG), sd = Math.sin(dec * DEG);
  const zx = cd * cra, zy = cd * sra, zz = sd;
  const xx = -sra, xy = cra, xz = 0;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return eqjToEcl(X * xx + Y * yx + Z * zx, X * xy + Y * yy + Z * zy, X * xz + Y * yz + Z * zz);
}

/** Analytic position: ecliptic J2000 km relative to parent */
export function analyticPosition(def: BodyDef, time: A.AstroTime): V3 {
  switch (def.model) {
    case 'sun':
      return [0, 0, 0];
    case 'planet': {
      const v = A.HelioVector(def.astroBody as A.Body, time);
      return eqjToEcl(v.x * KM_PER_AU, v.y * KM_PER_AU, v.z * KM_PER_AU);
    }
    case 'moon': {
      const v = A.GeoMoon(time);
      return eqjToEcl(v.x * KM_PER_AU, v.y * KM_PER_AU, v.z * KM_PER_AU);
    }
    case 'jupiter-moon': {
      const jm = jupMoons(time);
      const s = jm[def.jupIndex!];
      return eqjToEcl(s.x * KM_PER_AU, s.y * KM_PER_AU, s.z * KM_PER_AU);
    }
    case 'kepler': {
      const f = FITS[def.id];
      if (f) return fittedPosition(def, f, time);
      return keplerPosition(def, def.elements!, time);
    }
  }
}

let jmCache: { tt: number; v: A.JupiterMoonsInfo } | null = null;
function jupMoons(time: A.AstroTime): A.JupiterMoonsInfo {
  if (jmCache && jmCache.tt === time.tt) return jmCache.v;
  const v = A.JupiterMoons(time);
  jmCache = { tt: time.tt, v };
  return v;
}

/** Make an AstroTime from a JS epoch ms value */
export function astroTime(ms: number): A.AstroTime {
  return A.MakeTime(new Date(ms));
}

/** Add days to an AstroTime (UT basis) */
export function addDays(t: A.AstroTime, d: number): A.AstroTime {
  return t.AddDays(d);
}
