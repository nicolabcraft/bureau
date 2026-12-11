/*
 * People of the pixel view: one Person per thread, kept in step with the OfficeState (syncPeople), moved by
 * generators (life of the office from actions.js, trips through the stair and lift towers), drawn with the
 * sheets of sprites.js. Lot L4, docs/vue-pixel.md 2.5. Shares one scope with the other web/pixel files: the
 * public names are those of the 2.5 block (PEOPLE, ACT_KINDS, syncPeople, setPersonState, tickPeople,
 * personById, peopleOnFloor, peopleInTowers, personAt, towerPersonAt, peopleDrawables, setWaitFilter,
 * setSelected, personAssign, personCancel, personWalkTo, personStepTo, personFaceTo, personVisitCell,
 * personTravel, personRideLift, personRideStairs) plus `personArrive` (talk.js, see its comment), `pplDraw` and `pplWaitFilter`, agreed with floor.js,
 * which draws the people of the towers and the waiting ones again under the dark veil of the wait filter, and, for moves.js
 * (docs/vue-pixel.md 2.19, a person taken in hand), `personDrawHeld` and `personRelocate`.
 * Everything else here is prefixed `ppl`. Declares only, nothing runs at load.
 *
 * Units. x, y: feet in plan px of person.floor; cx, cy: the cell of the last waypoint. In a tower (tz set,
 * visible false) wx is the plan x and wy the world y of the feet. A person at a desk has its feet at
 * desk.sit = (desk.x + 20, desk.y + 18), SOUTH of the desk and seen from behind (desk.facing 'up'); on a sofa or a bench at (spot.px, spot.py),
 * seen from behind too (their back is against the wall of the entrance).
 *
 * In hand. `p.hand` is null, or the state of a person taken by the hand (moves.js owns it): phase 'held' (hung under the
 * pointer, drawn by moves.js, not by pplDraw), then 'fall', 'land', 'flat', 'kneel', 'shake' (drawn here, at the feet of
 * the person, `hand.h` px above the floor). The person is busy for the whole time (p.trip), so nothing else takes them.
 *
 * Time. A behaviour is a generator; the driver passes the seconds that passed to next(), which `yield`
 * returns inside (tier 2 floors are stepped four times a second with the time they missed). A person on a
 * trip (p.trip > 0) is never interrupted: a change of state sets p.dirty and is applied when the trip ends.
 */

const PEOPLE = [];

const ACT_KINDS = ['type', 'wait', 'bench', 'coffee', 'smoke', 'fountain', 'printer', 'board', 'micro', 'plants', 'stretch', 'window', 'phone', 'sleep', 'rail', 'read', 'sofa', 'chat', 'deliver', 'lift', 'stairs', 'walk', 'council'];

const pplById = new Map();
const pplSeen = new Set();
const pplOnFloorList = [];
const pplTowerList = [];
const pplDrawList = [];
const pplDeskIndexes = new WeakMap(); // FloorPlan -> Map(ownerId -> Desk)
let pplWaitFilter = false;
let pplSelected = null;
let pplFlip = false;
let pplFailures = 0;
const pplStats = { noPath: 0, errors: 0 };

const pplSpeed = 26;           // px per second on the plate
const pplLiftIn = 22;          // default x of the cab centre, from the plate width
const pplLiftSpeed = 105;      // px per second of the cab

function pplHour() {
  return typeof sceneHour === 'function' ? sceneHour() : 12;
}

/* ------------------------------------------ sync ------------------------------------------ */

function pplMake(info, targetId) {
  const p = {
    id: info.id, info, state: info.state, role: info.role, targetId,
    floor: null, desk: null, plan: null, stand: null,
    x: 0, y: 0, cx: 0, cy: 0, dir: 'down', tz: null, wx: 0, wy: 0,
    pose: 'stand', act: null, prop: null, icon: null,
    seated: false, seatId: null, present: false, visible: false, alpha: 1, alphaT: 1, leaving: false, conv: null,
    look: lookFor(info.id, info.role),
    co: null, res: [], t: rnd(0, 5), acc: 0, nod: 0, trip: 0, dirty: false,
    arrival: false, arriving: false, deliverPending: false, gone: false, faults: 0,
    sheet: null, sheetV: undefined, dr: null, inCab: false, held: false, hand: null,
    inCouncil: false, cs: -1, csFloor: null, seatFace: 'down',   // council room (ppl council section): in the room, claimed slot and its floor, facing of the seat
    sitFace: 'down',                                             // facing on a sofa or a bench (actions.js actSitAt sets it from the Spot)
  };
  p.dr = { sy: 0, draw: (g, T) => pplDraw(g, p, p.x, p.y, T) };
  return p;
}

function pplDeskIndex(plan) {
  let m = pplDeskIndexes.get(plan);
  if (!m) {
    m = new Map();
    for (const d of plan.desks) if (d.ownerId) m.set(d.ownerId, d);
    pplDeskIndexes.set(plan, m);
  }
  return m;
}

/** The floor a person works on: the one of its project, else the ground floor. */
function pplTarget(p) {
  return floorById(p.targetId) || FLOORS[0] || null;
}

function pplHomeIndex(p) {
  const f = floorById(p.targetId);
  return f ? f.index : -1;
}

/** Looks for the desk (or the standing place) of p on its current floor, when that floor is its own. */
function pplBindDesk(p) {
  const fl = p.floor;
  p.desk = null;
  if (!fl) return;
  if (fl.id !== p.targetId) return;
  p.desk = pplDeskIndex(fl.plan).get(p.id) || null;
}

/** A deterministic standing place in the open space, for the agents the plate has no desk for. */
function pplStandCell(p) {
  const plan = p.floor.plan;
  if (p.stand && p.stand.plan === plan) return p.stand;
  const r = plan.open.rect;
  const h = hash(p.id);
  const c = r.w > 0 ? freeCellNear(plan, r.x + (h % r.w), r.y + ((h >>> 8) % r.h)) : freeCellNear(plan, 30, 20);
  p.stand = { plan, x: c[0], y: c[1] };
  return p.stand;
}

/** Puts a person on a floor without any walking: seated at its desk, or standing. */
function pplPlace(p, fl) {
  p.floor = fl;
  p.plan = fl.plan;
  p.present = true;
  p.visible = true;
  p.alpha = p.alphaT = 1;
  pplBindDesk(p);
  const d = p.desk;
  if (d) {
    p.x = d.sit.x; p.y = d.sit.y; p.cx = d.seat.x; p.cy = d.seat.y;
    p.dir = d.facing || 'down'; p.seated = true; p.seatId = d.id; p.pose = 'sit';
  } else if (pplInSession(p, fl)) {
    pplCouncilPlace(p, fl);
  } else {
    const c = pplStandCell(p);
    p.cx = c.x; p.cy = c.y; p.x = c.x * CELL + 4; p.y = c.y * CELL + 7;
    p.dir = 'down'; p.seated = false; p.pose = 'stand';
  }
}

function pplSpawn(info, targetId, animate) {
  const p = pplMake(info, targetId);
  PEOPLE.push(p);
  pplById.set(p.id, p);
  const ground = FLOORS[0];
  const own = floorById(targetId) || ground;
  if (animate && ground) {
    p.floor = ground;
    p.plan = ground.plan;
    p.arrival = true;
    p.present = false;
    p.visible = false;
    p.alpha = p.alphaT = 0;
    p.dir = 'up';
  } else if (own) {
    pplPlace(p, own);
  }
  return p;
}

/** Stops the current behaviour unless the person is on a trip, in a talk or arriving (their own flow ends first). */
function pplRestart(p) {
  if (p.trip > 0 || p.arriving || p.conv || p.leaving) { p.dirty = true; return; }
  personCancel(p);
}

/**
 * The state of a thread changed (or its role): the table of 2.5 applies at the next life step. A person
 * who just became `done` carries the folder to the manager first.
 */
function setPersonState(p, info) {
  const old = p.state;
  p.info = info;
  if (info.role !== p.role) { p.role = info.role; p.look = lookFor(p.id, info.role); p.sheet = null; }
  if (info.state === old) return;
  p.state = info.state;
  if (typeof soundAt === 'function' && p.present && !p.tz) {   // only what changes on the floor in view is heard
    if (info.state === 'waiting') soundAt('chime', p.floor, p.x);
    else if (info.state === 'error') soundAt('error', p.floor, p.x, { gain: 0.7 });
    else if (info.state === 'done') soundAt('done', p.floor, p.x, { gain: 0.6 });
  }
  if (info.state === 'done') p.deliverPending = true;
  else p.deliverPending = false;
  pplRestart(p);
}

/** The person left the state: out by the lift and the front door. */
function pplDepart(p, animate) {
  if (!animate && !p.trip) { pplRemove(p); return; }
  p.leaving = true;
  p.deliverPending = false;
  pplRestart(p);
}

function pplRemove(p) {
  p.gone = true;
  p.present = false;
  p.visible = false;
  pplCouncilFree(p);
  p.inCouncil = false;
  if (p.co) { try { p.co.return(); } catch (e) { /* running generator */ } p.co = null; }
  actRelease(p);
  if (LIFT.owner === p) { LIFT.owner = null; LIFT.want = 0; }
  p.tz = null;
}

/** Takes the person at PEOPLE[i] out for good, and forgets its look (sheets included) unless the same thread is still here. */
function pplDrop(i) {
  const p = PEOPLE[i];
  PEOPLE.splice(i, 1);
  if (pplById.get(p.id) === p) pplById.delete(p.id);
  if (!pplById.has(p.id)) sprForget(p.id);
}

/**
 * Brings the people in line with an OfficeState (after syncFloors). `animate` false (the first state): everybody
 * is placed at once; true: newcomers walk in by the front door and take the lift or the stairs, the ones who left
 * walk out, a change of project is a ride in the lift.
 */
function syncPeople(office, animate) {
  pplSeen.clear();
  const teams = (office && office.teams) || [];
  for (let i = 0; i < teams.length; i++) {
    const team = teams[i];
    const target = team.projectId == null ? '' : team.projectId;
    for (let k = 0; k < team.agents.length; k++) {
      const a = team.agents[k];
      pplSeen.add(a.id);
      let p = pplById.get(a.id);
      if (!p) { pplSpawn(a, target, !!animate); continue; }
      if (p.leaving && !p.gone) { p.leaving = false; pplRestart(p); }
      if (target !== p.targetId) {
        p.targetId = target;
        pplBindDesk(p);
        pplRestart(p);
      } else if (p.floor && !p.tz) {
        const had = p.desk ? p.desk.id : null;
        pplBindDesk(p);
        const now = p.desk ? p.desk.id : null;
        if (had !== now && p.seated && !p.trip && !p.conv) { p.seated = false; pplRestart(p); }
      }
      setPersonState(p, a);
    }
  }
  for (let i = PEOPLE.length - 1; i >= 0; i--) {
    const p = PEOPLE[i];
    if (!pplSeen.has(p.id) && !p.leaving && !p.gone) pplDepart(p, !!animate);
  }
  for (let i = PEOPLE.length - 1; i >= 0; i--) {
    if (PEOPLE[i].gone) pplDrop(i);
  }
}

/* ------------------------------------------ queries ------------------------------------------ */

function personById(id) {
  return pplById.get(id) || null;
}

function peopleOnFloor(fl) {
  pplOnFloorList.length = 0;
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i];
    if (p.floor === fl && p.present && !p.tz) pplOnFloorList.push(p);
  }
  return pplOnFloorList;
}

function peopleInTowers() {
  const list = pplTowerList;
  list.length = 0;
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i];
    if (p.tz && p.present) {
      let j = list.length;
      list.push(p);
      while (j > 0 && list[j - 1].wy > p.wy) { list[j] = list[j - 1]; j--; }
      list[j] = p;
    }
  }
  return list;
}

/** Topmost visible person whose body (12 x 20 around the feet) holds the point, plan px of floor fl. */
function personAt(fl, px, py) {
  let best = null;
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i];
    if (p.floor !== fl || !p.visible || !p.present || p.tz || p.held) continue;
    if (Math.abs(px - p.x) <= 6 && py >= p.y - 19 && py <= p.y + 1 && (!best || p.y > best.y)) best = p;
  }
  return best;
}

/** The same in tower coordinates: plan x and world y. */
function towerPersonAt(wx, wy) {
  let best = null;
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i];
    if (!p.tz || !p.present) continue;
    if (Math.abs(wx - p.wx) <= 6 && wy >= p.wy - 19 && wy <= p.wy + 1 && (!best || p.wy > best.wy)) best = p;
  }
  return best;
}

function setWaitFilter(on) {
  pplWaitFilter = !!on;
}

function setSelected(id) {
  pplSelected = id || null;
}

/* ------------------------------------------ drawing ------------------------------------------ */

const pplWiggle = [0, 1, 2, 1];   // the frames of a person kicking: dang0, dang1, dang2, dang1

function pplSheet(p) {
  const s = p.info.state;
  const v = s === 'waiting' ? 'amber' : s === 'error' ? 'red' : s === 'done' ? 'done' : null;
  if (!p.sheet || p.sheetV !== v) { p.sheet = bakeSheet(p.look, v); p.sheetV = v; }
  return p.sheet;
}

/** Frame of the sheet for the pose and direction; sets pplFlip. Seated frames: the view follows `dir` ('up' is from behind). */
function pplFrame(p) {
  const hd = p.hand;
  if (hd) {   // taken in hand (moves.js): kicking while hung or falling, then the impact, the floor, the knees, upright
    pplFlip = false;
    switch (hd.phase) {
      case 'held': case 'fall': return FRAME.dang0 + pplWiggle[(hd.ph | 0) & 3];
      case 'land': return FRAME.squash;
      case 'flat': return FRAME.dang1;
      case 'kneel': return FRAME.kneel;
      default: return FRAME.down;
    }
  }
  if (p.cheer > 0) {   // cheers.js: clapping, or both arms up
    const f = cheersFrame(p);
    if (f >= 0) { pplFlip = false; return f; }
  }
  const dir = p.dir;
  const back = dir === 'up';
  const base = back ? FRAME.up : dir === 'down' ? FRAME.down : FRAME.side;
  pplFlip = dir === 'left';
  switch (p.pose) {
    case 'walk': return base + 1 + (((p.t * 9) | 0) % 4);
    case 'sit': pplFlip = false; return p.seated && back ? FRAME.sitUp : FRAME.sit;
    case 'type': {
      if (!p.seated) return base;
      pplFlip = false;
      return (back ? FRAME.typeUp0 : FRAME.type0) + (((p.t * 8) | 0) & 1);
    }
    case 'hand': pplFlip = false; return (back ? FRAME.handUp0 : FRAME.hand0) + (((p.t * 3) | 0) & 1);
    case 'hold': return dir === 'down' ? FRAME.hold : base;
    case 'str': pplFlip = false; return FRAME.str0 + (((p.t * 1.2) | 0) & 1);
    case 'read': return dir === 'down' ? FRAME.read : base;
    case 'sleep': pplFlip = false; return back ? FRAME.sitUp : FRAME.sleep;
    default: return base;
  }
}

function pplRing(g, x, y) {
  const c = 'lampHi';
  rect(g, x - 4, y - 3, 9, 1, c); rect(g, x - 6, y - 2, 2, 1, c); rect(g, x + 5, y - 2, 2, 1, c);
  rect(g, x - 7, y - 1, 1, 2, c); rect(g, x + 7, y - 1, 1, 2, c);
  rect(g, x - 6, y + 1, 2, 1, c); rect(g, x + 5, y + 1, 2, 1, c); rect(g, x - 4, y + 2, 9, 1, c);
}

function pplProp(g, p, x, y, T) {
  const name = p.prop;
  if (!name) return;
  const hold = p.pose === 'hold';
  const left = p.dir === 'left';
  const hx = hold ? 5 : 4;
  const hy = y - (hold ? 14 : 9);
  if (name === 'cigarette') {
    const tip = ((T * 3) | 0) % 2 ? 'red' : 'lamp';
    if (left) { rect(g, x - 7, y - 14, 4, 1, 'white'); rect(g, x - 8, y - 14, 1, 1, tip); }
    else { rect(g, x + 4, y - 14, 4, 1, 'white'); rect(g, x + 8, y - 14, 1, 1, tip); }
    return;
  }
  const img = PROPS[name];
  if (!img) return;
  const w = img.width;
  let px = left ? x - hx - w + 1 : x + hx;
  let py = hy;
  switch (name) {
    case 'paper': px = x - 4; py = y - 10; break;
    case 'book': px = x - 3; py = y - 10; break;
    case 'folder': px = x - 3; py = y - 11; break;
    case 'phone': px = left ? x - 5 : x + 3; py = y - 9; break;
    case 'bowl': px -= 2; py += 1; break;
    case 'can': px -= 1; break;
    case 'glass': py -= 1; break;
    case 'cup': break;
    case 'marker': px = left ? x - 7 : x + 6; py = y - 13; break;
    default: break;
  }
  g.drawImage(img, px, py);
}

/**
 * Draws a person with the feet at (x, y) in the current space of g: the plan of its floor for the people of a
 * floor, tower coordinates for the people of a tower. Shadow, selection ring, frame, prop; no icon or bubble.
 */
function pplDraw(g, p, x, y, T) {
  if (p.hand) { pplDrawHand(g, p, p.hand, x, y, T); return; }
  const sheet = pplSheet(p);
  let frame = pplFrame(p);
  let flip = pplFlip;
  let lift = 0, dx = 0;
  if (p.fun) {   // moves.js: a laugh or a jump after a double click
    const fp = moveFunPose(p);
    lift = fp.lift; dx = fp.dx;
    if (fp.frame >= 0) { frame = fp.frame; flip = false; }
  }
  const sx = Math.round(x);
  const sy = Math.round(y) + (p.nod > 0 && ((p.nod * 10) | 0) % 2 ? 1 : 0);
  const fade = p.alpha < 1;
  if (fade) g.globalAlpha = p.alpha > 0 ? p.alpha : 0;
  if (pplSelected === p.id) pplRing(g, sx, sy);
  if (!(p.seated || p.pose === 'sit' || p.pose === 'sleep')) {
    rect(g, sx - 4, sy - 1, 9, 2, 'ink');
    rect(g, sx - 2, sy + 1, 5, 1, 'ink');
  }
  drawSprite(g, sheet, frame, sx + dx, sy - lift, flip);
  pplProp(g, p, sx + dx, sy - lift, T);
  if (fade) g.globalAlpha = 1;
}

/** Three little stars turning around a point (a head that rings): plain crosses of lamp light. */
function pplStars(g, cx, cy, T) {
  for (let i = 0; i < 3; i++) {
    const a = T * 5 + i * 2.094;
    const x = Math.round(cx + Math.cos(a) * 7), y = Math.round(cy + Math.sin(a) * 2.5);
    rect(g, x - 1, y, 3, 1, 'lampHi');
    rect(g, x, y - 1, 1, 3, 'lampHi');
    rect(g, x, y, 1, 1, 'lamp');
  }
}

/**
 * A person that fell, lies, kneels or shakes themselves (the phases of p.hand after the let go): feet on the floor at (x, y),
 * raised by hand.h while they are in the air; the shadow stays on the floor and shrinks with the height. The phase 'held' is
 * moves.js's (under the pointer): nothing here.
 */
function pplDrawHand(g, p, hd, x, y, T) {
  if (hd.phase === 'held') return;
  const sheet = pplSheet(p);
  const sx = Math.round(x), sy = Math.round(y), up = Math.round(hd.h);
  const fade = p.alpha < 1;
  if (fade) g.globalAlpha = p.alpha > 0 ? p.alpha : 0;
  if (pplSelected === p.id) pplRing(g, sx, sy);
  if (hd.phase === 'flat') {
    rect(g, sx - 8, sy - 1, 17, 2, 'ink');
    rect(g, sx - 6, sy + 1, 13, 1, 'ink');
    drawSpriteFlat(g, sheet, sx, sy - up, false);
    if (!REDUCED) pplStars(g, sx - 8, sy - 9, T);
  } else {
    if (up >= 5) rect(g, sx - 3, sy - 1, 7, 1, 'ink');
    else { rect(g, sx - 4, sy - 1, 9, 2, 'ink'); rect(g, sx - 2, sy + 1, 5, 1, 'ink'); }
    const frame = pplFrame(p);
    if (hd.phase === 'fall' && Math.abs(hd.th) > 0.03) drawSpriteSwing(g, sheet, frame, sx, sy - up, hd.th);
    else drawSprite(g, sheet, frame, sx + (hd.phase === 'shake' ? (((hd.t * 26) | 0) & 1 ? 1 : -1) : 0), sy - up, false);
    if (hd.phase === 'kneel' && !REDUCED) pplStars(g, sx, sy - 15, T);
  }
  if (fade) g.globalAlpha = 1;
}

/** A person hung by the head under the pointer (moves.js), feet at (x, y), leaning by p.hand.th and kicking. */
function personDrawHeld(g, p, x, y, T) {
  if (!p.hand) return;
  drawSpriteSwing(g, pplSheet(p), pplFrame(p), x, y, p.hand.th);
}

/**
 * Puts a person on floor fl at cell (cx, cy) at once, without any walking: out of the seat and of the council room, on the
 * plan of that floor, the desk looked up again (the one of their floor, else none). What they do next is up to their life.
 */
function personRelocate(p, fl, cx, cy) {
  if (p.csFloor !== fl) pplCouncilFree(p);
  p.inCouncil = false;
  p.floor = fl;
  p.plan = fl.plan;
  p.seated = false;
  p.seatId = null;
  p.cx = cx; p.cy = cy; p.x = cx * CELL + 4; p.y = cy * CELL + 7;
  p.dir = 'down';
  p.pose = 'stand';
  pplBindDesk(p);
}

/** The people of a floor as sortable drawables (sy = feet), in a reused array. Nobody in a tower, nobody not yet in. */
function peopleDrawables(fl) {
  const list = pplDrawList;
  list.length = 0;
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i];
    if (p.floor !== fl || !p.visible || !p.present || p.tz || p.held) continue;   // held: moves.js draws them under the pointer
    p.dr.sy = p.y;
    list.push(p.dr);
  }
  return list;
}

/* ------------------------------------------ movement ------------------------------------------ */

/** Walks in a straight line to plan px (x, y) at `speed` px/s. */
function* personStepTo(p, x, y, speed) {
  const sp = speed || pplSpeed;
  if (REDUCED) { p.x = x; p.y = y; return; }
  p.pose = 'walk';
  let dt = 0.016;
  for (;;) {
    const dx = x - p.x;
    const dy = y - p.y;
    const d = Math.hypot(dx, dy);
    const st = sp * dt;
    if (d <= st) { p.x = x; p.y = y; break; }
    p.x += (dx / d) * st;
    p.y += (dy / d) * st;
    p.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    dt = (yield) || 0.016;
  }
  p.pose = 'stand';
}

/** Walks to cell (cx, cy) by findPath: walls and desks respected. Leaves the seat first. */
function* personWalkTo(p, cx, cy) {
  const plan = p.floor.plan;
  const sx = p.cx * CELL + 4;
  const sy = p.cy * CELL + 7;
  if (Math.abs(p.x - sx) + Math.abs(p.y - sy) > 1.5) yield* personStepTo(p, sx, sy, 24);
  const path = findPath(plan, p.cx, p.cy, cx, cy);
  if (!path) {
    pplStats.noPath++;
    p.seated = false;
    p.cx = cx; p.cy = cy; p.x = cx * CELL + 4; p.y = cy * CELL + 7;
    p.pose = 'stand';
    return;
  }
  if (path.length) p.seated = false;
  for (let i = 0; i < path.length; i++) {
    const c = path[i];
    yield* personStepTo(p, c[0] * CELL + 4, c[1] * CELL + 7);
    p.cx = c[0];
    p.cy = c[1];
  }
  p.pose = 'stand';
}

/** Turns p towards another person (a seated person keeps the way their seat faces: their screen, the table, the room). */
function personFaceTo(p, other) {
  if (p.seated) { p.dir = p.inCouncil ? p.seatFace : p.desk && p.seatId ? p.desk.facing || 'down' : p.sitFace; return; }
  const dx = other.x - p.x;
  const dy = other.y - p.y;
  p.dir = Math.abs(dx) > Math.abs(dy) * 1.3 ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
}

/** Where someone stands to talk to p: beside the desk of a seated person, else on a free cell next to them. */
function personVisitCell(p) {
  const plan = p.floor.plan;
  const free = (x, y) => x > 0 && y > 0 && x < plan.cols - 1 && y < plan.rows && !plan.blocked[y * plan.cols + x];
  if (p.inCouncil && plan.council) {   // nobody who is not a member goes into the council room: one waits at its door
    const d = plan.council.door;
    return { x: d.x, y: d.y + 1, f: 'up' };
  }
  if (p.seated && p.desk && p.seatId === p.desk.id) {
    const a = p.desk.approach;
    if (free(a.x, a.y)) return { x: a.x, y: a.y, f: 'right' };
  }
  const options = [[0, 1, 'up'], [-1, 0, 'right'], [1, 0, 'left'], [0, -1, 'down']];
  for (let i = 0; i < options.length; i++) {
    const o = options[i];
    if (free(p.cx + o[0], p.cy + o[1])) return { x: p.cx + o[0], y: p.cy + o[1], f: o[2] };
  }
  const c = freeCellNear(plan, p.cx, p.cy);
  return { x: c[0], y: c[1], f: 'up' };
}

/** Runs a generator with act = kind while nothing more specific is set (plain walking between two activities). */
function* pplAs(p, kind, gen) {
  const prev = p.act;
  if (prev === null) p.act = kind;
  try {
    yield* gen;
  } finally {
    if (p.act === kind) p.act = prev;
  }
}

/** Walks to the desk and sits, facing the way the desk says. Without a desk, goes to a standing place. */
function* pplGoSeat(p) {
  yield* pplAs(p, 'walk', pplGoSeatBody(p));
}

function* pplGoSeatBody(p) {
  const d = p.desk;
  if (!d) {
    const c = pplStandCell(p);
    yield* personWalkTo(p, c.x, c.y);
    p.dir = 'down';
    return;
  }
  if (p.seated && p.seatId === d.id) return;
  yield* personWalkTo(p, d.seat.x, d.seat.y);
  yield* personStepTo(p, d.sit.x, d.sit.y, 24);
  p.cx = d.seat.x;
  p.cy = d.seat.y;
  p.dir = d.facing || 'down';
  p.seated = true;
  p.seatId = d.id;
  p.pose = 'sit';
}

/* ------------------------------------------ council room ------------------------------------------ */

/**
 * The members of a Boite council (info.council) work in the council room of their floor (plan.council, floorplan.js): they come in by its
 * door (which opens as somebody comes by), sit at a seat of the table in the order of the members, and stay there while they work; a finished
 * one (done) stands up and leaves, and lives as any finished agent. Nobody else goes in (personVisitCell leaves a visitor at the door). A
 * slot is one of the six seats, then the aisles of the room (plan.council.stands) for the members after the sixth; it is claimed by the
 * person (p.cs on the floor p.csFloor) and kept until it leaves the room, so a colleague who leaves moves nobody.
 */
const pplCouncilClaims = new WeakMap();   // Floor -> [person id | null], one entry per slot

/** A member of a council that has to be in the room of this floor: not finished. */
function pplInSession(p, fl) {
  return !!(p.info && p.info.council && p.info.state !== 'done' && fl.plan && fl.plan.council);
}

/** Position of the thread among the members of the floor, in seat order, or -1. */
function pplCouncilRank(fl, id) {
  return councilOrder(fl.spec).indexOf(id);   // only when a slot is claimed (pplCouncilClaim), not every frame
}

/** A slot is free when nobody holds it, or the holder is gone, left the room or holds another one. */
function pplCouncilSlotFree(list, k, fl) {
  const id = list[k];
  if (id == null) return true;
  const q = pplById.get(id);
  return !q || q.gone || q.csFloor !== fl || q.cs !== k;
}

function pplCouncilFree(p) {
  if (p.cs < 0) return;
  const list = pplCouncilClaims.get(p.csFloor);
  if (list && list[p.cs] === p.id) list[p.cs] = null;
  p.cs = -1;
  p.csFloor = null;
}

/** The slot of p on floor fl: the one it holds, else the one of its rank when free, else the first free one. */
function pplCouncilClaim(p, fl) {
  if (p.cs >= 0 && p.csFloor === fl) return p.cs;
  pplCouncilFree(p);
  let list = pplCouncilClaims.get(fl);
  if (!list) { list = []; pplCouncilClaims.set(fl, list); }
  const c = fl.plan.council;
  const rank = pplCouncilRank(fl, p.id);
  let k = -1;
  if (rank >= 0 && rank < c.seats.length + c.stands.length && pplCouncilSlotFree(list, rank, fl)) k = rank;
  for (let i = 0; k < 0; i++) if (pplCouncilSlotFree(list, i, fl)) k = i;
  list[k] = p.id;
  p.cs = k;
  p.csFloor = fl;
  return k;
}

/** The Spot of slot k: a seat (px, py: the feet when sitting), else an aisle cell of the room (the last one is shared by the members beyond). */
function pplCouncilSpot(plan, k) {
  const c = plan.council;
  return k < c.seats.length ? c.seats[k] : c.stands[Math.min(k - c.seats.length, c.stands.length - 1)];
}

/** Puts p in its slot at once: seated, or standing in an aisle. */
function pplCouncilSit(p, s, seat) {
  p.inCouncil = true;
  p.cx = s.x; p.cy = s.y;
  p.dir = s.f;
  if (seat) {
    p.x = s.px; p.y = s.py;
    p.seated = true; p.seatId = 'council'; p.seatFace = s.f; p.pose = 'sit';
  } else {
    p.x = s.x * CELL + 4; p.y = s.y * CELL + 7;
    p.seated = false; p.seatId = null; p.pose = 'stand';
  }
}

/** No walking: in the room, in the slot (the first state, or a room that moved). */
function pplCouncilPlace(p, fl) {
  const k = pplCouncilClaim(p, fl);
  pplCouncilSit(p, pplCouncilSpot(fl.plan, k), k < fl.plan.council.seats.length);
}

/** From wherever it is: to the door, in by it (it opens), to the slot; the door closes by itself a moment later. */
function* pplCouncilEnter(p) {
  const fl = p.floor;
  const c = fl.plan.council;
  const k = pplCouncilClaim(p, fl);
  const s = pplCouncilSpot(fl.plan, k);
  const seat = k < c.seats.length;
  if (seat && p.inCouncil && p.seated && p.seatId === 'council') return;
  if (!p.inCouncil) {
    yield* personWalkTo(p, c.door.x, c.door.y + 1);
    p.dir = 'up';
    openDoor(fl, 'council', 2);
    yield* actWait(0.4);
    yield* personWalkTo(p, c.door.x, c.door.y - 1);
    p.inCouncil = true;
    openDoor(fl, 'council', 0.5);
  }
  yield* personWalkTo(p, s.x, s.y);
  if (seat) yield* personStepTo(p, s.px, s.py, 22);
  pplCouncilSit(p, s, seat);
}

/** Out of the room by its door (it opens), then the claim is let go. */
function* pplCouncilExit(p) {
  const fl = p.floor;
  const c = fl.plan.council;
  if (p.inCouncil && c) {
    yield* personWalkTo(p, c.door.x, c.door.y - 1);
    openDoor(fl, 'council', 2);
    yield* actWait(0.4);
    yield* personWalkTo(p, c.door.x, c.door.y + 1);
  }
  p.inCouncil = false;
  p.seated = false;
  p.seatId = null;
  pplCouncilFree(p);
}

/** The room moved with a new plan: the person keeps its slot, in the new room. */
function pplCouncilReseat(p) {
  const fl = p.floor;
  if (!fl.plan.council) { p.inCouncil = false; pplCouncilFree(p); return; }
  if (p.cs < 0 || p.csFloor !== fl) pplCouncilClaim(p, fl);
  pplCouncilPlace(p, fl);
}

/* ------------------------------------------ towers ------------------------------------------ */

function pplEase(k) {
  return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
}

/** The live Floor for a floor given as an object or an index; a demolished one gives its nearest neighbour (below it, else the ground floor). */
function pplLive(f) {
  const n = FLOORS.length;
  if (typeof f === 'number') return FLOORS[f] || null;
  if (!f || !n) return null;
  if (FLOORS.indexOf(f) >= 0) return f;
  return FLOORS[clamp(f.index - 1, 0, n - 1)] || null;
}

/** Index of a floor in the stack right now (-1 when it is not in it). */
function pplIdx(f) {
  return FLOORS.indexOf(f);
}

/** World y of the feet on the landing of a floor, from where the floor is now (a floor added on top or demolished moves the world). */
function pplLandingY(fl) {
  const l = pplLive(fl);
  return floorTop(FLOORS.indexOf(l), FLOORS.length) + l.plan.landY;
}

/**
 * Moves in tower coordinates from where the person is to (x1, y1fn()) at `speed` px/s. The y of both ends are
 * functions, read again at every step: they come from a Floor, so the walk stays on its landing or its flight
 * when the building changes under it. `side` keeps the profile views (stairs).
 */
function* pplMoveW(p, x1, y0fn, y1fn, speed, side) {
  const x0 = p.wx;
  if (REDUCED) { p.wx = x1; p.wy = y1fn(); return; }
  p.pose = 'walk';
  let t = 0;
  let dt = 0.016;
  for (;;) {
    const ay = y0fn();
    const by = y1fn();
    const dx = x1 - x0;
    const dy = by - ay;
    t += (speed * dt) / (Math.hypot(dx, dy) || 1e-6);
    if (t >= 1) { p.wx = x1; p.wy = by; break; }
    p.wx = x0 + dx * t;
    p.wy = ay + dy * t;
    p.dir = side ? (dx > 0 ? 'right' : 'left') : Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    dt = (yield) || 0.016;
  }
  p.pose = 'stand';
}

function pplEnterTower(p, kind) {
  p.tz = kind;
  p.visible = false;
  p.wx = p.x;
  p.wy = pplLandingY(p.floor);
}

function pplLeaveTower(p, fl, x) {
  p.floor = fl;
  p.plan = fl.plan;
  p.tz = null;
  p.x = x;
  p.y = fl.plan.landY;
  p.cx = x < 0 ? 0 : fl.plan.cols - 1;
  p.cy = (fl.plan.landY / CELL) | 0;
  p.visible = true;
}

function* pplLiftOpen() {
  LIFT.want = 1;
  let guard = 0;
  while (LIFT.door < 0.98 && guard < 3) guard += (yield) || 0.016;
}

function* pplLiftClose() {
  LIFT.want = 0;
  let guard = 0;
  while (LIFT.door > 0.02 && guard < 3) guard += (yield) || 0.016;
}

let pplCab = null; // the Floor the cab stands at (or leaves from) while someone rides it

/** The Floor the cab is at. An idle cab is where LIFT.fl says (floor.js keeps it in range); a ridden one is tracked here. */
function pplCabFloor() {
  const n = FLOORS.length;
  if ((!LIFT.owner && !LIFT.moving) || !pplCab || FLOORS.indexOf(pplCab) < 0) pplCab = FLOORS[clamp(LIFT.fl, 0, Math.max(0, n - 1))] || null;
  return pplCab;
}

/** A parked cab with a rider follows its floor when the building moves: LIFT.fl, LIFT.y and the rider in it. */
function pplCabSync(p) {
  const f = pplLive(pplCab);
  if (!f) return;
  pplCab = f;
  LIFT.fl = FLOORS.indexOf(f);
  LIFT.y = liftStopY(LIFT.fl);
  if (p.inCab) p.wy = LIFT.y;
}

/** Moves the cab to a floor (an object or an index), the rider with it. Ends and starts are read from the floors at every step. */
function* pplLiftMove(destArg, rider) {
  let origin = pplCabFloor();
  let dest = pplLive(destArg);
  if (!origin || !dest) return;
  if (origin === dest && !LIFT.moving) return;
  yield* pplLiftClose();
  LIFT.moving = true;
  const total = REDUCED ? 0.05 : Math.max(1, Math.abs(liftStopY(pplIdx(dest)) - liftStopY(pplIdx(origin))) / pplLiftSpeed);
  LIFT.dir = liftStopY(pplIdx(dest)) < liftStopY(pplIdx(origin)) ? -1 : 1;
  let t = 0;
  while (t < total) {
    t += (yield) || 0.016;
    origin = pplLive(origin) || origin;
    dest = pplLive(dest) || dest;
    const y0 = liftStopY(pplIdx(origin));
    const y1 = liftStopY(pplIdx(dest));
    LIFT.y = y0 + (y1 - y0) * pplEase(Math.min(1, t / total));
    if (rider) rider.wy = LIFT.y;
  }
  dest = pplLive(dest) || dest;
  pplCab = dest;
  LIFT.fl = pplIdx(dest);
  LIFT.y = liftStopY(LIFT.fl);
  if (rider) rider.wy = LIFT.y;
  LIFT.moving = false;
  LIFT.dir = 0;
  if (typeof soundAt === 'function') soundAt('ding', dest, (FLOORS[0] && FLOORS[0].plan ? FLOORS[0].plan.width : 0) + LIFT_W / 2, { gain: 0.6 });
}

/** A floor given as an object or an index, or null. */
function pplFloorArg(x) {
  return typeof x === 'number' ? FLOORS[x] || null : x || null;
}

/**
 * Rides the lift to a floor (a Floor, or an index): waits for its turn on the landing (one rider at a time), calls the
 * cab, steps in, rides, steps out onto the landing of the destination floor. act is 'lift' during the ride. The
 * destination is kept as a Floor and every y is read from the floors at each step, so a floor added on top or
 * demolished during the ride changes nothing for the rider; a destination that disappears is replaced by its nearest
 * floor (the one below it, else the ground floor).
 */
function* personRideLift(p, toArg) {
  const dest0 = pplFloorArg(toArg);
  const origin = p.floor;
  if (!dest0 || origin === dest0) return;
  const s = origin.plan.spots.lift[0];
  if (!s) return;
  const prev = p.act;
  p.act = 'lift';
  try {
    yield* personWalkTo(p, s.x, s.y);
    p.dir = 'right';
    p.pose = 'stand';
    while (LIFT.owner && LIFT.owner !== p) yield;
    pplCabFloor();
    LIFT.owner = p;
    if (pplCabFloor() !== pplLive(origin) || LIFT.moving) yield* pplLiftMove(origin, null);
    yield* pplLiftOpen();
    const plan = p.floor.plan;
    const cabX = LIFT.x !== undefined ? LIFT.x : plan.width + pplLiftIn;
    yield* personStepTo(p, plan.width + 2, plan.landY, 26);
    pplEnterTower(p, 'lift');
    const here = () => pplLandingY(origin);
    yield* pplMoveW(p, cabX, here, here, 26, false);
    p.inCab = true;
    p.dir = 'down';
    p.pose = 'stand';
    yield* actWait(0.35);
    yield* pplLiftMove(dest0, p);
    yield* pplLiftOpen();
    yield* actWait(0.25);
    p.inCab = false;
    p.dir = 'left';
    const there = () => pplLandingY(dest0);
    yield* pplMoveW(p, pplLive(dest0).plan.width + 2, there, there, 26, false);
    const dest = pplLive(dest0);
    pplLeaveTower(p, dest, dest.plan.width + 2);
    const out = dest.plan.spots.lift[0];
    yield* personStepTo(p, out.x * CELL + 4, dest.plan.landY, 26);
    p.cx = out.x;
    p.cy = out.y;
  } finally {
    p.inCab = false;
    if (LIFT.owner === p) { LIFT.owner = null; LIFT.want = 0; }
    p.act = prev;
  }
}

/**
 * Climbs or descends the stair tower flight by flight, one floor at a time, and comes out on the landing of the
 * destination (a Floor, or an index). act is 'stairs' on the way. Like the lift, each flight is anchored to the Floor
 * under it (its y is the landing of that floor plus the offset of the flight point), so the building may change.
 */
function* personRideStairs(p, toArg) {
  const dest0 = pplFloorArg(toArg);
  const n = FLOORS.length;
  if (!dest0 || p.floor === dest0 || n < 2) return;
  const origin = p.floor;
  const s = origin.plan.spots.stairs[0];
  if (!s) return;
  yield* personWalkTo(p, s.x, s.y);
  p.dir = 'left';
  yield* personStepTo(p, -4, origin.plan.landY, 26);
  const prev = p.act;
  try {
    p.act = 'stairs';
    pplEnterTower(p, 'stairs');
    const tpl = stairPoints(0, n);                       // x of each point and its y above the landing of the lower floor
    const off = (m) => tpl[m][1] - tpl[0][1];
    let cur = origin;
    const here = () => pplLandingY(origin);
    yield* pplMoveW(p, -6, here, here, 26, true);
    for (let guard = 0; guard < 24; guard++) {
      const goal = pplLive(dest0);
      cur = pplLive(cur);
      const ci = pplIdx(cur);
      const gi = pplIdx(goal);
      if (!goal || ci === gi || ci < 0) break;
      const up = gi > ci;
      const lo = up ? cur : FLOORS[ci - 1];
      const top = tpl.length - 1;
      let prevM = up ? 0 : top;
      for (let k = 0; k <= top; k++) {
        const m = up ? k : top - k;
        const pm = prevM;
        yield* pplMoveW(p, tpl[m][0], () => pplLandingY(lo) + off(pm), () => pplLandingY(lo) + off(m), 34, true);
        prevM = m;
      }
      cur = up ? FLOORS[ci + 1] : lo;
    }
    const exit = pplLive(cur) || pplLive(dest0);
    const there = () => pplLandingY(exit);
    yield* pplMoveW(p, -6, there, there, 26, true);
    pplLeaveTower(p, exit, -6);
    const out = exit.plan.spots.stairs[0];
    yield* personStepTo(p, out.x * CELL + 4, exit.plan.landY, 26);
    p.cx = out.x;
    p.cy = out.y;
  } finally {
    p.act = prev;
  }
}

/**
 * Goes to a floor (a Floor, or an index): to the landing, through the wall to the tower, the ride, out onto the
 * landing. `how`: 'lift' | 'stairs' | null (null: the stairs half of the time for one floor, else the lift). The
 * target is kept as a Floor: if it is demolished on the way, the person comes out at the nearest floor (below it,
 * else the ground floor). A trip is never interrupted (p.trip).
 */
function* personTravel(p, toArg, how) {
  const dest0 = pplFloorArg(toArg);
  if (!dest0) return;
  p.trip++;
  try {
    for (let guard = 0; guard < 6; guard++) {
      const dest = pplLive(dest0);
      if (!dest || p.floor === dest) break;
      const d = pplIdx(dest) - pplIdx(p.floor);
      const busy = !!LIFT.owner && LIFT.owner !== p;   // the cab carries one person at a time: when it is taken, the stairs
      const stairs = how === 'stairs' || (how !== 'lift' && (busy || (Math.abs(d) === 1 && rnd(0, 1) < 0.5)));
      if (stairs) yield* personRideStairs(p, dest);
      else yield* personRideLift(p, dest);
    }
  } finally {
    p.trip--;
  }
}

/* ------------------------------------------ behaviours ------------------------------------------ */

/**
 * Cancels the current behaviour: spots and prop released (the generator's finally blocks run), the person stays
 * where they are. Nothing happens during a trip.
 */
function personCancel(p) {
  if (p.trip > 0) return;
  if (p.co) {
    try { p.co.return(); } catch (e) { /* the generator is running: it ends by itself */ }
    p.co = null;
  }
  actRelease(p);
  p.prop = null;
  p.icon = null;
  p.act = null;
  p.pose = p.seated ? 'sit' : 'stand';
}

/** Runs `gen` (a generator object, or a function taking the person) instead of the current behaviour. False during a trip. */
function personAssign(p, gen) {
  if (p.trip > 0) return false;
  personCancel(p);
  p.deliverPending = false;
  p.co = typeof gen === 'function' ? gen(p) : gen;
  return true;
}

/**
 * Walks a newcomer in: appears at the front door of the ground floor (fading in, the door opens) and steps to the
 * entry Spot. To be used with `yield*`, like personTravel. It clears `p.arrival`, sets `p.arriving` for its whole
 * length (so a change of state, a relayout or a tier 2 floor never cuts it) and shows act 'walk'. Without talk.js,
 * pplLife calls it first thing for a person with `p.arrival`, then goes on to the target floor and the state table
 * of 2.5. When talk.js takes the arrival over (an 'arrive' conversation), it assigns its own generator with
 * personAssign, which calls `yield* personArrive(p)` at the right moment: pplLife is then not running, and starts
 * again, with `p.arrival` already false, once that generator ends (the person then travels to their floor as
 * usual). A person with `p.arrival` still set and no generator is simply not yet in the building (present false).
 */
function* personArrive(p) {
  p.arrival = false;
  yield* pplAs(p, 'walk', pplArrive(p));
}

function* pplArrive(p) {
  const fl = p.floor;
  const plan = fl.plan;
  const d = plan.door;
  const s = plan.spots.entry[0];
  p.arriving = true;
  try {
    p.present = true;
    p.visible = false;
    p.seated = false;
    p.dir = 'up';
    p.pose = 'stand';
    p.x = d.x + 16;
    p.y = d.y + 9;
    p.cx = (p.x / CELL) | 0;
    p.cy = (plan.landY / CELL) | 0;
    if (typeof openDoor === 'function') openDoor(fl, 'entry', 2.5);
    yield* actWait(rnd(0.2, 0.8));
    p.visible = true;
    p.alphaT = 1;
    yield* personStepTo(p, s.x * CELL + 4, plan.landY, 24);
    p.cx = s.x;
    p.cy = s.y;
  } finally {
    p.arriving = false;
  }
}

function* pplLeave(p) {
  p.desk = null;
  p.seated = false;
  p.seatId = null;
  if (p.floor !== FLOORS[0]) yield* personTravel(p, FLOORS[0], 'lift');
  const fl = p.floor;
  const plan = fl.plan;
  const s = plan.spots.entry[0];
  const d = plan.door;
  if (s && d) {
    yield* personWalkTo(p, s.x, s.y);
    p.dir = 'down';
    if (typeof openDoor === 'function') openDoor(fl, 'entry', 2.5);
    yield* personStepTo(p, d.x + 16, d.y + 9, 24);
    p.alphaT = 0;
    yield* actWait(0.4);
  }
  pplRemove(p);
}

function* pplQueued(p) {
  p.icon = 'hourglass';
  p.act = 'wait';
  p.pose = 'sit';
  for (;;) yield;
}

/** A break: one action drawn by pickAction, then a pause; now and then back to the desk. */
function* pplBreak(p) {
  yield* ACTIONS[pickAction(p, pplHour())](p);
  yield* actWait(rnd(0.8, 3));
  if (!p.seated && p.desk && rnd(0, 1) < 0.25) yield* pplGoSeat(p);
}

/** The life of a person: what the state table of 2.5 says, from arrival to departure. Restarted after any cancel. */
function* pplLife(p) {
  if (p.arrival) yield* personArrive(p);
  if (p.leaving) { yield* pplAs(p, 'walk', pplLeave(p)); return; }
  p.icon = null;
  let tf = pplTarget(p);
  while (tf && tf !== p.floor && tf.p !== undefined && tf.p < 1) {
    yield* ACTIONS.window(p);
    yield* actWait(1);
    tf = pplTarget(p);
  }
  if (tf && tf !== p.floor) {
    yield* pplAs(p, 'walk', personTravel(p, tf, null));
    if (p.leaving) return;
  }
  pplBindDesk(p);
  if (p.inCouncil && p.csFloor !== p.floor) { p.inCouncil = false; pplCouncilFree(p); }   // left the building floor on a trip: the old room is behind
  if (pplInSession(p, p.floor)) {   // a member of a council works in the council room until it is done
    yield* pplAs(p, 'walk', pplCouncilEnter(p));
    yield* ACTIONS.council(p);
    return;
  }
  if (p.inCouncil) yield* pplAs(p, 'walk', pplCouncilExit(p));   // finished: stands up and leaves the room
  switch (p.info.state) {
    case 'running':
      yield* pplGoSeat(p);
      yield* ACTIONS.type(p);
      return;
    case 'waiting':
    case 'error':
      yield* pplGoSeat(p);
      yield* ACTIONS.wait(p);
      return;
    case 'queued':
      if (!p.seated) yield* ACTIONS.bench(p);
      yield* pplGoSeat(p);
      yield* pplQueued(p);
      return;
    default:
      break;
  }
  if (p.info.state === 'done' && p.deliverPending) {
    p.deliverPending = false;
    yield* actWait(rnd(1, 4));
    yield* ACTIONS.deliver(p);
  }
  if (!p.seated && rnd(0, 1) < 0.3) yield* pplGoSeat(p);
  for (;;) {
    yield* pplBreak(p);
    if (p.dirty) { p.dirty = false; return; }
  }
}

function* pplIdleForever() {
  for (;;) yield;
}

/* ------------------------------------------ the tick ------------------------------------------ */

/** The plan of the floor changed (a wider building): desks keep their owner, the others go to the nearest free cell. */
function pplRelayout(p) {
  const plan = p.floor.plan;
  const had = p.plan;
  p.plan = plan;
  if (!had || had === plan || p.tz) return;
  const old = p.desk ? p.desk.id : null;
  pplBindDesk(p);
  if (p.trip > 0) return;
  if (p.inCouncil) {
    pplCouncilReseat(p);
    p.stand = null;
    if (!p.conv && !p.arriving) personCancel(p);
    return;
  }
  if (p.seated && p.desk && p.desk.id === old) {
    const d = p.desk;
    p.x = d.sit.x; p.y = d.sit.y; p.cx = d.seat.x; p.cy = d.seat.y;
  } else {
    const c = freeCellNear(plan, p.cx, p.cy);
    p.cx = c[0]; p.cy = c[1]; p.x = c[0] * CELL + 4; p.y = c[1] * CELL + 7;
    p.seated = false;
  }
  p.stand = null;
  if (!p.conv && !p.arriving) personCancel(p);
}

function pplStep(p, dt) {
  if (!p.floor) return;
  p.t += dt;
  if (p.nod > 0) p.nod -= dt;
  if (p.alpha !== p.alphaT) {
    const k = 4 * dt;
    p.alpha = p.alpha < p.alphaT ? Math.min(p.alphaT, p.alpha + k) : Math.max(p.alphaT, p.alpha - k);
  }
  if (p.tz === 'lift' && LIFT.owner === p && !LIFT.moving) pplCabSync(p);
  if (!p.tz && FLOORS.indexOf(p.floor) < 0) p.floor = pplLive(p.floor) || p.floor;   // the floor was demolished under them
  if (p.floor.plan !== p.plan) pplRelayout(p);
  const cr = p.floor.plan && p.floor.plan.council;
  if (cr && !p.tz && p.cx >= cr.door.x && p.cx <= cr.door.x + 1 && p.cy >= cr.door.y - 1 && p.cy <= cr.door.y) openDoor(p.floor, 'council', 1.2);   // somebody at the door of the council room: it opens
  if (p.conv) { if (p.act === null) p.act = 'chat'; }
  else if (p.act === 'chat') p.act = null;
  if (!p.co) p.co = p.faults > 3 ? pplIdleForever() : pplLife(p);
  try {
    if (p.co.next(dt).done) p.co = null;
  } catch (e) {
    p.co = null;
    p.faults++;
    pplStats.errors++;
    if (pplFailures++ < 3) console.error('person ' + p.id, e);
  }
}

/**
 * Advances every person: floors of tier 0 and 1 each frame, tier 2 four times a second with the time they
 * missed. A person in a tower or on a trip is always stepped, and so is one who is not on a plan yet.
 */
function tickPeople(dt) {
  for (let i = PEOPLE.length - 1; i >= 0; i--) {
    const p = PEOPLE[i];
    if (p.gone) { pplDrop(i); continue; }
    let step = dt;
    if (p.floor && p.floor.tier === 2 && !p.tz && p.trip === 0 && !p.arriving) {
      p.acc += dt;
      if (p.acc < 0.25) continue;
      step = p.acc;
      p.acc = 0;
    }
    pplStep(p, step);
  }
}
