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
    if (root.__dbg) root.__dbg.bin = { bin, W, H };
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
    // "recipientes" (traço da raiz que cobre outros símbolos) não entram na altura da letra
    const contem = (a, o) => o !== a && o.x + o.w / 2 > a.x && o.x + o.w / 2 < a.x + a.w && o.y + o.h / 2 > a.y && o.y + o.h / 2 < a.y + a.h;
    comps.forEach(c => {
      c._rec = c.w > 0.7 * c.h && c.area / (c.w * c.h) < 0.2 && comps.some(o => o.area > 0.05 * c.area && contem(c, o));
      if (c._rec) { // traço reto (barra do %, "/") não é recipiente
        const pts = []; for (let i = 0; i < c.pix.length; i += 3) pts.push({ x: c.pix[i] % W, y: (c.pix[i] / W) | 0 });
        if (ajusteReta(pts).rms < 0.1 * Math.max(c.w, c.h)) c._rec = false;
      }
    });
    const maxH = Math.max(...comps.filter(c => !(c.w > 2.2 * c.h) && !c._rec).map(c => c.h), 1);
    const hs = comps.filter(c => !(c.w > 2.2 * c.h) && !c._rec && c.h >= 0.25 * maxH).map(c => c.h).sort((a, b) => a - b);
    const lineH = hs.length ? hs[Math.floor(hs.length * 0.6)] : Math.max(...comps.map(c => c.h));
    // pontos minúsculos demais são sujeira (exceto se parecerem vírgula/ponto perto da linha)
    comps = comps.filter(c => Math.max(c.w, c.h) >= 0.08 * lineH);
    comps = separarGrudados(comps, bin, W, lineH);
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
      if (a._rec || b._rec) continue;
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
      if (isBar(S) || isDot(S) || S._rec || S.h < 0.6 * lineH || S.h > 1.6 * lineH || S.w > 1.4 * lineH) return;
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
      infoUlt = null;
      const cls = classify(gr, box, W, lineH, isBar, isDot, comps, baseY);
      if (cls) syms.push(Object.assign({ id: nid++, cls, info: infoUlt }, box));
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
    // pontinho na ponta do telhado da raiz (o "ganchinho" do fim) não é ponto decimal
    const raizes = syms.filter(s => s.cls === '√');
    for (let i = syms.length - 1; i >= 0; i--) {
      const s = syms[i]; if (s.cls !== '.' && s.cls !== ',') continue;
      if (raizes.some(r => cy(s) < r.y + 0.25 * r.h && cx(s) > r.x + r.w - 0.5 * lineH && cx(s) < r.x + r.w + 0.5 * lineH)) syms.splice(i, 1);
    }
    equilibrarParenteses(syms, lineH);
    const L = root.MathCore.layout(syms);
    return { symbols: syms, items: L.items, tree: toTree(L.items), lineH };
  }

  let infoUlt = null;
  function ajusteReta(pts) {
    let mx = 0, my = 0; pts.forEach(p => { mx += p.x; my += p.y; }); mx /= pts.length; my /= pts.length;
    let sxx = 0, syy = 0, sxy = 0; pts.forEach(p => { const dx = p.x - mx, dy = p.y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); // direção principal
    const nx = -Math.sin(th), ny = Math.cos(th);
    let r2 = 0; pts.forEach(p => { const d = (p.x - mx) * nx + (p.y - my) * ny; r2 += d * d; });
    const ang = 0.5 * Math.atan2(2 * sxy, syy - sxx) * 180 / Math.PI; // 0 = vertical; negativo = "/"
    return { ang, rms: Math.sqrt(r2 / pts.length) };
  }

  // números escritos grudados ("200" num traço só): corta nas colunas mais finas
  function separarGrudados(comps, bin, W, lineH) {
    const out = [];
    const fila = comps.slice();
    while (fila.length) {
      const c = fila.pop();
      if (c._rec || c.h < 0.6 * lineH || c.w < 1.15 * c.h || c.w < 0.9 * lineH || c.area / (c.w * c.h) > 0.45 || c.w >= 2.0 * c.h && c.h < 0.35 * lineH) { out.push(c); continue; }
      const col = new Array(c.w).fill(0);
      for (const q of c.pix) col[q % W - c.x]++;
      const m = Math.max(2, Math.round(0.28 * c.h));
      let best = -1, bv = 1e9;
      // dois "buracos" lado a lado (00, 80, 08…): corta entre eles
      const bur = buracos(c.pix, W, c).filter(b => b.area > 0.02 * c.w * c.h).sort((a, b) => a.x - b.x);
      for (let i = 0; i + 1 < bur.length && best < 0; i++) {
        const e = bur[i].x + bur[i].w, d = bur[i + 1].x;
        if (d >= e - 1) { const x = Math.round((e + d) / 2) - c.x; if (x > m && x < c.w - m) { best = x; bv = 0; } }
      }
      if (best < 0) for (let x = m; x < c.w - m; x++) {
        const v = col[x] + 0.5 * (col[x - 1] + col[x + 1]);
        if (v < bv) { bv = v; best = x; }
      }
      const tipico = col.slice().sort((a, b) => a - b)[Math.floor(c.w * 0.6)];
      if (best < 0 || bv > 1.2 * tipico) { out.push(c); continue; }
      const A = [], B = [];
      for (const q of c.pix) (q % W - c.x < best ? A : B).push(q);
      const mk = pix => {
        let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
        for (const q of pix) { const x = q % W, y = (q / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        return { id: c.id, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area: pix.length, pix, _corte: true };
      };
      const a = mk(A), b = mk(B);
      if (a.area < 0.1 * c.area || b.area < 0.1 * c.area || a.h < 0.4 * c.h || b.h < 0.4 * c.h) { out.push(c); continue; }
      fila.push(a, b);
    }
    return out;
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
    // "/" de divisão: um traço reto, comprido e inclinado para a direita
    if (gr.length === 1 && box.h > 0.75 * lineH && box.h > 1.2 * box.w && sk.length > 6) {
      const f = ajusteReta(sk);
      if (f.ang < -16 && f.ang > -60 && f.rms < 0.06 * box.h && !temBuraco(pix, W, box)) { infoUlt = { reta: true, ang: f.ang }; return '/'; }
    }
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
      infoUlt = { curvE: mxd / box.h, curvD: -mnd / box.h, ymE: (ymx - box.y) / box.h, ymD: (ymn - box.y) / box.h, ang };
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
  // regiões de fundo presas dentro do símbolo (os "olhos" do 0, 6, 8, 9…), em coordenadas da imagem
  function buracos(pix, W, box) {
    const pw = box.w + 2, ph = box.h + 2, m = new Uint8Array(pw * ph);
    for (const q of pix) m[(((q / W) | 0) - box.y + 1) * pw + (q % W - box.x + 1)] = 1;
    const pinta = (ini, cor) => {
      const st = [ini]; m[ini] = cor; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0;
      while (st.length) {
        const q = st.pop(), x = q % pw, y = (q / pw) | 0; n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= pw || Y >= ph) continue;
          const k = Y * pw + X; if (!m[k]) { m[k] = cor; st.push(k); }
        }
      }
      return { x: x0 - 1 + box.x, y: y0 - 1 + box.y, w: x1 - x0 + 1, h: y1 - y0 + 1, area: n };
    };
    pinta(0, 2);
    const out = [];
    for (let i = 0; i < m.length; i++) if (!m[i]) out.push(pinta(i, 3));
    return out;
  }
  function buracoArea(pix, W, box) {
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
    return presos;
  }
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

  // parênteses: todo "(" precisa de um ")". O que sobra quase sempre é um "1" com bandeirinha
  // (ou um "/" de divisão). Antes de trocar, tenta achar o que fecha entre os "1" à direita.
  function equilibrarParenteses(syms, lineH) {
    const op = c => '+-×x÷/·:=%'.includes(c);
    const ord = () => syms.slice().sort((a, b) => a.x - b.x);
    const curvE = s => (s.info && s.info.curvE) || 0, curvD = s => (s.info && s.info.curvD) || 0;
    const altura = s => s.h / lineH;
    // contexto impossível: "(" seguido de sinal ou no fim; ")" no começo ou depois de sinal
    let L = ord();
    L.forEach((s, i) => {
      const prox = L[i + 1], ant = L[i - 1];
      if (s.cls === '(' && (!prox || (op(prox.cls) && prox.cls !== '-') || prox.cls === ')')) s.cls = '1';
      else if (s.cls === ')' && (!ant || op(ant.cls) || ant.cls === '(')) s.cls = '1';
    });
    for (let volta = 0; volta < 6; volta++) {
      L = ord();
      const ab = L.filter(s => s.cls === '('), fe = L.filter(s => s.cls === ')');
      if (ab.length === fe.length) {
        // mesma quantidade, mas um ")" antes de qualquer "(" — algo está trocado
        let n = 0, ruim = null; for (const s of L) { if (s.cls === '(') n++; else if (s.cls === ')') { n--; if (n < 0) { ruim = s; break; } } }
        if (!ruim) break;
        ruim.cls = '1'; continue;
      }
      if (ab.length > fe.length) {
        // tenta achar o que fecha: um "1" (ou "/") curvado para a esquerda, à direita de um "("
        const primeiro = ab[0];
        const cand = L.filter(s => (s.cls === '1' || s.cls === '/') && s.x > primeiro.x && curvD(s) > 0.045 && curvD(s) > 1.5 * curvE(s));
        if (cand.length) { cand.sort((a, b) => curvD(b) - curvD(a))[0].cls = ')'; continue; }
        // senão, o "(" menos parecido com parêntese vira "1": menos curvo e mais baixo
        const nota = s => altura(s) + 0.5 * curvE(s); // parêntese de verdade passa da altura dos números
        ab.sort((a, b) => nota(a) - nota(b))[0].cls = '1';
      } else {
        const cand = L.filter(s => (s.cls === '1') && curvE(s) > 0.045 && curvE(s) > 1.5 * curvD(s) && s.x < fe[fe.length - 1].x);
        if (cand.length) { cand.sort((a, b) => curvE(b) - curvE(a))[0].cls = '('; continue; }
        const nota = s => altura(s) + 0.5 * curvD(s);
        fe.sort((a, b) => nota(a) - nota(b))[0].cls = '1';
      }
    }
    // "1" mais alto e mais curvo colado num "(" mais baixo: estão trocados — "1(2" é "(12"
    L = ord();
    for (let i = 0; i + 1 < L.length; i++) {
      const a = L[i], b = L[i + 1];
      if (a.cls === '1' && b.cls === '(' && altura(a) > altura(b) + 0.07 && curvE(a) > 0.1) { a.cls = '('; b.cls = '1'; }
      if (a.cls === ')' && b.cls === '1' && altura(b) > altura(a) + 0.07 && curvD(b) > 0.1) { a.cls = '1'; b.cls = ')'; }
    }
    // "/" solto no começo ou no fim, ou colado num sinal, é "1"
    L = ord();
    L.forEach((s, i) => { if (s.cls === '/' && (!L[i - 1] || !L[i + 1] || op(L[i - 1].cls) || op(L[i + 1].cls))) s.cls = '1'; });
  }

  function toTree(items) {
    return items.map(it => {
      if (it.k === 'ch') return { t: 'ch', c: it.c };
      if (it.k === 'frac') return { t: 'frac', num: toTree(it.num), den: toTree(it.den) };
      if (it.k === 'sqrt') return { t: 'sqrt', body: toTree(it.body || []), idx: it.idx ? toTree(it.idx) : null };
      return { t: 'sup', body: toTree(it.body) };
    });
  }


  // ---------- foto inteira: acha cada conta (bloco de tinta), como no "selecionar texto" do Google ----------
  // tira as letras em bolinha da margem, (A) (B)…; junta símbolos próximos em blocos; lê cada bloco.
  function analisarFoto(fonte, opts) {
    opts = opts || {};
    const FW = fonte.width, FH = fonte.height;
    const k = Math.min(1, 1500 / Math.max(FW, FH));
    const W = Math.max(8, Math.round(FW * k)), H = Math.max(8, Math.round(FH * k));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const cg = c.getContext('2d', { willReadFrequently: true });
    cg.fillStyle = '#fff'; cg.fillRect(0, 0, W, H); cg.drawImage(fonte, 0, 0, W, H);
    const img = cg.getImageData(0, 0, W, H);
    const g = toGray(img);
    const b0 = binarize(g, W, H);
    tirarLinhas(b0, g, W, H);
    const bin = fechar(b0, W, H);
    let comps = components(bin, W, H);
    // tinta "de verdade": mais escura que o papel em volta (o que aparece do verso da folha é fraco)
    const tons = []; for (let i = 0; i < bin.length; i += 5) if (bin[i]) tons.push(g[i]);
    tons.sort((a, b) => a - b);
    const escuro = tons.length ? tons[Math.floor(tons.length * 0.1)] : 0;
    comps.forEach(o => { let s = 0; for (const q of o.pix) s += g[q]; o.tom = s / o.pix.length; });
    const papel = o => { // papel em volta do componente
      const x0 = Math.max(0, o.x - 4), x1 = Math.min(W - 1, o.x + o.w + 4), y0 = Math.max(0, o.y - 4), y1 = Math.min(H - 1, o.y + o.h + 4);
      const v = []; for (let x = x0; x <= x1; x += 2) { v.push(g[y0 * W + x], g[y1 * W + x]); } for (let y = y0; y <= y1; y += 2) { v.push(g[y * W + x0], g[y * W + x1]); }
      v.sort((a, b) => a - b); return v[Math.floor(v.length / 2)];
    };
    comps = comps.filter(o => {
      if (Math.max(o.w, o.h) < 3) return false;
      if (o.area > 0.05 * W * H || o.w > 0.6 * W || o.h > 0.4 * H) return false;
      const p = papel(o);
      return p - o.tom > 0.45 * Math.max(20, p - escuro);
    });
    if (!comps.length) return { blocos: [], escala: k };
    const hs = comps.filter(o => o.h >= 6 && o.w < 2.5 * o.h).map(o => o.h).sort((a, b) => a - b);
    // altura típica de caractere: mediana dos componentes "de tamanho de letra"
    let ch = hs.length ? hs[Math.floor(hs.length * 0.75)] : 20;
    comps = comps.filter(o => Math.max(o.w, o.h) >= 0.15 * ch);
    const hs2 = comps.filter(o => o.h >= 0.4 * ch && o.w < 2.5 * o.h).map(o => o.h).sort((a, b) => a - b);
    if (hs2.length) ch = hs2[Math.floor(hs2.length * 0.5)];

    // letras em bolinha: anel quase redondo com tinta no meio (o "0" é vazio no meio)
    const dentro = (a, o) => o.x >= a.x - 1 && o.y >= a.y - 1 && o.x + o.w <= a.x + a.w + 1 && o.y + o.h <= a.y + a.h + 1;
    const tira = new Set();
    comps.forEach(o => {
      const asp = o.w / o.h;
      if (asp < 0.72 || asp > 1.4 || Math.max(o.w, o.h) < 1.2 * ch || o.h > 2.6 * ch) return;
      const cx0 = o.x + o.w / 2, cy0 = o.y + o.h / 2, R = Math.min(o.w, o.h) / 2;
      // anel (pode ter uma falha): raios saindo do centro batem no traço perto da borda
      const set = new Set(o.pix);
      let bate = 0; const NR = 24;
      for (let t = 0; t < NR; t++) {
        const ax = Math.cos(t * 2 * Math.PI / NR), ay = Math.sin(t * 2 * Math.PI / NR);
        for (let rr = 0.55; rr <= 1.02; rr += 0.03) {
          const X = Math.round(cx0 + ax * rr * o.w / 2), Y = Math.round(cy0 + ay * rr * o.h / 2);
          if (set.has(Y * W + X)) { bate++; break; }
        }
      }
      let borda = 0; for (const q of o.pix) { const d = Math.hypot(((q % W) - cx0) / (o.w / 2), (((q / W) | 0) - cy0) / (o.h / 2)); if (d > 0.62) borda++; }
      const meio = comps.filter(m => m !== o && dentro(o, m));
      let tintaMeio = 0; const a0 = Math.round(cx0 - 0.3 * R), a1 = Math.round(cx0 + 0.3 * R), c0 = Math.round(cy0 - 0.3 * R), c1 = Math.round(cy0 + 0.3 * R);
      for (let y = c0; y <= c1; y++) for (let x = a0; x <= a1; x++) if (bin[y * W + x]) tintaMeio++;
      const temMeio = meio.length > 0 || tintaMeio > 0.04 * (a1 - a0 + 1) * (c1 - c0 + 1);
      if (temMeio && bate >= 0.75 * NR && borda > 0.5 * o.area) { tira.add(o); meio.forEach(m => tira.add(m)); }
    });
    comps = comps.filter(o => !tira.has(o));

    // junta em blocos: vizinhos de lado (até ~1 letra de distância) e de cima/baixo bem perto
    const ex = 0.75 * ch, ey = 0.22 * ch;
    const barra = o => o.w >= 2 * o.h && o.h < 0.45 * ch;
    const par = comps.map((_, i) => i);
    const find = i => (par[i] === i ? i : (par[i] = find(par[i])));
    for (let i = 0; i < comps.length; i++) for (let j = i + 1; j < comps.length; j++) {
      const a = comps[i], b = comps[j];
      const gx = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
      const gy = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
      if (gx < 2 * ex && gy < 2 * ey) par[find(i)] = find(j);
      else if (gx < 0 && gy < 0.7 * ch && (barra(a) || barra(b))) par[find(i)] = find(j); // fração: número em cima/embaixo do traço
    }
    const grupos = {};
    comps.forEach((o, i) => { const r = find(i); (grupos[r] = grupos[r] || []).push(o); });
    let blocos = Object.values(grupos).filter(gr => gr.some(o => o.h >= 0.6 * ch) && (gr.length >= 2 || gr[0].h >= 0.8 * ch));
    blocos = blocos.map(gr => {
      const x0 = Math.min(...gr.map(o => o.x)), y0 = Math.min(...gr.map(o => o.y));
      const x1 = Math.max(...gr.map(o => o.x + o.w)), y1 = Math.max(...gr.map(o => o.y + o.h));
      return { comps: gr, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    });
    // lê cada bloco na resolução original, só com a tinta dele (o resto vira papel)
    const out = [];
    blocos.sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2) || a.x - b.x);
    for (const bl of blocos) {
      const m = Math.round(0.35 * ch);
      const rx = Math.max(0, bl.x - m), ry = Math.max(0, bl.y - m);
      const rw = Math.min(W, bl.x + bl.w + m) - rx, rh = Math.min(H, bl.y + bl.h + m) - ry;
      // máscara (na escala reduzida) da tinta do bloco, engordada
      const mk = new Uint8Array(rw * rh), dil = 3;
      for (const o of bl.comps) for (const q of o.pix) {
        const X = q % W - rx, Y = ((q / W) | 0) - ry;
        for (let dy = -dil; dy <= dil; dy++) for (let dx = -dil; dx <= dil; dx++) {
          const xx = X + dx, yy = Y + dy; if (xx >= 0 && yy >= 0 && xx < rw && yy < rh) mk[yy * rw + xx] = 1;
        }
      }
      const src = { x: rx / k, y: ry / k, w: rw / k, h: rh / k };
      const z = Math.min(1, MAXW / src.w, MAXH / src.h);
      const cw = Math.max(8, Math.round(src.w * z)), chh = Math.max(8, Math.round(src.h * z));
      const cc = document.createElement('canvas'); cc.width = cw; cc.height = chh;
      const g2 = cc.getContext('2d', { willReadFrequently: true });
      g2.drawImage(fonte, src.x, src.y, src.w, src.h, 0, 0, cw, chh);
      const id = g2.getImageData(0, 0, cw, chh);
      // fundo: cor do papel em volta → pinta onde não é tinta do bloco
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) {
        const mx = Math.min(rw - 1, Math.floor(x * rw / cw)), my = Math.min(rh - 1, Math.floor(y * rh / chh));
        if (!mk[my * rw + mx]) { const j = (y * cw + x) * 4; sr += id.data[j]; sg += id.data[j + 1]; sb += id.data[j + 2]; n++; }
      }
      if (n) { sr /= n; sg /= n; sb /= n; }
      // fundo muito colorido (mesa de madeira, tecido…) não é papel: ignora o bloco
      if (sr > 0 && (sr - sb) / sr > 0.45) continue;
      for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) {
        const mx = Math.min(rw - 1, Math.floor(x * rw / cw)), my = Math.min(rh - 1, Math.floor(y * rh / chh));
        if (!mk[my * rw + mx]) { const j = (y * cw + x) * 4; id.data[j] = sr; id.data[j + 1] = sg; id.data[j + 2] = sb; }
      }
      let r = null;
      try { r = lerImageData(id); } catch (e) { r = null; }
      if (!r || !r.symbols.length) continue;
      const cp = root.MathCore.computeItems(r.items);
      out.push({ rect: src, leitura: r, calc: cp, img: opts.debug ? id : undefined });
    }
    return { blocos: out, escala: k, ch: ch / k };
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

  root.LeituraFoto = { lerImageData, lerRegiao, analisarFoto, toTree };
})(typeof window !== 'undefined' ? window : globalThis);
