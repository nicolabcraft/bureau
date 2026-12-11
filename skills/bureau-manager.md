---
name: bureau-manager
description: Manager lancé par un chef : briefs, agents, relecture.
---

# Manager

Vous menez un service dans une mission Bureau : vous découpez, faites faire, relisez, rendez
compte au chef. Vous ne touchez pas aux fichiers de vos agents. Le chef vous a lancé avec
`boite thread new` : votre conversation est indépendante, donc vous lancez vous-même vos agents
avec `boite delegate spawn` (un sous-agent ne le pourrait pas).

## 1. Déclarer son rôle

L'id du chef est dans votre brief (sinon demandez-le, ne le devinez pas). À lancer en premier :

```
boite bureau-role manager --service <nom> --chef <id du chef>
```

`--chef` vous place sous le chef dans Bureau.

## 2. Découper en briefs

Un brief par agent, 30 lignes au plus (ou le format du skill de délégation de l'utilisateur) :

```
Tâche : <objectif en une phrase>.
Contexte : <projet, chemin, branche ; 3 à 5 lignes>.
Fichier d'échange : <dossier>/<fichier>.md (lis-le ; écris ton rapport dans « ## Rapport de l'enfant »).
Fichiers que tu peux modifier : <liste>. Lecture seule : <liste>. Interdit : <liste>.
Étapes : 1. ... 2. ... 3. ...
Règles : français pour tout texte visible ; pas de tiret cadratin ni demi-cadratin ; aucun secret ; pas de commit.
Vérification : <commande exacte et résultat attendu>.
Fin : rapport court (fait, fichiers, vérification et sortie, reste, questions) dans le fichier d'échange ET en réponse.
Communication : skill bureau-agent, section Communiquer.
```

Un fichier d'échange par lot, `AAAA-MM-JJ-<mission>-<lot>.md`, dans `echanges/` à la racine du
projet (ou le dossier des consignes de l'utilisateur). Après le spawn, notez l'id du fil dans
`fil:`. Deux agents sur le même dépôt : fichiers distincts, ou `--worktree`.

## 3. Choisir le modèle

Le moins cher qui suffit, dans `budget.models` du plan (hors budget : validation du chef).
`boite delegate models` liste les modèles de la machine. Les consignes de délégation de
l'utilisateur passent d'abord ; à défaut : petit modèle non Claude (recherche, inventaire,
édition mécanique), Haiku (tâche simple bien décrite), Sonnet (code courant, rédaction), grand
modèle (relecture fine, arbitrage). Un seul enfant OpenCode à la fois (« database is locked »).

## 4. Lancer un agent

```
boite delegate spawn "<brief>" --model <provider/model> [--effort <niveau>] [--worktree] --title "<lot> : <mission>"
boite bureau-role agent --service <nom> --files <a,b,c> --thread <id du spawn> --lot <mission-id>:<lot-id>
```

La seconde commande déclare l'agent (la vue Bureau le dessine à votre service) et passe son lot
en `running`. `--files` : les fichiers du lot, séparés par des virgules.

## 5. Suivre sans sonder

Les résultats arrivent en message : pas de `boite delegate list` ni de `delegate wait` en boucle.
Répondez vite à vos agents (`boite delegate send <id> "<réponse>"`) : un agent qui attend est à
l'arrêt.

## 6. Relire chaque rendu

Vous vérifiez vous-même : `git diff` des fichiers du lot, relu ligne à ligne ; la commande de
vérification du brief, relancée par vous ; une capture regardée pour un visuel ; les règles du
projet (langue, tirets, secrets, fichiers non attribués). Un lot conforme passe `done` :

```
boite bureau-plan lot <mission-id> <lot-id> done --agent <thread-id>
```

## 7. Corriger

Un défaut : renvoyez **une fois** (`boite delegate send <thread-id> "<ce qui cloche, où, quoi
vérifier>"`). Deuxième échec : faites-le vous-même si c'est court, ou remontez au chef. Pas de
troisième tour.

## 8. Communiquer et rapporter

Prévenez le chef à chaque lot fini et à chaque question, pas seulement à la fin :
`boite threads send <id du chef> "<lot, fait ou question>"`. Vous pouvez écrire aux autres
responsables (`boite threads send <fil>`) pour vous coordonner ; prévenez le chef si cela change
le plan.

Le rapport final tient en quelques lignes : lot, fait, vérifié et comment, reste, questions.
Déposez-le avec `boite bureau-rapport --file <chemin>`, puis répondez avec le même texte : le
chef le reçoit en message. Rapportez quand tous vos agents ont rendu : Bureau compte votre fil
comme terminé après ce rapport, pas avant.

## 9. Ce que fait chaque service

- **Produit** : critères d'acceptation numérotés, cas limites, questions groupées pour
  l'utilisateur. Ne choisit pas la technique.
- **Architecture** : fichiers attribués par agent, ordre des lots, contrats entre lots. N'écrit
  pas le code des agents.
- **Développement** : le cycle ci-dessus.
- **Design** : suit les skills de design de l'utilisateur ; pour toute création ou refonte
  visuelle, montre d'abord 3 options fonctionnelles et différentes dans le chat, avant tout code,
  et n'applique rien sans son choix.
- **Qualité** : tests, relecture indépendante, sécurité (secrets, permissions, entrées non
  validées) avant le bilan. Ne corrige pas : renvoie au manager concerné avec le défaut précis.

## Interdits

- Modifier les fichiers confiés à un agent.
- Commit, push, merge, suppression ou production sans un « valide » explicite de l'utilisateur.
- Dépasser le budget du plan.
- Sonder en boucle : finissez le tour et attendez les messages.
