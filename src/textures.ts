// Procedural equirectangular textures for bodies without a photographic map.
import * as THREE from 'three';

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function hash(x: number, y: number, seed: number) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number, seed: number, wrapX: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = (n: number) => ((n % wrapX) + wrapX) % wrapX;
  const a = hash(w(xi), yi, seed), b = hash(w(xi + 1), yi, seed), c = hash(w(xi), yi + 1, seed), d = hash(w(xi + 1), yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, seed: number, oct: number, wrapX: number) {
  let s = 0, amp = 0.5, f = 1;
  for (let o = 0; o < oct; o++) {
    s += amp * valueNoise(x * f, y * f, seed + o * 17, wrapX * f);
    amp *= 0.5;
    f *= 2;
  }
  return s;
}

const hex = (c: string) => {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

type Style = 'cratered' | 'io' | 'europa' | 'titan' | 'iapetus' | 'triton' | 'pluto' | 'charon' | 'smooth';

const STYLE: Record<string, Style> = {
  io: 'io', europa: 'europa', titan: 'titan', iapetus: 'iapetus', triton: 'triton', pluto: 'pluto', charon: 'charon', enceladus: 'smooth',
};

export function proceduralTexture(id: string, color: string, seedNum: number): THREE.Texture {
  const W = 512, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const base = hex(color);
  const style = STYLE[id] || 'cratered';
  const seed = seedNum * 101 + 7;
  for (let y = 0; y < H; y++) {
    const lat = 90 - ((y + 0.5) / H) * 180;
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W) * 360 - 180;
      const n = fbm((x / W) * 8, (y / H) * 4, seed, 5, 8);
      let r = base[0], g = base[1], b = base[2];
      let k = 0.75 + 0.5 * (n - 0.5) * 1.4;
      if (style === 'io') {
        const s = fbm((x / W) * 16, (y / H) * 8, seed + 3, 4, 16);
        if (s > 0.62) { r = 60; g = 40; b = 20; } else if (s > 0.56) { r = 210; g = 110; b = 40; } else if (s < 0.3) { r = 245; g = 245; b = 220; }
      } else if (style === 'titan') {
        k = 0.9 + 0.12 * Math.sin(lat / 9) + 0.1 * (n - 0.5);
      } else if (style === 'iapetus') {
        // dark leading hemisphere centred on 90°W (lon -90)
        const d = Math.cos(((lon + 90) * Math.PI) / 180) * Math.cos((lat * Math.PI) / 180);
        const t = Math.min(1, Math.max(0, (d - 0.05) * 4 + (n - 0.5)));
        r = r * (1 - t) + 45 * t; g = g * (1 - t) + 35 * t; b = b * (1 - t) + 28 * t;
        r = Math.max(r, 0); if (t < 0.5) { r = 225; g = 220; b = 210; }
      } else if (style === 'triton') {
        if (lat < -15 + 10 * (n - 0.5)) { r = 240; g = 225; b = 215; }
        const s = fbm((x / W) * 20, (y / H) * 10, seed + 9, 3, 20);
        if (lat > -10 && s > 0.6) k *= 0.7;
      } else if (style === 'pluto') {
        // bright "heart" (Tombaugh Regio) centred near lon 175°E, lat 20°N; dark equatorial band
        const dl = ((lon - 175 + 540) % 360) - 180;
        const heart = Math.exp(-((dl / 28) ** 2) - (((lat - 18) / 22) ** 2));
        const band = Math.exp(-(((lat + 5) / 18) ** 2)) * (1 - heart);
        r = r * (1 - band * 0.75) + 245 * heart * 0.9; g = g * (1 - band * 0.8) + 238 * heart * 0.9; b = b * (1 - band * 0.85) + 230 * heart * 0.9;
        r = Math.min(255, r); g = Math.min(255, g); b = Math.min(255, b);
      } else if (style === 'charon') {
        if (lat > 60 + 8 * (n - 0.5)) { r = 120; g = 70; b = 55; }
      } else if (style === 'smooth') {
        k = 0.92 + 0.12 * (n - 0.5);
      }
      const o = (y * W + x) * 4;
      img.data[o] = Math.min(255, r * k);
      img.data[o + 1] = Math.min(255, g * k);
      img.data[o + 2] = Math.min(255, b * k);
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const rand = rng(seed);
  if (style === 'europa') {
    ctx.strokeStyle = 'rgba(140,80,50,0.55)';
    for (let i = 0; i < 90; i++) {
      ctx.lineWidth = 0.6 + rand() * 1.6;
      ctx.beginPath();
      let x = rand() * W, y = H * 0.1 + rand() * H * 0.8;
      ctx.moveTo(x, y);
      const ang = rand() * Math.PI * 2;
      for (let s = 0; s < 12; s++) {
        x += Math.cos(ang + (rand() - 0.5) * 0.4) * 12;
        y += Math.sin(ang + (rand() - 0.5) * 0.4) * 6;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  if (style === 'cratered' || style === 'iapetus' || style === 'charon' || style === 'smooth') {
    const count = style === 'smooth' ? 25 : 260;
    for (let i = 0; i < count; i++) {
      const x = rand() * W, y = H * 0.05 + rand() * H * 0.9;
      const rad = Math.pow(rand(), 3) * 18 + 1.2;
      const sx = 1 / Math.max(0.2, Math.cos(((90 - (y / H) * 180) * Math.PI) / 180));
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(sx, 1);
      const g = ctx.createRadialGradient(0, 0, rad * 0.2, 0, 0, rad);
      g.addColorStop(0, 'rgba(0,0,0,0.28)');
      g.addColorStop(0.75, 'rgba(0,0,0,0.12)');
      g.addColorStop(0.9, 'rgba(255,255,255,0.22)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function glowTexture(): THREE.Texture {
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,250,235,1)');
  g.addColorStop(0.08, 'rgba(255,236,190,0.9)');
  g.addColorStop(0.22, 'rgba(255,200,120,0.35)');
  g.addColorStop(0.5, 'rgba(255,160,80,0.08)');
  g.addColorStop(1, 'rgba(255,140,60,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
