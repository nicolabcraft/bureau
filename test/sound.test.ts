import { beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const source = readFileSync(join(root, 'web', 'pixel', 'sound.js'), 'utf8');

const PUBLIC = ['SOUND', 'soundInit', 'soundSetOn', 'soundPlay', 'soundAt'];
const NAMES = ['pop', 'ding', 'chime', 'step', 'type', 'hammer', 'drill', 'paper', 'door', 'done', 'error', 'click'];

type Counts = { osc: number; buf: number; ctxs: number; resumes: number; suspends: number };
type Env = {
  api: any;
  counts: Counts;
  store: Map<string, string>;
  doc: { hidden: boolean; listeners: Record<string, (() => void)[]>; fire(type: string): void };
  clock: { t: number };
  ctx(): any;
};

function param() {
  const p: any = { value: 0 };
  p.setValueAtTime = (v: number) => { p.value = v; };
  p.linearRampToValueAtTime = () => {};
  p.exponentialRampToValueAtTime = () => {};
  return p;
}
function node(extra: object = {}) {
  return { connect() {}, disconnect() {}, ...extra };
}

/** Runs sound.js in its own scope against a fake browser. `withAudio: false` leaves AudioContext undefined. */
function load(opts: { withAudio?: boolean; saved?: string } = {}): Env {
  const withAudio = opts.withAudio ?? true;
  const counts: Counts = { osc: 0, buf: 0, ctxs: 0, resumes: 0, suspends: 0 };
  const clock = { t: 0 };
  let lastCtx: any = null;
  class FakeAudioContext {
    state = 'suspended';
    sampleRate = 8000;
    destination = node();
    constructor() { counts.ctxs++; lastCtx = this; }
    get currentTime() { return clock.t; }
    resume() { counts.resumes++; this.state = 'running'; return Promise.resolve(); }
    suspend() { counts.suspends++; this.state = 'suspended'; return Promise.resolve(); }
    createGain() { return node({ gain: param() }); }
    createOscillator() { counts.osc++; return node({ type: '', frequency: param(), start() {}, stop() {} }); }
    createBiquadFilter() { return node({ type: '', frequency: param(), Q: param() }); }
    createBufferSource() { counts.buf++; return node({ buffer: null, loop: false, start() {}, stop() {} }); }
    createBuffer(_c: number, len: number) { return { getChannelData: () => new Float32Array(len) }; }
    createStereoPanner() { return node({ pan: param() }); }
  }
  const store = new Map<string, string>();
  if (opts.saved !== undefined) store.set('bureau.son', opts.saved);
  const localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
  };
  const doc = {
    hidden: false,
    listeners: {} as Record<string, (() => void)[]>,
    addEventListener(type: string, fn: () => void) { (doc.listeners[type] ??= []).push(fn); },
    fire(type: string) { for (const fn of doc.listeners[type] ?? []) fn(); },
  };
  const win: any = withAudio ? { AudioContext: FakeAudioContext } : {};
  const code = `'use strict';\n${source}\nreturn { SOUND, soundInit, soundSetOn, soundPlay };`;
  const api = new Function('window', 'document', 'localStorage', code)(win, doc, localStorage);
  return { api, counts, store, doc, clock, ctx: () => lastCtx };
}

function sources(c: Counts) { return c.osc + c.buf; }

describe('setting', () => {
  test('is on by default', () => {
    const e = load();
    e.api.soundInit();
    expect(e.api.SOUND.on).toBe(true);
    expect(e.api.SOUND.ready).toBe(false);
  });

  test("'0' in localStorage means off, anything else means on", () => {
    const off = load({ saved: '0' });
    off.api.soundInit();
    expect(off.api.SOUND.on).toBe(false);
    const on = load({ saved: '1' });
    on.api.soundInit();
    expect(on.api.SOUND.on).toBe(true);
  });

  test('soundSetOn stores the choice and returns the state', () => {
    const e = load();
    e.api.soundInit();
    expect(e.api.soundSetOn(false).on).toBe(false);
    expect(e.store.get('bureau.son')).toBe('0');
    expect(e.api.soundSetOn(true).on).toBe(true);
    expect(e.store.get('bureau.son')).toBe('1');
  });
});

describe('gesture and visibility', () => {
  test('nothing runs at load and no context exists before a gesture', () => {
    const e = load();
    expect(Object.keys(e.doc.listeners)).toEqual([]);
    e.api.soundInit();
    expect(e.counts.ctxs).toBe(0);
  });

  test('soundInit listens once even when called twice', () => {
    const e = load();
    e.api.soundInit();
    e.api.soundInit();
    expect(e.doc.listeners['pointerdown']?.length).toBe(1);
    expect(e.doc.listeners['keydown']?.length).toBe(1);
  });

  test('pointerdown or keydown creates the context once and resumes it', () => {
    const e = load();
    e.api.soundInit();
    e.doc.fire('pointerdown');
    e.doc.fire('keydown');
    expect(e.counts.ctxs).toBe(1);
    expect(e.api.SOUND.ready).toBe(true);
    expect(e.ctx().state).toBe('running');
  });

  test('the context is suspended when the page is hidden and resumed on return', () => {
    const e = load();
    e.api.soundInit();
    e.doc.fire('pointerdown');
    e.doc.hidden = true;
    e.doc.fire('visibilitychange');
    expect(e.ctx().state).toBe('suspended');
    e.api.soundPlay('pop');
    expect(sources(e.counts)).toBe(0);
    e.doc.hidden = false;
    e.doc.fire('visibilitychange');
    expect(e.ctx().state).toBe('running');
    e.api.soundPlay('pop');
    expect(sources(e.counts)).toBeGreaterThan(0);
  });
});

describe('soundPlay', () => {
  let e: Env;
  beforeEach(() => {
    e = load();
    e.api.soundInit();
  });

  test('plays nothing before the first gesture', () => {
    e.api.soundPlay('pop');
    expect(sources(e.counts)).toBe(0);
  });

  test('plays nothing when the sound is off', () => {
    e.doc.fire('pointerdown');
    e.api.soundSetOn(false);
    for (const n of NAMES) e.api.soundPlay(n);
    expect(sources(e.counts)).toBe(0);
    e.api.soundSetOn(true);
    e.api.soundPlay('pop');
    expect(sources(e.counts)).toBeGreaterThan(0);
  });

  test('every known name creates at least one source after the gesture', () => {
    e.doc.fire('pointerdown');
    for (const n of NAMES) {
      const before = sources(e.counts);
      e.clock.t += 1;
      e.api.soundPlay(n);
      expect(sources(e.counts)).toBeGreaterThan(before);
    }
  });

  test('an unknown name does nothing and does not throw', () => {
    e.doc.fire('pointerdown');
    for (const n of ['nope', '', 'constructor', '__proto__', 'toString']) expect(() => e.api.soundPlay(n)).not.toThrow();
    expect(sources(e.counts)).toBe(0);
  });

  test('accepts gain and pan options, clamped', () => {
    e.doc.fire('pointerdown');
    expect(() => e.api.soundPlay('pop', { gain: 5, pan: -9 })).not.toThrow();
    expect(sources(e.counts)).toBeGreaterThan(0);
  });

  test('a name has a minimal interval between two plays (150 ms, 90 ms for step and type)', () => {
    e.doc.fire('pointerdown');
    e.api.soundPlay('pop');
    const one = sources(e.counts);
    e.clock.t = 0.1;
    e.api.soundPlay('pop');
    expect(sources(e.counts)).toBe(one);
    e.clock.t = 0.16;
    e.api.soundPlay('pop');
    expect(sources(e.counts)).toBeGreaterThan(one);

    e.clock.t = 1;
    e.api.soundPlay('step');
    const s = sources(e.counts);
    e.clock.t = 1.05;
    e.api.soundPlay('step');
    expect(sources(e.counts)).toBe(s);
    e.clock.t = 1.1;
    e.api.soundPlay('step');
    expect(sources(e.counts)).toBeGreaterThan(s);
  });

  test('other names are not held back by the interval of one name', () => {
    e.doc.fire('pointerdown');
    e.api.soundPlay('pop');
    const one = sources(e.counts);
    e.api.soundPlay('click');
    expect(sources(e.counts)).toBeGreaterThan(one);
  });

  test('at most 8 sounds overlap, the others are ignored until some end', () => {
    e.doc.fire('pointerdown');
    // 12 different names at the same instant: only the first 8 are accepted.
    let played = 0;
    for (const n of NAMES) {
      const before = sources(e.counts);
      e.api.soundPlay(n);
      if (sources(e.counts) > before) played++;
    }
    expect(played).toBe(8);
    // Later, everything has ended and a sound plays again.
    e.clock.t = 5;
    const before = sources(e.counts);
    e.api.soundPlay('door');
    expect(sources(e.counts)).toBeGreaterThan(before);
  });
});

describe('without AudioContext', () => {
  test('never throws and plays nothing', () => {
    const e = load({ withAudio: false });
    expect(() => {
      e.api.soundInit();
      e.doc.fire('pointerdown');
      e.doc.fire('keydown');
      e.doc.fire('visibilitychange');
      for (const n of NAMES) e.api.soundPlay(n);
      e.api.soundSetOn(false);
      e.api.soundPlay('pop');
    }).not.toThrow();
    expect(e.api.SOUND.ready).toBe(false);
  });

  test('plain Bun without any browser global does not throw either', () => {
    const api = new Function(`'use strict';\n${source}\nreturn { SOUND, soundInit, soundSetOn, soundPlay };`)();
    expect(() => { api.soundInit(); api.soundSetOn(true); api.soundPlay('pop'); }).not.toThrow();
  });
});

describe('source rules', () => {
  const names = [...source.matchAll(/^(?:(?:const|let|var|class)\s+|(?:async\s+)?function\s*\*?\s*)([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]!);

  test('every top-level name is public or wears the snd prefix', () => {
    for (const n of names) expect(PUBLIC.includes(n) || n.startsWith('snd')).toBe(true);
  });

  test('every public name is declared', () => {
    for (const n of PUBLIC) expect(names).toContain(n);
  });

  test('no remote resource, no em or en dash, no console call', () => {
    expect(source).not.toMatch(/https?:\/\//i);
    expect(source).not.toMatch(/\b(?:fetch|XMLHttpRequest|import)\b\s*\(/);
    expect(source).not.toMatch(new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`));
    expect(source).not.toMatch(/console\./);
  });
});
