import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/*
 * The chatter of talk.js (docs/vue-pixel.md 1.11): two people at the same break place, a person at a break who walks to a colleague at
 * rest, two people at neighbouring desks who swap a few lines. dialogues.js and talk.js run in one scope, as in the page, with the people
 * of people.js replaced by plain objects and the walking by a generator that teleports.
 */
const root = join(import.meta.dir, '..');
const read = (name: string) => readFileSync(join(root, 'web', 'pixel', name), 'utf8');
const sources = `${read('dialogues.js')}\n${read('talk.js')}`;

type Person = Record<string, any>;
type Floor = { index: number; id: string; p: number; plan: { spots: Record<string, unknown>; council: null } };

function load(seed = 1) {
  let state = seed >>> 0;
  const rnd = (a: number, b: number) => {   // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return a + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (b - a);
  };
  const PEOPLE: Person[] = [];
  const FLOORS: Floor[] = [{ index: 0, id: 'f0', p: 1, plan: { spots: {}, council: null } }, { index: 1, id: 'f1', p: 1, plan: { spots: {}, council: null } }];
  const visits: { id: string; of: string }[] = [];
  const fakes = {
    PEOPLE, FLOORS, rnd, REDUCED: false,
    hash: (s: string) => s.length,
    personById: (id: string) => PEOPLE.find((p) => p.id === id) ?? null,
    personAssign: (p: Person, gen: (q: Person) => Generator) => {
      if (p.trip > 0) return false;
      p.act = null; p.prop = null; p.res.length = 0; p.pose = p.seated ? 'sit' : 'stand';
      p.co = gen(p);
      return true;
    },
    personCancel: (p: Person) => { p.co = null; p.act = null; },
    personVisitCell: (q: Person) => ({ x: q.cx + 1, y: q.cy, f: 'left' }),
    personFaceTo: () => {},
    personWalkTo: function* (p: Person, x: number, y: number) { p.cx = x; p.cy = y; p.pose = 'stand'; p.seated = false; yield; },
    personTravel: function* () { yield; },
    personArrive: function* () { yield; },
    actRelease: (p: Person) => { p.res.length = 0; },
    freeCellNear: (_plan: unknown, x: number, y: number) => [x, y],
    wrapText: (t: string) => [t],
    textWidth: (t: string) => t.length * 5,
    makeBuffer: (w: number, h: number) => ({ c: { width: w, height: h }, g: { clearRect() {} } }),
    rect: () => {},
    drawText: () => {},
  };
  const names = Object.keys(fakes);
  const api = new Function(...names, `'use strict';\n${sources}\nreturn { CONVERSATIONS, TALK_LOG, tickTalk, onTalk };`)(...names.map((n) => (fakes as Record<string, unknown>)[n])) as {
    CONVERSATIONS: any[]; TALK_LOG: any[]; tickTalk(dt: number): void; onTalk(fn: (e: any) => void): () => void;
  };
  const NO_DESK = null;
  let n = 0;
  const person = (floor: Floor, extra: Person = {}): Person => {
    const id = extra.id ?? `p${++n}`;
    const p: Person = {
      id, floor, cx: 10, cy: 10, x: 84, y: 87, present: true, visible: true, tz: null, conv: null, leaving: false, arriving: false, arrival: false,
      trip: 0, pose: 'stand', act: null, seated: false, desk: NO_DESK, seatId: null, info: { id, title: `Fil ${id}`, state: 'idle', role: 'agent' },
      res: [], prop: null, dir: 'down', hand: null, held: false, fun: null, cheer: 0, incOut: false, inCouncil: false, deliverPending: false,
      dirty: false, gone: false, nod: 0, alpha: 1, co: null, ...extra,
    };
    PEOPLE.push(p);
    return p;
  };
  const seated = (floor: Floor, cx: number, cy: number, state: string, extra: Person = {}) => {
    const id = extra.id ?? `s${++n}`;
    const desk = { id: `desk${id}` };
    return person(floor, { id, cx, cy, seated: true, desk, seatId: desk.id, pose: state === 'running' ? 'type' : 'sit', act: state === 'running' ? 'type' : null, info: { id, title: `Fil ${id}`, state, role: 'agent' }, ...extra });
  };
  const atBreak = (floor: Floor, cx: number, cy: number, act: string, extra: Person = {}) => person(floor, { cx, cy, act, pose: 'hold', ...extra });
  /** One simulated step of people.js: a person with a behaviour runs it, a person in a talk shows act 'chat'. */
  const step = (dt: number) => {
    for (const p of PEOPLE) {
      if (p.co && p.co.next(dt).done) p.co = null;
      if (p.conv) { if (p.act === null) p.act = 'chat'; } else if (p.act === 'chat') p.act = null;
    }
    api.tickTalk(dt);
  };
  const run = (seconds: number, stop?: () => boolean) => {
    for (let t = 0; t < seconds * 10; t++) { step(0.1); if (stop && stop()) return t / 10; }
    return seconds;
  };
  return { ...api, PEOPLE, FLOORS, person, seated, atBreak, step, run };
}

const chats = (e: ReturnType<typeof load>) => e.CONVERSATIONS.filter((c) => c.kind === 'chat');
const talks = (e: ReturnType<typeof load>) => new Set(e.TALK_LOG.map((l) => l.convId)).size;

describe('talk.js : bavardage entre deux postes voisins', () => {
  test('deux personnes assises à moins de 12 cases, en marche ou au repos, échangent deux ou trois répliques sans se lever', () => {
    const e = load();
    const a = e.seated(e.FLOORS[1]!, 7, 17, 'running');
    const b = e.seated(e.FLOORS[1]!, 16, 17, 'running');
    const t = e.run(60, () => chats(e).length > 0);
    expect(t).toBeLessThan(40);   // the first one 8 to 25 s after the floor is first looked at
    const c = chats(e)[0];
    expect(c.parts).toEqual(expect.arrayContaining([a, b]));
    expect(c.stage).toEqual([null, null]);
    e.run(30, () => chats(e).length === 0);
    const lines = e.TALK_LOG.filter((l) => l.convId === c.id);
    expect(lines.length === 2 || lines.length === 3).toBe(true);
    expect(lines.map((l) => l.idx)).toEqual(lines.length === 3 ? [0, 1, 0] : [0, 1]);
    for (const p of [a, b]) {   // nobody got up, the one at work types again
      expect(p.seated).toBe(true);
      expect([p.cx, p.cy]).toEqual(p === a ? [7, 17] : [16, 17]);
      expect(p.conv).toBeNull();
      expect(p.pose).toBe('type');
    }
  });

  test('trop loin (plus de 12 cases), pas d\'échange', () => {
    const e = load();
    e.seated(e.FLOORS[1]!, 7, 17, 'running');
    e.seated(e.FLOORS[1]!, 30, 17, 'running');
    e.run(180);
    expect(e.TALK_LOG.length).toBe(0);
  });

  test('jamais avec quelqu\'un qui attend, est en erreur, en file, ou à un autre étage', () => {
    const e = load();
    e.seated(e.FLOORS[1]!, 7, 17, 'running');
    for (const [k, state] of ['waiting', 'error', 'queued'].entries()) e.seated(e.FLOORS[1]!, 8 + k, 17, state);
    e.seated(e.FLOORS[0]!, 8, 17, 'running');
    e.run(240);
    expect(e.TALK_LOG.length).toBe(0);
  });

  test('un étage, un échange toutes les 25 à 60 s environ', () => {
    const e = load(5);
    e.seated(e.FLOORS[1]!, 7, 17, 'running');
    e.seated(e.FLOORS[1]!, 16, 17, 'running');
    e.run(600);
    const n = talks(e);
    expect(n).toBeGreaterThanOrEqual(8);   // 600 s / 60 s at worst
    expect(n).toBeLessThanOrEqual(24);     // 600 s / 25 s at best
  });

  test('pas pendant une prise en main, un rire, une fête, un trajet, une arrivée, un départ, ni dans la salle du conseil', () => {
    const blockers: Person[] = [{ hand: { phase: 'held' } }, { held: true }, { fun: { kind: 'laugh' } }, { cheer: 2 }, { trip: 1 }, { arriving: true }, { arrival: true }, { leaving: true }, { inCouncil: true }, { incOut: true }, { deliverPending: true }];
    for (const extra of blockers) {
      const e = load();
      e.seated(e.FLOORS[1]!, 7, 17, 'running', extra);
      e.seated(e.FLOORS[1]!, 12, 17, 'idle', extra);
      e.run(200);
      expect(e.TALK_LOG.length).toBe(0);
    }
  });

  test('au plus deux bavardages à la fois, 25 s de repos par personne', () => {
    const e = load(3);
    for (const fl of e.FLOORS) {
      for (let k = 0; k < 4; k++) e.seated(fl, 7 + k * 2, 17, 'running');
      for (let k = 0; k < 4; k++) e.seated(fl, 7 + k * 2, 22, 'idle');
    }
    let most = 0;
    const starts = new Map<string, number[]>();
    const seen = new Set<string>();
    for (let t = 0; t < 3000; t++) {
      e.step(0.1);
      most = Math.max(most, chats(e).length);
      for (const c of chats(e)) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        for (const p of c.parts) starts.set(p.id, [...(starts.get(p.id) ?? []), t / 10]);
      }
    }
    expect(most).toBeLessThanOrEqual(2);
    expect(most).toBeGreaterThanOrEqual(1);
    expect(Math.max(...[...starts.values()].map((list) => list.length))).toBeGreaterThanOrEqual(3);   // the rule is tested on people who chat again and again
    for (const list of starts.values()) for (let i = 1; i < list.length; i++) expect(list[i]! - list[i - 1]!).toBeGreaterThanOrEqual(25);
  });
});

describe('talk.js : une personne en pause va voir un collègue', () => {
  test('sans voisin à sa pause, elle marche jusqu\'à un collègue assis qui est au repos, et ils bavardent', () => {
    const e = load(2);
    const fl = e.FLOORS[1]!;
    const host = e.seated(fl, 20, 30, 'idle', { id: 'host' });
    const visitor = e.atBreak(fl, 5, 5, 'window', { id: 'visitor' });
    const t = e.run(30, () => chats(e).length > 0);
    expect(t).toBeLessThan(10);
    const c = chats(e)[0];
    expect(c.parts).toEqual([visitor, host]);
    expect(c.stage[0]).toMatchObject({ x: 21, y: 30, f: 'left' });   // the cell next to the host: personVisitCell
    expect(c.stage[1]).toBeNull();
    e.run(30, () => chats(e).length === 0);
    expect([visitor.cx, visitor.cy]).toEqual([21, 30]);
    expect(host.seated).toBe(true);
    expect([host.cx, host.cy]).toEqual([20, 30]);
    expect(TALK(e, c.id)[0].idx).toBe(0);   // the visitor speaks first
  });

  test('le collègue qui reste en pause garde sa tasse, sa pose et sa place', () => {
    const e = load(2);
    const fl = e.FLOORS[1]!;
    const cup = e.atBreak(fl, 20, 30, 'coffee', { id: 'cup', prop: 'cup', pose: 'hold', dir: 'down' });
    const spot = { by: cup as Person | null };
    cup.res.push(spot);
    const rail = e.atBreak(fl, 3, 3, 'rail', { id: 'rail', pose: 'stand', dir: 'up' });
    e.run(30, () => chats(e).length > 0);
    const c = chats(e)[0];
    expect(c).toBeDefined();
    const host: Person = c.parts[1];
    expect(c.parts[0]).not.toBe(host);
    expect([cup, rail]).toContain(host);
    e.run(2);
    if (host === cup) {
      expect(cup.prop).toBe('cup');
      expect(cup.pose).toBe('hold');
      expect(cup.res).toEqual([spot]);
      expect(spot.by).toBe(cup);
    } else {
      expect(rail.dir).toBe('up');
    }
  });

  test('on ne dérange ni quelqu\'un qui travaille, ni un autre étage, ni quelqu\'un qui marche ou dort, ni une visite au conseil', () => {
    const e = load(4);
    const fl = e.FLOORS[1]!;
    e.atBreak(fl, 5, 5, 'window', { id: 'visitor' });
    e.seated(fl, 20, 30, 'running');
    e.seated(fl, 22, 30, 'waiting');
    e.seated(e.FLOORS[0]!, 20, 30, 'idle');
    e.atBreak(fl, 24, 30, 'sleep');
    e.atBreak(fl, 26, 30, 'coffee', { pose: 'walk' });
    e.atBreak(fl, 28, 30, 'coffee', { inCouncil: true });
    e.run(120);
    expect(e.TALK_LOG.length).toBe(0);
  });

  test('un seul bavardage par pause : après la discussion, la personne ne repart pas aussitôt voir quelqu\'un', () => {
    const e = load(6);
    const fl = e.FLOORS[1]!;
    const host = e.seated(fl, 20, 30, 'idle', { id: 'host' });
    const visitor = e.atBreak(fl, 5, 5, 'window', { id: 'visitor' });
    e.run(60);
    expect(talks(e)).toBe(1);   // the visitor stays at its window act: no second visit before it changes
    expect(visitor.cx).toBe(21);
    expect(host.cx).toBe(20);
  });
});

function TALK(e: ReturnType<typeof load>, id: string) {
  return e.TALK_LOG.filter((l) => l.convId === id);
}
