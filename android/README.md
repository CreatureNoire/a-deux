# À deux pour Android

Ce projet Android natif fournit le widget de saisie du foyer. Il fonctionne à partir d’Android 8 (API 26).

## Compiler

Ouvrir le dossier `android/` dans Android Studio avec un JDK 17 ou 21, la plateforme Android SDK 35 et les Build Tools 35.0.0. Le wrapper fourni sélectionne Gradle 8.9.

Depuis ce dossier, avec `ANDROID_HOME` configuré, exécuter `./gradlew :app:assembleDebug` (ou `gradlew.bat :app:assembleDebug` sous Windows). L’APK de développement se trouve dans `app/build/outputs/apk/debug/`.

## Signer une publication

Dans Android Studio, choisir **Build → Generate Signed App Bundle or APK → APK**, puis sélectionner le keystore de publication conservé en privé. En ligne de commande, `./gradlew :app:assembleRelease` produit un APK non signé pour `apksigner`. Vérifier le fichier final avec `apksigner verify --verbose --print-certs fichier.apk`.

Une mise à jour Android conserve le même identifiant `fr.creaturenoire.adeux` et le même certificat de signature, et augmente le `versionCode` dans `app/build.gradle`.
