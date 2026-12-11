/* web/pixel/app.js : lot L6, voir docs/vue-pixel.md (2.8, 2.10). Second script: it only sees window.Pixel. */
/*
 * Glue between the service and the pixel view: the state and the event stream (/api/state, /api/events), the card of an
 * agent, the « Qui m'attend » list, the mission plan and « Valider le plan », « Ouvrir la conversation », « Répondre »,
 * « Arrêter », the connection banner, the empty state and the archive messages. Taken from web/app.js (isometric view,
 * read only). It adds `lot { title, state }` to every OfficeAgent before Pixel.state, and talks to the scene through
 * window.Pixel only: state, select, filterWaiting, portrait, toast, follow, following, onAgentClick, onOpenThread, onFloorChange, onFollow,
 * and for the progress of the requests (progress.js): progress, demandes, avancement, gotoTeam, onAvancement.
 * It writes the header parts that depend on its own state: « Qui m'attend » and its count, the plan button and its percentage, the
 * button « Avancement des demandes », the banner.
 */
(() => {
'use strict';
// In Boite's panel tab (ui/index.js frames this page): tell the tab this frame is Bureau, so it keeps it.
if (window.parent !== window) window.parent.postMessage({bureau: 'ready'}, '*');
const $ = (s) => document.querySelector(s);
const MIN = 60000;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
const plur = (n, un, plu) => n + ' ' + (n > 1 ? plu : un);
const px = () => window.Pixel;

const ETAT = {
  running: {lib: 'En cours', col: '#8FD9C4'},
  waiting: {lib: 'Attend ta réponse', col: '#F0C36A'},
  queued: {lib: 'En file d’attente', col: '#6F7F9C'},
  idle: {lib: 'En pause', col: '#8DA2C0'},
  done: {lib: 'Fini', col: '#59627A'},
  error: {lib: 'En erreur', col: '#E0645A'}
};
const ROLE = {chef: 'Chef de projet', manager: 'Manager', agent: 'Agent'};
const LOT_ETAT = {todo: 'À faire', running: 'En cours', done: 'Fait'};

function fmtSince(ms){
  const m = Math.floor(ms / MIN);
  if(ms < 45000) return 'à l’instant';
  if(m < 1) return 'moins d’une minute';
  if(m < 60) return m + ' min';
  if(m < 1440) return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0');
  return Math.floor(m / 1440) + ' j';
}
const ilya = (t) => { const s = fmtSince(Date.now() - t); return s === 'à l’instant' ? s : 'il y a ' + s; };
function modelName(m){
  if(!m) return 'Inconnu';
  const last = String(m).split('/').pop();
  const x = /^claude-(opus|sonnet|haiku|fable)-(\d+)-(\d+)$/.exec(last);
  if(x) return x[1][0].toUpperCase() + x[1].slice(1) + ' ' + x[2] + '.' + x[3];
  const g = /^gemini-([\d.]+)-(\w+)$/.exec(last);
  if(g) return 'Gemini ' + g[1] + ' ' + g[2][0].toUpperCase() + g[2].slice(1);
  return last;
}
const sinceOf = (d) => d.since != null ? d.since : d.updatedAt;

/* ------------------------------------------------------------ current state */
let STATE = null;
let sel = null;                 // agent id whose card is open
let filtreAttente = false, listeFermee = false, planOuvert = false, finisOuvert = false, tableauOuvert = false;
let floorKey = null;            // project id of the floor being looked at ('' = « Sans projet »), null = none
let svcDown = false, stopArmed = false, opener = null;
const AG = new Map();           // agent id -> {d, team}

const el = {
  fiche: $('#fiche'), liste: $('#pListe'), finis: $('#pFinis'), detail: $('#pDetail'), plan: $('#pPlan'), tableau: $('#pTableau'),
  bAttente: $('#bAttente'), bPlan: $('#bPlan'), bAvancement: $('#bAvancement'), bandeau: $('#bandeau'), vide: $('#videScene')
};

/* ------------------------------------------------------------ messages */
function toast(msg, err){
  const p = px();
  if(p && typeof p.toast === 'function') p.toast(msg, err ? 5200 : 3200, !!err);
}

/* ------------------------------------------------------------ derived data */
function indexAgents(st){
  AG.clear();
  for(const t of st.teams || []){
    const lots = new Map();
    if(t.mission) for(const l of t.mission.lots) if(l.agentId) lots.set(l.agentId, l);
    for(const d of t.agents){
      const l = lots.get(d.id);
      d.lot = l ? {title: l.title, state: l.state} : null;   // view-only: the tip shows the agent's lot
      AG.set(d.id, {d, team: t});
    }
  }
}
function allWaiting(){
  const out = [];
  if(STATE) for(const t of STATE.teams) for(const d of t.agents) if(d.state === 'waiting') out.push({team: t, d});
  out.sort((p, q) => sinceOf(p.d) - sinceOf(q.d));
  return out;
}
/* the plan shown: the mission of the floor being looked at, else the latest one that waits for a validation */
function missionTeam(){
  if(!STATE) return null;
  const withMission = STATE.teams.filter((t) => t.mission);
  const rank = (list) => list.slice().sort((a, b) => (a.mission.status === 'proposed' ? 0 : 1) - (b.mission.status === 'proposed' ? 0 : 1) || b.mission.createdAt - a.mission.createdAt)[0] || null;
  if(floorKey != null){
    const here = rank(withMission.filter((t) => (t.projectId || '') === floorKey));
    if(here) return here;
  }
  const pending = withMission.filter((t) => t.mission.status === 'proposed').sort((a, b) => b.mission.createdAt - a.mission.createdAt);
  return pending[0] || null;
}
/* once the plan is open it stays on its team, so « Validé dans Bureau » shows after the click */
let planTeamId = null;
function shownTeam(){
  const t = planOuvert && planTeamId && STATE ? STATE.teams.find((x) => x.id === planTeamId && x.mission) : null;
  return t || missionTeam();
}
const projectLabel = (t) => t.projectName || 'Sans projet';
/* the progress of the requests (progress.js through Pixel): the entry of a team, every request, the switches of « Réglages » */
const avOn = (part) => !!(px() && px().avancement && px().avancement(part));
const progressOf = (t) => t && px() && px().progress ? px().progress(t.id) : null;
const demandes = () => px() && px().demandes ? px().demandes() : [];
const REDUIT = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/* a number that counts to its new value (the previous one is kept on the element) */
function compteur(node, to, suffix){
  const from = node.dataset.v === undefined ? to : Number(node.dataset.v);
  node.dataset.v = String(to);
  cancelAnimationFrame(Number(node.dataset.raf || 0));
  if(REDUIT || from === to){ node.textContent = to + suffix; return; }
  const t0 = performance.now();
  const step = (t) => {
    const u = Math.min(1, (t - t0) / 500), e = 1 - Math.pow(1 - u, 3);
    node.textContent = Math.round(from + (to - from) * e) + suffix;
    if(u < 1) node.dataset.raf = String(requestAnimationFrame(step));
  };
  node.dataset.raf = String(requestAnimationFrame(step));
}
const finishedList = () => (STATE && STATE.finished) || [];

/* ------------------------------------------------------------ header and banner */
function refreshHeader(){
  const wc = STATE ? STATE.waitingCount : 0;
  const na = $('#nAttente'); na.hidden = !wc; na.textContent = wc;
  el.bAttente.setAttribute('aria-label', wc ? 'Qui m’attend, ' + plur(wc, 'agent', 'agents') : 'Qui m’attend');
  const mt = shownTeam();
  el.bPlan.hidden = !mt;
  el.bPlan.classList.toggle('plein', !!mt && mt.mission.status === 'proposed');
  el.bPlan.setAttribute('aria-pressed', String(planOuvert && !!mt));
  // « Pourcentage du plan »: the percentage of the plan shown, once validated
  const pr = mt && avOn('plan') ? progressOf(mt) : null, pct = pr && pr.status !== 'proposed' ? pr : null;
  const bp = $('#bPlanPct');
  bp.hidden = !pct;
  if(pct){ compteur(bp, pct.pct, ' %'); bp.classList.toggle('fini', pct.pct === 100); }
  const planLib = 'Plan de mission' + (pct ? ', ' + pct.pct + ' %, ' + plur(pct.d, 'lot fait', 'lots faits') + ' sur ' + pct.n : '');
  el.bPlan.setAttribute('aria-label', planLib); el.bPlan.title = planLib;
  // « Tableau des demandes »
  const nd = avOn('tableau') ? demandes().length : 0;
  if(!nd && tableauOuvert) tableauOuvert = false;
  el.bAvancement.hidden = !nd;
  el.bAvancement.setAttribute('aria-pressed', String(tableauOuvert));
  const bf = $('[data-finis]');       // the « finis » counter is a button: ui.js builds it, we say whether its list is open
  if(bf) bf.setAttribute('aria-pressed', String(finisOuvert));
}
function refreshBanner(){
  let txt = '', alerte = false;
  if(svcDown){ txt = 'Le service Bureau ne répond plus. Nouvelle tentative en cours.'; alerte = true; }
  else if(STATE && STATE.core === 'disconnected'){ txt = 'Bureau a perdu la connexion avec Boite. Ce que tu vois peut être ancien.'; alerte = true; }
  else if(STATE && STATE.core === 'connecting'){ txt = 'Connexion à Boite en cours.'; }
  el.bandeau.hidden = !txt; el.bandeau.textContent = txt; el.bandeau.classList.toggle('alerte', alerte);
}
function showEmpty(mode){
  el.vide.hidden = !mode;
  if(mode === 'aucune') el.vide.innerHTML = '<h2>Aucun agent au travail</h2><p>Lance <code>/mission</code> dans une conversation pour monter une équipe.</p>';
  else if(mode === 'attente') el.vide.innerHTML = '<h2>Connexion en cours</h2><p>' + (svcDown ? 'Le service Bureau ne répond pas. Nouvelle tentative en cours.' : 'Bureau lit l’état de Boite.') + '</p>';
}

/* ------------------------------------------------------------ card */
let sigs = {detail: '', liste: '', finis: '', plan: ''};
function renderDetail(){
  const a = AG.get(sel); if(!a) return;
  const d = a.d, t = a.team;
  const par = d.parentId ? t.agents.find((x) => x.id === d.parentId) : null;
  const sup = d.parentId ? (par ? par.title : 'Inconnu') : 'Toi';
  const sig = JSON.stringify([d, sup, stopArmed]);
  if(sig === sigs.detail) return;
  const fresh = sigs.detail === '';
  sigs.detail = sig;
  $('#dNom').textContent = d.title || 'Sans titre';
  $('#dRole').textContent = (ROLE[d.role] || d.role);
  $('#dService').textContent = d.service || 'Non précisé';
  $('#dSup').textContent = sup;
  $('#dModele').textContent = modelName(d.model) + (d.provider ? ' (' + d.provider + ')' : '');
  const et = ETAT[d.state] || {lib: d.state, col: '#59627A'};
  $('#dEtat').textContent = et.lib; $('#dPastille').style.background = et.col;
  const since = sinceOf(d);
  $('#dDepuis').innerHTML = '<span data-since="' + Number(since) + '">' + esc(fmtSince(Date.now() - since)) + '</span>';
  const waiting = d.state === 'waiting';
  $('#dQuestion').hidden = !waiting;
  if(waiting) $('#dQuestionTexte').textContent = d.waitingFor === 'permission' ? 'Une autorisation : il demande si tu l’accordes.' : 'Une réponse : il te pose une question.';
  const files = !!(d.files && d.files.length), report = !!(d.report && d.report.text);
  $('#dFichiers').innerHTML = files ? d.files.map((f) => '<li>' + esc(f) + '</li>').join('') : '';
  $('#dRapport').innerHTML = report
    ? '<div class="rapport" tabindex="0" role="region" aria-label="Dernier rapport">' + esc(d.report.text) + '</div><small>Déposé <span data-since="' + Number(d.report.at) + '" data-ilya="1">' + esc(ilya(d.report.at)) + '</span></small>'
    : '';
  ligneVide($('#dFichiers').closest('dd'), !files);   // an empty line says nothing: hidden with its title
  ligneVide($('#dRapport'), !report);
  $('#bRep').hidden = !waiting;
  const stoppable = d.state === 'running' || d.state === 'queued' || waiting;
  const bs = $('#bStop'); bs.hidden = !stoppable; bs.textContent = stopArmed ? 'Confirmer l’arrêt' : 'Arrêter';
  if(fresh || !el.detail.dataset.id || el.detail.dataset.id !== d.id){ el.detail.dataset.id = d.id; px().portrait($('#portrait'), d.id); }
}
function ligneVide(dd, vide){
  if(!dd) return;
  dd.classList.toggle('vide-ligne', vide);
  if(dd.previousElementSibling) dd.previousElementSibling.classList.toggle('vide-ligne', vide);
}
function renderList(){
  const w = allWaiting();
  const b = $('#listeAttente');
  const sig = JSON.stringify(w.map((it) => [it.d.id, it.d.title, it.d.waitingFor, sinceOf(it.d), it.team.projectName, it.team.title]));
  if(sig === sigs.liste) return;
  sigs.liste = sig;
  if(!w.length){ b.innerHTML = '<p>Personne ne t’attend pour le moment.</p>'; return; }
  b.innerHTML = '';
  for(const it of w){
    const btn = document.createElement('button');
    btn.className = 'ligne-liste'; btn.type = 'button'; btn.dataset.id = it.d.id;
    const what = it.d.waitingFor === 'permission' ? 'Attend une autorisation' : 'Te pose une question';
    const since = sinceOf(it.d);
    btn.innerHTML = '<b>' + esc(it.d.title || 'Sans titre') + '</b><span>' + esc(what) + '</span><small>' + esc(projectLabel(it.team) + ', ') + '<span data-since="' + Number(since) + '">' + esc(fmtSince(Date.now() - since)) + '</span></small>';
    b.appendChild(btn);
  }
}
/* « Finis »: the agents that left the office (OfficeState.finished, newest first), one line each; a click opens their conversation */
function renderFinis(){
  const list = finishedList();
  const b = $('#listeFinis');
  const sig = JSON.stringify(list.map((f) => [f.id, f.title, f.projectName, f.finishedAt]));
  if(sig === sigs.finis) return;
  sigs.finis = sig;
  if(!list.length){ b.innerHTML = '<p>Aucun agent fini pour l’instant.</p>'; return; }
  b.innerHTML = '';
  for(const f of list){
    const btn = document.createElement('button');
    btn.className = 'ligne-liste'; btn.type = 'button'; btn.dataset.id = f.id;
    btn.innerHTML = '<b>' + esc(f.title || 'Sans titre') + '</b><span>' + esc(f.projectName || 'Sans projet') + '</span><small>fini <span data-since="' + Number(f.finishedAt) + '" data-ilya="1">' + esc(ilya(f.finishedAt)) + '</span></small>';
    b.appendChild(btn);
  }
}
function renderPlan(){
  const t = shownTeam(), m = t && t.mission;
  if(!m) return;
  const sig = JSON.stringify([m, t.title, t.projectName, t.agents.map((x) => [x.id, x.title]), avOn('plan')]);
  if(sig === sigs.plan) return;
  sigs.plan = sig;
  const fresh = lotsVus(m);   // ids of the lots that became done since the plan was last drawn
  renderAvance(t, m, fresh);
  $('#planResume').textContent = projectLabel(t) + '. ' + (m.title ? m.title + '. ' : '') + (m.summary || '');
  const bud = [];
  if(m.budget && m.budget.maxAgents != null) bud.push('Budget : ' + plur(m.budget.maxAgents, 'agent', 'agents') + ' au plus.');
  if(m.budget && m.budget.models && m.budget.models.length) bud.push('Modèles autorisés : ' + m.budget.models.map(modelName).join(', ') + '.');
  $('#planBudget').textContent = bud.join(' ');
  $('#planBudget').hidden = !bud.length;
  const proposed = m.status === 'proposed';
  $('#planCorps').innerHTML = m.lots.map((l) => {
    const ag = l.agentId ? t.agents.find((x) => x.id === l.agentId) : null;
    const pending = proposed && l.state === 'todo';
    const agTxt = l.agentId ? 'Agent : ' + (ag ? ag.title : 'introuvable') : 'Pas encore lancé';
    const cls = pending ? 'a-valider' : l.state === 'done' ? 'fait' + (fresh.has(l.id) ? ' vient' : '') : '';
    return '<tr class="' + cls + '"><td>' + esc(l.title) + '<span class="sup">' + esc(l.service) + '</span><span class="sup">' + esc(agTxt) + '</span></td><td>' + esc(modelName(l.model)) + '</td><td>' + (pending ? 'À valider' : esc(LOT_ETAT[l.state] || l.state)) + '</td></tr>';
  }).join('');
  const bv = $('#bValider'), note = $('#planNote');
  bv.hidden = !proposed; bv.disabled = false; note.className = '';
  if(proposed) note.textContent = 'Le chef de projet attend ta validation avant de lancer les lots.';
  else if(m.status === 'done') note.textContent = 'Mission terminée.';
  else { note.className = 'ok'; note.textContent = m.validatedVia === 'chat' ? 'Validé dans le chat' : 'Validé dans Bureau'; }
}
/* the lots seen done, by mission: a lot done since the last drawing gets a short highlight */
const VUS = new Map();
function lotsVus(m){
  const before = VUS.get(m.id), now = new Set(m.lots.filter((l) => l.state === 'done').map((l) => l.id));
  VUS.set(m.id, now);
  const fresh = new Set();
  if(before) for(const id of now) if(!before.has(id)) fresh.add(id);
  return fresh;
}
const SVC_VAR = (k) => 'var(--s-' + (k || 'misc') + ')';
/* « Pourcentage du plan »: the big number, the counts, one cell per lot in the colour of its service */
function renderAvance(t, m, fresh){
  const box = $('#planAvance'), pr = avOn('plan') && m.status !== 'proposed' ? progressOf(t) : null;
  box.hidden = !pr || !pr.n;
  if(box.hidden) return;
  box.classList.toggle('fini', pr.pct === 100);
  compteur($('#planPct'), pr.pct, '');
  $('#planFaits').textContent = plur(pr.d, 'lot fait', 'lots faits') + ' sur ' + pr.n;
  $('#planReste').textContent = pr.pct === 100 ? (m.status === 'done' ? 'Mission terminée.' : 'Tous les lots sont faits.') : pr.r + ' en cours, ' + pr.t + ' à faire';
  const cases = $('#planCases');
  cases.style.setProperty('--n', String(pr.n));
  cases.classList.toggle('serre', pr.n > 24);
  if(cases.children.length !== pr.n) cases.innerHTML = pr.lots.map(() => '<i></i>').join('');
  pr.lots.forEach((l, k) => {
    const i = cases.children[k];
    i.className = l.state + (fresh.has(l.id) ? ' vient' : '');
    i.style.setProperty('--c', SVC_VAR(l.colorKey));
    i.title = l.title + ' (' + (l.service || 'sans service') + ') : ' + (LOT_ETAT[l.state] || l.state).toLowerCase();
  });
  cases.setAttribute('aria-label', pr.pct + ' %, ' + plur(pr.d, 'lot fait', 'lots faits') + ' sur ' + pr.n + ', ' + pr.r + ' en cours');
}
/* « Tableau des demandes »: every request, top floor first; a click goes to its floor and opens its plan */
let tabCle = '';
const etageLib = (d) => d.floor === 0 ? 'Rez' : d.floor > 0 ? String(d.floor) : '?';
function volets(span, pct){
  const s = String(pct).padStart(3, ' ');
  [...span.querySelectorAll('.volet')].forEach((v, k) => {
    const ch = s[k], avant = v.dataset.c;
    v.dataset.c = ch;
    const pose = () => { v.textContent = ch === ' ' ? '0' : ch; v.classList.toggle('vide', ch === ' '); };
    if(avant === undefined || avant === ch || REDUIT){ pose(); return; }
    v.classList.remove('bascule'); void v.offsetWidth; v.classList.add('bascule');
    setTimeout(pose, 130);
  });
}
function renderTableau(){
  const list = demandes();
  const cle = JSON.stringify(list.map((d) => [d.teamId, d.missionId, d.status, d.floor, d.project, d.title, d.n]));
  const box = $('#tabLignes');
  if(cle !== tabCle){
    tabCle = cle;
    box.innerHTML = list.length ? list.map((d) => '<button class="tab-ligne" type="button" data-team="' + esc(d.teamId) + '"><span class="no' + (d.floor === 0 ? ' rez' : '') + '">' + esc(etageLib(d)) + '</span><span class="qui"><b>' + esc(d.project) + '</b><span>' + esc(d.title) + '</span></span>' +
      (d.status === 'proposed' ? '<span class="etat-tag">Plan à valider</span>' : '<span class="volets" aria-hidden="true"><span class="volet"></span><span class="volet"></span><span class="volet"></span><span class="sig">%</span></span>') +
      '<span class="bas"><span class="mini-lots" aria-hidden="true"></span><span class="compte"></span></span></button>').join('') : '<p>Aucune demande avec un plan pour le moment.</p>';
  }
  let D = 0, N = 0, enCours = 0, attente = 0, finies = 0;
  list.forEach((d, k) => {
    const b = box.children[k]; if(!b) return;
    if(d.status === 'proposed') attente++; else { D += d.d; N += d.n; if(d.pct === 100) finies++; else enCours++; }
    b.classList.toggle('fini', d.status !== 'proposed' && d.pct === 100);
    b.classList.toggle('attente', d.status === 'proposed');
    const v = b.querySelector('.volets'); if(v) volets(v, d.pct);
    const mini = b.querySelector('.mini-lots');
    mini.style.setProperty('--n', String(Math.max(1, d.n)));
    mini.classList.toggle('serre', d.n > 30);
    const cells = d.lots.map((l) => '<i class="' + l.state + '"></i>').join('');
    if(mini.dataset.c !== cells){ mini.dataset.c = cells; mini.innerHTML = cells; }
    const compte = d.status === 'proposed' ? plur(d.n, 'lot proposé', 'lots proposés')
      : d.pct === 100 ? (d.status === 'done' ? 'Terminée' : 'Tous les lots sont faits')
      : d.d + ' sur ' + d.n + ' lots' + (d.r ? ', ' + d.r + ' en cours' : '');
    b.querySelector('.compte').textContent = compte;
    const lib = (d.floor === 0 ? 'Rez-de-chaussée' : d.floorTitle || 'Étage') + ', ' + d.project + ', ' + d.title + ' : ' + (d.status === 'proposed' ? 'plan à valider' : d.pct + ' %, ' + compte) + '. Ouvre son plan.';
    b.setAttribute('aria-label', lib); b.title = lib;
  });
  const parts = [];
  if(enCours) parts.push(plur(enCours, 'demande en cours', 'demandes en cours'));
  if(attente) parts.push(plur(attente, 'plan à valider', 'plans à valider'));
  if(finies) parts.push(plur(finies, 'demande finie', 'demandes finies'));
  $('#tabResume').textContent = list.length ? parts.join(', ') + '.' + (N ? ' ' + plur(D, 'lot fait', 'lots faits') + ' sur ' + N + '.' : '') : '';
}
$('#tabLignes').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-team]'); if(!b) return;
  const id = b.dataset.team;
  tableauOuvert = false; planOuvert = true; planTeamId = id; finisOuvert = false;
  if(sel != null){ sel = null; px().select(null); }
  if(px().gotoTeam) px().gotoTeam(id);
  sigs.plan = '';
  refreshUI();
  focusHeading('#planTitre');
});
let lastMode = 'vide';
function showPanel(){
  const mode = sel != null ? 'detail' : planOuvert ? 'plan' : tableauOuvert ? 'tableau' : finisOuvert ? 'finis' : (filtreAttente && !listeFermee) ? 'liste' : 'vide';
  el.liste.hidden = mode !== 'liste'; el.finis.hidden = mode !== 'finis'; el.detail.hidden = mode !== 'detail'; el.plan.hidden = mode !== 'plan'; el.tableau.hidden = mode !== 'tableau';
  el.fiche.hidden = mode === 'vide';
  if(mode !== lastMode){ sigs = {detail: '', liste: '', finis: '', plan: ''}; tabCle = ''; el.detail.dataset.id = ''; lastMode = mode; }
  if(mode === 'detail') renderDetail();
  if(mode === 'liste') renderList();
  if(mode === 'finis') renderFinis();
  if(mode === 'plan') renderPlan();
  if(mode === 'tableau') renderTableau();
  return mode;
}
function refreshUI(){
  if(planOuvert && !shownTeam()) planOuvert = false;
  if(sel != null && !AG.has(sel)){ sel = null; stopArmed = false; px().select(null); }
  refreshHeader(); refreshBanner();
  showPanel();
  px().filterWaiting(filtreAttente);
}
function focusHeading(id){
  setTimeout(() => { const h = $(id); if(h && !el.fiche.hidden) h.focus({preventScroll: true}); }, 30);
}
function ouvrir(id){
  if(!AG.has(id)) return;
  if(!opener && document.activeElement && document.activeElement.tagName === 'BUTTON' && !el.fiche.contains(document.activeElement)) opener = document.activeElement;
  sel = id; planOuvert = false; finisOuvert = false; tableauOuvert = false; stopArmed = false; sigs.detail = '';
  refreshUI();
  showFollow();
  px().select(id);
  focusHeading('#dNom');
}
function fermer(){
  if(sel != null){ sel = null; stopArmed = false; px().select(null); }
  else if(planOuvert){ planOuvert = false; }
  else if(tableauOuvert){ tableauOuvert = false; if(!opener) opener = el.bAvancement; }
  else if(finisOuvert){ finisOuvert = false; if(!opener) opener = $('[data-finis]'); }
  else if(filtreAttente && !listeFermee){ listeFermee = true; }
  refreshUI();
  // ui.js rebuilds the counters when a number changes: the « finis » button we opened from may be a new element
  if(opener && !document.contains(opener) && opener.dataset && opener.dataset.finis) opener = $('[data-finis]');
  if(opener && document.contains(opener) && !el.fiche.contains(opener) && opener.offsetParent !== null) opener.focus({preventScroll: true});
  opener = null;
}
const panelOpen = () => sel != null || planOuvert || tableauOuvert || finisOuvert || (filtreAttente && !listeFermee);
document.querySelectorAll('[data-fermer]').forEach((b) => b.addEventListener('click', fermer));
$('#listeAttente').addEventListener('click', (ev) => { const b = ev.target.closest('[data-id]'); if(b){ opener = el.bAttente; ouvrir(b.dataset.id); } });
/* Escape closes the card first; a second press is the scene's (the wait filter, the advanced view). While the dialog box
   of a talk is open it comes first: this handler yields to it. */
document.addEventListener('keydown', (ev) => {
  if(ev.key !== 'Escape' || ev.defaultPrevented || !panelOpen()) return;
  const d = document.getElementById('dialog');
  if(d && !d.hidden) return;
  ev.stopPropagation(); ev.preventDefault(); fermer();
}, true);

el.bAttente.addEventListener('click', () => {
  filtreAttente = !filtreAttente; listeFermee = false;
  el.bAttente.setAttribute('aria-pressed', String(filtreAttente));
  if(filtreAttente){ planOuvert = false; finisOuvert = false; tableauOuvert = false; }
  sigs.liste = '';
  refreshUI();
  if(filtreAttente && sel == null) focusHeading('#listeTitre');
});
el.bPlan.addEventListener('click', () => {
  planOuvert = !planOuvert; planTeamId = null;
  if(planOuvert){ finisOuvert = false; tableauOuvert = false; const t = missionTeam(); planTeamId = t ? t.id : null; if(sel != null){ sel = null; px().select(null); } }
  sigs.plan = '';
  refreshUI();
  if(planOuvert) focusHeading('#planTitre');
});
el.bAvancement.addEventListener('click', () => {
  tableauOuvert = !tableauOuvert;
  if(tableauOuvert){ planOuvert = false; finisOuvert = false; opener = el.bAvancement; if(sel != null){ sel = null; stopArmed = false; px().select(null); } }
  tabCle = '';
  refreshUI();
  if(tableauOuvert) focusHeading('#tabTitre');
});
/* the « finis » counter of the header (a button built by ui.js, found through its data attribute): opens or closes the list */
$('#compteur').addEventListener('click', (ev) => {
  const bf = ev.target.closest('[data-finis]'); if(!bf) return;
  finisOuvert = !finisOuvert;
  if(finisOuvert){
    planOuvert = false; tableauOuvert = false; opener = bf;
    if(sel != null){ sel = null; stopArmed = false; px().select(null); }
  }
  sigs.finis = '';
  refreshUI();
  if(finisOuvert) focusHeading('#finisTitre');
});
$('#listeFinis').addEventListener('click', (ev) => { const b = ev.target.closest('[data-id]'); if(b) openThread(b.dataset.id); });

/* ------------------------------------------------------------ actions */
async function post(path, body){
  let r;
  try{
    r = await fetch(path, {method: 'POST', headers: {'X-Bureau': '1', 'Content-Type': 'application/json'}, body: JSON.stringify(body || {})});
  }catch(err){ throw new Error('Le service Bureau ne répond pas.'); }
  if(!r.ok){
    let m = '';
    try{ const j = await r.json(); m = j && (j.error || j.message) || ''; }catch(err){ /* empty body */ }
    throw new Error(typeof m === 'string' && m ? m : 'Le service a refusé la demande (code ' + r.status + ').');
  }
  try{ return await r.json(); }catch(err){ return {}; }
}
async function busy(btn, fn){
  btn.disabled = true;
  try{ await fn(); }catch(err){ toast(err && err.message ? err.message : 'Action impossible.', true); }
  finally{ btn.disabled = false; }
}
/* Opens the Boite thread of an agent: the card buttons (btn given) and the dialog box of a talk (Pixel.onOpenThread). */
function openThread(id, btn){
  const a = AG.get(id), f = a ? null : finishedList().find((x) => x.id === id);   // a finished agent is no longer in the teams
  const who = a ? a.d : f;
  if(!who) return;
  const run = async () => { await post('/api/reveal', {threadId: id}); toast('Conversation de ' + (who.title || 'l’agent') + ' ouverte dans Boite.'); };
  if(btn) busy(btn, run);
  else run().catch((err) => toast(err && err.message ? err.message : 'Action impossible.', true));
}
$('#bConv').addEventListener('click', function(){ openThread(sel, this); });
$('#bRep').addEventListener('click', function(){ openThread(sel, this); });
/* « Suivre »: the camera follows the agent of the card (zoomed in) until a drag, a scroll or Escape; pressed again, it stops. */
function showFollow(){
  const b = $('#bSuivre'); if(!b) return;
  const on = sel != null && px().following && px().following() === sel;
  b.setAttribute('aria-pressed', String(on));
  b.textContent = on ? 'Ne plus suivre' : 'Suivre';
  // moved by hand to another floor (visual only): a way back to the floor Boite gives
  const place = $('#bPlace'), moved = sel != null && px().moved ? px().moved(sel) : null;
  if(place){ place.hidden = !moved; place.title = moved ? 'Il est au ' + (moved.title || '').replace(/^R/, 'r') + ' dans le bureau, Boite ne change pas.' : ''; }
}
$('#bPlace').addEventListener('click', function(){
  if(sel == null || !px().moveBack) return;
  if(px().moveBack(sel)) toast('Il retourne à sa place.');
  showFollow();
});
$('#bSuivre').addEventListener('click', function(){
  if(sel == null || !px().follow) return;
  if(px().following() === sel) px().follow(null);
  else if(!px().follow(sel)) toast('Cet agent n’est pas dans l’immeuble en ce moment.', true);
  showFollow();
});
let stopTimer = 0;
$('#bStop').addEventListener('click', function(){
  const a = AG.get(sel); if(!a) return;
  if(!stopArmed){
    stopArmed = true; this.textContent = 'Confirmer l’arrêt';
    clearTimeout(stopTimer); stopTimer = setTimeout(() => { stopArmed = false; this.textContent = 'Arrêter'; sigs.detail = ''; }, 3500);
    return;
  }
  clearTimeout(stopTimer); stopArmed = false; this.textContent = 'Arrêter';
  busy(this, async () => { await post('/api/stop', {threadId: a.d.id}); toast('Arrêt demandé pour ' + (a.d.title || 'l’agent') + '.'); await loadState(); });
});
$('#bValider').addEventListener('click', function(){
  const t = shownTeam(); if(!t) return;
  busy(this, async () => {
    await post('/api/missions/' + encodeURIComponent(t.mission.id) + '/validate', {});
    toast('Plan validé : le chef de projet est prévenu.');
    await loadState();
  });
});

/* ------------------------------------------------------------ state */
/* An archived conversation is gone from the state: the scene walks its agent out by the front door; we say it too. */
let archivesSeen = null;
function noteArchives(st){
  const list = st.archives || [];
  if(archivesSeen === null){ archivesSeen = new Set(list.map((n) => n.threadId + '|' + n.at)); return; }
  for(const n of [...list].reverse()){
    const key = n.threadId + '|' + n.at;
    if(archivesSeen.has(key)) continue;
    archivesSeen.add(key);
    toast((n.title || 'Sans titre') + ' part : conversation archivée (' + n.reason + ').');
  }
}
function applyState(st){
  STATE = st;
  noteArchives(st);
  indexAgents(st);
  showEmpty((st.teams || []).length ? null : st.core === 'connected' ? 'aucune' : 'attente');
  px().state(st);
  refreshUI();
}

/* ------------------------------------------------------------ scene hooks */
px().onAgentClick = (id) => { if(AG.has(id)) ouvrir(id); };
px().onFollow = () => showFollow();
px().onMove = () => showFollow();
px().onOpenThread = (id) => openThread(id);
px().onFloorChange = (pid) => {
  floorKey = pid == null ? null : String(pid);
  // the plan opened from the board of the requests stays on its team when the view reaches its floor
  const pt = planTeamId && STATE ? STATE.teams.find((x) => x.id === planTeamId) : null;
  if(!pt || (pt.projectId || '') !== floorKey) planTeamId = null;
  refreshHeader(); if(planOuvert) refreshUI();
};
px().onAvancement = () => { sigs.plan = ''; tabCle = ''; refreshUI(); };

/* ------------------------------------------------------------ edge pills */
/* A pill on the edge of the scene for each waiting agent the view does not show (Pixel.offView), 6 at most; a click opens its card. */
const BORDS = {};
const FLECHE = {up: 'M12 19V5M5 12l7-7 7 7', down: 'M12 5v14M19 12l-7 7-7-7', left: 'M19 12H5M12 19l-7-7 7-7', right: 'M5 12h14M12 5l7 7-7 7'};
let bordsSig = '';
function renderBords(){
  const zone = $('#zone');
  if(!zone || !px().offView) return;
  const list = px().offView().slice(0, 6);
  const sig = list.map((o) => o.id + ' ' + o.dir).join('|');
  if(sig === bordsSig) return;
  bordsSig = sig;
  for(const d in FLECHE){
    if(!BORDS[d]){ BORDS[d] = document.createElement('div'); BORDS[d].className = 'bord ' + d; zone.appendChild(BORDS[d]); }
    BORDS[d].textContent = '';
  }
  for(const o of list){
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="' + FLECHE[o.dir] + '"/></svg>';
    const t = document.createElement('span'); t.textContent = (o.name || 'Sans titre') + ' attend';
    const s = document.createElement('small'); s.textContent = o.floor;
    b.append(t, s);
    b.addEventListener('click', () => { px().select(o.id); if(AG.has(o.id)) ouvrir(o.id); });
    BORDS[o.dir].appendChild(b);
  }
}
setInterval(renderBords, 300);

/* ------------------------------------------------------------ service link */
let es = null, backoff = 1000;
function setDown(v){ if(svcDown !== v){ svcDown = v; refreshBanner(); if(!STATE) showEmpty('attente'); } }
async function loadState(){
  try{
    const r = await fetch('/api/state', {cache: 'no-store'});
    if(!r.ok) throw new Error('state');
    const st = await r.json();
    setDown(false); applyState(st);
  }catch(err){ setDown(true); }
}
function connect(){
  try{ es = new EventSource('/api/events'); }catch(err){ setDown(true); setTimeout(connect, backoff); return; }
  es.addEventListener('open', () => { backoff = 1000; setDown(false); });
  es.addEventListener('state', (ev) => { let st; try{ st = JSON.parse(ev.data); }catch(err){ return; } setDown(false); applyState(st); });
  es.addEventListener('error', () => {
    setDown(true);
    if(es && es.readyState === 2){
      es.close(); es = null;
      setTimeout(() => { connect(); loadState(); }, backoff);
      backoff = Math.min(backoff * 2, 10000);
    }
  });
}
setInterval(() => {
  document.querySelectorAll('[data-since]').forEach((n) => {
    const t0 = Number(n.dataset.since);
    n.textContent = n.dataset.ilya ? ilya(t0) : fmtSince(Date.now() - t0);
  });
}, 5000);
setInterval(() => { if(!es || es.readyState !== 1) loadState(); }, 15000);

showEmpty('attente');
loadState();
connect();
})();
