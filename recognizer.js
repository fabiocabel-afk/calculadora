/* Calc à Mão — reconhecedor de escrita à mão (offline)
 * Combina regras geométricas (traços retos, parênteses, raiz, sinais compostos)
 * com o reconhecedor $P (nuvem de pontos) usando modelos sintéticos com variações.
 */
(function (root) {
  'use strict';

  const NPTS = 32;

  // ---------- utilidades ----------
  function dist(a, b) { const dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
  function pathLen(s) { let L = 0; for (let i = 1; i < s.length; i++) L += dist(s[i - 1], s[i]); return L; }
  function bboxOf(strokes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of strokes) for (const p of s) {
      if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y;
    }
    if (x0 === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function centroid(pts) { let x = 0, y = 0; for (const p of pts) { x += p.x; y += p.y; } return { x: x / pts.length, y: y / pts.length }; }

  function resampleStroke(s, n) {
    const L = pathLen(s);
    if (s.length < 2 || L < 1e-6) return Array.from({ length: n }, () => ({ x: s[0].x, y: s[0].y }));
    const I = L / (n - 1); let D = 0;
    const pts = s.map(p => ({ x: p.x, y: p.y }));
    const out = [{ x: pts[0].x, y: pts[0].y }];
    for (let i = 1; i < pts.length; i++) {
      const d = dist(pts[i - 1], pts[i]);
      if (d > 0 && D + d >= I) {
        const t = (I - D) / d;
        const q = { x: pts[i - 1].x + t * (pts[i].x - pts[i - 1].x), y: pts[i - 1].y + t * (pts[i].y - pts[i - 1].y) };
        out.push(q); pts.splice(i, 0, q); D = 0;
      } else D += d;
    }
    while (out.length < n) out.push({ x: pts[pts.length - 1].x, y: pts[pts.length - 1].y });
    out.length = n;
    return out;
  }

  // ---------- $P ----------
  function resampleCloud(points, n) {
    const pts = points.map(p => ({ x: p.x, y: p.y, id: p.id }));
    let L = 0;
    for (let i = 1; i < pts.length; i++) if (pts[i].id === pts[i - 1].id) L += dist(pts[i - 1], pts[i]);
    if (L < 1e-6) { const c = centroid(pts); return Array.from({ length: n }, () => ({ x: c.x, y: c.y, id: 0 })); }
    const I = L / (n - 1); let D = 0;
    const out = [{ x: pts[0].x, y: pts[0].y, id: pts[0].id }];
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].id === pts[i - 1].id) {
        const d = dist(pts[i - 1], pts[i]);
        if (d > 0 && D + d >= I) {
          const t = (I - D) / d;
          const q = { x: pts[i - 1].x + t * (pts[i].x - pts[i - 1].x), y: pts[i - 1].y + t * (pts[i].y - pts[i - 1].y), id: pts[i].id };
          out.push(q); pts.splice(i, 0, q); D = 0;
        } else D += d;
      }
    }
    while (out.length < n) { const l = pts[pts.length - 1]; out.push({ x: l.x, y: l.y, id: l.id }); }
    out.length = n;
    return out;
  }
  function normalizeCloud(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const s = Math.max(x1 - x0, y1 - y0) || 1;
    const sc = pts.map(p => ({ x: (p.x - x0) / s, y: (p.y - y0) / s, id: p.id }));
    const c = centroid(sc);
    return sc.map(p => ({ x: p.x - c.x, y: p.y - c.y, id: p.id }));
  }
  function cloudFromStrokes(strokes) {
    const pts = [];
    strokes.forEach((s, id) => s.forEach(p => pts.push({ x: p.x, y: p.y, id })));
    return normalizeCloud(resampleCloud(pts, NPTS));
  }
  function cloudDistance(a, b, start) {
    const n = a.length; const matched = new Uint8Array(n); let sum = 0, i = start;
    do {
      let idx = -1, min = Infinity;
      for (let j = 0; j < n; j++) if (!matched[j]) { const d = dist(a[i], b[j]); if (d < min) { min = d; idx = j; } }
      matched[idx] = 1;
      sum += (1 - ((i - start + n) % n) / n) * min;
      i = (i + 1) % n;
    } while (i !== start);
    return sum;
  }
  function greedyMatch(a, b) {
    const n = a.length, step = Math.floor(Math.sqrt(n)); let min = Infinity;
    for (let i = 0; i < n; i += step) min = Math.min(min, cloudDistance(a, b, i), cloudDistance(b, a, i));
    return min;
  }

  // ---------- geração de modelos sintéticos ----------
  function rngFrom(seed) { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
  function catmull(ctrl, seg) {
    const out = [];
    for (let i = 0; i < ctrl.length - 1; i++) {
      const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
      for (let k = 0; k < seg; k++) {
        const t = k / seg, t2 = t * t, t3 = t2 * t;
        out.push({
          x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
        });
      }
    }
    out.push({ x: ctrl[ctrl.length - 1].x, y: ctrl[ctrl.length - 1].y });
    return out;
  }
  // ponto de controle: [x, y, canto?]
  function buildStroke(ctrl) {
    const pts = ctrl.map(c => ({ x: c[0], y: c[1], c: !!c[2] }));
    const runs = []; let cur = [pts[0]];
    for (let i = 1; i < pts.length; i++) { cur.push(pts[i]); if (pts[i].c && i < pts.length - 1) { runs.push(cur); cur = [pts[i]]; } }
    runs.push(cur);
    const out = [];
    for (const r of runs) {
      const seg = r.length >= 3 ? catmull(r, 6) : linearRun(r, 10);
      if (out.length) seg.shift();
      out.push(...seg);
    }
    return out;
  }
  function linearRun(r, n) { const out = []; for (let k = 0; k <= n; k++) { const t = k / n; out.push({ x: r[0].x + t * (r[1].x - r[0].x), y: r[0].y + t * (r[1].y - r[0].y) }); } return out; }
  function ell(cx, cy, rx, ry, a0, sweep, n) {
    const out = [];
    for (let i = 0; i <= n; i++) { const a = a0 + sweep * i / n; out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
    return out;
  }
  const PI = Math.PI;
  // modelos base (caixa ~ 0..60 x 0..100, y para baixo)
  const BASE = [
    ['0', [ell(30, 50, 27, 48, -PI / 2, -2 * PI, 14)]],
    ['0', [ell(30, 50, 27, 48, -PI / 2.6, -2.15 * PI, 14)]],
    ['0', [ell(30, 50, 20, 48, -PI / 2, 2 * PI, 14)]],
    ['1', [[[12, 22, 1], [36, 0, 1], [36, 100]]]],
    ['1', [[[12, 22, 1], [36, 0, 1], [36, 100]], [[14, 100], [58, 100]]]],
    ['1', [[[34, 0], [32, 50], [30, 100]]]],
    ['2', [[[4, 24], [20, 3], [44, 3], [57, 22], [50, 46], [3, 100, 1], [60, 98]]]],
    ['2', [[[8, 18], [30, 1], [55, 12], [55, 38], [30, 70], [3, 100, 1], [62, 98]]]],
    ['2', [[[6, 22], [28, 2], [52, 12], [50, 40], [8, 92], [14, 100], [28, 88, 1], [62, 98]]]],
    ['3', [[[5, 12], [30, 0], [55, 12], [55, 33], [28, 48, 1], [58, 62], [58, 88], [30, 100], [3, 88]]]],
    ['3', [[[5, 2], [55, 2, 1], [25, 40, 1], [55, 55], [55, 88], [30, 100], [3, 90]]]],
    ['3', [[[8, 10], [35, 0], [52, 20], [30, 46], [56, 66], [48, 95], [20, 100], [2, 85]]]],
    ['4', [[[40, 0, 1], [0, 65, 1], [62, 65]], [[46, 25], [46, 100]]]],
    ['4', [[[8, 0, 1], [5, 58, 1], [60, 58]], [[46, 0], [46, 100]]]],
    ['4', [[[46, 100, 1], [46, 0, 1], [0, 65, 1], [62, 65]]]],
    ['4', [[[10, 0, 1], [5, 55, 1], [48, 55, 1]], [[50, 0], [48, 55], [48, 100]]]],
    ['5', [[[8, 2, 1], [5, 44, 1], [30, 36], [54, 50], [58, 74], [40, 98], [4, 92]], [[8, 2], [56, 2]]]],
    ['5', [[[56, 0, 1], [10, 0, 1], [6, 44, 1], [30, 36], [55, 52], [56, 78], [36, 99], [3, 90]]]],
    ['5', [[[10, 2, 1], [8, 40], [30, 38], [56, 56], [50, 92], [20, 98], [4, 86]], [[12, 2], [58, 4]]]],
    ['6', [[[50, 2], [25, 16], [8, 45], [6, 76], [22, 99], [46, 97], [58, 77], [48, 57], [28, 53], [8, 66]]]],
    ['6', [[[48, 0], [18, 30], [6, 70], [24, 100], [50, 92], [54, 66], [30, 56], [10, 72]]]],
    ['7', [[[0, 3, 1], [60, 3, 1], [24, 100]]]],
    ['7', [[[0, 8, 1], [4, 2], [60, 4, 1], [40, 45], [28, 100]]]],
    ['7', [[[0, 3, 1], [60, 3, 1], [24, 100]], [[16, 50], [52, 50]]]],
    ['8', [[[54, 14], [30, 0], [7, 14], [12, 36], [30, 49], [52, 64], [55, 86], [30, 100], [6, 86], [9, 63], [30, 49], [50, 34], [54, 14]]]],
    ['8', [[[30, 48], [8, 30], [14, 6], [44, 4], [52, 28], [30, 48], [6, 70], [12, 96], [46, 98], [55, 72], [30, 48]]]],
    ['8', [ell(30, 24, 20, 23, -PI / 2, 2 * PI, 12), ell(30, 74, 25, 26, -PI / 2, 2 * PI, 12)]],
    ['9', [[[56, 18], [36, 2], [12, 8], [5, 28], [18, 44], [44, 42], [57, 20, 1], [56, 100]]]],
    ['9', [[[55, 14], [34, 0], [10, 8], [6, 30], [24, 44], [50, 36], [56, 16], [56, 60], [44, 100]]]],
    ['9', [ell(30, 24, 25, 23, 0, -2 * PI, 12), [[55, 22], [52, 100]]]],
    ['+', [[[50, 0], [50, 100]], [[0, 50], [100, 50]]]],
    ['x', [[[0, 0], [100, 100]], [[100, 0], [0, 100]]]],
    ['x', [[[10, 0], [44, 25], [44, 75], [10, 100]], [[90, 0], [56, 25], [56, 75], [90, 100]]]],
    ['x', [[[0, 20], [20, 0], [50, 50], [80, 100], [100, 80]], [[100, 0], [0, 100]]]],
    ['(', [[[58, 0], [20, 28], [14, 72], [58, 100]]]],
    [')', [[[2, 0], [40, 28], [46, 72], [2, 100]]]],
    ['√', [[[0, 58, 1], [16, 48, 1], [34, 100, 1], [56, 0, 1], [120, 0]]]],
    ['√', [[[0, 60, 1], [22, 100, 1], [50, 0, 1], [140, 0]]]],
    ['√', [[[0, 55, 1], [18, 45, 1], [40, 100, 1], [72, 0]]]],
    ['%', [ell(16, 18, 13, 16, 0, 2 * PI, 10), [[86, 0], [16, 100]], ell(84, 82, 13, 16, 0, 2 * PI, 10)]],
    ['%', [ell(18, 20, 14, 16, 0, 2 * PI, 10), [[80, 2], [20, 98]], ell(84, 82, 13, 16, 0, 2 * PI, 10)]]
  ];

  function variantStrokes(strokesSpec, rnd, amp) {
    const rot = (rnd() - 0.5) * 0.30 * amp, sh = (rnd() - 0.5) * 0.35 * amp;
    const sx = 1 + (rnd() - 0.5) * 0.35 * amp, sy = 1 + (rnd() - 0.5) * 0.2 * amp;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    return strokesSpec.map(st => buildStroke(st.map(c => {
      let x = c[0] + (rnd() - 0.5) * 9 * amp, y = c[1] + (rnd() - 0.5) * 9 * amp;
      x = (x - 30) * sx + sh * (y - 50); y = (y - 50) * sy;
      return [x * cr - y * sr + 30, x * sr + y * cr + 50, c[2]];
    })));
  }

  const TEMPLATES = [];
  (function buildTemplates() {
    const rnd = rngFrom(12345);
    BASE.forEach(([cls, spec]) => {
      TEMPLATES.push({ cls, cloud: cloudFromStrokes(spec.map(buildStroke)) });
      for (let v = 0; v < 5; v++) TEMPLATES.push({ cls, cloud: cloudFromStrokes(variantStrokes(spec, rnd, 1)) });
    });
  })();

  // amostra sintética (para testes / demonstração)
  function sample(cls, seed, amp) {
    const bases = BASE.filter(b => b[0] === cls);
    if (!bases.length) return null;
    const rnd = rngFrom(seed);
    const b = bases[Math.floor(rnd() * bases.length)];
    return variantStrokes(b[1], rnd, amp == null ? 1.2 : amp).map(s => s.map(p => ({ x: p.x, y: p.y })));
  }

  function recognizeP(strokes, allowed) {
    const c = cloudFromStrokes(strokes);
    const best = {};
    for (const t of TEMPLATES) {
      if (allowed && !allowed.includes(t.cls)) continue;
      const d = greedyMatch(c, t.cloud);
      if (best[t.cls] == null || d < best[t.cls]) best[t.cls] = d;
    }
    return Object.keys(best).map(k => ({ cls: k, d: best[k] })).sort((a, b) => a.d - b.d);
  }

  // ---------- heurísticas geométricas ----------
  function straightness(s) { const L = pathLen(s); return L < 1e-6 ? 1 : dist(s[0], s[s.length - 1]) / L; }
  function lineInfo(s) {
    const a = s[0], b = s[s.length - 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const ang = Math.atan2(Math.abs(dy), Math.abs(dx)) * 180 / PI; // 0 = horizontal, 90 = vertical
    const top = a.y < b.y ? a : b, bot = a.y < b.y ? b : a;
    return { ang, slash: top.x > bot.x };
  }
  function isLine(s, refH) { return s.length >= 2 && pathLen(s) > 0.12 * refH && straightness(s) > 0.9; }
  function isHLine(s, refH) { return isLine(s, refH) && lineInfo(s).ang < 22; }
  function isVLine(s, refH) { return isLine(s, refH) && lineInfo(s).ang > 62; }
  function isTiny(s, refH) { const b = bboxOf([s]); return Math.max(b.w, b.h) < 0.26 * refH; }

  function maxTurn(s) {
    const r = resampleStroke(s, 24); let mx = 0;
    for (let i = 2; i < r.length - 2; i++) {
      const a1 = Math.atan2(r[i].y - r[i - 2].y, r[i].x - r[i - 2].x);
      const a2 = Math.atan2(r[i + 2].y - r[i].y, r[i + 2].x - r[i].x);
      let d = Math.abs(a2 - a1); if (d > PI) d = 2 * PI - d;
      mx = Math.max(mx, d);
    }
    return mx * 180 / PI;
  }
  function parenType(s, refH) {
    const b = bboxOf([s]);
    if (b.h < 0.45 * refH || b.h < 1.7 * b.w) return null;
    if (maxTurn(s) > 55) return null;
    const top = s[0].y < s[s.length - 1].y ? s[0] : s[s.length - 1];
    const bot = top === s[0] ? s[s.length - 1] : s[0];
    const vx = bot.x - top.x, vy = bot.y - top.y, L = Math.hypot(vx, vy) || 1;
    let mx = 0, mn = 0;
    for (const p of resampleStroke(s, 24)) {
      const cr = (vx * (p.y - top.y) - vy * (p.x - top.x)) / L; // >0: ponto à esquerda do segmento topo→base
      mx = Math.max(mx, cr); mn = Math.min(mn, cr);
    }
    if (mx > 0.1 * b.h && -mn < 0.04 * b.h) return '(';
    if (-mn > 0.1 * b.h && mx < 0.04 * b.h) return ')';
    return null;
  }
  // raiz: desce (tique), ponto mais baixo à esquerda, sobe até o topo e (opcional) segue na horizontal
  function radicalInfo(s) {
    const r = resampleStroke(s, 48);
    const b = bboxOf([r]);
    if (b.w < 0.35 * b.h || b.h < 6) return null;
    let k = 0; for (let i = 1; i < r.length; i++) if (r[i].y > r[k].y) k = i;
    if (k < 2 || k > r.length * 0.8) return null;
    if (r[k].x > b.x + 0.6 * b.w) return null;
    if (r[0].y > r[k].y - 0.25 * b.h) return null;
    if (r[0].x > r[k].x + 0.05 * b.w) return null;
    if (r[0].y < b.y + 0.15 * b.h) return null; // raiz começa abaixo do topo (tique)
    { // vértice em "V" (anguloso), não curva arredondada como no zero
      const i0 = Math.max(0, k - 4), i1 = Math.min(r.length - 1, k + 4);
      const a1 = Math.atan2(r[k].y - r[i0].y, r[k].x - r[i0].x), a2 = Math.atan2(r[i1].y - r[k].y, r[i1].x - r[k].x);
      let d = Math.abs(a2 - a1); if (d > PI) d = 2 * PI - d;
      if (d < 1.05) return null;
    }
    let m = -1; for (let i = k + 1; i < r.length; i++) if (r[i].y < b.y + 0.22 * b.h) { m = i; break; }
    if (m < 0) return null;
    if (r[m].x <= r[k].x) return null;
    const end = r[r.length - 1];
    if (end.y > b.y + 0.3 * b.h) return null;
    // depois de chegar ao topo, só pode andar para a direita (barra)
    for (let i = m; i < r.length; i++) if (r[i].y > b.y + 0.35 * b.h) return null;
    return { vertexX: r[k].x, topX: r[m].x, bar: end.x - r[m].x };
  }
  function lineCrosses(h, v) { // traço horizontal h e vertical v se cruzam aproximadamente
    const bh = bboxOf([h]), bv = bboxOf([v]);
    const cx = bv.x + bv.w / 2, cy = bh.y + bh.h / 2;
    return cx > bh.x - 0.1 * bh.w && cx < bh.x + bh.w * 1.1 && cy > bv.y + 0.1 * bv.h && cy < bv.y + bv.h * 0.9;
  }

  /**
   * Classifica um grupo de traços (um símbolo).
   * ctx: { refH }
   * Retorna { cls, conf, extra }
   */
  function classify(strokes, ctx) {
    const refH = (ctx && ctx.refH) || 60;
    const b = bboxOf(strokes);
    const n = strokes.length;
    // pontos (ponto, vírgula, ponto de multiplicação)
    if (Math.max(b.w, b.h) < 0.26 * refH) {
      if (n === 2) {
        const b0 = bboxOf([strokes[0]]), b1 = bboxOf([strokes[1]]);
        if (Math.abs((b0.y + b0.h / 2) - (b1.y + b1.h / 2)) > Math.abs((b0.x + b0.w / 2) - (b1.x + b1.w / 2))) return { cls: ':', conf: 0.8 };
      }
      const comma = b.h > 1.5 * b.w && b.h > 0.12 * refH;
      return { cls: comma ? ',' : '.', conf: 0.8, dot: true };
    }
    if (n === 1) {
      const s = strokes[0];
      if (isLine(s, refH)) {
        const li = lineInfo(s);
        if (li.ang < 22) return { cls: '-', conf: 0.95 };
        if (li.ang > 66 || !li.slash) return { cls: '1', conf: 0.9 };
        return { cls: '/', conf: 0.85 };
      }
      const pt = parenType(s, refH);
      if (pt) return { cls: pt, conf: 0.85 };
      const ri = radicalInfo(s);
      if (ri) return { cls: '√', conf: 0.9, radical: ri };
    }
    if (n === 2) {
      const [s0, s1] = strokes;
      const h0 = isHLine(s0, refH), h1 = isHLine(s1, refH);
      if (h0 && h1) {
        const b0 = bboxOf([s0]), b1 = bboxOf([s1]);
        const r = b0.w / (b1.w || 1);
        if (r > 0.45 && r < 2.2) return { cls: '=', conf: 0.95 };
      }
      if ((h0 && isVLine(s1, refH) && lineCrosses(s0, s1)) || (h1 && isVLine(s0, refH) && lineCrosses(s1, s0))) return { cls: '+', conf: 0.95 };
      if (isLine(s0, refH) && isLine(s1, refH)) {
        const a0 = lineInfo(s0), a1 = lineInfo(s1);
        if (a0.ang > 25 && a0.ang < 70 && a1.ang > 25 && a1.ang < 70 && a0.slash !== a1.slash) return { cls: 'x', conf: 0.9 };
      }
      // raiz em dois traços: tique + barra horizontal
      const hi = h0 ? 0 : h1 ? 1 : -1;
      if (hi >= 0) {
        const chk = strokes[1 - hi];
        const bc = bboxOf([chk]), bl = bboxOf([strokes[hi]]);
        const rr = recognizeP([chk], ['√', '7', '1', '2', 'x', '4']);
        if (rr[0].cls === '√' && Math.abs(bl.y - bc.y) < 0.3 * bc.h && bl.x > bc.x + 0.3 * bc.w && bl.x < bc.x + bc.w + 0.4 * bc.h) {
          return { cls: '√', conf: 0.8 };
        }
      }
    }
    if (n === 3) {
      const lines = strokes.filter(s => isHLine(s, refH));
      const dots = strokes.filter(s => isTiny(s, refH));
      if (lines.length === 1 && dots.length === 2) {
        const ly = bboxOf(lines).y;
        const ys = dots.map(d => bboxOf([d]).y);
        if ((ys[0] < ly) !== (ys[1] < ly)) return { cls: '÷', conf: 0.95 };
      }
    }
    // $P
    const allowed = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '+', 'x', '(', ')', '√', '%'];
    const res = recognizeP(strokes, allowed);
    let best = res[0];
    // ajustes por número de traços
    if (n >= 3 && best.cls !== '%') { const p = res.find(r => r.cls === '%'); if (p && p.d < best.d * 1.35) best = p; }
    if (n === 1 && (best.cls === '+' || best.cls === '%')) best = res.find(r => r.cls !== '+' && r.cls !== '%') || best;
    // um "x" de 1 traço só se for cursivo
    const conf = Math.max(0, 1 - best.d / 6);
    return { cls: best.cls, conf, d: best.d, alts: res.slice(0, 3) };
  }

  // ---------- gestos de apagar ----------
  function reversals(s) {
    const r = resampleStroke(s, 64); let rev = 0, dir = 0, acc = 0;
    const b = bboxOf([s]); const hyst = Math.max(2, 0.08 * Math.max(b.w, b.h));
    for (let i = 1; i < r.length; i++) {
      const dx = r[i].x - r[i - 1].x;
      if (dir === 0) { acc += dx; if (Math.abs(acc) > hyst) { dir = Math.sign(acc); acc = 0; } continue; }
      if (Math.sign(dx) === dir || dx === 0) { acc = 0; continue; }
      acc += dx;
      if (Math.abs(acc) > hyst) { rev++; dir = -dir; acc = 0; }
    }
    return rev;
  }
  function isScribble(s) {
    const b = bboxOf([s]);
    const L = pathLen(s);
    if (L < 40) return false;
    const ratio = L / ((b.w + b.h) || 1);
    return (ratio > 2.6 && reversals(s) >= 4) || (ratio > 4.2 && reversals(s) >= 3);
  }

  const API = { classify, recognizeP, isScribble, isLine, isHLine, lineInfo, bboxOf, pathLen, sample, reversals, radicalInfo, TEMPLATES, BASE };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.HandRec = API;
})(typeof window !== 'undefined' ? window : globalThis);
