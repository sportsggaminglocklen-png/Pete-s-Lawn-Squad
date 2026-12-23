// The game itself is C++ (Plugins/Gridiron27/Source/Gridiron27/Public/Core), compiled to WebAssembly. This only reads it.
export async function loadCore(url) {
  const { instance: { exports: x } } = await WebAssembly.instantiate(await fetch(url).then(r => r.arrayBuffer()), { wasi_snapshot_preview1: new Proxy({}, { get: () => () => 0 }) });
  x._initialize?.();
  const out = () => new Float64Array(x.memory.buffer, x.out(), 400);
  const agents = Array.from({ length: 22 }, () => ({}));
  const state = { agents, ball: {}, open: [] };
  return {
    state,
    layout() { const n = x.layout(), r = []; for (let i = 0; i < n; ++i) { x.rect(i); const o = out(); r.push({ x0: o[0], y0: o[1], x1: o[2], y1: o[3], paint: o[4] }); } return r; },
    start: (quarter, seed) => x.start(quarter, seed), next: () => x.next(),
    move: (mx, my, sprint, auto) => x.move(mx, my, +sprint, +auto), press: (snap, dive, juke) => x.press(+snap, +dive, juke), pass: (to, power) => x.pass(to, power),
    route(role) { const n = x.route(role), o = out(); return Array.from({ length: n }, (_, i) => [o[i * 2], o[i * 2 + 1]]); },
    cut: () => x.cut(), camera(px, py, vx, vy, dt) { x.camera(px, py, vx, vy, dt); return [...out().subarray(0, 6)]; },
    advance(dt) {
      const events = x.advance(dt), o = out(), s = state;
      ['phase', 'result', 'time', 'deadTime', 'carrier', 'target', 'snapX', 'ballY', 'spotX', 'spotY', 'arriveX', 'arriveY', 'arriveTime', 'thrown', 'caught', 'canThrow', 'us', 'them', 'quarter', 'down', 'toGo', 'firstX', 'clock', 'over', 'gain', 'firstDown', 'turnover', 'goalToGo', 'los', 'drive', 'keyed'].forEach((k, i) => { s[k] = o[i]; });
      ['x', 'y', 'z', 'vx', 'vy', 'vz', 'state'].forEach((k, i) => { s.ball[k] = o[32 + i]; });
      for (let i = 0; i < 5; ++i) s.open[i] = o[40 + i];
      agents.forEach((a, i) => { const b = 48 + i * 10; a.x = o[b]; a.y = o[b + 1]; a.z = o[b + 2]; a.vx = o[b + 3]; a.vy = o[b + 4]; a.face = o[b + 5]; a.act = o[b + 6]; a.time = o[b + 7]; a.engaged = o[b + 8]; });
      s.events = events; s.has = n => !!(events >> Event[n] & 1);
      return s;
    },
  };
}
export const Phase = { PreSnap: 0, Live: 1, Dead: 2 };
export const Result = { None: 0, Tackled: 1, OutOfBounds: 2, Incomplete: 3, Intercepted: 4, Sack: 5, Touchdown: 6, Safety: 7 };
export const Event = { Snap: 0, Throw: 1, Catch: 2, Drop: 3, BreakUp: 4, Interception: 5, Hit: 6, MissedTackle: 7, Shed: 8, PlayDead: 9, Jump: 10 };
export const TARGETS = [7, 8, 9, 10, 1]; // X, slot, tight end, Z, running back
