import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/*
 * The place of the speech and state bubbles of talk.js (docs/vue-pixel.md 1.5 and 2.6): a bubble stays within 16 plan px of the head or the
 * feet of its person, sideways and up or down, and is not drawn when no such place is free. talk.js runs alone in one scope, as in the
 * page, with the engine, the floors and the people replaced by plain objects.
 */
const root = join(import.meta.dir, '..');
const source = readFileSync(join(root, 'web', 'pixel', 'talk.js'), 'utf8');

type Person = Record<string, any>;
type Rect = [number, number, number, number, any];

const PLATE_H = 400;
const NEAR = 16;

function load() {
  const FLOORS: any[] = [];
  const people: Person[] = [];
  const fakes = {
    PLATE_H, REDUCED: true, PEOPLE: people, FLOORS,
    personById: () => null,
    floorToScreen: () => ({ x: 0, y: 0 }),
    peopleOnFloor: () => people,
    PROPS: { hourglass: { width: 5, height: 5 } },
    makeBuffer: (w: number, h: number) => ({ c: { width: w, height: h }, g: { clearRect() {}, drawImage() {} } }),
    rect: () => {}, drawText: () => {}, textWidth: (t: string) => t.length * 5, wrapText: (t: string) => [t],
    hash: (s: string) => s.length, rnd: () => 0.5,
  };
  const names = Object.keys(fakes);
  const api = new Function(...names, `'use strict';\n${source}\nreturn { CONVERSATIONS, drawBubbles, bubbleRects };`)(...names.map((n) => (fakes as Record<string, unknown>)[n])) as {
    CONVERSATIONS: any[]; drawBubbles(g: unknown, fl: unknown, cam: unknown, T: number): void; bubbleRects(fl: unknown): Rect[];
  };
  const g = { drawImage() {} };
  const floor = (keepBoxes: number[][] = []) => ({
    index: 0, id: 'f0', plan: { id: 'x', width: 600, rooms: keepBoxes.map(([x, y, w]) => ({ header: { x, y, w } })), open: { rect: { x: 0, w: 0 } }, offices: [], council: null },
  });
  const cam = () => ({ insets: { left: 0, right: 0, top: 0, bottom: 0 }, bw: 600, bh: PLATE_H });
  let n = 0;
  const person = (fl: unknown, x: number, y: number, state = 'idle'): Person => {
    const id = `p${++n}`;
    const p: Person = { id, floor: fl, x, y, present: true, visible: true, tz: null, alpha: 1, conv: null, info: { id, title: id, state, since: 0 } };
    people.push(p);
    return p;
  };
  /** A talk in progress between `parts`, the line of `who` on show in a bubble of w x h. */
  const talk = (parts: Person[], who: number, w = 90, h = 28) => {
    const cv: any = { phase: 'talk', solo: false, parts, cur: { who, w, h }, buf: { c: { width: w, height: h } }, fill: 'white' };
    for (const p of parts) p.conv = cv;
    api.CONVERSATIONS.push(cv);
    return cv;
  };
  const draw = (fl: unknown, T = 0) => { api.drawBubbles(g, fl, cam(), T); return api.bubbleRects(fl).map((r) => r.slice() as Rect); };
  return { ...api, people, floor, person, talk, draw };
}

/** The sideways gap and the gap up or down between a bubble rect and the head or feet of a person, as the page measures them. */
function gap(r: Rect, p: Person) {
  const dx = p.x < r[0] ? r[0] - p.x : p.x > r[0] + r[2] ? p.x - r[0] - r[2] : 0;
  const head = p.y - 21;
  const dy = r[1] + r[3] <= head ? head - r[1] - r[3] : r[1] >= p.y ? r[1] - p.y : 0;
  return Math.max(dx, dy);
}

const hit = (a: Rect, b: Rect) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

describe('talk.js : une bulle reste collée à sa personne', () => {
  test('le cas du haut d\'étage : sous les orateurs, sur la plaque, plutôt que loin à côté', () => {
    const e = load();
    const fl = e.floor([[110, 38, 160]]);   // a room name under the two speakers
    const a = e.person(fl, 164, 31);
    const b = e.person(fl, 172, 31);
    e.talk([a, b], 0);
    const rects = e.draw(fl);
    expect(rects).toHaveLength(1);
    expect(gap(rects[0]!, a)).toBeLessThanOrEqual(NEAR);
  });

  test('sans place dans la borne, pas de bulle plutôt qu\'une bulle lointaine ni posée sur une autre', () => {
    const e = load();
    const fl = e.floor();
    const speakers = [0, 1, 2, 3, 4, 5].map(() => e.person(fl, 300, 40));   // six people on the same spot, top of the plate: above is out of the plate
    for (const p of speakers) e.talk([p, e.person(fl, 340 + speakers.indexOf(p), 80)], 0, 60, 15);
    const rects = e.draw(fl);
    expect(rects.length).toBeGreaterThanOrEqual(3);
    expect(rects.length).toBeLessThan(6);
    for (const r of rects) expect(gap(r, r[4].parts[0])).toBeLessThanOrEqual(NEAR);
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(hit(rects[i]!, rects[j]!)).toBe(false);
  });

  test('au hasard : jamais à plus de 16 px de son orateur, jamais sur une autre bulle', () => {
    let seed = 7;
    const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
    let drawn = 0;
    let wanted = 0;
    for (let round = 0; round < 150; round++) {
      const e = load();
      const keeps: number[][] = [];
      for (let k = 0; k < 3; k++) keeps.push([Math.floor(rnd() * 500), Math.floor(rnd() * 360), 40 + Math.floor(rnd() * 100)]);
      const fl = e.floor(keeps);
      const speakers: Person[] = [];
      const n = 1 + Math.floor(rnd() * 5);
      for (let k = 0; k < n; k++) {
        const size = 2 + Math.floor(rnd() * 3);
        const base = [20 + rnd() * 540, 25 + rnd() * 360];
        const group: Person[] = [];
        for (let m = 0; m < size; m++) group.push(e.person(fl, Math.round(base[0]! + m * (6 + rnd() * 12)), Math.round(base[1]! + rnd() * 10)));
        const who = Math.floor(rnd() * size);
        e.talk(group, who, 30 + Math.floor(rnd() * 100), 15 + 11 * Math.floor(rnd() * 3));
        speakers.push(group[who]!);
      }
      for (let k = 0; k < 4; k++) e.person(fl, Math.round(rnd() * 580), Math.round(25 + rnd() * 370), ['waiting', 'error', 'done', 'queued'][k]!);
      const rects = e.draw(fl);
      const speech = rects.filter((r) => r[4]);
      wanted += speakers.length;
      drawn += speech.length;
      for (const r of speech) {
        const who = r[4].parts[r[4].cur.who];
        expect(gap(r, who)).toBeLessThanOrEqual(NEAR);
      }
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(hit(rects[i]!, rects[j]!)).toBe(false);
      for (const r of rects) { expect(r[0]).toBeGreaterThanOrEqual(0); expect(r[0] + r[2]).toBeLessThanOrEqual(600); expect(r[1]).toBeGreaterThanOrEqual(0); expect(r[1] + r[3]).toBeLessThanOrEqual(PLATE_H); }
    }
    expect(drawn / wanted).toBeGreaterThan(0.9);   // the bound costs few bubbles
  });

  test('une marque d\'état (attente, erreur) suit la même borne', () => {
    const e = load();
    const fl = e.floor([[0, 0, 600], [0, 40, 600]]);   // names all over the top
    for (const state of ['waiting', 'error', 'queued']) {
      e.people.length = 0;
      const p = e.person(fl, 200, 60, state);
      const rects = e.draw(fl);
      expect(rects).toHaveLength(1);
      expect(rects[0]![4]).toBeNull();
      expect(gap(rects[0]!, p)).toBeLessThanOrEqual(NEAR);
    }
  });
});

describe('talk.js : la place gardée d\'une image à l\'autre', () => {
  test('sans changement, la bulle ne bouge pas', () => {
    const e = load();
    const fl = e.floor();
    const a = e.person(fl, 200, 120);
    e.person(fl, 200, 100);   // somebody who does not talk, right above: the first pass has no place
    e.talk([a], 0);
    const first = e.draw(fl, 0);
    for (let k = 1; k < 10; k++) expect(e.draw(fl, k * 0.1)).toEqual(first);
  });

  test('une place d\'un meilleur rang se libère : la bulle y passe, et ne garde pas une place d\'un rang moins bon quand elle se referme', () => {
    const e = load();
    const fl = e.floor();
    const a = e.person(fl, 200, 120);
    const crowd = [e.person(fl, 200, 96), e.person(fl, 200, 140), e.person(fl, 225, 115), e.person(fl, 175, 115)];   // above, below, right, left: none of them talks
    e.talk([a], 0);
    const first = e.draw(fl)[0]!;   // no place clear of everybody: over the crowd, above the head
    expect(first[1] + first[3]).toBeLessThanOrEqual(a.y - 21);
    expect(gap(first, a)).toBeLessThanOrEqual(NEAR);
    e.people.splice(e.people.indexOf(crowd[1]!), 1);
    const below = e.draw(fl)[0]!;   // the place under the feet is clear of everybody: a better pass
    expect(below[1]).toBeGreaterThanOrEqual(a.y);
    e.people.push(crowd[1]!);
    const again = e.draw(fl)[0]!;   // it closes again: the bubble does not stay on somebody
    expect(again[1] + again[3]).toBeLessThanOrEqual(a.y - 21);
    expect(gap(again, a)).toBeLessThanOrEqual(NEAR);
  });
});
