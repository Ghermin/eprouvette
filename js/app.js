// Interface d'Éprouvette : accueil, lecture d'un test à l'appareil photo, comptage de gouttes,
// étalonnage, minuteur, suivi et réglages. La logique de couleur est dans color.js, les tests dans tests.js.
(function () {
    'use strict';

    var APP_VERSION = '1.0.0';
    var STORE_KEY = 'eprouvette.v1';
    var SITE_URL = 'https://ghermin.github.io/eprouvette/';
    var UPDATE_INFO_URL = SITE_URL + 'dist/version.json';
    var UPDATE_APK_URL = SITE_URL + 'dist/eprouvette.apk';

    var Color = window.EprouvetteColor;
    var TESTS = window.EprouvetteTests;
    var Native = window.EprouvetteNative;
    var native = Native.available;

    var FRAME = 200;          // côté de l'image analysée, en pixels
    var FRAME_EVERY = 110;    // ms entre deux analyses
    var MAX_D_CALIB = 20;     // écart toléré à l'échelle quand le test est étalonné…
    var MAX_D_CARD = 34;      // …et sur la carte : le liquide n'a jamais tout à fait la couleur de l'encre
    var MAX_D_DEFAULT = 42;   // …et tant qu'il ne l'est pas (couleurs de départ approchées)
    var KEEP = 400;           // mesures gardées par test

    function $(sel, root) { return (root || document).querySelector(sel); }
    function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

    // ------------------------------------------------------------------ état

    function emptyState() {
        return { v: 1, hidden: {}, measures: [], calib: {}, waits: {}, modes: {}, timer: null, zoom: null };
    }

    function sanitize(raw) {
        var s = emptyState();
        if (!raw || typeof raw !== 'object') return s;
        var ids = TESTS.map(function (t) { return t.id; });
        if (raw.hidden && typeof raw.hidden === 'object') {
            ids.forEach(function (id) { if (raw.hidden[id] === true) s.hidden[id] = true; });
        }
        if (Array.isArray(raw.measures)) {
            raw.measures.forEach(function (m) {
                if (!m || ids.indexOf(m.test) < 0 || typeof m.value !== 'number' || !isFinite(m.value)) return;
                var at = new Date(m.at);
                if (isNaN(at.getTime())) return;
                s.measures.push({
                    id: String(m.id || at.getTime() + '-' + s.measures.length),
                    test: m.test, value: m.value, lt: m.lt === true, gt: m.gt === true,
                    at: at.toISOString(), src: ['camera', 'manual', 'drops'].indexOf(m.src) >= 0 ? m.src : 'camera',
                    hex: /^#[0-9a-f]{6}$/i.test(m.hex || '') ? m.hex : null
                });
            });
        }
        if (raw.calib && typeof raw.calib === 'object') {
            TESTS.forEach(function (t) {
                var c = raw.calib[t.id];
                if (t.kind !== 'color' || !c || !Array.isArray(c.pts) || c.pts.length !== t.steps.length) return;
                var pts = c.pts.map(function (p) {
                    return Array.isArray(p) && p.length === 3 && p.every(function (x) { return typeof x === 'number' && isFinite(x); }) ? p : null;
                });
                if (pts.some(Boolean)) s.calib[t.id] = { pts: pts, at: String(c.at || '') };
            });
        }
        if (raw.waits && typeof raw.waits === 'object') {
            ids.forEach(function (id) {
                var w = Number(raw.waits[id]);
                if (w >= 30 && w <= 3600) s.waits[id] = Math.round(w);
            });
        }
        if (raw.modes && typeof raw.modes === 'object') {
            TESTS.forEach(function (t) { if (t.card && raw.modes[t.id] === 'aim') s.modes[t.id] = 'aim'; });
        }
        if (raw.timer && ids.indexOf(raw.timer.test) >= 0 && Number(raw.timer.end) > 0) {
            s.timer = { test: raw.timer.test, end: Number(raw.timer.end) };
        }
        if (Number(raw.zoom) >= 1) s.zoom = Number(raw.zoom);
        return s;
    }

    function load() {
        try {
            return sanitize(JSON.parse(localStorage.getItem(STORE_KEY) || 'null'));
        } catch (e) {
            return emptyState();
        }
    }

    function save() {
        try {
            localStorage.setItem(STORE_KEY, JSON.stringify(state));
        } catch (e) {
            toast('Enregistrement impossible : stockage plein ou bloqué.');
        }
    }

    var state = load();

    // ------------------------------------------------------------------ petits outils

    function esc(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    // « NO3 » → NO<sub>3</sub>
    function symHtml(sym) { return esc(sym).replace(/(\d+)/g, '<sub>$1</sub>'); }

    function testById(id) {
        for (var i = 0; i < TESTS.length; i++) if (TESTS[i].id === id) return TESTS[i];
        return null;
    }

    function fmt(v, decimals) {
        return Number(v).toLocaleString('fr-FR', { maximumFractionDigits: decimals == null ? 3 : decimals });
    }

    function unitOf(test) { return test.unit ? ' ' + test.unit : ''; }

    function fmtMeasure(test, m) {
        return (m.lt ? '< ' : m.gt ? '≥ ' : '') + fmt(m.value) + unitOf(test);
    }

    function stepLabel(test, i) {
        var s = test.steps[i];
        return (s.lt ? '<' : '') + fmt(s.v);
    }

    function zoneFor(test, value) {
        for (var i = 0; i < test.zones.length; i++) if (value <= test.zones[i].upTo) return test.zones[i];
        return test.zones[test.zones.length - 1];
    }

    var LEVEL_NAME = { ok: 'Bon', warn: 'À surveiller', bad: 'À corriger', info: 'Repère' };

    function measuresOf(id) {
        return state.measures.filter(function (m) { return m.test === id; })
            .sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    }

    function lastOf(id) { return measuresOf(id)[0] || null; }

    function ago(iso) {
        var ms = Date.now() - new Date(iso).getTime();
        var min = Math.round(ms / 60000);
        if (min < 1) return 'à l\'instant';
        if (min < 60) return 'il y a ' + min + ' min';
        var h = Math.round(min / 60);
        if (h < 24) return 'il y a ' + h + ' h';
        var d = Math.round(h / 24);
        if (d === 1) return 'hier';
        if (d < 31) return 'il y a ' + d + ' j';
        return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
    }

    function when(iso) {
        return new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    }

    function clock(seconds) {
        seconds = Math.max(0, Math.ceil(seconds));
        return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    }

    function vibrate(pattern) {
        try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* pas de vibreur */ }
    }

    // Couleurs de l'échelle d'un test : celles de la carte étalonnée, sinon celles de départ.
    function refPoints(test) {
        var calib = state.calib[test.id];
        return test.steps.map(function (s, i) {
            return calib && calib.pts[i] ? calib.pts[i] : Color.hexToLab(s.c);
        });
    }

    function stepHex(test, i) {
        var calib = state.calib[test.id];
        return calib && calib.pts[i] ? Color.labToHex(calib.pts[i]) : test.steps[i].c;
    }

    function scaleGradient(test) {
        return 'linear-gradient(90deg, ' + test.steps.map(function (s, i) { return stepHex(test, i); }).join(', ') + ')';
    }

    // Comment se lit un test : 'card' (flacon posé sur la carte, comparaison dans la même photo),
    // 'aim' (flacon seul visé sur du blanc, échelle étalonnée) ou 'drops' (comptage de gouttes).
    function modeOf(test) {
        if (test.kind !== 'color') return 'drops';
        return test.card && state.modes[test.id] !== 'aim' ? 'card' : 'aim';
    }

    function subLabel(test) {
        if (test.kind !== 'color') return symHtml(test.sym) + ' · une goutte = ' + esc(fmt(test.perDrop)) + ' ' + esc(test.unit);
        return symHtml(test.sym) + (test.unit ? ' · ' + esc(test.unit) : '')
            + (modeOf(test) === 'card' ? ' · sur la carte' : state.calib[test.id] ? ' · étalonné' : ' · couleurs de départ');
    }

    // Position sur l'échelle → valeur affichée (« moins de » sous la première case, « au moins » à la dernière).
    function valueFromT(test, t) {
        var last = test.steps.length - 1;
        var r = Color.roundOnScale(test.steps, t);
        var lt = !!test.steps[0].lt && t < 0.25;
        var gt = t > last - 0.04;
        var value = lt ? test.steps[0].v : gt ? test.steps[last].v : r.value;
        return { value: value, lt: lt, gt: gt, text: (lt ? '< ' : gt ? '≥ ' : '') + fmt(value, lt || gt ? 3 : r.decimals) };
    }

    // ------------------------------------------------------------------ toast et feuille

    var toastTimer = 0;
    function toast(text, action) {
        var el = $('[data-toast]');
        el.textContent = text;
        if (action) {
            var b = document.createElement('button');
            b.type = 'button';
            b.textContent = action.label;
            b.addEventListener('click', function () { el.hidden = true; action.onClick(); });
            el.appendChild(b);
        }
        el.hidden = true;
        void el.offsetWidth;
        el.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { el.hidden = true; }, action ? 7000 : 3200);
    }

    var sheetOnClose = null;
    function openSheet(html, onClose) {
        $('[data-sheet-body]').innerHTML = html;
        $('[data-sheet]').hidden = false;
        $('[data-backdrop]').hidden = false;
        sheetOnClose = onClose || null;
    }

    function closeSheet() {
        var sheet = $('[data-sheet]');
        if (sheet.hidden) return false;
        sheet.hidden = true;
        $('[data-backdrop]').hidden = true;
        var cb = sheetOnClose;
        sheetOnClose = null;
        if (cb) cb();
        return true;
    }

    // ------------------------------------------------------------------ navigation

    var view = 'home';
    var current = null; // test ouvert

    function show(name) {
        view = name;
        $$('[data-view]').forEach(function (s) { s.hidden = s.getAttribute('data-view') !== name; });
        $$('[data-nav]').forEach(function (b) {
            if (b.getAttribute('data-nav') === name) b.setAttribute('aria-current', 'page');
            else b.removeAttribute('aria-current');
        });
        document.documentElement.classList.toggle('is-test', name === 'test');
        window.scrollTo(0, 0);
        if (name === 'home') renderHome();
        if (name === 'track') renderTrack();
        if (name === 'settings') renderSettings();
    }

    function leaveTest() {
        stopCamera();
        calib.on = false;
        card.frozen = null;
        card.last = null;
        current = null;
        Native.keepAwake(false);
        releaseWake();
        show('home');
    }

    // Retour (bouton de l'appli, geste Android, bouton du navigateur). Renvoie false s'il n'y a plus rien à fermer.
    function back() {
        if (closeSheet()) return true;
        if (view === 'test') {
            if (calib.on) { endCalibration(false); return true; }
            leaveTest();
            return true;
        }
        if (view !== 'home') { show('home'); return true; }
        return false;
    }

    // ------------------------------------------------------------------ accueil

    function co2Estimate() {
        var kh = lastOf('kh'), ph = null;
        TESTS.forEach(function (t) {
            if (!t.ph) return;
            var m = lastOf(t.id);
            if (m && (!ph || m.at > ph.at)) ph = m;
        });
        if (!kh || !ph || kh.value <= 0) return null;
        return { value: 3 * kh.value * Math.pow(10, 7 - ph.value), ph: ph.value, kh: kh.value };
    }

    function renderHome() {
        var shown = TESTS.filter(function (t) { return !state.hidden[t.id]; });
        var bad = [], warn = [], latest = null, measured = 0;
        shown.forEach(function (t) {
            var m = lastOf(t.id);
            if (!m) return;
            measured++;
            if (!latest || m.at > latest) latest = m.at;
            var z = zoneFor(t, m.value);
            if (z.level === 'bad') bad.push({ t: t, m: m });
            if (z.level === 'warn') warn.push({ t: t, m: m });
        });

        var hero = $('[data-hero]');
        var title, text, chips = bad.concat(warn);
        if (!measured) {
            title = 'Prêt pour le premier test';
            text = 'Choisis un test, pose le flacon sur la carte de couleurs et photographie du dessus : l\'appli entoure la case qui correspond.';
        } else if (bad.length) {
            title = bad.length === 1 ? 'Une valeur à corriger' : bad.length + ' valeurs à corriger';
            text = zoneFor(bad[0].t, bad[0].m.value).text;
        } else if (warn.length) {
            title = warn.length === 1 ? 'Une valeur à surveiller' : warn.length + ' valeurs à surveiller';
            text = zoneFor(warn[0].t, warn[0].m.value).text;
        } else {
            title = 'Tout va bien dans le bac';
            text = measured === 1 ? 'La dernière mesure est dans les repères.' : 'Les ' + measured + ' dernières mesures sont dans les repères.';
        }
        hero.innerHTML = '<p class="hero__kicker">' + (latest ? 'dernier test ' + esc(ago(latest)) : 'aquarium d\'eau douce') + '</p>'
            + '<p class="hero__title">' + esc(title) + '</p>'
            + '<p class="hero__text">' + esc(text) + '</p>'
            + (chips.length ? '<ul class="hero__chips" role="list">' + chips.map(function (c) {
                return '<li>' + symHtml(c.t.sym) + ' ' + esc(fmtMeasure(c.t, c.m)) + '</li>';
            }).join('') + '</ul>' : '');

        var html = shown.map(function (t) {
            var m = lastOf(t.id);
            var z = m ? zoneFor(t, m.value) : null;
            return '<li><button type="button" class="tile" data-test="' + t.id + '">'
                + (t.kind === 'color' ? '<span class="tile__band" style="background:' + scaleGradient(t) + '"></span>' : '')
                + '<span class="tile__sym">' + symHtml(t.sym) + '</span>'
                + '<span class="tile__name">' + esc(t.name) + '</span>'
                + (m
                    ? '<span class="tile__val">' + esc(fmtMeasure(t, m)) + '<small>' + esc(ago(m.at)) + '</small></span>'
                        + '<span class="tile__dot lvl-' + z.level + '" title="' + esc(LEVEL_NAME[z.level]) + '"></span>'
                    : '<span class="tile__val tile__val--none">' + { card: 'photo sur la carte', aim: 'viser le flacon', drops: 'compter les gouttes' }[modeOf(t)] + '</span>')
                + '</button></li>';
        }).join('');

        var co2 = co2Estimate();
        if (co2) {
            var lvl = co2.value < 10 ? 'info' : co2.value <= 30 ? 'ok' : 'bad';
            var txt = co2.value < 10 ? 'peu de CO₂ pour les plantes' : co2.value <= 30 ? 'bon niveau pour les plantes' : 'trop : les poissons peuvent manquer d\'air';
            html += '<li class="tile tile--derived"><span class="tile__sym">' + symHtml('CO2') + '</span>'
                + '<span class="tile__name">estimé depuis le pH ' + esc(fmt(co2.ph)) + ' et le KH ' + esc(fmt(co2.kh)) + '</span>'
                + '<span class="tile__val">≈ ' + esc(fmt(co2.value, co2.value < 10 ? 1 : 0)) + ' mg/l<small>' + esc(txt) + '</small></span>'
                + '<span class="tile__dot lvl-' + lvl + '"></span></li>';
        }
        $('[data-tiles]').innerHTML = html;
        $('[data-tiles-hint]').hidden = shown.length > 0;
        $('[data-top-sub]').textContent = measured ? measured + (measured > 1 ? ' tests suivis' : ' test suivi') : '';
        renderTimer();
    }

    // ------------------------------------------------------------------ historique

    function logHtml(test, list) {
        return '<ul class="log" role="list">' + list.map(function (m) {
            var z = zoneFor(test, m.value);
            return '<li><span class="log__dot lvl-' + z.level + '"></span>'
                + '<span class="log__val">' + esc(fmtMeasure(test, m)) + '</span>'
                + '<span class="log__when">' + esc(when(m.at)) + '</span>'
                + '<button type="button" class="log__del" data-del="' + esc(m.id) + '" aria-label="Supprimer cette mesure">'
                + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></li>';
        }).join('') + '</ul>';
    }

    function renderTestHistory() {
        if (!current) return;
        var list = measuresOf(current.id).slice(0, 6);
        $('[data-test-history]').innerHTML = list.length
            ? logHtml(current, list)
            : '<p class="empty">Aucune mesure pour ce test.</p>';
    }

    // Courbe des dernières mesures. Tests à carte : l'axe suit les cases de l'échelle (régulier à l'œil).
    function sparkHtml(test, list) {
        var pts = list.slice(0, 24).reverse();
        if (pts.length < 2) return '';
        var W = 320, H = 70, pad = 8;
        var pos = function (v) { return test.kind === 'color' ? Color.positionOf(test.steps, v) : v; };
        var ys = pts.map(function (m) { return pos(m.value); });
        var lo, hi;
        if (test.kind === 'color') { lo = 0; hi = test.steps.length - 1; }
        else { lo = Math.min.apply(null, ys); hi = Math.max.apply(null, ys); if (hi - lo < 4) { hi = lo + 4; } lo = Math.max(0, lo - 1); }
        var x = function (i) { return pad + i * (W - 2 * pad) / (pts.length - 1); };
        var y = function (p) { return H - pad - (p - lo) / (hi - lo || 1) * (H - 2 * pad); };
        var d = ys.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p).toFixed(1); }).join('');
        var zone = '';
        var okZone = test.zones.filter(function (z) { return z.level === 'ok'; })[0];
        if (okZone) {
            var idx = test.zones.indexOf(okZone);
            var from = idx ? pos(test.zones[idx - 1].upTo) : lo;
            var to = okZone.upTo === Infinity ? hi : pos(okZone.upTo);
            var y1 = y(Math.min(hi, to)), y2 = y(Math.max(lo, from));
            if (y2 > y1) zone = '<rect class="spark__zone" x="0" width="' + W + '" y="' + y1.toFixed(1) + '" height="' + (y2 - y1).toFixed(1) + '" rx="4"/>';
        }
        var last = pts[pts.length - 1];
        var lvl = zoneFor(test, last.value).level;
        return '<svg class="spark" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Évolution des ' + pts.length + ' dernières mesures">'
            + zone + '<path class="spark__line" d="' + d + '"/>'
            + '<circle class="spark__dot" cx="' + x(pts.length - 1).toFixed(1) + '" cy="' + y(ys[ys.length - 1]).toFixed(1) + '" r="5" style="fill:var(--' + (lvl === 'info' ? 'pg-muted' : lvl) + ')"/></svg>';
    }

    function renderTrack() {
        var html = TESTS.map(function (t) {
            var list = measuresOf(t.id);
            if (!list.length) return '';
            return '<div class="card track"><div class="track__head"><span class="sym">' + symHtml(t.sym) + '</span>'
                + '<span>' + esc(t.name) + '</span><span class="track__last">' + esc(fmtMeasure(t, list[0])) + '</span></div>'
                + sparkHtml(t, list)
                + '<details><summary>' + list.length + (list.length > 1 ? ' mesures' : ' mesure') + ' · dernière ' + esc(ago(list[0].at)) + '</summary>'
                + logHtml(t, list.slice(0, 40)) + '</details></div>';
        }).join('');
        $('[data-track]').innerHTML = html || '<p class="empty">Le suivi se remplira avec tes mesures : chaque test aura sa courbe.</p>';
    }

    function deleteMeasure(id) {
        var kept = state.measures.filter(function (m) { return m.id !== id; });
        if (kept.length === state.measures.length) return;
        var removed = state.measures;
        state.measures = kept;
        save();
        if (view === 'track') renderTrack();
        if (view === 'test') renderTestHistory();
        toast('Mesure supprimée', {
            label: 'Annuler',
            onClick: function () {
                state.measures = removed;
                save();
                if (view === 'track') renderTrack();
                if (view === 'test') renderTestHistory();
                if (view === 'home') renderHome();
            }
        });
    }

    function addMeasure(test, value, extra) {
        var m = {
            id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            test: test.id, value: value, lt: !!(extra && extra.lt), gt: !!(extra && extra.gt),
            at: new Date().toISOString(), src: (extra && extra.src) || 'camera', hex: (extra && extra.hex) || null
        };
        state.measures.push(m);
        var mine = measuresOf(test.id);
        if (mine.length > KEEP) {
            var drop = {};
            mine.slice(KEEP).forEach(function (x) { drop[x.id] = true; });
            state.measures = state.measures.filter(function (x) { return !drop[x.id]; });
        }
        save();
        return m;
    }

    function showResult(test, m) {
        var z = zoneFor(test, m.value);
        vibrate(30);
        openSheet(
            '<h3>Mesure enregistrée</h3>'
            + '<div class="result">'
            + (m.hex ? '<span class="result__swatch" style="background:' + m.hex + '"></span>' : '')
            + '<span class="result__num">' + esc((m.lt ? '< ' : m.gt ? '≥ ' : '') + fmt(m.value))
            + (test.unit ? ' <small>' + esc(test.unit) + '</small>' : '') + '</span></div>'
            + '<div class="verdict is-' + z.level + '"><b>' + symHtml(test.sym) + ' · ' + esc(LEVEL_NAME[z.level]) + '</b>' + esc(z.text) + '</div>'
            + (test.kind === 'color' && modeOf(test) === 'aim' && !state.calib[test.id] && m.src === 'camera'
                ? '<p>Lecture avec les couleurs de départ, approchées. Étalonne ce test sur ta carte pour une valeur fiable.</p>' : '')
            + '<div class="btn-col"><button type="button" class="btn btn--primary" data-action="result-done">Terminé</button>'
            + '<button type="button" class="btn" data-action="sheet-close">Refaire une lecture</button></div>',
            function () { if (card.frozen) retake(); }
        );
        renderTestHistory();
    }

    // ------------------------------------------------------------------ écran d'un test

    var reading = null; // dernière lecture stable de l'appareil photo
    var drops = 0;

    function openTest(id, fromHistory) {
        var test = testById(id);
        if (!test) return;
        current = test;
        calib.on = false;
        drops = 0;
        reading = null;
        $('[data-test-name]').textContent = test.name;
        $$('[data-mode]').forEach(function (el) { el.hidden = el.getAttribute('data-mode') !== test.kind; });
        if (test.kind === 'color') {
            setCalibUi(false);
            setupReadMode();
        } else {
            $('[data-test-sub]').innerHTML = subLabel(test);
            $('[data-how-list]').innerHTML = '<li>' + esc(test.prep) + '</li>'
                + '<li>Touche le bouton à chaque goutte ajoutée.</li>'
                + '<li>Arrête dès que la couleur vire ' + esc(test.change) + ' : le nombre de gouttes donne la valeur.</li>';
            $('[data-drops-how]').textContent = 'Touche le bouton à chaque goutte, jusqu\'au virage ' + test.change + '.';
            renderDrops();
        }
        $('[data-how]').open = false;
        show('test');
        renderTestHistory();
        renderTimer();
        if (!native && !fromHistory) {
            try { history.pushState({ test: id }, ''); } catch (e) { /* navigation sans historique */ }
        }
        if (test.kind === 'color') {
            Native.keepAwake(true);
            requestWake();
            startCamera();
        }
    }

    // Prépare l'écran de lecture selon le mode du test : sur la carte, ou flacon seul.
    function setupReadMode() {
        var test = current, onCard = modeOf(test) === 'card';
        card.frozen = null;
        card.last = null;
        card.ts = [];
        $('[data-test-sub]').innerHTML = subLabel(test);
        $('[data-cam]').classList.toggle('cam--card', onCard);
        // (un élément SVG n'a pas de propriété « hidden » : on pose l'attribut)
        $('[data-card]').toggleAttribute('hidden', !onCard);
        $('[data-aim]').toggleAttribute('hidden', onCard);
        var notice = '<li>' + esc(test.prep) + ' <em>La notice de ta boîte fait foi.</em></li>';
        $('[data-how-list]').innerHTML = onCard
            ? notice
                + '<li>Pose la carte à plat, en pleine lumière. Pose dessus le flacon avec réactif, ouvert et sans le bloc gris, sur un rond blanc de la rangée A : celui du milieu de préférence.</li>'
                + '<li>Tiens le téléphone bien au-dessus du flacon, les cercles de l\'écran sur ceux de la carte. La photo se prend toute seule et l\'appli entoure la case qui correspond.</li>'
                + '<li>Le flacon témoin (eau sans réactif) n\'est utile que si ton eau est nettement teintée.</li>'
            : notice
                + '<li>Pose le flacon ouvert sur une feuille blanche, en pleine lumière, sans ombre dessus.</li>'
                + '<li>Tiens le téléphone au-dessus, le cercle sur le liquide. Quand la lecture est stable, enregistre.</li>'
                + '<li>Sans la carte sous le flacon, étalonne une fois le test sur ta carte de couleurs (menu ⋮).</li>';
        renderScale();
        resetReadUi();
        if (onCard) drawGuide(null);
    }

    function renderScale() {
        var test = current;
        var n = test.steps.length;
        var skip = n > 9 ? 2 : 1;
        $('[data-scale]').innerHTML = '<span class="scale__pin" data-pin></span>'
            + '<div class="scale__cells">' + test.steps.map(function (s, i) {
                return '<span style="background:' + stepHex(test, i) + '"></span>';
            }).join('') + '</div>'
            + '<div class="scale__labels">' + test.steps.map(function (s, i) {
                return '<span>' + ((i % skip === 0 || i === n - 1) && !(skip > 1 && i === n - 2 && (n - 1) % skip) ? esc(stepLabel(test, i)) : '') + '</span>';
            }).join('') + '</div>';
        $('[data-read-unit]').textContent = test.unit;
    }

    function setPin(t) {
        var pin = $('[data-pin]');
        if (!pin || !current) return;
        if (t == null) { pin.classList.remove('is-on'); return; }
        pin.style.left = ((t + 0.5) / current.steps.length * 100) + '%';
        pin.classList.add('is-on');
    }

    function resetReadUi() {
        $('[data-read-num]').textContent = '–';
        $('[data-read-swatch]').style.background = '';
        $('[data-read-msg]').textContent = '';
        var st = $('[data-read-state]');
        st.textContent = 'en attente';
        st.className = 'read__state';
        setPin(null);
        var onCard = current && modeOf(current) === 'card';
        var saveBtn = $('[data-action="save-read"]');
        saveBtn.disabled = true;
        saveBtn.textContent = onCard ? 'Prendre la photo' : 'Enregistrer la mesure';
        $('[data-action="retake"]').hidden = true;
        $('[data-action="calib-capture"]').disabled = true;
        $('[data-cam]').classList.remove('is-stable', 'is-frozen');
        var tip = $('[data-cam-tip]');
        tip.textContent = onCard ? 'Cale les cercles sur les cases de la carte' : 'Flacon sur du blanc, cercle sur le liquide';
        tip.classList.remove('is-warn');
    }

    // ------------------------------------------------------------------ appareil photo

    var cam = {
        stream: null, track: null, caps: {}, raf: 0, last: 0, starting: false,
        torch: false, zooms: [], zoom: 1, ev: 0, clipSince: 0, demoTimer: 0,
        canvas: document.createElement('canvas'), ctx: null,
        lab: null, labs: []
    };
    cam.canvas.width = cam.canvas.height = FRAME;
    cam.ctx = cam.canvas.getContext('2d', { willReadFrequently: true });

    // Lecture sur la carte : image 16:10, gabarit centré sur le rond du milieu de la rangée A.
    var CW = 640, CH = 400;
    var GUIDE = { cx: CW / 2, cy: CH / 2, s: CW / 10.6 };
    var card = { canvas: document.createElement('canvas'), ctx: null, frozen: null, last: null, ts: [] };
    card.canvas.width = CW;
    card.canvas.height = CH;
    card.ctx = card.canvas.getContext('2d', { willReadFrequently: true });

    var demo = (function () {
        var m = /[?&]demo=([0-9a-f]{6})/i.exec(location.search);
        return m ? '#' + m[1] : null;
    })();
    var demoVial = Number((/[?&]vial=([0-8])/.exec(location.search) || [0, 4])[1]);

    // Flux de démonstration (?demo=ffcc44) : pour essayer sans appareil photo. Flacon seul : une pastille de
    // couleur sur fond blanc. Sur la carte : une carte de synthèse, le flacon posé sur le rond du milieu.
    function demoStream() {
        var onCard = modeOf(current) === 'card';
        var c = document.createElement('canvas');
        c.width = onCard ? 960 : 480;
        c.height = onCard ? 600 : 480;
        var g = c.getContext('2d');
        var disc = function (x, y, r, fill, stroke, lw) {
            g.beginPath(); g.arc(x, y, r, 0, 7);
            if (fill) { g.fillStyle = fill; g.fill(); }
            if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 1; g.stroke(); }
        };
        var draw = function () {
            var grad = g.createLinearGradient(0, 0, c.width, c.height);
            grad.addColorStop(0, '#f1eee6');
            grad.addColorStop(1, '#dedad0');
            g.fillStyle = grad;
            g.fillRect(0, 0, c.width, c.height);
            var jx = Math.random(), jy = Math.random();
            if (!onCard) {
                disc(246, 250, 66, 'rgba(40,40,40,.18)');
                g.globalAlpha = 0.93; disc(240 + jx, 240 + jy, 58, demo); g.globalAlpha = 1;
                disc(222, 220, 7, 'rgba(255,255,255,.75)');
                return;
            }
            // carte un peu décalée et un peu plus petite que le gabarit, comme à main levée
            var s = 960 / 10.6 * 0.95, ox = 498 + jx, oy = 285 + jy, yTop = oy - 1.6 * s;
            g.fillStyle = '#f4f2ec';
            g.fillRect(ox - 5.4 * s, yTop - 1.5 * s, 10.5 * s, 3.9 * s);
            g.save();
            g.translate(ox, oy); g.rotate(0.035); g.translate(-ox, -oy);
            current.steps.forEach(function (st, i) {
                var x = ox + (i - 4) * s;
                disc(x, yTop, 0.47 * s, st.c);
                disc(x, oy, 0.47 * s, null, '#9a9a9a', 1.5);
                g.fillStyle = '#555'; g.font = '13px sans-serif'; g.textAlign = 'center';
                g.fillText(stepLabel(current, i), x, yTop - 0.75 * s);
            });
            var vx = ox + (demoVial - 4) * s;
            disc(vx, oy, 0.62 * s, 'rgba(200,206,204,.9)', '#4a4f4f', 4);
            disc(vx, oy, 0.42 * s, demo);
            disc(vx - 9, oy - 8, 4, 'rgba(255,255,255,.85)');
            g.restore();
        };
        draw();
        cam.demoTimer = setInterval(draw, 120);
        return c.captureStream(10);
    }

    function camError(text) {
        $('[data-cam-off-text]').textContent = text;
        $('[data-cam-off]').hidden = false;
    }

    function startCamera() {
        if (cam.stream || cam.starting || !current || current.kind !== 'color') return;
        $('[data-cam-off]').hidden = true;
        if (demo) { attach(demoStream()); return; }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            camError('Ce navigateur ne donne pas accès à l\'appareil photo. Tu peux saisir la valeur à la main.');
            return;
        }
        cam.starting = true;
        navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
        }).then(function (stream) {
            cam.starting = false;
            if (view !== 'test' || !current || current.kind !== 'color' || document.hidden) {
                stream.getTracks().forEach(function (t) { t.stop(); });
                return;
            }
            attach(stream);
        }).catch(function (e) {
            cam.starting = false;
            var denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
            camError(denied
                ? 'L\'appareil photo est bloqué. Autorise-le pour Éprouvette dans les réglages du téléphone, puis réessaie.'
                : 'Impossible d\'ouvrir l\'appareil photo' + (e && e.name ? ' (' + e.name + ')' : '') + '. Tu peux saisir la valeur à la main.');
        });
    }

    function attach(stream) {
        cam.stream = stream;
        cam.track = stream.getVideoTracks()[0] || null;
        cam.caps = {};
        try { if (cam.track && cam.track.getCapabilities) cam.caps = cam.track.getCapabilities() || {}; } catch (e) { cam.caps = {}; }
        cam.torch = false;
        cam.ev = 0;
        cam.clipSince = 0;
        cam.lab = null;
        cam.labs = [];
        if (card.frozen) retake();

        var z = cam.caps.zoom;
        cam.zooms = z && z.max > z.min ? [1, 2, 3].filter(function (v) { return v >= z.min && v <= z.max; }) : [];
        var zoomBtn = $('[data-action="zoom"]');
        zoomBtn.hidden = cam.zooms.length < 2;
        if (cam.zooms.length >= 2) {
            // 2× par défaut : on tient le téléphone plus haut, son ombre ne tombe plus sur le flacon.
            cam.zoom = cam.zooms.indexOf(state.zoom) >= 0 ? state.zoom : cam.zooms[1];
            applyCam({ zoom: cam.zoom });
            zoomBtn.textContent = cam.zoom + '×';
        }
        var torchBtn = $('[data-action="torch"]');
        torchBtn.hidden = !cam.caps.torch;
        torchBtn.setAttribute('aria-pressed', 'false');
        $('[data-cam]').classList.toggle('has-tools', !torchBtn.hidden || !zoomBtn.hidden);

        var video = $('[data-video]');
        video.srcObject = stream;
        var p = video.play();
        if (p && p.catch) p.catch(function () { /* relancé au prochain geste */ });
        cancelAnimationFrame(cam.raf);
        cam.raf = requestAnimationFrame(loop);
    }

    function applyCam(settings) {
        if (!cam.track || !cam.track.applyConstraints) return;
        cam.track.applyConstraints({ advanced: [settings] }).catch(function () { /* réglage refusé par l'appareil */ });
    }

    function stopCamera() {
        cancelAnimationFrame(cam.raf);
        cam.raf = 0;
        clearInterval(cam.demoTimer);
        if (cam.stream) cam.stream.getTracks().forEach(function (t) { t.stop(); });
        cam.stream = null;
        cam.track = null;
        var video = $('[data-video]');
        if (video) video.srcObject = null;
    }

    function loop(ts) {
        cam.raf = requestAnimationFrame(loop);
        if (ts - cam.last < FRAME_EVERY) return;
        cam.last = ts;
        var video = $('[data-video]');
        var vw = video.videoWidth, vh = video.videoHeight;
        if (!vw || !vh || video.readyState < 2) return;
        if (modeOf(current) === 'card' && !calib.on) {
            if (card.frozen) return;
            // La partie de l'image que montre le cadre 16:10.
            var cw = Math.min(vw, vh * CW / CH), ch = cw * CH / CW;
            card.ctx.drawImage(video, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, CW, CH);
            try {
                onCardFrame(Color.readCard(card.ctx.getImageData(0, 0, CW, CH).data, CW, CH, GUIDE));
            } catch (e) { /* image pas encore lisible */ }
            return;
        }
        // Le carré central de l'image : exactement ce que montre la visée.
        var side = Math.min(vw, vh);
        cam.ctx.drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, FRAME, FRAME);
        var res;
        try {
            res = Color.analyse(cam.ctx.getImageData(0, 0, FRAME, FRAME).data, FRAME);
        } catch (e) {
            return;
        }
        onFrame(res, ts);
    }

    function onFrame(res, ts) {
        var test = current;
        if (!test) return;
        var lab = Color.correct(res.sample, res.whiteOk ? res.white : null);
        // Lissage : suit lentement une couleur qui tremble, saute quand la visée change vraiment.
        if (!cam.lab || Color.dist(cam.lab, lab) > 14) { cam.lab = lab; cam.labs = []; }
        else cam.lab = [0, 1, 2].map(function (k) { return cam.lab[k] + (lab[k] - cam.lab[k]) * 0.3; });
        cam.labs.push(cam.lab);
        if (cam.labs.length > 7) cam.labs.shift();
        var steady = cam.labs.length >= 6 && cam.labs.every(function (p) { return Color.dist(p, cam.lab) < 3.2; });

        // Blanc brûlé : on baisse l'exposition si l'appareil le permet.
        if (res.clipped) {
            if (!cam.clipSince) cam.clipSince = ts;
            var ec = cam.caps.exposureCompensation;
            if (ec && ts - cam.clipSince > 700 && cam.ev - 0.5 >= ec.min) {
                cam.ev -= 0.5;
                cam.clipSince = ts;
                applyCam({ exposureMode: 'continuous', exposureCompensation: cam.ev });
            }
        } else cam.clipSince = 0;

        var hex = Color.labToHex(cam.lab);
        var tip = $('[data-cam-tip]');
        var problem = !res.whiteOk ? 'Pas de blanc autour : pose le flacon sur une feuille blanche'
            : res.clipped ? 'Trop de lumière : éloigne la lampe ou le reflet'
            : res.uneven > 70 ? 'Vise seulement le liquide, sans reflet ni bord'
            : null;

        $('[data-read-swatch]').style.background = hex;

        if (calib.on) {
            var okCalib = !problem && steady;
            tip.textContent = problem || (steady ? 'Stable : capture la case' : 'Ne bouge plus…');
            tip.classList.toggle('is-warn', !!problem);
            $('[data-cam]').classList.toggle('is-stable', okCalib);
            $('[data-action="calib-capture"]').disabled = !okCalib;
            calib.live = okCalib ? cam.lab.slice() : null;
            return;
        }

        var calibrated = !!state.calib[test.id];
        var m = Color.match(cam.lab, refPoints(test));
        var off = m.d > (calibrated ? MAX_D_CALIB : MAX_D_DEFAULT);
        if (!problem && off) problem = 'Cette couleur n\'est pas sur l\'échelle de ce test';
        var ok = !problem && steady;

        var v = valueFromT(test, m.t);
        var value = v.value, lt = v.lt, gt = v.gt;

        tip.textContent = problem || (steady ? 'Lecture stable' : 'Ne bouge plus…');
        tip.classList.toggle('is-warn', !!problem);
        $('[data-cam]').classList.toggle('is-stable', ok);

        var num = $('[data-read-num]'), st = $('[data-read-state]'), msg = $('[data-read-msg]');
        if (problem && (!res.whiteOk || off)) {
            num.textContent = '–';
            setPin(null);
            st.textContent = 'en attente';
            st.className = 'read__state';
            msg.textContent = '';
            reading = null;
        } else {
            var z = zoneFor(test, value);
            num.textContent = v.text;
            setPin(m.t);
            st.textContent = LEVEL_NAME[z.level];
            st.className = 'read__state is-' + z.level;
            msg.textContent = calibrated ? z.text : 'Couleurs de départ, approchées : étalonne ce test pour une valeur fiable.';
            reading = ok ? { value: value, lt: lt, gt: gt, hex: hex } : null;
        }
        $('[data-action="save-read"]').disabled = !reading;
    }

    // ------------------------------------------------------------------ lecture sur la carte

    // Le gabarit sur l'image : 9 cases (rangée B) et 9 ronds (rangée A). Sans res, à sa place de départ ;
    // avec, calé sur la carte trouvée, la case qui correspond entourée.
    function drawGuide(res, hit) {
        var N = Color.CARD.fields, mid = (N - 1) / 2, i;
        var s = res ? res.s : GUIDE.s, r = s * Color.CARD.radius;
        var top = res ? res.top : [], bottom = res ? res.bottom : [];
        if (!res) {
            for (i = 0; i < N; i++) {
                top.push([GUIDE.cx + (i - mid) * s, GUIDE.cy - Color.CARD.rowGap * s]);
                bottom.push([GUIDE.cx + (i - mid) * s, GUIDE.cy]);
            }
        }
        var vial = res ? res.vial : mid;
        var at = function (p) { return 'cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '"'; };
        var html = '<text x="' + (top[0][0] - r - 16).toFixed(0) + '" y="' + (top[0][1] + 5).toFixed(0) + '">B</text>'
            + '<text x="' + (bottom[0][0] - r - 16).toFixed(0) + '" y="' + (bottom[0][1] + 5).toFixed(0) + '">A</text>';
        for (i = 0; i < N; i++) {
            html += '<circle' + (i === hit ? ' class="is-hit"' : '') + ' ' + at(top[i]) + ' r="' + (i === hit ? r + 6 : r).toFixed(1) + '"/>'
                + '<circle class="is-row-a' + (i === vial ? ' is-vial' : '') + '" ' + at(bottom[i]) + ' r="' + r.toFixed(1) + '"/>';
            if (i === hit) {
                html += '<text class="is-hit-label" x="' + top[i][0].toFixed(0) + '" y="' + (top[i][1] - r - 16).toFixed(0) + '">'
                    + esc(stepLabel(current, i)) + '</text>';
            }
        }
        var svg = $('[data-card]');
        svg.innerHTML = html;
        svg.classList.toggle('is-locked', !!(res && res.aligned));
    }

    function onCardFrame(res) {
        var test = current;
        var tip = $('[data-cam-tip]');
        var problem = !res.aligned ? 'Cale les cercles sur les cases de la carte'
            : res.clipped ? 'Trop de lumière : évite le reflet sur la carte'
            : res.vial < 0 ? 'Pose le flacon sur un rond blanc de la rangée A'
            : res.t == null ? 'Flacon illisible : centre-le sur son rond'
            : res.d > MAX_D_CARD ? 'La couleur du flacon n\'est pas sur cette carte'
            : null;
        if (problem) {
            card.ts = [];
            card.last = null;
            reading = null;
            drawGuide(res.aligned ? res : null);
            resetReadUi();
            tip.textContent = problem;
            tip.classList.toggle('is-warn', res.aligned);
            // Le bouton reste utilisable : il prend la photo telle quelle, sans calage sûr.
            $('[data-action="save-read"]').disabled = false;
            return;
        }
        card.ts.push(res.t);
        if (card.ts.length > 6) card.ts.shift();
        var steady = card.ts.length >= 5 && Math.max.apply(null, card.ts) - Math.min.apply(null, card.ts) < 0.4;
        var t = card.ts.reduce(function (a, b) { return a + b; }, 0) / card.ts.length;
        var v = valueFromT(test, t), z = zoneFor(test, v.value), hex = Color.labToHex(res.sample);

        $('[data-read-swatch]').style.background = hex;
        $('[data-read-num]').textContent = v.text;
        setPin(t);
        var st = $('[data-read-state]');
        st.textContent = LEVEL_NAME[z.level];
        st.className = 'read__state is-' + z.level;
        $('[data-read-msg]').textContent = z.text;
        drawGuide(res, Math.round(t));
        tip.textContent = steady ? 'Carte calée' : 'Carte calée, ne bouge plus…';
        tip.classList.remove('is-warn');
        $('[data-cam]').classList.add('is-stable');
        $('[data-action="save-read"]').disabled = false;
        card.last = { hit: Math.round(t), reading: { value: v.value, lt: v.lt, gt: v.gt, hex: hex } };
        if (steady) freezeCard();
    }

    // Photo demandée à la main alors que la carte n'est pas calée de façon sûre : on lit quand même
    // l'image telle qu'elle est (flacon supposé au milieu s'il n'est pas repéré), et on le dit.
    function forceCard() {
        var res;
        try {
            res = Color.readCard(card.ctx.getImageData(0, 0, CW, CH).data, CW, CH, { cx: GUIDE.cx, cy: GUIDE.cy, s: GUIDE.s, force: true });
        } catch (e) { res = null; }
        if (!res || res.t == null) { toast('Rien de lisible : cale les cercles sur les cases de la carte.'); return; }
        var v = valueFromT(current, res.t), z = zoneFor(current, v.value), hex = Color.labToHex(res.sample);
        $('[data-read-swatch]').style.background = hex;
        $('[data-read-num]').textContent = v.text;
        setPin(res.t);
        var st = $('[data-read-state]');
        st.textContent = LEVEL_NAME[z.level];
        st.className = 'read__state is-' + z.level;
        $('[data-read-msg]').textContent = 'Carte mal calée : vérifie que la case entourée est la bonne avant d\'enregistrer.';
        drawGuide(res, Math.round(res.t));
        card.last = { hit: Math.round(res.t), unsure: true, reading: { value: v.value, lt: v.lt, gt: v.gt, hex: hex } };
        freezeCard();
    }

    // La photo : l'image s'arrête sur la carte calée, la case qui correspond reste entourée.
    function freezeCard() {
        if (!card.last || card.frozen) return;
        card.frozen = card.last;
        reading = card.last.reading;
        var video = $('[data-video]');
        try { video.pause(); } catch (e) { /* flux déjà arrêté */ }
        $('[data-cam]').classList.add('is-frozen');
        var tip = $('[data-cam-tip]');
        tip.textContent = (card.frozen.unsure ? 'Sans calage sûr : case « ' : 'Photo prise : case « ') + stepLabel(current, card.frozen.hit) + ' » entourée';
        tip.classList.toggle('is-warn', !!card.frozen.unsure);
        var saveBtn = $('[data-action="save-read"]');
        saveBtn.textContent = 'Enregistrer la mesure';
        saveBtn.disabled = false;
        $('[data-action="retake"]').hidden = false;
        vibrate(40);
    }

    function retake() {
        card.frozen = null;
        card.last = null;
        card.ts = [];
        reading = null;
        resetReadUi();
        setPin(null);
        if (current && modeOf(current) === 'card') drawGuide(null);
        var video = $('[data-video]');
        if (video.srcObject) { var p = video.play(); if (p && p.catch) p.catch(function () { /* relancé au prochain geste */ }); }
    }

    // Écran allumé pendant la visée (navigateur ; l'appli Android passe par le pont).
    var wake = null;
    function requestWake() {
        if (native || !navigator.wakeLock) return;
        navigator.wakeLock.request('screen').then(function (w) { wake = w; }).catch(function () { /* refusé */ });
    }
    function releaseWake() {
        if (wake) { try { wake.release(); } catch (e) { /* déjà relâché */ } wake = null; }
    }

    // ------------------------------------------------------------------ étalonnage

    var calib = { on: false, i: 0, pts: [], live: null };

    function setCalibUi(on) {
        $('[data-actions-read]').hidden = on;
        $('[data-actions-calib]').hidden = !on;
        $('[data-read]').hidden = on;
    }

    function startCalibration() {
        if (!current || current.kind !== 'color') return;
        calib.on = true;
        calib.i = 0;
        calib.pts = current.steps.map(function () { return null; });
        calib.live = null;
        setCalibUi(true);
        renderCalib();
        if (!cam.stream) startCamera();
    }

    function renderCalib() {
        var test = current, i = calib.i;
        $('[data-calib-step]').innerHTML = 'Vise la case « ' + esc(stepLabel(test, i) + unitOf(test)) + ' » de ta carte'
            + '<small>case ' + (i + 1) + ' sur ' + test.steps.length + ' · carte à plat, en pleine lumière</small>';
        $('[data-calib-dots]').innerHTML = test.steps.map(function (s, k) {
            var done = calib.pts[k];
            return '<span class="' + (done ? 'is-done' : '') + (k === i ? ' is-now' : '') + '"'
                + (done ? ' style="background:' + Color.labToHex(done) + '"' : '') + '></span>';
        }).join('');
        $('[data-action="calib-capture"]').disabled = true;
    }

    function calibNext() {
        calib.i++;
        calib.live = null;
        cam.labs = [];
        if (calib.i >= current.steps.length) endCalibration(true);
        else renderCalib();
    }

    function endCalibration(keep) {
        var test = current;
        var done = calib.pts.filter(Boolean).length;
        calib.on = false;
        setCalibUi(false);
        if (keep && done) {
            // Les cases passées gardent leur étalonnage précédent, sinon la couleur de départ.
            var old = state.calib[test.id];
            state.calib[test.id] = {
                pts: calib.pts.map(function (p, k) { return p || (old && old.pts[k]) || null; }),
                at: new Date().toISOString()
            };
            save();
            toast(done === test.steps.length ? 'Test étalonné sur ta carte' : done + ' case' + (done > 1 ? 's' : '') + ' étalonnée' + (done > 1 ? 's' : ''));
        }
        $('[data-test-sub]').innerHTML = subLabel(test);
        renderScale();
        resetReadUi();
    }

    // ------------------------------------------------------------------ gouttes

    function renderDrops() {
        var test = current;
        $('[data-drops-count]').textContent = drops;
        $('.drops__lbl').textContent = drops > 1 ? 'gouttes' : 'goutte';
        var value = drops * test.perDrop;
        $('[data-drops-val]').textContent = drops ? fmt(value) + ' ' + test.unit : 'Aucune goutte comptée';
        $('[data-drops-msg]').textContent = drops ? zoneFor(test, value).text : '';
        $('[data-action="save-drops"]').disabled = !drops;
    }

    // ------------------------------------------------------------------ minuteur

    var audio = null;
    function beep() {
        try {
            if (!audio) return;
            [0, 0.28, 0.56].forEach(function (at) {
                var o = audio.createOscillator(), g = audio.createGain();
                o.frequency.value = 880;
                g.gain.setValueAtTime(0.0001, audio.currentTime + at);
                g.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + at + 0.02);
                g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + at + 0.2);
                o.connect(g); g.connect(audio.destination);
                o.start(audio.currentTime + at); o.stop(audio.currentTime + at + 0.22);
            });
        } catch (e) { /* pas de son */ }
    }

    function waitOf(test) { return state.waits[test.id] || test.wait || 300; }

    function startTimer(test, seconds) {
        state.timer = { test: test.id, end: Date.now() + seconds * 1000 };
        save();
        if (native) {
            var res = Native.startTimer(test.name + ' : c\'est prêt, tu peux lire le test', seconds);
            if (res === 'permission') toast('Autorise les notifications pour que le minuteur sonne téléphone verrouillé.');
        } else {
            try {
                var AC = window.AudioContext || window.webkitAudioContext;
                if (AC && !audio) audio = new AC();
                if (audio && audio.state === 'suspended') audio.resume();
            } catch (e) { audio = null; }
        }
        renderTimer();
    }

    function cancelTimer() {
        state.timer = null;
        save();
        Native.cancelTimer();
        renderTimer();
    }

    function renderTimer() {
        var t = state.timer;
        var left = t ? (t.end - Date.now()) / 1000 : 0;
        var label = $('[data-timer-label]');
        if (label) label.textContent = t && current && t.test === current.id ? clock(left) : 'Minuteur';
        var banner = $('[data-timer-banner]');
        if (t && view === 'home') {
            var test = testById(t.test);
            banner.hidden = false;
            banner.setAttribute('data-test', t.test);
            banner.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5l3 2M9 2.5h6M12 5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z"/></svg>'
                + '<span>' + symHtml(test.sym) + ' · temps d\'attente</span><b>' + clock(left) + '</b>';
        } else banner.hidden = true;
    }

    function tick() {
        var t = state.timer;
        if (!t) return;
        if (Date.now() >= t.end) {
            var test = testById(t.test), late = Date.now() - t.end;
            state.timer = null;
            save();
            if (late < 60000) {
                if (!native) { beep(); vibrate([250, 120, 250, 120, 250]); }
                else vibrate(60);
            }
            toast(test.name + ' : c\'est prêt, tu peux lire le test', current && current.id === test.id ? null : {
                label: 'Ouvrir', onClick: function () { if (view === 'test') leaveTest(); openTest(test.id); }
            });
        }
        renderTimer();
    }
    setInterval(tick, 500);

    function timerSheet() {
        var test = current, t = state.timer;
        if (t) {
            var other = testById(t.test);
            openSheet('<h3>Minuteur en cours</h3><p>' + esc(other.name) + ' : encore ' + clock((t.end - Date.now()) / 1000) + '.</p>'
                + '<div class="btn-col"><button type="button" class="btn btn--danger" data-action="timer-stop">Arrêter le minuteur</button>'
                + '<button type="button" class="btn" data-action="sheet-close">Fermer</button></div>');
            return;
        }
        var minutes = Math.round(waitOf(test) / 60);
        var draw = function () {
            openSheet('<h3>Temps d\'attente</h3><p>Le temps que la couleur se développe, d\'après la notice du test. Le réglage est retenu.</p>'
                + '<div class="stepper"><button type="button" class="icon-btn" data-step="-1" aria-label="Une minute de moins">−</button>'
                + '<b>' + minutes + ' <small>min</small></b>'
                + '<button type="button" class="icon-btn" data-step="1" aria-label="Une minute de plus">+</button></div>'
                + '<div class="btn-col"><button type="button" class="btn btn--primary" data-action="timer-start">Démarrer</button></div>');
            $$('[data-step]', $('[data-sheet]')).forEach(function (b) {
                b.addEventListener('click', function () {
                    minutes = Math.max(1, Math.min(60, minutes + Number(b.getAttribute('data-step'))));
                    $('.stepper b').innerHTML = minutes + ' <small>min</small>';
                });
            });
            $('[data-action="timer-start"]').addEventListener('click', function (e) {
                e.stopPropagation();
                state.waits[test.id] = minutes * 60;
                closeSheet();
                startTimer(test, minutes * 60);
                toast('Minuteur lancé : ' + minutes + ' min');
            });
        };
        draw();
    }

    // ------------------------------------------------------------------ feuilles du test

    function manualSheet() {
        var test = current;
        openSheet('<h3>Saisir à la main</h3><p>Touche la case de la carte qui ressemble le plus à ton flacon.</p>'
            + '<div class="picks">' + test.steps.map(function (s, i) {
                return '<button type="button" class="pick" data-pick="' + i + '"><span style="background:' + stepHex(test, i) + '"></span>'
                    + esc(stepLabel(test, i)) + '</button>';
            }).join('') + '</div>');
    }

    function menuSheet() {
        var test = current;
        var has = !!state.calib[test.id];
        var html = '<h3>' + esc(test.name) + '</h3>';
        if (test.kind === 'color') {
            var onCard = modeOf(test) === 'card';
            html += '<div class="menu">';
            if (test.card) {
                html += '<button type="button" data-action="mode-toggle"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>'
                    + (onCard
                        ? '<span>Lire sans la carte<small>Flacon seul sur une feuille blanche. Demande un étalonnage.</small></span>'
                        : '<span>Lire sur la carte<small>Flacon posé sur la carte JBL : rien à étalonner.</small></span>')
                    + '</button>';
            }
            if (!onCard) {
                html += '<button type="button" data-action="calib-start"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M9 12h6M12 9v6"/></svg>'
                    + '<span>' + (has ? 'Refaire l\'étalonnage' : 'Étalonner sur ma carte') + '<small>Vise chaque case de ta carte de couleurs JBL, une fois pour toutes.</small></span></button>'
                    + (has ? '<button type="button" data-action="calib-clear"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg>'
                        + '<span>Effacer l\'étalonnage<small>Revenir aux couleurs de départ.</small></span></button>' : '');
            }
            html += '</div>';
        }
        html += '<div class="btn-col"><button type="button" class="btn" data-action="sheet-close">Fermer</button></div>';
        openSheet(html);
    }

    // ------------------------------------------------------------------ réglages

    function renderSettings() {
        $('[data-my-tests]').innerHTML = TESTS.map(function (t) {
            return '<label class="switch"><span class="sym">' + symHtml(t.sym) + '</span>'
                + '<span class="switch__name">' + esc(t.name) + (state.calib[t.id] ? ' <span class="switch__tag">étalonné</span>' : '') + '</span>'
                + '<input type="checkbox" data-toggle-test="' + t.id + '"' + (state.hidden[t.id] ? '' : ' checked') + '></label>';
        }).join('');
        var done = TESTS.filter(function (t) { return state.calib[t.id]; }).map(function (t) { return t.name; });
        $('[data-calib-summary]').textContent = done.length ? 'Étalonnés : ' + done.join(', ') + '.' : 'Aucun test étalonné pour l\'instant.';
        var n = state.measures.length;
        $('[data-storage-info]').textContent = (n ? n + (n > 1 ? ' mesures enregistrées' : ' mesure enregistrée') : 'Aucune mesure enregistrée')
            + ' sur ce téléphone. Rien n\'est envoyé ailleurs.';
        $('[data-app-version]').textContent = APP_VERSION + (native ? ' · Android ' + Native.version() : '');
        $('[data-web-card]').hidden = native;
        renderUpdateCard();
    }

    function exportData() {
        var name = 'eprouvette-sauvegarde-' + new Date().toISOString().slice(0, 10) + '.json';
        var blob = new Blob([JSON.stringify({ app: 'eprouvette', v: 1, exportedAt: new Date().toISOString(), state: state }, null, 2)], { type: 'application/json' });
        if (native) {
            Native.saveFile(name, 'application/json', blob).then(function (res) {
                toast(res === 'ok' ? 'Sauvegarde enregistrée dans Téléchargements' : 'Sauvegarde impossible');
            });
            return;
        }
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    }

    function importData(file) {
        var reader = new FileReader();
        reader.onload = function () {
            var data;
            try { data = JSON.parse(String(reader.result)); } catch (e) { data = null; }
            if (!data || data.app !== 'eprouvette' || !data.state) { toast('Ce fichier n\'est pas une sauvegarde d\'Éprouvette.'); return; }
            var next = sanitize(data.state);
            openSheet('<h3>Remplacer les données ?</h3><p>La sauvegarde contient ' + next.measures.length + ' mesure' + (next.measures.length > 1 ? 's' : '')
                + '. Elle remplace tout ce qui est enregistré sur ce téléphone.</p>'
                + '<div class="btn-col"><button type="button" class="btn btn--primary" data-action="import-ok">Remplacer</button>'
                + '<button type="button" class="btn" data-action="sheet-close">Annuler</button></div>');
            $('[data-action="import-ok"]').addEventListener('click', function (e) {
                e.stopPropagation();
                next.timer = null;
                state = next;
                save();
                closeSheet();
                renderSettings();
                toast('Sauvegarde importée');
            });
        };
        reader.readAsText(file);
    }

    // ------------------------------------------------------------------ mise à jour (appli Android)

    var update = { info: null, available: false, checking: false, downloading: false, progress: 0, pendingApk: null, error: null };

    function renderUpdateCard() {
        var card = $('[data-update-card]');
        card.hidden = !native;
        if (!native) return;
        var text = $('[data-update-text]');
        var checkBtn = $('[data-action="update-check"]');
        var installBtn = $('[data-action="update-install"]');
        var bar = $('[data-update-bar]');
        checkBtn.hidden = update.checking || update.downloading;
        bar.hidden = !update.downloading;
        installBtn.hidden = !(update.available && !update.downloading);
        if (update.checking) {
            text.textContent = 'Recherche d\'une mise à jour…';
        } else if (update.downloading) {
            text.textContent = 'Téléchargement de la version ' + update.info.version + '… ' + update.progress + ' %';
            $('span', bar).style.width = update.progress + '%';
        } else if (update.pendingApk) {
            text.textContent = 'Version ' + update.info.version + ' téléchargée. Autorise l\'installation depuis cette application si Android le demande, puis confirme la mise à jour.';
            installBtn.textContent = 'Installer';
        } else if (update.available) {
            text.textContent = 'Version ' + update.info.version + ' disponible' + (update.info.notes ? ' : ' + update.info.notes : '') + '.';
            installBtn.textContent = 'Mettre à jour';
        } else if (update.error) {
            text.textContent = 'Vérification impossible (' + update.error + ').';
        } else if (update.info) {
            text.textContent = 'L\'application est à jour (version ' + Native.version() + ').';
        } else {
            text.textContent = 'L\'application vérifie les mises à jour à chaque ouverture.';
        }
    }

    function checkUpdate(silent) {
        if (!native || update.checking || update.downloading) return;
        update.checking = true;
        update.error = null;
        renderUpdateCard();
        fetch(UPDATE_INFO_URL, { cache: 'no-store' }).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
        }).then(function (info) {
            update.checking = false;
            update.info = info;
            update.available = Number(info.code) > Native.versionCode();
            renderUpdateCard();
            if (update.available) toast('Version ' + info.version + ' disponible', { label: 'Mettre à jour', onClick: startUpdate });
            else if (!silent) toast('L\'application est à jour');
        }).catch(function (e) {
            update.checking = false;
            update.error = e && e.message ? e.message : 'réseau';
            renderUpdateCard();
            if (!silent) toast('Vérification impossible : ' + update.error);
        });
    }

    function startUpdate() {
        if (!update.available || update.downloading) return;
        if (update.pendingApk) { installPendingUpdate(); return; }
        update.downloading = true;
        update.progress = 0;
        update.error = null;
        renderUpdateCard();
        fetch(UPDATE_APK_URL + '?v=' + encodeURIComponent(update.info.code), { cache: 'no-store' }).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            var total = Number(res.headers.get('Content-Length')) || Number(update.info.size) || 0;
            if (!res.body || !res.body.getReader) return res.blob();
            var reader = res.body.getReader(), chunks = [], received = 0;
            var pump = function () {
                return reader.read().then(function (step) {
                    if (step.done) return new Blob(chunks, { type: 'application/vnd.android.package-archive' });
                    chunks.push(step.value);
                    received += step.value.length;
                    update.progress = total ? Math.min(100, Math.round(received * 100 / total)) : 0;
                    renderUpdateCard();
                    return pump();
                });
            };
            return pump();
        }).then(function (blob) {
            update.downloading = false;
            update.pendingApk = blob;
            renderUpdateCard();
            installPendingUpdate();
        }).catch(function (e) {
            update.downloading = false;
            update.error = e && e.message ? e.message : 'réseau';
            renderUpdateCard();
            toast('Téléchargement impossible : ' + update.error);
        });
    }

    function installPendingUpdate() {
        if (!update.pendingApk) return;
        if (!Native.canInstallPackages()) {
            toast('Autorise Éprouvette à installer des applications, puis reviens ici.');
            Native.requestInstallPermission();
            return;
        }
        Native.installApk(update.pendingApk).then(function (res) {
            if (res === 'ok') {
                update.pendingApk = null;
            } else if (res === 'permission') {
                Native.requestInstallPermission();
            } else {
                toast('Installation impossible : le fichier reçu n\'est pas une mise à jour valide.');
                update.pendingApk = null;
            }
            renderUpdateCard();
        });
    }

    // ------------------------------------------------------------------ actions

    var ACTIONS = {
        back: function () {
            if (!native && history.state && history.state.test) history.back();
            else back();
        },
        'test-menu': menuSheet,
        'sheet-close': closeSheet,
        'result-done': function () { closeSheet(); ACTIONS.back(); },
        'cam-retry': function () { stopCamera(); startCamera(); },
        torch: function (btn) {
            cam.torch = !cam.torch;
            applyCam({ torch: cam.torch });
            btn.setAttribute('aria-pressed', String(cam.torch));
        },
        zoom: function (btn) {
            var i = (cam.zooms.indexOf(cam.zoom) + 1) % cam.zooms.length;
            cam.zoom = cam.zooms[i];
            state.zoom = cam.zoom;
            save();
            applyCam({ zoom: cam.zoom });
            btn.textContent = cam.zoom + '×';
        },
        'save-read': function () {
            if (current && modeOf(current) === 'card' && !card.frozen) {
                if (card.last) freezeCard(); else forceCard();
                return;
            }
            if (!reading || !current) return;
            var m = addMeasure(current, reading.value, { lt: reading.lt, gt: reading.gt, hex: reading.hex, src: 'camera' });
            showResult(current, m);
        },
        retake: retake,
        'mode-toggle': function () {
            if (modeOf(current) === 'card') state.modes[current.id] = 'aim';
            else delete state.modes[current.id];
            save();
            closeSheet();
            calib.on = false;
            setCalibUi(false);
            stopCamera();
            setupReadMode();
            startCamera();
        },
        manual: manualSheet,
        timer: timerSheet,
        'timer-stop': function () { closeSheet(); cancelTimer(); toast('Minuteur arrêté'); },
        'calib-start': function () { closeSheet(); startCalibration(); },
        'calib-clear': function () {
            delete state.calib[current.id];
            save();
            closeSheet();
            endCalibration(false);
            toast('Étalonnage effacé');
        },
        'calib-capture': function () {
            if (!calib.live) return;
            calib.pts[calib.i] = calib.live;
            vibrate(20);
            calibNext();
        },
        'calib-skip': calibNext,
        'calib-done': function () { endCalibration(true); },
        drop: function () { drops++; vibrate(12); renderDrops(); },
        'drop-undo': function () { drops = Math.max(0, drops - 1); renderDrops(); },
        'drop-reset': function () { drops = 0; renderDrops(); },
        'save-drops': function () {
            if (!drops || !current) return;
            var m = addMeasure(current, drops * current.perDrop, { src: 'drops' });
            drops = 0;
            renderDrops();
            showResult(current, m);
        },
        export: exportData,
        import: function () { $('[data-import-input]').click(); },
        wipe: function () {
            openSheet('<h3>Tout effacer ?</h3><p>Les mesures, les étalonnages et les réglages enregistrés sur ce téléphone seront supprimés. Exporte une sauvegarde avant si tu veux les garder.</p>'
                + '<div class="btn-col"><button type="button" class="btn btn--danger" data-action="wipe-ok">Tout effacer</button>'
                + '<button type="button" class="btn" data-action="sheet-close">Annuler</button></div>');
        },
        'wipe-ok': function () {
            Native.cancelTimer();
            state = emptyState();
            save();
            closeSheet();
            renderSettings();
            toast('Tout est effacé');
        },
        'update-check': function () { checkUpdate(false); },
        'update-install': startUpdate
    };

    document.addEventListener('click', function (e) {
        var el = e.target.closest('[data-action], [data-nav], [data-test], [data-del], [data-pick]');
        if (!el) {
            if (e.target.matches('[data-backdrop]')) closeSheet();
            return;
        }
        if (el.hasAttribute('data-action')) {
            var fn = ACTIONS[el.getAttribute('data-action')];
            if (fn && !el.disabled) fn(el);
        } else if (el.hasAttribute('data-nav')) {
            show(el.getAttribute('data-nav'));
        } else if (el.hasAttribute('data-del')) {
            deleteMeasure(el.getAttribute('data-del'));
        } else if (el.hasAttribute('data-pick')) {
            var i = Number(el.getAttribute('data-pick')), s = current.steps[i];
            closeSheet();
            showResult(current, addMeasure(current, s.v, { lt: !!s.lt, src: 'manual', hex: stepHex(current, i) }));
        } else if (el.hasAttribute('data-test')) {
            openTest(el.getAttribute('data-test'));
        }
    });

    document.addEventListener('change', function (e) {
        var t = e.target;
        if (t.matches('[data-toggle-test]')) {
            var id = t.getAttribute('data-toggle-test');
            if (t.checked) delete state.hidden[id]; else state.hidden[id] = true;
            save();
        } else if (t.matches('[data-import-input]')) {
            if (t.files && t.files[0]) importData(t.files[0]);
            t.value = '';
        }
    });

    document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
            stopCamera();
        } else if (view === 'test' && current && current.kind === 'color') {
            startCamera();
            requestWake();
        }
        tick();
    });

    window.addEventListener('popstate', function () {
        closeSheet();
        if (view === 'test') { calib.on = false; setCalibUi(false); leaveTest(); }
    });

    // Appelé par l'appli Android : geste Retour, retour au premier plan.
    window.EprouvetteApp = {
        back: back,
        onResume: function () {
            tick();
            if (update.pendingApk && Native.canInstallPackages()) installPendingUpdate();
        }
    };

    // ------------------------------------------------------------------ démarrage

    show('home');
    if (native) {
        checkUpdate(true);
        if (state.timer && state.timer.end <= Date.now()) tick();
    } else if ('serviceWorker' in navigator && location.protocol === 'https:') {
        navigator.serviceWorker.register('./sw.js').catch(function () { /* hors ligne indisponible */ });
    }
})();
