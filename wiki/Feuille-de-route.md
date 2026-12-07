# Feuille de route

Ce qui existe est décrit dans les autres pages. Cette page ne liste que ce qui est **prévu** : rien ici n'est livré, et les dates ne sont pas fixées.

## Prévu : demandes à Boite

Rien pour l'instant. Les deux manques de Boite que Bureau contournait sont couverts : `threads.archive` est ouvert aux plugins qui ont `threads.write`, et `provides.ui` (permission `ui`) laisse un plugin charger un script dans la fenêtre de Boite. Bureau s'en sert pour l'[archivage réel](Archivage-automatique) et le bouton qui ouvre la vue sans agent.

## Limites connues

- Répondre à une permission se fait dans la conversation : le plugin n'a pas le droit de répondre à la place de l'utilisateur.
- Les réglages de l'archivage se changent par commande, pas dans un écran de Boite.
- La vue immeuble n'a pas été mesurée sur un téléphone ni sur un poste modeste : la fluidité annoncée vaut pour un poste de bureau courant.

## Proposer une idée

Ouvrir un [ticket](https://github.com/nicolabcraft/bureau/issues/new/choose). Voir aussi [Développement](Developpement) pour contribuer.
