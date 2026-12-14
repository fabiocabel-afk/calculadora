/* Calc à Mão — leitura de conta por foto (câmera/galeria), tudo no aparelho, sem internet.
 * Etapas: tons de cinza → limiar adaptativo (Sauvola) → remove linhas do caderno e sujeira →
 * componentes conectados → junta pedaços do mesmo símbolo (=, ÷, %, :) → classifica
 * (formas simples por geometria; números e sinais pela mesma rede neural da escrita, usando o
 * "esqueleto" do traço) → monta a conta em 2D (frações, expoentes, raízes) → árvore da folha.
 */
(function (root) {
  'use strict';
  const MAXW = 1400, MAXH = 700;

  // ---------- imagem → binário ----------
  function toGray(img) {
    const { width: W, height: H, data } = img;
    const g = new Float32Array(W * H);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
    return g;
  }
  // Sauvola com imagens integrais: aguenta sombra e luz desigual
  function binarize(g, W, H) {
    const I = new Float64Array((W + 1) * (H + 1)), I2 = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) {
      let s = 0, s2 = 0;
      for (let x = 0; x < W; x++) {
        const v = g[y * W + x]; s += v; s2 += v * v;
        const k = (y + 1) * (W + 1) + x + 1;
        I[k] = I[k - W - 1] + s; I2[k] = I2[k - W - 1] + s2;
      }
    }
    const r = Math.max(7, Math.round(Math.min(W, H) / 14));
    const out = new Uint8Array(W * H);
    // contraste global: se a imagem é quase lisa, nada é tinta
    let gmin = 255, gmax = 0; for (let i = 0; i < g.length; i += 7) { gmin = Math.min(gmin, g[i]); gmax = Math.max(gmax, g[i]); }
    const pouco = gmax - gmin < 25;
    for (let y = 0; y < H; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
      for (let x = 0; x < W; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
        const n = (x1 - x0) * (y1 - y0);
        const a = y1 * (W + 1) + x1, b = y0 * (W + 1) + x1, c = y1 * (W + 1) + x0, d = y0 * (W + 1) + x0;
        const m = (I[a] - I[b] - I[c] + I[d]) / n;
        const v2 = (I2[a] - I2[b] - I2[c] + I2[d]) / n - m * m;
        const sd = Math.sqrt(Math.max(0, v2));
        const T = m * (1 + 0.2 * (sd / 128 - 1));
        const v = g[y * W + x];
        out[y * W + x] = !pouco && v < T && v < m - 8 ? 1 : 0;
      }
    }
    return out;
  }

  // apaga linhas compridas do caderno (pauta/quadriculado): retas longas e mais claras que a tinta,
  // ou que atravessam praticamente a foto inteira
  function tirarLinhas(b, g, W, H) {
    const tinta = [], papel = [];
    for (let i = 0; i < b.length; i += 3) (b[i] ? tinta : papel).push(g[i]);
    if (tinta.length < 20 || papel.length < 20) return;
    tinta.sort((a, c) => a - c); papel.sort((a, c) => a - c);
    const escuro = tinta[Math.floor(tinta.length * 0.08)], claro = papel[Math.floor(papel.length / 2)];
    const contraste = Math.max(10, claro - escuro);
    const limpa = (ini, passo, n, compMin, total) => {
      let k = 0;
      while (k < n) {
        if (!b[ini + k * passo]) { k++; continue; }
        let j = k, soma = 0;
        while (j < n && b[ini + j * passo]) { soma += g[ini + j * passo]; j++; }
        const len = j - k;
        if (len >= compMin) {
          const fraca = (claro - soma / len) < 0.6 * contraste;
          if (fraca || len >= 0.9 * total) for (let t = k; t < j; t++) b[ini + t * passo] = 0;
        }
        k = j;
      }
    };
    for (let y = 0; y < H; y++) limpa(y * W, 1, W, Math.max(30, 0.4 * W), W);
    for (let x = 0; x < W; x++) limpa(x, W, H, Math.max(30, 0.4 * H), H);
  }

  // fechamento 3x3 (engrossa e afina 1 pixel): emenda falhas de lápis/caneta fraca
  function fechar(b, W, H) {
    const d = new Uint8Array(W * H), e = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 0;
      for (let dy = -1; dy <= 1 && !v; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && b[Y * W + X]) { v = 1; break; } }
      d[y * W + x] = v;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!d[y * W + x]) continue;
      let v = 1;
      for (let dy = -1; dy <= 1 && v; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && !d[Y * W + X]) { v = 0; break; } }
      e[y * W + x] = v || b[y * W + x];
    }
    return e;
  }

  // ---------- componentes conectados (8 vizinhos) ----------
  function components(bin, W, H) {
    const lab = new Int32Array(W * H).fill(-1);
    const comps = [];
    const stack = new Int32Array(W * H);
    for (let p = 0; p < W * H; p++) {
      if (!bin[p] || lab[p] >= 0) continue;
      const id = comps.length;
      let sp = 0; stack[sp++] = p; lab[p] = id;
      let x0 = W, y0 = H, x1 = 0, y1 = 0, area = 0;
      const pix = [];
      while (sp) {
        const q = stack[--sp]; const qx = q % W, qy = (q / W) | 0;
        pix.push(q); area++;
        if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = qx + dx, ny = qy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const nq = ny * W + nx;
          if (bin[nq] && lab[nq] < 0) { lab[nq] = id; stack[sp++] = nq; }
        }
      }
      comps.push({ id, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area, pix });
    }
    return comps;
  }

  // ---------- esqueleto (Zhang–Suen) de um conjunto de pixels ----------
  function skeleton(pix, W, bx, by, bw, bh) {
    const pw = bw + 2, ph = bh + 2;
    const m = new Uint8Array(pw * ph);
    for (const q of pix) { const x = q % W - bx + 1, y = ((q / W) | 0) - by + 1; m[y * pw + x] = 1; }
    let changed = true; const del = [];
    const P = (x, y) => m[y * pw + x];
    for (let it = 0; changed && it < 60; it++) {
      changed = false;
      for (let pass = 0; pass < 2; pass++) {
        del.length = 0;
        for (let y = 1; y < ph - 1; y++) for (let x = 1; x < pw - 1; x++) {
          if (!P(x, y)) continue;
          const p2 = P(x, y - 1), p3 = P(x + 1, y - 1), p4 = P(x + 1, y), p5 = P(x + 1, y + 1), p6 = P(x, y + 1), p7 = P(x - 1, y + 1), p8 = P(x - 1, y), p9 = P(x - 1, y - 1);
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const A = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6) + (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2);
          if (A !== 1) continue;
          if (pass === 0 ? (p2 * p4 * p6 || p4 * p6 * p8) : (p2 * p4 * p8 || p2 * p6 * p8)) continue;
          del.push(y * pw + x);
        }
        if (del.length) { changed = true; for (const d of del) m[d] = 0; }
      }
    }
    const pts = [];
    for (let y = 1; y < ph - 1; y++) for (let x = 1; x < pw - 1; x++) if (m[y * pw + x]) pts.push({ x: x - 1 + bx, y: y - 1 + by });
    return pts.length ? pts : pix.map(q => ({ x: q % W, y: (q / W) | 0 }));
  }

  // ---------- leitura ----------
  /** img: ImageData (já recortada). Retorna { symbols, items, tree, debug } */
  function lerImageData(img) {
    const W = img.width, H = img.height;
    const g = toGray(img);
    const bin0 = binarize(g, W, H);
    tirarLinhas(bin0, g, W, H);
    const bin = fechar(bin0, W, H);
    let comps = components(bin, W, H);
    // sujeira e linhas do caderno / bordas
    const minA = Math.max(4, W * H * 0.00004);
    comps = comps.filter(c => {
      if (c.area < minA && Math.max(c.w, c.h) < 4) return false;
      if (c.w > 0.65 * W && c.h < 0.06 * H) return false;           // linha da pauta
      if (c.h > 0.8 * H && c.w < 0.04 * W) return false;            // margem / linha vertical
      if (c.area > 0.3 * W * H) return false;                        // sombra grande
      if ((c.x === 0 || c.y === 0 || c.x + c.w >= W || c.y + c.h >= H) && (c.w > 0.4 * W || c.h > 0.6 * H)) return false; // borda do papel
      return true;
    });
    if (!comps.length) return { symbols: [], items: [], tree: [], empty: true };
    // altura típica de um caractere
    // (ignora pontinhos e restos de linha: só conta o que tem pelo menos 1/4 da altura do maior)
    const maxH = Math.max(...comps.filter(c => !(c.w > 2.2 * c.h)).map(c => c.h), 1);
    const hs = comps.filter(c => !(c.w > 2.2 * c.h) && c.h >= 0.25 * maxH).map(c => c.h).sort((a, b) => a - b);
    const lineH = hs.length ? hs[Math.floor(hs.length * 0.6)] : Math.max(...comps.map(c => c.h));
    // pontos minúsculos demais são sujeira (exceto se parecerem vírgula/ponto perto da linha)
    comps = comps.filter(c => Math.max(c.w, c.h) >= 0.08 * lineH);
    const isBar = c => c.w >= 2.0 * c.h && c.h < 0.35 * lineH && c.w > 0.25 * lineH;
    const isDot = c => Math.max(c.w, c.h) < 0.28 * lineH && !isBar(c);
    const cx = c => c.x + c.w / 2, cy = c => c.y + c.h / 2;

    // ---- junta pedaços do mesmo símbolo ----
    const par = comps.map((_, i) => i);
    const find = i => (par[i] === i ? i : (par[i] = find(par[i])));
    const uni = (a, b) => { par[find(a)] = find(b); };
    const between = (a, b) => comps.some(o => o !== a && o !== b && cx(o) > Math.min(a.x, b.x) && cx(o) < Math.max(a.x + a.w, b.x + b.w) && cy(o) > Math.min(cy(a), cy(b)) && cy(o) < Math.max(cy(a), cy(b)));
    for (let i = 0; i < comps.length; i++) for (let j = i + 1; j < comps.length; j++) {
      const a = comps[i], b = comps[j];
      const ovx = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const gapY = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
      if (isBar(a) && isBar(b)) { // "="
        const r = a.w / b.w;
        if (r > 0.5 && r < 2 && ovx > 0.6 * Math.min(a.w, b.w) && gapY < 0.55 * lineH && !between(a, b)) uni(i, j);
        continue;
      }
      if ((isBar(a) && isDot(b)) || (isBar(b) && isDot(a))) { // "÷"
        const L = isBar(a) ? a : b, D = isBar(a) ? b : a;
        if (cx(D) > L.x && cx(D) < L.x + L.w && Math.abs(cy(D) - cy(L)) < 0.6 * lineH && D.w < 0.5 * L.w) uni(i, j);
        continue;
      }
      if (isBar(a) || isBar(b)) {
        // tampa do 5 (ou do 7) feita separada: traço curto encostado no alto do número,
        // e nada em cima dele (se tiver algo em cima, é traço de fração)
        const Lb = isBar(a) ? a : b, O = isBar(a) ? b : a;
        if (isDot(O) || O.h < 0.6 * lineH) continue;
        const ov = Math.min(Lb.x + Lb.w, O.x + O.w) - Math.max(Lb.x, O.x);
        const temEmCima = comps.some(o => o !== Lb && o !== O && cx(o) > Lb.x && cx(o) < Lb.x + Lb.w && o.y + o.h < Lb.y);
        if (!temEmCima && ov > 0.5 * Lb.w && Lb.w < 1.3 * O.w && Math.abs(cy(Lb) - O.y) < 0.15 * lineH) uni(i, j);
        continue;
      }
      if (isDot(a) && isDot(b)) { // ":"
        if (Math.abs(cx(a) - cx(b)) < 0.15 * lineH && gapY < 0.4 * lineH) uni(i, j);
        continue;
      }
      // pedaços quebrados do mesmo caractere (letra falhada, %, i…)
      const narrow = a.w < b.w ? a : b, wide = narrow === a ? b : a;
      if ((ovx > 0.5 * narrow.w || (cx(narrow) > wide.x && cx(narrow) < wide.x + wide.w)) && gapY < 0.18 * lineH) uni(i, j);
      // "%": bolinhas encostadas no traço inclinado
      if (isDot(narrow) !== isDot(wide) && gapY < 0.1 * lineH && ovx > -0.05 * lineH && narrow.h < 0.5 * wide.h && wide.h > 0.6 * lineH) {
        const nearTop = Math.abs(narrow.y - wide.y) < 0.25 * wide.h, nearBot = Math.abs(narrow.y + narrow.h - wide.y - wide.h) < 0.25 * wide.h;
        if (nearTop || nearBot) uni(i, j);
      }
    }
    // bolinha fechada (tem "buraco" no meio)? — vírgula e ponto não têm
    const laco = o => {
      if (o.w < 0.5 * o.h || o.w > 1.8 * o.h || o.h < 5) return false;
      const X = Math.round(o.x + o.w / 2), Y = Math.round(o.y + o.h / 2);
      if (bin[Y * W + X]) return false;
      const hit = (dx, dy) => { for (let x = X, y = Y; x >= o.x && x < o.x + o.w && y >= o.y && y < o.y + o.h; x += dx, y += dy) if (bin[y * W + x]) return true; return false; };
      return hit(1, 0) && hit(-1, 0) && hit(0, 1) && hit(0, -1);
    };
    // "%": traço inclinado com uma bolinha no alto à esquerda e outra embaixo à direita
    comps.forEach((S, i) => {
      if (isBar(S) || isDot(S) || S.h < 0.6 * lineH) return;
      const near = comps.map((o, j) => ({ o, j })).filter(({ o }) => o !== S && !isBar(o) && o.h < 0.75 * S.h && o.h > 0.12 * S.h &&
        o.x < S.x + S.w + 0.15 * lineH && o.x + o.w > S.x - 0.15 * lineH && o.y < S.y + S.h + 0.1 * lineH && o.y + o.h > S.y - 0.1 * lineH);
      const tl = near.find(({ o }) => cy(o) < S.y + 0.45 * S.h && cx(o) < cx(S) + 0.1 * S.w);
      const br = near.find(({ o }) => cy(o) > S.y + 0.55 * S.h && cx(o) > cx(S) - 0.1 * S.w);
      if (tl && br) { uni(tl.j, i); uni(br.j, i); S._pct = true; }
      // fonte em que o traço encosta numa das bolinhas: basta a outra bolinha no canto
      else if ((tl || br) && S.w > 0.6 * S.h) {
        const o = (tl || br).o;
        const okTL = tl && o.x < S.x + 0.3 * S.w && o.y < S.y + 0.25 * S.h && laco(o);
        const okBR = br && o.x + o.w > S.x + 0.7 * S.w && o.y + o.h > S.y + 0.75 * S.h && laco(o);
        if (okTL || okBR) { uni((tl || br).j, i); S._pct = true; }
      }
    });
    const groups = {};
    comps.forEach((c, i) => { const r = find(i); (groups[r] = groups[r] || []).push(c); });
    const tall = comps.filter(c => !isBar(c) && c.h > 0.7 * lineH);
    const baseY = tall.length ? tall.map(c => c.y + c.h).sort((a, b) => a - b)[Math.floor(tall.length / 2)] : 0;
    const syms = [];
    let nid = 1;
    for (const gr of Object.values(groups)) {
      const x0 = Math.min(...gr.map(c => c.x)), y0 = Math.min(...gr.map(c => c.y));
      const x1 = Math.max(...gr.map(c => c.x + c.w)), y1 = Math.max(...gr.map(c => c.y + c.h));
      const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      const cls = classify(gr, box, W, lineH, isBar, isDot, comps, baseY);
      if (cls) syms.push(Object.assign({ id: nid++, cls }, box));
    }
    // "×" pequeno e no meio da linha ≠ "x" da equação
    const digits = syms.filter(s => /[0-9]/.test(s.cls));
    const baseH = digits.length ? digits.map(s => s.h).sort((a, b) => a - b)[Math.floor(digits.length / 2)] : lineH;
    syms.forEach(s => {
      if (s.cls !== 'x') return;
      const nb = digits.filter(d => Math.abs(cx(d) - cx(s)) < 3 * baseH).sort((a, b) => Math.abs(cx(a) - cx(s)) - Math.abs(cx(b) - cx(s)))[0];
      if (!nb) return;
      const rel = (cy(s) - nb.y) / nb.h, folga = (nb.y + nb.h - (s.y + s.h)) / nb.h;
      if (s.h < 0.8 * nb.h && rel > 0.3 && rel < 0.7 && (rel < 0.66 || folga > 0.04)) s.cls = '×';
    });
    // ponto no meio da altura = multiplicação; ponto embaixo = decimal
    syms.forEach(s => {
      if (s.cls !== '.') return;
      const nb = digits.filter(d => d.x + d.w <= s.x + 1).sort((a, b) => b.x - a.x)[0];
      if (nb) { const rel = (cy(s) - nb.y) / nb.h; if (rel > 0.3 && rel < 0.7) s.cls = '·'; }
    });
    const L = root.MathCore.layout(syms);
    return { symbols: syms, items: L.items, tree: toTree(L.items), lineH };
  }

  function classify(gr, box, W, lineH, isBar, isDot, all, baseY) {
    if (gr.some(c => c._pct) && gr.length >= 2) return '%';
    if (gr.length === 2 && gr.every(isBar)) return '=';
    if (gr.length === 3 && gr.filter(isBar).length === 1 && gr.filter(isDot).length === 2) return '÷';
    if (gr.length === 2 && gr.every(isDot)) return ':';
    if (gr.length === 1 && isBar(gr[0])) return '-';
    if (gr.every(isDot) && Math.max(box.w, box.h) < 0.28 * lineH) return box.h > 1.6 * box.w && box.h > 0.12 * lineH ? ',' : '.';
    // vírgula/ponto: pequeno e encostado na linha de baixo dos números
    if (baseY && box.h < 0.55 * lineH && box.w < 0.4 * lineH && box.y > baseY - 0.35 * lineH && box.y + box.h > baseY - 0.08 * lineH)
      return (box.y + box.h > baseY + 0.06 * lineH || box.h > 1.6 * box.w) ? ',' : '.';
    const pix = [].concat(...gr.map(c => c.pix));
    // raiz: traço que "cobre" outros símbolos (o telhado passa por cima)
    if (gr.length === 1 && box.w > 0.8 * box.h && box.h > 0.9 * lineH) {
      const inside = all.filter(o => o !== gr[0] && o.x > box.x + 0.25 * box.w && o.x + o.w <= box.x + box.w + 2 && o.y > box.y + 0.08 * box.h && o.y + o.h <= box.y + box.h + 2);
      const dens = gr[0].area / (box.w * box.h);
      if (inside.length && dens < 0.2) return '√';
    }
    const sk = skeleton(pix, W, box.x, box.y, box.w, box.h);
    // alto e fino: 1, /, ( )  — mas se tem "buraco" (6, 9, 0 estreitos) não é nenhum deles
    if (box.h > 2.2 * box.w && !temBuraco(pix, W, box)) {
      // inclinação pelo eixo principal
      let mx = 0, my = 0; sk.forEach(p => { mx += p.x; my += p.y; }); mx /= sk.length; my /= sk.length;
      let sxx = 0, syy = 0, sxy = 0; sk.forEach(p => { const dx = p.x - mx, dy = p.y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
      const ang = 0.5 * Math.atan2(2 * sxy, syy - sxx) * 180 / Math.PI; // 0 = vertical
      // curvatura: desvio do meio em relação à reta topo–base
      const top = sk.reduce((a, p) => (p.y < a.y ? p : a)), bot = sk.reduce((a, p) => (p.y > a.y ? p : a));
      const vx = bot.x - top.x, vy = bot.y - top.y, Lr = Math.hypot(vx, vy) || 1;
      let mxd = 0, mnd = 0, ymx = 0, ymn = 0;
      sk.forEach(p => { const d = (vx * (p.y - top.y) - vy * (p.x - top.x)) / Lr; if (d > mxd) { mxd = d; ymx = p.y; } if (d < mnd) { mnd = d; ymn = p.y; } });
      const meio = y => { const t = (y - box.y) / box.h; return t > 0.28 && t < 0.72; }; // parêntese barriga no meio; "1" com bandeira, no alto
      if (mxd > 0.07 * box.h && -mnd < 0.035 * box.h && meio(ymx)) return '(';
      if (-mnd > 0.07 * box.h && mxd < 0.035 * box.h && meio(ymn)) return ')';
      if (ang < -15 && ang > -70) return '/';
      // "1" com serifa/bandeira continua sendo "1"; deixa a rede confirmar
      const r = root.HandRec.cnn(root.HandRec.raster(sk.map(p => [p]), 1.6));
      const best = r && r.find(o => '1()/'.includes(o.cls) || o.cls === '7');
      return best && best.cls !== '7' ? best.cls : '1';
    }
    // "×"/"x" e "+": esqueleto quase todo em cima das diagonais (ou das linhas do meio)
    if (box.w > 0.55 * box.h && box.w < 1.7 * box.h && sk.length > 8) {
      const t = 0.14 * Math.max(box.w, box.h);
      let d1 = 0, d2 = 0, hv = 0, hm = 0, vm = 0, hu0 = 1, hu1 = 0, vv0 = 1, vv1 = 0;
      sk.forEach(p => {
        const u = (p.x - box.x) / box.w, v = (p.y - box.y) / box.h;
        const a = Math.abs(u - v) * Math.min(box.w, box.h) < t, b = Math.abs(u + v - 1) * Math.min(box.w, box.h) < t;
        if (a) d1++; if (b) d2++; if (a || b) hv++;
        if (Math.abs(v - 0.5) * box.h < t) { hm++; hu0 = Math.min(hu0, u); hu1 = Math.max(hu1, u); }
        if (Math.abs(u - 0.5) * box.w < t) { vm++; vv0 = Math.min(vv0, v); vv1 = Math.max(vv1, v); }
      });
      const n = sk.length;
      if (hv / n > 0.7 && d1 / n > 0.25 && d2 / n > 0.25 && cantos(sk, box)) return 'x';
      if ((hm + vm) / n > 0.92 && hm / n > 0.3 && vm / n > 0.3 && hu1 - hu0 > 0.8 && vv1 - vv0 > 0.8 && box.w > 0.7 * box.h && box.w < 1.4 * box.h) return '+';
    }
    const r = root.HandRec.cnn(root.HandRec.raster(sk.map(p => [p]), 1.6));
    if (!r) return null;
    const ok = r.filter(o => !(o.cls === '√' && gr.length > 1));
    return ok[0].cls;
  }

  // o símbolo tem uma parte fechada (laço)? Pinta o fundo a partir da borda e vê se sobra fundo preso
  function temBuraco(pix, W, box) {
    const pw = box.w + 2, ph = box.h + 2, m = new Uint8Array(pw * ph);
    for (const q of pix) m[(((q / W) | 0) - box.y + 1) * pw + (q % W - box.x + 1)] = 1;
    const st = [0]; m[0] = 2;
    while (st.length) {
      const q = st.pop(), x = q % pw, y = (q / pw) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= pw || Y >= ph) continue;
        const k = Y * pw + X; if (!m[k]) { m[k] = 2; st.push(k); }
      }
    }
    let presos = 0; for (let i = 0; i < m.length; i++) if (!m[i]) presos++;
    return presos > Math.max(6, 0.02 * box.w * box.h);
  }

  // "x": as quatro pontas do esqueleto ficam perto dos quatro cantos
  function cantos(sk, box) {
    const set = new Set(sk.map(p => p.x + ',' + p.y));
    const ends = sk.filter(p => { let k = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && set.has((p.x + dx) + ',' + (p.y + dy))) k++; return k === 1; });
    const r = 0.32 * Math.max(box.w, box.h);
    const cs = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]];
    return cs.every(([X, Y]) => ends.some(p => Math.hypot(p.x - X, p.y - Y) < r));
  }

  function toTree(items) {
    return items.map(it => {
      if (it.k === 'ch') return { t: 'ch', c: it.c };
      if (it.k === 'frac') return { t: 'frac', num: toTree(it.num), den: toTree(it.den) };
      if (it.k === 'sqrt') return { t: 'sqrt', body: toTree(it.body || []), idx: it.idx ? toTree(it.idx) : null };
      return { t: 'sup', body: toTree(it.body) };
    });
  }

  /** Recorta (e reduz) uma região de uma imagem/canvas e lê. rect em pixels da fonte. */
  function lerRegiao(fonte, rect, apagar) {
    let { x, y, w, h } = rect;
    const k = Math.min(1, MAXW / w, MAXH / h);
    const c = document.createElement('canvas');
    c.width = Math.max(8, Math.round(w * k)); c.height = Math.max(8, Math.round(h * k));
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(fonte, x, y, w, h, 0, 0, c.width, c.height);
    // partes apagadas pela pessoa (borracha) viram papel branco
    if (apagar && apagar.length) {
      g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
      apagar.forEach(st => {
        g.lineWidth = st.r * 2 * k; g.beginPath();
        st.pts.forEach((p, i) => { const X = (p.x - x) * k, Y = (p.y - y) * k; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); });
        if (st.pts.length === 1) g.lineTo((st.pts[0].x - x) * k + 0.1, (st.pts[0].y - y) * k);
        g.stroke();
      });
    }
    return lerImageData(g.getImageData(0, 0, c.width, c.height));
  }

  root.LeituraFoto = { lerImageData, lerRegiao, toTree };
})(typeof window !== 'undefined' ? window : globalThis);
