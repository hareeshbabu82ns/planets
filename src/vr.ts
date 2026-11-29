// WebXR (VR) mode: 360° immersive view of the Solar System with comfort-first locomotion,
// lazily-following HUD panels and input for tracked controllers (Meta Quest Touch etc.) and hands.
//
// Units: the camera rig sits inside a "dolly" group at the floating origin. XR poses (metres)
// are applied 1:1 in display units (km), which keeps everything astronomical effectively at
// infinity (no eye strain from stereo conflicts) while panels, rays and hands stay at arm's length.
import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import { XRHandModelFactory } from 'three/examples/jsm/webxr/XRHandModelFactory.js';
import type { CameraRig, CamMode } from './camera.ts';

export interface VRInfo { title: string; sub: string; kind: string; color: string; rows: [string, string][] }
export interface VRListItem { id: string; name: string; color: string; group: string }
export interface VRLabel { name: string; sub: string; moon: boolean }

export interface VRHost {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  skyScene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  rig: CameraRig;
  /** local vertical of the current viewing frame (ecliptic north, or the zenith of a surface observer) */
  frameUp(out: THREE.Vector3): THREE.Vector3;
  /** reference "north" direction of the frame (projected onto the horizon internally) */
  frameNorth(out: THREE.Vector3): THREE.Vector3;
  /** body under a world-space ray direction from the eye */
  pickDir(dir: THREE.Vector3): string | null;
  /** camera-relative position of a body */
  bodyPos(id: string): THREE.Vector3;
  label(id: string): VRLabel;
  selected(): string;
  select(id: string): void;
  focus(id: string): void;
  setMode(m: CamMode): void;
  surface(): boolean;
  /** what stays level on a surface: the ecliptic (Sun & planets) or the local horizon */
  level(): 'ecliptic' | 'horizon';
  /** View-from lock: '' | 'sun' | 'moon', and the body actually being tracked right now */
  lock(): string;
  lockTarget(): string | null;
  cycleLock(): void;
  toggleLevel(): void;
  setSurface(on: boolean): void;
  viewFrom(id: string): void;
  time(): { date: string; sub: string; rate: string; playing: boolean; live: boolean; unit: string };
  timeAct(a: 'play' | 'slower' | 'faster' | 'back' | 'fwd' | 'now' | 'unit' | 'reverse'): void;
  info(): VRInfo | null;
  setting(k: 'labels' | 'orbits'): boolean;
  toggle(k: 'labels' | 'orbits'): void;
  bodyList(): VRListItem[];
  resetView(): void;
  onSessionChange(on: boolean): void;
}

const DEG = Math.PI / 180;
const SNAP = 30 * DEG;
const SKY_SCALE = 1e6; // pushes the sky sphere to ~5 million km so it has no stereo parallax
const XR_NEAR = 0.02; // 2 cm in headset space
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpV3 = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const Yax = new THREE.Vector3(0, 1, 0);
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
/** yaw (CCW about +Y, 0 = -Z) of a direction given in dolly-local space */
const yawOfLocal = (v: THREE.Vector3) => Math.atan2(-v.x, -v.z);
const pitchOfLocal = (v: THREE.Vector3) => Math.asin(Math.max(-1, Math.min(1, v.y / (v.length() || 1))));
const smooth = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------------------------------------
// Canvas panels
interface Btn { key: string; x: number; y: number; w: number; h: number; act: () => void }
type Accent = 'on' | 'warn' | undefined;

class Panel {
  canvas = document.createElement('canvas');
  g: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  btns: Btn[] = [];
  hover: string | null = null;
  pressed: string | null = null;
  shown = false;
  placed = false;
  following = false;
  anchorYaw = 0;
  anchorPos = new THREE.Vector3();
  opacity = 0;
  lastDraw = 0;
  constructor(
    public pw: number, public ph: number, public wm: number,
    public layout: { yaw: number; elev: number; dist: number; follow: number; dimmed?: number; snappy?: boolean },
    public paint: (p: Panel) => void,
  ) {
    this.canvas.width = pw;
    this.canvas.height = ph;
    this.g = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, opacity: 0 });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(wm, (wm * ph) / pw), this.mat);
    this.mesh.renderOrder = 60;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }
  redraw() {
    const g = this.g;
    g.clearRect(0, 0, this.pw, this.ph);
    this.btns = [];
    this.paint(this);
    this.tex.needsUpdate = true;
    this.lastDraw = performance.now();
  }
  bg(r = 28) {
    const g = this.g;
    rr(g, 2, 2, this.pw - 4, this.ph - 4, r);
    g.fillStyle = 'rgba(10,14,24,0.86)';
    g.fill();
    g.strokeStyle = 'rgba(140,170,220,0.35)';
    g.lineWidth = 3;
    g.stroke();
  }
  text(s: string, x: number, y: number, size: number, color = '#dfe7f5', align: CanvasTextAlign = 'left', weight = 400, maxW?: number) {
    const g = this.g;
    g.font = `${weight} ${size}px system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', 'Noto Sans Devanagari', sans-serif`;
    g.fillStyle = color;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillText(s, x, y, maxW);
  }
  button(key: string, x: number, y: number, w: number, h: number, label: string, act: () => void, accent?: Accent, size = 34) {
    const g = this.g;
    const hov = this.hover === key, prs = this.pressed === key;
    rr(g, x, y, w, h, 16);
    g.fillStyle = prs ? 'rgba(255,200,87,0.45)' : accent === 'on' ? 'rgba(255,200,87,0.22)' : accent === 'warn' ? (hov ? 'rgba(170,60,60,0.95)' : 'rgba(110,36,40,0.92)') : hov ? 'rgba(60,80,120,0.95)' : 'rgba(30,38,60,0.92)';
    g.fill();
    g.lineWidth = hov ? 4 : 2;
    g.strokeStyle = accent === 'on' ? '#ffc857' : hov ? 'rgba(180,205,255,0.9)' : 'rgba(140,170,220,0.3)';
    g.stroke();
    this.text(label, x + w / 2, y + h / 2 + 1, size, accent === 'on' ? '#fff' : '#dfe7f5', 'center', 500, w - 12);
    this.btns.push({ key, x, y, w, h, act });
  }
  hit(uv: THREE.Vector2): Btn | null {
    const x = uv.x * this.pw, y = (1 - uv.y) * this.ph;
    for (const b of this.btns) if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
    return null;
  }
}
function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// ------------------------------------------------------------------------------------------------
// Controllers / hands
interface Ctl {
  i: number;
  ray: THREE.Group;
  grip: THREE.Group;
  hand: THREE.Group;
  source: XRInputSource | null;
  line: THREE.Line;
  cursor: THREE.Mesh;
  select: boolean;
  squeeze: boolean;
  ui: { panel: Panel; key: string } | null;
  startDir: THREE.Vector3; // dolly-local ray direction at press
  lastDir: THREE.Vector3;
  pos: THREE.Vector3; // dolly-local ray origin
  dragged: boolean;
  btn: boolean[];
}

// ------------------------------------------------------------------------------------------------
export class VRSystem {
  dolly = new THREE.Group();
  supported = false;
  yaw = 0; // dolly yaw (rad, CCW about the frame's up) relative to the frame's north
  private ctls: Ctl[] = [];
  private raycaster = new THREE.Raycaster();
  private panels: Panel[] = [];
  private dock!: Panel; private tab!: Panel; private info!: Panel; private list!: Panel; private help!: Panel; private toastP!: Panel;
  private collapsed = false;
  private toastMsg = ''; private toastT = 0;
  private overlay: THREE.Mesh;
  private ovU = { fade: { value: 0 }, vig: { value: 0 } };
  private fade: { phase: 'out' | 'in'; t: number; action?: () => void } | null = null;
  private motion = 0; // artificial motion accumulated this frame (for the comfort vignette)
  private vigLevel = 0;
  comfort = localStorage.getItem('ss3d.vr.comfort') !== '0';
  private snapArmed = true; private flickArmed = true;
  private lastTap = { id: '', t: 0 };
  private labels = new Map<string, { s: THREE.Sprite; frame: number; key: string }>();
  private labelFrame = 0;
  private frameKey = '';
  private trackKey = '';
  private trackYaw = 0;
  private savedFov = 50;
  private headPos = new THREE.Vector3();
  private headQ = new THREE.Quaternion();
  private headYaw = 0;
  private lastFrameUp = new THREE.Vector3(0, 1, 0);
  private zoomDist = 0;
  private light: THREE.HemisphereLight;

  constructor(private h: VRHost) {
    const { renderer, scene, camera } = h;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    renderer.xr.setFoveation(1);
    scene.add(this.dolly);
    this.dolly.add(camera);
    this.light = new THREE.HemisphereLight(0xdde6ff, 0x202430, 1.6);
    this.light.visible = false;
    scene.add(this.light);

    // comfort overlay: tunnel vignette while moving artificially + fade-to-black for jumps
    this.overlay = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.5),
      new THREE.ShaderMaterial({
        uniforms: this.ovU,
        transparent: true, depthTest: false, depthWrite: false,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `uniform float fade; uniform float vig; varying vec2 vUv;
          void main(){ float r = length(vUv - 0.5) * 2.0;
            float v = vig * smoothstep(0.38 - 0.18 * vig, 0.95 - 0.25 * vig, r);
            gl_FragColor = vec4(0.0, 0.0, 0.0, clamp(max(fade, v), 0.0, 1.0)); }`,
      }),
    );
    this.overlay.position.set(0, 0, -0.1);
    this.overlay.renderOrder = 999;
    this.overlay.frustumCulled = false;
    this.overlay.visible = false;
    camera.add(this.overlay);

    this.buildPanels();
    this.buildControllers();

    renderer.xr.addEventListener('sessionstart', () => this.onStart());
    renderer.xr.addEventListener('sessionend', () => this.onEnd());
    if (navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { this.supported = ok; this.onSupport(ok); }).catch(() => {});
  }
  onSupport: (ok: boolean) => void = () => {};

  get presenting() { return this.h.renderer.xr.isPresenting; }

  async enter() {
    if (!navigator.xr) throw new Error('WebXR not available (needs a VR browser over https)');
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] });
    await this.h.renderer.xr.setSession(session);
  }
  exit() { this.h.renderer.xr.getSession()?.end(); }

  // ----------------------------------------------------------------------------------------------
  private onStart() {
    const { rig, skyScene } = this.h;
    this.savedFov = rig.fov;
    skyScene.scale.setScalar(SKY_SCALE);
    this.light.visible = true;
    this.overlay.visible = true;
    for (const c of this.ctls) { c.ray.visible = c.grip.visible = c.hand.visible = true; }
    // face the way the desktop camera was looking (yaw only – the horizon stays level)
    const fwd = tmpV.set(0, 0, -1).applyQuaternion(rig.quat);
    this.computeFrame();
    this.yaw = this.yawOfWorld(fwd);
    this.fade = { phase: 'in', t: 0 };
    this.ovU.fade.value = 1;
    for (const p of this.panels) { p.placed = false; }
    this.show(this.dock, true);
    if (!localStorage.getItem('ss3d.vr.helped')) { this.show(this.help, true); localStorage.setItem('ss3d.vr.helped', '1'); }
    this.h.onSessionChange(true);
  }
  private onEnd() {
    const { rig, skyScene, camera } = this.h;
    // continue on the desktop from the direction the user was looking
    const q = this.dolly.quaternion.clone().multiply(camera.quaternion);
    rig.quat.copy(q);
    rig.fov = this.savedFov;
    skyScene.scale.setScalar(1);
    this.dolly.quaternion.identity();
    this.dolly.position.set(0, 0, 0);
    this.dolly.updateMatrixWorld(true);
    camera.position.set(0, 0, 0);
    camera.scale.set(1, 1, 1);
    this.light.visible = false;
    this.overlay.visible = false;
    for (const p of this.panels) { p.shown = false; p.mesh.visible = false; }
    for (const l of this.labels.values()) l.s.visible = false;
    for (const c of this.ctls) { c.ray.visible = c.grip.visible = c.hand.visible = false; }
    this.h.onSessionChange(false);
  }

  // ----------------------------------------------------------------------------------------------
  // Frame of reference (level horizon)
  private U = new THREE.Vector3(0, 1, 0);
  private N = new THREE.Vector3(0, 0, -1);
  private lock: { U: THREE.Vector3; N: THREE.Vector3; calm: number } | null = null;
  private computeFrame(real = false) {
    if (this.lock && !real) { this.U.copy(this.lock.U); this.N.copy(this.lock.N); return; }
    this.h.frameUp(this.U).normalize();
    this.h.frameNorth(this.N);
    this.N.addScaledVector(this.U, -this.N.dot(this.U));
    if (this.N.lengthSq() < 1e-8) this.N.set(0, 0, -1).addScaledVector(this.U, this.U.z).normalize();
    if (this.N.lengthSq() < 1e-8) this.N.set(1, 0, 0);
    this.N.normalize();
  }
  /** yaw (about U, from N) of a world direction */
  private yawOfWorld(d: THREE.Vector3) {
    const f = tmpV2.copy(d).addScaledVector(this.U, -d.dot(this.U));
    if (f.lengthSq() < 1e-12) return this.yaw;
    f.normalize();
    const c = tmpV3.crossVectors(this.N, f).dot(this.U);
    return Math.atan2(c, this.N.dot(f));
  }
  /** turn the user (dolly) so that a world direction is straight ahead of where they are looking */
  face(dir: THREE.Vector3) {
    if (!this.presenting) return;
    this.computeFrame();
    this.yaw = this.yawOfWorld(dir) - this.headYaw;
  }
  private applyDolly() {
    const right = tmpV.crossVectors(this.N, this.U).normalize();
    tmpM.makeBasis(right, this.U, tmpV2.copy(this.N).negate());
    this.dolly.quaternion.setFromRotationMatrix(tmpM).multiply(tmpQ.setFromAxisAngle(Yax, this.yaw));
    this.dolly.position.set(0, 0, 0);
    this.dolly.updateMatrixWorld(true);
  }

  /** brief fade to black around a discontinuous change (teleport-style instead of a long flight) */
  blink(action?: () => void) {
    if (this.fade && this.fade.phase === 'out') { const prev = this.fade.action; this.fade.action = () => { prev?.(); action?.(); }; return; }
    this.fade = { phase: 'out', t: 0, action };
  }

  /** called by the host when mode/viewer changes so the user ends up facing something sensible */
  reframe(target: string | null) {
    if (!this.presenting) return;
    this.blink(() => {
      this.computeFrame();
      if (target) this.face(this.h.bodyPos(target));
      else {
        // keep the current gaze direction
        const g = tmpV.set(0, 0, -1).applyQuaternion(this.headQ).applyQuaternion(this.dolly.quaternion);
        this.face(g);
      }
    });
  }

  // ----------------------------------------------------------------------------------------------
  /** input & locomotion; call before rig.update */
  input(dt: number) {
    if (!this.presenting) return;
    const { rig } = this.h;
    this.motion = 0;
    // fly-to transitions become a quick blink: no long accelerated flights in VR
    if (rig.transition) {
      if (!this.fade) {
        const target = rig.transition.toId;
        this.blink(() => {
          const T = rig.transition;
          if (T) { T.t = T.dur; rig.update(0); }
          this.computeFrame();
          this.face(this.h.bodyPos(target));
        });
      }
      rig.transition.t = Math.max(0, rig.transition.t - dt); // hold still while fading out
    }
    const busy = !!this.fade && this.fade.phase === 'out';

    // gamepads
    let lx = 0, ly = 0, rx = 0, ry = 0;
    for (const c of this.ctls) {
      const gp = c.source?.gamepad;
      if (!gp) continue;
      const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] || 0, gp.axes[1] || 0];
      const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
      const left = c.source!.handedness === 'left';
      if (left) { lx = dz(ax[0]); ly = dz(ax[1]); } else { rx = dz(ax[0]); ry = dz(ax[1]); }
      const pressed = gp.buttons.map((b) => b.pressed);
      const edge = (k: number) => pressed[k] && !c.btn[k];
      if (!busy) {
        if (edge(4)) { const s = this.h.selected(); this.h.focus(s); } // A / X: go to selected
        if (edge(5)) this.toggleCollapse(); // B / Y: menu
        if (edge(3)) { if (left) this.recenter(); else this.h.timeAct('play'); } // stick press
      }
      c.btn = pressed;
    }
    if (busy) { lx = ly = rx = 0; ry = 0; }

    // right stick: snap turn (x) and time-rate flicks (y)
    if (Math.abs(rx) > 0.7 && this.snapArmed) { this.yaw -= Math.sign(rx) * SNAP; this.snapArmed = false; }
    if (Math.abs(rx) < 0.3) this.snapArmed = true;
    if (Math.abs(ry) > 0.7 && this.flickArmed) { this.h.timeAct(ry < 0 ? 'faster' : 'slower'); this.flickArmed = false; this.toast(this.h.time().rate); }
    if (Math.abs(ry) < 0.3) this.flickArmed = true;

    // left stick
    if (rig.mode === 'orbit') {
      if (lx) { const b = lx * Math.abs(lx) * 0.8 * dt; this.orbitYaw(b); this.motion += Math.abs(b) / dt; }
      if (ly) { rig.zoom(ly * Math.abs(ly) * dt * 4); this.motion += Math.abs(ly) * 0.8; }
    } else if (rig.mode === 'fly' && (lx || ly)) {
      const p = rig.world.pos(rig.focusId).clone().add(rig.offset);
      const speed = Math.max(rig.world.nearestSurface(p), 0.05) * 0.9 * rig.flySpeedMul;
      const mv = tmpV.set(lx, 0, ly).applyQuaternion(this.headQ).applyQuaternion(this.dolly.quaternion);
      rig.offset.addScaledVector(mv, speed * dt);
      this.motion += Math.min(1, Math.hypot(lx, ly));
    }

    // pointers: hover, drag-to-rotate, two-hand zoom, taps
    const active = this.ctls.filter((c) => (c.select || c.squeeze) && !c.ui);
    for (const c of this.ctls) c.pos.copy(c.ray.position);
    if (active.length >= 2 && rig.mode === 'orbit') {
      const d = active[0].pos.distanceTo(active[1].pos);
      if (this.zoomDist > 0 && d > 0.01) { rig.zoom((-Math.log(d / this.zoomDist) / Math.log(1.15)) * 1.2); this.motion += 0.5; }
      this.zoomDist = d;
      for (const c of active) { c.dragged = true; c.lastDir.copy(c.startDir); }
    } else {
      this.zoomDist = 0;
      for (const c of active) {
        const cur = tmpV.set(0, 0, -1).applyQuaternion(c.ray.quaternion);
        if (!c.dragged && cur.angleTo(c.startDir) > 3 * DEG) { c.dragged = true; c.lastDir.copy(cur); }
        if (!c.dragged || busy) continue;
        const dy = angDiff(yawOfLocal(cur), yawOfLocal(c.lastDir));
        const dp = pitchOfLocal(cur) - pitchOfLocal(c.lastDir);
        c.lastDir.copy(cur);
        if (rig.mode === 'orbit') {
          this.orbitYaw(-dy * 1.5);
          this.orbitPitch(-dp * 1.5);
        } else this.yaw -= dy; // grab the sky and turn it
        this.motion += (Math.abs(dy) + Math.abs(dp)) / Math.max(dt, 1e-3) * 0.5;
      }
    }
  }
  private orbitYaw(b: number) {
    const { rig } = this.h;
    this.computeFrame();
    rig.offset.applyAxisAngle(this.U, b);
    this.yaw += b; // the focused body stays where it was in view
  }
  private orbitPitch(d: number) {
    const { rig } = this.h;
    const v = rig.offset, len = v.length();
    if (!len || !d) return;
    const e = Math.asin(Math.max(-1, Math.min(1, v.dot(this.U) / len)));
    const e1 = Math.max(-1.35, Math.min(1.35, e + d));
    const k = tmpV.crossVectors(v, this.U);
    if (k.lengthSq() < 1e-12) return;
    v.applyAxisAngle(k.normalize(), e1 - e);
  }
  // ----------------------------------------------------------------------------------------------
  /** orient the dolly and update the XR camera pose; call after rig.update, before projections */
  pose(dt: number) {
    if (!this.presenting) return;
    const { camera, renderer, rig } = this.h;
    const gaze = () => tmpV3.set(0, 0, -1).applyQuaternion(this.headQ).applyQuaternion(this.dolly.quaternion).clone();
    const key = `${rig.mode}|${this.h.surface()}|${rig.povViewer}|${this.h.level()}`;
    const prevU = this.U.clone(), prevN = this.N.clone();
    this.computeFrame(true);
    if (key !== this.frameKey) {
      // the vertical changes discontinuously (onto / off a surface, other viewer): keep the gaze, fade in
      if (this.frameKey) {
        const g = gaze();
        this.yaw = this.yawOfWorld(g) - this.headYaw;
        if (!this.fade) this.fade = { phase: 'in', t: 0 };
        if (this.fade.phase === 'in') { this.fade.t = 0; this.ovU.fade.value = 1; }
      }
      this.frameKey = key;
      this.lock = null;
    } else {
      // on a spinning surface during a fast time-lapse the horizon would whirl around the user;
      // hold the sky steady instead (the horizon ring keeps turning) until time slows down again
      const spin = this.U.angleTo(this.lastFrameUp) / Math.max(dt, 1e-3);
      if (!this.lock && spin > 12 * DEG) {
        this.lock = { U: prevU, N: prevN, calm: 0 };
        this.toast('Sky held steady during the fast time-lapse');
      } else if (this.lock) {
        this.lock.calm = spin < 4 * DEG ? this.lock.calm + dt : 0;
        if (this.lock.calm > 0.8) {
          const g = gaze();
          this.lock = null;
          this.yaw = this.yawOfWorld(g) - this.headYaw;
          this.fade = { phase: 'in', t: 0 };
          this.ovU.fade.value = 1;
        }
      }
    }
    this.lastFrameUp.copy(this.U);
    if (this.lock) { this.U.copy(this.lock.U); this.N.copy(this.lock.N); }
    // View-from lock on the Sun / Moon: turn with the target so it stays where it is in view
    // (yaw only – the horizon stays level; snap turns and drags still work on top)
    const lt = this.h.lockTarget();
    const tk = `${lt}|${key}|${!!this.lock}`;
    if (lt && this.trackKey === tk) {
      const ty = this.yawOfWorld(this.h.bodyPos(lt));
      this.yaw += angDiff(ty, this.trackYaw);
      this.trackYaw = ty;
    } else if (lt) { this.trackYaw = this.yawOfWorld(this.h.bodyPos(lt)); this.trackKey = tk; }
    else this.trackKey = '';
    camera.near = XR_NEAR;
    camera.far = 1e12;
    this.applyDolly();
    renderer.xr.updateCamera(camera);
    this.headPos.copy(camera.position);
    this.headQ.copy(camera.quaternion);
    this.headYaw = yawOfLocal(tmpV.set(0, 0, -1).applyQuaternion(this.headQ));
  }

  /** virtual viewport used for the host's screen-space culling (markers, labels) */
  viewport() {
    const P = this.h.camera.projectionMatrix.elements;
    const H = 1600;
    return { W: Math.round(H * (P[5] / P[0])), H, pxPerRad: (H / 2) * P[5] };
  }

  // ----------------------------------------------------------------------------------------------
  // Labels as sprites (DOM labels are invisible in an immersive session)
  label(id: string, show: boolean, rel: THREE.Vector3, angRadius: number, sel: boolean) {
    if (!this.presenting) return;
    let L = this.labels.get(id);
    if (!show) { if (L) L.s.visible = false; return; }
    const info = this.h.label(id);
    const key = `${info.name}|${info.sub}|${sel}`;
    if (!L) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
      s.center.set(0, 0.5);
      s.renderOrder = 20;
      s.frustumCulled = false;
      this.h.scene.add(s);
      L = { s, frame: 0, key: '' };
      this.labels.set(id, L);
    }
    if (L.key !== key) {
      L.key = key;
      const c = document.createElement('canvas');
      c.width = 512; c.height = 128;
      const g = c.getContext('2d')!;
      g.shadowColor = '#000'; g.shadowBlur = 10;
      g.textBaseline = 'middle';
      g.font = `${sel ? 700 : 500} ${info.moon ? 46 : 54}px system-ui, sans-serif`;
      g.fillStyle = sel ? '#ffc857' : info.moon ? '#b9c4d8' : '#e8eefc';
      g.fillText(info.name, 8, info.sub ? 44 : 64);
      if (info.sub) { g.font = `400 ${info.moon ? 34 : 38}px system-ui, 'Noto Sans Devanagari', sans-serif`; g.fillStyle = '#f0a868'; g.fillText(info.sub, 8, 98); }
      const m = L.s.material as THREE.SpriteMaterial;
      m.map?.dispose();
      m.map = new THREE.CanvasTexture(c);
      m.map.colorSpace = THREE.SRGBColorSpace;
      m.needsUpdate = true;
    }
    L.frame = this.labelFrame;
    const dist = rel.length();
    const D = Math.min(dist * 0.5, 1e5);
    const right = tmpV.set(1, 0, 0).applyQuaternion(this.headQ).applyQuaternion(this.dolly.quaternion);
    const dir = tmpV2.copy(rel).divideScalar(dist || 1);
    const off = Math.min(angRadius, 0.5) + 0.9 * DEG;
    L.s.position.copy(dir).addScaledVector(right, off).normalize().multiplyScalar(D);
    const hAng = (info.moon ? 0.8 : 1) * 2.6 * DEG; // sprite height (two text lines)
    L.s.scale.set(hAng * 4 * D, hAng * D, 1);
    L.s.visible = true;
  }

  // ----------------------------------------------------------------------------------------------
  /** panels, rays, comfort overlay; call after the host has updated the scene, before render */
  endFrame(dt: number) {
    if (!this.presenting) return;
    this.labelFrame++;
    for (const L of this.labels.values()) if (L.frame !== this.labelFrame - 1 && L.frame !== this.labelFrame) L.s.visible = false;

    // fade / vignette
    if (this.fade) {
      const F = this.fade;
      F.t += dt;
      if (F.phase === 'out') {
        this.ovU.fade.value = Math.min(1, F.t / 0.16);
        if (F.t >= 0.16) { F.action?.(); this.fade = { phase: 'in', t: 0 }; }
      } else {
        this.ovU.fade.value = 1 - Math.min(1, F.t / 0.3);
        if (F.t >= 0.3) { this.fade = null; this.ovU.fade.value = 0; }
      }
    }
    const want = this.comfort ? Math.min(1, this.motion * 0.9) : 0;
    this.vigLevel += (want - this.vigLevel) * Math.min(1, dt * (want > this.vigLevel ? 10 : 4));
    this.ovU.vig.value = this.vigLevel * 0.85;

    // panels
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.show(this.toastP, false); }
    const now = performance.now();
    for (const p of this.panels) {
      if (!p.shown) { p.opacity = Math.max(0, p.opacity - dt * 6); }
      else p.opacity = Math.min(1, p.opacity + dt * 5);
      p.mesh.visible = p.opacity > 0.01;
      if (!p.mesh.visible) continue;
      if (now - p.lastDraw > 250) p.redraw();
      this.placePanel(p, dt);
    }

    // rays & hover (a button is highlighted when any pointer is on it)
    const hov = new Map<Panel, string | null>();
    for (const c of this.ctls) {
      const hit = this.updateRay(c);
      if (hit?.b && !hov.get(hit.p)) hov.set(hit.p, hit.b.key);
    }
    for (const p of this.panels) {
      const k = hov.get(p) ?? null;
      if (p.hover !== k) { p.hover = k; if (p.mesh.visible) p.redraw(); }
    }
  }

  private placePanel(p: Panel, dt: number) {
    const L = p.layout;
    if (!p.placed) { p.anchorYaw = this.headYaw; p.anchorPos.copy(this.headPos); p.placed = true; }
    const d = angDiff(this.headYaw, p.anchorYaw);
    if (L.snappy) { p.anchorYaw += d * Math.min(1, dt * 6); }
    else {
      if (Math.abs(d) > L.follow) p.following = true;
      if (p.following) {
        p.anchorYaw += d * Math.min(1, dt * 3);
        if (Math.abs(d) < L.follow * 0.25) p.following = false;
      }
    }
    p.anchorPos.lerp(this.headPos, Math.min(1, dt * 2));
    const yaw = p.anchorYaw + L.yaw, e = L.elev;
    p.mesh.position.set(-Math.sin(yaw) * Math.cos(e), Math.sin(e), -Math.cos(yaw) * Math.cos(e)).multiplyScalar(L.dist).add(p.anchorPos);
    p.mesh.rotation.set(e, yaw, 0, 'YXZ');
    // dim panels you are not looking at so they never compete with the view
    const gaze = tmpV.set(0, 0, -1).applyQuaternion(this.headQ);
    const to = tmpV2.copy(p.mesh.position).sub(this.headPos).normalize();
    const look = smooth(32 * DEG, 14 * DEG, gaze.angleTo(to));
    const hovered = !!p.hover || this.ctls.some((c) => c.ui?.panel === p);
    p.mat.opacity = p.opacity * (hovered ? 1 : (L.dimmed ?? 0.35) + (1 - (L.dimmed ?? 0.35)) * look);
  }

  private updateRay(c: Ctl): { p: Panel; b: Btn | null; d: number } | null {
    if (!c.source) { c.line.visible = false; c.cursor.visible = false; (c as any)._hit = null; return null; }
    c.line.visible = true;
    const o = tmpV.setFromMatrixPosition(c.ray.matrixWorld);
    const dir = tmpV2.set(0, 0, -1).transformDirection(c.ray.matrixWorld);
    this.raycaster.set(o, dir);
    let best: { p: Panel; b: Btn | null; d: number } | null = null;
    for (const p of this.panels) {
      if (!p.mesh.visible || p.opacity < 0.3) continue;
      const hit = this.raycaster.intersectObject(p.mesh, false)[0];
      if (hit && hit.uv && (!best || hit.distance < best.d)) best = { p, b: p.hit(hit.uv), d: hit.distance };
    }
    const len = best ? best.d : 4;
    c.line.scale.z = len;
    (c.line.material as THREE.LineBasicMaterial).color.set(best?.b ? 0xffc857 : 0xbfd4ff);
    (c.line.material as THREE.LineBasicMaterial).opacity = best ? 0.9 : c.source.hand ? 0.25 : 0.45;
    c.cursor.visible = !!best;
    if (best) c.cursor.position.set(0, 0, -len + 0.005);
    (c as any)._hit = best;
    return best;
  }

  private onSelectStart(c: Ctl, squeeze: boolean) {
    if (squeeze) c.squeeze = true; else c.select = true;
    const hit = (c as any)._hit as { p: Panel; b: Btn | null } | null;
    if (hit && !squeeze) {
      c.ui = hit.b ? { panel: hit.p, key: hit.b.key } : { panel: hit.p, key: '' };
      if (hit.b) { hit.p.pressed = hit.b.key; hit.p.redraw(); }
      return;
    }
    c.ui = null;
    c.dragged = false;
    c.startDir.set(0, 0, -1).applyQuaternion(c.ray.quaternion);
    c.lastDir.copy(c.startDir);
  }
  private onSelectEnd(c: Ctl, squeeze: boolean) {
    if (squeeze) c.squeeze = false; else c.select = false;
    if (squeeze) return;
    if (c.ui) {
      const { panel, key } = c.ui;
      panel.pressed = null;
      const hit = (c as any)._hit as { p: Panel; b: Btn | null } | null;
      if (key && hit && hit.p === panel && hit.b?.key === key) hit.b.act();
      panel.redraw();
      c.ui = null;
      return;
    }
    if (c.dragged) return;
    // tap on the sky: select the body under the ray; tap again quickly to go there
    const dir = tmpV.set(0, 0, -1).transformDirection(c.ray.matrixWorld);
    const id = this.h.pickDir(dir);
    if (!id) return;
    const t = performance.now();
    if (this.lastTap.id === id && t - this.lastTap.t < 550) { this.h.focus(id); this.lastTap.id = ''; return; }
    this.lastTap = { id, t };
    this.h.select(id);
    this.show(this.info, true);
  }

  private buildControllers() {
    const { renderer } = this.h;
    const cmf = new XRControllerModelFactory();
    const hmf = new XRHandModelFactory();
    for (let i = 0; i < 2; i++) {
      const ray = renderer.xr.getController(i);
      const grip = renderer.xr.getControllerGrip(i);
      const hand = renderer.xr.getHand(i);
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]),
        new THREE.LineBasicMaterial({ color: 0xbfd4ff, transparent: true, opacity: 0.45, depthTest: false, depthWrite: false }),
      );
      line.renderOrder = 70;
      line.frustumCulled = false;
      const cursor = new THREE.Mesh(new THREE.RingGeometry(0.006, 0.011, 24), new THREE.MeshBasicMaterial({ color: 0xffc857, depthTest: false, transparent: true }));
      cursor.renderOrder = 71;
      cursor.visible = false;
      ray.add(line, cursor);
      grip.add(cmf.createControllerModel(grip));
      hand.add(hmf.createHandModel(hand, 'spheres'));
      const c: Ctl = {
        i, ray, grip, hand, source: null, line, cursor, select: false, squeeze: false, ui: null,
        startDir: new THREE.Vector3(), lastDir: new THREE.Vector3(), pos: new THREE.Vector3(), dragged: false, btn: [],
      };
      ray.addEventListener('connected', (e: any) => { c.source = e.data as XRInputSource; c.btn = []; });
      ray.addEventListener('disconnected', () => { c.source = null; c.select = c.squeeze = false; c.ui = null; });
      ray.addEventListener('selectstart', () => this.onSelectStart(c, false));
      ray.addEventListener('selectend', () => this.onSelectEnd(c, false));
      ray.addEventListener('squeezestart', () => this.onSelectStart(c, true));
      ray.addEventListener('squeezeend', () => this.onSelectEnd(c, true));
      ray.visible = grip.visible = hand.visible = false;
      this.dolly.add(ray, grip, hand);
      this.ctls.push(c);
    }
  }

  // ----------------------------------------------------------------------------------------------
  // Panels
  private show(p: Panel, on: boolean) {
    if (on && !p.shown) { p.placed = p.placed && p.opacity > 0.05; p.redraw(); }
    p.shown = on;
  }
  private toggleCollapse() {
    this.collapsed = !this.collapsed;
    this.show(this.dock, !this.collapsed);
    this.show(this.tab, this.collapsed);
    if (this.collapsed) { this.show(this.info, false); this.show(this.list, false); this.show(this.help, false); }
  }
  private recenter() {
    for (const p of this.panels) { p.placed = false; }
    this.toast('Panels re-centred');
  }
  toast(msg: string) {
    if (!this.presenting) return;
    this.toastMsg = msg;
    this.toastT = 2;
    this.show(this.toastP, true);
    this.toastP.redraw();
  }

  private buildPanels() {
    const h = this.h;
    const add = (p: Panel) => { this.panels.push(p); this.dolly.add(p.mesh); return p; };

    // Dock: time + mode controls, low in the field of view like a desk – look down to use it
    this.dock = add(new Panel(1280, 490, 0.7, { yaw: 0, elev: -36 * DEG, dist: 0.72, follow: 55 * DEG }, (p) => {
      p.bg();
      const t = h.time();
      p.text(t.date, 40, 58, 44, '#fff', 'left', 600, 760);
      p.text(t.sub, 40, 108, 26, '#8b97ad', 'left', 400, 1160);
      p.text(t.rate, 1240 - 110, 58, 32, t.live ? '#a6f0c0' : '#ffc857', 'right', 500, 300);
      p.button('min', 1240 - 90, 24, 70, 64, '–', () => this.toggleCollapse(), undefined, 44);
      const y1 = 150, bh = 92;
      let x = 40;
      const B = (key: string, w: number, label: string, act: () => void, acc?: Accent, size?: number) => { p.button(key, x, yRow, w, bh, label, act, acc, size); x += w + 14; };
      let yRow = y1;
      B('back', 110, '|◀', () => h.timeAct('back'));
      B('slower', 110, '◀◀', () => h.timeAct('slower'));
      B('play', 130, t.playing ? '||' : '▶', () => h.timeAct('play'), t.playing ? undefined : 'on', 40);
      B('faster', 110, '▶▶', () => h.timeAct('faster'));
      B('fwd', 110, '▶|', () => h.timeAct('fwd'));
      B('rev', 120, 'Rev', () => h.timeAct('reverse'));
      B('now', 140, 'Now', () => h.timeAct('now'), t.live ? 'on' : undefined);
      B('unit', 1240 - x, `Step: ${t.unit}`, () => h.timeAct('unit'));
      x = 40; yRow = y1 + bh + 18;
      const m = h.rig.mode;
      B('orbit', 175, 'Orbit', () => h.setMode('orbit'), m === 'orbit' ? 'on' : undefined);
      B('fly', 175, 'Free fly', () => h.setMode('fly'), m === 'fly' ? 'on' : undefined);
      B('pov', 210, 'View from…', () => h.viewFrom(h.selected()), m === 'pov' ? 'on' : undefined);
      B('surf', 190, 'On surface', () => h.setSurface(!h.surface()), m === 'pov' && h.surface() ? 'on' : undefined);
      B('level', 200, h.level() === 'ecliptic' ? 'Level: ecliptic' : 'Level: horizon', () => h.toggleLevel(), undefined, 30);
      const lk = h.lock();
      B('lock', 1240 - x, lk ? `Lock: ${lk === 'sun' ? 'Sun' : 'Moon'}` : 'Lock: off', () => h.cycleLock(), lk ? 'on' : undefined, 30);
      x = 40; yRow = y1 + 2 * (bh + 18);
      B('labels', 140, 'Labels', () => h.toggle('labels'), h.setting('labels') ? 'on' : undefined);
      B('orbits', 140, 'Orbits', () => h.toggle('orbits'), h.setting('orbits') ? 'on' : undefined);
      B('bodies', 150, 'Bodies', () => this.show(this.list, !this.list.shown), this.list.shown ? 'on' : undefined);
      B('info', 110, 'Info', () => this.show(this.info, !this.info.shown), this.info.shown ? 'on' : undefined);
      B('comfort', 160, 'Comfort', () => { this.comfort = !this.comfort; localStorage.setItem('ss3d.vr.comfort', this.comfort ? '1' : '0'); this.toast(this.comfort ? 'Comfort vignette on' : 'Comfort vignette off'); }, this.comfort ? 'on' : undefined);
      B('reset', 120, 'Reset', () => h.resetView());
      B('help', 70, '?', () => this.show(this.help, !this.help.shown), this.help.shown ? 'on' : undefined);
      B('exit', 1240 - x, 'Exit VR', () => this.exit(), 'warn');
    }));
    this.tab = add(new Panel(320, 110, 0.15, { yaw: 0, elev: -40 * DEG, dist: 0.7, follow: 55 * DEG }, (p) => {
      p.button('menu', 4, 4, 312, 102, '≡  Menu', () => this.toggleCollapse(), undefined, 40);
    }));

    // Info about the selected body – to the right of the view, out of the centre
    this.info = add(new Panel(1024, 1100, 0.56, { yaw: -34 * DEG, elev: -6 * DEG, dist: 1.25, follow: 70 * DEG }, (p) => {
      p.bg();
      const inf = h.info();
      if (!inf) return;
      const g = p.g;
      g.fillStyle = inf.color;
      g.beginPath(); g.arc(56, 62, 18, 0, Math.PI * 2); g.fill();
      p.text(inf.title, 90, 62, 52, '#fff', 'left', 700, 700);
      p.button('x', 1024 - 100, 22, 76, 76, '×', () => this.show(this.info, false), undefined, 40);
      let y = 120;
      if (inf.sub) { p.text(inf.sub, 40, y, 32, '#f0a868', 'left', 400, 944); y += 44; }
      p.text(inf.kind, 40, y, 28, '#8b97ad'); y += 50;
      const sel = h.selected();
      p.button('fly', 40, y, 300, 80, 'Go to', () => h.focus(sel));
      p.button('vfrom', 360, y, 380, 80, `View from ${inf.title}`, () => h.viewFrom(sel));
      y += 110;
      for (const [a, b] of inf.rows) {
        if (y > 1060) break;
        p.text(a, 40, y, 26, '#8b97ad', 'left', 400, 420);
        p.text(b, 984, y, 28, '#dfe7f5', 'right', 500, 540);
        y += 52;
      }
    }));

    // Body list – to the left
    this.list = add(new Panel(1024, 1100, 0.56, { yaw: 34 * DEG, elev: -6 * DEG, dist: 1.25, follow: 70 * DEG }, (p) => {
      p.bg();
      p.text('Bodies', 40, 62, 48, '#fff', 'left', 700);
      p.text('point & pull the trigger or pinch', 40, 110, 26, '#8b97ad');
      p.button('x', 1024 - 100, 22, 76, 76, '×', () => this.show(this.list, false), undefined, 40);
      const items = h.bodyList();
      const sel = h.selected();
      let y = 150, x = 40, grp = '';
      const bw = 300, bh = 70;
      for (const it of items) {
        if (it.group !== grp) {
          grp = it.group;
          if (x > 40) { x = 40; y += bh + 12; }
          if (y + 40 > 1080) break;
          p.text(grp.toUpperCase(), 40, y + 18, 24, '#8b97ad', 'left', 600);
          y += 44;
        }
        if (y + bh > 1090) break;
        p.button('b_' + it.id, x, y, bw, bh, it.name, () => { h.select(it.id); h.focus(it.id); }, it.id === sel ? 'on' : undefined, 32);
        x += bw + 12;
        if (x + bw > 1000) { x = 40; y += bh + 12; }
      }
    }));

    this.help = add(new Panel(1100, 1150, 0.62, { yaw: 0, elev: -4 * DEG, dist: 1.4, follow: 60 * DEG, dimmed: 0.6 }, (p) => {
      p.bg();
      p.text('VR controls', 40, 62, 50, '#fff', 'left', 700);
      p.button('x', 1100 - 100, 22, 76, 76, '×', () => this.show(this.help, false), undefined, 40);
      const rows: [string, string][] = [
        ['Look around', 'turn your head – full 360° sky'],
        ['Point + trigger / pinch', 'select a body · tap twice to go there'],
        ['Trigger/pinch + drag', 'grab and turn the view (orbit around the body)'],
        ['Both hands + pull apart', 'zoom in / out (orbit mode)'],
        ['Grip + drag', 'grab and turn without selecting'],
        ['Left stick', 'orbit & zoom · move in Free fly'],
        ['Right stick ← →', 'snap turn 30°'],
        ['Right stick ↑ ↓', 'faster / slower time'],
        ['A / X', 'go to the selected body'],
        ['B / Y', 'hide / show the menu'],
        ['Right stick click', 'play / pause'],
        ['Left stick click', 're-centre the panels'],
        ['Look down', 'time & mode menu'],
        ['Level (menu)', 'on a surface: keep the ecliptic or the horizon level'],
        ['Lock (menu)', 'View from: keep the Sun or the Moon in view'],
      ];
      let y = 150;
      for (const [a, b] of rows) { p.text(a, 40, y, 30, '#ffc857', 'left', 600, 400); p.text(b, 460, y, 30, '#dfe7f5', 'left', 400, 600); y += 60; }
      p.text('Comfort: big moves fade briefly instead of flying; the horizon always stays level.', 40, y + 20, 26, '#8b97ad', 'left', 400, 1020);
    }));

    this.toastP = add(new Panel(900, 110, 0.4, { yaw: 0, elev: -20 * DEG, dist: 1.1, follow: 0, dimmed: 1, snappy: true }, (p) => {
      if (!this.toastMsg) return;
      rr(p.g, 4, 4, 892, 102, 50);
      p.g.fillStyle = 'rgba(10,14,24,0.85)';
      p.g.fill();
      p.text(this.toastMsg, 450, 56, 36, '#fff', 'center', 500, 860);
    }));
  }
}
