# Installation

Bureau est un plugin Boite au manifeste schema 2, avec le runtime `bun`. Il s'installe depuis l'adresse de son dépôt git.

## Avant de commencer

- Boite installé, avec la gestion des plugins (Réglages > Plugins).
- Rien d'autre côté utilisateur : le plugin n'ouvre aucune ressource distante.

Bun n'est nécessaire que pour travailler sur le code (voir [Développement](Developpement)).

## Étapes

1. Ouvrir Réglages > Plugins > Ajouter depuis une URL git.
2. Coller `https://github.com/nicolabcraft/bureau` et valider.
3. Accepter les permissions demandées (voir plus bas).
4. Démarrer le service Bureau dans la même page de réglages.

Ensuite, cliquer sur le bouton « Bureau » en bas de la barre latérale : la vue s'ouvre dans un onglet du panneau, sans agent. À défaut, `/bureau` dans une conversation la rouvre par un agent.

## Permissions demandées

| Permission | Pourquoi |
|---|---|
| `threads.read` | lister les conversations et suivre leurs changements pour dessiner l'immeuble |
| `threads.write` | prévenir le chef quand le plan est validé dans la vue (`turns.start`), arrêter le tour d'un agent (`turns.stop`), archiver les fils au repos (`threads.archive`), épingler le directeur de chaque équipe (`threads.pin`) |
| `ui.reveal` | le bouton « Ouvrir la conversation » amène Boite sur le bon fil |
| `ui` | le bouton Bureau et l'entrée de palette ouvrent la vue sans agent ; Boite la demande en rouge à l'installation, car le script tourne dans sa fenêtre |

Aucune autre permission : l'archivage passe par `threads.archive`, déjà couvert par `threads.write` (voir [Archivage automatique](Archivage-automatique)).

## Vérifier que ça marche

Dans un terminal ou une conversation de Boite :

```
boite bureau
```

La commande affiche l'adresse de la vue, par exemple `http://127.0.0.1:47317/`, et la ligne `boite browse <adresse>` pour l'ouvrir. Le plus simple : le bouton Bureau en bas de la barre latérale. Si le service ne tourne pas, la commande le dit et indique Réglages > Plugins > Bureau > Démarrer.

## Mise à jour et suppression

Elles passent par la même page Réglages > Plugins. Les fichiers de données de Bureau (registre des rôles, réglages, journal) sont dans le dossier privé du plugin : voir [Configuration](Configuration).

## Un problème ?

Voir [Dépannage et FAQ](Depannage-et-FAQ).
