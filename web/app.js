(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------- icons ---------- */
const ICONS = {
  usb: '<path d="M12 3v13M9 6l3-3 3 3M12 16a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM12 10l-5 3v2M12 8l5 2v2"/>',
  bt: '<path d="M7 7l10 10-5 5V2l5 5L7 17"/>',
  laptop: '<rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 20h20"/>',
  battery: '<rect x="3" y="7" width="15" height="10" rx="2"/><path d="M21 11v2"/>',
  batteryc: '<rect x="3" y="7" width="15" height="10" rx="2"/><path d="M21 11v2M11 9l-2 3h4l-2 3"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  prev: '<path d="M6 5v14M19 5L9 12l10 7z"/>',
  next: '<path d="M18 5v14M5 5l10 7-10 7z"/>',
  play: '<path d="M8 5v14l11-7z" fill="currentColor"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/>',
  chevL: '<path d="M15 5l-7 7 7 7"/>',
  chevR: '<path d="M9 5l7 7-7 7"/>',
  ext: '<rect x="2" y="4" width="13" height="10" rx="2"/><rect x="9" y="10" width="13" height="10" rx="2"/>',
  mir: '<rect x="3" y="3" width="13" height="10" rx="2"/><rect x="8" y="9" width="13" height="10" rx="2" stroke-dasharray="3 3"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 4 4 3-3 4 4"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.5A3.3 3.3 0 0 0 7 18z"/>',
  rain: '<path d="M7 15h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.5A3.3 3.3 0 0 0 7 15zM8 18l-1 3M12 18l-1 3M16 18l-1 3"/>',
  snow: '<path d="M7 15h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.5A3.3 3.3 0 0 0 7 15zM8 19h.01M12 20h.01M16 19h.01"/>',
  storm: '<path d="M7 15h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.5A3.3 3.3 0 0 0 7 15zM13 15l-2 4h3l-2 4"/>',
  fog: '<path d="M4 10h16M6 14h12M8 18h8M7 6h10"/>',
  speaker: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/>',
  tablet: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M11 18h2"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'
};
const svg = (name, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
$$('[data-i]').forEach((el) => { el.innerHTML = svg(el.dataset.i, el.closest('.seg') ? 20 : 22); });

/* ---------- fit the 1280x800 stage to any screen ---------- */
const stage = $('#stage');
function fit() {
  const s = Math.min(innerWidth / 1280, innerHeight / 800);
  stage.style.transform = `translate(-50%,-50%) scale(${s})`;
}
addEventListener('resize', fit); fit();

/* ---------- small database for photos ---------- */
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('dock', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('photos', { autoIncrement: true }); r.result.createObjectStore('kv'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(store, mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
    t.onerror = () => rej(t.error);
  });
}
const dbAll = (store) => tx(store, 'readonly', (s) => s.getAll());
const dbGet = (store, key) => tx(store, 'readonly', (s) => s.get(key));

/* ---------- LED clock ---------- */
const H = 11;
const hseg = (x0, x1, cy) => [[x0 + H, cy - H], [x1 - H, cy - H], [x1, cy], [x1 - H, cy + H], [x0 + H, cy + H], [x0, cy]];
const vseg = (y0, y1, cx) => [[cx - H, y0 + H], [cx, y0], [cx + H, y0 + H], [cx + H, y1 - H], [cx, y1], [cx - H, y1 - H]];
const SEG = { a: hseg(15, 85, 11), b: vseg(15, 91, 89), c: vseg(99, 175, 89), d: hseg(15, 85, 179), e: vseg(99, 175, 11), f: vseg(15, 91, 11), g: hseg(15, 85, 95) };
const ON = { '0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg', '5': 'acdfg', '6': 'acdefg', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', ' ': '' };
const OX = [20, 160, 380, 520];
const pts = (p) => p.map((q) => q[0] + ',' + q[1]).join(' ');
let lastKey = '';
function drawClock() {
  const d = new Date();
  const h24 = d.getHours(), m = d.getMinutes(), sec = d.getSeconds();
  const head = sec + d.getMilliseconds() / 1000;
  const h12 = h24 % 12 || 12;
  const hs = String(h12).padStart(2, '0'), ms = String(m).padStart(2, '0');
  const chars = [h12 < 10 ? ' ' : hs[0], hs[1], ms[0], ms[1]];
  const colon = head % 1 < 0.65;
  const key = chars.join('') + colon;
  if (key !== lastKey) {
    lastKey = key;
    let lit = '';
    const shift = chars[0] === ' ' ? -70 : 0;
    $('#ampm').style.left = (300 + shift) + 'px';
    chars.forEach((c, i) => {
      lit += `<g transform='translate(${OX[i] + shift},16) scale(1.2)' fill='#fff'>` + ON[c].split('').map((k) => `<polygon points='${pts(SEG[k])}'/>`).join('') + '</g>';
    });
    if (colon) lit += `<rect x='${319 + shift}' y='85' width='22' height='22' rx='4' fill='#fff'/><rect x='${319 + shift}' y='153' width='22' height='22' rx='4' fill='#fff'/>`;
    const url = `url("data:image/svg+xml;utf8,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='660' height='260' viewBox='0 0 660 260'>" + lit + '</svg>')}")`;
    $$('.lit').forEach((el) => { el.style.webkitMaskImage = url; el.style.maskImage = url; });
  }
  $('#am').textContent = h24 < 12 ? 'AM' : 'PM';
  $('#datel').textContent = (d.toLocaleDateString('en-US', { weekday: 'long' }) + ', ' + d.getDate() + ' ' + d.toLocaleDateString('en-US', { month: 'long' })).toUpperCase();
}
setInterval(drawClock, 250); drawClock();   // 4 times a second is enough for the colon blink

let clockUrl = null;
async function loadClockPhoto() {
  const blob = await dbGet('kv', 'clock').catch(() => null);
  if (clockUrl) URL.revokeObjectURL(clockUrl);
  clockUrl = blob ? URL.createObjectURL(blob) : null;
  const f = $('#fill');
  f.style.backgroundImage = clockUrl ? `url("${clockUrl}")` : 'none';
  f.style.filter = clockUrl ? 'brightness(1.8)' : 'none';
}

/* ---------- slideshow ---------- */
let photos = [], idx = 0, lastSwap = Date.now();
async function loadPhotos() {
  const blobs = await dbAll('photos').catch((e) => { showMsg('Photo storage error: ' + (e && e.name)); return []; });
  photos.forEach((p) => URL.revokeObjectURL(p));
  photos = blobs.map((b) => URL.createObjectURL(b));
  idx = 0; lastSwap = Date.now();
  const box = $('#slides'); box.innerHTML = '';
  photos.forEach((u) => { const im = document.createElement('img'); im.className = 'slide'; im.src = u; im.alt = ''; box.appendChild(im); });
  $('#showEmpty').hidden = photos.length > 0;
  const many = photos.length > 1;
  $('#sPrev').hidden = $('#sNext').hidden = !many;
  const dots = $('#dots'); dots.hidden = !many || photos.length > 12; dots.innerHTML = '';
  if (photos.length <= 12) photos.forEach((_, i) => { const b = document.createElement('button'); b.setAttribute('aria-label', 'Photo ' + (i + 1)); b.innerHTML = '<span></span>'; b.onclick = () => go(i); dots.appendChild(b); });
  $('#mShowSub').textContent = inDream() ? 'Add photos in the Dock app' : photos.length ? photos.length + ' photo' + (photos.length > 1 ? 's' : '') + ' in the slideshow' : 'Pick pictures from your tablet';
  paintShow();
}
function paintShow() {
  $$('.slide').forEach((el, i) => el.classList.toggle('on', i === idx));
  $$('#dots button').forEach((el, i) => el.classList.toggle('on', i === idx));
  $('#counter').textContent = photos.length ? String(idx + 1).padStart(2, '0') + ' / ' + String(photos.length).padStart(2, '0') : '00 / 00';
}
function go(i) { if (!photos.length) return; idx = ((i % photos.length) + photos.length) % photos.length; lastSwap = Date.now(); paintShow(); }
$('#sPrev').onclick = () => go(idx - 1);
$('#sNext').onclick = () => go(idx + 1);
setInterval(() => { if (photos.length > 1 && Date.now() - lastSwap > (saverOn() ? 10000 : 4500)) go(idx + 1); }, 1000);

/* ---------- laptop link: USB / Wi-Fi (WebSocket) or Bluetooth (Android app) ---------- */
let link = localStorage.getItem('link') || 'usb';
let wifiFails = 0;
let ws = null, connected = false, linked = false, needPair = false, laptopName = '', np = null, npAt = 0, retry = null, btState = 'off';
let weather = null, lapNotifs = [];
// old versions kept a typed Wi-Fi address in 'addr': move it to the Wi-Fi setting
(() => { const old = localStorage.getItem('addr'); if (old && !old.startsWith('127.')) { localStorage.setItem('wifiAddr', old); localStorage.setItem('link', 'wifi'); } localStorage.removeItem('addr'); })();
const addr = () => link === 'wifi' ? (localStorage.getItem('wifiAddr') || '') : '127.0.0.1:8765';
const hasBt = () => !!(window.DockNative && DockNative.btConnect);
const btAddr = () => localStorage.getItem('btAddr') || '';
const myName = () => { try { if (window.DockNative && DockNative.deviceName) return DockNative.deviceName(); } catch (e) {} const m = navigator.userAgent.match(/Android [^;]+; ([^)]+?)(?: Build|\))/); return (m && m[1]) || 'Tablet'; };

function handleMsg(d) {
  if (d.type === 'need_pair') {
    connected = false; needPair = true; laptopName = d.laptop || 'your laptop'; localStorage.removeItem('pairToken');
    openPair(!!d.approve); paintLink();
    if (d.approve) sendRaw({ type: 'pair_request', name: myName() });   // the laptop shows "Allow?"
  }
  else if (d.type === 'pair_wait') { $('#pairWaitText').innerHTML = 'Click <b>Allow</b> on ' + esc(d.laptop || 'your laptop') + '.'; }
  else if (d.type === 'paired') {
    if (d.token) localStorage.setItem('pairToken', d.token);
    connected = true; needPair = false; laptopName = d.laptop || ''; closePair(); paintLink(); pollNotifs();
    if (viewOn) startStream();
    if (d.new) openPerms();
    sendJSON({ type: 'tablet_info', w: Math.round(Math.max(screen.width, screen.height) * (devicePixelRatio || 1)),
               h: Math.round(Math.min(screen.width, screen.height) * (devicePixelRatio || 1)) });
  }
  else if (d.type === 'pair_failed') {
    if (d.code_needed || !$('#pairWait').hidden) showCodeArea();
    $('#pairErr').textContent = d.reason || 'That code did not work.'; $('#pairBtn').disabled = false;
  }
  else if (d.type === 'unpaired') { localStorage.removeItem('pairToken'); connected = false; needPair = true; stopSpeaker(); openPair(); paintLink(); }
  else if (!connected) return;   // nothing else counts until this tablet has paired
  else if (d.type === 'now_playing') { np = d; npAt = Date.now(); }
  else if (d.type === 'art') { artGot = { key: d.key, src: d.src }; paintArt(); }
  else if (d.type === 'monitors') { const before = realScreens().length; mons = d.list || []; paintMons(); if (viewOn && realScreens().length !== before) applyView(); }
  else if (d.type === 'weather') { weather = d; paintWeather(); }
  else if (d.type === 'stats') { stats = d; statsAt = Date.now(); paintStats(); }
  else if (d.type === 'notifications') { lapNotifs = (d.list || []).map((n) => ({ ...n, from: 'laptop' })); pollNotifs(); }
  else if (d.type === 'audio_state') { onAudioState(d); }
  else if (d.type === 'pong') { const r = performance.now() - d.t; if (r >= 0 && r < 2000) rtt = rtt ? rtt * 0.8 + r * 0.2 : r; }
  else if (d.type === 'extend_setup') { setupStatus(d.state); if (d.state === 'declined') askedExtend = false; }
  else if (d.type === 'cur' || d.type === 'cur_img') onCursor(d);
  else if (d.type === 'screen_off') { $('#scrInfo').textContent = d.reason || 'Screen sharing is off on the laptop'; }
}
function hello() { sendRaw({ type: 'hello', token: localStorage.getItem('pairToken') || null, name: myName() }); }
function lost() { connected = false; linked = false; np = null; lapNotifs = []; if (!useWorklet) stopSpeaker(); }
function dropLink() {
  clearTimeout(retry);
  if (ws) { try { ws.onclose = null; ws.close(); } catch (e) {} ws = null; }
  if (hasBt()) { try { DockNative.btDisconnect(); } catch (e) {} }
  lost(); stopSpeaker(); btState = 'off';
}
function connect() {
  dropLink(); paintLink();
  if (link === 'bt') { connectBt(); return; }
  if (!addr()) { paintLink(); return; }                // Wi-Fi: pick a laptop first
  try { ws = new WebSocket('ws://' + addr()); } catch (e) { retry = setTimeout(connect, 3000); return; }
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => { linked = true; paintLink(); hello(); };
  ws.onmessage = (m) => {
    if (typeof m.data !== 'string') {              // 1 = screen picture, 2 = laptop sound
      const kind = new Uint8Array(m.data, 0, 1)[0];
      if (kind === 1) onFrame(new Blob([new Uint8Array(m.data, 1)], { type: 'image/jpeg' }));
      else if (kind === 4) onFrame(m.data);          // 4 = only the parts of the screen that changed
      else if (kind === 2) onAudio(m.data);
      return;
    }
    try { handleMsg(JSON.parse(m.data)); } catch (e) {}
  };
  ws.onclose = () => {
    lost(); paintLink(); if (viewOn) $('#scrInfo').textContent = 'Laptop disconnected, retrying...';
    // on Wi-Fi the laptop may have a new address: every third failure, look for it again
    if (link === 'wifi' && ++wifiFails % 3 === 0) scan(true);
    retry = setTimeout(connect, 2000);
  };
  ws.addEventListener('open', () => { wifiFails = 0; });
  ws.onerror = () => { try { ws.close(); } catch (e) {} };
}
function connectBt() {
  clearTimeout(retry);
  if (link !== 'bt' || !hasBt() || !btAddr()) { paintLink(); return; }
  btState = 'connecting'; paintLink();
  try { DockNative.btConnect(btAddr()); } catch (e) { btState = 'error'; paintLink(); }
}
// called by the Android app
window.onBtLine = (line) => { try { handleMsg(JSON.parse(line)); } catch (e) {} };
window.onBtState = (state) => {
  btState = state;
  if (state === 'connected') { linked = true; hello(); } else lost();
  paintLink(); pollNotifs();
  if (link === 'bt' && (state === 'closed' || state.startsWith('error'))) retry = setTimeout(connectBt, 5000);
};
function sendRaw(o) {
  const s = JSON.stringify(o);
  if (link === 'bt') { if (linked && hasBt()) DockNative.btSend(s); return; }
  if (ws && ws.readyState === 1) ws.send(s);
}
function sendJSON(o) { if (connected) sendRaw(o); }
function send(action) { sendJSON({ type: 'cmd', action }); }
function paintLink() {
  $('#linkDot').classList.toggle('on', connected);
  let title, detail;
  if (linked && needPair && !connected) { title = 'Pair with your laptop'; detail = 'Type the code from Dock Companion'; }
  else if (link === 'bt') {
    if (!hasBt()) { title = 'Bluetooth needs the Android app'; detail = 'Use USB in the browser'; }
    else if (!btAddr()) { title = 'Pick your laptop'; detail = 'Menu > Bluetooth laptop'; }
    else if (connected) { title = 'Laptop connected'; detail = 'Bluetooth, ' + (localStorage.getItem('btName') || btAddr()); }
    else if (btState === 'connecting') { title = 'Connecting...'; detail = 'Bluetooth, ' + (localStorage.getItem('btName') || btAddr()); }
    else { title = 'Laptop not connected'; detail = btState.startsWith('error') ? 'Is Dock Companion running? Retrying...' : 'Retrying...'; }
  } else if (link === 'wifi' && !addr()) {
    title = 'Pick your laptop'; detail = 'Menu > Connection > Scan';
  } else {
    title = connected ? 'Laptop connected' : 'Laptop not connected';
    detail = connected ? (laptopName || localStorage.getItem('wifiName') || 'Laptop') + ', ' + (link === 'wifi' ? 'Wi-Fi' : 'USB')
                       : (link === 'wifi' ? 'Looking for ' + (localStorage.getItem('wifiName') || 'the laptop') + '...' : 'Open Dock Companion on your laptop');
  }
  $('#chipTitle').textContent = title; $('#chipDetail').textContent = detail;
  $$('.seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.link === link)));
  $('#mSrc').textContent = connected ? (np && np.app ? np.app : 'Connected') : 'Not connected';
  paintSpeaker();
}

/* ---------- pairing and permissions ---------- */
function showCodeArea() { $('#pairWait').hidden = true; $('#pairCodeArea').hidden = false; $('#pairBtn').hidden = false; setTimeout(() => $('#pairCode').focus(), 50); }
function openPair(waitForAllow) {
  const s = $('#pairSheet');
  $('#pairWait').hidden = !waitForAllow; $('#pairCodeArea').hidden = !!waitForAllow; $('#pairBtn').hidden = !!waitForAllow;
  if (!s.hidden) return;
  $('#pairLaptop').textContent = laptopName ? 'Laptop found: ' + laptopName : '';
  $('#pairErr').textContent = ''; $('#pairCode').value = ''; $('#pairBtn').disabled = false;
  s.hidden = false; if (!waitForAllow) setTimeout(() => $('#pairCode').focus(), 50);
}
function closePair() { $('#pairSheet').hidden = true; }
$('#pairBtn').onclick = () => {
  const code = $('#pairCode').value.trim();
  if (!code) { $('#pairErr').textContent = 'Type the code shown on your laptop.'; return; }
  $('#pairErr').textContent = 'Pairing...'; $('#pairBtn').disabled = true;
  sendRaw({ type: 'pair', code, name: myName() });
  setTimeout(() => { if (!connected) $('#pairBtn').disabled = false; }, 4000);
};
$('#pairCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#pairBtn').click(); });
$('#pairLater').onclick = () => { if (!$('#pairWait').hidden) sendRaw({ type: 'pair_cancel' }); closePair(); };
$('#pairUseCode').onclick = () => { $('#pairErr').textContent = ''; showCodeArea(); };

function paintPerms() {
  const nat = window.DockNative;
  const n = nat && nat.hasNotificationAccess && nat.hasNotificationAccess();
  const b = nat && nat.btPermission && nat.btPermission();
  $('#pNotif').textContent = !nat ? 'Android app only' : n ? 'Allowed' : 'Allow';
  $('#pNotif').classList.toggle('done', !!n);
  $('#pBt').textContent = !nat ? 'Android app only' : b ? 'Allowed' : 'Allow';
  $('#pBt').classList.toggle('done', !!b);
}
function openPerms() { $('#permLaptop').textContent = laptopName || 'your laptop'; paintPerms(); $('#permSheet').hidden = false; }
$('#pNotif').onclick = () => { if (window.DockNative && DockNative.openNotificationAccess) DockNative.openNotificationAccess(); };
$('#pBt').onclick = () => { if (window.DockNative && DockNative.requestBt) DockNative.requestBt(); setTimeout(paintPerms, 1500); };
$('#permDone').onclick = () => { $('#permSheet').hidden = true; };
setInterval(() => { if (!$('#permSheet').hidden) paintPerms(); }, 1500);
$('#mPair').onclick = () => { if (linked) { localStorage.removeItem('pairToken'); connected = false; needPair = true; openPair(); paintLink(); } else { $('#menuStatus').textContent = 'Open Dock Companion on the laptop first'; } };

/* ---------- laptop sound on the tablet speakers ---------- */
// Sound gets its own connection (a background worker) and its own player on Android's audio
// thread (AudioWorklet), so drawing the dock can never make it stutter. Very old WebViews
// without AudioWorklet use the simple player further down.
let actx = null, aGain = null, playAt = 0, spk = false, spkWait = false, aChunks = 0, spkSync = false, rtt = 0, aheadAvg = 0;
let aNode = null, aWorker = null, aRep = null, useWorklet = false;
window.__dockSound = () => useWorklet
  ? { path: 'worklet', ...(aRep || {}), sync: spkSync, state: actx && actx.state }
  : { path: 'simple', chunks: aChunks, ahead: actx ? +(playAt - actx.currentTime).toFixed(3) : null, sync: spkSync, state: actx && actx.state };
let lowLat = null;
function updateLowLatency() {
  const want = !!(spk || spkWait || viewOn);
  if (want === lowLat) return; lowLat = want;
  try { if (window.DockNative && DockNative.setLowLatency) DockNative.setLowLatency(want); } catch (e) {}
}
function paintSpeaker() {
  updateLowLatency();
  const b = $('#bSpk'); if (!b) return;
  b.classList.toggle('on', spk); b.disabled = !connected || link === 'bt';
  $('#bSpkText').textContent = spkWait ? 'Starting...' : spk ? (spkSync ? 'Tablet speaker · in sync' : 'Tablet speaker on') : 'Play on tablet too';
}
function outLatMs() { return actx ? ((actx.outputLatency || 0) + (actx.baseLatency || 0)) * 1000 : 0; }
function stopSpeaker() {
  if (aWorker) { try { aWorker.postMessage({ stop: true }); } catch (e) {} const w = aWorker; aWorker = null; setTimeout(() => w.terminate(), 500); }
  if (aNode) { try { aNode.disconnect(); } catch (e) {} aNode = null; } ctxOffS = null;
  spk = false; spkWait = false; playAt = 0; aRep = null; paintSpeaker();
}
// load a script as a blob: works the same in the browser and inside the Android app
async function blobUrl(path) {
  const r = await fetch(path); if (!r.ok) throw new Error(path);
  return URL.createObjectURL(new Blob([await r.text()], { type: 'text/javascript' }));
}
async function startWorkletSound() {
  await actx.audioWorklet.addModule(await blobUrl('audio-worklet.js'));
  aNode = new AudioWorkletNode(actx, 'dock-player', { numberOfInputs: 0, outputChannelCount: [2] });
  aNode.connect(actx.destination);
  aNode.port.onmessage = (e) => { aRep = e.data; };
  const mc = new MessageChannel();
  aNode.port.postMessage({ port: mc.port1 }, [mc.port1]);
  aWorker = new Worker(await blobUrl('audio-worker.js'));
  aWorker.onmessage = (e) => {
    const d = e.data;
    if (d.state) onAudioState(d.state);
    if (d.rep) aRep = { ...d.rep, rtt: d.rtt, clockOff: d.clockOff, D: d.D, maxLag: d.maxLag };
    if (d.reconnecting && spk) { $('#bSpkText').textContent = 'Reconnecting sound...'; }
  };
  aWorker.postMessage({ start: true, port: mc.port2, url: 'ws://' + addr(), token: localStorage.getItem('pairToken'),
                        name: myName(), outLatMs: outLatMs() }, [mc.port2]);
}
$('#bSpk').onclick = async () => {
  if (!connected) return;
  if (link === 'bt') { $('#mSrc').textContent = 'Sound needs USB or Wi-Fi'; return; }
  if (spk || spkWait) { if (!useWorklet) sendJSON({ type: 'audio', on: false }); stopSpeaker(); return; }
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    try { actx = new AC({ latencyHint: 'interactive', sampleRate: 48000 }); } catch (e) { actx = new AC({ latencyHint: 'interactive' }); }
    aGain = actx.createGain(); aGain.connect(actx.destination);
  }
  actx.resume(); spkWait = true; paintSpeaker();
  useWorklet = !!(actx.audioWorklet && window.Worker && window.AudioWorkletNode);
  if (useWorklet) {
    try { await startWorkletSound(); return; } catch (e) { useWorklet = false; }
  }
  sendJSON({ type: 'audio', on: true });                // simple player through the main connection
};
function onAudioState(d) {
  spkWait = false; spk = !!d.on; spkSync = !!(d.on && d.sync); paintSpeaker();
  if (d.reason) { $('#mSrc').textContent = d.reason; $('#menuStatus').textContent = d.reason; }
  if (!d.on && useWorklet) stopSpeaker();
}
// Simple player (fallback): 20 ms chunks, kept 60 to 350 ms ahead.
function onAudio(buf) {
  if (!spk || !actx || useWorklet) return;
  const pcm = new Int16Array(buf.slice(1));
  const n = pcm.length >> 1; if (!n) return;
  const ab = actx.createBuffer(2, n, 48000);
  const L = ab.getChannelData(0), R = ab.getChannelData(1);
  for (let i = 0, j = 0; i < n; i++, j += 2) { L[i] = pcm[j] / 32768; R[i] = pcm[j + 1] / 32768; }
  const now = actx.currentTime;
  if (playAt < now + 0.02) playAt = now + 0.15;      // ran dry: restart with a bigger cushion
  else if (playAt > now + 0.35) return;               // far behind: skip this bit to catch up
  aheadAvg = aheadAvg ? aheadAvg * 0.95 + (playAt - now) * 0.05 : playAt - now;
  aChunks++;
  const src = actx.createBufferSource(); src.buffer = ab; src.connect(aGain); src.start(playAt);
  playAt += ab.duration;
}
// Sync reports for the simple player (the worker sends its own)
setInterval(() => {
  if (!spk || !spkSync || !connected || useWorklet) return;
  sendJSON({ type: 'ping', t: performance.now() });
  if (aheadAvg) sendJSON({ type: 'audio_latency', ms: Math.round(rtt / 2 + aheadAvg * 1000 + outLatMs()) });
}, 1000);
// Sync: when does a sample reach the speaker? Android tells us through getOutputTimestamp
// (it includes the speaker's own delay). The player uses this to play each moment on time.
let ctxOffS = null;
function ctxOffNow() {
  const abs = performance.timeOrigin + performance.now();
  try {
    const ts = actx.getOutputTimestamp && actx.getOutputTimestamp();
    if (ts && ts.performanceTime > 0 && ts.contextTime > 0) {
      const v = performance.timeOrigin + ts.performanceTime - ts.contextTime * 1000;
      const lead = actx.currentTime * 1000 + v - abs;           // how far ahead the speaker is
      if (lead > -5 && lead < 600) return v;
    }
  } catch (e) { /* older WebView */ }
  return abs - actx.currentTime * 1000 + outLatMs();
}
setInterval(() => {
  if (!aWorker || !actx || actx.state !== 'running') return;
  const v = ctxOffNow();
  ctxOffS = ctxOffS === null || Math.abs(v - ctxOffS) > 40 ? v : ctxOffS + (v - ctxOffS) * 0.1;
  const lead = actx.currentTime * 1000 + ctxOffS - (performance.timeOrigin + performance.now());
  if (aNode) aNode.port.postMessage({ ctxOff: ctxOffS });
  aWorker.postMessage({ outLatMs: Math.max(outLatMs(), lead) });
}, 500);

/* ---------- weather (sent by the laptop) ---------- */
function wIcon(code) {
  if (code == null) return 'cloud';
  if (code <= 1) return 'sun';
  if (code <= 3) return 'cloud';
  if (code <= 48) return 'fog';
  if (code >= 95) return 'storm';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  return 'rain';
}
function paintWeather() {
  const ok = weather && weather.temp != null;
  $('#wx').classList.toggle('off', !ok);
  $('#wxIcon').innerHTML = svg(ok ? wIcon(weather.code) : 'cloud', 20);
  $('#wxTemp').textContent = ok ? Math.round(weather.temp) + '°' : '--°';
  $('#wxText').textContent = ok ? (weather.text || '') : 'No weather yet';
}
// the tablet gets the weather itself when it is online (the laptop can also send it, e.g. over Bluetooth)
const WMO = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Fog', 51: 'Drizzle', 53: 'Drizzle', 55: 'Drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 95: 'Thunderstorm', 96: 'Thunderstorm', 99: 'Thunderstorm' };
let place = null;
async function fetchWeather() {
  try {
    const city = (localStorage.getItem('city') || '').trim();
    if (!place || place.q !== city) {
      if (city) {
        const g = await (await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&name=' + encodeURIComponent(city))).json();
        const r = g.results && g.results[0]; if (!r) throw new Error('city not found');
        place = { q: city, lat: r.latitude, lon: r.longitude, name: r.name };
      } else {
        const g = await (await fetch('https://ipapi.co/json/')).json();
        place = { q: '', lat: g.latitude, lon: g.longitude, name: g.city || '' };
      }
    }
    const d = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`)).json();
    const code = d.current.weather_code;
    weather = { temp: d.current.temperature_2m, code, text: WMO[code] || '', city: place.name, high: d.daily.temperature_2m_max[0], low: d.daily.temperature_2m_min[0] };
    paintWeather();
    return true;
  } catch (e) { return false; }
}
function weatherLoop() { fetchWeather().then((ok) => setTimeout(weatherLoop, ok ? 15 * 60000 : 60000)); }

/* ---------- laptop stats (sent by the laptop) ---------- */
let stats = null, statsAt = 0;
function paintStats() {
  const live = connected && stats && Date.now() - statsAt < 10000;
  $('#stats').classList.toggle('off', !live);
  $('#sCpu').textContent = live && stats.cpu != null ? Math.round(stats.cpu) + '%' : '--';
  $('#sRam').textContent = live && stats.ram != null ? Math.round(stats.ram) + '%' : '--';
  const hasBat = live && stats.bat != null;
  $('#sBatW').hidden = live && stats.bat == null;
  $('#sBat').textContent = hasBat ? Math.round(stats.bat) + '%' : '--';
  $('#sBatI').innerHTML = svg(hasBat && stats.charging ? 'batteryc' : 'laptop', 16);
}
setInterval(paintStats, 1000);

/* ---------- Wi-Fi: find laptops running Dock Companion ---------- */
const canScan = () => !!(window.DockNative && DockNative.scanLaptops);
let scanning = false, scanSilent = false, lastFound = [];
function scan(silent) {
  if (!canScan() || scanning) { if (!canScan() && !silent) $('#wifiSub').textContent = 'Scanning works in the Android app. Type the address below instead.'; return; }
  scanning = true; scanSilent = !!silent;
  if (!silent) { $('#wifiSub').textContent = 'Looking for laptops on this Wi-Fi...'; $('#mScan').disabled = true; $('#mScan').textContent = 'Scanning...'; }
  try { DockNative.scanLaptops(); } catch (e) { scanning = false; }
}
window.onLaptops = (json) => {
  scanning = false; $('#mScan').disabled = false; $('#mScan').textContent = 'Scan again';
  let list = []; try { list = JSON.parse(json) || []; } catch (e) {}
  lastFound = list;
  const myId = localStorage.getItem('wifiId');
  if (scanSilent) {                                   // looking for our laptop after its address changed
    const me = list.find((l) => l.id && l.id === myId);
    if (me && me.ip + ':' + me.port !== localStorage.getItem('wifiAddr')) { localStorage.setItem('wifiAddr', me.ip + ':' + me.port); connect(); }
    return;
  }
  paintWifiList();
};
function paintWifiList() {
  const box = $('#wifiList'), myId = localStorage.getItem('wifiId'), myAddr = localStorage.getItem('wifiAddr');
  box.innerHTML = '';
  lastFound.forEach((l) => {
    const b = document.createElement('button');
    const mine = (l.id && l.id === myId) || (l.ip + ':' + l.port) === myAddr;
    b.className = mine && link === 'wifi' ? 'on' : '';
    b.innerHTML = `<span>${esc(l.name)}</span><em>${mine && link === 'wifi' && connected ? 'Connected' : esc(l.ip)}</em>`;
    b.onclick = () => {
      localStorage.setItem('wifiAddr', l.ip + ':' + l.port); localStorage.setItem('wifiId', l.id || ''); localStorage.setItem('wifiName', l.name);
      link = 'wifi'; localStorage.setItem('link', 'wifi'); wifiFails = 0; connect(); paintWifiList();
      $('#wifiSub').textContent = 'Connecting to ' + l.name + '...';
    };
    box.appendChild(b);
  });
  $('#wifiSub').textContent = lastFound.length ? 'Tap your laptop to connect' :
    'No laptops found. Open Dock Companion on the laptop, make sure both are on the same Wi-Fi, then scan again.';
}
$('#mScan').onclick = () => scan(false);
$$('.seg button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.link === 'wifi' && !localStorage.getItem('wifiAddr')) setTimeout(() => { showMenuGroup('gConn'); scan(false); }, 50);
}));

/* ---------- Bluetooth laptop picker ---------- */
function fillBtList() {
  const sel = $('#btSel'), sub = $('#mBtSub');
  if (!hasBt()) { sel.hidden = true; sub.textContent = 'Android app only'; return; }
  let list = [];
  try { list = JSON.parse(DockNative.btDevices() || '[]'); } catch (e) {}
  if (list.error) { sel.hidden = true; sub.textContent = list.error; return; }
  sel.hidden = false;
  sel.innerHTML = '<option value="">Choose a paired device</option>' + list.map((d) => `<option value="${esc(d.address)}" ${d.address === btAddr() ? 'selected' : ''}>${esc(d.name || d.address)}</option>`).join('');
  sub.textContent = list.length ? 'Pair it first in Android Bluetooth settings' : 'No paired devices. Pair your laptop in Android settings first.';
}
$('#btSel').onchange = (e) => {
  const o = e.target.selectedOptions[0];
  localStorage.setItem('btAddr', e.target.value); localStorage.setItem('btName', o ? o.textContent : '');
  link = 'bt'; localStorage.setItem('link', 'bt'); connect();
};
$$('.seg button').forEach((b) => { b.onclick = () => { link = b.dataset.link; localStorage.setItem('link', link); connect(); }; });
$('#bPlay').onclick = () => { if (np) np.playing = !np.playing, npAt = Date.now(); send('play_pause'); };
$('#bPrev').onclick = () => send('previous');
$('#bNext').onclick = () => send('next');

const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function paintNow() {
  const live = connected && np && np.title;
  $('#mTitle').textContent = live ? np.title : 'Nothing playing';
  $('#mArtist').textContent = live ? (np.artist || '') : (connected ? 'Play a song on your laptop' : 'Connect your laptop to see the song');
  $('#mAlbum').textContent = live ? (np.album || '') : '';
  let pos = 0, dur = 0;
  if (live) { dur = np.duration || 0; pos = (np.position || 0) + (np.playing ? (Date.now() - npAt) / 1000 : 0); if (dur) pos = Math.min(pos, dur); }
  const pct = dur ? pos / dur * 100 : 0;
  wavePct = pct / 100; wavePlaying = !!(live && np.playing);
  $('#tNow').textContent = fmt(pos); $('#tEnd').textContent = fmt(dur);
  $('#bPlay span').innerHTML = svg(live && np.playing ? 'pause' : 'play', 28);
  $('#art').style.opacity = live ? 1 : .6;
  paintArt();
}
// song cover from the laptop (sent once per song); the record icon when there is none
let artGot = null, artShown = null;
const artDefault = $('#art').innerHTML;
function paintArt() {
  const live = connected && np && np.title;
  const src = live && np.art && artGot && artGot.key === np.art ? artGot.src : null;
  if (src === artShown) return;
  artShown = src;
  const box = $('#art');
  if (src) {
    const img = new Image(); img.alt = ''; img.src = src;
    img.onload = () => { if (artShown !== src) return; box.innerHTML = ''; box.appendChild(img); box.classList.add('has'); };
  } else {
    box.innerHTML = artDefault; box.classList.remove('has');
  }
}
setInterval(paintNow, 250);

/* wavy progress line: the played part waves while music plays, flat when paused */
let wavePct = 0, wavePlaying = false, waveAmp = 0, wavePhase = 0, waveLast = 0;
let waveDrawn = '';
function drawWave(now) {
  if (now - waveLast < 33) { requestAnimationFrame(drawWave); return; }   // 30 fps is plenty
  const dt = waveLast ? Math.min(0.05, (now - waveLast) / 1000) : 0; waveLast = now;
  waveAmp += ((wavePlaying && !saverOn() ? 4 : 0) - waveAmp) * Math.min(1, dt * 6);   // ease in and out
  // flat and not moving: only redraw when the position changes
  const key = waveAmp < 0.02 ? Math.round(wavePct * 1000) + '|' + ($('#wave').clientWidth || 0) : '';
  if (key && key === waveDrawn) { requestAnimationFrame(drawWave); return; }
  waveDrawn = key;
  if (wavePlaying) wavePhase -= dt * 5;
  const svgEl = $('#wave'), w = svgEl.clientWidth || 640, mid = 12, L = 30;
  const end = Math.max(0, Math.min(w, w * wavePct));
  let d = 'M0 ' + mid;
  for (let x = 0; x <= end; x += 2) {
    const fade = Math.min(1, x / 12, (end - x) / 12 + 0.2);       // soften both ends
    d += ' L' + x.toFixed(1) + ' ' + (mid + Math.sin(x / L * 2 * Math.PI + wavePhase) * waveAmp * Math.max(0, fade)).toFixed(2);
  }
  $('#wPlayed').setAttribute('d', end > 1 ? d : '');
  $('#wLeft').setAttribute('d', end < w - 6 ? `M${(end + 8).toFixed(1)} ${mid} L${w} ${mid}` : '');
  const th = $('#wThumb'); th.setAttribute('x', (end - 2.5).toFixed(1)); th.setAttribute('y', mid - 9);
  requestAnimationFrame(drawWave);
}
paintNow(); requestAnimationFrame(drawWave);

/* ---------- battery ---------- */
let isCharging = true;
const saverMode = () => localStorage.getItem('saver') || 'auto';     // auto | on | off
function saverOn() { const m = saverMode(); return m === 'on' || (m === 'auto' && !isCharging); }
let saverWas = null;
function saverChanged() {
  const s = saverOn(); if (s === saverWas) return; saverWas = s;
  try { paintBg(); } catch (e) {}
  const sub = $('#mSaverSub'); if (!sub) return;
  const m = saverMode();
  sub.textContent = m === 'on' ? 'On: animations paused, fewer updates' : m === 'off' ? 'Off' : (s ? 'Auto: on now (not charging)' : 'Auto: turns on when not charging');
}
function paintBattery(pct, charging) {
  isCharging = !!charging; saverChanged();
  $('#batText').textContent = pct == null ? '--' : pct + '%';
  $('#batIcon').innerHTML = svg(charging ? 'batteryc' : 'battery');
  $('#batIcon').style.color = charging ? '#3ddc84' : '';
}
function pollBattery() {
  if (window.DockNative && DockNative.getBattery) {
    try { const [p, c] = String(DockNative.getBattery()).split(','); paintBattery(+p, c === '1'); } catch (e) {}
  } else if (navigator.getBattery) {
    navigator.getBattery().then((b) => paintBattery(Math.round(b.level * 100), b.charging)).catch(() => {});
  }
}
pollBattery(); setInterval(pollBattery, 20000);

/* ---------- notifications (Android app) ---------- */
const TILE = [['rgba(61,220,132,.2)', '#6ff0a8'], ['rgba(255,122,107,.2)', '#ff9d90'], ['rgba(93,225,255,.2)', '#8fefff'], ['rgba(255,93,143,.2)', '#ff95b6'], ['rgba(255,184,107,.2)', '#ffcf99']];
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'now' : m < 60 ? m + 'm' : Math.round(m / 60) + 'h'; };
// Swipe a notification left to clear it (based on React Bits' SwipeRow): drag to show the Clear
// button, or swipe most of the way across and let go to clear it at once. It clears on the tablet
// or on the laptop too, wherever it came from.
const SR = { A: 84, commitAt: 0.5, resist: 0.75, hyst: 10, flick: 110 };   // a narrow row: a half-row swipe clears
const gone = new Map();            // cleared here: hidden until the tablet or laptop drops it (key -> time)
const nkey = (n) => n.from === 'laptop' ? 'l:' + (n.id != null ? n.id : n.time + n.title) : 't:' + (n.key || n.time + n.title);
let swipeBusy = 0;                 // rows being dragged or animating: don't redraw the list under a finger
const rubber = (o, dim, c) => (o * dim * c) / (dim + c * Math.abs(o));
function tween(from, to, ms, step, done) {
  const t0 = performance.now();
  (function f(now) {
    const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    step(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(f); else if (done) done();
  })(t0);
}
function clearNotif(n) {
  gone.set(nkey(n), Date.now());
  if (n.from === 'laptop') sendJSON({ type: 'notif_dismiss', id: n.id });
  else if (window.DockNative && DockNative.dismissNotification && n.key) { try { DockNative.dismissNotification(n.key); } catch (e) {} }
}
let openRow = null;
function makeRow(n) {
  const c = TILE[(n.app || '?').charCodeAt(0) % TILE.length];
  const row = document.createElement('div');
  row.className = 'srow'; row.dataset.k = nkey(n);
  row.setAttribute('role', 'group'); row.setAttribute('aria-label', (n.app || '') + ': ' + (n.title || ''));
  row.innerHTML = `<div class="srow-clip"><div class="srow-rail"><div class="srow-block"><button class="srow-act" type="button" tabindex="-1">${svg('trash', 20)}<span>Clear</span></button></div></div>
    <div class="srow-surface nrow"><div class="tile" style="background:${c[0]};color:${c[1]}">${esc((n.app || '?')[0].toUpperCase())}<i class="from">${svg(n.from === 'laptop' ? 'laptop' : 'tablet', 12)}</i></div><div class="nbody"><b>${esc(n.title || n.app)}</b><span>${esc(n.text)}</span></div><span class="ntime">${ago(n.time)}</span>
    <button class="srow-key" type="button" aria-label="Clear this notification">${svg('trash', 14)}</button></div></div>`;
  const surf = $('.srow-surface', row), rail = $('.srow-rail', row), block = $('.srow-block', row), act = $('.srow-act', row);
  let ex = 0, spread = 0, g = null, state = 'idle';
  const W = () => row.offsetWidth || 400, D = SR.A;
  const commitPoint = () => Math.max(SR.commitAt * W(), D + SR.A / 2);
  // how far the finger moved -> how far the row moves (a little resistance past the button, more past the end)
  const map = (raw) => {
    const w = W(), C = commitPoint(), knee = D + (C - D) / SR.resist;
    if (raw < 0) return rubber(raw, w, SR.resist);
    if (raw <= D) return raw;
    return raw <= knee ? D + SR.resist * (raw - D) : C + rubber(raw - knee, w, SR.resist);
  };
  const inv = (e) => { const C = commitPoint(); if (e <= D) return e; return e <= C ? D + (e - D) / SR.resist : D + (C - D) / SR.resist + (e - C); };
  function paint() {
    surf.style.transform = `translateX(${-ex}px)`;
    rail.style.transform = `translateX(${Math.max(0, D - ex)}px)`;
    // past the clear point the red block leaps to fill everything you uncovered
    block.style.transform = `translateX(${-spread * Math.max(0, ex - SR.A)}px)`;
    rail.style.visibility = ex < 0.5 ? 'hidden' : 'visible';      // closed: nothing peeks out at the edge
  }
  function setSpread(on) {
    const target = on ? 1 : 0;
    if ((spread === 1 && on) || (spread === 0 && !on) || row._sp === target) return;
    row._sp = target;
    if (on && navigator.vibrate) try { navigator.vibrate(8); } catch (e) {}
    tween(spread, target, 220, (v) => { spread = v; paint(); });
  }
  function settle(target) {
    swipeBusy++;
    tween(ex, target, 300, (v) => { ex = v; paint(); }, () => { swipeBusy--; });
    if (target > 0) { if (openRow && openRow !== row) openRow._close(); openRow = row; } else if (openRow === row) openRow = null;
  }
  function commit() {
    if (state !== 'idle') return;
    state = 'gone'; swipeBusy++;
    if (openRow === row) openRow = null;
    setSpread(true);
    tween(ex, W(), 260, (v) => { ex = v; paint(); }, () => {
      row.classList.add('fold');                      // folds shut, then it is cleared
      setTimeout(() => { clearNotif(n); swipeBusy--; row.remove(); pollNotifs(); }, 220);
    });
  }
  row._close = () => settle(0);
  surf.addEventListener('pointerdown', (e) => {
    if (state !== 'idle' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, grab: null, hist: [], start: ex };
    try { surf.setPointerCapture(e.pointerId); } catch (err) {}
  });
  surf.addEventListener('pointermove', (e) => {
    if (!g || g.id !== e.pointerId) return;
    const dx = g.x0 - e.clientX, dy = e.clientY - g.y0;
    if (g.grab === null) {
      if (Math.abs(dx) < SR.hyst || Math.abs(dx) < Math.abs(dy)) return;
      g.grab = true; swipeBusy++; row.dataset.dragging = '';
      g.base = inv(g.start) - Math.sign(dx) * SR.hyst;
    }
    ex = map(g.base + dx);
    g.hist.push([performance.now(), ex]); if (g.hist.length > 4) g.hist.shift();
    setSpread(ex >= commitPoint());
    paint();
  });
  const up = (e) => {
    if (!g || g.id !== e.pointerId) return;
    const was = g; g = null;
    try { surf.releasePointerCapture(e.pointerId); } catch (err) {}
    if (was.grab === null) { if (ex > 0) settle(0); return; }       // a tap on an open row closes it
    swipeBusy--; delete row.dataset.dragging;
    if (e.type === 'pointercancel') { setSpread(false); settle(ex >= D / 2 ? D : 0); return; }
    if (ex >= commitPoint()) { commit(); return; }
    const h = was.hist, v = h.length > 1 ? (h[h.length - 1][1] - h[0][1]) / Math.max(1, h[h.length - 1][0] - h[0][0]) * 1000 : 0;
    setSpread(false);
    settle(Math.abs(v) >= SR.flick ? (v > 0 ? D : 0) : ex > D / 2 ? D : 0);
  };
  surf.addEventListener('pointerup', up); surf.addEventListener('pointercancel', up);
  act.addEventListener('click', commit);
  $('.srow-key', row).addEventListener('click', (e) => { e.stopPropagation(); commit(); });   // keyboard: Tab to the row's clear button
  paint();
  return row;
}
document.addEventListener('pointerdown', (e) => { if (openRow && !e.target.closest('.srow')) openRow._close(); }, true);

function pollNotifs() {
  const list = $('#nlist'), empty = $('#nEmpty'), badge = $('#nCount');
  let tab = [], msg = '';
  if (window.DockNative && DockNative.hasNotificationAccess()) {
    try { tab = JSON.parse(DockNative.getNotifications() || '[]'); } catch (e) {}
  }
  let items = tab.map((n) => ({ ...n, from: 'tablet' })).concat(lapNotifs).sort((x, y) => (y.time || 0) - (x.time || 0));
  // forget cleared ones once their source has dropped them too (or after 10 minutes)
  const live = new Set(items.map(nkey));
  for (const [k, t] of gone) if (!live.has(k) || Date.now() - t > 600000) gone.delete(k);
  items = items.filter((n) => !gone.has(nkey(n)));
  if (!items.length) {
    if (!window.DockNative && !connected) msg = 'Laptop notifications show up here when the companion is running. Tablet ones need the Android app.';
    else if (window.DockNative && !DockNative.hasNotificationAccess()) msg = 'Allow notification access to see tablet notifications. Open the menu and choose Notification access.';
    else msg = 'No new notifications.';
  }
  if (!swipeBusy) {
    // keep rows that are still there (so a half-open row stays put), add new ones, drop old ones
    const want = items.slice(0, 4), keys = want.map(nkey);
    const have = new Map([...list.children].map((el) => [el.dataset.k, el]));
    [...have.keys()].forEach((k) => { if (!keys.includes(k)) { if (openRow === have.get(k)) openRow = null; have.get(k).remove(); } });
    want.forEach((n, i) => {
      const k = nkey(n);
      let el = have.get(k);
      if (!el) el = makeRow(n);
      else $('.ntime', el).textContent = ago(n.time);
      if (list.children[i] !== el) list.insertBefore(el, list.children[i] || null);
    });
  }
  empty.innerHTML = msg ? `<div class="bell">${svg('bell', 26)}</div><span>${esc(msg)}</span>` : ''; empty.hidden = !msg;
  badge.hidden = !items.length; badge.textContent = items.length;
  $('#mNotifSub').textContent = !window.DockNative ? 'Android app only' : DockNative.hasNotificationAccess() ? 'Allowed' : 'Tap to allow in Android settings';
}
pollNotifs();
(function notifLoop() { setTimeout(() => { pollNotifs(); notifLoop(); }, saverOn() ? 10000 : 3000); })();


/* ---------- laptop screen (mirror / extend) ---------- */
let mons = [], viewOn = false, curMon = 0, idleT = null, frames = 0, fps = 0, fpsT = Date.now(), sharp = localStorage.getItem('sharp') === '1';
const view = $('#screenView'), cv = $('#scr'), cx = cv.getContext('2d');
let busy = false;
// Pictures are drawn in order. A whole picture makes everything before it useless, so those are
// skipped (and acknowledged at once); parts are never skipped, or the screen would show gaps.
let queue = [];
function isWhole(d) {
  if (d instanceof Blob) return true;
  const v = new DataView(d), n = v.getUint16(5, true);
  return n === 1 && v.getUint16(7, true) === 0 && v.getUint16(9, true) === 0 && v.getUint32(11, true) + 15 === d.byteLength
    && cv.width === v.getUint16(1, true);
}
async function drawParts(buf) {
  const v = new DataView(buf), W = v.getUint16(1, true), H = v.getUint16(3, true), n = v.getUint16(5, true);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; fitScreen(); }
  let off = 7;
  const jobs = [];
  for (let i = 0; i < n; i++) {
    const x = v.getUint16(off, true), y = v.getUint16(off + 2, true), len = v.getUint32(off + 4, true);
    off += 8;
    jobs.push(createImageBitmap(new Blob([new Uint8Array(buf, off, len)], { type: 'image/jpeg' })).then((b) => ({ b, x, y })));
    off += len;
  }
  for (const { b, x, y } of await Promise.all(jobs)) { cx.drawImage(b, x, y); b.close(); }
}
async function onFrame(data) {
  if (!viewOn) { sendJSON({ type: 'ack' }); return; }
  queue.push(data);
  if (busy) return;
  busy = true;
  while (queue.length) {
    let k = queue.length - 1;
    while (k > 0 && !isWhole(queue[k])) k--;           // newest whole picture, if any
    for (let i = 0; i < k; i++) sendJSON({ type: 'ack' });
    const item = queue[k]; queue = queue.slice(k + 1);
    try {
      if (item instanceof Blob) {
        const bmp = await createImageBitmap(item);
        if (cv.width !== bmp.width || cv.height !== bmp.height) { cv.width = bmp.width; cv.height = bmp.height; fitScreen(); }
        cx.drawImage(bmp, 0, 0); bmp.close();
      } else await drawParts(item);
      frames++;
      const now = Date.now();
      if (now - fpsT > 1000) { fps = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now; }
      $('#scrInfo').textContent = 'Live · ' + cv.width + 'x' + cv.height + ' · ' + fps + ' updates/s';
    } catch (e) {}
    sendJSON({ type: 'ack' });
  }
  busy = false;
}
// show the laptop screen as big as fits, keeping its shape
function fitScreen() {
  if (!cv.width) return;
  const k = Math.min(innerWidth / cv.width, innerHeight / cv.height);
  cv.style.width = Math.floor(cv.width * k) + 'px'; cv.style.height = Math.floor(cv.height * k) + 'px';
  paintCur();
}
addEventListener('resize', fitScreen);

// the laptop's own mouse pointer, drawn on top (same picture and size as on the laptop)
const curEl = $('#scrCur');
let cur = { x: 0, y: 0, v: false, mw: 0, mh: 0, hx: 0, hy: 0, w: 32, h: 32 };
function paintCur() {
  if (!viewOn || !cur.mw || !cur.v || !curEl.src) { curEl.style.display = 'none'; return; }
  const r = cv.getBoundingClientRect(), k = r.width / cur.mw;
  curEl.style.display = 'block';
  curEl.style.width = cur.w * k + 'px'; curEl.style.height = cur.h * k + 'px';
  curEl.style.transform = `translate(${r.left + (cur.x - cur.hx) * k}px, ${r.top + (cur.y - cur.hy) * k}px)`;
}
// a finger or tablet mouse moves the pointer: show it there at once, the laptop confirms a moment later
let curLocalUntil = 0;
function curLocal(n) { if (!cur.mw) return; cur.x = n.x * cur.mw; cur.y = n.y * cur.mh; cur.v = true; curLocalUntil = Date.now() + 150; paintCur(); }
function onCursor(d) {
  if (d.type === 'cur_img') { curEl.src = d.src; Object.assign(cur, { hx: d.hx, hy: d.hy, w: d.w, h: d.h }); }
  else {
    cur.mw = d.mw; cur.mh = d.mh; cur.v = d.v;
    if (Date.now() > curLocalUntil) { cur.x = d.x; cur.y = d.y; }
  }
  paintCur();
}
function startStream() {
  const full = Math.round(Math.max(innerWidth, innerHeight) * (devicePixelRatio || 1));
  queue.forEach(() => sendJSON({ type: 'ack' })); queue = []; cur.mw = 0; paintCur();
  sendJSON({ type: 'screen', on: true, monitor: curMon, width: sharp ? Math.min(2560, full) : Math.min(1280, full), quality: sharp ? 80 : 60, fps: sharp ? 30 : 60, parts: true, cursor: true });
  $('#qSmooth').classList.toggle('on', !sharp); $('#qSharp').classList.toggle('on', sharp);
}
function paintMons() {
  const box = $('#scrMons'); box.innerHTML = '';
  mons.forEach((m) => {
    const b = document.createElement('button'); b.textContent = m.i === 0 ? 'All' : String(m.i);
    b.title = m.w + 'x' + m.h; b.className = m.i === curMon ? 'on' : '';
    b.onclick = () => { curMon = m.i; paintMons(); startStream(); };
    box.appendChild(b);
  });
}
// Extend = the laptop's extra (virtual) screen, the last one. Mirror = the main screen.
let viewMode = 'extend', askedExtend = false;
// what the laptop app is doing to set up the second screen
const SETUP_TEXT = {
  asking: 'Asking the laptop...',
  asked: 'A window opened on your laptop. Click Install there.',
  installing: 'Installing on the laptop... click Yes if Windows asks for permission.',
  ready: 'Done. Starting the second screen...',
  restart: 'Installed. Restart the laptop to finish, then open Dock Companion and tap Extend again.',
  failed: 'It could not install by itself. Follow the steps in the window on the laptop.',
  declined: 'Setup was skipped on the laptop. Tap Extend again when you want it.',
  manual: 'Set up a second screen on the laptop, then tap Extend again.',
};
function setupStatus(state) { const el = $('#setupState'); if (el) { el.textContent = SETUP_TEXT[state] || ''; el.dataset.state = state; } }
const realScreens = () => mons.filter((m) => m.i > 0);
function openView(extend) {
  if (link === 'bt') { $('#menuStatus').textContent = 'Screen needs USB or Wi-Fi, Bluetooth is too slow'; return; }
  viewOn = true; view.hidden = false; toggleMenu(false); paintBg(); updateLowLatency();
  viewMode = extend ? 'extend' : 'mirror';
  applyView();
  wake();
}
function applyView() {
  if (!viewOn) return;
  $('#vExt').classList.toggle('on', viewMode === 'extend'); $('#vMir').classList.toggle('on', viewMode === 'mirror');
  const real = realScreens();
  let mon = 1;
  if (viewMode === 'extend') {
    if (real.length < 2) {                       // no second screen yet: say so instead of quietly copying
      $('#scrNote').hidden = false;
      if (!askedExtend) { askedExtend = true; sendJSON({ type: 'need_extend' }); setupStatus('asking'); }
      $('#scrNoteSize').textContent = 'Tip: set the new screen to ' + Math.round(Math.max(screen.width, screen.height) * (devicePixelRatio || 1)) +
        ' x ' + Math.round(Math.min(screen.width, screen.height) * (devicePixelRatio || 1)) + ' (this tablet\'s size).';
      sendJSON({ type: 'screen', on: false }); cx.clearRect(0, 0, cv.width, cv.height);
      return;
    }
    mon = real[real.length - 1].i;
  }
  $('#scrNote').hidden = true;
  curMon = mon; paintMons();
  $('#scrInfo').textContent = connected ? 'Starting...' : 'Waiting for laptop...';
  if (connected) startStream();
}
$('#vExt').onclick = () => { viewMode = 'extend'; applyView(); };
$('#vMir').onclick = () => { viewMode = 'mirror'; applyView(); };
$('#noteMirror').onclick = () => { viewMode = 'mirror'; applyView(); };
$('#noteBack').onclick = () => { $('#scrNote').hidden = true; closeView(); };
function closeView() { viewOn = false; curEl.style.display = 'none'; view.hidden = true; $('#scrNote').hidden = true; askedExtend = false; paintBg(); updateLowLatency(); sendJSON({ type: 'screen', on: false }); }
function wake() { $('#scrBar').classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => $('#scrBar').classList.add('idle'), 4000); }
$('#mExt').onclick = () => openView(true);
$('#extBtn').onclick = (e) => { e.stopPropagation(); openView(true); };
$('#qSmooth').onclick = () => { sharp = false; localStorage.setItem('sharp', '0'); startStream(); };
$('#qSharp').onclick = () => { sharp = true; localStorage.setItem('sharp', '1'); startStream(); };
$('#mMir').onclick = () => openView(false);
$('#scrClose').onclick = closeView;
view.addEventListener('pointerdown', wake);
// touch to laptop mouse
// one finger: tap = click, drag = drag, hold still 600 ms = right click
// two fingers: drag up/down = scroll
const fingers = new Map();
let holdT = null, moved = false, dragging = false, start = null, lastMove = 0, scrollY = null;
function norm(e) { const r = cv.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; }
const touchOn = () => $('#scrTouch').checked;
// a mouse plugged into the tablet: hover moves the laptop pointer, right button = right click, wheel = scroll
let hoverT = 0;
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('wheel', (e) => { if (!touchOn()) return; e.preventDefault(); sendJSON({ type: 'touch', kind: 'scroll', monitor: curMon, amount: Math.sign(e.deltaY) * Math.max(1, Math.round(Math.abs(e.deltaY) / 60)) }); }, { passive: false });
cv.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || e.buttons || !touchOn()) return;
  const t = Date.now(); if (t - hoverT < 30) return; hoverT = t;
  const n = norm(e); curLocal(n);
  sendJSON({ type: 'touch', kind: 'hover', monitor: curMon, ...n });
});
cv.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button === 2 && touchOn()) { e.stopImmediatePropagation(); sendJSON({ type: 'touch', kind: 'right', monitor: curMon, ...norm(e) }); }
}, true);
cv.addEventListener('pointerdown', (e) => {
  if (!touchOn()) return;
  cv.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 2) {               // second finger: switch to scrolling
    clearTimeout(holdT);
    if (dragging) { sendJSON({ type: 'touch', kind: 'up', monitor: curMon, ...norm(e) }); dragging = false; }
    scrollY = [...fingers.values()].reduce((s, p) => s + p.y, 0) / 2;
    return;
  }
  if (fingers.size > 2) return;
  moved = false; start = { x: e.clientX, y: e.clientY, n: norm(e) }; curLocal(start.n);
  sendJSON({ type: 'touch', kind: 'move', monitor: curMon, ...start.n });
  holdT = setTimeout(() => { if (!moved && fingers.size === 1) { sendJSON({ type: 'touch', kind: 'right', monitor: curMon, ...start.n }); start = null; } }, 600);
});
cv.addEventListener('pointermove', (e) => {
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 2 && scrollY !== null) {
    const y = [...fingers.values()].reduce((s, p) => s + p.y, 0) / 2;
    const dy = y - scrollY;
    if (Math.abs(dy) > 12) { sendJSON({ type: 'touch', kind: 'scroll', monitor: curMon, amount: Math.round(dy / 12) }); scrollY = y; }
    return;
  }
  if (!start) return;
  if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) {
    moved = true; clearTimeout(holdT);
    sendJSON({ type: 'touch', kind: 'down', monitor: curMon, ...start.n }); dragging = true;
  }
  const t = Date.now();
  if (dragging) curLocal(norm(e));
  if (dragging && t - lastMove > 16) { lastMove = t; sendJSON({ type: 'touch', kind: 'move', monitor: curMon, ...norm(e) }); }
});
const up = (e) => {
  if (!fingers.has(e.pointerId)) return;
  fingers.delete(e.pointerId);
  clearTimeout(holdT);
  if (fingers.size === 0) {
    if (scrollY === null && start) {
      if (dragging) sendJSON({ type: 'touch', kind: 'up', monitor: curMon, ...norm(e) });
      else sendJSON({ type: 'touch', kind: 'click', monitor: curMon, ...start.n });
    }
    dragging = false; start = null; scrollY = null;
  }
};
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);

/* ---------- menu ---------- */
const menu = $('#menu');
function toggleMenu(open) {
  menu.hidden = !(open === undefined ? menu.hidden : open) ;
  $('#menuBtn').setAttribute('aria-expanded', String(!menu.hidden));
}
$('#menuBtn').onclick = (e) => { e.stopPropagation(); toggleMenu(menu.hidden); };
document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) toggleMenu(false); });
$('#mClock').onclick = () => $('#pickClock').click();
$('#pickClock').onchange = async (e) => { const f = e.target.files[0]; if (f) { await tx('kv', 'readwrite', (s) => s.put(f, 'clock')); await loadClockPhoto(); } e.target.value = ''; };
$('#mClockReset').onclick = async () => { await tx('kv', 'readwrite', (s) => s.delete('clock')); await loadClockPhoto(); };
$('#mShow').onclick = () => $('#pickShow').click();
$('#addShow').onclick = () => $('#pickShow').click();
// Copy and shrink each photo before saving. Android hands the app links to its gallery files,
// which can fail to save directly, and full-size camera photos waste memory.
async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch (e) {                                   // older WebViews: decode through an <img>
    const url = URL.createObjectURL(file);
    try {
      bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const w0 = bmp.width, h0 = bmp.height, k = Math.min(1, 1600 / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  if (bmp.close) bmp.close();
  return await new Promise((res, rej) => c.toBlob((b) => b ? res(b) : rej(new Error('encode')), 'image/jpeg', 0.88));
}
function showMsg(t) { const s = $('#showEmpty .small') || $('#showEmpty span'); if (s) s.textContent = t; $('#menuStatus').textContent = t; }
$('#pickShow').onchange = async (e) => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) { showMsg('No photos were picked'); return; }
  let ok = 0, bad = 0, lastErr = '';
  for (let i = 0; i < files.length; i++) {
    showMsg(`Adding photo ${i + 1} of ${files.length}...`);
    try { const blob = await shrink(files[i]); await tx('photos', 'readwrite', (s) => s.add(blob)); ok++; }
    catch (err) { bad++; lastErr = (err && (err.name || err.message)) || 'error'; }
  }
  await loadPhotos();
  showMsg(bad ? `Added ${ok}, ${bad} could not be read (${lastErr})` : `Added ${ok} photo${ok === 1 ? '' : 's'}`);
};
$('#mShowClear').onclick = async () => { await tx('photos', 'readwrite', (s) => s.clear()); await loadPhotos(); };
$('#mNotif').onclick = () => { if (window.DockNative && DockNative.openNotificationAccess) DockNative.openNotificationAccess(); };
const addrBox = $('#addr'); addrBox.value = localStorage.getItem('wifiAddr') || '';
const cityBox = $('#city'); cityBox.value = localStorage.getItem('city') || '';
cityBox.onchange = () => { localStorage.setItem('city', cityBox.value.trim()); place = null; fetchWeather(); };
addrBox.onchange = () => {
  let v = addrBox.value.trim(); if (v && !v.includes(':')) v += ':8765';
  localStorage.setItem('wifiAddr', v); localStorage.removeItem('wifiId'); localStorage.setItem('wifiName', v);
  if (v) { link = 'wifi'; localStorage.setItem('link', 'wifi'); } connect();
};
$('#menuStatus').textContent = 'v1.15';
$('#menuBtn').addEventListener('click', fillBtList);


/* ---------- Glass fold background ----------
   Shader from GradFlow (https://gradflow.meerbahadin.dev), ported from React to plain WebGL. */
function makeFold(canvas, size, colors, alwaysMove) {
  const VERT = 'attribute vec2 position;varying vec2 vUv;void main(){vUv=position*0.5+0.5;gl_Position=vec4(position,0.0,1.0);}';
  const FRAG = `precision highp float;
  uniform float u_time;uniform vec3 u_color1;uniform vec3 u_color2;uniform vec3 u_color3;
  uniform float u_scale;uniform float u_noise;uniform vec2 u_resolution;varying vec2 vUv;
  float grain(vec2 st){return fract(sin(dot(st,vec2(12.9898,78.233)))*43758.5453);}
  vec2 centered(vec2 uv){vec2 p=uv-0.5;p.x*=u_resolution.x/max(u_resolution.y,1.0);return p;}
  mat2 rot(float a){float s=sin(a);float c=cos(a);return mat2(c,-s,s,c);}
  vec3 shade(vec2 uv,float time){
    vec2 q=rot(0.6)*centered(uv)*2.0*u_scale;float t=time*0.6;float pixel=2.0*u_scale/max(u_resolution.y,1.0);
    vec3 color=mix(u_color2,u_color2*0.45,clamp(length(centered(uv))*1.3,0.0,1.0));
    for(int i=0;i<6;i++){float fi=float(i);float bend=mod(fi,2.0)*2.0-1.0;
      float crease=(fi-2.5)*0.4+0.26*sin(q.x*(1.05+0.12*fi)+fi*1.9+t*(0.25+0.05*fi))+0.1*bend*q.x*q.x;
      float s=q.y-crease;float pane=smoothstep(-pixel,pixel,s);float back=max(s,0.0);
      float body=exp(-back*1.7);float fresnel=exp(-back*8.0);float rim=exp(-back*80.0);
      float inner=exp(-pow((back-0.045)/0.014,2.0));float bloom=exp(-abs(s)*20.0);
      vec3 tint=mix(u_color1,u_color3,clamp(fresnel*0.6+0.08+0.14*sin(fi*2.1+q.x*0.8+t*0.2),0.0,1.0));
      vec3 light=tint*pane*(body*0.42+fresnel*0.4)+u_color3*(pane*(rim*0.6+inner*0.12)+bloom*0.1);
      color+=light*(1.0-color);}
    return clamp(color,0.0,1.0);}
  void main(){vec3 color=shade(vUv,u_time);
    if(u_noise>0.001){float g=grain(vUv*200.0+u_time*0.1);color*=1.0-u_noise*0.4+u_noise*g*0.4;}
    gl_FragColor=vec4(color,1.0);}`;
  const cfg = { color1: '#1e3cc8', color2: '#06081e', color3: '#96d7ff', speed: 0.5, scale: 1, noise: 0.12, ...(colors || {}) };
  const hex = (h) => { h = h.replace('#', ''); const n = parseInt(h, 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false });
  if (!gl) return { set() {}, ok: false };
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const pos = gl.getAttribLocation(prog, 'position'); gl.enableVertexAttribArray(pos); gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  const U = {}; ['time', 'color1', 'color2', 'color3', 'scale', 'noise', 'resolution'].forEach((k) => { U[k] = gl.getUniformLocation(prog, 'u_' + k); });
  // drawn at 60% resolution: it is a soft background, and this keeps tablets cool
  const RES = 0.6;
  let on = false, raf = 0, last = null, elapsed = 0;
  const still = !alwaysMove && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function draw(now) {
    if (last !== null) elapsed += Math.min((now - last) / 1000, 0.1) * cfg.speed;
    last = now;
    const [sw, shh] = size(); const w = Math.max(1, Math.round(sw)), h = Math.max(1, Math.round(shh));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.uniform1f(U.time, elapsed);
    gl.uniform3fv(U.color1, hex(cfg.color1)); gl.uniform3fv(U.color2, hex(cfg.color2)); gl.uniform3fv(U.color3, hex(cfg.color3));
    gl.uniform1f(U.scale, cfg.scale); gl.uniform1f(U.noise, cfg.noise); gl.uniform2f(U.resolution, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  // 24 frames a second: the folds move slowly, so this looks the same and costs far less battery
  let lastDraw = 0, frozen = false;
  function loop(now) {
    if (now - lastDraw >= 1000 / 24 - 2) { draw(now); lastDraw = now; }
    if (on && !still && !frozen) raf = requestAnimationFrame(loop);
  }
  function set(v, freeze) {
    on = v; frozen = !!freeze; canvas.hidden = !v; cancelAnimationFrame(raf); last = null;
    if (v) raf = requestAnimationFrame(loop);     // when frozen, loop draws one still frame and stops
  }
  addEventListener('resize', () => { if (on && still) draw(performance.now()); });
  // pause while the screen extender is open, so the laptop stream gets the GPU
  return { set, ok: true };
}
const bgfx = makeFold($('#bgfx'), () => [innerWidth * 0.6, innerHeight * 0.6]);
// the clock background always moves, even when Android's 'Remove animations' or battery saver is on
const clockfx = makeFold($('#clockfx'), () => [700, 360], { color1: '#464a51', color2: '#09090b', color3: '#aeb3bb', speed: 0.7 }, true);
let clockFold = localStorage.getItem('clockfx') !== 'off';
let bgOn = localStorage.getItem('bg') === 'on';
function paintBg() {
  clockfx.set(clockFold && !viewOn && window.dockPage !== 1, saverOn()); $('#clock').classList.toggle('fold', clockFold && clockfx.ok);
  $('#mClockFxSub').textContent = !clockfx.ok ? 'Not supported on this device' : clockFold ? 'On, tap for a plain black panel' : 'Off (plain black panel)';
  bgfx.set(bgOn && !viewOn, saverOn()); $('#mBgSub').textContent = !bgfx.ok ? 'Not supported on this device' : bgOn ? 'On, tap to go back to pitch black' : 'Off (pitch black)'; }
$('#mClockFx').onclick = () => { clockFold = !clockFold; localStorage.setItem('clockfx', clockFold ? 'on' : 'off'); paintBg(); };
$('#mBg').onclick = () => { bgOn = !bgOn; localStorage.setItem('bg', bgOn ? 'on' : 'off'); paintBg(); };

/* ---------- always on (Android app) ---------- */
const nat = () => window.DockNative || null;
const inDream = () => { try { return !!(nat() && nat().isDream && nat().isDream()); } catch (e) { return false; } };
function paintAlwaysOn() {
  const n = nat(), off = !(n && n.setKeepOn) || inDream();
  ['#mKeep', '#mLock', '#mDream'].forEach((s) => { $(s).hidden = off; });
  if (off) return;
  $('#mKeepSub').textContent = n.getKeepOn() ? 'On: the screen never turns off while Dock is open' : 'Off: the screen turns off as usual';
  $('#mLockSub').textContent = n.getOverLock() ? 'On: Dock stays visible when the tablet locks' : 'Off';
}
$('#mSaver').onclick = () => {
  const next = { auto: 'on', on: 'off', off: 'auto' }[saverMode()];
  localStorage.setItem('saver', next); saverWas = null; saverChanged();
};
$('#mKeep').onclick = () => { const n = nat(); if (n && n.setKeepOn) { n.setKeepOn(!n.getKeepOn()); paintAlwaysOn(); } };
$('#mLock').onclick = () => { const n = nat(); if (n && n.setOverLock) { n.setOverLock(!n.getOverLock()); paintAlwaysOn(); } };
$('#mDream').onclick = () => { const n = nat(); if (n && n.openScreenSaverSettings) n.openScreenSaverSettings(); };
$('#menuBtn').addEventListener('click', paintAlwaysOn);
if (inDream()) {
  // running as the screen saver: these need the full app
  $('#mShowSub').textContent = 'Add photos in the Dock app';
  $('#mShow').disabled = $('#addShow').disabled = true;
  if (link === 'bt') { link = 'usb'; }
}

/* ---------- menu groups: one open at a time ---------- */
$$('.mgh').forEach((h) => {
  h.onclick = () => {
    const g = h.parentElement, wasOpen = g.classList.contains('open');
    $$('.mg').forEach((x) => x.classList.remove('open'));
    if (!wasOpen) { g.classList.add('open'); setTimeout(() => g.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30); }
  };
});
function showMenuGroup(id) {
  $$('.mg').forEach((x) => x.classList.toggle('open', x.id === id));
  toggleMenu(true); fillBtList(); paintAlwaysOn();
  setTimeout(() => $('#' + id).scrollIntoView({ block: 'nearest' }), 30);
}
// tapping Bluetooth with no laptop chosen opens the menu right at the laptop picker
$$('.seg button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.link === 'bt' && hasBt() && !btAddr()) setTimeout(() => showMenuGroup('gConn'), 50);
}));

/* ---------- shared with tools.js (timers page) ---------- */
window.DockUI = { svg, ICONS, nat, paintBg, isViewOn: () => viewOn, saverOn: () => saverOn() };

/* ---------- go ---------- */
loadClockPhoto(); loadPhotos(); connect(); saverChanged(); paintBg(); paintWeather(); paintStats(); weatherLoop();
if (!window.DockNative && 'serviceWorker' in navigator && /^https?:/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
