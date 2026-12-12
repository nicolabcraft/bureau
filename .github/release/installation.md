## Installer Bureau depuis zéro

Bureau est un plugin de Boite. Boite télécharge lui-même le fichier `bureau.js` de cette version et vérifie sa somme SHA-256 : tu n'as aucun fichier à copier à la main.

### Ce qu'il faut
- Boite, avec la gestion des plugins (menu Réglages, puis Plugins).
- Rien d'autre : pas besoin d'installer Bun ni Node, Boite fournit le moteur `bun` aux plugins.

### Première installation
1. Ouvre Boite, puis Réglages > Plugins.
2. Choisis « Ajouter depuis une URL git ».
3. Colle l'adresse `https://github.com/nicolabcraft/bureau` et valide. Boite lit `boite-plugin.json` sur la branche `main`, télécharge `bureau.js` attaché à cette version ({{TAG}}) et contrôle sa somme SHA-256 (plus bas).
4. Accepte les quatre permissions : `threads.read` (voir les conversations pour dessiner l'immeuble), `threads.write` (prévenir le chef quand tu valides un plan, arrêter un agent), `ui.reveal` (ouvrir la bonne conversation), `ui` (le bouton Bureau, demandé en rouge : son script tourne dans la fenêtre de Boite).
5. Dans la même page, sur la ligne Bureau, clique « Démarrer » pour lancer son service.

### Mettre à jour une ancienne version
1. Réglages > Plugins > Bureau > Mettre à jour. Boite remplace `bureau.js` et le manifeste ; rien à supprimer à la main.
2. Si Boite ne propose pas la mise à jour : retire le plugin (Réglages > Plugins > Bureau > Supprimer), puis refais la première installation ci-dessus.
3. Tes données sont gardées dans le dossier privé du plugin, que Boite ne vide pas : registre des rôles et des missions (`registre.json`), réglages et journal de l'archivage.
4. Depuis la 0.3.0 ou avant : Boite demande une permission de plus, `ui`, en rouge. Accepte-la, sinon le bouton « Bureau » de la barre latérale n'apparaît pas (le reste marche, et `/bureau` aussi).
5. Depuis la 0.3.0 ou avant : l'archivage automatique archive maintenant pour de vrai (« Marquer fini » dans Boite, que tu peux restaurer). Il est actif par défaut, pour les fils des équipes Bureau au repos depuis 6 heures. Pour voir ce qu'il ferait : `boite bureau-archive --dry-run`. Pour le couper : `boite bureau-archive reglages --auto non`.
6. Depuis la 0.4.0 ou avant : Bureau épingle une fois le directeur de chaque équipe (le chef en haut de l'équipe) et ne l'archive plus jamais. Si tu le désépingles, il le reste. Un chef que la 0.4.0 a déjà archivé le reste : restaure-le toi-même dans Boite.
7. Depuis la 0.4.1 ou avant : les petits événements de la vie du bureau (alarme incendie, café renversé...) sont actifs par défaut. Pour les couper : bouton « Réglages » en haut de la vue, interrupteur « Petits événements de la vie du bureau ».
8. Depuis la 0.5.0 ou avant : l'avancement des demandes est affiché par défaut (pourcentage du plan, panneau d'équipe, tableau des demandes, grand tableau du hall à la place du salon du rez-de-chaussée). Pour couper une partie : bouton « Réglages » en haut de la vue, section « Avancement des demandes ».
9. Depuis la 0.6.0 ou avant : les petites fêtes du travail fini et le chat de bureau sont actifs par défaut. Pour couper les fêtes : bouton « Réglages » en haut de la vue, interrupteur « Petites fêtes du travail fini ». Pour choisir le chat ou ne plus en avoir : même endroit, choix « Chat de bureau » (« Pas de chat »). Le double clic sur quelqu'un ne le suit plus : le bouton « Suivre » de sa fiche le fait.
10. Pour ouvrir la vue dans Chrome ou Edge plutôt que dans le panneau de Boite : bouton « Réglages » en haut de la vue, section « Ouvrir dans le navigateur », bouton « Copier », puis colle l'adresse dans le navigateur.

### Vérifier que ça marche
1. Clique sur le bouton « Bureau » en bas de la barre latérale : la vue s'ouvre dans un onglet du panneau, sans agent. En secours, tape `/bureau` dans une conversation (il passe par un agent), ou lance la commande `boite bureau` dans un terminal.
2. La vue s'ouvre dans l'onglet du panneau (sinon la commande affiche son adresse, par exemple `http://127.0.0.1:47317/`, avec la ligne `boite browse <adresse>`).
3. Tu dois voir l'immeuble : un étage par projet Boite, tes agents à leur poste.
4. Si `boite bureau` dit que le service ne tourne pas : Réglages > Plugins > Bureau > Démarrer, puis recommence.

### Somme SHA-256 de `bureau.js`
`{{SHA256}}`

Elle est aussi dans `SHA256SUMS`, attaché à cette version, et dans `artifacts.any.sha256` de `boite-plugin.json`.

Un problème : https://github.com/nicolabcraft/bureau/wiki/Depannage-et-FAQ
