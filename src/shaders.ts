import * as THREE from 'three';

// Shared uniforms (updated once per frame)
export const shared = {
  sunPos: { value: new THREE.Vector3() }, // camera-relative
  sunRadius: { value: 695700 },
  ambient: { value: 0.06 },
};

const SHADOW_GLSL = /* glsl */ `
uniform vec3 sunPos;
uniform float sunRadius;
uniform vec4 occ[4];
uniform int occCount;
uniform int hasRing;
uniform vec3 ringCenter;
uniform vec3 ringNormal;
uniform vec2 ringRadii;
uniform sampler2D ringMap;

float angleBetween(vec3 a, vec3 b) { return atan(length(cross(a, b)), dot(a, b)); }

// Fraction of the solar disc visible from point p (soft umbra/penumbra eclipses)
float sunVisibility(vec3 p) {
  vec3 toSun = sunPos - p;
  float dS = length(toSun);
  vec3 sd = toSun / dS;
  float aS = asin(clamp(sunRadius / dS, 0.0, 1.0));
  float vis = 1.0;
  for (int i = 0; i < 4; i++) {
    if (i >= occCount) break;
    vec3 to = occ[i].xyz - p;
    float dO = length(to);
    if (dO < occ[i].w * 1.0001 || dot(to, sd) <= 0.0) continue;
    float aO = asin(clamp(occ[i].w / dO, 0.0, 1.0));
    float sep = angleBetween(to / dO, sd);
    float full = aO >= aS ? 1.0 : (aO * aO) / (aS * aS);
    float cover = 0.0;
    if (sep <= abs(aO - aS)) cover = full;
    else if (sep < aS + aO) {
      float x = (aS + aO - sep) / (aS + aO - abs(aO - aS));
      cover = full * x * x * (3.0 - 2.0 * x);
    }
    vis *= 1.0 - cover;
  }
  if (hasRing == 1) {
    float dn = dot(sd, ringNormal);
    if (abs(dn) > 1e-5) {
      float t = dot(ringCenter - p, ringNormal) / dn;
      if (t > 0.0) {
        float r = length(p + sd * t - ringCenter);
        if (r > ringRadii.x && r < ringRadii.y) {
          float a = texture2D(ringMap, vec2((r - ringRadii.x) / (ringRadii.y - ringRadii.x), 0.5)).a;
          vis *= 1.0 - a * 0.85;
        }
      }
    }
  }
  return vis;
}
`;

const BODY_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vN;
varying vec3 vP;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}
`;

const BODY_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D map;
uniform sampler2D nightMap;
uniform int hasNight;
uniform int mode; // 0 lit body, 1 sun, 2 clouds
uniform float ambient;
uniform vec3 atmColor;
uniform float atmStrength;
uniform float nightStrength;
varying vec3 vN;
varying vec3 vP;
varying vec2 vUv;
${SHADOW_GLSL}
void main() {
  #include <logdepthbuf_fragment>
  vec4 tex = texture2D(map, vUv);
  vec3 N = normalize(vN);
  vec3 V = normalize(-vP); // camera at origin
  if (mode == 1) {
    float mu = clamp(dot(N, V), 0.0, 1.0);
    float limb = 0.35 + 0.65 * pow(mu, 0.5);
    gl_FragColor = vec4(tex.rgb * 1.5 * limb, 1.0);
    #include <colorspace_fragment>
    return;
  }
  vec3 L = normalize(sunPos - vP);
  float ndl = dot(N, L);
  float vis = ndl > -0.05 ? sunVisibility(vP) : 0.0;
  float diff = max(ndl, 0.0) * vis;
  vec3 col;
  if (mode == 2) {
    float a = tex.r;
    col = vec3(1.0) * (ambient * 0.5 + diff);
    gl_FragColor = vec4(col, a * 0.9 * smoothstep(-0.25, 0.1, ndl));
    #include <colorspace_fragment>
    return;
  }
  col = tex.rgb * (ambient + diff * (1.0 - ambient));
  if (hasNight == 1) {
    float nightF = 1.0 - smoothstep(-0.15, 0.12, ndl * (0.3 + 0.7 * vis));
    col += texture2D(nightMap, vUv).rgb * nightF * nightStrength;
  }
  if (atmStrength > 0.0) {
    float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
    col += atmColor * rim * atmStrength * smoothstep(-0.3, 0.4, ndl) * (0.3 + 0.7 * vis);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export function makeBodyMaterial(opts: {
  map: THREE.Texture;
  mode?: number;
  night?: THREE.Texture | null;
  atmColor?: THREE.Color;
  atmStrength?: number;
}): THREE.ShaderMaterial {
  const occ = [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()];
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: opts.map },
      nightMap: { value: opts.night || opts.map },
      hasNight: { value: opts.night ? 1 : 0 },
      nightStrength: { value: 1.2 },
      mode: { value: opts.mode ?? 0 },
      ambient: shared.ambient,
      sunPos: shared.sunPos,
      sunRadius: shared.sunRadius,
      atmColor: { value: opts.atmColor || new THREE.Color(0, 0, 0) },
      atmStrength: { value: opts.atmStrength || 0 },
      occ: { value: occ },
      occCount: { value: 0 },
      hasRing: { value: 0 },
      ringCenter: { value: new THREE.Vector3() },
      ringNormal: { value: new THREE.Vector3(0, 1, 0) },
      ringRadii: { value: new THREE.Vector2(1, 2) },
      ringMap: { value: opts.map },
    },
    vertexShader: BODY_VERT,
    fragmentShader: BODY_FRAG,
    transparent: opts.mode === 2,
    depthWrite: opts.mode !== 2,
  });
  return mat;
}

const RING_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D map;
uniform float ambient;
uniform vec3 planetPos;
uniform float planetRadius;
uniform vec3 sunPos;
uniform vec2 radii;
varying vec3 vN;
varying vec3 vP;
varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(vP - planetPos);
  float u = (r - radii.x) / (radii.y - radii.x);
  if (u < 0.0 || u > 1.0) discard;
  vec4 tex = texture2D(map, vec2(u, 0.5));
  vec3 sd = normalize(sunPos - vP);
  // planet shadow on the rings (ray-sphere test)
  vec3 oc = vP - planetPos;
  float b = dot(oc, sd);
  float c = dot(oc, oc) - planetRadius * planetRadius;
  float shadow = (b < 0.0 && b * b - c > 0.0) ? 0.08 : 1.0;
  vec3 N = normalize(vN);
  vec3 V = normalize(-vP);
  float litSide = sign(dot(N, sd)) * sign(dot(N, V));
  float k = litSide > 0.0 ? 1.0 : 0.45;
  float light = max(abs(dot(N, sd)), 0.25);
  vec3 col = tex.rgb * (ambient + shadow * k * (0.55 + 0.45 * light));
  gl_FragColor = vec4(col, tex.a * 0.95);
  #include <colorspace_fragment>
}
`;

export function makeRingMaterial(map: THREE.Texture, inner: number, outer: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: map },
      ambient: shared.ambient,
      sunPos: shared.sunPos,
      planetPos: { value: new THREE.Vector3() },
      planetRadius: { value: 60268 },
      radii: { value: new THREE.Vector2(inner, outer) },
    },
    vertexShader: BODY_VERT,
    fragmentShader: RING_FRAG,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
}

// Screen-space point markers (always visible dots for bodies too small to see)
export function makeMarkerMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { pixelRatio: { value: 1 } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float size;
      attribute vec4 color4;
      varying vec4 vColor;
      uniform float pixelRatio;
      void main() {
        vColor = color4;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = size * pixelRatio;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec4 vColor;
      void main() {
        #include <logdepthbuf_fragment>
        vec2 d = gl_PointCoord - 0.5;
        float r = length(d) * 2.0;
        if (r > 1.0) discard;
        float ring = smoothstep(1.0, 0.75, r) * (0.55 + 0.45 * smoothstep(0.35, 0.75, r));
        gl_FragColor = vec4(vColor.rgb, vColor.a * ring);
      }`,
    transparent: true,
    depthWrite: false,
  });
}

// Star field points (sky scene)
export function makeStarMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { pixelRatio: { value: 1 }, brightness: { value: 1 }, fovScale: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float mag;
      attribute vec3 scolor;
      varying vec3 vColor;
      varying float vAlpha;
      uniform float pixelRatio;
      uniform float brightness;
      uniform float fovScale;
      void main() {
        vColor = scolor;
        float m = mag - 2.5 * log(fovScale) / log(10.0) * 0.6; // zooming in reveals fainter stars
        float b = pow(10.0, -0.4 * (m - 1.0));
        vAlpha = clamp(b * 1.6, 0.06, 1.0) * brightness;
        gl_PointSize = clamp(1.4 + 2.6 * sqrt(b), 1.3, 7.0) * pixelRatio;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = length(d) * 2.0;
        float a = exp(-r * r * 4.0);
        gl_FragColor = vec4(vColor, a * vAlpha);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

// Milky Way background: texture is in galactic coordinates; we convert per-pixel.
export function makeMilkyWayMaterial(map: THREE.Texture, eclToGal: THREE.Matrix3) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, eclToGal: { value: eclToGal }, brightness: { value: 0.7 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform mat3 eclToGal;
      uniform float brightness;
      varying vec3 vDir;
      void main() {
        // three (x,y,z) -> ecliptic (x, -z, y)
        vec3 e = normalize(vec3(vDir.x, -vDir.z, vDir.y));
        vec3 g = eclToGal * e;
        float l = atan(g.y, g.x);
        float b = asin(clamp(g.z, -1.0, 1.0));
        float u = fract(0.5 - l / 6.28318530718);
        float v = 0.5 - b / 3.14159265359;
        vec3 c = texture2D(map, vec2(u, v)).rgb;
        gl_FragColor = vec4(c * brightness, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
}
