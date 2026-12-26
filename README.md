# Éprouvette

Lit les tests d'eau d'aquarium en gouttes (JBL) avec l'appareil photo du téléphone. Pose le flacon sur sa carte de couleurs, vise : l'appli entoure la case qui correspond, donne la valeur et la garde dans un suivi. Mobile uniquement, aucune donnée ne quitte le téléphone.

- En ligne (PWA) : <https://ghermin.github.io/eprouvette/>
- Application Android (APK signé) : <https://ghermin.github.io/eprouvette/dist/eprouvette.apk>

Projet indépendant, sans lien avec JBL. Les valeurs et les repères sont indicatifs : la notice du test fait foi.

## Lire un test

1. Fais le test comme d'habitude (eau, réactifs, temps d'attente : l'appli rappelle la marche à suivre et propose un minuteur).
2. Pose le flacon **sur un rond blanc de la rangée du bas (A)** de la carte, de préférence celui du milieu. Un seul flacon suffit.
3. Tiens le téléphone à plat au-dessus de la carte et cale les cercles de l'écran sur les cases. La photo se prend toute seule dès que la lecture est stable ; la case de la rangée du haut (B) qui correspond est entourée.
4. « Enregistrer la mesure ». Si la case entourée n'est pas la bonne, « Reprendre la photo » ou « À la main ».

La comparaison se fait dans la même photo, entre le flacon et les cases de la carte : l'éclairage et l'appareil photo comptent donc très peu, et il n'y a rien à étalonner. Pour une eau très teintée (tourbe, racines), mieux vaut la méthode de la notice avec le flacon témoin.

Conseils : lumière du jour ou lampe blanche, pas de reflet sur les cases, pas d'ombre du téléphone sur la carte (la lampe du téléphone aide dans la pénombre).

## Tests pris en charge

| Test | Lecture |
| --- | --- |
| NO₃, NO₂, NH₄, PO₄, Fe, SiO₂, Cu, pH 6,0–7,6, pH 7,4–9,0 | sur la carte (9 cases) |
| pH 3,0–10, O₂ | sans carte : flacon seul sur une feuille blanche, après étalonnage sur les cases de la carte |
| KH, GH | compteur de gouttes |

Avec un pH et un KH enregistrés, l'appli estime aussi le CO₂ dissous. Les autres tests peuvent se lire sans carte (menu ⋮ du test), ou se saisir à la main.

## Application Android

Même interface, embarquée dans une petite application (WebView), avec en plus : minuteur qui sonne même téléphone verrouillé, écran qui reste allumé pendant la lecture, export de la sauvegarde dans Téléchargements, mise à jour intégrée.

Mise à jour : l'application vérifie `dist/version.json` à chaque ouverture. Si une version plus récente existe, elle propose « Mettre à jour » (aussi dans Réglages → Application) : l'APK est téléchargé, vérifié (même application, même clé de signature), puis Android affiche sa fenêtre de confirmation. Les données sont conservées.

Réseau : l'application ne contacte que `ghermin.github.io`, pour les mises à jour. Photos et mesures restent sur le téléphone ; aucune image n'est enregistrée.

### Publier une version

1. Incrémenter `versionCode` et `versionName` dans `android/app/build.gradle.kts`, `APP_VERSION` dans `js/app.js`, `CACHE` dans `sw.js`.
2. `powershell -ExecutionPolicy Bypass -File tools/publish-apk.ps1 -Notes "…"` : construit, copie l'APK dans `dist/` et réécrit `dist/version.json`.
3. Commit et push sur `main` : GitHub Pages sert la PWA, l'APK et `version.json`.

### Construire l'APK

Prérequis : JDK 17 et le SDK Android (`platforms;android-35`, `build-tools;35.0.0`). Le projet Gradle (`android/`) embarque les fichiers web du dépôt à la compilation.

```powershell
cd android
.\gradlew.bat assembleRelease    # APK signé si android\signing.properties est présent
```

`android/signing.properties` (ignoré par git) contient `EPROUVETTE_KEYSTORE`, `EPROUVETTE_KEYSTORE_PASSWORD`, `EPROUVETTE_KEY_ALIAS`, `EPROUVETTE_KEY_PASSWORD`. Le keystore de release est à conserver précieusement : sans lui, impossible de publier une mise à jour installable par-dessus l'existant.

## Données

Tout est dans le `localStorage` (clé `eprouvette.v1`) : mesures, étalonnages, réglages. Réglages → Données permet d'exporter, d'importer ou d'effacer. La PWA et l'application Android ont chacune leurs données ; on passe de l'une à l'autre par export puis import.

## Développement

```bash
node tools/test.js          # lecture des couleurs : carte, cadrage, éclairage, échelles
python -m http.server 5184  # puis http://localhost:5184
```

`?demo=<couleur hex>` remplace la caméra par une image de synthèse (carte et flacon), `&vial=0..8` choisit le rond où est posé le flacon.

```
index.html           Interface (Mesurer, Suivi, Réglages, écran de test)
css/app.css          Styles, thèmes clair et sombre
css/playground.css   Kit commun du playground (copie)
js/color.js          Mesure : Lab, lecture de la carte, lecture sans carte
js/tests.js          Les tests : échelles, temps d'attente, repères
js/app.js            Interface : caméra, lecture, minuteur, suivi, réglages, mise à jour
js/native.js         Pont vers l'application Android
sw.js                Service worker (hors ligne)
android/             Application Android (WebView + pont natif), projet Gradle
dist/                APK signé et version.json, servis par GitHub Pages
tools/               Tests et script de publication
```

## Limites connues

- Carte attendue : celle à 9 cases et 9 ronds des tests JBL actuels. Une carte d'une autre forme ne sera pas reconnue ; « À la main » reste possible.
- Le flacon est haut : s'il est loin du centre de l'image, on le voit de biais. D'où le conseil du rond du milieu, téléphone à l'aplomb.
- Les couleurs intégrées (lecture sans carte) viennent de photos des cartes : approximatives tant que le test n'est pas étalonné sur sa vraie carte.
- Potassium (test de turbidité) et magnésium ne sont pas pris en charge.

## Licence

MIT. Fait partie du [Bored Dev Playground](https://ghermin.github.io/).
