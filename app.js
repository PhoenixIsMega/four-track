'use strict';
/* 4 Track — screens: tape shelf (home), the recorder with its mixer strips, sheets, saving, self test. */

let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400); }

// ---------------------------------------------------------------- knob + fader
function makeKnob(host, o) {
  const ind = document.createElement('i'); host.appendChild(ind);
  host.tabIndex = 0; host.setAttribute('role', 'slider'); host.setAttribute('aria-label', o.label || 'knob');
  let v = o.value, sy = 0, sx = 0, sv = 0, drag = false;
  const set = (nv, fire) => { v = clamp(nv, o.min, o.max); ind.style.transform = 'rotate(' + ((v - o.min) / (o.max - o.min) * 270 - 135) + 'deg)'; if (fire) o.onInput(v); };
  host.addEventListener('pointerdown', e => { drag = true; sy = e.clientY; sx = e.clientX; sv = v; host.setPointerCapture(e.pointerId); e.preventDefault(); });
  host.addEventListener('pointermove', e => { if (drag) set(sv + ((sy - e.clientY) + (e.clientX - sx)) * (o.max - o.min) / 140, true); });
  const end = () => { drag = false; };
  host.addEventListener('pointerup', end); host.addEventListener('pointercancel', end);
  host.addEventListener('dblclick', () => set(o.reset, true));
  host.addEventListener('keydown', e => { const st = (o.max - o.min) / 50; if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { set(v + st, true); e.preventDefault(); } if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { set(v - st, true); e.preventDefault(); } });
  set(v, false);
  return { set: nv => set(nv, false) };
}
function makeFader(host, o) {
  host.innerHTML = '<div class="rail"></div><div class="unity"></div><div class="cap"></div>';
  host.tabIndex = 0; host.setAttribute('role', 'slider'); host.setAttribute('aria-label', o.label || 'fader');
  const cap = $('.cap', host), un = $('.unity', host);
  let v = o.value, drag = false;
  const frac = x => (x - o.min) / (o.max - o.min);
  const set = (nv, fire) => { v = clamp(nv, o.min, o.max); host.style.setProperty('--f', frac(v)); if (fire) o.onInput(v); };
  un.style.top = 'calc(' + (1 - frac(o.unity)) + ' * (100% - 24px) + 12px)';
  const fromY = y => { const r = host.getBoundingClientRect(); return o.min + (1 - clamp((y - r.top - 12) / (r.height - 24), 0, 1)) * (o.max - o.min); };
  host.addEventListener('pointerdown', e => { drag = true; host.setPointerCapture(e.pointerId); set(fromY(e.clientY), true); e.preventDefault(); });
  host.addEventListener('pointermove', e => { if (drag) set(fromY(e.clientY), true); });
  const end = () => { drag = false; };
  host.addEventListener('pointerup', end); host.addEventListener('pointercancel', end);
  host.addEventListener('dblclick', () => set(o.unity, true));
  host.addEventListener('keydown', e => { const st = (o.max - o.min) / 50; if (e.key === 'ArrowUp') { set(v + st, true); e.preventDefault(); } if (e.key === 'ArrowDown') { set(v - st, true); e.preventDefault(); } });
  set(v, false);
  return { set: nv => set(nv, false) };
}

// ---------------------------------------------------------------- cassette art (random, but the same every time for a song)
const PALETTES = [
  ['#f4b942', '#e4572e', '#29335c', '#f3e9d2', '#48a9a6'], ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#2b2d42'],
  ['#e07a5f', '#3d405b', '#81b29a', '#f2cc8f', '#f4f1de'], ['#ef476f', '#ffd166', '#06d6a0', '#118ab2', '#073b4c'],
  ['#d62828', '#f77f00', '#fcbf49', '#eae2b7', '#003049'], ['#8338ec', '#ff006e', '#fb5607', '#ffbe0b', '#3a86ff'],
  ['#ff9f1c', '#2ec4b6', '#e71d36', '#fdfffc', '#011627'], ['#bc4749', '#f2e8cf', '#a7c957', '#6a994e', '#386641']
];
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function paintCassette(g, W, H, song, blank) {
  const rnd = mulberry(song.seed || 1);
  rr(g, 0, 0, W, H, W * 0.04);
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#3d362f'); bg.addColorStop(1, '#1f1b17');
  g.fillStyle = bg; g.fill(); g.lineWidth = 2; g.strokeStyle = '#080605'; g.stroke();
  const lx = 0.07 * W, ly = 0.07 * H, lw = 0.86 * W, lh = 0.58 * H;
  g.save(); rr(g, lx, ly, lw, lh, 5); g.clip();
  if (blank) { g.fillStyle = '#e6dabd'; g.fillRect(lx, ly, lw, lh); }
  else {
    const pal = PALETTES[Math.floor(rnd() * PALETTES.length)], pick = () => pal[Math.floor(rnd() * pal.length)];
    const gr = g.createLinearGradient(lx, ly, lx + lw, ly + lh); gr.addColorStop(0, pick()); gr.addColorStop(1, pick());
    g.fillStyle = gr; g.fillRect(lx, ly, lw, lh);
    const n = 7 + Math.floor(rnd() * 5);
    for (let k = 0; k < n; k++) {
      const type = Math.floor(rnd() * 7), cx = lx + rnd() * lw, cy = ly + rnd() * lh, r = (0.1 + rnd() * 0.3) * lh;
      g.globalAlpha = 0.78 + rnd() * 0.22; g.fillStyle = pick(); g.strokeStyle = g.fillStyle;
      if (type === 0) { g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); }
      else if (type === 1) { for (let j = 0; j < 4; j++) { g.lineWidth = r * 0.09; g.strokeStyle = pick(); g.beginPath(); g.arc(cx, cy, r * (1 - j * 0.22), 0, 7); g.stroke(); } }
      else if (type === 2) { g.save(); g.translate(cx, cy); g.rotate(rnd() * Math.PI); const w = lh * (0.03 + rnd() * 0.04); for (let j = -4; j <= 4; j++) { g.fillStyle = pick(); g.fillRect(-lw, j * w * 2, lw * 2, w); } g.restore(); }
      else if (type === 3) { for (let j = 0; j < 4; j++) { g.fillStyle = pick(); g.beginPath(); g.arc(cx, cy, r * (1 - j * 0.22), Math.PI, 0); g.fill(); } }
      else if (type === 4) { const a = rnd() * 6; g.beginPath(); for (let j = 0; j < 3; j++) { const an = a + j * 2.094; g.lineTo(cx + Math.cos(an) * r, cy + Math.sin(an) * r); } g.closePath(); g.fill(); }
      else if (type === 5) { const d = r * 0.28; for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) { g.beginPath(); g.arc(cx + a * d, cy + b * d, d * 0.3, 0, 7); g.fill(); } }
      else { g.lineWidth = r * 0.12; g.beginPath(); const amp = r * 0.4, ph = rnd() * 6; for (let x = -r; x <= r; x += 4) { const y = Math.sin(x / r * 5 + ph) * amp; x === -r ? g.moveTo(cx + x, cy + y) : g.lineTo(cx + x, cy + y); } g.stroke(); }
    }
    g.globalAlpha = 1;
  }
  g.restore();
  // title strip on the label
  const bh = 0.17 * H;
  g.fillStyle = '#efe5cb'; g.fillRect(lx, ly, lw, bh); g.fillStyle = '#c4452c'; g.fillRect(lx, ly + bh, lw, Math.max(2, H * 0.008));
  const title = blank ? 'NEW TAPE' : (song.name || 'Untitled');
  let fs = 0.092 * H; g.font = '700 ' + fs + 'px "Courier New",monospace';
  while (g.measureText(title).width > lw * 0.8 && fs > 8) { fs -= 1; g.font = '700 ' + fs + 'px "Courier New",monospace'; }
  g.fillStyle = '#2a2118'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(title, lx + 0.035 * W, ly + bh / 2 + 1);
  g.font = '700 ' + (0.06 * H) + 'px "Courier New",monospace'; g.textAlign = 'right'; g.fillStyle = '#c4452c'; g.fillText('A', lx + lw - 0.03 * W, ly + bh / 2 + 1);
  if (blank) { g.fillStyle = '#2a2118'; g.font = '700 ' + (0.3 * H) + 'px "Courier New",monospace'; g.textAlign = 'center'; g.fillText('+', W / 2, ly + bh + (lh - bh) / 2 + 2); }
  // reel window
  if (!blank) { g.fillStyle = '#110d09'; rr(g, 0.28 * W, 0.31 * H, 0.44 * W, 0.26 * H, 6); g.fill(); g.strokeStyle = '#000'; g.lineWidth = 2; g.stroke(); }
  // bottom
  g.fillStyle = '#12100d'; g.beginPath(); g.moveTo(0.16 * W, 0.7 * H); g.lineTo(0.84 * W, 0.7 * H); g.lineTo(0.9 * W, 0.97 * H); g.lineTo(0.1 * W, 0.97 * H); g.closePath(); g.fill();
  g.strokeStyle = '#3a342d'; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = '#3a342d';
  [0.3, 0.7].forEach(x => { g.beginPath(); g.arc(x * W, 0.84 * H, 0.03 * H, 0, 7); g.fill(); });
  g.fillRect(0.44 * W, 0.82 * H, 0.12 * W, 0.05 * H);
  [[0.035, 0.07], [0.965, 0.07], [0.035, 0.93], [0.965, 0.93]].forEach(([x, y]) => {
    g.fillStyle = '#6b6258'; g.beginPath(); g.arc(x * W, y * H, 0.022 * H, 0, 7); g.fill();
    g.strokeStyle = '#1b1713'; g.lineWidth = 1; g.beginPath(); g.moveTo(x * W - 3, y * H - 3); g.lineTo(x * W + 3, y * H + 3); g.stroke();
  });
}
function paintReels(g, W, H, angle, frac) {
  g.save(); rr(g, 0.28 * W, 0.31 * H, 0.44 * W, 0.26 * H, 6); g.clip();
  const cy = 0.44 * H, hubs = [[0.39 * W, (0.075 + 0.07 * (1 - frac)) * H], [0.61 * W, (0.075 + 0.07 * frac) * H]];
  hubs.forEach(([cx, pack], k) => {
    g.fillStyle = '#4a3626'; g.beginPath(); g.arc(cx, cy, pack, 0, 7); g.fill();
    g.fillStyle = '#e6dcc2'; g.beginPath(); g.arc(cx, cy, 0.056 * H, 0, 7); g.fill();
    g.strokeStyle = '#2a2118'; g.lineWidth = Math.max(1.5, H * 0.012);
    for (let j = 0; j < 6; j++) { const a = angle * (k ? 1 : 1.12) + j * Math.PI / 3; g.beginPath(); g.moveTo(cx + Math.cos(a) * 0.026 * H, cy + Math.sin(a) * 0.026 * H); g.lineTo(cx + Math.cos(a) * 0.052 * H, cy + Math.sin(a) * 0.052 * H); g.stroke(); }
    g.fillStyle = '#110d09'; g.beginPath(); g.arc(cx, cy, 0.022 * H, 0, 7); g.fill();
  });
  g.restore();
}
function cassetteStatic(song, W, H, blank) {
  const key = [song.id, song.name, song.seed, W, H, blank].join('|');
  if (!song._st || song._st.key !== key) { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; paintCassette(cv.getContext('2d'), W, H, song, blank); song._st = { key, cv }; }
  return song._st.cv;
}
function drawCassette(canvas, song, angle, frac, blank) {
  const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
  g.clearRect(0, 0, W, H); g.drawImage(cassetteStatic(song, W, H, blank), 0, 0);
  if (!blank) paintReels(g, W, H, angle, frac);
}

// ---------------------------------------------------------------- songs (saved in the browser)
let songs = [];
const mem = PARAM.has('selftest') || PARAM.has('demo');
function loadSongs() { try { songs = JSON.parse(localStorage.getItem('fourtrack.songs') || '[]'); } catch (e) { songs = []; } }
function saveSongs() { if (mem) return; try { localStorage.setItem('fourtrack.songs', JSON.stringify(songs.map(s => ({ id: s.id, name: s.name, seed: s.seed, updated: s.updated, dur: s.dur })))); } catch (e) {} }
function makeSong(name) { return { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name || 'Tape ' + (songs.length + 1), seed: (Math.random() * 2147483647) | 0, updated: Date.now(), dur: 0 }; }
const curSong = () => songs.find(s => s.id === S.songId) || { id: 'x', name: S.name || 'Untitled', seed: 1 };
function idb() { return new Promise((res, rej) => { const r = indexedDB.open('fourtrack', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function kvSet(k, v) { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
async function kvGet(k) { const d = await idb(); return new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
async function kvDel(k) { const d = await idb(); return new Promise(res => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = res; t.onerror = res; }); }
let saveTimer = 0;
function saveMeta() {
  if (mem || !S.songId) return;
  try { localStorage.setItem('fourtrack.meta.' + S.songId, JSON.stringify(S.tracks.map(t => ({ p: t.p, armed: t.armed, src: t.src })))); } catch (e) {}
}
function saveAudio() {
  if (mem || !S.songId) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 600);
  saveMeta();
  const s = songs.find(x => x.id === S.songId); if (s) { s.dur = contentLen(); s.updated = Date.now(); saveSongs(); }
}
async function flushSave() {
  clearTimeout(saveTimer);
  if (mem || !S.songId) return;
  try { await kvSet('audio:' + S.songId, S.tracks.map(t => ({ ch: t.ch, sr: t.sr }))); } catch (e) {}
}
function cleanCh(d) {   // a fresh copy of a stored channel, with any broken samples zeroed
  const o = new Float32Array(d.length || 0);
  for (let k = 0; k < o.length; k++) { const v = d[k]; o[k] = Number.isFinite(v) ? v : 0; }
  return o;
}
function resetTracks() {
  S.tracks.forEach((t, i) => { t.ch = null; t.sr = 48000; t.p = defaults(); t.armed = i === 0; t.src = 'mic'; t.ab = null; });
}
async function loadSong(id) {
  resetTracks();
  const s = songs.find(x => x.id === id);
  S.songId = id; S.name = s ? s.name : ''; S.pos = 0; S.range = null; S.loop = false; S.undo = []; S.focus = null; S.panelOpen = false;
  if (!mem) {
    try { const m = JSON.parse(localStorage.getItem('fourtrack.meta.' + id) || 'null'); if (m) m.forEach((x, i) => { if (S.tracks[i] && x) { S.tracks[i].p = { ...defaults(), ...x.p }; S.tracks[i].armed = !!x.armed; S.tracks[i].src = x.src || 'mic'; } }); } catch (e) {}
    try { const a = await kvGet('audio:' + id); if (a) a.forEach((x, i) => { if (S.tracks[i] && x && x.ch && x.ch.length) { S.tracks[i].ch = x.ch.map(cleanCh); S.tracks[i].sr = x.sr || 48000; } }); } catch (e) {}
  }
  const f = S.tracks.findIndex(t => t.armed && t.src !== 'mic');
  if (f >= 0) S.focus = f;
  updateView(false); applyAll(); drawAll(); refreshUI(); renderPanel();
}
async function migrateOld() {   // the very first version kept one song only
  if (mem || localStorage.getItem('fourtrack.migrated')) return;
  localStorage.setItem('fourtrack.migrated', '1');
  let a = null; try { a = await kvGet('audio'); } catch (e) {}
  if (a && a.some(x => x && x.ch)) {
    const s = makeSong('My first tape'); songs.push(s);
    s.dur = Math.max(...a.map(x => x && x.ch ? x.ch[0].length / x.sr : 0));
    await kvSet('audio:' + s.id, a);
    try { const m = JSON.parse(localStorage.getItem('fourtrack.meta') || 'null'); if (m) localStorage.setItem('fourtrack.meta.' + s.id, JSON.stringify(m)); } catch (e) {}
    saveSongs();
  }
}

// ---------------------------------------------------------------- views
function showView(v) {
  S.view = v; $('#home').hidden = v !== 'home'; $('#deck').hidden = v !== 'deck';
  if (v === 'home') renderShelf(); else { updateView(false); drawAll(); refreshUI(); drawReels(true); }
}
async function openSong(id) { await loadSong(id); showView('deck'); if (!mem) history.pushState({ deck: 1 }, ''); }
async function goHome(fromPop) {
  if (S.view !== 'deck') return;
  if (S.playing) await stopTransport(true);
  closePanel(); await flushSave(); saveMeta();
  showView('home');
  if (!fromPop && history.state && history.state.deck) history.back();
}
addEventListener('popstate', () => { if (S.view === 'deck') goHome(true); });
async function newTape() { const s = makeSong(); songs.push(s); saveSongs(); await openSong(s.id); }
function renderShelf() {
  const sh = $('#shelf'); sh.innerHTML = '';
  const add = (song, blank) => {
    const card = el('div', 'card2');
    const b = el('button', 'tapebtn'); b.setAttribute('aria-label', blank ? 'New tape' : 'Open ' + song.name);
    const cv = document.createElement('canvas'); cv.width = 400; cv.height = 250; b.appendChild(cv);
    drawCassette(cv, song, 0.5 + (song.seed % 7), 0.3 + ((song.seed >> 3) % 5) / 10, blank);
    card.appendChild(b);
    const nm = el('div', 'cname'); nm.textContent = blank ? 'New tape' : song.name; card.appendChild(nm);
    if (blank) b.onclick = newTape;
    else {
      b.onclick = () => openSong(song.id);
      const meta = el('div', 'cmeta');
      meta.innerHTML = '<span>' + fmt(song.dur || 0) + '</span><button data-a="r">rename</button><button data-a="d">delete</button>';
      meta.onclick = async e => {
        const a = e.target.dataset.a; if (!a) return;
        if (a === 'r') { const n = await dialog({ title: 'Rename tape', input: song.name }); if (n && n.trim()) { song.name = n.trim().slice(0, 40); saveSongs(); renderShelf(); } }
        if (a === 'd') { const ok = await dialog({ title: 'Delete "' + song.name + '"?', text: 'The tape and everything recorded on it will be gone for good.', ok: 'Delete' }); if (ok) { songs = songs.filter(x => x !== song); saveSongs(); try { await kvDel('audio:' + song.id); } catch (x) {} localStorage.removeItem('fourtrack.meta.' + song.id); renderShelf(); } }
      };
      card.appendChild(meta);
    }
    sh.appendChild(card);
  };
  add({ id: 'new', name: 'New tape', seed: 7 }, true);
  [...songs].sort((a, b) => b.updated - a.updated).forEach(s => add(s, false));
}

// ---------------------------------------------------------------- the recorder: strips and lanes
const stripsEl = $('#strips'), tapeEl = $('#tape');
S.tracks.forEach((tr, i) => {
  const row = el('div', 'tl', '<span class="num">' + (i + 1) + '</span><div class="lane"><canvas></canvas><div class="rng"></div><div class="ph"></div></div>');
  tapeEl.appendChild(row);
  tr.row = row; tr.cv = $('canvas', row); tr.lane = $('.lane', row); tr.ph = $('.ph', row); tr.rng = $('.rng', row);
  attachLane(tr);

  const st = el('section', 'strip', `
    <div class="s-top"><span class="num">${i + 1}</span><button class="src" title="Choose what to record: mic or an instrument">MIC</button></div>
    <div class="knobrow"><div class="knob pan"></div><span class="lbl">PAN</span></div>
    <button class="fxb" title="Effects">FX</button>
    <div class="faderbox"><div class="fader"></div><div class="vmeter"><i></i><b style="top:5%"></b><b style="top:20%"></b></div></div>
    <button class="rbtn" title="Record onto this track">R</button>
    <div class="ms"><button class="m" title="Mute">M</button><button class="s" title="Solo">S</button></div>
    <div class="tname">TRACK ${i + 1}</div>`);
  stripsEl.appendChild(st);
  tr.strip = st; tr.vm = $('.vmeter i', st); tr.lv = METER_FLOOR;
  tr.knob = makeKnob($('.pan', st), { min: -1, max: 1, value: tr.p.pan, reset: 0, label: 'Track ' + (i + 1) + ' pan', onInput: v => { tr.p.pan = v; pushParams(); } });
  tr.fader = makeFader($('.fader', st), { min: 0, max: 1.25, value: tr.p.vol, unity: 0.9, label: 'Track ' + (i + 1) + ' volume', onInput: v => { tr.p.vol = v; pushParams(); } });
  $('.m', st).onclick = () => { tr.p.mute = !tr.p.mute; pushParams(); drawTrack(i); };
  $('.s', st).onclick = () => { tr.p.solo = !tr.p.solo; pushParams(); };
  $('.fxb', st).onclick = () => openFx(i);
  $('.src', st).onclick = () => openSrc(i);
  $('.rbtn', st).onclick = () => {
    ensureAudio();
    if (!tr.armed) { tr.armed = true; if (tr.src === 'mic') ensureMic(); else openPanel(i); }
    else if (tr.src !== 'mic' && !(S.panelOpen && S.focus === i)) openPanel(i);
    else { tr.armed = false; if (S.focus === i) { closePanel(); S.focus = null; } }
    refreshUI(); saveMeta();
  };
});
function pushParams() { applyAll(); saveMeta(); refreshUI(); }

function refreshUI() {
  $('#songName').textContent = S.name || 'Untitled';
  S.tracks.forEach((tr, i) => {
    const p = tr.p;
    tr.strip.classList.toggle('armed', tr.armed);
    tr.strip.classList.toggle('recording', S.recording && tr.armed);
    tr.row.classList.toggle('armed', tr.armed);
    $('.rbtn', tr.strip).classList.toggle('on', tr.armed);
    $('.m', tr.strip).classList.toggle('on', p.mute);
    $('.s', tr.strip).classList.toggle('on', p.solo);
    $('.fxb', tr.strip).classList.toggle('on', p.rev > 0 || p.echo > 0 || p.tone !== 0 || p.comp);
    $('.src', tr.strip).textContent = instName(tr.src);
    tr.knob.set(p.pan); tr.fader.set(p.vol);
  });
  $('#bPlay').classList.toggle('lit-g', S.playing);
  $('#bStop').classList.toggle('lit', !S.playing);
  $('#bRec').classList.toggle('on', S.recording);
  $('#btnUndo').disabled = S.undo.length === 0;
  const span = loopSpan(), shown = S.range || span;
  $('#bLoop').classList.toggle('on', S.loop); $('#bLoop').setAttribute('aria-pressed', S.loop);
  $('#rangeNote').hidden = !shown;
  $('#rangeClear').hidden = !S.range;
  if (shown) $('#rangeText').textContent =
    S.loop ? (S.range ? '\u21BB Looping ' + fmtd(span.a) + ' – ' + fmtd(span.b) : '\u21BB Looping the whole song · drag across a track to loop a part')
           : 'Section ' + fmtd(S.range.a) + ' – ' + fmtd(S.range.b) + ' · REC records over it · LOOP repeats it';
  S.tracks.forEach(tr => {
    tr.rng.style.display = shown ? 'block' : 'none';
    tr.rng.classList.toggle('loop', S.loop && !!span);
    if (shown) { tr.rng.style.left = (shown.a / S.viewLen * 100) + '%'; tr.rng.style.width = ((shown.b - shown.a) / S.viewLen * 100) + '%'; }
  });
  $('#enable').hidden = S.fake || mic.on || !needsMic() || S.view !== 'deck';
}

// lanes: tap to move the playhead, drag to pick a section to record over
function attachLane(tr) {
  let down = null;
  const timeAt = x => { const r = tr.lane.getBoundingClientRect(); return clamp((x - r.left) / r.width, 0, 1) * S.viewLen; };
  tr.lane.addEventListener('pointerdown', e => { down = { x: e.clientX, t: timeAt(e.clientX), drag: false }; tr.lane.setPointerCapture(e.pointerId); });
  tr.lane.addEventListener('pointermove', e => {
    if (!down) return;
    if (!down.drag && Math.abs(e.clientX - down.x) > 8) down.drag = true;
    if (down.drag && !S.recording) {
      const t = timeAt(e.clientX), a = Math.min(down.t, t), b = Math.max(down.t, t);
      S.range = b - a >= 0.2 ? { a: Math.round(a * 20) / 20, b: Math.round(b * 20) / 20 } : null;
      refreshUI();
    }
  });
  tr.lane.addEventListener('pointerup', () => { if (down && !down.drag) seekTo(down.t); else if (down && S.loop) restartIfLooping(); down = null; });
  tr.lane.addEventListener('pointercancel', () => { down = null; });
}

// ---------------------------------------------------------------- drawing
function drawTrack(i) {
  const tr = S.tracks[i], cv = tr.cv, r = cv.getBoundingClientRect();
  if (!r.width) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#2d251c'; g.fillRect(0, Math.floor(H / 2), W, Math.max(1, dpr));
  const amp = H / 2 * 0.9;
  if (tr.ch) {
    const d = tr.ch[0], spp = S.viewLen * tr.sr / W;
    g.fillStyle = tr.p.mute ? '#5b5042' : '#d9c9a4';
    for (let x = 0; x < W; x++) {
      const s0 = Math.floor(x * spp); if (s0 >= d.length) break;
      const s1 = Math.min(d.length, Math.floor((x + 1) * spp)), step = Math.max(1, Math.floor((s1 - s0) / 48));
      let mn = 0, mx = 0;
      for (let s = s0; s < s1; s += step) { const v = d[s]; if (v < mn) mn = v; if (v > mx) mx = v; }
      g.fillRect(x, H / 2 - mx * amp, 1, Math.max(1, (mx - mn) * amp));
    }
  }
  if (R && R.tracks.includes(i)) {   // the take being recorded, drawn live
    g.fillStyle = '#d9432f';
    if (R.micTracks.includes(i)) {
      const sr = ctx.sampleRate;
      for (const [s, mn, mx] of R.pk) {
        const tl = (R.startSample + s - R.shiftS) / sr;
        if (tl < R.inPos) continue;
        g.fillRect(Math.floor(tl / S.viewLen * W), H / 2 - mx * amp, Math.max(1, Math.ceil(512 / sr / S.viewLen * W)), Math.max(1, (mx - mn) * amp));
      }
    } else {
      const a = R.inPos / S.viewLen * W, b = clamp(S.pos, R.inPos, R.outPos) / S.viewLen * W;
      g.globalAlpha = 0.35; g.fillRect(a, 0, Math.max(1, b - a), H); g.globalAlpha = 1;
    }
  }
}
function drawAll() { S.tracks.forEach((_, i) => drawTrack(i)); }
function updateView(grow) {
  const want = Math.max(20, Math.ceil(contentLen() * 1.15 / 5) * 5);
  if (grow) { if (want > S.viewLen) S.viewLen = want; } else S.viewLen = want;
  if (S.recording && S.pos > S.viewLen * 0.92) S.viewLen = Math.ceil(S.pos * 1.5 / 5) * 5;
  $('#seek').max = S.viewLen;
}
let reelA = 0, reelDirty = true;
function drawReels(force) {
  if (!force && !S.playing && !reelDirty) return;
  reelDirty = false;
  drawCassette($('#reels'), curSong(), reelA, clamp(S.pos / Math.max(1, S.viewLen), 0, 1), false);
}

// ---------------------------------------------------------------- sheets
const openSheet = id => $(id).classList.add('open');
let dlgResolve = null;
function closeSheets() { $$('.sheet').forEach(s => s.classList.remove('open')); if (dlgResolve) { const r = dlgResolve; dlgResolve = null; r(null); } }
$$('.sheet').forEach(s => { s.addEventListener('pointerdown', e => { if (e.target === s) closeSheets(); }); });
$$('[data-close]').forEach(b => b.onclick = closeSheets);
function dialog({ title, text = '', input = null, ok = 'OK' }) {
  return new Promise(res => {
    $('#dlgT').textContent = title; $('#dlgP').textContent = text; $('#dlgP').hidden = !text;
    const inpEl = $('#dlgIn'); inpEl.hidden = input === null; if (input !== null) inpEl.value = input;
    $('#dlgOk').textContent = ok;
    openSheet('#dlg'); if (input !== null) setTimeout(() => { inpEl.focus(); inpEl.select(); }, 60);
    dlgResolve = res;
    $('#dlgOk').onclick = () => { dlgResolve = null; $('#dlg').classList.remove('open'); res(input !== null ? inpEl.value : true); };
    inpEl.onkeydown = e => { if (e.key === 'Enter') $('#dlgOk').click(); e.stopPropagation(); };
  });
}
$('#songName').onclick = async () => {
  const n = await dialog({ title: 'Rename tape', input: S.name });
  if (n && n.trim()) { S.name = n.trim().slice(0, 40); const s = songs.find(x => x.id === S.songId); if (s) { s.name = S.name; saveSongs(); } reelDirty = true; refreshUI(); }
};

let fxI = 0;
function openFx(i) {
  fxI = i; const p = S.tracks[i].p;
  $('#fxTitle').textContent = 'Track ' + (i + 1) + ' effects';
  $('#fxRev').value = p.rev; $('#fxEcho').value = p.echo; $('#fxTone').value = p.tone; $('#fxComp').checked = p.comp;
  openSheet('#fxSheet'); ensureAudio();
}
[['#fxRev', 'rev'], ['#fxEcho', 'echo'], ['#fxTone', 'tone']].forEach(([id, k]) => { $(id).oninput = () => { S.tracks[fxI].p[k] = +$(id).value; pushParams(); }; });
$('#fxComp').onchange = () => { S.tracks[fxI].p.comp = $('#fxComp').checked; pushParams(); };
$('#fxErase').onclick = async () => {
  if (S.playing) await stopTransport(true);
  pushUndo(); const t = S.tracks[fxI]; t.ch = null; t.ab = null; t.p = defaults();
  applyAll(); updateView(false); drawAll(); refreshUI(); saveAudio(); closeSheets(); toast('Track ' + (fxI + 1) + ' erased');
};

// input chooser
let srcI = 0;
function openSrc(i) {
  srcI = i; $('#srcTitle').textContent = 'Track ' + (i + 1) + ' input';
  const g = $('#srcGrid'); g.innerHTML = '';
  INSTR.forEach(x => { const b = el('button', S.tracks[i].src === x.id ? 'on' : '', x.name); b.title = x.full; b.onclick = () => setSource(i, x.id); g.appendChild(b); });
  openSheet('#srcSheet'); ensureAudio();
}
function setSource(i, id) {
  const tr = S.tracks[i]; tr.src = id; tr.armed = true;
  closeSheets();
  if (id === 'mic') { if (S.focus === i) { closePanel(); S.focus = null; } ensureMic(); }
  else openPanel(i);
  refreshUI(); saveMeta();
}

// bounce sheet
let bSrc = new Set(), bDst = 3;
function openBounce() {
  bSrc = new Set(S.tracks.map((t, i) => t.ch ? i : -1).filter(i => i >= 0));
  const empty = S.tracks.findIndex(t => !t.ch); bDst = empty >= 0 ? empty : 3;
  drawBounce(); openSheet('#bounceSheet');
}
function drawBounce() {
  const s = $('#bSrc'), d = $('#bDst'); s.innerHTML = ''; d.innerHTML = '';
  S.tracks.forEach((t, i) => {
    const a = el('button', bSrc.has(i) ? 'on' : '', i + 1); a.disabled = !t.ch;
    a.onclick = () => { bSrc.has(i) ? bSrc.delete(i) : bSrc.add(i); drawBounce(); }; s.appendChild(a);
    const b = el('button', 'dst' + (bDst === i ? ' on' : ''), i + 1); b.onclick = () => { bDst = i; drawBounce(); }; d.appendChild(b);
  });
  const dt = S.tracks[bDst];
  $('#bWarn').textContent = bSrc.size === 0 ? 'Pick at least one track with sound.' : (dt.ch && !bSrc.has(bDst) ? 'Track ' + (bDst + 1) + ' has sound that will be replaced (you can undo).' : '');
  $('#bGo').disabled = bSrc.size === 0;
}
$('#bGo').onclick = async () => { closeSheets(); await doBounce([...bSrc], bDst, $('#bClear').checked); };

// settings sheet
function syncSettings() {
  $$('#nrSeg button').forEach(b => b.classList.toggle('on', b.dataset.nr === S.set.nr));
  $('#gate').value = S.set.gateDb; $('#gateVal').textContent = S.set.gateDb + ' dB';
  $('#boost').value = S.set.boost; $('#boostVal').textContent = '+' + S.set.boost + ' dB';
  $('#monitor').checked = S.set.monitor;
  $('#autoLevel').checked = S.set.autoLevel;
  $('#lat').value = S.set.lat; $('#latVal').textContent = (S.set.lat >= 0 ? '+' : '') + S.set.lat + ' ms';
  $('#master').value = S.set.master;
  $('#gate').disabled = S.set.nr === 'off';
  $('#exportWav').hidden = S.view !== 'deck';
}
function saveSet() { try { localStorage.setItem('fourtrack.set', JSON.stringify(S.set)); } catch (e) {} }
const openSettings = () => { syncSettings(); openSheet('#setSheet'); };
$('#btnSettings').onclick = openSettings; $('#homeSettings').onclick = openSettings;
$$('#nrSeg button').forEach(b => b.onclick = async () => {
  const was = NR[S.set.nr].browser; S.set.nr = b.dataset.nr; syncSettings(); saveSet(); applyNR();
  if (ctx && mic.on && was !== NR[S.set.nr].browser && !S.fake) await openMic();
});
$('#gate').oninput = () => { S.set.gateDb = +$('#gate').value; syncSettings(); saveSet(); applyNR(); };
$('#boost').oninput = () => { S.set.boost = +$('#boost').value; syncSettings(); saveSet(); applyNR(); };
$('#autoLevel').onchange = () => { S.set.autoLevel = $('#autoLevel').checked; saveSet(); };
$('#monitor').onchange = () => { S.set.monitor = $('#monitor').checked; saveSet(); applyNR(); };
$('#lat').oninput = () => { S.set.lat = +$('#lat').value; syncSettings(); saveSet(); };
$('#master').oninput = () => { S.set.master = +$('#master').value; saveSet(); if (G) G.mg.gain.setTargetAtTime(S.set.master, ctx.currentTime, 0.015); };
$('#exportWav').onclick = exportWav;
$('#learn').onclick = async () => {
  if (!(await ensureMic())) { toast('Microphone is not available'); return; }
  const b = $('#learn'); b.textContent = 'Shhh…'; b.disabled = true;
  const buf = new Float32Array(1024); let peak = 0; const end = performance.now() + 2000;
  while (performance.now() < end) { inp.inAn.getFloatTimeDomainData(buf); for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i])); await sleep(30); }
  S.set.gateDb = clamp(Math.round(toDb(peak) + 3), -70, -25);
  if (S.set.nr === 'off') S.set.nr = 'light';
  syncSettings(); saveSet(); applyNR(); b.textContent = 'Listen 2s'; b.disabled = false;
  toast('Gate set to ' + S.set.gateDb + ' dB');
};

$('#btnBounce').onclick = openBounce;
$('#btnUndo').onclick = undo;
$('#btnHome').onclick = () => goHome(false);
$('#rangeClear').onclick = () => { S.range = null; refreshUI(); if (S.loop) restartIfLooping(); };
$('#bLoop').onclick = toggleLoop;
$('#enable').onclick = () => { mic.tried = false; ensureMic(); };
$('#bHome').onclick = () => seekTo(0);
$('#bBack').onclick = () => skip(-SKIP);
$('#bFwd').onclick = () => skip(SKIP);
$('#bPlay').onclick = togglePlay;
$('#bStop').onclick = stopBtn;
$('#bRec').onclick = async () => {
  if (!S.recording) {   // an instrument track needs its playing surface
    const ai = armedIdx().filter(i => S.tracks[i].src !== 'mic');
    if (ai.length && !(S.panelOpen && ai.includes(S.focus))) openPanel(ai.includes(S.focus) ? S.focus : ai[0]);
  }
  recBtn();
};

// playbar
const seek = $('#seek'); let seekWas = false, seeking = false;
seek.addEventListener('pointerdown', async () => { seeking = true; seekWas = S.playing && !S.recording; if (S.playing) await stopTransport(true); });
seek.addEventListener('input', () => { S.pos = +seek.value; uiTime(); });
const seekEnd = async () => { if (!seeking) return; seeking = false; S.pos = +seek.value; if (seekWas) await startTransport(false); };
seek.addEventListener('change', seekEnd); seek.addEventListener('pointerup', seekEnd);

// keyboard (desktop)
addEventListener('keydown', e => {
  if (S.view !== 'deck') return;
  if (e.target && e.target.tagName === 'INPUT' && e.target.type === 'text') return;
  if (document.querySelector('.sheet.open') && e.key !== 'Escape') return;
  if (panelKey(e, true)) return;
  if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  else if (e.key === 'r' || e.key === 'R') $('#bRec').click();
  else if (e.key === 'l' || e.key === 'L') toggleLoop();
  else if (e.key === 'ArrowLeft') { e.preventDefault(); skip(-SKIP); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); skip(SKIP); }
  else if (e.key === 'Home') seekTo(0);
  else if (e.key === 'Escape') closeSheets();
  else if (e.key >= '1' && e.key <= '4' && !S.panelOpen) { const t = S.tracks[+e.key - 1]; t.armed = !t.armed; refreshUI(); saveMeta(); }
});
addEventListener('keyup', e => { if (S.view === 'deck') panelKey(e, false); });

// ---------------------------------------------------------------- per-frame loop: time, playhead, meters, reels
const peakBuf = new Float32Array(1024);
function peakOf(an) { an.getFloatTimeDomainData(peakBuf); let m = 0; for (let i = 0; i < peakBuf.length; i++) { const v = peakBuf[i] < 0 ? -peakBuf[i] : peakBuf[i]; if (v > m) m = v; } return m; }
function meterPos(db) { return clamp((db - METER_FLOOR) / -METER_FLOOR, 0, 1); }
let lastDraw = 0, lastT = 0;
function uiTime() {
  const p = S.pos;
  $('#tcur').textContent = fmt(p); $('#tpos').textContent = fmt(p);
  const left = '-' + fmt(Math.max(0, contentLen() - p));
  $('#tlen').textContent = left; $('#tleft').textContent = left;
  if (!seeking) seek.value = p;
  seek.max = S.viewLen;
  const x = (p / S.viewLen * 100) + '%';
  S.tracks.forEach(t => { t.ph.style.left = x; });
}
function tick(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000 || 0); lastT = now;
  if (S.view === 'deck') {
    if (S.playing) {
      S.pos = position();
      if (R && !R.closing) {
        if (S.pos >= R.outPos + R.shiftS / R.sr) finishRecording(false);
        else if (S.pos > S.viewLen * 0.92) { updateView(true); drawAll(); refreshUI(); }
      } else if (!R && !T.loop && S.pos >= contentLen() + 0.05 && !seeking && !(S.panelOpen && false)) { stopTransport(true); S.pos = Math.min(S.pos, contentLen()); }
      reelA += dt * 5;
    }
    uiTime();
    if (R && !R.closing && now - lastDraw > 90) { lastDraw = now; if (R.dirty || R.instTracks.length) { R.dirty = false; R.tracks.forEach(drawTrack); } }
    drawReels(false);
    if (G) {
      S.tracks.forEach((t, i) => {
        const useIn = t.armed && t.src === 'mic' && mic.on && inp && (!S.playing || S.recording);
        const db = toDb(peakOf(useIn ? inp.inAn : G.tracks[i].an));
        t.lv = Math.max(db, t.lv - 1.1);
        t.vm.style.clipPath = 'inset(' + ((1 - meterPos(t.lv)) * 100).toFixed(1) + '% 0 0 0)';
      });
      G.mLv = Math.max(toDb(peakOf(G.mAn)), (G.mLv == null ? METER_FLOOR : G.mLv) - 1.1);
      $('#masterMeter i').style.clipPath = 'inset(0 ' + ((1 - meterPos(G.mLv)) * 100).toFixed(1) + '% 0 0)';
    }
  }
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- start up
function setIcon() {   // iPhone home-screen icon
  const c = document.createElement('canvas'); c.width = c.height = 180; const g = c.getContext('2d');
  g.fillStyle = '#16120e'; g.fillRect(0, 0, 180, 180); g.fillStyle = '#5a4c3c';
  [46, 72, 98].forEach(y => g.fillRect(34, y, 112, 10)); g.fillStyle = '#d9432f'; g.beginPath(); g.arc(90, 134, 14, 0, 7); g.fill();
  const l = document.createElement('link'); l.rel = 'apple-touch-icon'; l.href = c.toDataURL('image/png'); document.head.appendChild(l);
}
setIcon();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !mem) navigator.serviceWorker.register('sw.js').catch(() => {});
document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) flushSave(); });   // closing the app right after a take still keeps it
addEventListener('pagehide', () => { if (saveTimer) flushSave(); });
document.addEventListener('visibilitychange', () => { if (ctx && !document.hidden && ctx.state !== 'running') ctx.resume().catch(() => {}); });
addEventListener('resize', () => { if (S.view === 'deck') { drawAll(); refreshUI(); if (S.panelOpen) renderPanel(); } });
if (window.ResizeObserver) new ResizeObserver(() => { if (S.view === 'deck') drawAll(); }).observe(tapeEl);
requestAnimationFrame(tick);
(async function start() {
  if (PARAM.has('demo')) {   // sample tapes for a look around (nothing is saved)
    songs = ['Morning Demo', 'Garage Jam', 'Rainy Day Blues', 'Porch Song', 'Synth Ideas'].map((n, i) => ({ ...makeSong(n), seed: 1234 + i * 977, dur: 40 + i * 17 }));
    const v = PARAM.get('demo');
    if (v) {
      await loadSong(songs[0].id); S.name = songs[0].name;
      S.tracks.forEach((t, i) => { if (i === 3) return; const n = 48000 * (12 + i * 5), d = new Float32Array(n); for (let k = 0; k < n; k++) d[k] = Math.sin(k * 0.05 * (i + 1)) * (0.3 + 0.3 * Math.sin(k / 9000 + i)) * (Math.sin(k / 30000 + i * 2) > -0.3 ? 1 : 0.05) * (Math.random() * 0.5 + 0.5); t.ch = [d]; });
      S.tracks[1].p.pan = -0.5; S.tracks[2].p.vol = 0.6; S.pos = 9;
      if (v === 'inst' || v === 'omni' || v === 'drums') { S.tracks[0].armed = false; S.tracks[3].src = v === 'inst' ? 'piano' : v; S.tracks[3].armed = true; S.focus = 3; S.panelOpen = true; }
      showView('deck'); updateView(false); drawAll(); refreshUI(); renderPanel();
    } else showView('home');
    return;
  }
  if (mem) { S.songId = 'selftest'; S.name = 'Self test'; showView('deck'); return; }
  loadSongs(); await migrateOld(); showView('home');
})();

// ---------------------------------------------------------------- self test (?selftest) — drives the app with a synthetic microphone
async function selfTest() {
  const out = { version: 1, steps: [] }, pre = $('#selftest');
  const step = (name, passed, detail) => { out.steps.push({ step: name, passed: !!passed, detail }); };
  const rms = (d, a, b) => { let s = 0; const i0 = Math.floor(a), i1 = Math.floor(b); for (let i = i0; i < i1; i++) s += d[i] * d[i]; return Math.sqrt(s / Math.max(1, i1 - i0)); };
  const waitFor = async (fn, ms) => { const end = performance.now() + ms; while (performance.now() < end) { if (fn()) return true; await sleep(30); } return false; };
  try {
    await ensureAudio(); await ensureMic();
    await ctx.resume().catch(() => {});
    await sleep(300);
    step('start', ctx.state === 'running' && mic.on, 'audio ' + ctx.state + ', input ' + (mic.on ? 'on' : 'off') + ', ' + ctx.sampleRate + ' Hz, ' + (inp.worklet ? 'worklet' : 'script processor'));
    // record 1.2 s on track 1
    S.tracks.forEach((t, i) => t.armed = i === 0); refreshUI();
    await recBtn(); await sleep(1200); await recBtn();
    const t1 = S.tracks[0]; const sr = t1.sr;
    step('act', t1.ch && trackDur(t1) > 0.9 && rms(t1.ch[0], 0.2 * sr, 0.8 * sr) > 0.1, t1.ch ? 'recorded ' + trackDur(t1).toFixed(2) + ' s, level ' + rms(t1.ch[0], 0.2 * sr, 0.8 * sr).toFixed(2) : 'nothing recorded');
    // playback + meters
    S.pos = 0; await togglePlay(); await sleep(500);
    const moved = S.pos, lvl = Math.max(...S.tracks.map(t => t.lv));
    await togglePlay();
    step('move', moved > 0.35 && moved < 0.9 && lvl > -40, 'playhead moved ' + moved.toFixed(2) + ' s, meter ' + lvl.toFixed(0) + ' dB');
    // skip
    await seekTo(0); skip(SKIP); const f = S.pos; skip(-SKIP); const bk = S.pos;
    step('skip15', Math.abs(f - 15) < 0.01 && Math.abs(bk) < 0.01, 'forward -> ' + f.toFixed(2) + ' s, back -> ' + bk.toFixed(2) + ' s');
    // record over a bad section: silence the mic and punch 0.4-0.7
    const before = t1.ch[0].slice(), lenBefore = before.length;
    mic.fakeGain.gain.value = 0;
    S.range = { a: 0.4, b: 0.7 }; refreshUI();
    await recBtn(); await waitFor(() => !S.recording && !R, 5000); await sleep(100); await stopTransport(true);
    const after = S.tracks[0].ch[0];
    const inside = rms(after, 0.45 * sr, 0.65 * sr), outside = rms(after, 0.1 * sr, 0.3 * sr), same = rms(before, 0.1 * sr, 0.3 * sr);
    step('punch', inside < 0.02 && outside > 0.1 && Math.abs(outside - same) < 0.01 && after.length === lenBefore,
      'inside section ' + inside.toFixed(3) + ', outside ' + outside.toFixed(2) + ' (was ' + same.toFixed(2) + '), length ' + (after.length === lenBefore ? 'kept' : 'changed'));
    mic.fakeGain.gain.value = 0.5; S.range = null;
    // pan + bounce + undo
    S.tracks[0].p.pan = -1; S.tracks[0].p.vol = 1; applyAll();
    const mix = await renderMix([0], 1);
    const l = rms(mix.getChannelData(0), 0.1 * sr, 0.3 * sr), r = rms(mix.getChannelData(1), 0.1 * sr, 0.3 * sr);
    step('pan', l > 0.1 && r < 0.01, 'hard left: left ' + l.toFixed(2) + ', right ' + r.toFixed(3));
    await doBounce([0], 1, true);
    const t2 = S.tracks[1];
    step('bounce', t2.ch && t2.ch.length === 2 && !S.tracks[0].ch && rms(t2.ch[0], 0.1 * sr, 0.3 * sr) > 0.1, 'track 2 now holds ' + (t2.ch ? trackDur(t2).toFixed(2) : '0') + ' s stereo mix, track 1 ' + (S.tracks[0].ch ? 'not cleared' : 'cleared'));
    await undo();
    step('undo', !!S.tracks[0].ch && !S.tracks[1].ch, 'bounce undone, track 1 sound is back');
    // noise gate
    const gate = makeProcFactory.makeGate(48000); gate.thresh = 0.02; gate.floor = 0.12;
    let sq = 0; for (let i = 0; i < 96000; i++) { const y = gate.process((Math.random() * 2 - 1) * 0.004); if (i > 72000) sq += y * y; }
    const hiss = Math.sqrt(sq / 24000);
    let peak = 0; for (let i = 0; i < 4800; i++) { const y = gate.process(0.5 * Math.sin(i * 0.06)); if (i > 2400) peak = Math.max(peak, Math.abs(y)); }
    step('noise reduction', hiss < 0.0008 && peak > 0.4, 'hiss ' + (hiss * 1000).toFixed(2) + ' (was ~2.3), loud sound passes at ' + peak.toFixed(2));
    // every instrument makes sound when rendered
    const specs = [{ i: 'piano', m: 60 }, { i: 'keys', m: 60 }, { i: 'synth', m: 60 }, { i: 'guitar', m: 52, free: true }, { i: 'bass', m: 36 }, { i: 'drums', pad: 'kick', free: true }, { i: 'drums', pad: 'snare', free: true }, { i: 'omni', chord: [48, 52, 55] }, { i: 'omni', chord: [48, 51, 55, 58], voice: 'organ' }, { i: 'omni', m: 72, free: true }, { i: 'omni', m: 72, free: true, voice: 'bells', sus: 0.8, vib: 0.5 }, { i: 'omni', m: 60, free: true, voice: 'organ' }, { i: 'omni', bass: true, m: 36, free: true }, { i: 'drums', pad: 'crash', free: true }];
    const res = [];
    for (const sp of specs) {
      const oc = new OfflineAudioContext(1, 48000, 48000); const v = playVoice(oc, oc.destination, sp, 0.05);
      if (v && v.release && !sp.free) v.release(0.5);
      const b = await oc.startRendering(); res.push(sp.i + (sp.pad ? ':' + sp.pad : '') + '=' + rms(b.getChannelData(0), 0, 48000).toFixed(3));
    }
    step('instruments', res.every(x => parseFloat(x.split('=')[1]) > 0.002), res.join(' '));
    // omnichord chords: major, minor, dominant 7, major 7, minor 7, diminished, half-diminished, extensions
    const table = [[['maj'], null, '', '0.4.7'], [['min'], null, 'm', '0.3.7'], [['7'], null, '7', '0.4.7.10'], [['maj', '7'], null, 'maj7', '0.4.7.11'], [['min', '7'], null, 'm7', '0.3.7.10'],
      [['maj', 'min'], null, 'dim', '0.3.6'], [['maj'], 'hdim', 'm7\u266d5', '0.3.6.10'], [['min'], '9', 'm9', '0.3.7.10.14'], [['maj'], 'sus4', 'sus4', '0.5.7'], [['7'], 'dim', 'dim7', '0.3.6.9'], [['maj'], '7', 'maj7', '0.4.7.11'], [['min'], '7', 'm7', '0.3.7.10']];
    const bad = table.filter(([rows, ext, suf, iv]) => { const c = omChordSpec(rows, ext); return c.suf !== suf || c.iv.join('.') !== iv; });
    step('omnichord chords', bad.length === 0 && OM_COLS.length === 12 && OM_ROWS.length === 3, table.length + ' chord types checked (maj, min, 7, maj7, m7, dim, m7b5, m9, sus4, dim7...)' + (bad.length ? ', wrong: ' + bad.map(b => b[2]).join(',') : ''));
    const hits = BEAT_PRESETS.map(p => { let n = 0; for (let k = 0; k < beatLen(p); k++) n += beatHits(p, k).length; return n; });
    step('drum presets', BEAT_PRESETS.length >= 10 && hits.every(n => n >= 4) && BEAT_PRESETS.every(p => p.bpm >= 60 && p.bpm <= 180), BEAT_PRESETS.length + ' presets: ' + BEAT_PRESETS.map(p => p.name + ' ' + p.bpm).join(', '));
    // play a piano onto track 3 and record it
    S.tracks.forEach(t => t.armed = false); const t3 = S.tracks[2]; t3.src = 'piano'; t3.armed = true; openPanel(2); await sleep(100);
    await seekTo(0); await recBtn(); await sleep(250);
    const id1 = instDown({ i: 'piano', m: 60, v: 0.9 }); await sleep(500); instUp(id1);
    const id2 = instDown({ i: 'piano', m: 67, v: 0.9 }); await sleep(400); instUp(id2);
    await recBtn(); await sleep(100);
    step('record instrument', !!t3.ch && trackDur(t3) > 1 && rms(t3.ch[0], 0.4 * t3.sr, 0.7 * t3.sr) > 0.01, t3.ch ? 'piano on track 3, ' + trackDur(t3).toFixed(2) + ' s, level ' + rms(t3.ch[0], 0.4 * t3.sr, 0.7 * t3.sr).toFixed(3) : 'nothing recorded');
    // a preset beat recorded onto track 4
    S.tracks.forEach(t => t.armed = false); const t4 = S.tracks[3]; t4.src = 'drums'; t4.armed = true; openPanel(3); await sleep(100);
    BEAT.preset = 0; BEAT.bpm = 120; BEAT.on = true; BEAT.preview = false;
    await seekTo(0); await recBtn(); await sleep(2200); await recBtn(); await sleep(100); BEAT.on = false;
    const hitsPerSec = t4.ch ? (() => { const d = t4.ch[0]; let n = 0, was = false; for (let i = 0; i < d.length; i += 240) { let m = 0; for (let k = i; k < Math.min(d.length, i + 240); k++) m = Math.max(m, Math.abs(d[k])); const on = m > 0.15; if (on && !was) n++; was = on; } return n; })() : 0;
    step('record beat', !!t4.ch && hitsPerSec >= 4, t4.ch ? 'rock beat at 120 BPM recorded on track 4: about ' + hitsPerSec + ' loud hits in ' + trackDur(t4).toFixed(1) + ' s' : 'nothing recorded');
    // on-screen information
    const ok = $$('.strip').length === 4 && $$('.vmeter i').length === 4 && $$('.fader').length === 4 && $$('.knob').length === 4 && $$('.rbtn').length === 4 && !!$('#seek') && !!$('#bBack') && !!$('#bFwd') && !!$('#instPanel .pads');
    step('hud', ok, '4 mixer strips with level meters, volume faders, pan knobs, record select; playbar with 15 s skips; instrument pads shown');
    // tape shelf
    closePanel(); const s = makeSong('Test song'); songs.push(s);
    showView('home'); await sleep(100);
    const cards = $$('#shelf .card2 canvas');
    const px = cards[cards.length - 1].getContext('2d').getImageData(40, 40, 120, 60).data; let colours = new Set(); for (let i = 0; i < px.length; i += 16) colours.add(px[i] + ',' + px[i + 1] + ',' + px[i + 2]);
    step('tape shelf', cards.length === 2 && colours.size > 8 && $$('#shelf .cname').length === 2, cards.length + ' tapes on the shelf, label art has ' + colours.size + ' colours, name "' + $$('#shelf .cname')[1].textContent + '" under it');
    showView('deck');
  } catch (e) { step('error', false, String(e && e.stack || e)); }
  window.__selftest = out;
  pre.hidden = false; pre.textContent = JSON.stringify(out, null, 2);
  console.log('SELFTEST ' + JSON.stringify(out));
  if (PARAM.has('report')) { try { await fetch('/__selftest', { method: 'POST', body: JSON.stringify(out) }); } catch (e) {} }
}
if (PARAM.has('selftest')) { addEventListener('load', () => setTimeout(selfTest, 400)); }
