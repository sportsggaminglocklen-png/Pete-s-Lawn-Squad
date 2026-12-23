// Everything that is not a player: turf and paint, the bowl, crowd, lights, screens and sideline furniture.
// Three.js world: metres, Y up. The offence attacks -Z; the right-hand sideline is +X.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Athlete, noiseTexture, uniformsFor, info, printTexture } from './character.js';
import { Body, STANCES } from './motion.js';
import { drawMark, markTexture } from './teams.js';

export const GOAL = 45.72, END = 54.864, SIDE = 24.384, APRON_X = SIDE + 10.973, APRON_Z = END + 10.973;
const FONT = '"Saira Condensed", "Arial Narrow", Arial, sans-serif';
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, roughness = .7, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const box = (w, h, d, x, y, z, ry = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (ry) g.rotateY(ry); return g.translate(x, y, z); };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const srgb = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

// ---- Turf ---------------------------------------------------------------------------------------------------

function grassTextures() {
  const n = 512, [c, g] = canvas(n, n);
  g.fillStyle = '#7d7d7d'; g.fillRect(0, 0, n, n);
  let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 15000; ++i) {
    const x = r() * n, y = r() * n, a = r() * 6.28, l = 6 + r() * 12, v = 70 + r() * 150 * (.35 + .65 * i / 15000);
    g.strokeStyle = `rgb(${v * 1.04},${v},${v * .86})`; g.lineWidth = .8 + r() * 1.1;
    for (const ox of [0, n, -n]) for (const oy of [0, n, -n]) if (x + ox > -20 && x + ox < n + 20 && y + oy > -20 && y + oy < n + 20) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke(); }
  }
  const d = g.getImageData(0, 0, n, n).data, [c2, g2] = canvas(n, n), o = g2.createImageData(n, n), h = (x, y) => d[(((y + n) % n) * n + (x + n) % n) * 4];
  for (let y = 0; y < n; ++y) for (let x = 0; x < n; ++x) {
    const k = (y * n + x) * 4; o.data[k] = 128 + (h(x - 1, y) - h(x + 1, y)) * .5; o.data[k + 1] = 128 + (h(x, y + 1) - h(x, y - 1)) * .5; o.data[k + 2] = 230; o.data[k + 3] = 255;
  }
  g2.putImageData(o, 0, 0);
  const color = new THREE.CanvasTexture(c), normal = new THREE.CanvasTexture(c2);
  for (const t of [color, normal]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; }
  return { color, normal };
}

/** Grass, or paint sprayed on grass. Both use the same blades so paint sits in the turf rather than on it. */
function turfMaterial(tex, macro, paint) {
  const m = new THREE.MeshStandardMaterial({ roughness: .95, metalness: 0, transparent: !!paint, vertexColors: paint === 'flat', map: paint === 'image' ? new THREE.Texture() : null, normalMap: null });
  if (paint) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; m.depthWrite = false; }
  m.onBeforeCompile = s => {
    s.uniforms.uBlade = { value: tex.color }; s.uniforms.uBladeN = { value: tex.normal }; s.uniforms.uMacro = { value: macro };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vW = (modelMatrix * vec4(position, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; uniform sampler2D uBlade, uBladeN, uMacro;
      float blades() { return mix(texture2D(uBlade, vW.xz * .62).r, texture2D(uBlade, vW.zx * vec2(.21, -.21) + .3).r, .4); }`)
      .replace('#include <color_fragment>', paint ? `#include <color_fragment>
        float b = blades(), wear = texture2D(uMacro, vW.xz * .043).r * .6 + texture2D(uMacro, vW.xz * .31).r * .4;
        diffuseColor.rgb *= .40 + .42 * b;
        diffuseColor.a *= smoothstep(.10, .34, b + (1. - wear) * .30) * .96;` : `
        float b = blades(), big = texture2D(uMacro, vW.xz * .011).r, mid = texture2D(uMacro, vW.zx * .09).r;
        bool in_ = abs(vW.x) < ${SIDE.toFixed(3)} && abs(vW.z) < ${END.toFixed(3)};
        float band = smoothstep(-.02, .02, sin(vW.z * 3.14159265 / 4.572));   // mown every five yards
        vec3 dark = vec3(.026, .068, .020), light = vec3(.062, .124, .033);
        vec3 c = mix(dark, light, in_ ? .10 + .80 * band : .0);
        c = mix(c, vec3(.105, .135, .042), smoothstep(.55, .95, mid) * .35 * (in_ ? 1. : .3));
        float mudd = exp(-vW.x * vW.x / 22.) * smoothstep(.45, .8, big * .5 + mid * .5) * (in_ ? .45 : 0.);
        c = mix(c, vec3(.10, .088, .045), mudd);
        float g2 = texture2D(uBlade, vW.zx * .17 + .1).r;
        diffuseColor.rgb = c * (.16 + 1.7 * b) * (.72 + .5 * g2) * (.86 + .28 * big);`)
      .replace('#include <normal_fragment_maps>', `
        vec3 bn = texture2D(uBladeN, vW.xz * .62).xyz * 2. - 1.;
        float near = 1. / (1. + dot(vViewPosition, vViewPosition) * .002);
        normal = normalize(normal + (viewMatrix * vec4(bn.x, 0., bn.y, 0.)).xyz * .9 * near);`);
  };
  m.customProgramCacheKey = () => 'turf' + (paint || '');
  return m;
}

const flat = (x0, z0, x1, z1, y) => { const g = new THREE.PlaneGeometry(Math.abs(x1 - x0), Math.abs(z1 - z0)); return g.rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2); };

function buildField(scene, core, home, away) {
  const tex = grassTextures(), macro = noiseTexture(256, [3, 7, 15, 31, 62], 21);
  const ground = new THREE.Mesh(flat(-APRON_X - 1, -APRON_Z - 1, APRON_X + 1, APRON_Z + 1, 0), turfMaterial(tex, macro)); ground.receiveShadow = true; scene.add(ground);
  const lines = [];
  for (const r of core.layout()) {
    if (r.paint < 3) continue; // turf bands come from the grass shader
    const end = r.paint === 3 || r.paint === 4, c = new THREE.Color(end ? home.ends : '#f4f5f2');
    const g = flat(r.y0 / 100, -r.x0 / 100, r.y1 / 100, -r.x1 / 100, end ? .004 : .008), n = g.attributes.position.count;
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => c.toArray()[i % 3]), 3)); lines.push(g);
  }
  const paint = new THREE.Mesh(mergeGeometries(lines), turfMaterial(tex, macro, 'flat')); paint.receiveShadow = true; paint.renderOrder = 1; scene.add(paint);

  const decal = (c, w, h, x, z, spin) => {
    const m = turfMaterial(tex, macro, 'image'); m.map = srgb(c);
    const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2).rotateY(spin), m); q.position.set(x, .010, z); q.receiveShadow = true; q.renderOrder = 2; scene.add(q);
  };
  // Numerals: 6 feet tall, tops 9 yards from the sideline, with arrows toward the nearer goal line.
  for (let yd = -40; yd <= 40; yd += 10) for (const side of [-1, 1]) {
    const [c, g] = canvas(512, 192), n = 50 - Math.abs(yd); g.fillStyle = '#f4f5f2'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = `900 236px ${FONT}`;
    [...String(n)].forEach((ch, k) => { g.save(); g.translate(256 + (k ? 74 : -74), 178); g.scale(.95, 1); g.fillText(ch, 0, 0); g.restore(); });
    const toward = Math.sign(yd) * side; // reader's right is downfield on the right-hand sideline... mirrored on the left
    if (yd) { g.beginPath(); const x = 256 + toward * 178; g.moveTo(x, 62); g.lineTo(x, 104); g.lineTo(x + toward * 44, 83); g.fill(); }
    decal(c, 5.4, 2.03, side * (SIDE - 9.6 * .9144 - .9144), -yd * .9144, side > 0 ? Math.PI / 2 * 1 : -Math.PI / 2);
  }
  for (const [t, z, spin] of [[home, -(GOAL + END) / 2, 0], [home, (GOAL + END) / 2, Math.PI]]) {
    const [c, g] = canvas(2048, 384), word = (z < 0 ? t.name : t.city).toUpperCase(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'miter'; g.miterLimit = 3;
    g.font = `900 400px ${FONT}`; const w = g.measureText(word).width; g.translate(1024, 218); g.scale(Math.min(1.9, 1500 / w), 1);
    g.lineWidth = 26; g.strokeStyle = t.home.trim; g.strokeText(word, 0, 0); g.fillStyle = '#f4f5f2'; g.fillText(word, 0, 0);
    decal(c, 40, 7.5, 0, z, spin);
    for (const x of [-20.6, 20.6]) { const [m, k] = canvas(256, 256); drawMark(k, t, 256); decal(m, 5, 5, x, z, spin); }
  }
  const [c, g] = canvas(1024, 1024); g.translate(30, 30); drawMark(g, home, 964); decal(c, 14, 14, 0, 0, 0);
}

// ---- Bowl ---------------------------------------------------------------------------------------------------

const R = 13, HX = APRON_X + .4, HZ = APRON_Z + .4;
/** A walk around the stand's front rail, sampled evenly; d moves outward. */
function rail(step) {
  const out = [], sx = HX - R, sz = HZ - R;
  const straight = (x0, z0, x1, z1, nx, nz) => { const l = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(l / step)); for (let i = 0; i < n; ++i) out.push([x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n, nx, nz, 0]); };
  const corner = (cx, cz, a) => { const n = Math.max(3, Math.round(R * 1.57 / step)); for (let i = 0; i < n; ++i) { const t = a + i / n * Math.PI / 2; out.push([cx + Math.cos(t) * R, cz + Math.sin(t) * R, Math.cos(t), Math.sin(t), 1]); } };
  straight(HX, -sz, HX, sz, 1, 0); corner(sx, sz, 0); straight(sx, HZ, -sx, HZ, 0, 1); corner(-sx, sz, Math.PI / 2);
  straight(-HX, sz, -HX, -sz, -1, 0); corner(-sx, -sz, Math.PI); straight(-sx, -HZ, sx, -HZ, 0, -1); corner(sx, -sz, Math.PI * 1.5);
  return out;
}
const at = (p, d) => [p[0] + p[2] * d, p[1] + p[3] * d];
const open = p => p[3] !== 0 && Math.abs(p[0]) < 23 && Math.abs(p[1]) > HZ - 1; // the upper deck leaves the ends open

/** Sweeps a profile of [d, y, colour] around the rail, flat shaded. uv.x runs along the rail in metres. */
function sweep(points, profile, skip) {
  const pos = [], nor = [], col = [], uv = []; let run = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!(skip && (skip(p) || skip(q)))) for (let k = 0; k + 1 < profile.length; ++k) {
      const [d0, y0] = profile[k], [d1, y1, c] = profile[k + 1]; if (!c) continue;
      const [ax, az] = at(p, d0), [bx, bz] = at(q, d0), [cx, cz] = at(q, d1), [ex, ez] = at(p, d1);
      const l = Math.hypot(d1 - d0, y1 - y0) || 1, ny = (d1 - d0) / l, nd = -(y1 - y0) / l;
      const quad = [[ax, y0, az, p, run, 0], [ex, y1, ez, p, run, 1], [cx, y1, cz, q, run + len, 1], [ax, y0, az, p, run, 0], [cx, y1, cz, q, run + len, 1], [bx, y0, bz, q, run + len, 0]];
      for (const [x, y, z, n, u, v] of quad) { pos.push(x, y, z); nor.push(n[2] * nd, ny, n[3] * nd); col.push(c.r, c.g, c.b); uv.push(u, v); }
    }
    run += len;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
const LOWER = { d: .9, y: 1.7, rows: 30, tread: .84, rise: .40 }, UPPER = { d: 19.5, y: 18.4, rows: 26, tread: .84, rise: .56 };

function buildBowl(scene, home) {
  const pts = rail(3), C = h => new THREE.Color(h), concrete = C('#6d7076'), dark = C('#24262b'), seat = C(home.colors[1]).lerp(C('#30343c'), .35);
  const steps = o => { const p = []; for (let r = 0; r < o.rows; ++r) { const d = o.d + r * o.tread, y = o.y + r * o.rise; p.push([d, y + (r ? 0 : 0)], [d + o.tread, y, concrete], [d + o.tread, y + o.rise, seat]); } return p; };
  const top = o => [o.d + o.rows * o.tread, o.y + o.rows * o.rise];
  const [ld, ly] = top(LOWER), [ud, uy] = top(UPPER);
  const lower = [[0, 0], [0, 1.45, dark], [0, LOWER.y, concrete], ...steps(LOWER), [ld, ly + 2.4, dark], [ld + 7, ly + 2.4, dark]];
  const upper = [[ld + 7, UPPER.y - 2.4], [UPPER.d - .5, UPPER.y - 1.9, dark], [UPPER.d - .5, UPPER.y + .35, dark], [UPPER.d, UPPER.y, concrete], ...steps(UPPER), [ud, uy + 5.6, dark]];
  const roof = [[ud + 1.5, uy + 5.4], [ud - 15, uy + 8.6, C('#3a3e46')], [ud - 15, uy + 9.6, C('#c9ccd2')], [ud + 1.5, uy + 6.6, C('#50555e')]];
  const g = mergeGeometries([sweep(pts, lower), sweep(pts, upper, open), sweep(pts, roof, open)]);
  const stand = mat(0xffffff, .8, 0, { vertexColors: true, side: THREE.DoubleSide });
  stand.onBeforeCompile = s => { // seat backs along every riser, with the aisles left bare
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 uv1_; varying vec2 vSeat; varying float vUp;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vSeat = uv1_; vUp = normal.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vSeat; varying float vUp;').replace('#include <color_fragment>', `#include <color_fragment>
      if (abs(vUp) < .1 && vSeat.y >= 0.) { float q = fract(vSeat.x / .56), w = max(fwidth(vSeat.x / .56), .001); float gap = clamp((smoothstep(.07 + w, .07, q) + smoothstep(.93 - w, .93, q)), 0., 1.) * clamp(1.2 - w, 0., 1.); diffuseColor.rgb *= mix(1.7, .35, gap) * (.55 + .6 * vSeat.y); }`);
  };
  g.setAttribute('uv1_', g.attributes.uv);
  const bowl = new THREE.Mesh(g, stand); scene.add(bowl);
  // Trusses hold the roof up; portals break up the lower deck.
  const steel = [], holes = [];
  pts.forEach((p, i) => {
    if (i % 5 === 0 && !open(p)) { const [x, z] = at(p, ud + .8), a = Math.atan2(p[2], p[3]); steel.push(box(.5, 7, .5, x, uy + 3, z, a)); const [x2, z2] = at(p, ud - 7), t = new THREE.BoxGeometry(.18, .35, 16).rotateX(-.19).rotateY(a).translate(x2, uy + 6.8, z2); steel.push(t); }
    if (i % 9 === 4 && !p[4]) { const [x, z] = at(p, ld + .1), a = Math.atan2(p[2], p[3]); holes.push(box(3, 2.1, .3, x, ly + 1.1, z, a)); }
  });
  scene.add(new THREE.Mesh(mergeGeometries(steel), mat('#aeb3bb', .45, .6)));
  scene.add(new THREE.Mesh(mergeGeometries(holes), new THREE.MeshBasicMaterial({ color: new THREE.Color('#15171c') })));
  return { ud, uy, ld, ly };
}

/** Light banks along the front edge of the roof. */
function buildLights(scene, { ud, uy }) {
  const lamps = [], frames = [];
  for (const p of rail(2.6)) {
    if (open(p) || p[4]) continue;
    const [x, z] = at(p, ud - 15.2), a = Math.atan2(p[2], p[3]);
    frames.push(box(2.3, 1.5, .25, x, uy + 9.4, z, a));
    for (let r = 0; r < 2; ++r) for (let c = 0; c < 4; ++c) { const g = new THREE.CircleGeometry(.22, 10); g.rotateY(Math.PI).translate((c - 1.5) * .54, 9.05 + r * .62 + uy, -.15).rotateY(a); g.translate(x, 0, z); lamps.push(g); }
  }
  scene.add(new THREE.Mesh(mergeGeometries(frames), mat('#1a1c20', .6, .4)));
  scene.add(new THREE.Mesh(mergeGeometries(lamps), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 9.4, 10), side: THREE.DoubleSide, fog: false })));
  const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'varying vec3 d; void main(){ float h = normalize(d).y; vec3 c = mix(vec3(.060,.075,.12), vec3(.006,.010,.026), smoothstep(-.02,.55,h)); c += vec3(.10,.075,.05) * exp(-max(h,0.)*9.); gl_FragColor = vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }' }));
  scene.add(sky);
}

/** What the players' helmets reflect: a dark bowl with rows of floodlights over bright grass. */
export function reflections(renderer) {
  const s = new THREE.Scene(), add = (g, r, gr, b) => s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(r, gr, b), side: THREE.DoubleSide })));
  add(new THREE.SphereGeometry(50, 24, 12), .045, .055, .085); add(new THREE.CylinderGeometry(40, 30, 14, 24, 1, true).translate(0, 5, 0), .16, .155, .165); add(new THREE.CircleGeometry(30, 24).rotateX(-Math.PI / 2).translate(0, -2, 0), .05, .13, .035);
  for (const x of [-1, 1]) for (let z = -3; z <= 3; ++z) add(box(1, 1.6, 6, x * 26, 20, z * 7.6), 20, 20.5, 22);
  const p = new THREE.PMREMGenerator(renderer), t = p.fromScene(s, .015).texture; p.dispose(); return t;
}

// ---- Screens ------------------------------------------------------------------------------------------------

class Screens {
  constructor(scene, home, away, { ld, ly }) {
    this.home = home; this.away = away;
    [this.c, this.g] = canvas(1024, 384); this.t = srgb(this.c);
    const glow = t => new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(.95, .95, .95) });
    for (const s of [-1, 1]) {
      const z = s * (HZ + 19), m = new THREE.Mesh(new THREE.PlaneGeometry(32, 12), glow(this.t)); m.position.set(0, 22, z); m.rotation.y = s > 0 ? Math.PI : 0; scene.add(m);
      const parts = [box(33.4, 13.4, 1.2, 0, 22, z + s * .8)]; for (const x of [-13, 13]) parts.push(box(1.4, 18, 1.4, x, 7, z + s * 1.8)); for (let i = -2; i < 3; ++i) parts.push(box(.4, 13, .4, i * 7, 22, z + s * 2.2));
      scene.add(new THREE.Mesh(mergeGeometries(parts), mat('#1b1d22', .6, .5)));
    }
    // Ribbon boards.
    const [rc, g] = canvas(4096, 64); g.fillStyle = '#05070a'; g.fillRect(0, 0, 4096, 64); g.textBaseline = 'middle';
    const words = [[`${home.city.toUpperCase()} ${home.name.toUpperCase()}`, home.colors[0]], ['GRIDIRON 27', '#ffffff'], ['MAKE SOME NOISE', '#ffffff'], [`${home.name.toUpperCase()} FOOTBALL`, home.colors[0]]];
    for (let i = 0; i < 8; ++i) { const [w, c] = words[i % 4]; g.font = `900 50px ${FONT}`; g.fillStyle = c; g.fillText(w, i * 512 + 96, 35); g.save(); g.translate(i * 512 + 24, 6); drawMark(g, home, 52); g.restore(); }
    this.ribbon = srgb(rc); this.ribbon.wrapS = THREE.RepeatWrapping;
    const pts = rail(3), strip = (d, y0, y1, skip) => { const s = sweep(pts, [[d, y0], [d, y1, new THREE.Color(1, 1, 1)]], skip), uv = s.attributes.uv; for (let i = 0; i < uv.count; ++i) uv.setX(i, uv.getX(i) / 64); return s; };
    const ads = new THREE.Mesh(mergeGeometries([strip(-.06, .35, 1.35), strip(UPPER.d - .58, UPPER.y - 1.5, UPPER.y - .2, open)]), new THREE.MeshBasicMaterial({ map: this.ribbon, side: THREE.DoubleSide, color: new THREE.Color(.8, .8, .8) }));
    scene.add(ads);
  }
  draw(s) {
    const { g, home, away } = this, key = JSON.stringify(s); if (key === this.key) return; this.key = key;
    g.fillStyle = '#070a10'; g.fillRect(0, 0, 1024, 384);
    const side = (t, score, x, label) => {
      const w = 330, gr = g.createLinearGradient(x, 0, x, 384); gr.addColorStop(0, t.colors[1]); gr.addColorStop(1, '#070a10'); g.fillStyle = gr; g.fillRect(x, 0, w, 384);
      g.fillStyle = t.colors[0]; g.fillRect(x, 0, w, 10); g.save(); g.translate(x + 24, 40); drawMark(g, t, 110); g.restore();
      g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = `700 60px ${FONT}`; g.fillText(t.short, x + 152, 116); g.textAlign = 'center'; g.font = `900 210px ${FONT}`; g.fillText(score, x + w / 2, 350);
    };
    side(away, s.away, 0); side(home, s.home, 694); g.textAlign = 'center'; g.fillStyle = '#fff';
    if (s.flash) { g.fillStyle = home.colors[0]; g.fillRect(330, 0, 364, 384); g.fillStyle = '#fff'; g.font = `900 110px ${FONT}`; const w = g.measureText(s.flash).width; g.save(); g.translate(512, 230); g.scale(Math.min(1, 340 / w), 1); g.fillText(s.flash, 0, 0); g.restore(); }
    else { g.font = `900 130px ${FONT}`; g.fillText(s.clock, 512, 150); g.font = `700 60px ${FONT}`; g.fillStyle = '#c4cad4'; g.fillText(s.quarter, 512, 230); g.fillStyle = '#ffd34d'; g.fillText(s.down, 512, 320); }
    this.t.needsUpdate = true;
  }
}

// ---- Crowd --------------------------------------------------------------------------------------------------

const FAN = 12, POSES = ['sit', 'clap', 'cheer'];
/** Photographs twelve people in three poses and uses the pictures for the whole crowd. */
function crowdAtlas(renderer, home, away, env) {
  const W = 128, H = 256, target = new THREE.WebGLRenderTarget(W * FAN, H * 3, { samples: 4, colorSpace: THREE.NoColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, type: THREE.HalfFloatType });
  const s = new THREE.Scene(); s.environment = env; s.environmentIntensity = .9;
  const l = new THREE.DirectionalLight(0xfff6ea, 1.6); l.position.set(.5, 2, 2); s.add(l, new THREE.HemisphereLight(0xdfe8ff, 0x445544, 1.1));
  const shirts = [home.home.jersey, home.home.jersey, home.home.trim, home.home.jersey, '#f0f0ee', home.home.trim, home.home.jersey, '#3c4350', '#8a8f98', away.home.jersey, '#22242a', home.home.jersey], cam = new THREE.OrthographicCamera(-.52, .52, 2.12, .04, .1, 10); cam.position.set(0, 0, 4);
  const hair = ['#141210', '#2a1b12', '#5a3d22', '#0f0f10', '#8a6a3c', '#777'];
  const blank = printTexture('', '', '#fff', '#fff'), clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), tone = renderer.toneMapping, sh = renderer.shadowMap.enabled;
  renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = false; renderer.setRenderTarget(target); renderer.setClearColor(0, 0); renderer.clear(); renderer.autoClear = false;
  for (let f = 0; f < FAN; ++f) {
    const c = shirts[f], legs = ['#2a3346', '#1f2126', '#6d6252', '#39424f'][f % 4], build = f % 3 ? 'skill' : 'power';
    const kit = { jersey: c, pants: legs, helmet: f % 2 ? home.home.jersey : home.home.trim, trim: c, trim2: c, stripe: legs, sock: legs, mask: '#000', logo: blank, hair: hair[f % 6], belt: legs };
    const a = new Athlete(build, uniformsFor(build, kit, { bare: f % 3 === 1 ? 2 : 1, skin: [2, 0, 2, 1, 2, 0][f % 6], tint: .9 + (f % 5) * .06, print: blank, glove: ['#c99a7c', '#5a3a2a', '#c99a7c', '#6a4434'][f % 4], shoe: '#ddd', sleeve: f % 4 === 2 ? 2 : 0, sleeveColor: c }), { bare: true });
    const b = new Body(info, info.builds[build]); s.add(a.mesh);
    POSES.forEach((p, r) => {
      b.posture(STANCES[p]); b.place(V(0, 0, 0), (f % 5 - 2) * .22, a.rig.boneMatrices);
      renderer.setViewport(0, 0, W, H); target.viewport.set(f * W, r * H, W, H); target.scissor.set(f * W, r * H, W, H); target.scissorTest = true; renderer.setRenderTarget(target); renderer.render(s, cam);
    });
    s.remove(a.mesh); a.mesh.material.dispose(); a.rig.dispose();
  }
  target.viewport.set(0, 0, W * FAN, H * 3); target.scissorTest = false;
  renderer.setRenderTarget(null); renderer.autoClear = true; renderer.setClearColor(clear, alpha); renderer.toneMapping = tone; renderer.shadowMap.enabled = sh;
  return target.texture;
}

function buildCrowd(scene, atlas, density) {
  const seats = [], pts = rail(.56); let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (const [o, skip] of [[LOWER, null], [UPPER, open]]) for (let row = 0; row < o.rows; ++row) {
    const d = o.d + (row + .55) * o.tread, y = o.y + row * o.rise;
    pts.forEach((p, i) => {
      if (skip?.(p) || (skip && Math.abs(p[0]) < 26.5 && Math.abs(p[1]) > HZ - 3) || i % 26 < 2) return;
      const wide = p[4] ? 1 : density; // corners fan out, so keep them
      if (r() > .93 * wide * (o === UPPER ? 1 - row * .008 : 1)) return;
      const [x, z] = at(p, d); seats.push(x + (r() - .5) * .1, y, z + (r() - .5) * .1, r());
    });
  }
  const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1.04, 2.08).translate(0, 1.04, 0);
  g.index = q.index; g.attributes.position = q.attributes.position; g.attributes.uv = q.attributes.uv;
  g.setAttribute('seat', new THREE.InstancedBufferAttribute(new Float32Array(seats), 4)); g.instanceCount = seats.length / 4;
  const u = { map: { value: atlas }, time: { value: 0 }, noise: { value: .15 }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } };
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, fog: true,
    vertexShader: `attribute vec4 seat; uniform float time, noise; varying vec2 vUv; varying float vFlash, vShade;
      #include <fog_pars_vertex>
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        float id = seat.w, who = floor(hash(id * 91.7) * ${FAN}.);
        float mood = hash(id * 37.1 + floor(time * .6 + id * 9.)), wave = .5 + .5 * sin(seat.x * .08 + seat.z * .06 + time * .7);
        float up = step(mood, noise * (.6 + .8 * wave)), mid = step(mood, noise * 1.6 + .12);
        float pose = up > .5 ? 2. : mid > .5 ? 1. : 0.;
        vec3 at = seat.xyz; vec3 right = normalize(vec3(cameraPosition.z - at.z, 0., at.x - cameraPosition.x));
        vec3 p = position; if (mod(who + floor(id * 100.), 2.) > .5) p.x = -p.x;
        p.y += pose > .5 ? abs(sin(time * (5. + 3. * id) + id * 40.)) * .10 * pose * noise : 0.;
        vec4 mvPosition = viewMatrix * vec4(at + right * p.x + vec3(0., p.y - (pose < .5 ? .08 : 0.), 0.), 1.);
        gl_Position = projectionMatrix * mvPosition;
        vUv = vec2((who + uv.x) / ${FAN}., (pose + uv.y) / 3.);
        vFlash = step(.99965, hash(id * 13.3 + floor(time * 9.))) * step(.3, noise); vShade = .74 + .4 * hash(id * 5.);
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying float vFlash, vShade;
      #include <fog_pars_fragment>
      void main() { vec4 c = texture2D(map, vUv); if (c.a < .5) discard; gl_FragColor = vec4(c.rgb / c.a * .88 * vShade + vFlash * 6., 1.);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  m.frustumCulled = false; scene.add(m);
  return { uniforms: u, count: g.instanceCount };
}

// ---- Field furniture ----------------------------------------------------------------------------------------

function buildFurniture(scene, home) {
  const add = (parts, m, cast = true) => { const x = new THREE.Mesh(mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g)), m); x.castShadow = cast; x.receiveShadow = true; scene.add(x); return x; };
  const posts = [], pads = [], ribbons = [];
  for (const s of [-1, 1]) {
    const z = s * END, base = z + s * 2.0, r = .085;
    const neck = new THREE.CatmullRomCurve3([V(0, 0, base), V(0, 1.7, base), V(0, 2.5, base - s * .12), V(0, 2.95, base - s * .75), V(0, 3.05, z + s * .4), V(0, 3.05, z)], false, 'centripetal');
    posts.push(new THREE.TubeGeometry(neck, 40, .11, 14)); posts.push(new THREE.CylinderGeometry(r, r, 5.64, 14).rotateZ(Math.PI / 2).translate(0, 3.05, z));
    for (const x of [-2.82, 2.82]) { posts.push(new THREE.CylinderGeometry(.052, .06, 7.62, 12).translate(x, 3.05 + 3.81, z), new THREE.SphereGeometry(r, 12, 8).translate(x, 3.05, z)); ribbons.push(new THREE.PlaneGeometry(.07, 1).translate(x + .1, 10.1, z)); }
    pads.push(new THREE.CylinderGeometry(.34, .34, 1.85, 20).translate(0, .93, base));
  }
  add(posts, mat('#f6c614', .35, .05)); add(pads, mat(home.colors[1], .6)); add(ribbons, mat('#e8541d', .8, 0, { side: THREE.DoubleSide }));
  const pylons = []; for (const x of [-1, 1]) for (const z of [GOAL + .1, END + .1]) for (const s of [-1, 1]) pylons.push(box(.10, .46, .10, x * (SIDE + .05), .23, s * z));
  add(pylons, mat('#ff5a12', .7, 0, { emissive: '#ff4a08', emissiveIntensity: .12 }));

  const metal = [], seat = [], cooler = [], lid = [], cart = [], towel = [];
  for (const s of [-1, 1]) {
    for (let k = -3; k <= 3; ++k) {
      if (!k) continue; const x = s * (SIDE + 7.4), z = k * 5.4;
      seat.push(box(.42, .06, 4.8, x, .46, z), box(.05, .42, 4.8, x + s * .26, .82, z));
      for (const e of [-2.1, 0, 2.1]) metal.push(box(.40, .44, .06, x, .22, z + e), box(.05, .6, .06, x + s * .23, .7, z + e));
    }
    for (const z of [-19.5, -.4, .4, 19.5]) { cooler.push(new THREE.CylinderGeometry(.25, .22, .58, 16).translate(s * (SIDE + 7.6), 1.05, z)); lid.push(new THREE.CylinderGeometry(.26, .26, .08, 16).translate(s * (SIDE + 7.6), 1.38, z)); }
    for (const z of [-19.5, 0, 19.5]) { cart.push(box(.75, .06, 1.7, s * (SIDE + 7.6), .73, z)); for (const a of [-.7, .7]) metal.push(box(.6, .7, .05, s * (SIDE + 7.6), .35, z + a)); towel.push(box(.3, .10, .4, s * (SIDE + 7.6), .81, z + (z ? .55 : 0))); }
  }
  add(seat, mat('#c9ced6', .35, .75)); add(metal, mat('#7c828c', .4, .8)); add(cooler, mat('#f0741a', .5)); add(lid, mat('#f2f2f2', .5)); add(cart, mat('#2a2d33', .7)); add(towel, mat('#f4f4f4', .95));

  // Chains on the left sideline: two sticks ten yards apart, and the down marker.
  const stick = () => { const g = new THREE.Group(), a = new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, 2.2, 8).translate(0, 1.1, 0), mat('#ff6a14', .5)), b = new THREE.Mesh(new THREE.CircleGeometry(.17, 20).translate(0, 2.2, .02), mat('#ff6a14', .6, 0, { side: THREE.DoubleSide })); a.castShadow = true; g.add(a, b); scene.add(g); return g; };
  const [dc, dg] = canvas(64, 64), dt = srgb(dc);
  const down = stick(), rear = stick(), front = stick(); down.children[1].material = mat('#ffffff', .6, 0, { side: THREE.DoubleSide, map: dt }); down.children[1].geometry = new THREE.PlaneGeometry(.36, .36).translate(0, 2.2, .02);
  return {
    chains(los, first, n) {
      const x = -SIDE - 2.3; down.position.set(x + .5, 0, -los / 100); front.position.set(x, 0, -first / 100); rear.position.set(x, 0, -first / 100 + 9.144);
      for (const g of [down, rear, front]) g.rotation.y = Math.PI / 2;
      dg.fillStyle = '#14161a'; dg.fillRect(0, 0, 64, 64); dg.fillStyle = '#ff7a24'; dg.font = `900 58px ${FONT}`; dg.textAlign = 'center'; dg.fillText(n, 32, 52); dt.needsUpdate = true;
    },
  };
}

/** Reserves, coaches and officials: the real player model, standing about. */
function buildSideline(scene, squads, logo, full) {
  const people = [], blank = printTexture('', '', '#fff', '#fff');
  const add = (build, kit, who, pose, x, z, yaw, bare) => {
    const a = new Athlete(build, uniformsFor(build, kit, who), { bare }), b = new Body(info, info.builds[build]); a.lod = 2;
    const range = a.mesh.onBeforeRender; if (!bare) a.mesh.onBeforeRender = () => { a.lod = 1; range(); };
    b.clock = Math.random() * 9; scene.add(a.mesh);
    const p = { a, b, pose, at: V(x, 0, z), yaw, tick: 0 }; people.push(p); return p;
  };
  const coachKit = (t, k) => ({ jersey: k % 2 ? t.home.trim : t.home.jersey, pants: k % 3 ? '#b8a684' : '#23262c', helmet: t.home.jersey, trim: '#fff', trim2: t.home.jersey, stripe: k % 3 ? '#b8a684' : '#23262c', sock: '#222', mask: '#000', logo, hair: ['#1b1512', '#77716a', '#3a2718'][k % 3], shoe: '#eee', glove: ['#c79877', '#5b3a2a', '#c79877'][k % 3], belt: '#2a1d14' });
  squads.forEach(({ team, kit, men }, q) => {
    const s = q ? -1 : 1, face = -s * Math.PI / 2, n = full ? 13 : 6;
    for (let i = 0; i < n; ++i) {
      const m = men[(i * 5 + 3) % 22], z = (i - n / 2) * (full ? 3.1 : 5) + Math.sin(i * 7) * 1, seated = i % 4 === 1, num = (m.number + 13 * (i + 1)) % 89 + 1;
      const who = { ...m, print: printTexture(num, m.name, kit.ink, kit.edge) };
      add(['skill', 'line', 'power'][i % 3], kit, who, seated ? 'sit' : ['hips', 'relaxed', 'folded', 'clap'][i % 4], s * (SIDE + (seated ? 7.3 : 3.6 + (i * 37 % 10) / 9)), z, face + Math.sin(i * 3) * .3, false);
    }
    for (let k = 0; k < (full ? 4 : 2); ++k) add(k % 2 ? 'line' : 'power', coachKit(team, k), { bare: k === 2 ? 1 : 2, skin: [2, 0, 2][k % 3], print: blank }, ['folded', 'hips', 'point', 'relaxed'][k], s * (SIDE + 2.5), -7 + k * 5.2, face, true);
  });
  const ref = { jersey: '#fff', pants: '#17181b', helmet: '#fafafa', trim: '#111', trim2: '#111', stripe: '#17181b', sock: '#111', mask: '#000', logo, shoe: '#111', glove: '#c79877', hair: '#222' };
  const officials = [0, 1, 2].map(k => add('skill', { ...ref, glove: k === 1 ? '#5b3a2a' : '#c79877' }, { bare: 2, official: 1, skin: k === 1 ? 0 : 2, print: blank }, ['hips', 'relaxed', 'hips'][k], 0, 0, 0, true));
  let frame = 0;
  return {
    people,
    officials(los) { const z = -los / 100; [[-SIDE - .9, z, Math.PI / 2], [SIDE + .9, z, -Math.PI / 2], [0, Math.max(z - 32, -END - 1.4), 0]].forEach(([x, y, w], k) => { officials[k].at.set(x, 0, y); officials[k].yaw = w; }); },
    update(dt, excited) {
      // Half of them each frame is plenty.
      ++frame;
      people.forEach((p, i) => { p.b.clock += dt; if ((i + frame) % 2 && p.tick) return; ++p.tick; p.b.posture(STANCES[excited && i % 3 && p.pose !== 'sit' ? 'cheer' : p.pose]); p.b.place(p.at, p.yaw + Math.sin(p.b.clock * .4) * .12, p.a.rig.boneMatrices); });
    },
  };
}

export function buildStadium(renderer, scene, core, { home, away, homeKit, awayKit, homeMen, awayMen, quality, env }) {
  scene.fog = new THREE.FogExp2(0x1a2233, .0019);
  buildField(scene, core, home, away);
  const dims = buildBowl(scene, home); buildLights(scene, dims);
  const screens = new Screens(scene, home, away, dims);
  const crowd = buildCrowd(scene, crowdAtlas(renderer, home, away, env), quality.crowd);
  const furniture = buildFurniture(scene, home);
  const sideline = buildSideline(scene, [{ team: home, kit: homeKit, men: homeMen }, { team: away, kit: awayKit, men: awayMen }], homeKit.logo, quality.reserves);
  let excite = .15, want = .15;
  return {
    screens, furniture, sideline, crowd,
    cheer(level) { excite = Math.max(excite, level); },
    calm(level) { want = level; },
    update(dt, celebrating) {
      excite += (want - excite) * Math.min(1, dt * .5);
      crowd.uniforms.time.value += dt; crowd.uniforms.noise.value = excite;
      screens.ribbon.offset.x += dt * .02;
      sideline.update(dt, celebrating);
    },
  };
}
