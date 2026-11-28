// JPL Horizons ephemeris client. Fetches state vectors (position + velocity) in time
// buckets through the local server proxy, and interpolates with cubic Hermite splines.
import { BODY_MAP } from './bodies.ts';
import type { BodyDef } from './bodies.ts';
import type { V3 } from './ephemeris.ts';

const POINTS_PER_BUCKET = 96;
const MAX_INFLIGHT = 4;

interface Bucket {
  state: 'loading' | 'ok' | 'error';
  jd0: number;
  step: number; // days
  data?: Float64Array; // x,y,z,vx,vy,vz per point (km, km/s)
  n?: number;
  err?: string;
  failedAt?: number;
}

function stepFor(def: BodyDef): number {
  const P = def.orbitPeriodDays || 365;
  const step = Math.min(2, Math.max(1 / 96, P / 40));
  // round to a whole number of minutes so buckets are stable
  return Math.max(15, Math.round(step * 1440)) / 1440;
}

export class HorizonsProvider {
  private buckets = new Map<string, Bucket>();
  private inflight = 0;
  private wanted: { key: string; def: BodyDef; k: number }[] = [];
  lastError = '';
  stats = { live: 0, total: 0, loading: 0 };

  private key(id: string, k: number) {
    return id + ':' + k;
  }

  /** Position relative to parent (ecliptic J2000, km) or null if not (yet) available */
  get(def: BodyDef, jdTdb: number, prefetchDir = 0): V3 | null {
    if (!def.parent) return [0, 0, 0];
    const step = stepFor(def);
    const span = step * POINTS_PER_BUCKET;
    const k = Math.floor(jdTdb / span);
    const b = this.ensure(def, k, step, span);
    // prefetch the neighbouring bucket only once this one is loaded and we approach its edge
    if (b.state === 'ok') {
      const frac = jdTdb / span - k;
      if (prefetchDir > 0 || frac > 0.75) this.ensure(def, k + 1, step, span);
      else if (prefetchDir < 0 || frac < 0.25) this.ensure(def, k - 1, step, span);
    }
    if (b.state !== 'ok' || !b.data) return null;
    const f = (jdTdb - b.jd0) / step;
    let i = Math.floor(f);
    if (i < 0) return null;
    if (i >= b.n! - 1) i = b.n! - 2;
    if (i < 0) return null;
    const s = f - i;
    const d = b.data;
    const o0 = i * 6, o1 = o0 + 6;
    const h = step * 86400; // seconds per step (velocities are km/s)
    const s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    return [
      h00 * d[o0] + h10 * h * d[o0 + 3] + h01 * d[o1] + h11 * h * d[o1 + 3],
      h00 * d[o0 + 1] + h10 * h * d[o0 + 4] + h01 * d[o1 + 1] + h11 * h * d[o1 + 4],
      h00 * d[o0 + 2] + h10 * h * d[o0 + 5] + h01 * d[o1 + 2] + h11 * h * d[o1 + 5],
    ];
  }

  private ensure(def: BodyDef, k: number, step: number, span: number): Bucket {
    const key = this.key(def.id, k);
    let b = this.buckets.get(key);
    if (b && b.state === 'error' && performance.now() - (b.failedAt || 0) > (b.err?.includes('503') ? 8000 : 60000)) {
      this.buckets.delete(key);
      b = undefined;
    }
    if (!b) {
      b = { state: 'loading', jd0: k * span, step };
      this.buckets.set(key, b);
      this.wanted.push({ key, def, k });
      this.pump();
      if (this.buckets.size > 3000) this.evict();
    }
    return b;
  }

  private evict() {
    // drop oldest half of OK buckets
    let n = 0;
    for (const [key, b] of this.buckets) {
      if (b.state !== 'loading' && n++ < 1500) this.buckets.delete(key);
    }
  }

  private pump() {
    while (this.inflight < MAX_INFLIGHT && this.wanted.length) {
      // newest requests first (most relevant to current time)
      const w = this.wanted.pop()!;
      const b = this.buckets.get(w.key);
      if (!b || b.state !== 'loading') continue;
      this.inflight++;
      const def = w.def;
      const center = BODY_MAP[def.parent!].horizons;
      const stepMin = Math.round(b.step * 1440);
      const stop = b.jd0 + b.step * POINTS_PER_BUCKET;
      const url = `/api/horizons?cmd=${encodeURIComponent(def.horizons)}&center=${center}&start=${b.jd0}&stop=${stop}&step=${stepMin}`;
      fetch(url)
        .then(async (r) => {
          const j = await r.json();
          if (!r.ok || !j.v) throw new Error(j.error || 'HTTP ' + r.status);
          b.data = new Float64Array(j.v);
          b.n = j.jd.length;
          // first sample time from server (should equal jd0)
          if (j.jd.length) b.jd0 = j.jd[0];
          b.state = b.n! >= 2 ? 'ok' : 'error';
        })
        .catch((e) => {
          b.state = 'error';
          b.err = String(e.message || e);
          b.failedAt = performance.now();
          this.lastError = `${def.name}: ${b.err}`;
        })
        .finally(() => {
          this.inflight--;
          this.pump();
        });
    }
    // keep queue bounded: discard stale requests
    if (this.wanted.length > 400) {
      const drop = this.wanted.splice(0, this.wanted.length - 400);
      for (const w of drop) this.buckets.delete(w.key);
    }
  }

  get pending() {
    return this.inflight + this.wanted.length;
  }
}
