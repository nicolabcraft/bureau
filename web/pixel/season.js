/* web/pixel/season.js : seasons, weather outside and seasonal outfits, see docs/vue-pixel.md 2.14
   Shares one scope with the other web/pixel files: the public names are seasonOf, sceneSeason, setSeasonOverride, seasonOutfit, drawWeather,
   drawWeatherFloor, seasonDrawables and seasonTick, every other top-level name wears `sea`. Declares only, nothing runs at load: the page
   parameter ?saison= is read on first use, the weather sprites are baked on first use.

   What it does.
   - The season of the scene: the real one (december to february: 'hiver', march to may: 'printemps', june to august: 'ete', september to
     november: 'automne'), or the one of the page parameter ?saison=, or setSeasonOverride(name) (demo). sprites.js lookFor reads it: a person
     wears a seasonal outfit (seasonOutfit) that is part of its look. When the season changes, every person gets its look again.
   - Weather outside (drawWeather, world px, behind the building): winter, snow falling (1 px, a few 2 px), snow on the roof, along the
     curb; autumn, leaves (2 px) falling with a sway and a carpet of leaves along the street; spring, a few petals; summer, a warmer light by
     day. Behind the windows of the back wall of each floor (drawWeatherFloor, plan px): the same falling things, cut to the glass, and snow
     on the sills. Typed arrays made once, nothing is allocated per frame; at most 150 things on screen (120 outside, 30 behind the glass);
     with REDUCED nothing moves (settled snow and leaves only).
   - Decor (seasonDrawables): in december a small tree with blinking lights in the cafeteria of each floor.
   The clock of the weather is the simulation clock (seasonTick), so a frozen page keeps its picture. */

const seaNames = ['hiver', 'printemps', 'ete', 'automne'];
const SEA_FALL_MAX = 120;      // flakes, leaves or petals of the outside, at most
const SEA_WINDOW_MAX = 30;     // flakes, leaves or petals behind the windows of every floor in view, at most (150 together)

let seaOverride = null;        // setSeasonOverride
let seaParam;                  // season of ?saison= (null: none), read once; undefined until read
let seaRealName = 'hiver';     // the real season, refreshed once a minute
let seaRealMonth = 11;
let seaRealStamp = -1e12;
let seaApplied = null;         // the season the looks of the people were made for
let seaT = 0;                  // weather clock, seconds of simulation (stands still with REDUCED)
let seaWin = SEA_WINDOW_MAX;   // what is left of the window budget in this frame

/* ------------------------------ the season ------------------------------ */

/** Season of a date (a Date, a timestamp, or nothing: now). Pure. */
function seasonOf(date) {
  const d = date instanceof Date ? date : date === undefined || date === null ? new Date() : new Date(date);
  const m = d.getMonth();
  return m === 11 || m <= 1 ? 'hiver' : m <= 4 ? 'printemps' : m <= 7 ? 'ete' : 'automne';
}

/** A season name from what a person typed ('été' too), or null. */
function seaNorm(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase().replace(/é/g, 'e');
  return seaNames.indexOf(s) >= 0 ? s : null;
}

function seaReadParam() {
  if (seaParam !== undefined) return seaParam;
  seaParam = null;
  try {
    if (typeof location !== 'undefined' && location.search) seaParam = seaNorm(new URLSearchParams(location.search).get('saison'));
  } catch (e) { seaParam = null; }
  return seaParam;
}

/** The season of the scene: the demo override, else ?saison=, else the real one (looked up once a minute, nothing allocated otherwise). */
function sceneSeason() {
  if (seaOverride) return seaOverride;
  const p = seaReadParam();
  if (p) return p;
  const now = Date.now();
  if (now - seaRealStamp > 60000 || now < seaRealStamp) {
    const d = new Date(now);
    seaRealName = seasonOf(d);
    seaRealMonth = d.getMonth();
    seaRealStamp = now;
  }
  return seaRealName;
}

/** Everybody gets the look of the current season again (the sheets are baked again on the next draw). */
function seaRefresh() {
  seaApplied = sceneSeason();
  if (typeof PEOPLE === 'undefined' || typeof lookFor !== 'function') return;
  for (const p of PEOPLE) {
    p.look = lookFor(p.id, p.info ? p.info.role : p.role);
    p.sheet = null;
  }
}

/** Demo: forces a season ('hiver' | 'printemps' | 'ete' | 'automne'); null or anything else goes back to the real one. */
function setSeasonOverride(name) {
  const next = seaNorm(name);
  if (next === seaOverride) return;
  seaOverride = next;
  seaRefresh();
}

/* ------------------------------ outfits ------------------------------ */

function seaMix(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Stable integer in [0, n) for a person and a feature: only hash(id) feeds it, two pages dress the same person the same way. */
function seaRoll(id, salt, n) {
  return seaMix(hash(id + '|sea|' + salt)) % n;
}

const seaSweaters = ['red', 'leaf'];                       // the cuffs wear the other one
const seaHats = ['red', 'leaf', 'lamp', 'glass', 'pot'];
const seaScarves = ['pot', 'lamp', 'red', 'leaf'];
const seaScarfShade = { pot: 'brick', lamp: 'woodL', red: 'brick', leaf: 'leafD' };

/**
 * What a person wears in a season, stable for an id: { sweater, cuff, hat, scarf, shade, shades } or null (nothing special).
 * Winter: about 40 % a Christmas sweater, 30 % a beanie, some both. Autumn: a few scarves. Summer: a few sunglasses. Spring: nothing.
 * The chef (role 'chef') keeps the suit but may wear a beanie. `season` defaults to the one of the scene.
 */
function seasonOutfit(id, role, season) {
  const s = season || sceneSeason();
  let sweater = null, cuff = null, hat = null, scarf = null, shades = false;
  if (s === 'hiver') {
    if (role !== 'chef' && seaRoll(id, 'pull', 100) < 40) {
      const k = seaRoll(id, 'pullc', 2);
      sweater = seaSweaters[k];
      cuff = seaSweaters[1 - k];
    }
    if (seaRoll(id, 'bonnet', 100) < 30) hat = seaHats[seaRoll(id, 'bonnetc', seaHats.length)];
  } else if (s === 'automne') {
    if (seaRoll(id, 'echarpe', 100) < 28) scarf = seaScarves[seaRoll(id, 'echarpec', seaScarves.length)];
  } else if (s === 'ete') {
    shades = seaRoll(id, 'lunettes', 100) < 30;
  }
  if (!sweater && !hat && !scarf && !shades) return null;
  return { sweater, cuff, hat, scarf, shade: scarf ? seaScarfShade[scarf] : null, shades };
}

/* ------------------------------ time and light ------------------------------ */

function seaKind() {
  return typeof skyKind === 'function' && typeof sceneHour === 'function' ? skyKind(sceneHour()) : 'day';
}

/** Advances the weather clock and notices a change of the real season (the looks follow). Called by floor.js tickFloors every frame. */
function seasonTick(dt) {
  if (!REDUCED) seaT += dt;
  const s = sceneSeason();
  if (seaApplied === null) seaApplied = s;
  else if (s !== seaApplied) seaRefresh();
}

/* ------------------------------ falling things ------------------------------ */

const seaFx = new Float32Array(SEA_FALL_MAX);   // x, as a fraction of the width of what is drawn on
const seaFy = new Float32Array(SEA_FALL_MAX);   // y, as a fraction of its height
const seaFv = new Float32Array(SEA_FALL_MAX);   // speed, px per second
const seaFa = new Float32Array(SEA_FALL_MAX);   // sway amplitude, px
const seaFf = new Float32Array(SEA_FALL_MAX);   // sway frequency, rad per second
const seaFp = new Float32Array(SEA_FALL_MAX);   // sway phase
const seaFk = new Uint8Array(SEA_FALL_MAX);     // kind: size of a flake, colour of a leaf or a petal
let seaFallReady = false;

const seaLeafColours = ['pot', 'red', 'lamp', 'wood', 'brick'];
const seaLeafNight = ['brick', 'brick', 'pot', 'woodD', 'woodD'];
const seaLeafHex = new Array(5), seaLeafHexNight = new Array(5);

function seaInitFall() {
  seaFallReady = true;
  for (let i = 0; i < SEA_FALL_MAX; i++) {
    const a = hash('sea-a' + i), b = hash('sea-b' + i);
    seaFx[i] = (a & 0xffff) / 65536;
    seaFy[i] = (a >>> 16) / 65536;
    seaFv[i] = 14 + ((b & 255) / 255) * 14;
    seaFa[i] = 2 + (((b >>> 8) & 255) / 255) * 5;
    seaFf[i] = 1 + (((b >>> 16) & 255) / 255) * 1.5;
    seaFp[i] = ((b >>> 24) / 255) * 6.28;
    seaFk[i] = (a ^ b) & 255;
  }
  for (let k = 0; k < 5; k++) { seaLeafHex[k] = palColor(seaLeafColours[k]); seaLeafHexNight[k] = palColor(seaLeafNight[k]); }
}

/** Things falling over what is behind the building, in buffer px: snow in winter, leaves in autumn, petals in spring. Moves only without REDUCED. */
function seaDrawFall(g, cam, s, night) {
  if (!seaFallReady) seaInitFall();
  const bw = cam.bw, bh = cam.bh, area = bw * bh, wrapY = bh + 6;
  const winter = s === 'hiver', autumn = s === 'automne';
  const n = winter ? Math.min(SEA_FALL_MAX, Math.max(24, (area / 1800) | 0)) : autumn ? Math.min(60, Math.max(12, (area / 4000) | 0)) : Math.min(26, Math.max(8, (area / 9000) | 0));
  const mult = winter ? 1 : autumn ? 0.8 : 0.6, drift = winter ? 4 : autumn ? 5 : 6, sway = autumn ? 1.6 : 1;
  const hexes = night ? seaLeafHexNight : seaLeafHex;
  const petalA = palColor('skinA'), petalB = palColor('red'), white = palColor('white'), shade = palColor('glass');
  for (let i = 0; i < n; i++) {
    const y = Math.round((seaFy[i] * wrapY + seaT * seaFv[i] * mult) % wrapY - 3);
    let x = (seaFx[i] * bw + Math.sin(seaT * seaFf[i] + seaFp[i]) * seaFa[i] * sway + seaT * drift) % bw;
    if (x < 0) x += bw;
    x = Math.round(x);
    const k = seaFk[i];
    if (winter) {
      const big = k % 8 === 0;
      if (!night) { g.fillStyle = shade; g.fillRect(x + 1, y + 1, big ? 2 : 1, big ? 2 : 1); }   // a day sky is nearly as pale as a flake: it gets a soft shadow
      g.fillStyle = white;
      if (big) g.fillRect(x, y, 2, 2); else g.fillRect(x, y, 1, 1);
    } else if (autumn) {
      g.fillStyle = hexes[k % 5];
      if ((((seaT * 2.5 + seaFp[i]) | 0) & 1) === 0) g.fillRect(x, y, 2, 2); else g.fillRect(x, y, 2, 1);
    } else {
      g.fillStyle = k % 4 === 0 ? petalB : petalA;
      g.fillRect(x, y, k % 3 === 0 ? 2 : 1, 1);
    }
  }
}

/* ------------------------------ settled snow and leaves ------------------------------ */

const seaKits = {};   // 'hiverd', 'hivern', 'automned'... -> { street, roof }

/** Lumps of snow standing on the bottom row of a w x h tile (the top row is the brightest). */
function seaBakeSnow(w, h, hi, lo, salt) {
  const b = makeBuffer(w, h), g = b.g;
  let x = 0, i = 0;
  while (x < w) {
    const q = hash(salt + i++), lw = Math.min(w - x, 4 + (q % 7)), lh = 1 + ((q >>> 8) % h);
    rect(g, x, h - lh, lw, lh, lo);
    rect(g, x, h - lh, lw, 1, hi);
    x += lw;
  }
  return b.c;
}

/** Leaves scattered on a w x h tile of pavement. */
function seaBakeLeaves(w, h, colours, salt) {
  const b = makeBuffer(w, h), g = b.g;
  for (let j = 0; j < w / 3; j++) {
    const q = hash(salt + j);
    rect(g, q % (w - 2), (q >>> 8) % h, 1 + ((q >>> 12) & 1), 1 + ((q >>> 13) & 1), colours[(q >>> 16) % colours.length]);
  }
  return b.c;
}

function seaKit(s, night) {
  const key = s + (night ? 'n' : 'd');
  let kit = seaKits[key];
  if (kit) return kit;
  if (s === 'hiver') {
    const hi = night ? 'steelL' : 'white', lo = night ? 'steel' : 'wallHi';
    kit = { street: seaBakeSnow(128, 3, hi, lo, 'sea-street'), roof: seaBakeSnow(64, 3, hi, lo, 'sea-roof'), hi };
  } else {
    kit = { street: seaBakeLeaves(128, 4, night ? seaLeafNight : seaLeafColours, 'sea-carpet'), roof: null, hi: 'white' };
  }
  seaKits[key] = kit;
  return kit;
}

/** Snow on the cornice of the roof and on what stands on it (the geometry of sky.js skyDrawRoof). */
function seaDrawRoof(g, cam, geo, kit) {
  const top = FLOORS.length > 0 ? FLOORS[FLOORS.length - 1] : null;
  if (!top || (top.build && top.p < 1)) return;
  const ox = STAIRS_W - cam.x, yb = SKY_H - cam.y, W = geo.plate, hi = kit.hi;
  if (yb < -2 || yb - 46 > cam.bh || ox > cam.bw || ox + W < 0) return;
  for (let x = ox - 2; x < ox + W + 2; x += 64) {
    const w = Math.min(64, ox + W + 2 - x);
    g.drawImage(kit.roof, 0, 0, w, 3, Math.round(x), yb - 10, w, 3);
  }
  const ac = ox + W - 132;
  for (let k = 0; k < 2; k++) { const x = ac + k * 34; rect(g, x - 1, yb - 18, 30, 1, hi); rect(g, x + 2, yb - 19, 24, 1, hi); }
  const wt = ox + W - 64;
  rect(g, wt - 1, yb - 29, 24, 1, hi); rect(g, wt, yb - 30, 22, 1, hi); rect(g, wt + 2, yb - 31, 18, 1, hi);
  rect(g, ox + 24, yb - 11, 18, 1, hi); rect(g, ox + 28, yb - 14, 3, 1, hi);
}

/**
 * Weather outside the building, in world px, drawn after the city and before the towers and the floors (floor.js renderBuilding):
 * snow on the roof and the curb, a carpet of leaves along the street, things falling, the warm light of a summer day.
 */
function drawWeather(g, cam, T) {
  const s = sceneSeason(), kind = seaKind(), night = kind === 'night';
  seaWin = SEA_WINDOW_MAX;
  if (s === 'ete') {
    if (kind === 'day') { g.globalAlpha = 0.07; g.fillStyle = palColor('lamp'); g.fillRect(0, 0, cam.bw, cam.bh); g.globalAlpha = 1; }
    return;
  }
  if ((s === 'hiver' || s === 'automne') && typeof skyMeasure === 'function') {
    const geo = skyMeasure(), kit = seaKit(s, night), horizon = geo.gy - cam.y;
    if (horizon < cam.bh && horizon + 4 > 0) {
      const tile = kit.street;
      for (let x = Math.floor(cam.x / 128) * 128 - cam.x; x < cam.bw; x += 128) g.drawImage(tile, x, horizon);
    }
    if (s === 'hiver') seaDrawRoof(g, cam, geo, kit);
  }
  if (!REDUCED) seaDrawFall(g, cam, s, night);
}

/* ------------------------------ behind the windows ------------------------------ */

const seaWinCache = new WeakMap();   // plan -> Int16Array [x, w, x, w...] of the windows of the back wall

/** The windows of the back wall as floor.js paints them (flrPaintWallLayer): x and width, in plan px, glass between y 3 and 12. */
function seaWindows(plan) {
  let list = seaWinCache.get(plan);
  if (list) return list;
  const out = [];
  for (const sp of plan.spots.window) out.push(sp.x * 8 - 8, 24);
  for (const o of plan.offices) out.push(o.rect.x * 8 + 48, 32);
  if (!plan.offices.length) out.push(40, 32, 104, 32);
  list = Int16Array.from(out);
  seaWinCache.set(plan, list);
  return list;
}

const seaSills = new Map();   // width * 2 + night -> canvas

/** Snow on a window sill: a full row on the frame and a few lumps over it, baked once per width. */
function seaSill(w, night) {
  const key = w * 2 + (night ? 1 : 0);
  let c = seaSills.get(key);
  if (c) return c;
  const hi = night ? 'steelL' : 'white', b = makeBuffer(w, 3);
  rect(b.g, 0, 2, w, 1, hi);
  for (let i = 0; i < w; i += 3) {
    const q = hash('sea-sill' + w + '_' + i);
    if (q % 3 !== 0) rect(b.g, i, 1, 2 + ((q >>> 4) % 2), 1, hi);
    if (q % 7 === 0) rect(b.g, i, 0, 2, 1, hi);
  }
  seaSills.set(key, b.c);
  return b.c;
}

/** Two things falling behind the glass of one window, cut to the pane (no glass is crossed outside it, the mullion stays clear). */
function seaWindowFall(g, x, w, ord, s, night) {
  const mull = x + (w >> 1), hexes = night ? seaLeafHexNight : seaLeafHex, white = palColor('white');
  for (let j = 0; j < 2 && seaWin > 0; j++) {
    seaWin--;
    const i = (ord * 7 + j * 31 + (x & 63)) % SEA_FALL_MAX;
    let px = (seaFx[i] * w + Math.sin(seaT * seaFf[i] + seaFp[i]) * 1.5 + seaT * 2) % w;
    if (px < 0) px += w;
    px = x + Math.floor(px);
    const py = 3 + Math.floor((seaFy[i] * 10 + seaT * seaFv[i] * 0.35) % 10), k = seaFk[i];
    if (px === mull || px + 1 === mull || px + 1 >= x + w) continue;
    if (s === 'hiver') { g.fillStyle = white; g.fillRect(px, py, 1, 1); }
    else if (py <= 11) { g.fillStyle = s === 'automne' ? hexes[k % 5] : k % 4 === 0 ? palColor('red') : palColor('skinA'); g.fillRect(px, py, 2, s === 'automne' ? 2 : 1); }
  }
}

/**
 * Seasonal things behind the windows of the back wall of floor fl, in plan px, right after its static decor: snow on the sills and
 * things falling behind the glass (winter, autumn, spring), a warmer light on a summer day.
 */
function drawWeatherFloor(g, fl, T) {
  const plan = fl.plan;
  if (!plan) return;
  const s = sceneSeason(), kind = seaKind(), night = kind === 'night';
  if (s === 'ete') {
    if (kind === 'day') { g.globalAlpha = 0.05; g.fillStyle = palColor('lamp'); g.fillRect(0, 0, plan.width, PLATE_H); g.globalAlpha = 1; }
    return;
  }
  const wins = seaWindows(plan);
  for (let i = 0; i < wins.length; i += 2) {
    const x = wins[i], w = wins[i + 1];
    if (s === 'hiver') g.drawImage(seaSill(w, night), x, 11);
    if (!REDUCED) seaWindowFall(g, x, w, i >> 1, s, night);
  }
}

/* ------------------------------ decor: the tree of december ------------------------------ */

const seaTreeHalf = [1, 1, 2, 2, 3, 3, 2, 3, 3, 4, 4, 5, 3, 4, 5, 5, 6, 7];   // half width of the foliage of rows 3 to 20
const seaTreeLights = [[7, 4], [5, 7], [8, 9], [5, 11], [9, 12], [6, 15], [10, 16], [4, 18], [8, 18], [11, 20]];
const seaTreeColours = ['red', 'lampHi', 'glassHi', 'white'];
let seaTreeImg = null;

function seaBakeTree() {
  const b = makeBuffer(15, 25), g = b.g;
  for (let r = 0; r < seaTreeHalf.length; r++) {
    const y = 3 + r, h = seaTreeHalf[r], bottom = r === 5 || r === 11;
    rect(g, 7 - h, y, 2 * h + 1, 1, 'ink');
    rect(g, 8 - h, y, 2 * h - 1, 1, bottom ? 'leafD' : 'leaf');
    if (!bottom && r % 2 === 0) rect(g, 8 - h, y, 1, 1, 'leafL');
    if (!bottom && h > 1) rect(g, 7 + h - 2, y, 1, 1, 'leafD');
    if (!bottom && h > 3) rect(g, 7 + h - 3, y, 1, 1, 'leafD');
  }
  rect(g, 7, 0, 1, 3, 'lampHi'); rect(g, 6, 1, 3, 1, 'lampHi'); rect(g, 7, 1, 1, 1, 'lamp');   // star
  rect(g, 5, 21, 5, 3, 'ink'); rect(g, 6, 21, 3, 3, 'woodD');                                    // trunk
  rect(g, 4, 23, 7, 2, 'ink'); rect(g, 5, 23, 5, 1, 'pot'); rect(g, 5, 24, 5, 1, 'brick');        // pot
  rect(g, 0, 22, 4, 3, 'ink'); rect(g, 1, 22, 2, 2, 'red'); rect(g, 1, 22, 2, 1, 'lampHi');      // presents
  rect(g, 11, 23, 4, 2, 'ink'); rect(g, 12, 23, 2, 1, 'glass');
  return b.c;
}

const seaTreeSpots = new WeakMap();   // plan -> { x, y } feet of the tree, or null

function seaFree(plan, cx, cy) {
  return cx >= 0 && cy >= 0 && cx < plan.cols && cy < plan.rows && !plan.blocked[cy * plan.cols + cx];
}

/** Where the tree stands in the cafeteria of a plan: free cells, away from every spot of use (coffee, sofa, stairs...). Leftmost first, the upper row first. */
function seaTreeSpot(plan) {
  let s = seaTreeSpots.get(plan);
  if (s !== undefined) return s;
  s = null;
  const c = plan.cafeteria, names = ['coffee', 'micro', 'fountain', 'sofa', 'bench', 'stairs', 'lift', 'entry', 'smoke', 'rail', 'plant', 'printer'];
  if (c) {
    for (let cx = c.x; cx < c.x + c.w - 1 && !s; cx++) {
      for (let cy = c.y + 3; cy <= c.y + 4 && !s; cy++) {
        if (!seaFree(plan, cx, cy) || !seaFree(plan, cx + 1, cy) || !seaFree(plan, cx, cy - 1) || !seaFree(plan, cx + 1, cy - 1)) continue;
        let near = 99;
        for (const name of names) for (const sp of plan.spots[name] || []) near = Math.min(near, Math.max(Math.abs(sp.x - cx), Math.abs(sp.y - cy)));
        if (near >= 3) s = { x: cx * 8 + 8, y: cy * 8 + 7 };
      }
    }
  }
  seaTreeSpots.set(plan, s);
  return s;
}

/** The tree is there in december, or whenever a season was asked for by hand (?saison=hiver, the demo). */
function seaTreeOn() {
  if (sceneSeason() !== 'hiver') return false;
  return seaOverride !== null || !!seaReadParam() || seaRealMonth === 11;
}

function seaDrawTree(g, t, fl) {
  if (!seaTreeImg) seaTreeImg = seaBakeTree();
  g.drawImage(seaTreeImg, t.x - 7, t.y - 24);
  for (let i = 0; i < seaTreeLights.length; i++) {
    const on = ((((seaT * 1.2 + i * 0.61 + fl.index * 0.37) | 0) & 1) === 0);
    rect(g, t.x - 7 + seaTreeLights[i][0], t.y - 24 + seaTreeLights[i][1], 1, 1, on ? seaTreeColours[i & 3] : 'leafD');
  }
}

const seaList = [];

/** Drawables a floor adds to its sorted list: the tree of december in its cafeteria. Reused array. */
function seasonDrawables(fl) {
  const list = seaList;
  list.length = 0;
  if (!fl.plan || !seaTreeOn()) return list;
  const spot = seaTreeSpot(fl.plan);
  if (!spot) return list;
  let t = fl.seaTree;
  if (!t || t.plan !== fl.plan) {
    t = fl.seaTree = { plan: fl.plan, x: spot.x, y: spot.y, sy: spot.y, draw: null };
    t.draw = (g) => seaDrawTree(g, t, fl);
  }
  list.push(t);
  return list;
}
