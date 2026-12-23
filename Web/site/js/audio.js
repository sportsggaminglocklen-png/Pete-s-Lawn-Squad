// All sound is synthesized: crowd bed, swells, hits, whistle.
export class Sound {
  constructor() { this.volume = .6; this.level = .2; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const c = this.ctx = new C(), n = c.sampleRate * 4, b = this.noise = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ++ch) { const d = b.getChannelData(ch); let p = 0; for (let i = 0; i < n; ++i) { p = p * .97 + (Math.random() * 2 - 1) * .24; d[i] = p; } }
    this.out = c.createGain(); this.out.gain.value = this.volume; this.out.connect(c.destination);
    this.beds = [[320, .7, .55], [900, .9, .32], [2100, 1.2, .10]].map(([f, q, g], i) => {
      const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = .9 + i * .13;
      const f1 = c.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = f; f1.Q.value = q; const v = c.createGain(); v.gain.value = 0;
      const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = .11 + i * .07; lg.gain.value = .03; lfo.connect(lg).connect(v.gain); lfo.start();
      s.connect(f1).connect(v).connect(this.out); s.start(); return [v, g];
    });
    this.crowd(this.level);
  }
  set(v) { this.volume = v; if (this.out) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, .05); }
  crowd(level, speed = .6) { this.level = level; if (this.ctx) for (const [v, g] of this.beds) v.gain.setTargetAtTime(g * level * 1.6, this.ctx.currentTime, speed); }
  burst(freq, q, gain, length, type = 'lowpass') {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.001, t + length);
    s.connect(f).connect(g).connect(this.out); s.start(t, Math.random() * 3, length + .05);
  }
  tone(f0, f1, gain, length) { if (!this.ctx) return; const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + length); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.001, t + length); o.connect(g).connect(this.out); o.start(t); o.stop(t + length); }
  hit() { this.burst(260, .8, 2.6, .20); this.burst(2400, 1, .7, .06, 'bandpass'); this.tone(120, 48, .8, .16); }
  pop() { this.burst(900, 1, 1, .07); }
  snap() { this.burst(500, 1, .8, .08); }
  whistle() {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.10, t + .02); g.gain.setValueAtTime(.10, t + .34); g.gain.linearRampToValueAtTime(0, t + .42); g.connect(this.out);
    for (const f of [2350, 2520]) { const o = c.createOscillator(), l = c.createOscillator(), lg = c.createGain(); o.type = 'triangle'; o.frequency.value = f; l.frequency.value = 38; lg.gain.value = 90; l.connect(lg).connect(o.frequency); o.connect(g); o.start(t); l.start(t); o.stop(t + .45); l.stop(t + .45); }
  }
}
