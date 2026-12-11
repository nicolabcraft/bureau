/*
 * Characters of the pixel view: look of a person, baked sprite sheets, portrait and small props.
 * Lot L4, docs/vue-pixel.md 2.5. Shares one scope with the other web/pixel files: the public names are
 * SPRITE_W, SPRITE_H, lookFor, bakeSheet, FRAME, WORKER_LOOK, JANITOR_LOOK, drawSprite, drawSpriteSwing, spritePivot,
 * drawSpriteFlat, drawPortrait and PROPS, everything else here is prefixed `spr`. Declares only, nothing runs at
 * load: sheets and props are baked on first use.
 *
 * A sheet is one canvas of FRAME.count frames of 12 x 20 px, side by side. The feet of a person are at
 * the bottom of the frame: drawSprite(g, sheet, frame, x, y) puts the last row at y. Directions are
 * down, up and side (facing right); left is the side frames mirrored (flip = true).
 *
 * Picking someone up (moves.js, people.js): dang0 to dang2 are the frames of a person hung by the head, kicking;
 * squash is the impact, kneel the get-up. Lying on the floor is not a frame: drawSpriteFlat turns a frame by
 * a quarter turn (a 20 x 12 picture, exact pixels), and drawSpriteSwing leans a frame like a pendulum by moving
 * its rows sideways (no rotation filter, so no blur).
 */

const SPRITE_W = 12;
const SPRITE_H = 20;

/**
 * Frame indices of a sheet. down, up and side: 0 standing, 1 to 4 walking. The seated frames come in two
 * views: facing the viewer (sit, hand0, hand1, type0, type1, sleep) and seen from behind (sitUp, handUp0,
 * handUp1, typeUp0, typeUp1), because a screen turned to its user hides nobody: the person at a desk whose
 * screen shows towards the viewer is drawn from behind.
 */
const FRAME = {
  down: 0, up: 5, side: 10, sit: 15, sleep: 16, hand0: 17, hand1: 18, hold: 19, str0: 20, str1: 21, read: 22,
  type0: 23, type1: 24, sitUp: 25, typeUp0: 26, typeUp1: 27, handUp0: 28, handUp1: 29,
  dang0: 30, dang1: 31, dang2: 32, squash: 33, kneel: 34,   // dang*: hung by the head, kicking; squash: the impact; kneel: getting up
  clap0: 35, clap1: 36, clapUp0: 37, clapUp1: 38, laugh0: 39, laugh1: 40, count: 41,   // cheers.js: clapping, facing us or seated from behind; moves.js: a laugh
};

/** Construction worker for build.js: hard hat, orange vest. */
const WORKER_LOOK = {
  role: 'worker', skin: 'skinB', hair: 'lamp', style: 'hat', beard: false, top: 'pot', pants: 'steelD', shoe: 'ink',
  glasses: false, headphones: false, accent: null, badge: false, smoker: false, gardener: false,
};

/** Cleaner for janitors.js: blue grey overalls, a cap (the hat of the worker look, in the colour of a cap). */
const JANITOR_LOOK = {
  role: 'janitor', skin: 'skinA', hair: 'carpA', style: 'hat', beard: false, top: 'steel', pants: 'steelD', shoe: 'ink',
  glasses: false, headphones: false, accent: null, badge: false, smoker: false, gardener: false,
};

/* ------------------------------- the look of a person ------------------------------- */

const sprSkins = ['skinA', 'skinB', 'skinC'];
const sprHairs = ['ink', 'woodD', 'woodL', 'pot', 'steelL', 'lamp', 'brick'];
const sprStyles = ['short', 'long', 'crop', 'bald', 'curly', 'tail'];
const sprTops = ['steel', 'red', 'leaf', 'lamp', 'carpA', 'glass', 'pot', 'white', 'leafL', 'brick'];
const sprManagerTops = ['steel', 'carpA', 'leaf', 'white', 'glass', 'brick'];
const sprPants = ['night', 'steelD', 'woodD', 'carpB'];

/** Shade of a top colour (sleeve, side of the torso). */
const sprTopShade = { steel: 'steelD', red: 'brick', leaf: 'leafD', lamp: 'woodL', carpA: 'night', glass: 'steel', white: 'steelL', pot: 'brick', steelD: 'night', brick: 'woodD', leafL: 'leaf' };
/** Shade of a skin colour (mouth, neck shadow). */
const sprSkinShade = { skinA: 'skinB', skinB: 'skinC', skinC: 'ink' };

/** Murmur3 finalizer: spreads the bits of a FNV hash so that small moduli are fair. */
function sprMix(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Stable integer in [0, n) for a person and a feature. Only hash(id) feeds it: two pages draw the same person. */
function sprRoll(id, salt, n) {
  return sprMix(hash(id + '|' + salt)) % n;
}

const sprLooks = new Map(); // 'id|role|season' -> Look (the seasonal outfit is part of the look)
const sprSeasonKeys = ['', 'hiver', 'printemps', 'ete', 'automne'];
const sprRoles = new Map(); // id -> last role seen, for drawPortrait

/**
 * Look of a thread: skin, hair, hair style, beard, top, pants, shoe, glasses, headphones, accent (the tie
 * of a manager or a chef), badge, smoker, gardener. Everything comes from hash(id); the role only picks
 * the dress (chef: dark suit and white shirt, manager: tie). The same (id, role) gives the same object for a given
 * season: `outfit` (season.js seasonOutfit: Christmas sweater, beanie, scarf, sunglasses, or null) comes with the season.
 */
function lookFor(id, role) {
  const r = role || 'agent';
  const season = typeof sceneSeason === 'function' ? sceneSeason() : '';
  const key = id + '|' + r + '|' + season;
  const known = sprLooks.get(key);
  if (known) return known;
  const roll = (salt, n) => sprRoll(id, salt, n);
  const hair = sprHairs[roll('hair', sprHairs.length)];
  let top = r === 'chef' ? 'steelD' : (r === 'manager' ? sprManagerTops : sprTops)[roll('top', r === 'manager' ? sprManagerTops.length : sprTops.length)];
  if (top === hair) top = r === 'manager' ? 'steel' : sprTops[(sprTops.indexOf(top) + 1) % sprTops.length];
  const look = {
    role: r,
    skin: sprSkins[roll('skin', sprSkins.length)],
    hair,
    style: sprStyles[roll('style', sprStyles.length)],
    beard: roll('beard', 5) === 0,
    top,
    pants: sprPants[roll('pants', sprPants.length)],
    shoe: roll('shoe', 2) ? 'ink' : 'woodD',
    glasses: roll('glasses', 3) === 0,
    headphones: roll('headphones', 5) === 0,
    accent: r === 'manager' ? (roll('accent', 2) ? 'red' : 'lamp') : r === 'chef' ? 'lamp' : null,
    badge: r === 'agent' && roll('badge', 2) === 0,
    smoker: roll('smoker', 3) === 0,
    gardener: roll('gardener', 3) === 0,
    outfit: typeof seasonOutfit === 'function' ? seasonOutfit(id, r, season) : null,
  };
  sprLooks.set(key, look);
  sprRoles.set(id, r);
  return look;
}

/**
 * Forgets the looks of a thread that left (every role it was seen with): the Look objects go, and with them their
 * sheets and mirrored sheets (WeakMaps keyed by Look and by sheet). Called by people.js when a person is removed;
 * the same id coming back gets the same look again, since it only depends on hash(id).
 */
function sprForget(id) {
  const roles = ['agent', 'manager', 'chef'];
  const last = sprRoles.get(id);
  if (last && roles.indexOf(last) < 0) roles.push(last);
  for (let i = 0; i < roles.length; i++) for (let k = 0; k < sprSeasonKeys.length; k++) sprLooks.delete(id + '|' + roles[i] + '|' + sprSeasonKeys[k]);
  sprRoles.delete(id);
}

/* ------------------------------------- frame drawing ------------------------------------- */

/*
 * Bodies are 10 columns x 18 rows of fill only; the outline is added around them. Letters: h hair, s skin,
 * m mouth, e eye, t top, T top shade, p pants, f shoe, a accent, w white, u glasses, n dark gear.
 */
const sprBody = {
  down: ['..hhhhhh..', '.hhhhhhhh.', '.hhhhhhhh.', '.hhsssshh.', '.hsessesh.', '.hssssssh.', '..ssmmss..', '...ssss...', '.tttttttt.', '.tttttttt.', '.tTttttTt.', '.tTttttTt.', '.tTttttTt.', '.sTttttTs.', '..tttttt..', '..pppppp..', '..pp..pp..', '.fff..fff.'],
  up: ['..hhhhhh..', '.hhhhhhhh.', '.hhhhhhhh.', '.hhhhhhhh.', '.hhhhhhhh.', '.hhhhhhhh.', '..hhhhhh..', '...ssss...', '.tttttttt.', '.tttttttt.', '.tTttttTt.', '.tTttttTt.', '.tTttttTt.', '.sTttttTs.', '..tttttt..', '..pppppp..', '..pp..pp..', '.fff..fff.'],
  side: ['..hhhhhh..', '.hhhhhhhh.', '.hhhhhhhh.', '.hhhhssss.', '.hhhssses.', '.hhhssssss', '..hhsssms.', '....sss...', '...ttttt..', '...ttttt..', '...ttttt..', '...ttttt..', '...ttttt..', '...ttttt..', '...ttttt..', '...pppp...', '...pppp...', '...fffff..'],
};
/** The last three rows (hips and legs) of a body, per pose. */
const sprLegs = {
  down: {
    n: ['..pppppp..', '..pp..pp..', '.fff..fff.'], a: ['..pppppp..', '.pp....pp.', 'fff....fff'], b: ['..pppppp..', '.pp....pp.', 'fff....fff'],
    sit: ['..pppppp..', '.pppppppp.', '.ff....ff.'], back: ['.pppppppp.', '.pppppppp.', '..pppppp..'],
    kA: ['..pppppp..', '.ppp..pp..', 'fff...ff..'], kB: ['..pppppp..', '..pp..ppp.', '..ff...fff'], kC: ['..pppppp..', '..pp..pp..', '..ff..ff..'],   // hung by the head: kicking left, kicking right, together
  },
  side: { n: ['...pppp...', '...pppp...', '...fffff..'], a: ['...pppp...', '..pp..pp..', '..ff..fff.'], b: ['...pppp...', '...pp.pp..', '..fff.ff..'] },
};

/**
 * Frames of a sheet in order: a spec each. dir: 'down' | 'up' | 'side'; legs: 'n' | 'a' | 'b' | 'sit' | 'back' (and
 * 'kA' | 'kB' | 'kC' for a person hung up); arms: see sprArms; dy shifts the upper body (a step bobs, a sleeper bows);
 * eyes: 'closed'; mouth: 'open'; lower: n torso rows taken out (the head sinks towards the hips: impact, kneeling).
 */
const sprSpecs = (() => {
  const list = [];
  for (const dir of ['down', 'up', 'side']) {
    list.push({ dir });
    list.push({ dir, legs: 'a', arms: 'swA' });
    list.push({ dir, legs: 'n', arms: 'swB', dy: -1 });
    list.push({ dir, legs: 'b', arms: 'swB' });
    list.push({ dir, legs: 'n', arms: 'swA', dy: -1 });
  }
  list.push({ dir: 'down', legs: 'sit' });                                   // sit
  list.push({ dir: 'down', legs: 'sit', eyes: 'closed', dy: 1, arms: 'rest' }); // sleep
  list.push({ dir: 'down', legs: 'sit', arms: 'up0' });                      // hand0
  list.push({ dir: 'down', legs: 'sit', arms: 'up1' });                      // hand1
  list.push({ dir: 'down', arms: 'hold' });                                  // hold
  list.push({ dir: 'down', arms: 'str' });                                   // str0
  list.push({ dir: 'down', arms: 'str', dy: -1, eyes: 'closed' });           // str1
  list.push({ dir: 'down', arms: 'read' });                                  // read
  list.push({ dir: 'down', legs: 'sit', arms: 'ty0' });                      // type0
  list.push({ dir: 'down', legs: 'sit', arms: 'ty1' });                      // type1
  list.push({ dir: 'up', legs: 'back', dy: 1 });                             // sitUp
  list.push({ dir: 'up', legs: 'back', dy: 1, arms: 'tyU0' });               // typeUp0
  list.push({ dir: 'up', legs: 'back', dy: 1, arms: 'tyU1' });               // typeUp1
  list.push({ dir: 'up', legs: 'back', dy: 1, arms: 'up0' });                // handUp0
  list.push({ dir: 'up', legs: 'back', dy: 1, arms: 'up1' });                // handUp1
  list.push({ dir: 'down', legs: 'kA', arms: 'flA', mouth: 'open' });        // dang0: left arm up, kicking left
  list.push({ dir: 'down', legs: 'kC', arms: 'flC', mouth: 'open', eyes: 'closed' }); // dang1: both arms out, eyes shut
  list.push({ dir: 'down', legs: 'kB', arms: 'flB', mouth: 'open' });        // dang2: right arm up, kicking right
  list.push({ dir: 'down', legs: 'sit', arms: 'flare', eyes: 'closed', lower: 4 }); // squash
  list.push({ dir: 'down', legs: 'sit', arms: 'push', lower: 2 });           // kneel
  list.push({ dir: 'down', arms: 'cl0', mouth: 'open' });                    // clap0: hands apart in front of the chest
  list.push({ dir: 'down', arms: 'cl1', mouth: 'open' });                    // clap1: hands together
  list.push({ dir: 'up', legs: 'back', dy: 1, arms: 'clU0' });               // clapUp0: seated from behind, hands apart over the head
  list.push({ dir: 'up', legs: 'back', dy: 1, arms: 'clU1' });               // clapUp1: hands together over the head
  list.push({ dir: 'down', arms: 'read', eyes: 'closed', mouth: 'open' });   // laugh0: holding the belly
  list.push({ dir: 'down', arms: 'read', eyes: 'closed', mouth: 'open', dy: -1 }); // laugh1: the same, shaken up
  return list;
})();

/** Draws hair styles, beard, glasses, headphones and the dress of a role onto the rows of a frame. */
function sprDress(rows, set, look, dir) {
  const st = look.style;
  const sweater = !!(look.outfit && look.outfit.sweater);
  const row = (s) => s.split('');
  if (st === 'hat') {
    ['..hhhhhh..', '.hhhhhhhh.', '.hhhhhhhh.', 'hhhhhhhhhh'].forEach((s, i) => { rows[i] = row(dir === 'side' && i === 3 ? '.hhhhhhhhh' : s); });
  } else if (st === 'crop' && dir !== 'side') {
    rows[0] = row('...hhhh...');
  } else if (st === 'bald') {
    ['..ssssss..', '.ssssssss.', '.ssssssss.'].forEach((s, i) => { rows[i] = row(dir === 'up' ? s.replace(/s/g, 'h') : s); });
    if (dir === 'down') rows[3] = row('.hssssssh.');
  } else if (st === 'long') {
    if (dir === 'down') { rows[6] = row('.hssmmssh.'); rows[7] = row('.h.ssss.h.'); }
    else if (dir === 'up') { rows[6] = row('.hhhhhhhh.'); rows[7] = row('.h.hhhh.h.'); }
    else { rows[6] = row('.hhhsssms.'); rows[7] = row('.hhh.sss..'); }
  } else if (st === 'curly') {
    if (dir === 'side') { rows[3] = row('hhhhhssss.'); rows[4] = row('hhhhsssses'); rows[5] = row('.hhhssssss'); }
    else { rows[1] = row('hhhhhhhhhh'); rows[2] = row('hhhhhhhhhh'); rows[3] = row(dir === 'down' ? 'hhhsssshhh' : 'hhhhhhhhhh'); }
  } else if (st === 'tail') {
    if (dir === 'side') { rows[3] = row('hhhhhssss.'); rows[4] = row('hhhhsssses'); rows[5] = row('.hhhssssss'); rows[6] = row('.hhhhsssms'); rows[7] = row('.hh..sss..'); }
    else if (dir === 'up') { rows[6] = row('..hhhhhh..'); rows[7] = row('...hhhh...'); rows[8] = row('.tthhhhtt.'); }
  }
  if (look.beard && dir !== 'up') {
    if (dir === 'down') { rows[5] = row('.hsshhssh.'); rows[6] = row('..shhhhs..'); }
    else { rows[5] = row('.hhhshhhss'); rows[6] = row('..hhhhhhs.'); }
  }
  if (dir === 'down') {
    if (look.glasses) rows[4] = row('.hueuueuh.');
    if (look.headphones) { rows[1] = row('.nhhhhhhn.'); for (const r of [3, 4, 5]) { set(r, 1, 'n'); set(r, 8, 'n'); } }
    if (sweater) {
      // a Christmas sweater hides the tie and the badge
    } else if (look.role === 'chef') {
      for (let r = 8; r <= 9; r++) { set(r, 4, 'w'); set(r, 5, 'w'); }
      for (let r = 10; r <= 12; r++) { set(r, 4, 'a'); set(r, 5, 'a'); }
    } else if (look.badge) {
      set(8, 4, 'n'); set(8, 5, 'n'); set(9, 4, 'n'); set(9, 5, 'n'); set(10, 5, 'n'); set(11, 5, 'w'); set(11, 6, 'a');
    } else if (look.accent) {
      set(8, 4, 'a'); set(8, 5, 'a');
      for (let r = 9; r <= 12; r++) set(r, 4 + (r % 2), 'a');
    }
  } else if (dir === 'up') {
    if (look.headphones) { rows[1] = row('.nhhhhhhn.'); for (const r of [3, 4, 5]) { set(r, 1, 'n'); set(r, 8, 'n'); } }
  } else {
    if (look.glasses) { set(4, 9, 'u'); set(4, 7, 'u'); }
    if (look.headphones) { for (const r of [2, 3, 4]) set(r, 3, 'n'); set(1, 3, 'n'); }
    if (sweater) {
      // no tie under a sweater
    } else if (look.role === 'chef') { for (let r = 8; r <= 12; r++) set(r, 7, r < 10 ? 'w' : 'a'); }
    else if (look.accent) { for (let r = 8; r <= 11; r++) set(r, 7, 'a'); }
  }
}

/** Arms of a frame, drawn over the torso (see sprSpecs for the names). Side views only know the walking swing. */
function sprArms(rows, set, dir, arms) {
  if (!arms) return;
  if (dir === 'side') {
    if (arms === 'swA' || arms === 'swB') {
      const dx = arms === 'swA' ? -1 : 1;
      for (let r = 9; r <= 12; r++) { set(r, 4 + dx, 'T'); set(r, 5 + dx, 'T'); }
      set(13, 4 + dx, 's'); set(13, 5 + dx, 's');
    }
    return;
  }
  const clearRight = () => { for (let r = 10; r <= 13; r++) set(r, 8, '.'); };
  if (arms === 'swA') set(13, 1, 'T');
  else if (arms === 'swB') set(13, 8, 'T');
  else if (arms === 'up0' || arms === 'up1') {
    clearRight();
    for (let r = 5; r <= 9; r++) set(r, 9, 'T');
    const y = arms === 'up0' ? 3 : 2;
    set(y, 9, 's'); set(y + 1, 9, 's');
  } else if (arms === 'hold') {
    clearRight();
    set(9, 9, 'T'); set(10, 9, 'T'); set(8, 9, 's'); set(7, 9, 's');
  } else if (arms === 'str') {
    for (const c of [1, 8]) for (let r = 10; r <= 13; r++) set(r, c, '.');
    for (const c of [0, 9]) {
      for (let r = 3; r <= 9; r++) set(r, c, 'T');
      set(2, c, 's'); set(1, c, 's');
    }
  } else if (arms === 'read') {
    for (const c of [1, 8]) for (let r = 11; r <= 13; r++) set(r, c, '.');
    set(10, 2, 'T'); set(10, 7, 'T'); set(11, 3, 'T'); set(11, 6, 'T'); set(12, 3, 's'); set(12, 6, 's');
  } else if (arms === 'rest') {
    for (const c of [1, 8]) set(13, c, 'T');
    set(13, 3, 's'); set(13, 6, 's');
  } else if (arms === 'ty0' || arms === 'ty1') {
    set(13, 1, 'T'); set(13, 8, 'T');
    const a = arms === 'ty0';
    set(a ? 13 : 14, 3, 's'); set(a ? 14 : 13, 6, 's');
  } else if (arms === 'tyU0' || arms === 'tyU1') {
    const a = arms === 'tyU0';
    set(13, 1, 'T'); set(13, 8, 'T');
    set(a ? 12 : 13, 0, 'T'); set(a ? 13 : 12, 9, 'T');
  } else if (arms === 'flA' || arms === 'flB') {   // hung by the head: one arm up, the other swinging
    const c = arms === 'flA' ? 0 : 9, near = arms === 'flA' ? 1 : 8;
    for (let r = 10; r <= 13; r++) set(r, near, '.');
    for (let r = 5; r <= 9; r++) set(r, c, 'T');
    set(3, c, 's'); set(4, c, 's');
  } else if (arms === 'flC') {   // both arms thrown out
    for (const c of [1, 8]) for (let r = 11; r <= 13; r++) set(r, c, '.');
    for (const c of [0, 9]) { for (let r = 8; r <= 11; r++) set(r, c, 'T'); set(6, c, 's'); set(7, c, 's'); }
  } else if (arms === 'flare') {   // the impact: hands knocked out to the sides
    set(13, 1, 'T'); set(13, 8, 'T'); set(13, 0, 's'); set(13, 9, 's');
  } else if (arms === 'cl0' || arms === 'cl1') {   // clapping in front of the chest: forearms up, hands apart or together
    for (const c of [1, 8]) set(13, c, 't');
    for (const r of [11, 12, 13]) { set(r, 2, 't'); set(r, 7, 't'); }
    set(10, 2, 'T'); set(10, 7, 'T');
    if (arms === 'cl0') { set(9, 2, 'T'); set(9, 7, 'T'); set(8, 2, 's'); set(8, 7, 's'); }
    else { set(9, 3, 'T'); set(9, 6, 'T'); set(8, 4, 's'); set(8, 5, 's'); }
  } else if (arms === 'clU0' || arms === 'clU1') {   // from behind, both arms up: hands apart beside the head, or together over it
    for (const c of [1, 8]) for (let r = 10; r <= 13; r++) set(r, c, '.');
    for (const c of [0, 9]) for (let r = 4; r <= 9; r++) set(r, c, 'T');
    if (arms === 'clU0') { set(3, 0, 's'); set(2, 0, 's'); set(3, 9, 's'); set(2, 9, 's'); }
    else { set(3, 0, 'T'); set(3, 9, 'T'); set(2, 1, 's'); set(2, 8, 's'); set(1, 1, 's'); set(1, 8, 's'); }
  } else if (arms === 'push') {    // getting up: one hand on the floor
    for (let r = 9; r <= 15; r++) set(r, 0, 'T');
    set(16, 0, 's');
  }
}

/** Rows of the beanie (letters of sprFrame: B beanie, w white, '-' clears a cell, '.' leaves it): bobble, crown, band over the forehead. */
const sprBeanie = ['..--ww--..', '.-BBBBBB-.', '.BBBBBBBB.', '.wwwwwwww.'];

/**
 * Seasonal outfit (look.outfit, from season.js seasonOutfit) over the rows of a frame, after the arms: the zigzag of the
 * Christmas sweater and its cuffs (the sweater colour itself is the top colour of sprFrame), the beanie, the scarf, the
 * sunglasses. Every view gets it: front, back, side, seated.
 */
function sprOutfit(rows, set, look, dir) {
  const o = look.outfit;
  if (!o) return;
  if (o.sweater) {
    const snap = rows.map((r) => r.slice());
    const top = (ch) => ch === 't' || ch === 'T';
    for (let r = 2; r < rows.length - 1; r++) {
      for (let c = 0; c < 10; c++) {
        if (!top(snap[r][c]) || (r <= 8 && c !== 0 && c !== 9)) continue;
        if (snap[r + 1][c] === 's' || snap[r - 1][c] === 's') rows[r][c] = 'Y';   // a sleeve end next to a hand
      }
    }
    const hi = dir === 'side' ? 7 : 6;
    for (let c = 3; c <= hi; c++) {
      if (rows[10][c] === 't' && c % 2 === 1) rows[10][c] = 'w';
      if (rows[11][c] === 't' && c % 2 === 0) rows[11][c] = 'w';
    }
  }
  if (o.scarf) {
    for (let r = 8; r <= 12; r++) for (let c = 3; c <= 7; c++) if ('awn'.indexOf(rows[r][c]) >= 0) rows[r][c] = 't';   // no tie under a scarf
    if (dir === 'side') {
      for (let c = 3; c <= 6; c++) set(7, c, 'k');
      for (let c = 3; c <= 7; c++) set(8, c, 'k');
      set(9, 3, 'k'); set(10, 3, 'l');
    } else {
      for (let c = 3; c <= 6; c++) set(7, c, 'k');
      for (let c = 2; c <= 7; c++) set(8, c, 'k');
      if (dir === 'down') { set(9, 3, 'k'); set(10, 3, 'l'); }
    }
  }
  if (o.hat) {
    for (let r = 0; r < sprBeanie.length; r++) {
      for (let c = 0; c < 10; c++) {
        const ch = sprBeanie[r][c];
        if (ch === '-') set(r, c, '.');
        else if (ch !== '.') set(r, c, ch);
      }
    }
  }
  if (o.shades) {
    if (dir === 'down') { set(4, 2, 'n'); set(4, 3, 'u'); set(4, 4, 'n'); set(4, 5, 'n'); set(4, 6, 'u'); set(4, 7, 'n'); }
    else if (dir === 'side') { set(4, 5, 'n'); set(4, 6, 'n'); set(4, 7, 'n'); set(4, 8, 'u'); set(4, 9, 'n'); }
  }
}

/** Torso rows taken out, in the order they go: the middle of the torso, so the shading and the sleeves stay in step. */
const sprLowerRows = [10, 11, 9, 12];

/** Takes n torso rows out of a body (rows are the 18 arrays of sprFrame) and puts n empty rows on top: the feet stay where they are. */
function sprLower(rows, n) {
  const out = sprLowerRows.slice(0, Math.min(n, sprLowerRows.length)).sort((a, b) => b - a);
  for (let i = 0; i < out.length; i++) rows.splice(out[i], 1);
  for (let i = 0; i < out.length; i++) rows.unshift(new Array(10).fill('.'));
}

const sprW = SPRITE_W;
const sprH = SPRITE_H;

/**
 * One frame as a palette name per cell (12 x 20, row by row, null = transparent), outline included.
 * The outline is selective: each outline cell takes a dark tone of the cell it touches, bottom and
 * right neighbours winning. variant is a string: '' (none), 'amber' and 'red' recolour the outline, 'done' fades the fill with a
 * sparse light dither.
 */
function sprFrame(look, spec, variant) {
  const dir = spec.dir;
  const rows = sprBody[dir].map((s) => s.split(''));
  const set = (r, c, v) => { if (rows[r] && c >= 0 && c < 10) rows[r][c] = v; };
  sprDress(rows, set, look, dir);
  if (spec.eyes === 'closed' && dir === 'down') rows[4] = rows[4].map((c) => (c === 'e' || c === 'u' ? 'm' : c));
  if (spec.mouth === 'open' && dir === 'down') { set(6, 4, 'e'); set(6, 5, 'e'); }
  const legs = (dir === 'side' ? sprLegs.side : sprLegs.down)[spec.legs || 'n'];
  legs.forEach((s, i) => { rows[15 + i] = s.split(''); });
  sprArms(rows, set, dir, spec.arms);
  sprOutfit(rows, set, look, dir);
  if (spec.lower) sprLower(rows, spec.lower);
  const grid = new Array(sprW * sprH).fill(null);
  const dy = spec.dy || 0;
  const outfit = look.outfit;
  const top = (outfit && outfit.sweater) || look.top;
  const paint = (ch) => {
    switch (ch) {
      case 'h': return look.hair;
      case 's': return look.skin;
      case 'm': return sprSkinShade[look.skin];
      case 'e': return 'ink';
      case 't': return top;
      case 'T': return sprTopShade[top] || 'night';
      case 'Y': return outfit.cuff;
      case 'B': return outfit.hat;
      case 'k': return outfit.scarf;
      case 'l': return outfit.shade;
      case 'p': return look.pants;
      case 'f': return look.shoe;
      case 'a': return look.accent || 'lamp';
      case 'w': return 'white';
      case 'u': return 'steelL';
      case 'n': return 'night';
      default: return null;
    }
  };
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const k = paint(row[c]);
      if (!k) continue;
      const y = 1 + r + (r <= 14 ? dy : 0);
      if (y >= 0 && y < sprH) grid[y * sprW + c + 1] = k;
    }
  });
  const out = grid.slice();
  const tone = variant === 'amber' ? 'lamp' : variant === 'red' ? 'red' : null;
  for (let y = 0; y < sprH; y++) {
    for (let x = 0; x < sprW; x++) {
      if (grid[y * sprW + x]) continue;
      let n = null;
      if (y > 0 && grid[(y - 1) * sprW + x]) n = grid[(y - 1) * sprW + x];
      if (x > 0 && grid[y * sprW + x - 1]) n = grid[y * sprW + x - 1];
      if (x < sprW - 1 && grid[y * sprW + x + 1]) n = grid[y * sprW + x + 1];
      if (y < sprH - 1 && grid[(y + 1) * sprW + x]) n = grid[(y + 1) * sprW + x];
      if (n) out[y * sprW + x] = tone || sprOutline(n, look);
    }
  }
  if (variant === 'done') {
    for (let y = 0; y < sprH; y++) {
      for (let x = 0; x < sprW; x++) {
        if (out[y * sprW + x] && grid[y * sprW + x] && y % 2 === 0 && (x + y) % 4 === 0) out[y * sprW + x] = 'steelL';
      }
    }
  }
  return out;
}

/** Outline tone for the fill colour it touches: skin gets a darker skin, tops with a shade get night, the rest ink. */
function sprOutline(fill, look) {
  if (fill === look.skin) return fill === 'skinC' ? 'ink' : fill === 'skinA' ? 'skinC' : 'ink';
  return sprTopShade[fill] ? 'night' : 'ink';
}

/* ------------------------------------- sheets ------------------------------------- */

/** The variants of a sheet besides the plain one; anything else (null included) is the plain sheet. */
const sprVariants = ['amber', 'red', 'done'];

const sprSheets = new WeakMap(); // Look -> { base, amber, red, done } canvases
const sprMirrors = new WeakMap(); // sheet -> mirrored sheet

/**
 * Sheet of a look: FRAME.count frames of 12 x 20, baked on first use and kept per look and variant.
 * variant: null (or anything else) | 'amber' (waiting: amber outline) | 'red' (error: red outline) | 'done' (greyed).
 */
function bakeSheet(look, variant) {
  let byVariant = sprSheets.get(look);
  if (!byVariant) { byVariant = {}; sprSheets.set(look, byVariant); }
  const name = String(variant);
  const v = sprVariants.indexOf(name) >= 0 ? name : '';
  const key = v || 'base';
  if (byVariant[key]) return byVariant[key];
  const w = sprW * FRAME.count;
  const { c, g } = makeBuffer(w, sprH);
  const img = g.createImageData(w, sprH);
  const d = img.data;
  sprSpecs.forEach((spec, i) => {
    const cells = sprFrame(look, spec, v);
    for (let y = 0; y < sprH; y++) {
      for (let x = 0; x < sprW; x++) {
        const name = cells[y * sprW + x];
        if (!name) continue;
        const o = (y * w + i * sprW + x) * 4;
        const col = rgb(name);
        d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
      }
    }
  });
  g.putImageData(img, 0, 0);
  byVariant[key] = c;
  return c;
}

/**
 * Draws a frame leaning like a pendulum hung by the top of its head: feet at (x, y) as drawSprite, `th` radians (positive:
 * the feet swing to the right, 0: upright). The rows are moved whole, one drawImage each, so the pixels stay exact. The
 * pivot is row 1 of the frame (the hair, where the hand holds the person) and every row keeps its distance to it.
 */
function drawSpriteSwing(g, sheet, frame, x, y, th) {
  const s = Math.sin(th), c = Math.cos(th);
  const xi = Math.round(x), yi = Math.round(y);
  const px = xi - (sprH - 2) * s, py = yi - (sprH - 2) * c;   // the pivot
  const sx = frame * sprW;
  for (let r = 0; r < sprH; r++) {
    const k = r - 1;
    g.drawImage(sheet, sx, r, sprW, 1, Math.round(px + k * s) - sprW / 2, Math.round(py + k * c), sprW, 1);
  }
}

/** Where the pivot of drawSpriteSwing is (the top of the head), for feet at (x, y) leaning by th: { x, y } in a reused object. */
const sprPivot = { x: 0, y: 0 };
function spritePivot(x, y, th) {
  sprPivot.x = Math.round(x) - (sprH - 2) * Math.sin(th);
  sprPivot.y = Math.round(y) - (sprH - 2) * Math.cos(th);
  return sprPivot;
}

/** A quarter turn of an RGBA picture of w x h (a Uint8ClampedArray): the result is h x w. cw: clockwise, else the other way. Pure. */
function sprTurn(src, w, h, cw) {
  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = cw ? h - 1 - y : y, ny = cw ? x : w - 1 - x;
      const a = (y * w + x) * 4, b = (ny * h + nx) * 4;
      out[b] = src[a]; out[b + 1] = src[a + 1]; out[b + 2] = src[a + 2]; out[b + 3] = src[a + 3];
    }
  }
  return out;
}

const sprFlats = new WeakMap(); // sheet -> { left, right }: the lying picture (20 x 12), head on the left or on the right

/**
 * A person lying on the floor, on their back: the frame FRAME.dang1 (arms thrown out, eyes shut) turned a quarter turn,
 * 20 px wide and 12 tall, feet line at (x, y), centred on x. `right`: the head is on the right.
 */
function drawSpriteFlat(g, sheet, x, y, right) {
  let both = sprFlats.get(sheet);
  if (!both) { both = {}; sprFlats.set(sheet, both); }
  const key = right ? 'right' : 'left';
  let img = both[key];
  if (!img) {
    const src = sheet.getContext('2d').getImageData(FRAME.dang1 * sprW, 0, sprW, sprH);
    const { c, g: tg } = makeBuffer(sprH, sprW);
    const turned = tg.createImageData(sprH, sprW);
    turned.data.set(sprTurn(src.data, sprW, sprH, right));
    tg.putImageData(turned, 0, 0);
    img = both[key] = c;
  }
  g.drawImage(img, Math.round(x) - (sprH >> 1), Math.round(y) - (sprW - 1));
}

/** Mirrored copy of a sheet, made on first flip: drawing a flipped frame is then one plain drawImage. */
function sprMirror(sheet) {
  let m = sprMirrors.get(sheet);
  if (m) return m;
  const { c, g } = makeBuffer(sheet.width, sheet.height);
  g.translate(sheet.width, 0);
  g.scale(-1, 1);
  g.drawImage(sheet, 0, 0);
  m = c;
  sprMirrors.set(sheet, m);
  return m;
}

/** Draws a frame with its feet at (x, y) (rounded); flip mirrors it (left-facing side frames). */
function drawSprite(g, sheet, frame, x, y, flip) {
  const dx = Math.round(x) - sprW / 2;
  const dy = Math.round(y) - (sprH - 1);
  if (flip) g.drawImage(sprMirror(sheet), sheet.width - (frame + 1) * sprW, 0, sprW, sprH, dx, dy, sprW, sprH);
  else g.drawImage(sheet, frame * sprW, 0, sprW, sprH, dx, dy, sprW, sprH);
}

/**
 * Face and bust of a person on a canvas the caller sized (the card, the dialog box). The portrait is the top
 * of the standing front frame, scaled by the largest whole factor that fits, centred on a carpet. `role`
 * is optional: without it the role last given to lookFor for that id is used.
 */
function drawPortrait(canvas, id, role) {
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;
  const sheet = bakeSheet(lookFor(id, role || sprRoles.get(id) || 'agent'), null);
  const bustH = 12;
  const k = Math.max(1, Math.floor(Math.min(canvas.width / sprW, canvas.height / bustH)));
  g.fillStyle = palColor('carpB');
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = palColor('carpA');
  g.fillRect(0, 0, canvas.width, Math.round(canvas.height * 0.62));
  const x = Math.floor((canvas.width - sprW * k) / 2);
  const y = canvas.height - bustH * k;
  g.drawImage(sheet, 0, 1, sprW, bustH, x, y, sprW * k, bustH * k);
}

/* -------------------------------------- props -------------------------------------- */

/*
 * Small sprites held or used by people: rows and colour map, baked with bakeRows on first access.
 * Letters are local to each prop: its map names the palette colours.
 */
const sprPropDefs = {
  cup: { rows: ['wwww..', 'wwwwww', 'wwwwWw', '.wwww.'], map: { w: 'white', W: 'steelL' } },
  paper: { rows: ['wwwwwwww', 'WWWWWWWW', 'wsssswww', 'wwwwwwww', 'wsssssww', 'wwwwwwww'], map: { w: 'white', W: 'steelL', s: 'steel' } },
  bowl: { rows: ['YYYYY', 'ooooo', '.ooo.'], map: { Y: 'lampHi', o: 'pot' } },
  can: { rows: ['..ssss', '.s..ss', 'ssss.s', 'ssssss', 'ssssss'], map: { s: 'steelL' } },
  phone: { rows: ['kkk', 'kgk', 'kgk', 'kgk', 'kkk'], map: { k: 'ink', g: 'screen' } },
  cigarette: { rows: ['wwwwy'], map: { w: 'white', y: 'red' } },
  hourglass: { rows: ['yyyyy', '.yyy.', '..y..', '.yyy.', 'yyyyy'], map: { y: 'lamp' } },
  folder: { rows: ['yyy....', 'yyyyyyy', 'YYYYYYY', 'yyyyyyy', 'yyyyyyy', 'yyyyyyy'], map: { y: 'lamp', Y: 'lampHi' } },
  book: { rows: ['bbbbbbb', 'bwwwwwb', 'bwdddwb', 'bwwwwwb', 'bbbbbbb'], map: { b: 'brick', w: 'white', d: 'steel' } },
  glass: { rows: ['c.c', 'ccc', 'GGG', 'GGG', '.G.'], map: { c: 'glassHi', G: 'glass' } },
  marker: { rows: ['k', 'r', 'r', 'r'], map: { k: 'ink', r: 'red' } },
};

const sprPropCache = {};
function sprProp(name) {
  return sprPropCache[name] || (sprPropCache[name] = bakeRows(sprPropDefs[name].rows, sprPropDefs[name].map));
}

/** Prop canvases by name, baked on first access (reading PROPS.cup is the only moment a canvas is made). */
const PROPS = {
  get cup() { return sprProp('cup'); },
  get paper() { return sprProp('paper'); },
  get bowl() { return sprProp('bowl'); },
  get can() { return sprProp('can'); },
  get phone() { return sprProp('phone'); },
  get cigarette() { return sprProp('cigarette'); },
  get hourglass() { return sprProp('hourglass'); },
  get folder() { return sprProp('folder'); },
  get book() { return sprProp('book'); },
  get glass() { return sprProp('glass'); },
  get marker() { return sprProp('marker'); },
};
