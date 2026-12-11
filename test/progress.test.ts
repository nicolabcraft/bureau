import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* progress.js is plain script text shared with the page: run it with floorplan.js in one scope, against stubs of the few other names it reads. */
const read = (name: string) => readFileSync(join(import.meta.dir, '..', 'web', 'pixel', name), 'utf8');
const sources = `${read('floorplan.js')}\n${read('progress.js')}`;

type Lot = { id: string; title: string; service: string; model: string; agentId: string | null; state: 'todo' | 'running' | 'done' };
type Mission = { id: string; chefId: string; title: string; status: 'proposed' | 'validated' | 'done'; createdAt: number; lots: Lot[] };
type Team = { id: string; title: string; projectId: string | null; projectName: string | null; agents: { id: string }[]; mission: Mission | null; lastActivity: number };
type Floor = { id: string; index: number; title: string; plan: { id: string; ver?: number } | null; ver: number };
type Entry = {
  teamId: string; missionId: string; pct: number; n: number; d: number; r: number; t: number; status: string; state: string; floor: number;
  pctText: string; countText: string; signLeft: string; hallNote: string; dig: string[]; noText: string;
  services: Map<string, { n: number; d: number; text: string }>; pub: { pct: number; floor: number; lots: { colorKey: string }[] };
};
type Fx = { kind: string; floorId: string | null; teamId: string; at: string };
type Env = { floors: Floor[]; store: Map<string, string> };
type Api = {
  prgParse(text: string | null): Record<string, boolean>;
  prgPct(status: string, d: number, n: number): number;
  prgDigits(pct: number): string[];
  prgFloorSummary(list: { status: string; pct: number; d: number; n: number }[]): { state: string; pct: number; text: string } | null;
  progressOn(part: string): boolean;
  progressSetOn(part: string, on: boolean): boolean;
  progressSync(office: { teams: Team[] }): void;
  progressOfTeam(id: string): Entry | null;
  progressOfFloor(id: string): { state: string; pct: number; key: string; text: string } | null;
  progressList(): Entry[];
  progressHallBox(plan: unknown): { x: number; y: number; w: number; h: number } | null;
  progressHallRows(b: { h: number }): number;
  progressHallPage(b: { h: number }, T: number): string;
  progressHallFirst(b: { h: number }, T: number): number;
  fx(): Fx[];
  env: Env;
};

function load(saved?: string): Api {
  const env: Env = { floors: [], store: new Map() };
  if (saved !== undefined) env.store.set('bureau.avancement', saved);
  const body = `
    const REDUCED = false;
    const FLOORS = env.floors;
    const floorById = (id) => env.floors.find((f) => f.id === id) || null;
    const rect = () => {};
    const drawText = () => {};
    const textWidth = (s) => s.length * 6 - 1;
    const localStorage = { getItem: (k) => (env.store.has(k) ? env.store.get(k) : null), setItem: (k, v) => { env.store.set(k, String(v)); } };
    ${sources}
    return { prgParse, prgPct, prgDigits, prgFloorSummary, progressOn, progressSetOn, progressSync, progressOfTeam, progressOfFloor, progressList,
      progressHallBox, progressHallRows, progressHallPage, progressHallFirst, fx: () => prgFx, env };
  `;
  return new Function('env', body)(env) as Api;
}

const lot = (id: string, service: string, state: Lot['state']): Lot => ({ id, title: 'Lot ' + id, service, model: 'claude/claude-sonnet-5-5', agentId: null, state });
const mission = (id: string, status: Mission['status'], lots: Lot[], createdAt = 1): Mission => ({ id, chefId: 'c-' + id, title: 'Mission ' + id, status, createdAt, lots });
const team = (id: string, projectId: string | null, m: Mission | null, agents: string[] = []): Team =>
  ({ id, title: id, projectId, projectName: projectId ? 'Projet ' + projectId : null, agents: [{ id }, ...agents.map((a) => ({ id: a }))], mission: m, lastActivity: 1 });
const floors = (api: Api, ids: string[]) => {
  api.env.floors.length = 0;
  ids.forEach((id, index) => api.env.floors.push({ id, index, title: index ? index + 'e étage' : 'Rez-de-chaussée', plan: { id }, ver: 0 }));
};

describe('progress.js : pourcentage', () => {
  const api = load();
  test('lots faits sur lots, arrondi, jamais 100 avant la fin', () => {
    expect(api.prgPct('validated', 6, 14)).toBe(43);
    expect(api.prgPct('validated', 0, 14)).toBe(0);
    expect(api.prgPct('validated', 199, 200)).toBe(99);
    expect(api.prgPct('validated', 14, 14)).toBe(100);
  });
  test('un plan à valider vaut 0, une mission rendue 100, sans lot 0', () => {
    expect(api.prgPct('proposed', 3, 4)).toBe(0);
    expect(api.prgPct('done', 1, 4)).toBe(100);
    expect(api.prgPct('validated', 0, 0)).toBe(0);
  });
  test('les trois volets', () => {
    expect(api.prgDigits(7)).toEqual([' ', ' ', '7']);
    expect(api.prgDigits(43)).toEqual([' ', '4', '3']);
    expect(api.prgDigits(100)).toEqual(['1', '0', '0']);
  });
});

describe('progress.js : réglages', () => {
  test('tout est affiché par défaut, un texte illisible aussi', () => {
    expect(load().prgParse(null)).toEqual({ plan: true, panneau: true, tableau: true, hall: true });
    expect(load().prgParse('pas du json')).toEqual({ plan: true, panneau: true, tableau: true, hall: true });
  });
  test('un réglage coupé reste coupé au chargement', () => {
    const api = load(JSON.stringify({ hall: false, plan: false }));
    expect(api.progressOn('hall')).toBe(false);
    expect(api.progressOn('plan')).toBe(false);
    expect(api.progressOn('panneau')).toBe(true);
  });
  test('progressSetOn garde le choix dans localStorage', () => {
    const api = load();
    expect(api.progressSetOn('tableau', false)).toBe(false);
    expect(JSON.parse(api.env.store.get('bureau.avancement')!)).toMatchObject({ tableau: false, plan: true });
    expect(api.progressSetOn('inconnu', true)).toBe(false);
  });
});

describe('progress.js : état', () => {
  test('une entrée par mission, du dernier étage au rez-de-chaussée', () => {
    const api = load();
    floors(api, ['', 'dh', 'hx']);
    api.progressSync({ teams: [
      team('t-dh', 'dh', mission('m1', 'validated', [lot('L1', 'Développement', 'done'), lot('L2', 'Développement', 'running'), lot('L3', 'Qualité', 'todo')])),
      team('t-hx', 'hx', mission('m2', 'proposed', [lot('L1', 'Design', 'todo')])),
      team('t-libre', null, mission('m3', 'done', [lot('L1', 'Produit', 'done')])),
      team('t-sans', 'dh', null),
    ] });
    expect(api.progressList().map((e) => e.teamId)).toEqual(['t-hx', 't-dh', 't-libre']);
    const e = api.progressOfTeam('t-dh')!;
    expect([e.n, e.d, e.r, e.t, e.pct, e.floor]).toEqual([3, 1, 1, 1, 33, 1]);
    expect(e.pctText).toBe('33 %');
    expect(e.countText).toBe('1 fait sur 3');
    expect(e.services.get('developpement')).toMatchObject({ n: 2, d: 1, text: '1/2' });
    expect(e.pub.lots.map((l) => l.colorKey)).toEqual(['dev', 'dev', 'qa']);
    const p = api.progressOfTeam('t-hx')!;
    expect([p.state, p.pctText, p.signLeft, p.dig.join('')]).toEqual(['attente', '', 'Plan à valider', '---']);
    const f = api.progressOfTeam('t-libre')!;
    expect([f.state, f.pct, f.noText, f.hallNote]).toEqual(['fini', 100, 'R', 'terminée']);
    expect(api.progressOfTeam('t-sans')).toBe(null);
  });

  test('la ligne de chaque étage dans la barre', () => {
    const api = load();
    floors(api, ['', 'dh', 'hx']);
    api.progressSync({ teams: [
      team('a', 'dh', mission('m1', 'validated', [lot('L1', 'Dev', 'done'), lot('L2', 'Dev', 'todo')])),
      team('b', 'dh', mission('m2', 'validated', [lot('L1', 'Dev', 'done'), lot('L2', 'Dev', 'done')])),
      team('c', 'hx', mission('m3', 'proposed', [lot('L1', 'Dev', 'todo')])),
    ] });
    expect(api.progressOfFloor('dh')).toMatchObject({ state: 'cours', pct: 50, text: 'avancement 50 %' });
    expect(api.progressOfFloor('hx')).toMatchObject({ state: 'attente', text: 'plan à valider' });
    expect(api.progressOfFloor('')).toBe(null);
    expect(api.prgFloorSummary([{ status: 'done', pct: 100, d: 1, n: 1 }])).toMatchObject({ state: 'fini', pct: 100 });
  });

  test('un lot fini donne un « +1 », une mission à 100 % une fête, jamais au premier état', () => {
    const api = load();
    floors(api, ['', 'dh']);
    const lots = (a: Lot['state'], b: Lot['state']) => [lot('L1', 'Développement', a), lot('L2', 'Qualité', b)];
    api.progressSync({ teams: [team('t', 'dh', mission('m', 'validated', lots('done', 'running')))] });
    expect(api.fx()).toEqual([]);
    api.progressSync({ teams: [team('t', 'dh', mission('m', 'validated', lots('done', 'done')))] });
    expect(api.fx().map((f) => [f.kind, f.at, f.floorId])).toEqual([['lot', 'room', 'dh'], ['party', 'sign', 'dh'], ['party', 'hall', '']]);
    api.progressSync({ teams: [team('t', 'dh', mission('m', 'validated', lots('done', 'done')))] });
    expect(api.fx().length).toBe(3);
  });

  test('le grand tableau du hall : dans le salon du rez-de-chaussée, une page toutes les 8 s', () => {
    const api = load();
    floors(api, ['']);
    const ground = api.env.floors[0]!;
    const lounge = { id: '', furniture: [{ kind: 'lounge', x: 20, y: 12, w: 39, h: 14 }] };
    expect(api.progressHallBox(lounge)).toBe(null);   // no request yet
    const teams = Array.from({ length: 7 }, (_, k) => team('t' + k, null, mission('m' + k, 'validated', [lot('L1', 'Dev', k % 2 ? 'done' : 'todo')], k)));
    api.progressSync({ teams });
    expect(ground.ver).toBe(1);                         // the board is baked in the floor: redrawn
    const b = api.progressHallBox(lounge)!;
    expect(b).toEqual({ x: 168, y: 100, w: 296, h: 92 });   // 312 px of lounge, 8 px each side
    expect(api.progressHallRows(b)).toBe(5);
    expect(api.progressHallPage(b, 0)).toBe('1/2');
    expect(api.progressHallFirst(b, 9)).toBe(5);
    expect(api.progressHallBox({ id: '', furniture: [{ kind: 'lounge', x: 20, y: 12, w: 15, h: 14 }] })).toBe(null);   // too narrow
    api.progressSetOn('hall', false);
    expect(ground.ver).toBe(2);
    expect(api.progressHallBox(lounge)).toBe(null);
  });
});
