// Les tests en gouttes JBL (gamme ProAquaTest) que l'appli sait lire.
//
// kind 'color' : test à carte de couleurs. steps = les cases de la carte (rangée « eau douce »), de la plus
//   faible à la plus forte valeur. c = couleur approchée de la case, relevée sur les photos des cartes
//   publiées par JBL et ramenée au blanc de la photo : elle sert tant que le test n'est pas étalonné
//   sur la vraie carte (menu du test → Étalonner). lt = la case se lit « moins de ».
//   card: true = carte à comparateur (9 cases B au-dessus de 9 ronds blancs A) : le flacon se pose sur la
//   carte et l'appli compare dans la même photo. Les autres se lisent en choisissant la couleur à la main
//   (ou, au choix, en visant le flacon seul après étalonnage).
// kind 'drops' : test par comptage de gouttes (titrage). perDrop = ce que vaut une goutte (flacon de 5 ml).
// wait  : temps d'attente avant lecture, en secondes (minuteur, modifiable dans l'appli).
// prep  : la préparation, en gestes courts, d'après la notice JBL (la notice de la boîte fait foi). Un seul
//   flacon : la couleur se compare sur la carte, le flacon témoin ne sert pas.
// zones : repères pour un aquarium d'eau douce, du plus bas au plus haut ; level = ok | warn | bad | info.
//   Ils suivent les notices et les bandes vert / jaune / rouge des cartes JBL.
(function (root) {
    'use strict';

    var INF = Infinity;

    root.EprouvetteTests = [
        {
            id: 'no3', card: true, sym: 'NO3', name: 'Nitrates', unit: 'mg/l', kind: 'color', wait: 600,
            prep: [
                'Mets 10 ml d\'eau de l\'aquarium dans un flacon.',
                'Ajoute 1 grande cuillère rase du réactif 1 (la poudre).',
                'Ajoute 6 gouttes du réactif 2.',
                'Ferme le flacon et secoue fort.'
            ],
            steps: [
                { v: 0.5, lt: true, c: '#fdfbf7' }, { v: 1, c: '#fffbba' }, { v: 3, c: '#fffd53' },
                { v: 5, c: '#fff903' }, { v: 15, c: '#ffed02' }, { v: 30, c: '#ffd303' },
                { v: 60, c: '#ffa40d' }, { v: 120, c: '#ff8513' }, { v: 200, c: '#ff6812' }
            ],
            zones: [
                { upTo: 29.9, level: 'ok', text: 'Sous les 30 mg/l conseillés en eau douce.' },
                { upTo: 59.9, level: 'warn', text: 'Un peu élevé : un changement d\'eau fera du bien.' },
                { upTo: INF, level: 'bad', text: 'Trop élevé : changement d\'eau, et vérifie la nourriture et la population.' }
            ]
        },
        {
            id: 'no2', card: true, sym: 'NO2', name: 'Nitrites', unit: 'mg/l', kind: 'color', wait: 300,
            prep: [
                'Mets 5 ml d\'eau de l\'aquarium dans un flacon.',
                'Ajoute 5 gouttes du réactif 1, puis mélange.',
                'Ajoute 5 gouttes du réactif 2, puis mélange.'
            ],
            steps: [
                { v: 0.01, lt: true, c: '#f4ef53' }, { v: 0.025, c: '#f9ed56' }, { v: 0.05, c: '#fde764' },
                { v: 0.1, c: '#fbbe60' }, { v: 0.2, c: '#fb8275' }, { v: 0.4, c: '#fc4590' },
                { v: 0.6, c: '#ec1665' }, { v: 0.8, c: '#dc0f5d' }, { v: 1, c: '#af064c' }
            ],
            zones: [
                { upTo: 0.05, level: 'ok', text: 'Rien à signaler : le filtre fait son travail.' },
                { upTo: 0.3, level: 'warn', text: 'Nourris moins et refais le test demain.' },
                { upTo: INF, level: 'bad', text: 'Dangereux pour les poissons : gros changement d\'eau maintenant.' }
            ]
        },
        {
            id: 'nh4', card: true, sym: 'NH4', name: 'Ammonium', unit: 'mg/l', kind: 'color', wait: 900,
            prep: [
                'Mets 5 ml d\'eau de l\'aquarium dans un flacon.',
                'Ajoute 4 gouttes du réactif 1, puis mélange.',
                'Ajoute 4 gouttes du réactif 2, puis mélange.',
                'Ajoute 5 gouttes du réactif 3, puis mélange.'
            ],
            steps: [
                { v: 0.05, lt: true, c: '#f5f92e' }, { v: 0.1, c: '#dff54f' }, { v: 0.2, c: '#cff261' },
                { v: 0.4, c: '#b2f085' }, { v: 0.6, c: '#92ef8c' }, { v: 1, c: '#0cefaa' },
                { v: 1.5, c: '#01eeba' }, { v: 3, c: '#01e8d5' }, { v: 5, c: '#00edfd' }
            ],
            zones: [
                { upTo: 0.07, level: 'ok', text: 'Rien de mesurable : c\'est ce qu\'il faut.' },
                { upTo: 0.3, level: 'warn', text: 'Attention si le pH dépasse 7 : l\'ammonium devient de l\'ammoniac, toxique.' },
                { upTo: INF, level: 'bad', text: 'Trop élevé : changement d\'eau, et vérifie le filtre.' }
            ]
        },
        {
            id: 'ph67', card: true, sym: 'pH', name: 'pH 6,0 – 7,6', unit: '', kind: 'color', wait: 180, ph: true,
            prep: [
                'Mets 5 ml d\'eau de l\'aquarium dans un flacon.',
                'Ajoute 4 gouttes de réactif, puis mélange.'
            ],
            steps: [
                { v: 6, c: '#f7fd00' }, { v: 6.2, c: '#e7f411' }, { v: 6.4, c: '#d5f454' },
                { v: 6.6, c: '#b5ef3b' }, { v: 6.8, c: '#77ec83' }, { v: 7, c: '#6aedaf' },
                { v: 7.2, c: '#15f3fd' }, { v: 7.4, c: '#00f3ff' }, { v: 7.6, c: '#00d7ff' }
            ],
            zones: [
                { upTo: 6.3, level: 'info', text: 'Eau acide : convient aux espèces d\'eau douce et acide.' },
                { upTo: 7.5, level: 'ok', text: 'Dans la plage qui convient à la plupart des poissons d\'eau douce.' },
                { upTo: INF, level: 'info', text: 'Eau alcaline : le test pH 7,4 – 9,0 donnera une lecture plus fine.' }
            ]
        },
        {
            id: 'ph79', card: true, sym: 'pH', name: 'pH 7,4 – 9,0', unit: '', kind: 'color', wait: 180, ph: true,
            prep: [
                'Mets 5 ml d\'eau de l\'aquarium dans un flacon.',
                'Ajoute 4 gouttes de réactif, puis mélange.'
            ],
            steps: [
                { v: 7.4, c: '#fa9701' }, { v: 7.6, c: '#fa7e01' }, { v: 7.8, c: '#fe7101' },
                { v: 8, c: '#f04905' }, { v: 8.2, c: '#cd351f' }, { v: 8.4, c: '#931d2a' },
                { v: 8.6, c: '#792048' }, { v: 8.8, c: '#442566' }, { v: 9, c: '#31278a' }
            ],
            zones: [
                { upTo: 7.5, level: 'ok', text: 'Proche du neutre : le test pH 6,0 – 7,6 sera plus précis.' },
                { upTo: 8.5, level: 'info', text: 'Eau alcaline : bien pour les espèces d\'eau dure, trop pour celles d\'eau acide.' },
                { upTo: INF, level: 'warn', text: 'pH très élevé pour un bac d\'eau douce.' }
            ]
        },
        {
            id: 'ph310', sym: 'pH', name: 'pH 3,0 – 10', unit: '', kind: 'color', wait: 300, ph: true,
            prep: [
                'Mets 5 ml d\'eau de l\'aquarium dans un flacon.',
                'Ajoute 5 gouttes de réactif, puis mélange.'
            ],
            steps: [
                { v: 3, c: '#dc0f06' }, { v: 4, c: '#df2028' }, { v: 4.5, c: '#e2421a' },
                { v: 5, c: '#e4660f' }, { v: 5.5, c: '#f89c00' }, { v: 6, c: '#fbb702' },
                { v: 6.5, c: '#cee702' }, { v: 7, c: '#aee525' }, { v: 7.5, c: '#75d967' },
                { v: 8, c: '#8cdd6d' }, { v: 8.5, c: '#01a94b' }, { v: 9, c: '#5b4fb2' },
                { v: 9.5, c: '#2f2181' }, { v: 10, c: '#2b1b76' }
            ],
            zones: [
                { upTo: 6.2, level: 'warn', text: 'Acide : confirme avec le test pH 6,0 – 7,6.' },
                { upTo: 8.2, level: 'ok', text: 'Vue d\'ensemble correcte ; les tests pH 6,0 – 7,6 ou 7,4 – 9,0 sont plus précis.' },
                { upTo: INF, level: 'warn', text: 'Très alcalin : confirme avec le test pH 7,4 – 9,0.' }
            ]
        },
        {
            id: 'po4', card: true, sym: 'PO4', name: 'Phosphates', unit: 'mg/l', kind: 'color', wait: 600,
            prep: [
                'Mets 10 ml d\'eau de l\'aquarium dans un flacon.',
                'Ajoute 1 petite cuillère du réactif 1.',
                'Ferme et secoue jusqu\'à ce que la poudre ait fondu.',
                'Ajoute 10 gouttes du réactif 2, puis mélange.'
            ],
            steps: [
                { v: 0.02, lt: true, c: '#fafcf1' }, { v: 0.05, c: '#f0f9f5' }, { v: 0.1, c: '#effaff' },
                { v: 0.2, c: '#e2f3ff' }, { v: 0.4, c: '#bde1fe' }, { v: 0.6, c: '#94c1fc' },
                { v: 0.8, c: '#5daffb' }, { v: 1.2, c: '#1874e6' }, { v: 1.8, c: '#104ed0' }
            ],
            zones: [
                { upTo: 0.3, level: 'ok', text: 'Bon niveau : peu de quoi nourrir les algues.' },
                { upTo: 1, level: 'warn', text: 'Élevé : les algues vont en profiter (correct dans un bac très planté et fertilisé).' },
                { upTo: INF, level: 'bad', text: 'Trop élevé : changement d\'eau, moins de nourriture.' }
            ]
        },
        {
            id: 'fe', card: true, sym: 'Fe', name: 'Fer', unit: 'mg/l', kind: 'color', wait: 600,
            prep: [
                'Mets 5 ml d\'eau de l\'aquarium dans un flacon.',
                'Ajoute 5 gouttes de réactif, puis mélange.'
            ],
            steps: [
                { v: 0.02, lt: true, c: '#f7f6f6' }, { v: 0.05, c: '#f7e9ed' }, { v: 0.1, c: '#f6dbea' },
                { v: 0.2, c: '#f2cbe6' }, { v: 0.4, c: '#e0acd8' }, { v: 0.6, c: '#d192ce' },
                { v: 0.8, c: '#c97fc7' }, { v: 1, c: '#b35db6' }, { v: 1.5, c: '#933fa7' }
            ],
            zones: [
                { upTo: 0.04, level: 'info', text: 'Pas de fer mesurable : à compléter si le bac est planté.' },
                { upTo: 0.5, level: 'ok', text: 'Bon niveau pour les plantes.' },
                { upTo: 0.7, level: 'warn', text: 'Plus qu\'il n\'en faut : réduis l\'engrais.' },
                { upTo: INF, level: 'bad', text: 'Trop élevé : changement d\'eau et pause sur l\'engrais.' }
            ]
        },
        {
            id: 'sio2', card: true, sym: 'SiO2', name: 'Silicates', unit: 'mg/l', kind: 'color', wait: 180,
            prep: [
                'Mets 10 ml d\'eau de l\'aquarium dans un flacon.',
                'Ajoute 10 gouttes du réactif 1, mélange, attends 3 minutes.',
                'Ajoute 10 gouttes du réactif 2, mélange, attends 3 minutes.',
                'Ajoute 1 petite cuillère du réactif 3, puis secoue.'
            ],
            steps: [
                { v: 0.1, lt: true, c: '#eff60d' }, { v: 0.2, c: '#d0ed1e' }, { v: 0.4, c: '#bce71b' },
                { v: 0.8, c: '#9ce96d' }, { v: 1.2, c: '#7ce56d' }, { v: 1.6, c: '#5ae082' },
                { v: 2, c: '#1fbc7b' }, { v: 3, c: '#1e6060' }, { v: 6, c: '#26293e' }
            ],
            zones: [
                { upTo: 0.3, level: 'ok', text: 'Bon niveau.' },
                { upTo: 1.9, level: 'warn', text: 'Acceptable, mais les algues brunes (diatomées) aiment ça.' },
                { upTo: INF, level: 'bad', text: 'Élevé : risque d\'algues brunes, envisage une résine anti-silicates.' }
            ]
        },
        {
            id: 'cu', card: true, sym: 'Cu', name: 'Cuivre', unit: 'mg/l', kind: 'color', wait: 900,
            prep: [
                'Mets 5 ml d\'eau de l\'aquarium dans un flacon.',
                'Ajoute 5 gouttes du réactif 1, puis mélange.',
                'Ajoute 5 gouttes du réactif 2, puis mélange.'
            ],
            steps: [
                { v: 0.05, lt: true, c: '#fcfcfc' }, { v: 0.1, c: '#f6fbfe' }, { v: 0.2, c: '#e5f6ff' },
                { v: 0.3, c: '#d4ecff' }, { v: 0.45, c: '#c2e2ff' }, { v: 0.6, c: '#a3d7ff' },
                { v: 0.8, c: '#83d0ff' }, { v: 1.2, c: '#39baff' }, { v: 1.6, c: '#288cfb' }
            ],
            zones: [
                { upTo: 0.07, level: 'ok', text: 'Pas de cuivre mesurable : c\'est ce qu\'il faut.' },
                { upTo: 0.25, level: 'warn', text: 'Du cuivre est présent : dangereux pour crevettes et escargots.' },
                { upTo: INF, level: 'bad', text: 'Niveau toxique hors traitement : changement d\'eau et charbon actif.' }
            ]
        },
        {
            id: 'o2', sym: 'O2', name: 'Oxygène', unit: 'mg/l', kind: 'color', wait: 600,
            prep: [
                'Remplis le flacon à ras bord, sous l\'eau de l\'aquarium.',
                'Ajoute 6 gouttes du réactif 1, puis 6 gouttes du réactif 2.',
                'Ferme sans bulle d\'air et secoue 30 secondes.',
                'Ouvre, ajoute 6 gouttes du réactif 3, ferme et secoue 30 secondes.'
            ],
            steps: [
                { v: 0.2, lt: true, c: '#f9f500' }, { v: 1, c: '#ff8a01' }, { v: 2, c: '#ff7103' },
                { v: 4, c: '#fd2f05' }, { v: 6, c: '#ff100b' }, { v: 8, c: '#fb190c' },
                { v: 10, c: '#cc110c' }
            ],
            zones: [
                { upTo: 3, level: 'bad', text: 'Trop peu d\'oxygène : brasse la surface ou ajoute une aération.' },
                { upTo: 5, level: 'warn', text: 'Un peu juste : augmente le brassage de surface.' },
                { upTo: INF, level: 'ok', text: 'Bonne oxygénation.' }
            ]
        },
        {
            id: 'kh', sym: 'KH', name: 'Dureté carbonatée', unit: '°dKH', kind: 'drops', perDrop: 1,
            change: 'du bleu au jaune-orangé',
            prep: [
                'Mets 5 ml d\'eau de l\'aquarium dans le flacon.'
            ],
            zones: [
                { upTo: 3.9, level: 'warn', text: 'KH bas : le pH peut chuter brutalement.' },
                { upTo: 16, level: 'ok', text: 'Bon pouvoir tampon : le pH reste stable.' },
                { upTo: INF, level: 'info', text: 'Eau très tamponnée : difficile d\'y faire baisser le pH.' }
            ]
        },
        {
            id: 'gh', sym: 'GH', name: 'Dureté totale', unit: '°dGH', kind: 'drops', perDrop: 1,
            change: 'du rouge au vert',
            prep: [
                'Mets 5 ml d\'eau de l\'aquarium dans le flacon.'
            ],
            zones: [
                { upTo: 7.9, level: 'info', text: 'Eau douce : bien pour les espèces d\'eau douce et acide.' },
                { upTo: 25, level: 'ok', text: 'Dureté qui convient à la plupart des poissons et des plantes.' },
                { upTo: INF, level: 'info', text: 'Eau très dure : bien pour les vivipares et les cichlidés africains.' }
            ]
        }
    ];
})(typeof self !== 'undefined' ? self : globalThis);
