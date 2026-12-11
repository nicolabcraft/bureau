import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* moves.js and floorplan.js in one scope, as in the page, with the rest of the page faked around them. */
const root = join(import.meta.dir, '..');
const floorplan = readFileSync(join(root, 'web', 'pixel', 'floorplan.js'), 'utf8');
const moves = readFileSync(join(root, 'web', 'pixel', 'moves.js'), 'utf8');
const sprites = readFileSync(join(root, 'web', 'pixel', 'sprites.js'), 'utf8');

type Agent = { id: string; title: string; role: string; service: string | null; parentId: string | null; state: string; createdAt: number };
type Team = { id: string; title: string; projectId: string | null; projectName: string | null; agents: Agent[]; mission: null; lastActivity: number };
type Office = { teams: Team[]; projects: { id: string; name: string }[] };
type Floor = { index: number; id: string; title: string; name: string; y: number; dy: number; p: number; plan: any };
type Person = Record<string, any>;

const SW = 56;   // STAIRS_W: the left edge of a plate in the world

const agent = (id: string, role: string, parentId: string | null, createdAt: number): Agent =>
  ({ id, title: `Agent ${id}`, role, service: null, parentId, state: 'running', createdAt });

function office(): Office {
  return {
    projects: [{ id: 'p1', name: 'Un' }, { id: 'p2', name: 'Deux' }],
    teams: [
      { id: 'c1', title: 'Chef', projectId: 'p1', projectName: 'Un', mission: null, lastActivity: 5,
        agents: [agent('c1', 'chef', null, 1), agent('m1', 'manager', 'c1', 2), agent('a1', 'agent', 'm1', 3), agent('a2', 'agent', 'm1', 4)] },
      { id: 's1', title: 'Seul', projectId: 'p2', projectName: 'Deux', mission: null, lastActivity: 3, agents: [agent('s1', 'agent', null, 1)] },
    ],
  };
}

type Options = { reduced?: boolean };

function load(saved?: string, state: Office = office(), opts: Options = {}) {
  const store = new Map<string, string>();
  if (saved !== undefined) store.set('bureau.places', saved);
  const localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
  };
  const log = {
    toasts: [] as string[], applied: 0, moved: [] as string[], sounds: [] as string[], at: [] as string[], particles: [] as number[],
    relocated: [] as string[], cancelled: [] as string[], said: [] as string[],
  };
  // The real floor plans, so that the landing cells are the real ones.
  const base = new Function(`${floorplan}\nreturn { planBuilding, buildingCols, layoutFloor, floorTop, floorTitle };`)() as {
    planBuilding(o: Office, memo: string[] | null): { floors: any[] };
    buildingCols(specs: any[]): number; layoutFloor(spec: any, cols: number): any; floorTop(i: number, n: number): number; floorTitle(i: number): string;
  };
  const specs = base.planBuilding(state, null).floors;
  const cols = base.buildingCols(specs);
  const FLOORS: Floor[] = specs.map((spec: any, i: number) => ({
    index: i, id: spec.id, title: base.floorTitle(i), name: spec.name, y: base.floorTop(i, specs.length), dy: 0, p: 1, plan: base.layoutFloor(spec, cols),
  }));
  const NAV = { mode: 'floor', ty: 0 };
  const floorCam = { viewH: 800, screenToWorld: (x: number, y: number) => ({ x, y }) };
  const people = new Map<string, Person>();
  const PEOPLE: Person[] = [];
  const window = { Pixel: { onMove: (id: string) => log.moved.push(id) } };
  const fakes = {
    localStorage, window, FLOORS, NAV, floorCam, PEOPLE,
    FRAME: { str0: 20, squash: 33, laugh0: 39, laugh1: 40 },
    REDUCED: !!opts.reduced,
    getOffice: () => state,
    applyOffice: () => { log.applied++; },
    floorById: (id: string) => FLOORS.find((f) => f.id === id) ?? null,
    toast: (text: string) => { log.toasts.push(text); },
    soundPlay: (name: string) => { log.sounds.push(name); },
    soundAt: (name: string) => { log.at.push(name); },
    navUnfollow: () => false,
    clamp: (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)),
    rnd: (a: number, b: number) => (a + b) / 2,
    pick: (list: string[]) => list[0],
    PART: { dust: 7, puff: 5 },
    emitParticle: (layer: number, kind: number) => { log.particles.push(kind); void layer; },
    personById: (id: string) => people.get(id) ?? null,
    personCancel: (p: Person) => { log.cancelled.push(p.id); if (p.co) { p.co.return(); p.co = null; } },
    personRelocate: (p: Person, fl: Floor, cx: number, cy: number) => {
      log.relocated.push(`${p.id}@${fl.index}:${cx},${cy}`);
      p.floor = fl; p.cx = cx; p.cy = cy; p.x = cx * 8 + 4; p.y = cy * 8 + 7; p.seated = false; p.seatId = null;
    },
    personDrawHeld: () => {}, spritePivot: () => ({ x: 0, y: 0 }),
    textWidth: (s: string) => s.length * 5, drawText: () => {}, rect: () => {}, FONT_H: 11,
  };
  const names = Object.keys(fakes);
  const code = `'use strict';\n${floorplan}\n${moves}\nreturn { MOVES, moveApply, moveRealFloor, movedTo, moveBack, moveDrop, moveCancel, moveStart, moveDrag, moveTick, moveCanCarry, movSwingStep, movFallStep, movLandCell, movVictim, movePlay, moveFunPose, planBuilding };`;
  const api = new Function(...names, code)(...names.map((n) => (fakes as Record<string, unknown>)[n]));
  /** A person standing on floor `fl` at plan px (x, y), as people.js leaves them (seated at a desk unless told otherwise). */
  const person = (id: string, fl: Floor, extra: Person = {}): Person => {
    const p: Person = {
      id, info: { title: `Agent ${id}` }, present: true, visible: true, tz: null, leaving: false, gone: false, arrival: false, arriving: false, conv: null,
      hand: null, trip: 0, held: false, floor: fl, x: 60, y: 100, cx: 7, cy: 12, seated: true, seatId: 'd', pose: 'type', dir: 'up', co: null, ...extra,
    };
    people.set(id, p);
    PEOPLE.push(p);
    return p;
  };
  return { api, store, log, state, FLOORS, NAV, floorCam, person };
}

const idsOf = (o: Office) => o.teams.map((t) => [t.projectId, t.agents.map((a) => a.id)]);

describe('moveApply', () => {
  test('nobody moved: the very same office', () => {
    const e = load();
    expect(e.api.moveApply(e.state)).toBe(e.state);
  });

  test('a moved agent leaves its team for a team of its own on the new floor, the rest is untouched', () => {
    const e = load(JSON.stringify([['a2', 'p2']]));
    const shown = e.api.moveApply(e.state);
    expect(shown).not.toBe(e.state);
    expect(idsOf(shown)).toEqual([['p1', ['c1', 'm1', 'a1']], ['p2', ['s1']], ['p2', ['a2']]]);
    expect(shown.teams[1]).toBe(e.state.teams[1]);
    expect(shown.teams[2]).toMatchObject({ id: 'place:p2', projectName: 'Deux', mission: null, lastActivity: 5 });
    expect(idsOf(e.state)).toEqual([['p1', ['c1', 'm1', 'a1', 'a2']], ['p2', ['s1']]]);   // the real office does not change
  });

  test('the floor plan seats it in the open space of the new floor', () => {
    const e = load(JSON.stringify([['a2', 'p2']]));
    const { floors } = e.api.planBuilding(e.api.moveApply(e.state), null);
    const p1 = floors.find((f: { id: string }) => f.id === 'p1'), p2 = floors.find((f: { id: string }) => f.id === 'p2');
    expect(p1.rooms[0].agentIds).toEqual(['a1']);
    expect(p2.open).toContain('a2');
    expect(p2.stats.total).toBe(2);
  });

  test('the ground floor is a place too (projectId null)', () => {
    const e = load(JSON.stringify([['s1', '']]));
    const shown = e.api.moveApply(e.state);
    expect(idsOf(shown)).toEqual([['p1', ['c1', 'm1', 'a1', 'a2']], ['p2', []], [null, ['s1']]]);
  });

  test('a place on a floor that does not exist, or on its own floor, changes nothing', () => {
    const gone = load(JSON.stringify([['a1', 'p9']]));
    expect(gone.api.moveApply(gone.state)).toBe(gone.state);
    expect(gone.api.MOVES.places.get('a1')).toBe('p9');   // kept: it applies again if p9 comes back
    const home = load(JSON.stringify([['a1', 'p1']]));
    expect(home.api.moveApply(home.state)).toBe(home.state);
  });

  test('a broken stored value means nobody moved', () => {
    for (const saved of ['{', '{"a1":"p2"}', '[["a1",2],[3,"p2"],"x"]']) {
      const e = load(saved);
      expect(e.api.moveApply(e.state)).toBe(e.state);
      expect(e.api.MOVES.places.size).toBe(0);
    }
  });
});

describe('the lean of a person hung by the head', () => {
  const run = (vx: number, seconds: number, reduced = false, s = { th: 0, w: 0 }, dt = 1 / 60) => {
    const e = load();
    for (let t = 0; t < seconds; t += dt) e.api.movSwingStep(s, vx, dt, reduced, 0);
    return s;
  };

  test('a hand held still leaves them hanging straight', () => {
    expect(Math.abs(run(0, 2).th)).toBeLessThan(1e-6);
  });

  test('they lean against the speed of the hand, never past the limit', () => {
    const right = run(200, 1), left = run(-200, 1), wild = run(5000, 1);
    expect(right.th).toBeLessThan(-0.4);   // positive is the feet to the right: moving right, they lag to the left
    expect(left.th).toBeGreaterThan(0.4);
    expect(Math.abs(wild.th)).toBeLessThanOrEqual(0.78 * 1.2 + 1e-9);
  });

  test('stopped, they rock back past the vertical and come to rest', () => {
    const s = run(200, 1);
    const e = load();
    let max = -Infinity;
    for (let t = 0; t < 1.5; t += 1 / 60) { e.api.movSwingStep(s, 0, 1 / 60, false, 0); max = Math.max(max, s.th); }
    expect(max).toBeGreaterThan(0.05);   // it overshoots to the other side
    for (let t = 0; t < 5; t += 1 / 60) e.api.movSwingStep(s, 0, 1 / 60, false, 0);
    expect(Math.abs(s.th)).toBeLessThan(0.02);
  });

  test('reduced motion: a quarter of the lean', () => {
    expect(Math.abs(run(5000, 1, true).th)).toBeLessThanOrEqual(0.78 / 4 * 1.2 + 1e-9);
  });

  test('a long frame does not blow it up', () => {
    const s = run(300, 2, false, { th: 0, w: 0 }, 0.05);
    expect(Number.isFinite(s.th) && Math.abs(s.th) <= 0.78 * 1.2 + 1e-9).toBe(true);
  });
});

describe('the fall', () => {
  test('from the lift height it reaches the floor in about a fifth of a second, hits once, never goes below it', () => {
    const e = load();
    const s = { h: 14, vh: 0 };
    let t = 0, hit = 0;
    while (!hit && t < 2) { hit = e.api.movFallStep(s, 1 / 60); t += 1 / 60; expect(s.h).toBeGreaterThanOrEqual(0); }
    expect(t).toBeGreaterThan(0.18);
    expect(t).toBeLessThan(0.27);
    expect(hit).toBeGreaterThan(100);   // px/s of the impact
    expect(hit).toBeLessThan(150);
    expect(s).toEqual({ h: 0, vh: 0 });
  });

  test('a hop goes up and comes down', () => {
    const e = load();
    const s = { h: 0, vh: 42 };
    let top = 0, steps = 0;
    for (let hit = 0; !hit && steps < 200; steps++) { hit = e.api.movFallStep(s, 1 / 60); top = Math.max(top, s.h); }
    expect(top).toBeGreaterThan(1);
    expect(top).toBeLessThan(3);
    expect(s.h).toBe(0);
  });
});

describe('where somebody lands', () => {
  const plan = () => load().FLOORS[1]!.plan;
  const free = (p: any, c: number[]) => !p.blocked[c[1]! * p.cols + c[0]!];

  test('on the cell under the feet when it can be walked on', () => {
    const p = plan();
    const c = p.spots.stairs[0];
    expect(load().api.movLandCell(p, c.x * 8 + 3, c.y * 8 + 5)).toEqual([c.x, c.y]);
  });

  test('else on the nearest free cell', () => {
    const e = load();
    const p = e.FLOORS[1]!.plan;
    const d = p.desks[0];
    const cell = [Math.floor((d.x + 4) / 8), Math.floor((d.y + 4) / 8)];
    expect(p.blocked[cell[1]! * p.cols + cell[0]!]).toBe(1);   // the desk itself is not a place to stand
    const c = e.api.movLandCell(p, d.x + 4, d.y + 4);
    expect(free(p, c)).toBe(true);
    expect(Math.abs(c[0] - cell[0]!) + Math.abs(c[1] - cell[1]!)).toBeLessThanOrEqual(4);
  });

  test('outside the plate: the nearest cell of it, still free', () => {
    const e = load();
    const p = e.FLOORS[1]!.plan;
    for (const [x, y] of [[-60, 100], [p.width + 80, 100], [100, -30], [100, 9999], [-5, -5]] as const) {
      const c = e.api.movLandCell(p, x, y);
      expect(c[0]).toBeGreaterThanOrEqual(0);
      expect(c[0]).toBeLessThan(p.cols);
      expect(c[1]).toBeGreaterThanOrEqual(0);
      expect(c[1]).toBeLessThan(p.rows);
      expect(free(p, c)).toBe(true);
    }
  });

  test('never inside the council room: in front of its door', () => {
    const e = load();
    const p = e.FLOORS[1]!.plan;
    const door = p.spots.stairs[0];
    const rect = { x: door.x - 3, y: door.y - 6, w: 6, h: 4 };
    for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) p.blocked[y * p.cols + x] = 0;
    p.council = { rect, door: { x: door.x, y: door.y - 2 } };
    const c = e.api.movLandCell(p, (rect.x + 2) * 8, (rect.y + 1) * 8);
    expect(c[0] >= rect.x && c[0] < rect.x + rect.w && c[1] >= rect.y && c[1] < rect.y + rect.h).toBe(false);
  });
});

describe('who can be taken', () => {
  test('somebody on a floor, in floor view, and nobody else', () => {
    const e = load();
    e.person('a1', e.FLOORS[1]!);
    expect(e.api.moveCanCarry('a1')).toBe(true);
    expect(e.api.moveCanCarry('nobody')).toBe(false);
    for (const [key, value] of [['tz', 'lift'], ['leaving', true], ['gone', true], ['arrival', true], ['arriving', true], ['conv', {}], ['trip', 1], ['visible', false], ['hand', {}]] as const) {
      e.person('x', e.FLOORS[1]!, { [key]: value });
      expect(e.api.moveCanCarry('x')).toBe(false);
    }
    e.person('b', e.FLOORS[1]!);
    e.NAV.mode = 'advanced';
    expect(e.api.moveCanCarry('b')).toBe(false);
  });
});

describe('taking in hand and putting down', () => {
  /** Takes the person up from the middle of their body, ready to drop them wherever. */
  function grab(e: ReturnType<typeof load>, id: string, floor = 1, extra: Person = {}) {
    const fl = e.FLOORS[floor]!;
    const p = e.person(id, fl, extra);
    expect(e.api.moveStart(id, SW + p.x, fl.y + p.y - 8)).toBe(true);
    const c = e.api.MOVES.carry;
    return { p, c, fl };
  }
  /** Steps the generator of a person like pplStep does, until it ends; returns the phases seen and the seconds taken. */
  function finish(p: Person, dt = 1 / 60) {
    const phases: string[] = [];
    let t = 0, n = 0;
    for (; p.co && n < 1000; n++) {
      const phase = p.hand ? p.hand.phase : null;
      if (phase && phases[phases.length - 1] !== phase) phases.push(phase);
      if (p.co.next(dt).done) p.co = null;
      t += dt;
    }
    return { phases, t };
  }

  test('picked up: out of their life, hung under the hand, busy', () => {
    const e = load();
    const { p } = grab(e, 'a2');
    expect(e.log.cancelled).toEqual(['a2']);
    expect(p.hand.phase).toBe('held');
    expect(p.held).toBe(true);
    expect(p.visible).toBe(false);
    expect(p.trip).toBe(1);
    expect(p.seated).toBe(false);
    expect(p.co).not.toBeNull();
    expect(e.api.moveCanCarry('a2')).toBe(false);
    expect(e.log.sounds).toEqual(['click']);
  });

  test('on the floor they are on: they fall on the cell below the feet, nothing kept, no word, nothing sent', () => {
    const e = load();
    const { p, c, fl } = grab(e, 'a2');
    for (let i = 0; i < 20; i++) e.api.moveTick(1 / 60);   // the hand reaches its place
    e.api.moveDrag(SW + 140, fl.y + 60);
    for (let i = 0; i < 30; i++) e.api.moveTick(1 / 60);
    const gx = c.gx - SW, gy = c.gy - fl.y;
    e.api.moveDrop();
    expect(e.api.MOVES.carry).toBeNull();
    expect(e.store.has('bureau.places')).toBe(false);
    expect(e.log.toasts).toEqual([]);
    expect(e.log.applied).toBe(0);
    expect(e.log.moved).toEqual([]);
    expect(e.log.relocated).toHaveLength(1);
    expect(p.hand.go).toBe(true);
    expect(p.hand.phase).toBe('fall');
    expect(p.held).toBe(false);
    expect(p.visible).toBe(true);
    expect(p.hand.h).toBeCloseTo(14, 0);                           // let go at the lift height
    expect(Math.abs(p.x - gx)).toBeLessThan(0.01);                 // in the air where the feet were
    expect(Math.abs(p.y - gy)).toBeLessThan(0.01);
    const cell = e.api.movLandCell(fl.plan, gx, gy);
    expect([p.hand.tx, p.hand.ty]).toEqual([cell[0] * 8 + 4, cell[1] * 8 + 7]);
    expect(p.floor).toBe(fl);
  });

  test('the whole fall: kicking, impact with dust, lying, kneeling, shaking, then their life goes on', () => {
    const e = load();
    const { p } = grab(e, 'a2');
    for (let i = 0; i < 20; i++) e.api.moveTick(1 / 60);
    e.api.moveDrop();
    const { phases, t } = finish(p);
    expect(phases).toEqual(['fall', 'land', 'flat', 'kneel', 'shake']);
    expect(t).toBeGreaterThan(1.3);
    expect(t).toBeLessThan(1.9);
    expect(p.co).toBeNull();
    expect(p.hand).toBeNull();
    expect(p.trip).toBe(0);
    expect(p.held).toBe(false);
    expect(p.visible).toBe(true);
    expect(p.pose).toBe('stand');
    expect(e.log.at).toEqual(['door']);
    expect(e.log.particles.length).toBeGreaterThanOrEqual(7);
    expect(e.api.moveCanCarry('a2')).toBe(true);                   // free to be taken again
  });

  test('reduced motion: a short fall, no lying, no dust', () => {
    const e = load(undefined, office(), { reduced: true });
    const { p } = grab(e, 'a2');
    for (let i = 0; i < 20; i++) e.api.moveTick(1 / 60);
    e.api.moveDrop();
    const { phases, t } = finish(p);
    expect(phases).toEqual(['fall', 'land']);
    expect(t).toBeLessThan(0.65);
    expect(e.log.particles).toEqual([]);
    expect(p.hand).toBeNull();
    expect(p.trip).toBe(0);
  });

  test('put down on somebody: they are knocked over after the impact, pushed aside, and get up too', () => {
    const e = load();
    const { p, c, fl } = grab(e, 'a2');
    for (let i = 0; i < 20; i++) e.api.moveTick(1 / 60);
    const cell = e.api.movLandCell(fl.plan, c.gx - SW, c.gy - fl.y);
    const q = e.person('a1', fl, { x: cell[0] * 8 + 6, y: cell[1] * 8 + 7, seated: false, seatId: null, pose: 'stand', dir: 'down' });
    const far = e.person('m1', fl, { x: cell[0] * 8 + 30, y: cell[1] * 8 + 7, seated: false, seatId: null, pose: 'stand', dir: 'down' });
    e.api.moveDrop();
    expect(e.log.cancelled).toContain('a1');
    expect(far.hand).toBeNull();                                    // 24 px away: untouched
    expect(q.hand.phase).toBe('wait');
    expect(q.trip).toBe(1);
    expect(q.visible).toBe(true);
    const { phases } = finish(q);
    expect(phases).toEqual(['wait', 'fall', 'land', 'flat', 'kneel', 'shake']);
    expect(q.x).toBeGreaterThan(cell[0] * 8 + 6);                   // pushed away from the one who fell on them
    expect(q.hand).toBeNull();
    expect(q.trip).toBe(0);
    finish(p);
    expect(p.trip).toBe(0);
  });

  test('put down by somebody seated at a desk: they stay seated', () => {
    const e = load();
    const { c, fl } = grab(e, 'a2');
    for (let i = 0; i < 20; i++) e.api.moveTick(1 / 60);
    const cell = e.api.movLandCell(fl.plan, c.gx - SW, c.gy - fl.y);
    const q = e.person('a1', fl, { x: cell[0] * 8 + 5, y: cell[1] * 8 + 7 });   // seated, typing
    e.api.moveDrop();
    expect(q.hand).toBeNull();
    expect(q.seated).toBe(true);
    expect(e.log.cancelled).not.toContain('a1');
  });

  test('movVictim: the nearest within 7 px across and 8 deep, never the one who falls, only who can be taken', () => {
    const fl = { id: 'f' }, other = { id: 'g' };
    const at = (id: string, x: number, y: number, f: unknown = fl) => ({ id, x, y, floor: f });
    const who = at('me', 50, 50);
    const list = [who, at('a', 56, 50), at('b', 52, 53), at('c', 58, 50), at('d', 50, 59), at('e', 50, 50, other)];
    const e = load();
    expect(e.api.movVictim(list, fl, 50, 50, who, () => true).id).toBe('b');
    expect(e.api.movVictim(list, fl, 50, 50, who, (q: { id: string }) => q.id !== 'b').id).toBe('a');
    expect(e.api.movVictim(list, fl, 50, 50, who, (q: { id: string }) => q.id === 'c' || q.id === 'd')).toBeNull();
  });

  test('a double click: a laugh, or a jump with the arms up, then back to normal', () => {
    const e = load();
    const fl = e.FLOORS[1]!;
    const sitter = e.person('a1', fl);
    const stander = e.person('a2', fl, { seated: false, seatId: null, pose: 'stand', dir: 'down' });
    expect(e.api.movePlay('a1', 'jump')).toBe('');                  // seated: no jump
    expect(e.api.movePlay('a1')).toBe('laugh');
    expect(sitter.fun.say).toBe('Ha ha !');
    expect(e.api.movePlay('a2', 'jump')).toBe('jump');
    expect(e.log.at).toEqual(['laugh', 'boing']);
    for (let i = 0; i < 24; i++) e.api.moveTick(1 / 60);
    const pose = e.api.moveFunPose(stander);
    expect(pose.frame).toBe(20);                                    // arms up in the air
    expect(pose.lift).toBeGreaterThan(5);
    for (let i = 0; i < 90; i++) e.api.moveTick(1 / 60);
    expect(stander.fun).toBeNull();
    expect(sitter.fun).toBeNull();
    expect(e.api.MOVES.fun).toEqual([]);
    const held = e.person('m1', fl, { hand: { phase: 'held' } });
    expect(e.api.movePlay('m1')).toBe('');
    void held;
  });

  test('on another floor: the place is kept, said, and they land there', () => {
    const e = load();
    const { p } = grab(e, 'a2');
    e.api.moveDrag(SW + 100, e.FLOORS[2]!.y + 120);
    for (let i = 0; i < 30; i++) e.api.moveTick(1 / 60);
    e.api.moveDrop();
    expect(JSON.parse(e.store.get('bureau.places')!)).toEqual([['a2', 'p2']]);
    expect(e.log.toasts).toEqual(['Agent a2 part au 2e étage.']);
    expect(e.log.sounds).toEqual(['click', 'ding']);
    expect(e.log.applied).toBe(1);
    expect(e.log.moved).toEqual(['a2']);
    expect(e.log.relocated[0]).toMatch(/^a2@2:/);
    expect(p.floor).toBe(e.FLOORS[2]);
    expect(e.api.movedTo('a2')).toMatchObject({ id: 'p2' });
    expect(finish(p).phases).toEqual(['fall', 'land', 'flat', 'kneel', 'shake']);
  });

  test('back on their real floor: the place is forgotten', () => {
    const e = load(JSON.stringify([['a2', 'p2']]));
    const { p } = grab(e, 'a2', 2);
    e.api.moveDrag(SW + 100, e.FLOORS[1]!.y + 120);
    for (let i = 0; i < 30; i++) e.api.moveTick(1 / 60);
    e.api.moveDrop();
    expect(JSON.parse(e.store.get('bureau.places')!)).toEqual([]);
    expect(e.log.toasts).toEqual(['Agent a2 retourne à sa place, 1er étage.']);
    expect(e.api.movedTo('a2')).toBeNull();
    expect(p.floor).toBe(e.FLOORS[1]);
  });

  test('on the floor where they are shown but not on their real one: only the cell changes, the place stays', () => {
    const e = load(JSON.stringify([['a2', 'p2']]));
    const { p, fl } = grab(e, 'a2', 2);
    e.api.moveDrag(SW + 150, fl.y + 40);
    for (let i = 0; i < 30; i++) e.api.moveTick(1 / 60);
    e.api.moveDrop();
    expect(JSON.parse(e.store.get('bureau.places')!)).toEqual([['a2', 'p2']]);
    expect(e.log.toasts).toEqual([]);
    expect(e.log.applied).toBe(0);
    expect(p.floor).toBe(fl);
  });

  test('outside the building: they fall back where they were', () => {
    const e = load();
    const { p } = grab(e, 'a2');
    const [x, y] = [p.x, p.y];
    e.api.moveDrag(SW + 100, 5);   // the sky
    for (let i = 0; i < 30; i++) e.api.moveTick(1 / 60);
    e.api.moveDrop();
    expect(e.store.has('bureau.places')).toBe(false);
    expect(e.log.relocated).toEqual([]);
    expect(p.hand.go).toBe(true);
    expect(p.hand.h).toBeGreaterThan(14);                          // from a little higher than the lift
    expect([p.hand.tx, p.hand.ty]).toEqual([x, y]);
    expect(finish(p).phases).toEqual(['fall', 'land', 'flat', 'kneel', 'shake']);
  });

  test('Escape or a second finger: the same, from where they were', () => {
    const e = load();
    const { p } = grab(e, 'a2');
    const [x, y] = [p.x, p.y];
    e.api.moveDrag(SW + 200, e.FLOORS[2]!.y + 50);
    e.api.moveCancel();
    expect(e.api.MOVES.carry).toBeNull();
    expect(e.store.has('bureau.places')).toBe(false);
    expect(e.log.toasts).toEqual([]);
    expect(p.held).toBe(false);
    expect(p.visible).toBe(true);
    expect([p.hand.tx, p.hand.ty]).toEqual([x, y]);
    expect(p.floor).toBe(e.FLOORS[1]);
    e.api.moveCancel();   // nothing carried any more: nothing happens
    expect(finish(p).phases).toEqual(['fall', 'land', 'flat', 'kneel', 'shake']);
    expect(p.hand).toBeNull();
  });

  test('a floor still being built takes nobody: they fall back, the place is kept for when it is done', () => {
    const e = load();
    e.FLOORS[2]!.p = 0.4;
    const { p } = grab(e, 'a2');
    const [x, y] = [p.x, p.y];
    e.api.moveDrag(SW + 100, e.FLOORS[2]!.y + 120);
    for (let i = 0; i < 30; i++) e.api.moveTick(1 / 60);
    e.api.moveDrop();
    expect(JSON.parse(e.store.get('bureau.places')!)).toEqual([['a2', 'p2']]);
    expect(e.log.relocated).toEqual([]);
    expect([p.hand.tx, p.hand.ty]).toEqual([x, y]);
    expect(p.floor).toBe(e.FLOORS[1]);
  });

  test('somebody who leaves while held falls back and the life goes on to its end', () => {
    const e = load();
    const { p } = grab(e, 'a2');
    p.leaving = true;
    e.api.moveTick(1 / 60);
    expect(e.api.MOVES.carry).toBeNull();
    expect(p.hand.go).toBe(true);
    finish(p);
    expect(p.trip).toBe(0);
  });

  test('somebody who is gone while held: nothing to put down, nothing thrown', () => {
    const e = load();
    const { p } = grab(e, 'a2');
    p.gone = true;
    e.api.moveTick(1 / 60);
    expect(e.api.MOVES.carry).toBeNull();
    expect(p.visible).toBe(false);
  });

  test('the generator that ends early gives back everything', () => {
    const e = load();
    const { p } = grab(e, 'a2');
    p.co.next(0.016);
    e.api.moveCancel();
    p.co.next(0.016);
    p.co.next(0.016);
    p.co.return();   // removed from the building in the middle of the fall
    expect(p.hand).toBeNull();
    expect(p.trip).toBe(0);
    expect(p.held).toBe(false);
  });

  test('a drop with nobody carried does nothing', () => {
    const e = load();
    e.api.moveDrop();
    e.api.moveCancel();
    expect(e.log.toasts).toEqual([]);
    expect(e.store.has('bureau.places')).toBe(false);
  });

  test('moveBack puts a moved agent back and says false for the others', () => {
    const e = load(JSON.stringify([['a2', 'p2']]));
    expect(e.api.moveBack('a1')).toBe(false);
    expect(e.api.moveBack('a2')).toBe(true);
    expect(e.api.MOVES.places.size).toBe(0);
    expect(e.log.applied).toBe(1);
    expect(e.log.moved).toEqual(['a2']);
  });

  test('300 places at most, the oldest go first', () => {
    const many = Array.from({ length: 310 }, (_, i) => [`x${i}`, 'p2']);
    const e = load(JSON.stringify([...many, ['a2', 'p2']]));
    expect(e.api.moveBack('a2')).toBe(true);
    const kept = JSON.parse(e.store.get('bureau.places')!);
    expect(kept.length).toBe(300);
    expect(kept[0][0]).toBe('x10');
    expect(kept[299][0]).toBe('x309');
  });
});

describe('the frames of a person in hand (sprites.js)', () => {
  const api = new Function(`'use strict';\n${sprites}\nreturn { FRAME, SPRITE_W, SPRITE_H, sprSpecs, sprFrame, sprLower, sprTurn, drawSpriteSwing, spritePivot };`)() as {
    FRAME: { handUp1: number; dang0: number; dang1: number; dang2: number; squash: number; kneel: number; down: number; count: number }; SPRITE_W: number; SPRITE_H: number; sprSpecs: Record<string, unknown>[];
    sprFrame(look: unknown, spec: Record<string, unknown>, variant: string): (string | null)[];
    sprLower(rows: string[][], n: number): void; sprTurn(src: Uint8ClampedArray, w: number, h: number, cw: boolean): Uint8ClampedArray;
    drawSpriteSwing(g: unknown, sheet: unknown, frame: number, x: number, y: number, th: number): void;
    spritePivot(x: number, y: number, th: number): { x: number; y: number };
  };
  const look = { role: 'agent', skin: 'skinA', hair: 'ink', style: 'short', beard: false, top: 'steel', pants: 'night', shoe: 'ink', glasses: false, headphones: false, accent: null, badge: false, smoker: false, gardener: false, outfit: null };

  test('the table of frames matches the specs, the new ones are last', () => {
    expect(api.sprSpecs.length).toBe(api.FRAME.count);
    expect(api.FRAME.count).toBe(41);
    expect(api.FRAME.handUp1).toBe(29);
    expect([api.FRAME.dang0, api.FRAME.dang1, api.FRAME.dang2, api.FRAME.squash, api.FRAME.kneel]).toEqual([30, 31, 32, 33, 34]);
  });

  test('every new frame has pixels, feet on the last row, and differs from the others', () => {
    const seen = new Set<string>();
    for (let f = api.FRAME.dang0; f < api.FRAME.count; f++) {
      const cells = api.sprFrame(look, api.sprSpecs[f]!, '');
      expect(cells.length).toBe(api.SPRITE_W * api.SPRITE_H);
      expect(cells.some((c) => c !== null)).toBe(true);
      const lastRow = cells.slice((api.SPRITE_H - 2) * api.SPRITE_W, (api.SPRITE_H - 1) * api.SPRITE_W);   // the outline row sits under the feet
      expect(lastRow.some((c) => c === 'ink')).toBe(true);   // the shoes (ink) are there
      seen.add(cells.join('|'));
    }
    expect(seen.size).toBe(api.FRAME.count - api.FRAME.dang0);
  });

  test('the impact is lower than a standing person and the kneeling one in between', () => {
    const height = (f: number) => {
      const cells = api.sprFrame(look, api.sprSpecs[f]!, '');
      for (let y = 0; y < api.SPRITE_H; y++) for (let x = 0; x < api.SPRITE_W; x++) if (cells[y * api.SPRITE_W + x]) return api.SPRITE_H - y;
      return 0;
    };
    expect(height(api.FRAME.down)).toBeGreaterThan(height(api.FRAME.kneel));
    expect(height(api.FRAME.kneel)).toBeGreaterThan(height(api.FRAME.squash));
  });

  test('lowering takes rows out of the middle of the torso and keeps the count', () => {
    const rows = Array.from({ length: 18 }, (_, i) => Array.from({ length: 10 }, () => String.fromCharCode(97 + i)));
    api.sprLower(rows, 2);
    expect(rows.length).toBe(18);
    expect(rows.slice(0, 2).every((r) => r.every((c) => c === '.'))).toBe(true);
    expect(rows.map((r) => r[0]).join('')).not.toContain('k');   // row 10 went
    expect(rows.map((r) => r[0]).join('')).not.toContain('l');   // row 11 went
    expect(rows[17]!.every((c) => c === 'r')).toBe(true);        // the feet stay on the last row
  });

  test('a quarter turn moves the head to the left and back, pixel for pixel', () => {
    // 2 wide, 3 tall, the pixel number is its red channel
    const src = new Uint8ClampedArray(2 * 3 * 4);
    for (let i = 0; i < 6; i++) { src[i * 4] = i + 1; src[i * 4 + 3] = 255; }
    const ccw = api.sprTurn(src, 2, 3, false);   // 3 wide, 2 tall: the top row goes to the left column
    expect(Array.from({ length: 6 }, (_, i) => ccw[i * 4])).toEqual([2, 4, 6, 1, 3, 5]);
    const cw = api.sprTurn(src, 2, 3, true);
    expect(Array.from({ length: 6 }, (_, i) => cw[i * 4])).toEqual([5, 3, 1, 6, 4, 2]);
    expect(api.sprTurn(api.sprTurn(src, 2, 3, true), 3, 2, false)).toEqual(src);
  });

  test('swinging moves whole rows: upright is the plain sprite, leaning shifts the feet and lifts them a little', () => {
    const calls: number[][] = [];
    const g = { drawImage: (_s: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number) => { calls.push([sx, sy, sw, sh, dx, dy]); } };
    api.drawSpriteSwing(g, {}, 3, 50, 100, 0);
    expect(calls).toHaveLength(20);
    calls.forEach((c, r) => expect(c).toEqual([36, r, 12, 1, 44, 81 + r]));   // the plain drawSprite place: x - 6, y - 19 + row
    calls.length = 0;
    api.drawSpriteSwing(g, {}, 3, 50, 100, 0.5);
    expect(calls[19]![4]!).toBeGreaterThan(calls[0]![4]!);
    expect(calls[19]![5]!).toBe(100);                       // the feet stay where they were asked
    expect(calls[0]![5]!).toBeGreaterThan(81);              // the head swung down and aside
    expect(calls[19]![4]! - calls[0]![4]!).toBeCloseTo(18 * Math.sin(0.5), 0);
    calls.length = 0;
    api.drawSpriteSwing(g, {}, 3, 50, 100, -0.5);
    expect(calls[19]![4]!).toBeLessThan(calls[0]![4]!);
  });

  test('the pivot is where the feet hang from', () => {
    const p = api.spritePivot(50, 100, 0);
    expect([p.x, p.y]).toEqual([50, 82]);
    const q = api.spritePivot(50, 100, 0.4);
    expect(q.x + 18 * Math.sin(0.4)).toBeCloseTo(50, 5);
    expect(q.y + 18 * Math.cos(0.4)).toBeCloseTo(100, 5);
  });
});
