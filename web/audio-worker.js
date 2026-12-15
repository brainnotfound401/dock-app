// Separate connection just for laptop sound. It runs in the background, apart from the screen,
// and hands sound straight to the audio-thread player, so drawing the dock never delays it.
//
// Sync: every bit of sound comes stamped with the laptop's clock. This worker learns the
// difference between the laptop's clock and the tablet's from quick pings, and tells the
// player and the laptop. The laptop then picks one fixed delay, and both play each moment
// at exactly "stamp + delay", so they stay together even when Wi-Fi speeds up or slows down.
let ws = null, link = null, rtt = 0, outLatMs = 0, rep = null, sync = false, timer = null, cfg = null, alive = false;
let clockOff = null, samples = [], maxLag = 0, lagFrom = 0, lastTs = 0, D = null, pingN = 0;
const absNow = () => performance.timeOrigin + performance.now();

onmessage = (e) => {
  const d = e.data;
  if (d.start) {
    cfg = d; outLatMs = d.outLatMs || 0; alive = true;
    link = d.port;
    link.onmessage = (m) => { rep = m.data; };
    open();
  } else if (d.stop) {
    alive = false; clearInterval(timer);
    try { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'audio', on: false })); } catch (err) {}
    try { ws && ws.close(); } catch (err) {}
  } else if (d.outLatMs != null) outLatMs = d.outLatMs;
};

function onPong(d) {
  const t1 = absNow(), r = t1 - d.t;
  if (!(r >= 0 && r < 2000)) return;
  rtt = rtt ? rtt * 0.8 + r * 0.2 : r;
  if (typeof d.lt !== 'number') return;                 // older laptop app
  // laptop time minus tablet time; the ping with the shortest round trip is the most exact
  samples.push({ r, off: d.lt - (d.t + t1) / 2, at: t1 });
  while (samples.length > 40) samples.shift();          // the last 20 seconds
  if (samples.length < 3) return;
  const best = samples.reduce((a, b) => (b.r < a.r ? b : a));
  if (clockOff === null || Math.abs(best.off - clockOff) > 50) clockOff = best.off;
  else clockOff += (best.off - clockOff) * 0.2;         // follow slow clock drift smoothly
  link.postMessage({ clockOff });
}

function onSound(buf) {
  const kind = new Uint8Array(buf, 0, 1)[0];
  if (kind === 2) { const pcm = buf.slice(1); link.postMessage({ pcm }, [pcm]); return; }
  if (kind !== 3) return;
  const ts = new DataView(buf, 1, 8).getFloat64(0, true), pcm = buf.slice(9);
  const durMs = (pcm.byteLength / 4) / 48;
  lastTs = absNow();
  // how late this sound arrived, in laptop time. The worst recent case decides the delay we need.
  if (clockOff !== null && absNow() > lagFrom) {
    const lag = absNow() + clockOff - (ts + durMs);
    maxLag = Math.max(lag, maxLag - 0.1);               // forgets slowly: 5 ms a second
  }
  link.postMessage({ pcm, ts }, [pcm]);
}

function open() {
  try { ws = new WebSocket(cfg.url); } catch (e) { retry(); return; }
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', token: cfg.token, name: cfg.name, role: 'audio' }));
  ws.onmessage = (m) => {
    if (typeof m.data !== 'string') { onSound(m.data); return; }
    let d; try { d = JSON.parse(m.data); } catch (err) { return; }
    if (d.type === 'paired') {
      ws.send(JSON.stringify({ type: 'audio', on: true, ts: true }));
      maxLag = 0; lagFrom = absNow() + 2500;            // ignore the first moments: sound that queued up while connecting
    }
    else if (d.type === 'need_pair' || d.type === 'unpaired') postMessage({ state: { on: false, reason: 'Pair this tablet with the laptop first' } });
    else if (d.type === 'audio_state') {
      sync = !!d.sync; D = sync && d.d ? d.d : null;
      link.postMessage({ cfg: { sync }, D });
      postMessage({ state: d });
    }
    else if (d.type === 'audio_sync') { D = sync ? d.d : null; link.postMessage({ D }); }
    else if (d.type === 'pong') onPong(d);
  };
  ws.onclose = () => { if (alive) { postMessage({ reconnecting: true }); retry(); } };
  ws.onerror = () => { try { ws.close(); } catch (err) {} };
  clearInterval(timer);
  timer = setInterval(() => {
    if (!ws || ws.readyState !== 1) return;
    ws.send(JSON.stringify({ type: 'ping', t: absNow() }));
    if (++pingN % 2) return;                            // pings twice a second, reports once
    const stamped = absNow() - lastTs < 3000;
    if (sync && stamped && clockOff !== null && absNow() > lagFrom) {
      // the delay this tablet needs: the worst lateness, plus the time its speaker takes, plus a margin
      ws.send(JSON.stringify({ type: 'audio_need', ms: Math.round(Math.max(0, maxLag) + outLatMs + 45) }));
    } else if (sync && rep) {
      // older laptop app: report the total delay, it follows that
      ws.send(JSON.stringify({ type: 'audio_latency', ms: Math.round(rtt / 2 + rep.fillMs + outLatMs) }));
    }
    postMessage({ rep, rtt: Math.round(rtt), clockOff, D, maxLag: Math.round(maxLag) });
  }, 500);
}
function retry() { if (alive) setTimeout(open, 500); }
