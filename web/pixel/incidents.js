/* web/pixel/incidents.js : small comic events of office life, see docs/vue-pixel.md 2.18
   Shares one scope with the other web/pixel files: the public names are incidentsTick, incidentsDrawables, drawIncidents, incidentsOn,
   incidentsSetOn, incidentsInit, incidentsTrigger, incidentsState and INCIDENT_NAMES; every other top-level name wears `inc` or `INC`.
   Declares only, nothing runs at load (boot.js calls incidentsInit, then incidentsTick every simulation step).

   What it does.
   - A planner draws one event every 4 to 9 minutes (INC_GAP_*), only on a floor in view (tier 0), one at a time in the whole building,
     never on somebody who is on a floor trip. The fire alarm is drawn at most once every 45 minutes (INC_FIRE_COOL).
   - Six events: fire alarm with an evacuation, spilled coffee, printer fit, birthday, pizza delivery, pigeon at the window. They change
     nothing about the work: the real state of a thread always wins (setPersonState cancels the behaviour of a person, who then goes back to
     the desk as usual), and an event that is cut (setting off, floor left) ends cleanly: nobody is stuck, nothing is left on the screen.
   - Actors are the people of people.js (assigned with personAssign), the cleaners of janitors.js (janitorsErrand), and a few small actors
     of this file (the courier, the pigeon). Everything drawn here is in plan px of the floor: sorted objects come through
     incidentsDrawables (janitors.js adds them to its list), the overlay (alarm lights, bubbles, flying sheets) through drawIncidents.
   - The switch lives in localStorage 'bureau.evenements' ('1' | '0', on by default); ui.js has the panel that sets it.
   - prefers-reduced-motion: no blinking (the lights stay on), fewer particles. Sounds go through soundAt, so they follow « Son ». */

const INC_KEY = 'bureau.evenements';
const INC_GAP_MIN = 240;           // seconds between two draws: 4 min at least,
const INC_GAP_MAX = 540;           // 9 min at most
const INC_FIRE_COOL = 2700;        // seconds between two fire alarms: 45 min
const INC_RETRY = 30;              // seconds before a draw that found nothing to play is tried again
const INC_OUT_GRACE = 3;           // seconds the floor may stay out of view before the event is cut
const INC_EVAC_MAX = 80;           // seconds after the alarm at which the evacuees are called back at the latest
const INC_EVAC_MIN = 22;           // and at the earliest
const INC_KINDS = ['fire', 'coffee', 'printer', 'birthday', 'pizza', 'pigeon'];
const INC_WEIGHT = { fire: 0.12, coffee: 0.2, printer: 0.18, birthday: 0.16, pizza: 0.17, pigeon: 0.17 };
const INCIDENT_NAMES = {
  fire: 'Alarme incendie', coffee: 'Café renversé', printer: 'Imprimante en furie',
  birthday: 'Anniversaire', pizza: 'Livraison de pizzas', pigeon: 'Pigeon à la fenêtre',
};
const INC_REASONS = {
  off: 'Les petits événements sont coupés.',
  busy: 'Un événement est déjà en cours.',
  nofloor: 'Aucun étage prêt n’est affiché.',
  people: 'Pas assez de monde au repos sur cet étage.',
  place: 'Cet étage n’a pas la place pour cet événement.',
  unknown: 'Événement inconnu.',
};

const INC = { on: true, loaded: false, cur: null, timer: 0, clock: 0, lastFire: -1e9, seq: 0 };
const incList = [];                // reused: the sorted objects handed to the floor
const INC_COURIER = {              // the delivery person: red cap, yellow jacket
  role: 'courier', skin: 'skinB', hair: 'red', style: 'hat', beard: false, top: 'lamp', pants: 'steelD', shoe: 'ink',
  glasses: false, headphones: false, accent: null, badge: false, smoker: false, gardener: false,
};

/* ------------------------------ pure rules ------------------------------ */

/** Seconds before the next draw, from r in [0, 1). Pure. */
function incGap(r) {
  return INC_GAP_MIN + r * (INC_GAP_MAX - INC_GAP_MIN);
}

/**
 * Can this kind be played with what the floor offers? c = { rest: people at rest, coffee, printer, table, window, bin: booleans,
 * sinceFire: seconds since the last fire alarm, forced: asked by hand (the cooldown and the guests minimum are then relaxed) }. Pure.
 */
function incEligible(kind, c) {
  switch (kind) {
    case 'fire': return c.rest >= 1 && !!c.bin && (!!c.forced || c.sinceFire >= INC_FIRE_COOL);
    case 'coffee': return c.rest >= 1 && !!c.coffee;
    case 'printer': return c.rest >= 1 && !!c.printer;
    case 'birthday': return !!c.table && c.rest >= (c.forced ? 1 : 3);
    case 'pizza': return !!c.table;
    case 'pigeon': return c.rest >= 1 && !!c.window;
    default: return false;
  }
}

/** Weighted choice of one kind of the list, from r in [0, 1). Null for an empty list. Pure. */
function incChoose(kinds, r) {
  let total = 0;
  for (let i = 0; i < kinds.length; i++) total += INC_WEIGHT[kinds[i]] || 0;
  if (!kinds.length || total <= 0) return null;
  let x = r * total;
  for (let i = 0; i < kinds.length; i++) {
    x -= INC_WEIGHT[kinds[i]] || 0;
    if (x < 0) return kinds[i];
  }
  return kinds[kinds.length - 1];
}

/** Where the k-th evacuee waits on the pavement: plan px, spread from the door outwards in three rows, inside the plate width. Pure. */
function incSlot(k, doorX, width) {
  const col = Math.floor(k / 3), row = k % 3, side = col % 2 ? 1 : -1;
  const x = doorX + side * (((col + 1) >> 1) * 20) + (row === 1 ? 6 : 0);
  return { x: Math.min(Math.max(x, 10), width - 10), y: 357 + row * 5 };
}

/** Is this stored value the « on » setting? Anything but '0' (nothing stored included). Pure. */
function incIsOn(saved) {
  return saved !== '0';
}

/* ------------------------------ plan helpers ------------------------------ */

function incFreeCell(plan, cx, cy) {
  return cx >= 1 && cy >= 1 && cx < plan.cols - 1 && cy < plan.rows && plan.blocked[cy * plan.cols + cx] === 0;
}

function incSpotKeys(plan) {
  const set = new Set();
  for (const name in plan.spots) for (const s of plan.spots[name]) set.add(s.y * plan.cols + s.x);
  return set;
}

/** Free neighbour cells of a cell, south first (so that somebody standing there faces up at it). */
function incNeighbours(plan, cx, cy, skip) {
  const out = [], d = [[0, 1], [1, 0], [-1, 0], [0, -1]];
  for (let i = 0; i < 4; i++) {
    const x = cx + d[i][0], y = cy + d[i][1];
    if (incFreeCell(plan, x, y) && !(skip && skip.cx === x && skip.cy === y)) out.push({ cx: x, cy: y });
  }
  return out;
}

/** Facing of somebody at cell (fx, fy) looking at the point (tx, ty), in the same unit. */
function incFacing(fx, fy, tx, ty) {
  const dx = tx - fx, dy = ty - fy;
  return Math.abs(dx) > Math.abs(dy) * 1.3 ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
}

/**
 * A cell for the metal bin of the fire: free, not a Spot, away from the side doorways, preferably against a wall, and one that leaves
 * the stairs and the lift connected. The cafeteria first: that is where people at rest are, so the fire starts soon. Returns { cx, cy, stand: { cx, cy } } (stand: where somebody throws the papers, south first), or null.
 * `occupied(cx, cy)` (optional) says where somebody stands now. Does not change the plan.
 */
function incBinCell(plan, occupied) {
  const spots = incSpotKeys(plan), anchors = [];
  for (const name of ['coffee', 'micro', 'printer', 'window']) if (plan.spots[name] && plan.spots[name][0]) anchors.push(plan.spots[name][0]);
  anchors.push({ x: plan.cols >> 1, y: 8 });
  const stairs = plan.spots.stairs[0], lift = plan.spots.lift[0];
  for (const a of anchors) {
    const cands = [];
    for (let r = 2; r <= 7; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const cx = a.x + dx, cy = a.y + dy;
          if (cx < 3 || cx > plan.cols - 4 || cy < 3 || cy > 40 || !incFreeCell(plan, cx, cy) || spots.has(cy * plan.cols + cx)) continue;
          if (occupied && occupied(cx, cy)) continue;
          cands.push({ cx, cy, score: (incFreeCell(plan, cx, cy - 1) ? 10 : 0) + r });
        }
      }
    }
    cands.sort((p, q) => p.score - q.score);
    for (let i = 0; i < cands.length && i < 14; i++) {
      const c = cands[i], idx = c.cy * plan.cols + c.cx;
      const stand = incNeighbours(plan, c.cx, c.cy);
      if (!stand.length) continue;
      plan.blocked[idx] = 1;
      let ok = true;
      if (stairs && lift && !findPath(plan, stairs.x, stairs.y, lift.x, lift.y)) ok = false;
      if (ok && stairs && !findPath(plan, stairs.x, stairs.y, stand[0].cx, stand[0].cy)) ok = false;
      plan.blocked[idx] = 0;
      if (ok) return { cx: c.cx, cy: c.cy, stand: { cx: stand[0].cx, cy: stand[0].cy } };
    }
  }
  return null;
}

/** Up to n free cells around a rect of cells {x, y, w, h}, spread over its four sides, each with the facing towards the rect. */
function incRing(plan, rc, n) {
  const all = [];
  const add = (cx, cy) => { if (incFreeCell(plan, cx, cy)) all.push({ cx, cy, f: incFacing(cx, cy, rc.x + rc.w / 2 - 0.5, rc.y + rc.h / 2 - 0.5) }); };
  for (let x = rc.x; x < rc.x + rc.w; x++) add(x, rc.y - 1);
  for (let y = rc.y; y < rc.y + rc.h; y++) add(rc.x + rc.w, y);
  for (let x = rc.x + rc.w - 1; x >= rc.x; x--) add(x, rc.y + rc.h);
  for (let y = rc.y + rc.h - 1; y >= rc.y; y--) add(rc.x - 1, y);
  if (all.length <= n) return all;
  const out = [];
  for (let i = 0; i < n; i++) out.push(all[Math.floor((i * all.length) / n)]);
  return out;
}

/* ------------------------------ setting ------------------------------ */

function incStore() {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch (e) { return null; }
}

function incLoad() {
  if (INC.loaded) return;
  INC.loaded = true;
  const store = incStore();
  let saved = null;
  try { saved = store ? store.getItem(INC_KEY) : null; } catch (e) { saved = null; }
  INC.on = incIsOn(saved);
  INC.timer = incGap(rnd(0, 1));
}

/** Reads the setting and starts the planner clock. Called once by boot.js. */
function incidentsInit() {
  incLoad();
}

/** Are the small events on? */
function incidentsOn() {
  incLoad();
  return INC.on;
}

/** Switches the small events (kept in localStorage); switching them off ends the one in progress at once. Returns the new setting. */
function incidentsSetOn(on) {
  incLoad();
  INC.on = !!on;
  const store = incStore();
  try { if (store) store.setItem(INC_KEY, INC.on ? '1' : '0'); } catch (e) { /* storage refused */ }
  if (!INC.on && INC.cur) incEnd(INC.cur);
  return INC.on;
}

/* ------------------------------ people and floors ------------------------------ */

function incSound(name, fl, x, gain) {
  if (typeof soundAt === 'function' && fl) soundAt(name, fl, x, gain ? { gain } : undefined);
}

function incBanner(text) {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('incBandeau');
  if (!el) return;
  if (text) { el.textContent = text; el.hidden = false; } else { el.hidden = true; el.textContent = ''; }
}

/** Somebody the event may use now: on the floor, not in a tower, on a trip, in a talk, arriving, leaving or carried. */
function incFree(p, fl) {
  return !!p && !p.gone && p.present && !p.tz && p.trip === 0 && !p.conv && !p.arriving && !p.leaving && !p.held && p.floor === fl && p.visible;
}

/** At rest: idle or done (never somebody who works or waits for the user), and free. */
function incAtRest(p, fl) {
  const s = p.info && p.info.state;
  return (s === 'idle' || s === 'done') && !p.inCouncil && incFree(p, fl);
}

/** People sorted by distance (in px, along the axes) to a point of the plan, nearest first; a new array. */
function incNearRest(list, x, y) {
  return list.slice().sort((a, b) => Math.abs(a.x - x) + Math.abs(a.y - y) - Math.abs(b.x - x) - Math.abs(b.y - y));
}

function incRestList(fl, exclude) {
  const out = [], list = peopleOnFloor(fl);
  for (let i = 0; i < list.length; i++) if (incAtRest(list[i], fl) && !(exclude && exclude.indexOf(list[i]) >= 0)) out.push(list[i]);
  return out;
}

/** The floors an event may play on: in view, built, with a plan; the one the camera centres on first. */
function incFloors() {
  const out = [];
  for (let i = 0; i < FLOORS.length; i++) {
    const fl = FLOORS[i];
    if (fl.tier === 0 && fl.plan && fl.p >= 1 && !fl.build && !fl.ghost) out.push(fl);
  }
  const at = typeof NAV !== 'undefined' && typeof NAV.floor === 'number' ? NAV.floor : 0;
  out.sort((a, b) => Math.abs(a.index - at) - Math.abs(b.index - at));
  return out;
}

function incFurniture(plan, kind) {
  const out = [];
  for (let i = 0; i < plan.furniture.length; i++) if (plan.furniture[i].kind === kind) out.push(plan.furniture[i]);
  return out;
}

function incOccupied(fl) {
  return (cx, cy) => {
    const list = peopleOnFloor(fl);
    for (let i = 0; i < list.length; i++) if (Math.abs(list[i].cx - cx) <= 1 && Math.abs(list[i].cy - cy) <= 1) return true;
    return false;
  };
}

function incContext(fl, forced, withBin) {
  const plan = fl.plan, sp = plan.spots;
  return {
    rest: incRestList(fl).length,
    coffee: sp.coffee.length > 0, printer: sp.printer.length > 0 && incFurniture(plan, 'printer').length > 0,
    table: incFurniture(plan, 'table').length > 0, window: sp.window.length > 0,
    bin: withBin ? !!incBinCell(plan, incOccupied(fl)) : true,
    sinceFire: INC.clock - INC.lastFire, forced: !!forced,
  };
}

/* ------------------------------ the event object ------------------------------ */

function incNew(kind, fl, forced) {
  return {
    id: ++INC.seq, kind, fl, plan: fl.plan, forced: !!forced, t: 0, dead: false, back: false, phase: 'start', co: null,
    parts: [], say: [], marks: [], items: [], sheets: [], flying: [], outT: 0, beep: 0,
    alarm: false, fire: 0, ashes: false, thrown: false, culpritGone: false, crew: null, bin: null, binIdx: -1,
    puddle: null, spilled: false, led: false, bursts: 0, cake: null, lit: false, boxes: false, over: false, pigeon: null, courier: null,
    evac: 0, outside: 0, slot: 0, door: null,
  };
}

function* incSleep(inc, p, seconds) {
  let t = 0;
  while (t < seconds) {
    if (inc.dead || (p && p.dirty)) return;
    t += (yield) || 0.016;
  }
}

/** True when this person must drop the event: it was ended, or a real change of state is waiting for the end of a trip. */
function incStop(p, inc) {
  if (inc.dead) return true;
  if (p.dirty) { p.dirty = false; return true; }
  return false;
}

function incAct(p, kind) {
  p.act = kind;
}

/** Called when a participant's behaviour ends for any reason (end, real state change, cut). */
function incLetGo(inc, p) {
  const i = inc.parts.indexOf(p);
  if (i >= 0) inc.parts.splice(i, 1);
  p.incOut = false;
  p.prop = null;
  if (p.pose !== 'walk') p.pose = p.seated ? 'sit' : 'stand';
  for (let k = inc.say.length - 1; k >= 0; k--) if (inc.say[k].p === p) inc.say.splice(k, 1);
  for (let k = inc.marks.length - 1; k >= 0; k--) if (inc.marks[k].p === p) inc.marks.splice(k, 1);
}

function* incPerson(inc, p, body) {
  try {
    yield* body(p, inc);
  } finally {
    incLetGo(inc, p);
  }
}

/** Gives a free person a behaviour of the event; false when the person cannot be taken now. */
function incAssign(inc, p, body) {
  if (!incFree(p, inc.fl) || inc.parts.indexOf(p) >= 0) return false;
  if (!personAssign(p, incPerson(inc, p, body))) return false;
  inc.parts.push(p);
  return true;
}

/** A bubble over somebody (a person, or an actor with x, y, floor, visible, tz). */
function incSay(inc, who, text, seconds) {
  for (let i = inc.say.length - 1; i >= 0; i--) if (inc.say[i].p === who) inc.say.splice(i, 1);
  const lines = wrapText(text, 96);
  let w = 0;
  for (let i = 0; i < lines.length; i++) w = Math.max(w, textWidth(lines[i]));
  inc.say.push({ p: who, lines, w: Math.max(20, w + 8), h: lines.length * 11 + 4, until: inc.t + seconds });
  if (who.floor === inc.fl) incSound('pop', inc.fl, who.x, 0.5);
}

function incMark(inc, p, seconds) {
  inc.marks.push({ p, until: inc.t + seconds });
}

/** Walks an actor (not a person) along px points; the actor has x, y, dir, face, t, dr. */
function* incActorWalk(a, points, speed) {
  let dt = 0.016;
  for (let i = 0; i < points.length; i++) {
    for (;;) {
      const dx = points[i][0] - a.x, dy = points[i][1] - a.y, d = Math.hypot(dx, dy), step = speed * dt;
      a.t += dt;
      if (d > 0.001) {
        if (Math.abs(dx) > Math.abs(dy)) { a.dir = dx > 0 ? 'right' : 'left'; a.face = dx > 0 ? 1 : -1; } else a.dir = dy > 0 ? 'down' : 'up';
      }
      if (d <= step) { a.x = points[i][0]; a.y = points[i][1]; a.dr.sy = a.y; break; }
      a.x += (dx / d) * step; a.y += (dy / d) * step; a.dr.sy = a.y;
      dt = (yield) || 0.016;
    }
    dt = (yield) || 0.016;
  }
}

function incRoute(plan, from, to) {
  // from and to are Spots ({ x, y }) or ring cells ({ cx, cy })
  const fx = from.cx !== undefined ? from.cx : from.x, fy = from.cy !== undefined ? from.cy : from.y;
  const tx = to.cx !== undefined ? to.cx : to.x, ty = to.cy !== undefined ? to.cy : to.y;
  const cells = findPath(plan, fx, fy, tx, ty);
  if (!cells) return [[tx * 8 + 4, ty * 8 + 7]];
  return cells.map((c) => [c[0] * 8 + 4, c[1] * 8 + 7]);
}

function* incTo(obj, key, to, rate) {
  for (;;) {
    const dt = (yield) || 0.016, v = obj[key], s = rate * dt;
    obj[key] = Math.abs(to - v) <= s ? to : v + Math.sign(to - v) * s;
    if (obj[key] === to) return;
  }
}

/* ------------------------------ evacuation (the fire alarm) ------------------------------ */

function* incEvacuee(p, inc) {
  inc.evac++;
  incAct(p, 'walk');
  yield* incSleep(inc, p, 0.2 + rnd(0, 1.8));
  if (incStop(p, inc) || inc.back) return;
  const ground = FLOORS[0];
  if (p.floor !== ground) {
    yield* personTravel(p, ground, 'stairs');
    if (incStop(p, inc) || inc.back) return;
  }
  const g = p.floor, plan = g.plan, s = plan.spots.entry[0], d = plan.door;
  if (s && d) {
    yield* personWalkTo(p, s.x, s.y);
    if (incStop(p, inc) || inc.back) return;
    openDoor(g, 'entry', 2);
    incSound('door', g, d.x + 16, 0.5);
    const slot = incSlot(inc.slot++, d.x + 16, plan.width);
    yield* personStepTo(p, d.x + 16, d.y + 9, 26);
    yield* personStepTo(p, slot.x, slot.y, 26);
    p.cx = s.x;
    p.cy = s.y;
    p.dir = 'up';
    p.pose = 'stand';
  }
  p.incOut = true;
  inc.outside++;
  incAct(p, 'rail');
  while (!inc.back && !incStop(p, inc)) yield;
}

function incRecruit(inc) {
  const list = peopleOnFloor(inc.fl);
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (inc.parts.indexOf(p) < 0 && incFree(p, inc.fl)) incAssign(inc, p, incEvacuee);
  }
}

function* incArsonist(p, inc) {
  const bin = inc.bin;
  try {
    incAct(p, 'walk');
    incMark(inc, p, 3.4);
    incSay(inc, p, 'Ras le bol !', 3.2);
    yield* incSleep(inc, p, 2.4);
    if (incStop(p, inc)) return;
    p.prop = 'paper';
    yield* personWalkTo(p, bin.stand.cx, bin.stand.cy);
    if (incStop(p, inc)) return;
    p.dir = incFacing(bin.stand.cx, bin.stand.cy, bin.cx, bin.cy);
    p.pose = 'stand';
    yield* incSleep(inc, p, 0.5);
    if (incStop(p, inc)) return;
    incThrow(inc, p);
    p.prop = null;
    incSay(inc, p, 'Tiens !', 1.4);
    yield* incSleep(inc, p, 1.2);
  } finally {
    if (!inc.thrown) inc.culpritGone = true;
  }
  if (incStop(p, inc)) return;
  yield* incEvacuee(p, inc);
}

function incThrow(inc, p) {
  inc.thrown = true;
  const b = inc.bin;
  for (let i = 0; i < 6; i++) {
    inc.flying.push({ x0: p.x + 4, y0: p.y - 10, x1: b.x + rnd(-2, 2), y1: b.y - 11, t0: inc.t + i * 0.06, dur: 0.75, lift: rnd(10, 18), kind: i % 3, burn: true });
  }
  incSound('paper', inc.fl, p.x, 0.7);
}

/** The cleaner with the extinguisher: comes in by the lift doorway, goes to the bin, puts the fire out. */
function incSendExtinguisher(inc) {
  const b = inc.bin, fl = inc.fl;
  const face = b.x >= b.stand.cx * 8 + 4 ? 1 : -1;
  const stop = { cx: b.stand.cx, cy: b.stand.cy, kind: 'ext', seconds: 3.4, face };
  inc.crew = janitorsErrand(fl, [stop], {
    onStart() { incSound('hiss', fl, b.x, 0.8); },
    onWork(st, k, dt, j) {
      inc.fire = Math.max(0, 1 - k * 1.15);
      const nx = j.x + face * 9, ny = j.y - 11;
      if (!REDUCED || rnd(0, 1) < 0.3) emitParticle(fl.index, PART.puff, nx, ny, ((b.x - nx) / 0.45) * 0.9 + rnd(-4, 4), ((b.y - 12 - ny) / 0.45) * 0.9 + rnd(-4, 4), 0.45);
    },
    onDone() { inc.fire = 0; inc.ashes = true; },
  });
}

function* incFireDirector(inc) {
  const fl = inc.fl;
  if (!incAssign(inc, inc.culprit, incArsonist)) inc.culpritGone = true;
  let t = 0, tries = 0;
  while (!inc.thrown && t < 70) {
    t += (yield) || 0.016;
    if (!inc.culpritGone) continue;
    // The angry one was taken back by its real life (a state change wins): the nearest other person at rest takes over.
    const next = incNearRest(incRestList(fl, [inc.culprit]), inc.bin.x, inc.bin.y)[0];
    if (!next || ++tries > 3) return;
    inc.culprit = next;
    inc.culpritGone = false;
    if (!incAssign(inc, next, incArsonist)) inc.culpritGone = true;
  }
  if (!inc.thrown) return;
  INC.lastFire = INC.clock;
  inc.phase = 'ignite';
  yield* incSleepDir(0.9);
  inc.fire = 0.01;
  inc.flying.length = 0;
  yield* incTo(inc, 'fire', 1, 0.6);
  inc.phase = 'evac';
  inc.alarm = true;
  incBanner('Alarme incendie : évacuation de l’étage');
  const at = inc.t;
  let sent = false, scan = 0;
  for (;;) {
    const dt = (yield) || 0.016;
    scan += dt;
    if (scan >= 1 || inc.t - at < dt * 2) { scan = 0; incRecruit(inc); }
    const since = inc.t - at;
    if (!sent && since > 3.5) { sent = true; incSendExtinguisher(inc); if (!inc.crew) inc.noCrew = true; }
    if (inc.noCrew && inc.fire > 0) inc.fire = Math.max(0, inc.fire - dt * 0.08);
    if (inc.fire > 0 && since > 60) inc.fire = Math.max(0, inc.fire - dt * 0.3);
    if (inc.fire === 0 && !inc.ashes) inc.ashes = true;
    if (inc.fire > 0) continue;
    let allOut = inc.parts.length > 0;
    for (let i = 0; i < inc.parts.length; i++) if (!inc.parts[i].incOut) allOut = false;
    if ((allOut && since > INC_EVAC_MIN) || since > INC_EVAC_MAX) break;
  }
  yield* incSleepDir(4);
  inc.phase = 'back';
  inc.alarm = false;
  inc.back = true;
  incBanner('Fin d’alerte : chacun remonte');
  yield* incSleepDir(5);
}

/* The director sleeps through the same clock as the event: no abort check needed, the event is ended from outside. */
function* incSleepDir(seconds) {
  let t = 0;
  while (t < seconds) t += (yield) || 0.016;
}

/* ------------------------------ coffee ------------------------------ */

function* incClumsy(p, inc) {
  const plan = inc.fl.plan, spots = plan.spots.coffee;
  let s = spots[0];
  for (let i = 0; i < spots.length; i++) if (!spots[i].by) { s = spots[i]; break; }
  incAct(p, 'coffee');
  yield* personWalkTo(p, s.x, s.y);
  if (incStop(p, inc)) return;
  p.dir = s.f || 'up';
  p.pose = 'hold';
  yield* incSleep(inc, p, 0.7);
  inc.fl.fx.coffee = 3.2;
  for (let i = 0; i < 4 && !incStop(p, inc); i++) {
    if (!REDUCED) emitParticle(inc.fl.index, PART.steam, s.x * 8 + 4 + rnd(-3, 3), s.y * 8 - 6, 0, -8, 1.2);
    yield* incSleep(inc, p, 0.7);
  }
  if (incStop(p, inc)) return;
  p.prop = 'cup';
  yield* incSleep(inc, p, 1.2);
  if (incStop(p, inc)) return;
  const near = incNeighbours(plan, p.cx, p.cy);
  inc.puddle = { x: Math.round(p.x + 2), y: Math.round(p.y + 1), cx: p.cx, cy: p.cy, r: 0.1, grow: true };
  inc.items.push({ sy: inc.puddle.y - 3, draw: (g) => incDrawPuddle(g, inc.puddle) });
  p.prop = null;
  p.dir = 'down';
  incSay(inc, p, 'Oups !', 2.4);
  incSound('splat', inc.fl, p.x, 0.8);
  inc.spilled = true;
  yield* incSleep(inc, p, 1.6);
  if (incStop(p, inc)) return;
  if (near.length) {
    const a = near[near.length - 1];
    inc.aside = a;
    yield* personWalkTo(p, a.cx, a.cy);
    if (incStop(p, inc)) return;
    p.dir = incFacing(a.cx, a.cy, inc.puddle.cx, inc.puddle.cy);
  }
  incSay(inc, p, 'Pff...', 1.8);
  while (inc.puddle && !incStop(p, inc)) yield;
}

function incSendMop(inc) {
  const pd = inc.puddle, plan = inc.fl.plan;
  const cells = incNeighbours(plan, pd.cx, pd.cy, inc.aside);
  const c = cells[0] || { cx: pd.cx, cy: pd.cy };
  const stop = { cx: c.cx, cy: c.cy, kind: 'mop', seconds: 3.6, face: pd.x >= c.cx * 8 + 4 ? 1 : -1 };
  inc.crew = janitorsErrand(inc.fl, [stop], {
    onStart() { incSound('step', inc.fl, pd.x, 0.5); },
    onWork(st, k) { pd.grow = false; pd.r = Math.max(0.05, 1 - k); },
    onDone() { inc.puddle = null; inc.items.length = 0; },
  });
  if (!inc.crew) inc.noCrew = true;
}

function* incCoffeeDirector(inc) {
  const rest = incRestList(inc.fl);
  const who = rest.length ? pick(rest) : null;
  if (!who || !incAssign(inc, who, incClumsy)) return;
  let t = 0;
  while (!inc.spilled && t < 70) {
    t += (yield) || 0.016;
    if (!inc.parts.length) return;
  }
  if (!inc.spilled) return;
  inc.phase = 'spill';
  yield* incSleepDir(2.4);
  inc.phase = 'mop';
  incSendMop(inc);
  t = 0;
  while (inc.puddle && t < 60) {
    const dt = (yield) || 0.016;
    t += dt;
    if (inc.noCrew && inc.puddle) { inc.puddle.r -= dt * 0.12; if (inc.puddle.r <= 0.05) { inc.puddle = null; inc.items.length = 0; } }
  }
  inc.puddle = null;
  inc.items.length = 0;
  yield* incSleepDir(1.2);
}

/* ------------------------------ printer fit ------------------------------ */

function* incPicker(p, inc) {
  const plan = inc.fl.plan, s = plan.spots.printer[0];
  incAct(p, 'printer');
  yield* personWalkTo(p, s.x, s.y);
  if (incStop(p, inc)) return;
  p.dir = 'up';
  p.pose = 'stand';
  while (inc.bursts < 4 && !incStop(p, inc)) yield;
  if (incStop(p, inc)) return;
  yield* incSleep(inc, p, 0.8);
  let first = true;
  while (inc.sheets.length && !incStop(p, inc)) {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < inc.sheets.length; i++) {
      const d = Math.abs(inc.sheets[i].cx - p.cx) + Math.abs(inc.sheets[i].cy - p.cy);
      if (d < bd) { bd = d; bi = i; }
    }
    const sh = inc.sheets[bi];
    yield* personWalkTo(p, sh.cx, sh.cy);
    if (incStop(p, inc)) return;
    p.pose = 'hold';
    if (first) { first = false; incSay(inc, p, 'Pff, encore !', 2.4); }
    yield* incSleep(inc, p, 0.7);
    const k = inc.sheets.indexOf(sh);
    if (k >= 0) {
      inc.sheets.splice(k, 1);
      const j = inc.items.indexOf(sh.dr);
      if (j >= 0) inc.items.splice(j, 1);
    }
    incSound('paper', inc.fl, p.x, 0.5);
    p.pose = 'stand';
  }
  if (incStop(p, inc)) return;
  p.prop = 'paper';
  p.pose = 'read';
  p.dir = 'down';
  yield* incSleep(inc, p, 1.8);
  inc.picked = true;
}

function incLandSheet(inc, i) {
  const plan = inc.fl.plan, s = plan.spots.printer[0];
  for (let tries = 0; tries < 20; tries++) {
    const cx = s.x + Math.floor(rnd(-4, 5)), cy = s.y + Math.floor(rnd(0, 4));
    if (!incFreeCell(plan, cx, cy)) continue;
    let near = false;
    for (let k = 0; k < inc.sheets.length; k++) if (inc.sheets[k].cx === cx && inc.sheets[k].cy === cy) near = true;
    if (near) continue;
    const x = cx * 8 + 4 + Math.round(rnd(-2, 2)), y = cy * 8 + 6;
    const sh = { cx, cy, x, y, dr: null };
    sh.dr = { sy: y, draw: (g) => incDrawSheets(g, sh) };
    inc.sheets.push(sh);
    inc.items.push(sh.dr);
    return sh;
  }
  return null;
}

function incBurst(inc) {
  const f = incFurniture(inc.fl.plan, 'printer')[0], px = f.x * 8;
  inc.fl.fx.print = 1.4;
  for (let i = 0; i < 2; i++) {
    const sh = incLandSheet(inc, i);
    if (!sh) continue;
    inc.flying.push({ x0: px + 12 + rnd(-3, 3), y0: 22, x1: sh.x, y1: sh.y - 2, t0: inc.t + i * 0.1, dur: 0.7, lift: rnd(14, 26), kind: i % 3, burn: false, sheet: sh, hidden: true });
    sh.dr.hidden = true;
  }
  incSound('paper', inc.fl, px + 12, 0.8);
  if (!REDUCED) for (let i = 0; i < 3; i++) emitParticle(inc.fl.index, PART.spark, px + 17, 22, rnd(-14, 14), -rnd(6, 16), 0.5);
  inc.bursts++;
}

function* incPrinterDirector(inc) {
  const rest = incRestList(inc.fl);
  const who = rest.length ? pick(rest) : null;
  if (!who || !incAssign(inc, who, incPicker)) return;
  inc.led = true;
  inc.phase = 'fit';
  for (let i = 0; i < 4; i++) {
    yield* incSleepDir(0.8);
    incBurst(inc);
  }
  inc.led = false;
  inc.phase = 'pick';
  let t = 0;
  while (!inc.picked && inc.parts.length && t < 90) t += (yield) || 0.016;
  yield* incSleepDir(1.2);
}

/* ------------------------------ birthday ------------------------------ */

function* incGuest(p, inc, spot, hold) {
  incAct(p, 'chat');
  yield* personWalkTo(p, spot.cx, spot.cy);
  if (incStop(p, inc)) return;
  p.dir = spot.f;
  p.pose = 'stand';
  p.incOut = true;
  while (!inc.over && !incStop(p, inc)) {
    p.dir = spot.f;
    yield;
  }
}

function incTable(inc) {
  const tables = incFurniture(inc.fl.plan, 'table');
  return tables[Math.floor(tables.length / 2)];
}

function* incBirthdayDirector(inc) {
  const plan = inc.fl.plan, tb = incTable(inc), tx = tb.x * 8 + 8, ty = tb.y * 8 + 4;
  const rest = incRestList(inc.fl);
  const n = Math.min(rest.length, 3 + Math.floor(rnd(0, 3)));
  const ring = incRing(plan, tb, n);
  const guests = [];
  for (let i = 0; i < ring.length && i < rest.length; i++) {
    const p = rest[i];
    if (incAssign(inc, p, (q, e) => incGuest(q, e, ring[i]))) guests.push(p);
  }
  if (!guests.length) return;
  inc.cake = { x: tx + 12, y: ty + 4 };
  inc.items.push({ sy: ty + 6, draw: (g, T) => incDrawCake(g, inc, T) });
  incSound('ding', inc.fl, tx + 12, 0.6);
  inc.phase = 'gather';
  let t = 0;
  for (;;) {
    t += (yield) || 0.016;
    let all = inc.parts.length > 0;
    for (let i = 0; i < inc.parts.length; i++) if (!inc.parts[i].incOut) all = false;
    if (all || t > 50 || !inc.parts.length) break;
  }
  if (!inc.parts.length) return;
  inc.phase = 'party';
  inc.lit = true;
  incSound('party', inc.fl, tx + 12, 0.8);
  if (!REDUCED) for (let i = 0; i < 8; i++) emitParticle(inc.fl.index, PART.spark, tx + 12 + rnd(-6, 6), ty, rnd(-18, 18), -rnd(14, 30), 0.9);
  const lines = ['Joyeux anniversaire !', 'Bon anniversaire !', 'Hip hip hip !', 'Un discours !'];
  for (let i = 0; i < inc.parts.length && i < lines.length; i++) {
    incSay(inc, inc.parts[i], lines[i], 2.6);
    yield* incSleepDir(0.7);
  }
  yield* incSleepDir(5);
  if (inc.parts.length) incSay(inc, inc.parts[0], 'Merci à tous !', 2);
  yield* incSleepDir(2.4);
  inc.lit = false;
  inc.over = true;
  inc.cake = null;
  inc.items.length = 0;
  yield* incSleepDir(0.4);
}

/* ------------------------------ pizza delivery ------------------------------ */

function* incPizzaDirector(inc) {
  const fl = inc.fl, plan = fl.plan, tb = incTable(inc), tx = tb.x * 8 + 8, ty = tb.y * 8 + 4;
  const lift = plan.spots.lift[0];
  if (!lift) return;
  const ring = incRing(plan, tb, 8);
  if (!ring.length) return;
  let best = ring[0];
  for (let i = 0; i < ring.length; i++) if (ring[i].cx > best.cx) best = ring[i];
  const a = { x: plan.width + 4, y: lift.y * 8 + 7, dir: 'left', face: -1, t: 0, floor: fl, visible: true, tz: null, dr: null, carry: true };
  a.dr = { sy: a.y, draw: (g, T) => incDrawCourier(g, a, T) };
  inc.courier = a;
  inc.items.push(a.dr);
  inc.phase = 'deliver';
  incSound('ding', fl, plan.width, 0.7);
  yield* incActorWalk(a, [[lift.x * 8 + 4, a.y]].concat(incRoute(plan, lift, best)), 30);
  a.dir = incFacing(best.cx, best.cy, tx / 8, ty / 8);
  a.face = a.dir === 'left' ? -1 : 1;
  yield* incSleepDir(0.6);
  a.carry = false;
  inc.boxes = true;
  incSound('paper', fl, tx, 0.6);
  incSay(inc, a, 'Livraison !', 2.2);
  const rest = incRestList(fl);
  const ring2 = incRing(plan, tb, 6);
  let k = 0;
  for (let i = 0; i < rest.length && k < 2 && k < ring2.length; i++) {
    const spot = ring2[(k * 3 + 1) % ring2.length];
    if (incAssign(inc, rest[i], (q, e) => incGuest(q, e, spot))) k++;
  }
  yield* incSleepDir(1.4);
  yield* incActorWalk(a, incRoute(plan, best, lift).concat([[plan.width + 4, a.y]]), 30);
  const idx = inc.items.indexOf(a.dr);
  if (idx >= 0) inc.items.splice(idx, 1);
  inc.courier = null;
  inc.phase = 'eat';
  let t = 0;
  while (t < 14) {
    t += (yield) || 0.016;
    if (inc.parts.length) {
      let all = true;
      for (let i = 0; i < inc.parts.length; i++) if (!inc.parts[i].incOut) all = false;
      if (all && !inc.said) {
        inc.said = true;
        incSay(inc, inc.parts[0], 'Des pizzas !', 2.2);
        if (inc.parts[1]) incSay(inc, inc.parts[1], 'Miam !', 2);
      }
    }
  }
  inc.over = true;
  inc.boxes = false;
  yield* incSleepDir(0.4);
}

/* ------------------------------ pigeon ------------------------------ */

function* incWatcher(p, inc, spot) {
  incAct(p, 'window');
  yield* personWalkTo(p, spot.cx, spot.cy);
  if (incStop(p, inc)) return;
  p.dir = 'up';
  p.pose = 'stand';
  p.incOut = true;
  while (!inc.over && !incStop(p, inc)) yield;
}

function* incPigeonDirector(inc) {
  const plan = inc.fl.plan, wins = plan.spots.window, s = wins[Math.floor(rnd(0, wins.length))];
  const rest = incRestList(inc.fl);
  const who = rest.length ? pick(rest) : null;
  if (!who) return;
  const gx = s.x * 8 + 4;                       // centre of the glass of that window
  const pg = { x: gx + 40, y: 4, ledge: 13, glass: { x: s.x * 8 - 8, y: 3, w: 24, h: 10 }, state: 'in', t: 0, flap: 0 };
  inc.pigeon = pg;
  inc.items.push({ sy: 5, draw: (g, T) => incDrawPigeon(g, inc, pg, T) });
  inc.phase = 'land';
  incSound('flap', inc.fl, gx, 0.5);
  // lands on the ledge
  while (pg.x > gx) { const dt = (yield) || 0.016; pg.t += dt; pg.x = Math.max(gx, pg.x - 46 * dt); pg.y = pg.ledge - Math.max(0, (pg.x - gx) * 0.2); }
  pg.state = 'sit';
  pg.y = pg.ledge;
  incSound('coo', inc.fl, gx, 0.6);
  yield* incSleepDir(1.2);
  // somebody comes: left or right of the window, so that the glass stays in view
  const cells = [{ cx: s.x + 3, cy: s.y }, { cx: s.x - 3, cy: s.y }, { cx: s.x + 4, cy: s.y + 1 }, { cx: s.x - 4, cy: s.y + 1 }];
  let spot = null;
  for (let i = 0; i < cells.length && !spot; i++) if (incFreeCell(plan, cells[i].cx, cells[i].cy)) spot = cells[i];
  if (!spot || !incAssign(inc, who, (q, e) => incWatcher(q, e, spot))) { pg.state = 'out'; return; }
  incSay(inc, who, 'Un pigeon !', 2.2);
  inc.phase = 'approach';
  let t = 0;
  while (!who.incOut && inc.parts.length && t < 40) t += (yield) || 0.016;
  if (inc.parts.length) incSay(inc, who, 'Pschiit !', 1.6);
  yield* incSleepDir(0.5);
  // flies off
  pg.state = 'fly';
  incSound('flap', inc.fl, gx, 0.7);
  while (pg.state === 'fly') {
    const dt = (yield) || 0.016;
    pg.t += dt;
    pg.x += (pg.x >= gx ? 38 : -38) * dt;
    pg.y -= 44 * dt;
    if (pg.y < pg.glass.y - 9) pg.state = 'out';
  }
  inc.items.length = 0;
  inc.over = true;
  yield* incSleepDir(1);
}

/* ------------------------------ the event in progress ------------------------------ */

function incSetup(kind, fl, forced) {
  const inc = incNew(kind, fl, forced);
  const plan = fl.plan;
  if (kind === 'fire') {
    const rest = incRestList(fl);
    if (!rest.length) return null;
    const cell = incBinCell(plan, incOccupied(fl));
    if (!cell) return null;
    // The angry one is a person at rest near the bin (one of the two nearest): the fire starts within seconds.
    inc.culprit = pick(incNearRest(rest, cell.cx * 8, cell.cy * 8).slice(0, 2));
    inc.bin = { cx: cell.cx, cy: cell.cy, x: cell.cx * 8 + 4, y: cell.cy * 8 + 7, stand: cell.stand };
    inc.binIdx = cell.cy * plan.cols + cell.cx;
    plan.blocked[inc.binIdx] = 1;
    inc.items.push({ sy: inc.bin.y, draw: (g) => incDrawBin(g, inc) });
    inc.items.push({ sy: inc.bin.y + 1, draw: (g, T) => incDrawFlames(g, inc, T) });
    inc.co = incFireDirector(inc);
  } else if (kind === 'coffee') inc.co = incCoffeeDirector(inc);
  else if (kind === 'printer') inc.co = incPrinterDirector(inc);
  else if (kind === 'birthday') inc.co = incBirthdayDirector(inc);
  else if (kind === 'pizza') inc.co = incPizzaDirector(inc);
  else if (kind === 'pigeon') inc.co = incPigeonDirector(inc);
  else return null;
  return inc;
}

function incStart(kind, fl, forced) {
  const inc = incSetup(kind, fl, forced);
  if (!inc) return null;
  INC.cur = inc;
  return inc;
}

/** Ends an event for good, whatever it was doing: nothing is left on the screen, everybody takes up their own life again. */
function incEnd(inc) {
  if (inc.dead) return;
  inc.dead = true;
  if (inc.co) { try { inc.co.return(); } catch (e) { /* running */ } inc.co = null; }
  incBanner(null);
  if (inc.binIdx >= 0) { inc.plan.blocked[inc.binIdx] = 0; inc.binIdx = -1; }
  if (inc.crew && typeof janitorsErrandAbort === 'function') janitorsErrandAbort(inc.crew);
  inc.crew = null;
  const parts = inc.parts.slice();
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p.gone && p.trip === 0) personCancel(p);   // a person on a trip ends on its own: incStop sees inc.dead
    if (inc.parts.indexOf(p) >= 0) incLetGo(inc, p);
  }
  inc.parts.length = 0;
  inc.items.length = 0;
  inc.say.length = 0;
  inc.marks.length = 0;
  inc.sheets.length = 0;
  inc.flying.length = 0;
  inc.alarm = false;
  inc.fire = 0;
  inc.puddle = null;
  inc.cake = null;
  inc.pigeon = null;
  inc.courier = null;
  if (INC.cur === inc) INC.cur = null;
  INC.timer = incGap(rnd(0, 1));
}

/** Plays an event now (the demo, the tests, the « Provoquer » list). Returns { ok: true, kind } or { ok: false, why, text }. */
function incidentsTrigger(kind) {
  incLoad();
  const no = (why) => ({ ok: false, why, text: INC_REASONS[why] });
  if (INC_KINDS.indexOf(kind) < 0) return no('unknown');
  if (!INC.on) return no('off');
  if (INC.cur) return no('busy');
  const floors = incFloors();
  if (!floors.length) return no('nofloor');
  let why = 'people';
  for (let i = 0; i < floors.length; i++) {
    const fl = floors[i];
    if (!incEligible(kind, incContext(fl, true, kind === 'fire'))) continue;
    if (incStart(kind, fl, true)) return { ok: true, kind };
    why = 'place';
  }
  return no(why);
}

/** What the tests and the captures may read: a plain copy. */
function incidentsState() {
  const c = INC.cur;
  return {
    on: INC.on, timer: Math.round(INC.timer), kind: c ? c.kind : null, phase: c ? c.phase : null, floor: c ? c.fl.index : null,
    parts: c ? c.parts.length : 0, outside: c ? c.outside : 0, alarm: c ? c.alarm : false, fire: c ? c.fire : 0, t: c ? c.t : 0,
  };
}

/** Is the floor of the event still in view (the ground floor too, during the evacuation)? */
function incWatched(inc) {
  if (inc.fl.tier === 0) return true;
  return inc.kind === 'fire' && FLOORS[0] && FLOORS[0].tier === 0;
}

function incAlive(inc) {
  return FLOORS.indexOf(inc.fl) >= 0 && !inc.fl.ghost && !inc.fl.build && inc.fl.plan === inc.plan;
}

function incEffects(inc, dt) {
  const fl = inc.fl;
  if (inc.alarm) {
    inc.beep -= dt;
    if (inc.beep <= 0) { inc.beep = 0.6; incSound('alarm', fl, fl.plan.width / 2, 0.5); }
  }
  if (inc.bin && inc.fire > 0.05) {
    const b = inc.bin, rate = (REDUCED ? 0.25 : 1) * dt * 14 * inc.fire;
    if (rnd(0, 1) < rate) emitParticle(fl.index, PART.smoke, b.x + rnd(-2, 2), b.y - 12, rnd(-3, 5), -rnd(8, 14), rnd(1.4, 2.4));
    if (!REDUCED && rnd(0, 1) < dt * 3 * inc.fire) emitParticle(fl.index, PART.spark, b.x + rnd(-3, 3), b.y - 13, rnd(-10, 10), -rnd(10, 22), 0.6);
  }
  for (let i = inc.say.length - 1; i >= 0; i--) if (inc.say[i].until <= inc.t) inc.say.splice(i, 1);
  for (let i = inc.marks.length - 1; i >= 0; i--) if (inc.marks[i].until <= inc.t) inc.marks.splice(i, 1);
  for (let i = inc.flying.length - 1; i >= 0; i--) {
    const f = inc.flying[i];
    if (inc.t >= f.t0 + f.dur) {
      if (f.sheet) f.sheet.dr.hidden = false;
      inc.flying.splice(i, 1);
    }
  }
  if (inc.puddle && inc.puddle.grow) inc.puddle.r = Math.min(1, inc.puddle.r + dt * 1.2);
  if (inc.puddle && inc.puddle.r >= 1) inc.puddle.grow = false;
}

/**
 * Advances the planner and the event in progress. Called by boot.js after tickPeople. Draws an event every 4 to 9 minutes when the
 * setting is on and a floor in view can play one; cuts the event when the setting goes off or the floor leaves the view.
 */
function incidentsTick(dt) {
  incLoad();
  INC.clock += dt;
  const inc = INC.cur;
  if (inc) {
    if (!INC.on || !incAlive(inc)) { incEnd(inc); return; }
    inc.outT = incWatched(inc) ? 0 : inc.outT + dt;
    if (inc.outT > INC_OUT_GRACE) { incEnd(inc); return; }
    inc.t += dt;
    let done = true;
    try { done = inc.co.next(dt).done; } catch (e) { console.error('incident ' + inc.kind, e); }
    if (done) { incEnd(inc); return; }
    incEffects(inc, dt);
    return;
  }
  if (!INC.on) return;
  INC.timer -= dt;
  if (INC.timer > 0) return;
  INC.timer = INC_RETRY;
  const floors = incFloors();
  for (let i = 0; i < floors.length; i++) {
    const fl = floors[i], ctx = incContext(fl, false, true), ok = [];
    for (let k = 0; k < INC_KINDS.length; k++) if (incEligible(INC_KINDS[k], ctx)) ok.push(INC_KINDS[k]);
    const kind = incChoose(ok, rnd(0, 1));
    if (kind && incStart(kind, fl, false)) return;
  }
}

/* ------------------------------ drawing ------------------------------ */

function incEllipse(g, cx, cy, rx, ry, colour) {
  for (let y = -ry; y <= ry; y++) {
    const w = Math.round(rx * Math.sqrt(1 - (y * y) / (ry * ry + 0.5)));
    rect(g, cx - w, cy + y, w * 2 + 1, 1, colour);
  }
}

function incDrawBin(g, inc) {
  const b = inc.bin, x = b.x - 4, y = b.y;
  g.globalAlpha = 0.25; rect(g, x + 1, y - 1, 9, 2, 'ink'); g.globalAlpha = 1;
  rect(g, x, y - 10, 8, 10, 'steel'); rect(g, x + 1, y - 9, 1, 8, 'steelL'); rect(g, x + 7, y - 10, 1, 10, 'steelD');
  rect(g, x, y - 11, 8, 2, 'steelL'); rect(g, x + 1, y - 11, 6, 1, 'ink'); rect(g, x, y - 5, 8, 1, 'steelD');
  if (inc.ashes) rect(g, x + 2, y - 12, 4, 1, 'concD');
}

function incDrawFlames(g, inc, T) {
  const k = inc.fire;
  if (k <= 0.02) return;
  const x = inc.bin.x, y = inc.bin.y - 11, t = REDUCED ? 0 : T;
  g.globalAlpha = 0.16 * k; rect(g, x - 12, y - 14, 24, 20, 'lamp'); g.globalAlpha = 1;
  for (let i = 0; i < 5; i++) {
    const fx = x - 5 + i * 2;
    const h = Math.max(1, Math.round((3 + (Math.sin(t * 11 + i * 1.9) + 1) * 3 + (i === 2 ? 4 : 0)) * k));
    rect(g, fx, y - h, 2, h, 'red');
    rect(g, fx, y - Math.max(1, Math.round(h * 0.65)), 2, Math.max(1, Math.round(h * 0.65)), 'lamp');
    if (h > 5) rect(g, fx, y - Math.max(1, Math.round(h * 0.35)), 2, Math.max(1, Math.round(h * 0.3)), 'lampHi');
  }
}

function incDrawPuddle(g, p) {
  const rx = Math.max(1, Math.round(9 * p.r)), ry = Math.max(1, Math.round(3 * p.r));
  incEllipse(g, p.x, p.y, rx, ry, 'woodD');
  if (rx > 3) incEllipse(g, p.x - 1, p.y - 1, Math.max(1, rx - 3), Math.max(1, ry - 1), 'wood');
  if (p.r > 0.5) rect(g, p.x + rx - 3, p.y - 2, 3, 2, 'white');
}

function incDrawSheets(g, sh) {
  if (sh.dr.hidden) return;
  rect(g, sh.x - 4, sh.y - 3, 6, 4, 'steelL'); rect(g, sh.x - 3, sh.y - 3, 5, 3, 'white');
  rect(g, sh.x - 1, sh.y - 4, 6, 4, 'steelL'); rect(g, sh.x, sh.y - 4, 5, 3, 'white'); rect(g, sh.x + 1, sh.y - 3, 3, 1, 'steel');
}

function incDrawCake(g, inc, T) {
  const c = inc.cake;
  if (!c) return;
  rect(g, c.x - 5, c.y - 4, 11, 5, 'ink'); rect(g, c.x - 4, c.y - 3, 9, 3, 'white'); rect(g, c.x - 4, c.y - 5, 9, 2, 'lampHi');
  rect(g, c.x - 4, c.y - 4, 9, 1, 'red'); rect(g, c.x, c.y - 8, 1, 3, 'steelL');
  if (inc.lit) rect(g, c.x, c.y - 10 + (REDUCED ? 0 : ((T * 6) | 0) % 2), 1, 2, 'lamp');
}

function incDrawCourier(g, a, T) {
  const x = Math.round(a.x), y = Math.round(a.y);
  rect(g, x - 4, y - 1, 9, 2, 'ink'); rect(g, x - 2, y + 1, 5, 1, 'ink');
  const base = a.dir === 'down' ? FRAME.down : a.dir === 'up' ? FRAME.up : FRAME.side;
  drawSprite(g, incSheet(), base + 1 + (((a.t * 9) | 0) % 4), x, y, a.dir === 'left');
  if (a.carry) {
    const bx = x + (a.face > 0 ? 2 : -9);
    for (let i = 0; i < 3; i++) {
      rect(g, bx, y - 17 - i * 3, 8, 4, 'ink'); rect(g, bx + 1, y - 16 - i * 3, 6, 2, 'woodL'); rect(g, bx + 3, y - 16 - i * 3, 2, 1, 'red');
    }
  }
}

let incCourierSheet = null;
function incSheet() {
  return incCourierSheet || (incCourierSheet = bakeSheet(INC_COURIER, null));
}

function incDrawBoxes(g, inc) {
  const tb = incTable(inc), tx = tb.x * 8 + 8, ty = tb.y * 8 + 4;
  for (let i = 0; i < 3; i++) { rect(g, tx + 2 + i * 7, ty + 1 - i, 8, 5, 'ink'); rect(g, tx + 3 + i * 7, ty + 2 - i, 6, 3, 'woodL'); rect(g, tx + 5 + i * 7, ty + 2 - i, 2, 1, 'red'); }
  rect(g, tx + 6, ty - 4, 10, 2, 'ink'); rect(g, tx + 7, ty - 3, 8, 1, 'lamp');
}

function incDrawPigeon(g, inc, pg, T) {
  if (pg.state === 'out') return;
  const gl = pg.glass;
  g.save();
  g.beginPath();
  g.rect(gl.x, gl.y, gl.w, gl.h);
  g.clip();
  const d = pg.x >= gl.x + gl.w / 2 ? -1 : 1;   // faces the window centre
  const r = (dx, dy, w, h, c) => rect(g, d > 0 ? pg.x + dx : pg.x - dx - w + 1, pg.y + dy, w, h, c);
  const flying = pg.state === 'in' || pg.state === 'fly';
  const up = flying && ((T * 12) | 0) % 2 === 0;
  r(-4, -5, 2, 2, 'steelD'); r(-3, -5, 7, 4, 'steelL'); r(-2, -4, 4, 2, 'steel');
  r(3, -8 + (pg.state === 'sit' && !REDUCED ? (((T * 2) | 0) % 2) : 0), 3, 3, 'steelL'); r(6, -7, 1, 1, 'lamp'); r(5, -8, 1, 1, 'ink');
  if (flying) r(-2, up ? -9 : -2, 3, 4, 'steel'); else { r(-1, -1, 1, 1, 'red'); r(1, -1, 1, 1, 'red'); }
  g.restore();
}

/** The sorted objects of the event for floor fl (janitors.js adds them to the list of the floor). Reused array. */
function incidentsDrawables(fl) {
  const list = incList;
  list.length = 0;
  const inc = INC.cur;
  if (!inc || inc.dead || inc.fl !== fl) return list;
  for (let i = 0; i < inc.items.length; i++) list.push(inc.items[i]);
  if (inc.boxes) { if (!inc.boxDr) inc.boxDr = { sy: 0, draw: (g) => incDrawBoxes(g, inc) }; inc.boxDr.sy = incTable(inc).y * 8 + 10; list.push(inc.boxDr); }
  return list;
}

function incDrawAlarm(g, fl, T) {
  const W = fl.plan.width, on = REDUCED || ((T * 2.2) | 0) % 2 === 0;
  g.globalAlpha = REDUCED ? 0.07 : 0.04 + 0.07 * (0.5 + 0.5 * Math.sin(T * 6));
  rect(g, 0, 16, W, 336, 'red');
  g.globalAlpha = 1;
  for (let i = 0; i < 5; i++) {
    const x = 12 + Math.round((i * (W - 40)) / 4);
    rect(g, x - 2, 0, 6, 2, 'ink'); rect(g, x - 1, 1, 4, 3, on ? 'red' : 'brick'); if (on) rect(g, x, 1, 1, 1, 'lampHi');
    if (on) { g.globalAlpha = 0.3; rect(g, x - 4, 4, 10, 3, 'red'); g.globalAlpha = 0.14; rect(g, x - 8, 5, 18, 6, 'red'); g.globalAlpha = 1; }
  }
}

function incDrawBubble(g, W, x, y, s) {
  const bx = clamp(Math.round(x - s.w / 2), 2, W - s.w - 2), by = Math.round(y - s.h);
  rect(g, bx + 1, by, s.w - 2, s.h, 'ink'); rect(g, bx, by + 1, s.w, s.h - 2, 'ink'); rect(g, bx + 1, by + 1, s.w - 2, s.h - 2, 'white');
  const tx = clamp(Math.round(x), bx + 3, bx + s.w - 4);
  rect(g, tx - 1, by + s.h, 3, 1, 'ink'); rect(g, tx, by + s.h + 1, 1, 1, 'ink'); rect(g, tx, by + s.h - 1, 1, 1, 'white');
  for (let i = 0; i < s.lines.length; i++) drawText(g, s.lines[i], bx + 4, by + 2 + i * 11, 'ink');
}

function incDrawMark(g, x, y, T) {
  const o = REDUCED ? 0 : ((T * 5) | 0) % 2;
  rect(g, x, y + o, 2, 1, 'red'); rect(g, x, y + o, 1, 2, 'red');
  rect(g, x + 4, y + o, 2, 1, 'red'); rect(g, x + 5, y + o, 1, 2, 'red');
  rect(g, x, y + 4 + o, 2, 1, 'red'); rect(g, x, y + 3 + o, 1, 2, 'red');
  rect(g, x + 4, y + 4 + o, 2, 1, 'red'); rect(g, x + 5, y + 3 + o, 1, 2, 'red');
}

/** The overlay of the event on floor fl, in plan px, after the particles (floor.js calls it): alarm lights, flying sheets, marks, bubbles. */
function drawIncidents(g, fl, T) {
  const inc = INC.cur;
  if (!inc || inc.dead || inc.fl !== fl) return;
  const W = fl.plan.width;
  if (inc.alarm) incDrawAlarm(g, fl, T);
  if (inc.led) { const on = REDUCED || ((T * 6) | 0) % 2 === 0, f = incFurniture(fl.plan, 'printer')[0]; if (f) rect(g, f.x * 8 + 17, 24, 3, 2, on ? 'red' : 'ink'); }
  for (let i = 0; i < inc.flying.length; i++) {
    const f = inc.flying[i], k = (inc.t - f.t0) / f.dur;
    if (k < 0 || k > 1) continue;
    const x = Math.round(f.x0 + (f.x1 - f.x0) * k), y = Math.round(f.y0 + (f.y1 - f.y0) * k - 4 * f.lift * k * (1 - k)), a = (f.kind + ((k * 8) | 0)) % 3;
    rect(g, x - 2, y - 1, a === 0 ? 5 : 4, a === 1 ? 4 : 3, 'white'); rect(g, x - 1, y, 2, 1, 'steelL');
  }
  for (let i = 0; i < inc.marks.length; i++) {
    const p = inc.marks[i].p;
    if (p.floor === fl && p.visible && !p.tz) incDrawMark(g, Math.round(p.x) + 4, Math.round(p.y) - 25, T);
  }
  for (let i = 0; i < inc.say.length; i++) {
    const s = inc.say[i], p = s.p;
    if (p.floor === fl && p.visible && !p.tz) incDrawBubble(g, W, p.x, p.y - 22, s);
  }
}
