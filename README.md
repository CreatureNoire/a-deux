# A-deux

**[Ouvrir l’application](https://creaturenoire.github.io/a-deux/)** · **[Installer le widget Android](https://creaturenoire.github.io/a-deux/widget-android.html)**

Application de budget pour Jason et Aurore : budget mensuel, factures maison, dépenses et prêts. L’interface elfique associe forêt, parchemin et dorures. Deux anneaux gravés accompagnent le titre A-deux dès la première image de l’ouverture 3D, qui peut être passée ou rejouée et respecte la préférence de mouvement réduit.

## Budget nourriture

Dans le récapitulatif, choisis les enseignes à suivre. La sélection est commune à tous les mois et aux deux personnes du même compte. Elle est enregistrée sous `budgetMensuel/enseignesNourriture`. Une nouvelle enseigne est exclue par défaut. Dans Dépenses, la case **Inclure dans le budget nourriture** permet de la classer dès la création du favori.

Le graphique additionne les achats réels des deux personnes, y compris les saisies du widget, et déduit les avoirs. Le motif doit correspondre au nom de l’enseigne. La casse, les espaces en trop et les espaces insécables sont ignorés. Le montant entier de chaque achat est retenu, quel que soit son pointage. Les charges prévues, les factures maison et les prêts sont exclus. Modifier les enseignes ne modifie aucun achat.

Sélectionne un mois ou **Tous les mois**. Touche un mois du graphique pour l’ouvrir ou une enseigne pour voir ses opérations. Changer la période du graphique ne modifie pas les autres totaux.

## Paiements groupés

Le récapitulatif principal affiche le dernier paiement groupé du budget mensuel. **Afficher** ouvre les précédents. La date de validation sur l’appareil, la sélection des mois et le nombre de lignes nouvellement pointées sont enregistrés avec les règlements. Les mois cochés sans nouveau pointage sont signalés séparément.

L’historique commence avec la version 1.3.1. Les cases individuelles, les factures maison et les prêts n’y ajoutent aucune entrée. Décocher un règlement conserve la trace du paiement groupé initial.

## Sélection de plusieurs mois

Dans le récapitulatif des dépenses mensuelles, utilise **Choisir plusieurs mois** ou **Tous les mois**. Décoche une période pour l’exclure du solde, des totaux et du détail. Les cases de mois ne modifient aucun règlement. Le bouton **Marquer comme payés les mois cochés** demande confirmation avant de pointer les lignes des seuls mois inclus. La sélection est temporaire et se réinitialise en revenant au filtre mensuel. Chaque achat conserve la répartition du mois où il a été saisi.

## Récapitulatifs et règlements

Depuis la version 1.2.4, **Budget** ajoute une dépense ponctuelle dans le détail, les totaux du mois et le calcul des remboursements. La répartition s’appuie sur les salaires du mois de la dépense. Les achats du widget et de la saisie rapide ne créent aucune charge récurrente. **Facture** alimente le récapitulatif des factures maison, à 70 % pour Jason et 30 % pour Aurore, indépendamment des salaires.

Le payeur est la personne qui a avancé le montant. Cocher « Payé » indique que la part de l’autre a été remboursée. La dépense reste dans les totaux et seule sa contribution au solde disparaît. Chaque opération est répartie en centimes en arrondissant la part de Jason puis en attribuant le reste à Aurore. Les avoirs inversent le sens du remboursement. Le total des factures couvre toutes les dates, sans les prêts.

L’application reconnaît les anciennes saisies par l’identifiant commun de la dépense, de la ligne du mois et de leur lien. La lecture ne modifie aucune donnée. Les associations manuelles et les autres mois des séries récurrentes sont conservés.

Le récapitulatif garde les trois indicateurs du mois et le total des lignes visibles. **Afficher** ouvre toutes les prévisions et **Réduire** les referme. Le choix reste sur cet appareil. Pour retrouver les revenus complémentaires, ouvre **Ajouter une ligne** et choisis **Revenu**. Pour rattacher un paiement, ouvre **Modifier** sur une charge.

Les listes de dépenses peuvent être réduites sur chaque appareil. Dans Dépenses, choisis un mois puis **Tout décocher** pour retirer les pointages de ses dépenses et prévisions après confirmation. Les autres mois, les factures maison et les prêts sont conservés.

## Widget Android

Télécharger le fichier depuis le guide ci-dessus, installer **A-deux · Widget**, puis se connecter avec le même compte que dans le site. Toucher **Ajouter le widget**, ou maintenir une zone vide de l’écran d’accueil et choisir **Widgets → A-deux**.

Le widget 1.1.5 enregistre **Budget** au mois choisi. Le payeur, la date et le commentaire restent modifiables depuis le détail. **Facture** reste dans les factures maison avec la répartition habituelle. Les anciennes écritures et les pointages sont conservés.

Le widget fonctionne dès Android 8. Son clavier permet de choisir **Facture** ou **Budget**, **Jason** ou **Aurore**, puis de saisir et enregistrer le montant sans ouvrir le site. La date du jour est proposée et peut être modifiée au format jj/mm/aaaa. Le motif est obligatoire et le commentaire facultatif. Une demande attend le réseau si nécessaire ; une demande déjà envoyée conserve son identifiant pour éviter les doublons.

Le mot de passe n’est pas conservé. La session du widget est chiffrée avec Android Keystore. Les données du mode local du site restent dans le navigateur et ne sont pas partagées avec le widget.

## Application web

Sur Android, ouvrir le site dans Chrome, puis **Options → Application sur l’écran d’accueil**. Le bouton ouvre la demande d’installation quand le navigateur la propose, sinon les étapes à suivre et un accès direct à Chrome sur Android. Le mode plein écran et l’acceptation d’une demande ne sont pas interprétés comme une installation terminée. Le lien du widget est réservé aux options. L’installation web et le widget Android sont complémentaires.

**Ouvrir en local** enregistre les saisies sur l’appareil. La connexion par e-mail utilise le même projet Firebase et les mêmes données que l’index historique. Une modification faite en mode connecté est visible dans les deux applications. Aucune nouvelle règle Firebase n’est déployée par ce dépôt.

L’application provient du [dépôt perso](https://github.com/CreatureNoire/perso). [Consulter l’index historique](https://creaturenoire.github.io/perso/Index.html).

## Développement

Le site est statique : lancer `python -m http.server 8000` à la racine, puis ouvrir `http://localhost:8000/`. GitHub Pages publie `main` depuis `/ (root)`. Les instructions Android se trouvent dans [android/README.md](android/README.md).

Validation : compilation Android API 35, signature APK vérifiée, tests des montants, dates, motifs, commentaires et compatibilité des reprises ; essais navigateur mobile de saisie, rechargement, hors ligne et installation. Aucun compte réel ni donnée Firebase de production n’a été utilisé pour les essais. L’installation et la saisie connectée restent à confirmer sur téléphone réel.

La version Android 1.1.5 conserve l’identifiant et le certificat de signature existants. Une installation par-dessus conserve la connexion et les brouillons locaux. Les anciennes demandes en attente gardent leurs valeurs initiales ; les nouvelles exigent un motif et peuvent inclure un commentaire. La date, le motif et le commentaire sont figés avec la demande pour les reprises.

L’interface partage le fond forêt de l’ouverture, avec les panneaux Jason vert profond et Aurore or discret. Les anneaux ont un contour circulaire et des bords arrondis lissés.

Le widget propose la date du jour au format jj/mm/aaaa. Toucher la date sélectionne le jour ; le clavier passe au mois après deux chiffres, puis à l’année et revient au montant après quatre chiffres. Les dates impossibles sont refusées. La date choisie détermine aussi le mois du budget.

Les nouvelles saisies du widget utilisent une création conditionnelle à un seul emplacement. Les reprises incertaines vérifient les emplacements du format initial, sans recréer une opération supprimée. Les envois Android utilisent l’exécution accélérée avec repli persistant ; ouvrir le compagnon reprend les demandes en attente pour le compte connecté.

Les icônes du site, de l’application installée et du compagnon reprennent les mêmes deux anneaux circulaires, sur fond forêt avec or et sauge. Les icônes du manifeste ont de nouvelles URL pour renouveler les anciennes images ; l’identité de l’application reste inchangée.

## Mises à jour et installation par QR code

Dans les options, **Vérifier les mises à jour** contrôle `release.json` sur le réseau, prépare le nouveau shell, puis vérifie la révision du service worker qui contrôle réellement la page. **Appliquer la mise à jour** recharge uniquement après confirmation. Les écritures en cours et les données locales conservées seulement en mémoire bloquent ce rechargement. Le contrôle ne lit ni ne supprime les données du compte.

**QR code d’installation** partage uniquement `https://creaturenoire.github.io/a-deux/?installer=1`. Cette page ouvre directement les instructions d’installation, sans connexion préalable. Le QR est généré localement, avec marge de quatre modules, et décodé indépendamment avant publication. Le fichier PNG peut être enregistré depuis l’application.

Pour chaque publication web, faire évoluer ensemble la version et la révision dans `release.json`, `app-maintenance.js` et `sw.js`, ainsi que le libellé de version dans `index.html`. Mettre à jour `widgetVersion` lors d’une publication APK. Le manifeste conserve son URL et son identité. Le renouvellement de l’icône Android reste géré par Chrome.
