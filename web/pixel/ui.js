/* web/pixel/ui.js : lot L6, voir docs/vue-pixel.md (2.8) */
/*
 * The page around the scene: counters and clock in the header, the hover tip, toasts, the state of
 * the view buttons, the demo clock. Lot L6, contract in 2.8. Shares one scope with the other web/pixel files: the
 * public names are updateHud, showTip, hideTip and toast, every other top-level name wears `ui`.
 * Declares only, nothing runs at load (boot.js calls uiInit, then uiTick every frame).
 *
 * Choices recorded here:
 *  - app.js owns what depends on its own state (« Qui m'attend » and its count, the plan button, the connection
 *    banner, the empty state): it knows the floor shown, the plan open and whether the service answers. updateHud
 *    writes the counters, the summary under the title and the clock.
 *  - Every text of a person goes through textContent (titles and lots come from users). Counters are built from
 *    numbers and fixed words only.
 *  - uiOverlayHeight() is what nav.js turns into Camera.insets: the dialog box, plus on a phone the card, which is
 *    then a sheet under the scene (the two stack: the card sits above the dialog box through the --dh variable of #zone).
 *  - The DOM is written only on change: the clock once a minute, the chip when its numbers change, the tip when its
 *    content changes (it moves with the pointer through transform).
 *  - « Réglages » ends with « Ouvrir dans le navigateur » (uiBindAddress): the address of the view, a « Copier » button that falls back to
 *    execCommand and then to a selected field, and a link to the address when the page is not in a frame.
 *  - ?demo=1 shows a « Démo » button in the header that opens #pied (folded by default, a panel under the header, never over a
 *    control): a slider for the hour of the scene, « Heure réelle » and « Jour en 30 s » (setHourOverride).
 */

const uiStates = [
  ['running', '#8FD9C4', 'en cours', 'en cours', true],
  ['idle', '#8794AD', 'en pause', 'en pause', false],
  ['waiting', '#F0C36A', 'attend', 'attendent', true],
  ['queued', '#6F7F9C', 'en file', 'en file', false],
  ['done', '#59627A', 'fini', 'finis', true],
  ['error', '#E0645A', 'en erreur', 'en erreur', false],
];
const uiStateLabel = {
  running: 'En cours', waiting: 'Attend ta réponse', queued: 'En file d’attente', idle: 'En pause', done: 'Fini', error: 'En erreur',
};
const uiRoleLabel = { chef: 'Chef de projet', manager: 'Manager', agent: 'Agent' };
const uiEls = {};
const uiDemo = typeof location !== 'undefined' && /[?&]demo=1(&|$)/.test(location.search);
let uiCountKey = '';
let uiSummary = '';
let uiClockMin = -1;
let uiPhaseName = '';
let uiTipKey = '';
let uiTipW = 0;
let uiTipH = 0;
let uiSheet = 0;                   // card height in CSS px while it is a sheet (phone), else 0
let uiDlgSeen = -1;
let uiJrSeen = -1;
let uiJhSeen = -1;
let uiFast = false;
let uiFastMin = 0;
let uiLastT = 0;
let uiToastTimer = 0;
let uiPhoneQuery = null;

function uiEl(id) {
  return uiEls[id] || (uiEls[id] = document.getElementById(id));
}

function uiPl(n, one, many) {
  return n + ' ' + (n > 1 ? many : one);
}

/* ------------------------------ header ------------------------------ */

/**
 * Counters by state, the summary under the title. Called with every state of the service. The « finis » counter adds the
 * agents that already left the office (`office.finished`) to the ones still in it, and is a button: app.js opens the list.
 */
function updateHud(office) {
  const teams = (office && office.teams) || [];
  const count = { running: 0, idle: 0, waiting: 0, queued: 0, done: 0, error: 0 };
  const projects = new Set();
  let total = 0;
  for (const t of teams) {
    if (t.projectId != null) projects.add(t.projectId);
    for (const a of t.agents) {
      total++;
      if (a.state in count) count[a.state]++;
    }
  }
  const left = (office && office.finished && office.finished.length) || 0;
  count.done += left;
  const key = uiStates.map((s) => count[s[0]]).join('.');
  const box = uiEl('compteur');
  if (box && key !== uiCountKey) {
    uiCountKey = key;
    box.replaceChildren();
    for (const [name, colour, one, many, always] of uiStates) {
      const n = count[name];
      if (!n && !always) continue;
      const item = document.createElement(name === 'done' ? 'button' : 'span');
      if (name === 'done') {
        item.type = 'button';
        item.className = 'finis';
        item.dataset.finis = '1';
        item.setAttribute('aria-label', 'Voir les agents finis');
      }
      const dot = document.createElement('i');
      dot.style.background = colour;
      dot.setAttribute('aria-hidden', 'true');
      const b = document.createElement('b');
      b.textContent = String(n);
      item.append(dot, b, ' ' + (n > 1 ? many : one));
      box.appendChild(item);
    }
  }
  const sous = total ? uiPl(projects.size, 'projet', 'projets') + ', ' + uiPl(total, 'agent', 'agents') : 'Aucun agent';
  const sEl = uiEl('sous');
  if (sEl && sous !== uiSummary) { uiSummary = sous; sEl.textContent = sous; }
}

function uiPhase(h) {
  return h >= 5 && h < 11 ? 'Matin' : h >= 11 && h < 18 ? 'Journée' : h >= 18 && h < 22 ? 'Soir' : 'Nuit';
}

function uiClock() {
  const h = sceneHour(), m = Math.floor(h * 60) % 1440;
  if (m === uiClockMin) return;
  uiClockMin = m;
  const hh = Math.floor(m / 60), mm = m % 60;
  const t = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  const el = uiEl('hh'), ph = uiEl('phase');
  if (el) el.textContent = t;
  const name = uiPhase(h);
  if (ph && name !== uiPhaseName) { uiPhaseName = name; ph.textContent = name; }
  const r = uiEl('rHeure');
  if (r && uiDemo && document.activeElement !== r) r.value = String(m);
}

/** The buttons of the view follow NAV: « Vue avancée » is pressed in the cutaway, « Plan technique » exists only in it. */
function uiViewState() {
  const adv = uiEl('bVueAvancee'), plan = uiEl('bPlanTech');
  if (adv) {
    adv.hidden = false;
    adv.setAttribute('aria-pressed', String(NAV.mode === 'advanced'));
  }
  if (plan) {
    plan.hidden = NAV.mode !== 'advanced';
    plan.setAttribute('aria-pressed', String(NAV.plan));
  }
}

/* ------------------------------ tip ------------------------------ */

function uiSince(ms) {
  const m = Math.floor(ms / 60000);
  if (ms < 45000) return 'à l’instant';
  if (m < 1) return 'moins d’une minute';
  if (m < 60) return m + ' min';
  if (m < 1440) return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0');
  return Math.floor(m / 1440) + ' j';
}

/** Hover tip: name, role and service, state and since, lot. (sx, sy) are CSS px on the scene. */
function showTip(person, sx, sy) {
  const tip = uiEl('infobulle'), zone = uiEl('zone');
  const a = person && person.info;
  if (!tip || !zone || !a) return;
  const since = a.since != null ? a.since : a.updatedAt;
  const when = since != null ? uiSince(Date.now() - since) : '';
  const state = a.state === 'waiting' && a.waitingFor === 'permission' ? 'Attend ton autorisation' : uiStateLabel[a.state] || '';
  const role = (uiRoleLabel[a.role] || '') + (a.service ? (a.role ? ', ' : '') + a.service : '');
  const key = [a.id, a.title, role, a.state, a.waitingFor, when, a.lot ? a.lot.title : ''].join('|');
  if (key !== uiTipKey || tip.hidden) {
    uiTipKey = key;
    tip.replaceChildren();
    const b = document.createElement('b');
    b.textContent = a.title || 'Sans titre';
    tip.appendChild(b);
    if (role) { const r = document.createElement('span'); r.textContent = role; tip.appendChild(r); }
    if (state) {
      const e = document.createElement('span');
      e.className = 'et';
      const dot = document.createElement('i');
      const st = uiStates.find((s) => s[0] === a.state);
      dot.style.background = st ? st[1] : '#59627A';
      e.append(dot, state + (when ? (when === 'à l’instant' ? ', ' : ' depuis ') + when : ''));
      tip.appendChild(e);
    }
    if (a.lot && a.lot.title) { const l = document.createElement('span'); l.className = 'lot'; l.textContent = 'Lot : ' + a.lot.title; tip.appendChild(l); }
    tip.hidden = false;
    uiTipW = tip.offsetWidth;
    uiTipH = tip.offsetHeight;
  }
  const zw = zone.clientWidth;
  const left = clamp(sx, uiTipW / 2 + 6, Math.max(uiTipW / 2 + 6, zw - uiTipW / 2 - 6));
  const below = sy - 18 - uiTipH < 6;
  tip.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(below ? sy + 22 : sy - 18 - uiTipH) + 'px) translateX(-50%)';
}

function hideTip() {
  const tip = uiEl('infobulle');
  if (tip && !tip.hidden) { tip.hidden = true; uiTipKey = ''; }
}

/* ------------------------------ toast ------------------------------ */

/** A short message over the scene; it is read out too (#toast is a status region). */
function toast(text, ms, err) {
  const el = uiEl('toast');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('err', !!err);
  el.dataset.v = 'true';
  clearTimeout(uiToastTimer);
  uiToastTimer = setTimeout(() => { el.dataset.v = 'false'; }, ms > 0 ? ms : err ? 5200 : 3200);
}

/* ------------------------------ overlay, demo clock, frame ------------------------------ */

/** CSS px of the scene hidden by the dialog box (and, on a phone, the card): nav.js turns it into Camera.insets. */
function uiOverlayHeight() {
  const d = dialogHeight();
  return d + uiSheet;
}

function uiMeasureSheet() {
  const f = uiEl('fiche');
  uiSheet = f && !f.hidden && uiPhoneQuery && uiPhoneQuery.matches ? Math.ceil(f.getBoundingClientRect().height) : 0;
  const z = uiEl('zone');
  if (z) z.style.setProperty('--sh', uiSheet + 'px');      // #pan rides above the sheet
}

function uiBindDemo() {
  const foot = uiEl('pied'), open = uiEl('bDemo');
  if (!foot || !open || !uiDemo) return;
  open.hidden = false;
  open.addEventListener('click', () => {
    foot.hidden = !foot.hidden;
    open.setAttribute('aria-expanded', String(!foot.hidden));
    open.setAttribute('aria-pressed', String(!foot.hidden));
  });
  const range = uiEl('rHeure'), real = uiEl('bReel'), day = uiEl('bJour');
  let manual = false;                // the hour is set by hand or by the fast day, not read from the clock
  const sync = () => {
    if (real) real.setAttribute('aria-pressed', String(!manual));
    if (day) day.setAttribute('aria-pressed', String(uiFast));
  };
  if (range) range.addEventListener('input', () => {
    uiFast = false; manual = true;
    setHourOverride(Number(range.value) / 60);
    uiClockMin = -1;
    sync();
  });
  if (real) real.addEventListener('click', () => { uiFast = false; manual = false; setHourOverride(null); uiClockMin = -1; sync(); });
  if (day) day.addEventListener('click', () => {
    uiFast = !uiFast;
    if (uiFast) { uiFastMin = sceneHour() * 60; manual = true; } else { manual = false; setHourOverride(null); }
    sync();
  });
  sync();
}

/* ------------------------------ settings panel ------------------------------ */

const uiTestEvents = typeof location !== 'undefined' && /[?&]evenements=test(&|$)/.test(location.search);

/** The switches of the progress of the requests (progress.js): id of the input, part, toast when shown, when hidden. */
const uiProgressSwitches = [
  ['regAvPlan', 'plan', 'Pourcentage du plan affiché', 'Pourcentage du plan masqué'],
  ['regAvPanneau', 'panneau', 'Panneaux d’équipe affichés', 'Panneaux d’équipe masqués'],
  ['regAvTableau', 'tableau', 'Tableau des demandes affiché', 'Tableau des demandes masqué'],
  ['regAvHall', 'hall', 'Grand tableau du hall affiché', 'Grand tableau du hall masqué'],
];

/**
 * « Réglages »: a small panel with the switch of the small events of incidents.js (localStorage bureau.evenements), the switch of the
 * celebrations of cheers.js (localStorage bureau.fetes), the choice of the office cat of cat.js (localStorage bureau.chat, a picture
 * of each cat), the four switches of the progress of the requests (progress.js, localStorage bureau.avancement), and, in the demo or
 * with ?evenements=test, the list « Provoquer un événement » (with « Faire venir le chat »). Escape and a click elsewhere close it and
 * give the focus back to the button.
 */
function uiBindSettings() {
  const btn = uiEl('bReglages'), panel = uiEl('reglages'), sw = uiEl('regEv'), list = uiEl('regListe');
  if (!btn || !panel || !sw) return;
  const demo = uiDemo || uiTestEvents;
  const buttons = [], fetes = [], swF = uiEl('regFetes'), chats = document.querySelectorAll('input[name="regChat"]');
  let catButton = null;
  const sync = () => {
    const choice = catChoice();
    for (const r of chats) r.checked = r.value === choice;
    if (catButton) catButton.disabled = choice === 'non';
    sw.checked = incidentsOn();
    for (const b of buttons) b.disabled = !sw.checked;
    if (swF) swF.checked = cheersOn();
    for (const b of fetes) b.disabled = !cheersOn();
    for (const [id, part] of uiProgressSwitches) { const e = uiEl(id); if (e) e.checked = progressOn(part); }
  };
  for (const [id, part, shown, hidden] of uiProgressSwitches) {
    const e = uiEl(id);
    if (!e) continue;
    e.addEventListener('change', () => {
      progressSetOn(part, e.checked);
      toast(e.checked ? shown : hidden, 2200);
      if (typeof Pixel.onAvancement === 'function') Pixel.onAvancement(part);
    });
  }
  if (demo && list) {
    uiEl('regDemo').hidden = false;
    for (const kind of Object.keys(INCIDENT_NAMES)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.textContent = INCIDENT_NAMES[kind];
      b.addEventListener('click', () => {
        const r = incidentsTrigger(kind);
        toast(r.ok ? 'Événement : ' + INCIDENT_NAMES[kind].toLowerCase() : r.text, 3000);
        if (r.ok) close(true);
      });
      list.appendChild(b);
      buttons.push(b);
    }
    for (const kind of Object.keys(CHEER_KINDS)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.textContent = CHEER_KINDS[kind];
      b.addEventListener('click', () => {
        const r = cheersTrigger(kind);
        toast(r.ok ? 'Fête : ' + r.text.toLowerCase() : r.text, 3000);
        if (r.ok) close(true);
      });
      list.appendChild(b);
      fetes.push(b);
    }
    catButton = document.createElement('button');
    catButton.type = 'button';
    catButton.className = 'btn';
    catButton.textContent = 'Faire venir le chat';
    catButton.addEventListener('click', () => {
      const r = catTrigger();
      toast(r.text, 3000);
      if (r.ok) close(true);
    });
    list.appendChild(catButton);
  }
  for (const c of document.querySelectorAll('#regChat canvas[data-chat]')) catPreview(c.getAttribute('data-chat'), c);
  for (const r of chats) {
    r.addEventListener('change', () => {
      if (!r.checked) return;
      const choice = catSetChoice(r.value);
      sync();
      toast(choice === 'non' ? 'Pas de chat dans le bureau' : 'Chat de bureau : ' + CAT_CHOICES[choice].toLowerCase(), 2200);
    });
  }
  const open = () => {
    sync();
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    btn.setAttribute('aria-pressed', 'true');
    sw.focus({ preventScroll: true });
  };
  const close = (focus) => {
    if (panel.hidden) return;
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-pressed', 'false');
    if (focus) btn.focus({ preventScroll: true });
  };
  btn.addEventListener('click', () => { if (panel.hidden) open(); else close(true); });
  const x = uiEl('regFermer');
  if (x) x.addEventListener('click', () => close(true));
  sw.addEventListener('change', () => {
    incidentsSetOn(sw.checked);
    sync();
    toast(sw.checked ? 'Petits événements activés' : 'Petits événements coupés', 2200);
  });
  if (swF) swF.addEventListener('change', () => {
    cheersSetOn(swF.checked);
    sync();
    toast(swF.checked ? 'Petites fêtes activées' : 'Petites fêtes coupées', 2200);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    close(true);
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (panel.hidden || panel.contains(e.target) || btn.contains(e.target)) return;
    close(true);
  }, true);
  sync();
}

/**
 * « Réglages », « Ouvrir dans le navigateur »: the address of the view (location.origin + '/') in a read-only field that a click selects,
 * a « Copier » button, and a link that opens it in a new tab, shown only when the page is not in a frame (in the frame of Boite there is
 * no allow-popups, it would not open). The frame of Boite has no clipboard-write either: copying tries navigator.clipboard, then
 * document.execCommand('copy') on the selected field, and when neither works the address stays selected and the note says Ctrl+C.
 */
function uiBindAddress() {
  const field = uiEl('regAdresse'), copy = uiEl('regCopier'), link = uiEl('regOuvrir'), note = uiEl('regNavEtat');
  if (!field || !copy) return;
  const url = location.origin + '/';
  let framed = true;
  try { framed = window.top !== window; } catch (e) { framed = true; }
  field.value = url;
  if (link) {
    link.href = url;
    link.hidden = framed;
  }
  let timer = 0;
  const say = (text) => {
    if (!note) return;
    note.textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => { note.textContent = ''; }, 4000);
  };
  const select = () => {
    field.focus({ preventScroll: true });
    field.select();
  };
  field.addEventListener('click', select);
  field.addEventListener('focus', () => field.select());
  copy.addEventListener('click', async () => {
    select();   // selected whatever happens next: the last resort is the user's own Ctrl+C
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        say('Adresse copiée');
        return;
      }
    } catch (e) { /* no clipboard-write in a sandboxed frame: the old way below */ }
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    say(ok ? 'Adresse copiée' : 'Adresse sélectionnée : Ctrl+C pour copier');
  });
}

/** Wires the page (demo clock, card measure). */
function uiInit() {
  uiPhoneQuery = typeof matchMedia === 'function' ? matchMedia('(max-width: 720px)') : null;
  const f = uiEl('fiche');
  if (f && typeof ResizeObserver === 'function') new ResizeObserver(uiMeasureSheet).observe(f);
  if (uiPhoneQuery && uiPhoneQuery.addEventListener) uiPhoneQuery.addEventListener('change', uiMeasureSheet);
  uiBindDemo();
  uiBindSettings();
  uiBindAddress();
  uiViewState();
}

/** Every frame: the clock, the --dh variable, the fast demo day. */
function uiTick(T) {
  const dt = Math.min(0.1, Math.max(0, T - uiLastT));
  uiLastT = T;
  if (uiFast) {
    uiFastMin = (uiFastMin + (dt * 1440) / 30) % 1440;
    setHourOverride(uiFastMin / 60);
  }
  uiClock();
  const jb = NAV.mode === 'advanced' ? jrnInsets() : null, jr = jb ? jb.right : 0, jh = jb ? jb.bottom : 0;
  if (jr !== uiJrSeen || jh !== uiJhSeen) {          // the controls stay clear of the journal (--jr: column, --jh: sheet)
    uiJrSeen = jr; uiJhSeen = jh;
    const zone = uiEl('zone');
    if (zone) { zone.style.setProperty('--jr', jr + 'px'); zone.style.setProperty('--jh', jh + 'px'); }
  }
  const d = dialogHeight();
  if (d !== uiDlgSeen) {
    uiDlgSeen = d;
    const zone = uiEl('zone');
    if (zone) zone.style.setProperty('--dh', d + 'px');
  }
}
