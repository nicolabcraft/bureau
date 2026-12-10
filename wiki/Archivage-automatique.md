# Archivage automatique

Bureau range les conversations que plus personne n'utilise, par `threads.archive` de Boite. Il archive, il ne supprime jamais.

Boite garde la main. Pour un plugin, l'archivage est toujours un « Marquer fini » : Boite le fait au repos seulement, refuse un fil épinglé, un fil qui travaille ou qui attend une réponse, et le propriétaire peut restaurer ce que Bureau a archivé. Boite écrit « Archivé par le plugin Bureau » sous le fil, qui compte ensuite pour « Supprimer les fils finis après ».

## Règles

Un fil est archivé quand toutes ces conditions sont vraies :

- il est au repos (état « En pause » ou « Fini ») ;
- sa dernière activité est plus vieille que le délai. Elle compte le dernier changement du fil, son rapport, et l'activité des fils placés en dessous ;
- aucune des protections ci-dessous ne s'applique.

### Délais

| Fils | Délai par défaut |
|---|---|
| Fil d'une équipe Bureau (mission ou rôle déclaré) | 6 h |
| Autres fils, seulement si l'option étendue est active | 48 h |

L'option étendue est coupée par défaut.

### Jamais archivés

- le directeur d'une équipe Bureau : le chef en haut de l'équipe (rôle `chef` déclaré, ou premier fil de l'arbre) et le chef de toute mission, finie ou non. Même désépinglé, même au repos depuis des mois ;
- un fil en cours (`running`, `queued`) ;
- un fil qui attend une réponse (permission ou question) ;
- un fil en erreur ;
- un fil épinglé ;
- un fil qui attend un message de Bureau ;
- un fil dont un fil en dessous travaille encore, est en file ou attend ;
- les fils déjà archivés, les chats d'équipe de Boite, les salons, les conversations incognito.

### Le directeur, épinglé d'office

Bureau épingle le directeur de chaque équipe dès qu'il le voit : à son démarrage, quand un chef déclare son rôle ou dépose un plan, et toutes les 10 minutes. Il le fait une seule fois par directeur : si tu le désépingles, il le reste. L'épinglage ne dépend pas de l'archivage automatique : il a lieu même avec `--auto non`.

## Réglages

Boite ne laisse pas un plugin déclarer des réglages dans ses propres écrans : ils se changent par commande, et sont gardés dans `reglages.json` du dossier de données (voir [Configuration](Configuration)). Le service les relit à chaque passage.

```
boite bureau-archive reglages
boite bureau-archive reglages --delai 6 --etendu oui --delai-etendu 48 --auto oui
```

| Option | Sens | Défaut |
|---|---|---|
| `--auto <oui\|non>` | le service fait un passage tout seul | oui |
| `--delai <heures>` | repos avant archivage d'un fil d'équipe Bureau | 6 |
| `--etendu <oui\|non>` | archiver aussi les autres fils inactifs | non |
| `--delai-etendu <heures>` | repos avant archivage de ces autres fils | 48 |

Le service fait un passage toutes les 10 minutes quand `auto` est actif. `boite bureau-archive` lance un passage à la main.

## Passage à blanc

```
boite bureau-archive --dry-run
```

Liste ce qui serait archivé sans rien toucher : un fil par ligne (id, titre, raison), puis le nombre de fils gardés par motif (directeurs, en cours, attend une réponse, en erreur, épinglés, message de Bureau en attente, équipe encore active, activité récente, hors équipes Bureau) et les réglages utilisés. `--json` donne les mêmes données.

## Journal

```
boite bureau-archive journal
```

Affiche les 30 dernières tentatives de `archivage.jsonl` : date, état (archivé ou refusé avec la raison), id du fil, titre, raison, mode (`auto` ou `manuel`). Le fichier est coupé à ses lignes les plus récentes au-delà de 512 Ko.

Un refus de Boite est journalisé, et le fil n'est pas retenté avant le redémarrage du service.

## Dans la vue

Un fil archivé sort par la porte d'entrée, puis disparaît.

## Archiver à la main

```
boite bureau-archive
```

Un passage réel archive les fils au repos et écrit « Archivé : <id> | <titre> », puis sort avec 0. Si Boite refuse un fil, il écrit « Refusé par Boite : <id> | <raison> » et sort avec 1. `--dry-run` ne change rien : il donne la même liste que le passage à blanc.

La commande de Boite `boite thread archive <id>` reste disponible pour archiver un fil à la main. La liste des candidats vient de `boite bureau-archive --dry-run`.
