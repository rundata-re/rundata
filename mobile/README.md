# L'appli mobile de rundata.re

La journée d'une commune de La Réunion, et quatre widgets d'écran d'accueil, chacun pour la commune choisie en le posant : la température mesurée, la mer, la vigilance de la zone, les sorties, les routes et l'eau du jour. Les données viennent uniquement du serveur MCP public de rundata.re (`POST https://rundata.re/mcp`, outils `resume_du_jour`, `vigilance_meteo` et `meteo_actuelle`).

Côté serveur (`src/appli.ts`), les appels de l'appli se reconnaissent à son User-Agent, `rundata.re-android/<version>` (et `… widget` pour le widget). Leur réponse est gardée 5 minutes par outil et par lieu dans le cache de Cloudflare, et les statistiques n'en gardent ni le lieu, ni la commune, ni le pays : seulement « appli » ou « widget » et la version. Un outil que l'appli se met à lire s'ajoute à `APP_TOOLS`.

- `shared/` : le code commun à Android et à l'iPhone (Kotlin Multiplatform). Il contient le client MCP, la journée d'une commune et l'écran principal (Compose Multiplatform).
- `androidApp/` : l'appli Android et ses widgets (Jetpack Glance, mis à jour toutes les 30 min par WorkManager, une lecture par commune posée).
- `iosApp/` : l'hôte SwiftUI de l'écran commun. Son projet Xcode est produit et construit sur un Mac (XcodeGen, `project.yml`).

## Construire

Avec Gradle, depuis `mobile/` (JDK 17, SDK Android dans `ANDROID_HOME`) :

```
./gradlew --max-workers=2 :shared:testAndroidHostTest :shared:compileKotlinIosArm64 \
  :shared:compileKotlinIosSimulatorArm64 :androidApp:testDebugUnitTest :androidApp:assembleRelease :androidApp:lintRelease
```

`--max-workers` fixe le nombre de tâches en parallèle. `RUNDATA_MOBILE_BUILD=<dossier>` met les sorties hors du dépôt, un sous-dossier par module ; sans lui, elles vont dans les `build/` habituels (ignorés par git).

L'APK de release est signé avec la clé définitive de l'appli quand `RUNDATA_ANDROID_CLE` (le chemin du fichier de clé, PKCS12, alias `rundata`) et `RUNDATA_ANDROID_CLE_MDP` (son mot de passe) sont donnés ; sans eux, avec la clé de debug. Il est dans `androidApp/outputs/apk/release/androidApp-release.apk`, dans le dossier de sortie de `androidApp`. La clé ne va jamais dans le dépôt.

Sous Linux, les klibs iOS se compilent ; le framework se lie sur le Mac.

## Publier une version

Chaque version de l'appli est une pré-version du dépôt GitHub, avec un seul fichier : l'APK signé. La page /appli du site donne ce fichier et son empreinte. La sortie sur Google Play se fait à part.

1. Numéros : dans `androidApp/build.gradle.kts`, `versionCode` augmente de 1 et `versionName` prend la nouvelle version.
2. APK : construit en release avec la clé définitive (voir « Construire »). `apksigner verify --print-certs` doit donner le même certificat qu'aux versions précédentes, sans quoi Android refuse la mise à jour. Son SHA-256 (`sha256sum`) est son empreinte.
3. Site : dans `src/web/appli.ts`, `VERSION`, `TAG` (`android-v<version>`) et `EMPREINTE` ; `test/appli.test.ts` suit. La page /appli affiche la version et l'empreinte, et `/appli/rundata-re.apk` redirige vers le fichier de la pré-version.
4. Essai : l'APK est installé sur un émulateur Android et regardé avec le texte normal et agrandi à 200 %, widgets posés.
5. Release GitHub : créée d'abord en brouillon, avec le tag `android-v<version>` sur le commit construit. Le fichier `rundata-re-<version>.apk` y est envoyé, puis son SHA-256 est revérifié contre l'empreinte. Ensuite seulement, elle est publiée en pré-version. Son texte liste ce qui change et finit par le SHA-256 du fichier.
6. Ordre : la PR du site est fusionnée après la publication de la release. Avant, le lien de /appli mènerait à un fichier absent.

Un fichier publié ne change plus. Un défaut trouvé après la publication donne une nouvelle version (nouveau numéro, nouveau fichier, nouvelle empreinte), jamais un autre fichier sous le même tag : l'empreinte affichée sur /appli et celle que les gens ont déjà notée doivent rester vraies.

## Tests

Les tests du code commun lisent des réponses réelles du serveur MCP, enregistrées dans `shared/src/androidHostTest/resources/mcp/`.
