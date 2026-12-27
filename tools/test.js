// Tests de la logique de couleur (js/color.js) et des données des tests (js/tests.js).
// Usage : node tools/test.js
'use strict';
const assert = require('node:assert');
const path = require('node:path');
const Color = require(path.join(__dirname, '..', 'js', 'color.js'));
require(path.join(__dirname, '..', 'js', 'tests.js'));
const TESTS = globalThis.EprouvetteTests;

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok  ' + name); };
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} attendu ${b} ± ${eps}, obtenu ${a}`);

// Un reflet large : de la lumière blanche ajoutée, brûlée au centre, qui s'estompe jusqu'au rayon r.
function veil(px, dx, dy, r) {
  const d = Math.hypot(dx, dy);
  if (d >= r) return px;
  const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const srgb = (v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
  const k = Math.min(1, 1.5 * (1 - d / r));
  return px.map((v) => srgb(Math.min(1, lin(v) + k * (1 - lin(v)))));
}

// Image carrée de synthèse : un fond, une pastille au centre, éclairage et dominante au choix.
function scene(n, bg, disc, { gain = 1, tint = [1, 1, 1], radius = 0.12, glare = false, flare = null } = {}) {
  const data = new Uint8ClampedArray(n * n * 4);
  const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const srgb = (v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
  const lit = (rgb) => rgb.map((v, k) => srgb(Math.min(1, lin(v) * gain * tint[k])));
  const c = (n - 1) / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - c, y - c);
    let px = lit(d <= n * radius ? disc : bg);
    if (glare && d < 3) px = [255, 255, 255];
    if (flare && d <= n * radius) px = veil(px, x - c - flare[0] * n * radius, y - c - flare[1] * n * radius, n * radius * 0.75);
    data.set([px[0], px[1], px[2], 255], (y * n + x) * 4);
  }
  return data;
}

const no3 = TESTS.find((t) => t.id === 'no3');
const pts = (t) => t.steps.map((s) => Color.hexToLab(s.c));
const read = (t, data, n = 200) => {
  const r = Color.analyse(data, n);
  return { r, m: Color.match(Color.correct(r.sample, r.whiteOk ? r.white : null), pts(t)) };
};

test('Lab : blanc, noir et aller-retour', () => {
  near(Color.hexToLab('#ffffff')[0], 100, 0.01);
  near(Color.hexToLab('#000000')[0], 0, 0.01);
  for (const hex of ['#fdd04a', '#1f80b0', '#a31932', '#7ccb7c']) assert.strictEqual(Color.labToHex(Color.hexToLab(hex)), hex);
});

test('chaque case de chaque carte se relit à sa place', () => {
  for (const t of TESTS.filter((x) => x.kind === 'color')) {
    t.steps.forEach((s, i) => {
      const { r, m } = read(t, scene(200, [255, 255, 255], Color.hexToRgb(s.c)));
      assert.ok(r.whiteOk, `${t.id} : blanc non reconnu`);
      near(m.t, i, 0.06, `${t.id} case ${i} :`);
      assert.ok(m.d < 2, `${t.id} case ${i} : écart ${m.d}`);
    });
  }
});

test('la lecture ne dépend ni de la luminosité ni de la dominante de l\'éclairage', () => {
  const disc = Color.hexToRgb(no3.steps[5].c); // 20 mg/l
  for (const opt of [{ gain: 0.55 }, { gain: 0.8, tint: [1, 0.9, 0.72] }, { gain: 0.7, tint: [0.8, 0.92, 1] }]) {
    const { r, m } = read(no3, scene(200, [255, 255, 255], disc, opt));
    assert.ok(r.whiteOk);
    near(m.t, 5, 0.12, JSON.stringify(opt));
  }
});

test('un reflet au centre ne fausse pas la lecture', () => {
  const { m } = read(no3, scene(200, [250, 250, 250], Color.hexToRgb(no3.steps[8].c), { glare: true }));
  near(m.t, 8, 0.1);
});

// Où que tombe le reflet sur le liquide (au centre, sur un bord), la valeur lue reste celle sans reflet.
const FLARES = [[0, 0], [0.45, 0], [-0.45, 0.1], [0, 0.5], [0.3, -0.4], [-0.35, -0.35], [0.7, 0.2]];

test('flacon seul : un reflet large ne change pas la lecture, où qu\'il soit', () => {
  for (const t of [no3, TESTS.find((x) => x.id === 'ph310')]) {
    for (const i of [1, 4, t.steps.length - 2]) {
      const disc = Color.hexToRgb(t.steps[i].c);
      const clean = read(t, scene(200, [250, 250, 250], disc, { gain: 0.8 })).m.t;
      for (const flare of FLARES) {
        const { m } = read(t, scene(200, [250, 250, 250], disc, { gain: 0.8, flare }));
        near(m.t, clean, 0.12, `${t.id} case ${i}, reflet ${flare} :`);
      }
    }
  }
});

test('la couleur dominante ignore le bord du verre quand la visée déborde du liquide', () => {
  const disc = Color.hexToRgb(no3.steps[6].c);
  const clean = read(no3, scene(200, [250, 250, 250], disc, { gain: 0.8 })).m.t;
  const small = read(no3, scene(200, [250, 250, 250], disc, { gain: 0.8, radius: 0.08 }));   // flacon plus petit que le disque lu
  near(small.m.t, clean, 0.08);
  assert.ok(small.r.share < 0.8 && small.r.share > 0.4, 'part de la couleur lue : ' + small.r.share);
});

test('entre deux cases : valeur interpolée et arrondie', () => {
  const a = Color.hexToLab(no3.steps[3].c), b = Color.hexToLab(no3.steps[4].c); // 5 et 15 mg/l
  const m = Color.match(a.map((v, k) => (v + b[k]) / 2), pts(no3));
  near(m.t, 3.5, 0.02);
  near(Color.valueAt(no3.steps, m.t), 10, 0.2);
  const r = Color.roundOnScale(no3.steps, m.t);
  assert.strictEqual(r.value, 10);
  assert.strictEqual(r.decimals, 0);
});

// Carte de synthèse vue du dessus : 9 cases de couleur, 9 ronds vides dessous, un flacon posé sur l'un d'eux.
function cardScene(t, { vial = 4, liquid, dx = 0, dy = 0, scale = 1, rot = 0, gain = 0.85, tint = [1, 1, 1], flare = null, W = 640, H = 400 } = {}) {
  const data = new Uint8ClampedArray(W * H * 4);
  const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const srgb = (v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
  const lit = (rgb) => rgb.map((v, k) => srgb(Math.min(1, lin(v) * gain * tint[k])));
  const s0 = W / 10.6, s = s0 * scale, ox = W / 2 + dx * s0, oy = H / 2 + dy * s0, yTop = oy - 1.6 * s;
  const cols = t.steps.map((st) => Color.hexToRgb(st.c));
  const co = Math.cos(rot), si = Math.sin(rot);
  for (let py = 0; py < H; py++) for (let pxl = 0; pxl < W; pxl++) {
    // la carte tourne de « rot » autour du rond du milieu : on ramène chaque point dans son repère
    const x = ox + (pxl - ox) * co + (py - oy) * si, y = oy - (pxl - ox) * si + (py - oy) * co;
    let px = [250, 250, 248];
    for (let i = 0; i < 9; i++) {
      const cx = ox + (i - 4) * s;
      if (Math.hypot(x - cx, y - yTop) <= 0.47 * s) px = cols[i];
      const d = Math.hypot(x - cx, y - oy);
      if (Math.abs(d - 0.47 * s) < 0.8) px = [150, 150, 150];           // contour du rond vide
      if (i === vial) {
        if (d <= 0.62 * s) px = [205, 210, 208];                          // verre
        if (Math.abs(d - 0.6 * s) < 2.5) px = [70, 75, 75];               // bord du flacon
        if (d <= 0.42 * s) px = liquid;                                   // liquide
        if (Math.hypot(x - cx + 6, y - oy + 5) < 3) px = [255, 255, 255]; // reflet
      }
    }
    px = lit(px);
    if (flare && vial >= 0) {
      const cx = ox + (vial - 4) * s;
      if (Math.hypot(x - cx, y - oy) <= 0.42 * s) px = veil(px, x - cx - flare[0] * 0.42 * s, y - oy - flare[1] * 0.42 * s, 0.42 * s * 0.75);
    }
    data.set([px[0], px[1], px[2], 255], (py * W + pxl) * 4);
  }
  return data;
}
const guide = { cx: 320, cy: 200, s: 640 / 10.6 };

test('carte : chaque couleur posée sur la rangée A est retrouvée dans la rangée B', () => {
  for (const t of TESTS.filter((x) => x.card)) {
    t.steps.forEach((st, i) => {
      const r = Color.readCard(cardScene(t, { liquid: Color.hexToRgb(st.c) }), 640, 400, guide);
      assert.ok(r.aligned, `${t.id} : carte non reconnue`);
      assert.strictEqual(r.vial, 4, `${t.id} : flacon non trouvé`);
      // deux cases presque identiques sur la carte : l'une ou l'autre est une bonne réponse
      const twin = (j) => j >= 0 && j < 9 && Color.dist(Color.hexToLab(t.steps[j].c), Color.hexToLab(st.c)) < 4;
      assert.ok(Math.abs(r.t - i) < 0.12 || twin(Math.round(r.t)), `${t.id} case ${i} : lu ${r.t}`);
      assert.ok(r.d < 3, `${t.id} case ${i} : écart ${r.d}`);
    });
  }
});

test('carte : mal cadrée, de travers en échelle, sous une lumière chaude et faible', () => {
  const liquid = Color.hexToRgb(no3.steps[6].c);
  for (const o of [{ dx: 0.3, dy: -0.25 }, { dx: -0.33, dy: 0.2, scale: 1.08 }, { scale: 0.92, gain: 0.5, tint: [1, 0.85, 0.65] }, { vial: 1 }, { vial: 8, dx: 0.2 }, { rot: 0.06, dx: 0.1 }, { rot: -0.08, scale: 1.05, vial: 6 }]) {
    const r = Color.readCard(cardScene(no3, { liquid, ...o }), 640, 400, guide);
    assert.ok(r.aligned, 'non reconnue : ' + JSON.stringify(o));
    assert.strictEqual(r.vial, o.vial ?? 4, 'flacon : ' + JSON.stringify(o));
    near(r.t, 6, 0.15, JSON.stringify(o));
  }
});

test('carte : un reflet large sur le flacon ne change pas la lecture, où qu\'il soit', () => {
  for (const t of [no3, TESTS.find((x) => x.id === 'ph67'), TESTS.find((x) => x.id === 'ph79')]) {
    for (const i of [1, 6]) {
      const liquid = Color.hexToRgb(t.steps[i].c);
      for (const o of [{ dx: 0.12, dy: 0.1 }]) {
        const clean = Color.readCard(cardScene(t, { liquid, ...o }), 640, 400, guide);
        for (const flare of FLARES.slice(0, 5)) {
          const r = Color.readCard(cardScene(t, { liquid, flare, ...o }), 640, 400, guide);
          assert.ok(r.aligned && r.vial === 4, `${t.id} : carte ou flacon non reconnus`);
          // même couleur lue ; et même place sur l'échelle, sauf entre deux cases presque identiques de la carte
          assert.ok(Color.dist(r.sample, clean.sample) < 1.5, `${t.id} case ${i}, reflet ${flare} : couleur lue ${r.sample} au lieu de ${clean.sample}`);
          assert.ok(Math.abs(r.t - clean.t) < 0.12 || Color.dist(r.labs[Math.round(r.t)], r.labs[Math.round(clean.t)]) < 4, `${t.id} case ${i}, reflet ${flare} : lu ${r.t} au lieu de ${clean.t}`);
        }
      }
    }
  }
});

test('carte : sans carte, ou sans flacon, pas de lecture', () => {
  const blank = new Uint8ClampedArray(640 * 400 * 4).fill(235);
  assert.strictEqual(Color.readCard(blank, 640, 400, guide).aligned, false);
  const r = Color.readCard(cardScene(no3, { vial: -1, liquid: [0, 0, 0] }), 640, 400, guide);
  assert.ok(r.aligned);
  assert.strictEqual(r.vial, -1);
  assert.strictEqual(r.t, null);
  // lecture demandée à la main : le flacon est supposé au milieu, une valeur sort quand même
  const forced = Color.readCard(cardScene(no3, { liquid: Color.hexToRgb(no3.steps[2].c), gain: 0.2 }), 640, 400, { ...guide, force: true });
  near(forced.t, 2, 0.15);
});

test('sans blanc autour (fond coloré ou sombre), la lecture est refusée', () => {
  assert.strictEqual(Color.analyse(scene(200, [40, 90, 200], [250, 200, 60]), 200).whiteOk, false);
  assert.strictEqual(Color.analyse(scene(200, [30, 30, 30], [250, 200, 60]), 200).whiteOk, false);
});

test('blanc brûlé signalé', () => {
  assert.strictEqual(Color.analyse(scene(200, [255, 255, 255], [250, 200, 60]), 200).clipped, true);
  assert.strictEqual(Color.analyse(scene(200, [255, 255, 255], [250, 200, 60], { gain: 0.7 }), 200).clipped, false);
});

test('positionOf est l\'inverse de valueAt', () => {
  for (const t of [0, 0.5, 3.25, 7.9, 8]) near(Color.positionOf(no3.steps, Color.valueAt(no3.steps, t)), t, 1e-9);
});

test('données : échelles croissantes, repères couvrant toutes les valeurs', () => {
  const ids = new Set();
  for (const t of TESTS) {
    assert.ok(!ids.has(t.id), 'id en double : ' + t.id); ids.add(t.id);
    assert.ok(t.zones.length && t.zones[t.zones.length - 1].upTo === Infinity, t.id + ' : dernier repère sans limite');
    t.zones.forEach((z, i) => {
      assert.ok(['ok', 'warn', 'bad', 'info'].includes(z.level) && z.text, t.id + ' : repère incomplet');
      if (i) assert.ok(z.upTo > t.zones[i - 1].upTo, t.id + ' : repères non croissants');
    });
    if (t.kind === 'color') {
      assert.ok(t.steps.length >= 2, t.id);
      if (t.card) assert.strictEqual(t.steps.length, Color.CARD.fields, t.id + ' : une carte à comparateur a 9 cases');
      t.steps.forEach((s, i) => {
        assert.ok(/^#[0-9a-f]{6}$/.test(s.c), t.id + ' : couleur ' + s.c);
        if (i) assert.ok(s.v > t.steps[i - 1].v, t.id + ' : échelle non croissante');
      });
    } else {
      assert.ok(t.kind === 'drops' && t.perDrop > 0 && t.change, t.id);
    }
  }
});

console.log(`\n${passed} tests réussis.`);
