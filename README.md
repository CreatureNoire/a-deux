# A-deux

**[Ouvrir l’application](https://creaturenoire.github.io/a-deux/)** · **[Installer le widget Android](https://creaturenoire.github.io/a-deux/widget-android.html)**

Application de budget pour Jason et Aurore : budget mensuel, factures maison, dépenses et prêts. L’interface elfique associe forêt, parchemin et dorures. Deux anneaux gravés accompagnent le titre A-deux dès la première image de l’ouverture 3D, qui peut être passée ou rejouée et respecte la préférence de mouvement réduit.

## Widget Android

Télécharger le fichier depuis le guide ci-dessus, installer **A-deux · Widget**, puis se connecter avec le même compte que dans le site. Toucher **Ajouter le widget**, ou maintenir une zone vide de l’écran d’accueil et choisir **Widgets → A-deux**.

Le widget fonctionne dès Android 8. Son clavier permet de choisir **Facture** ou **Budget**, **Jason** ou **Aurore**, puis de saisir et enregistrer le montant sans ouvrir le site. La date du jour est utilisée. Une demande attend le réseau si nécessaire ; une demande déjà envoyée conserve son identifiant pour éviter les doublons.

Le mot de passe n’est pas conservé. La session du widget est chiffrée avec Android Keystore. Les données du mode local du site restent dans le navigateur et ne sont pas partagées avec le widget.

## Application web

Sur Android, ouvrir le site dans Chrome, puis choisir **Installer l’app** ou **Ajouter à l’écran d’accueil**. L’installation web et le widget Android sont complémentaires.

**Ouvrir en local** enregistre les saisies sur l’appareil. La connexion par e-mail utilise le même projet Firebase et les mêmes données que l’index historique. Une modification faite en mode connecté est visible dans les deux applications. Aucune nouvelle règle Firebase n’est déployée par ce dépôt.

L’application provient du [dépôt perso](https://github.com/CreatureNoire/perso). [Consulter l’index historique](https://creaturenoire.github.io/perso/Index.html).

## Développement

Le site est statique : lancer `python -m http.server 8000` à la racine, puis ouvrir `http://localhost:8000/`. GitHub Pages publie `main` depuis `/ (root)`. Les instructions Android se trouvent dans [android/README.md](android/README.md).

Validation de cette version : compilation Android API 35, signature APK vérifiée, 16 tests de saisie des montants et essais navigateur mobile (animation, accessibilité, saisie locale, rechargement et hors ligne). Aucun compte réel ni donnée Firebase de production n’a été utilisé pour les essais. L’installation et la saisie connectée restent à confirmer sur téléphone réel.

Version Android 1.1.2 : thème elfique, même identifiant et même certificat de signature que la version précédente. Une installation par-dessus conserve la connexion et les brouillons locaux.

L’interface partage maintenant le fond forêt de l’ouverture, avec les panneaux Jason vert profond et Aurore or discret. Les anneaux ont un contour circulaire et des bords arrondis lissés.

Le widget propose la date du jour au format jj/mm/aaaa. Toucher la date sélectionne le jour ; le clavier passe au mois après deux chiffres, puis à l’année et revient au montant après quatre chiffres. Les dates impossibles sont refusées. La date choisie détermine aussi le mois du budget et reste conservée lors d’un nouvel essai d’envoi.
Version 1.1.2 : correction du rejet HTTP 400 des factures (Firebase refuse de combiner If-Match et print=silent), envois Android accélérés avec repli persistant, reprise des opérations en attente à l’ouverture du compagnon, et saisie du motif dans une fenêtre dédiée. Les reprises conservent le même identifiant d’opération et les valeurs validées.