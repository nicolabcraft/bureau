import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* works.js is plain script text shared with the page: run it with floorplan.js in one scope, against stubs of the few other names it reads. */
const read = (name: string) => readFileSync(join(import.meta.dir, '..', 'web', 'pixel', name), 'utf8');
const sources = `${read('floorplan.js')}\n${read('works.js')}`;

type Desk = { id: string; x: number; y: number; w: number; ownerId: string | null; work?: { part: number; chair: boolean; alpha: number } | null };
type Plan = { cols: number; width: number; desks: Desk[]; blocked: Uint8Array; spots: Record<string, { x: number; y: number }[]> };
type Site = { kind: string; state: string; workers: { gone: boolean; vis: boolean; k: number }[]; desk: Desk };
type Floor = { index: number; plan: Plan; works: Site[] | null; hold: boolean; build: unknown; ghost: boolean };
type Spec = Record<string, unknown>;
type Api = {
  WORKS_MAX_WORKERS: number;
  worksDiff(prev: Plan, next: Plan): { added: Desk[]; removed: Desk[] };
  worksBuild(fl: Floor, prev: Plan, next: Plan): void;
  worksStrip(fl: Floor, prev: Plan, next: Plan): boolean;
  worksTick(dt: number): void;
  worksDrawables(fl: Floor): { sy: number }[];
  worksClear(fl: Floor): void;
  layoutFloor(spec: Spec, cols: number): Plan;
  planBuilding(office: unknown, memo: string[] | null): { floors: Spec[] };
  buildingCols(specs: Spec[]): number;
  env: { reduced: boolean; floors: Floor[]; sounds: string[]; applied: number };
};

function load(): Api {
  const env = { reduced: false, floors: [] as Floor[], sounds: [] as string[], applied: 0 };
  const body = `
    const WORKER_LOOK = {};
    const FRAME = {};
    const PART = { dust: 7, spark: 6 };
    const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
    const FLOORS = env.floors;
    let REDUCED = false;
    Object.defineProperty(env, 'reducedNow', { get: () => REDUCED });
    env.setReduced = (v) => { REDUCED = v; };
    const soundAt = (name) => { env.sounds.push(name); };
    const applyOffice = () => { env.applied++; };
    const getOffice = () => ({});
    ${sources}
    return { WORKS_MAX_WORKERS, worksDiff, worksBuild, worksStrip, worksTick, worksDrawables, worksClear, layoutFloor, planBuilding, buildingCols, env };
  `;
  const api = new Function('env', body)(env) as Api;
  Object.defineProperty(api.env, 'reduced', { get: () => (api.env as unknown as { reducedNow: boolean }).reducedNow, set: (v: boolean) => (api.env as unknown as { setReduced(v: boolean): void }).setReduced(v) });
  return api;
}

/* ---------- fixtures ---------- */

let clock = 0;
const agent = (id: string, role: string, parentId: string | null) => ({ id, title: id, role, service: role === 'manager' ? 'Dev' : null, parentId, state: 'idle', createdAt: ++clock });

/** A chef, one manager `m`, and `n` agents of that manager (agents a1..an, oldest first). */
function office(n: number) {
  const agents = [agent('chef', 'chef', null), agent('m', 'manager', 'chef')];
  for (let i = 1; i <= n; i++) agents.push(agent(`a${i}`, 'agent', 'm'));
  return { teams: [{ id: 'chef', title: 'chef', projectId: 'p', projectName: 'P', agents, mission: null, lastActivity: 1 }], projects: [{ id: 'p', name: 'P' }] };
}

function floorOf(api: Api, n: number): { fl: Floor; plan: Plan } {
  const planned = api.planBuilding(office(n), ['p']);
  const spec = planned.floors[1]!;
  const plan = api.layoutFloor(spec, api.buildingCols([spec]));
  return { fl: { index: 1, plan, works: null, hold: false, build: null, ghost: false }, plan };
}

const run = (api: Api, seconds: number, dt = 0.05) => { for (let t = 0; t < seconds; t += dt) api.worksTick(dt); };

describe('works.js: workers put up and take down desks', () => {
  test('worksDiff compares desks by id', () => {
    const api = load();
    const a = floorOf(api, 2).plan, b = floorOf(api, 5).plan;
    const grow = api.worksDiff(a, b);
    expect(grow.removed).toEqual([]);
    expect(grow.added.length).toBe(b.desks.length - a.desks.length);
    const shrink = api.worksDiff(b, a);
    expect(shrink.added).toEqual([]);
    expect(shrink.removed.map((d) => d.id).sort()).toEqual(grow.added.map((d) => d.id).sort());
  });

  test('a new desk is put up in stages, by workers who then leave, and the desk ends complete', () => {
    const api = load();
    const small = floorOf(api, 2).plan, big = floorOf(api, 5);
    api.env.floors.push(big.fl);
    api.worksBuild(big.fl, small, big.plan);
    const sites = big.fl.works!;
    expect(sites.length).toBe(api.worksDiff(small, big.plan).added.length);
    const desk = sites[0]!.desk;
    expect(desk.work).toEqual({ part: 0, chair: false, alpha: 1 });   // nothing of the desk shows yet
    const seen = new Set<number>();
    let chairBeforeScreen = false;
    for (let t = 0; t < 40 && big.fl.works!.length; t += 0.05) {
      api.worksTick(0.05);
      if (desk.work) { seen.add(desk.work.part); if (desk.work.chair && !(desk.work.part & 4)) chairBeforeScreen = true; }
    }
    expect([...seen].sort()).toEqual([0, 1, 3, 7]);   // nothing, legs, top, then the screen and what stands on it
    expect(chairBeforeScreen).toBe(false);
    expect(big.fl.works!.length).toBe(0);
    expect(desk.work).toBe(null);                     // finished: an ordinary desk, nothing to bake again
    expect(api.env.sounds).toContain('hammer');
    expect(api.env.sounds).toContain('drill');
    expect(api.env.sounds).toContain('step');
  });

  test('at most 6 workers on a floor: the other sites fade', () => {
    const api = load();
    const many = floorOf(api, 8), none = { ...many.plan, desks: [] };   // every desk of the floor is new
    api.env.floors.push(many.fl);
    api.worksBuild(many.fl, none, many.plan);
    const sites = many.fl.works!;
    expect(sites.length).toBeGreaterThan(3);
    let peak = 0, faded = 0;
    for (const c of sites) if (c.state === 'fade') faded++;
    expect(faded).toBeGreaterThan(0);
    for (let t = 0; t < 40 && many.fl.works!.length; t += 0.05) {
      api.worksTick(0.05);
      let n = 0;
      for (const c of many.fl.works!) for (const w of c.workers) if (!w.gone) n++;
      peak = Math.max(peak, n);
    }
    expect(peak).toBeLessThanOrEqual(api.WORKS_MAX_WORKERS);
    expect(peak).toBeGreaterThan(2);
    expect(many.fl.works!.length).toBe(0);
    for (const d of many.plan.desks) expect(d.work ?? null).toBe(null);
  });

  test('desks to go are taken down first, the floor is held, then let go and the office is applied again', () => {
    const api = load();
    const big = floorOf(api, 5), small = floorOf(api, 4).plan;
    api.env.floors.push(big.fl);
    expect(api.worksStrip(big.fl, big.plan, small)).toBe(true);
    big.fl.hold = true;
    const sites = big.fl.works!;
    expect(sites.length).toBe(big.plan.desks.length - small.desks.length);
    expect(sites.every((c) => c.kind === 'strip')).toBe(true);
    expect(sites[0]!.desk.work!.part).toBe(7);   // still there when the workers come in
    // a second look at the same removal (the sync that comes while the workers are in) asks for nothing more
    expect(api.worksStrip(big.fl, big.plan, small)).toBe(false);
    const before = api.env.applied;
    for (let t = 0; t < 40 && big.fl.hold; t += 0.05) api.worksTick(0.05);
    expect(big.fl.hold).toBe(false);
    expect(big.fl.works!.length).toBe(0);
    expect(api.env.applied).toBe(before + 1);
    for (const c of sites) expect(c.desk.work).toEqual({ part: 0, chair: false, alpha: 1 });   // gone from the old plan
    expect(api.worksStrip(big.fl, big.plan, small)).toBe(false);                               // nothing left to take down
  });

  test('a desk whose owner stays is never the one taken down', () => {
    const api = load();
    const big = floorOf(api, 5), small = floorOf(api, 4).plan;
    const alive = new Set(small.desks.map((d) => d.ownerId).filter(Boolean));
    api.env.floors.push(big.fl);
    api.worksStrip(big.fl, big.plan, small);
    for (const c of big.fl.works!) expect(alive.has(c.desk.ownerId)).toBe(false);
  });

  test('REDUCED: no site at all, everything is in place at once', () => {
    const api = load();
    api.env.reduced = true;
    const small = floorOf(api, 2).plan, big = floorOf(api, 5);
    api.env.floors.push(big.fl);
    api.worksBuild(big.fl, small, big.plan);
    expect(big.fl.works ?? []).toEqual([]);
    expect(api.worksStrip(big.fl, big.plan, small)).toBe(false);
    for (const d of big.plan.desks) expect(d.work ?? null).toBe(null);
  });

  test('a running site follows its desk into the next plan, and workers are drawables, not people', () => {
    const api = load();
    const small = floorOf(api, 2).plan, mid = floorOf(api, 5);
    api.env.floors.push(mid.fl);
    api.worksBuild(mid.fl, small, mid.plan);
    run(api, 12);
    const site = mid.fl.works![0]!;
    const next = api.layoutFloor(mid.plan.desks.length ? (mid.plan as unknown as { spec: Spec }).spec : {}, mid.plan.cols);
    api.worksBuild(mid.fl, mid.plan, next);
    const moved = next.desks.find((d) => d.id === site.desk.id)!;
    expect(moved.work).toBe(site.desk.work);
    const list = api.worksDrawables(mid.fl);
    expect(list.length).toBeGreaterThan(0);
    for (const o of list) expect(typeof o.sy).toBe('number');
  });
});
