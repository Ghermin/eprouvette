// Logique pure, sans DOM : lecture d'une image (échantillon au centre, blanc autour),
// correction par le blanc, passage en CIE Lab et recherche de la valeur sur l'échelle d'un test.
// Chargé par la page et par tools/test.js (Node).
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.EprouvetteColor = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // sRGB 0..255 → lumière linéaire 0..1
    var LIN = new Float32Array(256);
    for (var i = 0; i < 256; i++) {
        var c = i / 255;
        LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }

    // Géométrie de la visée, en fraction du côté de l'image carrée analysée.
    var SAMPLE_R = 0.10;   // disque lu au centre : le liquide (on y cherche la couleur dominante)
    var SAME = 6;          // écart de couleur (Lab) en dessous duquel deux points sont « la même plage »
    var WHITE_IN = 0.17;   // couronne où l'on cherche le blanc : autour du flacon…
    var WHITE_OUT = 0.44;  // …mais près de lui, pour avoir le même éclairage
    var L_WEIGHT = 0.7;    // la clarté compte un peu moins que la teinte (épaisseur de liquide, ombre)

    function hexToRgb(hex) {
        var h = String(hex).replace('#', '');
        if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
        var n = parseInt(h, 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    function rgbToHex(rgb) {
        return '#' + rgb.map(function (v) {
            return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
        }).join('');
    }

    function f(t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; }
    function fInv(t) { return t > 0.206893 ? t * t * t : (t - 16 / 116) / 7.787; }

    // RGB linéaire (0..1, D65) → Lab
    function linToLab(r, g, b) {
        var x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
        var y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
        var z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;
        var fx = f(x), fy = f(y), fz = f(z);
        return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
    }

    function rgbToLab(rgb) { return linToLab(LIN[rgb[0]], LIN[rgb[1]], LIN[rgb[2]]); }
    function hexToLab(hex) { return rgbToLab(hexToRgb(hex)); }

    function labToRgb(lab) {
        var fy = (lab[0] + 16) / 116, fx = fy + lab[1] / 500, fz = fy - lab[2] / 200;
        var x = fInv(fx) * 0.95047, y = fInv(fy), z = fInv(fz) * 1.08883;
        var lin = [
            3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
            -0.9692660 * x + 1.8760108 * y + 0.0415560 * z,
            0.0556434 * x - 0.2040259 * y + 1.0572252 * z
        ];
        return lin.map(function (v) {
            v = Math.max(0, Math.min(1, v));
            return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
        });
    }

    function labToHex(lab) { return rgbToHex(labToRgb(lab)); }

    function dist(p, q) {
        var dl = (p[0] - q[0]) * L_WEIGHT, da = p[1] - q[1], db = p[2] - q[2];
        return Math.sqrt(dl * dl + da * da + db * db);
    }

    // La plus grande plage unie d'un nuage de points (lin = RVB linéaire, lab = les mêmes en Lab).
    // Renvoie { lin, count } ou null.
    function plage(lin, lab) {
        var n = lin.length, near2 = SAME * SAME, best = -1, bestCount = 0, count, i, j, p, q, dl, a, b;
        if (n < 8) return null;
        for (i = 0; i < n; i++) {
            p = lab[i]; count = 0;
            for (j = 0; j < n; j++) {
                q = lab[j];
                dl = (p[0] - q[0]) * L_WEIGHT; a = p[1] - q[1]; b = p[2] - q[2];
                if (dl * dl + a * a + b * b < near2) count++;
            }
            if (count > bestCount) { bestCount = count; best = i; }
        }
        // On part du point le plus entouré et on glisse vers le cœur de sa plage, en resserrant le rayon :
        // la frange d'un reflet (un dégradé d'un seul côté) ne tire plus la moyenne vers le blanc.
        var RADII = [1, 1, 0.75, 0.5, 0.5, 0.5, 0.5, 0.5];
        var centre = lab[best], m = null, k, pass, sum, mid, rad;
        for (pass = 0; pass < RADII.length; pass++) {
            rad = SAME * RADII[pass];
            sum = [0, 0, 0]; mid = [0, 0, 0]; k = 0;
            for (j = 0; j < n; j++) {
                q = lab[j];
                if (dist(centre, q) >= rad) continue;
                sum[0] += lin[j][0]; sum[1] += lin[j][1]; sum[2] += lin[j][2];
                mid[0] += q[0]; mid[1] += q[1]; mid[2] += q[2];
                k++;
            }
            if (k < 5) break;
            m = [sum[0] / k, sum[1] / k, sum[2] / k];
            centre = [mid[0] / k, mid[1] / k, mid[2] / k];
        }
        if (!m) return null;
        for (j = 0, k = 0; j < n; j++) if (dist(centre, lab[j]) < SAME) k++;
        return { lin: m, count: k };
    }

    // Couleur dominante d'un disque, en RVB linéaire : celle de sa plus grande plage unie.
    // Le bord du verre ou une ombre forment des plages plus petites : ils ne déplacent pas le résultat.
    // Un reflet, lui, ajoute de la lumière blanche au liquide : si la plage trouvée est « une plage plus
    // sombre et colorée + du blanc », c'est la plus sombre qui est le liquide. On lit ainsi la même couleur
    // où que tombe le reflet. white (facultatif) : le blanc de la scène.
    // Renvoie { lin, share } (share = part du disque qui a cette couleur), ou null.
    function dominant(data, w, h, cx, cy, r, white) {
        var x0 = Math.max(0, Math.ceil(cx - r)), x1 = Math.min(w - 1, Math.floor(cx + r));
        var y0 = Math.max(0, Math.ceil(cy - r)), y1 = Math.min(h - 1, Math.floor(cy + r));
        var step = Math.max(1, Math.round(r / 9)), r2 = r * r;
        var ws = [0, 1, 2].map(function (k) { return white && white[k] > 0.001 ? white[k] : 1; });
        var norm = function (p) { return [Math.min(1.02, p[0] / ws[0]), Math.min(1.02, p[1] / ws[1]), Math.min(1.02, p[2] / ws[2])]; };
        var lin, lab, total, strict, x, y, i, dx, dy, p;
        // Sans le cœur des reflets : le blanc brûlé, et tout ce qui est plus clair que le blanc de la scène
        // (rien de posé sur la carte ne l'est). S'il ne reste presque rien, c'est le liquide lui-même qui est
        // très clair sous une lumière forte : on reprend alors tous les points.
        for (strict = 1; strict >= 0; strict--) {
            lin = []; lab = []; total = 0;
            for (y = y0; y <= y1; y += step) {
                dy = y - cy;
                for (x = x0; x <= x1; x += step) {
                    dx = x - cx;
                    if (dx * dx + dy * dy > r2) continue;
                    total++;
                    i = (y * w + x) * 4;
                    if (strict && data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245) continue;
                    p = [LIN[data[i]], LIN[data[i + 1]], LIN[data[i + 2]]];
                    if (strict && white && p[0] > 1.03 * ws[0] && p[1] > 1.03 * ws[1] && p[2] > 1.03 * ws[2]) continue;
                    lin.push(p);
                    // en Lab ramené au blanc de la scène : les écarts y sont les mêmes sous toutes les lumières
                    p = norm(p);
                    lab.push(linToLab(p[0], p[1], p[2]));
                }
            }
            if (lin.length >= Math.max(8, total * 0.15)) break;
        }
        var found = plage(lin, lab), turn, under, lower, a, b, u, v, k, uu, vv, res;
        if (!found) return null;
        for (turn = 0; turn < 2; turn++) {
            a = norm(found.lin);
            var la = linToLab(a[0], a[1], a[2]);
            under = lab.map(function (q) { return q[0] < la[0] - SAME; });
            lower = plage(lin.filter(function (q, j) { return under[j]; }), lab.filter(function (q, j) { return under[j]; }));
            if (!lower || lower.count < found.count / 3) break;
            b = norm(lower.lin);
            var lb = linToLab(b[0], b[1], b[2]);
            if (lb[1] * lb[1] + lb[2] * lb[2] < 144) break;                  // une ombre grise, pas un liquide
            // found = lower + k × (blanc − lower) ?
            v = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
            u = [1 - b[0], 1 - b[1], 1 - b[2]];
            uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
            vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
            if (!uu || !vv) break;
            k = (v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / uu;
            res = Math.sqrt(Math.max(0, vv - k * k * uu) / vv);
            if (k <= 0 || k > 1.05 || res > 0.35) break;
            found = lower;
        }
        return { lin: found.lin, share: found.count / total };
    }

    // Lit une image carrée RGBA (Uint8ClampedArray, n × n).
    // Renvoie { sample, white, whiteOk, clipped, share } ; sample et white en RGB linéaire,
    // share = part du disque central qui a la couleur lue (faible : reflets, bord du flacon).
    function analyse(data, n) {
        var cx = (n - 1) / 2, cy = (n - 1) / 2;
        var rs = n * SAMPLE_R, rin = n * WHITE_IN, rout = n * WHITE_OUT;
        var rs2 = rs * rs, rin2 = rin * rin, rout2 = rout * rout;
        var hist = new Uint32Array(256), ring = [];
        var x, y, i, d2, r, g, b, luma;
        for (y = 0; y < n; y++) {
            for (x = 0; x < n; x++) {
                d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
                if (d2 > rout2 || (d2 > rs2 && d2 < rin2)) continue;
                i = (y * n + x) * 4;
                r = data[i]; g = data[i + 1]; b = data[i + 2];
                luma = (r * 54 + g * 183 + b * 19) >> 8;
                if (d2 > rs2) { hist[luma]++; ring.push(luma, r, g, b); }
            }
        }

        // Blanc : la tranche claire de la couronne (du 70e au 95e centile de luminosité),
        // sans les tout derniers points, qui sont des reflets.
        var total = ring.length / 4, acc = 0, t70 = 255, t95 = 255, seen70 = false;
        for (i = 0; i < 256; i++) {
            acc += hist[i];
            if (!seen70 && acc >= total * 0.70) { t70 = i; seen70 = true; }
            if (acc >= total * 0.95) { t95 = i; break; }
        }
        var w = [0, 0, 0], wn = 0, clip = 0;
        for (i = 0; i < ring.length; i += 4) {
            luma = ring[i];
            if (luma < t70 || luma > t95) continue;
            r = ring[i + 1]; g = ring[i + 2]; b = ring[i + 3];
            w[0] += LIN[r]; w[1] += LIN[g]; w[2] += LIN[b];
            if (r >= 250 || g >= 250 || b >= 250) clip++;
            wn++;
        }
        var white = null, whiteOk = false, clipped = false;
        if (wn) {
            white = [w[0] / wn, w[1] / wn, w[2] / wn];
            var mx = Math.max(white[0], white[1], white[2]), mn = Math.min(white[0], white[1], white[2]);
            // Un blanc photographié reste à peu près neutre et nettement éclairé.
            whiteOk = mx > 0.16 && (mx - mn) / mx < 0.42;
            clipped = clip / wn > 0.5;
        }
        var dom = dominant(data, n, n, cx, cy, rs, whiteOk ? white : null);
        return { sample: dom ? dom.lin : [0, 0, 0], white: white, whiteOk: whiteOk, clipped: clipped, share: dom ? dom.share : 0 };
    }

    // Couleur de l'échantillon ramenée à un blanc parfait, en Lab.
    function correct(sample, white) {
        var c = [0, 1, 2].map(function (k) {
            var v = white && white[k] > 0.001 ? sample[k] / white[k] : sample[k];
            return Math.max(0, Math.min(1.02, v));
        });
        return linToLab(c[0], c[1], c[2]);
    }

    // Place une couleur sur l'échelle d'un test : la ligne brisée qui relie les couleurs de la carte.
    // Renvoie { t, d } : t = position (0 = première case, n-1 = dernière), d = écart à l'échelle.
    function match(lab, pts) {
        var best = { t: 0, d: Infinity };
        for (var i = 0; i < pts.length - 1; i++) {
            var p = pts[i], q = pts[i + 1];
            var vx = (q[0] - p[0]) * L_WEIGHT, vy = q[1] - p[1], vz = q[2] - p[2];
            var wx = (lab[0] - p[0]) * L_WEIGHT, wy = lab[1] - p[1], wz = lab[2] - p[2];
            var len2 = vx * vx + vy * vy + vz * vz;
            var u = len2 ? (wx * vx + wy * vy + wz * vz) / len2 : 0;
            u = Math.max(0, Math.min(1, u));
            var dx = wx - u * vx, dy = wy - u * vy, dz = wz - u * vz;
            var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (d < best.d) best = { t: i + u, d: d };
        }
        if (pts.length === 1) best = { t: 0, d: dist(lab, pts[0]) };
        return best;
    }

    // Valeur à la position t d'une échelle [{ v }, …] (interpolation entre deux cases).
    function valueAt(steps, t) {
        var last = steps.length - 1;
        t = Math.max(0, Math.min(last, t));
        var i = Math.min(last - 1, Math.floor(t)), u = t - i;
        if (last === 0) return steps[0].v;
        return steps[i].v + (steps[i + 1].v - steps[i].v) * u;
    }

    // Position d'une valeur sur l'échelle (l'inverse de valueAt), pour placer un repère.
    function positionOf(steps, v) {
        var last = steps.length - 1;
        if (v <= steps[0].v) return 0;
        if (v >= steps[last].v) return last;
        for (var i = 0; i < last; i++) {
            if (v <= steps[i + 1].v) return i + (v - steps[i].v) / (steps[i + 1].v - steps[i].v);
        }
        return last;
    }

    // Arrondi « lisible » : au quart de l'intervalle entre les deux cases voisines.
    function roundOnScale(steps, t) {
        var last = steps.length - 1;
        var v = valueAt(steps, t);
        if (last === 0) return { value: v, decimals: decimalsOf(v) };
        var i = Math.min(last - 1, Math.max(0, Math.floor(t)));
        var gap = Math.abs(steps[i + 1].v - steps[i].v) / 4;
        var mag = Math.pow(10, Math.floor(Math.log10(gap)));
        var unit = gap / mag >= 5 ? 5 * mag : gap / mag >= 2 ? 2 * mag : mag;
        var decimals = Math.max(0, -Math.floor(Math.log10(unit) + 1e-9));
        var rounded = Math.round(v / unit) * unit;
        return { value: Number(rounded.toFixed(decimals + 1)), decimals: Math.min(decimals, 3) };
    }

    function decimalsOf(v) {
        var s = String(v);
        return s.indexOf('.') < 0 ? 0 : s.length - s.indexOf('.') - 1;
    }

    // ------------------------------------------------------------------ lecture sur la carte
    //
    // Carte JBL à comparateur, photographiée du dessus : une rangée de 9 cases de couleur (B) et,
    // dessous, une rangée de 9 ronds blancs (A) où l'on pose le flacon. Mesuré sur les photos des
    // cartes : les deux rangées sont à 1,6 « pas » l'une de l'autre (pas = distance entre deux cases),
    // une case a un rayon de 0,47 pas. La carte et le flacon sont sous le même éclairage : on compare
    // le liquide aux cases de la même image, sans rien supposer de la lumière ni de l'appareil.
    var CARD = { fields: 9, rowGap: 1.6, radius: 0.47, probe: 0.24, liquid: 0.36 };

    // Dispersion des couleurs d'un disque (écart-type RVB cumulé, 0 = aplat parfait).
    function discSpread(data, w, h, cx, cy, r, step) {
        var x0 = Math.ceil(cx - r), x1 = Math.floor(cx + r), y0 = Math.ceil(cy - r), y1 = Math.floor(cy + r);
        if (x0 < 0 || y0 < 0 || x1 >= w || y1 >= h) return 200;
        var r2 = r * r, n = 0, s0 = 0, s1 = 0, s2 = 0, q = 0, x, y, i, a, b, c, dx, dy;
        for (y = y0; y <= y1; y += step) {
            dy = y - cy;
            for (x = x0; x <= x1; x += step) {
                dx = x - cx;
                if (dx * dx + dy * dy > r2) continue;
                i = (y * w + x) * 4;
                a = data[i]; b = data[i + 1]; c = data[i + 2];
                s0 += a; s1 += b; s2 += c; q += a * a + b * b + c * c; n++;
            }
        }
        if (!n) return 200;
        return Math.sqrt(Math.max(0, q / n - (s0 * s0 + s1 * s1 + s2 * s2) / (n * n)));
    }

    // Couleur moyenne d'un disque en RVB linéaire, sans les 20 % de points les plus clairs (reflets)
    // ni les 20 % les plus sombres (bords, ombres).
    function discMean(data, w, h, cx, cy, r) {
        var x0 = Math.max(0, Math.ceil(cx - r)), x1 = Math.min(w - 1, Math.floor(cx + r));
        var y0 = Math.max(0, Math.ceil(cy - r)), y1 = Math.min(h - 1, Math.floor(cy + r));
        var r2 = r * r, px = [], x, y, i, dx, dy;
        for (y = y0; y <= y1; y++) {
            dy = y - cy;
            for (x = x0; x <= x1; x++) {
                dx = x - cx;
                if (dx * dx + dy * dy > r2) continue;
                i = (y * w + x) * 4;
                px.push([(data[i] * 54 + data[i + 1] * 183 + data[i + 2] * 19) >> 8, data[i], data[i + 1], data[i + 2]]);
            }
        }
        if (px.length < 8) return null;
        px.sort(function (p, q) { return p[0] - q[0]; });
        var lo = Math.floor(px.length * 0.2), hi = Math.ceil(px.length * 0.8), m = [0, 0, 0];
        for (i = lo; i < hi; i++) { m[0] += LIN[px[i][1]]; m[1] += LIN[px[i][2]]; m[2] += LIN[px[i][3]]; }
        return [m[0] / (hi - lo), m[1] / (hi - lo), m[2] / (hi - lo)];
    }

    function median(list) {
        var s = list.slice().sort(function (p, q) { return p - q; });
        return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
    }

    // Lit une image RVBA (w × h) où la carte est à peu près calée sur le gabarit : o.cx, o.cy = centre
    // attendu du rond du milieu de la rangée A, o.s = pas attendu en pixels. o.vial force le rond du flacon.
    // Cherche le calage exact autour du gabarit (décalage, échelle), repère le flacon, compare.
    function readCardAt(data, w, h, o) {
        var N = CARD.fields, mid = (N - 1) / 2;
        var best = null, i;
        // Où tombent les 9 cases et les 9 ronds pour un décalage, une échelle et une inclinaison donnés
        // (la carte tourne autour du rond du milieu de la rangée A).
        var place = function (dx, dy, scale, rot) {
            var s = o.s * scale, ox = o.cx + dx * o.s, oy = o.cy + dy * o.s;
            var co = Math.cos(rot), si = Math.sin(rot), gap = CARD.rowGap * s, top = [], bottom = [];
            for (i = 0; i < N; i++) {
                var u = (i - mid) * s;
                bottom.push([ox + u * co, oy + u * si]);
                top.push([ox + u * co + gap * si, oy + u * si - gap * co]);
            }
            return { s: s, ox: ox, oy: oy, top: top, bottom: bottom };
        };
        // Note d'un calage : les 18 disques doivent être des aplats (le rond du flacon n'en est pas un : on ne le
        // compte pas). À égalité, le calage le plus proche du gabarit.
        var tryAt = function (dx, dy, scale, rot) {
            var g = place(dx, dy, scale, rot), r = g.s * CARD.probe, sum = 0, maxB = 0;
            for (i = 0; i < N; i++) {
                sum += discSpread(data, w, h, g.top[i][0], g.top[i][1], r, 3);
                var vb = discSpread(data, w, h, g.bottom[i][0], g.bottom[i][1], r, 3);
                sum += vb;
                if (vb > maxB) maxB = vb;
            }
            var score = sum - maxB + 4 * (Math.abs(dx) + Math.abs(dy)) + 30 * Math.abs(scale - 1) + 60 * Math.abs(rot);
            if (!best || score < best.score) best = { score: score, g: g, dx: dx, dy: dy, scale: scale, rot: rot };
        };
        var a, b, c, t;
        // Affine autour d'un calage : ± 2 pas fins en décalage, ± 1 en taille et en inclinaison.
        var refine = function (from) {
            for (t = -0.035; t <= 0.036; t += 0.035) for (c = -0.04; c <= 0.041; c += 0.04) for (b = -0.06; b <= 0.061; b += 0.03) for (a = -0.06; a <= 0.061; a += 0.03) {
                tryAt(from.dx + a, from.dy + b, from.scale + c, from.rot + t);
            }
        };
        if (o.hint) {
            // Suivi : la carte a peu bougé depuis l'image d'avant, on ne cherche qu'autour de son calage (3 fois
            // moins de calcul). Si elle n'y est plus, read() le voit et on reprend la recherche complète.
            refine(o.hint);
        } else {
            // d'abord à grands pas autour du gabarit (± un tiers de case, ± 10 % de taille, ± 4°)…
            for (t = -0.07; t <= 0.071; t += 0.07) for (c = 0.9; c <= 1.101; c += 0.1) for (b = -0.36; b <= 0.361; b += 0.12) for (a = -0.36; a <= 0.361; a += 0.12) tryAt(a, b, c, t);
            // …puis finement autour du meilleur
            refine(best);
        }

        var s = best.g.s, top = best.g.top, bottom = best.g.bottom;

        // Le flacon : le rond de la rangée A qui n'est pas un aplat blanc. Deux indices : sa couleur s'écarte
        // de celle des autres ronds, et son bord de verre déborde sur ses deux voisins (on les compte pour moitié).
        var plain = bottom.map(function (p) { return discMean(data, w, h, p[0], p[1], s * 0.3) || [0, 0, 0]; });
        var usual = [0, 1, 2].map(function (c) { return median(plain.map(function (m) { return m[c]; })); });
        var rough = bottom.map(function (p, j) {
            var m = plain[j];
            return discSpread(data, w, h, p[0], p[1], s * 0.45, 2)
                + 400 * (Math.abs(m[0] - usual[0]) + Math.abs(m[1] - usual[1]) + Math.abs(m[2] - usual[2]));
        });
        var marks = rough.map(function (v, j) { return v + 0.5 * ((rough[j - 1] || 0) + (rough[j + 1] || 0)); });
        var vial = o.vial != null ? o.vial : -1;
        if (vial < 0) {
            var first = marks.indexOf(Math.max.apply(null, marks));
            if (marks[first] > 2.5 * median(marks) + 12) vial = first;
        }

        // Le blanc de la carte : les ronds vides de la rangée A, hors flacon et ses voisins (ombre, bord du verre).
        var whites = [];
        bottom.forEach(function (p, j) {
            if (vial >= 0 && Math.abs(j - vial) <= 1) return;
            var m = discMean(data, w, h, p[0], p[1], s * CARD.probe);
            if (m) whites.push(m);
        });
        var white = whites.length >= 3 ? [0, 1, 2].map(function (c) { return median(whites.map(function (m) { return m[c]; })); }) : null;
        var toLab = function (lin) { return lin ? correct(lin, white) : null; };

        var spread = 0, sat = 0;
        var labs = top.map(function (p) {
            spread += discSpread(data, w, h, p[0], p[1], s * CARD.probe, 2) / N;
            var lab = toLab(discMean(data, w, h, p[0], p[1], s * CARD.probe));
            if (lab && Math.sqrt(lab[1] * lab[1] + lab[2] * lab[2]) > 14) sat++;
            return lab;
        });
        var clean = whites.filter(function (m) {
            var lab = toLab(m);
            return lab[0] > 82 && Math.sqrt(lab[1] * lab[1] + lab[2] * lab[2]) < 14;
        }).length;
        var whiteLevel = white ? Math.max(white[0], white[1], white[2]) : 0;

        // Calée : des aplats nets dans les 9 cases, au moins 3 vraies couleurs, et des ronds vides bien blancs dessous.
        var aligned = labs.every(Boolean) && spread < 22 && sat >= 3 && clean >= Math.min(5, whites.length) && whiteLevel > 0.12;
        // o.force : lecture demandée à la main, même sans calage sûr ; le flacon est alors supposé au milieu.
        if (o.force && vial < 0) vial = mid;
        var out = {
            s: s, top: top, bottom: bottom, aligned: aligned, vial: vial,
            labs: labs, sample: null, share: 0, t: null, d: null, clipped: whiteLevel > 0.97,
            fit: { dx: best.dx, dy: best.dy, scale: best.scale, rot: best.rot }
        };
        if ((aligned || o.force) && vial >= 0 && labs.every(Boolean)) {
            // Le liquide : la couleur dominante du rond, pas un point précis (reflets, bord du verre).
            var dom = dominant(data, w, h, bottom[vial][0], bottom[vial][1], s * CARD.liquid, white);
            if (dom) {
                out.sample = toLab(dom.lin);
                out.share = dom.share;
                var m = match(out.sample, labs);
                out.t = m.t;
                out.d = m.d;
            }
        }
        return out;
    }

    // o.hint (facultatif) : le calage renvoyé par la lecture de l'image précédente (res.fit).
    function readCard(data, w, h, o) {
        if (o.hint) {
            var quick = readCardAt(data, w, h, o);
            if (quick.aligned) return quick;
            o = { cx: o.cx, cy: o.cy, s: o.s, vial: o.vial, force: o.force };
        }
        return readCardAt(data, w, h, o);
    }

    return {
        CARD: CARD, readCard: readCard,
        SAMPLE_R: SAMPLE_R, WHITE_IN: WHITE_IN, WHITE_OUT: WHITE_OUT,
        hexToRgb: hexToRgb, rgbToHex: rgbToHex, hexToLab: hexToLab, rgbToLab: rgbToLab,
        linToLab: linToLab, labToRgb: labToRgb, labToHex: labToHex, dist: dist,
        analyse: analyse, dominant: dominant, correct: correct, match: match,
        valueAt: valueAt, positionOf: positionOf, roundOnScale: roundOnScale
    };
});
