/* web/pixel/cheers.js : petites fêtes du travail fini, pour l'oeil seulement */
/*
 * Small celebrations tied to the real work, with no effect on it. A mission handed in (event 'plan', phase 'done'): confetti
 * rains over its floor, the people there clap and the chef raises both arms under a plate « Mission finie ». A pull request
 * merged (event 'merged', service.ts: Boite stopped watching it and says it is merged): the people of the floor of the
 * conversation that opened it applaud, that one raises both arms under a plate « PR #n fusionnée ». Shares one scope with
 * the other web/pixel files: the public names are CHEERS, CHEER_KINDS, cheersInit, cheersOn, cheersSetOn, cheersSync,
 * cheersTick, cheersFrame, drawCheers, drawCheersOver and cheersTrigger; every other top-level name wears `chr`.
 * docs/vue-pixel.md 2.21.
 *
 * Rules:
 *  - Like the talks (talk.js, 1.7): the first state only marks its events as seen; afterwards an unseen event younger than
 *    30 s plays once. Nothing plays on a floor still being built.
 *  - The setting lives in localStorage 'bureau.fetes' ('0' off, anything else on); « Réglages » has its switch. Off, what
 *    plays stops at once.
 *  - Who claps: the people of that floor who are there, visible, not in hand, not walking, not coming or going, not in a
 *    talk, the 12 nearest to the hero, each from a small delay, for 2.6 s. Standing, they turn to us and clap in front of the
 *    chest; seated at a desk (seen from behind), over the head; seated facing us elsewhere, they do not clap.
 *  - The confetti: 220 pieces fall from the ceiling over the whole floor for 5.5 s, swaying, in the colours of the services
 *    and of the lamps. Each piece is a function of (seed, index, time): nothing is allocated per frame (2.12).
 *  - The plate is drawn after the bubbles of the floor and reserves its box (talk.js bubbleReserve): the name plates of the
 *    desks give way to it.
 *  - prefers-reduced-motion: no confetti, the plate does not rise; the clapping stays, slower.
 */

const CHEERS = { on: true, list: [] };   // list: the celebrations playing, { kind, fl, t, dur, seed, heroId, text, x, y }
const CHEER_KINDS = { mission: 'Mission finie (confettis)', pr: 'PR fusionnée (applaudissements)' };
const chrKey = 'bureau.fetes';
const chrMaxAge = 30000;      // ms: an event older than this when it arrives plays nothing
const chrSeenMax = 200;
const chrClapMax = 12;
const chrClapFor = 2.6;       // s of clapping for each one
const chrRainFor = 5.5;       // s of a mission's celebration (the confetti)
const chrPrFor = 3.4;         // s of a pull request's
const chrPieces = 220;
const chrColours = ['lamp', 'lampHi', 'screen', 'glass', 'red', 'leafL', 'white', 'pot'];
const chrSeen = new Set();
const chrPeople = [];         // the people clapping or cheering now
let chrLoaded = false;
let chrPrimed = false;

function chrLoad() {
  if (chrLoaded) return;
  chrLoaded = true;
  try { CHEERS.on = localStorage.getItem(chrKey) !== '0'; } catch (e) { /* no storage: on */ }
}

/** Reads the setting. Called once by boot.js. */
function cheersInit() {
  chrLoad();
}

/** Are the celebrations on? */
function cheersOn() {
  chrLoad();
  return CHEERS.on;
}

/** Switches the celebrations (kept in localStorage); off, what plays stops at once. Returns the new setting. */
function cheersSetOn(on) {
  chrLoad();
  CHEERS.on = !!on;
  try { localStorage.setItem(chrKey, CHEERS.on ? '1' : '0'); } catch (e) { /* storage refused */ }
  if (!CHEERS.on) chrStopAll();
  return CHEERS.on;
}

function chrMark(id) {
  chrSeen.add(id);
  if (chrSeen.size > chrSeenMax) chrSeen.delete(chrSeen.values().next().value);
}

/** The floor of an event: the one its person is on, else the one of its team's project. */
function chrFloorOf(office, ev) {
  const p = personById(ev.agentId);
  if (p && p.floor && p.present) return p.floor;
  const team = (office.teams || []).find((t) => t.id === ev.teamId);
  return floorById(team && team.projectId ? team.projectId : '');
}

/** After each state: plays the new 'plan done' and 'merged' events once (the first state only marks them as seen). */
function cheersSync(office) {
  if (!office) return;
  const events = office.events || [];
  if (!chrPrimed) {
    chrPrimed = true;
    for (let i = 0; i < events.length; i++) chrMark(events[i].id);
    return;
  }
  const now = Date.now();
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (chrSeen.has(ev.id)) continue;
    chrMark(ev.id);
    if (now - ev.at > chrMaxAge) continue;
    if (ev.kind === 'merged') chrStart('pr', chrFloorOf(office, ev), ev.agentId, 'PR #' + ev.number + ' fusionnée', ev.id);
    else if (ev.kind === 'plan' && ev.phase === 'done') chrStart('mission', chrFloorOf(office, ev), ev.agentId, 'Mission finie', ev.id);
  }
}

/** Somebody who may clap now: there, visible, still, not in hand, not in a talk, facing us or seated at a desk. */
function chrCanCheer(p, fl) {
  if (!p || p.floor !== fl || !p.present || !p.visible || p.tz || p.hand || p.held || p.leaving || p.gone || p.arrival || p.arriving || p.conv || p.fun) return false;
  if (p.pose === 'walk' || p.cheer > 0) return false;
  return !p.seated || p.dir === 'up';
}

/** Starts a celebration on floor fl around the person heroId (or the middle of the floor). False when it cannot play. */
function chrStart(kind, fl, heroId, text, key) {
  chrLoad();
  if (!CHEERS.on || !fl || !fl.plan || (fl.p !== undefined && fl.p < 1)) return false;
  const hero = personById(heroId);
  const h = hero && hero.floor === fl && hero.present && hero.visible && !hero.tz ? hero : null;
  const c = {
    kind, fl, t: 0, dur: kind === 'mission' ? chrRainFor : chrPrFor, seed: hash(String(key)), heroId: h ? h.id : null, text,
    x: h ? h.x : fl.plan.width / 2, y: h ? h.y : 150,
  };
  CHEERS.list.push(c);
  const near = [];
  for (let i = 0; i < PEOPLE.length; i++) if (chrCanCheer(PEOPLE[i], fl)) near.push(PEOPLE[i]);
  near.sort((a, b) => (a === h ? -1 : b === h ? 1 : Math.abs(a.x - c.x) + Math.abs(a.y - c.y) - Math.abs(b.x - c.x) - Math.abs(b.y - c.y)));
  for (let k = 0; k < near.length && k < chrClapMax; k++) chrJoin(near[k], near[k] === h ? 'arms' : 'clap', near[k] === h ? 0 : rnd(0.08, 0.5));
  if (typeof soundAt === 'function') soundAt(kind === 'mission' ? 'party' : 'clap', fl, c.x);
  return true;
}

/** Somebody starts to clap (or, the hero, to cheer with both arms up) after `wait` s. */
function chrJoin(p, kind, wait) {
  p.cheer = chrClapFor + wait;
  p.cheerWait = wait;
  p.cheerT = 0;
  p.cheerKind = kind;
  p.cheerDir = null;
  if (!p.seated && p.dir !== 'down') { p.cheerDir = p.dir; p.dir = 'down'; }
  chrPeople.push(p);
}

function chrEnd(p) {
  p.cheer = 0;
  p.cheerWait = 0;
  if (p.cheerDir && !p.seated && p.pose !== 'walk' && p.dir === 'down') p.dir = p.cheerDir;
  p.cheerDir = null;
}

function chrStopAll() {
  CHEERS.list.length = 0;
  for (let i = 0; i < chrPeople.length; i++) chrEnd(chrPeople[i]);
  chrPeople.length = 0;
}

/** Every step: the celebrations age, and the clapping of each one. */
function cheersTick(dt) {
  const list = CHEERS.list;
  for (let i = list.length - 1; i >= 0; i--) {
    list[i].t += dt;
    if (list[i].t >= list[i].dur) list.splice(i, 1);
  }
  for (let i = chrPeople.length - 1; i >= 0; i--) {
    const p = chrPeople[i];
    if (p.cheerWait > 0) p.cheerWait -= dt;
    else p.cheerT += dt;
    p.cheer -= dt;
    if (p.cheer <= 0 || p.gone || !p.present || p.hand || p.pose === 'walk') { chrEnd(p); chrPeople.splice(i, 1); }
  }
}

/** The frame of somebody cheering (people.js pplFrame), -1 when they are not, or not yet. */
function cheersFrame(p) {
  if (!(p.cheer > 0) || p.cheerWait > 0 || p.pose === 'walk' || p.hand) return -1;
  const on = ((p.cheerT * (REDUCED ? 3 : 7)) | 0) & 1;
  if (p.seated) {
    if (p.dir !== 'up') return -1;
    return p.cheerKind === 'arms' || !on ? FRAME.clapUp0 : FRAME.clapUp1;
  }
  if (p.cheerKind === 'arms') return FRAME.str0;
  return on ? FRAME.clap1 : FRAME.clap0;
}

/** A number in [0, 1) for piece i of a celebration, k-th draw: the same for the same inputs. */
function chrRand(seed, i, k) {
  let h = (seed ^ Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 7, 0x85ebca6b)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** The confetti of a mission over floor fl, plan px. */
function chrRain(g, c, fl) {
  const w = fl.plan.width, fade = Math.min(1, (c.dur - c.t) / 0.8);
  if (fade < 1) g.globalAlpha = fade;
  for (let i = 0; i < chrPieces; i++) {
    const tt = c.t - chrRand(c.seed, i, 0) * 1.8;
    if (tt <= 0) continue;
    const y = -6 + tt * (34 + chrRand(c.seed, i, 1) * 32);
    if (y > PLATE_H - 14) continue;
    const r4 = chrRand(c.seed, i, 3);
    const x = chrRand(c.seed, i, 2) * w + Math.sin(tt * (2 + r4 * 2) + chrRand(c.seed, i, 4) * 6.28) * (2 + r4 * 4);
    const flat = ((tt * (6 + r4 * 6)) | 0) & 1;
    rect(g, Math.round(x), Math.round(y), 2, flat ? 1 : 2, chrColours[(chrRand(c.seed, i, 5) * chrColours.length) | 0]);   // a square that turns edge on
  }
  if (fade < 1) g.globalAlpha = 1;
}

/** The plate over the hero (or the middle of the floor): « Mission finie », « PR #n fusionnée ». */
function chrPlate(g, c, fl) {
  const h = c.heroId ? personById(c.heroId) : null;
  if (h && h.floor === c.fl && !h.tz) { c.x = h.x; c.y = h.y; }
  const a = Math.min(1, c.t / 0.2, (c.dur - c.t) / 0.5);
  if (a <= 0) return;
  const rise = REDUCED ? 0 : Math.round(Math.min(1, c.t / 0.7) * 6);
  const tw = textWidth(c.text), x = Math.max(4, Math.min(fl.plan.width - tw - 4, Math.round(c.x - tw / 2))), y = Math.max(3, Math.round(c.y) - 34 - rise);
  bubbleReserve(fl, x - 4, y - 3, tw + 8, FONT_H + 4);
  if (a < 1) g.globalAlpha = a;
  rect(g, x - 4, y - 3, tw + 8, FONT_H + 4, 'ink');
  rect(g, x - 4, y - 3, tw + 8, 1, c.kind === 'mission' ? 'lamp' : 'screen');
  drawText(g, c.text, x, y, c.kind === 'mission' ? 'lampHi' : 'screen');
  if (a < 1) g.globalAlpha = 1;
}

/** On a floor, after its people (plan px): the confetti and the claps (two white ticks by the hands). */
function drawCheers(g, fl, T) {
  if (!CHEERS.list.length && !chrPeople.length) return;
  for (let i = 0; i < chrPeople.length; i++) {
    const p = chrPeople[i];
    if (p.floor !== fl || !p.visible) continue;
    const f = cheersFrame(p), x = Math.round(p.x), y = Math.round(p.y);
    if (f === FRAME.clap1) { rect(g, x - 4, y - 12, 1, 1, 'white'); rect(g, x + 3, y - 12, 1, 1, 'white'); }
    else if (f === FRAME.clapUp1) { rect(g, x - 6, y - 18, 1, 1, 'white'); rect(g, x + 5, y - 18, 1, 1, 'white'); }
  }
  for (let i = 0; i < CHEERS.list.length; i++) {
    const c = CHEERS.list[i];
    if (c.fl !== fl) continue;
    if (c.kind === 'mission' && !REDUCED) chrRain(g, c, fl);
  }
}

/** On a floor, after its bubbles (plan px): the plates. */
function drawCheersOver(g, fl, T) {
  for (let i = 0; i < CHEERS.list.length; i++) if (CHEERS.list[i].fl === fl) chrPlate(g, CHEERS.list[i], fl);
}

/**
 * Plays a celebration on the floor in view now, for the demo and for trying (« Réglages », ?evenements=test): 'mission' or
 * 'pr'. The hero is the chef of the floor when there, else somebody who can clap. Returns { ok, text }.
 */
function cheersTrigger(kind) {
  chrLoad();
  if (!CHEER_KINDS[kind]) return { ok: false, text: 'Fête inconnue.' };
  if (!CHEERS.on) return { ok: false, text: 'Les petites fêtes sont coupées dans Réglages.' };
  const fl = NAV.mode === 'floor' ? FLOORS[NAV.floor] : null;
  if (!fl || !fl.plan || (fl.p !== undefined && fl.p < 1)) return { ok: false, text: 'Va sur un étage construit pour essayer.' };
  let hero = null;
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i];
    if (!chrCanCheer(p, fl)) continue;
    if (!hero || (p.info && p.info.role === 'chef')) hero = p;
  }
  const text = kind === 'pr' ? 'PR #' + (12 + ((rnd(0, 1) * 80) | 0)) + ' fusionnée' : 'Mission finie';
  const ok = chrStart(kind, fl, hero ? hero.id : null, text, 'essai-' + Date.now());
  return ok ? { ok: true, text } : { ok: false, text: 'Rien à fêter ici.' };
}
