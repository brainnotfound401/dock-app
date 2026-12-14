// Separate connection just for laptop sound. It runs in the background, apart from the screen,
// and hands sound straight to the audio-thread player, so drawing the dock never delays it.
let ws = null, link = null, rtt = 0, outLatMs = 0, rep = null, sync = false, timer = null, cfg = null, alive = false;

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

function open() {
  try { ws = new WebSocket(cfg.url); } catch (e) { retry(); return; }
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', token: cfg.token, name: cfg.name, role: 'audio' }));
  ws.onmessage = (m) => {
    if (typeof m.data !== 'string') {
      if (new Uint8Array(m.data, 0, 1)[0] === 2) { const pcm = m.data.slice(1); link.postMessage({ pcm }, [pcm]); }
      return;
    }
    let d; try { d = JSON.parse(m.data); } catch (err) { return; }
    if (d.type === 'paired') ws.send(JSON.stringify({ type: 'audio', on: true }));
    else if (d.type === 'need_pair' || d.type === 'unpaired') postMessage({ state: { on: false, reason: 'Pair this tablet with the laptop first' } });
    else if (d.type === 'audio_state') { sync = !!d.sync; link.postMessage({ cfg: { sync } }); postMessage({ state: d }); }
    else if (d.type === 'pong') { const r = performance.now() - d.t; if (r >= 0 && r < 2000) rtt = rtt ? rtt * 0.8 + r * 0.2 : r; }
  };
  ws.onclose = () => { if (alive) { postMessage({ reconnecting: true }); retry(); } };
  ws.onerror = () => { try { ws.close(); } catch (err) {} };
  clearInterval(timer);
  timer = setInterval(() => {
    if (!ws || ws.readyState !== 1) return;
    ws.send(JSON.stringify({ type: 'ping', t: performance.now() }));
    // total delay from laptop to tablet speaker, for Sync sound on the laptop
    if (sync && rep) ws.send(JSON.stringify({ type: 'audio_latency', ms: Math.round(rtt / 2 + rep.fillMs + outLatMs) }));
    postMessage({ rep, rtt: Math.round(rtt) });
  }, 1000);
}
function retry() { if (alive) setTimeout(open, 500); }
