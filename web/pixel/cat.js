/* web/pixel/cat.js : le chat de bureau, pour l'oeil seulement */
/*
 * An office cat, for the eye only. Now and then a cat comes up the stairs or out of the lift of the floor in view, strolls
 * between the desks, finds a free one, sits a moment, hops onto its keyboard, turns round and sleeps there; then it wakes,
 * stretches, hops down and goes away. Nothing changes in Boite. Shares one scope with the other web/pixel files: the public
 * names are CAT, CAT_CHOICES, catInit, catChoice, catSetChoice, catTick, catDrawables, drawCatOver, catAt, catPoke,
 * catCanCarry, catHeld, catGrab, catDrag, catDrop, catCancel, drawCatHeld, catTrigger, catState and catPreview; every other
 * top-level name wears `kit`. docs/vue-pixel.md 2.22.
 *
 * Rules:
 *  - Three cats, from the mockups of 2026-12-11. 'roux': a red tabby that sleeps curled in a ball and answers « Miaou ? ».
 *    'noir': a black cat with white paws that sleeps as a loaf, and the free screen under it types z's on its own. 'gris':
 *    a grey tabby, the traveller, that on its way rubs once against the legs of somebody standing still near it (56 px,
 *    somebody in a talk or busy at something first; « Rrrr... »; it follows them twice when they shift), sleeps
 *    stretched out with its tail hanging from the desk, and can be taken in hand by the scruff. The setting lives in
 *    localStorage 'bureau.chat': 'hasard' (the default: one of the three at random for each visit), 'roux', 'noir', 'gris'
 *    or 'non'; « Réglages » has its choice.
 *  - One visit at a time in the whole building, on the floor in view when it starts (floor view, a built floor). The first
 *    one 4 to 10 s after the page opens, the next 20 to 60 s after each one. It sleeps 30 to 70 s.
 *  - A free keyboard: a desk with nobody seated at it, no works, not the desk of a chef's office; one with no owner first,
 *    else one whose agent is away (at the coffee machine, in a talk...); one the cat can walk to, at random. None: it
 *    strolls to a free spot, sits a while and goes. Somebody who sits at the desk, or works on it, wakes the cat up and
 *    sends it away; a new plan of the floor keeps it on the same desk when that one is still there.
 *  - A click: it answers for 1.4 s (a bubble and a meow; an eye opens when it sleeps, it sits to mew when it walks). A drag
 *    on the grey one takes it in hand: it dangles under the pointer, mews, and let go it lands on its feet on the free
 *    cell nearest to where it is let go on its own floor (where it was, when let go elsewhere), sits a moment and goes.
 *    Escape or a second finger: it falls back where it was. It is drawn on the label layer meanwhile, like moves.js.
 *  - Cats are not people: not in PEOPLE, no card, not in the counters. Drawn in the sorted drawables of the floor
 *    (catDrawables), its bubble after the bubbles of the floor (drawCatOver, the labels give way: bubbleReserve).
 *  - prefers-reduced-motion: no hop arc, no z's rising, no twitch, no rubbing jitter, no step frames.
 *  - Nothing is allocated per frame (2.12): the paths are worked out at each change of state only.
 * Units: plan px of the floor, like people.js; the feet of the cat at (x, y), `lift` px above the ground when it hops.
 */

const CAT = { choice: 'hasard', visit: null, wait: 0 };   // visit: the cat on a floor now, or null; wait: seconds before the next one
const CAT_CHOICES = { hasard: 'Au hasard', roux: 'Roux, en boule', noir: 'Noir, en pain', gris: 'Gris, le voyageur', non: 'Pas de chat' };
const kitKey = 'bureau.chat';
const kitKinds = ['roux', 'noir', 'gris'];
const kitLooks = {
  roux: { colours: { b: 'lamp', s: 'pot', w: 'wallHi', e: 'ink', c: 'pot', p: 'red', f: 'pot', k: 'ink' }, sleep: ['ball', 'ballT', 'ballE'], says: 'Miaou ?', screen: false, rub: false, grab: false },
  noir: { colours: { b: 'ink', s: 'night', w: 'white', e: 'lamp', c: 'steelD', p: 'night', f: 'white', k: 'red' }, sleep: ['loaf', 'loaf', 'loafUp'], says: 'Miaou !', screen: true, rub: false, grab: false },
  gris: { colours: { b: 'steel', s: 'steelD', w: 'steelL', e: 'leafL', c: 'steelD', p: 'skinA', f: 'steelL', k: 'ink' }, sleep: ['long', 'longT', 'longE'], says: 'Rrrr...', screen: false, rub: true, grab: true },
};
/*
 * Shapes, facing right, the feet on the last row (or on row kitBase). Letters: b coat, s stripes, w light fur, e eye, c closed
 * eye, p nose, f paws, k open mouth; '.' nothing. Each cat gives the colour of every letter (kitLooks).
 */
const kitShapes = {
  walk0: ['s.........b.b.', '.s........bbbb', '..bbsbbsbbbbeb', '..bbbbbbbbbbwp', '..bsbbsbbbbww.', '...bwwwwwbbw..', '...b.b...b.b..', '...f.f...f.f..'],
  walk1: ['.s........b.b.', 's.........bbbb', '..bbsbbsbbbbeb', '..bbbbbbbbbbwp', '..bsbbsbbbbww.', '...bwwwwwbbw..', '....bb...bb...', '....ff...ff...'],
  sit: ['......b.b..', '......bbbb.', '......bbeb.', '......bbwp.', '.....bbww..', '....bbbww..', '...bsbbww..', 's.bbbbbww..', 'sssbbbbff..'],
  meow: ['......b.b..', '......bbbb.', '......bbeb.', '......bbkp.', '.....bbww..', '....bbbww..', '...bsbbww..', 's.bbbbbww..', 'sssbbbbff..'],
  stretch: ['....bsbsb.....', 's..bbbbbbb.b.b', '.s.bbbbbbbbbbb', '..bbwwwwwbbbeb', '..bb.....bbbwp', '..b.......bw..', '..b.......b...', '..f.......f...'],
  ball: ['...bsbsb....', '..bbbbbbbb.b', '.bsbbsbbbbbb', '.bbbbbbbbcbb', 'sbbbbbbbbbww', '.ssssssbbww.'],
  ballT: ['...bsbsb....', '..bbbbbbbb.b', '.bsbbsbbbbbb', 'sbbbbbbbbcbb', '.bbbbbbbbbww', '.ssssssbbww.'],
  ballE: ['...bsbsb....', '..bbbbbbbb.b', '.bsbbsbbbbbb', '.bbbbbbbbebb', 'sbbbbbbbbbww', '.ssssssbbww.'],
  loaf: ['........b.b', '..bbbbbbbbb', '.bbbbbbbbcb', 'bbbbbbbbbwp', 'bbbbbbbbww.', '.bbbbbbbff.'],
  loafUp: ['.......b.b.', '.......bbbb', '..bbbbbbbeb', '.bbbbbbbbwp', 'bbbbbbbbww.', '.bbbbbbbff.'],
  long: ['.............b.b.', '.bbsbbsbbsbbbbbbb', 'bbbbbbbbbbbbbbcbp', 'bwwwwwwwwwbbbbwff', 's................', 's................', '.s...............'],
  longT: ['.............b.b.', '.bbsbbsbbsbbbbbbb', 'bbbbbbbbbbbbbbcbp', 'bwwwwwwwwwbbbbwff', 's................', '.s...............', '.s...............'],
  longE: ['.............b.b.', '.bbsbbsbbsbbbbbbb', 'bbbbbbbbbbbbbbebp', 'bwwwwwwwwwbbbbwff', 's................', 's................', '.s...............'],
  dangle: ['b.....b', 'bb...bb', 'bbbbbbb', 'bebbbeb', 'bbbpbbb', 'bbwwwbb', '.bbbbb.', '.bwwwb.', '.bwwwb.', '.bbbbb.', '.f...f.', '.f...f.', '...s...', '...s...'],
};
const kitBase = { long: 3, longT: 3, longE: 3 };   // the row that lies on the keyboard: the tail hangs below it
const kitSheets = {};            // kind -> shape name -> { right, left, w, h, base }, baked on first use
const kitSpeed = 24;             // px per second, a cat that strolls
const kitFirst = [4, 10];        // seconds before the first visit
const kitNext = [20, 60];        // seconds between two visits
const kitSleepFor = [30, 70];    // seconds asleep on a keyboard
const kitRestFor = [4, 8];       // seconds sitting on a free spot, when no desk is free
const kitSitFor = 1.1, kitHopFor = 0.45, kitTurnFor = 0.9, kitWakeFor = 1.1, kitRubFor = 2.6, kitLandFor = 0.9, kitFallFor = 0.25, kitFadeFor = 0.6;
const kitPokeFor = 1.4;          // seconds of an answer
const kitSoon = 1.5;             // seconds before the next visit after a change of the setting
const kitFadePx = 14;            // px of walk to fade in through a doorway, and out
const kitHopH = 9;               // px of the arc of a hop
const kitHeldDrop = 6;           // px between the feet of the dangling cat and its shadow
const kitHang = 13;              // px from the hand (top row of 'dangle') to the feet
const kitRubNear = 56;           // px around the grey cat where it notices somebody to rub against
const kitScanEvery = 0.4;        // seconds between two looks around
const kitList = [];
let kitLoaded = false;
let kitSeq = 0;

/* ------------------------------ setting ------------------------------ */

function kitLoad() {
  if (kitLoaded) return;
  kitLoaded = true;
  try {
    const v = localStorage.getItem(kitKey);
    if (v && Object.prototype.hasOwnProperty.call(CAT_CHOICES, v)) CAT.choice = v;
  } catch (e) { /* no storage: at random */ }
}

/** Reads the setting and sets the wait of the first visit. Called once by boot.js. */
function catInit() {
  kitLoad();
  CAT.wait = rnd(kitFirst[0], kitFirst[1]);
}

/** The setting: 'hasard', 'roux', 'noir', 'gris' or 'non'. */
function catChoice() {
  kitLoad();
  return CAT.choice;
}

/**
 * Changes the setting (kept in localStorage). A cat that no longer fits goes away at once (it fades); the next one comes
 * soon. Returns the setting now.
 */
function catSetChoice(choice) {
  kitLoad();
  if (!Object.prototype.hasOwnProperty.call(CAT_CHOICES, choice)) return CAT.choice;
  CAT.choice = choice;
  try { localStorage.setItem(kitKey, choice); } catch (e) { /* private mode: kept for this page only */ }
  const v = CAT.visit;
  if (v && (choice === 'non' || (choice !== 'hasard' && choice !== v.kind))) kitFadeAway(v, true);
  CAT.wait = Math.min(CAT.wait, kitSoon);
  return choice;
}

function kitKindFor(choice) {
  return kitLooks[choice] ? choice : kitKinds[Math.min(kitKinds.length - 1, Math.floor(rnd(0, kitKinds.length)))];
}

/* ------------------------------ where it goes ------------------------------ */

function kitFloorOk(fl) {
  return !!(fl && fl.plan && !fl.build && !fl.ghost && !(fl.p < 1));
}

/** The floor in view of the floor view, when it is built; else null. */
function kitFloorInView() {
  if (NAV.mode !== 'floor') return null;
  const fl = FLOORS[NAV.floor];
  return kitFloorOk(fl) ? fl : null;
}

/** A desk the cat may sleep on: nobody seated at it, no works, not the desk of an office. */
function kitDeskFree(fl, d) {
  if (!d || d.work || d.where.indexOf('office:') === 0) return false;
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i];
    if (p.floor === fl && p.seated && p.seatId === d.id) return false;
  }
  return true;
}

/** Somebody standing still the grey cat can rub against. */
function kitCalm(p, fl) {
  return !!(p && p.floor === fl && p.present && p.visible && !p.tz && !p.hand && !p.held && !p.seated && !p.gone && !p.leaving
    && !p.arriving && !p.arrival && p.pose !== 'walk');
}

/** The cell under a point of the plan, kept inside the grid. */
function kitCellX(plan, x) { return clamp(Math.floor(x / CELL), 0, plan.cols - 1); }
function kitCellY(plan, y) { return clamp(Math.floor(y / CELL), 0, plan.rows - 1); }

/** The doorway of a plate: the stairs on the left, the lift on the right; ox is where the cat is out of sight. */
function kitEntry(plan, left) {
  const sp = (left ? plan.spots.stairs : plan.spots.lift)[0];
  return { cx: sp ? sp.x : left ? 1 : plan.cols - 2, cy: sp ? sp.y : plan.rows - 3, ox: left ? -kitFadePx : plan.width + kitFadePx };
}

/** Cells of findPath to points in px (the middle of each cell, on its ground line). */
function kitPoints(cells) {
  const out = [];
  for (let i = 0; i < cells.length; i++) out.push([cells[i][0] * CELL + 4, cells[i][1] * CELL + 7]);
  return out;
}

/** A free desk it can walk to from cell (cx, cy), at random, one with no owner first, with its path; or null. */
function kitPickDesk(v, cx, cy) {
  const plan = v.plan;
  for (let pass = 0; pass < 2; pass++) {
    const list = [];
    for (let i = 0; i < plan.desks.length; i++) {
      const d = plan.desks[i];
      if (!d.ownerId === (pass === 0) && kitDeskFree(v.fl, d)) list.push(d);
    }
    while (list.length) {
      const i = Math.min(list.length - 1, Math.floor(rnd(0, list.length))), d = list[i];
      list.splice(i, 1);
      const cells = findPath(plan, cx, cy, d.seat.x, d.seat.y);
      if (cells) return { d, cells };
    }
  }
  return null;
}

/** A free spot of the plate it can walk to from cell (cx, cy), at random: the cells of the way there, or null. */
function kitPickSpot(plan, cx, cy) {
  for (let k = 0; k < 24; k++) {
    const x = 2 + Math.floor(rnd(0, plan.cols - 4)), y = 6 + Math.floor(rnd(0, plan.rows - 10));
    if (plan.blocked[y * plan.cols + x]) continue;
    const cells = findPath(plan, cx, cy, x, y);
    if (cells && cells.length) return cells;
  }
  return null;
}

/** Sets a walk along `path` (points in px), then the state `then`. */
function kitWalk(v, path, then) {
  v.path = path;
  v.seg = 0;
  v.state = 'walk';
  v.then = then;
  v.t = 0;
}

/** A walk to the legs of q from cell (cx, cy), after `lead`: true when there is a way. */
function kitGoRub(v, q, cx, cy, lead) {
  const plan = v.plan, right = q.cx + 1 < plan.cols && !plan.blocked[q.cy * plan.cols + q.cx + 1];
  const tx = right ? q.cx + 1 : q.cx - 1;
  if (tx < 0 || plan.blocked[q.cy * plan.cols + tx]) return false;
  const cells = findPath(plan, cx, cy, tx, q.cy);
  if (!cells) return false;
  v.who = q;
  v.side = right ? 1 : -1;
  kitWalk(v, lead.concat(kitPoints(cells), [[q.x + v.side * 7, q.y + 1]]), 'rub');
  return true;
}

/** Somebody standing still within `r` px of the cat, the nearest, somebody in a talk or busy at something first; or null. */
function kitNearCalm(v, r) {
  let best = null, bd = Infinity;
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i];
    if (!kitCalm(p, v.fl)) continue;
    const d = Math.abs(p.x - v.x) + Math.abs(p.y - v.y);
    if (d > r) continue;
    const score = d - (p.conv || (p.act && p.act !== 'walk') ? r : 0);
    if (score < bd) { bd = score; best = p; }
  }
  return best;
}

/** What it does next, from where it stands (or from the doorway `e` when it comes in): the desk, else a free spot, else the way out. */
function kitGoOn(v, e) {
  const plan = v.plan, cx = e ? e.cx : kitCellX(plan, v.x), cy = e ? e.cy : kitCellY(plan, v.y);
  const lead = e ? [[e.cx * CELL + 4, e.cy * CELL + 7]] : [];
  v.who = null;
  const pick = kitPickDesk(v, cx, cy);
  if (pick) {
    const d = pick.d;
    v.desk = d;
    kitWalk(v, lead.concat(kitPoints(pick.cells), [[d.sit.x - 8, d.sit.y]]), 'sit');
    return;
  }
  v.desk = null;
  const spot = kitPickSpot(plan, cx, cy);
  if (spot) { kitWalk(v, lead.concat(kitPoints(spot)), 'rest'); return; }
  if (e) { kitEnd(v); return; }
  kitGoOut(v);
}

/** The way out: to the nearest doorway of the plate and through it. */
function kitGoOut(v) {
  const plan = v.plan, e = kitEntry(plan, v.x < plan.width / 2);
  const cells = findPath(plan, kitCellX(plan, v.x), kitCellY(plan, v.y), e.cx, e.cy);
  kitWalk(v, (cells ? kitPoints(cells) : [[e.cx * CELL + 4, e.cy * CELL + 7]]).concat([[e.ox, e.cy * CELL + 7]]), 'gone');
  v.desk = null;
}

/** A visit begins on floor fl: the cat comes in through the stairs or the lift. */
function kitStart(fl, kind) {
  const plan = fl.plan, left = rnd(0, 1) < 0.5, e = kitEntry(plan, left), y = e.cy * CELL + 7;
  const v = {
    id: ++kitSeq, kind, look: kitLooks[kind], fl, plan, state: 'walk', then: '', t: 0, anim: 0, x: e.ox, y, x0: e.ox, y0: y,
    face: left ? 1 : -1, alpha: 0, fadeIn: true, lift: 0, jx: 0, path: [], seg: 0, desk: null, deskSy: 0, hx0: 0, hy0: 0, hx1: 0, hy1: 0,
    who: null, side: 1, rubbed: false, tries: 0, scan: 0, dur: 0, poke: 0, say: '', shape: 'walk0', hx: 0, hy: 0, ox: 0, oy: 0, dropH: 0, soon: false, dr: null,
  };
  v.dr = { sy: y, draw: (g, T) => kitDraw(g, v, T) };
  CAT.visit = v;
  kitGoOn(v, e);
  return v;
}

/** The visit is over: the next one in 20 to 60 s (soon after a change of the setting). */
function kitEnd(v) {
  if (CAT.visit === v) CAT.visit = null;
  CAT.wait = v.soon ? kitSoon : rnd(kitNext[0], kitNext[1]);
}

/** It fades out where it is (a change of the setting); `soon`: the next visit comes soon after. */
function kitFadeAway(v, soon) {
  v.soon = !!soon;
  if (v.state === 'fade') return;
  v.state = 'fade';
  v.t = 0;
}

/* ------------------------------ every step ------------------------------ */

/** Walks along the path; true at its end. */
function kitMove(v, dt) {
  let left = kitSpeed * dt;
  while (left > 0 && v.seg < v.path.length) {
    const p = v.path[v.seg], dx = p[0] - v.x, dy = p[1] - v.y, d = Math.hypot(dx, dy);
    if (Math.abs(dx) > 0.5) v.face = dx > 0 ? 1 : -1;
    if (d <= left) { v.x = p[0]; v.y = p[1]; v.seg++; left -= d; }
    else { v.x += (dx / d) * left; v.y += (dy / d) * left; left = 0; }
  }
  return v.seg >= v.path.length;
}

/** A hop from (hx0, hy0) to (hx1, hy1), k from 0 to 1. */
function kitHopAt(v, k) {
  v.x = v.hx0 + (v.hx1 - v.hx0) * k;
  v.y = v.hy0 + (v.hy1 - v.hy0) * k;
  v.lift = REDUCED ? 0 : Math.sin(Math.PI * k) * kitHopH;
}

function kitHop(v, state, x, y) {
  v.state = state;
  v.t = 0;
  v.hx0 = v.x; v.hy0 = v.y; v.hx1 = x; v.hy1 = y;
  if (Math.abs(x - v.x) > 0.5) v.face = x > v.x ? 1 : -1;
}

function kitArrive(v) {
  v.t = 0;
  if (v.then === 'gone') { kitEnd(v); return; }
  if (v.then === 'rub') {
    const q = v.who;
    if (kitCalm(q, v.fl) && Math.abs(q.x + v.side * 7 - v.x) < 6 && Math.abs(q.y + 1 - v.y) < 6) {
      v.state = 'rub';
      v.face = -v.side;
      soundAt('purr', v.fl, v.x, { gain: 0.6 });
    } else if (kitCalm(q, v.fl) && v.tries < 2) {   // they shifted a little: it follows them
      v.tries++;
      if (!kitGoRub(v, q, kitCellX(v.plan, v.x), kitCellY(v.plan, v.y), [])) kitGoOn(v, null);
    } else kitGoOn(v, null);
    return;
  }
  if (v.then === 'sit') { v.state = 'sit'; v.face = 1; return; }
  v.state = 'rest';
  v.dur = rnd(kitRestFor[0], kitRestFor[1]);
}

/** The plan of the floor was laid out again: the desk is the one with the same id and place, when there is one. */
function kitReplan(v) {
  const plan = v.fl.plan, d = v.desk;
  v.plan = plan;
  if (!d) return;
  v.desk = null;
  for (let i = 0; i < plan.desks.length; i++) {
    const n = plan.desks[i];
    if (n.id === d.id && n.x === d.x && n.y === d.y) { v.desk = n; break; }
  }
}

function kitStep(v, dt) {
  const fl = v.fl;
  if (FLOORS.indexOf(fl) < 0 || !kitFloorOk(fl)) { kitEnd(v); return; }
  if (fl.plan !== v.plan) kitReplan(v);
  v.anim += dt;
  if (v.poke > 0) v.poke = Math.max(0, v.poke - dt);
  if (v.state === 'held') return;
  v.t += dt;
  v.jx = 0;
  switch (v.state) {
    case 'walk': {
      if (v.look.rub && !v.rubbed && !v.fadeIn && (v.then === 'sit' || v.then === 'rest') && (v.scan -= dt) <= 0) {   // the grey one looks around
        v.scan = kitScanEvery;
        const q = kitNearCalm(v, kitRubNear);
        if (q && kitGoRub(v, q, kitCellX(v.plan, v.x), kitCellY(v.plan, v.y), [])) { v.rubbed = true; v.desk = null; break; }
      }
      const end = v.then === 'gone' && v.seg >= v.path.length - 1;
      if (!(v.poke > 0) || end || v.fadeIn) { if (kitMove(v, dt)) { kitArrive(v); break; } }
      if (v.fadeIn) {
        const k = Math.hypot(v.x - v.x0, v.y - v.y0) / kitFadePx;
        v.alpha = Math.min(1, k);
        if (k >= 1) v.fadeIn = false;
      } else if (end) {
        const p = v.path[v.path.length - 1];
        v.alpha = Math.min(1, Math.hypot(p[0] - v.x, p[1] - v.y) / kitFadePx);
      } else v.alpha = 1;
      break;
    }
    case 'rub': {
      const q = v.who;
      v.jx = REDUCED ? 0 : Math.round(Math.sin(v.anim * 3) * 2);
      if (v.t >= kitRubFor || !kitCalm(q, fl) || Math.abs(q.x + v.side * 7 - v.x) > 4 || Math.abs(q.y + 1 - v.y) > 4) { v.jx = 0; kitGoOn(v, null); }
      break;
    }
    case 'sit':
      if (v.t >= kitSitFor) {
        if (kitDeskFree(fl, v.desk)) { kitHop(v, 'up', v.desk.x + (v.desk.w >> 1), v.desk.y + 7); v.deskSy = v.desk.y + 13; }
        else kitGoOut(v);
      }
      break;
    case 'up':
    case 'down': {
      const k = Math.min(1, v.t / kitHopFor);
      kitHopAt(v, k);
      if (k >= 1) {
        v.lift = 0;
        if (v.state === 'up') { v.state = 'turn'; v.t = 0; }
        else kitGoOut(v);
      }
      break;
    }
    case 'turn':
      if (!kitDeskFree(fl, v.desk)) { v.state = 'wake'; v.t = 0; v.face = 1; break; }
      v.face = REDUCED ? 1 : ((v.t / kitTurnFor) * 4 | 0) % 2 ? -1 : 1;
      if (v.t >= kitTurnFor) { v.state = 'sleep'; v.t = 0; v.face = 1; v.dur = rnd(kitSleepFor[0], kitSleepFor[1]); }
      break;
    case 'sleep':
      if (v.t >= v.dur || !kitDeskFree(fl, v.desk)) { v.state = 'wake'; v.t = 0; }
      break;
    case 'wake':   // hx0, hy0: where the hop up started; it hops down on the other side of the chair
      if (v.t >= kitWakeFor) kitHop(v, 'down', v.hx0 + 18, v.hy0);
      break;
    case 'rest':
      if (v.t >= v.dur) kitGoOut(v);
      break;
    case 'land': {
      v.lift = v.t < kitFallFor ? v.dropH * (1 - (v.t / kitFallFor) * (v.t / kitFallFor)) : 0;
      if (v.t >= kitFallFor + kitLandFor) kitGoOut(v);
      break;
    }
    case 'fade':
      v.alpha = Math.max(0, v.alpha - dt / kitFadeFor);
      if (v.alpha <= 0) kitEnd(v);
      break;
  }
}

/** The shape of the cat for its state now (read by the drawing and by catAt). */
function kitShapeOf(v) {
  const poked = v.poke > 0;
  switch (v.state) {
    case 'walk': {
      if (poked && !v.fadeIn && !(v.then === 'gone' && v.seg >= v.path.length - 1)) return 'meow';
      return REDUCED || ((v.anim * 8) | 0) % 2 === 0 ? 'walk0' : 'walk1';
    }
    case 'rub': return REDUCED || ((v.anim * 3) | 0) % 2 === 0 ? 'walk0' : 'walk1';
    case 'sit': case 'rest': return poked ? 'meow' : 'sit';
    case 'land': return v.t < kitFallFor ? 'walk0' : poked ? 'meow' : 'sit';
    case 'up': case 'down': return 'walk0';
    case 'turn': return REDUCED || ((v.anim * 7) | 0) % 2 === 0 ? 'walk0' : 'walk1';
    case 'sleep': {
      const s = v.look.sleep;
      if (poked) return s[2];
      return !REDUCED && ((v.anim * 1.3) | 0) % 3 === 0 && ((v.anim * 6) | 0) % 2 === 0 ? s[1] : s[0];
    }
    case 'wake': return v.t < kitWakeFor * 0.6 ? 'stretch' : poked ? 'meow' : 'sit';
    case 'held': return 'dangle';
    default: return v.shape;
  }
}

/**
 * Every step (boot.js booSim): the visit on its floor, or the wait before the next one. A visit begins on the floor in view
 * of the floor view; it ends when its floor is gone or is no longer built.
 */
function catTick(dt) {
  kitLoad();
  const v = CAT.visit;
  if (v) {
    kitStep(v, dt);
    v.shape = kitShapeOf(v);
    return;
  }
  if (CAT.choice === 'non') return;
  if (CAT.wait > 0) { CAT.wait -= dt; return; }
  const fl = kitFloorInView();
  if (fl) kitStart(fl, kitKindFor(CAT.choice));
}

/* ------------------------------ drawing ------------------------------ */

function kitSheet(kind) {
  let s = kitSheets[kind];
  if (s) return s;
  s = kitSheets[kind] = {};
  const col = kitLooks[kind].colours;
  for (const name of Object.keys(kitShapes)) {
    const rows = kitShapes[name], w = rows[0].length, h = rows.length;
    const r = makeBuffer(w, h), l = makeBuffer(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = col[rows[y][x]];
        if (!c) continue;
        rect(r.g, x, y, 1, 1, c);
        rect(l.g, w - 1 - x, y, 1, 1, c);
      }
    }
    s[name] = { right: r.c, left: l.c, w, h, base: kitBase[name] !== undefined ? kitBase[name] : h - 1 };
  }
  return s;
}

/** Depth of the cat in the sorted drawables of its floor: on a desk, just after it; in a hop, it changes sides at the top. */
function kitDepth(v) {
  const s = v.state;
  if (s === 'turn' || s === 'sleep' || s === 'wake') return v.deskSy;
  if (s === 'up') return v.t < kitHopFor / 2 ? v.hy0 : v.deskSy;
  if (s === 'down') return v.t < kitHopFor / 2 ? v.deskSy : v.hy1;
  return v.y;
}

/** A small z of 3 x 3 px. */
function kitZed(g, x, y, c) {
  rect(g, x, y, 3, 1, c);
  rect(g, x + 1, y + 1, 1, 1, c);
  rect(g, x, y + 2, 3, 1, c);
}

/** The black cat lies on the keys: the free screen of the desk wakes up and types z's (up to six). */
function kitScreen(g, v) {
  const cx = Math.round(v.hx1), top = Math.round(v.hy1) - 7;   // the keyboard point of the hop: the middle of the desk, its top + 7
  rect(g, cx - 7, top - 8, 14, 8, 'screenD');
  const n = REDUCED || v.state === 'wake' ? 6 : Math.min(6, Math.floor(v.t * 1.4) + 1);
  for (let i = 0; i < n; i++) kitZed(g, cx - 6 + (i % 3) * 4, top - 7 + (i >= 3 ? 4 : 0), 'screen');
}

function kitDraw(g, v, T) {
  const sh = kitSheet(v.kind)[v.shape], a = v.alpha;
  if (!sh || a <= 0) return;
  const s = v.state, onDesk = s === 'turn' || s === 'sleep' || s === 'wake';
  if (a < 1) g.globalAlpha = a;
  if (v.look.screen && (s === 'sleep' || s === 'wake') && v.desk && !v.desk.ownerId) kitScreen(g, v);
  const gx = Math.round(v.x + v.jx), gy = Math.round(v.y);
  if (!onDesk) {   // its shadow on the floor
    g.globalAlpha = a * 0.45;
    rect(g, gx - 5, gy + 1, 10, 1, 'ink');
    g.globalAlpha = a;
  }
  const x = Math.round(v.x + v.jx - sh.w / 2), y = Math.round(v.y - v.lift) - sh.base;
  g.drawImage(v.face < 0 ? sh.left : sh.right, x, y);
  if (s === 'sleep' && !REDUCED && !(v.poke > 0)) {   // z, z, Z rising from the head
    for (let i = 0; i < 3; i++) {
      const k = (v.t * 0.6 + i / 3) % 1;
      g.globalAlpha = a * Math.min(1, (1 - k) * 1.6);
      kitZed(g, Math.round(v.x + 5 + k * 6 + i), Math.round(v.y - 8 - k * 14), i === 2 ? 'white' : 'lampHi');
    }
  } else if (s === 'rub' && !REDUCED) {   // a purr: short waves over the back
    const on = ((v.anim * 4) | 0) % 2;
    rect(g, gx - 3, gy - 11 - on, 2, 1, 'lampHi');
    rect(g, gx - 1, gy - 12 + on, 2, 1, 'lampHi');
    rect(g, gx + 2, gy - 11 - on, 2, 1, 'lampHi');
  }
  g.globalAlpha = 1;
}

/** The drawables a floor adds to its sorted list: the cat when it is there. Reused array. */
function catDrawables(fl) {
  kitList.length = 0;
  const v = CAT.visit;
  if (v && v.fl === fl && v.state !== 'held' && v.alpha > 0) {
    v.dr.sy = kitDepth(v);
    kitList.push(v.dr);
  }
  return kitList;
}

/** A speech bubble of ink and white, centred on cx, its top at y, its tail down to y + FONT_H + 5. */
function kitBubble(g, text, cx, y) {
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

/** The rows of a shape (its width, height and base row without baking it). */
function kitRows(name) {
  return kitShapes[name] || kitShapes.sit;
}

/** On a floor, after its bubbles (plan px): what the cat answers to a click; the labels give way to it (bubbleReserve). */
function drawCatOver(g, fl, T) {
  const v = CAT.visit;
  if (!v || v.fl !== fl || !(v.poke > 0) || v.state === 'held' || v.alpha < 0.5) return;
  const rows = kitRows(v.shape), base = kitBase[v.shape] !== undefined ? kitBase[v.shape] : rows.length - 1;
  const cx = Math.round(v.x + v.jx + v.face * 3), top = Math.round(v.y - v.lift) - base;
  const w = textWidth(v.say) + 8, y = Math.max(2, top - FONT_H - 7);
  bubbleReserve(fl, cx - (w >> 1), y, w, FONT_H + 6);
  kitBubble(g, v.say, cx, y);
}

/** Is the cat under the point (px, py), plan px of floor fl? Its drawn shape, 2 px around. */
function catAt(fl, px, py) {
  const v = CAT.visit;
  if (!v || v.fl !== fl || v.state === 'held' || v.state === 'fade' || v.alpha < 0.5) return false;
  const rows = kitRows(v.shape), w = rows[0].length, h = rows.length, base = kitBase[v.shape] !== undefined ? kitBase[v.shape] : h - 1;
  const x = Math.round(v.x + v.jx - w / 2), y = Math.round(v.y - v.lift) - base;
  return px >= x - 2 && px < x + w + 2 && py >= y - 2 && py < y + h + 2;
}

/* ------------------------------ a click, a hand ------------------------------ */

/** A click on the cat: it answers for 1.4 s. False when there is no cat to answer. */
function catPoke() {
  const v = CAT.visit;
  if (!v || v.state === 'held' || v.state === 'fade') return false;
  v.poke = kitPokeFor;
  v.say = v.look.says;
  v.shape = kitShapeOf(v);
  soundAt('meow', v.fl, v.x, { gain: 0.8 });
  return true;
}

/** Can the cat be taken in hand now? The grey one only, in the floor view, while it is there. */
function catCanCarry() {
  const v = CAT.visit;
  return !!(v && v.look.grab && NAV.mode === 'floor' && v.state !== 'held' && v.state !== 'fade' && v.alpha >= 0.5
    && !(v.state === 'land' && v.t < kitFallFor));
}

function catHeld() {
  return !!(CAT.visit && CAT.visit.state === 'held');
}

/** Takes the grey cat in hand from the press point (sx, sy), CSS px of the scene. False when it cannot. */
function catGrab(sx, sy) {
  if (!catCanCarry()) return false;
  const v = CAT.visit, s = v.state;
  // where it falls back: on a desk or in a hop, the floor beside the desk, where the hop up starts or the hop down ends
  if (s === 'up') { v.ox = v.hx0; v.oy = v.hy0; }
  else if (s === 'down') { v.ox = v.hx1; v.oy = v.hy1; }
  else if (s === 'turn' || s === 'sleep' || s === 'wake') { v.ox = v.hx0 + 18; v.oy = v.hy0; }
  else { v.ox = v.x; v.oy = v.y; }
  v.state = 'held';
  v.desk = null;
  v.who = null;
  v.lift = 0;
  v.jx = 0;
  v.alpha = 1;
  v.shape = 'dangle';
  v.poke = 1.2;
  v.say = 'Mrrraou !';
  catDrag(sx, sy);
  soundAt('meow', v.fl, v.x, { gain: 1 });
  if (typeof navUnfollow === 'function') navUnfollow();
  return true;
}

/** The hand moves to (sx, sy), CSS px of the scene. */
function catDrag(sx, sy) {
  const v = CAT.visit;
  if (!v || v.state !== 'held') return;
  const w = floorCam.screenToWorld(sx, sy);
  v.hx = w.x;
  v.hy = w.y;
}

/** Lands at (x, y) of its floor, from `h` px up. */
function kitLand(v, x, y, h) {
  v.x = x;
  v.y = y;
  v.state = 'land';
  v.t = 0;
  v.dropH = REDUCED ? 0 : h;
  v.lift = v.dropH;
  v.shape = 'walk0';
}

/** Let go: on its own floor it lands on the free cell nearest to the point under it; elsewhere it falls back where it was. */
function catDrop() {
  const v = CAT.visit;
  if (!v || v.state !== 'held') return;
  const fl = v.fl, plan = fl.plan, px = v.hx - STAIRS_W, py = v.hy + kitHang + kitHeldDrop - (fl.y + fl.dy);
  if (px >= 0 && px < plan.width && py >= 0 && py < PLATE_H) {
    const cx = kitCellX(plan, px), cy = kitCellY(plan, py), c = freeCellNear(plan, cx, cy);
    if (c[0] === cx && c[1] === cy) kitLand(v, Math.round(px), Math.round(py), kitHeldDrop + 2);
    else kitLand(v, c[0] * CELL + 4, c[1] * CELL + 7, kitHeldDrop + 2);
  } else kitLand(v, v.ox, v.oy, kitHeldDrop + 2);
  soundAt('step', fl, v.x, { gain: 0.6 });
}

/** Escape, a second finger: it falls back where it was. */
function catCancel() {
  const v = CAT.visit;
  if (!v || v.state !== 'held') return;
  kitLand(v, v.ox, v.oy, kitHeldDrop + 2);
}

/**
 * Over the building, buffer space of the floor camera, after drawMove: the shadow of the dangling cat on g, the cat, the
 * hand at its scruff and what it says on tg, the label layer scaled to the same pixels (it passes in front of the name plates).
 */
function drawCatHeld(g, tg, cam, T) {
  const v = CAT.visit;
  if (!v || v.state !== 'held') return;
  const sh = kitSheet(v.kind).dangle;
  const sway = REDUCED ? 0 : Math.round(Math.sin(T * 5) * 1);
  const hx = Math.round(v.hx - cam.x), hy = Math.round(v.hy - cam.y);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 0.45;
  rect(g, hx - 4, hy + kitHang + kitHeldDrop, 9, 1, 'ink');
  g.globalAlpha = 1;
  const k = tg ? Math.round(tg.canvas.width / g.canvas.width) : 0;
  const top = k > 0 ? tg : g;
  if (k > 0) top.setTransform(k, 0, 0, k, 0, 0);
  top.drawImage(sh.right, hx - (sh.w >> 1) + sway, hy);
  rect(top, hx - 2, hy - 3, 5, 4, 'ink');   // the hand at the scruff
  rect(top, hx - 1, hy - 2, 3, 2, 'white');
  if (v.poke > 0) kitBubble(top, v.say, hx, Math.max(2, hy - 5 - FONT_H - 6));
  top.setTransform(1, 0, 0, 1, 0, 0);
}

/* ------------------------------ trying, reading ------------------------------ */

/**
 * The cat comes now on the floor in view, for the demo and for trying (« Réglages », ?evenements=test): `kind` 'roux', 'noir'
 * or 'gris', else the setting decides. Returns { ok, text }.
 */
function catTrigger(kind) {
  kitLoad();
  if (CAT.choice === 'non') return { ok: false, text: 'Le chat est sur « Pas de chat » dans Réglages.' };
  const fl = kitFloorInView();
  if (!fl) return { ok: false, text: 'Va sur un étage construit pour essayer.' };
  const k = kitLooks[kind] ? kind : kitKindFor(CAT.choice);
  CAT.visit = null;
  kitStart(fl, k);
  return { ok: true, text: 'Le chat arrive : ' + CAT_CHOICES[k].toLowerCase() };
}

/** What the cat does now, for the tests and the captures (__pixel.cat): a copy, or null. */
function catState() {
  const v = CAT.visit;
  if (!v) return null;
  return {
    kind: v.kind, floor: v.fl.index, state: v.state, then: v.then, x: Math.round(v.x), y: Math.round(v.y), lift: Math.round(v.lift),
    alpha: v.alpha, shape: v.shape, face: v.face, desk: v.desk ? v.desk.id : null, poke: v.poke, say: v.poke > 0 ? v.say : '',
    who: v.who ? v.who.id : null, wait: CAT.wait,
  };
}

/** Draws a cat sitting (« Réglages »: the picture of each choice) on a small canvas, one canvas pixel per pixel. */
function catPreview(kind, canvas) {
  const look = kitLooks[kind];
  if (!look || !canvas || !canvas.getContext) return;
  const rows = kitShapes.sit, g = canvas.getContext('2d');
  canvas.width = rows[0].length;
  canvas.height = rows.length;
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < rows[y].length; x++) {
      const c = look.colours[rows[y][x]];
      if (c) rect(g, x, y, 1, 1, c);
    }
  }
}
