// Plays laptop sound on Android's audio thread, so a busy screen can never make it stutter.
// Keeps a small buffer that grows after a gap and shrinks back when things are smooth, and
// follows the laptop's clock by speeding up or slowing down a tiny bit instead of skipping.
const IN_RATE = 48000;

class DockPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cap = IN_RATE * 3;                       // 3 s ring buffer
    this.L = new Float32Array(this.cap);
    this.R = new Float32Array(this.cap);
    this.w = 0; this.r = 0; this.fill = 0;        // write index, read position, frames waiting
    this.base = IN_RATE / sampleRate;             // resample if the tablet does not run at 48 kHz
    this.minTarget = 0.08 * IN_RATE;
    this.target = this.minTarget;                 // how much sound to keep waiting
    this.started = false;
    this.fade = 0;                                // short fade-in after a restart (no clicks)
    this.under = 0; this.calm = 0; this.tick = 0;
    this.lastPush = 0; this.maxGap = 0;           // longest pause between deliveries, fades slowly
    this.link = null;
    this.port.onmessage = (e) => this.onMsg(e.data);
  }

  onMsg(d) {
    if (d.port) { this.link = d.port; this.link.onmessage = (e) => this.onMsg(e.data); return; }
    if (d.pcm) this.push(new Int16Array(d.pcm));
    if (d.cfg) this.minTarget = (d.cfg.sync ? 0.12 : 0.08) * IN_RATE, this.target = Math.max(this.target, this.minTarget);
  }

  push(p) {
    // measure how choppy delivery is, and keep enough sound waiting to cover the longest pause
    if (this.lastPush) {
      const gap = currentTime - this.lastPush;
      this.maxGap = Math.max(gap, this.maxGap * 0.998);      // fades over about 20 s of smooth delivery
      const want = Math.min(1.0, this.maxGap + 0.06) * IN_RATE;
      if (want > this.target) this.target = want;
    }
    this.lastPush = currentTime;
    const n = p.length >> 1;
    if (this.fill + n >= this.cap - 1024) return;
    for (let i = 0, j = 0; i < n; i++, j += 2) {
      const k = (this.w + i) % this.cap;
      this.L[k] = p[j] / 32768; this.R[k] = p[j + 1] / 32768;
    }
    this.w = (this.w + n) % this.cap;
    this.fill += n;
    // far too much waiting (laptop sent a burst after a stall): jump close to live
    const max = this.target + 0.35 * IN_RATE;      // Wi-Fi can deliver sound in bursts: allow for them
    if (this.fill > max) { const drop = this.fill - this.target; this.r = (this.r + drop) % this.cap; this.fill -= drop; }
  }

  process(_in, outputs) {
    const out = outputs[0], oL = out[0], oR = out[1] || out[0], N = oL.length;
    if (!this.started) {
      if (this.fill >= this.target) { this.started = true; this.fade = 0; }
      else { oL.fill(0); if (out[1]) oR.fill(0); this.report(); return true; }
    }
    // follow the laptop's clock: at most 0.4% faster or slower, which you can't hear
    const err = (this.fill - this.target) / IN_RATE;
    const step = this.base * (1 + Math.max(-0.004, Math.min(0.004, err * 0.04)));
    if (this.fill < N * step + 2) {                 // ran dry: wait for a bit more next time
      this.started = false; this.under++; this.calm = 0;
      // a bad connection: wait for more (up to 1 s). Steady sound matters more than a short delay.
      this.target = Math.min(1.0 * IN_RATE, this.target + 0.08 * IN_RATE);
      oL.fill(0); if (out[1]) oR.fill(0); this.report(); return true;
    }
    let r = this.r;
    for (let i = 0; i < N; i++) {
      const i0 = Math.floor(r), f = r - i0, a = i0 % this.cap, b = (i0 + 1) % this.cap;
      let g = 1;
      if (this.fade < 256) { g = this.fade / 256; this.fade++; }
      oL[i] = (this.L[a] + (this.L[b] - this.L[a]) * f) * g;
      if (out[1]) oR[i] = (this.R[a] + (this.R[b] - this.R[a]) * f) * g;
      r += step;
    }
    this.fill -= r - this.r;
    this.r = r % this.cap;
    // 30 s without a gap: try a slightly smaller buffer (less delay)
    this.calm += N;
    const floor = Math.max(this.minTarget, Math.min(1.0, this.maxGap + 0.06) * IN_RATE);
    if (this.calm > 10 * sampleRate && this.target > floor) { this.target = Math.max(floor, this.target - 0.01 * IN_RATE); this.calm = 0; }
    this.report();
    return true;
  }

  report() {
    if (++this.tick % 64) return;                 // about 6 times a second
    const m = { fillMs: this.fill / 48, targetMs: this.target / 48, under: this.under };
    if (this.link) this.link.postMessage(m);
    this.port.postMessage(m);
  }
}
registerProcessor('dock-player', DockPlayer);
