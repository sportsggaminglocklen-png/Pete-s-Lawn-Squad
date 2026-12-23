// Turns "what a player is doing" into a full-body pose: captured human motion for running, falling and getting up,
// with inverse kinematics on top for stances, blocking, throwing, catching and carrying the ball.
// Model space is metres, Y up, the player faces +Z and their left hand is on +X.
import * as THREE from 'three';

export const Act = { Stance: 0, Move: 1, Block: 2, Throw: 3, Catch: 4, JumpCatch: 5, Juke: 6, Dive: 7, Tackling: 8, Tackled: 9, Stumble: 10, Down: 11, GetUp: 12, Celebrate: 13 };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const X = V(1), Y = V(0, 1), Z = V(0, 0, 1), ONE = V(1, 1, 1);
const clamp = (v, a = 0, b = 1) => Math.min(Math.max(v, a), b), lerp = (a, b, t) => a + (b - a) * t;
const ease = t => { t = clamp(t); return t * t * (3 - 2 * t); };

let clips, quats, heights;
export async function loadMotion(url) {
  const [info, raw] = await Promise.all([fetch(url + 'motion.json').then(r => r.json()), fetch(url + 'motion.bin').then(r => r.arrayBuffer())]);
  clips = info.clips;
  heights = new Float32Array(raw, 0, info.frames);
  quats = new Int16Array(raw, info.frames * 4);
}

const N = 28, qa = Q(), qb = Q(), qc = Q(), va = V(), vb = V(), vc = V(), vd = V(), ve = V(), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();
const nlerp = (out, b, t) => {
  if (out.dot(b) < 0) t = -t;
  const s = 1 - Math.abs(t);
  return out.set(out.x * s + b.x * t, out.y * s + b.y * t, out.z * s + b.z * t, out.w * s + b.w * t).normalize();
};

/** Reads a clip at time u (0..1) into an array of local rotations; returns hip height as a share of standing hip height. */
function sample(name, u, out) {
  const c = clips[name], span = c.loop ? c.frames : c.frames - 1;
  const at = (c.loop ? u - Math.floor(u) : clamp(u)) * span, i = Math.min(Math.floor(at), c.frames - 1), f = at - i;
  const a = c.start + i, b = c.start + (c.loop ? (i + 1) % c.frames : Math.min(i + 1, c.frames - 1));
  for (let k = 0; k < N; ++k) {
    const p = (a * N + k) * 4, q = (b * N + k) * 4;
    out[k].set(quats[p], quats[p + 1], quats[p + 2], quats[p + 3]).normalize();
    nlerp(out[k], qa.set(quats[q], quats[q + 1], quats[q + 2], quats[q + 3]).normalize(), f);
  }
  return lerp(heights[a], heights[b], f);
}

const GAITS = [['walk', 1.2, 1.3], ['jog', 3, 2.1], ['run', 5.2, 3.0], ['sprint', 9, 4.0]]; // clip, m/s, metres per stride

export class Body {
  constructor(info, build) {
    this.names = info.bones; this.parents = info.parents;
    this.i = Object.fromEntries(info.bones.map((n, k) => [n, k]));
    this.rest = build.joints.map(j => V(...j));
    this.build = build;
    this.hip = this.rest[0].y;
    this.local = Array.from({ length: N }, Q); this.world = Array.from({ length: N }, Q); this.pos = Array.from({ length: N }, () => V());
    this.old = Array.from({ length: N }, Q); this.tmp = Array.from({ length: N }, Q); this.tmp2 = Array.from({ length: N }, Q);
    this.root = V(0, this.hip, 0); this.oldRoot = V(); this.fade = 0; this.fadeTime = .2;
    this.phase = Math.random(); this.clock = Math.random() * 9;
    this.key = ''; this.lean = V(); this.vel = V(); this.tuck = 0; this.reach = 0; this.legYaw = 0;
    this.matrix = new THREE.Matrix4();
    this.ground = V();
    this.build_();
  }
  /** Rest-pose frames of the limbs, for the two-bone solver. */
  build_() {
    const { i, rest } = this;
    this.limbs = {};
    for (const s of ['L', 'R']) for (const [name, a, b, c, pole] of [['arm', 'arm', 'fore', 'hand', V(0, 0, -1)], ['leg', 'thigh', 'shin', 'foot', V(0, 0, 1)]]) {
      const [A, B, C] = [i[a + s], i[b + s], i[c + s]];
      const frame = (from, to) => { const d = V().subVectors(rest[to], rest[from]).normalize(); return this.frame(d, pole, new THREE.Matrix4()).transpose(); };
      this.limbs[name + s] = { A, B, C, ab: rest[A].distanceTo(rest[B]), bc: rest[B].distanceTo(rest[C]), fa: frame(A, B), fb: frame(B, C) };
    }
  }
  frame(dir, pole, out) {
    const side = V().crossVectors(pole, dir).normalize(), up = V().crossVectors(dir, side);
    return out.makeBasis(side, dir, up);
  }
  fk(from = 0) {
    const { parents, local, world, pos, rest, root } = this;
    if (from === 0) { world[0].copy(local[0]); pos[0].copy(root); from = 1; }
    for (let b = from; b < N; ++b) {
      const p = parents[b];
      world[b].multiplyQuaternions(world[p], local[b]);
      pos[b].subVectors(rest[b], rest[p]).applyQuaternion(world[p]).add(pos[p]);
    }
  }
  /** Turns a bone (and everything below it) about a model-space axis. */
  turn(name, axis, angle) {
    const b = this.i[name], p = this.parents[b];
    qa.setFromAxisAngle(axis, angle);
    if (p < 0) { this.local[b].premultiply(qa); return; }
    qb.copy(this.world[p]).invert();
    this.local[b].premultiply(qc.copy(qb).multiply(qa).multiply(this.world[p]));
  }
  setWorld(b, q, w = 1) {
    qb.copy(this.world[this.parents[b]]).invert().multiply(q);
    nlerp(this.local[b], qb, w);
  }
  /** Puts a hand or foot at a model-space point. */
  ik(limb, target, pole, w = 1) {
    if (w <= .001) return;
    const L = this.limbs[limb], { A, B, C } = L, from = this.pos[A];
    const d = va.subVectors(target, from); let len = d.length();
    const max = (L.ab + L.bc) * .995;
    if (len < 1e-4) return;
    d.divideScalar(len); len = clamp(len, Math.abs(L.ab - L.bc) + .02, max);
    const cos = clamp((L.ab * L.ab + len * len - L.bc * L.bc) / (2 * L.ab * len), -1, 1), sin = Math.sqrt(1 - cos * cos);
    const side = vb.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
    const upper = vc.copy(d).multiplyScalar(cos).addScaledVector(side, sin);
    const elbow = vd.copy(from).addScaledVector(upper, L.ab), lower = ve.copy(from).addScaledVector(d, len).sub(elbow).normalize();
    const keepPole = V().copy(side);
    qa.setFromRotationMatrix(m1.multiplyMatrices(this.frame(upper, keepPole, m2), L.fa)); const qu = Q().copy(qa);
    qa.setFromRotationMatrix(m1.multiplyMatrices(this.frame(lower, keepPole, m2), L.fb)); const ql = Q().copy(qa);
    this.setWorld(A, qu, w); this.world[A].multiplyQuaternions(this.world[this.parents[A]], this.local[A]);
    this.setWorld(B, ql, w);
    this.fk(A);
  }
  /** A point given relative to the rest-pose chest, carried along with the torso. */
  chest(x, y, z) {
    const u = this.i.upper;
    return V(x, y, z).sub(this.rest[u]).applyQuaternion(this.world[u]).add(this.pos[u]);
  }
  flatFoot(s, yaw = 0, heel = 0) {
    const b = this.i['foot' + s];
    this.setWorld(b, Q().setFromAxisAngle(Y, yaw).multiply(Q().setFromAxisAngle(X, heel)));
    this.fk(b);
  }
  identity() { for (const q of this.local) q.set(0, 0, 0, 1); this.root.set(0, this.hip, 0); }
  /** A held position: hips, bend, feet and hands, in units of this player's hip height (about a metre). */
  posture({ y = .9, z = 0, bend = .4, look = .9, feet = [[.2, .1], [-.2, -.1]], heel = [0, 0], hands, elbows = [[.5, 0, -1], [-.5, 0, -1]], fist = .4, sway = 0 }) {
    this.identity();
    const h = this.hip, i = this.i;
    const s = Math.sin(this.clock * 1.7) * .006;
    this.root.set(sway, h * y + s, z * h);
    this.local[0].setFromAxisAngle(X, bend * .62);
    for (const n of ['spine', 'chest', 'upper']) this.local[i[n]].setFromAxisAngle(X, bend * .127 + s);
    this.local[i.neck].setFromAxisAngle(X, -bend * look * .45); this.local[i.head].setFromAxisAngle(X, -bend * look * .5);
    this.fk();
    feet.forEach(([x, fz], k) => {
      const side = k ? 'R' : 'L', out = x > 0 ? .25 : -.25;
      this.ik('leg' + side, V(x * h, this.rest[i['foot' + side]].y + heel[k] * .16, fz * h), V(out, 0, 1));
      this.flatFoot(side, out * .8, heel[k]);
    });
    hands?.forEach((p, k) => p && this.ik('arm' + (k ? 'R' : 'L'), V(p[0] * h, p[1] * h, p[2] * h), V(...elbows[k])));
    this.curl(fist);
  }
  curl(a, sides = 'LR') {
    // Fingers close toward the palm, which faces the body in the rest pose.
    for (const s of sides) {
      const k = s === 'L' ? 1 : -1, ax = V(.35, -.2 * k, -.9 * k).normalize();
      this.local[this.i['fing' + s]].setFromAxisAngle(ax, a * 1.1); this.local[this.i['tip' + s]].setFromAxisAngle(ax, a * 1.2);
      this.fk(this.i['fing' + s]);
    }
  }
  /** Running, back-pedalling and shuffling at any speed and angle. */
  gait(vz, vx, dt, standing = 'idle') {
    const speed = Math.hypot(vz, vx);
    let angle = speed > .3 ? Math.atan2(vx, vz) : 0, back = false;
    if (Math.abs(angle) > 1.9) { back = true; angle -= Math.sign(angle) * Math.PI; }
    angle = clamp(angle, -1.25, 1.25);
    this.legYaw += (angle - this.legYaw) * Math.min(1, dt * 12);
    let g = 0;
    while (g < GAITS.length - 2 && speed > GAITS[g + 1][1]) ++g;
    const [a, sa, la] = GAITS[g], [b, sb, lb] = GAITS[g + 1], t = clamp((speed - sa) / (sb - sa));
    const stride = lerp(la, lb, t) * (back ? .72 : 1);
    this.phase = (this.phase + (back ? -1 : 1) * Math.max(speed, .2) / stride * dt + 1) % 1;
    let h = sample(a, this.phase, this.local);
    const h2 = sample(b, this.phase, this.tmp);
    for (let k = 0; k < N; ++k) nlerp(this.local[k], this.tmp[k], t);
    h = lerp(h, h2, t);
    // Football speed is beyond the capture studio's sprint: open the stride and drive the knees.
    const drive = clamp((speed - 5) / 4) * .22;
    if (drive) for (const n of ['thighL', 'thighR', 'armL', 'armR']) { const q = this.local[this.i[n]]; q.multiply(this.tmp[0].set(0, 0, 0, 1).slerp(q, drive)); }
    const still = 1 - clamp(speed / 1.1);
    if (still > 0) {
      const hs = sample(standing, (Math.sin(this.clock * .9) + 1) / 2, this.tmp);
      for (let k = 0; k < N; ++k) nlerp(this.local[k], this.tmp[k], still);
      h = lerp(h, hs, still);
    }
    this.root.set(0, h * this.hip, 0);
    this.fk();
    if (Math.abs(this.legYaw) > .02) {
      this.turn('hips', Y, this.legYaw); this.fk();
      for (const n of ['spine', 'chest', 'upper']) { this.turn(n, Y, -this.legYaw / 3); this.fk(this.i[n]); }
    }
  }
  bend(angle) {
    this.turn('hips', X, angle * .4); this.fk();
    for (const n of ['spine', 'chest']) { this.turn(n, X, angle * .3); this.fk(this.i[n]); }
    this.turn('neck', X, -angle * .7); this.fk(this.i.neck);
  }
  look(at, w = .8) {
    const d = V().subVectors(at, this.pos[this.i.head]), yaw = clamp(Math.atan2(d.x, d.z), -1.35, 1.35), pitch = clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -.5, .7);
    this.turn('upper', Y, yaw * .25 * w); this.fk(this.i.upper);
    this.turn('neck', Y, yaw * .35 * w); this.fk(this.i.neck);
    this.turn('head', Y, yaw * .4 * w); this.fk(this.i.head);
    this.turn('head', X, -pitch * .7 * w); this.fk(this.i.head);
  }
  /** Lifts the body out of the turf, or sets a fallen body on it. */
  settle(lying) {
    let low = 1e9;
    for (const [n, r] of [['footL', .078], ['footR', .078], ['toeL', .03], ['toeR', .03], ['shinL', .07], ['shinR', .07], ['hips', .15], ['handL', .035], ['handR', .035], ['foreL', .05], ['foreR', .05], ['head', .13], ['upper', .17], ['armL', .1], ['armR', .1], ['tipL', .02], ['tipR', .02]])
      low = Math.min(low, this.pos[this.i[n]].y - r);
    const move = low < 0 ? -low : -low * lying;
    this.root.y += move; for (const p of this.pos) p.y += move;
  }
  /** Whole-body flight and landing, face down. */
  sprawl(t, reach, wrap) {
    const p = ease(t / .34), h = this.hip;
    this.identity();
    this.root.set(0, h * lerp(.84, .2, ease((t - .1) / .4)), .25 * p);
    this.local[0].setFromAxisAngle(X, lerp(.5, 1.5, p));
    for (const n of ['spine', 'chest', 'upper']) this.local[this.i[n]].setFromAxisAngle(X, lerp(.1, -.08, p));
    this.local[this.i.neck].setFromAxisAngle(X, -.35 * p); this.local[this.i.head].setFromAxisAngle(X, -.35 * p);
    for (const [s, k] of [['L', 1], ['R', -1]]) {
      this.local[this.i['thigh' + s]].setFromAxisAngle(X, lerp(k > 0 ? -.9 : .3, k > 0 ? .1 : -.25, p));
      this.local[this.i['shin' + s]].setFromAxisAngle(X, lerp(.8, k > 0 ? .25 : .75, p));
      this.local[this.i['foot' + s]].setFromAxisAngle(X, .7 * p);
    }
    this.fk();
    if (reach) this.ik('armL', this.chest(.2, this.rest[4].y + .5, .15), V(1, 0, 0), p);
    if (wrap) for (const [s, k] of [['L', 1], ['R', -1]]) this.ik('arm' + s, this.chest(k * lerp(.45, .12, ease((t - .1) / .2)), this.rest[4].y + .2, .42), V(k, 0, 0), 1);
  }

  /**
   * s: { act, time, vz, vx (own frame, m/s), pre, stance, carrying, passer, ball (own frame) | null, tracking, hands: engaged | null, seed }
   */
  update(s, dt) {
    this.clock += dt;
    const h = this.hip, i = this.i, A = s.act, t = s.time;
    const key = s.pre ? 'pre' : [Act.Move, Act.Catch, Act.Celebrate, Act.Juke].includes(A) ? 'run' : 'a' + A;
    if (key !== this.key) {
      if (this.key) { this.old.forEach((q, k) => q.copy(this.local[k])); this.oldRoot.copy(this.root); this.fade = 1; }
      this.fadeTime = { pre: .01, a7: .1, a8: .12, a9: .14, a12: .3, a5: .1, a3: .1 }[key] || .2;
      if (this.key === 'pre' && key === 'run') this.fadeTime = .3;
      this.key = key;
    }
    let lying = 0, leanScale = 1;
    const tuck = s.carrying && !s.passer ? 1 : 0;
    this.tuck += (tuck - this.tuck) * Math.min(1, dt * 7);

    if (s.pre) { this.posture(STANCES[s.stance]); leanScale = 0; }
    else if (A === Act.Tackled || A === Act.Stumble) { this.root.set(0, sample('tumble', t / .8, this.local) * h, 0); this.fk(); lying = ease((t - .45) / .3); leanScale = 0; }
    else if (A === Act.Dive) { this.sprawl(t, true, false); lying = ease((t - .35) / .2); leanScale = 0; }
    else if (A === Act.Tackling) { this.sprawl(t, false, true); lying = ease((t - .35) / .25); leanScale = 0; }
    else if (A === Act.GetUp) { this.root.set(0, sample('getup', .30 + .70 * t / 1.5, this.local) * h, 0); this.fk(); lying = 1; leanScale = 0; }
    else if (A === Act.JumpCatch) {
      this.root.set(0, sample('leap', clamp(t / .75), this.local) * h, 0); this.fk();
      this.root.y = h * (t < .75 ? .96 : .9); this.fk(); leanScale = .3;
    } else if (A === Act.Block) {
      const step = Math.sin(this.clock * 9 + this.phase * 6), sw = .05 * step;
      this.posture({ y: .80 + .015 * Math.abs(step), z: -.12, bend: .55, look: 1, sway: sw, feet: [[.27, .12 + sw], [-.27, -.22 - sw]], heel: [0, .5], fist: .1 });
      leanScale = 0;
      for (const [n, k] of [['L', 1], ['R', -1]]) this.ik('arm' + n, s.hands ? V(s.hands.x + k * .13, 1.27 + .02 * step, Math.max(s.hands.z - .24, .42)) : this.chest(k * .16, this.rest[3].y, .5), V(k * .9, -.8, 0));
    } else {
      this.gait(s.vz, s.vx, dt);
      const speed = Math.hypot(s.vz, s.vx);
      if (A === Act.Juke) { this.root.y -= .1 * Math.sin(clamp(t / .42) * Math.PI); this.fk(); }
      // Athletic posture: defenders and blockers play bent, runners lean into it.
      const crouch = s.protect ? .34 : s.defender && speed < 4 ? .3 : speed > 1 ? .1 : 0;
      if (crouch) { this.root.y -= crouch * .13; this.fk(); this.bend(crouch); }
      if (s.protect) for (const [n, k] of [['L', 1], ['R', -1]]) this.ik('arm' + n, this.chest(k * .17, this.rest[3].y - .1, .40), V(k * .8, -1, -.1), .9);
    }

    if (!lying && !s.pre) {
      if (s.passer && A !== Act.Throw && s.carrying) {
        // Ball held high in both hands.
        const run = clamp((s.vz - 4) / 2);
        this.ik('armR', this.chest(-.10, this.rest[3].y + .06, .30), V(-.8, -1, -.1), 1 - run * .3); this.ik('armL', this.chest(.03, this.rest[3].y + .05, .32), V(.8, -1, -.1), 1 - run);
      }
      if (A === Act.Throw) this.pass(t);
      if (s.tracking && s.ball) this.look(s.ball, .9);
      // Hands go to the ball as it arrives.
      const want = s.reaching && s.ball ? 1 : 0;
      this.reach += (want - this.reach) * Math.min(1, dt * (want ? 14 : 6));
      if (s.ball && want) (this.last ||= V()).copy(s.ball);
      if (this.reach > .02 && this.last) {
        const c = this.chest(0, this.rest[4].y - .06, .05), d = V().subVectors(this.last, c), l = d.length(), r = clamp(l - .06, .3, .66);
        const p = c.addScaledVector(d.normalize(), r), high = p.y > this.rest[4].y;
        for (const [n, k] of [['L', 1], ['R', -1]]) this.ik('arm' + n, V(p.x + k * .085, p.y, p.z), high ? V(k, -.6, .2) : V(k * .8, -1, -.4), this.reach);
        this.curl(.15);
      }
      if (this.tuck > .02) {
        this.ik('armR', this.chest(-.13, this.rest[3].y - .10, .23), V(-1, -.5, -.9), this.tuck * (1 - this.reach * .5));
        this.curl(.45, 'R');
      }
      if (A === Act.Celebrate) for (const [n, k] of [['L', 1], ['R', -1]]) {
        const up = ease(t / .4), wave = Math.sin(this.clock * 7 + k) * .05;
        this.ik('arm' + n, this.chest(k * .42, this.rest[4].y + .42 + wave, .08), V(k, -.3, -.2), up);
      }
    } else if (A === Act.Tackled || A === Act.Dive) this.ik('armR', this.chest(-.13, this.rest[3].y - .10, .22), V(-1, -.5, -.6), this.tuck);

    if (this.fade > 0) {
      const w = ease(this.fade);
      for (let k = 0; k < N; ++k) nlerp(this.local[k], this.old[k], w);
      this.root.lerp(this.oldRoot, w); this.fk();
      this.fade -= dt / this.fadeTime;
    }
    if (A !== Act.JumpCatch) this.settle(lying);

    // Lean against the turn and into the start.
    va.set((s.vx - this.vel.x) / Math.max(dt, .004), 0, (s.vz - this.vel.z) / Math.max(dt, .004));
    this.vel.set(s.vx, 0, s.vz);
    const k = Math.min(1, dt * 8);
    this.lean.x += (clamp(va.x / 9.8, -.5, .5) * leanScale - this.lean.x) * k;
    this.lean.z += (clamp(va.z / 9.8, -.3, .35) * leanScale - this.lean.z) * k;
  }
  pass(t) {
    // Side-on, ball to the ear, then hips, chest and arm come through in that order. The ball leaves at 0.30 s.
    const load = ease(t / .16), go = ease((t - .17) / .15), after = ease((t - .32) / .28), done = ease((t - .62) / .28);
    const yaw = (-.75 * load + 1.15 * go - .4 * done);
    this.turn('hips', Y, yaw * .4); this.fk();
    for (const n of ['spine', 'upper']) { this.turn(n, Y, yaw * .35); this.fk(this.i[n]); }
    this.turn('neck', Y, -yaw * .6); this.fk(this.i.neck); this.turn('head', Y, -yaw * .5); this.fk(this.i.head);
    this.bend(-.1 * load + .3 * go - .2 * done);
    const S = this.rest[this.i.armR], p = V(-.10, this.rest[3].y + .06, .30);
    p.lerp(V(S.x - .16, S.y + .24, S.z - .16), load).lerp(V(S.x + .02, S.y + .50, S.z + .30), go).lerp(V(.18, S.y - .42, .34), after);
    this.ik('armR', this.chest(p.x, p.y, p.z), V(-1, -.35 + .5 * load * (1 - go), -.2), 1 - done);
    const o = V(.03, this.rest[3].y + .05, .32).lerp(V(.42, S.y - .06, .34), load).lerp(V(.26, S.y - .36, -.02), go);
    this.ik('armL', this.chest(o.x, o.y, o.z), V(.6, -1, -.3), 1 - done);
    if (this.vel.length() < 2.4) {
      const w = load * (1 - done), h = this.hip;
      this.ik('legL', V(.14, .08, lerp(.1, .42, go) * h), V(.2, 0, 1), w); this.ik('legR', V(-.16, .1, -.34 * h), V(-.3, 0, 1), w);
    }
  }
  /** Writes skinning matrices for a player standing at `at` (world metres) and facing yaw. */
  place(at, yaw, target) {
    const turn = Q().setFromAxisAngle(Y, yaw), tilt = Q().setFromEuler(new THREE.Euler(this.lean.z, 0, -this.lean.x));
    this.matrix.compose(at, turn.multiply(tilt), ONE);
    for (let b = 0; b < N; ++b) {
      m1.makeRotationFromQuaternion(this.world[b]);
      va.copy(this.rest[b]).applyQuaternion(this.world[b]);
      m1.setPosition(this.pos[b].x - va.x, this.pos[b].y - va.y, this.pos[b].z - va.z);
      m1.premultiply(this.matrix).toArray(target, b * 16);
    }
  }
  /** Where the ball sits when this player has it: world position and long axis. */
  hold(passer, pos, dir) {
    const R = this.i.handR, F = this.i.foreR;
    if (passer) {
      pos.copy(this.pos[this.i.fingR]); vb.set(1, .25, 0);
      if (this.key !== 'a3') pos.lerp(this.pos[this.i.fingL], .5);
      dir.copy(vb).applyQuaternion(this.world[this.i.upper]);
    } else {
      va.subVectors(this.pos[R], this.pos[F]);
      // Tucked: one point in the hand, the other in the crook of the elbow.
      pos.copy(this.pos[F]).addScaledVector(va, .72).add(vb.set(.045, .035, .035).applyQuaternion(this.world[this.i.upper]));
      dir.copy(va);
    }
    pos.applyMatrix4(this.matrix); dir.transformDirection(this.matrix);
  }
}

export const STANCES = {
  line: { y: .70, z: -.28, bend: 1.12, look: 1, feet: [[.27, .02], [-.27, -.22]], heel: [.15, .7], hands: [[.27, .52, .12], [-.12, .06, .50]], fist: .75 },
  center: { y: .70, z: -.26, bend: 1.15, look: .9, feet: [[.30, 0], [-.30, -.03]], heel: [.2, .2], hands: [[.24, .52, .12], [-.03, .16, .50]], fist: .3 },
  rush: { y: .66, z: -.34, bend: 1.28, look: .95, feet: [[.20, -.08], [-.22, -.46]], heel: [.4, .9], hands: [[.24, .42, .16], [-.10, .05, .52]], fist: .55 },
  receiver: { y: .90, z: .02, bend: .50, look: 1, feet: [[.10, .30], [-.11, -.38]], heel: [0, .75], hands: [[.27, .86, .18], [-.27, .82, .30]], fist: .35 },
  passer: { y: .91, z: -.04, bend: .30, look: .8, feet: [[.20, .06], [-.20, -.06]], hands: [[.09, 1.02, .42], [-.09, 1.02, .42]], elbows: [[.8, -1, -.1], [-.8, -1, -.1]], fist: .1 },
  back: { y: .80, z: -.14, bend: .72, look: 1, feet: [[.21, .02], [-.21, -.02]], hands: [[.23, .56, .17], [-.23, .56, .17]], fist: .5 },
  cover: { y: .84, z: -.08, bend: .55, look: .95, feet: [[.17, .10], [-.18, -.10]], heel: [.15, .4], hands: [[.26, .78, .25], [-.26, .78, .25]], fist: .3 },
  backer: { y: .82, z: -.12, bend: .62, look: 1, feet: [[.26, .02], [-.26, -.02]], hands: [[.27, .66, .22], [-.27, .66, .22]], fist: .4 },
  safety: { y: .92, z: -.04, bend: .28, look: .9, feet: [[.18, .08], [-.18, -.08]], hands: [[.25, .80, .20], [-.25, .80, .20]], fist: .3 },
  hips: { y: .985, bend: .05, feet: [[.16, .02], [-.16, 0]], hands: [[.20, .98, .05], [-.20, .98, .05]], elbows: [[1, 0, -.6], [-1, 0, -.6]], fist: .5 },
  folded: { y: .985, bend: .08, feet: [[.15, .04], [-.15, -.02]], hands: [[-.10, 1.18, .24], [.10, 1.13, .27]], elbows: [[1, -.7, .1], [-1, -.7, .1]], fist: .5 },
  relaxed: { y: .99, bend: .04, feet: [[.13, .04], [-.13, -.03]], hands: [[.26, .72, .05], [-.26, .72, .07]], fist: .4 },
  sit: { y: .50, z: -.2, bend: .5, look: .8, feet: [[.16, .24], [-.16, .26]], hands: [[.14, .62, .24], [-.14, .62, .24]], fist: .4 },
  cheer: { y: .985, bend: 0, feet: [[.15, .02], [-.15, 0]], hands: [[.34, 1.95, .1], [-.34, 1.95, .1]], elbows: [[1, 0, .2], [-1, 0, .2]], fist: .2 },
  clap: { y: .985, bend: .08, feet: [[.13, .02], [-.13, 0]], hands: [[.04, 1.32, .34], [-.04, 1.32, .34]], elbows: [[1, -.6, 0], [-1, -.6, 0]], fist: 0 },
  point: { y: .985, bend: .02, feet: [[.13, .02], [-.13, 0]], hands: [[.24, .74, .05], [-.32, 1.98, .15]], elbows: [[1, 0, -.4], [-1, 0, .2]], fist: .4 },
};
