// Dock site: scroll story. One animated background for the whole page, coloured by the time of day
// on screen; a pinned tablet whose screen follows the day; sound waves that slide into sync; a
// window that moves from the laptop to the tablet.
import { createPatternWaves, resolveSettings, parseColor } from './patternwaves.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = () => innerWidth <= 900;

/* ---------- times of day: page colours and background colours ---------- */
const THEMES = {
  dawn:      { bg: '#E6ECF1', fg: '#1B2330', muted: '#4F5A69', wave: '#22304A' },
  morning:   { bg: '#EDF0F3', fg: '#1B2330', muted: '#4F5A69', wave: '#2B3B55' },
  noon:      { bg: '#E3E9EF', fg: '#18202C', muted: '#4A5563', wave: '#26364F' },
  afternoon: { bg: '#D3DCE6', fg: '#172030', muted: '#46526A', wave: '#1F2D45' },
  dusk:      { bg: '#1E2433', fg: '#F1EEF6', muted: '#B7B3C8', wave: '#B3A2D6' },
  night:     { bg: '#0F1622', fg: '#F4F1EC', muted: '#9AA6B5', wave: '#5DE1FF' }
};
const rgb = (hex) => parseColor(hex, [0, 0, 0, 1]);
const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
const css = (c) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
const T = Object.fromEntries(Object.entries(THEMES).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([n, h]) => [n, rgb(h)]))]));

/* ---------- background ---------- */
const settings = resolveSettings({
  preset: 'silk', color: THEMES.dawn.wave, backgroundColor: THEMES.dawn.bg,
  fade: 'none', opacity: 0.32, spacing: 11, interactive: !reduced, paused: reduced, cursorSize: 70, cursorStrength: 0.5
});
let waves = null;
try { waves = createPatternWaves($('#bg'), settings); } catch (e) { waves = null; }

/* ---------- the digital clock behind the tablet (segments like Dock's clock) ---------- */
const SEG = { a: [[8, 0], [52, 0], [44, 8], [16, 8]], b: [[54, 2], [54, 50], [46, 44], [46, 10]], c: [[54, 56], [54, 104], [46, 96], [46, 62]],
  d: [[8, 106], [52, 106], [44, 98], [16, 98]], e: [[6, 56], [14, 62], [14, 96], [6, 104]], f: [[6, 2], [14, 10], [14, 44], [6, 50]],
  g: [[8, 53], [16, 49], [44, 49], [52, 53], [44, 57], [16, 57]] };
const DIG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcfgd', ' ': '' };
const readout = $('#readout');
const slots = [];
(function buildReadout() {
  const xs = [0, 74, 178, 252];
  let svgText = '';
  xs.forEach((x, i) => {
    svgText += `<g transform="translate(${x + 20},28) scale(1.3)">`;
    for (const k of 'abcdefg') svgText += `<polygon class="seg off" data-d="${i}" data-s="${k}" points="${SEG[k].map((p) => p.join(',')).join(' ')}"/>`;
    svgText += '</g>';
  });
  svgText += '<circle cx="164" cy="78" r="7"/><circle cx="164" cy="132" r="7"/>';
  svgText += '<text class="ampm" x="350" y="60" font-size="34" font-weight="700" font-family="Schibsted Grotesk, sans-serif"></text>';
  readout.innerHTML = svgText;
  for (let i = 0; i < 4; i++) slots.push($$(`.seg[data-d="${i}"]`, readout));
})();
let shownTime = '';
function setReadout(time) {
  if (time === shownTime) return;
  shownTime = time;
  let [h, m] = time.split(':').map(Number);
  const pm = h >= 12; h = h % 12 || 12;
  const chars = [h >= 10 ? String(h)[0] : ' ', String(h).slice(-1), String(m).padStart(2, '0')[0], String(m).padStart(2, '0')[1]];
  chars.forEach((c, i) => slots[i].forEach((seg) => seg.classList.toggle('off', !DIG[c].includes(seg.dataset.s))));
  $('.ampm', readout).textContent = pm ? 'PM' : 'AM';
}
setReadout('6:59');

/* ---------- the day ---------- */
const story = $('#day'), tablet = $('#tablet'), hero = $('#hero');
const chapters = $$('.chapter');
const shots = Object.fromEntries($$('#screen img').map((im) => [im.dataset.name, im]));
const HERO_PART = 0.12;
const rail = $('#rail');
chapters.forEach((ch, i) => {
  ch.style.setProperty('--shot', `url(img/${ch.dataset.img}.webp)`);
  const li = document.createElement('li');
  const b = document.createElement('button');
  b.textContent = ch.dataset.time;
  b.setAttribute('aria-label', `Go to ${ch.dataset.time}: ${ch.querySelector('h2').textContent}`);
  b.onclick = () => scrollTo({ top: storyTop() + (HERO_PART + (i + 0.5) * (1 - HERO_PART) / chapters.length) * storyRange() + 1, behavior: reduced ? 'auto' : 'smooth' });
  li.appendChild(b); rail.appendChild(li);
});
const railBtns = $$('button', rail);
const storyTop = () => story.offsetTop;
const storyRange = () => Math.max(1, story.offsetHeight - innerHeight);
let activeChapter = -2;

function showChapter(i) {
  if (i === activeChapter) return;
  activeChapter = i;
  chapters.forEach((ch, k) => { ch.classList.toggle('on', k === i); ch.classList.toggle('past', k < i); });
  railBtns.forEach((b, k) => b.setAttribute('aria-current', String(k === i)));
  rail.classList.toggle('show', i >= 0);
  const name = i < 0 ? 'ring' : chapters[i].dataset.img;
  Object.values(shots).forEach((im) => im.classList.toggle('on', im.dataset.name === name));
  setReadout(i < 0 ? '6:59' : chapters[i].dataset.time);
}

function dayFrame(y) {
  const p = clamp((y - storyTop()) / storyRange());
  // hero: text leaves, the tablet rises and turns to face you
  const hp = clamp(p / HERO_PART);
  const e = ease(hp);
  hero.style.opacity = String(clamp(1 - hp * 1.6));
  hero.style.transform = `translateY(calc(-50% - ${hp * 70}px))`;
  hero.style.visibility = hp > 0.7 ? 'hidden' : 'visible';
  const rx = lerp(24, 0, e), ry = lerp(-26, -4, e), rz = lerp(4, 0, e), s = lerp(0.86, 1, e), ty = lerp(6, 0, e);
  // after the hero: a slow drift so it never feels frozen
  const drift = p > HERO_PART ? Math.sin(p * 18) * 1.4 : 0;
  tablet.style.transform = `translateY(${ty}vh) rotateX(${rx}deg) rotateY(${ry + drift}deg) rotateZ(${rz}deg) scale(${s})`;
  // which part of the day
  const cp = (p - HERO_PART) / (1 - HERO_PART);
  const i = p < HERO_PART ? -1 : Math.min(chapters.length - 1, Math.floor(cp * chapters.length));
  showChapter(i);
  // zoom into the part of the screen the chapter is about
  if (i >= 0) {
    const local = cp * chapters.length - i;
    const z = (chapters[i].dataset.zoom || '50 50 1').split(' ').map(Number);
    const k = ease(clamp((local - 0.18) / 0.5));
    const im = shots[chapters[i].dataset.img];
    im.style.transformOrigin = `${z[0]}% ${z[1]}%`;
    im.style.transform = `scale(${lerp(1, z[2], k)})`;
  }
}

/* ---------- colours follow the time of day on screen ---------- */
let stops = [];
function measureStops() {
  const top = storyTop(), range = storyRange();
  stops = [{ y: top, t: 'dawn' }];
  chapters.forEach((ch, i) => stops.push({ y: top + (HERO_PART + (i + 0.5) * (1 - HERO_PART) / chapters.length) * range, t: ch.dataset.theme }));
  stops.push({ y: top + range + innerHeight * 0.3, t: 'night' });
}
let lastTheme = '';
function themeFrame(y) {
  let a = stops[0], b = stops[stops.length - 1];
  for (let k = 0; k < stops.length - 1; k++) if (y >= stops[k].y && y < stops[k + 1].y) { a = stops[k]; b = stops[k + 1]; break; }
  if (y < stops[0].y) b = a;
  if (y >= stops[stops.length - 1].y) a = b;
  // colours change in the last third before the next stop, so each part of the day holds for a while
  const raw = a === b ? 0 : clamp((y - a.y) / (b.y - a.y));
  const t = ease(clamp((raw - 0.55) / 0.45));
  const A = T[a.t], B = T[b.t];
  const bg = mix(A.bg, B.bg, t), fg = mix(A.fg, B.fg, t), muted = mix(A.muted, B.muted, t), wave = mix(A.wave, B.wave, t);
  const key = css(bg) + css(wave);
  if (key === lastTheme) return;
  lastTheme = key;
  const root = document.documentElement.style;
  root.setProperty('--bg', css(bg)); root.setProperty('--fg', css(fg)); root.setProperty('--muted', css(muted));
  if (waves) {
    settings.background = [...bg.slice(0, 3), 1];
    settings.color = [...wave.slice(0, 3), 1];
    // light colours glow brighter at night; dark ink stays soft in the day
    settings.opacity = (bg[0] + bg[1] + bg[2]) / 3 < 0.3 ? 0.3 : 0.34;
    waves.wake();
  }
  document.querySelector('meta[name=theme-color]').setAttribute('content', css(bg));
}

/* ---------- two sound waves slide into sync ---------- */
const sync = $('#sync'), meter = $('#syncMeter'), playhead = $('.playhead');
function wavePath(shift) {
  let d = '';
  for (let x = 0; x <= 1000; x += 4) {
    const u = (x - shift) / 1000;
    const env = 0.35 + 0.65 * Math.abs(Math.sin(u * 7.1 + 0.6)) * (0.6 + 0.4 * Math.sin(u * 2.3 + 1));
    const v = Math.sin(u * 96) * 0.55 + Math.sin(u * 211 + 1.2) * 0.3 + Math.sin(u * 37 + 0.4) * 0.25;
    d += (x ? 'L' : 'M') + x + ' ' + (60 + v * env * 46).toFixed(1);
  }
  return d;
}
$('#waveA').setAttribute('d', wavePath(0));
let lastShift = -1;
function syncFrame(y) {
  const p = small() ? 1 : clamp((y - sync.offsetTop) / Math.max(1, sync.offsetHeight - innerHeight));
  const k = ease(clamp((p - 0.1) / 0.7));
  const shift = Math.round(lerp(120, 0, k));
  if (shift === lastShift) return;
  lastShift = shift;
  $('#waveB').setAttribute('d', wavePath(shift));
  const ms = Math.max(0, Math.round(shift * 1));
  const ok = ms <= 3;
  meter.textContent = ok ? 'In sync, within 3 ms' : `The tablet is ${ms} ms behind`;
  meter.classList.toggle('ok', ok);
  playhead.classList.toggle('on', ok);
}

/* ---------- a window moves from the laptop to the tablet ---------- */
const ext = $('#extend'), desk = $('#desk'), win = $('#win'), ptr = $('#ptr');
let boxes = null;
function measureDesk() {
  const d = desk.getBoundingClientRect(), l = $('#lapScreen').getBoundingClientRect(), t = $('#tabScreen').getBoundingClientRect();
  const rel = (r) => ({ x: r.left - d.left, y: r.top - d.top, w: r.width, h: r.height });
  const L = rel(l), Tt = rel(t);
  // starts as a window on the right of the laptop screen, ends filling the tablet screen
  boxes = { from: { x: L.x + L.w * 0.42, y: L.y + L.h * 0.1, w: L.w * 0.52 }, to: { x: Tt.x, y: Tt.y, w: Tt.w } };
}
function extFrame(y) {
  if (!boxes) return;
  const p = small() ? 1 : clamp((y - ext.offsetTop) / Math.max(1, ext.offsetHeight - innerHeight));
  const k = ease(clamp((p - 0.15) / 0.65));
  const x = lerp(boxes.from.x, boxes.to.x, k), w = lerp(boxes.from.w, boxes.to.w, k);
  const yy = lerp(boxes.from.y, boxes.to.y, k) - Math.sin(Math.PI * k) * 70;     // a gentle arc
  const sc = w / 1000;
  win.style.width = '1000px';
  win.style.transform = `translate(${x}px, ${yy}px) scale(${sc})`;
  win.style.borderRadius = `${lerp(8, 4, k) / sc}px`;
  // the pointer holds the title bar while it moves
  ptr.style.transform = `translate(${x + w * 0.32}px, ${yy + 640 * sc * 0.035}px)`;
  ptr.style.opacity = k > 0.98 ? '0' : '1';
}

/* ---------- one loop, smoothed for a calmer feel ---------- */
let sy = scrollY;
const nav = $('.nav');
function measure() { measureStops(); measureDesk(); lastTheme = ''; lastShift = -1; }
function frame() {
  sy = reduced ? scrollY : lerp(sy, scrollY, 0.16);
  if (Math.abs(sy - scrollY) < 0.5) sy = scrollY;
  if (!small()) dayFrame(sy);
  themeFrame(scrollY);
  syncFrame(sy);
  nav.classList.toggle('solid', scrollY > 40);
  extFrame(sy);
  requestAnimationFrame(frame);
}
addEventListener('resize', measure);
addEventListener('load', measure);
measure();
if (small()) { chapters.forEach((c) => c.classList.add('on')); }
requestAnimationFrame(frame);

/* ---------- which version is on this site ---------- */
fetch('version.txt', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((v) => {
  v = (v || '').trim();
  if (v) $('#build').textContent = `Version ${v}. Free during early access. Android 7 or newer, Windows 10 or 11.`;
}).catch(() => {});
