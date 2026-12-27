# Éprouvette

Lit les tests d'eau d'aquarium en gouttes (JBL) avec l'appareil photo du téléphone. Pose le flacon sur sa carte de couleurs, vise : l'appli entoure la case qui correspond, donne la valeur et la garde dans un suivi. Mobile uniquement, aucune donnée ne quitte le téléphone.

- En ligne (PWA) : <https://ghermin.github.io/eprouvette/>
- Application Android (APK signé) : <https://ghermin.github.io/eprouvette/dist/eprouvette.apk>

Projet indépendant, sans lien avec JBL. Les valeurs et les repères sont indicatifs : la notice du test fait foi.

## Lire un test

On prépare le test comme l'indique la notice, on attend le temps indiqué, puis on ouvre l'appli : elle ne s'occupe que de la lecture. Un écran, une consigne, un bouton.

1. **Choisir le test** sur l'accueil : l'appareil photo s'ouvre tout de suite.
2. **Viser la carte** : flacon **ouvert**, posé sur un rond blanc de la carte (celui du milieu de préférence), téléphone à plat au-dessus, droit ou couché. La photo se prend toute seule ; la case qui correspond est entourée.
3. **Résultat** : la valeur de la case entourée, ce qu'elle veut dire, et la mesure est enregistrée. « Refaire la photo » ou « Corriger » la remplacent.

Si la photo ne part pas, un bouton permet de la prendre à la main (l'appli demande alors de confirmer la case), et on peut toujours choisir la couleur soi-même.

La comparaison se fait dans la même photo, entre le flacon et les cases de la carte : l'éclairage et l'appareil photo comptent donc très peu, il n'y a rien à étalonner, et un seul flacon suffit. Pour une eau très teintée (tourbe, racines), mieux vaut la méthode de la notice avec le flacon témoin.

Reflets : l'appli ne lit pas un point du liquide mais la couleur dominante de toute sa surface, sur plusieurs images de suite. Un reflet de lampe sur le liquide ou le bord du verre ne change donc pas la valeur, où qu'il tombe ; s'il couvre presque tout le flacon, l'appli demande de pencher un peu le téléphone.

Conseils : lumière du jour ou lampe blanche, pas de lampe juste au-dessus du flacon, pas de reflet sur les cases, pas d'ombre du téléphone sur la carte (la lampe du téléphone aide dans la pénombre).

Le **Suivi** trace la courbe de chaque test dans le temps, avec la zone conseillée en vert ; toucher la courbe donne la valeur et la date d'une mesure.

## Tests pris en charge

| Test | Lecture |
| --- | --- |
| NO₃, NO₂, NH₄, PO₄, Fe, SiO₂, Cu, pH 6,0–7,6, pH 7,4–9,0 | photo sur la carte (9 cases) |
| pH 3,0–10, O₂ | on touche la couleur la plus proche de celle du flacon (au choix : appareil photo, flacon seul sur une feuille blanche, après étalonnage sur la carte) |
| KH, GH | compteur de gouttes |

Avec un pH et un KH enregistrés, l'appli estime aussi le CO₂ dissous.

## Application Android

Même interface, embarquée dans une petite application (WebView), avec en plus : écran qui reste allumé pendant la lecture, export de la sauvegarde dans Téléchargements, mise à jour intégrée.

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
index.html           Interface (Tests, Suivi, Réglages dans la barre du bas ; lecture d'un test)
css/app.css          Styles, thèmes clair et sombre
css/playground.css   Kit commun du playground (copie)
js/color.js          Mesure : Lab, lecture de la carte, lecture sans carte
js/tests.js          Les tests : échelles, temps d'attente, repères
js/app.js            Interface : lecture d'un test, caméra, suivi, réglages, mise à jour
js/native.js         Pont vers l'application Android
sw.js                Service worker (hors ligne)
android/             Application Android (WebView + pont natif), projet Gradle
dist/                APK signé et version.json, servis par GitHub Pages
tools/               Tests et script de publication
```

## Limites connues

- Carte attendue : celle à 9 cases et 9 ronds des tests JBL actuels. Une carte d'une autre forme ne sera pas reconnue ; « À la main » reste possible.
- Le flacon est haut : s'il est loin du centre de l'image, on le voit de biais. D'où le conseil du rond du milieu, téléphone à l'aplomb.
- Sur la carte, la valeur est celle de la case entourée : pas de valeur intermédiaire.
- Les couleurs affichées (choix à la main, lecture flacon seul) viennent de photos des cartes : approximatives ; la lecture flacon seul demande un étalonnage sur la vraie carte.
- Potassium (test de turbidité) et magnésium ne sont pas pris en charge.

## Licence

MIT. Fait partie du [Bored Dev Playground](https://ghermin.github.io/).
