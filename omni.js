'use strict';
/* 4 Track — the omnichord (chord buttons laid out like the real one, strum plate, controls)
   and the drum machine's preset beats with tempos. */

// ================================================================ omnichord
// Chord buttons: 12 columns in circle-of-fifths order, three rows (major, minor, 7th) like the real instrument.
const OM_COLS = [['Ab', 8], ['Eb', 3], ['Bb', 10], ['F', 5], ['C', 0], ['G', 7], ['D', 2], ['A', 9], ['E', 4], ['B', 11], ['F#', 6], ['Db', 1]];
const OM_ROWS = [['maj', 'MAJ'], ['min', 'MIN'], ['7', '7TH']];
// Extension buttons change what a chord button plays. Like the real thing, MAJ + 7TH held together = major 7th,
// MIN + 7TH = minor 7th, MAJ + MIN = diminished. Each entry: [intervals in semitones, name suffix] for a major / minor / dominant button.
const OM_EXT = {
  '7': { maj: [[0, 4, 7, 11], 'maj7'], min: [[0, 3, 7, 10], 'm7'], dom: [[0, 4, 7, 10], '7'] },
  '9': { maj: [[0, 4, 7, 11, 14], 'maj9'], min: [[0, 3, 7, 10, 14], 'm9'], dom: [[0, 4, 7, 10, 14], '9'] },
  '6': { maj: [[0, 4, 7, 9], '6'], min: [[0, 3, 7, 9], 'm6'], dom: [[0, 4, 7, 9, 10], '13'] },
  'sus4': { maj: [[0, 5, 7], 'sus4'], min: [[0, 5, 7], 'sus4'], dom: [[0, 5, 7, 10], '7sus4'] },
  'sus2': { maj: [[0, 2, 7], 'sus2'], min: [[0, 2, 7], 'sus2'], dom: [[0, 2, 7, 10], '7sus2'] },
  'dim': { maj: [[0, 3, 6], 'dim'], min: [[0, 3, 6], 'dim'], dom: [[0, 3, 6, 9], 'dim7'] },
  'hdim': { all: [[0, 3, 6, 10], 'm7♭5'] },
  'aug': { maj: [[0, 4, 8], 'aug'], min: [[0, 4, 8], 'aug'], dom: [[0, 4, 8, 10], 'aug7'] },
  'add9': { maj: [[0, 4, 7, 14], 'add9'], min: [[0, 3, 7, 14], 'm(add9)'], dom: [[0, 4, 7, 10, 14], '9'] }
};
const OM_EXT_LIST = [['7', '+7'], ['9', '9'], ['6', '6'], ['sus4', 'sus4'], ['sus2', 'sus2'], ['dim', 'dim'], ['hdim', 'm7♭5'], ['aug', 'aug'], ['add9', 'add9']];
const OM_VOICES = ['harp', 'bells', 'organ'];

// the chord for a set of held rows in one column ('maj', 'min', '7') and an optional extension
function omChordSpec(rows, ext) {
  const has = r => rows.includes(r);
  const prim = has('min') ? 'min' : has('maj') ? 'maj' : 'dom';
  if (ext && OM_EXT[ext]) { const e = OM_EXT[ext]; const [iv, suf] = e.all || e[prim]; return { iv, suf }; }
  if (has('maj') && has('min')) return has('7') ? { iv: [0, 3, 6, 10], suf: 'm7♭5' } : { iv: [0, 3, 6], suf: 'dim' };
  if (has('maj') && has('7')) return { iv: [0, 4, 7, 11], suf: 'maj7' };
  if (has('min') && has('7')) return { iv: [0, 3, 7, 10], suf: 'm7' };
  if (has('min')) return { iv: [0, 3, 7], suf: 'm' };
  if (has('7')) return { iv: [0, 4, 7, 10], suf: '7' };
  return { iv: [0, 4, 7], suf: '' };
}
const OM = { strum: 0.8, chord: 0.65, bass: 0.6, sus: 0.5, vib: 0.25, auto: true, hold: false, voice: 'harp', ext: null,
  down: new Set(), col: 4, id: 0, sig: '', root: 0, iv: [0, 4, 7], name: 'C' };

// ---------------------------------------------------------------- omnichord sounds
function omniVoice(c, dest, spec, when) {
  const v = spec.v == null ? 0.8 : spec.v;
  if (spec.bass) return vOmBass(c, dest, when, spec.m, v);
  if (spec.chord) return vOmPad(c, dest, when, spec.chord, v, spec.voice || 'harp');
  return vOmStrum(c, dest, when, spec.m, v, spec);
}
// chord sound: warm, slightly wobbly electronic organ / strings
function vOmPad(c, dest, t, notes, vel, voice) {
  const out = c.createGain(); out.connect(dest);
  const lvl = 0.075 * vel * Math.min(1.2, 3 / Math.sqrt(notes.length));
  const env = c.createGain(); env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(lvl, t + 0.025); env.gain.setTargetAtTime(lvl * 0.78, t + 0.025, 1.6); env.connect(out);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.2; lp.frequency.value = voice === 'organ' ? 2400 : voice === 'bells' ? 3000 : 1700; lp.connect(env);
  const lfo = c.createOscillator(); lfo.frequency.value = 5.2; const lg = c.createGain(); lg.gain.value = 5; lfo.connect(lg); lfo.start(t);
  const oscs = [lfo], type = voice === 'organ' ? 'square' : voice === 'bells' ? 'triangle' : 'sawtooth';
  notes.forEach(m => [-7, 7].forEach(d => {
    const o = c.createOscillator(); o.type = type; o.frequency.value = midiHz(m); o.detune.value = d; lg.connect(o.detune); o.connect(lp); o.start(t); o.stop(t + 90); oscs.push(o);
  }));
  return { release(r) { out.gain.setTargetAtTime(0, r, 0.09); stopAll(oscs, r + 0.9); } };
}
// strum plate: bright, plucky "sonic string" with a touch of vibrato
function vOmStrum(c, dest, t, m, vel, s) {
  const f = midiHz(m), voice = s.voice || 'harp', sus = s.sus == null ? 0.5 : s.sus, vib = s.vib == null ? 0.25 : s.vib;
  const out = c.createGain(); out.gain.value = 0.42 * vel; out.connect(dest);
  const tau = (voice === 'organ' ? 0.1 : 0.12) + sus * (voice === 'organ' ? 0.7 : 1.0), life = Math.min(9, tau * 9 + 0.3);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.5;
  lp.frequency.setValueAtTime(voice === 'bells' ? 6000 : 4800, t); lp.frequency.setTargetAtTime(voice === 'organ' ? 2200 : 1100, t, tau * 0.5); lp.connect(out);
  const env = c.createGain(); env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(1, t + 0.003); env.gain.setTargetAtTime(0.0001, t + 0.003, tau); env.connect(lp);
  const lfo = c.createOscillator(); lfo.frequency.value = 5.6; const lg = c.createGain(); lg.gain.value = vib * 22; lfo.connect(lg); lfo.start(t); lfo.stop(t + life);
  const parts = voice === 'bells' ? [['sine', 1, 1, 0], ['sine', 2.76, 0.4, 0], ['sine', 5.4, 0.18, 0]]
    : voice === 'organ' ? [['square', 1, 0.45, 0], ['sine', 2, 0.4, 0], ['sine', 3, 0.25, 0]]
    : [['sawtooth', 1, 0.5, -6], ['sawtooth', 1, 0.5, 6], ['sine', 2, 0.28, 0]];
  parts.forEach(([ty, mul, a, d]) => {
    const o = c.createOscillator(); o.type = ty; o.frequency.value = f * mul; o.detune.value = d; lg.connect(o.detune);
    const g = c.createGain(); g.gain.value = a; o.connect(g); g.connect(env); o.start(t); o.stop(t + life);
  });
  return { release() {} };
}
function vOmBass(c, dest, t, m, vel) {
  const f = midiHz(m), out = c.createGain(); out.gain.value = 0.75 * vel; out.connect(dest);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.connect(out);
  const env = c.createGain(); env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(1, t + 0.008); env.gain.setTargetAtTime(0.0001, t + 0.008, 0.38); env.connect(lp);
  [['sine', 1, 1], ['triangle', 1, 0.45]].forEach(([ty, mul, a]) => {
    const o = c.createOscillator(); o.type = ty; o.frequency.value = f * mul; const g = c.createGain(); g.gain.value = a; o.connect(g); g.connect(env); o.start(t); o.stop(t + 3);
  });
  return { release() {} };
}

// ---------------------------------------------------------------- omnichord playing
function omSeq() {   // the notes of the strum plate: the current chord's tones, going up
  const pcs = [...new Set(OM.iv.map(x => x % 12))].sort((a, b) => a - b), base = 48 + OM.root, seq = [];
  for (let o = 0; seq.length < 12; o++) pcs.forEach(p => seq.push(base + p + 12 * o));
  return seq;
}
function omChordNow() {
  const rows = [...OM.down].filter(k => k.split('|')[0] === String(OM.col)).map(k => k.split('|')[1]);
  return omChordSpec(rows, OM.ext);
}
function omShow() { const n = $('#omName'); if (n) n.textContent = OM.name; }
function omStopVoice() { if (OM.id) { instUp(OM.id); OM.id = 0; } }
function omReset() { omStopVoice(); OM.sig = ''; OM.down.clear(); }
function omApply(press) {
  const root = OM_COLS[+OM.col][1], sp = omChordNow(), sig = root + ':' + sp.iv.join() + ':' + OM.voice;
  if (sig === OM.sig && OM.id) return;
  omStopVoice();
  OM.sig = sig; OM.root = root; OM.iv = sp.iv; OM.name = OM_COLS[+OM.col][0] + sp.suf;
  const base = (root >= 6 ? 36 : 48) + root;
  if (OM.chord > 0) OM.id = instDown({ i: 'omni', chord: sp.iv.map(x => base + x), v: OM.chord, voice: OM.voice });
  if (OM.auto && OM.bass > 0 && press) instDown({ i: 'omni', bass: true, m: 36 + root, v: OM.bass, free: true });
  omShow();
}
function omniSurfaceDown(el) {
  const d = el.dataset;
  if (d.k === 'ochord') { OM.down.add(d.col + '|' + d.row); OM.col = +d.col; omApply(true); return []; }
  const seq = omSeq();
  return [instDown({ i: 'omni', m: seq[Math.min(+d.n, seq.length - 1)], v: OM.strum, free: true, strum: true, voice: OM.voice, sus: OM.sus, vib: OM.vib })];
}
function omRelease(el) {
  OM.down.delete(el.dataset.col + '|' + el.dataset.row);
  if (OM.down.size === 0) { if (!OM.hold) { omStopVoice(); OM.sig = ''; } }
  else { OM.col = +[...OM.down].pop().split('|')[0]; omApply(false); }
}
function buildOmniUI(body) {
  const w = el('div', 'omni');
  const ctl = el('div', 'omctl');
  [['strum', 'STRUM'], ['chord', 'CHORD'], ['bass', 'BASS'], ['sus', 'SUSTAIN'], ['vib', 'VIBRATO']].forEach(([k, l]) => {
    const lab = el('label', 'omsl', '<span>' + l + '</span><input type="range" min="0" max="1" step="0.01" aria-label="' + l + '">');
    const inp = $('input', lab); inp.value = OM[k]; inp.oninput = () => { OM[k] = +inp.value; };
    ctl.appendChild(lab);
  });
  w.appendChild(ctl);
  const row = el('div', 'omrow');
  const tgl = (label, on, fn) => { const b = el('button', 'tgl' + (on() ? ' on' : ''), label()); b.onclick = () => { fn(); b.className = 'tgl' + (on() ? ' on' : ''); b.textContent = label(); }; row.appendChild(b); return b; };
  tgl(() => 'AUTO BASS', () => OM.auto, () => { OM.auto = !OM.auto; });
  tgl(() => 'HOLD', () => OM.hold, () => { OM.hold = !OM.hold; if (!OM.hold && OM.down.size === 0) { omStopVoice(); OM.sig = ''; } });
  const vb = tgl(() => 'VOICE: ' + OM.voice.toUpperCase(), () => false, () => { OM.voice = OM_VOICES[(OM_VOICES.indexOf(OM.voice) + 1) % OM_VOICES.length]; if (OM.down.size) omApply(false); });
  vb.className = 'tgl';
  row.appendChild(el('span', 'grow'));
  row.appendChild(el('span', 'omname', OM.name)).id = 'omName';
  w.appendChild(row);
  const ext = el('div', 'omext', '<span class="lbl">ADD</span>');
  OM_EXT_LIST.forEach(([k, label]) => {
    const b = el('button', 'tgl' + (OM.ext === k ? ' on' : ''), label); b.title = 'Add ' + label + ' to the chord you play';
    b.onclick = () => { OM.ext = OM.ext === k ? null : k; $$('.omext .tgl', w).forEach(x => x.classList.toggle('on', x === b && OM.ext === k)); if (OM.down.size) omApply(false); };
    ext.appendChild(b);
  });
  w.appendChild(ext);
  const grid = el('div', 'ogrid');
  OM_ROWS.forEach(([r, label]) => {
    grid.appendChild(el('div', 'olab', label));
    OM_COLS.forEach(([name], ci) => { const b = el('div', 'pad small', name); b.dataset.k = 'ochord'; b.dataset.col = ci; b.dataset.row = r; grid.appendChild(b); });
  });
  w.appendChild(grid);
  const plate = el('div', 'plate'); plate.dataset.slide = '1';
  for (let i = 0; i < 12; i++) { const s = el('div', 'pseg'); s.dataset.k = 'plate'; s.dataset.n = i; plate.appendChild(s); }
  w.appendChild(plate); body.appendChild(w);
  return w;
}

// ================================================================ drum machine: preset beats with tempos
// One bar of sixteenth notes per lane. X = hard hit, x = normal, g = ghost note, . = rest.
const BEAT_PRESETS = [
  { name: 'ROCK', bpm: 120, swing: 0, lanes: { kick: 'X.......X.x.....', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.' } },
  { name: 'DISCO', bpm: 124, swing: 0, lanes: { kick: 'X...X...X...X...', snare: '....x.......x...', clap: '....X.......X...', open: '..x...x...x...x.', hat: 'x.x.x.x.x.x.x.x.' } },
  { name: 'FUNK', bpm: 100, swing: 0, lanes: { kick: 'X..x..x...X..x..', snare: '....X..g.g..X..g', hat: 'XxxxXxxxXxxxXxxx' } },
  { name: 'HIP HOP', bpm: 90, swing: 0, lanes: { kick: 'X.....x...x.....', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.xx' } },
  { name: 'HOUSE', bpm: 126, swing: 0, lanes: { kick: 'X...X...X...X...', clap: '....X.......X...', open: '..x...x...x...x.', hat: 'x.x.x.x.x.x.x.x.' } },
  { name: 'TRAP', bpm: 140, swing: 0, lanes: { kick: 'X.....x.......x.', snare: '........X.......', hat: 'xxxxxxxxxxxxxxxx' } },
  { name: 'REGGAE', bpm: 80, swing: 0, lanes: { kick: '........X.......', snare: '........X.......', hat: 'x.x.x.x.x.x.x.x.' } },
  { name: 'BOSSA', bpm: 130, swing: 0, lanes: { kick: 'X..x..X.X..x..X.', snare: '..g..g...g..g...', hat: 'x.x.x.x.x.x.x.x.' } },
  { name: 'SWING', bpm: 140, swing: 0.33, lanes: { kick: 'g.......g.......', snare: '......g.......g.', hat: 'x...x.x.x...x.x.' } },
  { name: 'SHUFFLE', bpm: 100, swing: 0.33, lanes: { kick: 'X.......X.......', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.' } },
  { name: 'PUNK', bpm: 170, swing: 0, lanes: { kick: 'X.x.X.x.X.x.X.x.', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.' } },
  { name: 'WALTZ', bpm: 96, swing: 0, len: 12, lanes: { kick: 'X...........', snare: '....x...x...', hat: 'x.x.x.x.x.x.' } }
];
const BEAT = { on: false, preset: 0, bpm: 120, preview: false, pv: null, tref: null, idx: null, sd: 0, fillBar: -1, wasPlaying: false };
const VEL = { X: 1, x: 0.7, g: 0.38 };
const FILL = [[12, 'snare', 0.8], [13, 'snare', 0.6], [14, 'tom1', 0.85], [15, 'tom2', 0.9]];
const beatLen = p => p.len || 16;
// the hits of one step of a beat: [[pad, velocity], ...]
function beatHits(p, step) {
  const out = [];
  for (const pad in p.lanes) { const ch = p.lanes[pad][step % beatLen(p)]; if (VEL[ch]) out.push([pad, VEL[ch]]); }
  return out;
}
function instAt(spec, ct, x) {   // a note the machine plays itself (exact timeline time, nothing to correct)
  if (S.focus == null || !ctx || !G) return;
  playVoice(ctx, G.tracks[S.focus].input, spec, Math.max(ct, ctx.currentTime));
  if (S.recording && R && S.playing && R.ev[S.focus]) R.ev[S.focus].push({ k: 'on', id: _evId++, t: x, spec });
}
function beatFire(p, step, bar, ct, x) {
  const hit = (pad, v) => instAt({ i: 'drums', pad, free: true, v: Math.min(1, v) }, ct, x);
  if (bar === BEAT.fillBar && beatLen(p) === 16 && step >= 12) { FILL.filter(f => f[0] === step).forEach(f => hit(f[1], f[2])); return; }
  if (BEAT.fillBar >= 0 && bar === BEAT.fillBar + 1 && step === 0) { hit('crash', 0.9); BEAT.fillBar = -1; }
  beatHits(p, step).forEach(([pad, v]) => hit(pad, v * 0.9));
}
function beatTick() {
  if (!BEAT.on || !ctx || !G || !S.panelOpen || S.focus == null || S.tracks[S.focus].src !== 'drums') return;
  if (BEAT.wasPlaying && !S.playing) { BEAT.preview = false; BEAT.pv = null; }
  BEAT.wasPlaying = S.playing;
  let clock;
  if (S.playing) clock = T;
  else if (BEAT.preview) { if (!BEAT.pv) BEAT.pv = { t0: ctx.currentTime + 0.06, startPos: 0 }; clock = BEAT.pv; }
  else return;
  const nowX = S.playing ? position() : ctx.currentTime - clock.t0;
  const p = BEAT_PRESETS[BEAT.preset], sd = 60 / BEAT.bpm / 4, len = beatLen(p);
  if (BEAT.tref !== clock || BEAT.sd !== sd) { BEAT.tref = clock; BEAT.sd = sd; BEAT.idx = Math.ceil(Math.max(0, nowX) / sd - 1e-6); }
  for (let guard = 0; guard < 64; guard++) {
    const step = BEAT.idx % len;
    let x = BEAT.idx * sd; if (p.swing && step % 4 === 2) x += p.swing * 2 * sd;
    if (x > nowX + 0.15) break;
    if (x >= nowX - 0.01) beatFire(p, step, Math.floor(BEAT.idx / len), clock.t0 + (x - clock.startPos), x);
    BEAT.idx++;
  }
}
setInterval(beatTick, 25);
function beatReset() { BEAT.on = false; BEAT.preview = false; BEAT.pv = null; BEAT.tref = null; BEAT.fillBar = -1; }

function buildDrumsUI(body) {
  const w = el('div', 'drumwrap');
  const ctl = el('div', 'drumctl');
  const beatBtn = el('button', 'tgl big' + (BEAT.on ? ' on' : ''), BEAT.on ? 'BEAT: ON' : 'BEAT: OFF');
  beatBtn.title = 'Plays the beat now, and along with PLAY and REC';
  beatBtn.onclick = () => {
    BEAT.on = !BEAT.on; BEAT.preview = BEAT.on && !S.playing; BEAT.pv = null; BEAT.tref = null;
    beatBtn.classList.toggle('on', BEAT.on); beatBtn.textContent = BEAT.on ? 'BEAT: ON' : 'BEAT: OFF'; ensureAudio();
  };
  const fillBtn = el('button', 'tgl', 'FILL'); fillBtn.title = 'Drum fill at the end of this bar';
  fillBtn.onclick = () => { if (BEAT.on && BEAT.idx != null) { const len = beatLen(BEAT_PRESETS[BEAT.preset]); BEAT.fillBar = Math.floor(BEAT.idx / len) + (BEAT.idx % len > 12 ? 1 : 0); } };
  const minus = el('button', 'tgl', '−'), plus = el('button', 'tgl', '+'), val = el('span', 'bpmval', BEAT.bpm + ' BPM');
  const slider = el('input'); slider.type = 'range'; slider.min = 50; slider.max = 200; slider.step = 1; slider.value = BEAT.bpm; slider.setAttribute('aria-label', 'Tempo');
  const setBpm = v => { BEAT.bpm = clamp(Math.round(v), 50, 200); val.textContent = BEAT.bpm + ' BPM'; slider.value = BEAT.bpm; };
  slider.oninput = () => setBpm(+slider.value); minus.onclick = () => setBpm(BEAT.bpm - 1); plus.onclick = () => setBpm(BEAT.bpm + 1);
  [beatBtn, fillBtn, minus, val, plus, slider].forEach(x => ctl.appendChild(x));
  w.appendChild(ctl);
  const pre = el('div', 'presets');
  BEAT_PRESETS.forEach((p, i) => {
    const b = el('button', 'pre' + (BEAT.preset === i ? ' on' : ''), p.name + '<small>' + p.bpm + '</small>');
    b.onclick = () => { BEAT.preset = i; setBpm(p.bpm); BEAT.sd = 0; $$('.pre', pre).forEach(x => x.classList.toggle('on', x === b)); };
    pre.appendChild(b);
  });
  w.appendChild(pre);
  const g = el('div', 'pads');
  DRUM_PADS.forEach(([k, name], i) => { const b = el('div', 'pad', name); b.dataset.k = k; b.dataset.hint = 'asdfghjk'[i]; g.appendChild(b); });
  w.appendChild(g); body.appendChild(w);
  return w;
}
