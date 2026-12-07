import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* moves.js and floorplan.js in one scope, as in the page, with the rest of the page faked around them. */
const root = join(import.meta.dir, '..');
const floorplan = readFileSync(join(root, 'web', 'pixel', 'floorplan.js'), 'utf8');
const moves = readFileSync(join(root, 'web', 'pixel', 'moves.js'), 'utf8');

type Agent = { id: string; title: string; role: string; service: string | null; parentId: string | null; state: string; createdAt: number };
type Team = { id: string; title: string; projectId: string | null; projectName: string | null; agents: Agent[]; mission: null; lastActivity: number };
type Office = { teams: Team[]; projects: { id: string; name: string }[] };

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

function load(saved?: string, state: Office = office()) {
  const store = new Map<string, string>();
  if (saved !== undefined) store.set('bureau.places', saved);
  const localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
  };
  const log = { toasts: [] as string[], applied: 0, moved: [] as string[], sounds: [] as string[] };
  const FLOORS = [
    { index: 0, id: '', title: 'Rez-de-chaussée', name: 'Sans projet' },
    { index: 1, id: 'p1', title: '1er étage', name: 'Un' },
    { index: 2, id: 'p2', title: '2e étage', name: 'Deux' },
  ];
  const window = { Pixel: { onMove: (id: string) => log.moved.push(id) } };
  const fakes = {
    localStorage, window, FLOORS,
    getOffice: () => state,
    applyOffice: () => { log.applied++; },
    floorById: (id: string) => FLOORS.find((f) => f.id === id) ?? null,
    toast: (text: string) => { log.toasts.push(text); },
    soundPlay: (name: string) => { log.sounds.push(name); },
  };
  const names = Object.keys(fakes);
  const code = `'use strict';\n${floorplan}\n${moves}\nreturn { MOVES, moveApply, moveRealFloor, movedTo, moveBack, moveDrop, planBuilding };`;
  const api = new Function(...names, code)(...names.map((n) => (fakes as Record<string, unknown>)[n]));
  return { api, store, log, state };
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

describe('dropping and putting back', () => {
  const carry = (id: string, over: number) => ({ id, p: { held: true, gone: false, info: { title: `Agent ${id}` } }, over });

  test('a drop on another floor stores the place, says it and redraws', () => {
    const e = load();
    const c = carry('a2', 2);
    e.api.MOVES.carry = c;
    e.api.moveDrop();
    expect(e.api.MOVES.carry).toBeNull();
    expect(c.p.held).toBe(false);
    expect(JSON.parse(e.store.get('bureau.places')!)).toEqual([['a2', 'p2']]);
    expect(e.log.toasts).toEqual(['Agent a2 part au 2e étage.']);
    expect(e.log.applied).toBe(1);
    expect(e.log.moved).toEqual(['a2']);
    expect(e.api.movedTo('a2')).toMatchObject({ id: 'p2' });
  });

  test('a drop back on its own floor forgets the place', () => {
    const e = load(JSON.stringify([['a2', 'p2']]));
    e.api.MOVES.carry = carry('a2', 1);
    e.api.moveDrop();
    expect(JSON.parse(e.store.get('bureau.places')!)).toEqual([]);
    expect(e.log.toasts).toEqual(['Agent a2 retourne à sa place, 1er étage.']);
    expect(e.api.movedTo('a2')).toBeNull();
  });

  test('a drop on the floor it already stands on, or outside the building, does nothing', () => {
    const e = load();
    e.api.MOVES.carry = carry('a2', 1);
    e.api.moveDrop();
    e.api.MOVES.carry = carry('a2', -1);
    e.api.moveDrop();
    expect(e.store.has('bureau.places')).toBe(false);
    expect(e.log.applied).toBe(0);
    expect(e.log.toasts).toEqual([]);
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
