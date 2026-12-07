/* web/pixel/works.js : workers who put up and take down the desks of a floor
   Shares one scope with the other web/pixel files: the public names are WORKS_MAX_WORKERS, worksBuild, worksStrip, worksTick, worksDrawables
   and worksClear, every other top-level name wears `wrk`. Declares only, nothing runs at load.

   What it does. When the plan of a floor changes (floor.js syncFloors):
   - a desk that is new in the plan is put up on site: workers (hard hat, orange vest: WORKER_LOOK) come in from the stairs or the lift with a
     carton, set it down, put the desk up in 3 to 5 s (legs, top, screen and what stands on it, chair; hammer and drill) and leave with the
     empty carton. The desk is not part of the baked decor (the decor never holds desks, floor.js draws them as pieces): it is a piece like any
     other whose `d.work = { part, chair, alpha }` tells floor.js what shows. part: bit 1 shadow and legs, bit 2 top and front panel, bit 4 gear.
   - desks that would disappear (an agent left and the room gets smaller) are taken down first, in the plan as it was: floor.js keeps the old
     plan, and the width of the building, while `fl.hold` is set; the workers come, take the desk down piece by piece and leave with the
     carton, then fl.hold goes and the current office is applied again (applyOffice of boot.js), which lays the floor out as it now is.
   - nothing happens for the first state, for a floor being built or demolished, or with REDUCED (everything is in place at once).
   - at most WORKS_MAX_WORKERS workers are on a floor; a site that gets none is a plain fade of the desk (alpha).
   Workers are not people: not in PEOPLE, no click, no card, not in the counters. They are drawn in the sorted drawables of the floor
   (worksDrawables), and nothing is baked again while they work.
   Units: plan px of the floor, like people.js; a worker's feet are at (x, y). */

const WORKS_MAX_WORKERS = 6;

const wrkSpeed = 72;                       // px per second: they are in a hurry
const wrkEntryRow = 41;                    // the landing row of a plate (stairs and lift spots)
const wrkMaxWait = 12;                     // seconds a team waits for the owner of a desk to stand up before taking it down
const wrkFade = 0.9;                       // seconds of the fade of a site without workers
const wrkLookN = 4;
const wrkSheets = [];
let wrkResync = false;                     // a held floor was let go: apply the office again at the end of the tick
let wrkSeq = 0;

/* ------------------------------ what changes ------------------------------ */

/** Desks of `next` that `prev` has not, and desks of `prev` that `next` has not (compared by id). Pure. */
function worksDiff(prev, next) {
  const had = new Set(), has = new Set();
  for (const d of prev.desks) had.add(d.id);
  for (const d of next.desks) has.add(d.id);
  return { added: next.desks.filter((d) => !had.has(d.id)), removed: prev.desks.filter((d) => !has.has(d.id)) };
}

/** The progress p (0 nothing, 1 finished) of a desk as the parts that show. */
function wrkApply(work, p) {
  work.part = (p >= 0.08 ? 1 : 0) | (p >= 0.35 ? 2 : 0) | (p >= 0.62 ? 4 : 0);
  work.chair = p >= 0.82;
}

function wrkWorkersOn(fl) {
  let n = 0;
  if (fl.works) for (const c of fl.works) for (const w of c.workers) if (!w.gone) n++;
  return n;
}

/** The entry of a desk: the stairs on the left half of the plate, the lift on the right half. */
function wrkEntry(plan, d) {
  const left = d.x + d.w / 2 < plan.width / 2;
  const spot = left ? plan.spots.stairs[0] : plan.spots.lift[0];
  return { cx: spot ? spot.x : (left ? 1 : plan.cols - 2), cy: spot ? spot.y : wrkEntryRow, ox: left ? -6 : plan.width + 4 };
}

/** Where worker k of a site stands: beside the desk, the first on its left, the second on its right. */
function wrkStation(c, k, out) {
  const d = c.desk, two = c.workers.length > 1;
  out.x = k && two ? d.x + d.w + 9 : d.x - 9;
  out.y = d.y + 8;
  out.face = k && two ? -1 : 1;
  return out;
}
const wrkSt = { x: 0, y: 0, face: 1 };

function wrkCellPx(c) { return [c[0] * 8 + 4, c[1] * 8 + 7]; }

/** Route of worker w to its station (inward) or out of the floor, as px points. Straight when the plan has no way. */
function wrkRoute(c, w, inward) {
  const plan = c.fl.plan, e = wrkEntry(plan, c.desk), st = wrkStation(c, w.k, wrkSt);
  const sx = st.x, sy = st.y, ex = e.cx * 8 + 4, ey = e.cy * 8 + 7;
  const cell = freeCellNear(plan, sx >> 3, sy >> 3);
  const cells = inward ? findPath(plan, e.cx, e.cy, cell[0], cell[1]) : findPath(plan, cell[0], cell[1], e.cx, e.cy);
  const mid = cells ? cells.map(wrkCellPx) : [];
  if (inward) return [[ex, ey]].concat(mid, [[sx, sy]]);
  return [[Math.round(w.x), Math.round(w.y)]].concat(mid, [[ex, ey], [e.ox, ey]]);
}

/* ------------------------------ sites ------------------------------ */

function wrkLaunch(fl, kind, desks) {
  if (!fl.works) fl.works = [];
  let used = wrkWorkersOn(fl);
  desks.forEach((d, i) => {
    const room = WORKS_MAX_WORKERS - used, later = desks.length - i - 1;
    const n = room <= 0 ? 0 : room >= 2 && room - 2 >= later ? 2 : 1;
    used += n;
    const build = kind === 'build';
    const c = {
      kind, fl, desk: d, state: n ? 'in' : 'fade', t: 0, waited: 0, workers: [], full: build,
      dur: 3.2 + (hash(d.id + 'w') % 16) / 10,
      work: { part: n ? (build ? 0 : 7) : 7, chair: n ? !build : true, alpha: n ? 1 : (build ? 0 : 1) },
      onFloor: false,
    };
    d.work = c.work;
    for (let k = 0; k < n; k++) {
      const w = {
        k, x: 0, y: 0, dir: 'right', face: 1, pose: 'walk', path: [], seg: 0, delay: k * 0.6, vis: false, gone: false, arrived: false,
        look: (wrkSeq + k) % wrkLookN, t: 0, acc: 0, stepAcc: 0, tool: 'hammer', drill: 0,
        dr: null,
      };
      w.dr = { sy: 0, draw: (g, T) => wrkDrawWorker(g, c, w, T) };
      c.workers.push(w);
    }
    wrkSeq++;
    const e = wrkEntry(fl.plan, d);
    for (const w of c.workers) {
      w.x = e.ox; w.y = e.cy * 8 + 7;   // outside the doorway, on the landing of the tower
      w.path = wrkRoute(c, w, true);
    }
    c.box = { x: d.x + (d.w >> 1) - 5, y: d.y + 22 };
    fl.works.push(c);
  });
}

/**
 * The plan of `fl` was just replaced by `next` (`prev` was the old one): the sites already running follow their desk in the new plan, and
 * the desks that are new get workers. Does nothing with REDUCED.
 */
function worksBuild(fl, prev, next) {
  if (REDUCED) { worksClear(fl); return; }
  if (fl.works) {
    for (let i = fl.works.length - 1; i >= 0; i--) {
      const c = fl.works[i];
      if (c.kind !== 'build') continue;
      const d = next.desks.find((x) => x.id === c.desk.id);
      if (d) { c.desk = d; d.work = c.work; } else { c.desk.work = null; fl.works.splice(i, 1); }
    }
  }
  const added = worksDiff(prev, next).added.filter((d) => !d.work);
  if (added.length) wrkLaunch(fl, 'build', added);
}

/**
 * The plan is about to change from `prev` to `next` and some desks would go: takes down the ones nobody who stays sits at (the desks of the
 * threads that left first, then empty ones), as many as would go. Returns true when workers are on it: the caller keeps `prev` and sets fl.hold.
 */
function worksStrip(fl, prev, next) {
  if (REDUCED) return false;
  let gone = 0;   // the desks that must go, less the ones already taken down
  for (const d of prev.desks) if (!d.work) gone++;
  gone -= next.desks.length;
  if (gone <= 0) return false;
  const alive = new Set();
  for (const d of next.desks) if (d.ownerId) alive.add(d.ownerId);
  const pool = prev.desks.filter((d) => !d.work && !alive.has(d.ownerId));
  pool.sort((a, b) => (b.ownerId ? 1 : 0) - (a.ownerId ? 1 : 0) || a.x - b.x || a.y - b.y);
  const list = pool.slice(0, gone);
  if (!list.length) return false;
  wrkLaunch(fl, 'strip', list);
  return true;
}

/** Forgets the sites of a floor: the desks are left in their end state (finished, or gone). A held floor is let go. */
function worksClear(fl) {
  if (!fl.works) return;
  for (const c of fl.works) {
    if (c.kind === 'build') c.desk.work = null;
    else wrkApply(c.work, 0);
  }
  fl.works.length = 0;
  if (fl.hold) { fl.hold = false; wrkResync = true; }
}

/* ------------------------------ moving ------------------------------ */

/** Walks a worker along its route; true once it is at the end. */
function wrkMove(w, dt) {
  if (w.delay > 0) { w.delay -= dt; if (w.delay > 0) return false; w.vis = true; }
  else w.vis = true;
  let left = wrkSpeed * dt;
  while (left > 0 && w.seg < w.path.length) {
    const p = w.path[w.seg], dx = p[0] - w.x, dy = p[1] - w.y, d = Math.hypot(dx, dy);
    if (d > 0.001) w.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    if (d <= left) { w.x = p[0]; w.y = p[1]; w.seg++; left -= d; }
    else { w.x += (dx / d) * left; w.y += (dy / d) * left; left = 0; }
  }
  return w.seg >= w.path.length;
}

function wrkSound(name, fl, x, gain) {
  if (typeof soundAt === 'function') soundAt(name, fl, x, gain ? { gain } : undefined);
}

function wrkSpark(fl, kind, x, y) {
  if (typeof emitParticle === 'function' && typeof PART !== 'undefined') emitParticle(fl.index, kind, x, y, (Math.random() - 0.5) * 14, -6 - Math.random() * 6, 0.45);
}

/** The tool of a worker at work: a hammer (a hit every 0.44 s) or a drill (a burst every 0.5 s); a lone worker uses both in turn. */
function wrkTool(c, w, dt) {
  w.t += dt;
  w.tool = c.workers.length > 1 ? (w.k ? 'drill' : 'hammer') : ((c.t / 1.2) | 0) % 2 ? 'drill' : 'hammer';
  w.acc += dt;
  const gap = w.tool === 'hammer' ? 0.44 : 0.5;
  if (w.acc >= gap) {
    w.acc -= gap;
    const fx = w.x + w.face * 9;
    wrkSound(w.tool, c.fl, w.x);
    wrkSpark(c.fl, w.tool === 'hammer' ? PART.dust : PART.spark, fx, w.y - 7);
  }
}

function wrkStepSound(c, w, dt) {
  if (w.k) return;
  w.stepAcc += dt;
  if (w.stepAcc >= 0.28) { w.stepAcc = 0; wrkSound('step', c.fl, w.x, 0.5); }
}

function wrkOwnerSits(c) {
  const d = c.desk;
  if (!d.ownerId || typeof personById !== 'function') return false;
  const p = personById(d.ownerId);
  return !!(p && p.present && p.seated && p.floor === c.fl);
}

function wrkStep(c, dt) {
  const d = c.desk, build = c.kind === 'build';
  if (c.state === 'fade') {
    c.t += dt;
    const f = Math.min(1, c.t / wrkFade);
    c.work.alpha = build ? f : 1 - f;
    if (f >= 1) { c.state = 'done'; if (build) d.work = null; else wrkApply(c.work, 0); }
    return;
  }
  if (c.state === 'in') {
    let all = true;
    for (const w of c.workers) {
      if (w.arrived) continue;
      if (wrkMove(w, dt)) { w.arrived = true; w.pose = 'idle'; if (!w.k) c.onFloor = true; const st = wrkStation(c, w.k, wrkSt); w.face = st.face; w.dir = st.face > 0 ? 'right' : 'left'; }
      else { w.pose = 'walk'; wrkStepSound(c, w, dt); all = false; }
    }
    if (all) {
      c.waited += dt;
      if (!build && wrkOwnerSits(c) && c.waited < wrkMaxWait) return;
      c.state = 'work'; c.t = 0;
      for (const w of c.workers) { w.pose = 'work'; w.acc = 0; }
    }
    return;
  }
  if (c.state === 'work') {
    c.t += dt;
    const p = Math.min(1, c.t / c.dur);
    wrkApply(c.work, build ? p : 1 - p);
    for (const w of c.workers) wrkTool(c, w, dt);
    if (p >= 1) {
      if (build) { c.work.part = 7; c.work.chair = true; } else wrkApply(c.work, 0);
      c.full = !build; c.onFloor = false; c.state = 'out';
      for (const w of c.workers) { w.pose = 'walk'; w.path = wrkRoute(c, w, false); w.seg = 1; w.delay = w.k * 0.4; w.arrived = false; }
    }
    return;
  }
  if (c.state === 'out') {
    let all = true;
    for (const w of c.workers) {
      if (w.gone) continue;
      if (wrkMove(w, dt)) { w.gone = true; w.vis = false; }
      else { all = false; wrkStepSound(c, w, dt); }
    }
    if (all) { c.state = 'done'; if (build) d.work = null; }
  }
}

/** Advances every site of every floor. Call it every frame (floor.js tickFloors does). */
function worksTick(dt) {
  for (let i = 0; i < FLOORS.length; i++) {
    const fl = FLOORS[i], list = fl.works;
    if (!list || !list.length) continue;
    if (REDUCED || fl.build || fl.ghost) { worksClear(fl); continue; }
    for (let k = list.length - 1; k >= 0; k--) {
      wrkStep(list[k], dt);
      if (list[k].state === 'done') list.splice(k, 1);
    }
    if (fl.hold && !list.some((c) => c.kind === 'strip')) { fl.hold = false; wrkResync = true; }
  }
  if (wrkResync) {
    wrkResync = false;
    // The old plan was kept for the workers: lay the floors out as the office is now.
    if (typeof applyOffice === 'function' && typeof getOffice === 'function') { const o = getOffice(); if (o) applyOffice(o); }
  }
}

/* ------------------------------ drawing ------------------------------ */

/** Sheet of worker look i: the hard hat and the orange vest of WORKER_LOOK, with another skin or trousers. */
function wrkSheet(i) {
  if (wrkSheets[i]) return wrkSheets[i];
  const own = [{ skin: 'skinB' }, { skin: 'skinA', pants: 'night' }, { skin: 'skinC', pants: 'woodD' }, { skin: 'skinA', beard: true }][i];
  return (wrkSheets[i] = bakeSheet(Object.assign({}, WORKER_LOOK, own), null));
}

/** A carton: closed (full), flat (empty, carried) or open (on the floor). Top left corner at (x, y). */
function wrkBox(g, x, y, kind) {
  if (kind === 'full') {
    rect(g, x, y, 9, 7, 'ink'); rect(g, x + 1, y + 1, 7, 5, 'woodL'); rect(g, x + 1, y + 4, 7, 1, 'wood'); rect(g, x + 4, y + 1, 1, 5, 'lampHi');
  } else if (kind === 'flat') {
    rect(g, x, y + 3, 9, 3, 'ink'); rect(g, x + 1, y + 4, 7, 1, 'woodL');
  } else {
    rect(g, x + 1, y + 2, 11, 7, 'ink'); rect(g, x + 2, y + 3, 9, 5, 'woodL'); rect(g, x + 3, y + 3, 7, 2, 'woodD'); rect(g, x + 2, y + 7, 9, 1, 'wood');
    rect(g, x, y, 3, 3, 'ink'); rect(g, x + 1, y + 1, 1, 1, 'woodL'); rect(g, x + 10, y, 3, 3, 'ink'); rect(g, x + 11, y + 1, 1, 1, 'woodL');
  }
}

function wrkDrawWorker(g, c, w, T) {
  if (!w.vis || w.gone) return;
  const x = Math.round(w.x), y = Math.round(w.y), sheet = wrkSheet(w.look);
  rect(g, x - 4, y - 1, 9, 2, 'ink'); rect(g, x - 2, y + 1, 5, 1, 'ink');
  let frame, flip = false;
  if (w.pose === 'walk') {
    const base = w.dir === 'down' ? FRAME.down : w.dir === 'up' ? FRAME.up : FRAME.side;
    frame = base + 1 + ((((T * 11) | 0) + w.k) % 4);
    flip = w.dir === 'left';
  } else { frame = FRAME.side; flip = w.face < 0; }
  drawSprite(g, sheet, frame, x, y, flip);
  const dirn = flip ? -1 : 1;
  if (w.pose === 'walk' && w.k === 0) {   // the first one carries the carton on the hip
    const full = c.state === 'in' ? c.kind === 'build' : c.full;
    wrkBox(g, w.dir === 'left' ? x - 10 : w.dir === 'right' ? x + 2 : x - 4, y - 9, full ? 'full' : 'flat');
  }
  if (w.pose === 'work') {
    const at = (off, width) => (dirn > 0 ? x + off : x - off - width + 1);   // a part that is `off` px in front of the body
    if (w.tool === 'hammer') {
      if (w.acc < 0.14) { rect(g, at(4, 5), y - 9, 5, 1, 'wood'); rect(g, at(9, 2), y - 11, 2, 5, 'steelL'); }   // just down on the desk
      else { rect(g, at(4, 1), y - 15, 1, 6, 'wood'); rect(g, at(3, 4), y - 17, 4, 2, 'steelL'); }               // raised
    } else {
      const sh = ((T * 30) | 0) % 2;   // the drill shakes
      rect(g, at(3, 7), y - 10 + sh, 7, 3, 'ink'); rect(g, at(4, 5), y - 9 + sh, 5, 1, 'lamp'); rect(g, at(10, 3), y - 9 + sh, 3, 1, 'steelL');
    }
  }
}

const wrkList = [];

/** The drawables a floor adds to its sorted list: workers, and the carton that stands open beside a desk in works. Reused array. */
function worksDrawables(fl) {
  const list = wrkList;
  list.length = 0;
  if (!fl.works) return list;
  for (const c of fl.works) {
    if (c.onFloor) {
      if (!c.boxDr) c.boxDr = { sy: 0, draw: (g) => wrkBox(g, c.box.x, c.box.y, 'open') };
      c.boxDr.sy = c.box.y + 9;
      list.push(c.boxDr);
    }
    for (const w of c.workers) if (w.vis && !w.gone) { w.dr.sy = w.y; list.push(w.dr); }
  }
  return list;
}
