/* web/pixel/moves.js : déplacer quelqu'un dans l'immeuble, pour l'oeil seulement */
/*
 * Moving someone by hand, for the eye only: a drag carries a person onto another floor and the building shows them
 * there from then on (a desk in the open space of that floor). Nothing changes in Boite. Shares one scope with the
 * other web/pixel files: the public names are MOVES, moveApply, moveRealFloor, movedTo, moveBack, moveCanCarry,
 * moveStart, moveDrag, moveDrop, moveCancel, moveTick and drawMove; every other top-level name wears `mov`.
 *
 * Choices recorded here:
 *  - The places live in localStorage 'bureau.places' as [[threadId, projectId], ...], the latest last, 300 at most.
 *    A place whose project has no floor is ignored but kept: it applies again when the floor comes back.
 *  - moveApply(office) is the office the building draws: a moved agent leaves its team for a team of its own on the
 *    new floor ('place:' + project). It keeps its parentId, so the floor plan, which finds none of its managers
 *    there, seats it in the open space. talk.js, journal.js and the HUD keep reading the real office.
 *  - A drag that starts on a person of a floor (floor view only, nobody in the lift or the stairs) carries them; the
 *    floor under the point gets a frame and its name; near the top or the bottom of the scene the building scrolls.
 *    Dropping them on their own floor puts them back; Escape or a second finger cancels.
 */

const MOVES = { places: new Map(), carry: null };
const movKey = 'bureau.places';
const movMax = 300;
const movEdge = 56;          // CSS px from the top or the bottom of the scene where a carry scrolls the building
const movScroll = 520;       // logical px per second of that scroll, at the very edge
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

/* ------------------------------ carrying ------------------------------ */

/** True when a press on that person may turn into a carry: floor view, somebody on a floor, not coming or going. */
function moveCanCarry(id) {
  if (NAV.mode !== 'floor') return false;
  const p = personById(id);
  return !!(p && p.present && p.visible && !p.tz && !p.leaving && !p.gone && !p.arrival && p.floor && p.trip === 0);
}

/** The ground under (sx, sy), CSS px on the canvas: the index of the floor there, -1 outside the building. */
function movOver(c) {
  const w = floorCam.screenToWorld(c.sx, c.sy);
  c.wx = w.x + c.dx;
  c.wy = w.y + c.dy;
  const i = floorAtY(w.y, FLOORS.length);
  c.over = i >= 0 && FLOORS[i] && !FLOORS[i].ghost && FLOORS[i].plan ? i : -1;
}

/** Picks the person up from the press point (sx, sy). False when nobody can be carried from there. */
function moveStart(id, sx, sy) {
  if (!moveCanCarry(id)) return false;
  const p = personById(id);
  const w = floorCam.screenToWorld(sx, sy);
  const fx = STAIRS_W + p.x, fy = p.floor.y + p.floor.dy + p.y;
  const ghost = Object.create(p);
  ghost.pose = 'walk'; ghost.dir = 'down'; ghost.seated = false; ghost.alpha = 1; ghost.nod = 0; ghost.prop = null;
  MOVES.carry = { id, p, ghost, dx: fx - w.x, dy: fy - w.y, sx, sy, wx: fx, wy: fy, over: p.floor.index };
  movOver(MOVES.carry);
  p.held = true;
  navUnfollow();
  soundPlay('click');
  return true;
}

function moveDrag(sx, sy) {
  const c = MOVES.carry;
  if (!c) return;
  c.sx = sx;
  c.sy = sy;
  movOver(c);
}

function moveCancel() {
  const c = MOVES.carry;
  if (!c) return;
  MOVES.carry = null;
  c.p.held = false;
}

/** Lets the person go: on another floor they move there (they walk to the lift), on their own floor they come back. */
function moveDrop() {
  const c = MOVES.carry;
  if (!c) return;
  moveCancel();
  const office = getOffice();
  const fl = c.over >= 0 ? FLOORS[c.over] : null;
  if (!fl || !office || c.p.gone) return;
  movLoad();
  const real = moveRealFloor(office, c.id);
  if (real === undefined) return;
  const was = MOVES.places.has(c.id) ? MOVES.places.get(c.id) : real;
  if (fl.id === was) { soundPlay('click'); return; }
  MOVES.places.delete(c.id);
  if (fl.id !== real) MOVES.places.set(c.id, fl.id);
  movSave();
  const who = c.p.info && c.p.info.title ? c.p.info.title : 'Cet agent';
  toast(fl.id === real ? who + ' retourne à sa place, ' + movFloorName(fl) + '.' : who + ' part au ' + movFloorName(fl) + '.', 2500);
  soundPlay('ding');
  movReapply(c.id);
}

function movFloorName(fl) {
  return fl.index <= 0 ? 'rez-de-chaussée' : fl.title;
}

/** Every frame: near the top or the bottom of the scene, a carry scrolls the building. */
function moveTick(dt) {
  const c = MOVES.carry;
  if (!c) return;
  if (NAV.mode !== 'floor' || c.p.gone) { moveCancel(); return; }
  const h = floorCam.viewH;
  let k = 0;
  if (c.sy < movEdge) k = -(1 - Math.max(0, c.sy) / movEdge);
  else if (c.sy > h - movEdge) k = 1 - Math.max(0, h - c.sy) / movEdge;
  if (k) NAV.ty += k * movScroll * dt;
  movOver(c);
}

/** Over the building, buffer space of the floor camera: the frame of the floor under the point, its name, the carried person. */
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
  }
  const gx = Math.round(c.wx - cam.x), gy = Math.round(c.wy - cam.y);
  rect(g, gx - 3, gy + 6, 7, 1, 'ink');   // the shadow, under the lifted feet
  pplDraw(g, c.ghost, gx, gy, T);
  if (fl) {
    const text = movFloorName(fl), tw = textWidth(text);
    const lx = gx - (tw >> 1), ly = gy - 32;
    rect(g, lx - 3, ly - 2, tw + 6, FONT_H + 4, 'ink');
    drawText(g, text, lx, ly, 'white');
  }
}
