/* web/pixel/sound.js : sounds of the pixel view, all synthesized with WebAudio */
/*
 * Short sound effects for the pixel view. No sound file, no remote resource: every sound is a few oscillators and
 * filtered noise. Shares one scope with the other web/pixel files: the public names are SOUND, soundInit, soundSetOn
 * and soundPlay, every other top-level name wears `snd`. Declares only, nothing runs at load.
 *
 * Rules:
 *  - The AudioContext is created (or resumed) by the first pointerdown or keydown, as browsers require a gesture.
 *    Before that, or with the sound off, or without AudioContext at all, soundPlay does nothing and never throws.
 *  - The setting lives in localStorage 'bureau.son' ('0' = off, anything else or nothing = on).
 *  - Master volume is low (0.25). Each name has a minimal interval between two plays and at most 8 sounds
 *    overlap; beyond that the call is ignored. Time is the clock of the AudioContext.
 *  - The context is suspended while the page is hidden and resumed when it comes back.
 */

const SOUND = { on: true, ready: false };

const sndKey = 'bureau.son';
const sndMasterGain = 0.25;
const sndMaxVoices = 8;
const sndGap = { step: 90, type: 90, alarm: 400 };   // minimal ms between two plays of a name, default below
const sndGapDefault = 150;

let sndCtx = null;
let sndMaster = null;
let sndNoiseBuf = null;
let sndBound = false;
let sndLast = {};                        // name -> ctx time (ms) of the last accepted play
let sndEnds = [];                        // end time (s) of each sound still playing

function sndStore() {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch (e) { return null; }
}

function sndCtor() {
  try {
    if (typeof window === 'undefined') return null;
    return window.AudioContext || window.webkitAudioContext || null;
  } catch (e) { return null; }
}

/** Creates the context on first use, resumes it when suspended. Called from a user gesture. */
function sndWake() {
  try {
    if (!sndCtx) {
      const Ctor = sndCtor();
      if (!Ctor) return;
      sndCtx = new Ctor();
      sndMaster = sndCtx.createGain();
      sndMaster.gain.value = sndMasterGain;
      sndMaster.connect(sndCtx.destination);
      SOUND.ready = true;
    }
    if (sndCtx.state === 'suspended' && !(typeof document !== 'undefined' && document.hidden)) sndCtx.resume();
  } catch (e) { /* no audio, stay silent */ }
}

function sndOnVisibility() {
  if (!sndCtx) return;
  try {
    if (document.hidden) { if (sndCtx.state === 'running') sndCtx.suspend(); }
    else if (sndCtx.state === 'suspended') sndCtx.resume();
  } catch (e) { /* ignore */ }
}

function soundInit() {
  const store = sndStore();
  let saved = null;
  try { saved = store ? store.getItem(sndKey) : null; } catch (e) { saved = null; }
  SOUND.on = saved !== '0';
  if (sndBound || typeof document === 'undefined') return SOUND;
  sndBound = true;
  document.addEventListener('pointerdown', sndWake);
  document.addEventListener('keydown', sndWake);
  document.addEventListener('visibilitychange', sndOnVisibility);
  return SOUND;
}

function soundSetOn(on) {
  SOUND.on = !!on;
  const store = sndStore();
  try { if (store) store.setItem(sndKey, SOUND.on ? '1' : '0'); } catch (e) { /* storage refused */ }
  return SOUND;
}

/** One second of white noise, built once. */
function sndNoise() {
  if (!sndNoiseBuf) {
    const len = Math.max(1, Math.floor(sndCtx.sampleRate || 44100));
    sndNoiseBuf = sndCtx.createBuffer(1, len, sndCtx.sampleRate || 44100);
    const data = sndNoiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }
  return sndNoiseBuf;
}

/** Soft envelope: quick attack to `vol`, exponential fall to silence at t + dur. */
function sndEnv(g, t, dur, vol, attack) {
  const a = attack === undefined ? 0.005 : attack;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}

/** A tone at time t; the pitch glides to `to` when given. Returns its end time. */
function sndTone(out, t, freq, dur, type, vol, to) {
  const osc = sndCtx.createOscillator();
  const g = sndCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  sndEnv(g, t, dur, vol);
  osc.connect(g);
  g.connect(out);
  osc.start(t);
  osc.stop(t + dur + 0.02);
  return t + dur + 0.02;
}

/** A burst of filtered noise at time t; the filter sweeps to `to` when given. Returns its end time. */
function sndHiss(out, t, dur, kind, freq, vol, to, q) {
  const src = sndCtx.createBufferSource();
  const filter = sndCtx.createBiquadFilter();
  const g = sndCtx.createGain();
  src.buffer = sndNoise();
  src.loop = true;
  filter.type = kind;
  filter.frequency.setValueAtTime(freq, t);
  if (to) filter.frequency.exponentialRampToValueAtTime(to, t + dur);
  if (q) filter.Q.value = q;
  sndEnv(g, t, dur, vol, Math.min(0.01, dur / 3));
  src.connect(filter);
  filter.connect(g);
  g.connect(out);
  src.start(t);
  src.stop(t + dur + 0.02);
  return t + dur + 0.02;
}

/** Each recipe builds its sources into `out` starting at t and returns the time its last source ends. */
const sndRecipes = {
  pop: (o, t) => sndTone(o, t, 520, 0.09, 'sine', 0.7, 900),
  ding: (o, t) => Math.max(sndTone(o, t, 988, 0.18, 'triangle', 0.6), sndTone(o, t + 0.12, 1319, 0.3, 'triangle', 0.6)),
  chime: (o, t) => Math.max(
    sndTone(o, t, 523, 0.3, 'sine', 0.45), sndTone(o, t + 0.14, 659, 0.3, 'sine', 0.45), sndTone(o, t + 0.28, 784, 0.45, 'sine', 0.45)),
  step: (o, t) => sndHiss(o, t, 0.05, 'lowpass', 500, 0.18),
  type: (o, t) => sndHiss(o, t, 0.025, 'highpass', 2500, 0.12),
  hammer: (o, t) => Math.max(sndHiss(o, t, 0.06, 'bandpass', 1400, 0.8, 0, 1.2), sndTone(o, t, 190, 0.12, 'sine', 0.8, 60)),
  drill: (o, t) => {
    // A rough saw whose pitch wobbles through a low-frequency oscillator, over a thin hiss.
    const osc = sndCtx.createOscillator();
    const lfo = sndCtx.createOscillator();
    const depth = sndCtx.createGain();
    const g = sndCtx.createGain();
    const dur = 0.4;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(130, t);
    lfo.type = 'square';
    lfo.frequency.setValueAtTime(34, t);
    depth.gain.value = 18;
    lfo.connect(depth);
    depth.connect(osc.frequency);
    sndEnv(g, t, dur, 0.35, 0.03);
    osc.connect(g);
    g.connect(o);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + dur + 0.02);
    lfo.stop(t + dur + 0.02);
    return Math.max(t + dur + 0.02, sndHiss(o, t, dur, 'highpass', 3000, 0.1));
  },
  paper: (o, t) => sndHiss(o, t, 0.18, 'bandpass', 2200, 0.5, 4200, 0.8),
  door: (o, t) => Math.max(sndHiss(o, t, 0.28, 'lowpass', 260, 0.7, 120), sndTone(o, t, 75, 0.22, 'sine', 0.6, 50)),
  done: (o, t) => Math.max(sndTone(o, t, 659, 0.22, 'sine', 0.5), sndTone(o, t + 0.13, 494, 0.38, 'sine', 0.5)),
  error: (o, t) => {
    const end = sndTone(o, t, 85, 0.28, 'sawtooth', 0.5, 70);
    return Math.max(end, sndTone(o, t, 128, 0.28, 'square', 0.18, 105));
  },
  click: (o, t) => sndTone(o, t, 1500, 0.02, 'square', 0.25, 900),
  // small events of office life (incidents.js)
  alarm: (o, t) => Math.max(sndTone(o, t, 880, 0.17, 'square', 0.18), sndTone(o, t + 0.2, 660, 0.17, 'square', 0.18)),
  hiss: (o, t) => sndHiss(o, t, 0.5, 'highpass', 3500, 0.35, 6000),
  splat: (o, t) => Math.max(sndHiss(o, t, 0.12, 'lowpass', 700, 0.5, 200), sndTone(o, t, 160, 0.1, 'sine', 0.4, 70)),
  coo: (o, t) => Math.max(sndTone(o, t, 420, 0.12, 'sine', 0.35, 330), sndTone(o, t + 0.14, 390, 0.14, 'sine', 0.35, 300)),
  flap: (o, t) => sndHiss(o, t, 0.18, 'bandpass', 1800, 0.3, 900, 0.8),
  clap: (o, t) => {
    // Applause: short bursts of band-passed noise, a little irregular, fading over a second and a half.
    let end = t;
    for (let i = 0; i < 18; i++) end = Math.max(end, sndHiss(o, t + i * 0.085 + ((i * 7) % 5) * 0.011, 0.03, 'bandpass', 1500 + ((i * 13) % 7) * 170, 0.42 - i * 0.017, 0, 1.6));
    return end;
  },
  laugh: (o, t) => Math.max(sndTone(o, t, 560, 0.07, 'triangle', 0.4, 470), sndTone(o, t + 0.12, 540, 0.07, 'triangle', 0.4, 450), sndTone(o, t + 0.24, 520, 0.09, 'triangle', 0.4, 420)),
  boing: (o, t) => sndTone(o, t, 260, 0.22, 'sine', 0.55, 720),
  party: (o, t) => Math.max(sndTone(o, t, 523, 0.14, 'triangle', 0.4), sndTone(o, t + 0.12, 659, 0.14, 'triangle', 0.4), sndTone(o, t + 0.24, 784, 0.14, 'triangle', 0.4), sndTone(o, t + 0.36, 1047, 0.3, 'triangle', 0.45)),
  // the office cat (cat.js): a meow that rises then falls, a purr (a low buzz over a soft rumble)
  meow: (o, t) => Math.max(sndTone(o, t, 540, 0.1, 'triangle', 0.32, 860), sndTone(o, t + 0.1, 860, 0.24, 'triangle', 0.3, 430)),
  purr: (o, t) => Math.max(sndTone(o, t, 26, 0.9, 'sawtooth', 0.2), sndHiss(o, t, 0.9, 'lowpass', 180, 0.3, 120)),
};

function soundPlay(name, opts) {
  if (!SOUND.on || !sndCtx || !sndMaster) return;
  const recipe = Object.prototype.hasOwnProperty.call(sndRecipes, name) ? sndRecipes[name] : null;
  if (!recipe) return;
  try {
    if (sndCtx.state === 'suspended') return;
    const now = sndCtx.currentTime;
    const gap = (sndGap[name] || sndGapDefault) / 1000;
    if (sndLast[name] !== undefined && now - sndLast[name] < gap) return;
    sndEnds = sndEnds.filter((e) => e > now);
    if (sndEnds.length >= sndMaxVoices) return;
    const o = opts || {};
    const gain = typeof o.gain === 'number' ? Math.min(1, Math.max(0, o.gain)) : 1;
    const pan = typeof o.pan === 'number' ? Math.min(1, Math.max(-1, o.pan)) : 0;
    const bus = sndCtx.createGain();
    bus.gain.value = gain;
    if (pan !== 0 && typeof sndCtx.createStereoPanner === 'function') {
      const p = sndCtx.createStereoPanner();
      p.pan.value = pan;
      bus.connect(p);
      p.connect(sndMaster);
    } else {
      bus.connect(sndMaster);
    }
    sndLast[name] = now;
    sndEnds.push(recipe(bus, now + 0.005));
  } catch (e) { /* a failing sound must never break the view */ }
}

/**
 * A sound of the scene: plays `name` only when the floor view shows that floor, panned by where it happens.
 * fl is a Floor (floor.js), planX a plan x of that floor; opts as soundPlay (gain only, the pan is worked out here).
 * Reads NAV and floorCam (nav.js, engine.js) at call time; silent in the advanced view.
 */
function soundAt(name, fl, planX, opts) {
  try {
    if (!SOUND.on || !fl || typeof NAV === 'undefined' || NAV.mode !== 'floor' || typeof floorCam === 'undefined') return;
    const cam = floorCam, top = fl.y + (fl.dy || 0);
    if (top + BLOCK < cam.y || top > cam.y + cam.bh) return;
    const sx = STAIRS_W + (Number.isFinite(planX) ? planX : 0) - cam.x;
    if (sx < -40 || sx > cam.bw + 40) return;
    const pan = Math.max(-0.8, Math.min(0.8, (sx / Math.max(1, cam.bw)) * 2 - 1));
    soundPlay(name, { gain: opts && Number.isFinite(opts.gain) ? opts.gain : 1, pan });
  } catch (e) { /* never break the frame for a sound */ }
}
