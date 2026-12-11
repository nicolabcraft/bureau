import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* incidents.js is plain script text shared with the page: run it with floorplan.js in one scope, against stubs of the few other names it reads. */
const read = (name: string) => readFileSync(join(import.meta.dir, '..', 'web', 'pixel', name), 'utf8');
const sources = `${read('floorplan.js')}\n${read('incidents.js')}`;

type Spot = { x: number; y: number; f: string };
type Plan = {
  cols: number; rows: number; width: number; blocked: Uint8Array; spots: Record<string, Spot[]>;
  furniture: { kind: string; x: number; y: number; w: number; h: number }[];
};
type Cell = { cx: number; cy: number };
type Bin = Cell & { stand: Cell };
type Floor = { index: number; id: string; plan: Plan; p: number; build: null; ghost: boolean; tier: number; fx: Record<string, number> };
type Env = { floors: Floor[]; people: unknown[]; store: Map<string, string>; nav: { floor: number } };
type Api = {
  INC_GAP_MIN: number; INC_GAP_MAX: number; INC_FIRE_COOL: number; INC_KINDS: string[]; INCIDENT_NAMES: Record<string, string>;
  incGap(r: number): number;
  incEligible(kind: string, c: Record<string, unknown>): boolean;
  incChoose(kinds: string[], r: number): string | null;
  incSlot(k: number, doorX: number, width: number): { x: number; y: number };
  incIsOn(saved: string | null): boolean;
  incBinCell(plan: Plan, occupied?: (cx: number, cy: number) => boolean): Bin | null;
  incRoute(plan: Plan, from: { x: number; y: number } | { cx: number; cy: number }, to: { x: number; y: number } | { cx: number; cy: number }): number[][];
  incRing(plan: Plan, rc: { x: number; y: number; w: number; h: number }, n: number): (Cell & { f: string })[];
  incidentsOn(): boolean;
  incidentsSetOn(on: boolean): boolean;
  incidentsTrigger(kind: string): { ok: boolean; why?: string; text?: string };
  incidentsTick(dt: number): void;
  incidentsState(): { on: boolean; kind: string | null; timer: number };
  incidentsDrawables(fl: Floor): unknown[];
  layoutFloor(spec: unknown, cols: number): Plan;
  planBuilding(office: unknown, memo: string[] | null): { floors: unknown[] };
  buildingCols(specs: unknown[]): number;
  findPath(plan: Plan, sx: number, sy: number, tx: number, ty: number): number[][] | null;
  env: Env;
};

function load(saved?: string): Api {
  const env: Env = { floors: [], people: [], store: new Map(), nav: { floor: 1 } };
  if (saved !== undefined) env.store.set('bureau.evenements', saved);
  const body = `
    const REDUCED = false;
    const FLOORS = env.floors;
    const NAV = env.nav;
    let seed = 4242;
    const rnd = (a, b) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return a + (seed / 4294967296) * (b - a); };
    const pick = (list) => list[Math.floor(rnd(0, 1) * list.length)];
    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
    const peopleOnFloor = () => env.people;
    const localStorage = { getItem: (k) => (env.store.has(k) ? env.store.get(k) : null), setItem: (k, v) => { env.store.set(k, String(v)); } };
    ${sources}
    return { INC_GAP_MIN, INC_GAP_MAX, INC_FIRE_COOL, INC_KINDS, INCIDENT_NAMES, incGap, incEligible, incChoose, incSlot, incIsOn, incBinCell, incRing, incRoute,
      incidentsOn, incidentsSetOn, incidentsTrigger, incidentsTick, incidentsState, incidentsDrawables, layoutFloor, planBuilding, buildingCols, findPath, env };
  `;
  return new Function('env', body)(env) as Api;
}

let clock = 0;
const agent = (id: string, role: string, parentId: string | null) => ({ id, title: id, role, service: role === 'manager' ? 'Dev' : null, parentId, state: 'idle', createdAt: ++clock });
const office = {
  teams: [{ id: 'chef', title: 'chef', projectId: 'p', projectName: 'P', mission: null, lastActivity: 1, agents: [agent('chef', 'chef', null), agent('m', 'manager', 'chef'), agent('a1', 'agent', 'm'), agent('a2', 'agent', 'm')] }],
  projects: [{ id: 'p', name: 'P' }],
};

function plans(api: Api): Plan[] {
  const planned = api.planBuilding(office, ['p']);
  const cols = api.buildingCols(planned.floors);
  return planned.floors.map((spec) => api.layoutFloor(spec, cols));
}

describe('incidents.js: planner', () => {
  test('the gap between two draws is 4 to 9 minutes, the fire alarm waits 45 minutes', () => {
    const api = load();
    expect(api.INC_GAP_MIN).toBe(240);
    expect(api.INC_GAP_MAX).toBe(540);
    expect(api.INC_FIRE_COOL).toBe(2700);
    expect(api.incGap(0)).toBe(240);
    expect(api.incGap(0.999999)).toBeLessThan(540);
    for (let r = 0; r < 1; r += 0.05) expect(api.incGap(r)).toBeGreaterThanOrEqual(240);
  });

  test('six kinds, each with a French name and no dash', () => {
    const api = load();
    expect(api.INC_KINDS).toEqual(['fire', 'coffee', 'printer', 'birthday', 'pizza', 'pigeon']);
    for (const k of api.INC_KINDS) expect(api.INCIDENT_NAMES[k]).toMatch(/^[A-ZÉ][^\u2013\u2014]+$/u);
  });

  test('eligibility: what each event needs', () => {
    const api = load();
    const all = { rest: 3, coffee: true, printer: true, table: true, window: true, bin: true, sinceFire: 1e9, forced: false };
    for (const k of api.INC_KINDS) expect(api.incEligible(k, all)).toBe(true);
    expect(api.incEligible('fire', { ...all, sinceFire: 2699 })).toBe(false);
    expect(api.incEligible('fire', { ...all, sinceFire: 2700 })).toBe(true);
    expect(api.incEligible('fire', { ...all, sinceFire: 0, forced: true })).toBe(true);
    expect(api.incEligible('fire', { ...all, bin: false })).toBe(false);
    expect(api.incEligible('fire', { ...all, rest: 0 })).toBe(false);
    expect(api.incEligible('birthday', { ...all, rest: 2 })).toBe(false);
    expect(api.incEligible('birthday', { ...all, rest: 2, forced: false })).toBe(false);
    expect(api.incEligible('birthday', { ...all, rest: 1, forced: true })).toBe(true);
    expect(api.incEligible('pizza', { ...all, rest: 0 })).toBe(true);
    expect(api.incEligible('pizza', { ...all, table: false })).toBe(false);
    expect(api.incEligible('coffee', { ...all, coffee: false })).toBe(false);
    expect(api.incEligible('printer', { ...all, printer: false })).toBe(false);
    expect(api.incEligible('pigeon', { ...all, window: false })).toBe(false);
    expect(api.incEligible('nothing', all)).toBe(false);
  });

  test('incChoose: weighted, deterministic, null for nothing', () => {
    const api = load();
    expect(api.incChoose([], 0.5)).toBeNull();
    expect(api.incChoose(['pizza'], 0.99)).toBe('pizza');
    const seen = new Map<string, number>();
    for (let i = 0; i < 1000; i++) { const k = api.incChoose(api.INC_KINDS, i / 1000)!; seen.set(k, (seen.get(k) || 0) + 1); }
    expect([...seen.keys()].sort()).toEqual([...api.INC_KINDS].sort());
    expect(seen.get('fire')!).toBeLessThan(seen.get('coffee')!);
    expect(api.incChoose(api.INC_KINDS, 0.3)).toBe(api.incChoose(api.INC_KINDS, 0.3));
  });

  test('the sidewalk slots stay inside the plate, on the slab, and do not overlap', () => {
    const api = load();
    const seen = new Set<string>();
    for (let k = 0; k < 30; k++) {
      const s = api.incSlot(k, 216, 496);
      expect(s.x).toBeGreaterThanOrEqual(10);
      expect(s.x).toBeLessThanOrEqual(486);
      expect(s.y).toBeGreaterThanOrEqual(352);
      expect(s.y).toBeLessThan(368);
      seen.add(`${s.x},${s.y}`);
    }
    expect(seen.size).toBe(30);
    expect(api.incSlot(0, 216, 496).x).toBe(216);
  });
});

describe('incidents.js: setting', () => {
  test('on by default, off only for a stored 0', () => {
    expect(load().incidentsOn()).toBe(true);
    expect(load('1').incidentsOn()).toBe(true);
    expect(load('0').incidentsOn()).toBe(false);
    expect(load().incIsOn(null)).toBe(true);
    expect(load().incIsOn('0')).toBe(false);
  });

  test('incidentsSetOn keeps the choice in localStorage bureau.evenements', () => {
    const api = load();
    expect(api.incidentsSetOn(false)).toBe(false);
    expect(api.env.store.get('bureau.evenements')).toBe('0');
    expect(api.incidentsOn()).toBe(false);
    expect(api.incidentsSetOn(true)).toBe(true);
    expect(api.env.store.get('bureau.evenements')).toBe('1');
  });

  test('a trigger says why it did not play', () => {
    const api = load();
    expect(api.incidentsTrigger('zzz').why).toBe('unknown');
    expect(api.incidentsTrigger('fire').why).toBe('nofloor');
    expect(api.incidentsTrigger('fire').text).toMatch(/étage/);
    api.incidentsSetOn(false);
    expect(api.incidentsTrigger('fire').why).toBe('off');
  });

  test('nothing is drawn or started without an event, and the tick never throws on an empty building', () => {
    const api = load();
    for (let t = 0; t < 700; t += 1) api.incidentsTick(1);
    expect(api.incidentsState().kind).toBeNull();
    expect(api.incidentsDrawables(api.env.floors[0] as unknown as Floor)).toEqual([]);
  });
});

describe('incidents.js: places', () => {
  test('the bin of the fire: a free cell that is no Spot, with a free cell to stand, and the plan is left as it was', () => {
    const api = load();
    for (const plan of plans(api)) {
      const before = plan.blocked.slice();
      const bin = api.incBinCell(plan)!;
      expect(bin).not.toBeNull();
      expect(plan.blocked).toEqual(before);
      expect(plan.blocked[bin.cy * plan.cols + bin.cx]).toBe(0);
      expect(plan.blocked[bin.stand.cy * plan.cols + bin.stand.cx]).toBe(0);
      expect(Math.abs(bin.stand.cx - bin.cx) + Math.abs(bin.stand.cy - bin.cy)).toBe(1);
      for (const name of Object.keys(plan.spots)) for (const s of plan.spots[name]!) expect(s.x === bin.cx && s.y === bin.cy).toBe(false);
      // with the bin in place, the stairs still reach the lift and the cell where one throws the papers
      plan.blocked[bin.cy * plan.cols + bin.cx] = 1;
      const st = plan.spots.stairs![0]!, li = plan.spots.lift![0]!;
      expect(api.findPath(plan, st.x, st.y, li.x, li.y)).not.toBeNull();
      expect(api.findPath(plan, st.x, st.y, bin.stand.cx, bin.stand.cy)).not.toBeNull();
    }
  });

  test('the bin avoids somebody who stands on the spot', () => {
    const api = load();
    const plan = plans(api)[1]!;
    const first = api.incBinCell(plan)!;
    const again = api.incBinCell(plan, (cx, cy) => cx === first.cx && cy === first.cy)!;
    expect(again.cx === first.cx && again.cy === first.cy).toBe(false);
  });

  test('the ring around a table: free cells on its sides, each facing the table', () => {
    const api = load();
    const plan = plans(api)[1]!;
    const tb = plan.furniture.find((f) => f.kind === 'table')!;
    const ring = api.incRing(plan, tb, 5);
    expect(ring.length).toBe(5);
    const keys = new Set(ring.map((c) => `${c.cx},${c.cy}`));
    expect(keys.size).toBe(5);
    for (const c of ring) {
      expect(plan.blocked[c.cy * plan.cols + c.cx]).toBe(0);
      expect(['up', 'down', 'left', 'right']).toContain(c.f);
      const inside = c.cx >= tb.x && c.cx < tb.x + tb.w && c.cy >= tb.y && c.cy < tb.y + tb.h;
      expect(inside).toBe(false);
    }
    expect(api.incRing(plan, tb, 99).length).toBeGreaterThan(5);
  });
});

describe('incidents.js: routes', () => {
  test('incRoute takes Spots ({ x, y }) and ring cells ({ cx, cy }) and never returns NaN', () => {
    const api = load();
    const plan = plans(api)[1]!;
    const lift = plan.spots.lift![0]!;
    const tb = plan.furniture.find((f) => f.kind === 'table')!;
    const best = api.incRing(plan, tb, 3)[0]!;
    const there = api.incRoute(plan, lift, best);
    const back = api.incRoute(plan, best, lift);
    for (const pt of [...there, ...back]) { expect(Number.isFinite(pt[0])).toBe(true); expect(Number.isFinite(pt[1])).toBe(true); }
    const last = there[there.length - 1]!;
    expect(last[0]).toBe(best.cx * 8 + 4);
    const home = back[back.length - 1]!;
    expect(home[0]).toBe(lift.x * 8 + 4);
  });
});
