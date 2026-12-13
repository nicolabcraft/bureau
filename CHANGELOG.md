# Journal des versions

Chaque version publiée sur GitHub reprend sa section de ce fichier, suivie du tuto d'installation complet.

## 0.9.0

### Les bulles restent collées à leur personne
- Une bulle reste à quelques pixels de celui qui parle, au-dessus, en dessous ou à côté de sa tête, quitte à passer sur le nom d'une salle. Avant, quand la place manquait, elle pouvait flotter très loin.
- Sans aucune place près de la personne, la bulle ne s'affiche pas un instant : la réplique reste dans la boîte de dialogue. Même règle dans la vue avancée.

### Discussions à plusieurs
- Les gens discutent maintenant à trois ou à quatre : en pause au même endroit, quand un voisin se joint à une visite, ou à trois entre postes voisins.
- 25 nouveaux échanges écrits pour trois ou quatre personnes.
- Jusqu'à quatre discussions en même temps dans l'immeuble, deux par étage. Un vrai événement passe toujours avant un bavardage.

## 0.8.0

### Les gens discutent plus souvent
- Quelqu'un en pause qui n'a personne à côté va voir un collègue libre de son étage, en pause ou assis à son poste, et bavarde avec lui.
- Deux voisins de bureau échangent deux ou trois répliques sans se lever, environ toutes les 25 à 60 secondes par étage, même en plein travail : ils se remettent à taper après.
- Chacun peut rebavarder après 25 secondes au lieu de 40. Un vrai événement (délégation, rapport...) passe toujours avant un bavardage.

### Ouvrir la vue dans le navigateur
- « Réglages » se termine par « Ouvrir dans le navigateur » : l'adresse de la vue et un bouton « Copier ». Colle-la dans Chrome ou Edge pour avoir la vue en grand. Hors de Boite, un lien l'ouvre directement dans un nouvel onglet.

## 0.7.0

### Petites fêtes du travail fini
- Quand le chef rend une mission, des confettis tombent sur son étage, l'équipe applaudit et le chef lève les bras sous « Mission finie ».
- Quand une PR est fusionnée, l'étage de la conversation qui la surveillait applaudit sous « PR #31 fusionnée ». Il faut que la conversation surveille la PR dans Boite (`boite pr link` puis `boite pr watch`) : Bureau voit la surveillance finir et lit la PR fusionnée.
- Aucun effet sur le travail. « Réglages » a l'interrupteur « Petites fêtes du travail fini », allumé par défaut ; avec `?evenements=test`, deux boutons pour les essayer.

### Plus de jeu en prenant quelqu'un en main
- Lâché sur un collègue debout, il le fait tomber aussi : le collègue est poussé, tombe, crie « Aïe ! » et se relève.
- Un double clic (ou double toucher) sur quelqu'un le fait rire, ou sauter les bras en l'air. Le double clic ne suit plus la personne : le bouton « Suivre » de la fiche le fait toujours.

### Un chat de bureau
- De temps en temps, un chat entre par l'escalier ou l'ascenseur de l'étage affiché, se promène, trouve un clavier libre, saute dessus, tourne sur lui-même et fait la sieste, puis s'étire et repart.
- Trois chats : le roux dort en boule ; le noir dort en pain et l'écran du poste libre tape des « z » tout seul ; le gris, le voyageur, se frotte en chemin aux jambes de quelqu'un debout, dort étiré, la queue qui pend du bureau, et se prend en main comme un agent : il retombe sur ses pattes.
- Un clic sur le chat : il répond (« Miaou ? », « Miaou ! », « Rrrr... »). Quelqu'un s'assoit au poste où il dort : il se réveille et s'en va.
- « Réglages » a le choix « Chat de bureau » : au hasard (par défaut), roux, noir, gris ou pas de chat, chacun avec sa vignette ; avec `?evenements=test`, « Faire venir le chat ». Aucun effet sur le travail.

### Corrections
- La personne qu'on tient passe devant les noms des postes, et les bulles « Aïe ! », « Ha ha ! » aussi.
- Les étincelles de frappe partent du clavier, à côté de la tête, et plus du dos de la personne.

## 0.6.0

### Avancement des demandes
- Chaque demande qui a un plan de mission a son pourcentage : les lots faits sur tous les lots (6 sur 14 : 43 %). Un plan à valider n'en a pas encore, une mission rendue compte 100 %.
- Pourcentage du plan : « 43 % » sur le bouton « Plan de mission » ; le plan s'ouvre sur un grand nombre, « 6 lots faits sur 14 », « 3 en cours, 5 à faire » et une case par lot à la couleur de son service ; une ligne au pied de chaque étage dans la barre d'étages (tirets ambre pour un plan à valider).
- Panneau d'équipe : le panneau jaune du bureau du chef montre une case par lot, « 6 faits sur 14 » et le pourcentage ; chaque salle a un onglet avec ses lots. Un lot fini fait monter un « +1 » au-dessus de sa salle, une mission à 100 % lance une gerbe de pixels.
- Tableau des demandes : un bouton à jauge dans l'en-tête liste toutes les demandes, étage par étage, le pourcentage sur des volets qui basculent ; un clic va à l'étage et ouvre son plan.
- Grand tableau du hall : au rez-de-chaussée, un grand tableau sur pieds remplace le salon et montre toutes les demandes, 5 à la fois, avec une page toutes les 8 secondes s'il y en a plus.
- « Réglages » a une section « Avancement des demandes » : un interrupteur par partie, tout affiché par défaut, le choix gardé dans le navigateur.
- La démo a quatre missions : une qui avance jusqu'à 100 %, une à moitié faite, une à valider, une qui démarre.

### Équipes qui se parlent
- Les skills portent une règle « Communiquer » : l'agent prévient son manager à chaque tâche finie et à chaque question, le manager prévient le chef de même, sans attendre le rapport final. Agents entre eux et managers entre eux peuvent s'écrire pour s'entraider ; tout accord qui change un fichier, une interface ou le plan remonte au supérieur.

### Moins de tokens
- Le texte que Bureau ajoute à chaque conversation de Boite passe de 3 027 à 1 406 caractères. Les skills sont plus courts : agent 1 540 caractères au lieu de 3 339, chef 4 941 au lieu de 6 628, manager 5 027 au lieu de 6 084.
- `boite bureau-mission` donne l'avancement de la mission (« 6 lots faits sur 14 (43 %), 3 en cours, 5 à faire ») et ne liste plus que les agents au travail et les lots pas faits ; `--tout` montre tout.
- `boite bureau-role agent --thread <id> --lot <mission>:<lot>` déclare l'agent et passe son lot en cours en un seul appel.

## 0.5.0

### Prendre quelqu'un en main
- Attrape une personne de l'étage affiché, à la souris ou au doigt : elle pend sous la main, se balance au rythme de tes gestes et gigote des bras et des jambes, avec parfois une bulle (« Pose-moi ! », « Waouh ! »).
- Pose-la où tu veux sur l'étage, même dans la pièce où elle était : elle tombe, s'écrase un peu, reste un instant sur le dos avec des étoiles, se relève et se secoue, puis reprend sa vie depuis là. Lâchée sur un autre étage, elle y part comme avant.
- Rien n'est envoyé à Boite : c'est pour l'oeil.

### Petits événements de la vie du bureau
- De temps en temps, sur l'étage affiché : alarme incendie (quelqu'un d'énervé brûle des papiers dans une corbeille, tout l'étage évacue sur le trottoir, l'agent de nettoyage éteint avec un extincteur, puis chacun remonte à sa place), café renversé (serpillière), imprimante qui crache ses feuilles, anniversaire à la cafétéria, livraison de pizzas, pigeon sur le rebord d'une fenêtre.
- Aucun effet sur le travail : seules les personnes au repos y participent, et un vrai changement d'état passe toujours devant.
- Nouveau bouton « Réglages » dans l'en-tête : l'interrupteur « Petits événements de la vie du bureau » les coupe. Le choix est gardé dans le navigateur.
- En largeur moyenne, les boutons à icône de l'en-tête n'affichent plus que leur icône : les compteurs restent entiers.

### Une vue logique, avec du volume
- Les agents sont assis face au mur du fond, vus de dos, devant leur écran allumé : l'écran montre l'état (code qui défile, « ? » qui clignote, trois points, coche, « ! »). Avant, l'écran tournait le dos à la personne.
- Le canapé de la cafétéria et le banc du hall ont le dossier contre le mur ; dans le salon, une banquette de face et une de dos. Les chaises sont du côté de la personne, glissées sous le bureau quand le poste est libre.
- Les meubles ont un dessus et une face avant, les ombres tombent toutes vers le bas à droite, le mur du fond a son arête et ses rebords de fenêtre.

### Plus de vie, moins d'étages vides
- Un agent fini reste une heure dans l'immeuble, en pause à la cafétéria ou sur le canapé, au lieu de partir au bout de 2 minutes. Les bureaux ne se démontent plus pour un petit fil qui vient de finir.
- Seuls les projets actifs ont leur étage : une conversation qui a bougé dans les 7 derniers jours, ou une équipe dans l'immeuble.

### Barre d'étages
- Le nom du projet revient sous le numéro de chaque étage, même avec une vingtaine d'étages : il disparaissait dès que la barre devenait serrée. Les chiffres de l'étage (t'attend, bloqué, au travail) passent à droite du numéro.

## 0.4.1

### Le directeur, épinglé et jamais archivé
- Le directeur d'une équipe Bureau (le chef en haut de l'équipe, ou le chef d'une mission) n'est plus jamais archivé, même une fois sa mission finie et même désépinglé. Avant, l'archivage automatique rangeait un chef au repos depuis 6 h.
- Bureau l'épingle d'office, une seule fois : à son démarrage, quand un chef déclare son rôle ou dépose un plan, et toutes les 10 minutes. Si tu le désépingles, il le reste.
- `boite bureau-archive --dry-run` compte les directeurs gardés à part.

## 0.4.0

### Ouvrir Bureau sans agent
- Un bouton « Bureau » en bas de la barre latérale ouvre la vue dans un onglet du panneau. L'entrée « Bureau : ouvrir la vue » de la palette de commandes fait la même chose. Aucun agent ne passe par là : cela ne coûte aucun jeton.
- Le bouton trouve le service tout seul. Si rien ne répond en 6 secondes, l'onglet le dit et propose « Réessayer ». Sur un téléphone, le bouton ne joint pas le service : `/bureau` reste là pour ça.
- Boite demande une permission de plus, `ui`, affichée en rouge à l'installation : le script du bouton tourne dans la fenêtre de Boite.

### Archivage réel
- Bureau archive maintenant pour de vrai les conversations au repos, par `threads.archive` de Boite. Boite applique ses gardes : jamais un fil épinglé, jamais un fil qui travaille ou qui attend une réponse. Toi, tu peux restaurer ce que Bureau a archivé.
- Le passage automatique (toutes les 10 minutes, 6 heures de repos pour une équipe Bureau) et `boite bureau-archive` archivent. Un fil refusé par Boite est signalé, et la commande sort avec le code 1.

### Sécurité
- La page de la vue ne s'affiche plus dans un cadre que pour la fenêtre de Boite : un autre site ne peut plus la mettre dans un cadre et faire cliquer sur ses boutons.

## 0.3.0

### Écran plus lisible
- Qui t'attend se voit mieux : une bulle ambre avec la durée (« 6 min »), un « ? » pour une question, une clé pour une autorisation ; elle rebondit quand l'attente commence puis toutes les 30 secondes. Un agent bloqué a un « ! » rouge avec la durée, un agent qui finit une coche verte.
- Quelqu'un attend hors de la vue : une pastille au bord de l'écran, avec une flèche vers son étage ; un clic ouvre sa fiche.
- La barre d'étages donne les chiffres de chaque étage : au travail, t'attendent, bloqués.
- Fiche plus nette : plus de barre de couleur à gauche, plus de lignes vides. Icônes sur les boutons de l'en-tête ; sur téléphone, les icônes seules.
- La puce d'étage en haut à droite de la scène disparaît : la plaque et la barre d'étages disent la même chose.

### Suivre, déplacer, entendre
- Suivre un agent : bouton « Suivre » de la fiche ou double clic sur lui. La caméra zoome et reste sur lui, d'étage en étage ; « Arrêter de suivre » en haut.
- Déplacer quelqu'un : un glisser depuis un agent le porte, il part vers l'étage où tu le lâches et s'y installe. C'est visuel seulement, rien ne change dans Boite ; « Remettre à sa place » dans sa fiche.
- Sons de la scène : ascenseur, papiers, bulles, attente, fin, erreur, outils des ouvriers, et les pas et le clavier de l'agent suivi. Activés par défaut, le bouton « Son » de l'en-tête les coupe (il devient « Muet »).

### La vie de l'immeuble
- Salle du conseil : les membres d'un council de Boite n'ont plus de poste, ils s'assoient autour de la table d'une salle fermée de leur étage ; « En séance » s'allume tant qu'ils travaillent, et ils sortent quand ils ont fini. Dans le journal de la vue avancée, leurs échanges ont leur onglet « Séance ».
- Saisons : en hiver, pulls de Noël et bonnets, neige qui tombe dehors et derrière les fenêtres, neige sur le toit et la rue, un sapin décoré dans les cafétérias en décembre ; en automne, écharpes et feuilles qui tombent ; au printemps, quelques pétales ; en été, des lunettes de soleil.
- Des agents de nettoyage viennent quand un étage est en bazar (gobelets, feuilles, cartons) et, quand Bureau archive une conversation, emportent les affaires du poste dans un carton « Archives ».
- Des ouvriers en casque montent les nouveaux postes et démontent ceux qui partent.

### Corrections
- Les agents finis quittent leur poste 2 minutes après leur dernière activité ; un clic sur « finis » en haut les liste.
- Quand l'ascenseur est pris, les agents prennent l'escalier : plus de file d'attente devant la cabine.
- L'escalier et l'ascenseur s'arrêtent au toit et à la rue.
- La fiche et l'organigramme de `boite bureau-mission` n'affichent plus « (deviné) ».

## 0.2.1

- Tous tes projets Boite ont leur étage dans l'immeuble, même sans conversation en cours (avant : seulement les projets actifs depuis moins d'un jour).
- Installer Bureau depuis la branche `main` ne s'arrête plus sur « sha256 does not match the one its manifest publishes » : le manifeste de `main` décrit toujours le `bureau.js` publié.

## 0.2.0

### La vue : l'immeuble vu de dessus
- Vue en pixel art, qui remplace la vue isométrique : les étages sont empilés, chacun est un plan vu de dessus. Un étage par projet Boite ; les conversations sans projet occupent le rez-de-chaussée.
- Chaque étage a son escalier et son ascenseur visibles, sa cafétéria et ses sanitaires. Un agent qui change de projet prend l'ascenseur ou l'escalier jusqu'à son nouvel étage.
- Chaque agent est un personnage à son poste : il tape, lève la main quand il attend ta réponse, fait une pause quand il est au repos, rend son dossier à son responsable quand il a fini.
- Les agents qui se parlent ont des bulles. Un clic sur une bulle ouvre une boîte de dialogue avec les deux portraits et « Ouvrir la conversation ».
- Un nouveau projet fait construire son étage (grue, dalle, murs, mobilier) ; une nouvelle équipe fait construire sa zone. Un projet sans conversation pendant 20 secondes voit son étage démoli.
- Éclairage selon l'heure réelle : jour, soir, nuit.
- Barre d'étages à droite, zoom, défilement entre étages, clavier (PageHaut, PageBas, Début, Fin, flèches, + et -, 0, Échap). Sur téléphone, la barre devient une bande en bas : Escalier, Étage, Ascenseur.
- « Qui m'attend », fiche d'un agent, plan de mission et « Valider le plan » gardent leur place dans l'en-tête.
- Au moins 60 images par seconde en vue d'étage, de jour comme de nuit, avec 5 étages et 40 agents (mesure de la démo, fenêtre 1280 x 800).
- La vue isométrique reste dans le dépôt, sans être servie.

### Vue avancée
- Bouton « Vue avancée » : une coupe de l'immeuble, chaque étage en bande, avec la cage de l'ascenseur et la grue pendant un chantier.
- Les délégations et les rapports partent en capsules, de l'agent qui délègue vers celui qui reçoit.
- Journal des échanges à droite, avec les onglets Tout, Travail, Papotage et Alertes. Survoler une ligne met en évidence ses deux agents ; un clic amène la vue sur l'agent.
- Bouton « Plan technique » : l'arbre de délégation de bureau en bureau, avec le modèle sous chaque bureau.

## 0.1.0

Première version publique.

### La vue : l'immeuble des projets
- Un immeuble en isométrique au milieu d'une petite ville vivante (piétons, feux, bus, commerces, parc). Un étage par projet Boite qui a au moins une conversation en cours ; les conversations sans projet occupent l'étage « Sans projet ».
- Chaque conversation est un personnage à son bureau : il tape quand un tour tourne, lève la main entouré d'ambre quand il t'attend, va à la cafétéria quand il est au repos, rend son dossier à son responsable quand il a fini.
- Un nouveau projet fait construire un étage (grue, dalle, murs, mobilier) ; une nouvelle équipe fait construire sa zone. Un projet sans conversation depuis 20 secondes voit son étage démoli, et les étages du dessus descendent.
- Ascenseur entre les étages, entrée et départ par la porte, éclairage selon l'heure réelle.
- Zoom, déplacement, rotation, recentrage ; panneau « Immeuble » avec une jauge par étage, « N attend » et « Plan à valider » ; bulle au survol d'un agent ; légende par le bouton « ? ».
- Fiche d'un agent : état, service, supérieur, modèle, fichiers, dernier rapport, « Ouvrir la conversation », « Répondre », « Arrêter ». Liste « Qui m'attend ». Plan de mission et « Valider le plan ».
- Au moins 60 images par seconde avec 5 étages et 40 agents sur un poste de bureau courant. Respect de « réduire les animations ».

### L'organisation
- Commandes `boite bureau`, `bureau-role`, `bureau-plan`, `bureau-mission`, `bureau-rapport`, `bureau-archive`.
- Commandes du composeur `/bureau` et `/mission`.
- Skills `bureau-chef`, `bureau-manager`, `bureau-agent` : un chef qui fait valider son plan, des responsables qui lancent leurs agents, des agents qui rendent un rapport.
- Archivage automatique des conversations au repos (règles, journal, passage à blanc ; l'archivage réel attend que Boite ouvre `threads.archive` aux plugins).
