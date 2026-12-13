/* web/pixel/talk.js : lot L5, voir docs/vue-pixel.md (1.5 a 1.12, 2.6) */
/*
 * Played conversations of the pixel view: the events of OfficeState.events (and the chatter of people on a
 * break) become real talks between Person objects of people.js, with speech bubbles, state bubbles
 * (question mark or key with how long, exclamation mark with how long, hourglass, tick), a log and listeners.
 * Lot L5, contract in 2.6.
 * Shares one scope with the other web/pixel files: the public names are the ones of the 2.6 block
 * (Conversation shape, CONVERSATIONS, syncTalk, tickTalk, drawBubbles, bubbleRects, bubbleReserve, bubbleAt, openDialogFor,
 * TALK_LOG, onTalk, tickMarks, OFF_VIEW, talkKind), every other top-level name wears `tlk`. Declares only, nothing runs at load.
 *
 * Choices recorded here (all additive to 2.6):
 *  - Who stands where. delegate: the delegator walks to the desk of the receiver (parts = [delegator, receiver]).
 *    report: the reporter carries a folder to the receiver (parts = [reporter, receiver]); no receiver: the reporter
 *    speaks alone. blocked: the thread above walks to the desk of the agent in error (parts = [agent, manager]).
 *    plan validated / done: the chef and up to two managers meet at the board (fl.fx.board fills while they talk);
 *    plan proposed, waiting, answered: one speaker, nobody moves. arrive: the newcomer is taken over at the door
 *    (people.js `personArrive`) and a colleague of the ground floor comes to the entry. depart: the leaver is
 *    taken over on the ground floor when it reaches the entry, a colleague comes; people.js then finishes the exit.
 *    chat: two people at rest at the same break place keep their cup and their spot (props, pose and spots restored
 *    after personAssign) and talk; up to two more people at rest at that place (7 cells at most from the first) join them. Two more kinds
 *    of chat (kind 'chat' too, same caps and same cool-down of 25 s): a person at a break place with nobody to meet walks to a colleague
 *    at rest of its floor (idle or done, on a break or seated at a desk) and talks to it (that one keeps its cup, its spot or its seat;
 *    a third person at rest within 6 cells of the colleague joins and stays where it is); and two people seated at neighbouring desks
 *    (running, idle or done) swap two or three lines of the `desk` set of dialogues.js without getting up, about every 25 to 60 s per
 *    floor (`desk: true` on the recipe; 4 times in 10 a third person seated within reach of one of the two desks, and not more than twice that of the other, joins and adds a reply).
 *    A chat has two, three or four people (the `group` set of dialogues.js from three); at most 4 chats at once, 2 on a floor.
 *  - An event waits (75 s at most) until the people it needs are at rest, then plays; one that can no longer play
 *    (person gone, newcomer already inside) is dropped. 8 events wait at most, 6 conversations play at most; chatter
 *    gives way to an event.
 *  - Rhythm: text written at 30 letters per second (at once under REDUCED), then kept 1.4 s plus 30 ms per letter.
 *  - Conversation (additive fields): `spoken` (lines begun), `solo`, `started`, `council`. TALK_LOG entries: who = thread id of
 *    the speaker, plus `name` (its title) and `idx` (index in parts); kind 'seance' for the council room (talkKind).
 *    onTalk returns a function that unsubscribes.
 *  - bubbleRects(fl) entries are [x, y, w, h, conv | null] in plan px, the tail included; hit test and labels read them;
 *    bubbleReserve adds the box of a plate or a cry drawn after them (cheers.js, moves.js).
 *  - Speech bubbles are placed in plan px, close to their person: above the head, shifted aside, below the feet, beside the head,
 *    then bounded offsets along the row; inside the plate, inside the part of the view that Camera.insets leave free (the dialog
 *    box). Passes, best first: clear of everybody; clear of the talkers only; over the room names and plaques; over the other
 *    talkers; bounded offsets. A box never lies more than tlkNear (16) plan px from the head or the feet of its person, sideways or
 *    up and down: without such a place there is no bubble this frame and the dialog box has the line. A place is kept from one
 *    frame to the next only while no better pass has a place, and is dropped at each new line. The « Qui m'attend » filter keeps
 *    only the waiting ones.
 *  - State marks: waiting shows an amber bubble with « ? » (question) or a key (permission) and how long it has
 *    waited; it bounces three times when the wait starts, with a ring on the floor, and again every 30 s. Error: a red
 *    « ! » and how long. Queued: the hourglass. Done: a green tick for 8 s. The first state seen of a person does not
 *    bounce. tickMarks adds small sparks of typing over the busy desks and lists in OFF_VIEW the waiting people that
 *    the floor camera does not show (app.js puts a pill on the edge of the scene for each).
 */

const CONVERSATIONS = [];
const TALK_LOG = [];

const tlkMaxConv = 6;
const tlkMaxQueue = 8;
const tlkMaxAgeMs = 30000;       // an event older than this when the page sees it is not played (1.7)
const tlkMaxWaitMs = 75000;      // an event that cannot start for this long is dropped
const tlkSeenMax = 200;
const tlkLogMax = 300;
const tlkTypeCps = 30;
const tlkHoldBase = 1.4;
const tlkHoldPerChar = 0.03;
const tlkTextW = 100;            // wrap width of a bubble text, px
const tlkPitch = 11;             // line pitch inside a bubble: the font cell is 11 rows high
const tlkTail = 2;               // rows of a tail beyond the box
const tlkGatherMax = 45;         // seconds to reach the place (same floor)
const tlkTravelMax = 110;        // seconds, when somebody has to change floor
const tlkWait = 0;
const tlkDrop = -1;
const tlkWho = { a: 0, b: 1, c: 2, d: 3 };

const tlkQueue = [];             // { ev, t0 }
const tlkSeen = new Set();
const tlkListeners = [];
const tlkAgents = new Map();     // thread id -> last OfficeAgent seen (a departed one stays)
const tlkTeams = new Map();      // thread id -> last Team seen
const tlkRecent = [];            // ids of the last lines played, for pickLines
const tlkBoards = [];            // boards to wipe a while after a meeting: { fl, t }
let tlkPrimed = false;
let tlkSeq = 0;
let tlkFrame = 0;
let tlkClock = 0;
let tlkPumpT = 0;
let tlkScanT = 0;

/* ------------------------------------------ listeners and log ------------------------------------------ */

function onTalk(fn) {
  if (typeof fn !== 'function') return () => {};
  tlkListeners.push(fn);
  return () => {
    const i = tlkListeners.indexOf(fn);
    if (i >= 0) tlkListeners.splice(i, 1);
  };
}

function tlkEmit(type, conv, entry) {
  for (let i = 0; i < tlkListeners.length; i++) {
    try {
      tlkListeners[i]({ type, conv, entry: entry || null });
    } catch (e) {
      console.error('onTalk listener', e);
    }
  }
}

function tlkTitle(p) {
  const a = tlkAgent(p.id);
  return (a && a.title) || (p.info && p.info.title) || '';
}

/* ------------------------------------------ state of the office ------------------------------------------ */

function tlkAgent(id) {
  if (!id) return null;
  const a = tlkAgents.get(id);
  if (a) return a;
  const p = personById(id);
  return (p && p.info) || null;
}

function tlkTeam(id) {
  return tlkTeams.get(id) || null;
}

function tlkIndex(office) {
  const teams = office.teams || [];
  for (let i = 0; i < teams.length; i++) {
    const team = teams[i];
    for (let k = 0; k < team.agents.length; k++) {
      const a = team.agents[k];
      tlkAgents.set(a.id, a);
      tlkTeams.set(a.id, team);
    }
  }
  if (tlkAgents.size > 600) {   // forget the departed ones that are long gone
    const keep = new Set();
    for (const team of teams) for (const a of team.agents) keep.add(a.id);
    for (const id of tlkAgents.keys()) if (!keep.has(id) && !personById(id)) { tlkAgents.delete(id); tlkTeams.delete(id); }
  }
}

function tlkMark(id) {
  tlkSeen.add(id);
  if (tlkSeen.size > tlkSeenMax) tlkSeen.delete(tlkSeen.values().next().value);
}

/** 1.7: the first state only marks the events as seen; afterwards every unseen event younger than 30 s plays. */
function syncTalk(office) {
  if (!office) return;
  tlkIndex(office);
  const events = office.events || [];
  const now = Date.now();
  if (!tlkPrimed) {
    tlkPrimed = true;
    for (let i = 0; i < events.length; i++) tlkMark(events[i].id);
  } else {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (tlkSeen.has(ev.id)) continue;
      tlkMark(ev.id);
      if (now - ev.at > tlkMaxAgeMs) continue;
      tlkQueue.push({ ev, t0: now });
      if (tlkQueue.length > tlkMaxQueue) tlkQueue.shift();
    }
  }
  try { tlkPump(); } catch (e) { tlkFault(e, null); }
}

/* ------------------------------------------ who can talk ------------------------------------------ */

/** A person that stands or sits still where it is: can be taken over without a visible jump. */
function tlkAtRest(p) {
  return !!p && !p.gone && p.present && p.visible && !p.tz && !p.conv && !p.leaving && !p.arriving && !p.arrival && p.trip === 0 && !!p.floor && p.pose !== 'walk';
}

/** A person that can be sent somewhere (walking is fine). */
function tlkCanMove(p) {
  return !!p && !p.gone && p.present && p.visible && !p.tz && !p.conv && !p.leaving && !p.arriving && !p.arrival && p.trip === 0 && !!p.floor;
}

/** The nearest person at rest on floor fl to the cell `near`, within walking distance; `preferId` wins ties of distance. */
function tlkPartner(fl, near, exclude, preferId) {
  let best = null;
  let bd = 1e9;
  for (let i = 0; i < PEOPLE.length; i++) {
    const q = PEOPLE[i];
    if (q.floor !== fl || q === exclude || !tlkAtRest(q)) continue;
    let d = Math.abs(q.cx - near.x) + Math.abs(q.cy - near.y);
    if (preferId && q.id === preferId) d -= 1000;
    if (d < bd) { bd = d; best = q; }
  }
  return bd < 36 ? best : null;
}

/* ------------------------------------------ recipes: who plays an event, where ------------------------------------------ */

/** A recipe: { kind, event, fl, parts, stage, assign, otherId, thirdId, keep, limit }. assign: 0 nothing, 1 role, 2 arrival then role. */
function tlkRecipe(ev) {
  switch (ev.kind) {
    case 'delegate': return tlkVisit(ev, ev.agentId, ev.fromId, true, null, false, ev.fromId);
    case 'report': return tlkReport(ev);
    case 'blocked': return tlkVisit(ev, ev.agentId, ev.toId, false, null, true, ev.toId);
    case 'waiting':
    case 'answered': return tlkSolo(ev, ev.agentId);
    case 'plan': return tlkPlan(ev);
    case 'arrive': return tlkDoor(ev, true);
    case 'depart': return tlkDoor(ev, false);
    default: return tlkDrop;
  }
}

function tlkSolo(ev, id) {
  const p = personById(id);
  if (!p || p.gone) return tlkDrop;
  if (!(p.present && p.visible && !p.tz && p.floor)) return tlkWait;
  return { kind: ev.kind, event: ev, fl: p.floor, parts: [p], stage: [null], assign: [0], otherId: null, thirdId: null, keep: null, limit: tlkGatherMax };
}

/**
 * One person visits another: `host` stays where it is, `vis` walks to the place where one stands to talk to it
 * (changing floor when needed). `visFirst`: the visitor speaks first (parts = [visitor, host]).
 */
function tlkVisit(ev, hostId, visId, visFirst, prop, soloOk, otherId) {
  const host = personById(hostId);
  if (!host || host.gone || host.leaving) return tlkDrop;
  if (!tlkAtRest(host)) return tlkWait;
  let vis = visId ? personById(visId) : null;
  if (vis && (vis.gone || vis.leaving || vis === host)) vis = null;
  if (!vis) {
    if (!soloOk) return tlkDrop;
    return { kind: ev.kind, event: ev, fl: host.floor, parts: [host], stage: [null], assign: [1], otherId: null, thirdId: null, keep: null, limit: tlkGatherMax };
  }
  if (!tlkCanMove(vis)) return tlkWait;
  const v = personVisitCell(host);
  const far = vis.floor !== host.floor;
  const vstage = { x: v.x, y: v.y, f: v.f, floor: far ? host.floor.index : undefined, prop };
  return {
    kind: ev.kind, event: ev, fl: host.floor,
    parts: visFirst ? [vis, host] : [host, vis],
    stage: visFirst ? [vstage, null] : [null, vstage],
    assign: [1, 1], otherId, thirdId: null, keep: null, limit: far ? tlkTravelMax : tlkGatherMax,
  };
}

function tlkReport(ev) {
  const rc = ev.toId ? personById(ev.toId) : null;
  if (!rc || rc.gone || rc.leaving) return tlkSolo(ev, ev.agentId);
  return tlkVisit(ev, ev.toId, ev.agentId, true, 'folder', false, ev.toId);
}

const tlkBoardSets = [[2, 0, 4], [3, 1, 5], [1, 3, 5], [0, 2, 4]];

/** Board spots for n people: the chef (first) in the middle, the others on each side, 16 px apart. */
function tlkBoardSpots(plan, n) {
  const sp = plan.spots.board;
  if (!sp || !sp.length) return null;
  for (let s = 0; s < tlkBoardSets.length; s++) {
    const set = tlkBoardSets[s];
    let ok = true;
    for (let k = 0; k < n; k++) if (!sp[set[k]] || sp[set[k]].by) ok = false;
    if (ok) return set.slice(0, n).map((i) => sp[i]);
  }
  const free = sp.filter((x) => !x.by);
  return free.length >= n ? free.slice(0, n) : null;
}

function tlkPlan(ev) {
  const chef = personById(ev.agentId);
  if (!chef || chef.gone) return tlkDrop;
  if (ev.phase === 'proposed') return tlkSolo(ev, ev.agentId);
  if (!tlkAtRest(chef)) return tlkWait;
  const fl = chef.floor;
  const team = tlkTeam(ev.agentId);
  const managers = team ? team.agents.filter((a) => a.role === 'manager' && a.id !== chef.id).sort((a, b) => a.createdAt - b.createdAt) : [];
  const parts = [chef];
  let busy = false;
  for (let i = 0; i < managers.length && parts.length < 3; i++) {
    const q = personById(managers[i].id);
    if (!q || q.gone || q.leaving || q.floor !== fl) continue;
    if (tlkCanMove(q)) parts.push(q); else busy = true;
  }
  if (parts.length === 1 && busy) return tlkWait;
  const spots = tlkBoardSpots(fl.plan, parts.length);
  const stage = parts.map((p, k) => (spots ? { x: spots[k].x, y: spots[k].y, f: 'up', spot: spots[k], pose: k === 0 ? 'hold' : 'stand', prop: k === 0 ? 'marker' : null } : null));
  return {
    kind: 'plan', event: ev, fl, parts, stage, assign: parts.map(() => 1),
    otherId: parts[1] ? parts[1].id : null, thirdId: parts[2] ? parts[2].id : null, keep: null, limit: tlkGatherMax,
  };
}

/** arrive (`arriving` true) or depart: a scene at the entry of the ground floor. */
function tlkDoor(ev, arriving) {
  const p = personById(ev.agentId);
  if (!p || p.gone) return tlkDrop;
  let fl;
  if (arriving) {
    if (!p.arrival) return tlkDrop;   // already walking in: too late to take it over
    fl = p.floor;
    if (!fl || p.trip) return tlkDrop;
  } else {
    if (!p.leaving) return tlkWait;
    fl = p.floor;
    if (!fl || fl.index !== 0 || p.tz || p.trip || !p.present || !p.visible || p.conv || p.alpha < 0.99) return tlkWait;
  }
  const spot = fl.plan.spots.entry && fl.plan.spots.entry[0];
  if (!spot) return tlkDrop;
  const info = tlkAgent(ev.agentId);
  const q = tlkPartner(fl, spot, p, (info && info.parentId) || ev.parentId || null);
  const parts = [p];
  const stage = [arriving ? null : { x: spot.x, y: spot.y, f: 'down' }];
  const assign = [arriving ? 2 : 1];
  if (q) {
    const c = freeCellNear(fl.plan, spot.x + 2, spot.y);
    parts.push(q);
    stage.push({ x: c[0], y: c[1], f: 'left' });
    assign.push(1);
  }
  return { kind: ev.kind, event: ev, fl, parts, stage, assign, otherId: q ? q.id : null, thirdId: null, keep: null, limit: tlkGatherMax };
}

/* ------------------------------------------ the queue ------------------------------------------ */

/** Ends the oldest chatter to make room for an event; true when there is room. */
function tlkMakeRoom() {
  if (CONVERSATIONS.length < tlkMaxConv) return true;
  for (let i = 0; i < CONVERSATIONS.length; i++) {
    if (CONVERSATIONS[i].kind === 'chat') { tlkEnd(CONVERSATIONS[i], true); return true; }
  }
  return false;
}

function tlkPump() {
  if (!tlkQueue.length) return;
  const now = Date.now();
  for (let i = 0; i < tlkQueue.length; ) {
    const it = tlkQueue[i];
    if (now - it.t0 > tlkMaxWaitMs) { tlkQueue.splice(i, 1); continue; }
    const r = tlkRecipe(it.ev);
    if (r === tlkDrop) { tlkQueue.splice(i, 1); continue; }
    if (r === tlkWait || !tlkMakeRoom()) { i++; continue; }
    tlkQueue.splice(i, 1);
    tlkStart(r);
  }
}

/* ------------------------------------------ conversations ------------------------------------------ */

function tlkLines(rec) {
  const now = Date.now();
  if (rec.council) {   // two members of a council in the council room
    const ctx = { agent: tlkAgent(rec.parts[0].id), other: tlkAgent(rec.parts[1].id), team: tlkTeam(rec.parts[0].id), lot: null, now };
    return pickLines('council', ctx, Math.floor(rnd(0, 4294967296)), tlkRecent);
  }
  if (rec.kind === 'chat') {
    const ctx = { agent: tlkAgent(rec.parts[0].id), other: tlkAgent(rec.parts[1].id), team: tlkTeam(rec.parts[0].id), lot: null, now };
    if (rec.parts.length > 2) ctx.third = tlkAgent(rec.parts[2].id);
    if (rec.parts.length > 3) ctx.fourth = tlkAgent(rec.parts[3].id);
    // three or four people: a seated group adds a reply of the third to a desk exchange, any other group has its own set
    return pickLines(rec.desk ? 'desk' : rec.parts.length > 2 ? 'group' : 'chat', ctx, Math.floor(rnd(0, 4294967296)), tlkRecent);
  }
  const ev = rec.event;
  const ctx = { event: ev, agent: tlkAgent(ev.agentId), other: rec.otherId ? tlkAgent(rec.otherId) : null, team: tlkTeam(ev.agentId), lot: null, now };
  if (rec.thirdId) ctx.third = tlkAgent(rec.thirdId);
  return pickLines(ev.kind, ctx, hash(ev.id), tlkRecent);
}

function tlkHoldFor(text) {
  return tlkHoldBase + tlkHoldPerChar * text.length;
}

/** Kind of a TALK_LOG entry and of the dialog box label: an exchange of the council room is 'seance', the rest keep their kind. */
function talkKind(conv) {
  return conv.council ? 'seance' : conv.kind;
}

function tlkStart(rec) {
  const lines = tlkLines(rec);
  if (!lines || !lines.length) return false;
  const solo = rec.assign.every((k) => k === 0);
  if (solo) {   // one speech at a time per person
    for (let i = CONVERSATIONS.length - 1; i >= 0; i--) if (CONVERSATIONS[i].solo && CONVERSATIONS[i].parts[0] === rec.parts[0]) tlkEnd(CONVERSATIONS[i], true);
  }
  const conv = {
    id: 'cv' + (++tlkSeq), kind: rec.kind, council: !!rec.council,
    floor: rec.fl, parts: rec.parts.slice(), lines: lines.map((l) => ({ who: tlkWho[l.who], text: l.text })), line: 0,
    phase: 'gather', typed: 0, cur: null, event: rec.event || null,
    spoken: 0, solo, started: false, stage: rec.stage, keep: rec.keep || [], ready: [], assigned: [],
    gt: 0, limit: rec.limit, tf: 0, shown: -1, tdone: false, hold: 0, holdFor: 0, elapsed: 0, total: 0,
    buf: null, fill: 'white', mark: null,
  };
  for (const l of conv.lines) conv.total += l.text.length / tlkTypeCps + tlkHoldFor(l.text);
  let ok = true;
  for (let i = 0; i < conv.parts.length; i++) {
    const p = conv.parts[i];
    conv.ready[i] = rec.assign[i] === 0;
    conv.assigned[i] = false;
    if (rec.assign[i] === 0) continue;
    const had = conv.keep[i] || null;
    p.conv = conv;
    if (!personAssign(p, (q) => tlkRole(conv, q, i))) { ok = false; p.conv = null; break; }
    conv.assigned[i] = true;
    const st = conv.stage[i];
    if (st && st.spot) { st.spot.by = p; p.res.push(st.spot); }
    if (had) tlkRestore(p, had);
  }
  if (!ok) {
    conv.phase = 'end';
    for (const p of conv.parts) if (p.conv === conv) p.conv = null;
    return false;
  }
  if (conv.kind === 'plan' && conv.floor.fx) conv.floor.fx.board = 0;
  CONVERSATIONS.push(conv);
  return true;
}

/** Puts back what personAssign cleared (cup in hand, pose, facing, reserved spots) for people who keep their place. */
function tlkRestore(p, snap) {
  p.prop = snap.prop;
  p.pose = snap.pose;
  p.dir = snap.dir;
  for (let i = 0; i < snap.res.length; i++) {
    const s = snap.res[i];
    if (!s.by) { s.by = p; p.res.push(s); }
  }
}

/**
 * Turns a person who stands towards the one who speaks; the speaker turns towards the one who will speak next, else towards the first
 * listener (so in a group of three or four the eyes go round with the lines).
 */
function tlkFace(conv, p, i) {
  if (p.seated || conv.parts.length < 2 || (conv.kind === 'plan' && i === 0)) return;
  const cur = conv.cur;
  let oi = i === 0 ? 1 : 0;
  if (cur && cur.who !== i) oi = cur.who;
  else if (cur) {
    const next = conv.lines[conv.line + 1];
    if (next && next.who !== i && next.who < conv.parts.length) oi = next.who;
  }
  const o = conv.parts[oi];
  if (o && o !== p && o.floor === p.floor && !o.tz) personFaceTo(p, o);
}

/** The behaviour of one person of a conversation: reach the place, hold it until the talk ends. */
function* tlkRole(conv, p, i) {
  const st = conv.stage[i];
  try {
    if (conv.kind === 'arrive' && i === 0 && p.arrival) yield* personArrive(p);
    if (st) {
      if (st.floor !== undefined && p.floor.index !== st.floor) {
        yield* personTravel(p, st.floor, null);
        if (conv.phase === 'end') return;
      }
      if (st.prop) p.prop = st.prop;
      yield* personWalkTo(p, st.x, st.y);
      if (conv.phase === 'end') return;
      if (st.f) p.dir = st.f;
      p.pose = st.pose || 'stand';
    } else if (!conv.keep[i]) {
      p.pose = conv.kind === 'blocked' && i === 0 ? 'hand' : p.seated ? 'sit' : 'stand';
    }
    conv.ready[i] = true;
    while (conv.phase !== 'end') {
      tlkFace(conv, p, i);
      yield;
    }
  } finally {
    if (p.conv === conv) p.conv = null;
    actRelease(p);
    if (st && st.prop && p.prop === st.prop) p.prop = null;
    if (conv.keep[i]) p.prop = null;
    if (p.pose !== 'walk') p.pose = p.seated ? 'sit' : 'stand';
  }
}

function tlkFillFor(conv, who) {
  if (conv.kind === 'waiting' || conv.kind === 'answered') return 'lampHi';
  return conv.kind === 'blocked' && who === 0 ? 'lampHi' : 'white';
}

/** Draws the box and the letters shown so far into the bubble canvas of the conversation. */
function tlkPaint(conv) {
  const cur = conv.cur;
  const b = conv.buf;
  const g = b.g;
  const w = cur.w;
  const h = cur.h;
  g.clearRect(0, 0, b.c.width, b.c.height);
  tlkBox(g, 0, 0, w, h, conv.fill);
  const accent = conv.kind === 'blocked' && cur.who === 0 ? 'red' : conv.kind === 'waiting' ? 'lamp' : null;
  if (accent) rect(g, 1, 2, 2, h - 4, accent);
  let pos = 0;
  const text = cur.text;
  for (let i = 0; i < cur.wrapped.length; i++) {
    const line = cur.wrapped[i];
    const shown = Math.max(0, Math.min(line.length, conv.typed - pos));
    if (shown > 0) drawText(g, shown === line.length ? line : line.slice(0, shown), 4, 2 + i * tlkPitch, 'ink');
    pos += line.length;
    if (text.charAt(pos) === ' ') pos++;
  }
}

function tlkBox(g, x, y, w, h, fill) {
  rect(g, x + 1, y, w - 2, h, 'ink');
  rect(g, x, y + 1, w, h - 2, 'ink');
  rect(g, x + 1, y + 1, w - 2, h - 2, fill);
}

function tlkBeginLine(conv) {
  const ln = conv.lines[conv.line];
  const wrapped = wrapText(ln.text, tlkTextW);
  let w = 0;
  for (let i = 0; i < wrapped.length; i++) w = Math.max(w, textWidth(wrapped[i]));
  const cur = { who: ln.who, text: ln.text, wrapped, w: Math.max(20, w + 8), h: (wrapped.length - 1) * tlkPitch + 15 };
  conv.cur = cur;
  conv.spoken = conv.line + 1;
  conv.typed = 0;
  conv.tf = 0;
  conv.shown = -1;
  conv.tdone = false;
  conv.hold = 0;
  conv.holdFor = tlkHoldFor(ln.text);
  conv.fill = tlkFillFor(conv, ln.who);
  if (!conv.buf || conv.buf.c.width !== cur.w || conv.buf.c.height !== cur.h) conv.buf = makeBuffer(cur.w, cur.h);
  const speaker = conv.parts[ln.who];
  tlkPref.delete(speaker);   // each line looks for its place afresh: the one of the last line may have been a far one
  const entry = {
    at: Date.now(), convId: conv.id, kind: talkKind(conv), floorId: conv.floor ? conv.floor.id : null,
    fromId: conv.parts[0].id, toId: conv.parts[1] ? conv.parts[1].id : null,
    who: speaker.id, name: tlkTitle(speaker), idx: ln.who, text: ln.text, ids: conv.parts.map((q) => q.id),
  };
  TALK_LOG.push(entry);
  if (TALK_LOG.length > tlkLogMax) TALK_LOG.splice(0, TALK_LOG.length - tlkLogMax);
  tlkEmit('line', conv, entry);
}

function tlkEnd(conv, aborted) {
  if (conv.phase === 'end') return;
  conv.phase = 'end';
  conv.cur = null;
  const i = CONVERSATIONS.indexOf(conv);
  if (i >= 0) CONVERSATIONS.splice(i, 1);
  for (let k = 0; k < conv.parts.length; k++) {
    const p = conv.parts[k];
    if (p.conv === conv) p.conv = null;
    if (aborted && conv.assigned[k] && !p.gone) personCancel(p);   // a trip is never cut: personCancel does nothing then, the role ends by itself
  }
  if (conv.kind === 'plan' && conv.floor && conv.floor.fx) tlkBoards.push({ fl: conv.floor, t: 6 });
  if (conv.started) tlkEmit('end', conv, null);
  if (typeof dbxUpdate === 'function') dbxUpdate();
}

function tlkStep(conv, dt) {
  for (let i = 0; i < conv.parts.length; i++) {
    if (conv.parts[i].gone) { tlkEnd(conv, true); return; }
  }
  if (conv.phase === 'gather') {
    conv.gt += dt;
    let all = true;
    for (let i = 0; i < conv.ready.length; i++) if (!conv.ready[i]) all = false;
    if (all) {
      conv.phase = 'talk';
      conv.started = true;
      conv.line = 0;
      tlkEmit('start', conv, null);
      tlkBeginLine(conv);
    } else if (conv.gt > conv.limit) {
      tlkEnd(conv, true);
    }
    return;
  }
  conv.elapsed += dt;
  if (conv.kind === 'plan' && conv.floor.fx) conv.floor.fx.board = Math.min(1, conv.elapsed / Math.max(1, conv.total));
  const cur = conv.cur;
  if (!conv.tdone) {
    if (REDUCED) {
      conv.typed = cur.text.length;
    } else {
      conv.tf += dt * tlkTypeCps;
      conv.typed = Math.min(cur.text.length, Math.floor(conv.tf));
    }
    if (conv.typed !== conv.shown) { conv.shown = conv.typed; tlkPaint(conv); }
    if (conv.typed >= cur.text.length) {
      conv.tdone = true;
      for (let i = 0; i < conv.parts.length; i++) if (i !== cur.who) conv.parts[i].nod = 0.6;   // the listeners nod
    }
    return;
  }
  conv.hold += dt;
  if (conv.hold < conv.holdFor) return;
  if (conv.line + 1 < conv.lines.length) {
    conv.line++;
    tlkBeginLine(conv);
  } else {
    tlkEnd(conv, false);
  }
}

/* ------------------------------------------ chatter ------------------------------------------ */

const tlkChatActs = { coffee: 1, fountain: 1, window: 1, rail: 1, smoke: 1, sofa: 1 };
const tlkDeskActs = { type: 1, stretch: 1, read: 1 };   // what a person seated at a desk does without leaving it (act null between two)
// what a colleague at rest can be doing when somebody comes to talk to it: a break of any kind but sleep, or nothing in between two
const tlkHostActs = { coffee: 1, fountain: 1, window: 1, rail: 1, smoke: 1, sofa: 1, bench: 1, read: 1, stretch: 1, printer: 1, micro: 1, board: 1, plants: 1 };
const tlkMaxChats = 4;           // chatter at once, all floors
const tlkMaxChatsFloor = 2;      // ... and on one floor
const tlkGroupReach = 7;         // cells (Manhattan) between the first of a pair on a break and the people who join it (a talk of three or four)
const tlkVisitReach = 6;         // cells between the host of a visit and a third person at rest who joins them
const tlkDeskThird = 0.4;        // chance that a third person seated near the pair (within tlkDeskReach of one desk, 2 x of the other) joins the exchange
const tlkCoolSecs = 25;          // a person that chatted does not start or take part in another for this long
const tlkJoinChance = 0.9;       // a break that has nobody to meet at its place turns into a visit to a colleague this often
const tlkJoinReach = 120;        // cells (Manhattan) to a colleague worth a visit: anywhere on the floor
const tlkDeskReach = 12;         // cells (Manhattan) between two desks that swap a few lines
const tlkRest = new WeakMap();    // Person -> { act, since, join }: since when the person does that at rest, and whether it goes to a colleague
const tlkCool = new WeakMap();    // Person -> tlkClock until which it does not start another chat
const tlkDeskNext = new WeakMap();   // Floor -> tlkClock of the next exchange between neighbouring desks
const tlkCands = [];
const tlkPairs = [];
let tlkLastChat = -100;          // tlkClock of the last chat start

/** Chats going on, on floor `fl` only when given. */
function tlkChatCount(fl) {
  let n = 0;
  for (let i = 0; i < CONVERSATIONS.length; i++) {
    const cv = CONVERSATIONS[i];
    if (cv.kind === 'chat' && (!fl || cv.floor === fl)) n++;
  }
  return n;
}

/**
 * Free for a chat: at rest and owned by nothing else (hand, laugh, celebration, small event, council room, a folder to carry), not
 * in the cool-down of a chat. People in a trip, an arrival or a departure are not at rest (tlkAtRest).
 */
function tlkChatFree(p) {
  return tlkAtRest(p) && !p.hand && !p.held && !p.fun && !(p.cheer > 0) && !p.incOut && !p.inCouncil && !p.deliverPending && !p.dirty
    && (tlkCool.get(p) || 0) <= tlkClock;
}

/** The state of a person for the chat rules: 'running', 'idle', 'done'... */
function tlkStateOf(p) {
  return p.info ? p.info.state : '';
}

/** Seated at its own desk, doing nothing that takes it away from it. */
function tlkAtDesk(p) {
  return p.seated && !!p.desk && p.seatId === p.desk.id && (p.act === null || !!tlkDeskActs[p.act]);
}

/**
 * Chatter, three ways (1.11), one start per scan at most: two people at rest at the same break place (up to two more at that place join
 * them); a person at a break place with nobody to meet who walks to a colleague at rest (a third person at rest near that colleague
 * joins); two people seated at neighbouring desks who swap a few lines (a third seated within reach sometimes adds one). At most
 * tlkMaxChats at once and tlkMaxChatsFloor on a floor. Runs twice a second.
 */
function tlkScan() {
  if (CONVERSATIONS.length >= tlkMaxConv - 1 || tlkChatCount() >= tlkMaxChats || tlkClock - tlkLastChat < 2) return;
  const c = tlkCands;
  c.length = 0;
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i];
    if (!p.floor || !tlkAtRest(p) || !tlkHostActs[p.act]) continue;
    let r = tlkRest.get(p);
    if (!r || r.act !== p.act) { r = { act: p.act, since: tlkClock, join: rnd(0, 1) < tlkJoinChance }; tlkRest.set(p, r); }
    if (tlkClock - r.since < 1.5 || !tlkChatFree(p)) continue;
    c.push(p);
  }
  for (let i = 0; i < c.length; i++) {
    for (let j = i + 1; j < c.length; j++) {
      const a = c[i];
      const b = c[j];
      if (a.floor !== b.floor || a.act !== b.act || !tlkChatActs[a.act] || Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy) > 7) continue;
      if (tlkChatCount(a.floor) >= tlkMaxChatsFloor) continue;
      if (rnd(0, 1) > 0.55) continue;
      const first = tlkRest.get(a).since <= tlkRest.get(b).since ? a : b;
      const group = [first, first === a ? b : a];
      tlkJoinGroup(group, c);
      tlkStartChat(group);
      return;
    }
  }
  for (let i = 0; i < c.length; i++) {
    const p = c[i];
    const r = tlkRest.get(p);
    if (!r.join || tlkChatCount(p.floor) >= tlkMaxChatsFloor) continue;
    const q = tlkColleague(p);
    if (q && tlkStartVisit(p, q)) { r.join = false; return; }
  }
  tlkDeskScan();
}

/** The nearest colleague on the floor of p worth a visit: at rest on a break or seated at a desk, idle or done, free for a chat. */
function tlkColleague(p) {
  let best = null;
  let bd = tlkJoinReach;
  for (let i = 0; i < PEOPLE.length; i++) {
    const q = PEOPLE[i];
    if (q === p || q.floor !== p.floor || !tlkChatFree(q)) continue;
    const st = tlkStateOf(q);
    if (st !== 'idle' && st !== 'done') continue;
    if (!tlkHostActs[q.act] && !tlkAtDesk(q) && !(q.act === null && !q.seated)) continue;
    const d = Math.abs(q.cx - p.cx) + Math.abs(q.cy - p.cy);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

function tlkSnap(p) {
  return { prop: p.prop, pose: p.pose, dir: p.dir, res: p.res.slice() };
}

/** Starts the cool-down of everybody in `parts` (a chat of two, three or four people). */
function tlkChatStarted(parts) {
  tlkLastChat = tlkClock;
  for (let i = 0; i < parts.length; i++) tlkCool.set(parts[i], tlkClock + tlkCoolSecs);
}

/** A chat of the people of `parts`, the first speaks first; each keeps its cup, its spot and its pose. */
function tlkStartChat(parts) {
  const rec = {
    kind: 'chat', event: null, fl: parts[0].floor, parts: parts.slice(), stage: parts.map(() => null), assign: parts.map(() => 1),
    otherId: null, thirdId: null, keep: parts.map(tlkSnap), limit: tlkGatherMax,
  };
  if (tlkStart(rec)) tlkChatStarted(parts);
}

/**
 * Adds to `group` (a pair at a break place) up to two more people of `cands` who are on the same break kind of place: same floor, free,
 * not more than tlkGroupReach cells from the first of the group, the nearest first.
 */
function tlkJoinGroup(group, cands) {
  const first = group[0];
  while (group.length < 4) {
    let best = null;
    let bd = tlkGroupReach + 1;
    for (let i = 0; i < cands.length; i++) {
      const q = cands[i];
      if (group.indexOf(q) >= 0 || q.floor !== first.floor || !tlkChatActs[q.act]) continue;
      const d = Math.abs(q.cx - first.cx) + Math.abs(q.cy - first.cy);
      if (d < bd) { bd = d; best = q; }
    }
    if (!best) return;
    group.push(best);
  }
}

/** A third person to join the visit of `p` to `q`: free, at rest, idle or done, not more than tlkVisitReach cells from `q`, the nearest. */
function tlkVisitThird(p, q) {
  let best = null;
  let bd = tlkVisitReach + 1;
  for (let i = 0; i < PEOPLE.length; i++) {
    const r = PEOPLE[i];
    if (r === p || r === q || r.floor !== q.floor || !tlkChatFree(r)) continue;
    const st = tlkStateOf(r);
    if (st !== 'idle' && st !== 'done') continue;
    if (!tlkHostActs[r.act] && !tlkAtDesk(r) && !(r.act === null && !r.seated)) continue;
    const d = Math.abs(r.cx - q.cx) + Math.abs(r.cy - q.cy);
    if (d < bd) { bd = d; best = r; }
  }
  return best;
}

/**
 * `p` walks to the place where one stands to talk to `q` (who keeps its cup, its spot or its seat) and they chat; `p` speaks first.
 * A third person at rest near `q` joins them and stays where it is.
 */
function tlkStartVisit(p, q) {
  const v = personVisitCell(q);
  const r = tlkVisitThird(p, q);
  const parts = r ? [p, q, r] : [p, q];
  const rec = {
    kind: 'chat', event: null, fl: p.floor, parts, stage: [{ x: v.x, y: v.y, f: v.f }, null, null].slice(0, parts.length), assign: parts.map(() => 1),
    otherId: null, thirdId: null, keep: [null, tlkSnap(q), r ? tlkSnap(r) : null].slice(0, parts.length), limit: tlkGatherMax,
  };
  if (!tlkStart(rec)) return false;
  tlkChatStarted(parts);
  return true;
}

/**
 * Every 25 to 60 s per floor (the first one 8 to 25 s after the floor is first looked at), two people seated at desks not more than
 * tlkDeskReach cells apart, running, idle or done, swap two or three lines of the `desk` set without getting up (the person at work
 * keeps its typing pose and starts typing again afterwards). Without a pair the floor looks again 3 s later.
 */
function tlkDeskScan() {
  for (let i = 0; i < FLOORS.length; i++) {
    const fl = FLOORS[i];
    if (!fl.plan || (fl.p !== undefined && fl.p < 1)) continue;
    const t = tlkDeskNext.get(fl);
    if (t === undefined) { tlkDeskNext.set(fl, tlkClock + rnd(8, 25)); continue; }
    if (tlkClock < t || tlkChatCount(fl) >= tlkMaxChatsFloor) continue;
    if (tlkStartDesk(fl)) { tlkDeskNext.set(fl, tlkClock + rnd(25, 60)); return; }
    tlkDeskNext.set(fl, tlkClock + 3);
  }
}

function tlkStartDesk(fl) {
  const c = tlkCands;
  c.length = 0;
  for (let i = 0; i < PEOPLE.length; i++) {
    const p = PEOPLE[i];
    if (p.floor !== fl || !tlkChatFree(p) || !tlkAtDesk(p)) continue;
    const st = tlkStateOf(p);
    if (st === 'running' || st === 'idle' || st === 'done') c.push(p);
  }
  const pairs = tlkPairs;
  pairs.length = 0;
  for (let i = 0; i < c.length; i++) {
    for (let j = i + 1; j < c.length; j++) {
      if (Math.abs(c[i].cx - c[j].cx) + Math.abs(c[i].cy - c[j].cy) <= tlkDeskReach) pairs.push(c[i], c[j]);
    }
  }
  if (!pairs.length) return false;
  const k = Math.floor(rnd(0, pairs.length / 2)) * 2;
  const flip = rnd(0, 1) < 0.5;
  const a = pairs[flip ? k + 1 : k];
  const b = pairs[flip ? k : k + 1];
  const parts = [a, b];
  if (rnd(0, 1) < tlkDeskThird) {   // a third person seated near the pair adds a line
    let best = null;
    let bd = 1e9;
    for (let i = 0; i < c.length; i++) {
      const r = c[i];
      if (r === a || r === b) continue;
      const da = Math.abs(r.cx - a.cx) + Math.abs(r.cy - a.cy);
      const db = Math.abs(r.cx - b.cx) + Math.abs(r.cy - b.cy);
      // the desks of a room are 9 cells apart along a row and 5 along a column: three desks are never all within 12 of each other
      if (Math.min(da, db) <= tlkDeskReach && Math.max(da, db) <= 2 * tlkDeskReach && da + db < bd) { bd = da + db; best = r; }
    }
    if (best) parts.push(best);
  }
  const rec = {
    kind: 'chat', desk: true, event: null, fl, parts, stage: parts.map(() => null), assign: parts.map(() => 1),
    otherId: null, thirdId: null, keep: parts.map(tlkSnap), limit: tlkGatherMax,
  };
  if (!tlkStart(rec)) return false;
  tlkChatStarted(parts);
  return true;
}

/* ------------------------------------------ council room ------------------------------------------ */

const tlkCouncilNext = new WeakMap();   // Floor -> tlkClock of the next exchange in its council room
const tlkSeated = [];                   // reused: the members at their place in the council room of the floor being looked at

/**
 * Two members of a council sitting in the council room of a floor talk now and then: an exchange of two bubbles (kind 'chat', council
 * lines of dialogues.js, logged as 'seance' by talkKind), the first one 8 to 16 s after the second member has taken its seat, then
 * every 20 to 40 s. They stay seated and facing their seat. Runs twice a second with the chatter scan.
 */
function tlkCouncilScan() {
  if (CONVERSATIONS.length >= tlkMaxConv - 1) return;
  for (let i = 0; i < FLOORS.length; i++) {
    const fl = FLOORS[i];
    if (!fl.plan || !fl.plan.council || (fl.p !== undefined && fl.p < 1)) continue;
    const c = tlkSeated;
    c.length = 0;
    for (let k = 0; k < PEOPLE.length; k++) {
      const p = PEOPLE[k];
      if (p.floor === fl && p.inCouncil && p.seated && tlkAtRest(p)) c.push(p);
    }
    if (c.length < 2) { tlkCouncilNext.delete(fl); continue; }
    const t = tlkCouncilNext.get(fl);
    if (t === undefined) { tlkCouncilNext.set(fl, tlkClock + rnd(8, 16)); continue; }
    if (tlkClock < t) continue;
    const a = c[Math.floor(rnd(0, c.length))];
    let b = c[Math.floor(rnd(0, c.length - 1))];
    if (b === a) b = c[c.length - 1];
    tlkCouncilNext.set(fl, tlkClock + (tlkStartCouncilChat(a, b) ? rnd(20, 40) : 5));
    return;
  }
}

function tlkStartCouncilChat(a, b) {
  const sa = tlkSnap(a);
  const sb = tlkSnap(b);
  sa.pose = 'sit';
  sb.pose = 'sit';
  const rec = {
    kind: 'chat', council: true, event: null, fl: a.floor, parts: [a, b], stage: [null, null], assign: [1, 1],
    otherId: null, thirdId: null, keep: [sa, sb], limit: tlkGatherMax,
  };
  return tlkStart(rec);
}

/* ------------------------------------------ the tick ------------------------------------------ */

let tlkFaults = 0;

/** A fault in a conversation must never stop the frame loop: it is logged (three times at most) and the conversation ends. */
function tlkFault(e, conv) {
  if (tlkFaults++ < 3) console.error('talk', e);
  if (conv) {
    try { tlkEnd(conv, true); } catch (e2) { const i = CONVERSATIONS.indexOf(conv); if (i >= 0) CONVERSATIONS.splice(i, 1); }
  }
}

function tickTalk(dt) {
  tlkFrame++;
  tlkClock += dt;
  for (let i = CONVERSATIONS.length - 1; i >= 0; i--) {
    const conv = CONVERSATIONS[i];
    if (!conv) continue;
    try { tlkStep(conv, dt); } catch (e) { tlkFault(e, conv); }
  }
  tlkPumpT += dt;
  if (tlkPumpT >= 0.25) {
    tlkPumpT = 0;
    try { tlkPump(); } catch (e) { tlkFault(e, null); }
  }
  tlkScanT += dt;
  if (tlkScanT >= 0.5) {
    tlkScanT = 0;
    try { tlkScan(); } catch (e) { tlkFault(e, null); }
    try { tlkCouncilScan(); } catch (e) { tlkFault(e, null); }
  }
  for (let i = tlkBoards.length - 1; i >= 0; i--) {
    const b = tlkBoards[i];
    b.t -= dt;
    if (b.t > 0) continue;
    tlkBoards.splice(i, 1);
    let busy = false;
    for (let k = 0; k < CONVERSATIONS.length; k++) if (CONVERSATIONS[k].kind === 'plan' && CONVERSATIONS[k].floor === b.fl) busy = true;
    if (!busy && b.fl.fx) b.fl.fx.board = 0;
  }
  if (typeof dbxUpdate === 'function') dbxUpdate();
}

/* ------------------------------------------ bubbles ------------------------------------------ */

const tlkItems = [];              // reused: one per bubble of the floor being drawn
const tlkObst = [];               // reused: boxes of the people who talk, [x, y, w, h] (a bubble never covers them, unless pass 3 or 4)
const tlkSoft = [];               // reused: boxes of everybody else on the floor (a bubble avoids them when it can)
const tlkKeepCache = new WeakMap();
const tlkPref = new WeakMap();    // Person -> { pass, c }: the place that fitted last time (no flicker), dropped at each new line
const tlkOut = [];                // by floor index: { frame, list, pool }
const tlkEmpty = [];
const tlkNear = 16;               // a bubble stays within this many plan px of the head or the feet of its person, sideways and up or down
const tlkNearC = 10;              // candidates 0 to 9 are the close places, 10 and more the bounded offsets
const tlkOffs = [0, -8, 8, -16, 16, -24, 24, -32, 32, -40, 40, -48, 48, -56, 56, -64, 64];
const tlkCandidates = tlkNearC + 2 * tlkOffs.length;
// passes of the search, best first: [soft, loose, from, to, speech only]. `soft`: also clear of the people who do not talk; `loose` bit 1:
// over the keep-out boxes (room names, plaques), bit 2: over the people who talk.
const tlkPasses = [
  [1, 0, 0, tlkNearC, false],
  [0, 0, 0, tlkNearC, false],
  [0, 1, 0, tlkNearC, false],
  [0, 3, 0, tlkNearC, true],
  [0, 3, tlkNearC, tlkCandidates, false],
];
const tlkBounds = { x0: 0, y0: 0, x1: 0, y1: 0 };
let tlkN = 0;
let tlkNo = 0;
let tlkNs = 0;
let tlkStateImgs = null;
let tlkCx = 0;
let tlkCy = 0;
let tlkCw = 0;
let tlkCh = 0;
let tlkCm = 0;
let tlkLeft = 0;
let tlkSeeY0 = 0;
let tlkSeeY1 = 0;
let tlkRight = 0;

function tlkItem() {
  let it = tlkItems[tlkN];
  if (!it) it = tlkItems[tlkN] = { p: null, conv: null, img: null, w: 0, h: 0, ax: 0, top: 0, feet: 0, fill: 'white' };
  tlkN++;
  return it;
}

const tlkSince = new WeakMap();   // Person -> { s, t, key, img }: last state seen, when it began, the timed bubble
let tlkBounce = 0;
let tlkAge = 0;

/** Whole minutes since the state of p began (OfficeAgent.since), 0 without it. */
function tlkMins(p) {
  const since = p.info.since;
  return since ? Math.max(0, Math.floor((Date.now() - since) / 60000)) : 0;
}

/** A bubble with an icon and how long, cached per person until the minute or the fill changes. */
function tlkTimed(rec, kind, mins, fill, icon) {
  const key = kind + '|' + mins + '|' + fill;
  if (rec.key === key && rec.img) return rec.img;
  const text = mins < 1 ? "à l'instant" : mins < 60 ? mins + ' min' : Math.floor(mins / 60) + ' h';
  const w = 13 + textWidth(text) + 4;
  const b = makeBuffer(w, 13);
  tlkBox(b.g, 0, 0, w, 13, fill);
  icon(b.g);
  drawText(b.g, text, 12, 1, 'ink');
  rec.key = key;
  rec.img = b.c;
  return b.c;
}

/** The state bubble of p for this frame, or null; sets tlkBounce (px up) and tlkAge (s since the state began or the last reminder). */
function tlkStateMark(p, s, st, pulse, T) {
  let rec = tlkSince.get(p);
  if (!rec) { rec = { s, t: -99, key: '', img: null }; tlkSince.set(p, rec); }   // the first state seen: no bounce
  else if (rec.s !== s) { rec.s = s; rec.t = T; }
  tlkAge = T - rec.t;
  tlkBounce = 0;
  if (s === 'waiting') {
    const cyc = tlkAge > 30 ? (tlkAge - 30) % 30 : tlkAge;   // a reminder every 30 s
    if (!REDUCED && cyc < 1.4) tlkBounce = Math.round(Math.abs(Math.sin(cyc * Math.PI * 2.15)) * 6 * (1 - cyc / 1.4));
    if (cyc < 1.4) tlkAge = cyc;
    const perm = p.info.waitingFor === 'permission';
    return tlkTimed(rec, perm ? 'k' : 'q', tlkMins(p), pulse ? 'lampHi' : 'lamp', perm ? tlkKey : tlkQ);
  }
  if (s === 'error') {
    const mins = tlkMins(p) || Math.max(0, Math.floor((Date.now() - (p.info.updatedAt || Date.now())) / 60000));
    return tlkTimed(rec, 'e', mins, 'red', tlkBang);
  }
  if (s === 'queued' || p.icon === 'hourglass') return st.hour;
  if (s === 'done' && tlkAge < 8) return st.tick;
  return null;
}

function tlkQ(g) { drawText(g, '?', 4, 1, 'ink'); }
function tlkBang(g) { drawText(g, '!', 5, 1, 'white'); }
function tlkKey(g) {
  rect(g, 2, 5, 3, 3, 'ink'); rect(g, 3, 6, 1, 1, 'lamp'); rect(g, 5, 6, 4, 1, 'ink'); rect(g, 7, 7, 1, 2, 'ink'); rect(g, 9, 7, 1, 1, 'ink');
}
function tlkTick(g) {
  for (let k = 0; k < 7; k++) rect(g, 2 + k, k < 3 ? 6 + k : 10 - k, 1, 1, 'ink');
}

/** A ring that grows on the floor around the feet when a wait starts, stepped, in buffer px. */
function tlkRing(g, cx, cy, age) {
  const r = 5 + Math.round(age * 9);
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2;
    rect(g, cx + Math.round(Math.cos(a) * r) - 1, cy + Math.round(Math.sin(a) * r * 0.45), 2, 1, age < 0.7 ? 'lampHi' : 'lamp');
  }
}

function tlkStates() {
  if (tlkStateImgs) return tlkStateImgs;
  const mk = (w, h, fill, draw) => {
    const b = makeBuffer(w, h);
    tlkBox(b.g, 0, 0, w, h, fill);
    draw(b.g);
    return b.c;
  };
  tlkStateImgs = {
    hour: mk(11, 11, 'steelD', (g) => g.drawImage(PROPS.hourglass, 3, 3)),
    tick: mk(11, 11, 'leafL', tlkTick),
  };
  return tlkStateImgs;
}

/** The waiting people that the floor camera does not show: { id, name, floor, dir: 'up' | 'down' | 'left' | 'right' }, reused. */
const OFF_VIEW = [];
let tlkSparkT = 0;
const tlkKeysDy = 5;   // the keyboard sits at desk top + 5 (floor.js), fplSitDy - tlkKeysDy above the feet of the person at a desk

/** Every frame, after renderBuilding: sparks of typing over the busy desks of the floors drawn in detail, and OFF_VIEW. */
function tickMarks(cam, T) {
  let n = 0;
  const spark = !REDUCED && T - tlkSparkT > 0.25;
  if (spark) tlkSparkT = T;
  if (NAV.mode === 'floor') {
    for (let i = 0; i < PEOPLE.length; i++) {
      const p = PEOPLE[i];
      if (!p.present || !p.info || !p.floor || p.tz) continue;
      const fl = p.floor;
      // on the keyboard (desk top + 5, the feet of the person at the desk are desk top + 18), either side of the head: a seat
      // that is no desk (sofa, council) has no keyboard
      if (spark && p.info.state === 'running' && p.seated && p.seatId && p.seatId !== 'council' && fl.tier === 0 && Math.random() < 0.12) {
        const side = Math.random() < 0.5 ? -1 : 1;
        emitParticle(fl.index, PART.spark, p.x + side * (4 + Math.random() * 2), p.y - (fplSitDy - tlkKeysDy), side * 3, -14, 0.4);
      }
      if (p.info.state !== 'waiting') continue;
      const wy = fl.y + fl.dy + p.y, wx = STAIRS_W + p.x;
      const dir = wy < cam.y + 12 ? 'up' : wy - 20 > cam.y + cam.bh ? 'down' : wx < cam.x ? 'left' : wx > cam.x + cam.bw ? 'right' : '';
      if (!dir) continue;
      let o = OFF_VIEW[n];
      if (!o) o = OFF_VIEW[n] = { id: '', name: '', floor: '', dir: '' };
      o.id = p.id; o.name = p.info.title; o.floor = fl.title; o.dir = dir;
      n++;
    }
  }
  OFF_VIEW.length = n;
}

/**
 * Boxes (plan px) that no bubble may cover: the containers of the labels that floor.js draws on the text layer and always
 * keeps (it only omits desk names, room headers and « Postes libres » when a bubble touches them, and a bubble must not
 * hide a room name): room headers, « Postes libres », chef panels and the fixed signs. They mirror the `flrSetBox` boxes of
 * drawFloorLabels; heights are those of a line at zoom 1, the largest.
 */
function tlkKeep(plan) {
  let k = tlkKeepCache.get(plan);
  if (!k) {
    k = [];
    for (const rm of plan.rooms) k.push([rm.header.x, rm.header.y, rm.header.w, 22]);
    if (plan.open.rect.w > 0) k.push([plan.open.rect.x * CELL, 74, Math.min(plan.open.rect.w * CELL, 92), 13]);
    const W = plan.width;
    for (const o of plan.offices) k.push([o.rect.x * CELL + 128, 32, 88, 24]);
    if (plan.council) k.push([plan.council.rect.x * CELL + 8, 2, 88, 12]);   // plaque of the council room
    k.push([52, 274, 46, 12]);                  // Cafétéria
    k.push([W - 112, 298, 64, 12]);             // Sanitaires
    k.push([8, 308, 100, 12]);                  // Escalier
    k.push([W - 108, 308, 100, 12]);            // Ascenseur
    if (plan.id === '') k.push([Math.round((W * 0.4) / CELL) * CELL - 52, 338, 42, 11]);   // Accueil
    tlkKeepCache.set(plan, k);
  }
  return k;
}

function tlkHits(x, y, w, h, r) {
  return x < r[0] + r[2] && r[0] < x + w && y < r[1] + r[3] && r[1] < y + h;
}

/**
 * Tries candidate c of item `it`; on success leaves the rect (top left, tail included) in tlkCx, tlkCy, tlkCw, tlkCh and the
 * tail kind in tlkCm (0 tail down, 1 tail up, 2 tail left: box on the right of the speaker, 3 tail right). Candidates:
 * 0 to 2 above the head (centred, reaching left, reaching right), 3 to 5 the same below the feet, 6 and 7 beside the head
 * (right, left), 8 and 9 beside the whole group of people who talk (right, left), then tlkOffs.length offsets along the row above
 * the head and as many below the feet. Every candidate must stay within tlkNear plan px of the person, sideways and up or down:
 * a bubble that cannot is not drawn (the dialog box has the line).
 * `soft`: also keep clear of the people who do not talk. `loose` bit 1: the keep-out boxes are ignored, bit 2: the people who talk too.
 */
function tlkTryCandidate(it, c, placed, np, keep, soft, loose) {
  const w = it.w;
  const h = it.h;
  const b = tlkBounds;
  let x;
  let y;
  let ww = w;
  let hh = h + tlkTail;
  let m = 0;
  if (c >= tlkNearC) {   // bounded offsets along the row, above the head or below the feet
    const e = c - tlkNearC;
    const below = e >= tlkOffs.length;
    x = Math.round(it.ax - w / 2 + tlkOffs[below ? e - tlkOffs.length : e]);
    if (x + w > b.x1) x = b.x1 - w;
    if (x < b.x0) x = b.x0;
    if (below) { m = 1; y = it.feet + 3; } else y = it.top - 3 - hh;
  } else if (c < 6) {
    const col = c % 3;
    x = Math.round(col === 0 ? it.ax - w / 2 : col === 1 ? it.ax - w + 12 : it.ax - 12);
    if (x + w > b.x1) x = b.x1 - w;
    if (x < b.x0) x = b.x0;
    if (c >= 3) { m = 1; y = it.feet + 3; } else y = it.top - 3 - hh;
  } else {
    const right = c === 6 || c === 8;
    m = right ? 2 : 3;
    ww = w + tlkTail;
    hh = h;
    const edge = c < 8 ? (right ? it.ax + 9 : it.ax - 9) : right ? Math.max(tlkRight, it.ax + 6) + 5 : Math.min(tlkLeft, it.ax - 6) - 5;
    x = Math.round(right ? edge : edge - ww);
    y = Math.max(b.y0, Math.min(b.y1 - hh, (it.top + it.feet) / 2 - h / 2));   // beside the head, slid inside the free part of the plate
  }
  y = Math.round(y);
  tlkCx = x;
  tlkCy = y;
  tlkCw = ww;
  tlkCh = hh;
  tlkCm = m;
  if (x < b.x0 || x + ww > b.x1 || y < b.y0 || y + hh > b.y1) return false;
  if (tlkGap(it, x, y, ww, hh) > tlkNear) return false;
  for (let i = 0; i < np; i++) if (tlkHits(x, y, ww, hh, placed[i])) return false;
  if ((loose & 1) === 0) for (let i = 0; i < keep.length; i++) if (tlkHits(x, y, ww, hh, keep[i])) return false;
  if ((loose & 2) === 0) for (let i = 0; i < tlkNo; i++) if (tlkHits(x, y, ww, hh, tlkObst[i])) return false;
  if (soft) for (let i = 0; i < tlkNs; i++) if (tlkHits(x, y, ww, hh, tlkSoft[i])) return false;
  return true;
}

/** How far a box (plan px) is from the person of item `it`: the larger of the sideways gap to its x and the gap to its head or feet. */
function tlkGap(it, x, y, ww, hh) {
  const dx = it.ax < x ? x - it.ax : it.ax > x + ww ? it.ax - x - ww : 0;
  const dy = y + hh <= it.top ? it.top - y - hh : y >= it.feet ? y - it.feet : 0;
  return dx > dy ? dx : dy;
}

/**
 * Looks for a place for item `it`, best pass first (see tlkPasses). The place kept from the last frames is tried at the start of its
 * own pass, so a bubble keeps its place as long as nothing better than that pass has become free, and never keeps a far one.
 * True when found (the rect is in tlkCx.. and the place is remembered).
 */
function tlkPlace(it, placed, np, keep) {
  const pref = tlkPref.get(it.p);
  const mask = it.conv ? 3 : 1;
  for (let pass = 0; pass < tlkPasses.length; pass++) {
    const P = tlkPasses[pass];
    if (P[4] && !it.conv) continue;
    const soft = P[0] === 1;
    const loose = P[1] & mask;
    if (pref && pref.pass === pass && tlkTryCandidate(it, pref.c, placed, np, keep, soft, loose)) return true;
    for (let c = P[2]; c < P[3]; c++) {
      if (tlkTryCandidate(it, c, placed, np, keep, soft, loose)) { tlkPref.set(it.p, { pass, c }); return true; }
    }
  }
  return false;
}

/** An outlined wedge of two rows leaving the box edge row y (tail down: s = 1, tail up: s = -1) at column tx. */
function tlkDrawTail(g, fill, tx, y, up) {
  const s = up ? -1 : 1;
  rect(g, tx - 2, y, 1, 1, 'ink');
  rect(g, tx - 1, y, 3, 1, fill);
  rect(g, tx + 2, y, 1, 1, 'ink');
  rect(g, tx - 1, y + s, 1, 1, 'ink');
  rect(g, tx, y + s, 1, 1, fill);
  rect(g, tx + 1, y + s, 1, 1, 'ink');
  rect(g, tx, y + 2 * s, 1, 1, 'ink');
}

/** The same on a side edge: column x is the border column of the box, `dir` -1 points left, +1 points right. */
function tlkDrawSideTail(g, fill, x, ty, dir) {
  rect(g, x, ty - 2, 1, 1, 'ink');
  rect(g, x, ty - 1, 1, 3, fill);
  rect(g, x, ty + 2, 1, 1, 'ink');
  rect(g, x + dir, ty - 1, 1, 1, 'ink');
  rect(g, x + dir, ty, 1, 1, fill);
  rect(g, x + dir, ty + 1, 1, 1, 'ink');
  rect(g, x + 2 * dir, ty, 1, 1, 'ink');
}

function tlkOutOf(fl) {
  let o = tlkOut[fl.index];
  if (!o) o = tlkOut[fl.index] = { frame: -1, list: [], pool: [], n: 0 };
  return o;
}

function tlkShownOn(p, fl, filter) {
  if (!p || p.floor !== fl || !p.present || !p.visible || p.tz) return false;
  if (p.y < tlkSeeY0 || p.y - 20 > tlkSeeY1 || p.x < tlkBounds.x0 - 8 || p.x > tlkBounds.x1 + 8) return false;   // out of the view: no floating bubble
  return !filter || (p.info && p.info.state === 'waiting');
}

function tlkTalking(p) {
  if (p.conv && p.conv.phase === 'talk') return true;
  for (let i = 0; i < CONVERSATIONS.length; i++) {
    const cv = CONVERSATIONS[i];
    if (cv.phase === 'talk' && cv.solo && cv.parts[0] === p) return true;
  }
  return false;
}

/**
 * State bubbles and speech bubbles of floor fl, in buffer px (g has the identity transform). Placed in plan px so that
 * bubbleRects is exact; the rects of this frame stay in tlkOut[fl.index] for the labels and the hit test.
 */
function drawBubbles(g, fl, cam, T) {
  try {
    tlkDrawBubbles(g, fl, cam, T);
  } catch (e) {
    tlkFault(e, null);
  }
}

function tlkDrawBubbles(g, fl, cam, T) {
  const out = tlkOutOf(fl);
  out.frame = tlkFrame;
  out.list.length = 0;
  out.n = 0;
  const plan = fl.plan;
  const filter = typeof pplWaitFilter !== 'undefined' && pplWaitFilter;
  // plan px of the part of the plate that the view shows and that the dialog box leaves free
  const o0 = floorToScreen(fl, cam, 0, 0);
  const ox = o0.x;
  const oy = o0.y;
  const ins = cam.insets;
  const b = tlkBounds;
  const seeY0 = ins.top - oy;
  const seeY1 = cam.bh - ins.bottom - oy;
  b.x0 = Math.max(2, ins.left - ox + 1);
  b.x1 = Math.min(plan.width - 2, cam.bw - ins.right - ox - 1);
  b.y0 = Math.max(1, seeY0 + 1);
  b.y1 = Math.min(PLATE_H - 1, seeY1 - 1);
  tlkSeeY0 = seeY0;
  tlkSeeY1 = seeY1;
  tlkN = 0;
  tlkNo = 0;
  tlkLeft = 1e9;
  tlkRight = -1e9;
  for (let i = 0; i < CONVERSATIONS.length; i++) {
    const cv = CONVERSATIONS[i];
    if (cv.phase !== 'talk') continue;
    for (let k = 0; k < cv.parts.length; k++) {
      const q = cv.parts[k];
      if (q.floor !== fl || !q.visible || q.tz) continue;
      let o = tlkObst[tlkNo];
      if (!o) o = tlkObst[tlkNo] = [0, 0, 0, 0];
      o[0] = q.x - 6; o[1] = q.y - 20; o[2] = 12; o[3] = 21;
      if (o[0] < tlkLeft) tlkLeft = o[0];
      if (o[0] + 12 > tlkRight) tlkRight = o[0] + 12;
      tlkNo++;
    }
    const cur = cv.cur;
    if (!cur || !cv.buf) continue;
    const p = cv.parts[cur.who];
    if (!tlkShownOn(p, fl, filter)) continue;
    const it = tlkItem();
    it.p = p; it.conv = cv; it.img = cv.buf.c; it.w = cur.w; it.h = cur.h; it.ax = p.x; it.top = p.y - 21; it.feet = p.y; it.fill = cv.fill;
  }
  const people = peopleOnFloor(fl);
  const st = tlkStates();
  const pulse = REDUCED ? 0 : ((T * 2) | 0) & 1;
  tlkNs = 0;
  for (let i = 0; i < people.length; i++) {
    const p = people[i];
    if (!p.visible || p.alpha < 0.5 || !p.info) continue;
    if (p.y < seeY0 - 24 || p.y - 40 > seeY1) continue;   // too far from the view to matter for placement
    if (!(p.conv && p.conv.phase === 'talk')) {
      let o = tlkSoft[tlkNs];
      if (!o) o = tlkSoft[tlkNs] = [0, 0, 0, 0];
      o[0] = p.x - 6; o[1] = p.y - 20; o[2] = 12; o[3] = 21;
      tlkNs++;
    }
    const s = p.info.state;
    const img = tlkStateMark(p, s, st, pulse, T);
    if (img && s === 'waiting' && tlkAge < 1.4 && !REDUCED) tlkRing(g, Math.round(ox) + Math.round(p.x), Math.round(oy) + Math.round(p.y), tlkAge);
    if (!img || tlkTalking(p) || !tlkShownOn(p, fl, filter)) continue;
    const it = tlkItem();
    it.p = p; it.conv = null; it.img = img; it.w = img.width; it.h = img.height; it.ax = p.x; it.top = p.y - 21 - tlkBounce; it.feet = p.y;
    it.fill = s === 'waiting' ? (pulse ? 'lampHi' : 'lamp') : s === 'error' ? 'red' : s === 'done' ? 'leafL' : 'steelD';
  }
  if (tlkN === 0) return;

  const keep = tlkKeep(plan);
  const placed = out.pool;
  let np = 0;
  for (let n = 0; n < tlkN; n++) {
    const it = tlkItems[n];
    const ok = tlkPlace(it, placed, np, keep);
    if (!ok) continue;   // no free place for it in the visible part of the plate: left out this frame (the dialog box has the line)
    let r = placed[np];
    if (!r) r = placed[np] = [0, 0, 0, 0, null];
    r[0] = tlkCx; r[1] = tlkCy; r[2] = tlkCw; r[3] = tlkCh; r[4] = it.conv;
    np++;
    out.list.push(r);
    const sx = Math.round(ox) + tlkCx + (tlkCm === 2 ? tlkTail : 0);
    const sy = Math.round(oy) + tlkCy + (tlkCm === 1 ? tlkTail : 0);
    g.drawImage(it.img, sx, sy);
    if (tlkCm < 2) {
      const tx = sx + Math.max(4, Math.min(it.w - 5, Math.round(it.ax) - (tlkCx + 0)));
      if (tlkCm === 1) tlkDrawTail(g, it.fill, tx, sy, true);
      else tlkDrawTail(g, it.fill, tx, sy + it.h - 1, false);
    } else {
      const mid = Math.round((it.top + it.feet) / 2) - 3;
      const ty = Math.round(oy) + Math.max(tlkCy + 4, Math.min(tlkCy + it.h - 5, mid));
      if (tlkCm === 2) tlkDrawSideTail(g, it.fill, sx, ty, -1);
      else tlkDrawSideTail(g, it.fill, sx + it.w - 1, ty, 1);
    }
  }
  out.n = np;
}

/** Plan px boxes of the bubbles drawn this frame on fl: [x, y, w, h, conv | null]. A reused array, empty when none was drawn. */
function bubbleRects(fl) {
  const o = tlkOut[fl.index];
  return o && o.frame === tlkFrame ? o.list : tlkEmpty;
}

/**
 * A box of floor fl, plan px, drawn after its bubbles this frame (a celebration plate, a cry): the labels keep clear of it as of
 * a bubble. From the pool of the floor: nothing allocated once warm (2.12).
 */
function bubbleReserve(fl, x, y, w, h) {
  const out = tlkOutOf(fl);
  if (out.frame !== tlkFrame) { out.frame = tlkFrame; out.list.length = 0; out.n = 0; }
  let r = out.pool[out.n];
  if (!r) r = out.pool[out.n] = [0, 0, 0, 0, null];
  r[0] = x; r[1] = y; r[2] = w; r[3] = h; r[4] = null;
  out.n++;
  out.list.push(r);
}

/** The conversation whose speech bubble holds the plan point (px, py) of floor fl, or null. */
function bubbleAt(fl, px, py) {
  const list = bubbleRects(fl);
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i];
    if (r[4] && px >= r[0] && px < r[0] + r[2] && py >= r[1] && py < r[1] + r[3]) return r[4];
  }
  return null;
}

/** A click on a bubble or on one of the pair: the dialog box (dialog.js). */
function openDialogFor(conv) {
  if (conv && typeof showDialog === 'function') showDialog(conv);
}
