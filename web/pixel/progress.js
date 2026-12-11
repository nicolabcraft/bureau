/* web/pixel/progress.js : progress of the requests, see docs/vue-pixel.md 2.20
   Shares one scope with the other web/pixel files: the public names are PROGRESS_PARTS and the progress* functions; every other
   top-level name wears `prg`. Declares only, nothing runs at load (boot.js calls progressInit, then progressSync on every state).

   What it does.
   - The progress of a request is the share of the lots of its mission plan that are done: 6 lots done out of 14 is 43 %. A plan that
     waits for the user has no percentage (« Plan à valider »); a mission the chef handed in counts as 100 %. Below 100 % it never shows 100.
   - Four parts, each with its switch in « Réglages » (localStorage 'bureau.avancement', a JSON object, every part on by default):
     plan: the percentage on the plan button, a gauge in the mission plan, a line at the foot of each floor of the floor bar (app.js,
       facade.js);
     panneau: the yellow sign of a chef office shows the lots of its team, each service room a tab with its own lots (pieces here, labels
       in floor.js);
     tableau: a header button and a list of every request, floor by floor (app.js);
     hall: a big board in the lounge of the ground floor with every request, in place of the banquettes (baked here through
       progressPaintHall, the moving parts in a piece, the labels in floor.js). It pages every 8 s when the requests do not fit.
   - progressSync diffs the lots between two states: a lot that becomes done flashes white and a « +1 » rises over its room (or the
     sign), a mission that reaches 100 % throws a burst of pixels over its sign and over the hall board. Nothing on the first state.
   - prefers-reduced-motion: no blinking, no flips, no « +1 » and no burst.
   - The pieces drawn every frame allocate nothing: the texts are built once per state. */

const PROGRESS_PARTS = ['plan', 'panneau', 'tableau', 'hall'];
const prgKey = 'bureau.avancement';
const prgOn = { plan: true, panneau: true, tableau: true, hall: true };
let prgLoaded = false;
let prgVer = 0;                       // bumped by every progressSync: the cached tabs of the rooms are rebuilt
const prgTeams = new Map();           // team id -> entry
const prgByAgent = new Map();         // agent id -> entry of its team
const prgFloors = new Map();          // floor id -> summary for the floor bar
const prgList = [];                   // entries, top floor first
let prgStates = null;                 // 'mission|lot' -> state at the last sync (null before the first)
let prgPcts = null;                   // mission id -> percentage at the last sync
const prgFlash = new Map();           // 'mission|lot' -> time it became done (ms)
const prgFx = [];                     // { kind: 'lot' | 'party', floorId, teamId, svc, acc, at: 'sign' | 'hall', born, x, y, plan }
let prgHallOn = false;                // the ground floor shows the big board
let prgLive = false;                  // some lot of some mission is running (the lamp of the board blinks)
const prgAcc = { dev: 'glass', arch: 'screen', design: 'lampHi', qa: 'leafL', prod: 'pot', misc: 'wallMid' };
const prgNorms = new Map();
const prgParty = ['glass', 'screen', 'lampHi', 'leafL', 'pot', 'lamp', 'white'];
const prgFlashMs = 400, prgPlusMs = 1100, prgPartyMs = 1800, prgFxMax = 24, prgPageS = 8;
const prgSlots = [];                  // rows of the hall board as last drawn: { id, pct, status, at }
const prgRow = { ry: 0, nx: 0, nw: 0, px: 0 };   // scratch of progressHallRow
const prgPages = [];                  // 'k/n' texts of the pages

/* ------------------------------ settings ------------------------------ */

function prgStore() {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch (e) { return null; }
}

/** The saved switches: anything unreadable or missing is on. Pure, tested. */
function prgParse(text) {
  const out = { plan: true, panneau: true, tableau: true, hall: true };
  let v = null;
  try { v = text ? JSON.parse(text) : null; } catch (e) { v = null; }
  if (v && typeof v === 'object') for (const p of PROGRESS_PARTS) if (v[p] === false) out[p] = false;
  return out;
}

/** Reads the switches once (booInit calls it before uiInit). */
function progressInit() {
  if (prgLoaded) return;
  prgLoaded = true;
  const store = prgStore();
  let saved = null;
  try { saved = store ? store.getItem(prgKey) : null; } catch (e) { saved = null; }
  const s = prgParse(saved);
  for (const p of PROGRESS_PARTS) prgOn[p] = s[p];
}

/** Is that part of the progress shown? 'plan' | 'panneau' | 'tableau' | 'hall'. */
function progressOn(part) {
  if (!prgLoaded) progressInit();
  return prgOn[part] === true;
}

/** Switches a part (kept in localStorage); the hall board is baked in the ground floor, which is redrawn. Returns the new setting. */
function progressSetOn(part, on) {
  if (!prgLoaded) progressInit();
  if (!Object.prototype.hasOwnProperty.call(prgOn, part)) return false;
  prgOn[part] = !!on;
  const store = prgStore();
  try { if (store) store.setItem(prgKey, JSON.stringify(prgOn)); } catch (e) { /* storage refused */ }
  prgHall();
  return prgOn[part];
}

/* ------------------------------ data ------------------------------ */

function prgNow() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

/** A service name for matching: without accents, lower case. */
function prgNorm(s) {
  if (!s) return '';
  let r = prgNorms.get(s);
  if (r === undefined) {
    r = String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    if (prgNorms.size > 400) prgNorms.clear();
    prgNorms.set(s, r);
  }
  return r;
}

/** Percentage of a mission: 100 only when every lot is done or the chef handed the mission in; 0 for a plan that waits. Pure, tested. */
function prgPct(status, d, n) {
  if (status === 'done') return 100;
  if (status === 'proposed' || !(n > 0)) return 0;
  if (d >= n) return 100;
  return Math.min(99, Math.round((100 * d) / n));
}

/**
 * The line of a floor in the floor bar, from the entries of its teams: the missions at work count together; with none, a plan that waits
 * shows the dashed line, then a finished one the full line. null without any mission. Pure, tested.
 */
function prgFloorSummary(list) {
  let d = 0, n = 0, live = 0, wait = 0, done = 0;
  for (const e of list) {
    if (e.status === 'proposed') wait++;
    else if (e.pct === 100) done++;
    else { live++; d += e.d; n += e.n; }
  }
  if (live) {
    const pct = prgPct('validated', d, n);
    return { state: 'cours', pct, key: 'cours' + pct, text: 'avancement ' + pct + ' %' };
  }
  if (wait) return { state: 'attente', pct: 0, key: 'attente', text: wait > 1 ? 'plans à valider' : 'plan à valider' };
  if (done) return { state: 'fini', pct: 100, key: 'fini', text: done > 1 ? 'missions finies' : 'mission finie' };
  return null;
}

/** Top floor first (as in the building), then the newest mission first. */
function prgCmp(a, b) {
  return (b.floor - a.floor) || (b.createdAt - a.createdAt) || (a.missionId < b.missionId ? -1 : a.missionId > b.missionId ? 1 : 0);
}

const prgDigit = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
/** The three flap digits of a percentage, blanks in front: 7 -> ' ', ' ', '7'. */
function prgDigits(pct) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  return [p >= 100 ? '1' : ' ', p >= 10 ? prgDigit[Math.floor(p / 10) % 10] : ' ', prgDigit[p % 10]];
}

function prgEntry(t, fl, now) {
  const m = t.mission, lots = [], services = new Map();
  let d = 0, r = 0;
  for (const l of m.lots) {
    const svc = prgNorm(l.service), key = fplColorKey(l.service);
    const lot = { id: String(l.id), title: l.title || '', service: l.service || '', svc, key, acc: prgAcc[key] || prgAcc.misc, state: l.state, flashAt: 0 };
    const fk = m.id + '|' + lot.id, f = prgFlash.get(fk);
    if (f !== undefined) { if (now - f < prgFlashMs) lot.flashAt = f; else prgFlash.delete(fk); }
    lots.push(lot);
    if (l.state === 'done') d++; else if (l.state === 'running') r++;
    let s = services.get(svc);
    if (!s) { s = { n: 0, d: 0, acc: lot.acc, lots: [], text: '' }; services.set(svc, s); }
    s.n++;
    if (l.state === 'done') s.d++;
    s.lots.push(lot);
  }
  for (const s of services.values()) s.text = s.d + '/' + s.n;
  const n = lots.length, status = m.status, pct = prgPct(status, d, n);
  const proposed = status === 'proposed', finished = !proposed && pct === 100;
  const floor = fl ? fl.index : -1;
  const e = {
    teamId: t.id, missionId: String(m.id), chefId: m.chefId, projectId: t.projectId == null ? '' : t.projectId,
    project: t.projectName || 'Sans projet', title: m.title || 'Mission sans titre', status, createdAt: Number(m.createdAt) || 0,
    lastActivity: Number(t.lastActivity) || 0, n, d, r, t: n - d - r, pct, lots, services, floor, floorId: fl ? fl.id : null,
    state: proposed ? 'attente' : finished ? 'fini' : 'cours',
    noText: floor <= 0 ? 'R' : String(floor),
    pctText: proposed ? '' : pct + ' %',
    countText: d + (d > 1 ? ' faits' : ' fait') + ' sur ' + n,
    signLeft: proposed ? 'Plan à valider' : finished ? 'Mission finie' : d + (d > 1 ? ' faits' : ' fait') + ' sur ' + n,
    hallNote: proposed ? 'plan à valider' : finished ? 'terminée' : m.title || 'Mission sans titre',
    noteCol: proposed ? 'lamp' : finished ? 'screen' : 'steelL',
    dig: proposed ? ['-', '-', '-'] : prgDigits(pct),
    digCol: proposed ? 'lamp' : finished ? 'screen' : 'lampHi',
    pub: null,
  };
  e.pub = {
    teamId: e.teamId, missionId: e.missionId, floor, floorTitle: fl ? fl.title : '', project: e.project, title: e.title, status,
    n, d, r, t: e.t, pct, state: e.state, lastActivity: e.lastActivity,
    lots: lots.map((l) => ({ id: l.id, title: l.title, service: l.service, colorKey: l.key, state: l.state })),
  };
  return e;
}

function prgAddFx(kind, e, lot, at, now) {
  if (prgFx.length >= prgFxMax) prgFx.shift();
  prgFx.push({ kind, floorId: kind === 'party' && at === 'hall' ? '' : e.floorId, teamId: e.teamId, svc: lot ? lot.svc : '', acc: lot ? lot.acc : 'lamp', at, born: now, x: -1, y: -1, plan: null });
}

/** Turns the ground floor's board on or off: it is baked in the floor, so the floor is redrawn when it changes. */
function prgHall() {
  const show = prgOn.hall && prgList.length > 0;
  if (show === prgHallOn) return;
  prgHallOn = show;
  const g = typeof FLOORS !== 'undefined' ? FLOORS[0] : null;
  if (g && g.id === '' && g.plan) g.ver++;
}

/** Reads the missions of a state (boot.js applyOffice, after syncFloors): entries, floor summaries, and the effects of what changed. */
function progressSync(office) {
  if (!prgLoaded) progressInit();
  prgVer++;
  const now = prgNow();
  const teams = (office && office.teams) || [];
  const states = new Map(), pcts = new Map();
  prgTeams.clear(); prgByAgent.clear(); prgFloors.clear();
  prgList.length = 0;
  prgLive = false;
  for (const t of teams) {
    if (!t || !t.mission || !Array.isArray(t.mission.lots)) continue;
    const pid = t.projectId == null ? '' : t.projectId;
    const fl = typeof floorById === 'function' ? floorById(pid) : null;
    const e = prgEntry(t, fl, now);
    prgTeams.set(t.id, e);
    for (const a of t.agents || []) prgByAgent.set(a.id, e);
    prgList.push(e);
    if (e.r > 0 && e.status !== 'proposed') prgLive = true;
    for (const lot of e.lots) {
      const k = e.missionId + '|' + lot.id;
      states.set(k, lot.state);
      if (prgStates && lot.state === 'done') {
        const was = prgStates.get(k);
        if (was !== undefined && was !== 'done') { lot.flashAt = now; prgFlash.set(k, now); prgAddFx('lot', e, lot, 'room', now); }
      }
    }
    pcts.set(e.missionId, e.pct);
    if (prgPcts && e.state === 'fini') {
      const was = prgPcts.get(e.missionId);
      if (was !== undefined && was < 100) { prgAddFx('party', e, null, 'sign', now); prgAddFx('party', e, null, 'hall', now); }
    }
  }
  prgStates = states;
  prgPcts = pcts;
  prgList.sort(prgCmp);
  const byFloor = new Map();
  for (const e of prgList) {
    if (e.floorId === null) continue;
    if (!byFloor.has(e.floorId)) byFloor.set(e.floorId, []);
    byFloor.get(e.floorId).push(e);
  }
  for (const [id, list] of byFloor) { const s = prgFloorSummary(list); if (s) prgFloors.set(id, s); }
  prgHall();
}

/** The progress of a team's mission, or null. */
function progressOfTeam(teamId) { return prgTeams.get(teamId) || null; }

/** The line of a floor in the floor bar: { state: 'cours' | 'attente' | 'fini', pct, key, text }, or null. */
function progressOfFloor(id) { return prgFloors.get(id) || null; }

/** Every request, top floor first. Read only. */
function progressList() { return prgList; }

/** The request at that place of the list, or null. */
function progressListAt(i) { return i >= 0 && i < prgList.length ? prgList[i] : null; }

/** The entry the sign of a chef office shows, when the switch is on and the team has a plan. */
function progressSign(o) {
  if (!prgOn.panneau) return null;
  return prgTeams.get(o.teamId) || null;
}

/* ------------------------------ geometry ------------------------------ */

/** The service of a room, normalized; '' when the manager declared none. */
function prgRoomSvc(fl, rm) {
  const rooms = ((fl.plan && fl.plan.spec) || fl.spec || {}).rooms || [];
  for (let i = 0; i < rooms.length; i++) if (rooms[i].key === rm.key) return prgNorm(rooms[i].service);
  return '';
}

/**
 * The tab under the header of a room: the lots of its service in the plan of its team (plan px). Cached on the room for one state.
 * { x, y, w, h, pw (pips), bar (too many lots for pips), s (service stats), e } or null.
 */
function progressTab(fl, rm) {
  if (rm.prgVer === prgVer) return rm.prgTab;
  rm.prgVer = prgVer;
  rm.prgTab = null;
  const e = prgByAgent.get(rm.managerId);
  if (!e || e.status === 'proposed') return null;
  const svc = prgRoomSvc(fl, rm), s = svc ? e.services.get(svc) : null;
  if (!s || !s.n) return null;
  const h = rm.header, bar = s.n > 10, pw = bar ? 40 : s.n * 6 - 1;
  const w = Math.min(h.w, 3 + pw + 4 + Math.ceil(textWidth(s.text) / 2) + 3);
  rm.prgTab = { x: h.x + h.w - w, y: h.y + 22, w, h: 9, pw, bar, s, e };
  return rm.prgTab;
}

/** The board of the hall, plan px: in the lounge of the ground floor, when the switch is on, some request exists and the lounge is wide. */
function progressHallBox(plan) {
  if (!prgHallOn || !plan || plan.id !== '') return null;
  if (plan.prgBox !== undefined) return plan.prgBox;
  let box = null;
  for (const f of plan.furniture) {
    if (f.kind !== 'lounge') continue;
    const x = f.x * 8, y = f.y * 8, w = f.w * 8, h = f.h * 8, bw = Math.min(w - 16, 304);
    if (bw >= 128 && h >= 100) box = { x: x + ((w - bw) >> 1), y: y + 4, w: bw, h: h - 20 };
    break;
  }
  plan.prgBox = box;
  return box;
}

/** Rows of the hall board. */
function progressHallRows(b) { return Math.max(1, Math.floor((b.h - 20) / 14)); }

function prgHallPages(b) { return Math.max(1, Math.ceil(prgList.length / progressHallRows(b))); }

/** Index of the first request on the page shown at time T (s). */
function progressHallFirst(b, T) {
  const pages = prgHallPages(b);
  return pages > 1 ? (Math.floor(T / prgPageS) % pages) * progressHallRows(b) : 0;
}

/** « 1/3 » while the board pages, else ''. */
function progressHallPage(b, T) {
  const pages = prgHallPages(b);
  if (pages < 2) return '';
  const k = Math.floor(T / prgPageS) % pages;
  let list = prgPages[pages];
  if (!list) { list = []; for (let i = 0; i < pages; i++) list.push((i + 1) + '/' + pages); prgPages[pages] = list; }
  return list[k];
}

/** Geometry of row k of the board (a scratch object): top ry, the name column nx..nx+nw, the first flap tile px. */
function progressHallRow(b, k) {
  const r = prgRow;
  r.ry = b.y + 18 + k * 14;
  r.px = b.x + b.w - 6 - (27 + 2 + textWidth('%'));
  r.nx = b.x + 27;
  r.nw = r.px - 6 - r.nx;
  return r;
}

/* ------------------------------ drawing (plan px) ------------------------------ */

function prgShadow(g, x, y, w, h) { g.globalAlpha = 0.24; rect(g, x, y, w, h, 'ink'); g.globalAlpha = 1; }

/**
 * One cell per lot in the colour of its service: full when done (white for a moment just after), a blinking strip while it runs, dark
 * to do; dashes in amber for a plan that waits. Too many lots for cells of 2 px: one bar, done then running.
 */
function prgCells(g, lots, status, x, y, w, h, T, now, todo) {
  const n = lots.length;
  if (!n) return;
  if (status === 'proposed') { for (let k = 0; k < w; k += 4) rect(g, x + k, y, Math.min(2, w - k), h, 'lamp'); return; }
  const cw = (w - (n - 1)) / n;
  if (cw < 2) {
    let d = 0, r = 0;
    for (const l of lots) { if (l.state === 'done') d++; else if (l.state === 'running') r++; }
    const dw = Math.round((w * d) / n), rw = Math.round((w * r) / n);
    rect(g, x, y, w, h, todo);
    if (dw) rect(g, x, y, dw, h, 'screen');
    if (rw) rect(g, x + dw, y, rw, h, 'screenD');
    return;
  }
  const beat = REDUCED ? 0 : Math.floor(T / 0.42);
  for (let k = 0; k < n; k++) {
    const l = lots[k], x0 = x + Math.round(k * (cw + 1)), cwk = x + Math.round(k * (cw + 1) + cw) - x0;
    if (l.state === 'done') rect(g, x0, y, cwk, h, l.flashAt && now - l.flashAt < prgFlashMs ? 'white' : l.acc);
    else if (l.state === 'running') {
      rect(g, x0, y, cwk, h, todo);
      const hh = h <= 2 ? ((beat + k) & 1 ? h : 1) : ((beat + k) & 1 ? h - 1 : h - 2);
      rect(g, x0, y + h - hh, cwk, hh, l.acc);
    } else rect(g, x0, y, cwk, h, todo);
  }
}

/** Piece of a chef office: the bar of the lots across the sign (the texts are on the label layer). */
function progressDrawSign(g, o, T) {
  const e = progressSign(o);
  if (!e) return;
  const sx = o.rect.x * 8 + 128;
  rect(g, sx + 4, 41, 80, 6, 'ink');
  prgCells(g, e.lots, e.status, sx + 5, 42, 78, 4, T, prgNow(), 'night');
}

/** Piece of a room: its tab of pips (one per lot of its service; a bar beyond ten). */
function progressDrawTab(g, fl, rm, T) {
  if (!prgOn.panneau) return;
  const tb = progressTab(fl, rm);
  if (!tb) return;
  const s = tb.s, now = prgNow();
  prgShadow(g, tb.x + 2, tb.y + tb.h, tb.w, 2);
  rect(g, tb.x, tb.y, tb.w, tb.h, 'ink');
  rect(g, tb.x, tb.y + tb.h - 1, tb.w, 1, s.d === s.n ? s.acc : 'steelD');
  if (tb.bar) { prgCells(g, s.lots, tb.e.status, tb.x + 3, tb.y + 3, tb.pw, 3, T, now, 'steelD'); return; }
  const beat = REDUCED ? 1 : Math.floor(T / 0.42);
  for (let k = 0; k < s.lots.length; k++) {
    const l = s.lots[k], x = tb.x + 3 + k * 6, y = tb.y + 2;
    if (l.state === 'done') { rect(g, x, y, 5, 5, l.flashAt && now - l.flashAt < prgFlashMs ? 'white' : l.acc); continue; }
    rect(g, x, y, 5, 5, l.acc);
    rect(g, x + 1, y + 1, 3, l.state === 'running' ? ((beat + k) & 1 ? 1 : 2) : 3, 'ink');
  }
}

/** Baked part of the hall board (flrPaintWallLayer, in place of the lounge furniture): frame, face, header strip, legs. false: no board. */
function progressPaintHall(g, plan) {
  const b = progressHallBox(plan);
  if (!b) return false;
  const { x, y, w, h } = b, rows = progressHallRows(b);
  prgShadow(g, x + 4, y + h + 11, w - 4, 3); prgShadow(g, x + w, y + 4, 3, h);
  for (const lx of [x + 16, x + w - 20]) {   // two legs on feet
    rect(g, lx, y + h, 4, 10, 'ink'); rect(g, lx + 1, y + h, 2, 10, 'steelD');
    rect(g, lx - 4, y + h + 9, 12, 3, 'ink'); rect(g, lx - 3, y + h + 9, 10, 1, 'steel');
  }
  rect(g, x, y - 2, w, 2, 'steel'); rect(g, x, y - 2, w, 1, 'steelL');   // the top edge of the board
  rect(g, x, y, w, h, 'ink'); rect(g, x + 1, y + 1, w - 2, h - 2, 'steelD'); rect(g, x + 1, y + 1, w - 2, 1, 'steel');
  rect(g, x + 3, y + 3, w - 6, h - 6, 'night');
  rect(g, x + 3, y + 3, w - 6, 12, 'ink'); rect(g, x + 3, y + 15, w - 6, 1, 'lamp');
  for (let k = 1; k < rows; k++) rect(g, x + 5, y + 18 + k * 14 - 2, w - 10, 1, 'ink');
  return true;
}

function prgSlot(k) {
  let s = prgSlots[k];
  if (!s) s = prgSlots[k] = { id: '', pct: -1, status: '', at: -1e9 };
  return s;
}

function prgTile(g, x, y, w, ch, col, t) {
  rect(g, x, y, w, 11, 'ink');
  if (t >= 0 && t < 180) {   // the flap falls: blank, then the new character, with a light seam
    if (t >= 90 && ch !== ' ') drawText(g, ch, x + ((w - textWidth(ch)) >> 1), y, col);
    rect(g, x, y + 5, w, 1, 'steel');
    return;
  }
  if (ch !== ' ') drawText(g, ch, x + ((w - textWidth(ch)) >> 1), y, col);
  rect(g, x, y + 5, 1, 1, 'night'); rect(g, x + w - 1, y + 5, 1, 1, 'night');   // the seam of the flap
}

/** Piece of the hall board: the rows of the page shown (floor tile, mini bar of the lots, percentage on flap tiles), lamp of the header. */
function progressDrawHall(g, fl, T) {
  const b = progressHallBox(fl.plan);
  if (!b) return;
  const now = prgNow(), rows = progressHallRows(b), first = progressHallFirst(b, T);
  rect(g, b.x + 6, b.y + 7, 3, 3, prgLive && (REDUCED || Math.floor(T / 0.7) % 2 === 0) ? 'lampHi' : 'steelD');
  for (let k = 0; k < rows; k++) {
    const slot = prgSlot(k), e = progressListAt(first + k);
    if (!e) { slot.id = ''; continue; }
    if (slot.id !== e.missionId || slot.pct !== e.pct || slot.status !== e.status) { slot.id = e.missionId; slot.pct = e.pct; slot.status = e.status; slot.at = now; }
    const r = progressHallRow(b, k), ry = r.ry;
    prgTile(g, b.x + 6, ry, textWidth(e.noText) + 6, e.noText, 'lampHi', -1);
    for (let j = 0; j < 3; j++) prgTile(g, r.px + j * 9, ry, 8, e.dig[j], e.digCol, REDUCED ? -1 : now - slot.at - j * 70);
    drawText(g, '%', r.px + 29, ry, 'steelL');
    rect(g, r.nx, ry + 9, r.nw, 2, 'ink');
    prgCells(g, e.lots, e.status, r.nx, ry + 9, r.nw, 2, T, now, 'steelD');
  }
}

/** Where an effect shows on this floor (plan px), or x -1: over the tab of the room of the lot, else over the sign of the team. */
function prgPlace(f, fl) {
  f.plan = fl.plan;
  f.x = -1;
  const plan = fl.plan;
  if (f.at === 'hall') { const b = progressHallBox(plan); if (b) { f.x = b.x + (b.w >> 1); f.y = b.y + 8; } return; }
  const e = prgTeams.get(f.teamId);
  if (f.kind === 'lot' && e) {
    for (const rm of plan.rooms) {
      const tb = prgByAgent.get(rm.managerId) === e ? progressTab(fl, rm) : null;
      if (tb && tb.s.lots.length && tb.s.lots[0].svc === f.svc) { f.x = tb.x + tb.w - 12; f.y = tb.y - 4; return; }
    }
  }
  for (const o of plan.offices) if (o.teamId === f.teamId) { f.x = o.rect.x * 8 + 128 + (f.kind === 'lot' ? 74 : 44); f.y = f.kind === 'lot' ? 34 : 40; return; }
}

/** Overlay after the people: « +1 » over the room of a lot just done, a burst of pixels for a mission at 100 %. */
function progressDrawFx(g, fl, T) {
  if (!prgFx.length) return;
  const now = prgNow();
  for (let i = prgFx.length - 1; i >= 0; i--) if (now - prgFx[i].born > (prgFx[i].kind === 'party' ? prgPartyMs : prgPlusMs)) prgFx.splice(i, 1);
  if (REDUCED || !prgOn.panneau && !prgOn.hall) return;
  for (const f of prgFx) {
    if (f.floorId !== fl.id) continue;
    if (f.at === 'hall' ? !prgOn.hall : !prgOn.panneau) continue;
    if (f.plan !== fl.plan) prgPlace(f, fl);
    if (f.x < 0) continue;
    const u = (now - f.born) / (f.kind === 'party' ? prgPartyMs : prgPlusMs);
    if (f.kind === 'lot') {
      const y = Math.round(f.y - 6 - u * 14);
      g.globalAlpha = u < 0.7 ? 1 : Math.max(0, (1 - u) / 0.3);
      drawText(g, '+1', f.x, y + 1, 'ink'); drawText(g, '+1', f.x, y, f.acc);
      g.globalAlpha = 1;
      continue;
    }
    const s = (now - f.born) / 1000;
    g.globalAlpha = u < 0.7 ? 1 : Math.max(0, (1 - u) / 0.3);
    for (let k = 0; k < 44; k++) {
      const vx = ((k * 37) % 23 - 11) * 4.4, vy = -30 - ((k * 53) % 31) * 1.6;
      rect(g, Math.round(f.x + vx * s), Math.round(f.y + vy * s + 90 * s * s), 2, 2, prgParty[k % prgParty.length]);
    }
    g.globalAlpha = 1;
  }
}
