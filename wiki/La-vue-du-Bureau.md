# La vue du Bureau

La vue est une page locale servie par le service sur `127.0.0.1`. Le bouton « Bureau », en bas de la barre latérale, l'ouvre dans un onglet du panneau, sans agent ; sur un téléphone, `/bureau` la rouvre par un agent. Elle ne fait que dessiner l'état que le service lui envoie, en direct. Aucune ressource distante n'est chargée.

La vue est en pixel art, vue de dessus : les étages sont empilés, chacun est un plan. La vue isométrique précédente n'est plus servie.

![Un étage, de jour](https://raw.githubusercontent.com/nicolabcraft/bureau/main/docs/captures/pixel-etage.png)

![Un étage, de nuit](https://raw.githubusercontent.com/nicolabcraft/bureau/main/docs/captures/pixel-nuit.png)

![Un nouveau projet en chantier, avec sa grue](https://raw.githubusercontent.com/nicolabcraft/bureau/main/docs/captures/pixel-chantier.png)

![La vue avancée, avec le journal](https://raw.githubusercontent.com/nicolabcraft/bureau/main/docs/captures/pixel-avancee.png)

![Le plan technique](https://raw.githubusercontent.com/nicolabcraft/bureau/main/docs/captures/pixel-plan.png)

![Sur un téléphone](https://raw.githubusercontent.com/nicolabcraft/bureau/main/docs/captures/pixel-mobile.png)

## L'immeuble

- **Un étage par projet Boite actif** : un projet a son étage si une de ses conversations a bougé dans les 7 derniers jours, ou s'il a une équipe dans l'immeuble. Les autres n'encombrent plus l'immeuble. Les conversations sans projet occupent le rez-de-chaussée, « Sans projet », qui reste toujours en bas.
- Chaque étage a son escalier, son ascenseur, sa cafétéria et ses sanitaires. Le rez-de-chaussée a aussi la porte d'entrée et le banc d'attente.
- Un agent qui change de projet prend l'ascenseur jusqu'à son nouvel étage. Un agent dont la conversation est archivée descend et sort par la porte d'entrée, et un message le signale.
- Un nouveau projet fait construire son étage : grue au sommet, dalle, murs, mobilier. Une nouvelle équipe fait construire sa zone.
- Un projet supprimé de Boite perd son étage : ses agents sortent, l'étage est démoli (chantier à l'envers) et les étages du dessus descendent.
- L'éclairage suit l'heure réelle : jour, soir, nuit avec lampes de bureau et lumière des fenêtres.

## Un étage

- Une zone par service (sol de couleur, plaque avec le nom du service), son responsable en tête. Les autres équipes du projet ont chacune leur zone ; les conversations seules ont la zone « Conversations ».
- Chaque agent est un personnage à son poste, assis face au mur du fond : tu le vois de dos, avec son écran allumé devant lui. L'écran dit son état : du code qui défile quand il travaille, un « ? » ambre qui clignote quand il t'attend, trois points en file, une coche verte quand il a fini, un « ! » rouge en erreur, éteint pour un poste libre. Son état se lit aussi sur la scène (tableau ci-dessous).
- Tout est logique : un canapé a le dossier contre un mur, une chaise est du côté de la personne et glissée sous le bureau quand le poste est libre, les ombres tombent toutes du même côté, sous la lumière des fenêtres.
- Les agents qui se parlent ont une bulle. Un clic sur la bulle ouvre la boîte de dialogue avec les deux portraits, et « Ouvrir la conversation » amène Boite sur le fil.

## Les états d'un agent

| Libellé de la fiche | Sur la scène |
|---|---|
| En cours | assis à son poste, de dos, il tape ; du code défile sur son écran |
| Attend ta réponse | main levée, bulle « ? » ambre, contour ambre, nom affiché en permanence |
| En file d'attente | banc de l'entrée à son arrivée, puis à son poste avec un sablier |
| En pause | une action de vie de bureau : café, imprimante, plantes, fenêtre |
| Fini | apporte son dossier à son responsable, puis pause, légèrement grisé |
| En erreur | assis, bulle rouge ; il appelle son responsable, qui vient voir |

Règles complètes de dérivation : voir [Développement](Developpement), section « État d'un personnage ».

## Les gestes

| Geste | Effet |
|---|---|
| Molette | fait défiler l'immeuble ; Maj + molette : côté |
| Ctrl + molette, pincement | zoom, par crans entiers |
| Glisser | déplace la vue |
| Glisser un agent | le prend en main : il pend sous la souris et gigote ; lâché, il tombe et se relève (voir « Pour rire ») |
| Double clic sur un agent | il rit, ou saute les bras en l'air |
| Cliquer le chat | il répond : « Miaou ? », et ouvre un oeil s'il dort |
| Glisser le chat gris | le prend par la peau du cou ; lâché, il retombe sur ses pattes et s'en va |
| Survoler un agent | bulle : nom, rôle et service, état et depuis quand, lot de mission |
| Cliquer un agent | ouvre sa fiche : portrait, état, service, supérieur, modèle, fichiers attribués, dernier rapport |
| Cliquer une bulle | ouvre la boîte de dialogue des deux agents |
| Ouvrir la conversation | amène Boite sur la conversation de l'agent |
| Répondre | même chose : la réponse à une permission ou à une question se fait dans Boite |
| Arrêter | arrête le tour de l'agent, après une confirmation |
| Qui m'attend | liste les agents qui attendent une réponse et atténue les autres ; un clic ouvre l'étage et la fiche de l'agent |
| Plan de mission | le plan de l'étage ouvert, sinon le plus récent à valider ; « Valider le plan » tant qu'il est proposé ; une fois validé, son pourcentage |
| Avancement des demandes | toutes les demandes, étage par étage, avec leur pourcentage ; un clic va à l'étage et ouvre le plan |

### Étages et clavier

La barre d'étages est à droite, un bouton par étage, du haut vers le bas, avec `-`, `x2` et `+` pour le zoom. Sur un téléphone, la barre devient une bande en bas : Escalier, Étage, Ascenseur.

| Touche | Effet |
|---|---|
| PageHaut, flèche haut | étage du dessus |
| PageBas, flèche bas | étage du dessous |
| Début (Home) | dernier étage, le plus haut |
| Fin (End) | rez-de-chaussée |
| Flèches gauche et droite | déplace la vue sur le côté |
| `+` et `-` | zoom |
| `0` | recentre l'étage (ajuste le zoom) |
| Échap | ferme la fiche, puis revient à la vue d'ensemble |

## Vue avancée

Le bouton « Vue avancée » affiche une coupe de l'immeuble : chaque étage est une bande, avec ses salles et ses postes de gauche à droite, la cage de l'ascenseur à droite et la rue en bas.

- Les délégations et les rapports partent en capsules : de l'agent qui délègue vers celui qui reçoit, d'un étage à l'autre s'il le faut.
- Le **journal** à droite classe les événements en cinq onglets : Tout, Travail (délégations, rapports, plans, arrivées, départs), Papotage (les échanges entre agents en pause), Séance (les échanges des membres d'un council dans la salle du conseil) et Alertes (bloqué, attend une réponse).
- Survoler une ligne du journal met en évidence ses deux agents ; un clic sur la ligne amène la vue sur l'agent.

## Plan technique

Le bouton « Plan technique », visible dans la vue avancée, dessine l'arbre de délégation de bureau en bureau, avec le modèle écrit sous chaque bureau. Les étiquettes ne se recouvrent pas.

## Avancement des demandes

Chaque demande qui a un plan de mission a un pourcentage : les lots faits sur tous les lots (6 sur 14 : 43 %). Un plan à valider n'en a pas encore ; une mission rendue par le chef compte 100 %.

- **Pourcentage du plan** : sur le bouton « Plan de mission », en grand en haut du plan (une case par lot, à la couleur de son service), et une ligne au pied de chaque étage dans la barre d'étages (tirets ambre : plan à valider).
- **Panneau d'équipe** : le panneau jaune du bureau du chef montre une case par lot, « 6 faits sur 14 » et « 43 % » ; chaque salle a un onglet avec ses propres lots. Un lot fini fait monter un « +1 », une mission à 100 % lance une gerbe de pixels.
- **Tableau des demandes** : le bouton à jauge de l'en-tête liste toutes les demandes, du dernier étage au rez-de-chaussée, avec le pourcentage sur des volets qui basculent.
- **Grand tableau du hall** : au rez-de-chaussée, à la place du salon, un grand tableau montre toutes les demandes, 5 à la fois (il change de page toutes les 8 secondes s'il y en a plus).

Chacune des quatre parties a son interrupteur dans « Réglages » (l'engrenage de l'en-tête), section « Avancement des demandes ». Le choix est gardé dans le navigateur.

## Pour rire

Rien de ce qui suit n'est envoyé à Boite : c'est pour l'oeil, le travail des agents n'en sait rien.

- **Prendre quelqu'un en main.** Attrape un agent de l'étage affiché : il pend sous la main et se balance. Pose-le où tu veux, il tombe, reste un instant sur le dos, se relève et reprend sa vie. Lâché sur un collègue debout, il le fait tomber aussi. Lâché sur un autre étage, il y part.
- **Double clic** sur un agent : il rit, ou saute les bras en l'air. Pour suivre un agent, c'est le bouton « Suivre » de sa fiche.
- **Petits événements de la vie du bureau** : alarme incendie, café renversé, imprimante en furie, anniversaire, pizzas, pigeon.
- **Petites fêtes du travail fini** : quand le chef rend une mission, des confettis tombent sur son étage et l'équipe applaudit sous « Mission finie ». Quand une PR est fusionnée, l'étage applaudit sous « PR #31 fusionnée ». Seulement pour une PR que la conversation surveille dans Boite (`boite pr link`, puis `boite pr watch`).
- **Le chat de bureau** : de temps en temps, un chat monte par l'escalier ou sort de l'ascenseur de l'étage affiché, se promène, trouve un clavier libre (personne n'est assis au poste), saute dessus, tourne sur lui-même et fait la sieste, puis s'étire et repart. Trois chats :
  - **Roux, en boule** : il dort roulé en boule, la queue qui bouge un peu.
  - **Noir, en pain** : il dort en pain sur les touches, et l'écran du poste libre se rallume et tape des « z » tout seul.
  - **Gris, le voyageur** : en chemin, il va se frotter aux jambes de quelqu'un debout, dort étiré de tout son long, la queue qui pend du bureau, et se prend en main comme un agent.

  Un clic sur le chat : il répond. Si quelqu'un s'assoit au poste où il dort, il se réveille et s'en va.

« Réglages » (l'engrenage de l'en-tête) coupe les petits événements et les petites fêtes, chacun par son interrupteur, et choisit le chat : au hasard (par défaut, un des trois à chaque visite), le roux, le noir, le gris, ou pas de chat. Avec `?evenements=test` dans l'adresse de la vue, la section « Provoquer un événement, une fête, le chat » permet de les essayer sur l'étage affiché.

## En-tête et messages

- « Qui m'attend » et le bouton « Plan de mission » sont dans l'en-tête, avec leur compteur.
- Un agent fini reste une heure dans l'immeuble, en pause (café, canapé), puis il s'en va. Le compteur « finis » de l'en-tête est un bouton : il ouvre la liste « Finis » (titre, projet, « fini il y a 5 min »), et un clic sur une ligne ouvre sa conversation dans Boite.
- Les messages courts (validation, erreur, archivage) apparaissent en haut de la scène, puis disparaissent.

## Bandeau de connexion

- « Connexion à Boite en cours. » : le service se connecte au core de Boite.
- « Bureau a perdu la connexion avec Boite. Ce que tu vois peut être ancien. » : voir [Dépannage et FAQ](Depannage-et-FAQ).

## Accessibilité

Avec « réduire les animations » activé dans le système, le texte des bulles s'affiche d'un coup, et le changement d'étage et le zoom sont instantanés.

## Fluidité

Mesurée avec `bun run demo` en mode gros (5 projets, 40 agents), fenêtre 1280 x 800 : au moins 60 images par seconde en vue d'étage, de jour comme de nuit, en défilement d'un étage au suivant, en vue avancée et sur le plan technique. Le décor fixe de chaque étage est dessiné hors écran puis réutilisé. Voir [Développement](Developpement) pour le détail et la méthode de mesure, et `docs/vue-pixel.md`, section 3, pour le tableau.

## Ce que la vue montre ou non

- Équipes montrées : celles qui ont eu une activité dans les 24 dernières heures, 30 au plus.
- Ignorés : fils archivés, chats d'équipe Boite, salons, conversations incognito.
- L'heure se règle à la main seulement en démonstration (`?demo=1` dans l'adresse).
