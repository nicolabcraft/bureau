/* web/pixel/janitors.js : cleaning crew, mess and archive boxes, see docs/vue-pixel.md 2.15
   Shares one scope with the other web/pixel files: the public names are janitorsTick, janitorsDrawables, janitorsMess and janitorsLitter,
   every other top-level name wears `jan`. Declares only, nothing runs at load.

   What it does.
   - Mess: things lying on the floor of a floor plate (a cup, sheets, a crumpled paper, a carton, a plate), in plan px. Somebody who ends a
     coffee break, the microwave, the printer or a chat sometimes leaves one next to them (janWatchPeople reads p.act of PEOPLE each tick);
     somebody who leaves the office (an event `depart` that is not an archiving) leaves sheets and a carton at the empty desk.
   - Cleaners (JANITOR_LOOK, with a cart): when a floor holds 5 items or more (1 or more after 20 h, sceneHour), a cleaner comes in by the stairs
     or the lift like the workers of works.js, goes from item to item (the nearest first, findPath), sweeps 1 to 1.5 s (a broom, a little dust),
     the item is gone, and leaves when nothing is left. At most one per floor, two in the building.
   - Archives: a conversation that Bureau archives (event `depart` with reason 'archived', or a new note of OfficeState.archives) sends a cleaner
     to the desk of the one who left: it waits until the desk is empty, packs the things into a carton « Archives », sets it on the cart and
     carries it away. An archived thread that was on no floor any more (it had finished, see OfficeState.finished: the demo archives one) has
     its things at a spare desk of its project.
   - Nothing at all for the first state received (what is already in it is only noted), nor with REDUCED. Cleaners are not people: not in
     PEOPLE, no click, no card, not in the counters. They are drawn in the sorted drawables of the floor (janitorsDrawables). A person gets a
     small property `janAct` here (the last act seen) and a floor a property `jan`.
   Units: plan px of the floor like people.js; a cleaner stands at the centre of a cell, feet at (cx * 8 + 4, cy * 8 + 7). */

const JAN_MESS_MAX = 14;         // items of mess on a floor at most
const JAN_MESS_CALL = 5;         // items that call a cleaner
const JAN_PER_BUILDING = 2;      // cleaners at the same time, in the whole building
const janSpeed = 48;             // px per second
const janLandingRow = 41;        // the landing row of a plate (stairs and lift spots)
const janCool = 25;              // seconds before a floor calls a cleaner again
const janDropCool = 6;           // seconds between two things dropped on a floor
const janBoxSeconds = 2.2;       // packing an archive carton
const janWaitMax = 8;            // seconds a cleaner waits for the desk of an archive to be empty
const janKinds = new Map([['coffee', 0], ['printer', 1], ['chat', 2], ['micro', 4]]);   // act that ends -> kind of mess (0 cup, 1 sheets, 2 ball, 3 carton, 4 plate)
const janSheets = [];
const janOwn = [{ skin: 'skinA' }, { skin: 'skinB' }, { skin: 'skinC', hair: 'steelD' }];
const janSeen = new Set();       // event ids, 'ar:' archive notes and 'a:' agents already taken into account
const janFinished = new Map();   // thread id -> project id of the agents seen in OfficeState.finished (an archived one is no longer on a floor)
let janOffice = null;
let janReady = false;            // the first state was noted
let janSeq = 0;

/* ------------------------------ pure rules ------------------------------ */

/** Does a floor with `count` items of mess and `jobs` archive cartons to carry call a cleaner at this hour? Pure. */
function janNeedsCleaner(count, jobs, hour) {
  if (jobs > 0) return true;
  const late = hour >= 20 || hour < 6;
  return count >= JAN_MESS_CALL || (late && count >= 1);
}

/** Index of the item (each with a stand point sx, sy in px) nearest to (x, y), or -1. Ties: the first. Pure. */
function janNearest(items, x, y) {
  let best = -1, bd = Infinity;
  for (let i = 0; i < items.length; i++) {
    const dx = items[i].sx - x, dy = items[i].sy - y, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/* ------------------------------ mess ------------------------------ */

function janOf(fl) {
  return fl.jan || (fl.jan = { mess: [], jobs: [], cleaner: null, crew: null, cool: 0, drop: 0 });
}

function janFree(plan, cx, cy) {
  return cx >= 0 && cy >= 0 && cx < plan.cols && cy < plan.rows && !plan.blocked[cy * plan.cols + cx];
}

/** Puts an item of mess at (x, y) px, to be swept from cell (cx, cy); `sy` is its depth when it must sort in front of a desk. False when the floor is full or it would sit on another. */
function janAdd(fl, kind, x, y, cx, cy, sy) {
  const J = janOf(fl);
  if (J.mess.length >= JAN_MESS_MAX) return false;
  for (let i = 0; i < J.mess.length; i++) if (Math.abs(J.mess[i].x - x) < 5 && Math.abs(J.mess[i].y - y) < 4) return false;
  const m = { kind, x: Math.round(x), y: Math.round(y), sx: cx * 8 + 4, sy: cy * 8 + 7, cx, cy, dr: null };
  m.dr = { sy: sy === undefined ? m.y : sy, draw: (g) => janDrawItem(g, m) };
  J.mess.push(m);
  return true;
}

/** Something a person leaves next to them when they end an act: near the feet, on a free cell. */
function janDropAt(p, kind) {
  const fl = p.floor, plan = fl.plan;
  let x = p.x + Math.round(rnd(-5, 5));
  const y = p.y;
  if (!janFree(plan, x >> 3, y >> 3)) x = p.x;
  if (!janFree(plan, x >> 3, y >> 3)) return false;
  return janAdd(fl, kind, x, y, x >> 3, y >> 3);
}

function janMaybeDrop(p, kind, prev) {
  const fl = p.floor;
  if (!fl || !fl.plan || fl.p < 1 || fl.build || fl.ghost || p.tz || !p.present || p.leaving) return;
  const J = janOf(fl);
  if (J.drop > 0 || rnd(0, 1) >= (prev === 'chat' ? 0.12 : 0.3)) return;
  if (janDropAt(p, kind)) J.drop = janDropCool;
}

/** Reads the act of everybody: an act that ends leaves something now and then. Allocates nothing. */
function janWatchPeople() {
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i], act = p.act;
    if (p.janAct === act) continue;
    const prev = p.janAct;
    p.janAct = act;
    if (prev === undefined || prev === null) continue;
    const kind = janKinds.get(prev);
    if (kind !== undefined) janMaybeDrop(p, kind, prev);
  }
}

/** Sheets on the desk of somebody who left and a carton at their chair. */
function janDropDesk(fl, p) {
  const d = p.desk;
  if (!d) return;
  janAdd(fl, 1, d.x + 10, d.y + 9, d.approach.x, d.approach.y, d.y + 13);
  janAdd(fl, 3, d.approach.x * 8 + 8, d.approach.y * 8 + 7, d.approach.x, d.approach.y);
}

/** Scatters n items on free cells of the open part of the floor: for the demo and the tests. Returns how many were put. */
function janitorsLitter(fl, n) {
  const plan = fl.plan;
  if (!plan) return 0;
  let put = 0;
  for (let tries = 0; tries < n * 12 && put < n; tries++) {
    const cx = 8 + Math.floor(rnd(0, plan.cols - 16)), cy = 8 + Math.floor(rnd(0, 28));
    if (!janFree(plan, cx, cy)) continue;
    if (janAdd(fl, put % 5, cx * 8 + 4, cy * 8 + 7, cx, cy)) put++;
  }
  return put;
}

/** Number of items of mess lying on a floor. */
function janitorsMess(fl) {
  return fl && fl.jan ? fl.jan.mess.length : 0;
}

/* ------------------------------ what the office says ------------------------------ */

/** A job for a cleaner: the cell where one stands to reach the desk of somebody archived (a stand point sx, sy in px like an item). */
function janPushJob(fl, id, cx, cy) {
  const J = janOf(fl);
  for (let i = 0; i < J.jobs.length; i++) if (J.jobs[i].id === id) return;
  if (!janFree(fl.plan, cx, cy)) { const c = freeCellNear(fl.plan, cx, cy); cx = c[0]; cy = c[1]; }
  J.jobs.push({ id, cx, cy, sx: cx * 8 + 4, sy: cy * 8 + 7, age: 0 });
}

/** The desk of somebody archived who is on the floor: one stands at its approach cell (at the person's own cell when it has no desk). */
function janAddJob(fl, p) {
  const d = p.desk;
  janPushJob(fl, p.id, d ? d.approach.x : p.cx, d ? d.approach.y : p.cy);
}

/** An archived thread that is on no floor (it left the office a while ago): its things waited at a spare desk of its project, found by hash. */
function janAddJobAway(id) {
  const pid = janFinished.get(id);
  if (pid === undefined) return;
  const fl = floorById(pid || '') || FLOORS[0];
  if (!fl || !fl.plan || fl.p < 1 || REDUCED) return;
  const spare = fl.plan.desks.filter((d) => !d.ownerId);
  if (!spare.length) return;
  const d = spare[hash(id) % spare.length];
  janSeen.add('a:' + id);
  janPushJob(fl, id, d.approach.x, d.approach.y);
}

function janDeparture(id, archived) {
  const p = personById(id);
  if (!p) return;
  const fl = floorById(p.targetId) || p.floor;
  if (!fl || !fl.plan || fl.p < 1 || REDUCED) return;
  if (archived) { janSeen.add('a:' + id); janAddJob(fl, p); } else janDropDesk(fl, p);
}

/** Looks at a new state of the office: departures and archives that are new since the last one. The first state is only noted. */
function janWatchOffice() {
  if (typeof getOffice !== 'function') return;
  const o = getOffice();
  if (!o || o === janOffice) return;
  janOffice = o;
  const first = !janReady;
  janReady = true;
  const fin = o.finished || [];
  for (let i = 0; i < fin.length; i++) janFinished.set(fin[i].id, fin[i].projectId);
  if (janFinished.size > 600) janFinished.clear();
  const ev = o.events || [];
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    if (janSeen.has(e.id)) continue;
    janSeen.add(e.id);
    if (!first && e.kind === 'depart') janDeparture(e.agentId, e.reason === 'archived');
  }
  const ar = o.archives || [];
  for (let i = 0; i < ar.length; i++) {
    const key = 'ar:' + ar[i].threadId + ':' + ar[i].at;
    if (janSeen.has(key)) continue;
    janSeen.add(key);
    if (!first && !janSeen.has('a:' + ar[i].threadId)) {   // an archive the events did not announce: the agent is still walking out, or had left already
      const p = personById(ar[i].threadId);
      if (p) { if (p.leaving) janDeparture(ar[i].threadId, true); } else janAddJobAway(ar[i].threadId);
    }
  }
  if (janSeen.size > 400) {
    janSeen.clear();
    for (let i = 0; i < ev.length; i++) janSeen.add(ev[i].id);
    for (let i = 0; i < ar.length; i++) janSeen.add('ar:' + ar[i].threadId + ':' + ar[i].at);
  }
}

/* ------------------------------ cleaners ------------------------------ */

function janSheet(i) {
  return janSheets[i] || (janSheets[i] = bakeSheet(Object.assign({}, JANITOR_LOOK, janOwn[i]), null));
}

/** The doorway of a plate: the stairs on the left, the lift on the right; ox is where somebody stands outside it. */
function janEntry(plan, left) {
  const sp = (left ? plan.spots.stairs : plan.spots.lift)[0];
  return { cx: sp ? sp.x : left ? 1 : plan.cols - 2, cy: sp ? sp.y : janLandingRow, ox: left ? -6 : plan.width + 4 };
}

/** Route in px from cell (fx, fy) to cell (tx, ty); straight when the plan has no way. */
function janRoute(plan, fx, fy, tx, ty) {
  const cells = findPath(plan, fx, fy, tx, ty);
  if (!cells) return [[tx * 8 + 4, ty * 8 + 7]];
  return cells.map((c) => [c[0] * 8 + 4, c[1] * 8 + 7]);
}

function janSound(j, gain) {
  if (typeof soundAt === 'function') soundAt('step', j.fl, j.x, { gain });
}

function janDust(j, x, y) {
  if (typeof emitParticle === 'function' && typeof PART !== 'undefined') emitParticle(j.fl.index, PART.dust, x + rnd(-3, 3), y - 1, rnd(-8, 8), -rnd(3, 9), 0.5);
}

/** The way out: to the nearest doorway of the plate and through it. */
function janGoOut(j) {
  const plan = j.fl.plan, left = j.x < plan.width / 2, e = janEntry(plan, left);
  j.path = janRoute(plan, j.x >> 3, j.y >> 3, e.cx, e.cy).concat([[e.ox, e.cy * 8 + 7]]);
  j.seg = 0;
  j.state = 'out';
  j.pose = 'walk';
}

/** Next task: the archive jobs first, then the mess, the nearest each time; none left: the way out. */
function janNext(j, fresh) {
  const J = j.J, plan = j.fl.plan;
  const ji = janNearest(J.jobs, j.x, j.y);
  if (ji >= 0) { j.task = J.jobs[ji]; j.job = true; }
  else {
    const mi = janNearest(J.mess, j.x, j.y);
    j.task = mi >= 0 ? J.mess[mi] : null;
    j.job = false;
  }
  j.seg = 0;
  if (!j.task) { janGoOut(j); return; }
  const t = j.task;
  j.path = fresh ? [[j.entry.cx * 8 + 4, j.entry.cy * 8 + 7]].concat(janRoute(plan, j.entry.cx, j.entry.cy, t.cx, t.cy)) : janRoute(plan, j.x >> 3, j.y >> 3, t.cx, t.cy);
  j.state = 'walk';
  j.pose = 'walk';
}

/** A cleaner comes in for the first task of a floor. */
function janSpawn(fl, J) {
  const plan = fl.plan, first = J.jobs.length ? J.jobs[0] : J.mess[0];
  const left = first.sx < plan.width / 2, e = janEntry(plan, left);
  const j = {
    fl, J, state: 'walk', x: e.ox, y: e.cy * 8 + 7, dir: left ? 'right' : 'left', face: left ? 1 : -1, pose: 'walk', path: [], seg: 0,
    t: 0, task: null, job: false, entry: e, look: janSeq++ % 3, stepAcc: 0, work: 0, dur: 1, dust: 0, wait: 0, cargo: false, tag: 0, gone: false, dr: null,
  };
  j.dr = { sy: j.y, draw: (g, T) => janDraw(g, j, T) };
  J.cleaner = j;
  janNext(j, true);
}

/** Walks along the route; true at its end. */
function janMove(j, dt) {
  let left = janSpeed * dt;
  while (left > 0 && j.seg < j.path.length) {
    const p = j.path[j.seg], dx = p[0] - j.x, dy = p[1] - j.y, d = Math.hypot(dx, dy);
    if (d > 0.001) {
      if (Math.abs(dx) > Math.abs(dy)) { j.dir = dx > 0 ? 'right' : 'left'; j.face = dx > 0 ? 1 : -1; } else j.dir = dy > 0 ? 'down' : 'up';
    }
    if (d <= left) { j.x = p[0]; j.y = p[1]; j.seg++; left -= d; }
    else { j.x += (dx / d) * left; j.y += (dy / d) * left; left = 0; }
  }
  return j.seg >= j.path.length;
}

/** The task of a cleaner is reached: it sweeps an item, or packs the things of an archived agent. */
function janArrive(j) {
  const t = j.task;
  j.x = t.cx * 8 + 4; j.y = t.cy * 8 + 7;
  j.work = 0; j.dust = 0;
  if (j.job) { j.state = 'box'; j.pose = 'idle'; j.dir = 'up'; j.wait = 0; return; }
  j.state = 'sweep';
  j.pose = 'work';
  j.dur = 1 + ((Math.abs(t.x) * 7 + Math.abs(t.y)) % 6) / 10;   // 1 to 1.5 s
  j.face = t.x >= j.x ? 1 : -1;
  j.dir = j.face > 0 ? 'right' : 'left';
}

/** The desk of an archive is empty when the agent has stood up and is no longer seated there. */
function janJobReady(job) {
  if (job.age < 2.5) return false;
  const p = personById(job.id);
  return !p || !p.seated;
}

function janStep(j, dt) {
  const J = j.J;
  if (j.tag > 0) j.tag -= dt;
  if (j.state === 'walk' || j.state === 'out') {
    j.t += dt;
    if (janMove(j, dt)) {
      if (j.state === 'out') { j.gone = true; return; }
      if (j.errand) { janErrandArrive(j); return; }
      janArrive(j);
      return;
    }
    j.stepAcc += dt;
    if (j.stepAcc >= 0.3) { j.stepAcc = 0; janSound(j, 0.4); }
    return;
  }
  if (j.state === 'errand') { janErrandStep(j, dt); return; }
  if (j.state === 'sweep') {
    j.work += dt; j.dust += dt;
    if (j.dust >= 0.12) { j.dust = 0; janDust(j, j.task.x, j.task.y); }
    if (j.work >= j.dur) {
      const i = J.mess.indexOf(j.task);
      if (i >= 0) J.mess.splice(i, 1);
      j.task = null;
      janNext(j, false);
    }
    return;
  }
  if (j.state === 'box') {
    if (j.work === 0 && !janJobReady(j.task) && j.wait < janWaitMax) { j.wait += dt; j.pose = 'idle'; return; }
    j.pose = 'work';
    j.work += dt; j.dust += dt;
    if (j.dust >= 0.2) { j.dust = 0; janDust(j, j.x + 8, j.y); }
    if (j.work >= janBoxSeconds * 0.5 && !j.cargo && j.tag <= 0) j.tag = 7;
    if (j.work >= janBoxSeconds) {
      const i = J.jobs.indexOf(j.task);
      if (i >= 0) J.jobs.splice(i, 1);
      j.cargo = true;
      j.tag = 7;
      j.task = null;
      janNext(j, false);
    }
  }
}

/* ------------------------------ errands (incidents.js) ------------------------------ */

/** The cleaner reached the current stop of its errand: it starts to work there. */
function janErrandArrive(j) {
  const E = j.errand, st = E.stops[E.i];
  j.x = st.cx * 8 + 4; j.y = st.cy * 8 + 7;
  j.state = 'errand'; j.pose = 'work'; j.work = 0; j.dur = st.seconds; j.face = st.face; j.dir = st.face > 0 ? 'right' : 'left';
  j.carry = st.kind;
  if (E.hooks.onStart) E.hooks.onStart(st, j);
}

function janErrandStep(j, dt) {
  const E = j.errand, st = E.stops[E.i];
  j.work += dt;
  const k = Math.min(1, j.work / j.dur);
  if (E.hooks.onWork) E.hooks.onWork(st, k, dt, j);
  if (j.work < j.dur) return;
  if (E.hooks.onDone) E.hooks.onDone(st, j);
  E.i++;
  if (E.i < E.stops.length) {
    const n = E.stops[E.i];
    j.path = janRoute(j.fl.plan, j.x >> 3, j.y >> 3, n.cx, n.cy);
    j.seg = 0; j.state = 'walk'; j.pose = 'walk';
  } else {
    j.errand = null;
    janGoOut(j);
  }
}

/**
 * Sends a cleaner on an errand to floor fl (incidents.js): it comes in by the lift doorway without its cart, goes to each stop in turn
 * ({ cx, cy, kind: 'mop' | 'ext', seconds, face: 1 | -1 }), works there (hooks.onStart(stop, j), hooks.onWork(stop, progress 0..1, dt, j),
 * hooks.onDone(stop, j)) and leaves. At most one errand per floor, it works under REDUCED too. Returns the cleaner (fields `state`, `gone`)
 * or null when the floor cannot take one.
 */
function janitorsErrand(fl, stops, hooks) {
  if (!fl || !fl.plan || fl.p < 1 || fl.build || fl.ghost || !stops || !stops.length) return null;
  const J = janOf(fl);
  if (J.crew) return null;
  const plan = fl.plan, e = janEntry(plan, false);
  const j = {
    fl, J, state: 'walk', x: e.ox, y: e.cy * 8 + 7, dir: 'left', face: -1, pose: 'walk', path: [], seg: 0,
    t: 0, task: null, job: false, entry: e, look: janSeq++ % 3, stepAcc: 0, work: 0, dur: 1, dust: 0, wait: 0, cargo: false, tag: 0, gone: false, dr: null,
    crew: true, carry: stops[0].kind, errand: { stops, i: 0, hooks: hooks || {} },
  };
  j.dr = { sy: j.y, draw: (g, T) => janDraw(g, j, T) };
  j.path = [[e.cx * 8 + 4, e.cy * 8 + 7]].concat(janRoute(plan, e.cx, e.cy, stops[0].cx, stops[0].cy));
  J.crew = j;
  return j;
}

/** Ends an errand early: the cleaner walks out without finishing (nothing more is called). */
function janitorsErrandAbort(j) {
  if (!j || j.gone) return;
  j.errand = null;
  if (j.state !== 'out') janGoOut(j);
}

/** Steps the errand cleaners of every floor, before anything else: they work whatever the reduced motion setting says. */
function janCrews(dt) {
  for (let i = 0; i < FLOORS.length; i++) {
    const fl = FLOORS[i], J = fl.jan, c = J && J.crew;
    if (!c) continue;
    if (fl.build || fl.ghost || fl.p < 1) { J.crew = null; continue; }
    janStep(c, dt);
    if (c.gone) J.crew = null;
  }
}

function janClear(fl) {
  const J = fl.jan;
  if (!J) return;
  J.mess.length = 0; J.jobs.length = 0; J.cleaner = null;
}

/**
 * Advances the mess and the cleaners of every floor, and reads the office: call it every frame (floor.js tickFloors does). The first state
 * received is only noted; nothing happens with REDUCED, on a floor being built or demolished, or on one whose team is gone.
 */
function janitorsTick(dt) {
  janWatchOffice();
  janCrews(dt);
  if (!janReady) return;
  if (REDUCED) {
    for (let i = 0; i < FLOORS.length; i++) if (FLOORS[i].jan) janClear(FLOORS[i]);
    return;
  }
  janWatchPeople();
  const hour = typeof sceneHour === 'function' ? sceneHour() : 12;
  let cleaners = 0;
  for (let i = 0; i < FLOORS.length; i++) if (FLOORS[i].jan && FLOORS[i].jan.cleaner) cleaners++;
  for (let i = 0; i < FLOORS.length; i++) {
    const fl = FLOORS[i], J = fl.jan;
    if (!J) continue;
    if (fl.build || fl.ghost || fl.p < 1) { janClear(fl); continue; }
    if (J.drop > 0) J.drop -= dt;
    if (J.cool > 0) J.cool -= dt;
    for (let k = 0; k < J.jobs.length; k++) J.jobs[k].age += dt;
    const c = J.cleaner;
    if (c) {
      janStep(c, dt);
      if (c.gone) { J.cleaner = null; cleaners--; J.cool = janCool; }
    } else if (cleaners < JAN_PER_BUILDING && (J.jobs.length > 0 || J.cool <= 0) && janNeedsCleaner(J.mess.length, J.jobs.length, hour)) {
      janSpawn(fl, J);
      cleaners++;
    }
  }
}

/* ------------------------------ drawing ------------------------------ */

/** The things of the mess, each a few pixels, standing on the floor at (m.x, m.y). */
function janDrawItem(g, m) {
  const x = m.x, y = m.y;
  switch (m.kind) {
    case 0:   // a cup, with a drop of coffee
      rect(g, x - 1, y - 4, 3, 4, 'white'); rect(g, x - 1, y - 4, 3, 1, 'steelL'); rect(g, x + 2, y - 1, 2, 1, 'woodD');
      break;
    case 1:   // two sheets
      rect(g, x - 4, y - 3, 6, 4, 'steelL'); rect(g, x - 3, y - 3, 5, 3, 'white');
      rect(g, x - 1, y - 4, 6, 4, 'steelL'); rect(g, x, y - 4, 5, 3, 'white'); rect(g, x + 1, y - 3, 3, 1, 'steel');
      break;
    case 2:   // a crumpled paper
      rect(g, x - 2, y - 4, 4, 4, 'steelL'); rect(g, x - 1, y - 4, 2, 3, 'white'); rect(g, x, y - 2, 1, 1, 'steel');
      break;
    case 3:   // a small carton
      rect(g, x - 3, y - 5, 7, 5, 'ink'); rect(g, x - 2, y - 4, 5, 3, 'woodL'); rect(g, x - 2, y - 4, 5, 1, 'wood'); rect(g, x, y - 4, 1, 3, 'lampHi');
      break;
    default:  // a plate with crumbs
      rect(g, x - 2, y - 3, 5, 1, 'white'); rect(g, x - 3, y - 2, 7, 1, 'white'); rect(g, x - 2, y - 1, 5, 1, 'steelL');
      rect(g, x - 1, y - 2, 2, 1, 'red'); rect(g, x + 1, y - 2, 1, 1, 'lamp');
  }
}

/** The cart: a steel box on two wheels with a bucket and a bin; an « Archives » carton on top when `boxed`. Centre x, wheels on y. */
function janCart(g, x, y, boxed) {
  rect(g, x - 7, y - 10, 15, 8, 'ink'); rect(g, x - 6, y - 9, 13, 6, 'steel'); rect(g, x - 6, y - 9, 13, 1, 'steelL'); rect(g, x - 6, y - 4, 13, 1, 'steelD');
  rect(g, x - 6, y - 2, 3, 2, 'ink'); rect(g, x + 4, y - 2, 3, 2, 'ink');
  rect(g, x - 5, y - 13, 5, 4, 'ink'); rect(g, x - 4, y - 12, 3, 2, 'glass');
  rect(g, x + 2, y - 13, 5, 4, 'ink'); rect(g, x + 3, y - 12, 3, 3, 'steelD');
  if (boxed) {
    rect(g, x - 5, y - 18, 11, 9, 'ink'); rect(g, x - 4, y - 17, 9, 7, 'woodL'); rect(g, x - 4, y - 17, 9, 1, 'wood');
    rect(g, x - 3, y - 15, 7, 4, 'white'); rect(g, x - 2, y - 14, 5, 1, 'steel'); rect(g, x - 2, y - 12, 3, 1, 'steelL'); rect(g, x - 1, y - 17, 2, 1, 'lampHi');
  }
}

const janBroomDx = [4, 5, 6, 7, 8];
const janBroomDy = [10, 8, 6, 4, 2];

function janDrawBroom(g, j, x, y) {
  const f = j.face, sw = Math.round(Math.sin(j.work * 14) * 2);
  for (let k = 0; k < 5; k++) {
    const dx = janBroomDx[k] + (k > 2 ? sw : 0);
    rect(g, f > 0 ? x + dx : x - dx, y - janBroomDy[k], 1, 1, 'wood');
  }
  const bx = f > 0 ? x + 7 + sw : x - 9 - sw;
  rect(g, bx, y - 2, 3, 2, 'lamp'); rect(g, bx, y - 3, 3, 1, 'woodL');
}

/** The tool of an errand cleaner: a red extinguisher in the hand (and its hose), or a mop that swings over the floor while it works. */
function janDrawTool(g, j, x, y, T) {
  const f = j.face, working = j.state === 'errand';
  if (j.carry === 'ext') {
    const bx = f > 0 ? x + 4 : x - 7;
    rect(g, bx, y - 13, 4, 8, 'ink'); rect(g, bx + 1, y - 12, 2, 6, 'red'); rect(g, bx + (f > 0 ? 0 : 3), y - 12, 1, 6, 'steelL');
    rect(g, bx + 1, y - 15, 2, 2, 'steelD');
    const nx = f > 0 ? bx + 4 : bx - 2;
    rect(g, nx, y - 14, 2, 1, 'steelD');
    if (working) rect(g, f > 0 ? nx + 2 : nx - 1, y - 15, 1, 1, 'steelL');
    return;
  }
  const sw = working ? Math.round(Math.sin((j.work || 0) * 7) * 4) : 0;
  const hx = f > 0 ? x + 8 + sw : x - 9 + sw;
  for (let k = 0; k < 5; k++) rect(g, f > 0 ? x + 4 + (hx - x - 4) * k / 4 : x - 4 - (x - 4 - hx) * k / 4, y - 10 + 8 * k / 4, 1, 1, 'wood');
  rect(g, hx - 1, y - 2, 5, 2, 'white'); rect(g, hx - 1, y - 1, 5, 1, 'steelL');
  if (!working) rect(g, hx - 1, y - 2, 5, 2, 'white');
}

function janDrawTag(g, x, y) {
  if (typeof drawText !== 'function' || typeof textWidth !== 'function') return;
  const tw = textWidth('Archives');
  rect(g, x - (tw >> 1) - 2, y, tw + 4, 11, 'ink'); rect(g, x - (tw >> 1) - 1, y + 1, tw + 2, 9, 'white');
  drawText(g, 'Archives', x - (tw >> 1), y - 1, 'ink');
}

function janDraw(g, j, T) {
  if (j.gone) return;
  const x = Math.round(j.x), y = Math.round(j.y), sheet = janSheet(j.look);
  const boxed = j.cargo || (j.state === 'box' && j.work >= janBoxSeconds * 0.5);
  const cx = x - j.face * 13;
  if (!j.crew) janCart(g, cx, y, boxed);
  rect(g, x - 4, y - 1, 9, 2, 'ink'); rect(g, x - 2, y + 1, 5, 1, 'ink');
  let frame, flip = false;
  if (j.pose === 'walk') {
    const base = j.dir === 'down' ? FRAME.down : j.dir === 'up' ? FRAME.up : FRAME.side;
    frame = base + 1 + (((j.t * 9) | 0) % 4);
    flip = j.dir === 'left';
  } else if (j.job) { frame = FRAME.up; } else { frame = FRAME.side; flip = j.face < 0; }
  drawSprite(g, sheet, frame, x, y, flip);
  if (j.state === 'sweep') janDrawBroom(g, j, x, y);
  if (j.crew) janDrawTool(g, j, x, y, T);
  if (j.state === 'box' && j.work < janBoxSeconds * 0.5 && j.pose === 'work') {   // the carton stands open on the floor while it is filled
    rect(g, x + 5, y - 8, 13, 9, 'ink'); rect(g, x + 6, y - 7, 11, 7, 'woodL'); rect(g, x + 7, y - 7, 9, 2, 'white'); rect(g, x + 6, y - 2, 11, 1, 'wood');
  }
  if (boxed && j.tag > 0) janDrawTag(g, cx, y - 33);
}

const janList = [];

/** The drawables a floor adds to its sorted list: the mess and the cleaner with its cart. Reused array. */
function janitorsDrawables(fl) {
  const list = janList;
  list.length = 0;
  if (typeof incidentsDrawables === 'function') { const ev = incidentsDrawables(fl); for (let i = 0; i < ev.length; i++) list.push(ev[i]); }   // the small events (incidents.js)
  const J = fl.jan;
  if (!J) return list;
  for (let i = 0; i < J.mess.length; i++) list.push(J.mess[i].dr);
  const c = J.cleaner;
  if (c && !c.gone) { c.dr.sy = c.y; list.push(c.dr); }
  const k = J.crew;
  if (k && !k.gone) { k.dr.sy = k.y; list.push(k.dr); }
  return list;
}
