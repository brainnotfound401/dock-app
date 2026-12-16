/* Dock: page 2 (swipe left). Timer, stopwatch, alarms and a focus timer. */
(() => {
'use strict';
const UI = window.DockUI;
if (!UI) return;
const { svg } = UI;
const nat = () => window.DockNative || null;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

Object.assign(UI.ICONS, {
  timer: '<path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9"/>',
  sw: '<circle cx="12" cy="14" r="7.5"/><path d="M12 14V10M10 2.5h4M12 2.5v4M18.5 7.5l1.6-1.6"/>',
  alarm: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.2 2.2M3.5 6L7 3M20.5 6L17 3"/>',
  focus: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  reset: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4v4h4"/>',
  flag: '<path d="M5 21V4M5 4h12l-2.5 4L17 12H5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  skip: '<path d="M6 5l9 7-9 7zM18 5v14"/>'
});
$$('[data-ti]').forEach((el) => { el.innerHTML = svg(el.dataset.ti, 20); });
const PLAY = svg('play', 30), PAUSE = svg('pause', 30);

/* ---------- saved state ---------- */
const KEY = 'dockTools';
const fresh = () => ({
  tab: 'timer',
  timer: { set: { h: 0, m: 5, s: 0 }, dur: 300000, end: null, left: null, recent: [] },
  sw: { start: null, acc: 0, laps: [] },
  alarms: [],
  snooze: [],
  focus: { work: 25, short: 5, long: 15, rounds: 4, phase: 'work', round: 1, end: null, left: null, auto: true, day: '', done: 0 }
});
let S = load();
function load() {
  const d = fresh();
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...d, ...o, timer: { ...d.timer, ...(o.timer || {}) }, sw: { ...d.sw, ...(o.sw || {}) }, focus: { ...d.focus, ...(o.focus || {}) },
      alarms: Array.isArray(o.alarms) ? o.alarms : [], snooze: Array.isArray(o.snooze) ? o.snooze : [] };
  } catch (e) { return d; }
}
let syncT = 0;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage full */ }
  clearTimeout(syncT); syncT = setTimeout(syncNative, 300);
}
// the screen saver and the app are two pages: keep them in step
addEventListener('storage', (e) => { if (e.key === KEY) { S = load(); renderAll(); } });

/* ---------- formatting ---------- */
const pad = (n) => String(n).padStart(2, '0');
function hms(ms) {
  const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  return h ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
}
const countdown = (ms) => hms(Math.ceil(Math.max(0, ms) / 1000) * 1000);
function clockText(t) {
  const d = new Date(t); let h = d.getHours() % 12; if (!h) h = 12;
  return h + ':' + pad(d.getMinutes()) + ' ' + (d.getHours() < 12 ? 'AM' : 'PM');
}
function durWords(ms) {
  const m = Math.round(ms / 60000);
  if (ms < 60000) return Math.round(ms / 1000) + ' sec';
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), r = m % 60;
  return h + ' h' + (r ? ' ' + r + ' min' : '');
}
function untilWords(t) {
  const m = Math.max(1, Math.round((t - Date.now()) / 60000));
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), r = m % 60;
  return h + ' h' + (r ? ' ' + r + ' min' : '');
}
const today = () => new Date().toDateString();

/* ---------- pages and swipe ---------- */
const stage = $('#stage'), pages = [$('#pDock'), $('#pTools')];
let page = 0, lastTouch = Date.now();
window.dockPage = 0;
const scale = () => Math.min(innerWidth / 1280, innerHeight / 800);
function place(off, anim) {
  pages.forEach((p) => { p.style.transition = anim ? '' : 'none'; p.style.transform = `translateX(${off}px)`; });
}
function setPage(p, anim = true) {
  page = p; window.dockPage = p;
  place(-p * 1280, anim);
  $$('#pageDots button').forEach((b) => b.classList.toggle('on', +b.dataset.p === p));
  UI.paintBg();
  renderAll();
}
$$('#pageDots button').forEach((b) => { b.onclick = () => setPage(+b.dataset.p); });

let drag = null, eatClick = false;
stage.addEventListener('pointerdown', (e) => {
  lastTouch = Date.now();
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (e.target.closest('#menu,.sheet,#ring,input,select,textarea,#progBar,#top,.srow')) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), on: false };
});
addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.on) {
    if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.3) { drag.on = true; stopHold(); }
    else { if (Math.abs(dy) > 24) drag = null; return; }
  }
  let off = -page * 1280 + dx / scale();
  if (off > 0) off = off * 0.3; if (off < -1280) off = -1280 + (off + 1280) * 0.3;   // soft edge
  place(off, false);
});
function endDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null;
  if (!d.on) return;
  eatClick = true; setTimeout(() => { eatClick = false; }, 350);
  const dx = (e.clientX - d.x) / scale(), v = dx / Math.max(1, performance.now() - d.t);
  let p = page;
  if (e.type !== 'pointercancel') {
    if (dx < -160 || (dx < -40 && v < -0.45)) p = 1;
    else if (dx > 160 || (dx > 40 && v > 0.45)) p = 0;
  }
  setPage(p);
}
addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag);
// a swipe is not a tap on whatever was under the finger
document.addEventListener('click', (e) => { if (eatClick) { eatClick = false; e.stopPropagation(); e.preventDefault(); } }, true);
addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input,textarea,select')) return;
  if (!$('#screenView').hidden || !$('#ring').hidden) return;
  if (e.key === 'ArrowRight' && page === 0) setPage(1);
  if (e.key === 'ArrowLeft' && page === 1) setPage(0);
});

/* ---------- tabs ---------- */
function setTab(t) { S.tab = t; save(); renderAll(); }
$$('#tTabs button').forEach((b) => { b.onclick = () => setTab(b.dataset.t); });

/* ---------- hold a + or - button to keep counting ---------- */
let holdT = 0, holdI = 0;
function stopHold() { clearTimeout(holdT); clearInterval(holdI); }
function holdable(btn, fn) {
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault(); fn();
    stopHold();
    holdT = setTimeout(() => { holdI = setInterval(fn, 80); }, 420);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((k) => btn.addEventListener(k, stopHold));
  btn.addEventListener('click', (e) => e.preventDefault());
}

/* ================= TIMER ================= */
const T = () => S.timer;
const timerLeft = () => T().end ? T().end - Date.now() : (T().left != null ? T().left : null);
const setMs = () => (T().set.h * 3600 + T().set.m * 60 + T().set.s) * 1000;
function startTimer(ms) {
  if (!(ms > 0)) return;
  const t = T(); t.dur = ms; t.end = Date.now() + ms; t.left = null;
  const PRE = [60, 180, 300, 600, 900, 1200, 1800, 2700, 3600].map((x) => x * 1000);
  if (!PRE.includes(ms)) t.recent = [ms, ...t.recent.filter((x) => x !== ms)].slice(0, 3);
  askPermission(); save(); renderAll();
}
$$('#tmPick .step').forEach((st) => {
  const k = st.dataset.k, lim = { h: 24, m: 60, s: 60 }[k];
  $$('.sb', st).forEach((b) => holdable(b, () => {
    const set = T().set; set[k] = (set[k] + +b.dataset.d + lim) % lim; save(); renderTimer();
  }));
});
$('#tmStart').onclick = () => startTimer(setMs());
$('#tmPlay').onclick = () => {
  const t = T();
  if (t.end) { t.left = t.end - Date.now(); t.end = null; } else if (t.left != null) { t.end = Date.now() + t.left; t.left = null; }
  save(); renderAll();
};
$('#tmReset').onclick = () => { const t = T(); t.end = null; t.left = null; save(); renderAll(); };
$('#tmAdd').onclick = () => {
  const t = T(); t.dur += 60000;
  if (t.end) t.end += 60000; else if (t.left != null) t.left += 60000;
  save(); renderAll();
};
(function presets() {
  const box = $('#tmPresets');
  [[1, 'MIN'], [3, 'MIN'], [5, 'MIN'], [10, 'MIN'], [15, 'MIN'], [20, 'MIN'], [30, 'MIN'], [45, 'MIN'], [60, 'HOUR']].forEach(([n, u]) => {
    const b = document.createElement('button');
    b.innerHTML = `<b>${n === 60 ? 1 : n}</b><span>${u}</span>`;
    b.onclick = () => startTimer(n * 60000);
    box.appendChild(b);
  });
})();
function renderTimer() {
  const t = T(), left = timerLeft(), active = left != null;
  $('#tmPick').hidden = active; $('#tmRun').hidden = !active;
  $('#tmH').textContent = pad(t.set.h); $('#tmM').textContent = pad(t.set.m); $('#tmS').textContent = pad(t.set.s);
  $('#tmStart').disabled = setMs() === 0;
  const rec = $('#tmRecent'); rec.innerHTML = '';
  t.recent.forEach((ms) => { const b = document.createElement('button'); b.innerHTML = `<b>${hms(ms)}</b>`; b.onclick = () => startTimer(ms); rec.appendChild(b); });
  $('#tmRecentT').hidden = !t.recent.length;
  if (!active) return;
  const txt = countdown(left);
  $('#tmLeft').textContent = txt; $('#tmLeft').classList.toggle('long', txt.length > 5);
  $('#tmOf').textContent = durWords(t.dur).toUpperCase() + ' TIMER';
  $('#tmEnds').textContent = t.end ? 'Rings at ' + clockText(t.end) : 'Paused';
  $('#tmArc').style.strokeDashoffset = String(1156.1 * (1 - Math.max(0, left) / Math.max(1, t.dur)));
  $('#tmPlay span').innerHTML = t.end ? PAUSE : PLAY;
}

/* ================= STOPWATCH ================= */
const W = () => S.sw;
const swNow = () => W().acc + (W().start ? Date.now() - W().start : 0);
$('#swPlay').onclick = () => {
  const w = W();
  if (w.start) { w.acc += Date.now() - w.start; w.start = null; } else w.start = Date.now();
  save(); renderAll();
};
$('#swLapBtn').onclick = () => {
  const w = W();
  if (w.start) { if (w.laps.length < 99) w.laps.push(swNow()); }
  else { w.acc = 0; w.laps = []; }
  save(); renderAll();
};
function swDigits(ms) {
  const t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60, cs = Math.floor(ms % 1000 / 10);
  return (h ? h + ':' : '') + pad(m) + ':' + pad(s) + '<small>.' + pad(cs) + '</small>';
}
function paintSwTime() {
  const w = W(), now = swNow();
  $('#swTime').innerHTML = swDigits(now);
  const lastLap = w.laps.length ? w.laps[w.laps.length - 1] : 0;
  $('#swLap').innerHTML = w.laps.length ? 'Lap ' + (w.laps.length + 1) + '&nbsp;&nbsp;' + hms(now - lastLap) + '.' + pad(Math.floor((now - lastLap) % 1000 / 10)) : '&nbsp;';
}
function renderSW() {
  const w = W(), now = swNow();
  paintSwTime();
  $('#swPlay span').innerHTML = w.start ? PAUSE : PLAY;
  const lb = $('#swLapBtn');
  lb.querySelector('span').textContent = w.start || !now ? 'Lap' : 'Reset';
  lb.querySelector('i').innerHTML = svg(w.start || !now ? 'flag' : 'reset', 20);
  lb.disabled = !w.start && !now;
  // laps, newest first; fastest in green and slowest in orange
  const box = $('#swLaps'), L = w.laps.map((t, i) => t - (i ? w.laps[i - 1] : 0));
  $('#swCount').textContent = L.length ? L.length + (L.length === 1 ? ' lap' : ' laps') : '';
  if (!L.length) { box.innerHTML = `<div class="empty"><div class="ic">${svg('flag', 24)}</div><span>Tap Lap while the stopwatch runs to save split times here.</span></div>`; return; }
  const best = L.length > 2 ? Math.min(...L) : -1, worst = L.length > 2 ? Math.max(...L) : -1;
  box.innerHTML = L.map((d, i) => ({ d, i })).reverse().map(({ d, i }) =>
    `<div class="lap${d === best ? ' best' : d === worst ? ' worst' : ''}"><span class="n">Lap ${i + 1}</span><span class="t">${hms(w.laps[i])}</span><span class="d">${hms(d)}.${pad(Math.floor(d % 1000 / 10))}</span></div>`).join('');
}

/* ================= ALARMS ================= */
// days: 0 Sunday ... 6 Saturday, shown Monday first
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0], DAY_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S'], DAY_NAME = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function nextTime(a, from = Date.now()) {
  const b = new Date(from);
  for (let d = 0; d <= 7; d++) {
    const t = new Date(b.getFullYear(), b.getMonth(), b.getDate() + d, a.h, a.m, 0, 0);
    if (t.getTime() > from && (!a.days.length || a.days.includes(t.getDay()))) return t.getTime();
  }
  return null;
}
function daysWords(days) {
  if (!days.length) return 'Once';
  if (days.length === 7) return 'Every day';
  const s = [...days].sort().join();
  if (s === '1,2,3,4,5') return 'Weekdays';
  if (s === '0,6') return 'Weekends';
  return DAY_ORDER.filter((d) => days.includes(d)).map((d) => DAY_NAME[d]).join(', ');
}
let E = blankAlarm();
function blankAlarm() { return { id: null, h12: 7, m: 0, pm: false, days: [], label: '' }; }
const h24 = () => (E.h12 % 12) + (E.pm ? 12 : 0);
(function dayButtons() {
  const box = $('#alDays');
  DAY_ORDER.forEach((d) => {
    const b = document.createElement('button'); b.textContent = DAY_SHORT[d]; b.dataset.d = d; b.setAttribute('aria-label', DAY_NAME[d]);
    b.onclick = () => { E.days = E.days.includes(d) ? E.days.filter((x) => x !== d) : [...E.days, d]; renderAlarm(); };
    box.appendChild(b);
  });
})();
$$('[data-v=alarm] .step').forEach((st) => {
  $$('.sb', st).forEach((b) => holdable(b, () => {
    const d = +b.dataset.d;
    if (st.dataset.k === 'ah') {
      let h = h24() + d; h = (h + 24) % 24; E.pm = h >= 12; E.h12 = h % 12 || 12;
    } else E.m = (E.m + d + 60) % 60;
    renderAlarm();
  }));
});
$('#alAm').onclick = () => { E.pm = false; renderAlarm(); };
$('#alPm').onclick = () => { E.pm = true; renderAlarm(); };
$('#alLabel').addEventListener('input', () => { E.label = $('#alLabel').value; });
$('#alNew').onclick = () => { E = blankAlarm(); $('#alLabel').value = ''; renderAlarm(); };
$('#alCancel').onclick = $('#alNew').onclick;
$('#alSave').onclick = () => {
  const data = { h: h24(), m: E.m, days: [...E.days].sort(), label: E.label.trim() };
  let a = E.id && S.alarms.find((x) => x.id === E.id);
  if (a) Object.assign(a, data, { on: true });
  else { a = { id: Date.now().toString(36), ...data, on: true }; S.alarms.push(a); }
  a.next = nextTime(a);
  S.snooze = S.snooze.filter((z) => z.id !== a.id);
  S.alarms.sort((x, y) => (x.h * 60 + x.m) - (y.h * 60 + y.m));
  $('#alNote').textContent = 'Rings in ' + untilWords(a.next) + '.';
  E = blankAlarm(); $('#alLabel').value = '';
  askPermission(); save(); renderAll();
};
function editAlarm(a) {
  E = { id: a.id, h12: a.h % 12 || 12, m: a.m, pm: a.h >= 12, days: [...a.days], label: a.label || '' };
  $('#alLabel').value = E.label; renderAlarm();
}
function nextAlarm() {
  let best = null;
  S.alarms.forEach((a) => { if (a.on && a.next && (!best || a.next < best.at)) best = { at: a.next, a }; });
  S.snooze.forEach((z) => { if (!best || z.at < best.at) best = { at: z.at, a: z }; });
  return best;
}
function renderAlarm() {
  $('#alTitle').textContent = E.id ? 'EDIT ALARM' : 'NEW ALARM';
  $('#alH').textContent = E.h12; $('#alM').textContent = pad(E.m);
  $('#alAm').classList.toggle('on', !E.pm); $('#alPm').classList.toggle('on', E.pm);
  $$('#alDays button').forEach((b) => b.classList.toggle('on', E.days.includes(+b.dataset.d)));
  $('#alSave').textContent = E.id ? 'Save changes' : 'Save alarm';
  $('#alCancel').hidden = !E.id;
  const t = nextTime({ h: h24(), m: E.m, days: E.days });
  $('#alIn').textContent = t ? 'Would ring in ' + untilWords(t) + ', ' + daysWords(E.days).toLowerCase() : ' ';
  const box = $('#alList');
  if (!S.alarms.length) {
    box.innerHTML = `<div class="empty"><div class="ic">${svg('alarm', 24)}</div><span>No alarms yet. Pick a time on the left and tap Save alarm.</span></div>`;
  } else {
    box.innerHTML = '';
    S.alarms.forEach((a) => {
      const row = document.createElement('div');
      row.className = 'al' + (a.on ? ' on' : ' off') + (E.id === a.id ? ' edit' : '');
      const snz = S.snooze.find((z) => z.id === a.id);
      row.innerHTML = `<span class="tm">${a.h % 12 || 12}:${pad(a.m)}<small>${a.h < 12 ? 'AM' : 'PM'}</small></span>
        <span class="info"><b></b><span>${daysWords(a.days)}${snz ? ', snoozed until ' + clockText(snz.at) : a.on && a.next ? ', in ' + untilWords(a.next) : ''}</span></span>
        <button class="del" aria-label="Delete alarm">${svg('trash', 20)}</button><span class="sw" role="switch" aria-checked="${a.on}"></span>`;
      row.querySelector('b').textContent = a.label || 'Alarm';
      row.onclick = () => editAlarm(a);
      row.querySelector('.sw').onclick = (e) => {
        e.stopPropagation(); a.on = !a.on; a.next = a.on ? nextTime(a) : null;
        if (!a.on) S.snooze = S.snooze.filter((z) => z.id !== a.id);
        if (a.on) askPermission();
        save(); renderAll();
      };
      row.querySelector('.del').onclick = (e) => {
        e.stopPropagation();
        S.alarms = S.alarms.filter((x) => x !== a); S.snooze = S.snooze.filter((z) => z.id !== a.id);
        if (E.id === a.id) { E = blankAlarm(); $('#alLabel').value = ''; }
        save(); renderAll();
      };
      box.appendChild(row);
    });
  }
  if (!S.alarms.length) $('#alNote').textContent = '';
}

/* ================= FOCUS ================= */
const F = () => S.focus;
const phaseLen = (p = F().phase) => F()[p] * 60000;
const focusLeft = () => F().end ? F().end - Date.now() : (F().left != null ? F().left : phaseLen());
function checkDay() { if (F().day !== today()) { F().day = today(); F().done = 0; } }
$('#fcPlay').onclick = () => {
  const f = F();
  if (f.end) { f.left = f.end - Date.now(); f.end = null; }
  else { f.end = Date.now() + (f.left != null ? f.left : phaseLen()); f.left = null; askPermission(); }
  save(); renderAll();
};
$('#fcReset').onclick = () => { const f = F(); f.end = null; f.left = null; f.phase = 'work'; f.round = 1; save(); renderAll(); };
$('#fcSkip').onclick = () => { nextPhase(false); save(); renderAll(); };
function nextPhase(finished) {
  const f = F(); checkDay();
  const wasRunning = !!f.end || finished;
  if (f.phase === 'work') {
    if (finished) f.done++;
    f.phase = f.round >= f.rounds ? 'long' : 'short';
  } else {
    f.round = f.phase === 'long' ? 1 : f.round + 1;
    f.phase = 'work';
  }
  f.left = null;
  f.end = wasRunning && f.auto ? Date.now() + phaseLen() : null;
}
$('#fcAuto').onclick = () => { F().auto = !F().auto; save(); renderFocus(); };
(function focusSettings() {
  const box = $('#fcSet');
  [['work', 'Focus block', 5, 90, 5, ' min'], ['short', 'Short break', 1, 30, 1, ' min'], ['long', 'Long break', 5, 60, 5, ' min'], ['rounds', 'Long break after', 2, 8, 1, ' blocks']]
    .forEach(([k, name, lo, hi, step, unit]) => {
      const row = document.createElement('div'); row.className = 'set';
      row.innerHTML = `<b>${name}</b><span class="ctl"><button aria-label="Less">&minus;</button><span data-k="${k}"></span><button aria-label="More">+</button></span>`;
      const [minus, plus] = $$('button', row);
      const change = (d) => {
        const f = F(); f[k] = Math.min(hi, Math.max(lo, f[k] + d * step));
        if (k === 'rounds' && f.round > f.rounds) f.round = f.rounds;
        save(); renderFocus();
      };
      holdable(minus, () => change(-1)); holdable(plus, () => change(1));
      row.dataset.unit = unit;
      box.appendChild(row);
    });
})();
function renderFocus() {
  const f = F(); checkDay();
  const left = focusLeft(), brk = f.phase !== 'work';
  $('#fcPhase').textContent = f.phase === 'work' ? 'FOCUS' : f.phase === 'short' ? 'SHORT BREAK' : 'LONG BREAK';
  $('#fcPhase').classList.toggle('brk', brk); $('#fcArc').classList.toggle('brk', brk);
  const txt = countdown(left);
  $('#fcLeft').textContent = txt; $('#fcLeft').classList.toggle('long', txt.length > 5);
  $('#fcArc').style.strokeDashoffset = String(1156.1 * (1 - Math.max(0, left) / Math.max(1, phaseLen())));
  $('#fcDots').innerHTML = Array.from({ length: f.rounds }, (_, i) => `<i class="${i < f.round - (f.phase === 'work' ? 1 : 0) ? 'on' : ''}"></i>`).join('');
  $('#fcPlay span').innerHTML = f.end ? PAUSE : PLAY;
  $$('#fcSet [data-k]').forEach((el) => { el.textContent = f[el.dataset.k] + el.closest('.set').dataset.unit; });
  $('#fcAuto').classList.toggle('on', f.auto);
  $('#fcAutoSub').textContent = f.auto ? 'Breaks and focus blocks follow each other' : 'Tap play to start each part';
  $('#fcDone').textContent = f.done;
}

/* ================= ringing ================= */
let ringing = null, soundOn = false, beepI = 0, ac = null, toldNative = false;
const fg = () => { const n = nat(); try { return !(n && n.isForeground) || n.isForeground(); } catch (e) { return true; } };
function audio() {
  try {
    if (!ac) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ac = new AC(); }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
  } catch (e) { return null; }
  return ac;
}
addEventListener('pointerdown', () => audio(), { capture: true, once: true });   // browsers need one tap before sound
function tone(c, at, freq, dur, vol) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g); g.connect(c.destination); o.start(at); o.stop(at + dur + 0.05);
}
function chime() {
  const c = audio(); if (!c) return;
  const t = c.currentTime + 0.05;
  [659.3, 784, 987.8].forEach((f, i) => tone(c, t + i * 0.28, f, 1.1, 0.35));
}
function startSound() {
  if (soundOn) return;
  soundOn = true; toldNative = false;
  if (ringing.kind === 'focus') { chime(); return; }
  const t0 = Date.now();
  const burst = () => {
    const c = audio(); if (!c) return;
    const vol = Math.min(0.9, 0.25 + (Date.now() - t0) / 40000 * 0.65);   // gets louder over 40 seconds
    const t = c.currentTime + 0.03;
    [0, 0.16, 0.32].forEach((d, i) => tone(c, t + d, i === 1 ? 1318.5 : 987.8, 0.13, vol));
    if (navigator.vibrate) try { navigator.vibrate([120, 60, 120, 60, 120]); } catch (e) { /* not allowed */ }
  };
  burst(); beepI = setInterval(burst, 1100);
}
function stopSound() { soundOn = false; clearInterval(beepI); }
function ring(r) {
  ringing = { ...r, at: Date.now() };
  const ov = $('#ring');
  $('#ringIcon').innerHTML = svg(r.kind === 'alarm' ? 'alarm' : r.kind === 'timer' ? 'timer' : 'focus', 48);
  $('#ringKind').textContent = r.kind === 'alarm' ? 'ALARM' : r.kind === 'timer' ? 'TIMER' : 'FOCUS TIMER';
  $('#ringTitle').textContent = r.title;
  $('#ringSub').textContent = r.sub || '';
  const alt = $('#ringAlt');
  alt.hidden = r.kind === 'focus';
  alt.textContent = r.kind === 'alarm' ? 'Snooze 5 min' : '+1 min';
  $('#ringStop').textContent = r.kind === 'focus' ? 'OK' : 'Stop';
  ov.hidden = false;
  stopSound();
  if (fg()) startSound();
  const at = ringing.at;
  if (r.kind === 'focus') setTimeout(() => { if (ringing && ringing.at === at) stopRing(); }, 12000);
  renderAll();
}
function stopRing() {
  stopSound(); ringing = null; $('#ring').hidden = true;
  const n = nat(); try { if (n && n.stopNativeRing) n.stopNativeRing(); } catch (e) { /* old app */ }
  renderAll();
}
$('#ringStop').onclick = stopRing;
$('#ringAlt').onclick = () => {
  const r = ringing; if (!r) return;
  if (r.kind === 'alarm') S.snooze.push({ id: r.id || 'x', at: Date.now() + 5 * 60000, title: r.title });
  if (r.kind === 'timer') { const t = T(); t.dur = 60000; t.end = Date.now() + 60000; t.left = null; }
  save(); stopRing();
};

/* ---------- what is due ---------- */
const LATE = 10 * 60000;   // something more than 10 minutes late (tablet was off) is skipped quietly
function checkDue() {
  const now = Date.now(); let changed = false;
  const t = T();
  if (t.end && now >= t.end) {
    const late = now - t.end; t.end = null; t.left = null; changed = true;
    if (late < LATE) ring({ kind: 'timer', title: 'Time is up', sub: durWords(t.dur) + ' timer' });
  }
  const f = F();
  if (f.end && now >= f.end) {
    const late = now - f.end, was = f.phase;
    nextPhase(true); changed = true;
    if (late < LATE) ring({ kind: 'focus', title: was === 'work' ? 'Time for a break' : 'Back to focus',
      sub: was === 'work' ? (f.phase === 'long' ? 'Long break: ' : 'Short break: ') + f[f.phase] + ' min' : 'Focus block: ' + f.work + ' min' });
  }
  S.alarms.forEach((a) => {
    if (!a.on || !a.next || now < a.next) return;
    const late = now - a.next; changed = true;
    if (a.days.length) a.next = nextTime(a, now + 1000); else { a.on = false; a.next = null; }
    if (late < LATE) ring({ kind: 'alarm', id: a.id, title: a.label || 'Alarm', sub: clockText(now) });
  });
  S.snooze = S.snooze.filter((z) => {
    if (now < z.at) return true;
    changed = true;
    if (now - z.at < LATE) ring({ kind: 'alarm', id: z.id, title: z.title || 'Alarm', sub: 'Snoozed alarm, ' + clockText(now) });
    return false;
  });
  // an alarm that was missed while the tablet was off gets its next time
  S.alarms.forEach((a) => { if (a.on && !a.next) { a.next = nextTime(a); changed = true; } });
  if (changed) save();
}

/* ---------- tell Android, so alarms ring when Dock is closed ---------- */
function syncNative() {
  const n = nat(); if (!n || !n.setAlarms) return;
  const now = Date.now(), L = [];
  if (T().end) L.push({ at: T().end, label: 'Time is up', kind: 'timer' });
  if (F().end) L.push({ at: F().end, label: F().phase === 'work' ? 'Focus block done, take a break' : 'Break is over', kind: 'focus' });
  S.snooze.forEach((z) => L.push({ at: z.at, label: z.title || 'Alarm', kind: 'alarm' }));
  S.alarms.forEach((a) => {
    let t = a.on ? a.next : null, k = 0;
    // a few days ahead, so repeating alarms keep ringing even if Dock is not opened in between
    while (t && t < now + 8 * 86400000 && k < 8) { L.push({ at: t, label: a.label || 'Alarm', kind: 'alarm' }); t = a.days.length ? nextTime(a, t + 1000) : null; k++; }
  });
  L.sort((x, y) => x.at - y.at);
  try { n.setAlarms(JSON.stringify(L.slice(0, 40))); } catch (e) { /* old app */ }
}
let asked = false;
function askPermission() {
  const n = nat(); if (asked || !n || !n.alarmPermission) return;
  asked = true;
  try { if (n.alarmPermission() === 'ask') n.requestAlarmPermission(); } catch (e) { /* old app */ }
}

/* ---------- chip in the top bar (shows on the dock page) ---------- */
function paintChip() {
  const chip = $('#toolChip');
  let icon = '', text = '', tab = null;
  if (ringing) { icon = ringing.kind === 'alarm' ? 'alarm' : ringing.kind === 'timer' ? 'timer' : 'focus'; text = 'Ringing'; }
  else if (timerLeft() != null) { icon = 'timer'; text = countdown(timerLeft()) + (T().end ? '' : ' paused'); tab = 'timer'; }
  else if (F().end || F().left != null) { icon = 'focus'; text = countdown(focusLeft()) + (F().end ? '' : ' paused'); tab = 'focus'; }
  else if (W().start) { icon = 'sw'; text = hms(swNow()); tab = 'sw'; }
  else { const na = nextAlarm(); if (na && na.at - Date.now() < 86400000) { icon = 'alarm'; text = clockText(na.at); tab = 'alarm'; } }
  chip.hidden = !icon || (page === 1 && !ringing);
  chip.classList.toggle('ring', !!ringing);
  if (chip.hidden) return;
  if (chip.dataset.icon !== icon) { $('#toolChipI').innerHTML = svg(icon, 20); chip.dataset.icon = icon; }
  $('#toolChipT').textContent = text;
  chip.dataset.tab = tab || '';
}
$('#toolChip').onclick = () => {
  if (ringing) { $('#ring').hidden = false; return; }
  const tab = $('#toolChip').dataset.tab; if (tab) S.tab = tab;
  setPage(1);
};

/* ---------- drawing ---------- */
function renderAll() {
  $$('#tTabs button').forEach((b) => {
    const on = b.dataset.t === S.tab;
    b.setAttribute('aria-selected', String(on));
    const live = { timer: !!T().end, sw: !!W().start, focus: !!F().end, alarm: false }[b.dataset.t];
    let dot = b.querySelector('.live');
    if (live && !dot) { dot = document.createElement('span'); dot.className = 'live'; b.appendChild(dot); }
    if (!live && dot) dot.remove();
  });
  $$('#pTools .tv').forEach((v) => { v.hidden = v.dataset.v !== S.tab; });
  if (page === 1) {
    if (S.tab === 'timer') renderTimer();
    if (S.tab === 'sw') renderSW();
    if (S.tab === 'alarm') renderAlarm();
    if (S.tab === 'focus') renderFocus();
  }
  paintChip();
  kickSw();
}

// a quick loop only while the stopwatch shows and runs; everything else updates 4 times a second
let lastSw = 0, swRaf = 0;
const swShowing = () => page === 1 && S.tab === 'sw' && !!W().start;
function frame(now) {
  swRaf = 0;
  if (!swShowing()) return;
  if (now - lastSw > (UI.saverOn() ? 100 : 33)) { paintSwTime(); lastSw = now; }
  swRaf = requestAnimationFrame(frame);
}
function kickSw() { if (!swRaf && swShowing()) swRaf = requestAnimationFrame(frame); }
setInterval(() => {
  // while Dock is in the background, Android rings instead (see DockAlarms.java)
  if (fg()) checkDue();
  if (ringing) {
    // Dock came back on screen while ringing: take over the sound from Android
    if (!soundOn && fg()) startSound();
    if (soundOn && !toldNative) { toldNative = true; const n = nat(); try { if (n && n.stopNativeRing) n.stopNativeRing(); } catch (e) { /* old app */ } }
    if (soundOn && ringing.kind !== 'focus' && Date.now() - ringing.at > 3 * 60000) stopSound();   // quiet after 3 minutes
  }
  if (page === 1) {
    if (S.tab === 'timer' && timerLeft() != null) renderTimer();
    if (S.tab === 'focus') renderFocus();
    if (S.tab === 'alarm' && Date.now() % 30000 < 260) renderAlarm();   // "in 5 h 12 min" stays fresh
    // back to the clock after 3 minutes untouched, unless something on this tab is running
    const busy = { timer: T().end, sw: W().start, focus: F().end }[S.tab];
    if (!ringing && !busy && Date.now() - lastTouch > 180000 && !$('#alLabel').matches(':focus')) setPage(0);
  }
  paintChip();
}, 250);
window.onDockResume = () => { S = load(); checkDue(); renderAll(); };
document.addEventListener('pointerdown', () => { lastTouch = Date.now(); }, true);

/* ---------- start ---------- */
if (fg()) checkDue();
setPage(0, false); syncNative();
})();
