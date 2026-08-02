/**
 * Procedural audio engine.
 *
 * Everything is synthesised at runtime — no audio files ship with the app.
 * Two halves: a sample-free SFX bank, and a lookahead-scheduled chiptune
 * sequencer that generates its melodies from a seeded RNG so each loop varies
 * without ever needing a recorded track.
 */

import { state } from './store.js';
import { mulberry32, clamp } from './util.js';

let ctx = null;
let master = null;
let musicBus = null;
let sfxBus = null;
let compressor = null;
let noiseBuffer = null;
let unlocked = false;

/* ------------------------------------------------------------------ *
 * Graph setup                                                         *
 * ------------------------------------------------------------------ */

export function initAudio() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC({ latencyHint: 'interactive' });

  compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 22;
  compressor.ratio.value = 8;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.22;

  master = ctx.createGain();
  musicBus = ctx.createGain();
  sfxBus = ctx.createGain();

  musicBus.connect(master);
  sfxBus.connect(master);
  master.connect(compressor);
  compressor.connect(ctx.destination);

  noiseBuffer = makeNoiseBuffer();
  applyVolumes();
  return ctx;
}

function makeNoiseBuffer() {
  const len = ctx.sampleRate * 1.2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

export function applyVolumes() {
  if (!ctx) return;
  const s = state.settings;
  const now = ctx.currentTime;
  master.gain.setTargetAtTime(clamp(s.masterVolume ?? 0.8, 0, 1), now, 0.05);
  musicBus.gain.setTargetAtTime(clamp(s.musicVolume ?? 0.45, 0, 1) * 0.55, now, 0.05);
  sfxBus.gain.setTargetAtTime(clamp(s.sfxVolume ?? 0.75, 0, 1) * 0.9, now, 0.05);
}

/** Browsers require a gesture before audio starts; call this from any input. */
export function unlockAudio() {
  if (unlocked) return;
  initAudio();
  if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume();
  unlocked = true;
}

export const audioReady = () => !!ctx && ctx.state === 'running';

/* ------------------------------------------------------------------ *
 * Voice primitives                                                    *
 * ------------------------------------------------------------------ */

function env(gain, t, { attack = 0.005, decay = 0.12, peak = 1, sustain = 0, hold = 0, release = 0.05 }) {
  gain.gain.cancelScheduledValues(t);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
  const decayEnd = t + attack + decay;
  gain.gain.exponentialRampToValueAtTime(Math.max(sustain * peak, 0.0001), decayEnd);
  const end = decayEnd + hold + release;
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  return end;
}

function tone({
  freq = 440, type = 'square', at = 0, dur = 0.15, gain = 0.3, bus = sfxBus,
  slide = 0, detune = 0, attack = 0.005, decay, sustain = 0, pan = 0, vibrato = 0,
}) {
  if (!ctx) return 0;
  const t = at || ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(freq * slide, 20), t + dur);
  if (detune) osc.detune.setValueAtTime(detune, t);

  if (vibrato) {
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 6.2;
    lfoGain.gain.value = vibrato;
    lfo.connect(lfoGain).connect(osc.frequency);
    lfo.start(t);
    lfo.stop(t + dur + 0.1);
  }

  let node = g;
  if (pan && state.settings.spatialAudio !== false) {
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    g.connect(p);
    node = p;
  }
  node.connect(bus || sfxBus);
  osc.connect(g);

  const end = env(g, t, { attack, decay: decay ?? dur * 0.6, peak: gain, sustain, hold: dur * 0.2 });
  osc.start(t);
  osc.stop(end + 0.02);
  return end;
}

function noise({ at = 0, dur = 0.2, gain = 0.3, filter = 1800, type = 'lowpass', q = 1, bus = sfxBus, sweep = 0, pan = 0 }) {
  if (!ctx) return 0;
  const t = at || ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(filter, t);
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(filter * sweep, 60), t + dur);
  f.Q.value = q;
  const g = ctx.createGain();

  let node = g;
  if (pan && state.settings.spatialAudio !== false) {
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    g.connect(p);
    node = p;
  }
  node.connect(bus || sfxBus);
  src.connect(f).connect(g);

  const end = env(g, t, { attack: 0.002, decay: dur, peak: gain });
  src.start(t);
  src.stop(end + 0.02);
  return end;
}

/* ------------------------------------------------------------------ *
 * SFX bank                                                            *
 * ------------------------------------------------------------------ */

const SFX = {
  hover: () => tone({ freq: 880, type: 'sine', dur: 0.06, gain: 0.06 }),
  click: () => { tone({ freq: 660, type: 'square', dur: 0.05, gain: 0.13 }); tone({ freq: 1320, type: 'square', dur: 0.04, gain: 0.06, at: ctx.currentTime + 0.02 }); },
  confirm: () => { const t = ctx.currentTime; tone({ freq: 523, dur: 0.09, gain: 0.16, at: t }); tone({ freq: 784, dur: 0.14, gain: 0.16, at: t + 0.07 }); },
  back: () => { const t = ctx.currentTime; tone({ freq: 440, dur: 0.08, gain: 0.12, at: t }); tone({ freq: 294, dur: 0.12, gain: 0.12, at: t + 0.06 }); },
  error: () => { tone({ freq: 180, type: 'sawtooth', dur: 0.22, gain: 0.18, slide: 0.6 }); },
  toggle: () => tone({ freq: 1000, type: 'triangle', dur: 0.05, gain: 0.1 }),

  coin: () => { const t = ctx.currentTime; tone({ freq: 988, dur: 0.06, gain: 0.14, at: t }); tone({ freq: 1319, dur: 0.16, gain: 0.14, at: t + 0.05 }); },
  gem: () => { const t = ctx.currentTime; [1047, 1319, 1568, 2093].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.12, gain: 0.11, at: t + i * 0.045 })); },
  powerup: () => { const t = ctx.currentTime; for (let i = 0; i < 7; i++) tone({ freq: 330 * 2 ** (i / 6), type: 'square', dur: 0.07, gain: 0.1, at: t + i * 0.035 }); },
  eat: () => tone({ freq: 620, type: 'square', dur: 0.07, gain: 0.15, slide: 1.6 }),
  blip: () => tone({ freq: 1100, type: 'square', dur: 0.04, gain: 0.09 }),
  tick: () => tone({ freq: 1600, type: 'sine', dur: 0.03, gain: 0.07 }),

  jump: () => tone({ freq: 300, type: 'square', dur: 0.16, gain: 0.16, slide: 2.4 }),
  bounce: () => tone({ freq: 420, type: 'triangle', dur: 0.1, gain: 0.15, slide: 1.5 }),
  laser: () => tone({ freq: 1400, type: 'sawtooth', dur: 0.14, gain: 0.11, slide: 0.18 }),
  missile: () => { noise({ dur: 0.3, gain: 0.09, filter: 900, sweep: 2.5 }); tone({ freq: 180, type: 'sawtooth', dur: 0.3, gain: 0.08, slide: 2 }); },
  hit: () => { noise({ dur: 0.12, gain: 0.2, filter: 2600, sweep: 0.25 }); tone({ freq: 160, type: 'square', dur: 0.1, gain: 0.14, slide: 0.5 }); },
  explosion: () => { noise({ dur: 0.65, gain: 0.34, filter: 1400, sweep: 0.08 }); tone({ freq: 90, type: 'sawtooth', dur: 0.5, gain: 0.2, slide: 0.35 }); },
  bigExplosion: () => { noise({ dur: 1.1, gain: 0.4, filter: 900, sweep: 0.05 }); tone({ freq: 60, type: 'sine', dur: 0.9, gain: 0.3, slide: 0.4 }); },
  hurt: () => { tone({ freq: 220, type: 'sawtooth', dur: 0.22, gain: 0.2, slide: 0.45 }); noise({ dur: 0.14, gain: 0.12, filter: 1200 }); },
  death: () => { const t = ctx.currentTime; [440, 349, 262, 196].forEach((f, i) => tone({ freq: f, type: 'square', dur: 0.2, gain: 0.16, at: t + i * 0.13 })); },
  gameover: () => { const t = ctx.currentTime; [392, 330, 262, 196, 131].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.34, gain: 0.16, at: t + i * 0.17 })); },

  levelup: () => { const t = ctx.currentTime; [523, 659, 784, 1047, 1319].forEach((f, i) => { tone({ freq: f, type: 'square', dur: 0.2, gain: 0.14, at: t + i * 0.08 }); tone({ freq: f * 1.5, type: 'triangle', dur: 0.2, gain: 0.06, at: t + i * 0.08 }); }); },
  achievement: () => { const t = ctx.currentTime; [659, 880, 1047, 1319, 1760].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.3, gain: 0.13, at: t + i * 0.07 })); },
  win: () => { const t = ctx.currentTime; [523, 523, 523, 659, 587, 659, 784].forEach((f, i) => tone({ freq: f, type: 'square', dur: 0.16, gain: 0.15, at: t + i * 0.11 })); },
  unlock: () => { const t = ctx.currentTime; [440, 554, 659, 880].forEach((f, i) => tone({ freq: f, type: 'sine', dur: 0.28, gain: 0.12, at: t + i * 0.06 })); },

  whoosh: () => noise({ dur: 0.3, gain: 0.13, filter: 480, sweep: 5, type: 'bandpass', q: 1.4 }),
  spin: () => { const t = ctx.currentTime; for (let i = 0; i < 22; i++) tone({ freq: 600 + i * 22, type: 'square', dur: 0.05, gain: 0.07, at: t + i * 0.055 }); },
  reveal: () => tone({ freq: 700, type: 'sine', dur: 0.3, gain: 0.1, slide: 1.7, vibrato: 12 }),
  step: () => noise({ dur: 0.05, gain: 0.06, filter: 620 }),
  slice: () => noise({ dur: 0.14, gain: 0.16, filter: 3200, sweep: 0.3, type: 'bandpass', q: 2 }),
  splat: () => { noise({ dur: 0.22, gain: 0.16, filter: 700, sweep: 0.4 }); tone({ freq: 120, type: 'sine', dur: 0.18, gain: 0.12, slide: 0.6 }); },
  type: () => tone({ freq: 1500 + Math.random() * 400, type: 'square', dur: 0.025, gain: 0.055 }),
  wrong: () => tone({ freq: 140, type: 'square', dur: 0.16, gain: 0.14 }),
  boss: () => { const t = ctx.currentTime; [98, 98, 116, 98].forEach((f, i) => { tone({ freq: f, type: 'sawtooth', dur: 0.36, gain: 0.2, at: t + i * 0.24 }); }); noise({ dur: 1.4, gain: 0.08, filter: 300 }); },
  thunder: () => { noise({ dur: 1.6, gain: 0.26, filter: 420, sweep: 0.12 }); tone({ freq: 48, type: 'sine', dur: 1.3, gain: 0.2 }); },
};

/** Play a named effect. `opts.pan` (-1..1) and `opts.rate` shift it in space/pitch. */
export function sfx(name, opts = {}) {
  if (!ctx) initAudio();
  if (!ctx || ctx.state !== 'running') return;
  if ((state.settings.sfxVolume ?? 0.75) <= 0) return;
  const fn = SFX[name];
  if (!fn) return;
  try {
    fn(opts);
  } catch (err) {
    console.warn('[audio] sfx failed', name, err);
  }
}

/** Rising pitch by combo index — used for streaks everywhere. */
export function comboTone(step) {
  if (!ctx || ctx.state !== 'running') return;
  const n = clamp(step, 0, 24);
  tone({ freq: 440 * 2 ** (n / 12), type: 'square', dur: 0.09, gain: 0.13 });
}

/* ------------------------------------------------------------------ *
 * Music — lookahead chiptune sequencer                                *
 * ------------------------------------------------------------------ */

const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  pentaMinor: [0, 3, 5, 7, 10],
  pentaMajor: [0, 2, 4, 7, 9],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
};

export const TRACKS = {
  'neon-drive':    { name: 'Neon Drive',      bpm: 124, root: 45, scale: 'minor',      prog: [0, -3, -5, -7], lead: 'square',   bass: 'sawtooth', drums: true,  swing: 0 },
  'retro-quest':   { name: 'Retro Quest',     bpm: 108, root: 48, scale: 'major',      prog: [0, 5, 7, 5],    lead: 'square',   bass: 'triangle', drums: true,  swing: 0.08 },
  'midnight-run':  { name: 'Midnight Run',    bpm: 138, root: 43, scale: 'dorian',     prog: [0, 3, -2, 5],   lead: 'sawtooth', bass: 'sawtooth', drums: true,  swing: 0 },
  'boss-battle':   { name: 'Boss Battle',     bpm: 152, root: 40, scale: 'phrygian',   prog: [0, 1, 0, -2],   lead: 'sawtooth', bass: 'square',   drums: true,  swing: 0 },
  'chill-zen':     { name: 'Chill Zen',       bpm: 76,  root: 50, scale: 'pentaMajor', prog: [0, 4, 2, -3],   lead: 'sine',     bass: 'sine',     drums: false, swing: 0.1 },
  'space-drift':   { name: 'Space Drift',     bpm: 92,  root: 41, scale: 'minor',      prog: [0, -4, 2, -2],  lead: 'triangle', bass: 'sine',     drums: false, swing: 0 },
  'pumpkin-waltz': { name: 'Pumpkin Waltz',   bpm: 116, root: 44, scale: 'phrygian',   prog: [0, -1, -3, -1], lead: 'triangle', bass: 'sawtooth', drums: true,  swing: 0.12 },
  'frost-bells':   { name: 'Frost Bells',     bpm: 100, root: 52, scale: 'major',      prog: [0, 5, 9, 7],    lead: 'sine',     bass: 'triangle', drums: true,  swing: 0.06 },
  'arcade-fever':  { name: 'Arcade Fever',    bpm: 146, root: 47, scale: 'pentaMinor', prog: [0, 5, 3, 7],    lead: 'square',   bass: 'square',   drums: true,  swing: 0 },
};

const midiToFreq = (n) => 440 * 2 ** ((n - 69) / 12);

let music = {
  playing: false,
  trackId: null,
  timer: null,
  step: 0,
  nextTime: 0,
  rng: mulberry32(1),
  bar: 0,
  intensity: 1,
  melody: [],
};

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.16;

export function playMusic(trackId, { restart = false, intensity = 1 } = {}) {
  if (!ctx) initAudio();
  if (!ctx) return;
  const id = TRACKS[trackId] ? trackId : 'neon-drive';
  music.intensity = intensity;
  if (music.playing && music.trackId === id && !restart) return;

  stopMusic();
  music.trackId = id;
  music.playing = true;
  music.step = 0;
  music.bar = 0;
  music.rng = mulberry32((Date.now() & 0xffff) ^ id.length * 977);
  music.melody = [];
  music.nextTime = ctx.currentTime + 0.08;
  music.timer = setInterval(scheduler, LOOKAHEAD_MS);
}

export function stopMusic() {
  if (music.timer) clearInterval(music.timer);
  music.timer = null;
  music.playing = false;
}

/** 0..1 — raises drum/lead density during intense gameplay. */
export function setMusicIntensity(v) {
  music.intensity = clamp(v, 0, 1.5);
}

export const currentTrack = () => music.trackId;

function scheduler() {
  if (!music.playing || !ctx) return;
  if (ctx.state !== 'running') return;
  const track = TRACKS[music.trackId];
  const stepDur = 60 / track.bpm / 4;

  while (music.nextTime < ctx.currentTime + SCHEDULE_AHEAD) {
    scheduleStep(track, music.step, music.nextTime, stepDur);
    const swing = track.swing && music.step % 2 === 1 ? stepDur * track.swing : 0;
    music.nextTime += stepDur + swing - (track.swing && music.step % 2 === 0 ? 0 : 0);
    music.step++;
    if (music.step % 16 === 0) {
      music.bar++;
      music.melody = [];
    }
  }
}

function scheduleStep(track, step, time, stepDur) {
  const s = step % 16;
  const barIndex = Math.floor(step / 16) % track.prog.length;
  const chordRoot = track.root + track.prog[barIndex];
  const scale = SCALES[track.scale];
  const intensity = music.intensity;

  // Bass — root on the downbeat, fifth on the "and" of 3.
  if (s === 0 || s === 6 || s === 10) {
    const note = s === 6 ? chordRoot + 7 : chordRoot;
    tone({
      freq: midiToFreq(note - 12), type: track.bass, at: time,
      dur: stepDur * (s === 0 ? 3 : 1.6), gain: 0.16, bus: musicBus, sustain: 0.5, decay: stepDur,
    });
  }

  // Chord pad every half bar.
  if (s === 0 || s === 8) {
    [0, 3, 7].forEach((iv, i) => {
      tone({
        freq: midiToFreq(chordRoot + iv), type: 'triangle', at: time + i * 0.008,
        dur: stepDur * 7, gain: 0.045, bus: musicBus, attack: 0.05, sustain: 0.6, decay: stepDur * 3,
      });
    });
  }

  // Arpeggio — 16ths, alternating direction each bar.
  if (intensity > 0.35) {
    const up = music.bar % 2 === 0;
    const idx = up ? s % scale.length : (scale.length - 1) - (s % scale.length);
    tone({
      freq: midiToFreq(chordRoot + scale[idx] + 12), type: 'square', at: time,
      dur: stepDur * 0.8, gain: 0.035 * intensity, bus: musicBus, pan: up ? -0.25 : 0.25,
    });
  }

  // Lead melody — generated once per bar, then replayed across its 16 steps.
  if (music.melody.length === 0) {
    for (let i = 0; i < 16; i++) {
      const r = music.rng();
      music.melody[i] = r < 0.42 ? null : scale[(music.rng() * scale.length) | 0] + (r > 0.88 ? 12 : 0);
    }
  }
  const leadNote = music.melody[s];
  if (leadNote !== null && leadNote !== undefined && intensity > 0.5) {
    tone({
      freq: midiToFreq(chordRoot + leadNote + 24), type: track.lead, at: time,
      dur: stepDur * 1.6, gain: 0.05 * intensity, bus: musicBus, vibrato: 4,
    });
  }

  // Drums.
  if (track.drums) {
    if (s % 8 === 0) {
      tone({ freq: 120, type: 'sine', at: time, dur: 0.16, gain: 0.22 * intensity, slide: 0.35, bus: musicBus });
    }
    if (s === 4 || s === 12) {
      noise({ at: time, dur: 0.13, gain: 0.11 * intensity, filter: 2400, bus: musicBus });
    }
    if (s % 2 === 0 && intensity > 0.6) {
      noise({ at: time, dur: 0.035, gain: 0.035 * intensity, filter: 8000, type: 'highpass', bus: musicBus });
    }
  }
}

/** Duck the music briefly — used for big in-game moments. */
export function duckMusic(amount = 0.4, ms = 700) {
  if (!ctx || !musicBus) return;
  const now = ctx.currentTime;
  const target = clamp(state.settings.musicVolume ?? 0.45, 0, 1) * 0.55;
  musicBus.gain.cancelScheduledValues(now);
  musicBus.gain.setValueAtTime(musicBus.gain.value, now);
  musicBus.gain.linearRampToValueAtTime(target * (1 - amount), now + 0.06);
  musicBus.gain.linearRampToValueAtTime(target, now + ms / 1000);
}

/* ------------------------------------------------------------------ *
 * Custom music (user files, "custom music support")                   *
 * ------------------------------------------------------------------ */

let customEl = null;

export async function playCustomFile(file) {
  initAudio();
  stopMusic();
  if (customEl) { customEl.pause(); URL.revokeObjectURL(customEl.src); }
  customEl = new Audio(URL.createObjectURL(file));
  customEl.loop = true;
  customEl.volume = clamp((state.settings.musicVolume ?? 0.45) * (state.settings.masterVolume ?? 0.8), 0, 1);
  await customEl.play().catch(() => {});
  return customEl;
}

export function stopCustom() {
  if (!customEl) return;
  customEl.pause();
  URL.revokeObjectURL(customEl.src);
  customEl = null;
}

export const hasCustomMusic = () => !!customEl;
