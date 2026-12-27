# Bored Dev Playground

Ce projet fait partie du Bored Dev Playground : https://ghermin.github.io/ (repo `Ghermin/Ghermin.github.io`, en local `../bored-dev-playground`).
Sa page GitHub (`index.html` (la page est l'appli elle-même)) suit le kit commun du playground.

Avant de modifier la page ou le style, se demander si le changement est local ou global :

- **Global** (bandeau, cartes, boutons, puces, pied de page, couleurs neutres, comportement clair / sombre…) : ne pas le faire ici. `css/playground.css` est une copie de `kit/playground.css` du playground : modifier le kit là-bas, lancer `sh kit/sync.sh`, puis commiter dans chaque projet.
- **Local** (couleurs du projet) : le faire dans la page, en redéfinissant les variables `--pg-*` après le kit.
- Si le nom, la description, les tags, l'icône ou l'adresse du projet changent, mettre à jour sa carte dans `index.html` du playground.
- Icônes (favicons, icônes Android, logo de la page) : générées par le playground à partir de `brand/icons/eprouvette.svg` (`node build.js eprouvette` dans `brand/`). Ne pas les redessiner ici : modifier le SVG là-bas, relancer, puis commiter dans les deux repos.

À garder sur la page : le bandeau `pg-strip` qui ramène au playground, le thème clair / sombre automatique, le responsive (pas de défilement horizontal sur mobile), les 2 polices du playground et aucune autre (Bricolage Grotesque via `--pg-font` du kit, JetBrains Mono via `--pg-mono`), les couleurs du dégradé de son icône (`--pg-accent` / `--pg-accent-2`) sans autre couleur décorative.

Le bandeau est caché dans l'appli Android et la PWA installée ; si les fichiers du kit changent, augmenter `CACHE` dans `sw.js`.

## Propre à ce projet

- Simplicité d'abord : l'appli prend l'utilisateur par la main. Un écran, une consigne courte, un seul gros bouton ; les options rares passent en lien discret. Le vocabulaire d'aquariophilie est permis (NO₃, KH…), mais les consignes restent celles qu'on donnerait à un débutant. Ne pas ajouter de réglage ni de texte sans raison.
- Interface nette, une seule échelle (détail en tête de `css/app.css`) : espaces `--gutter` / `--pad` / `--gap` / `--sec`, textes `--t-xl` à `--t-xs`, rayons `--r-lg` / `--r-md`, deux boutons (`.btn`, `.btn--primary`, un seul primaire par écran), un seul type de bloc et de filet. Tout s'aligne sur le même bord gauche et prend toute la largeur. Pas d'en-tête ni de bandeau décoratif : l'écran commence par son titre, la navigation est dans la barre du bas (Tests, Suivi, Réglages). La chasse fixe ne sert qu'aux unités et aux graduations.
- Sur l'écran d'un test, les boutons sont toujours en bas de l'écran (`.step__foot`, collant) : visibles dès l'arrivée, jamais derrière un défilement. Un nouvel écran de test met ses boutons dans un `.step__foot`.
- Pas de minuteur ni de mode d'emploi du test : on ouvre l'appli quand le flacon est prêt à être photographié, et toucher un test ouvre tout de suite l'appareil photo.
- Mobile uniquement : pas de version bureau ni Windows. Téléphone droit ou couché (paysage : l'image à gauche, la consigne et le bouton à droite), lisible dès 360 px de large : pas de texte sous 11,5 px, le bouton principal visible sans faire défiler. La page est l'appli (PWA) ; `android/` l'embarque telle quelle dans une WebView.
- `js/color.js` (mesure) et `js/tests.js` (échelles JBL) n'ont pas de DOM et se testent avec `node tools/test.js` : le lancer après chaque changement de la lecture.
- Lecture « sur la carte » : la couleur du flacon est comparée aux cases de la même photo, jamais à des couleurs enregistrées. Les couleurs de `js/tests.js` ne servent qu'à l'affichage, au choix à la main et à la lecture flacon seul (pH 3,0–10, O₂).
- La couleur du liquide est la plus grande plage unie du rond lu (`Color.dominant`), jamais un point ni une moyenne : un reflet (lumière blanche ajoutée), le bord du verre ou une ombre ne doivent pas déplacer la valeur. Les tests « reflet large » de `tools/test.js` le vérifient.
- Suivi : une courbe par test (`chartHtml` dans `js/app.js`), un seul axe, la zone conseillée en bande verte, texte aux couleurs de texte ; la liste des mesures reste dessous.
- Batterie et fluidité : la visée s'analyse par minuterie (`FRAME_EVERY`, jamais à chaque rafraîchissement d'écran), la carte se suit d'une image à l'autre (`hint` de `Color.readCard`), on n'écrit dans la page que ce qui change (`setText`), l'appareil photo se coupe dès qu'on quitte la visée et se met en pause après 2 min sans geste (`restCamera`). Pas de `backdrop-filter` ni d'animation en boucle.
- `sw.js` sert le cache d'abord, sans réseau : un fichier web modifié n'arrive chez les utilisateurs que si `CACHE` augmente.
- Nouvelle version : `versionCode` / `versionName` dans `android/app/build.gradle.kts`, `APP_VERSION` dans `js/app.js`, `CACHE` dans `sw.js`, puis `tools/publish-apk.ps1 -Notes "…"`, commit et push.
- L'écran affiché est dans l'adresse sur le web (`?vue=suivi`, `?vue=reglages`, `?test=no3` ; `setUrl` dans `js/app.js`), pas dans l'appli Android : un lien copié rouvre le même écran. Jamais de mesure dans une adresse. Pas de `rel="canonical"` ni d'`og:url` sur cette page : ils renverraient l'aperçu d'un tel lien vers l'accueil.
- JBL est une marque de son propriétaire : garder la mention « projet indépendant » et ne reprendre ni logo ni visuel de la marque.
