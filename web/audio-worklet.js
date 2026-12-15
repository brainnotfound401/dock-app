// Plays laptop sound on Android's audio thread, so a busy screen can never make it stutter.
//
// Two ways of playing:
// - Sync on (sound comes stamped with the laptop's clock): each moment is played at exactly
//   "laptop time it was recorded + D". The laptop plays its speakers at the same "+ D", so both
//   stay together. Small errors are fixed by playing up to 0.6% faster or slower (you can't hear
//   it); big ones by a short skip or pause.
// - Sync off: keep a small buffer that grows after a gap and shrinks back when things are smooth.
const IN_RATE = 48000;

class DockPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cap = IN_RATE * 3;                       // 3 s ring buffer
    this.L = new Float32Array(this.cap);
    this.R = new Float32Array(this.cap);
    this.w = 0; this.r = 0; this.fill = 0;        // write index, read position, frames waiting
    this.W = 0;                                   // frames written in total (read position = W - fill)
    this.base = IN_RATE / sampleRate;             // resample if the tablet does not run at 48 kHz
    this.minTarget = 0.08 * IN_RATE;
    this.target = this.minTarget;                 // how much sound to keep waiting (sync off)
    this.started = false;
    this.fade = 0;                                // short fade-in after a restart (no clicks)
    this.under = 0; this.calm = 0; this.tick = 0;
    this.lastPush = 0; this.maxGap = 0;           // longest pause between deliveries, fades slowly
    this.link = null;
    // sync
    this.D = null;                                // agreed delay, ms
    this.clockOff = null;                         // laptop clock minus tablet clock, ms
    this.ctxOff = null;                           // tablet time a sample is heard = currentTime * 1000 + ctxOff
    this.anchors = [];                            // [frame number, laptop time of that frame]
    this.nextTs = null;                           // laptop time just after the newest sound
    this.err = 0; this.skips = 0; this.holds = 0; this.offMin = 1e9; this.offMax = -1e9;
    this.port.onmessage = (e) => this.onMsg(e.data);
  }

  onMsg(d) {
    if (d.port) { this.link = d.port; this.link.onmessage = (e) => this.onMsg(e.data); return; }
    if (d.pcm) this.push(new Int16Array(d.pcm), d.ts);
    if (d.cfg) this.minTarget = (d.cfg.sync ? 0.12 : 0.08) * IN_RATE, this.target = Math.max(this.target, this.minTarget);
    if ('D' in d) this.D = d.D || null;
    if (d.clockOff != null) this.clockOff = d.clockOff;
    if (d.ctxOff != null) this.ctxOff = d.ctxOff;
  }

  synced() { return this.D !== null && this.clockOff !== null && this.ctxOff !== null && this.anchors.length > 0; }

  write(p, n, silent) {
    for (let i = 0, j = 0; i < n; i++, j += 2) {
      const k = (this.w + i) % this.cap;
      this.L[k] = silent ? 0 : p[j] / 32768; this.R[k] = silent ? 0 : p[j + 1] / 32768;
    }
    this.w = (this.w + n) % this.cap; this.fill += n; this.W += n;
  }

  drop(n) { n = Math.min(n, this.fill); this.r = (this.r + n) % this.cap; this.fill -= n; }

  push(p, ts) {
    const n = p.length >> 1;
    if (ts != null) {
      // stamped sound: keep the buffer a continuous timeline. A gap (sound dropped on the way)
      // is filled with silence so everything after it still lines up.
      if (this.nextTs !== null) {
        const gap = ts - this.nextTs;
        if (gap > 25 && gap < 1000) {
          const g = Math.round(gap * 48);
          if (this.fill + g < this.cap - 4096) this.write(null, g, true);
        }
      }
      if (this.fill + n >= this.cap - 2048) this.drop(this.fill - IN_RATE);   // way too much waiting: keep 1 s
      this.anchors.push([this.W, ts]);
      if (this.anchors.length > 400) this.anchors.splice(0, this.anchors.length - 400);
      this.nextTs = ts + n / 48;
      this.write(p, n, false);
      if (this.synced()) return;
    }
    // ---- sync off: measure how choppy delivery is, and keep enough sound waiting to cover it
    if (this.lastPush) {
      const gap = currentTime - this.lastPush;
      this.maxGap = Math.max(gap, this.maxGap * 0.998);      // fades over about 20 s of smooth delivery
      const want = Math.min(1.0, this.maxGap + 0.06) * IN_RATE;
      if (want > this.target) this.target = want;
    }
    this.lastPush = currentTime;
    if (ts == null) {
      if (this.fill + n >= this.cap - 1024) return;
      this.write(p, n, false);
    }
    // far too much waiting (laptop sent a burst after a stall): jump close to live
    const max = this.target + 0.35 * IN_RATE;
    if (this.fill > max) this.drop(this.fill - this.target);
  }

  // laptop time of the frame about to be played
  stampAt(R) {
    const a = this.anchors;
    while (a.length > 1 && a[1][0] <= R) a.shift();
    if (!a.length || a[0][0] > R) return null;
    return a[0][1] + (R - a[0][0]) / 48;
  }

  process(_in, outputs) {
    const out = outputs[0], oL = out[0], oR = out[1] || out[0], N = oL.length;
    const silence = () => { oL.fill(0); if (out[1]) oR.fill(0); };
    if (this.synced()) { this.playSynced(oL, oR, out, N, silence); this.report(); return true; }
    if (!this.started) {
      if (this.fill >= this.target) { this.started = true; this.fade = 0; }
      else { silence(); this.report(); return true; }
    }
    // follow the laptop's clock: at most 0.4% faster or slower, which you can't hear
    const err = (this.fill - this.target) / IN_RATE;
    const step = this.base * (1 + Math.max(-0.004, Math.min(0.004, err * 0.04)));
    if (this.fill < N * step + 2) {                 // ran dry: wait for a bit more next time
      this.started = false; this.under++; this.calm = 0;
      this.target = Math.min(1.0 * IN_RATE, this.target + 0.08 * IN_RATE);
      silence(); this.report(); return true;
    }
    this.render(oL, oR, out, N, step);
    // 10 s without a gap: try a slightly smaller buffer (less delay)
    this.calm += N;
    const floor = Math.max(this.minTarget, Math.min(1.0, this.maxGap + 0.06) * IN_RATE);
    if (this.calm > 10 * sampleRate && this.target > floor) { this.target = Math.max(floor, this.target - 0.01 * IN_RATE); this.calm = 0; }
    this.report();
    return true;
  }

  playSynced(oL, oR, out, N, silence) {
    // which laptop moment should be coming out of the speaker now?
    const heard = currentTime * 1000 + this.ctxOff;          // tablet time this block is heard
    const want = heard + this.clockOff - this.D;             // laptop time that belongs there
    let cur = this.stampAt(this.W - this.fill);
    if (cur === null) { silence(); return; }
    let err = cur - want;                                    // > 0: we are early, < 0: late
    if (err < -30) {                                         // late: skip ahead to the right moment
      this.drop(Math.round(-err * 48));
      this.skips++; this.fade = 0;
      cur = this.stampAt(this.W - this.fill);
      if (cur === null) { silence(); this.holds++; return; }
      err = cur - want;
    }
    if (err > 30) { silence(); this.holds++; this.fade = 0; return; }   // early: wait for the moment
    // fine steering, at most 0.6% faster or slower
    const step = this.base * (1 - Math.max(-0.006, Math.min(0.006, err * 0.0006)));
    if (this.fill < N * step + 2) { silence(); this.under++; return; }   // sound has not arrived yet
    this.err = this.err * 0.98 + err * 0.02;
    // what we actually play, in "ms after it was recorded" (should stay at D)
    const off = heard + this.clockOff - cur;
    this.offMin = Math.min(this.offMin, off); this.offMax = Math.max(this.offMax, off);
    this.render(oL, oR, out, N, step);
  }

  render(oL, oR, out, N, step) {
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
  }

  report() {
    if (++this.tick % 64) return;                 // about 6 times a second
    const m = { fillMs: this.fill / 48, targetMs: this.target / 48, under: this.under };
    if (this.synced()) {
      Object.assign(m, { mode: 'sync', D: this.D, errMs: +this.err.toFixed(1), skips: this.skips, holds: this.holds,
        playMin: Math.round(this.offMin), playMax: Math.round(this.offMax) });
      this.offMin = 1e9; this.offMax = -1e9;
    }
    if (this.link) this.link.postMessage(m);
    this.port.postMessage(m);
  }
}
registerProcessor('dock-player', DockPlayer);
