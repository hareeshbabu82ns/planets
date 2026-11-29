// Camera rig working in double precision "display space" (km, three.js axes:
// x = ecliptic x, y = ecliptic north, z = -ecliptic y). The renderer uses a floating
// origin: the camera always sits at (0,0,0) and the world is shifted around it.
import * as THREE from 'three';

export type CamMode = 'orbit' | 'fly' | 'pov';

export interface RigWorld {
  pos(id: string): THREE.Vector3; // display-space position of body
  radius(id: string): number; // display radius (km)
  nearestSurface(p: THREE.Vector3): number; // distance from p to the nearest body surface (km)
}

const ease = (s: number) => s * s * s * (s * (s * 6 - 15) + 10);
const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

interface Transition {
  t: number;
  dur: number;
  fromPivot: THREE.Vector3; // relative to fromId at start
  fromId: string;
  toId: string;
  d0: number;
  d1: number;
  q0: THREE.Quaternion;
  dir: THREE.Vector3;
}

export class CameraRig {
  mode: CamMode = 'orbit';
  pos = new THREE.Vector3();
  quat = new THREE.Quaternion();
  focusId = 'earth';
  offset = new THREE.Vector3(0, 0, 1);
  pan = new THREE.Vector3();
  fov = 50;
  povViewer = 'earth';
  povSurface: THREE.Vector3 | null = null; // observer offset from the viewer's centre (surface observer)
  povUp: THREE.Vector3 | null = null; // local zenith for a surface observer
  lookTarget: string | null = 'sun';
  turntable = false;
  flySpeedMul = 1;
  keys = new Set<string>();
  transition: Transition | null = null;
  private orientT: { t: number; q0: THREE.Quaternion } | null = null;
  onModeChange: (m: CamMode) => void = () => {};

  constructor(readonly world: RigWorld) {}

  private camAxis(base: THREE.Vector3, out = new THREE.Vector3()) {
    return out.copy(base).applyQuaternion(this.quat);
  }

  lookAtDir(dir: THREE.Vector3, up?: THREE.Vector3) {
    const u = up ? up.clone() : this.camAxis(Y);
    if (Math.abs(u.clone().normalize().dot(dir.clone().normalize())) > 0.999) u.copy(Math.abs(dir.y) < 0.9 ? Y : X);
    tmpM.lookAt(new THREE.Vector3(), dir, u);
    this.quat.setFromRotationMatrix(tmpM);
  }

  /** Smoothly fly to a body and orbit it */
  flyTo(id: string, distFactor?: number) {
    const fromId = this.mode === 'orbit' || this.mode === 'fly' ? this.focusId : this.povViewer;
    const camPos = this.pos.clone();
    const fromPos = this.world.pos(fromId);
    const toPos = this.world.pos(id);
    const r = this.world.radius(id);
    const d1 = r * (distFactor ?? (id === 'sun' ? 12 : 5));
    let dir = camPos.clone().sub(toPos);
    const d0 = Math.max(dir.length(), 1e-3);
    // keep a pleasant viewing angle: from slightly above the ecliptic, sunlit side
    if (dir.lengthSq() < 1e-6) dir.set(0, 0.3, 1);
    dir.normalize();
    this.transition = {
      t: 0,
      dur: Math.min(3.2, 1.2 + 0.25 * Math.log10(1 + camPos.distanceTo(toPos) / Math.max(d1, 1))),
      fromPivot: camPos.clone().sub(fromPos).sub(dir.clone().multiplyScalar(0)),
      fromId,
      toId: id,
      d0,
      d1,
      q0: this.quat.clone(),
      dir,
    };
    // the from-pivot is the camera position itself (relative to old focus) with distance d0 from the target
    this.transition.fromPivot = camPos.clone().sub(dir.clone().multiplyScalar(d0)).sub(fromPos);
    this.focusId = id;
    this.pan.set(0, 0, 0);
    if (this.mode !== 'orbit') this.setMode('orbit', false);
  }

  setMode(m: CamMode, keepPose = true) {
    if (m === this.mode) return;
    const prev = this.mode;
    this.mode = m;
    if (m === 'fly') {
      // fly relative to current focus
      if (prev === 'pov') this.focusId = this.povViewer;
      this.offset.copy(this.pos).sub(this.world.pos(this.focusId));
      this.fov = Math.max(this.fov, 35);
    } else if (m === 'orbit') {
      if (prev === 'pov') {
        this.focusId = this.lookTarget || this.povViewer;
        const p = this.world.pos(this.focusId);
        this.offset.copy(this.pos).sub(p);
        const minD = this.world.radius(this.focusId) * 3;
        if (this.offset.length() < minD) this.offset.setLength(minD);
        this.fov = 50;
      } else {
        this.offset.copy(this.pos).sub(this.world.pos(this.focusId)).sub(this.pan);
      }
      if (keepPose) this.orientT = { t: 0, q0: this.quat.clone() };
    } else if (m === 'pov') {
      this.transition = null;
      if (prev !== 'pov' && this.lookTarget === this.povViewer) this.lookTarget = this.povViewer === 'sun' ? 'earth' : 'sun';
    }
    this.onModeChange(m);
  }

  rotate(dx: number, dy: number) {
    const k = (this.fov / 50) * 0.005;
    if (this.mode === 'orbit') {
      this.orientT = null;
      const up = this.turntable ? Y : this.camAxis(Y);
      const right = this.camAxis(X);
      const q = new THREE.Quaternion().setFromAxisAngle(up, -dx * 0.006);
      q.multiply(tmpQ.setFromAxisAngle(right, -dy * 0.006));
      this.offset.applyQuaternion(q);
      this.quat.premultiply(q);
      if (this.transition) this.transition.dir.applyQuaternion(q);
    } else {
      // look around (fly & pov)
      if (this.mode === 'pov') this.lookTarget = null;
      const up = this.turntable ? Y : this.camAxis(Y);
      const right = this.camAxis(X);
      const q = new THREE.Quaternion().setFromAxisAngle(up, dx * k);
      q.multiply(tmpQ.setFromAxisAngle(right, dy * k));
      this.quat.premultiply(q);
    }
  }

  roll(a: number) {
    this.quat.multiply(tmpQ.setFromAxisAngle(Z, a));
  }

  zoom(steps: number) {
    if (this.mode === 'orbit') {
      const f = Math.pow(1.15, steps);
      const minD = this.world.radius(this.focusId) * 1.08;
      const d = Math.min(Math.max(this.offset.length() * f, minD), 2e11);
      this.offset.setLength(d);
      if (this.transition) this.transition.d1 = Math.max(this.transition.d1 * f, minD);
    } else if (this.mode === 'pov') {
      this.fov = Math.min(Math.max(this.fov * Math.pow(1.15, steps), 0.005), 120);
    } else {
      this.flySpeedMul = Math.min(Math.max(this.flySpeedMul * Math.pow(1.25, -steps), 1e-3), 1e4);
    }
  }

  panBy(dx: number, dy: number, viewH: number) {
    if (this.mode !== 'orbit') return;
    const d = this.offset.length();
    const s = (2 * d * Math.tan((this.fov * Math.PI) / 360)) / viewH;
    this.pan.add(this.camAxis(X).multiplyScalar(-dx * s)).add(this.camAxis(Y).multiplyScalar(dy * s));
  }

  update(dt: number) {
    const w = this.world;
    const k = this.keys;
    if (this.mode === 'orbit') {
      if (this.transition) {
        const T = this.transition;
        T.t += dt;
        const s = Math.min(1, T.t / T.dur);
        const e = ease(s);
        const oldP = w.pos(T.fromId).clone().add(T.fromPivot);
        const newP = w.pos(T.toId);
        const pivot = oldP.clone().lerp(newP, e);
        const sep = oldP.distanceTo(newP);
        const bump = Math.max(0, Math.log(sep / Math.max(T.d0, T.d1, 1)) * 0.45);
        const d = Math.exp(Math.log(T.d0) * (1 - e) + Math.log(T.d1) * e + bump * Math.sin(Math.PI * e));
        this.pos.copy(pivot).addScaledVector(T.dir, d);
        // orientation: look at pivot, blending from initial orientation early on
        const target = new THREE.Quaternion();
        tmpM.lookAt(this.pos, pivot, this.camAxis(Y));
        target.setFromRotationMatrix(tmpM);
        this.quat.copy(T.q0).slerp(target, Math.min(1, ease(Math.min(1, s * 2.2))));
        if (s >= 1) {
          this.offset.copy(T.dir).multiplyScalar(T.d1);
          this.transition = null;
        }
        return;
      }
      // keyboard orbit (arrows)
      const ks = dt * 120;
      if (k.has('ArrowLeft')) this.rotate(-ks, 0);
      if (k.has('ArrowRight')) this.rotate(ks, 0);
      if (k.has('ArrowUp')) this.rotate(0, -ks);
      if (k.has('ArrowDown')) this.rotate(0, ks);
      if (k.has('KeyQ')) this.roll(dt * 1.2);
      if (k.has('KeyE')) this.roll(-dt * 1.2);
      if (k.has('Equal') || k.has('NumpadAdd')) this.zoom(-dt * 8);
      if (k.has('Minus') || k.has('NumpadSubtract')) this.zoom(dt * 8);
      const pivot = w.pos(this.focusId).clone().add(this.pan);
      const minD = w.radius(this.focusId) * 1.08;
      if (this.offset.length() < minD) this.offset.setLength(minD);
      this.pos.copy(pivot).add(this.offset);
      if (this.orientT) {
        this.orientT.t += dt;
        const s = Math.min(1, this.orientT.t / 0.6);
        tmpM.lookAt(this.pos, pivot, this.camAxis(Y));
        tmpQ.setFromRotationMatrix(tmpM);
        this.quat.copy(this.orientT.q0).slerp(tmpQ, ease(s));
        if (s >= 1) this.orientT = null;
      } else {
        // re-align exactly to pivot to avoid drift
        const fwd = this.camAxis(Z).negate();
        const want = this.offset.clone().negate().normalize();
        tmpQ.setFromUnitVectors(fwd, want);
        this.quat.premultiply(tmpQ);
      }
    } else if (this.mode === 'fly') {
      const base = w.pos(this.focusId);
      const p = base.clone().add(this.offset);
      const near = Math.max(w.nearestSurface(p), 0.05);
      let speed = near * 0.9 * this.flySpeedMul;
      if (k.has('ShiftLeft') || k.has('ShiftRight')) speed *= 8;
      if (k.has('AltLeft') || k.has('AltRight')) speed *= 0.1;
      const mv = new THREE.Vector3();
      if (k.has('KeyW')) mv.z -= 1;
      if (k.has('KeyS')) mv.z += 1;
      if (k.has('KeyA')) mv.x -= 1;
      if (k.has('KeyD')) mv.x += 1;
      if (k.has('KeyR') || k.has('PageUp')) mv.y += 1;
      if (k.has('KeyF') || k.has('PageDown')) mv.y -= 1;
      if (mv.lengthSq()) {
        mv.normalize().applyQuaternion(this.quat).multiplyScalar(speed * dt);
        this.offset.add(mv);
      }
      const ls = dt * 1.4 * (this.fov / 50);
      if (k.has('ArrowLeft')) this.quat.multiply(tmpQ.setFromAxisAngle(Y, ls));
      if (k.has('ArrowRight')) this.quat.multiply(tmpQ.setFromAxisAngle(Y, -ls));
      if (k.has('ArrowUp')) this.quat.multiply(tmpQ.setFromAxisAngle(X, ls));
      if (k.has('ArrowDown')) this.quat.multiply(tmpQ.setFromAxisAngle(X, -ls));
      if (k.has('KeyQ')) this.roll(dt * 1.2);
      if (k.has('KeyE')) this.roll(-dt * 1.2);
      this.pos.copy(base).add(this.offset);
      // don't fly through surfaces
      const r = w.radius(this.focusId) * 1.02;
      if (this.offset.length() < r) {
        this.offset.setLength(r);
        this.pos.copy(base).add(this.offset);
      }
    } else {
      // POV: camera at the centre of the viewer body (its mesh is hidden)
      this.pos.copy(w.pos(this.povViewer));
      if (this.povSurface) this.pos.add(this.povSurface);
      if (this.lookTarget && this.lookTarget !== this.povViewer) {
        const dir = w.pos(this.lookTarget).clone().sub(this.pos);
        if (dir.lengthSq() > 0) {
          const up = this.povUp ? this.povUp.clone() : this.camAxis(Y);
          if (Math.abs(up.dot(dir.clone().normalize())) > 0.995) up.copy(Y);
          tmpM.lookAt(new THREE.Vector3(), dir, up);
          tmpQ.setFromRotationMatrix(tmpM);
          this.quat.slerp(tmpQ, Math.min(1, dt * 8));
        }
      }
      const ls = dt * 1.4 * (this.fov / 50);
      if (k.has('ArrowLeft')) this.rotate(-ls * 200, 0);
      if (k.has('ArrowRight')) this.rotate(ls * 200, 0);
      if (k.has('ArrowUp')) this.rotate(0, -ls * 200);
      if (k.has('ArrowDown')) this.rotate(0, ls * 200);
      if (k.has('KeyQ')) this.roll(dt * 1.2);
      if (k.has('KeyE')) this.roll(-dt * 1.2);
      if (k.has('Equal') || k.has('NumpadAdd')) this.zoom(-dt * 6);
      if (k.has('Minus') || k.has('NumpadSubtract')) this.zoom(dt * 6);
    }
    void tmpV;
  }
}
