import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Athlete, info, loadCharacters, printTexture, uniformsFor } from './character.js';
import { Act, Body, loadMotion } from './motion.js';
import { APRON_X, APRON_Z, SIDE, buildStadium, reflections } from './stadium.js';
import { loadCore, Phase, Result, TARGETS } from './core.js';
import { TEAMS, drawMark, markCanvas, markTexture, roster, teamById } from './teams.js';
import { Input } from './input.js';
import { Sound } from './audio.js';

const $ = id => document.getElementById(id), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a = 0, b = 1) => Math.min(Math.max(v, a), b), damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const phone = matchMedia('(pointer: coarse)').matches;

// ---- Settings ------------------------------------------------------------------------------------------------

const OPTIONS = {
  quality: ['Graphics', { auto: 'Automatic', high: 'High', medium: 'Medium', low: 'Low' }, 'auto'],
  camera: ['Camera', { behind: 'Behind the offense', sideline: 'Sideline broadcast' }, 'behind'],
  quarter: ['Quarter length', { 60: '1 minute', 180: '3 minutes', 300: '5 minutes' }, '180'],
  offense: ['Offense played by', { user: 'You', computer: 'Computer (watch)' }, 'user'],
  help: ['Receiver markers show who is open', { on: 'On', off: 'Off' }, 'on'],
  art: ['Show routes before the snap', { on: 'On', off: 'Off' }, 'on'],
  volume: ['Volume', null, '60'],
};
const settings = Object.fromEntries(Object.entries(OPTIONS).map(([k, o]) => [k, o[2]]));
Object.assign(settings, { home: 'irv', away: 'pmc' });
try {
  const saved = JSON.parse(localStorage.getItem('gridiron27') || '{}');
  for (const [k, o] of Object.entries(OPTIONS)) if (o[1] ? saved[k] in o[1] : saved[k] >= 0 && saved[k] <= 100) settings[k] = String(saved[k]);
  for (const k of ['home', 'away']) if (TEAMS.some(t => t.id === saved[k])) settings[k] = saved[k];
} catch { /* storage can be blocked; defaults are fine */ }
const query = new URLSearchParams(location.search); // ?quality=low&... for testing
for (const k in settings) if (query.has(k)) settings[k] = query.get(k);
const save = () => { try { localStorage.setItem('gridiron27', JSON.stringify(settings)); } catch { /* as above */ } };
const LEVELS = {
  high: { crowd: 1, shadow: 2048, samples: 4, post: true, ratio: 1.5, reserves: true, near: 15 },
  medium: { crowd: .7, shadow: 1024, samples: 2, post: true, ratio: 1, reserves: true, near: 8 },
  low: { crowd: .4, shadow: 1024, samples: 0, post: false, ratio: 1, reserves: false, near: 0 },
};
let level = settings.quality === 'auto' ? (phone ? 'medium' : 'high') : settings.quality;

// ---- Renderer ------------------------------------------------------------------------------------------------

const input = new Input(), sound = new Sound(); sound.volume = settings.volume / 100;
let renderer, core, scene, world, composer, env, key, scaleDown = 1;
const camera = new THREE.PerspectiveCamera(40, 1, .3, 900);
const FINISH = { uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; vec2 q = vUv - .5; c *= 1. - dot(q, q) * .55; c = mix(vec3(dot(c, vec3(.3,.59,.11))), c, 1.10); c = mix(c, c * c * (3. - 2. * c), .22);
      c += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .012; gl_FragColor = vec4(c, 1.); }` };

function resize() {
  const w = innerWidth, h = innerHeight, L = LEVELS[level];
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, L.ratio) * scaleDown); renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  composer?.setPixelRatio(renderer.getPixelRatio()); composer?.setSize(w, h);
}

function buildComposer() {
  composer?.dispose(); composer = null; const L = LEVELS[level]; if (!L.post) return;
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: L.samples }));
  composer.addPass(new RenderPass(scene, camera)); composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), .30, .5, 2.4)); composer.addPass(new OutputPass()); composer.addPass(new ShaderPass(FINISH));
}

// ---- The match on screen -------------------------------------------------------------------------------------

const BUILD = ['skill', 'power', 'line', 'line', 'line', 'line', 'line', 'skill', 'skill', 'power', 'skill', 'power', 'line', 'line', 'power', 'power', 'power', 'skill', 'skill', 'skill', 'skill', 'skill'];
const STANCE = ['passer', 'back', 'line', 'line', 'center', 'line', 'line', 'receiver', 'receiver', 'line', 'receiver', 'rush', 'rush', 'rush', 'rush', 'backer', 'backer', 'cover', 'cover', 'cover', 'safety', 'safety'];
let players = [], men, homeTeam, awayTeam, ball, ring, art, builtFor;

function ballMesh() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#6a3216'; g.fillRect(0, 0, 512, 256); for (let i = 0; i < 9000; ++i) { g.fillStyle = Math.random() < .5 ? 'rgba(40,14,4,.28)' : 'rgba(170,96,52,.22)'; g.fillRect(Math.random() * 512, Math.random() * 256, 2, 1.4); }
  g.fillStyle = '#f2efe6'; g.fillRect(0, 48, 256, 12); g.fillRect(0, 196, 256, 12); g.fillRect(125, 88, 6, 80); for (let i = 0; i < 8; ++i) g.fillRect(114, 90 + i * 10.4, 28, 4);
  g.fillStyle = 'rgba(20,6,2,.6)'; for (const x of [0, 256]) g.fillRect(x, 0, 2, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const pts = []; for (let i = 0; i <= 24; ++i) { const u = i / 24 * 2 - 1; pts.push(new THREE.Vector2(Math.max(.086 * (1 - Math.abs(u) ** 2.1) ** .82, .0001), u * .142)); }
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 28).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, roughness: .5 })); m.castShadow = true; m.frustumCulled = false; return m;
}

function dispose(root) { root?.traverse(o => { o.geometry?.dispose(); for (const m of [o.material].flat()) if (m) { m.map?.dispose(); m.uniforms?.map?.value?.dispose?.(); m.dispose(); } o.skeleton?.dispose(); }); }

function buildMatch() {
  const id = [settings.home, settings.away, level].join(); if (id === builtFor) return; builtFor = id;
  dispose(scene); scene = new THREE.Scene(); scene.background = new THREE.Color(0x05070d); scene.environment = env; scene.environmentIntensity = .55;
  homeTeam = teamById(settings.home); awayTeam = teamById(settings.away); men = [roster(homeTeam), roster(awayTeam)];
  const kits = [{ ...homeTeam.home, logo: markTexture(homeTeam) }, { ...awayTeam.away, logo: markTexture(awayTeam) }], L = LEVELS[level];
  scene.add(new THREE.HemisphereLight(0xcfdcff, 0x2f4a2a, .75));
  key = new THREE.DirectionalLight(0xfff8ee, 2.5); key.castShadow = true; key.shadow.mapSize.set(L.shadow, L.shadow); key.shadow.bias = -.0004; key.shadow.normalBias = .02; key.shadow.radius = 3;
  scene.add(key, key.target); for (const [x, z, i] of [[-30, 14, 1.0], [6, -40, .65], [-8, 40, .55]]) { const l = new THREE.DirectionalLight(0xe9f0ff, i); l.position.set(x, 34, z); scene.add(l); }
  world = buildStadium(renderer, scene, core, { home: homeTeam, away: awayTeam, homeKit: kits[0], awayKit: kits[1], homeMen: men[0], awayMen: men[1], quality: L, env });
  players = BUILD.map((b, role) => {
    const side = role < 11 ? 0 : 1, who = men[side][role], kit = kits[side]; who.print = printTexture(who.number, who.name, kit.ink, kit.edge);
    const a = new Athlete(b, uniformsFor(b, kit, who)); scene.add(a.mesh);
    return { athlete: a, body: new Body(info, info.builds[b]), who, at: V(), yaw: 0 };
  });
  ball = ballMesh(); scene.add(ball);
  ring = new THREE.Mesh(new THREE.RingGeometry(.52, .64, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffc72e, transparent: true, opacity: .9, depthWrite: false })); ring.renderOrder = 3; scene.add(ring);
  art = new THREE.Group(); scene.add(art);
  buildComposer(); resize();
  for (const [el, t] of [[$('bugHome'), homeTeam], [$('bugAway'), awayTeam]]) { const g = el.firstElementChild.getContext('2d'); g.clearRect(0, 0, 96, 96); drawMark(g, t, 96); el.children[1].textContent = t.short; el.style.setProperty('--c', t.colors[1]); el.style.setProperty('--c2', t.home.jersey); }
}

/** Route lines painted by the broadcast, only before the snap. */
function drawRoutes() {
  dispose(art); art.clear(); const colors = [0xffd23e, 0x58d5ff, 0x8dff7a, 0xff8f5a, 0xe79bff];
  TARGETS.forEach((role, i) => {
    const a = core.state.agents[role], p = [[a.x, a.y], ...core.route(role)].map(([x, y]) => V(y / 100, .03, -x / 100)), pos = [];
    // Long last legs would run off the screen.
    const last = p.length - 1, d = V().subVectors(p[last], p[last - 1]); if (d.length() > 9) p[last].copy(p[last - 1]).addScaledVector(d.normalize(), 9);
    const w = .07, quad = (q, r, s, t) => pos.push(...q, ...r, ...s, ...q, ...s, ...t);
    for (let k = 0; k < last; ++k) { const u = V().subVectors(p[k + 1], p[k]).normalize(), n = V(-u.z, 0, u.x).multiplyScalar(w), a0 = p[k].clone().addScaledVector(u, k ? -w : .5), b0 = p[k + 1].clone(); quad(a0.clone().add(n), a0.clone().sub(n), b0.clone().sub(n), b0.clone().add(n)); }
    const u = V().subVectors(p[last], p[last - 1]).normalize(), n = V(-u.z, 0, u.x), tip = p[last].clone().addScaledVector(u, .8); pos.push(...p[last].clone().addScaledVector(n, .36), ...p[last].clone().addScaledVector(n, -.36), ...tip);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: colors[i], transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false })); m.renderOrder = 3; art.add(m);
  });
}

const spot = (x, y, z = 0) => V(y / 100, z / 100, -x / 100);
const ballAt = V(), ballDir = V(0, 0, 1), caughtAt = V(); let ballBlend = 1, spin = 0;

function posePlayers(s, dt) {
  const inAir = s.thrown && s.carrier < 0 && s.ball.state === 1, flight = spot(s.ball.x, s.ball.y, s.ball.z);
  players.forEach((p, role) => {
    const a = s.agents[role]; p.at.set(a.y / 100, a.z / 100, -a.x / 100); p.yaw = Math.PI - a.face;
    const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw), own = q => { const x = q.x - p.at.x, z = q.z - p.at.z; return V(x * cos - z * sin, q.y - p.at.y, x * sin + z * cos); };
    const vx = a.vy / 100, vz = -a.vx / 100, offense = role < 11, carrying = s.carrier === role && role !== 4, local = inAir ? own(flight) : null;
    const near = local && local.length() < 9 && s.arriveTime - s.time < .42, catching = a.act === Act.Catch || a.act === Act.JumpCatch;
    p.carrying = carrying && !(role === 0 && s.phase === Phase.Live && s.time < .38); p.passer = role === 0 && !s.thrown && a.x < s.snapX;
    p.body.update({
      act: a.act, time: a.time, vz: vx * sin + vz * cos, vx: vx * cos - vz * sin, pre: s.phase === Phase.PreSnap, stance: STANCE[role],
      carrying: p.carrying && a.act !== Act.Celebrate, passer: p.passer || a.act === Act.Throw, ball: local, tracking: inAir && local.length() < 30 && (role === s.target || role > 14),
      reaching: inAir && near && (catching || (!offense && Math.hypot(local.x, local.z) < 2.2)), hands: a.engaged >= 0 ? own(spot(s.agents[a.engaged].x, s.agents[a.engaged].y)) : null,
      protect: role >= 2 && role <= 6 && !s.caught && s.phase === Phase.Live, defender: !offense && s.phase === Phase.Live && !s.caught,
    }, dt);
    p.body.place(p.at, p.yaw, p.athlete.rig.boneMatrices);
    const d = camera.position.distanceTo(p.at) * camera.fov / 40; p.athlete.lod = d < LEVELS[level].near ? 0 : 1;
  });
  placeBall(s, dt, flight);
}

const T1 = V(), T2 = V(), AXIS = V(0, 0, 1), roll = new THREE.Quaternion();
function placeBall(s, dt, flight) {
  const c = s.carrier, vel = V(s.ball.vy, s.ball.vz, -s.ball.vx);
  if (s.phase === Phase.PreSnap) { ballAt.copy(spot(s.snapX, s.ballY)).add(T1.set(0, .10, .04)); ballDir.set(0, .12, -1).normalize(); spin = 0; ballBlend = 1; }
  else if (c === 4 || (c === 0 && s.time < .38)) {
    players[0].body.hold(true, T1, T2); const k = clamp(s.time / .38); ballAt.copy(spot(s.snapX, s.ballY)).add(T2.set(0, .15, .1)).lerp(T1, k); ballAt.y += Math.sin(k * Math.PI) * .18; ballDir.set(0, .3, -1).normalize(); spin += dt * 25;
  } else if (c >= 0) {
    const p = players[c]; p.body.hold(p.passer, T1, T2);
    if (ballBlend < 1) { ballBlend = Math.min(1, ballBlend + dt / .32); const k = ballBlend * ballBlend * (3 - 2 * ballBlend); const i = p.body.i, h = V().addVectors(p.body.pos[i.fingL], p.body.pos[i.fingR]).multiplyScalar(.5).applyMatrix4(p.body.matrix); ballAt.copy(h).lerp(T1, k); ballDir.lerp(T2, k).normalize(); }
    else { ballAt.copy(T1); ballDir.copy(T2); }
    spin *= .8;
  } else {
    // Leave the hand cleanly even though the simulated release point is a hand's width away.
    ballAt.copy(flight); if (ballBlend < 1) { ballBlend = Math.min(1, ballBlend + dt / .15); ballAt.lerp(caughtAt, 1 - ballBlend); }
    const v = vel.length();
    if (s.ball.state === 1 && v > 700) { ballDir.lerp(vel.divideScalar(v), .5).normalize(); spin += dt * 58; }
    else if (v > 40) { T1.set(vel.z, 0, -vel.x).normalize(); ballDir.applyAxisAngle(T1, v / 100 * dt * 4).normalize(); }
    ballAt.y = Math.max(ballAt.y, .09);
  }
  ball.position.copy(ballAt); ball.quaternion.setFromUnitVectors(AXIS, ballDir).multiply(roll.setFromAxisAngle(AXIS, spin));
}

// ---- Camera --------------------------------------------------------------------------------------------------

const cam = { pos: V(0, 9, 30), look: V(), fov: 40, cut: true, shake: 0, clock: 0 };
function moveCamera(s, dt) {
  cam.clock += dt; const c = s.carrier, live = s.phase === Phase.Live, focus = V(), pos = V(), look = V(); let fov = 40, k = 5;
  const losZ = -s.snapX / 100, narrow = clamp(1.5 / camera.aspect, 1, 1.75);
  const runner = c >= 0 && c !== 4 ? players[c].at : null, flying = s.thrown && c < 0;
  if (mode === 'menu') {
    const t = cam.clock * .05; pos.set(Math.sin(t) * 25, 5.5 + Math.sin(t * 1.7) * 2, losZ * .4 + Math.cos(t) * 26); look.set(Math.cos(t) * -7, 2.2, losZ * .4 - Math.sin(t) * 7); fov = 38; k = 3;
  } else if (s.phase === Phase.Dead && s.result === Result.Touchdown) {
    const a = players[c].yaw + .55 - s.deadTime * .12; focus.copy(runner); pos.set(focus.x + Math.sin(a) * 5.6, 1.55, focus.z + Math.cos(a) * 5.6); look.copy(focus).setY(1.25); fov = 34; k = 3.2;
  } else if (settings.camera === 'sideline') {
    // The classic broadcast view, from high in the right-hand stand.
    if (s.phase === Phase.PreSnap) focus.set(0, 0, losZ - 3); else focus.copy(flying ? ballAt : runner || players[0].at).setY(0);
    if (live && !flying && !s.caught) focus.z = Math.min(focus.z, losZ) - 5;
    pos.set(46, 21, focus.z * .92); look.set(focus.x * .55, .5, focus.z); fov = 21.5 * Math.sqrt(narrow); k = 3.4;
  } else {
    const wide = s.ballY / 100 * .75;
    if (s.phase === Phase.PreSnap) { pos.set(wide, 6.0, losZ + 14.6); look.set(wide * .9, .2, losZ - 5.5); fov = 44; }
    else if (flying) { const at = spot(s.arriveX, s.arriveY), u = clamp(1 - (s.arriveTime - s.time) / 1.4); focus.copy(ballAt).setY(0).lerp(at, .35 + .45 * u); pos.set(focus.x * .82, 5.8 - u * 1.2, focus.z + 14.5 - u * 3); look.set(focus.x, 1.4 + ballAt.y * .25 * (1 - u), focus.z - 4); fov = 42 - 8 * u; k = 3.6; }
    else if (runner && (s.caught || runner.z < losZ - .5)) { const a = s.agents[c], drift = clamp(a.vy / 100 * .35, -2.4, 2.4), dead = s.phase === Phase.Dead; pos.set(runner.x * .93 - drift, dead ? 2.9 : 4.1, runner.z + (dead ? 6.4 : 8.8)); look.set(runner.x + drift * .6, dead ? .9 : 1.2, runner.z - (dead ? 0 : 5)); fov = 44; k = 4; }
    else { const q = players[0].at; pos.set(q.x * .55 + wide * .45, 5.8, Math.max(q.z, losZ + 5) + 9.6); look.set(q.x * .35 + wide * .65, 0, losZ - 4.5); fov = 46; k = 4.5; }
    if (c >= 11) { pos.set(runner.x + 5, 2.4, runner.z + 7); look.copy(runner).setY(1.1); }
  }
  if (settings.camera !== 'sideline' || mode === 'menu') { if (camera.aspect < 1.25) { fov *= clamp(1.25 / camera.aspect, 1, 1.5); pos.z += (narrow - 1) * 3; } pos.x = clamp(pos.x, -APRON_X + 1, APRON_X - 1); pos.z = clamp(pos.z, -APRON_Z + 1, APRON_Z - 1); }
  if (cam.cut) { cam.pos.copy(pos); cam.look.copy(look); cam.fov = fov; cam.cut = false; }
  const e = 1 - Math.exp(-k * dt); cam.pos.lerp(pos, e); cam.look.lerp(look, 1 - Math.exp(-k * 1.35 * dt)); cam.fov = damp(cam.fov, fov, 3, dt); cam.shake = damp(cam.shake, 0, 7, dt);
  camera.position.copy(cam.pos).add(T1.set(Math.sin(cam.clock * 47), Math.cos(cam.clock * 53), 0).multiplyScalar(cam.shake * .05));
  camera.lookAt(cam.look); if (Math.abs(camera.fov - cam.fov) > .01) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
  // Shadows only where the camera is looking, snapped to whole texels so they do not crawl.
  const reach = mode !== 'menu' && settings.camera === 'behind' ? 21 : 30, S = key.shadow.camera; if (S.right !== reach) { Object.assign(S, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 110 }); S.updateProjectionMatrix(); }
  const step = reach * 2 / key.shadow.mapSize.x * 4; T1.copy(cam.look).setY(0); if (settings.camera === 'behind') T1.lerp(T2.copy(cam.pos).setY(0), .25); T1.x = Math.round(T1.x / step) * step; T1.z = Math.round(T1.z / step) * step; key.target.position.copy(T1); key.position.copy(T1).add(T2.set(24, 44, 17));
}

// ---- Words on screen -----------------------------------------------------------------------------------------

const tags = $('tags'), nameTag = document.createElement('span'), markers = TARGETS.map((_, i) => {
  const b = document.createElement('button'); b.type = 'button'; b.tabIndex = -1; b.append(document.createElement('i')); tags.append(b);
  b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); if (e.pointerType === 'touch') input.use('touch'); input.beginThrow(i); }); for (const n of ['pointerup', 'pointercancel']) b.addEventListener(n, () => input.endThrow(i)); return b;
}); tags.append(nameTag);
const set = (el, t) => { if (el.textContent !== t) el.textContent = t; };
const ORDINAL = ['', '1st', '2nd', '3rd', '4th'], time = t => { t = Math.ceil(t - 1e-6); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const downText = s => `${ORDINAL[s.down]} & ${s.goalToGo ? 'Goal' : Math.max(1, Math.round(s.toGo))}`;

function project(el, p, dy, keep) {
  // Receivers outside the picture keep their marker at its edge, so they can still be thrown to.
  T1.copy(p).setY(p.y + dy).project(camera); const ex = 1 - 52 / innerWidth; if (keep && T1.z < 1) { T1.x = clamp(T1.x, -ex, ex); T1.y = clamp(T1.y, -.5, 1 - 250 / innerHeight); }
  const on = T1.z < 1 && Math.abs(T1.x) < .97 && Math.abs(T1.y) < .97; el.hidden = !on; if (!on) return;
  const x = (T1.x + 1) / 2 * innerWidth; let y = (1 - T1.y) / 2 * innerHeight;
  if (keep) { while (keep.some(k => Math.abs(k[0] - x) < 40 && Math.abs(k[1] - y) < 40)) y += 42; keep.push([x, y]); } // never one marker under another
  el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)${keep ? '' : ' translateX(-50%)'}`; }

const PROMPT = {
  snap: { keys: 'Space to snap', pad: 'A to snap', touch: 'Tap Snap' }, pass: { keys: 'Press 1 to 5 to throw. Hold for a bullet', pad: 'X A B Y RB to throw. Hold for a bullet', touch: 'Tap a marker to throw. Hold for a bullet' },
  run: { keys: 'Shift to sprint, Q or E to cut, Space to dive', pad: 'RT to sprint, right stick to cut, X to dive', touch: '' }, next: { keys: 'Space for the next play', pad: 'A for the next play', touch: 'Tap the field for the next play' },
};
let bugKey = '';
function drawHud(s) {
  // Down and distance change the moment the play ends; the bug waits for the next huddle.
  const shown = s.phase === Phase.Dead && s.result === Result.Touchdown ? { down: 'Touchdown' } : s.phase === Phase.Dead && held ? held : { down: downText(s) };
  const k = [s.us, s.them, s.quarter, time(s.clock), shown.down].join(); if (k !== bugKey) { bugKey = k; set($('bugHome').lastElementChild, String(s.us)); set($('bugAway').lastElementChild, String(s.them)); set($('quarter'), ORDINAL[s.quarter]); set($('clock'), time(s.clock)); set($('bugDown'), shown.down); }
  world.screens.draw({ home: s.us, away: s.them, clock: time(s.clock), quarter: `${ORDINAL[s.quarter]} quarter`, down: shown.down, flash: s.phase === Phase.Dead && s.result === Result.Touchdown ? 'TOUCHDOWN' : '' });
  const throwing = mode === 'play' && settings.offense === 'user' && !s.thrown && s.phase !== Phase.Dead && players[0].at.z > -s.snapX / 100 - .1;
  const placed = []; markers.forEach((m, i) => { if (!throwing) { m.hidden = true; return; } project(m, players[TARGETS[i]].at, 2.15, placed); set(m.firstChild, input.labels[i]); m.classList.toggle('held', input.throwing?.i === i); const o = s.open[i]; m.style.setProperty('--r', settings.help === 'off' || o < 0 ? '#fff' : o > .72 ? '#59e36b' : o > .45 ? '#ffc72e' : '#ff5b4d'); });
  const own = s.carrier >= 0 && s.carrier < 11 && s.carrier !== 4 ? s.carrier : s.thrown && s.phase === Phase.Live ? s.target : 0, showRing = mode === 'play' && s.phase !== Phase.Dead; ring.visible = showRing;
  if (showRing) { ring.position.set(players[own].at.x, .03, players[own].at.z); project(nameTag, players[own].at, -.15); set(nameTag, players[own].who.name); } else nameTag.hidden = true;
  const d = input.device, user = settings.offense === 'user';
  set($('prompt'), mode !== 'play' ? '' : s.phase === Phase.PreSnap ? (user ? PROMPT.snap[d] : '') : s.phase === Phase.Dead ? (s.deadTime > 1.4 ? PROMPT.next[d] : '') : !user ? '' : s.canThrow ? (tally.att < 4 ? PROMPT.pass[d] : '') : s.caught && tally.cmp < 4 ? PROMPT.run[d] : '');
  $('tSnap').hidden = s.phase !== Phase.PreSnap; for (const b of $('pads').children) if (b.id !== 'tSnap') b.hidden = !(s.phase === Phase.Live && (s.caught || (s.carrier === 0 && s.agents[0].x > s.snapX)));
}

function announce(s) {
  const who = s.target >= 0 ? men[0][s.target] : null, yds = Math.round(s.gain), y = n => `${Math.abs(n)} yard${Math.abs(n) === 1 ? '' : 's'}`, qb = men[0][0].name, name = who ? `#${who.number} ${who.name}` : '';
  const gained = yds > 0 ? `for ${y(yds)}` : yds < 0 ? `for a loss of ${y(yds)}` : 'for no gain';
  const head = { [Result.Touchdown]: 'Touchdown!', [Result.Incomplete]: 'Incomplete', [Result.Intercepted]: 'Intercepted', [Result.Sack]: 'Sacked', [Result.Safety]: 'Safety' }[s.result] || (s.firstDown ? 'First down' : yds > 0 ? `Gain of ${yds}` : yds < 0 ? `Loss of ${-yds}` : 'No gain');
  let line = s.caught ? `${qb} to ${name} ${gained}` : s.thrown ? s.result === Result.Intercepted ? `Picked off by #${men[1][s.carrier - 11].number} ${men[1][s.carrier - 11].name}` : `Pass intended for ${name}` : s.result === Result.Sack ? `${qb} goes down for a loss of ${y(yds)}` : `${qb} runs ${gained}`;
  if (s.turnover) line += '. Turnover on downs'; if (s.turnover || s.result >= Result.Touchdown || s.result === Result.Intercepted) line += '. New drive at your 25'; else if (s.thrown && s.keyed >= 2) line += '. The defense is sitting on that route';
  $('call').replaceChildren(Object.assign(document.createElement('b'), { textContent: head }), Object.assign(document.createElement('span'), { textContent: line })); $('call').classList.add('on');
}

// ---- Game flow -----------------------------------------------------------------------------------------------

let mode = 'loading', tally, held = null, seed = (Date.now() & 0x7fffffff) || 1; if (query.has('seed')) seed = +query.get('seed');
const newTally = () => ({ att: 0, cmp: 0, yds: 0, td: 0, int: 0, sack: 0, long: 0 });
const fade = Object.assign(document.createElement('div'), { id: 'fade' }); document.body.insertBefore(fade, $('hud'));

function lineUp() { held = null; $('call').classList.remove('on'); cam.cut = true; const s = core.advance(0); world.furniture.chains(s.los, s.firstX, s.down); world.sideline.officials(s.los); if (mode === 'play' && settings.art === 'on') drawRoutes(); else { dispose(art); art.clear(); } world.calm(.2); sound.crowd(.22, 1.2); }
function kickOff() { seed = (seed * 48271) % 2147483647; core.start(+settings.quarter, seed); tally = newTally(); lineUp(); }
let changing = false;
function nextPlay() {
  if (changing) return; changing = true; fade.style.opacity = 1;
  setTimeout(() => { core.next(); const s = core.advance(0); changing = false; fade.style.opacity = 0; if (s.over) { if (mode === 'play') finish(s); else kickOff(); } else lineUp(); }, 170);
}
function finish(s) {
  mode = 'over'; set($('finalTitle'), s.us > s.them ? 'You win' : s.us < s.them ? 'You lose' : 'Tie game'); set($('finalScore'), `${homeTeam.city} ${homeTeam.name} ${s.us}, ${awayTeam.city} ${awayTeam.name} ${s.them}`);
  set($('finalStats'), `Passing: ${tally.cmp} of ${tally.att}, ${tally.yds} yards, ${tally.td} touchdowns, ${tally.int} interceptions. Longest gain ${tally.long}. Sacked ${tally.sack} times.`); show('final');
}

function react(s) {
  if (s.has('Snap')) { sound.snap(); sound.crowd(.42, .4); world.calm(.28); dispose(art); art.clear(); }
  if (s.has('Throw')) { ++tally.att; caughtAt.copy(ballAt); ballBlend = 0; sound.crowd(.6, .3); }
  if (s.has('Catch')) { ++tally.cmp; ballBlend = 0; sound.pop(); sound.crowd(.85, .15); world.cheer(.5); }
  if (s.has('Interception')) { ballBlend = 0; sound.pop(); }
  if (s.has('Drop') || s.has('BreakUp')) sound.pop();
  if (s.has('Hit')) { sound.hit(); cam.shake = 1; }
  if (s.has('MissedTackle')) { sound.burst(300, 1, 1, .1); cam.shake = .4; world.cheer(.4); }
  if (s.has('PlayDead')) {
    sound.whistle(); const td = s.result === Result.Touchdown, good = td || s.gain > 8;
    if (s.caught) { tally.yds += Math.round(s.gain); tally.long = Math.max(tally.long, Math.round(s.gain)); if (td) ++tally.td; } if (s.result === Result.Intercepted) ++tally.int; if (s.result === Result.Sack) ++tally.sack;
    world.cheer(td ? 1 : good ? .6 : .2); world.calm(td ? .95 : .15); sound.crowd(td ? 1.3 : good ? .9 : .3, td ? .1 : .5); held = { down: held?.live || '' }; if (mode === 'play') announce(s);
  }
}

let last = 0, slow = 0, frames = 0;
function frame(now) {
  requestAnimationFrame(frame); const raw = (now - last) / 1000; last = now; const dt = clamp(raw, .001, .05), i = input.poll();
  input.active = mode === 'play';
  if (mode === 'loading') return;
  // A press that worked a menu must not also reach the field.
  if (mode !== 'play') { navigate(i); i.taps.clear(); i.thrown = null; }
  if (mode === 'paused' || mode === 'over') { render(0); return; }
  const s0 = core.state, auto = mode !== 'play' || settings.offense === 'computer';
  if (mode === 'play') {
    if (i.taps.has('pause')) { pause(); return; }
    if (i.taps.has('camera')) { settings.camera = settings.camera === 'behind' ? 'sideline' : 'behind'; cam.cut = true; save(); syncOptions(); }
    const side = settings.camera === 'sideline', run = s0.caught || (s0.carrier === 0 && s0.agents[0].x > s0.snapX), main = i.taps.has('main');
    core.move(side ? i.x : i.y, side ? -i.y : i.x, i.sprint, auto);
    if (!auto) {
      const cut = +i.taps.has('cutR') - +i.taps.has('cutL');
      core.press(s0.phase === Phase.PreSnap && (main || i.taps.has('snap')), s0.phase === Phase.Live && run && (i.taps.has('dive') || i.taps.has('padX') || (main && input.device === 'keys')), run ? cut : 0);
      if (i.thrown && s0.canThrow) core.pass(i.thrown.i, i.thrown.power);
    }
    if (s0.phase === Phase.Dead && s0.deadTime > .9 && (main || tapped)) nextPlay();
    tapped = false;
  } else core.move(0, 0, false, true);
  if (s0.phase !== Phase.Dead) held = { live: downText(s0) };
  const s = core.advance(changing ? 0 : dt); react(s);
  if (s.phase === Phase.Dead && s.deadTime > (s.result === Result.Touchdown ? 6.5 : 4)) nextPlay();
  posePlayers(s, dt); moveCamera(s, dt); drawHud(s); world.update(dt, s.phase === Phase.Dead && s.result === Result.Touchdown); render(dt);
  // Give up sharpness before smoothness.
  if (settings.quality === 'auto' && ++frames > 40 && raw < .5) { slow = slow * .97 + raw * .03; if (slow > .030 && frames > 120) { frames = 0; slow = .016; if (scaleDown > .62) { scaleDown *= .8; resize(); } else if (level !== 'low') { level = level === 'high' ? 'medium' : 'low'; scaleDown = 1; key.shadow.mapSize.set(1024, 1024); key.shadow.map?.dispose(); key.shadow.map = null; buildComposer(); resize(); } } }
}
function render(dt) { FINISH.uniforms.uTime.value += dt; if (composer) composer.render(dt); else renderer.render(scene, camera); }

// ---- Screens -------------------------------------------------------------------------------------------------

let tapped = false, before = 'menu'; $('view').addEventListener('pointerdown', () => { tapped = true; sound.start(); });
function show(id) { for (const s of $('screens').children) s.hidden = s.id !== id; $('hud').hidden = mode !== 'play'; $('tags').hidden = mode !== 'play'; $('touch').hidden = input.device !== 'touch'; if (id && id !== 'loading') $(id).querySelector('[aria-checked=true], button.main:not(:disabled), button')?.focus({ preventScroll: true }); else document.activeElement?.blur(); }
const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));
async function rebuild(text) { const id = [settings.home, settings.away, level].join(); if (id === builtFor) return; const m = mode; mode = 'loading'; set($('loadText'), text); $('bar').firstElementChild.style.width = '100%'; show('loading'); await paint(); buildMatch(); mode = m; }
async function play() { sound.start(); await rebuild('Setting up the stadium'); mode = 'play'; show(null); kickOff(); }
function pause() { mode = 'paused'; sound.crowd(.05); show('paused'); }
async function toMenu() { await rebuild('Setting up the stadium'); mode = 'menu'; show('menu'); set($('matchup'), `${teamById(settings.home).short} vs ${teamById(settings.away).short}`); }
const GO = {
  play, menu: toMenu, teams() { before = 'menu'; show('teams'); }, settings() { before = mode === 'paused' ? 'paused' : 'menu'; show('settings'); },
  async back() { if (before === 'paused') { if ([settings.home, settings.away, level].join() !== builtFor) { await rebuild('Changing graphics'); redraw(); mode = 'paused'; } show('paused'); } else toMenu(); },
  resume() { mode = 'play'; sound.start(); sound.crowd(.3); show(null); cam.cut = true; }, restart: play, quit() { mode = 'menu'; kickOff(); toMenu(); },
};
function redraw() { const s = core.advance(0); world.furniture.chains(s.los, s.firstX, s.down); world.sideline.officials(s.los); posePlayers(s, .016); moveCamera(s, .016); drawHud(s); }
$('screens').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) { sound.start(); GO[b.dataset.go](); } });
$('pauseButton').addEventListener('click', pause); document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') pause(); });
input.onDevice = d => { $('touch').hidden = d !== 'touch'; };

function navigate(i) {
  const el = [...$('screens').children].find(s => !s.hidden); if (!el) return;
  if (i.taps.has('pause') || i.nav.has('back')) { if (el.id === 'paused') GO.resume(); else if (el.id === 'settings') GO.back(); else if (el.id === 'teams') toMenu(); return; }
  const list = [...el.querySelectorAll('button:not(:disabled), select, input')], at = list.indexOf(document.activeElement), a = document.activeElement;
  if (i.nav.has('next') || (i.nav.has('right') && a.tagName === 'BUTTON')) list[(at + 1) % list.length]?.focus(); if (i.nav.has('prev') || (i.nav.has('left') && a.tagName === 'BUTTON')) list[(at - 1 + list.length) % list.length]?.focus();
  if (i.nav.has('ok') && a.tagName === 'BUTTON') a.click();
  const step = +i.nav.has('right') - +i.nav.has('left');
  if (step && a.tagName === 'SELECT') { a.selectedIndex = clamp(a.selectedIndex + step, 0, a.length - 1); a.dispatchEvent(new Event('change', { bubbles: true })); } if (step && a.type === 'range') { a.value = +a.value + step * 10; a.dispatchEvent(new Event('input', { bubbles: true })); }
}

function buildScreens() {
  for (const [k, [label, choices]] of Object.entries(OPTIONS)) {
    const l = document.createElement('label'), f = choices ? document.createElement('select') : Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 100, step: 5 }); l.append(label, f); f.dataset.key = k;
    if (choices) for (const [v, t] of Object.entries(choices)) f.add(new Option(t, v));
    f.addEventListener(choices ? 'change' : 'input', () => { settings[k] = f.value; save(); if (k === 'volume') sound.set(f.value / 100); if (k === 'camera') cam.cut = true; if (k === 'quality') { level = f.value === 'auto' ? (phone ? 'medium' : 'high') : f.value; scaleDown = 1; } }); $('options').append(l);
  }
  syncOptions();
  for (const [box, k, other] of [['pickHome', 'home', 'away'], ['pickAway', 'away', 'home']]) TEAMS.forEach(t => {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.team = t.id; b.style.setProperty('--c', t.colors[1]); b.append(markCanvas(t, 124), Object.assign(document.createElement('b'), { textContent: t.name }), Object.assign(document.createElement('span'), { textContent: t.city }));
    b.addEventListener('click', () => { if (settings[other] === t.id) settings[other] = settings[k]; settings[k] = t.id; save(); syncTeams(); }); $(box).append(b);
  });
  syncTeams();
}
function syncOptions() { for (const f of $('options').querySelectorAll('[data-key]')) f.value = settings[f.dataset.key]; }
function syncTeams() { for (const [box, k] of [['pickHome', 'home'], ['pickAway', 'away']]) for (const b of $(box).children) b.setAttribute('aria-checked', b.dataset.team === settings[k]); set($('matchup'), `${teamById(settings.home).short} vs ${teamById(settings.away).short}`); }

// ---- Start ---------------------------------------------------------------------------------------------------

async function boot() {
  let done = 0; const tick = () => { $('bar').firstElementChild.style.width = `${Math.min(96, ++done / 9 * 96)}%`; };
  try { renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' }); } catch { set($('loadText'), 'This game needs WebGL 2, which this browser has turned off or does not support.'); return; }
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.18;
  addEventListener('resize', resize);
  try {
    const [c] = await Promise.all([loadCore('data/core.wasm').then(x => (tick(), x)), loadMotion('data/').then(tick), loadCharacters('data/', tick), Promise.all([500, 700, 900].map(w => document.fonts.load(`${w} 40px "Saira Condensed"`))).then(tick, tick)]);
    core = c;
  } catch (e) { console.error(e); set($('loadText'), 'The game files did not finish loading. Check your connection and reload the page.'); return; }
  set($('loadText'), 'Filling the stands'); await paint();
  env = reflections(renderer); buildScreens(); buildMatch(); tally = newTally(); mode = 'menu'; kickOff();
  if (query.has('play')) { mode = 'play'; show(null); kickOff(); } else { show('menu'); }
  // For automated tests only.
  if (query.has('test')) window.game = { core, settings, input, cam, get mode() { return mode; }, get tally() { return tally; }, camera, get renderer() { return renderer; }, get players() { return players; }, step(n, dt = 1 / 60) { for (let k = 0; k < n; ++k) { const s0 = core.state; if (s0.phase !== Phase.Dead) held = { live: downText(s0) }; const s = core.advance(dt); react(s); posePlayers(s, dt); moveCamera(s, dt); drawHud(s); world.update(dt, false); } }, render: () => render(0), hold() { mode = 'loading'; }, lineUp, get level() { return level; } };
  requestAnimationFrame(t => { last = t; frame(t); });
}
boot();
