// Original teams, marks and players. Any likeness to a real team or person is unintended.
import * as THREE from 'three';

const poly = (g, pts, fill) => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fillStyle = fill; g.fill(); };
// Marks are drawn in a 100 x 100 box, facing right.
const marks = {
  forge(g, a, b) { // hammer over a spark
    poly(g, [[50, 2], [58, 30], [88, 14], [70, 40], [98, 50], [70, 58], [86, 88], [57, 70], [50, 98], [43, 70], [14, 88], [30, 58], [2, 50], [30, 40], [12, 14], [42, 30]], a);
    g.save(); g.translate(50, 50); g.rotate(.6); g.fillStyle = b; g.fillRect(-5, -14, 10, 46); g.fillRect(-24, -30, 42, 19); poly(g, [[18, -30], [30, -21], [18, -11]], b); g.restore();
  },
  corsairs(g, a, b) { // crossed sabres and a wave
    for (const k of [1, -1]) {
      g.save(); g.translate(50, 46); g.scale(k, 1); g.rotate(.78);
      g.beginPath(); g.moveTo(-5, 34); g.quadraticCurveTo(-14, -20, 6, -50); g.quadraticCurveTo(10, -14, 5, 34); g.fillStyle = a; g.fill();
      g.fillStyle = b; g.fillRect(-13, 31, 26, 6); g.fillRect(-4, 36, 8, 14); g.restore();
    }
    g.beginPath(); g.moveTo(6, 88); g.quadraticCurveTo(22, 70, 38, 86); g.quadraticCurveTo(52, 98, 64, 84); g.quadraticCurveTo(78, 70, 94, 88); g.lineWidth = 8; g.strokeStyle = b; g.stroke();
  },
  scorpions(g, a, b) { // curled tail with sting
    g.lineCap = 'round'; for (const [w, c] of [[24, b], [14, a]]) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(22, 82); g.bezierCurveTo(100, 96, 104, 22, 58, 20); g.bezierCurveTo(38, 19, 30, 34, 36, 46); g.stroke(); }
    poly(g, [[22, 40], [50, 40], [40, 72]], b); poly(g, [[27, 43], [45, 43], [39, 64]], a);
    g.strokeStyle = b; g.lineWidth = 3; for (const [x, y, u, v] of [[52, 78, 50, 94], [70, 68, 86, 80], [71, 48, 90, 48], [64, 30, 78, 16]]) { g.beginPath(); g.moveTo(x, y); g.lineTo(u, v); g.stroke(); }
  },
  bighorns(g, a, b) { // head-on ram under a ridge line
    for (const k of [1, -1]) {
      g.save(); g.translate(50, 0); g.scale(k, 1); g.lineCap = 'butt';
      for (const [w, c] of [[21, b], [14, a]]) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(6, 26); g.bezierCurveTo(26, 4, 50, 26, 40, 54); g.bezierCurveTo(35, 70, 18, 66, 22, 52); g.stroke(); }
      g.restore();
    }
    poly(g, [[28, 24], [50, 10], [72, 24], [66, 58], [56, 92], [44, 92], [34, 58]], b); poly(g, [[34, 28], [50, 18], [66, 28], [61, 56], [53, 86], [47, 86], [39, 56]], '#f3ead9');
    poly(g, [[38, 44], [47, 50], [40, 52]], b); poly(g, [[62, 44], [53, 50], [60, 52]], b); poly(g, [[46, 76], [54, 76], [50, 82]], b);
  },
  frost(g, a, b) { // shard star
    for (let k = 0; k < 6; ++k) { g.save(); g.translate(50, 50); g.rotate(k * Math.PI / 3); poly(g, [[0, -48], [9, -22], [0, -4], [-9, -22]], k % 2 ? b : a); poly(g, [[12, -34], [15, -20], [5, -14]], a); poly(g, [[-12, -34], [-15, -20], [-5, -14]], a); g.restore(); }
  },
  herons(g, a, b) { // wing and beak
    g.beginPath(); g.moveTo(4, 78); g.bezierCurveTo(16, 24, 50, 6, 76, 16); g.bezierCurveTo(60, 24, 62, 34, 60, 44); g.bezierCurveTo(54, 72, 34, 86, 4, 78); g.fillStyle = a; g.fill();
    poly(g, [[70, 13], [99, 28], [66, 31]], b); g.fillStyle = b; for (const [x, y, r] of [[14, 74, .5], [26, 72, .3], [38, 64, .1]]) { g.save(); g.translate(x, y); g.rotate(-r - .6); g.fillRect(0, -2.5, 34, 5); g.restore(); }
    g.beginPath(); g.arc(68, 21, 2.6, 0, 7); g.fillStyle = '#0b0d10'; g.fill();
  },
};

const team = (id, city, name, short, mark, c, home, away, ends, rating) => ({ id, city, name, short, mark, colors: c, home, away, ends, rating });
export const TEAMS = [
  team('irv', 'Ironvale', 'Forge', 'IRV', 'forge', ['#e2571e', '#17191d'],
    { jersey: '#1b1d22', pants: '#1b1d22', helmet: '#15171a', trim: '#e2571e', trim2: '#c9ccd1', stripe: '#e2571e', sock: '#1b1d22', mask: '#0c0d0f', ink: '#f4f4f2', edge: '#e2571e', glove: '#e2571e' },
    { jersey: '#f1f1ef', pants: '#c7cace', helmet: '#15171a', trim: '#e2571e', trim2: '#1b1d22', stripe: '#1b1d22', sock: '#1b1d22', mask: '#0c0d0f', ink: '#17191d', edge: '#e2571e' }, '#1a1c20'),
  team('pmc', 'Port Mercer', 'Corsairs', 'PMC', 'corsairs', ['#0f8f97', '#0a2036'],
    { jersey: '#0a7680', pants: '#eceef0', helmet: '#0a2036', trim: '#ffffff', trim2: '#0a2036', stripe: '#0a7680', sock: '#0a2036', mask: '#c9cdd2', ink: '#ffffff', edge: '#0a2036', glove: '#0a2036' },
    { jersey: '#f3f4f4', pants: '#0a2036', helmet: '#0a2036', trim: '#0f8f97', trim2: '#0a2036', stripe: '#0f8f97', sock: '#0a7680', mask: '#c9cdd2', ink: '#0a2036', edge: '#0f8f97' }, '#0a4a54'),
  team('rms', 'Red Mesa', 'Scorpions', 'RMS', 'scorpions', ['#e0b768', '#6d0f1c'],
    { jersey: '#8f1424', pants: '#cfae72', helmet: '#5d0d17', trim: '#d9b26a', trim2: '#3a0a10', stripe: '#8f1424', sock: '#8f1424', mask: '#e0b768', ink: '#f6ead0', edge: '#3a0a10', glove: '#f0e6d0' },
    { jersey: '#f4efe4', pants: '#8f1424', helmet: '#5d0d17', trim: '#8f1424', trim2: '#d9b26a', stripe: '#d9b26a', sock: '#8f1424', mask: '#e0b768', ink: '#8f1424', edge: '#d9b26a' }, '#7a1220'),
  team('sum', 'Summit City', 'Bighorns', 'SUM', 'bighorns', ['#d07a3c', '#173b30'],
    { jersey: '#1d4a3c', pants: '#efe6d4', helmet: '#efe6d4', trim: '#d07a3c', trim2: '#1d4a3c', stripe: '#d07a3c', sock: '#1d4a3c', mask: '#1d4a3c', ink: '#f3ead9', edge: '#d07a3c', glove: '#f3ead9' },
    { jersey: '#f5f0e4', pants: '#1d4a3c', helmet: '#efe6d4', trim: '#1d4a3c', trim2: '#d07a3c', stripe: '#d07a3c', sock: '#1d4a3c', mask: '#1d4a3c', ink: '#1d4a3c', edge: '#d07a3c' }, '#173b30'),
  team('ngf', 'Northgate', 'Frost', 'NGF', 'frost', ['#6fb7e6', '#12284f'],
    { jersey: '#16336a', pants: '#f0f3f6', helmet: '#eef2f6', trim: '#6fb7e6', trim2: '#ffffff', stripe: '#16336a', sock: '#16336a', mask: '#16336a', ink: '#ffffff', edge: '#6fb7e6', glove: '#6fb7e6' },
    { jersey: '#f4f6f8', pants: '#8fc4e6', helmet: '#eef2f6', trim: '#16336a', trim2: '#6fb7e6', stripe: '#16336a', sock: '#16336a', mask: '#16336a', ink: '#16336a', edge: '#6fb7e6' }, '#132c5c'),
  team('bay', 'Bayou', 'Herons', 'BAY', 'herons', ['#8fe0bd', '#3a1c66'],
    { jersey: '#432173', pants: '#e9e8ee', helmet: '#3a1c66', trim: '#8fe0bd', trim2: '#ffffff', stripe: '#432173', sock: '#432173', mask: '#8fe0bd', ink: '#ffffff', edge: '#8fe0bd', glove: '#8fe0bd' },
    { jersey: '#f3f2f6', pants: '#432173', helmet: '#3a1c66', trim: '#432173', trim2: '#8fe0bd', stripe: '#8fe0bd', sock: '#432173', mask: '#8fe0bd', ink: '#432173', edge: '#8fe0bd' }, '#38205f'),
];
export const teamById = id => TEAMS.find(t => t.id === id) || TEAMS[0];

export function drawMark(ctx, t, size) { ctx.save(); ctx.scale(size / 100, size / 100); marks[t.mark](ctx, ...t.colors); ctx.restore(); }
export function markCanvas(t, size = 256, pad = 0) { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.translate(pad, pad); drawMark(g, t, size - 2 * pad); return c; }
export function markTexture(t) { const x = new THREE.CanvasTexture(markCanvas(t, 256, 8)); x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 4; return x; }

const SURNAMES = 'ADAIR BASTIEN CALLOWAY DRUMMOND ELLERBE FONTAINE GREAVES HOLLOWAY IVERS JESSUP KINCADE LAMAR MERCADO NAKOA OYELARAN PRUITT QUARLES RAINES STROUD TALLEY UPTON VANCE WHITLOCK YARROW ZELL ABARA BECKFORD CORMIER DELACROIX EASTMAN FAUMUI GUIDRY HARGROVE ISOM JOLIET KEALOHA LANDRY MOSLEY NORWOOD OKAFOR PELLERIN RUTLEDGE SAVEA TREMBLAY UDOH VICKERS WINFIELD YOUNGBLOOD'.split(' ');
//            QB  RB  LT  LG  C   RG  RT  X   SL  TE  Z   LE  DT  DT  RE  LB  LB  CB  NB  CB  FS  SS
const NUMBERS = [7, 28, 74, 66, 58, 63, 77, 11, 83, 87, 18, 94, 98, 91, 56, 52, 45, 21, 24, 3, 31, 26];
/** The same squad every time for a given team. */
export function roster(t) {
  let s = [...t.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 2147483647;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647, pool = [...SURNAMES];
  return NUMBERS.map((n, role) => {
    const r = rnd(), low = role >= 2 && role <= 6 ? 50 : role >= 11 && role <= 14 ? 90 : 0;
    return {
      number: low ? n : Math.max(1, n + Math.floor(rnd() * 5) - 2), name: pool.splice(Math.floor(rnd() * pool.length), 1)[0],
      skin: r < .42 ? 0 : r < .72 ? 1 : 2, tint: .85 + rnd() * .3, sleeve: rnd() < .3 ? 1 : rnd() < .4 ? 2 : 0,
      sleeveColor: rnd() < .5 ? '#f0f0f0' : '#141518', shoe: ['#eceef0', '#16181b', '#eceef0', t.colors[0]][Math.floor(rnd() * 4)],
    };
  });
}
