import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* season.js is plain script text shared with the page: run it with floorplan.js in one scope, against stubs of the few other names it reads. */
const read = (name: string) => readFileSync(join(import.meta.dir, '..', 'web', 'pixel', name), 'utf8');
const sources = `${read('floorplan.js')}\n${read('season.js')}`;

type Outfit = { sweater: string | null; cuff: string | null; hat: string | null; scarf: string | null; shade: string | null; shades: boolean } | null;
type Person = { id: string; info: { role: string } | null; role?: string; look: unknown; sheet: unknown };
type Plan = { cols: number; rows: number; blocked: Uint8Array; cafeteria: { x: number; y: number; w: number; h: number }; spots: Record<string, { x: number; y: number }[]> };
type Floor = { index: number; plan: Plan; seaTree?: { sy: number; x: number; y: number; draw: unknown } };
type Api = {
  seasonOf(d?: Date | number): string;
  sceneSeason(): string;
  setSeasonOverride(name: string | null): void;
  seasonOutfit(id: string, role?: string, season?: string): Outfit;
  seasonDrawables(fl: Floor): { sy: number; x: number; y: number }[];
  seasonTick(dt: number): void;
  layoutFloor(spec: unknown, cols: number): Plan;
  planBuilding(office: unknown, memo: string[] | null): { floors: unknown[] };
  buildingCols(specs: unknown[]): number;
  env: { people: Person[]; looks: string[] };
};

function load(search?: string, reduced = false): Api {
  const env = { people: [] as Person[], looks: [] as string[] };
  const body = `
    const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
    const REDUCED = ${reduced};
    const PEOPLE = env.people;
    const lookFor = (id, role) => { env.looks.push(id + '|' + role); return { id, role }; };
    const location = ${search === undefined ? 'undefined' : `{ search: ${JSON.stringify(search)} }`};
    ${sources}
    return { seasonOf, sceneSeason, setSeasonOverride, seasonOutfit, seasonDrawables, seasonTick, layoutFloor, planBuilding, buildingCols, env };
  `;
  return new Function('env', body)(env) as Api;
}

const ids = Array.from({ length: 1000 }, (_, i) => `thread-${i}-${(i * 7919) % 1000}`);
const share = (list: (Outfit | boolean)[]) => list.filter(Boolean).length / list.length;

let clock = 0;
const agent = (id: string, role: string, parentId: string | null) => ({ id, title: id, role, service: role === 'manager' ? 'Dev' : null, parentId, state: 'idle', createdAt: ++clock });
function office(n: number) {
  const agents = [agent('chef', 'chef', null), agent('m', 'manager', 'chef')];
  for (let i = 1; i <= n; i++) agents.push(agent(`a${i}`, 'agent', 'm'));
  return { teams: [{ id: 'chef', title: 'chef', projectId: 'p', projectName: 'P', agents, mission: null, lastActivity: 1 }], projects: [{ id: 'p', name: 'P' }] };
}

describe('season.js: the season of the scene', () => {
  test('seasonOf: winter in december to february, spring in march to may, summer in june to august, autumn in september to november', () => {
    const api = load();
    const names = ['hiver', 'hiver', 'printemps', 'printemps', 'printemps', 'ete', 'ete', 'ete', 'automne', 'automne', 'automne', 'hiver'];
    names.forEach((name, month) => expect(api.seasonOf(new Date(2026, month, 15))).toBe(name));
    expect(api.seasonOf(new Date(2026, 11, 1))).toBe('hiver');
    expect(api.seasonOf(new Date(2026, 1, 28, 23, 59))).toBe('hiver');
    expect(api.seasonOf(new Date(2026, 2, 1))).toBe('printemps');
    expect(api.seasonOf(new Date(2026, 8, 1))).toBe('automne');
    expect(['hiver', 'printemps', 'ete', 'automne']).toContain(api.seasonOf());
    expect(api.seasonOf(new Date(2026, 6, 1).getTime())).toBe('ete');
  });

  test('sceneSeason: the real one, the page parameter, then the override', () => {
    expect(load().sceneSeason()).toBe(load().seasonOf());
    expect(load('?demo=1&saison=automne').sceneSeason()).toBe('automne');
    expect(load('?saison=%C3%A9t%C3%A9').sceneSeason()).toBe('ete');
    expect(load('?saison=noel').sceneSeason()).toBe(load().seasonOf());
    const api = load('?saison=automne');
    api.setSeasonOverride('printemps');
    expect(api.sceneSeason()).toBe('printemps');
    api.setSeasonOverride(null);
    expect(api.sceneSeason()).toBe('automne');
    api.setSeasonOverride('n\'importe quoi');
    expect(api.sceneSeason()).toBe('automne');
  });

  test('a change of season gives every person the look of the new season again, and nothing else does', () => {
    const api = load();
    api.env.people.push({ id: 'a', info: { role: 'agent' }, look: 'old', sheet: {} }, { id: 'b', info: { role: 'chef' }, look: 'old', sheet: {} });
    api.setSeasonOverride('hiver');
    expect(api.env.looks).toEqual(['a|agent', 'b|chef']);
    expect(api.env.people.every((p) => p.sheet === null && p.look !== 'old')).toBe(true);
    api.setSeasonOverride('hiver');                       // same value: nothing changes
    expect(api.env.looks.length).toBe(2);
    api.setSeasonOverride('ete');
    expect(api.env.looks.length).toBe(4);
    api.setSeasonOverride(null);
    expect(api.env.looks.length).toBe(6);
  });

  test('seasonTick notices that the real season changed under the people', () => {
    const api = load();
    api.env.people.push({ id: 'a', info: { role: 'agent' }, look: 'old', sheet: {} });
    api.seasonTick(0.05);                                 // learns the current season
    expect(api.env.looks.length).toBe(0);
    api.seasonTick(0.05);
    expect(api.env.looks.length).toBe(0);
  });
});

describe('season.js: outfits', () => {
  test('winter: about 40 % sweaters, about 30 % beanies, some of both, stable for an id', () => {
    const api = load();
    const w = ids.map((id) => api.seasonOutfit(id, 'agent', 'hiver'));
    const sweaters = share(w.map((o) => !!(o && o.sweater))), hats = share(w.map((o) => !!(o && o.hat)));
    expect(sweaters).toBeGreaterThan(0.34);
    expect(sweaters).toBeLessThan(0.46);
    expect(hats).toBeGreaterThan(0.24);
    expect(hats).toBeLessThan(0.36);
    expect(w.filter((o) => o && o.sweater && o.hat).length).toBeGreaterThan(40);
    expect(w.filter((o) => o && o.sweater).every((o) => o!.cuff && o!.cuff !== o!.sweater && ['red', 'leaf'].includes(o!.sweater!))).toBe(true);
    expect(w.filter((o) => o && o.sweater).map((o) => o!.sweater)).toContain('red');
    expect(w.filter((o) => o && o.sweater).map((o) => o!.sweater)).toContain('leaf');
    expect(ids.map((id) => api.seasonOutfit(id, 'agent', 'hiver'))).toEqual(w);
    expect(w.every((o) => !o || (!o.scarf && !o.shades))).toBe(true);
  });

  test('the chef keeps the suit (no sweater) but may wear a beanie', () => {
    const api = load();
    const w = ids.map((id) => api.seasonOutfit(id, 'chef', 'hiver'));
    expect(w.every((o) => !o || !o.sweater)).toBe(true);
    expect(share(w.map((o) => !!(o && o.hat)))).toBeGreaterThan(0.2);
  });

  test('autumn: a few scarves; summer: a few sunglasses; spring: nothing', () => {
    const api = load();
    const a = ids.map((id) => api.seasonOutfit(id, 'agent', 'automne'));
    const s = share(a.map((o) => !!(o && o.scarf)));
    expect(s).toBeGreaterThan(0.2);
    expect(s).toBeLessThan(0.36);
    expect(a.every((o) => !o || (o.scarf && o.shade && !o.sweater && !o.hat && !o.shades))).toBe(true);
    const e = ids.map((id) => api.seasonOutfit(id, 'agent', 'ete'));
    const g = share(e.map((o) => !!(o && o.shades)));
    expect(g).toBeGreaterThan(0.24);
    expect(g).toBeLessThan(0.36);
    expect(e.every((o) => !o || (o.shades && !o.sweater && !o.hat && !o.scarf))).toBe(true);
    expect(ids.every((id) => api.seasonOutfit(id, 'agent', 'printemps') === null)).toBe(true);
  });

  test('without a season it follows the scene', () => {
    const api = load();
    api.setSeasonOverride('printemps');
    expect(api.seasonOutfit('thread-1')).toBe(null);
    api.setSeasonOverride('ete');
    expect(ids.some((id) => api.seasonOutfit(id)?.shades)).toBe(true);
  });
});

describe('season.js: the tree of december', () => {
  function floors(n = 5) {
    const api = load();
    const planned = api.planBuilding(office(n), ['p']);
    const cols = api.buildingCols(planned.floors);
    return { api, list: planned.floors.map((spec, index) => ({ index, plan: api.layoutFloor(spec, cols) }) as Floor) };
  }

  test('winter by hand: one tree per floor, in the cafeteria, on free cells, away from what people use', () => {
    const { api, list } = floors();
    api.setSeasonOverride('hiver');
    for (const fl of list) {
      const drawables = api.seasonDrawables(fl);
      expect(drawables.length).toBe(1);
      const t = drawables[0]!, c = fl.plan.cafeteria;
      const cx = (t.x - 8) / 8, cy = (t.y - 7) / 8;
      expect(cx).toBeGreaterThanOrEqual(c.x);
      expect(cx + 1).toBeLessThan(c.x + c.w);
      expect(cy).toBeGreaterThanOrEqual(c.y);
      expect(cy).toBeLessThan(c.y + c.h);
      for (const [x, y] of [[cx, cy], [cx + 1, cy], [cx, cy - 1], [cx + 1, cy - 1]]) expect(fl.plan.blocked[y! * fl.plan.cols + x!]).toBe(0);
      for (const name of ['coffee', 'micro', 'fountain', 'sofa', 'stairs', 'lift']) for (const sp of fl.plan.spots[name]!) expect(Math.max(Math.abs(sp.x - cx), Math.abs(sp.y - cy))).toBeGreaterThanOrEqual(3);
      expect(t.sy).toBe(t.y);
    }
  });

  test('the same drawable comes back for the same plan, a new one for a new plan', () => {
    const { api, list } = floors(2);
    api.setSeasonOverride('hiver');
    const a = api.seasonDrawables(list[1]!)[0]!;
    expect(api.seasonDrawables(list[1]!)[0]).toBe(a);
    list[1]!.plan = { ...list[1]!.plan };
    expect(api.seasonDrawables(list[1]!)[0]).not.toBe(a);
  });

  test('no tree in the other seasons', () => {
    const { api, list } = floors(2);
    for (const name of ['printemps', 'ete', 'automne']) {
      api.setSeasonOverride(name);
      expect(api.seasonDrawables(list[1]!).length).toBe(0);
    }
  });

  test('?saison=hiver shows the tree whatever the month', () => {
    const api = load('?saison=hiver');
    const planned = api.planBuilding(office(3), ['p']);
    const fl = { index: 1, plan: api.layoutFloor(planned.floors[1], api.buildingCols(planned.floors)) } as Floor;
    expect(api.seasonDrawables(fl).length).toBe(1);
  });
});

describe('season.js: files', () => {
  test('the weather and the clock ask nothing of the page at load', () => {
    expect(() => load()).not.toThrow();
    expect(() => load(undefined, true)).not.toThrow();
    const text = read('season.js');
    expect(text).not.toMatch(/[\u2013\u2014]/);
    expect(text).not.toMatch(/https?:\/\//);
  });
});
