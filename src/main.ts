import './style.css';
import * as THREE from 'three';
import * as A from 'astronomy-engine';
import { BODIES, BODY_MAP, KM_PER_AU, J2000_JD } from './bodies.ts';
import type { BodyDef } from './bodies.ts';
import { analyticPosition, astroTime, setMoonFits, eqjToEcl, eclToEqj, hasFit } from './ephemeris.ts';
import type { V3, MoonFit } from './ephemeris.ts';
import { HorizonsProvider } from './horizons.ts';
import { CameraRig } from './camera.ts';
import { VRSystem } from './vr.ts';
import type { VRInfo, VRListItem } from './vr.ts';
import type { CamMode } from './camera.ts';
import { shared, makeBodyMaterial, makeRingMaterial, makeMarkerMaterial, makeStarMaterial, makeMilkyWayMaterial } from './shaders.ts';
import { proceduralTexture, glowTexture } from './textures.ts';
import { NAKSHATRA_FIGURES, RASHI_FIGURES, HINDU_STARS, SAPTARISHI_LINES, type Figure } from './skyfigures.ts';
import { RASHIS, NAKSHATRAS, VARAS, lahiriAyanamsa, precessionLongitude, meanRahu, sidereal, tithi, fmtDeg, norm360 } from './hindu.ts';

// ------------------------------------------------------------------------------------------------
// Settings
interface Settings {
  ephem: 'analytic' | 'horizons';
  scale: 'enhanced' | 'true';
  magnify: number;
  textures: boolean;
  orbits: boolean;
  labels: boolean;
  hindu: boolean;
  devanagari: boolean;
  moons: boolean;
  earthMoon: boolean;
  otherPlanets: boolean;
  earthAxes: boolean;
  minorMoons: boolean;
  dwarfs: boolean;
  stars: boolean;
  milkyway: boolean;
  constellations: boolean;
  grid: boolean;
  rahuKetu: boolean;
  zodiac: boolean;
  nakshatras: boolean;
  rashiFigures: boolean;
  hinduStars: boolean;
  ambient: number;
  clouds: boolean;
  nightLights: boolean;
  shadows: boolean;
  atmospheres: boolean;
  turntable: boolean;
  quality: 'high' | 'low';
}
const DEFAULTS: Settings = {
  ephem: 'analytic', scale: 'enhanced', magnify: 50, textures: true, orbits: true, labels: true, hindu: true, devanagari: false,
  moons: true, earthMoon: true, otherPlanets: true, earthAxes: true, minorMoons: false, dwarfs: true, stars: true, milkyway: true, constellations: false, grid: false, rahuKetu: false,
  zodiac: false, nakshatras: false, rashiFigures: false, hinduStars: false, ambient: 0.06, clouds: true, nightLights: true, shadows: true, atmospheres: true, turntable: false, quality: 'high',
};
const settings: Settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('ss3d.settings') || '{}') };
const saveSettings = () => localStorage.setItem('ss3d.settings', JSON.stringify(settings));

// ------------------------------------------------------------------------------------------------
// Helpers
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const DEG = Math.PI / 180;
/** ecliptic (x,y,z) -> three (x, z, -y) */
const toThree = (v: V3, out = new THREE.Vector3()) => out.set(v[0], v[2], -v[1]);
const toEcl = (v: THREE.Vector3): V3 => [v.x, -v.z, v.y];
let vrToast: ((m: string) => void) | null = null;
function toast(msg: string) {
  vrToast?.(msg);
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout((toast as any)._t);
  (toast as any)._t = setTimeout(() => t.classList.remove('show'), 1800);
}
const fmtKm = (km: number) => {
  if (km >= 0.05 * KM_PER_AU) return `${(km / KM_PER_AU).toFixed(km > 10 * KM_PER_AU ? 2 : 4)} AU`;
  if (km >= 1e6) return `${(km / 1e6).toFixed(3)} million km`;
  return `${Math.round(km).toLocaleString()} km`;
};
const fmtDur = (days: number) => {
  if (days >= 365.25 * 2) return `${(days / 365.25).toFixed(2)} years`;
  if (days >= 2) return `${days.toFixed(3)} days`;
  return `${(days * 24).toFixed(2)} hours`;
};

// ------------------------------------------------------------------------------------------------
// Renderer & scenes
const canvas = $('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.autoClear = false;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const skyScene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 1e-3, 1e12);
const skyCam = new THREE.PerspectiveCamera(50, 1, 0.1, 10);
const texLoader = new THREE.TextureLoader();
const maxAniso = renderer.capabilities.getMaxAnisotropy();

function setPixelRatio() {
  if (renderer.xr.isPresenting) return; // the headset decides the size while presenting
  const pr = Math.min(window.devicePixelRatio || 1, settings.quality === 'high' ? 2 : 1);
  renderer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = skyCam.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  skyCam.updateProjectionMatrix();
  markerMat.uniforms.pixelRatio.value = pr;
  starMat.uniforms.pixelRatio.value = pr;
}

function loadTex(file: string, srgb = true) {
  const t = texLoader.load('/textures/' + file);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, maxAniso);
  return t;
}

// ------------------------------------------------------------------------------------------------
// Bodies runtime
interface BodyRT {
  def: BodyDef;
  idx: number;
  group: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  texMat: THREE.Texture;
  plainTex: THREE.Texture;
  clouds?: THREE.Mesh;
  ring?: THREE.Mesh;
  glow?: THREE.Sprite;
  rel: V3;
  abs: THREE.Vector3; // true heliocentric, three axes, km
  disp: THREE.Vector3; // display position
  sysScale: number;
  dispRadius: number;
  enabled: boolean;
  source: 'analytic' | 'jpl';
  occluders: BodyRT[];
  orbit?: { line: THREE.Line; geo: THREE.BufferGeometry; t0: number; stale: boolean; scaleRadius: number; real: number };
  label: HTMLDivElement;
  screen: { x: number; y: number; vis: boolean; pr: number };
  shape: THREE.Vector3;
}

const sphereHi = new THREE.SphereGeometry(1, 96, 64);
const sphereLo = new THREE.SphereGeometry(1, 48, 32);
const rts: BodyRT[] = [];
const RT: Record<string, BodyRT> = {};
const labelsEl = $('labels');

function solidTex(color: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 4;
  const x = c.getContext('2d')!;
  x.fillStyle = color;
  x.fillRect(0, 0, 4, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const ATM: Record<string, [string, number]> = {
  earth: ['#5aa0ff', 0.9], venus: ['#ffdcae', 0.6], mars: ['#ff9a6a', 0.35], titan: ['#ffb24a', 0.8], jupiter: ['#d8c8b0', 0.25],
  saturn: ['#e8dab0', 0.25], uranus: ['#a8f0ff', 0.45], neptune: ['#6f9bff', 0.45], pluto: ['#a8c4ff', 0.2], triton: ['#c8d4ff', 0.15],
};

BODIES.forEach((def, idx) => {
  const group = new THREE.Group();
  const texMat = def.texture ? loadTex(def.texture) : proceduralTexture(def.id, def.color, idx + 1);
  const plainTex = solidTex(def.color);
  const atm = ATM[def.id];
  const mat = makeBodyMaterial({
    map: texMat,
    mode: def.kind === 'star' ? 1 : 0,
    night: def.nightTexture ? loadTex(def.nightTexture) : null,
    atmColor: atm ? new THREE.Color(atm[0]) : undefined,
    atmStrength: atm ? atm[1] : 0,
  });
  const big = def.kind !== 'moon' || def.radius > 1000;
  const mesh = new THREE.Mesh(big ? sphereHi : sphereLo, mat);
  mesh.frustumCulled = false;
  group.add(mesh);
  scene.add(group);
  const shape = def.shape ? new THREE.Vector3(...def.shape) : new THREE.Vector3(1, 1 - (def.flattening || 0), 1);

  const label = document.createElement('div');
  label.className = 'lbl' + (def.kind === 'moon' ? ' moon' : '');
  label.innerHTML = `<span class="n">${def.name}</span>` + (def.hindu ? `<span class="h"></span>` : '');
  label.addEventListener('click', (e) => { e.stopPropagation(); select(def.id); });
  label.addEventListener('dblclick', (e) => { e.stopPropagation(); focusBody(def.id); });
  labelsEl.appendChild(label);

  const rt: BodyRT = {
    def, idx, group, mesh, mat, texMat, plainTex, rel: [0, 0, 0], abs: new THREE.Vector3(), disp: new THREE.Vector3(),
    sysScale: 1, dispRadius: def.radius, enabled: true, source: 'analytic', occluders: [], label,
    screen: { x: 0, y: 0, vis: false, pr: 0 }, shape,
  };
  rts.push(rt);
  RT[def.id] = rt;

  if (def.cloudTexture) {
    const cm = makeBodyMaterial({ map: loadTex(def.cloudTexture, false), mode: 2 });
    const clouds = new THREE.Mesh(sphereHi, cm);
    clouds.scale.setScalar(1.008);
    clouds.frustumCulled = false;
    mesh.add(clouds);
    rt.clouds = clouds;
  }
  if (def.id === 'saturn') {
    const inner = 74500, outer = 140220;
    const ringTex = loadTex('2k_saturn_ring_alpha.png');
    const ringGeo = new THREE.RingGeometry(inner / def.radius, outer / def.radius, 256, 1);
    ringGeo.rotateX(-Math.PI / 2); // into the equatorial (local xz) plane
    const rm = makeRingMaterial(ringTex, inner, outer);
    const ring = new THREE.Mesh(ringGeo, rm);
    ring.frustumCulled = false;
    mesh.add(ring);
    rt.ring = ring;
    mat.uniforms.hasRing.value = 1;
    mat.uniforms.ringMap.value = ringTex;
    mat.uniforms.ringRadii.value.set(inner, outer);
  }
  if (def.id === 'uranus') {
    // faint narrow rings (epsilon ring is the brightest)
    const ringGeo = new THREE.RingGeometry(41837 / def.radius, 51149 / def.radius, 128, 1);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x6f7d88, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
    ring.frustumCulled = false;
    mesh.add(ring);
  }
  if (def.kind === 'star') {
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    glow.frustumCulled = false;
    group.add(glow);
    rt.glow = glow;
  }
});

// eclipse occluders
const OCC: Record<string, string[]> = {
  earth: ['moon'], moon: ['earth'], mars: ['phobos', 'deimos'], jupiter: ['io', 'europa', 'ganymede', 'callisto'],
  saturn: ['titan', 'rhea', 'dione', 'tethys'], uranus: ['titania', 'oberon', 'ariel', 'umbriel'], neptune: ['triton'], pluto: ['charon'], charon: ['pluto'],
};
for (const rt of rts) {
  const ids = OCC[rt.def.id] || (rt.def.kind === 'moon' ? [rt.def.parent!] : []);
  rt.occluders = ids.map((i) => RT[i]).filter(Boolean);
}

// moon fits (analytic model for non-Galilean moons)
const fitsReady = fetch('/data/moonfit.json')
  .then((r) => r.json())
  .then((f: Record<string, MoonFit>) => setMoonFits(f))
  .catch(() => toast('Moon model data failed to load – using mean elements'));

// ------------------------------------------------------------------------------------------------
// Sky: stars, constellations, milky way, zodiac
const starMat = makeStarMaterial();
const markerMat = makeMarkerMaterial();
let starPoints: THREE.Points | null = null;
let constLines: THREE.LineSegments | null = null;
const SKY_R = 5;

function raDecToThree(raDeg: number, decDeg: number, r: number) {
  const ra = raDeg * DEG, dec = decDeg * DEG;
  const e = eqjToEcl(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec));
  return toThree(e).multiplyScalar(r);
}

function bvToRgb(bv: number): [number, number, number] {
  const t = Math.min(Math.max(bv, -0.4), 2.0);
  let r, g, b;
  if (t < 0) { r = 0.65 + 0.35 * (t + 0.4) / 0.4; g = 0.75 + 0.2 * (t + 0.4) / 0.4; b = 1; }
  else if (t < 0.4) { r = 1; g = 0.95 + 0.05 * (0.4 - t) / 0.4; b = 1 - 0.25 * t / 0.4; }
  else if (t < 1.0) { r = 1; g = 0.95 - 0.2 * (t - 0.4) / 0.6; b = 0.75 - 0.35 * (t - 0.4) / 0.6; }
  else { r = 1; g = 0.75 - 0.2 * (t - 1); b = 0.4 - 0.2 * (t - 1); }
  return [r, g, Math.max(b, 0.15)];
}

const skyReady = Promise.all([
  fetch('/data/stars.json').then((r) => r.json()),
  fetch('/data/constlines.json').then((r) => r.json()),
]).then(([stars, lines]: [number[], number[][]]) => {
  const n = stars.length / 4;
  const pos = new Float32Array(n * 3), mag = new Float32Array(n), col = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    raDecToThree(stars[i * 4], stars[i * 4 + 1], SKY_R, ).toArray(pos, i * 3);
    mag[i] = stars[i * 4 + 2];
    const c = bvToRgb(stars[i * 4 + 3]);
    col.set(c, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('mag', new THREE.BufferAttribute(mag, 1));
  g.setAttribute('scolor', new THREE.BufferAttribute(col, 3));
  starPoints = new THREE.Points(g, starMat);
  starPoints.renderOrder = 2;
  skyScene.add(starPoints);

  const seg: number[] = [];
  for (const line of lines) {
    for (let k = 0; k + 3 < line.length; k += 2) {
      raDecToThree(line[k], line[k + 1], SKY_R * 0.999).toArray(seg, seg.length);
      raDecToThree(line[k + 2], line[k + 3], SKY_R * 0.999).toArray(seg, seg.length);
    }
  }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  constLines = new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0x4a6a9a, transparent: true, opacity: 0.45, depthWrite: false }));
  constLines.renderOrder = 1;
  skyScene.add(constLines);
  void v;
});

// Milky Way (galactic-coordinate texture)
const eqToGal = new THREE.Matrix3().set(
  -0.0548755604, -0.8734370902, -0.4838350155,
  0.4941094279, -0.44482963, 0.7469822445,
  -0.867666149, -0.1980763734, 0.4559837762,
);
const eclToEqM = (() => {
  const c0 = eclToEqj(1, 0, 0), c1 = eclToEqj(0, 1, 0), c2 = eclToEqj(0, 0, 1);
  return new THREE.Matrix3().set(c0[0], c1[0], c2[0], c0[1], c1[1], c2[1], c0[2], c1[2], c2[2]);
})();
const eclToGal = eqToGal.clone().multiply(eclToEqM);
const milkyWay = new THREE.Mesh(new THREE.SphereGeometry(SKY_R * 1.2, 64, 32), makeMilkyWayMaterial(loadTex('2k_stars_milky_way.jpg'), eclToGal));
milkyWay.renderOrder = 0;
skyScene.add(milkyWay);

// Ecliptic circle + sidereal zodiac divisions on the sky
const zodiacGroup = new THREE.Group();
{
  const pts: number[] = [];
  for (let i = 0; i <= 360; i++) {
    const v = toThree([Math.cos(i * DEG), Math.sin(i * DEG), 0]).multiplyScalar(SKY_R * 0.998);
    pts.push(v.x, v.y, v.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  zodiacGroup.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xb48cf0, transparent: true, opacity: 0.55, depthWrite: false })));
  skyScene.add(zodiacGroup);
}
const zodiacTicks = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xb48cf0, transparent: true, opacity: 0.6, depthWrite: false }));
zodiacGroup.add(zodiacTicks);
type SkyKind = 'rashi' | 'nak' | 'rfig' | 'star';
const skyLabels: { el: HTMLDivElement; dir: THREE.Vector3; kind: SkyKind; sprite?: THREE.Sprite; spriteKey?: string }[] = [];
const SKY_LABEL_COLORS: Record<SkyKind, [string, string]> = {
  rashi: ['#c8a2ff', '#b48cf0'], nak: ['#ffd38a', '#d9a45a'], rfig: ['#d6bcff', '#b48cf0'], star: ['#a8e2ff', '#6fb7ff'],
};
/** VR: a sky label as a sprite on the sky sphere (the sky pass is drawn behind the planets) */
function placeSkySprite(sl: (typeof skyLabels)[number], on: boolean) {
  if (!on) { if (sl.sprite) sl.sprite.visible = false; return; }
  const name = sl.el.querySelector('.n')?.textContent || '', sub = sl.el.querySelector('.h')?.textContent || '';
  const key = name + '|' + sub;
  if (!sl.sprite) {
    sl.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    sl.sprite.renderOrder = 6;
    sl.sprite.frustumCulled = false;
    skyScene.add(sl.sprite);
  }
  if (sl.spriteKey !== key) {
    sl.spriteKey = key;
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d')!;
    const [c1, c2] = SKY_LABEL_COLORS[sl.kind];
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = '#000';
    g.shadowBlur = 8;
    g.font = `500 ${sl.kind === 'rashi' ? 48 : 42}px system-ui, 'Noto Sans Devanagari', sans-serif`;
    g.fillStyle = c1;
    g.fillText(name, 256, sub ? 44 : 64, 500);
    if (sub) { g.font = `400 32px system-ui, 'Noto Sans Devanagari', sans-serif`; g.fillStyle = c2; g.fillText(sub, 256, 96, 500); }
    const m = sl.sprite.material;
    m.map?.dispose();
    m.map = new THREE.CanvasTexture(c);
    m.map.colorSpace = THREE.SRGBColorSpace;
    m.opacity = sl.kind === 'rfig' ? 0.75 : 0.9;
    m.needsUpdate = true;
  }
  const r = SKY_R * 0.98, h = r * (sl.kind === 'rashi' ? 2.6 : 2.2) * DEG; // ~2.4° tall
  sl.sprite.position.copy(sl.dir).normalize().multiplyScalar(r);
  sl.sprite.scale.set(h * 4, h, 1);
  sl.sprite.visible = true;
}
function addSkyLabel(kind: SkyKind, dir = new THREE.Vector3()) {
  const el = document.createElement('div');
  el.className = `lbl sky ${kind}`;
  labelsEl.appendChild(el);
  const l = { el, dir, kind };
  skyLabels.push(l);
  return l;
}
for (let i = 0; i < 12; i++) addSkyLabel('rashi');

// Nakshatra asterisms, Rashi constellation figures and notable Hindu stars (J2000 star positions)
function ringTexture(color: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.strokeStyle = color;
  g.lineWidth = 7;
  g.beginPath();
  g.arc(32, 32, 24, 0, Math.PI * 2);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function figureGroup(figs: Figure[], lineColor: number, opacity: number, r: number) {
  const seg: number[] = [];
  for (const f of figs)
    for (const l of f.lines)
      for (let k = 0; k + 1 < l.length; k++) {
        const a = f.stars[l[k]], b = f.stars[l[k + 1]];
        raDecToThree(a[0], a[1], r).toArray(seg, seg.length);
        raDecToThree(b[0], b[1], r).toArray(seg, seg.length);
      }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  const ls = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: lineColor, transparent: true, opacity, depthWrite: false, depthTest: false }));
  ls.renderOrder = 3;
  return ls;
}
function figureCentroid(f: Figure) {
  const c = new THREE.Vector3();
  for (const st of Object.values(f.stars)) c.add(raDecToThree(st[0], st[1], 1));
  return c.normalize();
}
function ringPoints(dirs: THREE.Vector3[], color: string, size: number) {
  const pos: number[] = [];
  for (const d of dirs) d.clone().multiplyScalar(SKY_R * 0.997).toArray(pos, pos.length);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ map: ringTexture(color), size, sizeAttenuation: false, transparent: true, depthWrite: false, depthTest: false }));
  p.renderOrder = 4;
  return p;
}

const nakshatraGroup = new THREE.Group();
nakshatraGroup.add(figureGroup(NAKSHATRA_FIGURES, 0xf0b45a, 0.75, SKY_R * 0.996));
const nakLabels = NAKSHATRA_FIGURES.map((f) => ({ f, l: addSkyLabel('nak', figureCentroid(f)) }));
nakshatraGroup.add(ringPoints(NAKSHATRA_FIGURES.map((f) => raDecToThree(f.stars[f.yoga!][0], f.stars[f.yoga!][1], 1)), '#ffc857', 14));
// 27 sidereal nakshatra divisions (13°20′ each) along the ecliptic
const nakTicks = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xf0b45a, transparent: true, opacity: 0.45, depthWrite: false }));
nakshatraGroup.add(nakTicks);
nakshatraGroup.add(zodiacGroup.children[0].clone());
skyScene.add(nakshatraGroup);

const rashiFigGroup = figureGroup(RASHI_FIGURES, 0xb48cf0, 0.6, SKY_R * 0.9965);
skyScene.add(rashiFigGroup);
const rashiFigLabels = RASHI_FIGURES.map((f, i) => ({ f, i, l: addSkyLabel('rfig', figureCentroid(f)) }));

const hinduStarGroup = new THREE.Group();
{
  const dirs = HINDU_STARS.map((h) => raDecToThree(h.ra, h.dec, 1));
  hinduStarGroup.add(ringPoints(dirs, '#7fd4ff', 12));
  const seg: number[] = [];
  for (const l of SAPTARISHI_LINES)
    for (let k = 0; k + 1 < l.length; k++) {
      dirs[l[k]].clone().multiplyScalar(SKY_R * 0.996).toArray(seg, seg.length);
      dirs[l[k + 1]].clone().multiplyScalar(SKY_R * 0.996).toArray(seg, seg.length);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  const ls = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x7fd4ff, transparent: true, opacity: 0.6, depthWrite: false, depthTest: false }));
  ls.renderOrder = 3;
  hinduStarGroup.add(ls);
  skyScene.add(hinduStarGroup);
}
const hinduStarLabels = HINDU_STARS.map((h) => ({ h, l: addSkyLabel('star', raDecToThree(h.ra, h.dec, 1)) }));

function updateSkyLabelText() {
  const dv = settings.devanagari;
  nakLabels.forEach(({ f, l }, i) => {
    l.el.innerHTML = `<span class="n">${i + 1}. ${f.name}${dv ? ' ' + f.deva : ''}</span><span class="h">${f.yogaName}</span>`;
  });
  rashiFigLabels.forEach(({ f, i, l }) => {
    l.el.innerHTML = `<span class="n">${f.name}${dv ? ' ' + f.deva : ''}</span><span class="h">${RASHIS[i][2]} (constellation)</span>`;
  });
  hinduStarLabels.forEach(({ h, l }) => {
    l.el.innerHTML = `<span class="n">${h.name}${dv ? ' ' + h.deva : ''}</span><span class="h">${h.western}</span>`;
  });
}

function updateZodiac(tt: number) {
  // sidereal 0° (start of Mesha) in J2000 ecliptic longitude: ayanamsa - precession
  const off = lahiriAyanamsa(tt) - precessionLongitude(tt);
  const nseg: number[] = [];
  for (let i = 0; i < 27; i++) {
    const L = (off + (i * 360) / 27) * DEG;
    for (const b of [-3, 3]) {
      const v = toThree([Math.cos(L) * Math.cos(b * DEG), Math.sin(L) * Math.cos(b * DEG), Math.sin(b * DEG)]).multiplyScalar(SKY_R * 0.998);
      nseg.push(v.x, v.y, v.z);
    }
  }
  nakTicks.geometry.setAttribute('position', new THREE.Float32BufferAttribute(nseg, 3));
  const seg: number[] = [];
  for (let i = 0; i < 12; i++) {
    const L = (off + i * 30) * DEG;
    for (const b of [-6, 6]) {
      const v = toThree([Math.cos(L) * Math.cos(b * DEG), Math.sin(L) * Math.cos(b * DEG), Math.sin(b * DEG)]).multiplyScalar(SKY_R * 0.998);
      seg.push(v.x, v.y, v.z);
    }
    const M = (off + i * 30 + 15) * DEG;
    skyLabels[i].dir.copy(toThree([Math.cos(M), Math.sin(M), 0]));
    const r = RASHIS[i];
    skyLabels[i].el.innerHTML = `<span class="n">${r[0]}${settings.devanagari ? ' ' + r[1] : ''}</span><span class="h">${r[2]}</span>`;
  }
  zodiacTicks.geometry.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
}

// ------------------------------------------------------------------------------------------------
// Markers (screen-space dots), Rahu/Ketu, grid
const EXTRA = ['rahu', 'ketu'];
const NM = rts.length + EXTRA.length;
const markerGeo = new THREE.BufferGeometry();
const mPos = new Float32Array(NM * 3), mSize = new Float32Array(NM), mCol = new Float32Array(NM * 4);
markerGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
markerGeo.setAttribute('size', new THREE.BufferAttribute(mSize, 1));
markerGeo.setAttribute('color4', new THREE.BufferAttribute(mCol, 4));
const markers = new THREE.Points(markerGeo, markerMat);
markers.frustumCulled = false;
markers.renderOrder = 10;
scene.add(markers);

const nodeLabels: Record<string, HTMLDivElement> = {};
for (const id of EXTRA) {
  const el = document.createElement('div');
  el.className = 'lbl node';
  el.innerHTML = id === 'rahu' ? '<span class="n">Rahu ☊</span><span class="h">राहु · ascending node</span>' : '<span class="n">Ketu ☋</span><span class="h">केतु · descending node</span>';
  labelsEl.appendChild(el);
  nodeLabels[id] = el;
}
const nodeLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-1, 0, 0), new THREE.Vector3(1, 0, 0)]),
  new THREE.LineDashedMaterial({ color: 0xff8fa3, dashSize: 0.04, gapSize: 0.03, transparent: true, opacity: 0.6 }));
nodeLine.computeLineDistances();
nodeLine.frustumCulled = false;
scene.add(nodeLine);
const rahuPos = new THREE.Vector3(), ketuPos = new THREE.Vector3();

// Earth's rotation axis + equator (tilted with the Earth) and the ecliptic-normal "main" axis
const earthAxes = new THREE.Group();
const earthSpinAxes = new THREE.Group();
{
  const axisMat = new THREE.LineBasicMaterial({ color: 0x5fe0ff, transparent: true, opacity: 0.9 });
  earthSpinAxes.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -1.9, 0), new THREE.Vector3(0, 1.9, 0)]), axisMat));
  const eq: THREE.Vector3[] = [];
  for (let i = 0; i <= 128; i++) eq.push(new THREE.Vector3(Math.cos((i / 128) * 2 * Math.PI) * 1.02, 0, Math.sin((i / 128) * 2 * Math.PI) * 1.02));
  earthSpinAxes.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(eq), new THREE.LineBasicMaterial({ color: 0x5fe0ff, transparent: true, opacity: 0.45 })));
  // north-pole tip marker
  earthSpinAxes.add(new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 12).translate(0, 2.0, 0), new THREE.MeshBasicMaterial({ color: 0x5fe0ff })));
  earthAxes.add(earthSpinAxes);
  const main = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -1.6, 0), new THREE.Vector3(0, 1.6, 0)]),
    new THREE.LineDashedMaterial({ color: 0xffd36b, dashSize: 0.08, gapSize: 0.06, transparent: true, opacity: 0.85 }));
  main.computeLineDistances();
  earthAxes.add(main);
  const ecl: THREE.Vector3[] = [];
  for (let i = 0; i <= 128; i++) ecl.push(new THREE.Vector3(Math.cos((i / 128) * 2 * Math.PI) * 1.35, 0, Math.sin((i / 128) * 2 * Math.PI) * 1.35));
  earthAxes.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ecl), new THREE.LineBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.35 })));
  earthAxes.traverse((o) => (o.frustumCulled = false));
  scene.add(earthAxes);
}
const axisLabels = {
  spin: Object.assign(document.createElement('div'), { className: 'lbl axis spin', innerHTML: '<span class="n">Rotation axis</span><span class="h">23.4° tilt · N</span>' }),
  main: Object.assign(document.createElement('div'), { className: 'lbl axis main', innerHTML: '<span class="n">Ecliptic axis</span><span class="h">orbit normal</span>' }),
};
labelsEl.append(axisLabels.spin, axisLabels.main);
const axisTip = new THREE.Vector3();
function placeAxisLabel(el: HTMLDivElement, world: THREE.Vector3, camPos: THREE.Vector3, W: number, H: number) {
  axisTip.copy(world).sub(camPos).applyMatrix4(camera.matrixWorldInverse);
  if (axisTip.z >= 0) { el.style.display = 'none'; return; }
  axisTip.applyMatrix4(camera.projectionMatrix);
  const x = (axisTip.x * 0.5 + 0.5) * W, y = (-axisTip.y * 0.5 + 0.5) * H;
  el.style.display = x > 0 && x < W && y > 0 && y < H ? '' : 'none';
  el.style.transform = `translate(${x + 6}px, ${y - 8}px)`;
}

const grid = new THREE.Group();
{
  const mat = new THREE.LineBasicMaterial({ color: 0x3a5a8a, transparent: true, opacity: 0.35, depthWrite: false });
  for (const au of [1, 2, 5, 10, 20, 30, 50, 100]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 256; i++) pts.push(new THREE.Vector3(Math.cos((i / 256) * 2 * Math.PI) * au * KM_PER_AU, 0, Math.sin((i / 256) * 2 * Math.PI) * au * KM_PER_AU));
    grid.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
  }
  const sp: THREE.Vector3[] = [];
  for (let i = 0; i < 12; i++) {
    const a = i * 30 * DEG;
    sp.push(new THREE.Vector3(0, 0, 0), toThree([Math.cos(a), Math.sin(a), 0]).multiplyScalar(100 * KM_PER_AU));
  }
  grid.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(sp), mat));
  grid.children.forEach((c) => (c.frustumCulled = false));
  scene.add(grid);
}

// Horizon ring + compass points for a surface observer. The ground itself is not drawn: at a
// few metres above the surface it would only fill the lower half of the view.
const HORIZON_R = 1e4;
const horizonGroup = new THREE.Group();
const horizonMat = new THREE.LineBasicMaterial({ color: 0x7fd4a8, transparent: true, opacity: 0.5, depthWrite: false });
let horizonAlpha = 1;
const horizonSprites: THREE.Sprite[] = [];
{
  const mat = horizonMat;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 256; i++) pts.push(new THREE.Vector3(Math.cos((i / 256) * 2 * Math.PI), 0, Math.sin((i / 256) * 2 * Math.PI)));
  horizonGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
  const seg: THREE.Vector3[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * 2 * Math.PI, h = i % 6 === 0 ? 0.03 : 0.012;
    seg.push(new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)), new THREE.Vector3(Math.sin(a), h, -Math.cos(a)));
  }
  horizonGroup.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seg), mat));
  for (const [t, x, z] of [['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]] as [string, number, number][]) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.font = '600 44px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = '#000';
    g.shadowBlur = 6;
    g.fillStyle = t === 'N' ? '#ff8f8f' : '#a6f0c0';
    g.fillText(t, 32, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.position.set(x, 0.05, z);
    horizonSprites.push(sp);
    horizonGroup.add(sp);
  }
  horizonGroup.traverse((o) => (o.frustumCulled = false));
  horizonGroup.visible = false;
  scene.add(horizonGroup);
}
const horizonQ = new THREE.Quaternion();
const horizonM = new THREE.Matrix4();
/** local north (tangent towards the viewer's rotation pole) for a surface observer */
function surfaceNorth(out: THREE.Vector3) {
  bodyQuaternion(RT[rig.povViewer], curTime, horizonQ);
  out.set(0, 1, 0).applyQuaternion(horizonQ);
  const up = rig.povUp;
  if (up) {
    out.addScaledVector(up, -out.dot(up));
    if (out.lengthSq() < 1e-10) out.set(0, 0, -1).addScaledVector(up, -up.z);
  }
  return out.normalize();
}
/** sim seconds per real second, smoothed: covers playback rate, timeline scrubbing and rapid stepping */
let simSpeed = 0, prevSimMs = 0;
function updateHorizon(xr: boolean, dt: number) {
  simSpeed += (Math.abs(simMs - prevSimMs) / 1000 / Math.max(dt, 1e-3) - simSpeed) * Math.min(1, dt * 6);
  prevSimMs = simMs;
  // the horizon spins with the planet: during fast time / scrubbing (> 20 min per second) fade it out
  const fast = simSpeed > 1200;
  horizonAlpha = Math.max(0, Math.min(1, horizonAlpha + (fast ? -dt * 4 : dt * 1.5)));
  const on = rig.mode === 'pov' && observer.surface && !!rig.povUp && horizonAlpha > 0.01;
  horizonGroup.visible = on;
  if (!on) return;
  horizonMat.opacity = 0.5 * horizonAlpha;
  for (const sp of horizonSprites) sp.material.opacity = horizonAlpha;
  const up = rig.povUp!.clone().normalize();
  const north = surfaceNorth(new THREE.Vector3());
  const east = new THREE.Vector3().crossVectors(north, up).normalize();
  horizonM.makeBasis(east, up, north.negate());
  horizonGroup.quaternion.setFromRotationMatrix(horizonM);
  horizonGroup.position.set(0, 0, 0);
  horizonGroup.scale.setScalar(HORIZON_R);
  const s = xr ? 0.045 : 0.06 * Math.min(1, rig.fov / 60);
  for (const sp of horizonSprites) sp.scale.set(s, s, 1);
}

// ------------------------------------------------------------------------------------------------
// Time state
let simMs = Date.now();
let rate = 1; // sim seconds per real second
let playing = true;
let scrubbing = false;
let liveNow = true; // tracking real time
const YEAR_S = 365.25 * 86400, MONTH_S = YEAR_S / 12;
const MAX_RATE = 1000 * YEAR_S;
const RATE_UNITS: [number, string, string][] = [
  [YEAR_S, 'year', 'years'], [MONTH_S, 'month', 'months'], [7 * 86400, 'week', 'weeks'], [86400, 'day', 'days'],
  [3600, 'hour', 'hours'], [60, 'min', 'min'], [1, 'sec', 'sec'],
];
/** Seconds in the unit chosen in the step-size dropdown (also the faster/slower increment). */
function stepUnitSec() {
  const u = ($('tStepUnit') as HTMLSelectElement).value;
  return u === 'year' ? YEAR_S : u === 'month' ? MONTH_S : Number(u);
}
function fmtRate(r: number) {
  const a = Math.abs(r);
  if (a === 1) return 'real-time';
  const [sec, one, many] = RATE_UNITS.find(([u]) => a >= u * 0.999) || RATE_UNITS[RATE_UNITS.length - 1];
  const n = Math.round((a / sec) * 100) / 100;
  return `${n} ${n === 1 ? one : many}/s`;
}
const MIN_MS = Date.UTC(-2999, 0, 1), MAX_MS = Date.UTC(4999, 11, 31);
let curTime: A.AstroTime = astroTime(simMs);

// ------------------------------------------------------------------------------------------------
// Ephemeris
const horizons = new HorizonsProvider();

const CORE = new Set(['sun', 'earth', 'moon']);
function isEnabled(def: BodyDef): boolean {
  if (def.id === 'moon') return settings.earthMoon;
  if (!CORE.has(def.id) && def.parent === 'sun' && !settings.otherPlanets) return false;
  if (def.kind === 'dwarf') return settings.dwarfs;
  if (def.kind === 'moon') {
    if (!settings.moons) return false;
    if (def.minor && !settings.minorMoons) return false;
    return isEnabled(BODY_MAP[def.parent!]);
  }
  return true;
}

function computePositions(time: A.AstroTime) {
  const S = settings.scale === 'enhanced' ? settings.magnify : 1;
  const jd = time.tt + J2000_JD;
  const dir = playing ? Math.sign(rate) : 0;
  let live = 0, total = 0;
  for (const rt of rts) {
    const def = rt.def;
    rt.enabled = isEnabled(def);
    if (!rt.enabled) continue;
    let rel: V3 | null = null;
    if (settings.ephem === 'horizons' && def.parent) {
      total++;
      rel = horizons.get(def, jd, Math.abs(rate) > 600 ? dir : 0);
      if (rel) { live++; rt.source = 'jpl'; }
    }
    if (!rel) { rel = analyticPosition(def, time); rt.source = 'analytic'; }
    rt.rel = rel;
    if (!def.parent) {
      rt.abs.set(0, 0, 0);
      rt.disp.set(0, 0, 0);
      rt.sysScale = 1 + (S - 1) * 0.2;
      rt.sysScale = Math.min(rt.sysScale, 20);
    } else {
      const p = RT[def.parent];
      const v = toThree(rel);
      rt.abs.copy(p.abs).add(v);
      if (def.kind === 'moon') {
        rt.sysScale = S;
        rt.disp.copy(p.disp).addScaledVector(v, S);
      } else {
        rt.sysScale = S;
        rt.disp.copy(rt.abs);
      }
    }
    rt.dispRadius = def.radius * rt.sysScale;
  }
  horizons.stats = { live, total, loading: horizons.pending };
}

// orientation of bodies
const ROT_POLE: Record<string, [number, number]> = { ceres: [291.418, 66.764] };
const tmpMat = new THREE.Matrix4();
const vX = new THREE.Vector3(), vY = new THREE.Vector3(), vZ = new THREE.Vector3();
function bodyQuaternion(rt: BodyRT, time: A.AstroTime, out: THREE.Quaternion) {
  const def = rt.def;
  if (def.astroBody) {
    const ax = A.RotationAxis(def.astroBody as A.Body, time);
    const ra = ax.ra * 15 * DEG;
    const N = [ax.north.x, ax.north.y, ax.north.z];
    const xn = [-Math.sin(ra), Math.cos(ra), 0];
    const yn = [N[1] * xn[2] - N[2] * xn[1], N[2] * xn[0] - N[0] * xn[2], N[0] * xn[1] - N[1] * xn[0]];
    const W = ax.spin * DEG;
    const pm = [0, 1, 2].map((i) => Math.cos(W) * xn[i] + Math.sin(W) * yn[i]);
    const e90 = [N[1] * pm[2] - N[2] * pm[1], N[2] * pm[0] - N[0] * pm[2], N[0] * pm[1] - N[1] * pm[0]];
    toThree(eqjToEcl(pm[0], pm[1], pm[2]), vX);
    toThree(eqjToEcl(N[0], N[1], N[2]), vY);
    toThree(eqjToEcl(e90[0], e90[1], e90[2]), vZ).negate();
  } else if (def.kind === 'moon' && !def.rotationHours) {
    // synchronous rotation: prime meridian faces the parent, north = orbit normal
    const r0 = toThree(rt.rel, new THREE.Vector3());
    const r1 = toThree(analyticPosition(def, time.AddDays(def.orbitPeriodDays / 500)), new THREE.Vector3());
    const n = r0.clone().cross(r1).normalize();
    vX.copy(r0).negate().normalize();
    vY.copy(n);
    vZ.crossVectors(vX, vY).normalize();
    vY.crossVectors(vZ, vX).normalize();
  } else {
    const pole = ROT_POLE[def.id];
    if (pole) vY.copy(raDecToThree(pole[0], pole[1], 1));
    else vY.set(0, 1, 0);
    const hours = time.ut * 24;
    const W = ((hours / (def.rotationHours || 24)) % 1) * 2 * Math.PI;
    const ref = Math.abs(vY.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const a = new THREE.Vector3().crossVectors(ref, vY).normalize();
    const b = new THREE.Vector3().crossVectors(vY, a);
    vX.copy(a).multiplyScalar(Math.cos(W)).addScaledVector(b, Math.sin(W));
    vZ.crossVectors(vX, vY);
  }
  tmpMat.makeBasis(vX, vY, vZ);
  out.setFromRotationMatrix(tmpMat);
}

// ------------------------------------------------------------------------------------------------
// Orbits
const ORBIT_N = 360;
function ensureOrbit(rt: BodyRT) {
  if (rt.orbit) return rt.orbit;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((ORBIT_N + 1) * 3), 3));
  const col = new Float32Array((ORBIT_N + 1) * 4);
  const c = new THREE.Color(rt.def.color);
  for (let k = 0; k <= ORBIT_N; k++) {
    const f = k / ORBIT_N;
    col.set([c.r, c.g, c.b, 0.85 * Math.pow(1 - f, 1.3) + 0.06], k * 4);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  line.frustumCulled = false;
  scene.add(line);
  rt.orbit = { line, geo, t0: NaN, stale: true, scaleRadius: 0, real: 0 };
  return rt.orbit;
}

function computeOrbit(rt: BodyRT, time: A.AstroTime) {
  const o = ensureOrbit(rt);
  const P = rt.def.orbitPeriodDays;
  const arr = o.geo.attributes.position.array as Float32Array;
  const v = new THREE.Vector3();
  let maxR = 0;
  for (let k = 0; k <= ORBIT_N; k++) {
    const f = k / ORBIT_N;
    const dt = -P * f * f * 0.995;
    const p = k === 0 ? rt.rel : analyticPosition(rt.def, time.AddDays(dt));
    toThree(p, v);
    maxR = Math.max(maxR, v.length());
    arr[k * 3] = v.x; arr[k * 3 + 1] = v.y; arr[k * 3 + 2] = v.z;
  }
  o.scaleRadius = maxR;
  o.geo.attributes.position.needsUpdate = true;
  o.t0 = time.tt;
  o.stale = false;
  o.real = performance.now();
}

let orbitCursor = 0;
function updateOrbits(time: A.AstroTime, camPos: THREE.Vector3, pxPerRad: number) {
  const now = performance.now();
  const budgetEnd = now + 3;
  const daysPerSec = playing ? Math.abs(rate) / 86400 : 0;
  const n = rts.length;
  for (let j = 0; j < n; j++) {
    const rt = rts[(orbitCursor + j) % n];
    const def = rt.def;
    if (!def.parent) continue;
    let show = settings.orbits && rt.enabled;
    const parent = RT[def.parent];
    if (show && def.kind === 'moon') {
      // only show moon orbits when the system is large enough on screen
      const d = Math.max(parent.disp.distanceTo(camPos), 1);
      const approxR = (def.elements?.a || rt.rel ? Math.hypot(...rt.rel) : 0) * rt.sysScale;
      show = (approxR / d) * pxPerRad > 12;
    }
    if (!show) { if (rt.orbit) rt.orbit.line.visible = false; continue; }
    const o = ensureOrbit(rt);
    // bodies that complete an orbit in under a few seconds of playback are refreshed at most 4×/s
    const throttle = def.orbitPeriodDays < daysPerSec * 3 ? 250 : 0;
    const needs = o.stale || isNaN(o.t0) || (Math.abs(time.tt - o.t0) > def.orbitPeriodDays / 720 && now - o.real >= throttle);
    if (needs && performance.now() < budgetEnd) {
      computeOrbit(rt, time);
      orbitCursor = (orbitCursor + j + 1) % n;
    }
    o.line.visible = !isNaN(o.t0);
    o.line.position.copy(parent.disp).sub(camPos);
    o.line.scale.setScalar(def.kind === 'moon' ? rt.sysScale : 1);
  }
}
function invalidateOrbits() {
  for (const rt of rts) if (rt.orbit) rt.orbit.stale = true;
}

// ------------------------------------------------------------------------------------------------
// Camera rig
const rig = new CameraRig({
  pos: (id) => RT[id].disp,
  radius: (id) => RT[id].dispRadius,
  nearestSurface: (p) => {
    let best = Infinity;
    for (const rt of rts) {
      if (!rt.enabled) continue;
      best = Math.min(best, p.distanceTo(rt.disp) - rt.dispRadius);
    }
    return Math.max(best, 1e-3);
  },
});
rig.turntable = settings.turntable;

// ------------------------------------------------------------------------------------------------
// Selection & focus
let selected = 'earth';
function select(id: string) {
  selected = id;
  for (const rt of rts) rt.label.classList.toggle('sel', rt.def.id === id);
  document.querySelectorAll('#tree .it').forEach((el) => el.classList.toggle('sel', (el as HTMLElement).dataset.id === id));
  $('info').classList.remove('hidden');
  $('settings').classList.add('hidden');
  updateInfo(true);
  scheduleHash();
}
function focusBody(id: string) {
  if (!isEnabled(BODY_MAP[id])) {
    const def = BODY_MAP[id];
    if (def.id === 'moon') settings.earthMoon = true;
    else if (!CORE.has(def.id)) {
      const top = def.kind === 'moon' ? BODY_MAP[def.parent!] : def;
      if (top.parent === 'sun') settings.otherPlanets = true;
    }
    if (def.kind === 'dwarf') settings.dwarfs = true;
    if (def.kind === 'moon' && def.id !== 'moon') { settings.moons = true; if (def.minor) settings.minorMoons = true; if (BODY_MAP[def.parent!].kind === 'dwarf') settings.dwarfs = true; }
    saveSettings();
    buildSettings();
    computePositions(curTime);
  }
  select(id);
  if (rig.mode === 'pov') {
    if (id === rig.povViewer) return;
    rig.lookTarget = id;
    ($('povTarget') as HTMLSelectElement).value = id;
    if (vr.presenting) vr.face(RT[id].disp.clone().sub(rig.pos));
    return;
  }
  rig.flyTo(id);
}

// ------------------------------------------------------------------------------------------------
// Input
let dragging = false, dragBtn = 0, lastX = 0, lastY = 0, downX = 0, downY = 0, moved = false;
const pointers = new Map<number, { x: number; y: number }>();
let pinchDist = 0;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
  }
  dragging = true;
  dragBtn = e.button === 2 || e.shiftKey ? 2 : 0;
  lastX = downX = e.clientX;
  lastY = downY = e.clientY;
  moved = false;
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const p = pointers.get(e.pointerId);
  if (p) { p.x = e.clientX; p.y = e.clientY; }
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDist > 0) rig.zoom(Math.log(pinchDist / d) / Math.log(1.15));
    pinchDist = d;
    moved = true;
    return;
  }
  let dx = e.clientX - lastX, dy = e.clientY - lastY;
  // axis lock: hold X or Ctrl = horizontal only, Y or Alt = vertical only
  if (e.ctrlKey || rig.keys.has('KeyX')) dy = 0;
  else if (e.altKey || rig.keys.has('KeyY')) dx = 0;
  dragLockHint(dx === 0 && dy !== 0 ? 'v' : dy === 0 && dx !== 0 && (e.ctrlKey || rig.keys.has('KeyX')) ? 'h' : '');
  lastX = e.clientX;
  lastY = e.clientY;
  if (Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY) > 4) moved = true;
  if (dragBtn === 2) rig.panBy(dx, dy, window.innerHeight);
  else rig.rotate(dx, dy);
});
function dragLockHint(m: '' | 'h' | 'v') {
  const el = $('dragLock');
  el.textContent = m === 'h' ? '⟷ horizontal only' : m === 'v' ? '↕ vertical only' : '';
  el.classList.toggle('show', !!m);
}
const endDrag = (e: PointerEvent) => {
  pointers.delete(e.pointerId);
  if (pointers.size > 0) return;
  dragging = false;
  dragLockHint('');
  if (!moved && e.button === 0) {
    const id = pick(e.clientX, e.clientY);
    if (id) select(id);
  }
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('dblclick', (e) => {
  const id = pick(e.clientX, e.clientY);
  if (id) focusBody(id);
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const steps = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY) / 100, 3);
  rig.zoom(steps);
}, { passive: false });

function pick(x: number, y: number): string | null {
  let best: string | null = null, bestScore = Infinity;
  for (const rt of rts) {
    if (!rt.enabled || !rt.screen.vis) continue;
    if (rig.mode === 'pov' && rt.def.id === rig.povViewer) continue;
    const d = Math.hypot(rt.screen.x - x, rt.screen.y - y);
    const r = Math.max(rt.screen.pr, 10);
    if (d < r) {
      const score = d / r + (rt.def.kind === 'moon' ? 0.3 : 0);
      if (score < bestScore) { bestScore = score; best = rt.def.id; }
    }
  }
  return best;
}

window.addEventListener('keydown', (e) => {
  const tgt = e.target as HTMLElement;
  if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT' || tgt.tagName === 'TEXTAREA')) {
    if (e.key === 'Escape') tgt.blur();
    return;
  }
  if (e.ctrlKey || e.metaKey) return;
  const c = e.code;
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF'].includes(c) && rig.mode !== 'fly') {
    rig.transition = null;
    setMode('fly');
    toast('Free-fly mode — WASD move, R/F up/down, drag to look, Esc to return');
  }
  rig.keys.add(c);
  switch (c) {
    case 'Space': togglePlay(); e.preventDefault(); break;
    case 'BracketRight': changeRate(1); break;
    case 'BracketLeft': changeRate(-1); break;
    case 'Backslash': reverse(); break;
    case 'KeyN': goNow(); break;
    case 'Comma': step(-1); break;
    case 'Period': step(1); break;
    case 'KeyC': setMode(rig.mode === 'orbit' ? 'fly' : rig.mode === 'fly' ? 'pov' : 'orbit'); break;
    case 'KeyL': toggleSetting('labels'); break;
    case 'KeyO': toggleSetting('orbits'); break;
    case 'KeyT': settings.scale = settings.scale === 'true' ? 'enhanced' : 'true'; onScaleChange(); toast(settings.scale === 'true' ? 'True scale (1:1)' : `Enhanced scale (bodies ×${settings.magnify})`); break;
    case 'KeyK': {
      const on = !(settings.nakshatras && settings.rashiFigures && settings.hinduStars);
      settings.nakshatras = settings.rashiFigures = settings.hinduStars = on;
      saveSettings();
      buildSettings();
      if (on) updateZodiac(curTime.tt);
      toast(`Nakshatras, Rashi figures & Hindu stars ${on ? 'on' : 'off'}`);
      break;
    }
    case 'KeyV': resetView(); break;
    case 'KeyU': topView(); break;
    case 'KeyJ': $('jyotish').classList.toggle('hidden'); break;
    case 'KeyH': $('help').classList.toggle('hidden'); break;
    case 'Escape':
      $('help').classList.add('hidden');
      if (rig.mode !== 'orbit') setMode('orbit');
      break;
    default:
      if (/^Digit[0-9]$/.test(c)) {
        const ids = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
        focusBody(ids[Number(c.slice(5))]);
      }
  }
});
window.addEventListener('keyup', (e) => rig.keys.delete(e.code));
window.addEventListener('blur', () => rig.keys.clear());

function toggleSetting(k: 'labels' | 'orbits') {
  settings[k] = !settings[k];
  saveSettings();
  buildSettings();
  toast(`${k[0].toUpperCase() + k.slice(1)} ${settings[k] ? 'on' : 'off'}`);
}

// ------------------------------------------------------------------------------------------------
// Camera mode UI
function setMode(m: CamMode) {
  if (m === 'pov' && rig.mode !== 'pov') {
    rig.povViewer = selected === 'sun' && rig.focusId !== 'sun' ? rig.focusId : rig.focusId;
    if (!rig.lookTarget || rig.lookTarget === rig.povViewer) rig.lookTarget = rig.povViewer === 'sun' ? 'earth' : 'sun';
    rig.fov = 60;
  }
  rig.setMode(m);
}
let scaleBeforePov: Settings['scale'] | null = null;
rig.onModeChange = (m) => {
  document.body.classList.toggle('pov', m === 'pov');
  if (m === 'pov' && scaleBeforePov === null) {
    scaleBeforePov = settings.scale;
    if (settings.scale !== 'true') { settings.scale = 'true'; onScaleChange(); buildSettings(); toast('View-from mode uses true scale for a realistic sky (T to toggle)'); }
  } else if (m !== 'pov' && scaleBeforePov !== null) {
    const prev = scaleBeforePov;
    scaleBeforePov = null;
    if (settings.scale !== prev) { settings.scale = prev; onScaleChange(); buildSettings(); }
  }
  document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.mode === m));
  $('povCtl').classList.toggle('hidden', m !== 'pov');
  if (m === 'pov') {
    ($('povViewer') as HTMLSelectElement).value = rig.povViewer;
    ($('povTarget') as HTMLSelectElement).value = rig.lookTarget || '';
  }
  vr.reframe(m === 'pov' ? rig.lookTarget : m === 'orbit' ? rig.focusId : null);
  scheduleHash();
};
document.querySelectorAll('#modeSeg button').forEach((b) =>
  b.addEventListener('click', () => setMode((b as HTMLElement).dataset.mode as CamMode)),
);
function fillBodySelect(sel: HTMLSelectElement, withFree: boolean) {
  sel.innerHTML = (withFree ? '<option value="">(free look)</option>' : '') +
    BODIES.map((b) => `<option value="${b.id}">${b.name}${b.hindu && settings.hindu ? ' · ' + b.hindu.split(' ')[0] : ''}</option>`).join('');
}
fillBodySelect($('povViewer') as HTMLSelectElement, false);
fillBodySelect($('povTarget') as HTMLSelectElement, true);
$('povViewer').addEventListener('change', (e) => {
  const v = (e.target as HTMLSelectElement).value;
  if (!isEnabled(BODY_MAP[v])) focusBody(v);
  rig.povViewer = v;
  if (rig.lookTarget === v) { rig.lookTarget = v === 'sun' ? 'earth' : 'sun'; ($('povTarget') as HTMLSelectElement).value = rig.lookTarget; }
  scheduleHash();
});
$('povTarget').addEventListener('change', (e) => {
  const v = (e.target as HTMLSelectElement).value;
  rig.lookTarget = v || null;
  if (v) select(v);
});
$('povFov').addEventListener('input', (e) => { rig.fov = Math.pow(10, Number((e.target as HTMLInputElement).value)); });

// Lock the View-from camera on the Sun or the Moon (it keeps tracking while time runs)
let povLock: '' | 'sun' | 'moon' = (localStorage.getItem('ss3d.povLock') as '' | 'sun' | 'moon') || '';
function povLockTarget(): string | null {
  if (rig.mode !== 'pov' || !povLock || povLock === rig.povViewer || !RT[povLock].enabled) return null;
  return povLock;
}
function setPovLock(v: '' | 'sun' | 'moon') {
  povLock = v;
  localStorage.setItem('ss3d.povLock', v);
  ($('povLock') as HTMLSelectElement).value = v;
  if (v === 'moon' && !RT.moon.enabled) { settings.earthMoon = true; saveSettings(); buildSettings(); computePositions(curTime); }
  if (v) {
    rig.lookTarget = v;
    ($('povTarget') as HTMLSelectElement).value = v;
    if (vr.presenting) vr.face(RT[v].disp.clone().sub(rig.pos));
  }
  toast(v ? `View locked on the ${v === 'sun' ? 'Sun' : 'Moon'}` : 'View lock off');
}
($('povLock') as HTMLSelectElement).value = povLock;
$('povLock').addEventListener('change', (e) => setPovLock((e.target as HTMLSelectElement).value as '' | 'sun' | 'moon'));

// Surface observer (view from a latitude/longitude on the viewer body)
const observer: { surface: boolean; lat: number; lon: number } = {
  surface: false, lat: 28.61, lon: 77.21, ...JSON.parse(localStorage.getItem('ss3d.observer') || '{}'),
};
const saveObserver = () => localStorage.setItem('ss3d.observer', JSON.stringify(observer));
const obsQ = new THREE.Quaternion();
function updateObserver() {
  if (rig.mode !== 'pov' || !observer.surface) { rig.povSurface = null; rig.povUp = null; return; }
  const rt = RT[rig.povViewer];
  bodyQuaternion(rt, curTime, obsQ);
  const la = observer.lat * DEG, lo = observer.lon * DEG;
  // body-fixed: +x prime meridian, +y north pole, -z = 90°E
  const up = new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)).applyQuaternion(obsQ);
  const r = rt.dispRadius * (1 + 2e-4) + 0.002;
  rig.povSurface = up.clone().multiplyScalar(r);
  rig.povUp = up;
}
function syncObserverUI() {
  ($('povObs') as HTMLSelectElement).value = observer.surface ? 'surface' : 'center';
  $('povLL').classList.toggle('hidden', !observer.surface);
  ($('povLat') as HTMLInputElement).value = String(observer.lat);
  ($('povLon') as HTMLInputElement).value = String(observer.lon);
}
$('povObs').addEventListener('change', (e) => {
  observer.surface = (e.target as HTMLSelectElement).value === 'surface';
  saveObserver();
  syncObserverUI();
  if (observer.surface) {
    if (settings.scale !== 'true') toast('Tip: switch to True scale (T) for exact surface parallax & horizon');
    // start by looking at the horizon toward the target
  }
});
for (const id of ['povLat', 'povLon']) {
  $(id).addEventListener('change', () => {
    const la = Number(($('povLat') as HTMLInputElement).value), lo = Number(($('povLon') as HTMLInputElement).value);
    if (isFinite(la) && isFinite(lo)) { observer.lat = Math.max(-90, Math.min(90, la)); observer.lon = ((lo + 540) % 360) - 180; saveObserver(); }
  });
}
$('povGeo').addEventListener('click', () => {
  if (!navigator.geolocation) return toast('Geolocation not available');
  navigator.geolocation.getCurrentPosition(
    (p) => { observer.lat = +p.coords.latitude.toFixed(4); observer.lon = +p.coords.longitude.toFixed(4); saveObserver(); syncObserverUI(); toast('Observer set to your location'); },
    () => toast('Location unavailable (browsers allow it only on https or localhost)'),
  );
});
syncObserverUI();

// ------------------------------------------------------------------------------------------------
// Body list
function buildTree() {
  const q = ($('search') as HTMLInputElement).value.trim().toLowerCase();
  const match = (b: BodyDef) => !q || b.name.toLowerCase().includes(q) || (b.hindu || '').toLowerCase().includes(q) || (b.hinduDeva || '').includes(q);
  const item = (b: BodyDef) => {
    const off = !isEnabled(b);
    const hn = settings.hindu && b.hindu ? `<span class="hn">${settings.devanagari && b.hinduDeva ? b.hinduDeva : b.hindu.split(' ')[0]}</span>` : '';
    return `<div class="it ${b.kind === 'moon' ? 'moon' : ''} ${b.id === selected ? 'sel' : ''} ${off ? 'off' : ''}" data-id="${b.id}" title="Click: info · Double-click: fly to"><span class="dot" style="background:${b.color}"></span>${b.name}${hn}</div>`;
  };
  let html = '';
  const groups: [string, BodyDef[]][] = [
    ['Star', BODIES.filter((b) => b.kind === 'star')],
    ['Planets', BODIES.filter((b) => b.kind === 'planet')],
    ['Dwarf planets', BODIES.filter((b) => b.kind === 'dwarf')],
  ];
  for (const [g, list] of groups) {
    let gh = '';
    for (const b of list) {
      const moons = BODIES.filter((m) => m.parent === b.id && m.kind === 'moon');
      const mh = moons.filter(match).map(item).join('');
      if (match(b) || mh) gh += item(b) + (q ? mh : moons.length && (b.id === selected || moons.some((m) => m.id === selected) || expanded.has(b.id)) ? mh : '');
    }
    if (gh) html += `<div class="grp">${g}</div>` + gh;
  }
  $('tree').innerHTML = html;
}
const expanded = new Set<string>(['earth']);
$('search').addEventListener('input', buildTree);
$('tree').addEventListener('click', (e) => {
  const it = (e.target as HTMLElement).closest('.it') as HTMLElement | null;
  if (!it) return;
  const id = it.dataset.id!;
  if (BODIES.some((m) => m.parent === id && m.kind === 'moon')) expanded.add(id);
  select(id);
  buildTree();
});
$('tree').addEventListener('dblclick', (e) => {
  const it = (e.target as HTMLElement).closest('.it') as HTMLElement | null;
  if (it) focusBody(it.dataset.id!);
});

// ------------------------------------------------------------------------------------------------
// Settings panel
function buildSettings() {
  const s = settings;
  const chk = (k: keyof Settings, label: string, note = '') =>
    `<div class="row"><label for="s_${k}">${label}</label><input type="checkbox" id="s_${k}" data-k="${k}" ${s[k] ? 'checked' : ''}></div>${note ? `<div class="note">${note}</div>` : ''}`;
  $('settings').innerHTML = `
    <div class="head"><h2>Settings</h2><button class="x" data-close="settings">✕</button></div>
    <h3>Ephemeris (accuracy)</h3>
    <div class="row"><label>Source</label><select data-k="ephem">
      <option value="analytic" ${s.ephem === 'analytic' ? 'selected' : ''}>Analytic (offline, fast)</option>
      <option value="horizons" ${s.ephem === 'horizons' ? 'selected' : ''}>NASA JPL Horizons (online)</option></select></div>
    <div class="note">Analytic: VSOP87 planets, ELP Moon, L1.2 Galilean moons, Horizons-fitted model for other moons. JPL Horizons: DE441 & JPL satellite ephemerides streamed live; analytic fills in while data loads.</div>
    <h3>Scale</h3>
    <div class="row"><label>Mode</label><select data-k="scale">
      <option value="enhanced" ${s.scale === 'enhanced' ? 'selected' : ''}>Enhanced (visible bodies)</option>
      <option value="true" ${s.scale === 'true' ? 'selected' : ''}>True 1:1 scale</option></select></div>
    <div class="row"><label>Body magnification ×<span id="magVal">${s.magnify}</span></label><input type="range" data-k="magnify" min="2" max="300" step="1" value="${s.magnify}" ${s.scale === 'true' ? 'disabled' : ''}></div>
    <div class="note">Enhanced mode enlarges each planet together with its moon system (true proportions within a system, true planet distances). Sun is enlarged less.</div>
    <h3>Bodies</h3>
    ${chk('earthMoon', "Earth's Moon (Chandra)")}
    ${chk('otherPlanets', 'Other planets', 'Off = only the Sun, Earth and Moon (stars, constellations & sky overlays stay)')}
    ${chk('moons', 'Major moons of other planets')}
    ${chk('minorMoons', 'Minor moons (Amalthea, Hyperion, Phoebe, Proteus, Nereid)')}
    ${chk('dwarfs', 'Dwarf planets (Pluto, Ceres, Haumea, Makemake, Eris)')}
    <h3>Display</h3>
    ${chk('textures', 'Surface textures')}
    ${chk('orbits', 'Orbit trails (O)')}
    ${chk('labels', 'Labels (L)')}
    ${chk('hindu', 'Hindu (Sanskrit) names as secondary labels')}
    ${chk('devanagari', 'Show Devanagari script (देवनागरी)')}
    ${chk('rahuKetu', 'Rahu & Ketu (lunar nodes)')}
    ${chk('earthAxes', "Earth's rotation axis, equator & ecliptic (main) axis")}
    ${chk('zodiac', 'Sidereal zodiac (Rashi) on the sky')}
    ${chk('nakshatras', 'Nakshatra asterisms (all 27) & divisions (K)')}
    ${chk('rashiFigures', 'Rashi constellation figures')}
    ${chk('hinduStars', 'Hindu stars (Dhruva, Saptarishi, Agastya…)')}
    ${chk('stars', 'Stars (5,000 brightest, real positions)')}
    ${chk('milkyway', 'Milky Way background')}
    ${chk('constellations', 'Constellation lines')}
    ${chk('grid', 'Ecliptic grid (1–100 AU)')}
    <h3>Rendering</h3>
    ${chk('shadows', 'Eclipse & ring shadows')}
    ${chk('clouds', 'Earth clouds')}
    ${chk('nightLights', 'Earth city lights')}
    ${chk('atmospheres', 'Atmosphere glow')}
    <div class="row"><label>Ambient light</label><input type="range" data-k="ambient" min="0" max="0.5" step="0.01" value="${s.ambient}"></div>
    <div class="row"><label>Quality</label><select data-k="quality">
      <option value="high" ${s.quality === 'high' ? 'selected' : ''}>High (retina)</option>
      <option value="low" ${s.quality === 'low' ? 'selected' : ''}>Fast (1× pixels)</option></select></div>
    <h3>Controls</h3>
    ${chk('turntable', 'Keep ecliptic "up" while rotating', 'Off = free 360° trackball rotation in any direction')}
    <div class="row" style="margin-top:10px"><button id="resetSettings">Reset to defaults</button></div>
  `;
}
$('settings').addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  const k = el.dataset.k as keyof Settings | undefined;
  if (!k) return;
  const s = settings as any;
  if (el.type === 'checkbox') s[k] = el.checked;
  else if (el.type === 'range') s[k] = Number(el.value);
  else s[k] = el.value;
  saveSettings();
  if (k === 'magnify') { $('magVal').textContent = String(settings.magnify); onScaleChange(); }
  if (k === 'scale') { onScaleChange(); buildSettings(); }
  if (k === 'quality') setPixelRatio();
  if (k === 'turntable') rig.turntable = settings.turntable;
  if (k === 'ephem') toast(settings.ephem === 'horizons' ? 'Streaming ephemeris from NASA JPL Horizons…' : 'Analytic ephemeris');
  if (['moons', 'earthMoon', 'otherPlanets', 'minorMoons', 'dwarfs', 'hindu', 'devanagari'].includes(k)) {
    if (['moons', 'earthMoon', 'otherPlanets', 'minorMoons', 'dwarfs'].includes(k)) { computePositions(curTime); invalidateOrbits(); }
    buildTree();
    fillBodySelect($('povViewer') as HTMLSelectElement, false);
    fillBodySelect($('povTarget') as HTMLSelectElement, true);
    ($('povViewer') as HTMLSelectElement).value = rig.povViewer;
    ($('povTarget') as HTMLSelectElement).value = rig.lookTarget || '';
    updateLabelsText();
    updateSkyLabelText();
    updateInfo(true);
  }
});
$('settings').addEventListener('click', (e) => {
  if ((e.target as HTMLElement).id === 'resetSettings') {
    Object.assign(settings, DEFAULTS);
    saveSettings();
    buildSettings();
    onScaleChange();
    updateLabelsText();
    updateSkyLabelText();
    buildTree();
    setPixelRatio();
  }
});
function onScaleChange() {
  const oldR = RT[rig.focusId].dispRadius;
  computePositions(curTime);
  invalidateOrbits();
  // keep the same apparent framing of the focused body
  const newR = RT[rig.focusId].dispRadius;
  if (rig.mode === 'orbit' && oldR > 0) rig.offset.multiplyScalar(newR / oldR);
  if (rig.mode === 'orbit') rig.pan.multiplyScalar(newR / oldR);
}
function updateLabelsText() {
  for (const rt of rts) {
    const h = rt.label.querySelector('.h') as HTMLElement | null;
    if (!h) continue;
    const def = rt.def;
    h.textContent = settings.devanagari && def.hinduDeva ? `${def.hinduDeva} · ${def.hindu}` : def.hindu || '';
    h.style.display = settings.hindu ? '' : 'none';
  }
}
document.addEventListener('click', (e) => {
  const c = (e.target as HTMLElement).dataset?.close;
  if (c) $(c).classList.add('hidden');
});
$('btnSettings').addEventListener('click', () => {
  const el = $('settings');
  el.classList.toggle('hidden');
  if (!el.classList.contains('hidden')) $('info').classList.add('hidden');
});
$('btnHelp').addEventListener('click', () => $('help').classList.toggle('hidden'));
$('btnJyotish').addEventListener('click', () => { $('jyotish').classList.toggle('hidden'); updateJyotish(); });
$('help').addEventListener('click', (e) => { if (e.target === $('help')) $('help').classList.add('hidden'); });

// ------------------------------------------------------------------------------------------------
// Time controls
function togglePlay() {
  playing = !playing;
  if (playing && rate === 1 && Math.abs(simMs - Date.now()) < 2000) liveNow = true;
  if (!playing) liveNow = false;
  updateTimeUI();
}
function changeRate(d: number) {
  // step the rate in multiples of the step-size dropdown unit (passing through real-time when crossing zero)
  const u = stepUnitSec();
  let n = Math.round(rate / u) + d;
  if (n === 0) rate = Math.sign(rate) || 1;
  else rate = Math.max(-MAX_RATE, Math.min(MAX_RATE, n * u));
  liveNow = false;
  if (!playing) playing = true;
  updateTimeUI();
}
function reverse() {
  rate = -rate;
  liveNow = false;
  updateTimeUI();
}
function goNow() {
  simMs = Date.now();
  rate = 1;
  playing = true;
  liveNow = true;
  invalidateOrbits();
  updateTimeUI();
  toast('Now — real-time');
}
function addMonths(ms: number, n: number) {
  const d = new Date(ms);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.getTime();
}
function step(dir: number) {
  const u = ($('tStepUnit') as HTMLSelectElement).value;
  if (u === 'month') simMs = addMonths(simMs, dir);
  else if (u === 'year') simMs = addMonths(simMs, 12 * dir);
  else simMs += Number(u) * 1000 * dir;
  liveNow = false;
  setTime(simMs);
}
function setTime(ms: number) {
  simMs = Math.min(Math.max(ms, MIN_MS), MAX_MS);
  curTime = astroTime(simMs);
  updateTimeUI();
  scheduleHash();
}
$('tPlay').addEventListener('click', togglePlay);
$('tFaster').addEventListener('click', () => changeRate(1));
$('tSlower').addEventListener('click', () => changeRate(-1));
$('tStepUnit').addEventListener('change', () => {
  // while fast-forwarding, switch the speed to one unit of the newly chosen step size per second
  if (playing && Math.abs(rate) > 1) { rate = Math.sign(rate) * stepUnitSec(); liveNow = false; updateTimeUI(); }
  ($('tStepUnit') as HTMLSelectElement).blur();
});
$('tStepBack').addEventListener('click', () => step(-1));
$('tStepFwd').addEventListener('click', () => step(1));
$('tNow').addEventListener('click', goNow);

// ---- time zones ----
const TZONES: [number, string][] = [
  [-720, 'Baker Is. (AoE)'], [-660, 'Samoa (SST), Niue'], [-600, 'Hawaii (HST)'], [-570, 'Marquesas'], [-540, 'Alaska (AKST)'],
  [-480, 'Pacific (PST)'], [-420, 'Mountain (MST), PDT'], [-360, 'Central (CST), MDT'], [-300, 'Eastern (EST), CDT'],
  [-240, 'Atlantic (AST), EDT'], [-210, 'Newfoundland (NST)'], [-180, 'Brazil, Argentina'], [-120, 'South Georgia'],
  [-60, 'Azores, Cape Verde'], [0, 'UTC / GMT, London'], [60, 'Central Europe (CET), W. Africa'], [120, 'Eastern Europe (EET), S. Africa'],
  [180, 'Moscow (MSK), Arabia, E. Africa'], [210, 'Iran (IRST)'], [240, 'Gulf (GST), Mauritius'], [270, 'Afghanistan'],
  [300, 'Pakistan (PKT)'], [330, 'India (IST), Sri Lanka'], [345, 'Nepal (NPT)'], [360, 'Bangladesh (BST)'], [390, 'Myanmar'],
  [420, 'Indochina (ICT), Jakarta'], [480, 'China (CST), Singapore, Perth'], [525, 'Eucla'], [540, 'Japan (JST), Korea'],
  [570, 'Adelaide, Darwin (ACST)'], [600, 'Sydney (AEST), Guam'], [630, 'Lord Howe'], [660, 'Solomon Is.'],
  [720, 'New Zealand (NZST), Fiji'], [765, 'Chatham'], [780, 'Tonga, Samoa (WST)'], [840, 'Line Islands (LINT)'],
];
const fmtOff = (m: number) => `UTC${m >= 0 ? '+' : '−'}${String(Math.floor(Math.abs(m) / 60)).padStart(2, '0')}:${String(Math.abs(m) % 60).padStart(2, '0')}`;
let tzSel: string = localStorage.getItem('ss3d.tz') || 'local'; // 'local' or offset in minutes
/** Offset of the selected zone from UTC in minutes, at instant ms */
const zoneOffset = (ms: number) => (tzSel === 'local' ? -new Date(ms).getTimezoneOffset() : Number(tzSel));
const zoneName = (ms: number) => (tzSel === 'local' ? `Local ${fmtOff(zoneOffset(ms))}` : fmtOff(Number(tzSel)));
{
  const sel = $('tZoneSel') as HTMLSelectElement;
  const tzl = -new Date().getTimezoneOffset();
  sel.innerHTML = `<option value="local">Local (${fmtOff(tzl)}${Intl.DateTimeFormat().resolvedOptions().timeZone ? ' · ' + Intl.DateTimeFormat().resolvedOptions().timeZone : ''})</option>` +
    TZONES.map(([m, n]) => `<option value="${m}">${fmtOff(m)} — ${n}</option>`).join('');
  if (![...sel.options].some((o) => o.value === tzSel)) tzSel = 'local';
  sel.value = tzSel;
  sel.addEventListener('change', () => {
    tzSel = sel.value;
    localStorage.setItem('ss3d.tz', tzSel);
    lastDateStr = '';
    sel.blur();
  });
}

const pad = (n: number, w = 2) => String(Math.abs(n)).padStart(w, '0');
const MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtYear = (y: number) => (y <= 0 ? `${-y + 1} BCE` : y < 1000 ? pad(y, 4) : String(y));
/** Format ms as wall-clock time in a zone `off` minutes from UTC (default: the selected zone). */
function fmtDate(ms: number, off = zoneOffset(ms)) {
  const d = new Date(ms + off * 60000);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return `${days[d.getUTCDay()]} ${pad(d.getUTCDate())} ${MONS[d.getUTCMonth()]} ${fmtYear(d.getUTCFullYear())}  ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
function updateTimeUI() {
  $('tPlay').innerHTML = playing
    ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>'
    : '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>';
  const r = fmtRate(rate);
  $('tRate').textContent = !playing ? 'paused' : (rate < 0 ? '◀ ' : '') + r + (liveNow ? ' (live)' : '');
  $('tNow').classList.toggle('active', liveNow);
}
let lastDateStr = '';
function updateDateText() {
  const s = fmtDate(simMs) + tzSel;
  if (s !== lastDateStr) {
    lastDateStr = s;
    $('tDate').textContent = `${fmtDate(simMs)}  ${zoneName(simMs)}`;
    $('tDateUtc').textContent = `${fmtDate(simMs, 0)} UTC · JD ${(simMs / 86400000 + 2440587.5).toFixed(4)}`;
  }
}
/** datetime-local value for ms in the selected zone */
function toInputValue(ms: number) {
  return new Date(ms + zoneOffset(ms) * 60000).toISOString().slice(0, 19);
}
$('tDate').addEventListener('click', () => {
  $('tEdit').classList.remove('hidden');
  $('tDate').classList.add('hidden');
  ($('tInput') as HTMLInputElement).value = toInputValue(simMs);
  $('tEditZone').textContent = zoneName(simMs);
  ($('tInput') as HTMLInputElement).focus();
});
function closeEdit() {
  $('tEdit').classList.add('hidden');
  $('tDate').classList.remove('hidden');
}
function applyEdit() {
  const v = ($('tInput') as HTMLInputElement).value;
  if (!v) return closeEdit();
  const wall = Date.parse(v + 'Z'); // wall-clock as if UTC
  if (isNaN(wall)) { toast('Invalid date'); return; }
  // subtract the zone offset (for local time, re-evaluate the offset at the target instant for DST)
  let ms = wall - zoneOffset(wall) * 60000;
  ms = wall - zoneOffset(ms) * 60000;
  liveNow = false;
  playing = false;
  setTime(ms);
  invalidateOrbits();
  closeEdit();
  toast('Jumped to ' + fmtDate(ms) + ' ' + zoneName(ms));
}
$('tGo').addEventListener('click', applyEdit);
$('tCancel').addEventListener('click', closeEdit);
$('tInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') applyEdit(); if (e.key === 'Escape') closeEdit(); });

// ---- timeline tape: drag to move through time, click to jump, wheel to zoom ----
const tape = $('tTape') as HTMLCanvasElement;
const tapeCtx = tape.getContext('2d')!;
const spanSel = $('tSpan') as HTMLSelectElement;
let tapeSpan = Number(localStorage.getItem('ss3d.span')) || Number(spanSel.value); // ms across the full width
const SPAN_MIN = 10 * 60000, SPAN_MAX = 31557600000 * 2000;
function setSpan(ms: number) {
  tapeSpan = Math.min(Math.max(ms, SPAN_MIN), SPAN_MAX);
  localStorage.setItem('ss3d.span', String(tapeSpan));
  // reflect the nearest preset in the dropdown
  let best = spanSel.options[0];
  for (const o of spanSel.options) if (Math.abs(Math.log(Number(o.value) / tapeSpan)) < Math.abs(Math.log(Number(best.value) / tapeSpan))) best = o;
  spanSel.value = best.value;
}
setSpan(tapeSpan);
spanSel.addEventListener('change', () => { setSpan(Number(spanSel.value)); spanSel.blur(); });

const MIN_MS1 = 60000, H_MS = 3600000, D_MS = 86400000;
// tick steps: [size, kind] — kind 'ms' for fixed lengths, 'mo' months, 'y' years
const TICKS: [number, 'ms' | 'mo' | 'y'][] = [
  [MIN_MS1, 'ms'], [5 * MIN_MS1, 'ms'], [15 * MIN_MS1, 'ms'], [30 * MIN_MS1, 'ms'], [H_MS, 'ms'], [3 * H_MS, 'ms'], [6 * H_MS, 'ms'],
  [12 * H_MS, 'ms'], [D_MS, 'ms'], [2 * D_MS, 'ms'], [7 * D_MS, 'ms'], [1, 'mo'], [3, 'mo'], [1, 'y'], [2, 'y'], [5, 'y'], [10, 'y'],
  [25, 'y'], [50, 'y'], [100, 'y'], [250, 'y'], [500, 'y'], [1000, 'y'],
];
const approxMs = ([n, k]: [number, string]) => (k === 'ms' ? n : k === 'mo' ? n * 2629800000 : n * 31557600000);
function tickLabel(wallMs: number, k: string, n: number) {
  const d = new Date(wallMs);
  if (k === 'y') return fmtYear(d.getUTCFullYear());
  if (k === 'mo') return d.getUTCMonth() === 0 ? fmtYear(d.getUTCFullYear()) : MONS[d.getUTCMonth()];
  if (n >= D_MS) return d.getUTCDate() === 1 ? `${MONS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : `${d.getUTCDate()} ${MONS[d.getUTCMonth()]}`;
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0) return `${d.getUTCDate()} ${MONS[d.getUTCMonth()]}`;
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
function drawTape() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = tape.clientWidth, h = tape.clientHeight;
  if (!w) return;
  if (tape.width !== Math.round(w * dpr) || tape.height !== Math.round(h * dpr)) { tape.width = Math.round(w * dpr); tape.height = Math.round(h * dpr); }
  const g = tapeCtx;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const off = zoneOffset(simMs) * 60000;
  const c = simMs + off; // wall-clock (zone) time at centre, as UTC-epoch ms
  const pxPerMs = w / tapeSpan;
  const x0 = c - tapeSpan / 2, x1 = c + tapeSpan / 2;
  const X = (t: number) => (t - x0) * pxPerMs;
  // choose steps: minor ticks ≥ 8px apart, labelled ticks ≥ 70px apart
  const minor = TICKS.find((t) => approxMs(t) * pxPerMs >= 8) || TICKS[TICKS.length - 1];
  const major = TICKS.find((t) => approxMs(t) * pxPerMs >= 70) || TICKS[TICKS.length - 1];
  const each = ([n, k]: [number, string], fn: (t: number) => void) => {
    if (k === 'ms') {
      for (let t = Math.floor(x0 / n) * n; t <= x1; t += n) fn(t);
    } else {
      const d = new Date(x0);
      let y = d.getUTCFullYear(), m = k === 'mo' ? Math.floor(d.getUTCMonth() / n) * n : 0;
      if (k === 'y') y = Math.floor(y / n) * n;
      for (let i = 0; i < 400; i++) {
        const dt = new Date(0);
        dt.setUTCFullYear(y, m, 1);
        const t = dt.getTime();
        if (t > x1) break;
        fn(t);
        if (k === 'mo') { m += n; if (m >= 12) { m -= 12; y++; } } else y += n;
      }
    }
  };
  g.strokeStyle = 'rgba(160,180,210,0.35)';
  g.lineWidth = 1;
  g.beginPath();
  each(minor, (t) => { const x = Math.round(X(t)) + 0.5; g.moveTo(x, h - 7); g.lineTo(x, h); });
  g.stroke();
  g.strokeStyle = 'rgba(200,215,240,0.7)';
  g.fillStyle = '#c8d4ea';
  g.font = '11px system-ui, sans-serif';
  g.textAlign = 'center';
  g.beginPath();
  each(major, (t) => {
    const x = Math.round(X(t)) + 0.5;
    g.moveTo(x, h - 14); g.lineTo(x, h);
    g.fillText(tickLabel(t, major[1], major[0]), x, h - 18);
  });
  g.stroke();
  // real "now"
  const nx = X(Date.now() + zoneOffset(Date.now()) * 60000);
  if (nx >= 0 && nx <= w) {
    g.fillStyle = '#5fd38a';
    g.fillRect(Math.round(nx) - 1, 0, 2, h);
    g.font = '10px system-ui, sans-serif';
    g.fillText('now', nx, 9);
  }
  // centre needle
  g.fillStyle = '#ffc857';
  g.fillRect(Math.round(w / 2) - 1, 0, 2, h);
  g.beginPath();
  g.moveTo(w / 2 - 6, 0); g.lineTo(w / 2 + 6, 0); g.lineTo(w / 2, 7); g.closePath();
  g.fill();
  // edges fade
  const fade = (xa: number, xb: number) => {
    const gr = g.createLinearGradient(xa, 0, xb, 0);
    gr.addColorStop(0, 'rgba(14,20,34,0.9)'); gr.addColorStop(1, 'rgba(14,20,34,0)');
    g.fillStyle = gr; g.fillRect(Math.min(xa, xb), 0, Math.abs(xb - xa), h);
  };
  fade(0, 24); fade(w, w - 24);
}
let tapeDrag: { x: number; t0: number; moved: boolean; id: number } | null = null, wasPlaying = false;
tape.addEventListener('pointerdown', (e) => {
  tape.setPointerCapture(e.pointerId);
  tapeDrag = { x: e.clientX, t0: simMs, moved: false, id: e.pointerId };
  wasPlaying = playing;
  tape.classList.add('drag');
});
tape.addEventListener('pointermove', (e) => {
  if (!tapeDrag || e.pointerId !== tapeDrag.id) return;
  const dx = e.clientX - tapeDrag.x;
  if (!tapeDrag.moved && Math.abs(dx) < 3) return;
  if (!tapeDrag.moved) { tapeDrag.moved = true; scrubbing = true; liveNow = false; playing = false; }
  // dragging the tape to the left moves forward in time (like a map)
  setTime(tapeDrag.t0 - (dx / tape.clientWidth) * tapeSpan);
});
const endTape = (e: PointerEvent) => {
  if (!tapeDrag || e.pointerId !== tapeDrag.id) return;
  if (!tapeDrag.moved) {
    // click: jump to the clicked moment
    const r = tape.getBoundingClientRect();
    const t = simMs + ((e.clientX - r.left) / r.width - 0.5) * tapeSpan;
    liveNow = false;
    setTime(t);
    invalidateOrbits();
  } else {
    scrubbing = false;
    playing = wasPlaying;
    updateTimeUI();
  }
  tapeDrag = null;
  tape.classList.remove('drag');
};
tape.addEventListener('pointerup', endTape);
tape.addEventListener('pointercancel', endTape);
tape.addEventListener('wheel', (e) => {
  e.preventDefault();
  setSpan(tapeSpan * Math.pow(1.25, Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY) / 100, 3)));
}, { passive: false });

// ------------------------------------------------------------------------------------------------
// Info panel
function geoEcl(rt: BodyRT): V3 {
  const e = RT.earth.abs;
  return toEcl(rt.abs.clone().sub(e));
}
function eclLonLat(v: V3) {
  const r = Math.hypot(v[0], v[1], v[2]);
  return { lon: norm360(Math.atan2(v[1], v[0]) / DEG), lat: Math.asin(v[2] / r) / DEG, r };
}
let lastInfo: VRInfo | null = null;
function updateInfo(force = false) {
  const el = $('info');
  if (el.classList.contains('hidden') && !force) return;
  const rt = RT[selected];
  const def = rt.def;
  const tt = curTime.tt;
  const rows: [string, string][] = [];
  const parent = def.parent ? BODY_MAP[def.parent] : null;
  rows.push(['Radius', `${def.radius.toLocaleString()} km${def.shape ? ' (irregular)' : ''}`]);
  if (def.mass) rows.push(['Mass', def.mass]);
  if (def.orbitPeriodDays) rows.push(['Orbital period', fmtDur(def.orbitPeriodDays)]);
  if (parent && def.kind === 'moon') rows.push([`Distance from ${parent.name}`, fmtKm(Math.hypot(...rt.rel))]);
  if (def.id !== 'sun') rows.push(['Distance from Sun', fmtKm(rt.abs.length())]);
  if (def.id !== 'earth') {
    const g = geoEcl(rt);
    const d = Math.hypot(...g);
    if (def.parent !== 'earth') rows.push(['Distance from Earth', fmtKm(d)]);
    const lt = d / 299792.458;
    rows.push(['Light time', lt > 3600 ? `${(lt / 3600).toFixed(2)} h` : lt > 60 ? `${(lt / 60).toFixed(2)} min` : `${lt.toFixed(2)} s`]);
    const eq = eclToEqj(...g);
    const ra = norm360(Math.atan2(eq[1], eq[0]) / DEG) / 15;
    const dec = Math.asin(eq[2] / d) / DEG;
    const rh = Math.floor(ra), rm = Math.floor((ra - rh) * 60), rs = ((ra - rh) * 60 - rm) * 60;
    rows.push(['RA / Dec (J2000, geocentric)', `${rh}h ${pad(rm)}m ${rs.toFixed(1)}s / ${dec >= 0 ? '+' : '−'}${fmtDeg(Math.abs(dec))}`]);
    const ll = eclLonLat(g);
    const sid = sidereal(ll.lon + precessionLongitude(tt), tt);
    const ra_ = RASHIS[sid.rashi], nk = NAKSHATRAS[sid.nakshatra];
    rows.push(['Ecliptic lon / lat (J2000)', `${ll.lon.toFixed(3)}° / ${ll.lat.toFixed(3)}°`]);
    rows.push(['Rashi (sidereal, Lahiri)', `${ra_[0]}${settings.devanagari ? ' ' + ra_[1] : ''} ${fmtDeg(sid.degInRashi)}`]);
    rows.push(['Nakshatra', `${nk[0]}${settings.devanagari ? ' ' + nk[1] : ''} (pada ${sid.pada})`]);
    if (def.id !== 'sun') {
      const toSun = rt.abs.clone().negate().normalize();
      const toEarth = RT.earth.abs.clone().sub(rt.abs).normalize();
      const phase = Math.acos(Math.min(1, Math.max(-1, toSun.dot(toEarth))));
      rows.push(['Illuminated (from Earth)', `${(((1 + Math.cos(phase)) / 2) * 100).toFixed(1)}%  (phase angle ${(phase / DEG).toFixed(1)}°)`]);
    }
  }
  if (def.parent) {
    const p1 = analyticPosition(def, curTime.AddDays(-1 / 1440)), p2 = analyticPosition(def, curTime.AddDays(1 / 1440));
    rows.push([`Orbital speed (rel. ${BODY_MAP[def.parent].name})`, `${(Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]) / 120).toFixed(3)} km/s`]);
  }
  const src = rt.source === 'jpl' ? 'NASA JPL Horizons' :
    def.model === 'planet' ? 'VSOP87 (astronomy-engine)' : def.model === 'moon' ? 'ELP/MPP02 (astronomy-engine)' :
    def.model === 'jupiter-moon' ? 'L1.2 theory (astronomy-engine)' : def.model === 'sun' ? '—' :
    def.kind === 'dwarf' ? 'Keplerian (JPL SBDB elements)' : hasFit(def.id) ? 'Fitted to JPL Horizons (1900–2100)' : 'JPL mean elements';
  rows.push(['Position source', src]);
  const hn = def.hindu
    ? `<div class="sub">${def.hindu}${def.hinduDeva ? ' · ' + def.hinduDeva : ''}${def.hinduNote ? ` <span style="color:var(--dim);font-size:11px">(${def.hinduNote})</span>` : ''}</div>`
    : '';
  const kind = def.kind === 'star' ? 'Star' : def.kind === 'planet' ? 'Planet' : def.kind === 'dwarf' ? 'Dwarf planet' : `Moon of ${parent?.name}`;
  lastInfo = {
    title: def.name, kind, color: def.color, rows,
    sub: settings.hindu && def.hindu ? `${def.hindu}${def.hinduDeva && settings.devanagari ? ' · ' + def.hinduDeva : ''}` : '',
  };
  el.innerHTML = `
    <h2><span class="dot" style="width:12px;height:12px;border-radius:50%;background:${def.color};display:inline-block"></span>${def.name}<button class="x" data-close="info">✕</button></h2>
    ${settings.hindu ? hn : ''}
    <div class="kind">${kind}</div>
    <div class="acts">
      <button data-act="focus">Fly to</button>
      <button data-act="pov">View from ${def.name}</button>
      <button data-act="look">Look at from Earth</button>
    </div>
    <table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>
    ${def.facts ? `<div class="facts">${def.facts}</div>` : ''}`;
}
function viewFrom(id: string) {
  rig.povViewer = id;
  if (!rig.lookTarget || rig.lookTarget === id) rig.lookTarget = id === 'sun' ? 'earth' : RT[id].def.parent || 'earth';
  if (rig.mode !== 'pov') { rig.fov = 60; rig.setMode('pov'); } else rig.onModeChange('pov');
}
$('info').addEventListener('click', (e) => {
  const act = (e.target as HTMLElement).dataset.act;
  if (!act) return;
  if (act === 'focus') { if (rig.mode === 'pov') setMode('orbit'); focusBody(selected); }
  if (act === 'pov') viewFrom(selected);
  if (act === 'look') {
    rig.povViewer = 'earth';
    rig.lookTarget = selected === 'earth' ? 'sun' : selected;
    if (rig.mode !== 'pov') rig.setMode('pov'); else rig.onModeChange('pov');
    // narrow the field of view to roughly frame the target
    const t = RT[rig.lookTarget];
    const ang = (2 * Math.atan(t.dispRadius / Math.max(t.disp.distanceTo(RT.earth.disp), 1))) / DEG;
    rig.fov = Math.min(60, Math.max(0.01, ang * 8));
  }
});

// ------------------------------------------------------------------------------------------------
// Jyotish panel
const GRAHAS: [string, string, string][] = [
  ['sun', 'Surya', 'सूर्य'], ['moon', 'Chandra', 'चन्द्र'], ['mars', 'Mangala', 'मङ्गल'], ['mercury', 'Budha', 'बुध'],
  ['jupiter', 'Guru', 'गुरु'], ['venus', 'Shukra', 'शुक्र'], ['saturn', 'Shani', 'शनि'],
];
function geoLonJ2000Analytic(id: string, time: A.AstroTime): number {
  const def = BODY_MAP[id];
  const e = analyticPosition(BODY_MAP.earth, time);
  let p: V3;
  if (id === 'moon') return eclLonLat(analyticPosition(def, time)).lon;
  if (id === 'sun') p = [0, 0, 0];
  else p = analyticPosition(def, time);
  return eclLonLat([p[0] - e[0], p[1] - e[1], p[2] - e[2]]).lon;
}
function updateJyotish() {
  const el = $('jyotish');
  if (el.classList.contains('hidden')) return;
  const tt = curTime.tt;
  const ayan = lahiriAyanamsa(tt);
  const prec = precessionLongitude(tt);
  const later = curTime.AddDays(0.25);
  const rows: string[] = [];
  let sunLon = 0, moonLon = 0;
  for (const [id, name, deva] of GRAHAS) {
    const lon = eclLonLat(geoEcl(RT[id])).lon + prec;
    const lon2 = geoLonJ2000Analytic(id, later) + precessionLongitude(later.tt);
    const lon1 = geoLonJ2000Analytic(id, curTime) + prec;
    const retro = id !== 'sun' && id !== 'moon' && ((lon2 - lon1 + 540) % 360) - 180 < 0;
    if (id === 'sun') sunLon = lon;
    if (id === 'moon') moonLon = lon;
    rows.push(grahaRow(name, deva, lon, tt, retro));
  }
  const rahu = meanRahu(tt);
  rows.push(grahaRow('Rahu', 'राहु', rahu, tt, true));
  rows.push(grahaRow('Ketu', 'केतु', rahu + 180, tt, true));
  const ti = tithi(moonLon, sunLon);
  const wd = new Date(simMs).getDay();
  el.innerHTML = `
    <h2>ज्योतिष · Jyotish (geocentric, sidereal)<button class="x" data-close="jyotish">✕</button></h2>
    <table><tr><th>Graha</th><th>Rashi</th><th>Longitude</th><th>Nakshatra · pada</th></tr>${rows.join('')}</table>
    <div class="meta">
      <div><span>Tithi:</span> ${ti.paksha} ${ti.name} (${ti.n}/30, ${(ti.progress * 100).toFixed(0)}%)</div>
      <div><span>Vara:</span> ${VARAS[wd][0]} ${settings.devanagari ? VARAS[wd][1] : ''}</div>
      <div><span>Ayanamsa (Lahiri):</span> ${fmtDeg(ayan)}</div>
      <div><span>Moon–Sun elongation:</span> ${ti.elongation.toFixed(1)}°</div>
    </div>
    <div class="note" style="color:var(--dim);font-size:11px;margin-top:6px">℞ = vakri (retrograde). Rahu/Ketu are mean lunar nodes (always retrograde). Vara uses the civil weekday.</div>`;
}
function grahaRow(name: string, deva: string, tropical: number, tt: number, retro: boolean) {
  const s = sidereal(tropical, tt);
  const r = RASHIS[s.rashi], n = NAKSHATRAS[s.nakshatra];
  return `<tr><td>${name} <span class="deva">${deva}</span>${retro ? ' <span class="r">℞</span>' : ''}</td><td>${r[0]}${settings.devanagari ? ` <span class="deva">${r[1]}</span>` : ''}</td><td>${fmtDeg(s.degInRashi)}</td><td>${n[0]} · ${s.pada}</td></tr>`;
}

// ------------------------------------------------------------------------------------------------
// URL hash (shareable state)
let hashTimer = 0;
function scheduleHash() {
  clearTimeout(hashTimer);
  hashTimer = window.setTimeout(() => {
    const p = new URLSearchParams();
    if (!liveNow) p.set('t', new Date(simMs).toISOString());
    p.set('f', rig.mode === 'pov' ? rig.povViewer : rig.focusId);
    if (rig.mode !== 'orbit') p.set('m', rig.mode);
    if (rig.mode === 'pov' && rig.lookTarget) p.set('look', rig.lookTarget);
    if (selected) p.set('s', selected);
    history.replaceState(null, '', '#' + p.toString());
  }, 400);
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const t = p.get('t');
  if (t && !isNaN(Date.parse(t))) { simMs = Date.parse(t); liveNow = false; playing = false; }
  const f = p.get('f');
  if (f && BODY_MAP[f]) { rig.focusId = f; rig.povViewer = f; }
  const s = p.get('s');
  if (s && BODY_MAP[s]) selected = s;
  const look = p.get('look');
  if (look && BODY_MAP[look]) rig.lookTarget = look;
  return p.get('m') as CamMode | null;
}

// ------------------------------------------------------------------------------------------------
// Frame loop
const tmpV = new THREE.Vector3();
const projV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
let last = performance.now();
let fpsAcc = 0, fpsN = 0, slowT = 0;
const sunRT = RT.sun;

function frame(now: number) {
  const cpu0 = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) { $('fps').textContent = `${Math.round(fpsN / fpsAcc)} fps`; fpsAcc = 0; fpsN = 0; }

  if (liveNow) simMs = Date.now();
  else if (playing && !scrubbing) {
    simMs += dt * 1000 * rate;
    if (simMs < MIN_MS || simMs > MAX_MS) { simMs = Math.min(Math.max(simMs, MIN_MS), MAX_MS); playing = false; updateTimeUI(); }
  }
  curTime = astroTime(simMs);
  const pA = performance.now();
  computePositions(curTime);
  prof.pos = prof.pos * 0.95 + (performance.now() - pA) * 0.05;
  updateObserver();
  const lockT = povLockTarget();
  if (lockT) rig.lookTarget = lockT;
  vr.input(dt);
  rig.update(dt);

  const xr = vr.presenting;
  const camPos = rig.pos;
  if (xr) {
    vr.pose(dt); // level horizon + head pose; the headset owns the projection
  } else {
    camera.position.set(0, 0, 0);
    camera.quaternion.copy(rig.quat);
    if (camera.fov !== rig.fov) {
      camera.fov = skyCam.fov = rig.fov;
      skyCam.updateProjectionMatrix();
    }
    // near plane adapts to the distance of the nearest surface for depth precision
    const nearSurf = rig.mode === 'pov' ? (observer.surface ? 0.05 : RT[rig.povViewer].dispRadius * 0.5) : 1e-3;
    camera.near = Math.min(Math.max(nearSurf * 0.1, 1e-4), 1e3);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  skyCam.quaternion.copy(rig.quat);
  skyCam.updateMatrixWorld();

  let H = window.innerHeight, W = window.innerWidth;
  let pxPerRad = H / 2 / Math.tan((rig.fov * DEG) / 2);
  if (xr) ({ W, H, pxPerRad } = vr.viewport());
  updateHorizon(xr, dt);
  shared.sunPos.value.copy(sunRT.disp).sub(camPos);
  shared.sunRadius.value = sunRT.def.radius; // true solar radius => physically correct umbra/penumbra
  shared.ambient.value = settings.ambient;

  // bodies
  for (const rt of rts) {
    const def = rt.def;
    // the viewer body is never drawn in View-from mode: from its centre it would enclose the camera,
    // and from the surface the nearby ground would only block the lower half of the sky
    const vis = rt.enabled && !(rig.mode === 'pov' && rig.povViewer === def.id);
    rt.group.visible = vis;
    if (!rt.enabled) { rt.screen.vis = false; continue; }
    rt.group.position.copy(rt.disp).sub(camPos);
    const dist = rt.group.position.length();
    const pr = (rt.dispRadius / Math.max(dist, 1e-6)) * pxPerRad;
    rt.screen.pr = pr;
    rt.mesh.scale.set(rt.dispRadius * rt.shape.x, rt.dispRadius * rt.shape.y, rt.dispRadius * rt.shape.z);
    rt.mesh.visible = pr > 0.3 || def.kind === 'star';
    if (rt.mesh.visible && pr > 0.8) bodyQuaternion(rt, curTime, rt.mesh.quaternion);
    rt.mat.uniforms.map.value = settings.textures ? rt.texMat : rt.plainTex;
    rt.mat.uniforms.hasNight.value = def.nightTexture && settings.nightLights && settings.textures ? 1 : 0;
    rt.mat.uniforms.atmStrength.value = settings.atmospheres ? (ATM[def.id]?.[1] || 0) : 0;
    if (rt.clouds) {
      rt.clouds.visible = settings.clouds && settings.textures;
      rt.clouds.rotation.y = (simMs / 3.6e6) * 0.004;
    }
    // shadows
    const occ = rt.mat.uniforms.occ.value as THREE.Vector4[];
    let n = 0;
    if (settings.shadows && rt.mesh.visible && pr > 2) {
      for (const o of rt.occluders) {
        if (!o.enabled || n >= 4) continue;
        occ[n++].set(o.disp.x - camPos.x, o.disp.y - camPos.y, o.disp.z - camPos.z, o.dispRadius);
      }
    }
    rt.mat.uniforms.occCount.value = n;
    if (rt.ring) {
      const rm = rt.ring.material as THREE.ShaderMaterial;
      rm.uniforms.planetPos.value.copy(rt.group.position);
      rm.uniforms.planetRadius.value = rt.dispRadius;
      rm.uniforms.radii.value.set(74500 * rt.sysScale, 140220 * rt.sysScale);
      rt.mat.uniforms.hasRing.value = settings.shadows ? 1 : 0;
      rt.mat.uniforms.ringCenter.value.copy(rt.group.position);
      rt.mat.uniforms.ringNormal.value.set(0, 1, 0).applyQuaternion(rt.mesh.quaternion);
      rt.mat.uniforms.ringRadii.value.set(74500 * rt.sysScale, 140220 * rt.sysScale);
    }
    if (rt.glow) {
      const minWorld = (dist / pxPerRad) * 40; // at least ~40 px
      const s = Math.max(rt.dispRadius * 7, minWorld);
      rt.glow.scale.set(s, s, 1);
    }
    // screen position
    projV.copy(rt.group.position).applyMatrix4(camera.matrixWorldInverse);
    if (projV.z < 0) {
      projV.applyMatrix4(camera.projectionMatrix);
      rt.screen.x = (projV.x * 0.5 + 0.5) * W;
      rt.screen.y = (-projV.y * 0.5 + 0.5) * H;
      rt.screen.vis = rt.screen.x > -50 && rt.screen.x < W + 50 && rt.screen.y > -50 && rt.screen.y < H + 50;
    } else rt.screen.vis = false;
    if (!vis) rt.screen.vis = false;
  }

  // markers + labels
  for (const rt of rts) {
    const i = rt.idx;
    const def = rt.def;
    let a = 0;
    if (rt.enabled && rt.group.visible && rt.screen.pr < 3.5) {
      a = def.kind === 'moon' ? 0.85 : 1;
      if (def.kind === 'moon') {
        const p = RT[def.parent!];
        const sep = Math.hypot(rt.screen.x - p.screen.x, rt.screen.y - p.screen.y);
        if (sep < 4) a = 0;
      }
    }
    tmpV.copy(rt.disp).sub(camPos).toArray(mPos, i * 3);
    const c = new THREE.Color(def.color);
    mCol.set([c.r, c.g, c.b, a], i * 4);
    mSize[i] = def.kind === 'star' ? 0 : def.kind === 'moon' ? 6 : def.kind === 'dwarf' ? 7 : 9;

    // label
    let show = settings.labels && rt.screen.vis;
    if (show && def.kind === 'moon') {
      const p = RT[def.parent!];
      const sep = Math.hypot(rt.screen.x - p.screen.x, rt.screen.y - p.screen.y);
      show = sep > Math.max(28, p.screen.pr + 14) || selected === def.id;
    }
    if (show && def.kind === 'dwarf' && def.id !== selected) {
      show = Math.hypot(rt.screen.x - sunRT.screen.x, rt.screen.y - sunRT.screen.y) > 30;
    }
    if (xr) vr.label(def.id, show, rt.group.position, rt.dispRadius / Math.max(rt.group.position.length(), 1e-6), selected === def.id);
    if (show) {
      const off = Math.max(rt.screen.pr, 5) + 5;
      rt.label.style.transform = `translate(${(rt.screen.x + off).toFixed(1)}px, ${(rt.screen.y - 8 - (settings.hindu && def.hindu ? 6 : 0)).toFixed(1)}px)`;
      if (rt.label.style.display === 'none') rt.label.style.display = '';
    } else if (rt.label.style.display !== 'none') rt.label.style.display = 'none';
  }

  // Rahu / Ketu
  const showNodes = settings.rahuKetu && RT.moon.enabled;
  {
    const lonJ2000 = (meanRahu(curTime.tt) - precessionLongitude(curTime.tt)) * DEG;
    const r = 384400 * RT.moon.sysScale;
    const dir = toThree([Math.cos(lonJ2000), Math.sin(lonJ2000), 0]);
    rahuPos.copy(RT.earth.disp).addScaledVector(dir, r);
    ketuPos.copy(RT.earth.disp).addScaledVector(dir, -r);
    const base = rts.length;
    [rahuPos, ketuPos].forEach((p, k) => {
      tmpV.copy(p).sub(camPos).toArray(mPos, (base + k) * 3);
      mCol.set([1, 0.56, 0.64, showNodes ? 0.9 : 0], (base + k) * 4);
      mSize[base + k] = 7;
      const el = nodeLabels[EXTRA[k]];
      projV.copy(p).sub(camPos).applyMatrix4(camera.matrixWorldInverse);
      const earthSep = Math.hypot(RT.earth.screen.x - 0, 0);
      void earthSep;
      if (showNodes && settings.labels && projV.z < 0) {
        projV.applyMatrix4(camera.projectionMatrix);
        const x = (projV.x * 0.5 + 0.5) * W, y = (-projV.y * 0.5 + 0.5) * H;
        const sep = Math.hypot(x - RT.earth.screen.x, y - RT.earth.screen.y);
        if (sep > 30) {
          el.style.display = '';
          el.style.transform = `translate(${x + 8}px, ${y - 14}px)`;
        } else el.style.display = 'none';
      } else el.style.display = 'none';
    });
    nodeLine.visible = showNodes;
    if (showNodes) {
      nodeLine.position.copy(RT.earth.disp).sub(camPos);
      nodeLine.scale.setScalar(r);
      nodeLine.rotation.set(0, lonJ2000, 0);
      (nodeLine.material as THREE.LineDashedMaterial).dashSize = 0.04;
    }
  }
  markerGeo.attributes.position.needsUpdate = true;
  markerGeo.attributes.color4.needsUpdate = true;
  markerGeo.attributes.size.needsUpdate = true;

  const pB = performance.now();
  updateOrbits(curTime, camPos, pxPerRad);
  prof.orb = prof.orb * 0.95 + (performance.now() - pB) * 0.05;

  grid.visible = settings.grid;
  grid.position.copy(sunRT.disp).sub(camPos);

  // Earth axes (only worth drawing when the Earth is at least a few pixels across)
  const E = RT.earth;
  const showAxes = settings.earthAxes && E.enabled && E.screen.pr > 6 && !(rig.mode === 'pov' && rig.povViewer === 'earth');
  earthAxes.visible = showAxes;
  if (showAxes) {
    earthAxes.position.copy(E.disp).sub(camPos);
    earthAxes.scale.setScalar(E.dispRadius);
    bodyQuaternion(E, curTime, earthSpinAxes.quaternion);
    placeAxisLabel(axisLabels.spin, tmpV.set(0, 2.05, 0).applyQuaternion(earthSpinAxes.quaternion).multiplyScalar(E.dispRadius).add(E.disp), camPos, W, H);
    placeAxisLabel(axisLabels.main, tmpV.set(0, 1.6, 0).multiplyScalar(E.dispRadius).add(E.disp), camPos, W, H);
  }
  if (!showAxes || !settings.labels) { axisLabels.spin.style.display = 'none'; axisLabels.main.style.display = 'none'; }

  // sky
  if (starPoints) starPoints.visible = settings.stars;
  if (constLines) constLines.visible = settings.constellations;
  milkyWay.visible = settings.milkyway;
  zodiacGroup.visible = settings.zodiac;
  nakshatraGroup.visible = settings.nakshatras;
  rashiFigGroup.visible = settings.rashiFigures;
  hinduStarGroup.visible = settings.hinduStars;
  starMat.uniforms.fovScale.value = xr ? 1 : Math.max(1, 50 / rig.fov);
  const skyOn: Record<SkyKind, boolean> = { rashi: settings.zodiac, nak: settings.nakshatras, rfig: settings.rashiFigures, star: settings.hinduStars };
  for (const sl of skyLabels) {
    let showL = false;
    if (xr) {
      // DOM labels are invisible inside a headset: draw them as sprites on the sky sphere
      placeSkySprite(sl, skyOn[sl.kind]);
      sl.el.style.display = 'none';
      continue;
    }
    if (sl.sprite) sl.sprite.visible = false;
    if (skyOn[sl.kind]) {
      projV.copy(sl.dir).applyMatrix4(skyCam.matrixWorldInverse);
      if (projV.z < 0) {
        projV.applyMatrix4(skyCam.projectionMatrix);
        const x = (projV.x * 0.5 + 0.5) * W, y = (-projV.y * 0.5 + 0.5) * H;
        if (x > 0 && x < W && y > 0 && y < H) {
          showL = true;
          sl.el.style.transform = `translate(${x}px, ${y}px)`;
        }
      }
    }
    sl.el.style.display = showL ? '' : 'none';
  }

  vr.endFrame(dt);
  renderer.clear();
  renderer.render(skyScene, xr ? camera : skyCam);
  renderer.clearDepth();
  renderer.render(scene, camera);

  // throttled UI
  slowT += dt;
  updateDateText();
  drawTape();
  if (slowT > 0.25) {
    slowT = 0;
    updateInfo(xr);
    updateJyotish();
    if (settings.zodiac || settings.nakshatras) updateZodiac(curTime.tt);
    updateSourceChip();
    if (rig.mode === 'pov' && document.activeElement !== $('povFov')) ($('povFov') as HTMLInputElement).value = String(Math.log10(rig.fov));
    $('povFovVal').textContent = rig.fov >= 1 ? rig.fov.toFixed(1) + '°' : (rig.fov * 60).toFixed(1) + '′';
    if (playing && !liveNow) scheduleHash();
  }
  cpuMs = cpuMs * 0.95 + (performance.now() - cpu0) * 0.05;
  void tmpQ;
}
let cpuMs = 0;
const prof = { pos: 0, orb: 0 };

function updateSourceChip() {
  const c = $('srcChip');
  if (settings.ephem === 'horizons') {
    const s = horizons.stats;
    const all = s.live === s.total && s.total > 0;
    c.textContent = `JPL Horizons ${s.live}/${s.total}${s.loading ? ` · loading ${s.loading}` : ''}`;
    c.className = 'chip ' + (all ? 'ok' : 'warn');
    c.title = all ? 'All positions from NASA JPL Horizons' : `Bodies without JPL data use the analytic model. ${horizons.lastError}`;
  } else {
    const y = new Date(simMs).getUTCFullYear();
    const outside = y < 1900 || y > 2100;
    c.textContent = 'Analytic ephemeris' + (outside ? ' · moons approx.' : '');
    c.className = 'chip' + (outside ? ' warn' : '');
    c.title = outside ? 'Outside 1900–2100 the fitted moon model is extrapolated (planets remain accurate)' : 'Offline analytic ephemeris';
  }
}

// ------------------------------------------------------------------------------------------------
// Initial view / reset view
/** Look at the focused body from above-ish, on its sunlit side. */
function placeInitialCamera() {
  const f = RT[rig.focusId];
  const toSun = sunRT.disp.clone().sub(f.disp).normalize();
  const dir = toSun.clone().multiplyScalar(0.6).add(new THREE.Vector3(0, 0.35, 0)).add(new THREE.Vector3().crossVectors(toSun, new THREE.Vector3(0, 1, 0)).multiplyScalar(0.7)).normalize();
  const d = f.def.id === 'sun' ? f.dispRadius * 40 : f.dispRadius * (f.def.id === 'earth' ? 8 : 6);
  rig.offset.copy(dir).multiplyScalar(d);
  rig.pos.copy(f.disp).add(rig.offset);
  rig.lookAtDir(rig.offset.clone().negate(), new THREE.Vector3(0, 1, 0));
}
function prepOrbitView(focus: string) {
  rig.transition = null;
  if (rig.mode !== 'orbit') setMode('orbit');
  rig.focusId = focus;
  rig.povViewer = focus;
  rig.pan.set(0, 0, 0);
  rig.fov = 50;
  rig.flySpeedMul = 1;
}
/**
 * Reset view: from just behind the Earth, in the ecliptic plane, looking towards the Sun.
 * Earth and Sun both sit on the horizontal mid-line, either side of the centre; ecliptic north is up.
 */
function resetView() {
  prepOrbitView('earth');
  const E = RT.earth;
  const s = sunRT.disp.clone().sub(E.disp).setY(0).normalize(); // Earth → Sun, in the ecliptic plane
  const theta = 22 * DEG; // angular separation of Sun and Earth on screen
  const d = E.dispRadius * 9;
  const Y = new THREE.Vector3(0, 1, 0);
  const view = s.clone().applyAxisAngle(Y, theta); // camera looks at Earth along this, so the Sun appears theta to the side
  rig.offset.copy(view).multiplyScalar(-d);
  rig.pos.copy(E.disp).add(rig.offset);
  // shift the pivot half-way towards the Sun so both are placed symmetrically about the screen centre
  const side = s.clone().sub(view.clone().multiplyScalar(s.dot(view))).normalize();
  rig.pan.copy(side).multiplyScalar(d * Math.tan(theta / 2));
  rig.pos.add(rig.pan);
  rig.lookAtDir(view, Y);
  select('earth');
  toast('Reset view — Earth → Sun, ecliptic horizontal');
}
/** Top view: look straight down on the ecliptic from above the Sun, framing every visible planet. */
function topView() {
  prepOrbitView('sun');
  let ext = RT.earth.enabled ? RT.earth.disp.distanceTo(sunRT.disp) : sunRT.dispRadius * 20;
  for (const rt of rts) if (rt.enabled && rt.def.parent === 'sun') ext = Math.max(ext, rt.disp.distanceTo(sunRT.disp));
  const aspect = Math.min(1, window.innerWidth / window.innerHeight);
  const d = (ext * 1.15) / Math.tan((rig.fov / 2) * DEG) / aspect;
  rig.offset.set(0, d, 0);
  rig.pos.copy(sunRT.disp).add(rig.offset);
  rig.lookAtDir(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1)); // ♈ (vernal equinox) to the right
  select('sun');
  toast('Top view — looking down on the ecliptic');
}
$('btnReset').addEventListener('click', resetView);
$('btnTop').addEventListener('click', topView);

// ------------------------------------------------------------------------------------------------
// VR (WebXR)
const pickV = new THREE.Vector3();
function pickDir(dir: THREE.Vector3): string | null {
  let best: string | null = null, bestScore = Infinity;
  for (const rt of rts) {
    if (!rt.enabled || !rt.group.visible) continue;
    const v = pickV.copy(rt.disp).sub(rig.pos);
    const d = v.length();
    if (!(d > 0)) continue;
    const ang = v.angleTo(dir);
    const r = Math.max(Math.asin(Math.min(1, rt.dispRadius / d)), 2.2 * DEG);
    if (ang < r) {
      const score = ang / r + (rt.def.kind === 'moon' ? 0.3 : 0);
      if (score < bestScore) { bestScore = score; best = rt.def.id; }
    }
  }
  return best;
}
// On a surface the VR view can keep either the local horizon or the ecliptic (Sun & planets) level
let vrLevel: 'ecliptic' | 'horizon' = localStorage.getItem('ss3d.vr.level') === 'horizon' ? 'horizon' : 'ecliptic';
const horizonLevel = () => vrLevel === 'horizon' && rig.mode === 'pov' && observer.surface && !!rig.povUp;
function setSurface(on: boolean) {
  observer.surface = on;
  saveObserver();
  syncObserverUI();
  if (on && rig.mode !== 'pov') viewFrom(selected);
  else if (rig.mode === 'pov') rig.onModeChange('pov');
}
const vr: VRSystem = new VRSystem({
  renderer, scene, skyScene, camera, rig,
  frameUp: (out) => (horizonLevel() ? out.copy(rig.povUp!) : out.set(0, 1, 0)),
  frameNorth: (out) => (horizonLevel() ? surfaceNorth(out) : out.set(0, 0, -1)),
  level: () => vrLevel,
  lock: () => povLock,
  lockTarget: povLockTarget,
  cycleLock: () => setPovLock(povLock === '' ? 'sun' : povLock === 'sun' ? 'moon' : ''),
  toggleLevel: () => {
    vrLevel = vrLevel === 'ecliptic' ? 'horizon' : 'ecliptic';
    localStorage.setItem('ss3d.vr.level', vrLevel);
    toast(vrLevel === 'ecliptic' ? 'Ecliptic level: Sun & planets on a horizontal band' : 'Horizon level: real local horizon');
  },
  pickDir,
  bodyPos: (id) => RT[id].disp.clone().sub(rig.pos),
  label: (id) => {
    const d = BODY_MAP[id];
    const sub = settings.hindu && d.hindu ? (settings.devanagari && d.hinduDeva ? d.hinduDeva : d.hindu.split(' ')[0]) : '';
    return { name: d.name, sub, moon: d.kind === 'moon' };
  },
  selected: () => selected,
  select,
  focus: (id) => { if (rig.mode === 'pov' && id === rig.povViewer) setMode('orbit'); focusBody(id); },
  setMode,
  surface: () => observer.surface,
  setSurface,
  viewFrom,
  time: () => ({
    date: $('tDate').textContent || '', sub: $('tDateUtc').textContent || '', rate: $('tRate').textContent || '',
    playing, live: liveNow, unit: ($('tStepUnit') as HTMLSelectElement).selectedOptions[0]?.text || '',
  }),
  timeAct: (a) => {
    if (a === 'play') togglePlay();
    else if (a === 'slower') changeRate(-1);
    else if (a === 'faster') changeRate(1);
    else if (a === 'back') step(-1);
    else if (a === 'fwd') step(1);
    else if (a === 'now') goNow();
    else if (a === 'reverse') reverse();
    else if (a === 'unit') {
      const sel = $('tStepUnit') as HTMLSelectElement;
      sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
      sel.dispatchEvent(new Event('change'));
    }
  },
  info: () => lastInfo,
  setting: (k) => settings[k],
  toggle: toggleSetting,
  bodyList: () => {
    const cur = BODY_MAP[selected];
    const sys = cur.kind === 'moon' ? cur.parent! : cur.id;
    const it = (b: BodyDef, group: string): VRListItem => ({ id: b.id, name: b.name, color: b.color, group });
    const moons = BODIES.filter((b) => b.parent === sys && b.kind === 'moon' && (!b.minor || settings.minorMoons));
    return [
      ...BODIES.filter((b) => b.kind === 'star').map((b) => it(b, 'Star')),
      ...BODIES.filter((b) => b.kind === 'planet').map((b) => it(b, 'Planets')),
      ...BODIES.filter((b) => b.kind === 'dwarf').map((b) => it(b, 'Dwarf planets')),
      ...moons.map((b) => it(b, `Moons of ${BODY_MAP[sys].name}`)),
    ];
  },
  resetView: () => { resetView(); vr.reframe('earth'); },
  onSessionChange: (on) => {
    document.body.classList.toggle('xr', on);
    labelsEl.style.display = on ? 'none' : '';
    $('btnVR').textContent = on ? 'Exit VR' : 'VR';
    if (on) {
      // star & marker sizes are in device pixels – headsets have far more of them per degree
      markerMat.uniforms.pixelRatio.value = 1.6;
      starMat.uniforms.pixelRatio.value = 1.6;
    } else setPixelRatio();
  },
});
vrToast = (m) => vr.toast(m);
vr.onSupport = (ok) => $('btnVR').classList.toggle('hidden', !ok);
$('btnVR').addEventListener('click', () => {
  if (vr.presenting) vr.exit();
  else vr.enter().catch((e) => toast('Could not start VR: ' + (e?.message || e)));
});

// ------------------------------------------------------------------------------------------------
// Start
window.addEventListener('resize', setPixelRatio);
const startMode = readHash();
setPixelRatio();
buildSettings();
updateLabelsText();
updateSkyLabelText();
buildTree();
updateTimeUI();
Promise.all([fitsReady, skyReady.catch(() => {})]).then(() => {
  curTime = astroTime(simMs);
  computePositions(curTime);
  placeInitialCamera();
  rig.onModeChange('orbit');
  if (startMode === 'pov' || startMode === 'fly') setMode(startMode);
  select(selected);
  updateZodiac(curTime.tt);
  renderer.setAnimationLoop(frame);
  setTimeout(() => $('loading').classList.add('done'), 300);
});
// expose for debugging
(window as any).ss3d = { prof: () => prof, cpu: () => cpuMs, rig, RT, settings, setTime: (iso: string) => setTime(Date.parse(iso)), horizons, vr, observer, setMode, viewFrom, horizon: () => ({ simSpeed, horizonAlpha, visible: horizonGroup.visible }) };
void tmpQ;
