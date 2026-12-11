/**
 * `bun run demo`: the real service against a fake core that holds realistic teams
 * in several projects and changes them over time. For trying the view without Boite.
 * Opens nothing: it prints the address to load (in Boite: `boite browse <url>`).
 *
 * BUREAU_DEMO=gros : 5 projects and 40 agents from the start, for measuring the view.
 * Otherwise : 3 projects and loose conversations, a 4th project with no conversation (an empty floor),
 * then a 5th project at about 30 s (its floor is built). A council of three members sits in the council room of the Boutique from
 * about 5 s and finishes at about 70, 76 and 82 s.
 * Missions (the progress of the requests): the Boutique proposes a plan of 10 lots at 12 s, validated at 26 s, then one lot is done every
 * 5 s (100 % at about 76 s, handed in at 84 s); the Atelier works on a validated plan from the start; the Application mobile has a plan
 * that waits for its validation; the Portail partenaires proposes one at 56 s, validated at 62 s.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPage } from '../src/page';
import { createMission, declareRole, markValidated, setLotState, updateRegistry, validatePlan } from '../src/registry';
import type { Registry } from '../src/registry';
import { startService } from '../src/service';
import { fakeCore, thread, TOKEN } from '../test/helpers';
import type { ProjectRow, ThreadRow } from '../src/core-types';

const gros = process.env.BUREAU_DEMO === 'gros';
const now = Date.now();
const min = 60_000;

const rows: ThreadRow[] = [];
/** The pull request of Schéma des services, open until 38 s. */
const DEMO_PR = { url: 'https://github.com/exemple/boutique/pull/31', number: 31 };
let demoPrState: 'OPEN' | 'MERGED' = 'OPEN';
const byId = new Map<string, ThreadRow>();
/** Threads get a creation time one second apart, so the view seats them in the order they are listed here. */
let clock = now - 90 * min;
function add(id: string, extra: Partial<ThreadRow>): ThreadRow {
  const status = extra.status ?? 'idle';
  const row = thread(id, {
    createdAt: (clock += 1_000),
    updatedAt: now - 3_000,
    runningSince: status === 'running' || status === 'waiting' ? now - 6 * min : null,
    ...extra,
  });
  rows.push(row);
  byId.set(id, row);
  return row;
}

const projects: ProjectRow[] = [
  { id: 'dh', name: 'Boutique', path: '/work/boutique' },
  { id: 'hx', name: 'Atelier', path: '/work/atelier' },
  { id: 'mo', name: 'Application mobile', path: '/work/mobile' },
  { id: 'sv', name: 'Migration des serveurs', path: '/work/serveurs' },
  { id: 'pa', name: 'Portail partenaires', path: '/work/partenaires' },
];
/** The registry entries (roles of the managers) to write once the service is up. */
const roles: { id: string; service: string; chefId?: string }[] = [];

if (gros) {
  // 5 projects x (a chef, 3 managers, 4 agents) = 40 agents.
  const services = ['Développement', 'Qualité', 'Design'];
  const work = [
    ['Module comptes', 'Worker Stripe'],
    ['Tests portail'],
    ['Maquettes accueil'],
  ];
  const titles = ['Refonte de l’espace client', 'Correctif du panier', 'Version mobile', 'Bascule des serveurs', 'Ouverture aux partenaires'];
  projects.forEach((project, p) => {
    const chef = `${project.id}-chef`;
    add(chef, { title: titles[p]!, projectId: project.id, status: p % 2 === 0 ? 'running' : 'idle', model: 'claude-opus-5-5' });
    services.forEach((service, s) => {
      const mgr = `${project.id}-m${s}`;
      add(mgr, { title: `Manager ${service}`, projectId: project.id, parentThreadId: chef, status: s === 2 ? 'idle' : 'running', model: 'claude-sonnet-5-5' });
      roles.push({ id: mgr, service });
      work[s]!.forEach((title, k) => add(`${project.id}-a${s}${k}`, { title, projectId: project.id, parentThreadId: mgr, status: (p + s + k) % 3 === 0 ? 'idle' : 'running', model: k % 2 ? 'claude-haiku-5-5' : 'claude-sonnet-5-5' }));
    });
  });
} else {
  // Boutique: a chef, five managers (two started apart with `boite thread new`), their agents.
  add('chef', { title: 'Refonte de l’espace client', projectId: 'dh', status: 'running', model: 'claude-opus-5-5' });
  // Delegated with `boite delegate spawn`: they hang under the chef by parentThreadId.
  add('m-dev', { title: 'Manager Développement', projectId: 'dh', parentThreadId: 'chef', status: 'running', model: 'claude-sonnet-5-5' });
  add('m-arch', { title: 'Manager Architecture', projectId: 'dh', parentThreadId: 'chef', status: 'running', model: 'claude-opus-5-5' });
  add('m-design', { title: 'Manager Design', projectId: 'dh', parentThreadId: 'chef', status: 'idle', model: 'claude-sonnet-5-5' });
  // Started with `boite thread new`: no parentThreadId, attached to the chef by a chef link in the registry.
  add('m-qa', { title: 'Manager Qualité', projectId: 'dh', status: 'idle', model: 'claude-sonnet-5-5' });
  add('m-prod', { title: 'Manager Produit', projectId: 'dh', status: 'idle', model: 'claude-sonnet-5-5' });
  add('a-comptes', { title: 'Module comptes', projectId: 'dh', parentThreadId: 'm-dev', status: 'running', providerId: 'opencode', model: 'big-pickle' });
  add('a-stripe', { title: 'Worker Stripe', projectId: 'dh', parentThreadId: 'm-dev', status: 'waiting', model: 'claude-sonnet-5-5' });
  add('a-sql', { title: 'Migration SQL', projectId: 'dh', parentThreadId: 'm-dev', status: 'idle', model: 'claude-haiku-5-5' });
  // Schéma des services watches its pull request (`boite pr watch`): merged at 38 s, applause on the floor.
  add('a-schema', { title: 'Schéma des services', projectId: 'dh', parentThreadId: 'm-arch', status: 'running', model: 'claude-opus-5-5', pullRequestWatches: [DEMO_PR] });
  add('a-maquettes', { title: 'Maquettes accueil', projectId: 'dh', parentThreadId: 'm-design', status: 'idle', model: 'claude-sonnet-5-5' });
  add('a-tests', { title: 'Tests portail', projectId: 'dh', parentThreadId: 'm-qa', status: 'queued', model: 'claude-haiku-5-5' });
  add('a-crit', { title: 'Critères d’acceptation', projectId: 'dh', parentThreadId: 'm-prod', status: 'idle', model: 'claude-haiku-5-5' });
  // At rest for 7 h in a Bureau team: the archiving pass at about 36 s takes it (its agent walks out, reason "archived").
  add('a-old', { title: 'Audit des dépendances', projectId: 'dh', parentThreadId: 'm-dev', status: 'idle', model: 'claude-haiku-5-5', updatedAt: now - 7 * 60 * min });
  roles.push(
    { id: 'm-qa', service: 'Qualité', chefId: 'chef' },
    { id: 'm-prod', service: 'Produit', chefId: 'chef' },
    { id: 'm-dev', service: 'Développement' },
    { id: 'm-arch', service: 'Architecture' },
    { id: 'm-design', service: 'Design' }
  );
  // Atelier: a small team.
  add('atelier', { title: 'Correctif du panier', projectId: 'hx', status: 'running', model: 'claude-opus-5-5' });
  add('m-at', { title: 'Manager Développement', projectId: 'hx', parentThreadId: 'atelier', status: 'running', model: 'claude-sonnet-5-5' });
  add('a-panier', { title: 'Calcul des remises', projectId: 'hx', parentThreadId: 'm-at', status: 'running', model: 'claude-sonnet-5-5' });
  add('a-stock', { title: 'Synchronisation du stock', projectId: 'hx', parentThreadId: 'm-at', status: 'idle', model: 'claude-haiku-5-5' });
  roles.push({ id: 'm-at', service: 'Développement' });
  // Application mobile: agents handed straight to the chef, no manager.
  add('mobile', { title: 'Application mobile', projectId: 'mo', status: 'running', model: 'claude-opus-5-5' });
  add('a-ecrans', { title: 'Écrans de connexion', projectId: 'mo', parentThreadId: 'mobile', status: 'running', model: 'claude-sonnet-5-5' });
  add('a-push', { title: 'Notifications', projectId: 'mo', parentThreadId: 'mobile', status: 'idle', model: 'claude-haiku-5-5' });
  // Migration des serveurs: only an archived conversation from two days ago, so the project is active and its floor stays empty.
  add('sv-plan', { title: 'Plan de migration', projectId: 'sv', status: 'idle', archived: true, model: 'claude-sonnet-5-5', updatedAt: now - 48 * 60 * min });
  // Loose conversations, in no project.
  add('conv-notes', { title: 'Notes de réunion', status: 'idle', updatedAt: now - 20 * min });
  add('conv-cache', { title: 'Question sur le cache', status: 'running', runningSince: now - min });
}

const core = fakeCore({
  'threads.list': () => [...byId.values()],
  'projects.list': () => projects.filter((project) => liveProjects.has(project.id)),
  'ui.reveal': () => ({ delivered: 1 }),
  'turns.stop': (params: any) => {
    const row = byId.get(String(params.threadId));
    if (row) update(row.id, { status: 'idle', runningSince: null });
    return { stopped: true };
  },
  'turns.start': () => ({ id: 'turn-demo' }),
  'threads.pullRequests': (params: any) =>
    params.threadId === 'a-schema' ? [{ url: DEMO_PR.url, repository: 'exemple/boutique', number: DEMO_PR.number, state: demoPrState }] : [],
});
/** A project Boite knows about: the new one is only listed once it is created (about 30 s in). `sv` has no conversation. */
const liveProjects = new Set(gros ? projects.map((project) => project.id) : ['dh', 'hx', 'mo', 'sv']);

function update(id: string, change: Partial<ThreadRow>): void {
  const row = { ...byId.get(id)!, ...change, updatedAt: Date.now() };
  byId.set(id, row);
  core.emit('thread.updated', row);
}
const run = (id: string) => update(id, { status: 'running', runningSince: Date.now() });
const rest = (id: string) => update(id, { status: 'idle', runningSince: null });
/** An agent waits for the user: a permission request. */
const ask = (id: string) => update(id, { status: 'waiting' });

/** A new thread: its agent walks in by the front door. */
function arrive(id: string, title: string, parent: string | null, projectId: string): void {
  const row = thread(id, { title, projectId, parentThreadId: parent, status: 'queued', createdAt: Date.now(), updatedAt: Date.now() });
  byId.set(id, row);
  core.emit('thread.created', row);
}
/** An archived thread leaves the office: its agent walks out. */
const depart = (id: string): void => update(id, { archived: true });

const dataDir = mkdtempSync(join(tmpdir(), 'bureau-demo-'));
await updateRegistry(dataDir, (registry) => {
  for (const role of roles) declareRole(registry, role.id, { role: 'manager', service: role.service, ...(role.chefId ? { chefId: role.chefId } : {}) });
  // m-prod filed its report: it is done, and goes to the cafeteria after handing the report to the chef.
  if (!gros) registry.reports['m-prod'] = { text: 'Critères d’acceptation écrits et validés.', at: Date.now() };
});
const service = await startService({
  dataDir,
  page: readPage,
  version: 'demo',
  coreUrl: core.url,
  token: TOKEN,
  port: Number(process.env.BUREAU_PORT ?? 47318),
  // Boite's own archiving, played by the fake core: the thread is marked archived.
  archiver: async (id) => depart(id),
  archiveEveryMs: 0,
});
console.log(`Démo Bureau : http://127.0.0.1:${service.port}/${gros ? ' (mode gros : 5 projets, 40 agents)' : ''}`);

// ---- Scripted life: a timeline, then a loop that keeps the floors busy -------------------
const at = (seconds: number, action: () => void | Promise<void>) => setTimeout(() => void action(), seconds * 1000);

const SONNET = 'claude/claude-sonnet-5-5', HAIKU = 'claude/claude-haiku-5-5';
/** A lot of a demo plan: id, title, service, model. */
const lot = (id: string, title: string, service: string, model = SONNET) => ({ id, title, service, model });
/** A step of a demo mission: at that second, that lot takes that state (and that agent, when one is given). */
type LotStep = [seconds: number, lotId: string, state: 'todo' | 'running' | 'done', agentId?: string];

/**
 * A mission of the demo: the chef proposes the plan at `proposeAt`, it is validated at `validateAt` (never when null), then its lots move
 * as `steps` say; `doneAt`: the chef hands it in.
 */
function missionLife(chefId: string, raw: unknown, proposeAt: number, validateAt: number | null, steps: LotStep[], doneAt?: number): void {
  const plan = validatePlan(raw);
  if (!plan.ok) throw new Error(plan.errors.join(' '));
  let missionId = '';
  const change = (edit: (mission: Registry['missions'][string]) => void) =>
    updateRegistry(dataDir, (registry) => {
      const mission = registry.missions[missionId];
      if (mission) edit(mission);
    });
  at(proposeAt, () => updateRegistry(dataDir, (registry) => void (missionId = createMission(registry, chefId, plan.plan).id)));
  if (validateAt === null) return;
  at(validateAt, () => change((mission) => { if (mission.status === 'proposed') markValidated(mission, 'bureau'); }));
  for (const [seconds, lotId, state, agentId] of steps) at(seconds, () => change((mission) => void setLotState(mission, lotId, state, agentId)));
  if (doneAt !== undefined) at(doneAt, () => change((mission) => { mission.status = 'done'; }));
}

/** The plan of the Boutique: ten lots over five services. */
const refonte = {
  title: 'Refonte de l’espace client',
  summary: 'Reprendre l’inscription, le panier et la facturation, avec une recette complète avant la mise en ligne.',
  budget: { maxAgents: 8, models: [SONNET, HAIKU] },
  lots: [
    lot('L1', 'Critères d’acceptation', 'Produit', HAIKU), lot('L2', 'Schéma des services', 'Architecture'),
    lot('L3', 'Maquettes accueil', 'Design'), lot('L4', 'Comptes et authentification', 'Développement'),
    lot('L5', 'Paiement Stripe', 'Développement'), lot('L6', 'Export des factures', 'Développement', HAIKU),
    lot('L7', 'Écrans du tunnel', 'Design'), lot('L8', 'Recette du portail', 'Qualité', HAIKU),
    lot('L9', 'Relecture sécurité', 'Qualité'), lot('L10', 'Notes de version', 'Produit', HAIKU),
  ],
};

if (gros) {
  missionLife('dh-chef', refonte, 12, 26, [[26, 'L4', 'running', 'dh-a00'], [26, 'L8', 'running', 'dh-a10'], [40, 'L4', 'done'], [40, 'L5', 'running', 'dh-a01']]);
  // Every few seconds one agent of the building changes: at rest, at work, waiting for the user.
  const agentsIds = [...byId.values()].filter((row) => row.parentThreadId && !row.id.includes('-m')).map((row) => row.id);
  const flips: (() => void)[] = [];
  agentsIds.forEach((id, i) => flips.push(i % 5 === 0 ? () => ask(id) : i % 2 ? () => rest(id) : () => run(id)));
  let n = 0;
  setInterval(() => {
    flips[n % flips.length]!();
    n += 1;
  }, 2_500);
  at(34, () => depart('sv-a20'));
} else {
  // A council in the Boutique: three members started by the chef sit in the council room (the title « Council · member · topic »
  // is what marks them), at work from 5 s, and finish one after the other (at rest with a parent: done, they stand up and leave).
  const council = [
    { id: 'k-opus', member: 'Opus 5.5', model: 'claude-opus-5-5', doneAt: 70 },
    { id: 'k-fable', member: 'Claude Fable 5.2', model: 'claude-fable-5-2', doneAt: 76 },
    { id: 'k-sonnet', member: 'Sonnet 5.5', model: 'claude-sonnet-5-5', doneAt: 82 },
  ];
  council.forEach((m, k) => {
    at(5 + k * 0.4, () => {
      const row = thread(m.id, { title: `Council · ${m.member} · Relecture du plan de refonte`, projectId: 'dh', parentThreadId: 'chef', status: 'running', runningSince: Date.now(), model: m.model, createdAt: Date.now(), updatedAt: Date.now() });
      byId.set(m.id, row);
      core.emit('thread.created', row);
    });
    at(m.doneAt, () => rest(m.id));
  });
  at(3, () => run('a-tests'));
  at(6, () => rest('a-comptes'));
  at(9, () => run('m-qa'));
  // The Boutique: one lot done every 5 s after the validation, three at work at most; 100 % at about 76 s, handed in at 84 s.
  missionLife('chef', refonte, 12, 26, [
    [26, 'L1', 'running', 'm-prod'], [26, 'L2', 'running', 'a-schema'], [26, 'L4', 'running', 'a-comptes'],
    [31, 'L1', 'done'], [31, 'L3', 'running', 'a-maquettes'], [36, 'L2', 'done'], [36, 'L5', 'running', 'a-stripe'],
    [41, 'L4', 'done'], [41, 'L6', 'running', 'a-export'], [46, 'L3', 'done'], [46, 'L7', 'running', 'a-maquettes'],
    [51, 'L5', 'done'], [51, 'L8', 'running', 'a-tests'], [56, 'L6', 'done'], [56, 'L9', 'running', 'a-tests'],
    [61, 'L7', 'done'], [61, 'L10', 'running', 'm-prod'], [66, 'L8', 'done'], [71, 'L9', 'done'], [76, 'L10', 'done'],
  ], 84);
  // The Atelier: a validated plan from the start, half done.
  missionLife('atelier', {
    title: 'Correctif du panier',
    summary: 'Corriger le calcul des remises et la synchronisation du stock, puis remettre en ligne.',
    budget: { maxAgents: 3, models: [SONNET, HAIKU] },
    lots: [lot('L1', 'Synchronisation du stock', 'Développement', HAIKU), lot('L2', 'Calcul des remises', 'Développement'), lot('L3', 'Tests des remises', 'Qualité', HAIKU), lot('L4', 'Mise en ligne', 'Développement', HAIKU)],
  }, 0.5, 1, [[1, 'L1', 'done', 'a-stock'], [1, 'L2', 'running', 'a-panier'], [42, 'L2', 'done'], [42, 'L3', 'running'], [72, 'L3', 'done'], [72, 'L4', 'running']]);
  // The Application mobile: its plan waits for the user.
  missionLife('mobile', {
    title: 'Version mobile',
    summary: 'Une première version de l’application : connexion, notifications, mode hors ligne.',
    budget: { maxAgents: 4, models: [SONNET, HAIKU] },
    lots: [lot('L1', 'Écrans de connexion', 'Design'), lot('L2', 'Notifications', 'Développement', HAIKU), lot('L3', 'Mode hors ligne', 'Développement'), lot('L4', 'Tests sur appareils', 'Qualité', HAIKU), lot('L5', 'Publication', 'Produit', HAIKU)],
  }, 2, null, []);
  at(14, () => ask('a-tests'));
  // An agent fails, then is restarted: a "blocked" scene.
  at(20, () => update('a-ecrans', { status: 'error', runningSince: null }));
  at(27, () => run('a-ecrans'));
  // A manager files a report with `boite bureau-rapport`: a "report" scene with a text (the first one, at 6 s, ends with no report).
  at(40, () => updateRegistry(dataDir, (registry) => void (registry.reports['a-stock'] = { text: 'Stock synchronisé avec la caisse, écarts corrigés.', at: Date.now() })));
  at(16, () => arrive('a-export', 'Export des factures', 'm-dev', 'dh'));
  at(19, () => run('a-export'));
  // The user answers the request of a-tests (waiting since 14 s): an "answered" scene.
  at(21, () => run('a-tests'));
  // An agent changes project: Critères d’acceptation goes from the Boutique to the Atelier, under its manager.
  at(23, () => update('a-crit', { projectId: 'hx', parentThreadId: 'm-at' }));
  at(24, () => rest('conv-cache'));
  // A new project: a floor is built on top, then its team arrives.
  at(30, () => {
    liveProjects.add('pa');
    const row = thread('portail', { title: 'Ouverture du portail partenaires', projectId: 'pa', status: 'running', runningSince: Date.now(), model: 'claude-opus-5-5', createdAt: Date.now(), updatedAt: Date.now() });
    byId.set('portail', row);
    core.emit('thread.created', row);
  });
  at(34, () => depart('a-sql'));
  // The pull request of Schéma des services is merged: Boite ends its watch, Bureau reads it merged (a "merged" event).
  at(38, () => {
    demoPrState = 'MERGED';
    update('a-schema', { pullRequestWatches: [] });
  });
  at(36, () => void service.archiveNow({ mode: 'manuel' }));
  // The team of the new floor shows up once the chantier is over (about 11 s).
  at(44, () => arrive('m-portail', 'Manager Développement', 'portail', 'pa'));
  at(45, async () => {
    await updateRegistry(dataDir, (registry) => declareRole(registry, 'm-portail', { role: 'manager', service: 'Développement' }));
    run('m-portail');
  });
  at(47, () => arrive('a-api', 'API partenaires', 'm-portail', 'pa'));
  at(48, () => arrive('a-doc', 'Documentation', 'm-portail', 'pa'));
  at(50, () => run('a-api'));
  at(52, () => run('a-doc'));
  missionLife('portail', {
    title: 'Ouverture aux partenaires',
    summary: 'Une API pour les partenaires, sa documentation et sa recette.',
    budget: { maxAgents: 4, models: [SONNET] },
    lots: [lot('L1', 'API partenaires', 'Développement'), lot('L2', 'Documentation', 'Développement'), lot('L3', 'Recette de l’API', 'Qualité'), lot('L4', 'Annonce aux partenaires', 'Produit')],
  }, 56, 62, [[62, 'L1', 'running', 'a-api'], [62, 'L2', 'running', 'a-doc'], [75, 'L2', 'done'], [90, 'L1', 'done'], [90, 'L3', 'running']]);
  // Then it goes on: one change every 4 seconds.
  const loop: (() => void)[] = [
    () => ask('a-stripe'),
    () => rest('a-export'),
    () => run('a-maquettes'),
    () => run('a-comptes'),
    () => rest('a-api'),
    () => run('a-ecrans'),
    () => rest('a-maquettes'),
    () => run('a-push'),
    () => run('conv-cache'),
    () => rest('a-ecrans'),
    () => ask('a-panier'),
    () => run('a-stripe'),
    () => rest('a-schema'),
    () => run('a-export'),
    () => rest('conv-cache'),
    () => run('a-schema'),
  ];
  let step = 0;
  at(56, () =>
    void setInterval(() => {
      loop[step % loop.length]!();
      step += 1;
    }, 4_000)
  );
}
