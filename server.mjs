// Minimal zero-dependency server: serves the built app (dist/) and proxies + caches
// JPL Horizons vector requests (the Horizons API does not allow browser CORS).
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, 'dist');
const CACHE = process.env.CACHE_DIR || path.join(ROOT, '.cache', 'horizons');
const PORT = Number(process.env.PORT || 5501);
const HOST = process.env.HOST || '0.0.0.0';
fs.mkdirSync(CACHE, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

// ---- Horizons proxy with concurrency limit, in-flight de-duplication and disk cache ----
const MAX_CONCURRENT = 2; // JPL asks clients not to hammer the API (returns 503 when overloaded)
let active = 0;
const queue = [];
const inflight = new Map();
const mem = new Map();

function runLimited(fn) {
  return new Promise((resolve, reject) => {
    const go = () => {
      active++;
      fn().then(resolve, reject).finally(() => {
        active--;
        const next = queue.shift();
        if (next) next();
      });
    };
    if (active < MAX_CONCURRENT) go();
    else queue.push(go);
  });
}

function parseVectors(text) {
  const s = text.indexOf('$$SOE');
  const e = text.indexOf('$$EOE');
  if (s < 0 || e < 0) {
    const err = text.match(/(No ephemeris[^\n]*|Cannot[^\n]*|ERROR[^\n]*|[^\n]*prior to[^\n]*|[^\n]*after[^\n]*A\.D\.[^\n]*)/i);
    throw new Error(err ? err[0].trim() : 'No ephemeris data in Horizons response');
  }
  const lines = text.slice(s + 5, e).trim().split('\n');
  const jd = [];
  const v = [];
  for (const line of lines) {
    const f = line.split(',').map((x) => x.trim());
    if (f.length < 8) continue;
    jd.push(Number(f[0]));
    for (let k = 2; k < 8; k++) v.push(Number(f[k]));
  }
  return { jd, v };
}

async function horizons(cmd, center, start, stop, stepMin) {
  const key = crypto.createHash('sha1').update([cmd, center, start, stop, stepMin].join('|')).digest('hex');
  if (mem.has(key)) return mem.get(key);
  if (inflight.has(key)) return inflight.get(key);
  const file = path.join(CACHE, key + '.json');
  const p = (async () => {
    try {
      const body = await fsp.readFile(file, 'utf8');
      const obj = JSON.parse(body);
      mem.set(key, obj);
      return obj;
    } catch {}
    const q = new URLSearchParams({
      format: 'json', COMMAND: `'${cmd}'`, OBJ_DATA: 'NO', MAKE_EPHEM: 'YES', EPHEM_TYPE: 'VECTORS',
      CENTER: `'500@${center}'`, START_TIME: `'JD ${start}'`, STOP_TIME: `'JD ${stop}'`, STEP_SIZE: `'${stepMin} m'`,
      REF_PLANE: 'ECLIPTIC', REF_SYSTEM: 'ICRF', OUT_UNITS: 'KM-S', VEC_TABLE: '2', VEC_CORR: 'NONE',
      CSV_FORMAT: 'YES', VEC_LABELS: 'NO', TIME_TYPE: 'TDB',
    });
    const url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + q.toString();
    const res = await runLimited(async () => {
      for (let attempt = 0; ; attempt++) {
        const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'solar-system-3d/1.0' } });
        if (r.ok) return r.json();
        if ((r.status === 503 || r.status === 429) && attempt < 4) {
          await new Promise((ok) => setTimeout(ok, 800 * 2 ** attempt + Math.random() * 400));
          continue;
        }
        throw new Error('Horizons HTTP ' + r.status);
      }
    });
    const obj = parseVectors(res.result || '');
    mem.set(key, obj);
    if (mem.size > 4000) mem.delete(mem.keys().next().value);
    fsp.writeFile(file, JSON.stringify(obj)).catch(() => {});
    return obj;
  })();
  inflight.set(key, p);
  try {
    return await p;
  } finally {
    inflight.delete(key);
  }
}

function send(res, code, type, body, extra = {}) {
  res.writeHead(code, { 'Content-Type': type, ...extra });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') return send(res, 200, 'text/plain', 'ok', { 'Cache-Control': 'no-store' });
  if (url.pathname === '/api/horizons') {
    const p = url.searchParams;
    const cmd = p.get('cmd') || '';
    const center = p.get('center') || '10';
    const start = Number(p.get('start'));
    const stop = Number(p.get('stop'));
    const step = Number(p.get('step'));
    if (!/^[0-9;]{1,12}$/.test(cmd) || !/^[0-9]{1,4}$/.test(center) || !isFinite(start) || !isFinite(stop) || !(step > 0) || stop <= start || (stop - start) / (step / 1440) > 2000) {
      return send(res, 400, 'application/json', JSON.stringify({ error: 'bad request' }));
    }
    try {
      const data = await horizons(cmd, center, start, stop, step);
      return send(res, 200, 'application/json', JSON.stringify(data), { 'Cache-Control': 'public, max-age=86400' });
    } catch (e) {
      return send(res, 502, 'application/json', JSON.stringify({ error: String(e.message || e) }));
    }
  }

  // static files
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(DIST, rel));
  if (!file.startsWith(DIST)) return send(res, 403, 'text/plain', 'forbidden');
  try {
    const st = await fsp.stat(file);
    if (!st.isFile()) throw new Error();
    const ext = path.extname(file);
    const longCache = rel.startsWith('/assets/') || rel.startsWith('/textures/') || rel.startsWith('/data/');
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': longCache ? 'public, max-age=604800' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      ...(ext === '.html' ? { 'Permissions-Policy': 'xr-spatial-tracking=(self), geolocation=(self)' } : {}),
    });
    fs.createReadStream(file).pipe(res);
  } catch {
    send(res, 404, 'text/plain', 'not found');
  }
});

server.listen(PORT, HOST, () => console.log(`Solar System 3D running at http://${HOST}:${PORT}`));
// graceful shutdown for containers (docker stop sends SIGTERM)
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => server.close(() => process.exit(0)).closeAllConnections?.());
