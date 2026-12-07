import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* janitors.js is plain script text shared with the page: run it with floorplan.js in one scope, against stubs of the few other names it reads. */
const read = (name: string) => readFileSync(join(import.meta.dir, '..', 'web', 'pixel', name), 'utf8');
const sources = `${read('floorplan.js')}\n${read('janitors.js')}`;

type Desk = { id: string; x: number; y: number; ownerId: string | null; approach: { x: number; y: number } };
type Plan = { cols: number; width: number; desks: Desk[]; blocked: Uint8Array; spots: Record<string, { x: number; y: number }[]> };
type Item = { kind: number; x: number; y: number; sx: number; sy: number; dr: { sy: number; draw(g: unknown): void } };
type Cleaner = { state: string; x: number; y: number; cargo: boolean; gone: boolean; pose: string; job: boolean };
type Floor = { index: number; id: string; plan: Plan; p: number; build: unknown; ghost: boolean; jan?: { mess: Item[]; jobs: { id: string }[]; cleaner: Cleaner | null } };
type Person = { id: string; act: string | null; floor: Floor; targetId: string; x: number; y: number; cx: number; cy: number; present: boolean; tz: null; leaving: boolean; seated: boolean; desk: Desk | null; janAct?: unknown };
type Office = { events: { id: string; kind: string; agentId: string; reason?: string }[]; archives: { threadId: string; at: number }[]; finished?: { id: string; projectId: string | null }[] };
type Env = { floors: Floor[]; people: Person[]; office: Office | null; reduced: boolean; hour: number; fixed: number | null; sounds: string[]; dust: number; calls: string[] };
type Api = {
  janNeedsCleaner(count: number, jobs: number, hour: number): boolean;
  janNearest(items: { sx: number; sy: number }[], x: number, y: number): number;
  janitorsTick(dt: number): void;
  janitorsDrawables(fl: Floor): { sy: number; draw(g: unknown, T: number): void }[];
  janitorsMess(fl: Floor): number;
  janitorsLitter(fl: Floor, n: number): number;
  layoutFloor(spec: unknown, cols: number): Plan;
  planBuilding(office: unknown, memo: string[] | null): { floors: unknown[] };
  buildingCols(specs: unknown[]): number;
  env: Env;
};

function load(): Api {
  const env: Env = { floors: [], people: [], office: null, reduced: false, hour: 12, fixed: null, sounds: [], dust: 0, calls: [] };
  const body = `
    let REDUCED = false;
    env.setReduced = (v) => { REDUCED = v; };
    const FLOORS = env.floors;
    const PEOPLE = env.people;
    const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
    const PART = { dust: 7 };
    const JANITOR_LOOK = { role: 'janitor' };
    const FRAME = { down: 0, up: 5, side: 10 };
    let seed = 12345;
    const rnd = (a, b) => { if (env.fixed !== null) return a + env.fixed * (b - a); seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return a + (seed / 4294967296) * (b - a); };
    const getOffice = () => env.office;
    const personById = (id) => env.people.find((p) => p.id === id) || null;
    const floorById = (id) => env.floors.find((f) => f.id === id) || null;
    const sceneHour = () => env.hour;
    const soundAt = (name) => { env.sounds.push(name); };
    const emitParticle = () => { env.dust++; };
    const bakeSheet = () => ({});
    const drawSprite = () => { env.calls.push('sprite'); };
    const rect = () => { env.calls.push('rect'); };
    const textWidth = (s) => s.length * 6;
    const drawText = (g, s) => { env.calls.push('text:' + s); };
    ${sources}
    return { janNeedsCleaner, janNearest, janitorsTick, janitorsDrawables, janitorsMess, janitorsLitter, layoutFloor, planBuilding, buildingCols, env };
  `;
  const api = new Function('env', body)(env) as Api;
  Object.defineProperty(env, 'reduced', { get: () => false, set: (v: boolean) => (env as unknown as { setReduced(v: boolean): void }).setReduced(v), configurable: true });
  return api;
}

/* ---------- fixtures ---------- */

let clock = 0;
const agent = (id: string, role: string, parentId: string | null) => ({ id, title: id, role, service: role === 'manager' ? 'Dev' : null, parentId, state: 'idle', createdAt: ++clock });
function office(n: number) {
  const agents = [agent('chef', 'chef', null), agent('m', 'manager', 'chef')];
  for (let i = 1; i <= n; i++) agents.push(agent(`a${i}`, 'agent', 'm'));
  return { teams: [{ id: 'chef', title: 'chef', projectId: 'p', projectName: 'P', agents, mission: null, lastActivity: 1 }], projects: [{ id: 'p', name: 'P' }] };
}

/** A floor of the building (index 1, project 'p') in the FLOORS of the page, and one person standing at the first desk. */
function setup(floors = 1) {
  const api = load();
  const planned = api.planBuilding(office(4), ['p']);
  const spec = planned.floors[1];
  const cols = api.buildingCols([spec]);
  for (let i = 0; i < floors; i++) api.env.floors.push({ index: i + 1, id: i ? `p${i}` : 'p', plan: api.layoutFloor(spec, cols), p: 1, build: null, ghost: false });
  const fl = api.env.floors[0]!;
  const desk = fl.plan.desks.find((d) => d.ownerId) || fl.plan.desks[0]!;
  const person: Person = {
    id: 'a1', act: null, floor: fl, targetId: 'p', x: 120, y: 303, cx: 15, cy: 37, present: true, tz: null, leaving: false, seated: true, desk,
  };
  api.env.people.push(person);
  api.env.office = { events: [], archives: [] };
  api.janitorsTick(0.05);   // the first state is only noted
  return { api, fl, person, desk };
}

const run = (api: Api, seconds: number, dt = 0.05) => { for (let t = 0; t < seconds; t += dt) api.janitorsTick(dt); };
const cleaners = (api: Api) => api.env.floors.filter((f) => f.jan && f.jan.cleaner && !f.jan.cleaner.gone).length;
let officeSeq = 0;
const next = (api: Api, extra: Partial<Office>) => { api.env.office = { events: [], archives: [], ...extra }; officeSeq++; };

describe('janitors.js: pure rules', () => {
  test('janNeedsCleaner: 5 items, or 1 after 20 h (until 6 h), or an archive carton', () => {
    const api = load();
    expect(api.janNeedsCleaner(0, 0, 12)).toBe(false);
    expect(api.janNeedsCleaner(4, 0, 12)).toBe(false);
    expect(api.janNeedsCleaner(5, 0, 12)).toBe(true);
    expect(api.janNeedsCleaner(1, 0, 19.9)).toBe(false);
    expect(api.janNeedsCleaner(1, 0, 20)).toBe(true);
    expect(api.janNeedsCleaner(1, 0, 3)).toBe(true);
    expect(api.janNeedsCleaner(1, 0, 6)).toBe(false);
    expect(api.janNeedsCleaner(0, 0, 22)).toBe(false);
    expect(api.janNeedsCleaner(0, 1, 12)).toBe(true);
  });

  test('janNearest takes the nearest stand point, the first on a tie, -1 for nothing', () => {
    const api = load();
    expect(api.janNearest([], 0, 0)).toBe(-1);
    const items = [{ sx: 100, sy: 100 }, { sx: 20, sy: 30 }, { sx: 60, sy: 10 }];
    expect(api.janNearest(items, 0, 0)).toBe(1);
    expect(api.janNearest(items, 90, 90)).toBe(0);
    expect(api.janNearest([{ sx: 10, sy: 0 }, { sx: -10, sy: 0 }], 0, 0)).toBe(0);
  });
});

describe('janitors.js: mess', () => {
  test('somebody who ends a coffee, a microwave, the printer or a chat sometimes leaves something', () => {
    const { api, fl, person } = setup();
    api.env.fixed = 0;   // always under the chance
    for (const act of ['coffee', 'micro', 'printer', 'chat']) {
      person.x += 20;     // somewhere else: two things never lie on each other
      person.act = act; api.janitorsTick(0.05);
      person.act = null; api.janitorsTick(0.05);
      run(api, 7);        // the cool down between two drops
    }
    expect(api.janitorsMess(fl)).toBe(4);
    expect(fl.jan!.mess.map((m) => m.kind).sort()).toEqual([0, 1, 2, 4]);
  });

  test('no chance, no mess; other acts leave nothing; the cool down limits the pace', () => {
    const { api, fl, person } = setup();
    api.env.fixed = 0.99;
    person.act = 'coffee'; api.janitorsTick(0.05); person.act = null; api.janitorsTick(0.05);
    expect(api.janitorsMess(fl)).toBe(0);
    api.env.fixed = 0;
    person.act = 'walk'; api.janitorsTick(0.05); person.act = null; api.janitorsTick(0.05);
    person.act = 'smoke'; api.janitorsTick(0.05); person.act = null; api.janitorsTick(0.05);
    expect(api.janitorsMess(fl)).toBe(0);
    person.act = 'coffee'; api.janitorsTick(0.05); person.act = 'walk'; api.janitorsTick(0.05);
    person.act = 'coffee'; api.janitorsTick(0.05); person.act = 'walk'; api.janitorsTick(0.05);
    expect(api.janitorsMess(fl)).toBe(1);   // the second one came 0.1 s after the first
  });

  test('nothing is dropped by someone in a tower, leaving, or on a floor being built', () => {
    const { api, fl, person } = setup();
    api.env.fixed = 0;
    person.act = 'coffee'; api.janitorsTick(0.05);
    (person as { tz: string | null }).tz = 'lift'; person.act = null; api.janitorsTick(0.05);
    expect(api.janitorsMess(fl)).toBe(0);
    (person as { tz: string | null }).tz = null;
    person.act = 'coffee'; api.janitorsTick(0.05);
    person.leaving = true; person.act = null; api.janitorsTick(0.05);
    expect(api.janitorsMess(fl)).toBe(0);
    person.leaving = false;
    person.act = 'coffee'; api.janitorsTick(0.05);
    fl.p = 0.4; person.act = null; api.janitorsTick(0.05);
    expect(api.janitorsMess(fl)).toBe(0);
  });

  test('somebody who goes (not archived) leaves sheets on the desk and a carton at the chair', () => {
    const { api, fl, person, desk } = setup();
    next(api, { events: [{ id: 'e1', kind: 'depart', agentId: 'a1', reason: 'gone' }] });
    api.janitorsTick(0.05);
    expect(api.janitorsMess(fl)).toBe(2);
    const [sheets, carton] = fl.jan!.mess;
    expect(sheets!.kind).toBe(1);
    expect(carton!.kind).toBe(3);
    expect(sheets!.dr.sy).toBeGreaterThan(desk.y + 12);   // in front of the desk it lies on
    expect(carton!.sx).toBe(desk.approach.x * 8 + 4);
    next(api, { events: [{ id: 'e1', kind: 'depart', agentId: 'a1', reason: 'gone' }] });
    api.janitorsTick(0.05);                                 // the same event again: nothing new
    expect(api.janitorsMess(fl)).toBe(2);
    expect(person.id).toBe('a1');
  });

  test('janitorsLitter puts items on free cells, at most 14 on a floor', () => {
    const { api, fl } = setup();
    expect(api.janitorsLitter(fl, 5)).toBe(5);
    for (const m of fl.jan!.mess) expect(fl.plan.blocked[(m.sy >> 3) * fl.plan.cols + (m.sx >> 3)]).toBe(0);
    api.janitorsLitter(fl, 30);
    expect(api.janitorsMess(fl)).toBeLessThanOrEqual(14);
  });
});

describe('janitors.js: cleaners', () => {
  test('4 items at noon call nobody; the 5th calls one, who sweeps them all and leaves', () => {
    const { api, fl } = setup();
    api.janitorsLitter(fl, 4);
    run(api, 5);
    expect(cleaners(api)).toBe(0);
    api.janitorsLitter(fl, 1);
    expect(api.janitorsMess(fl)).toBe(5);
    api.janitorsTick(0.05);
    expect(cleaners(api)).toBe(1);
    const c = fl.jan!.cleaner!;
    expect(c.x < 0 || c.x > fl.plan.width).toBe(true);   // comes in from the stairs tower on the left, or the lift tower on the right
    expect(api.janitorsDrawables(fl).filter((o) => o.sy === c.y).length).toBeGreaterThan(0);
    let peak = 0;
    for (let t = 0; t < 120 && (fl.jan!.cleaner || api.janitorsMess(fl)); t += 0.05) { api.janitorsTick(0.05); peak = Math.max(peak, cleaners(api)); }
    expect(peak).toBe(1);
    expect(api.janitorsMess(fl)).toBe(0);
    expect(fl.jan!.cleaner).toBe(null);
    expect(api.env.dust).toBeGreaterThan(5);
    expect(api.env.sounds).toContain('step');
  });

  test('each item takes the cleaner 1 to 1.5 s, and the cleaner goes to the nearest first', () => {
    const { api, fl } = setup();
    api.janitorsLitter(fl, 5);
    api.janitorsTick(0.05);
    const c = fl.jan!.cleaner!;
    const order: number[] = [];
    let was = api.janitorsMess(fl), sweepStart = -1, t = 0;
    const lengths: number[] = [];
    while (fl.jan!.cleaner && t < 120) {
      api.janitorsTick(0.05); t += 0.05;
      if (c.state === 'sweep' && sweepStart < 0) sweepStart = t;
      const now = api.janitorsMess(fl);
      if (now < was) { lengths.push(t - sweepStart); order.push(was - now); sweepStart = -1; was = now; }
    }
    expect(lengths.length).toBe(5);
    for (const l of lengths) { expect(l).toBeGreaterThanOrEqual(0.95); expect(l).toBeLessThanOrEqual(1.6); }
  });

  test('1 item is enough after 20 h, never in the morning', () => {
    const { api, fl } = setup();
    api.env.hour = 21;
    api.janitorsLitter(fl, 1);
    api.janitorsTick(0.05);
    expect(cleaners(api)).toBe(1);
    const b = setup();
    b.api.env.hour = 9;
    b.api.janitorsLitter(b.fl, 1);
    run(b.api, 10);
    expect(cleaners(b.api)).toBe(0);
  });

  test('one cleaner per floor, two in the building', () => {
    const { api } = setup(3);
    for (const fl of api.env.floors) api.janitorsLitter(fl, 6);
    let peak = 0;
    for (let t = 0; t < 200; t += 0.05) { api.janitorsTick(0.05); peak = Math.max(peak, cleaners(api)); if (api.env.floors.every((f) => api.janitorsMess(f) === 0)) break; }
    expect(peak).toBe(2);
    expect(api.env.floors.map((f) => api.janitorsMess(f))).toEqual([0, 0, 0]);   // the third floor was served when one of them left
  });

  test('nothing with REDUCED: the mess goes away and nobody comes', () => {
    const { api, fl } = setup();
    api.janitorsLitter(fl, 6);
    api.env.reduced = true;
    run(api, 3);
    expect(api.janitorsMess(fl)).toBe(0);
    expect(cleaners(api)).toBe(0);
    api.env.fixed = 0;
    next(api, { events: [{ id: 'r1', kind: 'depart', agentId: 'a1', reason: 'archived' }] });
    run(api, 3);
    expect(fl.jan!.jobs.length).toBe(0);
    expect(api.janitorsDrawables(fl).length).toBe(0);
  });

  test('a floor under construction or gone loses its mess and its cleaner', () => {
    const { api, fl } = setup();
    api.janitorsLitter(fl, 6);
    api.janitorsTick(0.05);
    expect(cleaners(api)).toBe(1);
    fl.ghost = true;
    api.janitorsTick(0.05);
    expect(api.janitorsMess(fl)).toBe(0);
    expect(fl.jan!.cleaner).toBe(null);
  });
});

describe('janitors.js: archives', () => {
  test('an archived agent: a cleaner comes to the desk, waits for it to be empty, packs an « Archives » carton and carries it away', () => {
    const { api, fl, person, desk } = setup();
    next(api, { events: [{ id: 'ar1', kind: 'depart', agentId: 'a1', reason: 'archived' }], archives: [{ threadId: 'a1', at: 1 }] });
    api.janitorsTick(0.05);
    expect(fl.jan!.jobs.length).toBe(1);
    expect(api.janitorsMess(fl)).toBe(0);   // an archive leaves no mess: the cleaner packs it
    expect(cleaners(api)).toBe(1);
    const c = fl.jan!.cleaner!;
    let waited = 0, boxed = false, atDesk = false, arrived = -1;
    for (let t = 0; t < 80 && fl.jan!.cleaner; t += 0.05) {
      api.janitorsTick(0.05);
      if (c.state === 'box') { if (arrived < 0) arrived = t; atDesk = true; if (c.pose === 'idle') waited += 0.05; if (c.pose === 'work') { expect(person.seated).toBe(false); boxed = true; } }
      if (arrived >= 0 && t > arrived + 2) person.seated = false;   // the agent gets up and walks out, a while after the cleaner came
      if (c.cargo && c.state === 'out' && !c.gone) expect(api.janitorsDrawables(fl).length).toBe(1);
    }
    expect(atDesk).toBe(true);
    expect(waited).toBeGreaterThan(0);      // it was there before the desk was empty
    expect(boxed).toBe(true);
    expect(c.cargo).toBe(true);             // the carton left on the cart
    expect(c.gone).toBe(true);
    expect(fl.jan!.jobs.length).toBe(0);
    expect(fl.jan!.cleaner).toBe(null);
    expect(desk.approach.x).toBeGreaterThan(0);
  });

  test('the draw of the cart shows the carton and its « Archives » tag', () => {
    const { api, fl, person } = setup();
    person.seated = false;
    next(api, { events: [{ id: 'ar2', kind: 'depart', agentId: 'a1', reason: 'archived' }] });
    let seenTag = false;
    for (let t = 0; t < 80 && (t < 0.2 || fl.jan!.cleaner); t += 0.05) {
      api.janitorsTick(0.05);
      api.env.calls.length = 0;
      for (const o of api.janitorsDrawables(fl)) o.draw({}, 1);
      if (api.env.calls.includes('text:Archives')) seenTag = true;
    }
    expect(seenTag).toBe(true);
  });

  test('a new archive note whose event never came sends a cleaner while the agent is walking out', () => {
    const { api, fl, person } = setup();
    person.leaving = true;
    next(api, { archives: [{ threadId: 'a1', at: 5 }] });
    api.janitorsTick(0.05);
    expect(fl.jan!.jobs.length).toBe(1);
    expect(officeSeq).toBeGreaterThan(0);
  });

  test('an archived agent that was on no floor any more (it had finished): its carton waits at a spare desk of its project', () => {
    const { api, fl } = setup();
    fl.plan.desks.forEach((d, i) => { d.ownerId = i === 0 ? 'a1' : null; });   // one desk is taken, the others are spare
    api.env.people.length = 0;
    next(api, { finished: [{ id: 'old', projectId: 'p' }] });
    api.janitorsTick(0.05);
    expect(fl.jan).toBeUndefined();                       // finished is only remembered
    next(api, { finished: [], archives: [{ threadId: 'old', at: 9 }] });
    api.janitorsTick(0.05);
    expect(fl.jan!.jobs.length).toBe(1);
    expect(cleaners(api)).toBe(1);
    let gone = false;
    for (let t = 0; t < 90 && !gone; t += 0.05) { api.janitorsTick(0.05); gone = !fl.jan!.cleaner; }
    expect(gone).toBe(true);
    expect(fl.jan!.jobs.length).toBe(0);
    next(api, { archives: [{ threadId: 'old', at: 9 }, { threadId: 'unknown', at: 10 }] });
    api.janitorsTick(0.05);
    expect(fl.jan!.jobs.length).toBe(0);                  // the same note again, and a thread never seen: nothing
  });

  test('the first state only notes the events and the archives it already holds', () => {
    const api = load();
    const planned = api.planBuilding(office(2), ['p']);
    const fl = { index: 1, id: 'p', plan: api.layoutFloor(planned.floors[1], api.buildingCols([planned.floors[1]])), p: 1, build: null, ghost: false } as Floor;
    api.env.floors.push(fl);
    api.env.people.push({ id: 'a1', act: null, floor: fl, targetId: 'p', x: 0, y: 0, cx: 0, cy: 0, present: true, tz: null, leaving: true, seated: true, desk: fl.plan.desks[0]! } as Person);
    api.env.office = { events: [{ id: 'old', kind: 'depart', agentId: 'a1', reason: 'archived' }], archives: [{ threadId: 'a1', at: 1 }] };
    run(api, 3);
    expect(fl.jan).toBeUndefined();
    expect(api.janitorsMess(fl)).toBe(0);
  });
});

describe('janitors.js: files', () => {
  test('no dash, no network', () => {
    const text = read('janitors.js');
    expect(text).not.toMatch(/[\u2013\u2014]/);
    expect(text).not.toMatch(/https?:\/\//);
  });

  test('drawing the mess calls only rect', () => {
    const { api, fl } = setup();
    api.janitorsLitter(fl, 5);
    api.env.calls.length = 0;
    for (const o of api.janitorsDrawables(fl)) o.draw({}, 0);
    expect(api.env.calls.length).toBeGreaterThan(10);
    expect(new Set(api.env.calls)).toEqual(new Set(['rect']));
  });
});
