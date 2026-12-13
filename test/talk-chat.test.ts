import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/*
 * The chatter of talk.js (docs/vue-pixel.md 1.11): two people at the same break place (up to two more join), a person at a break who walks to
 * a colleague at rest (a third person at rest near it joins), two people at neighbouring desks who swap a few lines (a third seated near
 * them adds one). dialogues.js and talk.js run in one scope, as in the page, with the people of people.js replaced by plain objects and the
 * walking by a generator that teleports.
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
  const faces = new Map<Person, Person>();   // who looks at whom, as of the last personFaceTo
  const FLOORS: Floor[] = [{ index: 0, id: 'f0', p: 1, plan: { spots: {}, council: null } }, { index: 1, id: 'f1', p: 1, plan: { spots: {}, council: null } }];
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
    personFaceTo: (p: Person, o: Person) => { faces.set(p, o); },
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
  return { ...api, PEOPLE, FLOORS, faces, person, seated, atBreak, step, run };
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

  test('au plus quatre bavardages à la fois et deux par étage, 25 s de repos par personne', () => {
    const e = load(3);
    e.FLOORS.push({ index: 2, id: 'f2', p: 1, plan: { spots: {}, council: null } });
    for (const fl of e.FLOORS) {
      for (let k = 0; k < 4; k++) e.seated(fl, 7 + k * 2, 17, 'running');
      for (let k = 0; k < 4; k++) e.seated(fl, 7 + k * 2, 22, 'idle');
    }
    let most = 0;
    let mostOnFloor = 0;
    const starts = new Map<string, number[]>();
    const seen = new Set<string>();
    for (let t = 0; t < 6000; t++) {
      e.step(0.1);
      most = Math.max(most, chats(e).length);
      for (const fl of e.FLOORS) mostOnFloor = Math.max(mostOnFloor, chats(e).filter((c) => c.floor === fl).length);
      for (const c of chats(e)) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        for (const p of c.parts) starts.set(p.id, [...(starts.get(p.id) ?? []), t / 10]);
      }
    }
    expect(most).toBeGreaterThanOrEqual(2);
    expect(most).toBeLessThanOrEqual(4);
    expect(mostOnFloor).toBeLessThanOrEqual(2);
    expect(Math.max(...[...starts.values()].map((list) => list.length))).toBeGreaterThanOrEqual(3);   // the rule is tested on people who chat again and again
    for (const list of starts.values()) for (let i = 1; i < list.length; i++) expect(list[i]! - list[i - 1]!).toBeGreaterThanOrEqual(25);
  });

  test('quatre bavardages en même temps, jamais plus de deux sur un étage, même quand les pauses en proposent six par étage', () => {
    const e = load(8);
    for (let i = 2; i < 4; i++) e.FLOORS.push({ index: i, id: `f${i}`, p: 1, plan: { spots: {}, council: null } });
    for (const fl of e.FLOORS) {
      for (const [x, act] of [[5, 'coffee'], [30, 'fountain'], [60, 'window']] as const) { e.atBreak(fl, x, 5, act); e.atBreak(fl, x + 1, 5, act); }
    }
    let most = 0;
    let mostOnFloor = 0;
    for (let t = 0; t < 600; t++) {
      e.step(0.1);
      most = Math.max(most, chats(e).length);
      for (const fl of e.FLOORS) mostOnFloor = Math.max(mostOnFloor, chats(e).filter((c) => c.floor === fl).length);
    }
    expect(most).toBe(4);
    expect(mostOnFloor).toBe(2);
  });
});

describe('talk.js : discussions à trois et à quatre', () => {
  const turns = (e: ReturnType<typeof load>, id: string) => TALK(e, id).map((l) => l.idx);

  test('pause : quatre personnes au même endroit (7 cases au plus du premier) parlent ensemble, chacune garde sa place, sa tasse et sa pose', () => {
    const e = load(2);
    const fl = e.FLOORS[1]!;
    const people = [[5, 5], [6, 5], [8, 6], [10, 5]].map(([x, y], k) => e.atBreak(fl, x!, y!, 'coffee', { id: `c${k}`, prop: 'cup', pose: 'hold', dir: 'up' }));
    const far = e.atBreak(fl, 40, 5, 'coffee', { id: 'far', prop: 'cup', pose: 'hold' });
    const upstairs = e.atBreak(e.FLOORS[0]!, 6, 6, 'coffee', { id: 'other-floor', prop: 'cup', pose: 'hold' });
    e.run(30, () => chats(e).length > 0);
    const c = chats(e)[0];
    expect(c.parts).toHaveLength(4);
    expect(c.parts).not.toContain(far);
    expect(c.parts).not.toContain(upstairs);
    expect(c.parts).toEqual(expect.arrayContaining(people));
    expect(c.stage).toEqual([null, null, null, null]);
    e.run(60, () => chats(e).length === 0);
    e.run(1);
    expect(turns(e, c.id)).toEqual([0, 1, 2, 3]);
    for (let k = 0; k < 4; k++) {
      const p = people[k]!;
      expect([p.cx, p.cy]).toEqual([[5, 5], [6, 5], [8, 6], [10, 5]][k]!);
      expect(p.prop).toBeNull();   // the cup goes back with the break, as in a talk of two (tlkRole)
    }
    for (const p of c.parts) expect(p.conv).toBeNull();
  });

  test('pause : cinq personnes au même endroit, le groupe n\'a jamais plus de quatre personnes', () => {
    const e = load(4);
    const fl = e.FLOORS[1]!;
    for (let k = 0; k < 5; k++) e.atBreak(fl, 5 + k, 5, 'window', { id: `w${k}` });
    e.run(30, () => chats(e).length > 0);
    const c = chats(e)[0];
    expect(c.parts).toHaveLength(4);
    e.run(60, () => chats(e).length === 0);
    expect(turns(e, c.id)).toEqual([0, 1, 2, 3]);
  });

  test('visite : une troisième personne au repos à 6 cases de l\'hôte se joint et reste à sa place, une plus loin non', () => {
    const e = load(2);
    const fl = e.FLOORS[1]!;
    const host = e.seated(fl, 20, 30, 'idle', { id: 'host' });
    const third = e.seated(fl, 24, 32, 'done', { id: 'third' });
    const tooFar = e.seated(fl, 20, 60, 'idle', { id: 'too-far' });
    const visitor = e.atBreak(fl, 5, 5, 'window', { id: 'visitor' });
    const t = e.run(30, () => chats(e).length > 0);
    expect(t).toBeLessThan(10);
    const c = chats(e)[0];
    expect(c.parts).toEqual([visitor, host, third]);
    expect(c.stage[0]).toMatchObject({ x: 21, y: 30, f: 'left' });
    expect(c.stage[1]).toBeNull();
    expect(c.stage[2]).toBeNull();
    e.run(30, () => chats(e).length === 0);
    expect(turns(e, c.id)).toEqual([0, 1, 2]);
    expect([visitor.cx, visitor.cy]).toEqual([21, 30]);
    for (const [p, x, y] of [[host, 20, 30], [third, 24, 32], [tooFar, 20, 60]] as const) {
      expect(p.seated).toBe(true);
      expect([p.cx, p.cy]).toEqual([x, y]);
    }
  });

  test('visite : une troisième personne qui travaille, attend ou a besoin de bouger ne se joint pas', () => {
    const e = load(2);
    const fl = e.FLOORS[1]!;
    const host = e.seated(fl, 20, 30, 'idle', { id: 'host' });
    e.seated(fl, 23, 30, 'running');
    e.seated(fl, 25, 30, 'waiting');
    e.seated(fl, 27, 30, 'idle', { hand: { phase: 'held' } });
    e.seated(fl, 28, 31, 'idle', { trip: 1 });
    const visitor = e.atBreak(fl, 5, 5, 'window', { id: 'visitor' });
    e.run(30, () => chats(e).length > 0);
    expect(chats(e)[0].parts).toEqual([visitor, host]);
  });

  test('postes voisins : quatre fois sur dix une troisième personne assise près des deux postes se joint et ajoute une réplique', () => {
    let two = 0;
    let three = 0;
    for (const seed of [1, 2, 3, 4, 6, 7]) {
      const e = load(seed);
      const fl = e.FLOORS[1]!;
      const desks = [e.seated(fl, 7, 17, 'running'), e.seated(fl, 16, 17, 'running'), e.seated(fl, 7, 22, 'running')];
      const seen = new Set<string>();
      for (let t = 0; t < 12000; t++) {
        e.step(0.1);
        for (const c of chats(e)) {
          if (seen.has(c.id)) continue;
          seen.add(c.id);
          if (c.parts.length === 2) two++; else if (c.parts.length === 3) three++;
          expect(c.parts.length).toBeLessThanOrEqual(3);
          expect(c.stage.every((st: unknown) => st === null)).toBe(true);
          for (const p of c.parts) expect(desks).toContain(p);
        }
      }
      for (const p of desks) expect(p.seated).toBe(true);   // nobody got up
      const groups = new Set(e.TALK_LOG.filter((l) => l.idx === 2).map((l) => l.convId as string));
      for (const id of groups) { const t = turns(e, id); expect(t[t.length - 1]).toBe(2); expect(t.filter((i) => i === 2)).toHaveLength(1); }   // the third speaks once, last
    }
    expect(two + three).toBeGreaterThan(100);
    expect(three / (two + three)).toBeGreaterThan(0.25);
    expect(three / (two + three)).toBeLessThan(0.55);
  });

  test('postes voisins : trop loin du couple (plus de 12 cases du plus proche des deux), la troisième personne ne se joint pas', () => {
    const e = load(5);
    const fl = e.FLOORS[1]!;
    e.seated(fl, 7, 17, 'running');
    e.seated(fl, 16, 17, 'running');
    e.seated(fl, 60, 17, 'running');
    e.run(1500);
    expect(talks(e)).toBeGreaterThan(10);
    expect(Math.max(...[...new Set(e.TALK_LOG.map((l) => l.convId))].map((id) => new Set(TALK(e, id).map((l) => l.who)).size))).toBe(2);
  });

  test('tout le groupe est au repos 25 s après le début de la discussion : aucun ne repart dans une autre avant', () => {
    const e = load(2);
    const fl = e.FLOORS[1]!;
    const people = [0, 1, 2].map((k) => e.atBreak(fl, 5 + k, 5, 'coffee', { id: `c${k}` }));
    const t0 = e.run(30, () => chats(e).length > 0);
    expect(t0).toBeLessThan(30);
    expect(chats(e)[0].parts).toHaveLength(3);
    const lasted = e.run(60, () => chats(e).length === 0);
    expect(lasted).toBeLessThan(24);
    for (const p of people) { p.act = 'coffee'; p.pose = 'hold'; }   // back at the break, as people.js does
    e.run(25 - lasted - 1);
    expect(talks(e)).toBe(1);   // still resting
    e.run(15);
    expect(talks(e)).toBeGreaterThanOrEqual(2);   // then they chat again
  });

  test('regards : l\'orateur se tourne vers le prochain qui parlera, les autres vers l\'orateur', () => {
    const e = load(2);
    const fl = e.FLOORS[1]!;
    const [a, b, c] = [0, 1, 2].map((k) => e.atBreak(fl, 5 + k, 5, 'coffee', { id: `c${k}` })) as Person[];
    e.run(30, () => e.CONVERSATIONS.some((cv) => cv.phase === 'talk'));
    const cv = e.CONVERSATIONS[0];
    expect(cv.parts).toHaveLength(3);
    expect(cv.parts.map((p: Person) => p.id).sort()).toEqual(['c0', 'c1', 'c2']);
    const who = (k: number) => cv.parts[k] as Person;
    // first line: speaker 0 looks at speaker 1 (next), the listeners look at 0
    e.step(0.01);
    expect(cv.cur.who).toBe(0);
    expect(e.faces.get(who(0))).toBe(who(1));
    expect(e.faces.get(who(1))).toBe(who(0));
    expect(e.faces.get(who(2))).toBe(who(0));
    // second line: speaker 1 looks at 2, the others at 1
    e.run(30, () => cv.line === 1);
    e.step(0.01);
    expect(cv.cur.who).toBe(1);
    expect(e.faces.get(who(1))).toBe(who(2));
    expect(e.faces.get(who(0))).toBe(who(1));
    expect(e.faces.get(who(2))).toBe(who(1));
    // the last line: the speaker looks at the first listener
    e.run(30, () => cv.line === cv.lines.length - 1);
    e.step(0.01);
    const last = cv.cur.who;
    expect(e.faces.get(who(last))).toBe(who(last === 0 ? 1 : 0));
    expect([a, b, c].length).toBe(3);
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
