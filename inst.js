'use strict';
/* 4 Track — instruments: piano, electric keys, synth, guitar, bass, drums and an omnichord.
   Every sound is made from scratch with the Web Audio API. The same voice code plays live and is
   used again to render a recorded performance onto a track. */

const INSTR = [
  { id: 'mic', name: 'MIC', full: 'Microphone' },
  { id: 'piano', name: 'PIANO', full: 'Piano' },
  { id: 'keys', name: 'KEYS', full: 'Electric keys' },
  { id: 'synth', name: 'SYNTH', full: 'Synth' },
  { id: 'guitar', name: 'GUITAR', full: 'Guitar' },
  { id: 'bass', name: 'BASS', full: 'Bass' },
  { id: 'drums', name: 'DRUMS', full: 'Drums' },
  { id: 'omni', name: 'OMNI', full: 'Omnichord' }
];
const instName = id => (INSTR.find(x => x.id === id) || INSTR[0]).name;
const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// ---------------------------------------------------------------- sound helpers
const _noise = {}, _ks = {};
function noiseBuf(c) {
  const sr = c.sampleRate;
  if (!_noise[sr]) { const b = c.createBuffer(1, sr, sr), d = b.getChannelData(0); for (let i = 0; i < sr; i++) d[i] = Math.random() * 2 - 1; _noise[sr] = b; }
  return _noise[sr];
}
// plucked string (Karplus-Strong), computed once per note
function ksBuf(c, m) {
  const sr = c.sampleRate, key = sr + ':' + m;
  if (_ks[key]) return _ks[key];
  const f = midiHz(m), n = Math.max(2, Math.round(sr / f)), len = Math.floor(sr * 2.8), b = c.createBuffer(1, len, sr), d = b.getChannelData(0);
  let prev = 0;
  for (let i = 0; i < n; i++) { prev = d[i] = 0.65 * (Math.random() * 2 - 1) + 0.35 * prev; }
  for (let i = n; i < len; i++) d[i] = 0.4975 * (d[i - n] + d[i - n + 1]);
  let pk = 0; for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(d[i]));
  for (let i = 0; i < len; i++) d[i] /= (pk || 1) / 0.9;
  _ks[key] = b; return b;
}
const stopAll = (oscs, t) => oscs.forEach(o => { try { o.stop(t); } catch (e) {} });

// ---------------------------------------------------------------- voices
function vPiano(c, dest, t, m, vel) {
  const f = midiHz(m), out = c.createGain(); out.gain.value = 0.55 * (0.45 + 0.55 * vel); out.connect(dest);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(14000, f * (5 + vel * 9)); lp.connect(out);
  const dec = clamp(3.6 - (m - 36) * 0.04, 0.6, 3.6), oscs = [];
  [[1, 1], [2, 0.55], [3, 0.3], [4, 0.17], [5, 0.09], [6, 0.05]].forEach(([h, a]) => {
    const o = c.createOscillator(); o.frequency.value = f * h * (1 + 0.0003 * h * h);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a * 0.5, t + 0.004);
    g.gain.setTargetAtTime(0.0001, t + 0.004, dec / (3 * (1 + 0.5 * (h - 1))));
    o.connect(g); g.connect(lp); o.start(t); o.stop(t + dec * 2.2); oscs.push(o);
  });
  return { release(r) { out.gain.setTargetAtTime(0, r, 0.09); stopAll(oscs, r + 0.7); } };
}
function vKeys(c, dest, t, m, vel) {   // electric piano (two-operator FM)
  const f = midiHz(m), out = c.createGain(); out.gain.value = 0.42 * (0.45 + 0.55 * vel); out.connect(dest);
  const car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), env = c.createGain();
  car.frequency.value = f; mod.frequency.value = f * 14; mod.type = 'sine';
  mg.gain.setValueAtTime(f * 1.6 * vel + f * 0.4, t); mg.gain.setTargetAtTime(f * 0.05, t, 0.18);
  mod.connect(mg); mg.connect(car.frequency);
  env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(1, t + 0.004); env.gain.setTargetAtTime(0.0001, t + 0.004, 0.75);
  const car2 = c.createOscillator(); car2.frequency.value = f * 2; const g2 = c.createGain(); g2.gain.value = 0.12; car2.connect(g2); g2.connect(env);
  car.connect(env); env.connect(out);
  [car, mod, car2].forEach(o => { o.start(t); o.stop(t + 5); });
  return { release(r) { out.gain.setTargetAtTime(0, r, 0.1); stopAll([car, mod, car2], r + 0.7); } };
}
function vSynth(c, dest, t, m, vel) {
  const f = midiHz(m), out = c.createGain(); out.connect(dest);
  const env = c.createGain(); env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(0.2 * vel + 0.05, t + 0.02); env.gain.setTargetAtTime(0.13 * vel + 0.03, t + 0.02, 0.3); env.connect(out);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 5;
  lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(3000, t + 0.07); lp.frequency.setTargetAtTime(1300, t + 0.07, 0.35); lp.connect(env);
  const oscs = [];
  [[-8, 'sawtooth', 1, 1], [8, 'sawtooth', 1, 1], [0, 'square', 0.5, 0.6]].forEach(([d, ty, mul, a]) => {
    const o = c.createOscillator(); o.type = ty; o.frequency.value = f * mul; o.detune.value = d;
    const g = c.createGain(); g.gain.value = a; o.connect(g); g.connect(lp); o.start(t); o.stop(t + 30); oscs.push(o);
  });
  return { release(r) { out.gain.setTargetAtTime(0, r, 0.12); stopAll(oscs, r + 1); } };
}
function vGuitar(c, dest, t, m, vel) {
  const s = c.createBufferSource(); s.buffer = ksBuf(c, m);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3500 + vel * 3000;
  const g = c.createGain(); g.gain.value = 0.5 * (0.5 + 0.5 * vel);
  s.connect(lp); lp.connect(g); g.connect(dest); s.start(t);
  return { release() {} };
}
function vBass(c, dest, t, m, vel) {
  const out = c.createGain(); out.gain.value = 0.85 * (0.55 + 0.45 * vel); out.connect(dest);
  const s = c.createBufferSource(); s.buffer = ksBuf(c, m);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700 + vel * 500;
  s.connect(lp); lp.connect(out); s.start(t);
  const o = c.createOscillator(); o.frequency.value = midiHz(m); const g = c.createGain();
  g.gain.setValueAtTime(0.3, t); g.gain.setTargetAtTime(0.0001, t, 0.35); o.connect(g); g.connect(out); o.start(t); o.stop(t + 2.5);
  return { release(r) { out.gain.setTargetAtTime(0, r, 0.1); try { s.stop(r + 0.6); o.stop(r + 0.6); } catch (e) {} } };
}
function vPad(c, dest, t, notes, vel) {   // omnichord chord
  const out = c.createGain(); out.connect(dest);
  const env = c.createGain(); env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(0.1 * vel + 0.03, t + 0.06); env.connect(out);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200; lp.connect(env);
  const oscs = [];
  notes.forEach(m => [-6, 6].forEach(d => {
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = midiHz(m); o.detune.value = d; o.connect(lp); o.start(t); o.stop(t + 60); oscs.push(o);
  }));
  return { release(r) { out.gain.setTargetAtTime(0, r, 0.14); stopAll(oscs, r + 1.2); } };
}
function vHarp(c, dest, t, m, vel) {   // omnichord strum plate
  const f = midiHz(m), out = c.createGain(); out.gain.value = 0.32 * (0.5 + 0.5 * vel); out.connect(dest);
  [[1, 1, 'sine'], [2, 0.35, 'triangle'], [3, 0.12, 'sine']].forEach(([h, a, ty]) => {
    const o = c.createOscillator(); o.type = ty; o.frequency.value = f * h; const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.003); g.gain.setTargetAtTime(0.0001, t + 0.003, 0.35 / h);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 2.2);
  });
  return { release() {} };
}
function vDrum(c, dest, t, pad, vel) {
  const out = c.createGain(); out.gain.value = 0.9 * vel; out.connect(dest);
  const env = (g, peak, dur) => { g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); };
  const noise = (at, dur, type, freq, peak, q) => {
    const s = c.createBufferSource(); s.buffer = noiseBuf(c); s.loop = true; s.start(at, Math.random() * 0.5); s.stop(at + dur + 0.02);
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; if (q) f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(peak, at); g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    s.connect(f); f.connect(g); g.connect(out);
  };
  const tone = (type, f0, f1, sweep, peak, dur) => {
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + sweep);
    const g = c.createGain(); env(g, peak, dur); o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
  };
  switch (pad) {
    case 'kick': tone('sine', 165, 42, 0.14, 1, 0.45); noise(t, 0.02, 'highpass', 2500, 0.25); break;
    case 'snare': noise(t, 0.2, 'highpass', 1400, 0.7); tone('triangle', 190, 150, 0.08, 0.55, 0.13); break;
    case 'hat': noise(t, 0.05, 'highpass', 7500, 0.45); break;
    case 'open': noise(t, 0.4, 'highpass', 7000, 0.4); break;
    case 'tom1': tone('sine', 220, 130, 0.18, 0.9, 0.38); break;
    case 'tom2': tone('sine', 140, 80, 0.2, 0.95, 0.46); break;
    case 'clap': [0, 0.011, 0.022].forEach(k => noise(t + k, 0.03, 'bandpass', 1500, 0.55, 1.2)); noise(t + 0.033, 0.2, 'bandpass', 1400, 0.45, 1); break;
    case 'crash': noise(t, 1.5, 'highpass', 5200, 0.42); noise(t, 0.8, 'bandpass', 9000, 0.25, 2); break;
  }
  return { release() {} };
}
function playVoice(c, dest, spec, when) {
  const v = spec.v == null ? 0.8 : spec.v;
  switch (spec.i) {
    case 'piano': return vPiano(c, dest, when, spec.m, v);
    case 'keys': return vKeys(c, dest, when, spec.m, v);
    case 'synth': return vSynth(c, dest, when, spec.m, v);
    case 'guitar': return vGuitar(c, dest, when, spec.m, v);
    case 'bass': return vBass(c, dest, when, spec.m, v);
    case 'drums': return vDrum(c, dest, when, spec.pad, v);
    case 'omni': return omniVoice(c, dest, spec, when);
  }
  return null;
}

// ---------------------------------------------------------------- live playing (and noting down what is played)
let _evId = 1; const heldV = new Map();
function instDown(spec, delay = 0) {
  if (S.focus == null || !ctx || !G) return 0;
  const t = ctx.currentTime + delay, id = _evId++;
  const v = playVoice(ctx, G.tracks[S.focus].input, spec, t);
  heldV.set(id, { v, spec });
  if (S.recording && R && R.ev[S.focus]) R.ev[S.focus].push({ k: 'on', id, t: position() - outLatency() - S.set.lat / 1000 + delay, spec });
  return id;
}
function instUp(id) {
  const h = heldV.get(id); if (!h) return;
  heldV.delete(id);
  if (h.v && h.v.release && !h.spec.free) h.v.release(ctx.currentTime);
  if (S.recording && R && R.ev[S.focus]) R.ev[S.focus].push({ k: 'off', id, t: position() - outLatency() - S.set.lat / 1000 });
}
function releaseAllHeld() { [...heldV.keys()].forEach(instUp); }

// ---------------------------------------------------------------- the playing surface
const OCT = { piano: 3, keys: 3, synth: 3, bass: 1 };
const KEYBOARD = ['piano', 'keys', 'synth', 'bass'];
const CHORDS = {
  Em: [40, 47, 52, 55, 59, 64], Am: [45, 52, 57, 60, 64], C: [48, 52, 55, 60, 64], D: [50, 57, 62, 66],
  G: [43, 47, 50, 55, 59, 67], E: [40, 47, 52, 56, 59, 64], F: [41, 48, 53, 57, 60, 65], Dm: [50, 57, 62, 65]
};
const STRINGS = [64, 59, 55, 50, 45, 40];   // top to bottom: e B G D A E
const DRUM_PADS = [['kick', 'KICK'], ['snare', 'SNARE'], ['hat', 'HAT'], ['open', 'OPEN'], ['tom1', 'TOM 1'], ['tom2', 'TOM 2'], ['clap', 'CLAP'], ['crash', 'CRASH']];
const OMNI_ROOTS = [['C', 0], ['D', 2], ['E', 4], ['F', 5], ['G', 7], ['A', 9], ['B', 11]];
const OMNI_TYPES = [['maj', 'MAJ', [0, 4, 7, 12]], ['min', 'MIN', [0, 3, 7, 12]], ['7', '7TH', [0, 4, 7, 10]]];
let omniChord = [0, 4, 7], omniRoot = 0;   // for the strum plate

function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
const isKeyboard = id => KEYBOARD.includes(id);

function renderPanel() {
  const p = $('#instPanel');
  const tr = S.focus != null ? S.tracks[S.focus] : null;
  const show = S.panelOpen && tr && tr.src !== 'mic';
  p.hidden = !show; $('#deck').classList.toggle('panelopen', !!show);
  if (!show) return;
  const id = tr.src, hasOct = isKeyboard(id);
  p.innerHTML = '';
  const bar = el('div', 'pbar');
  bar.innerHTML = '<span class="ptitle">TRACK ' + (S.focus + 1) + ' · ' + instName(id) + '</span><span class="grow"></span>' +
    (hasOct ? '<button class="pb" data-oct="-1" aria-label="Lower octave">OCT −</button><span class="oct">' + OCT[id] + '</span><button class="pb" data-oct="1" aria-label="Higher octave">OCT +</button>' : '') +
    '<button class="pb" id="panelHide">HIDE ▾</button>';
  p.appendChild(bar);
  const body = el('div', 'pbody ' + id);
  p.appendChild(body);
  let surf = body;
  if (hasOct) surf = buildKeyboard(body, id);
  else if (id === 'drums') surf = buildDrumsUI(body);
  else if (id === 'guitar') surf = buildGuitar(body);
  else if (id === 'omni') surf = buildOmniUI(body);
  bindSurface(surf, id);
  bar.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'panelHide') { closePanel(); return; }
    if (b.dataset.oct) { OCT[id] = clamp(OCT[id] + +b.dataset.oct, id === 'bass' ? 0 : 1, id === 'bass' ? 3 : 6); renderPanel(); }
  };
}
function buildKeyboard(body, id) {
  const nOct = window.innerWidth > 800 ? 3 : 2, base = (OCT[id] + 1) * 12, total = nOct * 12;
  const kb = el('div', 'kb'); kb.dataset.slide = '1';
  const whites = []; for (let i = 0; i <= total; i++) if ([0, 2, 4, 5, 7, 9, 11].includes(i % 12)) whites.push(i);
  const wW = 100 / whites.length;
  whites.forEach(i => {
    const k = el('div', 'key w', (i % 12 === 0) ? '<span>' + NOTE_NAMES[0] + (Math.floor((base + i) / 12) - 1) + '</span>' : '');
    k.dataset.k = 'n'; k.dataset.m = base + i; kb.appendChild(k);
  });
  for (let i = 0; i <= total; i++) {
    if (![1, 3, 6, 8, 10].includes(i % 12)) continue;
    const wi = whites.findIndex(w => w > i), k = el('div', 'key b');
    k.dataset.k = 'n'; k.dataset.m = base + i; k.style.left = (wi * wW - wW * 0.3) + '%'; k.style.width = (wW * 0.6) + '%'; kb.appendChild(k);
  }
  body.appendChild(kb); return kb;
}
function buildDrums(body) {
  const g = el('div', 'pads');
  DRUM_PADS.forEach(([k, name], i) => { const b = el('div', 'pad', name); b.dataset.k = k; b.dataset.hint = 'asdfghjk'[i]; g.appendChild(b); });
  body.appendChild(g); return g;
}
function buildGuitar(body) {
  const w = el('div', 'gtr');
  const row = el('div', 'chordrow');
  Object.keys(CHORDS).forEach((n, i) => { const b = el('div', 'pad small', n); b.dataset.k = 'chord'; b.dataset.name = n; b.dataset.hint = 'asdfghjk'[i]; row.appendChild(b); });
  w.appendChild(row);
  const neck = el('div', 'neck'); neck.dataset.slide = '1';
  STRINGS.forEach((open, s) => {
    const line = el('div', 'string');
    for (let f = 0; f <= 5; f++) { const c = el('div', 'fret' + (f === 0 ? ' open' : ''), f === 0 ? NOTE_NAMES[open % 12] : ''); c.dataset.k = 'fret'; c.dataset.m = open + f; line.appendChild(c); }
    neck.appendChild(line);
  });
  w.appendChild(neck); body.appendChild(w);
  return w;
}
function buildOmni(body) {
  const w = el('div', 'omni');
  const grid = el('div', 'ochords');
  OMNI_TYPES.forEach(([t, label, iv]) => OMNI_ROOTS.forEach(([n, pc], ci) => {
    const b = el('div', 'pad small', n + (t === 'maj' ? '' : t === 'min' ? 'm' : '7')); b.dataset.k = 'ochord'; b.dataset.pc = pc; b.dataset.type = t;
    if (t === 'maj') b.dataset.hint = 'asdfghj'[ci];
    grid.appendChild(b);
  }));
  const plate = el('div', 'plate'); plate.dataset.slide = '1';
  for (let i = 0; i < 12; i++) { const s = el('div', 'pseg'); s.dataset.k = 'plate'; s.dataset.n = i; plate.appendChild(s); }
  w.appendChild(grid); w.appendChild(plate); body.appendChild(w);
  return w;
}

// pointer handling shared by all instruments: several fingers, and sliding across keys / strings
function bindSurface(root, id) {
  const active = new Map();
  const hit = (x, y) => { const e = document.elementFromPoint(x, y); const k = e && e.closest ? e.closest('[data-k]') : null; return k && root.contains(k) ? k : null; };
  const down = (el, e) => {
    el.classList.add('hot');
    let v = 0.8;
    if (el.classList.contains('key') && e) { const r = el.getBoundingClientRect(); v = clamp(0.45 + 0.55 * ((e.clientY - r.top) / r.height), 0.3, 1); }
    return surfaceDown(id, el, v);
  };
  const up = (el, ids) => { el.classList.remove('hot'); if (el.dataset.k === 'ochord') omRelease(el); else ids.forEach(instUp); };
  const slideEl = el => !!el.closest('[data-slide]');
  root.addEventListener('pointerdown', e => {
    const t = hit(e.clientX, e.clientY); if (!t) return;
    e.preventDefault(); ensureAudio();
    try { root.setPointerCapture(e.pointerId); } catch (x) {}
    active.set(e.pointerId, { el: t, ids: down(t, e) });
  });
  root.addEventListener('pointermove', e => {
    const a = active.get(e.pointerId); if (!a) return;
    const t = hit(e.clientX, e.clientY);
    if (t && t !== a.el && slideEl(a.el)) { up(a.el, a.ids); a.el = t; a.ids = down(t, e); }
  });
  const end = e => { const a = active.get(e.pointerId); if (!a) return; active.delete(e.pointerId); up(a.el, a.ids); };
  root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
  root._down = el => ({ el, ids: down(el) }); root._up = up;
}
function surfaceDown(id, el, v) {
  const d = el.dataset;
  if (isKeyboard(id)) return [instDown({ i: id, m: +d.m, v })];
  if (id === 'drums') return [instDown({ i: 'drums', pad: d.k, free: true, v: 0.9 })];
  if (id === 'guitar') {
    if (d.k === 'chord') return CHORDS[d.name].map((m, k) => instDown({ i: 'guitar', m, v: 0.55 + Math.random() * 0.25, free: true }, k * 0.016));
    return [instDown({ i: 'guitar', m: +d.m, v: 0.8, free: true })];
  }
  if (id === 'omni') return omniSurfaceDown(el);
  return [];
}

// computer keyboard (desktop): A W S E D F T G Y H U J K ... like a piano; drums/chords on A S D F G H J K
const KBMAP = 'awsedftgyhujkolp;';
const kbHeld = {};
function panelKey(e, isDown) {
  if (!S.panelOpen || S.focus == null) return false;
  const tr = S.tracks[S.focus]; if (!tr || tr.src === 'mic') return false;
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const k = e.key.toLowerCase(), root = $('#instPanel .pbody > *'); if (!root) return false;
  const id = tr.src; let target = null;
  if (isKeyboard(id)) { const i = KBMAP.indexOf(k); if (i >= 0) target = $$('.key', root).find(x => +x.dataset.m === (OCT[id] + 1) * 12 + i); }
  else { const i = 'asdfghjk'.indexOf(k); if (i >= 0) target = $$('[data-hint]', root).find(x => x.dataset.hint === k); }
  if (!target) return false;
  e.preventDefault();
  if (isDown) { if (e.repeat || kbHeld[k]) return true; kbHeld[k] = root._down(target); }
  else if (kbHeld[k]) { root._up(kbHeld[k].el, kbHeld[k].ids); delete kbHeld[k]; }
  return true;
}

function openPanel(i) { S.focus = i; S.panelOpen = true; renderPanel(); ensureAudio(); }
function closePanel() { releaseAllHeld(); omReset(); beatReset(); S.panelOpen = false; renderPanel(); }
