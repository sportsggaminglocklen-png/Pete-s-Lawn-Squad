// The player model: one skinned mesh per athlete, one shader for skin, cloth, helmet and cleats.
import * as THREE from 'three';

export const Kind = { SKIN: 0, JERSEY: 1, PANTS: 2, SOCK: 3, SHOE: 4, GLOVE: 5, HELMET: 6, LINER: 7, MASK: 8, STRAP: 9, EYE: 10, BELT: 11, HEADSKIN: 12 };
export const models = {};
export let info;
const skins = [];
let noise;
const DARK = new THREE.Color(0x101114);

/** Smooth tiling noise, shared by cloth folds, grass and concrete. */
export function noiseTexture(size = 256, octaves = [4, 8, 16, 32], seed = 7) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const v = new Float32Array(size * size);
  octaves.forEach((n, o) => {
    const g = Array.from({ length: n * n }, rnd), amp = .5 ** o;
    for (let y = 0; y < size; ++y) for (let x = 0; x < size; ++x) {
      const fx = x / size * n, fy = y / size * n, ix = fx | 0, iy = fy | 0;
      const e = t => t * t * (3 - 2 * t), tx = e(fx - ix), ty = e(fy - iy), at = (a, b) => g[(b % n) * n + a % n];
      v[y * size + x] += amp * ((at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty);
    }
  });
  let lo = 1e9, hi = -1e9; for (const a of v) { lo = Math.min(lo, a); hi = Math.max(hi, a); }
  const d = new Uint8Array(size * size * 4);
  for (let k = 0; k < v.length; ++k) d.fill((v[k] - lo) / (hi - lo) * 255, k * 4, k * 4 + 4);
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export async function loadCharacters(url, progress) {
  info = await fetch(url + 'character.json').then(r => r.json());
  noise = noiseTexture();
  const loader = new THREE.TextureLoader();
  await Promise.all([
    ...Object.entries(info.builds).map(async ([name, b]) => {
      const raw = await fetch(url + `player_${name}.bin`).then(r => r.arrayBuffer()), v = b.verts, g = new THREE.BufferGeometry();
      let at = 0;
      const take = (C, n) => { const a = new C(raw, at, n); at = (at + a.byteLength + 3) & ~3; return a; };
      const put = (key, C, n, norm) => g.setAttribute(key, new THREE.BufferAttribute(take(C, v * n), n, norm));
      put('position', Float32Array, 3); put('normal', Int16Array, 3, true); put('uv', Float32Array, 2);
      put('skinIndex', Uint8Array, 4); put('skinWeight', Uint8Array, 4, true); put('kind', Uint8Array, 1);
      g.setIndex(new THREE.BufferAttribute(take(Uint32Array, b.lods.at(-1)[0] + b.lods.at(-1)[1]), 1));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.6);
      models[name] = { geometry: g, ...b }; progress();
    }),
    ...['dark', 'brown', 'light'].map(async (n, k) => { const t = await loader.loadAsync(url + `skin_${n}.jpg`); t.colorSpace = THREE.SRGBColorSpace; t.flipY = true; t.anisotropy = 4; skins[k] = t; progress(); }),
  ]);
}

const shared = { roughness: .7, metalness: 0, side: THREE.DoubleSide };
const vertexHead = `
attribute float kind; varying vec3 vRest; varying vec3 vRestN; varying vec2 vSkinUv; flat out int vKind;`;
const fragmentHead = `
varying vec3 vRest; varying vec3 vRestN; varying vec2 vSkinUv; flat in int vKind;
uniform vec3 uCol[13]; uniform float uRough[13];
uniform sampler2D uSkin, uPrint, uNoise, uLogo; uniform vec3 uSkinTint, uTrim, uTrim2, uStripe, uSleeve;
uniform vec4 uBody;    // waist, shoulder, knee, ankle heights
uniform vec4 uLeg;     // hip x, knee x, elbow x, sleeve style
uniform vec4 uHelmet;  // centre y, centre z, hair, unused
float gFold; float gRough; float gSheen;
vec4 printed(vec2 p, vec4 box, vec2 a, vec2 b) {
  vec2 q = (p - box.xy) / box.zw + .5;
  if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) return vec4(0.);
  return texture2D(uPrint, mix(a, b, q));
}
vec3 dress() {
  int k = vKind; vec3 c = uCol[k]; vec3 p = vRest; float side = abs(p.x);
  gRough = uRough[k]; gFold = 0.; gSheen = 0.;
  if (k == 0 || k == 12) {
    c = texture2D(uSkin, vSkinUv).rgb * uSkinTint;
    if (k == 12 && uHelmet.z > 0.) {   // people without helmets have hair
      if (uHelmet.z > 1.5) { c = mix(c, uCol[6], step(uHelmet.x + .035 - (p.z - uHelmet.y) * .12, p.y)); }
      else { float line = uHelmet.x + .015 + max(0., p.z - uHelmet.y) * .55;
      c = mix(c, uCol[7], smoothstep(line, line + .012, p.y + texture2D(uNoise, p.xz * 6.).r * .02)); }
    }
    if (k == 0 && uLeg.w > .5 && side > uLeg.z * (uLeg.w > 1.5 ? 1.02 : .6)) { c = uSleeve; gRough = .8; gFold = .3; }
  } else if (k == 1) {
    gFold = 1.;
    float w = uBody.x, s = uBody.y;
    if (side < .22) {
      vec4 t;
      if (vRestN.z > .0) t = printed(p.xy, vec4(0., w + .215, .32, .24), vec2(0., .25), vec2(1., 1.));
      else { t = printed(vec2(-p.x, p.y), vec4(0., w + .145, .36, .27), vec2(0., .25), vec2(1., 1.)); vec4 n = printed(vec2(-p.x, p.y), vec4(0., s - .040, .34, .080), vec2(0.), vec2(1., .25)); t = mix(t, n, n.a); }
      c = mix(c, t.rgb, t.a);
    }
    if (uHelmet.w > .5) c = mix(vec3(.9), vec3(.03), step(.5, fract(p.x * 11.)));  // officials
    // Sleeve band
    float arm = side - uLeg.z; float band = smoothstep(.004, .0, abs(arm + .075) - .011); c = mix(c, uTrim, band * step(.2, side));
    float band2 = smoothstep(.004, .0, abs(arm + .042) - .009); c = mix(c, uTrim2, band2 * step(.2, side));
  } else if (k == 2) {
    gFold = .75;
    float t = clamp((uBody.x - .15 - p.y) / (uBody.x - .15 - uBody.z), 0., 1.), cx = mix(uLeg.x, uLeg.y, t);
    float a = atan(p.z, side - cx - .0);
    float ww = mix(.30, .42, t);
    c = mix(c, uStripe, smoothstep(.05, .0, abs(a) - ww));
    c = mix(c, uTrim2, smoothstep(.05, .0, abs(a) - ww * .42));
    gSheen = .25;
  } else if (k == 3) {
    gFold = .15; float y = p.y - uBody.w; c = mix(c, uTrim2, smoothstep(.004, 0., abs(y - .25) - .012)); c = mix(vec3(.80), c, smoothstep(.055, .06, y));
  } else if (k == 4) {
    float out_ = p.z - .02, lum = dot(c, vec3(.33));
    vec3 ink = lum > .4 ? vec3(.05) : vec3(.8);
    // Laced tongue, side flash, heel counter, moulded plate and studs.
    if (vRestN.y > .35 && out_ > .0 && out_ < .11) { c = mix(c, ink, .85 * smoothstep(.45, .3, abs(fract(out_ * 62.) - .5))); gRough = .8; }
    if (abs(vRestN.y) < .8) { c = mix(c, uTrim, smoothstep(.004, 0., abs(p.y - .045 - out_ * .42) - .008) * step(-.02, out_) * step(out_, .10)); c = mix(c, uTrim, step(out_, -.055) * step(.03, p.y) * step(p.y, .07)); }
    if (p.y < .020) c = lum > .4 ? vec3(.12) : vec3(.75);
    if (p.y > .088) { c = ink; gRough = .9; }
  } else if (k == 6) {
    float a = abs(p.x);
    c = mix(c, uTrim, smoothstep(.0025, 0., a - .026)); c = mix(c, uTrim2, smoothstep(.0025, 0., a - .012));
    vec2 q = vec2(sign(p.x) * -(p.z - uHelmet.y + .018), p.y - uHelmet.x - .022) / .115 + .5;
    if (q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1. && a > .06) { vec4 l = texture2D(uLogo, q); c = mix(c, l.rgb, l.a); }
  } else if (k == 11) { c = mix(c, vec3(.05), step(abs(p.x), .028) * step(0., p.z)); }
  return c;
}
float foldHeight() {
  // Folds hang down the body, tighter where cloth is stretched over the pads.
  vec3 n = abs(vRestN); vec2 a = vRest.xy * vec2(2.6, 1.1), b = vRest.zy * vec2(2.6, 1.1) + .37;
  float h = mix(texture2D(uNoise, b).r, texture2D(uNoise, a).r, n.z / (n.x + n.z + .001));
  float f = mix(texture2D(uNoise, b * 5.).r, texture2D(uNoise, a * 5.).r, n.z / (n.x + n.z + .001));
  return (h * .022 + f * .0022) * gFold;
}`;

export function dressMaterial(uniforms) {
  const m = new THREE.MeshStandardMaterial(shared);
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + vertexHead)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest = position; vRestN = normal; vSkinUv = uv; vKind = int(kind + .5);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + fragmentHead)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = dress();')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', `
        if (gFold > 0.) {
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); float h = foldHeight();
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
          vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
          float fade = 1. / (1. + dot(vViewPosition, vViewPosition) * .0012);
          normal = normalize(abs(det) * normal - g * fade);
        }`);
  };
  m.customProgramCacheKey = () => 'athlete';
  return m;
}

/** Number and name, drawn once per player. */
export function printTexture(number, name, ink, edge) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'miter'; g.miterLimit = 3;
  const text = String(number);
  g.font = '900 236px "Saira Condensed", "Arial Narrow", Arial, sans-serif';
  const w = g.measureText(text).width, sx = Math.min(1.25, 214 / w);
  g.save(); g.translate(128, 178); g.scale(sx, 1);
  g.strokeStyle = edge; g.lineWidth = 18; g.strokeText(text, 0, 0); g.fillStyle = ink; g.fillText(text, 0, 0); g.restore();
  g.font = '700 54px "Saira Condensed", "Arial Narrow", Arial, sans-serif';
  const nw = g.measureText(name).width; g.save(); g.translate(128, 246); g.scale(Math.min(1.1, 240 / nw), 1); g.fillStyle = ink; g.fillText(name, 0, 0); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

const col = c => c?.isColor ? c : new THREE.Color(c);
/** kit: jersey, pants, helmet, mask, sock, shoe, glove, trim, trim2, stripe, ink, edge, logo */
export function uniformsFor(build, kit, who) {
  const b = info.builds[build], j = b.joints, B = n => j[info.bones.indexOf(n)];
  const c = Array.from({ length: 13 }, () => new THREE.Color(1, 1, 1)), set = (k, v) => c[k].copy(col(v));
  set(1, kit.jersey); set(2, kit.pants); set(3, kit.sock); set(4, who.shoe || kit.shoe || '#e9ebee'); set(5, who.glove || kit.glove || '#f2f2f2'); set(6, kit.helmet); set(7, kit.hair || DARK); set(8, kit.mask); set(9, '#e6e6e6'); set(10, '#3a2d26'); set(11, kit.belt || '#16171a');
  const tint = who.tint || 1;
  return {
    uCol: { value: c }, uRough: { value: [.55, .72, .55, .85, .45, .6, .16, .9, .35, .7, .15, .5, .55] },
    uSkin: { value: skins[who.skin ?? 0] }, uSkinTint: { value: new THREE.Color(tint, tint, tint) },
    uPrint: { value: who.print }, uNoise: { value: noise }, uLogo: { value: kit.logo },
    uTrim: { value: col(kit.trim) }, uTrim2: { value: col(kit.trim2) }, uStripe: { value: col(kit.stripe) }, uSleeve: { value: col(who.sleeveColor || kit.sleeve || '#f0f0f0') },
    uBody: { value: new THREE.Vector4(b.waist, b.shoulder, b.knee, b.ankle) },
    uLeg: { value: new THREE.Vector4(B('thighL')[0], B('shinL')[0], b.elbowX, who.sleeve || 0) },
    uHelmet: { value: new THREE.Vector4(b.helmet.center[1], b.helmet.center[2], who.bare || 0, who.official ? 1 : 0) },
  };
}

/** A three.js skeleton whose matrices are written directly by the motion system. */
class Rig extends THREE.Skeleton {
  constructor() { super(Array.from({ length: 28 }, () => new THREE.Bone())); this.computeBoneTexture(); }
  update() { this.boneTexture.needsUpdate = true; }
}

export class Athlete {
  constructor(build, uniforms, { bare = false } = {}) {
    const m = models[build], g = new THREE.BufferGeometry();
    for (const k in m.geometry.attributes) g.setAttribute(k, m.geometry.attributes[k]);
    g.setIndex(m.geometry.index); g.boundingSphere = m.geometry.boundingSphere;
    this.lod = 1; this.rig = new Rig(); this.uniforms = uniforms;
    const mesh = this.mesh = new THREE.SkinnedMesh(g, dressMaterial(uniforms));
    mesh.bindMode = 'detached'; mesh.bind(this.rig, new THREE.Matrix4()); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
    const range = l => bare ? g.setDrawRange(0, m.helmetStart) : g.setDrawRange(...m.lods[l]);
    mesh.onBeforeRender = () => range(this.lod);
    mesh.onBeforeShadow = () => range(2);
    range(1);
  }
}
