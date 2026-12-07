'use strict';
/* 4 Track — audio engine: graph, microphone, transport, recording (mic + instruments), bounce. */

// ---------------------------------------------------------------- constants
const N = 4;                 // number of tracks
const SKIP = 15;             // seconds for the skip buttons
const PREROLL = 2;           // seconds of playback before a punch-in section
const FADE = 0.005;          // seconds of crossfade at the edges of a punch
const METER_FLOOR = -60;     // dB at the bottom of a meter
const UNDO_MAX = 8;
const PARAM = new URLSearchParams(location.search);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmt = t => { t = Math.max(0, t); return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); };
const fmtd = t => fmt(t) + '.' + Math.floor((t % 1) * 10);
const toDb = x => x > 1e-5 ? 20 * Math.log10(x) : -100;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------- input processing (runs in the audio thread)
// A gate that closes when the signal is quiet (hiss, room noise), and the recording buffer.
const GATE_SRC = `
function makeGate(sr){
  var env=0,g=1,open=true,hold=0;
  var att=Math.exp(-1/(0.002*sr)),rel=Math.exp(-1/(0.15*sr));
  var gUp=Math.exp(-1/(0.003*sr)),gDown=Math.exp(-1/(0.3*sr));
  var holdLen=Math.floor(0.8*sr);
  return {thresh:0,floor:0.1,
    process:function(x){
      var a=x<0?-x:x;
      env=a>env?a+att*(env-a):a+rel*(env-a);
      if(this.thresh<=0){open=true;}
      else if(env>this.thresh){open=true;hold=holdLen;}
      else if(env<this.thresh*0.4){ if(hold>0)hold--; else open=false; }
      var target=open?1:this.floor;
      g=target>g?target+gUp*(g-target):target+gDown*(g-target);
      return x*g;
    }};
}
function makeProc(sr,post){
  var g=makeGate(sr),rec=false,buf=new Float32Array(4096),n=0;
  function flush(){ if(n){ var o=buf.slice(0,n); post({chunk:o},[o.buffer]); n=0; } }
  return {
    msg:function(m){
      if('gate' in m){g.thresh=m.gate;g.floor=m.floor;}
      if('rec' in m){ if(m.rec&&!rec){n=0;} if(!m.rec&&rec){flush();post({done:true});} rec=m.rec; }
    },
    run:function(x,y,len){
      for(var k=0;k<len;k++){
        var s=g.process(x[k]); y[k]=s;
        if(rec){ buf[n++]=s; if(n===buf.length) flush(); }
      }
    }
  };
}`;
const WORKLET_SRC = GATE_SRC + `
class RecProc extends AudioWorkletProcessor{
  constructor(){ super(); var self=this; this.p=makeProc(sampleRate,function(m,t){self.port.postMessage(m,t);}); this.port.onmessage=function(e){self.p.msg(e.data);}; }
  process(inputs,outputs){
    var i=inputs[0],o=outputs[0];
    if(!o||!o[0]) return true;
    if(!i||!i[0]){ o[0].fill(0); this.p.run(o[0],o[0],o[0].length); return true; }
    this.p.run(i[0],o[0],o[0].length);
    return true;
  }
}
registerProcessor('rec-proc',RecProc);`;
const makeProcFactory = new Function(GATE_SRC + ';return {makeGate:makeGate,makeProc:makeProc};')();

// noise reduction presets
const NR = {
  off:    { hp: 10,  gate: false, floor: 1,    browser: false },
  light:  { hp: 80,  gate: true,  floor: 0.4,  browser: false },
  strong: { hp: 120, gate: true,  floor: 0.12, browser: true }
};

// ---------------------------------------------------------------- state
const defaults = () => ({ vol: 0.9, pan: 0, mute: false, solo: false, rev: 0, echo: 0, tone: 0, comp: false });
const newTracks = () => Array.from({ length: N }, (_, i) => ({ ch: null, sr: 48000, p: defaults(), armed: i === 0, ab: null, src: 'mic' }));
const S = {
  tracks: newTracks(),
  pos: 0, playing: false, recording: false,
  range: null,                 // {a,b} section to record over (and to loop)
  loop: false,                 // repeat the section (or the whole song if none is picked) while playing
  viewLen: 20,
  set: { nr: 'light', gateDb: -55, boost: 0, autoLevel: true, monitor: false, lat: 0, master: 0.9 },
  undo: [],
  view: 'home', songId: null, name: '', focus: null, panelOpen: false,
  fake: PARAM.has('selftest') || PARAM.has('fakemic')
};
try { Object.assign(S.set, JSON.parse(localStorage.getItem('fourtrack.set') || '{}')); } catch (e) {}

let ctx = null, G = null, inp = null, audioP = null, mic = { on: false, err: null, stream: null, src: null, tried: false };
let R = null;                  // the recording in progress
let T = { t0: 0, startPos: 0, srcs: [] };   // transport timing

const trackDur = tr => tr.ch ? tr.ch[0].length / tr.sr : 0;
const contentLen = () => Math.max(0, ...S.tracks.map(trackDur));
const armedIdx = () => S.tracks.map((t, i) => t.armed ? i : -1).filter(i => i >= 0);
const needsMic = () => S.tracks.some(t => t.armed && t.src === 'mic');
const anySolo = () => S.tracks.some(t => t.p.solo);
const effMute = i => S.tracks[i].p.mute || (anySolo() && !S.tracks[i].p.solo);

// ---------------------------------------------------------------- audio graph (shared by live playback and offline bounce)
function makeIR(c) {
  const sr = c.sampleRate, len = Math.floor(sr * 2.2), b = c.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
  }
  return b;
}
function buildGraph(c, dest, masterVol, live) {
  const masterIn = c.createGain();
  const lim = c.createDynamicsCompressor();
  lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
  const mg = c.createGain(); mg.gain.value = masterVol;
  masterIn.connect(lim); lim.connect(mg); mg.connect(dest);
  let mAn = null;
  if (live) { mAn = c.createAnalyser(); mAn.fftSize = 1024; mg.connect(mAn); }
  const revIn = c.createGain(), conv = c.createConvolver(), revWet = c.createGain();
  conv.buffer = makeIR(c); revWet.gain.value = 0.9;
  revIn.connect(conv); conv.connect(revWet); revWet.connect(masterIn);
  const echoIn = c.createGain(), dl = c.createDelay(1.5), fb = c.createGain(), lp = c.createBiquadFilter(), ew = c.createGain();
  dl.delayTime.value = 0.36; fb.gain.value = 0.38; lp.type = 'lowpass'; lp.frequency.value = 3200; ew.gain.value = 0.8;
  echoIn.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); lp.connect(ew); ew.connect(masterIn);
  const tracks = [];
  for (let i = 0; i < N; i++) {
    const input = c.createGain(), low = c.createBiquadFilter(), high = c.createBiquadFilter(), comp = c.createDynamicsCompressor(),
      gain = c.createGain(), pan = c.createStereoPanner(), sr = c.createGain(), se = c.createGain();
    low.type = 'lowshelf'; low.frequency.value = 250; high.type = 'highshelf'; high.frequency.value = 3000;
    comp.attack.value = 0.01; comp.release.value = 0.2;
    input.connect(low); low.connect(high); high.connect(comp); comp.connect(gain); gain.connect(pan);
    pan.connect(masterIn); pan.connect(sr); sr.connect(revIn); pan.connect(se); se.connect(echoIn);
    let an = null;
    if (live) { an = c.createAnalyser(); an.fftSize = 1024; pan.connect(an); }
    tracks.push({ input, low, high, comp, gain, pan, sr, se, an });
  }
  return { masterIn, mg, mAn, tracks };
}
function applyParams(n, p, live, c, muted) {
  const set = (param, v) => { if (live) param.setTargetAtTime(v, c.currentTime, 0.015); else param.value = v; };
  set(n.gain.gain, (muted === undefined ? p.mute : muted) ? 0 : p.vol * p.vol);
  set(n.pan.pan, p.pan);
  set(n.sr.gain, p.rev);
  set(n.se.gain, p.echo * 0.8);
  set(n.low.gain, -p.tone * 10);
  set(n.high.gain, p.tone * 10);
  set(n.comp.threshold, p.comp ? -26 : 0);
  set(n.comp.ratio, p.comp ? 4 : 1);
  set(n.comp.knee, p.comp ? 12 : 0);
}
function applyAll() {
  if (!G) return;
  S.tracks.forEach((t, i) => applyParams(G.tracks[i], t.p, true, ctx, effMute(i)));
  G.mg.gain.setTargetAtTime(S.set.master, ctx.currentTime, 0.015);
}
function makeAB(c, tr) {   // made at the context's own rate: Safari can play other-rate buffers silently
  const sr = c.sampleRate, chs = tr.ch.map(d => resampleCh(d, tr.sr, sr));
  const ab = c.createBuffer(chs.length, Math.max(1, chs[0].length), sr);
  chs.forEach((d, k) => ab.getChannelData(k).set(d));
  return ab;
}
// iPhone: without this, web audio counts as background sound and the silent switch mutes playback
// until the mic is opened. 'playback' plays through silent mode; recording needs 'play-and-record'.
function setAudioSession(type) { try { if (navigator.audioSession && navigator.audioSession.type !== type) navigator.audioSession.type = type; } catch (e) {} }

// ---------------------------------------------------------------- audio start + microphone
function ensureAudio() { if (!audioP) audioP = initAudio(); return audioP; }
async function initAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { toast('This browser cannot play audio'); return false; }
  setAudioSession(mic.on ? 'play-and-record' : 'playback');
  ctx = new AC({ latencyHint: 'interactive' });
  try { await ctx.resume(); } catch (e) {}
  G = buildGraph(ctx, ctx.destination, S.set.master, true);
  await buildInput();
  applyAll();
  applyNR();
  updateLatInfo();
  return true;
}
async function ensureMic() {
  await ensureAudio();
  if (!ctx) return false;
  if (mic.on) return true;
  if (mic.tried) return false;
  mic.tried = true;
  const ok = await openMic();
  applyNR(); refreshUI();
  return ok;
}
async function buildInput() {
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 10; hp.Q.value = 0.7;
  const boost = ctx.createGain();
  const inAn = ctx.createAnalyser(); inAn.fftSize = 1024;
  const mon = ctx.createGain(); mon.gain.value = 0;
  const sink = ctx.createGain(); sink.gain.value = 0;
  hp.connect(boost); boost.connect(inAn);
  let node, send;
  const onMsg = m => { if (m.chunk && R && !R.closing) addChunk(m.chunk); if (m.done && R && R.doneRes) R.doneRes(); };
  if (ctx.audioWorklet && window.AudioWorkletNode) {
    try {
      const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(url);
      node = new AudioWorkletNode(ctx, 'rec-proc', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      node.port.onmessage = e => onMsg(e.data);
      send = m => node.port.postMessage(m);
    } catch (e) { node = null; }
  }
  if (!node) {   // older browsers: same processing on the main thread
    const proc = makeProcFactory.makeProc(ctx.sampleRate, m => onMsg(m));
    node = ctx.createScriptProcessor(1024, 1, 1);
    node.onaudioprocess = e => proc.run(e.inputBuffer.getChannelData(0), e.outputBuffer.getChannelData(0), e.inputBuffer.length);
    send = m => proc.msg(m);
  }
  boost.connect(node); node.connect(mon); mon.connect(ctx.destination); node.connect(sink); sink.connect(ctx.destination);
  inp = { hp, boost, inAn, node, mon, send, worklet: node instanceof AudioWorkletNode };
}
async function openMic() {
  if (mic.stream) mic.stream.getTracks().forEach(t => t.stop());
  if (mic.src) { try { mic.src.disconnect(); } catch (e) {} }
  mic.on = false; mic.err = null;
  if (S.fake) {   // self-test: a synthetic "microphone"
    const osc = ctx.createOscillator(), g = ctx.createGain(), noise = ctx.createBufferSource();
    osc.frequency.value = 440; g.gain.value = 0.5; osc.connect(g); osc.start();
    const nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * 0.004;
    noise.buffer = nb; noise.loop = true; noise.start();
    const merge = ctx.createGain(); g.connect(merge); noise.connect(merge); merge.connect(inp.hp);
    mic.src = merge; mic.fakeGain = g; mic.fakeOsc = osc; mic.on = true; return true;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    mic.err = location.protocol === 'http:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1' ? 'insecure' : 'unsupported';
    return false;
  }
  setAudioSession('play-and-record');
  try {
    mic.stream = await navigator.mediaDevices.getUserMedia({ audio: {
      echoCancellation: false, noiseSuppression: NR[S.set.nr].browser, autoGainControl: false, channelCount: 1 } });
  } catch (e) { mic.err = e.name || 'denied'; return false; }
  mic.src = ctx.createMediaStreamSource(mic.stream);
  mic.src.connect(inp.hp);
  mic.on = true;
  return true;
}
function applyNR() {
  if (!inp) return;
  const nr = NR[S.set.nr], t = ctx.currentTime;
  inp.hp.frequency.setTargetAtTime(nr.hp, t, 0.02);
  inp.boost.gain.setTargetAtTime(Math.pow(10, S.set.boost / 20), t, 0.02);
  inp.mon.gain.setTargetAtTime(S.set.monitor ? 1 : 0, t, 0.02);
  inp.send({ gate: nr.gate ? Math.pow(10, S.set.gateDb / 20) : 0, floor: nr.floor });
}
function outLatency() { return (ctx && (ctx.outputLatency || ctx.baseLatency)) || 0.015; }
function latencyComp() {   // seconds the recorded audio lags behind what was heard
  if (!ctx) return 0.03;
  const out = ctx.outputLatency || ctx.baseLatency || 0.015;
  const inn = ctx.baseLatency || 0.01;
  return Math.max(0, out + inn + 0.005 + S.set.lat / 1000);
}
function updateLatInfo() {
  if (!ctx) return;
  const ms = Math.round(((ctx.baseLatency || 0) + (ctx.outputLatency || 0)) * 1000);
  const el = $('#latInfo');
  if (el) el.textContent = 'Audio delay of this device: about ' + ms + ' ms. Recordings are lined up automatically; use "Delay fix" if overdubs sound early or late.';
}

// ---------------------------------------------------------------- transport
function position() {
  if (!S.playing) return S.pos;
  const p = Math.max(T.startPos, T.startPos + (ctx.currentTime - T.t0));
  if (T.loop && p >= T.loop.b) return T.loop.a + (p - T.loop.b) % (T.loop.b - T.loop.a);
  return p;
}
// ---------------------------------------------------------------- looping
// The part that repeats: the picked section, or the whole song when nothing is picked.
function loopSpan() {
  if (!S.loop) return null;
  if (S.range) return { a: S.range.a, b: S.range.b };
  const len = contentLen();
  return len >= 0.2 ? { a: 0, b: len } : null;
}
// play [from, to) of a track at a given time, with tiny fades so the loop seam doesn't click
function playSeg(i, from, to, when) {
  const tr = S.tracks[i], dur = trackDur(tr);
  if (!tr.ch || from >= dur) return;
  const len = Math.min(to, dur) - from; if (len <= 0) return;
  const src = ctx.createBufferSource(), g = ctx.createGain(), f = Math.min(FADE, len / 4);
  src.buffer = tr.ab; src.connect(g); g.connect(G.tracks[i].input);
  g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(1, when + f);
  g.gain.setValueAtTime(1, when + len - f); g.gain.linearRampToValueAtTime(0, when + len);
  src.start(when, from, len);
  src.onended = () => { const k = T.srcs.indexOf(src); if (k >= 0) T.srcs.splice(k, 1); try { g.disconnect(); } catch (e) {} };
  T.srcs.push(src);
}
function scheduleLoop() {   // keep the next couple of repeats queued up
  const L = T.loop; if (!L || !S.playing) return;
  while (L.next < ctx.currentTime + 1.5) {
    S.tracks.forEach((tr, i) => playSeg(i, L.a, L.b, L.next));
    L.next += L.b - L.a;
  }
}
setInterval(scheduleLoop, 250);
async function restartIfLooping() {   // the loop or its section changed while playing
  if (!S.playing || S.recording) return;
  const p = position(); await stopTransport(true); S.pos = p; await startTransport(false);
}
async function toggleLoop() {
  S.loop = !S.loop;
  if (S.loop) {
    if (!loopSpan()) toast('Record something first, then loop it');
    else toast(S.range ? 'Looping the section' : 'Looping the whole song. Drag across a track to loop just a part');
  }
  if (S.playing && !S.recording) await restartIfLooping();
  refreshUI();
}
function stopSources() { T.srcs.forEach(s => { try { s.stop(); } catch (e) {} try { s.disconnect(); } catch (e) {} }); T.srcs = []; }

async function startTransport(wantRec) {
  if (!(await ensureAudio())) return;
  if (ctx.state !== 'running') { try { await ctx.resume(); } catch (e) {} }
  if (S.playing) await stopTransport(true);
  let arm = [], micArm = [], instArm = [], inPos = S.pos, outPos = Infinity, startPos = S.pos;
  if (wantRec) {
    arm = armedIdx();
    if (!arm.length) { toast('Press R on a track to record onto it'); return; }
    micArm = arm.filter(i => S.tracks[i].src === 'mic');
    instArm = arm.filter(i => S.tracks[i].src !== 'mic');
    if (micArm.length) {
      await ensureMic();
      if (!mic.on) { toast(mic.err === 'insecure' ? 'Recording needs a secure (https) page' : 'Microphone is blocked. Allow it in the browser settings.'); return; }
    }
    if (S.range) { inPos = S.range.a; outPos = S.range.b; startPos = Math.max(0, inPos - PREROLL); }
  }
  const span = wantRec ? null : loopSpan();
  if (span && (startPos < span.a || startPos >= span.b - 0.05)) startPos = span.a;   // jump into the loop
  S.pos = startPos;
  const lead = 0.03;
  T = { t0: ctx.currentTime + lead, startPos, srcs: [], loop: null };
  if (span) {
    S.tracks.forEach((tr, i) => { if (tr.ch && (!tr.ab || tr.abSr !== ctx.sampleRate)) { tr.ab = makeAB(ctx, tr); tr.abSr = ctx.sampleRate; } });
    S.tracks.forEach((tr, i) => playSeg(i, startPos, span.b, T.t0));
    T.loop = { a: span.a, b: span.b, next: T.t0 + (span.b - startPos) };
    S.playing = true; scheduleLoop(); refreshUI();
    return;
  }
  S.tracks.forEach((tr, i) => {
    if (!tr.ch) return;
    if (!tr.ab || tr.abSr !== ctx.sampleRate) { tr.ab = makeAB(ctx, tr); tr.abSr = ctx.sampleRate; }
    const segs = [];
    if (wantRec && arm.includes(i)) {          // the old take is silent while its replacement is being recorded
      if (startPos < inPos) segs.push([startPos, inPos]);
      if (isFinite(outPos)) segs.push([outPos, Infinity]);
    } else segs.push([startPos, Infinity]);
    for (const [from, to] of segs) {
      const dur = trackDur(tr); if (from >= dur) continue;
      const src = ctx.createBufferSource(); src.buffer = tr.ab; src.connect(G.tracks[i].input);
      const when = T.t0 + (from - startPos), len = Math.min(to, dur) - from;
      src.start(when, from, len); T.srcs.push(src);
    }
  });
  S.playing = true;
  if (wantRec) {
    R = { tracks: arm, micTracks: micArm, instTracks: instArm, ev: {}, startPos, inPos, outPos, chunks: [], pk: [], count: 0,
      startSample: Math.round(startPos * ctx.sampleRate), shiftS: Math.round((lead + latencyComp()) * ctx.sampleRate), closing: false, sr: ctx.sampleRate };
    instArm.forEach(i => { R.ev[i] = []; });
    S.recording = true;
    if (micArm.length) inp.send({ rec: true });
  }
  refreshUI();
}
function addChunk(c) {
  R.chunks.push(c);
  for (let s = 0; s < c.length; s += 512) {
    let mn = 0, mx = 0; const e = Math.min(c.length, s + 512);
    for (let k = s; k < e; k++) { const v = c[k]; if (v < mn) mn = v; if (v > mx) mx = v; }
    R.pk.push([R.count + s, mn, mx]);
  }
  R.count += c.length;
  R.dirty = true;
}
async function finishRecording(wait) {
  const r = R; if (!r || r.closing) return;
  S.recording = false; refreshUI();
  r.stopPos = Math.min(S.playing ? position() : S.pos, r.outPos);
  if (wait && r.micTracks.length) await sleep(r.shiftS / r.sr * 1000);   // the last moments of the performance reach the mic a little later
  r.closing = true;
  if (r.micTracks.length) {
    const done = new Promise(res => { r.doneRes = res; setTimeout(res, 400); });
    inp.send({ rec: false });
    await done;
  }
  let undone = false; const u = () => { if (!undone) { pushUndo(); undone = true; } };
  let got = 0;
  if (r.micTracks.length && commitTake(r, u)) got++;
  for (const i of r.instTracks) { if (await commitInst(r, i, u)) got++; }
  R = null;
  if (got) { saveAudio(); toast(r.tracks.length > 1 ? 'Recorded on ' + r.tracks.length + ' tracks' : 'Recorded on track ' + (r.tracks[0] + 1)); }
  else if (r.tracks.length) toast('Nothing recorded');
  updateView(false); drawAll(); refreshUI();
}
async function stopTransport(keepPos) {
  const pos = position();
  if (R) { S.pos = pos; await finishRecording(true); }
  stopSources();
  S.playing = false; S.pos = pos;
  refreshUI();
}
function resampleCh(d, from, to) {
  if (from === to) return d;
  const n = Math.round(d.length * to / from), o = new Float32Array(n), k = from / to;
  for (let i = 0; i < n; i++) { const x = i * k, a = Math.floor(x), f = x - a; o[i] = (d[a] || 0) * (1 - f) + (d[a + 1] || 0) * f; }
  return o;
}
// write a recorded take (mono samples) onto tracks, replacing only [inIdx, outIdx) of the timeline
function writeTake(idxs, take, base, inIdx, outIdx, sr, before) {
  const jMin = Math.max(0, inIdx - base, -base), jMax = Math.min(take.length, outIdx - base);
  if (jMax - jMin < 64) return false;
  if (before) before();
  const start = base + jMin, len = jMax - jMin, f = Math.max(1, Math.round(FADE * sr));
  for (const i of idxs) {
    const tr = S.tracks[i];
    const old = tr.ch ? tr.ch.map(d => resampleCh(d, tr.sr, sr)) : null;
    const nch = old ? old.length : 1, oldLen = old ? old[0].length : 0, newLen = Math.max(oldLen, start + len);
    const out = [];
    for (let c = 0; c < nch; c++) {
      const d = new Float32Array(newLen); if (old) d.set(old[c]);
      for (let k = 0; k < len; k++) {
        const w = Math.min(1, k / f, (len - 1 - k) / f), idx = start + k;
        d[idx] = (idx < oldLen ? old[c][idx] * (1 - w) : 0) + take[jMin + k] * w;
      }
      out.push(d);
    }
    tr.ch = out; tr.sr = sr; tr.ab = null;
  }
  return true;
}
function commitTake(r, before) {
  const take = new Float32Array(r.count); let o = 0;
  for (const c of r.chunks) { take.set(c, o); o += c.length; }
  if (!take.length) return false;
  const sr = r.sr, base = r.startSample - r.shiftS;    // timeline sample of take[0]
  const inIdx = Math.round(r.inPos * sr), outIdx = isFinite(r.outPos) ? Math.round(r.outPos * sr) : Infinity;
  if (S.set.autoLevel) autoLevel(take, Math.max(0, inIdx - base), Math.min(take.length, outIdx - base));
  return writeTake(r.micTracks, take, base, inIdx, outIdx, sr, before);
}
// Phone mics without automatic gain are quiet: lift the kept part of a take so its loudest peak sits near full scale.
// Never turns a take down, leaves silent takes alone, and stops at +24 dB so hiss doesn't become loud.
const AUTO_PEAK = 0.84, AUTO_MAX = 16;   // about -1.5 dBFS, +24 dB
function autoLevel(take, a, b) {
  let peak = 0;
  for (let k = a; k < b; k++) { const v = take[k] < 0 ? -take[k] : take[k]; if (v > peak) peak = v; }
  if (peak < 0.008) return;   // below about -42 dB it's only room noise: leave it alone
  const g = Math.min(AUTO_MAX, AUTO_PEAK / peak);
  if (g <= 1.05) return;
  for (let k = 0; k < take.length; k++) take[k] *= g;
}
// instruments are recorded as note events and rendered to sound when you stop (so the timing is exact)
async function commitInst(r, i, before) {
  const evs = r.ev[i] || [];
  if (!evs.some(e => e.k === 'on')) return false;
  const sr = r.sr, a = r.inPos, b = r.stopPos, len = b - a;
  if (len < 0.05) return false;
  const oc = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, Math.ceil(len * sr), sr);
  const offs = new Map(); evs.forEach(e => { if (e.k === 'off') offs.set(e.id, e.t); });
  for (const e of evs) {
    if (e.k !== 'on') continue;
    const when = e.t - a; if (when < 0 || when >= len) continue;
    const v = playVoice(oc, oc.destination, e.spec, when);
    if (v && v.release && !e.spec.free) { const o = offs.get(e.id); v.release(o !== undefined ? clamp(o - a, when, len) : len); }
  }
  const out = await oc.startRendering();
  const take = out.getChannelData(0).slice();
  return writeTake([i], take, Math.round(a * sr), Math.round(a * sr), Math.round(b * sr), sr, before);
}
async function seekTo(t) {
  t = clamp(t, 0, S.viewLen);
  const was = S.playing && !S.recording;
  if (S.playing) await stopTransport(true);
  S.pos = t;
  if (was) await startTransport(false);
  uiTime();
}
function skip(d) { seekTo(position() + d); }
async function togglePlay() {
  await ensureAudio();
  if (S.playing) { S.pos = position(); await stopTransport(true); } else await startTransport(false);
}
async function stopBtn() {
  if (S.playing) { await stopTransport(true); }
  else S.pos = 0;
  uiTime();
}
async function recBtn() {
  await ensureAudio();
  if (S.recording) { await stopTransport(true); return; }
  await startTransport(true);
}

// ---------------------------------------------------------------- undo
function snapshot() { return S.tracks.map(t => ({ ch: t.ch, sr: t.sr, p: { ...t.p } })); }
function pushUndo() { S.undo.push(snapshot()); if (S.undo.length > UNDO_MAX) S.undo.shift(); }
async function undo() {
  if (!S.undo.length) return;
  if (S.playing) await stopTransport(true);
  const snap = S.undo.pop();
  S.tracks.forEach((t, i) => { t.ch = snap[i].ch; t.sr = snap[i].sr; t.p = snap[i].p; t.ab = null; });
  applyAll(); updateView(false); drawAll(); refreshUI(); saveAudio(); toast('Undone');
}

// ---------------------------------------------------------------- bounce / export
async function renderMix(idxs, masterVol) {
  const c0 = ctx ? ctx.sampleRate : 48000;
  let len = 0, tail = 0;
  idxs.forEach(i => { const t = S.tracks[i]; len = Math.max(len, trackDur(t)); if (t.p.rev > 0 || t.p.echo > 0) tail = 2.5; });
  const oc = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, Math.max(1, Math.ceil((len + tail) * c0)), c0);
  const g = buildGraph(oc, oc.destination, masterVol, false);
  idxs.forEach(i => {
    const t = S.tracks[i]; if (!t.ch) return;
    applyParams(g.tracks[i], t.p, false, oc);
    const src = oc.createBufferSource(); src.buffer = makeAB(oc, t); src.connect(g.tracks[i].input); src.start(0);
  });
  return await oc.startRendering();
}
async function doBounce(srcs, dst, clear) {
  await ensureAudio();
  if (S.playing) await stopTransport(true);
  toast('Bouncing…');
  const out = await renderMix(srcs, 1);
  const L = out.getChannelData(0).slice(), Rr = out.getChannelData(1).slice();
  let last = L.length - 1; while (last > 0 && Math.abs(L[last]) < 1e-4 && Math.abs(Rr[last]) < 1e-4) last--;
  const n = Math.min(L.length, last + 1 + Math.round(0.05 * out.sampleRate));
  pushUndo();
  const d = S.tracks[dst];
  d.ch = [L.slice(0, n), Rr.slice(0, n)]; d.sr = out.sampleRate; d.ab = null; d.p = defaults();
  if (clear) srcs.forEach(i => { if (i !== dst) { const t = S.tracks[i]; t.ch = null; t.ab = null; t.p = defaults(); } });
  applyAll(); updateView(false); drawAll(); refreshUI(); saveAudio();
  toast('Bounced into track ' + (dst + 1));
}
function wavBlob(buf) {
  const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate, data = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); data.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVEfmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true);
  data.setUint16(22, ch, true); data.setUint32(24, sr, true); data.setUint32(28, sr * ch * 2, true); data.setUint16(32, ch * 2, true);
  data.setUint16(34, 16, true); w(36, 'data'); data.setUint32(40, n * ch * 2, true);
  const chs = []; for (let c = 0; c < ch; c++) chs.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = clamp(chs[c][i], -1, 1); data.setInt16(o, v < 0 ? v * 32768 : v * 32767, true); o += 2; }
  return new Blob([data], { type: 'audio/wav' });
}
async function exportWav() {
  await ensureAudio();
  const idx = S.tracks.map((t, i) => t.ch ? i : -1).filter(i => i >= 0);
  if (!idx.length) { toast('Nothing to save yet'); return; }
  toast('Saving…');
  const buf = await renderMix(idx, S.set.master);
  const a = document.createElement('a'); a.href = URL.createObjectURL(wavBlob(buf)); a.download = ((S.name || '4track').replace(/[^\w\- ]+/g, '') || '4track') + '.wav';
  document.body.appendChild(a); a.click(); a.remove();
}
