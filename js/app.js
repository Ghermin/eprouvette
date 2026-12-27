// Interface d'Éprouvette : accueil, test guidé pas à pas (préparer, attendre, lire, résultat), comptage de
// gouttes, étalonnage, minuteurs, suivi et réglages. La logique de couleur est dans color.js, les tests dans tests.js.
(function () {
    'use strict';

    var APP_VERSION = '1.1.0';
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
        return { v: 1, hidden: {}, measures: [], calib: {}, waits: {}, modes: {}, timers: {}, ready: {}, zoom: null };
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
            TESTS.forEach(function (t) { if (t.kind === 'color' && raw.modes[t.id] === 'aim') s.modes[t.id] = 'aim'; });
        }
        // Minuteurs en cours (heure de fin) et tests prêts à lire (heure où le minuteur a sonné), par test.
        ['timers', 'ready'].forEach(function (key) {
            if (!raw[key] || typeof raw[key] !== 'object') return;
            ids.forEach(function (id) {
                var at = Number(raw[key][id]);
                if (at > 0) s[key][id] = at;
            });
        });
        // (version 1.0 : un seul minuteur)
        if (raw.timer && ids.indexOf(raw.timer.test) >= 0 && Number(raw.timer.end) > 0) s.timers[raw.timer.test] = Number(raw.timer.end);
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

    var LEVEL_NAME = { ok: 'Tout va bien', warn: 'À surveiller', bad: 'À corriger', info: 'À savoir' };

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

    // Pas de retour à la ligne juste avant « : », « ? » ou « ! ».
    function typo(s) { return String(s).replace(/ ([:;?!])/g, '\u00a0$1'); }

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

    // Comment se lit un test : 'card' (flacon posé sur la carte, photo automatique, comparaison dans la même
    // image), 'pick' (carte sans ronds : on choisit la couleur à la main), 'aim' (flacon seul visé sur du
    // blanc, échelle étalonnée : au choix) ou 'drops' (comptage de gouttes).
    function modeOf(test) {
        if (test.kind !== 'color') return 'drops';
        if (state.modes[test.id] === 'aim') return 'aim';
        return test.card ? 'card' : 'pick';
    }

    function readStep(test) { return modeOf(test) === 'pick' ? 'pick' : 'read'; }

    function subLabel(test) { return symHtml(test.sym) + (test.unit ? ' · ' + esc(test.unit) : ''); }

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
    var step = null;    // étape du test ouvert : prep, wait, read, pick, drops ou result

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
        clearPhoto();
        calib.on = false;
        card.frozen = null;
        card.last = null;
        result = null;
        current = null;
        step = null;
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

    var CLOCK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5l3 2M9 2.5h6M12 5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z"/></svg>';
    var CAM_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.5-2.5h7L17 8h3v11H4zM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z"/></svg>';

    function leftOf(id) { return Math.max(0, (state.timers[id] - Date.now()) / 1000); }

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

        // L'état de l'eau, en une phrase.
        var title, text, chips = bad.concat(warn);
        if (!measured) {
            title = 'Choisis ton test';
            text = 'Je te guide pas à pas.';
        } else if (bad.length) {
            title = bad.length === 1 ? 'Une valeur à corriger' : bad.length + ' valeurs à corriger';
            text = zoneFor(bad[0].t, bad[0].m.value).text;
        } else if (warn.length) {
            title = warn.length === 1 ? 'Une valeur à surveiller' : warn.length + ' valeurs à surveiller';
            text = zoneFor(warn[0].t, warn[0].m.value).text;
        } else {
            title = 'Tout va bien';
            text = 'Dernier test ' + ago(latest) + '.';
        }
        $('[data-hero]').innerHTML = '<p class="hero__title">' + esc(title) + '</p>'
            + '<p class="hero__text">' + esc(typo(text)) + '</p>'
            + (chips.length ? '<ul class="hero__chips" role="list">' + chips.map(function (c) {
                return '<li>' + symHtml(c.t.sym) + ' ' + esc(fmtMeasure(c.t, c.m)) + '</li>';
            }).join('') + '</ul>' : '');

        // Ce qui se passe maintenant : tests prêts à lire, puis minuteurs en cours.
        var now = '';
        TESTS.forEach(function (t) {
            if (state.ready[t.id]) {
                now += '<button type="button" class="now now--ready" data-test="' + t.id + '">' + CAM_SVG
                    + '<span><b>' + symHtml(t.sym) + ' est prêt</b>Touche ici pour le lire</span></button>';
            }
        });
        TESTS.forEach(function (t) {
            if (state.timers[t.id]) {
                now += '<button type="button" class="now" data-test="' + t.id + '">' + CLOCK_SVG
                    + '<span><b>' + symHtml(t.sym) + '</b>La couleur se fait</span>'
                    + '<b class="now__clock" data-clock="' + t.id + '">' + clock(leftOf(t.id)) + '</b></button>';
            }
        });
        $('[data-now]').innerHTML = now;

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
                    : '')
                + '</button></li>';
        }).join('');

        var co2 = co2Estimate();
        if (co2) {
            var lvl = co2.value < 10 ? 'info' : co2.value <= 30 ? 'ok' : 'bad';
            var txt = co2.value < 10 ? 'peu de CO₂ pour les plantes' : co2.value <= 30 ? 'bon niveau pour les plantes' : 'trop : les poissons peuvent manquer d\'air';
            html += '<li class="tile tile--derived"><span class="tile__sym">' + symHtml('CO2') + '</span>'
                + '<span class="tile__name">calculé avec ton pH et ton KH</span>'
                + '<span class="tile__val">≈ ' + esc(fmt(co2.value, co2.value < 10 ? 1 : 0)) + ' mg/l<small>' + esc(txt) + '</small></span>'
                + '<span class="tile__dot lvl-' + lvl + '"></span></li>';
        }
        $('[data-tiles]').innerHTML = html;
        $('[data-tiles-hint]').hidden = shown.length > 0;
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
        $('[data-track]').innerHTML = html || '<p class="empty">Rien pour l\'instant. Tes mesures arriveront ici.</p>';
    }

    function deleteMeasure(id) {
        var kept = state.measures.filter(function (m) { return m.id !== id; });
        if (kept.length === state.measures.length) return;
        var removed = state.measures;
        state.measures = kept;
        save();
        if (view === 'track') renderTrack();
        toast('Mesure supprimée', {
            label: 'Annuler',
            onClick: function () {
                state.measures = removed;
                save();
                if (view === 'track') renderTrack();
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

    // ------------------------------------------------------------------ écran d'un test
    var reading = null; // flacon seul : dernière lecture stable de l'appareil photo
    var result = null;  // ce que montre l'écran de résultat : { value, lt, gt, hex, src, photo, unsure, approx, saved }
    var drops = 0;

    function openTest(id, fromHistory) {
        var test = testById(id);
        if (!test) return;
        current = test;
        calib.on = false;
        drops = 0;
        reading = null;
        result = null;
        $('[data-toast]').hidden = true;
        $('[data-test-name]').textContent = test.name;
        $('[data-test-sub]').innerHTML = subLabel(test);
        show('test');
        // On reprend là où le test en est : minuteur en cours, prêt à lire, ou tout début.
        setStep(test.kind !== 'color' ? 'drops' : state.timers[id] ? 'wait' : state.ready[id] ? readStep(test) : 'prep');
        if (!native && !fromHistory) {
            try { history.pushState({ test: id }, ''); } catch (e) { /* navigation sans historique */ }
        }
    }

    // Affiche une étape du test : un écran, une consigne, un bouton.
    function setStep(name) {
        var test = current;
        if (!test) return;
        step = name;
        $$('[data-show]').forEach(function (el) { el.hidden = el.getAttribute('data-show').split(' ').indexOf(name) < 0; });
        var at = { prep: 0, wait: 1, read: 2, pick: 2 }[name];
        var bar = $('[data-steps]');
        bar.hidden = test.kind !== 'color' || at == null;
        $$('li', bar).forEach(function (li, i) { li.className = i < at ? 'is-done' : i === at ? 'is-now' : ''; });
        $('[data-action="test-menu"]').hidden = !(name === 'read' && modeOf(test) === 'aim');
        if (name !== 'read') {
            stopCamera();
            if (calib.on) { calib.on = false; setCalibUi(false); }
            Native.keepAwake(false);
            releaseWake();
        }
        if (name !== 'result') clearPhoto();
        $('[data-cam]').hidden = !(name === 'read' || (name === 'result' && result && result.photo));
        if (name === 'prep') renderPrep();
        else if (name === 'wait') setupWait();
        else if (name === 'pick') renderPick();
        else if (name === 'drops') renderDrops();
        else if (name === 'result') renderResult();
        else if (name === 'read') {
            setupReadMode();
            Native.keepAwake(true);
            requestWake();
            startCamera();
        }
        window.scrollTo(0, 0);
    }

    // ---- 1. préparer

    function renderPrep() {
        var test = current, min = Math.max(1, Math.round(waitOf(test) / 60));
        $('[data-prep-list]').innerHTML = test.prep.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('');
        $('[data-action="prep-done"]').textContent = 'C\'est fait, lancer les ' + min + ' min';
    }

    // ---- 2. attendre

    var RING = 2 * Math.PI * 52;

    // La carte en petit, le flacon sur le rond du milieu : ce qu'il faudra faire ensuite.
    function miniCard(test) {
        var n = test.steps.length, mid = Math.floor((n - 1) / 2), gap = 172 / (n - 1), html = '';
        for (var i = 0; i < n; i++) {
            var x = (14 + i * gap).toFixed(1);
            html += '<circle class="mini__ink" cx="' + x + '" cy="16" r="8.5" fill="' + stepHex(test, i) + '"/>'
                + '<circle class="mini__hole" cx="' + x + '" cy="48" r="8.5"/>';
        }
        var vx = (14 + mid * gap).toFixed(1);
        return '<svg class="mini" viewBox="0 0 200 64" aria-hidden="true"><rect class="mini__paper" x="1" y="1" width="198" height="62" rx="8"/>'
            + html + '<circle class="mini__vial" cx="' + vx + '" cy="48" r="12"/>'
            + '<circle cx="' + vx + '" cy="48" r="7.5" fill="' + stepHex(test, Math.min(n - 1, mid + 1)) + '" stroke="none"/></svg>';
    }

    function setupWait() {
        var test = current, mode = modeOf(test);
        $('[data-wait-text]').textContent = native ? 'Pose le téléphone : il sonne quand c\'est prêt.' : 'Garde cette page ouverte : elle sonne quand c\'est prêt.';
        $('[data-wait-next]').innerHTML = mode === 'card'
            ? miniCard(test) + '<p>Ensuite : flacon <b>ouvert</b>, posé sur un rond blanc de la carte.</p>'
            : mode === 'aim' ? '<p>Ensuite : flacon <b>ouvert</b>, posé sur une feuille blanche.</p>'
            : '<p>Ensuite : tu compareras le flacon à la carte de couleurs.</p>';
        renderWait();
    }

    function renderWait() {
        var test = current;
        if (!test || !state.timers[test.id]) return;
        var left = leftOf(test.id), total = Math.max(left, waitOf(test));
        $('[data-ring-time]').textContent = clock(left);
        $('[data-ring-fg]').style.strokeDashoffset = (RING * left / total).toFixed(1);
    }

    // ---- 3. lire

    // Prépare l'écran de lecture : sur la carte (photo automatique) ou flacon seul (lecture en direct).
    function setupReadMode() {
        var test = current, onCard = modeOf(test) === 'card';
        card.frozen = null;
        card.last = null;
        card.ts = [];
        card.since = Date.now();
        reading = null;
        $('[data-read-title]').textContent = onCard ? 'Vise la carte' : 'Vise le flacon';
        $('[data-read-lead]').innerHTML = onCard
            ? 'Flacon <b>ouvert</b>, posé sur un rond blanc.'
            : 'Flacon <b>ouvert</b>, posé sur une feuille blanche.';
        $('[data-cam]').classList.toggle('cam--card', onCard);
        // (un élément SVG n'a pas de propriété « hidden » : on pose l'attribut)
        $('[data-card]').toggleAttribute('hidden', !onCard);
        $('[data-aim]').toggleAttribute('hidden', onCard);
        $('[data-read-card]').hidden = !onCard;
        $('[data-read-aim]').hidden = onCard;
        $('[data-action="force-photo"]').hidden = true;
        if (!onCard) {
            setCalibUi(false);
            $('[data-aim-scale]').innerHTML = scaleHtml(test);
            $('[data-read-unit]').textContent = test.unit;
        }
        resetReadUi();
        if (onCard) drawGuide(null);
    }

    // L'échelle d'un test : les cases de la carte, et un curseur.
    function scaleHtml(test) {
        var n = test.steps.length;
        var skip = n > 9 ? 2 : 1;
        return '<span class="scale__pin" data-pin></span>'
            + '<div class="scale__cells">' + test.steps.map(function (s, i) {
                return '<span style="background:' + stepHex(test, i) + '"></span>';
            }).join('') + '</div>'
            + '<div class="scale__labels">' + test.steps.map(function (s, i) {
                return '<span>' + ((i % skip === 0 || i === n - 1) && !(skip > 1 && i === n - 2 && (n - 1) % skip) ? esc(stepLabel(test, i)) : '') + '</span>';
            }).join('') + '</div>';
    }

    function setPin(root, t) {
        var pin = $('[data-pin]', root);
        if (!pin || !current) return;
        if (t == null) { pin.classList.remove('is-on'); return; }
        pin.style.left = ((t + 0.5) / current.steps.length * 100) + '%';
        pin.classList.add('is-on');
    }

    function resetReadUi() {
        var onCard = current && modeOf(current) === 'card';
        $('[data-cam]').classList.remove('is-stable');
        var tip = $('[data-cam-tip]');
        tip.textContent = onCard ? 'Cale les ronds sur ceux de la carte' : 'Mets le rond sur le liquide';
        tip.classList.remove('is-warn');
        if (onCard) return;
        $('[data-read-num]').textContent = '–';
        $('[data-read-swatch]').style.background = '';
        $('[data-read-msg]').textContent = '';
        var st = $('[data-read-state]');
        st.textContent = 'en attente';
        st.className = 'read__state';
        setPin($('[data-aim-scale]'), null);
        $('[data-action="save-read"]').disabled = true;
        $('[data-action="calib-capture"]').disabled = true;
    }

    // ---- 3 bis. choisir la couleur à la main

    function renderPick() {
        var test = current;
        $('[data-picks]').innerHTML = test.steps.map(function (s, i) {
            return '<button type="button" class="pick" data-pick="' + i + '"><span style="background:' + stepHex(test, i) + '"></span>'
                + esc(stepLabel(test, i)) + '</button>';
        }).join('');
        $('[data-pick-alt]').textContent = modeOf(test) === 'pick' ? 'Lire avec l\'appareil photo' : 'Revenir à l\'appareil photo';
    }

    // ---- résultat

    // Montre le résultat. Une lecture sûre est enregistrée tout de suite ; une lecture forcée demande d'abord un oui.
    function showResult(r) {
        result = r;
        if (!r.unsure) commitResult();
        vibrate(40);
        setStep('result');
    }

    function commitResult() {
        if (!result || result.saved || !current) return;
        result.saved = addMeasure(current, result.value, { lt: result.lt, gt: result.gt, hex: result.hex, src: result.src });
        delete state.ready[current.id];
        save();
    }

    // On recommence : la mesure qu'on venait d'enregistrer s'en va.
    function dropResult() {
        if (result && result.saved) {
            var id = result.saved.id;
            state.measures = state.measures.filter(function (m) { return m.id !== id; });
            save();
        }
        result = null;
    }

    function renderResult() {
        var test = current, r = result;
        if (!test || !r) return;
        var z = zoneFor(test, r.value);
        var sw = $('[data-res-swatch]');
        sw.hidden = !r.hex;
        sw.style.background = r.hex || '';
        $('[data-res-num]').textContent = (r.lt ? '< ' : r.gt ? '≥ ' : '') + fmt(r.value);
        $('[data-res-unit]').textContent = test.unit;
        var st = $('[data-res-state]');
        st.textContent = LEVEL_NAME[z.level];
        st.className = 'res__state is-' + z.level;
        $('[data-res-text]').textContent = typo(z.text);
        var sc = $('[data-res-scale]');
        sc.hidden = test.kind !== 'color';
        if (test.kind === 'color') {
            sc.innerHTML = scaleHtml(test);
            setPin(sc, Color.positionOf(test.steps, r.value));
        }
        var note = $('[data-res-note]');
        note.className = 'res__note ' + (r.saved ? 'is-saved' : 'is-ask');
        note.textContent = !r.saved ? 'Pas sûr de moi. La case entourée est-elle la bonne ?'
            : r.approx ? 'Mesure enregistrée. Lecture approchée tant que le test n\'est pas étalonné.'
            : 'Mesure enregistrée';
        $('[data-action="result-done"]').textContent = r.saved ? 'Terminé' : 'Oui, enregistrer';
        var redo = $('[data-action="result-redo"]');
        redo.hidden = r.src === 'manual';
        redo.textContent = r.src === 'drops' ? 'Recompter' : r.photo ? 'Reprendre la photo' : 'Recommencer la lecture';
        var fix = $('[data-action="result-fix"]');
        fix.hidden = test.kind !== 'color';
        fix.textContent = r.src === 'manual' ? 'Changer de couleur' : r.saved ? 'Ce n\'est pas la bonne couleur' : 'Non, choisir la couleur';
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
    var card = { canvas: document.createElement('canvas'), ctx: null, frozen: null, last: null, ts: [], since: 0 };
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
        if (cam.stream || cam.starting || !current || step !== 'read') return;
        $('[data-cam-off]').hidden = true;
        if (demo) { attach(demoStream()); return; }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            camError('Pas d\'appareil photo ici. Choisis la couleur toi-même, juste en dessous.');
            return;
        }
        cam.starting = true;
        navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
        }).then(function (stream) {
            cam.starting = false;
            if (view !== 'test' || !current || step !== 'read' || document.hidden) {
                stream.getTracks().forEach(function (t) { t.stop(); });
                return;
            }
            attach(stream);
        }).catch(function (e) {
            cam.starting = false;
            var denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
            camError(denied
                ? 'L\'appareil photo est bloqué. Autorise-le pour Éprouvette dans les réglages du téléphone.'
                : 'L\'appareil photo ne s\'ouvre pas. Réessaie, ou choisis la couleur toi-même.');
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

        var z = cam.caps.zoom;
        cam.zooms = z && z.max > z.min ? [1, 2, 3].filter(function (v) { return v >= z.min && v <= z.max; }) : [];
        var zoomBtn = $('[data-action="zoom"]');
        // (sur la carte, le zoom se règle seul : un bouton de moins)
        zoomBtn.hidden = cam.zooms.length < 2 || modeOf(current) === 'card';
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
        var problem = !res.whiteOk ? 'Pose le flacon sur une feuille blanche'
            : res.clipped ? 'Trop de lumière : éloigne la lampe'
            : res.uneven > 70 ? 'Vise seulement le liquide'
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
        if (!problem && off) problem = 'Couleur inconnue pour ce test';
        var ok = !problem && steady;

        var v = valueFromT(test, m.t);
        var value = v.value, lt = v.lt, gt = v.gt;

        tip.textContent = problem || (steady ? 'Lecture stable' : 'Ne bouge plus…');
        tip.classList.toggle('is-warn', !!problem);
        $('[data-cam]').classList.toggle('is-stable', ok);

        var num = $('[data-read-num]'), st = $('[data-read-state]'), msg = $('[data-read-msg]');
        if (problem && (!res.whiteOk || off)) {
            num.textContent = '–';
            setPin($('[data-aim-scale]'), null);
            st.textContent = 'en attente';
            st.className = 'read__state';
            msg.textContent = '';
            reading = null;
        } else {
            var z = zoneFor(test, value);
            num.textContent = v.text;
            setPin($('[data-aim-scale]'), m.t);
            st.textContent = LEVEL_NAME[z.level];
            st.className = 'read__state is-' + z.level;
            msg.textContent = calibrated ? z.text : 'Lecture approchée : étalonne ce test (les 3 points, en haut).';
            reading = ok ? { value: value, lt: lt, gt: gt, hex: hex, approx: !calibrated } : null;
        }
        $('[data-action="save-read"]').disabled = !reading;
    }

    // ------------------------------------------------------------------ lecture sur la carte
    // Le gabarit sur l'image : 9 cases de couleur en haut, 9 ronds blancs en bas. Sans res, à sa place de
    // départ, avec « flacon ici » sous le rond du milieu ; avec, calé sur la carte trouvée, la case qui
    // correspond entourée.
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
        var html = '';
        for (i = 0; i < N; i++) {
            html += '<circle' + (i === hit ? ' class="is-hit"' : '') + ' ' + at(top[i]) + ' r="' + (i === hit ? r + 6 : r).toFixed(1) + '"/>'
                + '<circle class="is-row-a' + (i === vial ? ' is-vial' : '') + '" ' + at(bottom[i]) + ' r="' + r.toFixed(1) + '"/>';
            if (i === hit) {
                html += '<text class="is-hit-label" x="' + top[i][0].toFixed(0) + '" y="' + (top[i][1] - r - 16).toFixed(0) + '">'
                    + esc(stepLabel(current, i)) + '</text>';
            }
        }
        if (!res) html += '<text x="' + GUIDE.cx + '" y="' + (GUIDE.cy + r + 26).toFixed(0) + '">flacon ici</text>';
        var svg = $('[data-card]');
        svg.innerHTML = html;
        svg.classList.toggle('is-locked', !!(res && res.aligned));
    }

    // La valeur d'une lecture sur la carte : celle de la case entourée, pour que l'image et le chiffre disent
    // la même chose.
    function cardReading(res, t) {
        var last = current.steps.length - 1;
        var hit = Math.max(0, Math.min(last, Math.round(t))), s = current.steps[hit];
        return { hit: hit, reading: { value: s.v, lt: !!s.lt, gt: hit === last && t > last - 0.04, hex: Color.labToHex(res.sample) } };
    }

    function onCardFrame(res) {
        var tip = $('[data-cam-tip]'), box = $('[data-cam]');
        // Au bout d'un moment sans photo, on propose de la prendre à la main.
        if (Date.now() - card.since > 8000) $('[data-action="force-photo"]').hidden = false;
        var problem = !res.aligned ? 'Cale les ronds sur ceux de la carte'
            : res.clipped ? 'Trop de reflet : bouge un peu'
            : res.vial < 0 ? 'Pose le flacon sur un rond blanc'
            : res.t == null ? 'Mets le flacon bien au milieu du rond'
            : res.d > MAX_D_CARD ? 'Couleur inconnue : est-ce la bonne carte ?'
            : null;
        if (problem) {
            card.ts = [];
            card.last = null;
            drawGuide(res.aligned ? res : null);
            box.classList.remove('is-stable');
            tip.textContent = problem;
            tip.classList.toggle('is-warn', res.aligned);
            return;
        }
        card.ts.push(res.t);
        if (card.ts.length > 6) card.ts.shift();
        var steady = card.ts.length >= 5 && Math.max.apply(null, card.ts) - Math.min.apply(null, card.ts) < 0.4;
        var t = card.ts.reduce(function (a, b) { return a + b; }, 0) / card.ts.length;
        card.last = cardReading(res, t);
        drawGuide(res, card.last.hit);
        tip.textContent = 'Parfait, ne bouge plus…';
        tip.classList.remove('is-warn');
        box.classList.add('is-stable');
        if (steady) capture(false);
    }

    // Photo demandée à la main alors que la carte n'est pas calée de façon sûre : on lit quand même
    // l'image telle qu'elle est (flacon supposé au milieu s'il n'est pas repéré), et on demande confirmation.
    function forceCard() {
        if (card.last) { capture(false); return; }
        var res;
        try {
            res = Color.readCard(card.ctx.getImageData(0, 0, CW, CH).data, CW, CH, { cx: GUIDE.cx, cy: GUIDE.cy, s: GUIDE.s, force: true });
        } catch (e) { res = null; }
        // Rien de lisible, ou une couleur qui n'est pas sur la carte : autant la choisir à la main.
        if (!res || res.t == null || res.d > MAX_D_CARD) {
            setStep('pick');
            toast('Je n\'arrive pas à lire la carte. Choisis la couleur toi-même.');
            return;
        }
        card.last = cardReading(res, res.t);
        drawGuide(res, card.last.hit);
        capture(true);
    }

    // La photo : on garde l'image, la case qui correspond entourée, et on passe au résultat.
    function capture(unsure) {
        if (!card.last || card.frozen) return;
        card.frozen = card.last;
        var box = $('[data-cam]'), url = '';
        try { url = card.canvas.toDataURL('image/jpeg', 0.82); } catch (e) { url = ''; }
        box.style.backgroundImage = url ? 'url("' + url + '")' : '';
        box.classList.add('is-photo');
        var r = card.last.reading;
        showResult({ value: r.value, lt: r.lt, gt: r.gt, hex: r.hex, src: 'camera', photo: true, unsure: !!unsure });
    }

    function clearPhoto() {
        var box = $('[data-cam]');
        box.style.backgroundImage = '';
        box.classList.remove('is-photo', 'is-stable');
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
        $('[data-aim-scale]').innerHTML = scaleHtml(test);
        resetReadUi();
    }

    // ------------------------------------------------------------------ gouttes
    function renderDrops() {
        var test = current;
        $('[data-drops-list]').innerHTML = '<li>' + esc(test.prep[0]) + '</li>'
            + '<li>Ajoute le réactif <b>goutte à goutte</b>, en remuant. Touche le rond à chaque goutte.</li>'
            + '<li>Arrête quand l\'eau passe ' + esc(test.change) + '.</li>';
        $('[data-drops-count]').textContent = drops;
        $('.drops__lbl').textContent = drops > 1 ? 'gouttes' : 'goutte';
        $('[data-action="save-drops"]').disabled = !drops;
        $('[data-action="drop-undo"]').hidden = !drops;
    }

    // ------------------------------------------------------------------ minuteur
    // Un minuteur par test : on peut lancer les nitrates, puis faire les nitrites pendant qu'ils attendent.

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

    var READY_FOR = 30 * 60000; // un test reste « prêt à lire » une demi-heure après la sonnerie

    function waitOf(test) { return state.waits[test.id] || test.wait || 300; }

    // Le numéro du minuteur d'un test côté Android (alarme et notification).
    function slotOf(test) { return TESTS.indexOf(test) + 1; }

    function startTimer(test, seconds) {
        state.timers[test.id] = Date.now() + seconds * 1000;
        delete state.ready[test.id];
        save();
        if (native) {
            var res = Native.startTimer(slotOf(test), test.name + ' : c\'est prêt, tu peux lire le test', seconds);
            if (res === 'permission') toast('Autorise les notifications pour être prévenu.');
        } else {
            try {
                var AC = window.AudioContext || window.webkitAudioContext;
                if (AC && !audio) audio = new AC();
                if (audio && audio.state === 'suspended') audio.resume();
            } catch (e) { audio = null; }
        }
    }

    function cancelTimer(test) {
        delete state.timers[test.id];
        save();
        Native.cancelTimer(slotOf(test));
    }

    // Les chiffres qui défilent : sur l'accueil et sur l'écran d'attente.
    function renderClocks() {
        if (view === 'home') {
            $$('[data-clock]').forEach(function (el) {
                var id = el.getAttribute('data-clock');
                if (state.timers[id]) el.textContent = clock(leftOf(id));
            });
        }
        if (view === 'test' && step === 'wait') renderWait();
    }

    function tick() {
        var now = Date.now(), changed = false;
        Object.keys(state.timers).forEach(function (id) {
            var end = state.timers[id];
            if (now < end) return;
            var test = testById(id), late = now - end;
            delete state.timers[id];
            changed = true;
            if (!test || late > READY_FOR) return;
            state.ready[id] = end;
            if (late < 60000) {
                if (!native) { beep(); vibrate([250, 120, 250, 120, 250]); }
                else vibrate(60);
            }
            if (view === 'test' && current === test) {
                if (step === 'wait') setStep(readStep(test));
            } else if (late < 60000) {
                toast(test.name + ' est prêt', {
                    label: 'Lire',
                    onClick: function () { if (view === 'test') leaveTest(); openTest(id); }
                });
            }
        });
        Object.keys(state.ready).forEach(function (id) {
            if (now - state.ready[id] > READY_FOR) { delete state.ready[id]; changed = true; }
        });
        if (changed) {
            save();
            if (view === 'home') renderHome();
        }
        renderClocks();
    }
    setInterval(tick, 500);

    // ------------------------------------------------------------------ feuilles du test
    // Options de la lecture « flacon seul » : étalonner sur la carte, ou revenir au mode simple.
    function menuSheet() {
        var test = current;
        var has = !!state.calib[test.id];
        openSheet('<h3>' + esc(test.name) + '</h3><div class="menu">'
            + '<button type="button" data-action="calib-start"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M9 12h6M12 9v6"/></svg>'
            + '<span>' + (has ? 'Refaire l\'étalonnage' : 'Étalonner sur ma carte') + '<small>Vise chaque couleur de ta carte, une fois pour toutes.</small></span></button>'
            + (has ? '<button type="button" data-action="calib-clear"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg>'
                + '<span>Effacer l\'étalonnage</span></button>' : '')
            + '<button type="button" data-action="mode-toggle"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>'
            + '<span>' + (test.card ? 'Lire sur la carte' : 'Choisir la couleur à la main') + '<small>Le plus simple.</small></span></button>'
            + '</div><div class="btn-col"><button type="button" class="btn" data-action="sheet-close">Fermer</button></div>');
    }

    // ------------------------------------------------------------------ réglages

    function renderSettings() {
        $('[data-my-tests]').innerHTML = TESTS.map(function (t) {
            return '<label class="switch"><span class="sym">' + symHtml(t.sym) + '</span>'
                + '<span class="switch__name">' + esc(t.name) + (state.calib[t.id] ? ' <span class="switch__tag">étalonné</span>' : '') + '</span>'
                + '<input type="checkbox" data-toggle-test="' + t.id + '"' + (state.hidden[t.id] ? '' : ' checked') + '></label>';
        }).join('');
        var n = state.measures.length;
        $('[data-storage-info]').textContent = (n ? n + (n > 1 ? ' mesures' : ' mesure') : 'Aucune mesure')
            + ' sur ce téléphone. Rien ne part ailleurs.';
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
                next.timers = {};
                next.ready = {};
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

        // préparer, attendre
        'prep-done': function () {
            startTimer(current, waitOf(current));
            setStep('wait');
        },
        'skip-wait': function () {
            if (state.timers[current.id]) cancelTimer(current);
            setStep(readStep(current));
        },

        // lire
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
        'force-photo': forceCard,
        'save-read': function () {
            if (!reading || !current) return;
            showResult({ value: reading.value, lt: reading.lt, gt: reading.gt, hex: reading.hex, src: 'camera', approx: reading.approx });
        },
        pick: function () { setStep('pick'); },
        'pick-alt': function () {
            // carte sans ronds : la lecture à l'appareil photo se fait flacon seul, et demande un étalonnage
            if (modeOf(current) === 'pick') { state.modes[current.id] = 'aim'; save(); }
            setStep('read');
        },
        'mode-toggle': function () {
            delete state.modes[current.id];
            save();
            closeSheet();
            setStep(readStep(current));
        },

        // résultat
        'result-done': function () { commitResult(); ACTIONS.back(); },
        'result-redo': function () {
            var src = result && result.src;
            dropResult();
            if (src === 'drops') { drops = 0; setStep('drops'); }
            else setStep('read');
        },
        'result-fix': function () { dropResult(); setStep('pick'); },

        // étalonnage (flacon seul)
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

        // gouttes
        drop: function () { drops++; vibrate(12); renderDrops(); },
        'drop-undo': function () { drops = Math.max(0, drops - 1); renderDrops(); },
        'save-drops': function () {
            if (!drops || !current) return;
            showResult({ value: drops * current.perDrop, src: 'drops' });
        },

        // réglages
        export: exportData,
        import: function () { $('[data-import-input]').click(); },
        wipe: function () {
            openSheet('<h3>Tout effacer ?</h3><p>Toutes tes mesures seront supprimées de ce téléphone.</p>'
                + '<div class="btn-col"><button type="button" class="btn btn--danger" data-action="wipe-ok">Tout effacer</button>'
                + '<button type="button" class="btn" data-action="sheet-close">Annuler</button></div>');
        },
        'wipe-ok': function () {
            TESTS.forEach(function (t) { Native.cancelTimer(slotOf(t)); });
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
            showResult({ value: s.v, lt: !!s.lt, hex: stepHex(current, i), src: 'manual' });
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
        } else if (view === 'test' && step === 'read') {
            startCamera();
            requestWake();
        }
        tick();
    });

    window.addEventListener('popstate', function () {
        closeSheet();
        if (view === 'test') leaveTest();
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
    tick();
    if (native) {
        checkUpdate(true);
    } else if ('serviceWorker' in navigator && location.protocol === 'https:') {
        navigator.serviceWorker.register('./sw.js').catch(function () { /* hors ligne indisponible */ });
    }
})();
