import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* cat.js and floorplan.js in one scope, as in the page (real floor plans), with the rest of the page faked around them. */
const root = join(import.meta.dir, '..');
const floorplan = readFileSync(join(root, 'web', 'pixel', 'floorplan.js'), 'utf8');
const source = readFileSync(join(root, 'web', 'pixel', 'cat.js'), 'utf8');

type Desk = { id: string; where: string; x: number; y: number; w: number; ownerId: string | null; work?: unknown; seat: { x: number; y: number }; sit: { x: number; y: number } };
type Plan = { width: number; cols: number; rows: number; blocked: Uint8Array; desks: Desk[] };
type Floor = { index: number; id: string; y: number; dy: number; p: number; plan: Plan; build?: unknown; ghost?: boolean };
type Person = Record<string, any>;
type State = {
  kind: string; floor: number; state: string; then: string; x: number; y: number; lift: number; alpha: number; shape: string; face: number;
  desk: string | null; poke: number; say: string; who: string | null; wait: number;
} | null;
type Api = {
  CAT: { choice: string; visit: any; wait: number };
  CAT_CHOICES: Record<string, string>;
  catInit(): void;
  catChoice(): string;
  catSetChoice(c: string): string;
  catTick(dt: number): void;
  catDrawables(fl: Floor): { sy: number; draw(g: unknown, T: number): void }[];
  drawCatOver(g: unknown, fl: Floor, T: number): void;
  catAt(fl: Floor, x: number, y: number): boolean;
  catPoke(): boolean;
  catCanCarry(): boolean;
  catHeld(): boolean;
  catGrab(sx: number, sy: number): boolean;
  catDrag(sx: number, sy: number): void;
  catDrop(): void;
  catCancel(): void;
  drawCatHeld(g: unknown, tg: unknown, cam: { x: number; y: number }, T: number): void;
  catTrigger(kind?: string): { ok: boolean; text: string };
  catState(): State;
  catPreview(kind: string, canvas: unknown): void;
  kitShapes: Record<string, string[]>;
  kitLooks: Record<string, { colours: Record<string, string>; sleep: string[] }>;
  kitBase: Record<string, number>;
  freeCellNear(plan: Plan, cx: number, cy: number): [number, number];
};

const agent = (id: string, role: string, parentId: string | null, createdAt: number) =>
  ({ id, title: `Agent ${id}`, role, service: null, parentId, state: 'running', createdAt });
const office = () => ({
  projects: [{ id: 'p1', name: 'Un' }],
  teams: [{
    id: 'c1', title: 'Chef', projectId: 'p1', projectName: 'Un', mission: null, lastActivity: 5,
    // three agents: a room of two columns, four desks of agents, one with no owner (room:m1#4)
    agents: [agent('c1', 'chef', null, 1), agent('m1', 'manager', 'c1', 2), agent('a1', 'agent', 'm1', 3), agent('a2', 'agent', 'm1', 4), agent('a3', 'agent', 'm1', 5)],
  }],
});

function load(opts: { saved?: string; reduced?: boolean } = {}) {
  const store = new Map<string, string>();
  if (opts.saved !== undefined) store.set('bureau.chat', opts.saved);
  const log = { sounds: [] as string[], reserved: [] as number[][], rects: 0, images: [] as number[][] };
  let seed = 11;
  const rnd = (a: number, b: number) => {   // mulberry32: the same visits on every run
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return a + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (b - a);
  };
  const FLOORS: Floor[] = [];
  const PEOPLE: Person[] = [];
  const NAV = { mode: 'floor', floor: 0 };
  const fakes = {
    localStorage: { getItem: (k: string) => (store.has(k) ? store.get(k)! : null), setItem: (k: string, v: string) => { store.set(k, String(v)); } },
    FLOORS, PEOPLE, NAV, REDUCED: !!opts.reduced, rnd,
    floorCam: { screenToWorld: (x: number, y: number) => ({ x, y }) },
    clamp: (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)),
    soundAt: (name: string) => { log.sounds.push(name); },
    makeBuffer: (w: number, h: number) => ({ c: { w, h }, g: {} }),
    rect: () => { log.rects++; },
    textWidth: (s: string) => s.length * 5, drawText: () => {}, FONT_H: 11,
    bubbleReserve: (fl: Floor, x: number, y: number, w: number, h: number) => { log.reserved.push([fl.index, x, y, w, h]); },
    navUnfollow: () => false,
  };
  const names = Object.keys(fakes);
  const code = `'use strict';\n${floorplan}\n${source}\nreturn { CAT, CAT_CHOICES, catInit, catChoice, catSetChoice, catTick, catDrawables, drawCatOver, catAt, catPoke,
    catCanCarry, catHeld, catGrab, catDrag, catDrop, catCancel, drawCatHeld, catTrigger, catState, catPreview, kitShapes, kitLooks, kitBase, freeCellNear,
    planBuilding, buildingCols, layoutFloor, floorTop };`;
  const api = new Function(...names, code)(...names.map((n) => (fakes as Record<string, unknown>)[n])) as Api & {
    planBuilding(o: unknown, memo: null): { floors: any[] }; buildingCols(s: any[]): number; layoutFloor(s: any, cols: number): Plan; floorTop(i: number, n: number): number;
  };
  const specs = api.planBuilding(office(), null).floors;
  const cols = api.buildingCols(specs);
  specs.forEach((spec: any, i: number) => FLOORS.push({ index: i, id: spec.id, y: api.floorTop(i, specs.length), dy: 0, p: 1, plan: api.layoutFloor(spec, cols) }));
  const fl = FLOORS.find((f) => f.id === 'p1')!;
  NAV.floor = fl.index;
  const relayout = () => api.layoutFloor(specs[fl.index], cols);
  return { api, store, log, FLOORS, PEOPLE, NAV, fl, relayout };
}

type Env = ReturnType<typeof load>;

/** Steps of 50 ms until `ok` holds; the seconds it took. Fails after `max` seconds. */
function until(e: Env, ok: () => boolean, max = 200): number {
  for (let i = 0; i < max * 20; i++) {
    if (ok()) return i / 20;
    e.api.catTick(0.05);
  }
  throw new Error('never: ' + JSON.stringify(e.api.catState()));
}
const run = (e: Env, s: number) => { for (let i = 0; i < Math.round(s * 20); i++) e.api.catTick(0.05); };
const state = (e: Env) => e.api.catState();
const at = (e: Env, s: string) => () => state(e)?.state === s;
const roomDesks = (fl: Floor) => fl.plan.desks.filter((d) => d.where.indexOf('office:') !== 0);
/** Somebody seated at every desk of the rooms but `keep`. */
const seatAllBut = (e: Env, keep: Desk | null) => {
  for (const d of roomDesks(e.fl)) if (d !== keep) e.PEOPLE.push({ id: 's-' + d.id, floor: e.fl, seated: true, seatId: d.id, present: true, visible: true, x: d.sit.x, y: d.sit.y });
};
const standing = (e: Env, id: string, cx: number, cy: number): Person => {
  const p: Person = {
    id, floor: e.fl, x: cx * 8 + 4, y: cy * 8 + 7, cx, cy, present: true, visible: true, tz: null, hand: null, held: false, seated: false, seatId: null,
    gone: false, leaving: false, arriving: false, arrival: false, pose: 'stand',
  };
  e.PEOPLE.push(p);
  return p;
};

describe('cat.js : réglage', () => {
  test('au hasard par défaut, gardé, une valeur inconnue ignorée', () => {
    const e = load();
    expect(e.api.catChoice()).toBe('hasard');
    expect(e.api.catSetChoice('noir')).toBe('noir');
    expect(e.store.get('bureau.chat')).toBe('noir');
    expect(e.api.catSetChoice('tigre')).toBe('noir');
    expect(load({ saved: 'gris' }).api.catChoice()).toBe('gris');
    expect(load({ saved: 'tigre' }).api.catChoice()).toBe('hasard');
    expect(Object.keys(e.api.CAT_CHOICES)).toEqual(['hasard', 'roux', 'noir', 'gris', 'non']);
  });

  test('pas de chat : personne ne vient, même après longtemps', () => {
    const e = load({ saved: 'non' });
    e.api.catInit();
    run(e, 120);
    expect(state(e)).toBeNull();
    expect(e.api.catTrigger('roux')).toEqual({ ok: false, text: 'Le chat est sur « Pas de chat » dans Réglages.' });
  });

  test('un autre chat choisi pendant une visite : il s\'efface et le bon arrive vite', () => {
    const e = load({ saved: 'roux' });
    e.api.catTrigger();
    run(e, 3);
    expect(state(e)!.kind).toBe('roux');
    e.api.catSetChoice('hasard');
    expect(state(e)!.state).not.toBe('fade');                     // at random: the red one may stay
    e.api.catSetChoice('noir');
    expect(state(e)!.state).toBe('fade');
    until(e, () => state(e) === null, 2);
    expect(e.api.CAT.wait).toBeLessThanOrEqual(1.5);
    until(e, () => state(e) !== null, 3);
    expect(state(e)!.kind).toBe('noir');
  });
});

describe('cat.js : une visite', () => {
  test('la première après 4 à 10 s, sur l\'étage affiché, par l\'escalier ou l\'ascenseur', () => {
    const e = load({ saved: 'roux' });
    e.api.catInit();
    expect(e.api.CAT.wait).toBeGreaterThanOrEqual(4);
    expect(e.api.CAT.wait).toBeLessThan(10);
    const waited = until(e, () => state(e) !== null, 12);
    expect(waited).toBeGreaterThanOrEqual(4);
    const s = state(e)!;
    expect(s.floor).toBe(e.fl.index);
    expect(s.x < 0 || s.x > e.fl.plan.width).toBe(true);          // out of sight at first
    expect(s.alpha).toBe(0);
  });

  test('pas dans la vue avancée ni sur un étage en chantier', () => {
    const e = load({ saved: 'roux' });
    e.api.catInit();
    e.NAV.mode = 'advanced';
    run(e, 15);
    expect(state(e)).toBeNull();
    expect(e.api.catTrigger().text).toBe('Va sur un étage construit pour essayer.');
    e.NAV.mode = 'floor';
    e.fl.p = 0.5;
    run(e, 2);
    expect(state(e)).toBeNull();
    e.fl.p = 1;
    run(e, 0.1);
    expect(state(e)).not.toBeNull();
  });

  test('il va au poste libre, s\'assoit, saute sur le clavier, tourne, dort, puis s\'en va', () => {
    const e = load({ saved: 'roux' });
    const keep = roomDesks(e.fl)[2]!;
    seatAllBut(e, keep);
    expect(e.api.catTrigger()).toEqual({ ok: true, text: 'Le chat arrive : roux, en boule' });
    const seen: string[] = [];
    let lifted = 0;
    until(e, () => {
      const s = state(e);
      if (s && seen[seen.length - 1] !== s.state) seen.push(s.state);
      if (s && s.state === 'up') lifted = Math.max(lifted, s.lift);
      return s?.state === 'sleep';
    }, 120);
    expect(seen).toEqual(['walk', 'sit', 'up', 'turn', 'sleep']);
    expect(lifted).toBeGreaterThan(6);                            // the arc of the hop
    const s = state(e)!;
    expect(s.desk).toBe(keep.id);
    expect([s.x, s.y]).toEqual([keep.x + keep.w / 2, keep.y + 7]); // on the keyboard
    expect(['ball', 'ballT']).toContain(s.shape);
    expect(e.api.catDrawables(e.fl)[0]!.sy).toBe(keep.y + 13);   // just after the desk
    until(e, at(e, 'wake'), 75);
    until(e, at(e, 'down'), 2);
    until(e, () => state(e) === null, 120);
    expect(e.api.CAT.wait).toBeGreaterThanOrEqual(20);
    expect(e.api.CAT.wait).toBeLessThan(60);
  });

  test('d\'abord un poste sans agent, sinon celui d\'un agent absent ; jamais un poste occupé, en travaux ou de chef', () => {
    const e = load({ saved: 'noir' });
    e.api.catTrigger();
    until(e, at(e, 'sleep'), 120);
    expect(state(e)!.desk).toBe('room:m1#4');                     // the only desk with no owner
    const f = load({ saved: 'noir' });
    const desks = roomDesks(f.fl), keep = desks[1]!;
    desks[0]!.work = { part: 7 };
    f.PEOPLE.push(...desks.slice(2).map((d) => ({ id: 'p-' + d.id, floor: f.fl, seated: true, seatId: d.id, present: true, visible: true, x: d.sit.x, y: d.sit.y })));
    f.api.catTrigger();
    until(f, at(f, 'sleep'), 120);
    expect(state(f)!.desk).toBe(keep.id);                         // its agent is away
    expect(keep.ownerId).toBe('a1');
  });

  test('le poste pris pendant sa sieste : il se réveille et s\'en va', () => {
    const e = load({ saved: 'roux' });
    const keep = roomDesks(e.fl)[0]!;
    seatAllBut(e, keep);
    e.api.catTrigger();
    until(e, at(e, 'sleep'), 120);
    keep.ownerId = 'a9';                                          // a new agent gets the desk: it sleeps on until they sit
    run(e, 1);
    expect(state(e)!.state).toBe('sleep');
    e.PEOPLE.push({ id: 'a9', floor: e.fl, seated: true, seatId: keep.id, present: true, visible: true, x: keep.sit.x, y: keep.sit.y });
    e.api.catTick(0.05);
    expect(state(e)!.state).toBe('wake');
    until(e, () => state(e)?.state === 'walk' && state(e)?.then === 'gone', 3);
    expect(state(e)!.desk).toBeNull();
  });

  test('un nouveau plan de l\'étage : il reste sur le même poste s\'il est toujours libre', () => {
    const e = load({ saved: 'roux' });
    e.api.catTrigger();
    until(e, at(e, 'sleep'), 120);
    const id = state(e)!.desk;
    e.fl.plan = e.relayout();
    e.api.catTick(0.05);
    expect(state(e)!.state).toBe('sleep');
    expect(state(e)!.desk).toBe(id);
    expect(e.api.CAT.visit.desk).toBe(e.fl.plan.desks.find((d) => d.id === id));
  });

  test('aucun poste libre : il s\'assoit un moment ailleurs puis repart', () => {
    const e = load({ saved: 'roux' });
    seatAllBut(e, null);
    e.api.catTrigger();
    until(e, at(e, 'rest'), 120);
    expect(state(e)!.desk).toBeNull();
    const s = state(e)!;
    expect(e.fl.plan.blocked[Math.floor(s.y / 8) * e.fl.plan.cols + Math.floor(s.x / 8)]).toBe(0);
    until(e, () => state(e) === null, 120);
  });

  test('l\'étage disparaît : la visite s\'arrête', () => {
    const e = load({ saved: 'roux' });
    e.api.catTrigger();
    run(e, 2);
    e.FLOORS.splice(e.FLOORS.indexOf(e.fl), 1);
    e.api.catTick(0.05);
    expect(state(e)).toBeNull();
  });

  test('il entre en fondu et sort en fondu', () => {
    const e = load({ saved: 'roux' });
    e.api.catTrigger();
    const alphas: number[] = [];
    until(e, () => { alphas.push(state(e)!.alpha); return state(e)!.alpha === 1; }, 5);
    expect(alphas.some((a) => a > 0 && a < 1)).toBe(true);
  });
});

describe('cat.js : le gris', () => {
  /** The grey cat comes in; the doorway cell it comes through (the stairs on the left, the lift on the right). */
  const comeIn = (e: Env) => {
    e.api.catTrigger();
    const left = state(e)!.x < 0;
    return left ? [1, 41] : [e.fl.plan.cols - 2, 41];
  };

  test('en chemin, il se frotte aux jambes de quelqu\'un debout près de lui, s\'arrête quand il marche, puis va dormir', () => {
    const e = load({ saved: 'gris' });
    const door = comeIn(e);
    const c = e.api.freeCellNear(e.fl.plan, door[0]! + (door[0] === 1 ? 4 : -4), 39);
    const q = standing(e, 'q1', c[0], c[1]);
    const far = e.api.freeCellNear(e.fl.plan, 31, 10);
    standing(e, 'q0', far[0], far[1]).conv = { id: 'loin' };     // in a talk, but too far from its way
    until(e, at(e, 'rub'), 30);
    expect(state(e)!.who).toBe('q1');
    expect(Math.abs(state(e)!.x - q.x)).toBeLessThanOrEqual(8);
    expect(state(e)!.face).toBe(state(e)!.x > q.x ? -1 : 1);     // it faces the legs
    expect(e.log.sounds).toContain('purr');
    q.pose = 'walk';
    e.api.catTick(0.05);
    expect(state(e)!.state).toBe('walk');
    expect(state(e)!.who).toBeNull();
    until(e, at(e, 'sleep'), 120);
    expect(['long', 'longT']).toContain(state(e)!.shape);
    q.pose = 'stand';
    run(e, 5);
    expect(state(e)!.state).toBe('sleep');                        // once a visit
  });

  test('quelqu\'un en discussion avant quelqu\'un debout, et il le suit s\'il se décale un peu', () => {
    const e = load({ saved: 'gris' });
    const door = comeIn(e), dx = door[0] === 1 ? 1 : -1;
    const a = e.api.freeCellNear(e.fl.plan, door[0]! + dx * 2, 40), b = e.api.freeCellNear(e.fl.plan, door[0]! + dx * 4, 40);
    standing(e, 'q1', a[0], a[1]);
    const q2 = standing(e, 'q2', b[0], b[1]);
    q2.conv = { id: 'c' };
    until(e, () => state(e)!.who !== null, 5);
    expect(state(e)!.who).toBe('q2');
    const c = e.api.freeCellNear(e.fl.plan, b[0] + dx * 2, b[1]);
    Object.assign(q2, { cx: c[0], cy: c[1], x: c[0] * 8 + 4, y: c[1] * 8 + 7 });   // a step aside, still talking
    until(e, at(e, 'rub'), 30);
    expect(state(e)!.who).toBe('q2');
    expect(Math.abs(state(e)!.x - q2.x)).toBeLessThanOrEqual(8);
  });

  test('pris en main par la peau du cou, lâché : il retombe sur ses pattes sur une case libre, puis repart', () => {
    const e = load({ saved: 'gris' });
    e.api.catTrigger();
    until(e, at(e, 'sleep'), 120);
    const s = state(e)!;
    const sx = 56 + s.x, sy = e.fl.y + s.y - 4;
    expect(e.api.catCanCarry()).toBe(true);
    expect(e.api.catGrab(sx, sy)).toBe(true);
    expect(e.api.catHeld()).toBe(true);
    expect(state(e)!.shape).toBe('dangle');
    expect(state(e)!.say).toBe('Mrrraou !');
    expect(e.api.catDrawables(e.fl)).toEqual([]);                 // drawn on the label layer meanwhile
    expect(e.api.catAt(e.fl, s.x, s.y - 2)).toBe(false);
    e.api.catDrag(56 + 120, e.fl.y + 300 - 19);                   // the feet 13 px under the hand, the ground 6 px lower
    e.api.catDrop();
    const l = state(e)!;
    expect(l.state).toBe('land');
    expect(l.lift).toBeGreaterThan(0);
    expect(e.fl.plan.blocked[Math.floor(l.y / 8) * e.fl.plan.cols + Math.floor(l.x / 8)]).toBe(0);
    expect(Math.hypot(l.x - 120, l.y - 300)).toBeLessThan(24);
    until(e, () => state(e)?.state === 'walk', 3);
    expect(state(e)!.then).toBe('gone');
  });

  test('Échap ou un second doigt : il retombe à côté du bureau où il dormait', () => {
    const e = load({ saved: 'gris' });
    const keep = roomDesks(e.fl)[0]!;
    seatAllBut(e, keep);
    e.api.catTrigger();
    until(e, at(e, 'sleep'), 120);
    e.api.catGrab(0, 0);
    e.api.catDrag(500, 500);
    e.api.catCancel();
    const s = state(e)!;
    expect(s.state).toBe('land');
    expect([s.x, s.y]).toEqual([keep.sit.x + 10, keep.sit.y]);
  });

  test('lâché hors de son étage : il retombe où il était', () => {
    const e = load({ saved: 'gris' });
    e.api.catTrigger();
    until(e, () => state(e)?.state === 'walk' && state(e)!.alpha === 1, 10);
    const s = state(e)!;
    e.api.catGrab(0, 0);
    e.api.catDrag(-500, -500);
    e.api.catDrop();
    expect([state(e)!.x, state(e)!.y]).toEqual([s.x, s.y]);
  });

  test('le roux et le noir ne se prennent pas en main', () => {
    for (const kind of ['roux', 'noir']) {
      const e = load({ saved: kind });
      e.api.catTrigger();
      run(e, 3);
      expect(e.api.catCanCarry()).toBe(false);
      expect(e.api.catGrab(0, 0)).toBe(false);
    }
  });

  test('le gris tenu se dessine sur le calque des noms, avec la main et sa bulle', () => {
    const e = load({ saved: 'gris' });
    e.api.catTrigger();
    run(e, 3);
    e.api.catGrab(100, 100);
    const calls: string[] = [];
    const ctx = (name: string, w: number) => ({
      canvas: { width: w }, globalAlpha: 1,
      setTransform: (k: number) => { calls.push(`${name}:t${k}`); },
      drawImage: () => { calls.push(`${name}:img`); },
    });
    const g = ctx('g', 200), tg = ctx('tg', 600);
    e.api.drawCatHeld(g, tg, { x: 0, y: 0 }, 1);
    expect(calls).toEqual(['g:t1', 'tg:t3', 'tg:img', 'tg:t1']);
    expect(g.globalAlpha).toBe(1);
  });
});

describe('cat.js : un clic', () => {
  test('endormi : il ouvre un oeil et répond, la bulle réserve sa place', () => {
    const e = load({ saved: 'roux' });
    e.api.catTrigger();
    until(e, at(e, 'sleep'), 120);
    const s = state(e)!;
    expect(e.api.catAt(e.fl, s.x, s.y - 2)).toBe(true);
    expect(e.api.catAt(e.fl, s.x, s.y - 40)).toBe(false);
    expect(e.api.catPoke()).toBe(true);
    expect(state(e)!.shape).toBe('ballE');
    expect(state(e)!.say).toBe('Miaou ?');
    expect(e.log.sounds).toContain('meow');
    e.api.drawCatOver({ globalAlpha: 1 }, e.fl, 1);
    expect(e.log.reserved.length).toBe(1);
    expect(e.log.reserved[0]![0]).toBe(e.fl.index);
    run(e, 1.5);
    expect(state(e)!.say).toBe('');
    expect(['ball', 'ballT']).toContain(state(e)!.shape);
  });

  test('en marche : il s\'arrête pour miauler, puis reprend', () => {
    const e = load({ saved: 'noir' });
    e.api.catTrigger();
    until(e, () => state(e)?.state === 'walk' && state(e)!.alpha === 1, 10);
    e.api.catPoke();
    const a = state(e)!;
    expect(a.shape).toBe('meow');
    expect(a.say).toBe('Miaou !');
    run(e, 1);
    expect([state(e)!.x, state(e)!.y]).toEqual([a.x, a.y]);
    run(e, 1);
    expect([state(e)!.x, state(e)!.y]).not.toEqual([a.x, a.y]);
  });

  test('pas de chat : un clic ne fait rien', () => {
    const e = load();
    expect(e.api.catPoke()).toBe(false);
  });
});

describe('cat.js : dessin', () => {
  test('le noir allume l\'écran du poste libre, qui tape des z', () => {
    const e = load({ saved: 'noir' });
    e.api.catTrigger();
    until(e, at(e, 'sleep'), 120);
    const g = { globalAlpha: 1, drawImage: () => {} };
    const dr = e.api.catDrawables(e.fl);
    expect(dr.length).toBe(1);
    expect(e.api.catDrawables(e.fl)).toBe(dr);                    // the same array every frame
    e.log.rects = 0;
    dr[0]!.draw(g, 1);
    const withScreen = e.log.rects;
    expect(g.globalAlpha).toBe(1);
    const r = load({ saved: 'roux' });
    r.api.catTrigger();
    until(r, at(r, 'sleep'), 120);
    r.log.rects = 0;
    r.api.catDrawables(r.fl)[0]!.draw({ globalAlpha: 1, drawImage: () => {} }, 1);
    expect(withScreen).toBeGreaterThan(r.log.rects + 2);         // the screen and its z's
  });

  test('mouvement réduit : pas d\'arc au saut', () => {
    const e = load({ saved: 'roux', reduced: true });
    e.api.catTrigger();
    let lifted = 0;
    until(e, () => { const s = state(e)!; if (s.state === 'up') lifted = Math.max(lifted, s.lift); return s.state === 'sleep'; }, 120);
    expect(lifted).toBe(0);
  });

  test('les formes : des rangées de même largeur, des lettres que chaque chat sait colorier', () => {
    const e = load();
    for (const [name, rows] of Object.entries(e.api.kitShapes)) {
      for (const row of rows) expect(row.length).toBe(rows[0]!.length);
      const base = e.api.kitBase[name] ?? rows.length - 1;
      expect(base).toBeLessThan(rows.length);
      for (const look of Object.values(e.api.kitLooks)) for (const row of rows) for (const ch of row) if (ch !== '.') expect(look.colours[ch]).toBeDefined();
    }
    for (const look of Object.values(e.api.kitLooks)) for (const s of look.sleep) expect(e.api.kitShapes[s]).toBeDefined();
  });

  test('la vignette des réglages : le chat assis, un pixel par pixel', () => {
    const e = load();
    const canvas = { width: 0, height: 0, getContext: () => ({}) };
    e.api.catPreview('gris', canvas);
    expect([canvas.width, canvas.height]).toEqual([11, 9]);
    expect(e.log.rects).toBeGreaterThan(30);
  });
});

describe('cat.js : hygiène', () => {
  const PUBLIC = ['CAT', 'CAT_CHOICES', 'catInit', 'catChoice', 'catSetChoice', 'catTick', 'catDrawables', 'drawCatOver', 'catAt', 'catPoke',
    'catCanCarry', 'catHeld', 'catGrab', 'catDrag', 'catDrop', 'catCancel', 'drawCatHeld', 'catTrigger', 'catState', 'catPreview'];
  const names = [...source.matchAll(/^(?:async\s+)?(?:function\s*\*?|const|let|var|class)\s+([A-Za-z0-9_$]+)/gm)].map((m) => m[1]!);

  test('chaque nom est public ou porte le préfixe kit, chaque nom public est déclaré', () => {
    for (const n of names) expect(PUBLIC.includes(n) || n.startsWith('kit')).toBe(true);
    for (const n of PUBLIC) expect(names).toContain(n);
  });

  test('ni tiret long, ni emoji, LF seulement, rien de distant, rien ne tourne au chargement', () => {
    expect(new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`).test(source)).toBe(false);
    expect(/\p{Extended_Pictographic}/u.test(source)).toBe(false);
    expect(source.includes('\r')).toBe(false);
    expect(/https?:\/\//.test(source)).toBe(false);
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const line of code.split('\n')) expect(/^(?:[a-zA-Z_$][\w$.]*\(|for\b|if\b|while\b)/.test(line)).toBe(false);
  });
});
