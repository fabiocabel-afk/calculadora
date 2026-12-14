/* Calc à Mão — aplicação */
(function () {
  'use strict';
  const VERSION = '1.0.0';
  const WAIT_MS = 500;           // tempo para considerar que a pessoa terminou o símbolo
  const MERGE_RECENT_MS = 1800;  // traço novo pode completar um símbolo recém-reconhecido
  const GRID = 28;
  const STORE_KEY = 'calcmao.v1.folha';

  const $ = s => document.querySelector(s);
  const cv = $('#cv'), ctx = cv.getContext('2d');
  const sheet = $('#sheet');
  const elExpr = $('#expr'), elRes = $('#res'), elSub = $('#sub'), elTotal = $('#total');

  let symbols = [];      // {id, cls, x,y,w,h, strokes?, t, live?, fixed?}
  let pending = [];      // traços aguardando reconhecimento
  let current = null;    // traço em andamento
  let activePointer = null;
  let timer = null;
  let nextId = 1;
  let roles = {};        // id -> 'var' | 'mul'
  let undoStack = [];
  let lastGood = null;
  let W = 0, H = 0, DPR = 1;
  const editor = new CalcEditor.Editor();
  let edOrigin = null;
  let kbOpen = false;
  let caretOn = true;
  let holes = [], caret = null;

  // ---------------- utilidades ----------------
  const bbox = st => HandRec.bboxOf(st);
  const refH = () => MathCore.refHeight(symbols.filter(s => !s.live)) || 56;
  function snapshot() {
    undoStack.push(JSON.stringify(symbols.map(stripSym)));
    if (undoStack.length > 80) undoStack.shift();
    updateButtons();
  }
  function stripSym(s) { const o = Object.assign({}, s); delete o.live; return o; }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(symbols.map(stripSym))); } catch (e) { /* armazenamento indisponível */ }
  }
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        symbols = arr.filter(s => s && typeof s.cls === 'string' && isFinite(s.x) && isFinite(s.y));
        symbols.forEach(s => { s.t = 0; nextId = Math.max(nextId, (s.id | 0) + 1); });
      }
    } catch (e) { symbols = []; }
  }

  // ---------------- canvas ----------------
  function resize() {
    const r = sheet.getBoundingClientRect();
    DPR = Math.min(3, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    if (kbOpen) relayoutTyped();
    draw();
  }
  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

  const metricCache = {};
  const fontStr = (f, px) => f.style + ' ' + f.weight + ' ' + px + 'px ' + f.family;
  function inkMetrics(ch, font) {
    const key = font.family + font.style + '|' + ch;
    if (metricCache[key]) return metricCache[key];
    ctx.save(); ctx.font = fontStr(font, 100);
    const m = ctx.measureText(ch);
    ctx.restore();
    const r = { l: m.actualBoundingBoxLeft || 0, r: m.actualBoundingBoxRight || 50, a: m.actualBoundingBoxAscent || 70, d: m.actualBoundingBoxDescent || 0 };
    metricCache[key] = r;
    return r;
  }
  const FONT_NUM = { style: 'normal', weight: 500, family: '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' };
  const FONT_VAR = { style: 'italic', weight: 500, family: '"Cambria Math", "STIX Two Math", Georgia, "Times New Roman", serif' };

  function drawGlyph(ch, s, font, mode) {
    const m = inkMetrics(ch, font);
    const iw = Math.max(1, m.l + m.r), ih = Math.max(1, m.a + m.d);
    let k = mode === 'fit' ? Math.min(s.h / ih, s.w / iw) : s.h / ih;
    if (mode === 'h' && '023456789'.includes(ch)) k = Math.min(k, (s.w * 1.2 + 0.15 * s.h) / iw); // não invadir o vizinho
    k = Math.max(k, 0.08);
    const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
    ctx.font = fontStr(font, (100 * k).toFixed(2));
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    const X = cx - (m.r - m.l) / 2 * k;
    const Y = cy + (m.a - m.d) / 2 * k;
    ctx.fillText(ch, X, Y);
  }

  function drawGrid() {
    ctx.save();
    ctx.strokeStyle = css('--grid'); ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0.5; x < W; x += GRID) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = 0.5; y < H; y += GRID) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    ctx.strokeStyle = css('--grid-strong');
    ctx.beginPath();
    for (let x = 0.5; x < W; x += GRID * 5) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = 0.5; y < H; y += GRID * 5) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    ctx.restore();
  }

  function drawSymbol(s, now) {
    const age = now - (s.t || 0);
    ctx.save();
    const ink = css('--ink');
    ctx.fillStyle = ink; ctx.strokeStyle = ink;
    if (age < 260) ctx.globalAlpha = Math.max(0.15, age / 260);
    const lw = Math.max(2, Math.min(5, refH() * 0.055));
    ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const c = s.cls;
    if (c === '-') {
      const y = s.y + s.h / 2;
      ctx.beginPath(); ctx.moveTo(s.x, y); ctx.lineTo(s.x + s.w, y); ctx.stroke();
    } else if (c === '=') {
      const gap = Math.max(s.h, lw * 3);
      const y0 = s.y + s.h / 2 - gap / 2, y1 = s.y + s.h / 2 + gap / 2;
      ctx.beginPath(); ctx.moveTo(s.x, y0); ctx.lineTo(s.x + s.w, y0); ctx.moveTo(s.x, y1); ctx.lineTo(s.x + s.w, y1); ctx.stroke();
    } else if (c === '√') {
      const h = s.h, x = s.x, y = s.y;
      const vx = x + Math.min(0.32 * h, 0.4 * s.w), tx = x + Math.min(0.5 * h, 0.6 * s.w);
      ctx.beginPath();
      ctx.moveTo(x, y + 0.6 * h);
      ctx.lineTo(x + (vx - x) * 0.35, y + 0.52 * h);
      ctx.lineTo(vx, y + h);
      ctx.lineTo(tx, y);
      ctx.lineTo(Math.max(tx + 4, x + s.w), y);
      ctx.stroke();
    } else if (c === '.' || c === ',' || c === '·') {
      const r = Math.max(2.5, refH() * 0.06);
      const cx = s.x + s.w / 2, cy = c === '·' ? s.y + s.h / 2 : s.y + s.h - r;
      ctx.beginPath(); ctx.arc(cx, c === ',' ? s.y + r : cy, r, 0, Math.PI * 2); ctx.fill();
      if (c === ',') { ctx.lineWidth = r * 0.9; ctx.beginPath(); ctx.moveTo(cx + r * 0.6, s.y + r * 1.4); ctx.quadraticCurveTo(cx + r * 0.4, s.y + r * 3.2, cx - r * 0.8, s.y + r * 4); ctx.stroke(); }
    } else if (c === 'x') {
      if (roles[s.id] === 'mul') drawGlyph('×', s, FONT_NUM, 'fit');
      else drawGlyph('x', s, FONT_VAR, 'fit');
    } else if ('0123456789()'.includes(c)) drawGlyph(c, s, FONT_NUM, 'h');
    else if (c === '+' || c === '×' || c === '÷' || c === '%' || c === ':' || c === '/') drawGlyph(c, s, FONT_NUM, c === '/' ? 'h' : 'fit');
    else drawGlyph(c, s, FONT_NUM, 'h');
    ctx.restore();
  }

  function drawStroke(st, color) {
    if (!st.length) return;
    ctx.save();
    ctx.strokeStyle = color; ctx.fillStyle = color;
    ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (st.length === 1) { ctx.beginPath(); ctx.arc(st[0].x, st[0].y, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.restore(); return; }
    ctx.beginPath(); ctx.moveTo(st[0].x, st[0].y);
    for (let i = 1; i < st.length - 1; i++) {
      const mx = (st[i].x + st[i + 1].x) / 2, my = (st[i].y + st[i + 1].y) / 2;
      ctx.quadraticCurveTo(st[i].x, st[i].y, mx, my);
    }
    ctx.lineTo(st[st.length - 1].x, st[st.length - 1].y);
    ctx.stroke(); ctx.restore();
  }

  let rafPending = false;
  function draw() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; paint(); });
  }
  function paint() {
    const now = performance.now();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    drawGrid();
    let anim = false;
    for (const s of symbols) { drawSymbol(s, now); if (now - (s.t || 0) < 260) anim = true; }
    if (kbOpen) {
      ctx.save();
      ctx.strokeStyle = css('--accent'); ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5; ctx.globalAlpha = 0.6;
      for (const h of holes) { ctx.strokeRect(h.x, h.y, h.w, h.h); }
      ctx.restore();
      if (caret && caretOn) {
        ctx.save(); ctx.strokeStyle = css('--accent'); ctx.lineWidth = 2.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(caret.x, caret.top); ctx.lineTo(caret.x, caret.bot); ctx.stroke(); ctx.restore();
      }
    }
    const pc = css('--pen');
    for (const st of pending) drawStroke(st, pc);
    if (current) drawStroke(current, pc);
    if (anim) draw();
  }

  // ---------------- entrada por toque/caneta ----------------
  function ptOf(e) { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  cv.addEventListener('pointerdown', e => {
    if (activePointer !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    activePointer = e.pointerId;
    try { cv.setPointerCapture(e.pointerId); } catch (_) { /* ok */ }
    if (editorLiveCount()) freezeTyped();
    clearTimeout(timer);
    current = [ptOf(e)];
    draw();
  });
  cv.addEventListener('pointermove', e => {
    if (e.pointerId !== activePointer || !current) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of (evs.length ? evs : [e])) {
      const p = ptOf(ev), l = current[current.length - 1];
      if (Math.abs(p.x - l.x) + Math.abs(p.y - l.y) >= 1) current.push(p);
    }
    draw();
  });
  function endStroke(e) {
    if (e.pointerId !== activePointer) return;
    activePointer = null;
    if (current) {
      if (current.length === 1) current.push({ x: current[0].x + 0.5, y: current[0].y + 0.5 });
      pending.push(current);
      current = null;
    }
    clearTimeout(timer);
    timer = setTimeout(processPending, WAIT_MS);
    draw();
  }
  cv.addEventListener('pointerup', endStroke);
  cv.addEventListener('pointercancel', endStroke);

  // ---------------- reconhecimento ----------------
  function symPoints(s) {
    if (s.strokes && s.strokes.length) { const a = []; s.strokes.forEach(st => st.forEach(p => a.push(p))); return a; }
    const a = []; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) a.push({ x: s.x + s.w * i / 4, y: s.y + s.h * j / 4 });
    return a;
  }
  function scribbleHits(st) {
    const b = bbox([st]); const pad = 6;
    const inB = p => p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;
    return symbols.filter(s => { const pts = symPoints(s); const k = pts.filter(inB).length; return k / pts.length >= 0.4; });
  }
  function strikeHits(st, rh) {
    const li = HandRec.lineInfo(st);
    if (li.ang > 25) return [];
    const b = bbox([st]);
    const a = st[0], z = st[st.length - 1];
    const yAt = x => a.y + (z.y - a.y) * ((x - a.x) / ((z.x - a.x) || 1));
    return symbols.filter(s => {
      if (s.cls === '-' || s.cls === '=' || s.cls === '√' || s.h < 0.4 * rh) return false;
      const cx = s.x + s.w / 2;
      if (cx < b.x || cx > b.x + b.w) return false;
      const cover = Math.min(b.x + b.w, s.x + s.w) - Math.max(b.x, s.x);
      if (cover < 0.6 * Math.max(s.w, 0.3 * s.h)) return false;
      const y = yAt(cx);
      return y > s.y + 0.25 * s.h && y < s.y + 0.75 * s.h;
    });
  }
  function strokesClose(a, b) {
    const pad = 4;
    return !(a.x > b.x + b.w + pad || b.x > a.x + a.w + pad || a.y > b.y + b.h + pad || b.y > a.y + a.h + pad);
  }

  // regra para juntar dois traços/blocos no mesmo símbolo
  function shouldMerge(sa, sb, rh) {
    const A = bbox(sa), B = bbox(sb);
    const one = arr => arr.length === 1 ? arr[0] : null;
    const la = one(sa), lb = one(sb);
    const hA = la && HandRec.isHLine(la, rh), hB = lb && HandRec.isHLine(lb, rh);
    const tinyA = Math.max(A.w, A.h) < 0.26 * rh, tinyB = Math.max(B.w, B.h) < 0.26 * rh;
    const cxA = A.x + A.w / 2, cxB = B.x + B.w / 2;
    const radA = la && HandRec.radicalInfo(la), radB = lb && HandRec.radicalInfo(lb);
    if ((radA && radA.bar > 0.3 * A.h) || (radB && radB.bar > 0.3 * B.h)) return false;
    // "=": duas linhas parecidas, empilhadas
    if (hA && hB) {
      const r = A.w / (B.w || 1);
      const gap = Math.abs((A.y + A.h / 2) - (B.y + B.h / 2));
      const xin = (cxA > B.x - 0.2 * B.w && cxA < B.x + 1.2 * B.w) || (cxB > A.x - 0.2 * A.w && cxB < A.x + 1.2 * A.w);
      return r > 0.45 && r < 2.2 && xin && gap < 0.75 * Math.max(A.w, B.w) && gap < 0.7 * rh;
    }
    // "÷": linha + ponto acima/abaixo
    if ((hA && tinyB) || (hB && tinyA)) {
      const L = hA ? A : B, D = hA ? B : A;
      const dcx = D.x + D.w / 2, dcy = D.y + D.h / 2;
      return dcx > L.x && dcx < L.x + L.w && Math.abs(dcy - (L.y + L.h / 2)) < Math.min(0.6 * L.w, 0.5 * rh);
    }
    // ":" dois pontos
    if (tinyA && tinyB) {
      return Math.abs(cxA - cxB) < 0.15 * rh && Math.abs((A.y + A.h / 2) - (B.y + B.h / 2)) < 0.45 * rh;
    }
    if (tinyA || tinyB) return false;
    // "%": bolinhas encostadas nas pontas do traço inclinado
    if (la && lb) {
      const slA = HandRec.isLine(la, rh) && !hA, slB = HandRec.isLine(lb, rh) && !hB;
      const loop = (st, bb) => { const a = st[0], z = st[st.length - 1]; return Math.hypot(a.x - z.x, a.y - z.y) < 0.35 * Math.max(bb.w, bb.h); };
      if ((slA && loop(lb, B) && Math.max(B.w, B.h) < 0.6 * A.h) || (slB && loop(la, A) && Math.max(A.w, A.h) < 0.6 * B.h)) {
        const pad = 0.15 * rh;
        if (!(A.x > B.x + B.w + pad || B.x > A.x + A.w + pad || A.y > B.y + B.h + pad || B.y > A.y + A.h + pad)) return true;
      }
    }
    if (!strokesClose(A, B)) return false;
    // linha horizontal com outro traço: só junta se cruzar (+, 7 cortado) ou se for a "tampa" do 5
    if (hA || hB) {
      const L = hA ? A : B, O = hA ? B : A;
      const ly = L.y + L.h / 2;
      const crosses = ly > O.y + 0.15 * O.h && ly < O.y + 0.85 * O.h && (O.x + O.w / 2) > L.x - 0.1 * L.w && (O.x + O.w / 2) < L.x + 1.1 * L.w;
      if (crosses) return true;
      const capOf5 = L.w <= 1.35 * O.w && Math.abs(L.x - O.x) < 0.35 * O.w && ly < O.y + 0.2 * O.h && L.w > 0.25 * O.w;
      return capOf5;
    }
    // caso geral: sobreposição horizontal significativa
    const ov = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
    const narrow = A.w < B.w ? A : B, wide = narrow === A ? B : A;
    const ncx = narrow.x + narrow.w / 2;
    const centerIn = ncx > wide.x + 0.04 * wide.w && ncx < wide.x + 0.96 * wide.w;
    return centerIn || ov > 0.35 * Math.max(4, narrow.w);
  }

  function groupStrokes(strokes, rh) {
    const n = strokes.length, par = strokes.map((_, i) => i);
    const find = i => (par[i] === i ? i : (par[i] = find(par[i])));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (find(i) === find(j)) continue;
      if (shouldMerge([strokes[i]], [strokes[j]], rh)) par[find(j)] = find(i);
    }
    const g = {};
    strokes.forEach((s, i) => { const r = find(i); (g[r] = g[r] || []).push(s); });
    return Object.values(g);
  }

  function classifyGroup(strokes, rh) {
    const r = HandRec.classify(strokes, { refH: rh });
    let cls = r.cls;
    if (cls === '.' || cls === ',') {
      // ponto no meio da linha = multiplicação
      const b = bbox(strokes); const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      const nb = symbols.filter(s => !s.live && s.cls !== '.' && s.cls !== ',' && Math.abs((s.x + s.w / 2) - cx) < 2.2 * rh && cy > s.y - 0.3 * s.h && cy < s.y + s.h * 1.3)
        .sort((a, b2) => Math.abs(a.x + a.w / 2 - cx) - Math.abs(b2.x + b2.w / 2 - cx))[0];
      if (nb && '0123456789x)'.includes(nb.cls)) {
        const rel = (cy - nb.y) / nb.h;
        if (rel > 0.28 && rel < 0.68) cls = '·';
      }
    }
    return { cls, conf: r.conf == null ? 1 : r.conf };
  }

  function makeSym(cls, strokes, extra) {
    const b = bbox(strokes);
    const s = Object.assign({ id: nextId++, cls, x: b.x, y: b.y, w: b.w, h: b.h, strokes: strokes.map(st => st.map(p => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }))), t: performance.now() }, extra || {});
    if (cls === '.' || cls === ',' || cls === '·') { const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 }; const r = Math.max(3, b.w / 2, b.h / 2); s.x = c.x - r; s.y = c.y - r; s.w = s.h = 2 * r; }
    if (cls === '-') { const c = b.y + b.h / 2; s.y = c - 1; s.h = 2; }
    return s;
  }

  function processPending() {
    timer = null;
    const strokes = pending; pending = [];
    if (!strokes.length) return;
    const rh = refH();
    snapshot();
    let changed = false;
    // 1) gestos de apagar (rabisco/borrão ou risco por cima)
    const keep = [];
    for (const st of strokes) {
      if (HandRec.isScribble(st)) {
        const hits = scribbleHits(st);
        const sb = bbox([st]);
        const pend = keep.filter(k => { const kb = bbox([k]); const cx = kb.x + kb.w / 2, cy = kb.y + kb.h / 2; return cx > sb.x - 6 && cx < sb.x + sb.w + 6 && cy > sb.y - 6 && cy < sb.y + sb.h + 6; });
        if (hits.length || pend.length) {
          symbols = symbols.filter(s => !hits.includes(s));
          pend.forEach(k => keep.splice(keep.indexOf(k), 1));
          changed = true; continue;
        }
        if (HandRec.reversals(st) >= 6) { changed = true; continue; } // rabisco solto: descarta
      }
      if (HandRec.isLine(st, rh)) {
        const hits = strikeHits(st, rh);
        if (hits.length) { symbols = symbols.filter(s => !hits.includes(s)); changed = true; continue; }
      }
      keep.push(st);
    }
    // 2) agrupar em símbolos
    let groups = groupStrokes(keep, rh);
    // 3) completar símbolo recém-escrito (ex.: "-" + "|" = "+", "1" + "‾" = "7"...)
    const now = performance.now();
    groups = groups.map(g => {
      const cand = symbols.filter(s => !s.live && s.strokes && s.strokes.length && now - s.t < MERGE_RECENT_MS + WAIT_MS && s.cls !== '√' && shouldMerge(s.strokes, g, rh));
      if (cand.length === 1) {
        const old = cand[0];
        const comb = old.strokes.concat(g);
        const r = classifyGroup(comb, rh);
        if (r.conf > 0.3) { symbols = symbols.filter(s => s !== old); return comb; }
      }
      return g;
    });
    // 4) classificar; grupo duvidoso é separado traço a traço
    const created = [];
    for (const g of groups) {
      let r = classifyGroup(g, rh);
      if (g.length > 1 && r.conf < 0.22) {
        for (const st of g) { const r1 = classifyGroup([st], rh); created.push(makeSym(r1.cls, [st])); }
        continue;
      }
      created.push(makeSym(r.cls, g));
    }
    // 5) raiz em dois traços: tique + barra que começa no alto à direita
    const radCands = created.concat(symbols.filter(s => s.cls === '√' && now - s.t < MERGE_RECENT_MS + WAIT_MS));
    for (const rad of radCands) {
      if (rad.cls !== '√') continue;
      const bar = created.find(s => s.cls === '-' && s !== rad && Math.abs(s.y - rad.y) < 0.35 * rad.h && s.x > rad.x + 0.25 * rad.w && s.x < rad.x + rad.w + 0.5 * rad.h);
      if (bar) {
        created.splice(created.indexOf(bar), 1);
        const nx = Math.min(rad.x, bar.x), nr = Math.max(rad.x + rad.w, bar.x + bar.w);
        const ny = Math.min(rad.y, bar.y), nb = Math.max(rad.y + rad.h, bar.y + bar.h);
        rad.strokes = rad.strokes.concat(bar.strokes);
        rad.x = nx; rad.w = nr - nx; rad.y = ny; rad.h = nb - ny;
      }
    }
    if (created.length) { symbols.push(...created); changed = true; }
    if (!changed) undoStack.pop();
    afterChange();
  }

  // ---------------- cálculo e painel de total ----------------
  function stretchContainers(items) {
    const walk = list => list.forEach(it => {
      if (it.k === 'frac') {
        walk(it.num); walk(it.den);
        const bar = it.bar; if (bar.live) return;
        const parts = [].concat(boxesOf(it.num), boxesOf(it.den));
        if (!parts.length) return;
        const x0 = Math.min(...parts.map(p => p.x)), x1 = Math.max(...parts.map(p => p.x + p.w));
        if (x0 < bar.x) { bar.w += bar.x - x0 + 4; bar.x = x0 - 4; }
        if (x1 > bar.x + bar.w) bar.w = x1 - bar.x + 4;
      } else if (it.k === 'sqrt') {
        walk(it.body); if (it.idx) walk(it.idx);
        const r = it.rad; if (r.live) return;
        const parts = boxesOf(it.body);
        if (!parts.length) return;
        const x1 = Math.max(...parts.map(p => p.x + p.w)), y0 = Math.min(...parts.map(p => p.y)), y1 = Math.max(...parts.map(p => p.y + p.h));
        if (x1 + 6 > r.x + r.w) r.w = x1 + 6 - r.x;
        if (y0 - 6 < r.y) { r.h += r.y - (y0 - 6); r.y = y0 - 6; }
        if (y1 > r.y + r.h) r.h = y1 - r.y;
      } else if (it.k === 'sup') walk(it.body);
    });
    walk(items);
  }
  function boxesOf(list) {
    const out = [];
    list.forEach(it => {
      if (it.k === 'ch') out.push(it.sym);
      else if (it.k === 'frac' || it.k === 'sqrt') out.push(it);
      else if (it.k === 'sup') out.push(...boxesOf(it.body));
    });
    return out;
  }

  function recompute() {
    let r;
    try { r = MathCore.compute(symbols); }
    catch (e) { r = { status: 'err', msg: 'não consegui ler a conta' }; console.error(e); }
    roles = {};
    if (r.roles) r.roles.forEach((v, k) => { roles[k.id] = v; });
    if (r.items) stretchContainers(r.items);
    showResult(r);
    return r;
  }

  function setPanel(expr, res, sub, state) {
    elExpr.textContent = expr; elRes.textContent = res; elSub.textContent = sub || '';
    elTotal.dataset.state = state || '';
  }
  function showResult(r) {
    const F = MathCore.fmt;
    if (r.status === 'empty') { lastGood = null; setPanel('Escreva ou digite uma conta na folha', '0', '', 'empty'); return; }
    if (r.status === 'inc') {
      if (lastGood) setPanel(lastGood.expr, lastGood.res, 'continue escrevendo…', 'wait');
      else setPanel('…', '', 'continue escrevendo…', 'wait');
      return;
    }
    if (r.status === 'err') { setPanel(r.exprTxt || 'Não deu para calcular', '—', cap(r.msg), 'err'); return; }
    if (r.status === 'needEq') { setPanel(r.exprTxt, '?', 'Tem x: escreva “= 0” (ou outro valor) para resolver', 'warn'); return; }
    let res = '', sub = '', st = 'ok';
    if (r.status === 'value') {
      res = '= ' + F(r.value);
      const fr = MathCore.asFraction(r.value);
      if (fr) sub = 'em fração: ' + fr;
    } else if (r.status === 'check') {
      res = r.ok ? 'Verdadeiro' : 'Falso'; st = r.ok ? 'true' : 'false';
      if (!r.ok && r.left != null) sub = 'o lado esquerdo dá ' + F(r.left);
    } else if (r.status === 'allx') { res = 'Qualquer x serve'; sub = 'os dois lados são iguais para todo x'; }
    else if (r.status === 'nosol') { res = 'Sem solução'; st = 'false'; sub = 'nenhum x deixa os lados iguais'; }
    else if (r.status === 'eq') {
      const s = r.sol;
      if (s.kind === 'lin') { res = 'x = ' + F(s.roots[0]); const fr = MathCore.asFraction(s.roots[0]); sub = '1º grau' + (fr ? ' · x = ' + fr : ''); }
      else if (s.kind === 'quad') {
        const d = '2º grau · Δ = ' + F(s.delta);
        if (s.roots.length === 2) { res = 'x′ = ' + F(s.roots[0]) + '   x″ = ' + F(s.roots[1]); sub = d; }
        else if (s.roots.length === 1) { res = 'x = ' + F(s.roots[0]); sub = d + ' (raiz dupla)'; }
        else { res = 'Sem raízes reais'; st = 'warn'; sub = d + ' · x = ' + F(s.complex[0]) + ' ± ' + F(s.complex[1]) + 'i'; }
      } else {
        sub = s.degree + 'º grau';
        if (!s.roots.length) { res = 'Sem raízes reais'; st = 'warn'; }
        else res = s.roots.map((v, i) => 'x' + sub_i(i + 1) + ' = ' + F(v)).join('   ');
      }
    }
    lastGood = { expr: r.exprTxt, res };
    setPanel(r.exprTxt, res, sub, st);
  }
  function sub_i(n) { return String(n).split('').map(d => '₀₁₂₃₄₅₆₇₈₉'[+d]).join(''); }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

  function afterChange() {
    document.body.classList.toggle('has-content', symbols.length > 0);
    recompute();
    save();
    updateButtons();
    draw();
  }

  // ---------------- modo teclado ----------------
  function editorLiveCount() { return symbols.filter(s => s.live).length; }
  function freezeTyped() {
    symbols.forEach(s => { delete s.live; });
    editor.reset(); edOrigin = null; holes = []; caret = null;
  }
  function visibleBottom() {
    if (!kbOpen) return H;
    const kp = $('#keypad').getBoundingClientRect(), sr = sheet.getBoundingClientRect();
    return Math.max(120, kp.top - sr.top);
  }
  function computeOrigin() {
    const frozen = symbols.filter(s => !s.live);
    const vb = visibleBottom();
    const size = Math.max(30, Math.min(72, (frozen.length ? refH() : 40) / 0.72));
    if (!frozen.length) return { x: 24, base: Math.max(size * 1.4, Math.min(vb * 0.45, vb - size)), size };
    const right = Math.max(...frozen.map(s => s.x + s.w));
    const digits = frozen.filter(s => '0123456789'.includes(s.cls));
    const last = (digits.length ? digits : frozen).reduce((a, b) => (a.x + a.w > b.x + b.w ? a : b));
    let base = '0123456789'.includes(last.cls) ? last.y + last.h : last.y + last.h * 0.75;
    if (base > vb - 10) base = Math.max(size * 1.4, vb - size * 0.6);
    return { x: right + size * 0.25, base, size };
  }
  function relayoutTyped() {
    symbols = symbols.filter(s => !s.live);
    holes = []; caret = null;
    if (!kbOpen && editor.isEmpty()) return;
    if (!edOrigin) edOrigin = computeOrigin();
    let size = edOrigin.size;
    let L = editor.layout(edOrigin.x, edOrigin.base, size);
    const avail = W - edOrigin.x - 12;
    if (L.w > avail && avail > 60) { size = Math.max(18, size * avail / L.w); L = editor.layout(edOrigin.x, edOrigin.base, size); }
    const t = performance.now() - 1000;
    L.symbols.forEach(s => { s.id = nextId++; s.live = true; s.t = t; symbols.push(s); });
    holes = L.holes; caret = L.caret;
  }
  function pressKey(k) {
    if (pending.length) { clearTimeout(timer); processPending(); }
    if (k === 'clear') { clearAll(); return; }
    if (k === 'close') { setKeyboard(false); return; }
    if (k === 'back' && editor.isEmpty()) {
      // apaga o último símbolo da folha
      const frozen = symbols.filter(s => !s.live);
      if (!frozen.length) return;
      snapshot();
      const last = frozen.reduce((a, b) => ((b.t || 0) > (a.t || 0) || ((b.t || 0) === (a.t || 0) && b.x > a.x) ? b : a));
      symbols = symbols.filter(s => s !== last);
      edOrigin = null;
      relayoutTyped(); afterChange();
      return;
    }
    snapshot();
    editor.key(k);
    if (editor.isEmpty() && !['left', 'right', 'next'].includes(k)) edOrigin = null;
    relayoutTyped();
    caretOn = true;
    afterChange();
  }
  function setKeyboard(open) {
    kbOpen = open;
    document.documentElement.style.setProperty('--kbh', $('#keypad').offsetHeight + 'px');
    document.body.classList.toggle('kb-open', open);
    $('#kbBtn').setAttribute('aria-pressed', open ? 'true' : 'false');
    if (!open) { freezeTyped(); }
    else { if (pending.length) { clearTimeout(timer); processPending(); } edOrigin = null; }
    setTimeout(() => { relayoutTyped(); afterChange(); }, 30);
  }
  setInterval(() => { if (kbOpen) { caretOn = !caretOn; draw(); } }, 530);

  // ---------------- ações ----------------
  function clearAll() {
    if (!symbols.length && !pending.length) return;
    snapshot();
    symbols = []; pending = []; clearTimeout(timer);
    editor.reset(); edOrigin = null;
    if (kbOpen) relayoutTyped();
    afterChange();
  }
  function undo() {
    if (!undoStack.length) return;
    const prev = JSON.parse(undoStack.pop());
    pending = []; clearTimeout(timer);
    editor.reset(); edOrigin = null;
    symbols = prev; symbols.forEach(s => { s.t = 0; });
    if (kbOpen) relayoutTyped();
    afterChange();
  }
  function updateButtons() {
    $('#undoBtn').disabled = !undoStack.length;
  }
  function setTheme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $('#themeBtn').setAttribute('aria-pressed', dark ? 'true' : 'false');
    const mc = document.querySelector('meta[name="theme-color"]');
    if (mc) mc.setAttribute('content', dark ? '#1a1421' : '#642A90');
    draw();
  }

  $('#undoBtn').addEventListener('click', undo);
  $('#clearBtn').addEventListener('click', clearAll);
  $('#themeBtn').addEventListener('click', () => setTheme(document.documentElement.dataset.theme !== 'dark'));
  $('#kbBtn').addEventListener('click', () => setKeyboard(!kbOpen));
  $('#keypad').addEventListener('pointerdown', e => {
    const b = e.target.closest('button[data-k]');
    if (!b) return;
    e.preventDefault();
    b.classList.add('down'); setTimeout(() => b.classList.remove('down'), 120);
    pressKey(b.dataset.k);
  });
  // teclado físico
  window.addEventListener('keydown', e => {
    if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const map = { '*': '×', '/': '÷', '^': 'pow', 'Backspace': 'back', 'ArrowLeft': 'left', 'ArrowRight': 'right', 'Tab': 'next', 'Escape': 'close', 'Enter': '=', 'X': 'x', 'r': 'sqrt', 'R': 'sqrt', 'f': 'frac', 'F': 'frac' };
    let k = map[e.key] || e.key;
    if (!/^[0-9]$/.test(k) && !['+', '-', '×', '÷', '(', ')', '%', ',', '.', 'x', '=', 'pow', 'back', 'left', 'right', 'next', 'close', 'sqrt', 'frac'].includes(k)) return;
    e.preventDefault();
    if (k === 'close') { if (kbOpen) setKeyboard(false); return; }
    if (!kbOpen) setKeyboard(true);
    setTimeout(() => pressKey(k), kbOpen ? 0 : 40);
  });

  window.addEventListener('resize', resize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);

  // ---------------- início ----------------
  load();
  setTheme(false); // sempre começa no modo claro
  resize();
  afterChange();
  undoStack = []; updateButtons();
  $('#ver').textContent = 'v' + VERSION;

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline indisponível */ });
  }

  // gancho para testes automatizados
  window.__calc = {
    get symbols() { return symbols; },
    get total() { return { expr: elExpr.textContent, res: elRes.textContent, sub: elSub.textContent, state: elTotal.dataset.state }; },
    flush() { clearTimeout(timer); processPending(); },
    clearAll, undo, pressKey, setKeyboard, VERSION
  };
})();
