// Keyboard, gamepad and touch, reduced to one set of answers per frame.
const KEYS = { w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', shift: 'sprint' };
const PAD_THROW = [2, 0, 1, 3, 5]; // X A B Y RB
const LABELS = { keys: ['1', '2', '3', '4', '5'], pad: ['X', 'A', 'B', 'Y', 'RB'], touch: ['1', '2', '3', '4', '5'] };

export class Input {
  constructor() {
    this.device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
    this.held = new Set(); this.taps = new Set(); this.throwing = null; this.thrown = null; this.pad = []; this.stick = { x: 0, y: 0 }; this.flick = 0;
    addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase(), typing = /^(SELECT|INPUT)$/.test(e.target.tagName);
      if (this.active && !typing && (KEYS[k] || k === ' ')) e.preventDefault();
      if (e.repeat) return;
      this.use('keys');
      if (KEYS[k]) this.held.add(KEYS[k]);
      if (k === ' ' && this.active) this.taps.add('main'); if (k === 'q') this.taps.add('cutL'); if (k === 'e') this.taps.add('cutR'); if (k === 'c') this.taps.add('camera');
      if (k === 'escape' || k === 'p') this.taps.add('pause');
      if (k >= '1' && k <= '5' && k.length === 1) this.beginThrow(+k - 1);
    });
    addEventListener('keyup', e => { const k = e.key.toLowerCase(); this.held.delete(KEYS[k]); if (k >= '1' && k <= '5' && k.length === 1) this.endThrow(+k - 1); });
    addEventListener('blur', () => { this.held.clear(); this.throwing = null; });
    const base = document.getElementById('stick'), knob = base.firstElementChild; let id = null;
    const move = e => { const r = base.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / 52, y = (e.clientY - r.top - r.height / 2) / 52; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } this.stick = { x, y: -y }; knob.style.transform = `translate(${x * 40}px, ${y * 40}px)`; };
    base.addEventListener('pointerdown', e => { id = e.pointerId; base.setPointerCapture(id); this.use('touch'); move(e); });
    base.addEventListener('pointermove', e => { if (e.pointerId === id) move(e); });
    for (const n of ['pointerup', 'pointercancel']) base.addEventListener(n, e => { if (e.pointerId === id) { id = null; this.stick = { x: 0, y: 0 }; knob.style.transform = ''; } });
    document.getElementById('pads').addEventListener('pointerdown', e => { const d = e.target.closest('button')?.dataset.do; if (d) { e.preventDefault(); this.use('touch'); this.taps.add({ snap: 'snap', left: 'cutL', right: 'cutR', dive: 'dive' }[d]); } });
  }
  use(d) { if (d !== this.device) { this.device = d; this.onDevice?.(d); } }
  get labels() { return LABELS[this.device]; }
  beginThrow(i) { this.throwing ||= { i, at: performance.now() }; }
  endThrow(i) { if (this.throwing?.i === i) { this.thrown = { i, power: Math.min((performance.now() - this.throwing.at) / 320, 1) }; this.throwing = null; } }
  poll() {
    const p = [...(navigator.getGamepads?.() || [])].find(g => g?.connected && g.buttons.length >= 10);
    let x = +this.held.has('right') - +this.held.has('left'), y = +this.held.has('up') - +this.held.has('down'), sprint = this.held.has('sprint');
    if (this.device === 'touch') { ({ x, y } = this.stick); sprint = Math.hypot(x, y) > .92; }
    const nav = new Set();
    if (p) {
      const now = p.buttons.map(b => b.pressed || b.value > .5), hit = i => now[i] && !this.pad[i], up = i => !now[i] && this.pad[i];
      if (now.some((v, i) => v && !this.pad[i]) || Math.hypot(p.axes[0], p.axes[1]) > .4) this.use('pad');
      if (this.device === 'pad') {
        const l = Math.hypot(p.axes[0], p.axes[1]), k = l < .16 ? 0 : Math.min((l - .16) / .78, 1) / l;
        x = p.axes[0] * k; y = -p.axes[1] * k; sprint = now[7];
        if (hit(0)) this.taps.add('main'); if (hit(2)) this.taps.add('padX'); if (hit(9)) this.taps.add('pause'); if (hit(8)) this.taps.add('camera');
        PAD_THROW.forEach((b, i) => { if (hit(b)) this.beginThrow(i); if (up(b)) this.endThrow(i); });
        const f = Math.abs(p.axes[2] || 0) > .6 ? Math.sign(p.axes[2]) : 0; if (f && !this.flick) this.taps.add(f > 0 ? 'cutR' : 'cutL'); this.flick = f;
        const dir = Math.abs(p.axes[1]) > .6 ? Math.sign(p.axes[1]) : 0;
        if (hit(12) || (dir < 0 && this.dir !== dir)) nav.add('prev'); if (hit(13) || (dir > 0 && this.dir !== dir)) nav.add('next'); if (hit(14)) nav.add('left'); if (hit(15)) nav.add('right'); if (hit(0)) nav.add('ok'); if (hit(1)) nav.add('back'); this.dir = dir;
      }
      this.pad = now;
    }
    // Holding long enough is already a bullet.
    if (this.throwing && performance.now() - this.throwing.at > 340) this.endThrow(this.throwing.i);
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    const out = { x, y, sprint, taps: this.taps, thrown: this.thrown, nav };
    this.taps = new Set(); this.thrown = null;
    return out;
  }
}
