# A-deux

**[Ouvrir l’application](https://creaturenoire.github.io/a-deux/)** · **[Installer le widget Android](https://creaturenoire.github.io/a-deux/widget-android.html)**

Application de budget pour Jason et Aurore : budget mensuel, factures maison, dépenses et prêts. L’interface elfique associe forêt, parchemin et dorures. Deux anneaux gravés accompagnent le titre A-deux dès la première image de l’ouverture 3D, qui peut être passée ou rejouée et respecte la préférence de mouvement réduit.

## Widget Android

Télécharger le fichier depuis le guide ci-dessus, installer **A-deux · Widget**, puis se connecter avec le même compte que dans le site. Toucher **Ajouter le widget**, ou maintenir une zone vide de l’écran d’accueil et choisir **Widgets → A-deux**.

Le widget fonctionne dès Android 8. Son clavier permet de choisir **Facture** ou **Budget**, **Jason** ou **Aurore**, puis de saisir et enregistrer le montant sans ouvrir le site. La date du jour est proposée et peut être modifiée au format jj/mm/aaaa. Le motif est obligatoire et le commentaire facultatif. Une demande attend le réseau si nécessaire ; une demande déjà envoyée conserve son identifiant pour éviter les doublons.

Le mot de passe n’est pas conservé. La session du widget est chiffrée avec Android Keystore. Les données du mode local du site restent dans le navigateur et ne sont pas partagées avec le widget.

## Application web

Sur Android, ouvrir le site dans Chrome, puis **Options → Application sur l’écran d’accueil**. Le bouton ouvre la demande d’installation quand le navigateur la propose, sinon les étapes à suivre et un accès direct à Chrome sur Android. Le mode plein écran et l’acceptation d’une demande ne sont pas interprétés comme une installation terminée. Le lien du widget est réservé aux options. L’installation web et le widget Android sont complémentaires.

**Ouvrir en local** enregistre les saisies sur l’appareil. La connexion par e-mail utilise le même projet Firebase et les mêmes données que l’index historique. Une modification faite en mode connecté est visible dans les deux applications. Aucune nouvelle règle Firebase n’est déployée par ce dépôt.

L’application provient du [dépôt perso](https://github.com/CreatureNoire/perso). [Consulter l’index historique](https://creaturenoire.github.io/perso/Index.html).

## Développement

Le site est statique : lancer `python -m http.server 8000` à la racine, puis ouvrir `http://localhost:8000/`. GitHub Pages publie `main` depuis `/ (root)`. Les instructions Android se trouvent dans [android/README.md](android/README.md).

Validation : compilation Android API 35, signature APK vérifiée, tests des montants, dates, motifs, commentaires et compatibilité des reprises ; essais navigateur mobile de saisie, rechargement, hors ligne et installation. Aucun compte réel ni donnée Firebase de production n’a été utilisé pour les essais. L’installation et la saisie connectée restent à confirmer sur téléphone réel.

La version Android 1.1.4 conserve l’identifiant et le certificat de signature existants. Une installation par-dessus conserve la connexion et les brouillons locaux. Les anciennes demandes en attente gardent leurs valeurs initiales ; les nouvelles exigent un motif et peuvent inclure un commentaire. La date, le motif et le commentaire sont figés avec la demande pour les reprises.

L’interface partage le fond forêt de l’ouverture, avec les panneaux Jason vert profond et Aurore or discret. Les anneaux ont un contour circulaire et des bords arrondis lissés.

Le widget propose la date du jour au format jj/mm/aaaa. Toucher la date sélectionne le jour ; le clavier passe au mois après deux chiffres, puis à l’année et revient au montant après quatre chiffres. Les dates impossibles sont refusées. La date choisie détermine aussi le mois du budget.

Les factures utilisent une écriture conditionnelle sans print=silent, combinaison refusée par Firebase. Les envois Android utilisent l’exécution accélérée avec repli persistant ; ouvrir le compagnon reprend les demandes en attente pour le compte connecté.

Les icônes du site, de l’application installée et du compagnon reprennent les mêmes deux anneaux circulaires, sur fond forêt avec or et sauge. Les icônes du manifeste ont de nouvelles URL pour renouveler les anciennes images ; l’identité de l’application reste inchangée.
