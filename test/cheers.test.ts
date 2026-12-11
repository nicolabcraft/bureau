import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* cheers.js is plain script text shared with the page: run it alone, against stubs of the few other names it reads. */
const source = readFileSync(join(import.meta.dir, '..', 'web', 'pixel', 'cheers.js'), 'utf8');

type Person = {
  id: string; floor: unknown; x: number; y: number; present: boolean; visible: boolean; seated: boolean; dir: string; pose: string;
  info?: { role: string }; hand?: unknown; cheer?: number; cheerWait?: number; cheerT?: number; cheerKind?: string; tz?: unknown; gone?: boolean;
};
type Floor = { id: string; plan: { width: number } | null; p?: number };
type Cheer = { kind: string; fl: Floor; t: number; dur: number; heroId: string | null; text: string };
type Api = {
  CHEERS: { on: boolean; list: Cheer[] };
  cheersInit(): void;
  cheersOn(): boolean;
  cheersSetOn(on: boolean): boolean;
  cheersSync(office: unknown): void;
  cheersTick(dt: number): void;
  cheersFrame(p: Person): number;
  cheersTrigger(kind: string): { ok: boolean; text: string };
  drawCheers(g: unknown, fl: Floor, T: number): void;
  drawCheersOver(g: unknown, fl: Floor, T: number): void;
};
type Env = { people: Person[]; floors: Floor[]; store: Map<string, string>; sounds: string[]; rects: number; reserved: number[][]; nav: { mode: string; floor: number } };

const FRAME = { str0: 20, clap0: 35, clap1: 36, clapUp0: 37, clapUp1: 38 };

function load(saved?: string): { api: Api; env: Env } {
  const env: Env = { people: [], floors: [], store: new Map(), sounds: [], rects: 0, reserved: [], nav: { mode: 'floor', floor: 1 } };
  if (saved !== undefined) env.store.set('bureau.fetes', saved);
  const body = `
    const REDUCED = false;
    const FRAME = ${JSON.stringify(FRAME)};
    const PEOPLE = env.people;
    const FLOORS = env.floors;
    const NAV = env.nav;
    const PLATE_H = 200;
    const FONT_H = 7;
    const personById = (id) => env.people.find((p) => p.id === id) || null;
    const floorById = (id) => env.floors.find((f) => f.id === id) || null;
    const hash = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };
    const rnd = (a, b) => a + (b - a) * 0.5;
    const soundAt = (name) => { env.sounds.push(name); };
    const rect = () => { env.rects++; };
    const drawText = () => {};
    const bubbleReserve = (fl, x, y, w, h) => { env.reserved.push([env.floors.indexOf(fl), x, y, w, h]); };
    const textWidth = (s) => s.length * 4;
    const localStorage = { getItem: (k) => (env.store.has(k) ? env.store.get(k) : null), setItem: (k, v) => { env.store.set(k, String(v)); } };
    ${source}
    return { CHEERS, cheersInit, cheersOn, cheersSetOn, cheersSync, cheersTick, cheersFrame, cheersTrigger, drawCheers, drawCheersOver };
  `;
  const api = new Function('env', body)(env) as Api;
  env.floors.push({ id: '', plan: { width: 300 } }, { id: 'dh', plan: { width: 400 } });
  return { api, env };
}

const person = (env: Env, id: string, extra: Partial<Person> = {}): Person => {
  const p: Person = { id, floor: env.floors[1], x: 100, y: 100, present: true, visible: true, seated: false, dir: 'down', pose: 'stand', ...extra };
  env.people.push(p);
  return p;
};
const office = (events: object[]) => ({ teams: [{ id: 't', projectId: 'dh' }], events });
const merged = (id: string, at: number, agentId = 'a1') => ({ id, kind: 'merged', at, agentId, teamId: 't', number: 42 });
const done = (id: string, at: number, agentId = 'c1') => ({ id, kind: 'plan', phase: 'done', at, agentId, teamId: 't' });
const run = (api: Api, s: number) => { for (let i = 0; i < s * 20; i++) api.cheersTick(0.05); };

describe('cheers.js : réglage', () => {
  test('allumé par défaut, coupé quand on le coupe, et gardé', () => {
    const { api, env } = load();
    expect(api.cheersOn()).toBe(true);
    expect(api.cheersSetOn(false)).toBe(false);
    expect(env.store.get('bureau.fetes')).toBe('0');
    expect(load('0').api.cheersOn()).toBe(false);
    expect(load('1').api.cheersOn()).toBe(true);
  });

  test('couper arrête ce qui joue', () => {
    const { api, env } = load();
    const a = person(env, 'a1');
    api.cheersSync(office([]));
    api.cheersSync(office([merged('e1', Date.now())]));
    expect(api.CHEERS.list.length).toBe(1);
    expect(a.cheer).toBeGreaterThan(0);
    api.cheersSetOn(false);
    expect(api.CHEERS.list).toEqual([]);
    expect(a.cheer).toBe(0);
  });
});

describe('cheers.js : événements', () => {
  test('le premier état marque seulement les événements comme vus', () => {
    const { api, env } = load();
    person(env, 'a1');
    api.cheersSync(office([merged('e1', Date.now())]));
    expect(api.CHEERS.list).toEqual([]);
    api.cheersSync(office([merged('e1', Date.now())]));
    expect(api.CHEERS.list).toEqual([]);
  });

  test('une PR fusionnée : des applaudissements autour de qui l\'a ouverte, une seule fois', () => {
    const { api, env } = load();
    const a = person(env, 'a1');
    const b = person(env, 'b1', { x: 120 });
    const sitter = person(env, 's1', { seated: true, dir: 'up', x: 140 });
    const facing = person(env, 's2', { seated: true, dir: 'down', x: 150 });
    const away = person(env, 'z1', { floor: env.floors[0] });
    api.cheersSync(office([]));
    api.cheersSync(office([merged('e1', Date.now())]));
    expect(api.CHEERS.list.map((c) => [c.kind, c.text, c.heroId, c.fl.id])).toEqual([['pr', 'PR #42 fusionnée', 'a1', 'dh']]);
    expect(env.sounds).toEqual(['clap']);
    expect([a.cheerKind, b.cheerKind, sitter.cheerKind]).toEqual(['arms', 'clap', 'clap']);
    expect(facing.cheer).toBeUndefined();                         // seated facing us: no clapping
    expect(away.cheer).toBeUndefined();                           // another floor
    api.cheersSync(office([merged('e1', Date.now())]));
    expect(api.CHEERS.list.length).toBe(1);
  });

  test('une mission rendue : des confettis sur l\'étage de l\'équipe, même sans le chef', () => {
    const { api, env } = load();
    person(env, 'a1');
    api.cheersSync(office([]));
    api.cheersSync(office([done('e2', Date.now(), 'absent')]));
    const c = api.CHEERS.list[0]!;
    expect([c.kind, c.text, c.heroId, c.fl.id, c.dur]).toEqual(['mission', 'Mission finie', null, 'dh', 5.5]);
    expect(env.sounds).toEqual(['party']);
  });

  test('un événement vieux de plus de 30 s, un autre plan, un étage en chantier : rien', () => {
    const { api, env } = load();
    person(env, 'a1');
    api.cheersSync(office([]));
    api.cheersSync(office([merged('old', Date.now() - 31000), { id: 'e3', kind: 'plan', phase: 'proposed', at: Date.now(), teamId: 't' }]));
    expect(api.CHEERS.list).toEqual([]);
    env.floors[1]!.p = 0.5;
    api.cheersSync(office([merged('e4', Date.now())]));
    expect(api.CHEERS.list).toEqual([]);
  });
});

describe('cheers.js : gestes', () => {
  test('debout : les mains qui claquent, le héros les bras levés ; assis au bureau : au-dessus de la tête', () => {
    const { api, env } = load();
    const a = person(env, 'a1');
    const b = person(env, 'b1', { x: 110 });
    const s = person(env, 's1', { seated: true, dir: 'up', x: 120 });
    api.cheersSync(office([]));
    api.cheersSync(office([merged('e1', Date.now())]));
    expect(api.cheersFrame(b)).toBe(-1);                          // still waiting for their turn
    run(api, 0.6);
    expect(api.cheersFrame(a)).toBe(FRAME.str0);
    expect([FRAME.clap0, FRAME.clap1]).toContain(api.cheersFrame(b));
    expect([FRAME.clapUp0, FRAME.clapUp1]).toContain(api.cheersFrame(s));
    const seen = new Set<number>();
    for (let i = 0; i < 10; i++) { api.cheersTick(0.05); seen.add(api.cheersFrame(b)); }
    expect(seen.size).toBe(2);                                    // the hands meet and part
  });

  test('tout finit : la fête, les gestes, la direction d\'avant', () => {
    const { api, env } = load();
    const b = person(env, 'b1', { dir: 'left' });
    api.cheersSync(office([]));
    api.cheersSync(office([merged('e1', Date.now(), 'nobody')]));
    expect(b.dir).toBe('down');                                   // turned to us to clap
    run(api, 3.5);
    expect(api.CHEERS.list).toEqual([]);
    expect(b.cheer).toBe(0);
    expect(b.dir).toBe('left');
    expect(api.cheersFrame(b)).toBe(-1);
  });

  test('pris en main, il arrête d\'applaudir', () => {
    const { api, env } = load();
    const b = person(env, 'b1');
    api.cheersSync(office([]));
    api.cheersSync(office([merged('e1', Date.now(), 'nobody')]));
    b.hand = { phase: 'held' };
    api.cheersTick(0.05);
    expect(b.cheer).toBe(0);
  });

  test('les confettis se dessinent sans rien allouer qui reste', () => {
    const { api, env } = load();
    person(env, 'a1');
    api.cheersSync(office([]));
    api.cheersSync(office([done('e2', Date.now(), 'a1')]));
    run(api, 1.5);
    const g = { globalAlpha: 1 };
    api.drawCheers(g, env.floors[1]!, 1.5);
    expect(env.rects).toBeGreaterThan(40);
    expect(g.globalAlpha).toBe(1);
    expect(env.reserved).toEqual([]);                             // the plate comes after the bubbles
  });

  test('la plaque, après les bulles : sa boîte est réservée, les noms des bureaux lui cèdent la place', () => {
    const { api, env } = load();
    person(env, 'a1', { x: 4, y: 120 });
    api.cheersSync(office([]));
    api.cheersSync(office([merged('e1', Date.now())]));
    run(api, 1);
    api.drawCheersOver({ globalAlpha: 1 }, env.floors[1]!, 1);
    // 'PR #42 fusionnée' is 16 characters of 4 px: kept inside the floor, 4 px from its left edge
    expect(env.reserved).toEqual([[1, 0, 120 - 34 - 6 - 3, 64 + 8, 11]]);
    api.drawCheersOver({ globalAlpha: 1 }, env.floors[0]!, 1);
    expect(env.reserved.length).toBe(1);                          // another floor: nothing
  });
});

describe('cheers.js : essai', () => {
  test('sur l\'étage affiché, le chef en héros', () => {
    const { api, env } = load();
    person(env, 'a1');
    person(env, 'c1', { info: { role: 'chef' }, x: 200 });
    const r = api.cheersTrigger('mission');
    expect(r).toEqual({ ok: true, text: 'Mission finie' });
    expect(api.CHEERS.list[0]!.heroId).toBe('c1');
    expect(api.cheersTrigger('pr').text).toMatch(/^PR #\d+ fusionnée$/);
    expect(api.cheersTrigger('autre').ok).toBe(false);
  });

  test('coupé, ou pas sur un étage : un mot qui le dit', () => {
    const { api, env } = load();
    env.nav.mode = 'building';
    expect(api.cheersTrigger('pr')).toEqual({ ok: false, text: 'Va sur un étage construit pour essayer.' });
    api.cheersSetOn(false);
    expect(api.cheersTrigger('pr')).toEqual({ ok: false, text: 'Les petites fêtes sont coupées dans Réglages.' });
  });
});
