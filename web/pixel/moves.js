/* web/pixel/moves.js : prendre quelqu'un en main, pour l'oeil seulement */
/*
 * Taking someone in hand, for the eye only: a drag hangs a person under the pointer, by the head, like a Mii on a
 * Wii: they swing like a pendulum with the hand, kick and wave, now and then they say something. Let go, they fall
 * to the floor, lie dizzy for a moment, kneel and shake themselves, then get on with their life from where they
 * stand. On their own floor they land on the free cell nearest to where the feet were; on another floor the building
 * shows them there from then on (a desk in the open space of that floor). Nothing changes in Boite. Shares one scope
 * with the other web/pixel files: the public names are MOVES, moveApply, moveRealFloor, movedTo, moveBack,
 * moveCanCarry, moveStart, moveDrag, moveDrop, moveCancel, moveTick and drawMove; every other top-level name wears
 * `mov` (the pure helpers movSwingStep, movFallStep and movLandCell are tested on their own). docs/vue-pixel.md 2.19.
 *
 * Choices recorded here:
 *  - The places live in localStorage 'bureau.places' as [[threadId, projectId], ...], the latest last, 300 at most.
 *    A place whose project has no floor is ignored but kept: it applies again when the floor comes back. Putting
 *    someone down on the floor they are on keeps nothing.
 *  - moveApply(office) is the office the building draws: a moved agent leaves its team for a team of its own on the
 *    new floor ('place:' + project). It keeps its parentId, so the floor plan, which finds none of its managers
 *    there, seats it in the open space. talk.js, journal.js and the HUD keep reading the real office.
 *  - A drag that starts on a person of a floor (floor view only, nobody in the lift or the stairs, nobody in a talk)
 *    takes them in hand. The person state lives in `p.hand` (people.js draws what is not the held phase) and in one
 *    generator (movHand) from the pick up to the end of the get up; `p.trip` keeps every other behaviour away
 *    meanwhile, so a change of state waits and no talk takes them. Held, they are not visible to the floor (no
 *    state bubble left behind); the floor under the shadow gets a frame and its name, the cell they would land on
 *    gets corner marks; near the top or the bottom of the scene the building scrolls.
 *  - The ground point is under the feet, `movLift` px below them: the pointer holds the head, the body hangs `movHang`
 *    px below it and leans against the hand's speed (movSwingStep: a damped spring, so it rocks back after a stop).
 *  - Escape, a second finger, a drop outside a floor or on a floor still being built: they fall back where they were.
 *  - prefers-reduced-motion: a small lean, no kicking, a short fall without the lying and getting up, no dust.
 */

const MOVES = { places: new Map(), carry: null };
const movKey = 'bureau.places';
const movMax = 300;
const movEdge = 56;          // CSS px from the top or the bottom of the scene where a carry scrolls the building
const movScroll = 520;       // logical px per second of that scroll, at the very edge
const movLift = 14;          // px between the feet and the floor while somebody is held
const movHang = 18;          // px from the hand (row 1 of the sprite) to the feet (row 19)
const movGravity = 560;      // px/s² of a fall
const movEaseIn = 0.16;      // seconds a person takes to rise from where they stood to the hand
const movSwingK = 62;        // stiffness of the lean (rad/s² per rad): about 1.25 s per swing
const movSwingC = 3.4;       // damping: it takes four or five swings to rest
const movSwingMax = 0.78;    // rad, the widest lean (a bit over 44 degrees)
const movSwingGain = 1 / 300;   // rad of lean per px/s of hand speed
const movSays = ['Hé !', 'Pose-moi !', 'Waouh !', 'Doucement !', 'Wouhou !'];
let movLoaded = false;

function movLoad() {
  if (movLoaded) return;
  movLoaded = true;
  try {
    const raw = localStorage.getItem(movKey);
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return;
    for (const e of list) if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string') MOVES.places.set(e[0], e[1]);
  } catch (e) { /* no storage or a broken value: nobody moved */ }
}

function movSave() {
  while (MOVES.places.size > movMax) MOVES.places.delete(MOVES.places.keys().next().value);
  try { localStorage.setItem(movKey, JSON.stringify(Array.from(MOVES.places))); } catch (e) { /* private mode: kept for this page only */ }
}

/** The projects that have a floor in this office: '' (the ground floor), the known projects, the projects of a team. */
function movFloors(office) {
  const ids = new Set(['']);
  for (const p of office.projects || []) if (p && typeof p.id === 'string' && p.id !== '') ids.add(p.id);
  for (const t of office.teams || []) if (t.agents && t.agents.length) ids.add(t.projectId == null ? '' : t.projectId);
  return ids;
}

function movName(office, id) {
  const p = (office.projects || []).find((q) => q && q.id === id);
  return p && p.name ? p.name : null;
}

/** The office the building draws: every moved agent stands on the floor it was carried to. The same object when nobody moved. */
function moveApply(office) {
  movLoad();
  if (!office || !office.teams || !MOVES.places.size) return office;
  const floors = movFloors(office);
  const teams = [];
  const extra = new Map();   // project id -> team of the agents carried there
  let changed = false;
  for (const t of office.teams) {
    const pid = t.projectId == null ? '' : t.projectId;
    let kept = null;
    for (let k = 0; k < t.agents.length; k++) {
      const a = t.agents[k], to = MOVES.places.get(a.id);
      if (to === undefined || to === pid || !floors.has(to)) { if (kept) kept.push(a); continue; }
      if (!kept) kept = t.agents.slice(0, k);
      let x = extra.get(to);
      if (!x) {
        x = { id: 'place:' + to, title: '', projectId: to === '' ? null : to, projectName: movName(office, to), agents: [], mission: null, lastActivity: 0 };
        extra.set(to, x);
      }
      x.agents.push(a);
      if ((t.lastActivity || 0) > x.lastActivity) x.lastActivity = t.lastActivity || 0;
    }
    if (kept) { changed = true; teams.push(Object.assign({}, t, { agents: kept })); }
    else teams.push(t);
  }
  if (!changed) return office;
  for (const x of extra.values()) teams.push(x);
  return Object.assign({}, office, { teams });
}

/** The project of the floor an agent really works on (its team's), from the real office; undefined when it is not there. */
function moveRealFloor(office, id) {
  for (const t of (office && office.teams) || []) {
    for (const a of t.agents) if (a.id === id) return t.projectId == null ? '' : t.projectId;
  }
  return undefined;
}

/** The floor an agent was carried to (a Floor), or null when it sits where Boite puts it. */
function movedTo(id) {
  movLoad();
  const office = getOffice();
  const to = MOVES.places.get(id);
  if (to === undefined || !office || moveRealFloor(office, id) === to) return null;
  return floorById(to);
}

/** Puts an agent back on its own floor. True when it had been moved. */
function moveBack(id) {
  movLoad();
  if (!MOVES.places.delete(id)) return false;
  movSave();
  movReapply(id);
  return true;
}

function movReapply(id) {
  const office = getOffice();
  if (office) applyOffice(office);
  const px = window.Pixel;
  if (px && typeof px.onMove === 'function') { try { px.onMove(id); } catch (e) { /* the page's handler */ } }
}

/* ------------------------------ pure helpers ------------------------------ */

/**
 * One step of the lean of a person hung by the head. s = { th, w }: the angle (positive: the feet to the right) and its
 * speed. The body lags against the hand: the lean aims at -vx * gain (vx: px/s of the hand), a spring pulls it there
 * and a damper wears the rocking out, so it overshoots and swings back after the hand stops. `sway` is a slow
 * rocking added to the aim so that a hand held still does not freeze the body. Reduced motion: a quarter of the lean.
 */
function movSwingStep(s, vx, dt, reduced, sway) {
  const lim = reduced ? movSwingMax / 4 : movSwingMax;
  const aim = clamp(-vx * movSwingGain + (reduced ? 0 : sway || 0), -lim, lim);
  const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
  for (let i = 0; i < n; i++) {
    s.w += (-movSwingK * (s.th - aim) - movSwingC * s.w) * h;
    s.th += s.w * h;
  }
  const hard = lim * 1.2;
  if (s.th > hard) { s.th = hard; if (s.w > 0) s.w = 0; }
  else if (s.th < -hard) { s.th = -hard; if (s.w < 0) s.w = 0; }
}

/**
 * One step of a fall (or a hop): s = { h, vh }, the height above the floor and its speed (px, px/s). Returns 0 while in the
 * air, else the speed of the impact (always above 0), with h and vh back to 0.
 */
function movFallStep(s, dt) {
  s.vh -= movGravity * dt;
  s.h += s.vh * dt;
  if (s.h > 0) return 0;
  const speed = -s.vh;
  s.h = 0;
  s.vh = 0;
  return speed > 0 ? speed : 0.001;
}

/**
 * The cell somebody put down at plan px (px, py) lands on: that one when it can be walked on, else the nearest free one
 * (freeCellNear), never inside the council room (its door's front instead). Outside the plate: the nearest cell of it.
 */
function movLandCell(plan, px, py) {
  const cx = clamp(Math.floor(px / CELL), 0, plan.cols - 1), cy = clamp(Math.floor(py / CELL), 0, plan.rows - 1);
  let c = freeCellNear(plan, cx, cy);
  const room = plan.council;
  if (room && room.rect && c[0] >= room.rect.x && c[0] < room.rect.x + room.rect.w && c[1] >= room.rect.y && c[1] < room.rect.y + room.rect.h) {
    c = freeCellNear(plan, room.door.x, room.door.y + 1);
  }
  return c;
}

/* ------------------------------ carrying ------------------------------ */

/** True when a press on that person may turn into a carry: floor view, somebody on a floor, not coming or going, not in a talk. */
function moveCanCarry(id) {
  if (NAV.mode !== 'floor') return false;
  const p = personById(id);
  return !!(p && p.present && p.visible && !p.tz && !p.leaving && !p.gone && !p.arrival && !p.arriving && !p.conv && !p.hand && p.floor && p.trip === 0);
}

function movEase(k) {
  return k * k * (3 - 2 * k);
}

/** Where the person is for the pointer (sx, sy): feet, ground under them, the floor and the landing cell there. Reads c.s.th and c.e. */
function movPlace(c) {
  const w = floorCam.screenToWorld(c.sx, c.sy);
  c.px = w.x;
  c.py = w.y;
  const th = c.s.th, tx = w.x + movHang * Math.sin(th), ty = w.y + movHang * Math.cos(th);
  c.fx = c.fx0 + (tx - c.fx0) * c.e;
  c.fy = c.fy0 + (ty - c.fy0) * c.e;
  c.gx = c.fx;
  c.gy = c.fy + movLift * c.e;
  const i = floorAtY(c.gy, FLOORS.length);
  c.over = i >= 0 && FLOORS[i] && !FLOORS[i].ghost && FLOORS[i].plan ? i : -1;
}

/** Takes the person out of their life and into the hand: the state of p.hand and the generator that runs it to the end. Returns the state. */
function movGrab(p) {
  personCancel(p);
  const s = { phase: 'held', t: 0, ph: 0, th: 0, w: 0, h: 0, vh: 0, say: '', sayT: 0, go: false, tx: 0, ty: 0 };
  p.hand = s;
  p.held = true;
  p.visible = false;
  p.trip++;
  p.seated = false;
  p.seatId = null;
  p.pose = 'stand';
  p.dir = 'down';
  p.co = movHand(p);
  return s;
}

/** Picks the person up from the press point (sx, sy). False when nobody can be carried from there. */
function moveStart(id, sx, sy) {
  if (!moveCanCarry(id)) return false;
  const p = personById(id);
  const fx = STAIRS_W + p.x, fy = p.floor.y + p.floor.dy + p.y;
  const w = floorCam.screenToWorld(sx, sy);
  const s = movGrab(p);
  const c = { id, p, s, fx0: fx, fy0: fy, sx, sy, px: w.x, py: w.y, lx: w.x, vx: 0, k: 0, e: 0, t: 0, fx, fy, gx: fx, gy: fy, over: p.floor.index, nextSay: rnd(0.35, 1.1) };
  MOVES.carry = c;
  movPlace(c);
  navUnfollow();
  soundPlay('click');
  return true;
}

function moveDrag(sx, sy) {
  const c = MOVES.carry;
  if (!c) return;
  c.sx = sx;
  c.sy = sy;
  movPlace(c);
}

/** Lets go: the person is in the air above (s.tx, s.ty) and falls. */
function movLetGo(p, s) {
  s.go = true;
  s.phase = 'fall';
  p.held = false;
  p.visible = !p.gone;
}

/** The person falls back where they were: they never moved while held. */
function movFallBack(c) {
  const p = c.p, s = c.s;
  if (p.gone || p.hand !== s) return;
  s.tx = p.x;
  s.ty = p.y;
  s.h = movLift + 8;
  s.vh = 0;
  movLetGo(p, s);
}

/** Puts the person on floor fl at `cell`, in the air where the feet were (plan px of that floor), about to fall onto the cell. */
function movRelease(c, fl, cell) {
  const p = c.p, s = c.s, plan = fl.plan;
  const gx = clamp(c.gx - STAIRS_W, 4, plan.width - 4), gy = clamp(c.gy - (fl.y + fl.dy), 7, PLATE_H - 1);
  personRelocate(p, fl, cell[0], cell[1]);
  s.tx = p.x;
  s.ty = p.y;
  p.x = gx;
  p.y = gy;
  s.h = movLift * c.e;
  s.vh = 0;
  movLetGo(p, s);
}

/** Escape, a second finger, a lost pointer: the person falls back where they were. */
function moveCancel() {
  const c = MOVES.carry;
  if (!c) return;
  MOVES.carry = null;
  movFallBack(c);
}

/**
 * Lets the person go. On the floor they are on: they fall onto the cell below the feet and carry on from there. On another
 * floor: they are put there (the place is kept, they go on being shown there); on a floor still being built, outside the
 * building or with nothing to go back to: they fall back where they were.
 */
function moveDrop() {
  const c = MOVES.carry;
  if (!c) return;
  MOVES.carry = null;
  const p = c.p;
  const office = getOffice();
  const fl = c.over >= 0 ? FLOORS[c.over] : null;
  if (!fl || !office || p.gone || p.leaving) { movFallBack(c); return; }
  movLoad();
  const real = moveRealFloor(office, c.id);
  if (real === undefined) { movFallBack(c); return; }
  const cell = movLandCell(fl.plan, c.gx - STAIRS_W, c.gy - (fl.y + fl.dy));
  if (fl === p.floor) { movRelease(c, fl, cell); return; }
  const was = MOVES.places.has(c.id) ? MOVES.places.get(c.id) : real;
  const changed = fl.id !== was;
  if (changed) {
    MOVES.places.delete(c.id);
    if (fl.id !== real) MOVES.places.set(c.id, fl.id);
    movSave();
    const who = p.info && p.info.title ? p.info.title : 'Cet agent';
    toast(fl.id === real ? who + ' retourne à sa place, ' + movFloorName(fl) + '.' : who + ' part au ' + movFloorName(fl) + '.', 2500);
    soundPlay('ding');
  }
  if (fl.p !== undefined && fl.p < 1) movFallBack(c);   // a floor still being built takes nobody: they walk there once it is done
  else movRelease(c, fl, cell);
  if (changed) movReapply(c.id);
}

function movFloorName(fl) {
  return fl.index <= 0 ? 'rez-de-chaussée' : fl.title;
}

/* ------------------------------ the fall and the get up ------------------------------ */

/** Waits `seconds` of simulated time, the clock of the phase running; `hop`: the height is stepped too (a small bounce). */
function* movWait(s, seconds, hop) {
  let t = 0;
  while (t < seconds) {
    const dt = (yield) || 0.016;
    t += dt;
    s.t += dt;
    if (hop) movFallStep(s, dt);
  }
}

/** A few puffs of dust at the feet of p, thrown to both sides (nothing under reduced motion). */
function movDust(p) {
  if (REDUCED) return;
  const layer = p.floor.index;
  for (let i = 0; i < 7; i++) {
    const side = i % 2 ? 1 : -1;
    emitParticle(layer, PART.dust, p.x + side * rnd(1, 4), p.y - 1, side * rnd(10, 34), rnd(-9, -1), rnd(0.35, 0.6));
  }
  emitParticle(layer, PART.puff, p.x - 5, p.y - 2, -14, -4, 0.45);
  emitParticle(layer, PART.puff, p.x + 5, p.y - 2, 14, -4, 0.45);
}

/** From the let go to standing again: fall, impact, lying dizzy, kneeling, shaking off. Ends upright on the cell. About 1.6 s. */
function* movFall(p, s) {
  const fl = p.floor;
  s.phase = 'fall';
  s.t = 0;
  let hit = 0;
  while (!hit) {
    const dt = (yield) || 0.016;
    s.t += dt;
    s.ph += dt * 9;
    s.th *= Math.exp(-12 * dt);
    const k = Math.min(1, 14 * dt);
    p.x += (s.tx - p.x) * k;
    p.y += (s.ty - p.y) * k;
    hit = movFallStep(s, dt);
  }
  p.x = s.tx;
  p.y = s.ty;
  s.th = 0;
  s.w = 0;
  s.h = 0;
  s.phase = 'land';
  s.t = 0;
  if (typeof soundAt === 'function') soundAt('door', fl, p.x, { gain: 0.45 });
  movDust(p);
  yield* movWait(s, REDUCED ? 0.1 : 0.14);
  if (REDUCED) return;
  s.phase = 'flat';
  s.t = 0;
  s.vh = 42;
  yield* movWait(s, 0.5, true);
  s.phase = 'kneel';
  s.t = 0;
  s.h = 0;
  s.vh = 0;
  yield* movWait(s, 0.32);
  s.phase = 'shake';
  s.t = 0;
  yield* movWait(s, 0.34);
}

/** The life of a person in hand, from the pick up (the pointer drives p.hand meanwhile) to the end of the get up. */
function* movHand(p) {
  const s = p.hand;
  try {
    while (!s.go) yield;
    yield* movFall(p, s);
  } finally {
    if (p.hand === s) p.hand = null;
    p.held = false;
    if (!p.gone) p.visible = true;
    p.trip = Math.max(0, p.trip - 1);
    p.pose = 'stand';
    p.dir = 'down';
  }
}

/** Every frame: the lean and the kicking of the person held, what they say, the scroll near the edges. */
function moveTick(dt) {
  const c = MOVES.carry;
  if (!c) return;
  if (NAV.mode !== 'floor' || c.p.gone || c.p.leaving) { moveCancel(); return; }
  const h = floorCam.viewH;
  let k = 0;
  if (c.sy < movEdge) k = -(1 - Math.max(0, c.sy) / movEdge);
  else if (c.sy > h - movEdge) k = 1 - Math.max(0, h - c.sy) / movEdge;
  if (k) NAV.ty += k * movScroll * dt;
  const s = c.s;
  c.t += dt;
  c.k = Math.min(1, c.k + dt / movEaseIn);
  c.e = movEase(c.k);
  if (dt > 0) {
    const w = floorCam.screenToWorld(c.sx, c.sy);
    c.vx += ((w.x - c.lx) / dt - c.vx) * Math.min(1, 14 * dt);   // the hand's speed, smoothed: pointer events come at their own pace
    c.lx = w.x;
  }
  movSwingStep(s, c.vx, dt, REDUCED, 0.07 * Math.sin(c.t * 2.6));
  s.ph += REDUCED ? 0 : dt * (5 + 5 * Math.min(1, Math.abs(c.vx) / 160));
  s.t += dt;
  if (s.sayT > 0) { s.sayT -= dt; if (s.sayT <= 0) s.say = ''; }
  c.nextSay -= dt;
  if (c.nextSay <= 0) {
    c.nextSay = rnd(2.6, 4.6);
    if (s.sayT <= 0 && rnd(0, 1) < 0.6) { s.say = pick(movSays); s.sayT = 1.3; }
  }
  movPlace(c);
}

/* ------------------------------ drawing ------------------------------ */

/** A speech bubble of ink and white, centred on cx, its tail on the point (cx, y + FONT_H + 4). */
function movBubble(g, text, cx, y) {
  const tw = textWidth(text), w = tw + 8, h = FONT_H + 4, x = cx - (w >> 1);
  rect(g, x + 1, y, w - 2, h, 'ink');
  rect(g, x, y + 1, w, h - 2, 'ink');
  rect(g, x + 1, y + 1, w - 2, h - 2, 'white');
  rect(g, cx - 1, y + h, 3, 1, 'white');
  rect(g, cx - 2, y + h, 1, 1, 'ink');
  rect(g, cx + 2, y + h, 1, 1, 'ink');
  rect(g, cx - 1, y + h + 1, 3, 1, 'ink');
  drawText(g, text, x + 4, y + 2, 'ink');
}

/** Corner marks of one cell (8 px) at (x, y), buffer px. */
function movCellMarks(g, x, y, colour) {
  for (let i = 0; i < 2; i++) {
    const cx = x + i * 7, dx = i ? -2 : 0;
    rect(g, cx, y, 1, 3, colour); rect(g, cx + dx, y, 3, 1, colour);
    rect(g, cx, y + 5, 1, 3, colour); rect(g, cx + dx, y + 7, 3, 1, colour);
  }
}

/** Over the building, buffer space of the floor camera: the frame of the floor under the feet, the landing cell, the shadow, the person, the hand. */
function drawMove(g, cam, T) {
  const c = MOVES.carry;
  if (!c) return;
  g.setTransform(1, 0, 0, 1, 0, 0);
  const fl = c.over >= 0 ? FLOORS[c.over] : null;
  if (fl) {
    const x = Math.round(STAIRS_W - cam.x), y = Math.round(fl.y + fl.dy - cam.y), w = fl.plan.width, h = PLATE_H;
    rect(g, x, y, w, 2, 'lampHi');
    rect(g, x, y + h - 2, w, 2, 'lampHi');
    rect(g, x, y, 2, h, 'lampHi');
    rect(g, x + w - 2, y, 2, h, 'lampHi');
    const cell = movLandCell(fl.plan, c.gx - STAIRS_W, c.gy - (fl.y + fl.dy));
    movCellMarks(g, x + cell[0] * CELL, y + cell[1] * CELL, 'lampHi');
  }
  const gx = Math.round(c.gx - cam.x), gy = Math.round(c.gy - cam.y);
  const fx = Math.round(c.fx - cam.x), fy = Math.round(c.fy - cam.y);
  rect(g, gx - 3, gy - 1, 7, 1, 'ink');   // the shadow, on the floor under the feet
  rect(g, gx - 2, gy, 5, 1, 'ink');
  personDrawHeld(g, c.p, fx, fy, T);
  const pv = spritePivot(fx, fy, c.s.th);
  rect(g, pv.x - 2, pv.y - 3, 5, 4, 'ink');   // the hand, a white mitt on the hair
  rect(g, pv.x - 1, pv.y - 2, 3, 2, 'white');
  if (c.s.say) movBubble(g, c.s.say, Math.round(pv.x), Math.max(2, Math.round(pv.y) - 24));
  if (fl) {
    const text = movFloorName(fl), tw = textWidth(text);
    const lx = gx - (tw >> 1), ly = gy + 11;   // under the landing cell (8 px tall around the shadow)
    rect(g, lx - 3, ly - 2, tw + 6, FONT_H + 4, 'ink');
    drawText(g, text, lx, ly, 'white');
  }
}
