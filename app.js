/* MathTouch — aplicação
 * A conta é uma árvore (editor.js). Cada símbolo escrito à mão é reconhecido e INSERIDO
 * na árvore no lugar certo (linha principal, numerador, denominador, raiz, expoente);
 * a folha é então redesenhada toda alinhada, sempre com espaço livre à direita.
 */
(function () {
  'use strict';
  const VERSION = '2.11.3';
  const WAIT_MS = 500;            // espera para considerar que a pessoa terminou o símbolo
  const SETTLE_MS = 900;          // depois de uma pausa, tudo se alinha na linha
  const GRID = 28;
  const MARGIN = 28;
  const STORE_KEY = 'calcmao.v2.conta';
  let retomar = null; // conta da última vez esperando a resposta do cartão "Continuar?" — { tree, expr, res, ok }

  const $ = s => document.querySelector(s);
  const cv = $('#cv');
  let ctx = cv.getContext('2d'); // trocado temporariamente ao gerar a imagem de compartilhar
  const sheet = $('#sheet');
  const elExpr = $('#expr'), elRes = $('#res'), elSub = $('#sub'), elTotal = $('#total');
  const zoomBtn = $('#zoomBtn');
  let modoUm = null; // uma mão só: arrastar ou zoom com um dedo

  const editor = new CalcEditor.Editor();
  let L = { symbols: [], holes: [], caret: null, w: 0, asc: 0, desc: 0 };
  let S = 56;                 // tamanho da fonte da diagramação
  let W = 0, H = 0, DPR = 1;
  let viewX = 0, viewY = 0, Z = 1, contentW = 0;   // visão da folha: deslocamento e zoom (pinça)
  let pending = [], current = null, activePointer = null, timer = null, settleTimer = null;
  let roles = new Map();      // nó -> 'var' | 'mul'
  let undoStack = [];
  let lastGood = null;
  let kbOpen = false, caretOn = true;
  let recent = null;          // último símbolo escrito à mão (para completar com mais traços)
  const userHs = [];          // alturas dos dígitos escritos (para saber o "tamanho da letra")

  // ---------------- utilidades ----------------
  const bboxOf = st => HandRec.bboxOf(st);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const cx = b => b.x + b.w / 2;
  const cyOf = b => b.y + b.h / 2;
  function userH() {
    if (!userHs.length) return Math.max(40, 0.72 * S * 1.4);
    const a = userHs.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)];
  }
  function noteUserH(h) { userHs.push(h); if (userHs.length > 15) userHs.shift(); }
  function snapshot() {
    undoStack.push(JSON.stringify(editor.toJSON()));
    if (undoStack.length > 100) undoStack.shift();
    updateButtons();
  }
  function save() {
    if (retomar && editor.isEmpty()) return; // ainda decidindo se continua a conta anterior
    try { localStorage.setItem(STORE_KEY, JSON.stringify(editor.toJSON())); } catch (e) { /* sem armazenamento */ }
  }
  function load() {
    try { const raw = localStorage.getItem(STORE_KEY); if (raw) editor.load(JSON.parse(raw)); }
    catch (e) { editor.reset(); }
  }
  function forEachNode(row, fn, depth) {
    depth = depth || 0;
    row.items.forEach(it => {
      fn(it, row, depth);
      CalcEditor.rowsOf(it).forEach(r => forEachNode(r, fn, depth + 1));
    });
  }
  function allNodes() { const a = []; forEachNode(editor.root, n => a.push(n)); return a; }

  // ---------------- diagramação ----------------
  function visibleH() { return H; } // o teclado fica encaixado embaixo: a folha já encolhe
  function relayout() {
    const vh = visibleH() - 8;
    let s = clamp(Math.min(vh * 0.1, W * 0.12), 30, 56);
    let m = editor.measure(s);
    const maxH = vh - 36;
    if (m.asc + m.desc > maxH) { s = Math.max(14, s * maxH / (m.asc + m.desc)); m = editor.measure(s); }
    const top = vh * 0.45 - (m.asc + m.desc) / 2;
    const base = clamp(top + m.asc, m.asc + 14, vh - m.desc - 14);
    S = s;
    L = editor.layout(MARGIN, base, s);
    // símbolos recém-escritos ficam onde a pessoa escreveu até a pausa (aí se alinham)
    forEachNode(editor.root, n => { if (n._float && n._raw) n._box = Object.assign({}, n._raw); });
    let right = MARGIN + L.w;
    forEachNode(editor.root, n => { if (n._float && n._raw) right = Math.max(right, n._raw.x + n._raw.w); });
    contentW = Math.max(W, right + Math.max(2.5 * s, 2 * userH()) + W * 0.35);
    clampView();
  }
  function clampView() {
    const vw = W / Z, vh = H / Z;
    viewX = clamp(viewX, Math.min(0, -0.3 * vw), Math.max(0, contentW - vw));
    viewY = clamp(viewY, Math.min(0, -0.5 * vh), Math.max(0, H - 0.5 * vh));
    if (zoomBtn) { zoomBtn.hidden = editor.isEmpty(); if (zoomBtn.hidden && modoUm) setModoUm(null); $('#zoomPct').textContent = Math.round(Z * 100) + '%'; }
  }
  function ensureVisible(box) {
    if (!box) return;
    const vw = W / Z, vh = visibleH() / Z;
    const right = box.x + box.w + Math.max(1.6 * S, 1.6 * userH() / Z), left = box.x - 0.6 * S;
    if (right > viewX + vw) viewX = right - vw;
    if (left < viewX) viewX = left;
    if (box.y < viewY) viewY = box.y - 0.3 * S;
    if (box.y + box.h > viewY + vh) viewY = box.y + box.h - vh + 0.3 * S;
    clampView();
  }

  // ---------------- pinça (zoom) e arrastar com dois dedos ----------------
  function zoomAt(sx, sy, nz) {
    nz = clamp(nz, 0.5, 4);
    const cxp = sx / Z + viewX, cyp = sy / Z + viewY;
    Z = nz; viewX = cxp - sx / Z; viewY = cyp - sy / Z;
    clampView(); draw();
  }
  // botão "centralizar" (como o do GPS): enquadra a conta inteira no meio da folha
  function contentBox() {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    L.symbols.forEach(sy => { if (sy.node && sy.node._float) return; x0 = Math.min(x0, sy.x); y0 = Math.min(y0, sy.y); y1 = Math.max(y1, sy.y + sy.h); x1 = Math.max(x1, sy.x + sy.w); });
    forEachNode(editor.root, n => { if (n._float && n._raw) { const r = n._raw; x0 = Math.min(x0, r.x); x1 = Math.max(x1, r.x + r.w); y0 = Math.min(y0, r.y); y1 = Math.max(y1, r.y + r.h); } });
    if (x0 === Infinity) { x0 = MARGIN; x1 = MARGIN + 10; y0 = 0; y1 = H; }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function centerView() {
    const b = contentBox(), pad = 28;
    Z = clamp(Math.min((W - 2 * pad) / Math.max(b.w, 1), (H - 2 * pad - 60) / Math.max(b.h, 1), 1.6), 0.5, 4);
    viewX = b.x + b.w / 2 - W / (2 * Z);
    viewY = b.y + b.h / 2 - (H - 50) / (2 * Z);
    clampView(); draw();
  }
  // ---------------- uma mão só ----------------
  // segurar o botão de centralizar (meio segundo, vibra): arrastar a folha com um dedo
  // tocar no percentual: zoom com um dedo (arrastar para cima aumenta, para baixo diminui)
  // depois de usar, o próximo toque na folha (ou no próprio botão) volta ao normal
  // modoUm: null | { tipo: 'mover'|'zoom', usado, ativo: {id, sx, sy, vx, vy, z0, ancora, moveu} } (declarado lá em cima)
  function setModoUm(tipo) {
    modoUm = tipo ? { tipo, usado: false, ativo: null } : null;
    if (zoomBtn) { zoomBtn.classList.toggle('modo-mover', tipo === 'mover'); zoomBtn.classList.toggle('modo-zoom', tipo === 'zoom'); }
    $('#centroBtn').setAttribute('aria-pressed', tipo === 'mover' ? 'true' : 'false');
    $('#zoomPct').setAttribute('aria-pressed', tipo === 'zoom' ? 'true' : 'false');
  }
  {
    const cb = $('#centroBtn'); let seg = null;
    cb.addEventListener('pointerdown', e => {
      e.preventDefault();
      seg = { id: e.pointerId, longo: false, t: setTimeout(() => {
        seg.longo = true; setModoUm(modoUm && modoUm.tipo === 'mover' ? null : 'mover');
        try { if (navigator.vibrate) navigator.vibrate(40); } catch (_) { /* sem vibração */ }
      }, 500) };
    });
    const solta = e => {
      if (!seg || e.pointerId !== seg.id) return;
      clearTimeout(seg.t); const longo = seg.longo; seg = null;
      if (longo || e.type === 'pointercancel') return;
      // toque curto: com o modo ligado, desliga; senão centraliza (como sempre foi)
      if (modoUm && modoUm.tipo === 'mover') { setModoUm(null); return; }
      if (modoUm) setModoUm(null);
      centerView();
    };
    cb.addEventListener('pointerup', solta); cb.addEventListener('pointercancel', solta);
    cb.addEventListener('pointerleave', e => { if (seg && e.pointerId === seg.id && !seg.longo) { clearTimeout(seg.t); seg = null; } });
    cb.addEventListener('contextmenu', e => e.preventDefault());
    cb.addEventListener('click', e => { if (e.detail === 0) centerView(); }); // teclado (Enter/Espaço)
    // percentual: liga/desliga no soltar do dedo (não espera o "click", que o celular pode atrasar)
    const zp = $('#zoomPct'); let zpId = null;
    const trocaZoom = () => setModoUm(modoUm && modoUm.tipo === 'zoom' ? null : 'zoom');
    zp.addEventListener('pointerdown', e => { e.preventDefault(); zpId = e.pointerId; });
    zp.addEventListener('pointerup', e => { if (e.pointerId !== zpId) return; zpId = null; trocaZoom(); });
    zp.addEventListener('pointercancel', () => { zpId = null; });
    zp.addEventListener('click', e => { if (e.detail === 0) trocaZoom(); }); // teclado (Enter/Espaço)
  }
  // dedo na folha com o modo ligado. Devolve true se o toque foi tratado aqui.
  function umDown(e) {
    if (!modoUm) return false;
    if (modoUm.usado) { setModoUm(null); modoUm = { tipo: 'consumir', id: e.pointerId }; return true; } // este toque só desliga
    const sp = scr(e);
    modoUm.ativo = { id: e.pointerId, sx: sp.x, sy: sp.y, vx: viewX, vy: viewY, z0: Z, ancora: { x: sp.x / Z + viewX, y: sp.y / Z + viewY }, moveu: false };
    return true;
  }
  function umMove(e) {
    if (!modoUm) return false;
    if (modoUm.tipo === 'consumir') return e.pointerId === modoUm.id;
    const a = modoUm.ativo; if (!a || a.id !== e.pointerId) return false;
    const sp = scr(e), dx = sp.x - a.sx, dy = sp.y - a.sy;
    if (Math.hypot(dx, dy) > 6) a.moveu = true;
    if (modoUm.tipo === 'mover') { viewX = a.vx - dx / Z; viewY = a.vy - dy / Z; }
    else { Z = clamp(a.z0 * Math.exp(-dy / 160), 0.5, 4); viewX = a.ancora.x - a.sx / Z; viewY = a.ancora.y - a.sy / Z; }
    clampView(); draw();
    return true;
  }
  function umUp(e) {
    if (!modoUm) return false;
    if (modoUm.tipo === 'consumir') { if (e.pointerId !== modoUm.id) return false; modoUm = null; return true; }
    const a = modoUm.ativo; if (!a || a.id !== e.pointerId) return false;
    modoUm.ativo = null;
    if (!a.moveu) setModoUm(null); // só tocou: volta ao normal
    else modoUm.usado = true;        // arrastou: o próximo toque desliga
    return true;
  }
  sheet.addEventListener('wheel', e => {
    e.preventDefault();
    const r = cv.getBoundingClientRect();
    if (e.ctrlKey) { zoomAt(e.clientX - r.left, e.clientY - r.top, Z * Math.exp(-e.deltaY * 0.01)); return; }
    // roda do mouse: anda para os lados (com Shift: para cima/baixo)
    if (e.shiftKey) viewY += e.deltaY / Z;
    else viewX += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / Z;
    clampView(); draw();
  }, { passive: false });

  // ---------------- desenho ----------------
  function resize() {
    const r = sheet.getBoundingClientRect();
    DPR = Math.min(3, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    relayout(); draw();
  }
  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  const metricCache = {};
  const fontStr = (f, px) => f.style + ' ' + f.weight + ' ' + px + 'px ' + f.family;
  const FONT_NUM = { style: 'normal', weight: 500, family: '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' };
  const FONT_VAR = { style: 'italic', weight: 500, family: '"Cambria Math", "STIX Two Math", Georgia, "Times New Roman", serif' };
  function inkMetrics(ch, font) {
    const key = font.family + font.style + '|' + ch;
    if (metricCache[key]) return metricCache[key];
    ctx.save(); ctx.font = fontStr(font, 100);
    const m = ctx.measureText(ch); ctx.restore();
    return (metricCache[key] = { l: m.actualBoundingBoxLeft || 0, r: m.actualBoundingBoxRight || 50, a: m.actualBoundingBoxAscent || 70, d: m.actualBoundingBoxDescent || 0 });
  }
  function drawGlyph(ch, s, font, fit) {
    const m = inkMetrics(ch, font);
    const iw = Math.max(1, m.l + m.r), ih = Math.max(1, m.a + m.d);
    let k = fit ? Math.min(s.h / ih, s.w / iw) : s.h / ih;
    k = Math.max(k, 0.05);
    ctx.font = fontStr(font, (100 * k).toFixed(2));
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.fillText(ch, cx(s) - (m.r - m.l) / 2 * k, cyOf(s) + (m.a - m.d) / 2 * k);
  }
  function drawGrid() {
    ctx.save();
    const lines = (step, color) => {
      const g = step * Z; if (g < 6) return;
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.beginPath();
      const ox = ((-viewX * Z) % g + g) % g, oy = ((-viewY * Z) % g + g) % g;
      for (let x = ox + 0.5; x < W; x += g) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let y = oy + 0.5; y < H; y += g) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
    };
    lines(GRID, css('--grid'));
    lines(GRID * 5, css('--grid-strong'));
    ctx.restore();
  }
  function drawSymbol(s, now, color) {
    const n = s.node;
    const age = now - ((n && n._t) || 0);
    ctx.save();
    const ink = color || css('--ink');
    ctx.fillStyle = ink; ctx.strokeStyle = ink;
    if (age < 260) ctx.globalAlpha = Math.max(0.15, age / 260);
    const lw = Math.max(1.8, Math.min(4.5, S * 0.055 * (s.h > 0 && s.cls !== '-' && s.cls !== '√' ? 1 : 1)));
    ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const c = s.cls;
    if (c === '-') {
      const y = cyOf(s);
      ctx.beginPath(); ctx.moveTo(s.x, y); ctx.lineTo(s.x + s.w, y); ctx.stroke();
    } else if (c === '=') {
      const y0 = s.y, y1 = s.y + s.h;
      ctx.beginPath(); ctx.moveTo(s.x, y0); ctx.lineTo(s.x + s.w, y0); ctx.moveTo(s.x, y1); ctx.lineTo(s.x + s.w, y1); ctx.stroke();
    } else if (c === '√') {
      const h = s.h, x = s.x, y = s.y, u = S * 0.6;
      ctx.beginPath();
      ctx.moveTo(x, y + 0.62 * h);
      ctx.lineTo(x + 0.12 * u, y + 0.55 * h);
      ctx.lineTo(x + 0.38 * u, y + h);
      ctx.lineTo(x + 0.72 * u, y);
      ctx.lineTo(x + s.w, y);
      ctx.stroke();
    } else if (c === '.' || c === ',' || c === '·') {
      const r = Math.max(2, S * 0.055);
      const X = cx(s);
      if (c === '·') { ctx.beginPath(); ctx.arc(X, cyOf(s), r, 0, Math.PI * 2); ctx.fill(); }
      else {
        const Y = c === ',' ? s.y + r : s.y + s.h - r;
        ctx.beginPath(); ctx.arc(X, Y, r, 0, Math.PI * 2); ctx.fill();
        if (c === ',') { ctx.lineWidth = r * 0.9; ctx.beginPath(); ctx.moveTo(X + r * 0.6, Y + r * 0.4); ctx.quadraticCurveTo(X + r * 0.4, Y + r * 2.2, X - r * 0.8, Y + r * 3); ctx.stroke(); }
      }
    } else if (c === 'x') {
      if (roles.get(n) === 'mul') drawGlyph('×', { x: s.x, y: s.y - 0.08 * S, w: s.w, h: s.h }, FONT_NUM, true);
      else drawGlyph('x', s, FONT_VAR, true);
    } else if (c === '(' || c === ')') {
      // parêntese desenhado como curva: estica até a altura que ele envolve
      const w = Math.max(s.w, 4), h = s.h, k = c === '(' ? 1 : -1;
      const xo = c === '(' ? s.x + w * 0.85 : s.x + w * 0.15;
      ctx.lineWidth = lw * 0.95;
      ctx.beginPath(); ctx.moveTo(xo, s.y + 0.02 * h);
      ctx.bezierCurveTo(xo - k * w * 0.95, s.y + 0.22 * h, xo - k * w * 0.95, s.y + 0.78 * h, xo, s.y + 0.98 * h);
      ctx.stroke();
    } else if (c === '+' || c === '×' || c === '÷' || c === '%' || c === ':') drawGlyph(c, s, FONT_NUM, true);
    else drawGlyph(c, s, FONT_NUM, false);
    ctx.restore();
  }
  function drawStroke(st, color) {
    if (!st.length) return;
    ctx.save();
    ctx.strokeStyle = color; ctx.fillStyle = color;
    ctx.lineWidth = 3.2 / Z; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (st.length === 1) { ctx.beginPath(); ctx.arc(st[0].x, st[0].y, 2.6 / Z, 0, Math.PI * 2); ctx.fill(); ctx.restore(); return; }
    ctx.beginPath(); ctx.moveTo(st[0].x, st[0].y);
    for (let i = 1; i < st.length - 1; i++) ctx.quadraticCurveTo(st[i].x, st[i].y, (st[i].x + st[i + 1].x) / 2, (st[i].y + st[i + 1].y) / 2);
    ctx.lineTo(st[st.length - 1].x, st[st.length - 1].y);
    ctx.stroke(); ctx.restore();
  }
  let rafPending = false;
  function draw() { if (rafPending) return; rafPending = true; requestAnimationFrame(() => { rafPending = false; paint(); }); }
  function paint() {
    const now = performance.now();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    drawGrid();
    ctx.setTransform(DPR * Z, 0, 0, DPR * Z, -viewX * Z * DPR, -viewY * Z * DPR);
    // caixas vazias (onde escrever)
    ctx.save();
    ctx.strokeStyle = css('--accent'); ctx.setLineDash([4, 4]); ctx.lineWidth = 1.4; ctx.globalAlpha = 0.55;
    for (const h of L.holes) { if (h.row === editor.root) continue; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(h.x, h.y, h.w, h.h, 4) : ctx.rect(h.x, h.y, h.w, h.h); ctx.stroke(); }
    ctx.restore();
    let anim = false;
    for (const s of L.symbols) {
      if (s.node && (s.node._float || (drag && drag.node === s.node))) continue;
      if (ajuste && s.node === ajuste.node && (s.bar || s.cls === '√')) { drawSymbol(s, now + 1e6, AJ_COR); continue; }
      drawSymbol(s, now); if (s.node && now - (s.node._t || 0) < 260) anim = true;
    }
    forEachNode(editor.root, n => {
      if (!n._float || !n._raw || n.t !== 'ch' || (drag && drag.node === n)) return;
      const r = n._raw;
      const fs = { cls: n.c, node: n, x: r.x, y: r.y, w: r.w, h: r.h };
      if (n.c === '-') { fs.y = r.y + r.h / 2 - 1; fs.h = 2; }
      else if (n.c === '=') { fs.h = Math.max(r.h, 8); }
      else if (n.c === '.' || n.c === ',' || n.c === '·') { fs.y = r.y + r.h / 2 - S * 0.06; fs.h = S * 0.12; fs.x = r.x + r.w / 2 - S * 0.06; fs.w = S * 0.12; }
      else if (/[0-9()]/.test(n.c)) { /* mantém */ }
      else { const m = Math.max(r.w, r.h); fs.x = r.x + r.w / 2 - m / 2; fs.y = r.y + r.h / 2 - m / 2; fs.w = fs.h = m; }
      drawSymbol(fs, now); if (now - (n._t || 0) < 260) anim = true;
    });
    if (drag) {
      const g = { cls: drag.node.c, node: drag.node, x: drag.x - drag.offX, y: drag.y - drag.offY, w: drag.box.w, h: drag.box.h };
      ctx.save(); ctx.fillStyle = 'rgba(229,57,53,0.12)'; ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(g.x - 6, g.y - 6, g.w + 12, g.h + 12, 8) : ctx.rect(g.x - 6, g.y - 6, g.w + 12, g.h + 12); ctx.fill(); ctx.restore();
      drawSymbol(g, now + 1e6, '#E53935');
    }
    if (ajusteValido()) desenharAjuste();
    if (L.seps) { ctx.save(); ctx.fillStyle = css('--ink') || '#2a2233'; ctx.globalAlpha = 0.75; L.seps.forEach(d => { ctx.beginPath(); ctx.arc(d.x, d.y, Math.max(1.4, d.r), 0, Math.PI * 2); ctx.fill(); }); ctx.restore(); }
    // seleção (modo teclado): faixa por trás dos números escolhidos; com seleção, o cursor some
    const sb = selBox();
    if (sb) {
      ctx.save(); ctx.fillStyle = css('--accent'); ctx.globalAlpha = 0.22;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(sb.x - 3, sb.y - 4, sb.w + 6, sb.h + 8, 6) : ctx.rect(sb.x - 3, sb.y - 4, sb.w + 6, sb.h + 8); ctx.fill();
      ctx.globalAlpha = 0.9; ctx.strokeStyle = css('--accent'); ctx.lineWidth = 2.5 / Z; ctx.lineCap = 'round';
      [[sb.x - 3, sb.y - 4, sb.y + sb.h + 4], [sb.x + sb.w + 3, sb.y - 4, sb.y + sb.h + 4]].forEach(([x, a, b]) => { ctx.beginPath(); ctx.moveTo(x, a); ctx.lineTo(x, b); ctx.stroke(); });
      ctx.restore();
      // bolinhas: esquerda/direita puxam a ponta; em cima/embaixo sobem/descem de nível (numerador ↔ denominador)
      ctx.save();
      alcas().forEach(h => {
        const r = (h.tipo === 'e' || h.tipo === 'd' ? 10 : 11) / Z;
        ctx.globalAlpha = 1; ctx.fillStyle = css('--accent');
        ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 / Z; ctx.stroke();
        if (h.tipo === 'c' || h.tipo === 'b') { // setinha dentro
          const k = 4.5 / Z, dy = h.tipo === 'c' ? -1 : 1;
          ctx.beginPath(); ctx.moveTo(h.x - k, h.y + dy * -k * 0.5); ctx.lineTo(h.x, h.y + dy * k * 0.7); ctx.lineTo(h.x + k, h.y + dy * -k * 0.5);
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2 / Z; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
        }
      });
      ctx.restore();
    }
    posicionarBarra(sb);
    if (kbOpen && L.caret && caretOn && !sb) {
      ctx.save(); ctx.strokeStyle = css('--accent'); ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(L.caret.x, L.caret.top); ctx.lineTo(L.caret.x, L.caret.bot); ctx.stroke(); ctx.restore();
    }
    const pc = css('--pen');
    for (const st of pending) drawStroke(st, pc);
    if (current) drawStroke(current, pc);
    if (anim) draw();
  }

  function desenharAjuste() {
    ctx.save();
    const seta = (x, y, ang, k) => { ctx.beginPath(); ctx.moveTo(x + Math.cos(ang) * k, y + Math.sin(ang) * k); ctx.lineTo(x + Math.cos(ang + 2.4) * k, y + Math.sin(ang + 2.4) * k); ctx.lineTo(x + Math.cos(ang - 2.4) * k, y + Math.sin(ang - 2.4) * k); ctx.closePath(); ctx.fill(); };
    ajPontos(ajuste.node).forEach(h => {
      const pequena = ajuste.node.t === 'frac' && h.tipo !== 'm';
      const ativo = ajArr && ajArr.tipo === h.tipo, r = (pequena ? (ativo ? 12 : 10.5) : (ativo ? 15 : 13)) / Z;
      ctx.fillStyle = h.tipo === 'm' ? AJ_VERDE : AJ_ROXO;
      ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 / Z; ctx.stroke();
      ctx.fillStyle = h.tipo === 'm' ? '#27500A' : '#fff';
      const k = (pequena ? 3 : 3.6) / Z, o = (pequena ? 3.8 : 4.6) / Z;
      if (h.tipo === 'v') { seta(h.x, h.y - o, -Math.PI / 2, k); seta(h.x, h.y + o, Math.PI / 2, k); }
      else { seta(h.x - o, h.y, Math.PI, k); seta(h.x + o, h.y, 0, k); }
    });
    ctx.restore();
  }

  // ---------------- entrada por toque/caneta ----------------
  // 1 dedo escreve; 2 dedos: pinça para ampliar/reduzir e arrastar a folha
  const touches = new Map();
  let gesture = null, gestureLock = false;
  // segurar um número: fica vermelho, vibra e pode ser arrastado para outro lugar
  let lp = null, drag = null;
  const LONG_MS = 450;
  function symbolAt(p) {
    const pad = 14 / Z; let best = null;
    forEachNode(editor.root, n => {
      if (n.t !== 'ch') return;
      const b = visBox(n); if (!b) return;
      const bb = { x: b.x - pad, y: Math.min(b.y, b.y + b.h / 2 - 8 / Z) - pad, w: b.w + 2 * pad, h: Math.max(b.h, 16 / Z) + 2 * pad };
      if (p.x >= bb.x && p.x <= bb.x + bb.w && p.y >= bb.y && p.y <= bb.y + bb.h) {
        // o mais perto do dedo (dentro da caixa conta como distância zero; empate: centro mais próximo)
        const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.w)), dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.h));
        const a = Math.hypot(dx, dy) * 1000 + Math.hypot(p.x - (b.x + b.w / 2), p.y - (b.y + b.h / 2));
        if (!best || a < best.a) best = { n, a, b };
      }
    });
    return best;
  }
  function cancelLongPress() { if (lp) { clearTimeout(lp.timer); lp = null; } }
  function startDrag() {
    if (!lp) return;
    const { hit, p } = lp; lp = null;
    const b = hit.b;
    drag = { node: hit.n, box: { x: b.x, y: b.y, w: Math.max(b.w, 6), h: Math.max(b.h, 6) }, offX: p.x - b.x, offY: p.y - b.y, x: p.x, y: p.y, x0: p.x, y0: p.y };
    current = null; clearTimeout(timer); clearTimeout(settleTimer);
    try { if (navigator.vibrate) navigator.vibrate(35); } catch (_) { /* sem vibração */ }
    draw();
  }
  function finishDrag() {
    const d = drag; drag = null;
    if (Math.hypot(d.x - d.x0, d.y - d.y0) < 4 / Z) { draw(); if (pending.length) timer = setTimeout(processPending, WAIT_MS); return; }
    snapshot();
    const n = d.node;
    editor.removeNode(n); editor.cleanup(); relayout();
    const R = { cls: n.c, x: d.x - d.offX, y: d.y - d.offY, w: d.box.w, h: d.box.h, strokes: [] };
    editor.setCursorIn(editor.root); // nada "esperando": o símbolo vai exatamente onde foi solto
    const res = insertRaw(R, true);
    if (res && res.node && n.fixed) res.node.fixed = n.fixed;
    recent = null;
    editor.cleanup();
    afterChange(false);
    scheduleSettle();
    if (pending.length) timer = setTimeout(processPending, WAIT_MS);
  }

  // ---------------- ajuste da raiz e da barra de fração ----------------
  // segurar sobre a raiz (ou a barra): fica vermelha, vibra e aparecem bolinhas.
  // Raiz: ponta do telhado e gancho esticam/encolhem de símbolo em símbolo; bolinha verde no telhado
  // desliza a raiz inteira para os lados; ▲▼ no pé do gancho troca entre numerador, fração inteira e denominador.
  // Barra: pontas esticam/encolhem (o que entra na mesma linha vai para o numerador); verde no meio desliza.
  // Tocar fora sai. O desfazer volta tudo de uma vez (uma foto antes do primeiro ajuste).
  let ajuste = null, ajArr = null;
  const AJ_COR = '#E53935', AJ_ROXO = '#642A90', AJ_VERDE = '#99CC33';
  function ajSimbolo(n) { return L.symbols.find(s => s.node === n && (n.t === 'frac' ? s.bar : s.cls === '√')); }
  function ajFracPai(n) { const r = n.parentRow; return r && r.parent && r.parent.t === 'frac' ? r.parent : null; }
  function ajFracUnica(n) { return n.body.items.length === 1 && n.body.items[0].t === 'frac' ? n.body.items[0] : null; }
  function ajPontos(n) {
    const sy = ajSimbolo(n); if (!sy) return [];
    if (n.t === 'frac') {
      // pontas um pouco para fora da barra (barra curta não some embaixo das bolinhas); verde embaixo do denominador
      const y = n._barY != null ? n._barY : sy.y + 1, f = 2 / Z;
      const db = n.den._box, yb = db ? db.y + db.h + 18 / Z : y + S;
      return [{ tipo: 'e', x: sy.x - f, y }, { tipo: 'd', x: sy.x + sy.w + f, y }, { tipo: 'm', x: sy.x + sy.w / 2, y: yb }];
    }
    const u = S * 0.6, x0 = sy.x, top = sy.y, h = sy.h;
    const pts = [{ tipo: 'e', x: x0, y: top + 0.62 * h }, { tipo: 'd', x: x0 + sy.w + 6 / Z, y: top }, { tipo: 'm', x: x0 + 0.72 * u + (sy.w - 0.72 * u) / 2, y: top - 18 / Z }];
    if (ajFracPai(n) || ajFracUnica(n)) pts.push({ tipo: 'v', x: x0 + 0.38 * u, y: top + h });
    return pts;
  }
  // distância do dedo até o traço da raiz ou da barra (para começar o ajuste segurando em cima dela)
  function estruturaEm(p) {
    let best = null;
    const seg = (ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / l)); return Math.hypot(p.x - ax - t * dx, p.y - ay - t * dy); };
    for (const sy of L.symbols) {
      const n = sy.node; if (!n) continue;
      let d = Infinity;
      if (sy.bar) d = seg(sy.x, n._barY, sy.x + sy.w, n._barY);
      else if (sy.cls === '√' && n.t === 'sqrt') {
        const u = S * 0.6, x = sy.x, y = sy.y, h = sy.h;
        const P = [[x, y + 0.62 * h], [x + 0.12 * u, y + 0.55 * h], [x + 0.38 * u, y + h], [x + 0.72 * u, y], [x + sy.w, y]];
        for (let i = 0; i < P.length - 1; i++) d = Math.min(d, seg(P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]));
      } else continue;
      if (!best || d < best.d) best = { n, d };
    }
    return best && best.d <= 16 / Z ? best : null;
  }
  function distCaixa(p, b) { return Math.hypot(Math.max(b.x - p.x, 0, p.x - (b.x + b.w)), Math.max(b.y - p.y, 0, p.y - (b.y + b.h))); }
  function entrarAjuste(n) {
    ajuste = { node: n, foto: false };
    current = null; clearTimeout(timer); clearTimeout(settleTimer);
    try { if (navigator.vibrate) navigator.vibrate(35); } catch (_) { /* ok */ }
    draw();
  }
  function sairAjuste() { if (!ajuste) return; ajuste = null; ajArr = null; draw(); }
  function ajusteValido() { if (ajuste && !(ajuste.node.parentRow && editor.contains(ajuste.node.parentRow))) ajuste = null; return !!ajuste; }
  // ---- operações na árvore (cada uma devolve true se mudou algo) ----
  function tirar(it) { const r = it.parentRow; const i = r.items.indexOf(it); r.items.splice(i, 1); return i; }
  function por(it, row, idx) { row.items.splice(idx, 0, it); it.parentRow = row; }
  function linhaMaisLonge(n, lado) { // linha da fração (num/den) que vai mais longe para aquele lado; empate: numerador
    const ok = r => r.items.length > 1;
    const borda = r => { const it = r.items[lado === 'd' ? r.items.length - 1 : 0]; const b = it && it._box; return b ? (lado === 'd' ? b.x + b.w : -b.x) : -Infinity; };
    const c = [n.num, n.den].filter(ok); if (!c.length) return null;
    return c.length === 2 ? (borda(n.den) > borda(n.num) + 1 ? n.den : n.num) : c[0];
  }
  function ajOp(n, op) {
    const R = n.parentRow, i = R.items.indexOf(n);
    const dentro = n.t === 'frac' ? n.num : n.body;
    if (op === 'd+') { const nx = R.items[i + 1]; if (!nx) return false; tirar(nx); por(nx, dentro, dentro.items.length); return true; }
    if (op === 'e+') { const pv = R.items[i - 1]; if (!pv) return false; tirar(pv); por(pv, dentro, 0); return true; }
    if (op === 'd-') {
      const row = n.t === 'frac' ? linhaMaisLonge(n, 'd') : (n.body.items.length > 1 ? n.body : null); if (!row) return false;
      const it = row.items[row.items.length - 1]; tirar(it); por(it, R, R.items.indexOf(n) + 1); return true;
    }
    if (op === 'e-') {
      const row = n.t === 'frac' ? linhaMaisLonge(n, 'e') : (n.body.items.length > 1 ? n.body : null); if (!row) return false;
      const it = row.items[0]; tirar(it); por(it, R, R.items.indexOf(n)); return true;
    }
    if (op === 'm+') { // desliza para a direita: entra o próximo, sai o primeiro
      if (!R.items[i + 1]) return false;
      ajOp(n, 'd+');
      if (n.t === 'frac' && n.num.items.length > 1) { const it = n.num.items[0]; tirar(it); por(it, R, R.items.indexOf(n)); }
      else ajOp(n, 'e-');
      return true;
    }
    if (op === 'm-') {
      if (!R.items[i - 1]) return false;
      ajOp(n, 'e+');
      if (n.t === 'frac' && n.num.items.length > 1) { const it = n.num.items[n.num.items.length - 1]; tirar(it); por(it, R, R.items.indexOf(n) + 1); }
      else ajOp(n, 'd-');
      return true;
    }
    if (op === 'v+' || op === 'v-') { // só a raiz: v+ = para baixo, v- = para cima
      const F = ajFracPai(n);
      if (F) {
        const emCima = n.parentRow === F.num;
        if ((op === 'v+') !== emCima) return false; // no numerador só desce; no denominador só sobe
        const row = n.parentRow, k = row.items.indexOf(n);
        row.items.splice(k, 1, ...n.body.items); n.body.items.forEach(it => { it.parentRow = row; });
        const FR = F.parentRow, j = FR.items.indexOf(F);
        n.body.items = [F]; F.parentRow = n.body; FR.items[j] = n; n.parentRow = FR;
        return true;
      }
      const G = ajFracUnica(n);
      if (G) {
        const row = op === 'v-' ? G.num : G.den;
        const R2 = n.parentRow, j = R2.items.indexOf(n);
        n.body.items = row.items; n.body.items.forEach(it => { it.parentRow = n.body; });
        row.items = [n]; n.parentRow = row;
        R2.items[j] = G; G.parentRow = R2;
        return true;
      }
      return false;
    }
    return false;
  }
  function ajAplicar(op) {
    const n = ajuste.node;
    const antes = JSON.stringify(editor.toJSON());
    if (!ajuste.foto) undoStack.push(antes); // uma foto só por ajuste
    const mudou = ajOp(n, op);
    if (!mudou) { if (!ajuste.foto) undoStack.pop(); return false; }
    ajuste.foto = true;
    CalcEditor.link(editor.root, null);
    editor.setCursorIn(editor.root);
    editor.cleanup();
    afterChange(false);
    return true;
  }
  function ajAlcaEm(p) {
    let best = null;
    for (const h of ajPontos(ajuste.node)) { const d = Math.hypot(p.x - h.x, p.y - h.y); if (d <= 26 / Z && (!best || d < best.d)) best = { h, d }; }
    return best && best.h;
  }
  function ajLargura(it) { return it && it._box ? it._box.w : S * 0.5; }
  // arrastando uma bolinha: a cada passo compara o dedo com a posição da bolinha e anda um símbolo
  function ajMover(p) {
    const n = ajuste.node;
    for (let guard = 0; guard < 30; guard++) {
      const h = ajPontos(n).find(k => k.tipo === ajArr.tipo); if (!h) return;
      const R = n.parentRow, i = R.items.indexOf(n), dx = p.x - h.x, dy = p.y - h.y;
      const dentro = n.t === 'frac' ? null : n.body;
      let op = null;
      if (h.tipo === 'd') {
        const nx = R.items[i + 1];
        const ultimo = n.t === 'frac' ? (linhaMaisLonge(n, 'd') || {}).items : dentro.items;
        if (nx && dx > ajLargura(nx) * 0.6) op = 'd+';
        else if (ultimo && ultimo.length > 1 && dx < -ajLargura(ultimo[ultimo.length - 1]) * 0.6) op = 'd-';
      } else if (h.tipo === 'e') {
        const pv = R.items[i - 1];
        const prim = n.t === 'frac' ? (linhaMaisLonge(n, 'e') || {}).items : dentro.items;
        if (pv && dx < -ajLargura(pv) * 0.6) op = 'e+';
        else if (prim && prim.length > 1 && dx > ajLargura(prim[0]) * 0.6) op = 'e-';
      } else if (h.tipo === 'm') {
        if (R.items[i + 1] && dx > ajLargura(R.items[i + 1]) * 0.6) op = 'm+';
        else if (R.items[i - 1] && dx < -ajLargura(R.items[i - 1]) * 0.6) op = 'm-';
      } else if (h.tipo === 'v') {
        // conta a partir de onde o dedo começou (a bolinha muda de lugar junto com a raiz)
        if (ajArr.y0 == null) { ajArr.y0 = p.y; ajArr.passos = 0; }
        const alvo = Math.trunc((p.y - ajArr.y0) / (S * 0.8));
        if (alvo > ajArr.passos) { if (ajAplicar('v+')) ajArr.passos++; else ajArr.y0 = p.y - ajArr.passos * S * 0.8; }
        else if (alvo < ajArr.passos) { if (ajAplicar('v-')) ajArr.passos--; else ajArr.y0 = p.y - ajArr.passos * S * 0.8; }
        return;
      }
      if (!op || !ajAplicar(op)) return;
    }
  }
  function scr(e) { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function ptOf(e) { const p = scr(e); return { x: p.x / Z + viewX, y: p.y / Z + viewY }; }
  function startGesture() {
    const [a, b] = [...touches.values()];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    gesture = { d0: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), z0: Z, anchor: { x: mid.x / Z + viewX, y: mid.y / Z + viewY } };
  }
  cv.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try { cv.setPointerCapture(e.pointerId); } catch (_) { /* ok */ }
    touches.set(e.pointerId, scr(e));
    if (touches.size >= 2) {
      // segundo dedo: descarta o traço que tinha começado e vira gesto
      cancelLongPress(); drag = null; kbSel = null;
      if (modoUm && modoUm.ativo) { modoUm.ativo = null; modoUm.usado = true; }
      if (modoUm && modoUm.tipo === 'consumir') modoUm = null;
      current = null; activePointer = null; gestureLock = true;
      if (touches.size === 2) startGesture();
      draw(); return;
    }
    if (gestureLock) return;
    activePointer = e.pointerId;
    if (umDown(e)) return;
    if (ajusteValido()) {
      const h = ajAlcaEm(ptOf(e));
      if (h) { const p0 = ptOf(e); ajArr = { id: e.pointerId, tipo: h.tipo, y0: h.tipo === 'v' ? p0.y : null, passos: 0 }; draw(); return; }
      sairAjuste(); ajArr = { id: e.pointerId, tipo: null }; return; // tocar fora só sai do ajuste (não escreve)
    }
    if (kbOpen) { kbDown(e); return; } // com o teclado aberto o dedo não escreve: aponta e seleciona
    document.body.classList.add('drawing');
    clearTimeout(timer); clearTimeout(settleTimer);
    current = [ptOf(e)]; current._t0 = performance.now();
    cancelLongPress();
    const hit = symbolAt(current[0]);
    const est = estruturaEm(current[0]);
    if (est && (!hit || est.d < distCaixa(current[0], hit.b))) lp = { est: est.n, sx: e.clientX, sy: e.clientY, timer: setTimeout(() => { if (!lp) return; const n = lp.est; lp = null; entrarAjuste(n); }, LONG_MS) };
    else if (hit) lp = { hit, p: current[0], sx: e.clientX, sy: e.clientY, timer: setTimeout(startDrag, LONG_MS) };
    draw();
  });
  cv.addEventListener('pointermove', e => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, scr(e));
    if (gesture && touches.size >= 2) {
      e.preventDefault();
      const [a, b] = [...touches.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      Z = clamp(gesture.z0 * Math.hypot(a.x - b.x, a.y - b.y) / gesture.d0, 0.5, 4);
      viewX = gesture.anchor.x - mid.x / Z; viewY = gesture.anchor.y - mid.y / Z;
      clampView(); draw(); return;
    }
    if (modoUm && e.pointerId === activePointer && umMove(e)) { e.preventDefault(); return; }
    if (ajArr && e.pointerId === ajArr.id) { e.preventDefault(); if (ajArr.tipo && ajusteValido()) ajMover(ptOf(e)); return; }
    if (kbSel && e.pointerId === activePointer) { e.preventDefault(); kbMove(e); return; }
    if (drag && e.pointerId === activePointer) { e.preventDefault(); const p = ptOf(e); drag.x = p.x; drag.y = p.y; draw(); return; }
    if (lp && Math.hypot(e.clientX - lp.sx, e.clientY - lp.sy) > 10) cancelLongPress();
    if (e.pointerId !== activePointer || !current) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ev of (evs.length ? evs : [e])) {
      const p = ptOf(ev), l = current[current.length - 1];
      if (Math.abs(p.x - l.x) + Math.abs(p.y - l.y) >= 1 / Z) current.push(p);
    }
    draw();
  });
  function endStroke(e) {
    touches.delete(e.pointerId);
    if (gestureLock) {
      if (touches.size < 2) gesture = null;
      if (touches.size === 0) {
        gestureLock = false;
        if (pending.length) { clearTimeout(timer); timer = setTimeout(processPending, WAIT_MS); }
        else if (anyFloat()) scheduleSettle();
      }
      return;
    }
    if (e.pointerId !== activePointer) return;
    activePointer = null;
    if (umUp(e)) { draw(); return; }
    if (ajArr && e.pointerId === ajArr.id) { ajArr = null; document.body.classList.remove('drawing'); draw(); return; }
    if (ajuste && !current) { draw(); return; } // soltou o dedo que segurou para entrar no ajuste
    if (kbSel) { kbUp(e); return; }
    cancelLongPress();
    if (drag) { finishDrag(); return; }
    // segurou parado (sem desenhar nada): não é um ponto, a pessoa queria selecionar
    if (current && performance.now() - (current._t0 || 0) > LONG_MS && HandRec.pathLen(current) < 6 / Z) {
      current = null; draw();
      if (pending.length) { clearTimeout(timer); timer = setTimeout(processPending, WAIT_MS); } else if (anyFloat()) scheduleSettle();
      return;
    }
    if (current) {
      if (current.length === 1) current.push({ x: current[0].x + 0.5 / Z, y: current[0].y + 0.5 / Z });
      pending.push(current); current = null;
    }
    clearTimeout(timer);
    timer = setTimeout(processPending, WAIT_MS);
    draw();
  }
  cv.addEventListener('pointerup', endStroke);
  cv.addEventListener('pointercancel', endStroke);

  // ---------------- modo teclado: apontar e selecionar ----------------
  // tocar põe o cursor ali; arrastar seleciona (como selecionar texto, sem copiar/colar);
  // o que for digitado substitui a seleção; dois toques seguidos num número selecionam o número inteiro
  let sel = null, kbSel = null, ultToque = null;
  function todasLinhas() { const out = []; const w = r => { out.push(r); r.items.forEach(it => CalcEditor.rowsOf(it).forEach(w)); }; w(editor.root); return out; }
  // posição de cursor mais perto do ponto (linha + índice)
  function posAt(p) {
    let best = null;
    for (const row of todasLinhas()) {
      const rb = row._box; if (!rb) continue;
      const dy = Math.max(rb.y - p.y, 0, p.y - (rb.y + rb.h));
      const xs = [];
      if (!row.items.length) xs.push({ idx: 0, x: rb.x + rb.w / 2 });
      else {
        row.items.forEach((it, i) => { if (it._box) xs.push({ idx: i, x: it._box.x }); });
        const u = row.items[row.items.length - 1]; if (u._box) xs.push({ idx: row.items.length, x: u._box.x + u._box.w });
      }
      for (const c of xs) {
        // linha "por dentro" (numerador, expoente…) ganha um pouco de preferência quando o dedo está sobre ela
        const d = Math.abs(c.x - p.x) + 2.2 * dy + (dy === 0 ? 0 : 6 / Z);
        if (!best || d < best.d) best = { row, idx: c.idx, d };
      }
    }
    return best || { row: editor.root, idx: editor.root.items.length };
  }
  // caminho da posição até a linha principal: em cada nível, o intervalo que ela ocupa
  function cadeia(pos) {
    const out = [{ row: pos.row, lo: pos.idx, hi: pos.idx }];
    let r = pos.row;
    for (let i = 0; i < 50 && r.parent; i++) { const n = r.parent, pr = n.parentRow; const k = pr.items.indexOf(n); out.push({ row: pr, lo: k, hi: k + 1 }); r = pr; }
    return out;
  }
  function selecaoEntre(A, B) {
    const ca = cadeia(A), cb = cadeia(B);
    for (const ea of ca) {
      const eb = cb.find(x => x.row === ea.row);
      if (eb) { const a = Math.min(ea.lo, eb.lo), b = Math.max(ea.hi, eb.hi); return a < b ? { row: ea.row, a, b } : null; }
    }
    return null;
  }
  function selBox() {
    if (!sel || !kbOpen) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = sel.a; i < sel.b; i++) {
      const b = sel.row.items[i] && sel.row.items[i]._box; if (!b) continue;
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
    return isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }
  function numeroEm(pos) { // o número inteiro (algarismos e vírgula) em volta da posição
    const its = pos.row.items, eh = it => it && it.t === 'ch' && /[0-9,.]/.test(it.c);
    let a = pos.idx, b = pos.idx;
    if (!eh(its[a]) && eh(its[a - 1])) { a--; b--; }
    if (!eh(its[a])) return null;
    while (a > 0 && eh(its[a - 1])) a--;
    while (b < its.length && eh(its[b])) b++;
    return { row: pos.row, a, b };
  }
  function kbDown(e) {
    const p = ptOf(e), pos = posAt(p), agora = performance.now(), sp = scr(e);
    barraCursor = false; clearTimeout(lpTeclado);
    // pegou uma bolinha da seleção?
    const h = sel && alcaEm(sp);
    if (h) {
      kbSel = { alca: h.tipo, sx: sp.x, sy: sp.y, moved: false, fixo: h.tipo === 'e' ? { row: sel.row, idx: sel.b } : { row: sel.row, idx: sel.a } };
      draw(); return;
    }
    // segurar parado: mostra "Colar" no cursor
    lpTeclado = setTimeout(() => { if (kbSel && !kbSel.moved) { kbSel.longo = true; barraCursor = true; try { navigator.vibrate && navigator.vibrate(20); } catch (_) {} draw(); } }, 550);
    kbSel = { anchor: pos, sx: sp.x, sy: sp.y, moved: false };
    // dois toques no mesmo lugar: seleciona o número todo
    if (ultToque && agora - ultToque.t < 350 && Math.hypot(sp.x - ultToque.x, sp.y - ultToque.y) < 24) {
      const nm = numeroEm(pos);
      if (nm) { sel = nm; editor.setCursorIn(nm.row, nm.b); kbSel.duplo = true; ultToque = null; caretOn = true; relayout(); draw(); return; }
    }
    sel = null;
    editor.setCursorIn(pos.row, pos.idx);
    caretOn = true; relayout(); draw();
  }
  function kbMove(e) {
    const sp = scr(e);
    if (!kbSel.moved && Math.hypot(sp.x - kbSel.sx, sp.y - kbSel.sy) < 8) return;
    kbSel.moved = true; clearTimeout(lpTeclado);
    if (kbSel.alca === 'e' || kbSel.alca === 'd') {
      // puxando uma ponta: a outra fica parada
      const pos = posAt(ptOf(e)), ns = selecaoEntre(kbSel.fixo, pos);
      if (ns) { sel = ns; editor.setCursorIn(ns.row, kbSel.alca === 'd' ? ns.b : ns.a); }
      draw(); return;
    }
    if (kbSel.alca) return;
    const pos = posAt(ptOf(e));
    const ns = selecaoEntre(kbSel.anchor, pos);
    sel = ns;
    if (ns) editor.setCursorIn(ns.row, pos.idx >= kbSel.anchor.idx || pos.row !== kbSel.anchor.row ? ns.b : ns.a);
    else editor.setCursorIn(pos.row, pos.idx);
    // não mexe no layout durante o arraste (o cursor muda de linha e a conta "pularia")
    draw();
  }
  function kbUp(e) {
    const k = kbSel; kbSel = null; clearTimeout(lpTeclado);
    if (k.alca === 'c' || k.alca === 'b') {
      const n = k.alca === 'c' ? nivelAcima() : nivelAbaixo();
      if (n) { sel = n; editor.setCursorIn(n.row, n.b); }
      relayout(); draw(); return;
    }
    if (k.alca) { relayout(); draw(); return; }
    if (k.longo) { draw(); return; }
    if (!k.moved && !k.duplo) { const sp = scr(e); ultToque = { t: performance.now(), x: sp.x, y: sp.y }; }
    relayout(); draw();
  }
  // ---- bolinhas da seleção ----
  // onde dá para ir subindo/descendo de nível a partir da seleção atual
  // cima/baixo ACRESCENTAM: no denominador, "cima" junta o numerador (vira a fração inteira);
  // no numerador, "baixo" junta o denominador. Só aparecem quando há o que juntar.
  function fracaoInteira() {
    const n = sel.row.parent, pr = n.parentRow, k = pr.items.indexOf(n);
    return { row: pr, a: k, b: k + 1 };
  }
  function nivelAcima() {
    if (!sel) return null;
    const n = sel.row.parent;
    return n && n.t === 'frac' && sel.row === n.den && n.num.items.length ? fracaoInteira() : null;
  }
  function nivelAbaixo() {
    if (!sel) return null;
    const n = sel.row.parent;
    return n && n.t === 'frac' && sel.row === n.num && n.den.items.length ? fracaoInteira() : null;
  }
  function alcas() {
    const sb = selBox(); if (!sb) return [];
    const cy = sb.y + sb.h / 2, cx = sb.x + sb.w / 2, out = [];
    out.push({ tipo: 'e', x: sb.x - 3 - 11 / Z, y: cy }, { tipo: 'd', x: sb.x + sb.w + 3 + 11 / Z, y: cy });
    // cima/baixo ficam fora da conta inteira (no meio de uma fração cobririam o denominador)
    const rb = editor.root._box || sb;
    const topo = Math.min(sb.y, rb.y), fundo = Math.max(sb.y + sb.h, rb.y + rb.h);
    if (nivelAcima()) out.push({ tipo: 'c', x: cx, y: topo - 6 - 13 / Z });
    if (nivelAbaixo()) out.push({ tipo: 'b', x: cx, y: fundo + 6 + 13 / Z });
    return out;
  }
  function alcaEm(sp) { // bolinha perto do dedo (em pixels da tela)
    let best = null, md = 26;
    for (const h of alcas()) { const d = Math.hypot((h.x - viewX) * Z - sp.x, (h.y - viewY) * Z - sp.y); if (d < md) { md = d; best = h; } }
    return best;
  }

  // ---- barra copiar / recortar / colar ----
  const aviso = (t, k) => { try { if (window.CalcHist && window.CalcHist.aviso) window.CalcHist.aviso(t, k); } catch (_) { /* aviso não pode travar a edição */ } };
  const barra = document.getElementById('selBar');
  let barraCursor = false, lpTeclado = null, clip = null;
  function posicionarBarra(sb) {
    if (!barra) return;
    const mostrar = kbOpen && !kbSel && ((sel && sb) || barraCursor);
    barra.hidden = !mostrar;
    if (!mostrar) return;
    barra.querySelectorAll('[data-sel]').forEach(b => { b.hidden = !sel && b.dataset.sel !== 'colar' && b.dataset.sel !== 'tudo'; });
    let box = sb;
    if (!box && L.caret) box = { x: L.caret.x, y: L.caret.top, w: 0, h: L.caret.bot - L.caret.top };
    if (!box) { barra.hidden = true; return; }
    const r = cv.getBoundingClientRect();
    const bw = barra.offsetWidth || 240, bh = barra.offsetHeight || 44;
    let x = r.left + (box.x + box.w / 2 - viewX) * Z - bw / 2;
    // acima da conta inteira (e da bolinha de cima), para não cobrir nada
    const rb = editor.root._box || box;
    const topo = Math.min(box.y, rb.y), fundo = Math.max(box.y + box.h, rb.y + rb.h);
    let y = r.top + (topo - viewY) * Z - bh - 40;
    if (y < r.top + 4) y = r.top + (fundo - viewY) * Z + 40; // sem espaço em cima: vai para baixo
    x = Math.max(r.left + 6, Math.min(r.right - bw - 6, x));
    barra.style.left = x + 'px'; barra.style.top = y + 'px';
  }
  function textoDe(items) {
    return items.map(it => it.t === 'ch' ? it.c
      : it.t === 'frac' ? '(' + textoDe(it.num.items) + ')/(' + textoDe(it.den.items) + ')'
      : it.t === 'sqrt' ? (it.idx && it.idx.items.length ? '(' + textoDe(it.idx.items) + ')' : '') + '√(' + textoDe(it.body.items) + ')'
      : '^(' + textoDe(it.body.items) + ')').join('');
  }
  function copiarSel() {
    if (!sel) return false;
    const pedaco = sel.row.items.slice(sel.a, sel.b);
    clip = { dados: CalcEditor.serialize({ items: pedaco }), texto: textoDe(pedaco) };
    try { if (navigator.clipboard) navigator.clipboard.writeText(clip.texto).catch(() => {}); } catch (_) { /* só a cópia interna */ }
    return true;
  }
  // texto de fora (outro app) → teclas da calculadora
  function teclasDoTexto(t) {
    const out = [];
    for (const ch of String(t)) {
      if (/[0-9,.()%=+]/.test(ch)) out.push(ch);
      else if (ch === '-' || ch === '−' || ch === '–') out.push('-');
      else if (ch === '*' || ch === '×' || ch === '·') out.push('×');
      else if (ch === '/' || ch === '÷' || ch === ':') out.push('÷');
      else if (ch === 'x' || ch === 'X') out.push('x');
    }
    return out;
  }
  async function colar() {
    let externo = null;
    try { if (navigator.clipboard && navigator.clipboard.readText) externo = await navigator.clipboard.readText(); } catch (_) { externo = null; }
    // o que foi copiado aqui mesmo entra com frações e raízes; texto de outro lugar entra tecla por tecla
    const usarInterno = clip && (externo == null || externo === '' || externo === clip.texto);
    const teclas = usarInterno ? null : teclasDoTexto(externo || '');
    if (!usarInterno && !teclas.length) { aviso('Nada para colar', 'err'); return; }
    snapshot();
    apagarSelecao();
    if (usarInterno) {
      const r = CalcEditor.deserialize(clip.dados);
      const c = editor.cur;
      r.items.forEach((it, i) => editor.insertAt(c.row, c.idx + i, it));
      editor.setCursorIn(c.row, c.idx + r.items.length);
    } else teclas.forEach(k => editor.key(k));
    barraCursor = false; caretOn = true;
    afterChange(true);
  }
  if (barra) {
    barra.addEventListener('pointerdown', e => e.preventDefault()); // não tira o foco nem vira toque na folha
    barra.addEventListener('click', async e => {
      const b = e.target.closest('[data-sel]'); if (!b) return;
      const a = b.dataset.sel;
      if (a === 'copiar') { if (copiarSel()) aviso('Copiado'); sel = null; barraCursor = false; draw(); }
      else if (a === 'recortar') { if (copiarSel()) { snapshot(); apagarSelecao(); barraCursor = false; afterChange(true); aviso('Recortado'); } }
      else if (a === 'colar') await colar();
      else if (a === 'tudo') { const R = editor.root; if (R.items.length) { sel = { row: R, a: 0, b: R.items.length }; editor.setCursorIn(R, R.items.length); } barraCursor = false; draw(); }
    });
  }

  // apaga o que está selecionado; devolve true se havia seleção
  function apagarSelecao() {
    if (!sel) return false;
    const { row, a, b } = sel; sel = null;
    row.items.splice(a, b - a);
    editor.setCursorIn(row, a);
    return true;
  }

  // ---------------- agrupamento dos traços ----------------
  function strokesClose(a, b, pad) {
    return !(a.x > b.x + b.w + pad || b.x > a.x + a.w + pad || a.y > b.y + b.h + pad || b.y > a.y + a.h + pad);
  }
  function shouldMerge(sa, sb, rh) {
    const A = bboxOf(sa), B = bboxOf(sb);
    const one = arr => arr.length === 1 ? arr[0] : null;
    const la = one(sa), lb = one(sb);
    const hA = la && HandRec.isHLine(la, rh), hB = lb && HandRec.isHLine(lb, rh);
    // "miúdo" é relativo: num expoente pequeno, um tracinho não é ponto
    const tinyA = Math.max(A.w, A.h) < 0.26 * Math.max(0.5 * rh, Math.min(rh, Math.max(B.w, B.h)));
    const tinyB = Math.max(B.w, B.h) < 0.26 * Math.max(0.5 * rh, Math.min(rh, Math.max(A.w, A.h)));
    const radA = la && HandRec.radicalInfo(la), radB = lb && HandRec.radicalInfo(lb);
    if ((radA && radA.bar > 0.3 * A.h) || (radB && radB.bar > 0.3 * B.h)) return false;
    if (hA && hB) { // "="
      const r = A.w / (B.w || 1), gap = Math.abs(cyOf(A) - cyOf(B));
      const xin = (cx(A) > B.x - 0.2 * B.w && cx(A) < B.x + 1.2 * B.w) || (cx(B) > A.x - 0.2 * A.w && cx(B) < A.x + 1.2 * A.w);
      return r > 0.45 && r < 2.2 && xin && gap < 0.75 * Math.max(A.w, B.w) && gap < 0.7 * rh;
    }
    if ((hA && tinyB) || (hB && tinyA)) { // "÷"
      const Lb = hA ? A : B, D = hA ? B : A;
      return cx(D) > Lb.x && cx(D) < Lb.x + Lb.w && Math.abs(cyOf(D) - cyOf(Lb)) < Math.min(0.6 * Lb.w, 0.5 * rh);
    }
    if (la && lb) { // "%": bolinhas nas pontas do traço inclinado
      const slA = HandRec.isLine(la, rh) && !hA, slB = HandRec.isLine(lb, rh) && !hB;
      const loop = (st, bb) => Math.hypot(st[0].x - st[st.length - 1].x, st[0].y - st[st.length - 1].y) < 0.35 * Math.max(bb.w, bb.h);
      if ((slA && loop(lb, B) && Math.max(B.w, B.h) < 0.6 * A.h) || (slB && loop(la, A) && Math.max(A.w, A.h) < 0.6 * B.h)) {
        if (strokesClose(A, B, 0.15 * rh)) return true;
      }
    }
    if (tinyA && tinyB) return Math.abs(cx(A) - cx(B)) < 0.15 * rh && Math.abs(cyOf(A) - cyOf(B)) < 0.45 * rh;
    if (tinyA || tinyB) return false;
    if (!strokesClose(A, B, 4)) return false;
    if (hA || hB) { // linha com outro traço: cruza (+, 4, 7 cortado) ou é a tampa do 5
      const Lb = hA ? A : B, O = hA ? B : A;
      const ly = cyOf(Lb);
      const crosses = ly > O.y + 0.15 * O.h && ly < O.y + 0.85 * O.h && cx(O) > Lb.x - 0.1 * Lb.w && cx(O) < Lb.x + 1.1 * Lb.w;
      if (crosses) return true;
      // base do "1": tracinho encostado no pé do traço vertical
      if (Math.abs(ly - (O.y + O.h)) < 0.15 * O.h + 4 && cx(O) > Lb.x && cx(O) < Lb.x + Lb.w && Lb.w < 0.9 * O.h && O.h > 1.6 * O.w) return true;
      return Lb.w <= 1.35 * O.w && Math.abs(Lb.x - O.x) < 0.35 * O.w && ly < O.y + 0.2 * O.h && Lb.w > 0.25 * O.w;
    }
    const ov = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
    const narrow = A.w < B.w ? A : B, wide = narrow === A ? B : A;
    const centerIn = cx(narrow) > wide.x + 0.04 * wide.w && cx(narrow) < wide.x + 0.96 * wide.w;
    return centerIn || ov > 0.35 * Math.max(4, narrow.w);
  }
  function groupStrokes(strokes, rh) {
    const n = strokes.length, par = strokes.map((_, i) => i);
    const find = i => (par[i] === i ? i : (par[i] = find(par[i])));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (find(i) !== find(j) && shouldMerge([strokes[i]], [strokes[j]], rh)) par[find(j)] = find(i);
    }
    let groups = Object.values(strokes.reduce((g, s, i) => { const r = find(i); (g[r] = g[r] || []).push(s); return g; }, {}));
    // "x" cursivo feito com dois arcos de costas: ")("
    for (let i = 0; i < groups.length; i++) for (let j = 0; j < groups.length; j++) {
      if (i === j || groups[i].length !== 1 || groups[j].length !== 1) continue;
      const A = bboxOf(groups[i]), B = bboxOf(groups[j]);
      if (B.x < A.x || A.h > 0.85 * rh || B.h > 0.85 * rh || A.h < 0.25 * rh) continue;
      const r = A.h / (B.h || 1);
      if (r < 0.7 || r > 1.4 || B.x - (A.x + A.w) > 0.35 * Math.max(A.h, B.h) || Math.abs(cyOf(A) - cyOf(B)) > 0.3 * A.h) continue;
      if (HandRec.classify(groups[i], { refH: rh }).cls === ')' && HandRec.classify(groups[j], { refH: rh }).cls === '(') {
        groups[i] = groups[i].concat(groups[j]); groups.splice(j, 1); i = -1; break;
      }
    }
    // grupos encostados: a rede decide se formam um símbolo só (ex.: 4 com a perna encostada)
    let changed = true;
    while (changed && groups.length > 1) {
      changed = false;
      for (let i = 0; i < groups.length && !changed; i++) for (let j = i + 1; j < groups.length && !changed; j++) {
        const A = bboxOf(groups[i]), B = bboxOf(groups[j]);
        const capLike = (g, O) => g.length === 1 && HandRec.isHLine(g[0], rh) && bboxOf(g).y < O.y + 0.25 * O.h && bboxOf(g).y > O.y - 0.3 * O.h;
        const pad = (capLike(groups[i], B) || capLike(groups[j], A)) ? 0.25 * rh : 0.06 * rh;
        if (!strokesClose(A, B, pad)) continue;
        if (Math.max(A.w, A.h) < 0.26 * rh || Math.max(B.w, B.h) < 0.26 * rh) continue;
        // só junta se um estiver por cima do outro (não basta encostar: "2" encostado no "+" não é "4")
        const ovx = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
        // perna do 4: um traço vertical encostado na lateral do outro pedaço
        const stem = (g, Bx, O) => g.length === 1 && HandRec.isVLine(g[0], rh) && Bx.x > O.x - 0.15 * rh && Bx.x < O.x + O.w + 0.15 * rh &&
          (Math.min(Bx.y + Bx.h, O.y + O.h) - Math.max(Bx.y, O.y)) > 0.5 * Math.min(Bx.h, O.h);
        const isStem = stem(groups[i], A, B) || stem(groups[j], B, A);
        if (ovx < 0.3 * Math.max(4, Math.min(A.w, B.w)) && !isStem) continue;
        const CB = bboxOf(groups[i].concat(groups[j]));
        if (CB.w > 1.15 * CB.h) continue;
        const comb = groups[i].concat(groups[j]);
        const rc = HandRec.classify(comb, { refH: rh });
        if (!/[0-9+%x]/.test(rc.cls) || rc.conf < (isStem && ovx < 0 ? 0.9 : 0.85)) continue;
        const ra = HandRec.classify(groups[i], { refH: rh }), rb = HandRec.classify(groups[j], { refH: rh });
        if (rc.conf >= Math.min(ra.conf, rb.conf)) { groups[i] = comb; groups.splice(j, 1); changed = true; }
      }
    }
    return groups;
  }
  function openParens() { let k = 0; forEachNode(editor.root, n => { if (n.t === 'ch') { if (n.c === '(') k++; else if (n.c === ')') k--; } }); return k; }
  function classifyGroup(strokes, rh) {
    const r = HandRec.classify(strokes, { refH: rh, expectClose: openParens() > 0 });
    return { cls: r.cls, conf: r.conf == null ? 1 : r.conf };
  }

  // ---------------- apagar (rabisco / risco) ----------------
  function boxPoints(s) { const a = []; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) a.push({ x: s.x + s.w * i / 4, y: s.y + Math.max(s.h, 2) * j / 4 - (s.h < 2 ? 1 : 0) }); return a; }
  function scribbleHits(st) {
    const b = bboxOf([st]); const pad = 6;
    const inB = p => p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;
    return L.symbols.filter(s => { const pts = boxPoints(s); return pts.filter(inB).length / pts.length >= 0.4; }).map(s => s.node);
  }
  function strikeHits(st) {
    const li = HandRec.lineInfo(st);
    if (li.ang > 25) return [];
    const b = bboxOf([st]); const a = st[0], z = st[st.length - 1];
    const yAt = x => a.y + (z.y - a.y) * ((x - a.x) / ((z.x - a.x) || 1));
    return L.symbols.filter(s => {
      if (s.cls === '-' || s.cls === '=' || s.cls === '√' || s.cls === '.' || s.cls === ',' || s.cls === '·') return false;
      const X = cx(s);
      if (X < b.x || X > b.x + b.w) return false;
      const cover = Math.min(b.x + b.w, s.x + s.w) - Math.max(b.x, s.x);
      if (cover < 0.6 * s.w) return false;
      const y = yAt(X);
      return y > s.y + 0.22 * s.h && y < s.y + 0.78 * s.h;
    }).map(s => s.node);
  }
  function deleteNodes(nodes) {
    const uniq = [...new Set(nodes)].filter(Boolean);
    uniq.filter(n => n.t === 'ch').forEach(n => editor.removeNode(n));
    uniq.filter(n => n.t !== 'ch').forEach(n => editor.removeNode(n));
  }

  // ---------------- inserir símbolo escrito na árvore ----------------
  const isOperandEnd = n => n && (n.t === 'frac' || n.t === 'sqrt' || (n.t === 'ch' && /[0-9x)%]/.test(n.c)));
  function boxOf(n) {
    if (n.t === 'sup' && n.body.items.length) {
      const bs = n.body.items.map(boxOf);
      const x0 = Math.min(...bs.map(b => b.x)), y0 = Math.min(...bs.map(b => b.y));
      const x1 = Math.max(...bs.map(b => b.x + b.w)), y1 = Math.max(...bs.map(b => b.y + b.h));
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    return n._box || { x: 0, y: 0, w: 0, h: 0 };
  }
  function regionFor(pt, R) {
    const s = S;
    const uh = userH();
    let best = null;
    const consider = (row, area) => { if (!best || area < best.area) best = { row, area }; };
    const isParen = R && (R.cls === '(' || R.cls === ')');
    for (const h of L.holes) {
      if (isParen && R.h > 1.6 * h.h) continue;
      const p = 0.35 * s;
      if (pt.x > h.x - p && pt.x < h.x + h.w + p && pt.y > h.y - p && pt.y < h.y + h.h + p) consider(h.row, h.w * h.h * 0.5);
    }
    forEachNode(editor.root, n => {
      const b = n._box; if (!b) return;
      // parêntese do tamanho da fração (ou maior) fica do lado de fora dela
      if (isParen && n.t === 'frac' && R.h >= 0.7 * b.h) return;
      if (n.t === 'frac') {
        const nb = n.num._box, db = n.den._box;
        const areaN = (b.w + 0.3 * s) * (n._barY - b.y + 0.6 * s), areaD = (b.w + 0.3 * s) * (b.y + b.h - n._barY + 0.6 * s);
        if (R) {
          // escrito embaixo (ou em cima) do traço, mesmo fora do centro: é o denominador (ou numerador)
          const isOp = /[+\-×÷=%:·/]/.test(R.cls);
          // não precisa estar certinho embaixo: vale até um "número de distância" para os lados.
          // Se o denominador (ou numerador) ainda está vazio esperando o número, vale QUALQUER coisa escrita
          // embaixo (ou em cima) do traço, mesmo bem longe da caixinha.
          const by = n._barY;
          const denWaiting = !n.den.items.length || editor.cur.row === n.den;
          const numWaiting = !n.num.items.length || editor.cur.row === n.num;
          const tolD = isOp ? 0.1 * s : (denWaiting ? Math.max(2.5 * uh, 2 * s) : Math.max(1.0 * uh, 0.8 * s));
          const tolN = isOp ? 0.1 * s : (numWaiting ? Math.max(2.5 * uh, 2 * s) : Math.max(1.0 * uh, 0.8 * s));
          const ovWith = t => Math.min(R.x + R.w, b.x + b.w + t) - Math.max(R.x, b.x - t);
          const okX = t => isOp ? (cx(R) > b.x - t && cx(R) < b.x + b.w + t) : ovWith(t) > 0;
          const reachD = denWaiting ? 4 * uh : 1.4 * uh, reachN = numWaiting ? 4 * uh : 1.4 * uh;
          if (okX(tolD) && cyOf(R) > by + 0.05 * s && R.y > by - 0.3 * R.h && R.y < (db ? db.y + db.h : by) + reachD) consider(n.den, areaD * (denWaiting ? 0.5 : 1));
          else if (okX(tolN) && cyOf(R) < by - 0.05 * s && R.y + R.h < by + 0.1 * s && R.y + R.h > (nb ? nb.y : by) - reachN) consider(n.num, areaN * (numWaiting ? 0.5 : 1));
          return;
        }
        const x0 = b.x - 0.15 * s, x1 = b.x + b.w + 0.15 * s;
        if (pt.x < x0 || pt.x > x1) return;
        if (pt.y < n._barY && pt.y > (nb ? nb.y : b.y) - 0.3 * s) consider(n.num, areaN);
        if (pt.y > n._barY && pt.y < (db ? db.y + db.h : b.y + b.h) + 0.3 * s) consider(n.den, areaD);
      } else if (n.t === 'sqrt') {
        const rad = L.symbols.find(q => q.node === n && q.cls === '√'); if (!rad) return;
        // parêntese: fica dentro da raiz se foi escrito debaixo do "telhado" dela; fora se passou da ponta ou é maior que ela
        if (isParen && (R.h > 1.15 * rad.h || (R.cls === ')' && cx(R) > rad.x + rad.w - 0.2 * s) || (R.cls === '(' && cx(R) < rad.x + 0.45 * s))) return;
        const x0 = rad.x + 0.45 * s, x1 = rad.x + rad.w + 0.2 * s, y0 = rad.y - 0.3 * s, y1 = rad.y + rad.h + 0.3 * s;
        if (pt.x > x0 && pt.x < x1 && pt.y > y0 && pt.y < y1) consider(n.body, (x1 - x0) * (y1 - y0));
      }
    });
    return best ? best.row : editor.root;
  }
  function indexByX(row, x) {
    let i = 0;
    for (const it of row.items) { const b = boxOf(it); if (b.x + b.w / 2 < x) i++; else break; }
    return i;
  }
  // caixa de referência do "número base" (o x minúsculo conta com a altura de um dígito)
  function effBox(n) {
    const b = boxOf(n);
    if (n.t === 'ch' && n.c === 'x' && !n._float) { const dh = 0.72 * (b.s || S); if (b.h < dh) return { x: b.x, y: b.y + b.h - dh, w: b.w, h: dh }; }
    return b;
  }
  function raisedOver(R, B, uh) {
    if (!B) return false;
    return (R.y + R.h) < B.y + 0.5 * B.h - 0.08 * uh && cyOf(R) < B.y + 0.2 * B.h &&
      cyOf(R) > B.y - 1.6 * Math.max(B.h, uh) && R.x > B.x + 0.25 * B.w && R.x < B.x + B.w + 1.6 * uh &&
      R.h < 0.85 * uh;
  }
  function setBox(node, R) {
    node._box = { x: R.x, y: R.y, w: Math.max(R.w, 2), h: Math.max(R.h, 2) };
    if (node.t === 'ch') { node._raw = Object.assign({}, node._box); node._float = true; }
  }

  function minusNodes() { return allNodes().filter(n => n.t === 'ch' && n.c === '-' && (n._sym || n._raw)); }
  // caixa que a pessoa está vendo (flutuando onde escreveu, ou já alinhada)
  function visBox(n) {
    if (n._float && n._raw) { const r = n._raw; return n.c === '-' ? { x: r.x, y: r.y + r.h / 2 - 1, w: r.w, h: 2 } : r; }
    return n._sym || n._box;
  }

  // tenta transformar "−" em fração quando algo é escrito em cima ou embaixo dele
  function minusToFraction(R) {
    for (const m of minusNodes()) {
      const b = visBox(m), mcy = cyOf(b);
      const justDrawn = recent && recent.node === m; // traço acabou de ser feito: aceita o número bem mais longe
      const tol = justDrawn ? Math.max(2.5 * userH(), 2 * S) : Math.max(0.3 * S, 0.25 * b.w);
      if (cx(R) < b.x - tol || cx(R) > b.x + b.w + tol) continue;
      const uh = userH();
      const reach = justDrawn ? 4 * uh : 2.4 * uh;
      const above = (R.y + R.h) < mcy - 0.04 * S && cyOf(R) < mcy - 0.3 * S && cyOf(R) > mcy - reach;
      const below = R.y > mcy - 0.3 * R.h && cyOf(R) > mcy + 0.3 * S && cyOf(R) < mcy + reach;
      if (!above && !below) continue;
      const row = m.parentRow, i = row.items.indexOf(m);
      const f = { t: 'frac' }; f.num = CalcEditor.newRow(f); f.den = CalcEditor.newRow(f);
      row.items.splice(i, 1); editor.insertAt(row, i, f);
      return { frac: f, row: above ? f.num : f.den, other: above ? f.den : f.num };
    }
    return null;
  }
  // traço horizontal embaixo (ou em cima) de números já escritos = barra de fração
  function barToFraction(R) {
    const uh = userH();
    const x0 = R.x - 0.2 * S, x1 = R.x + R.w + 0.2 * S, by = cyOf(R);
    // está na "coluna" do traço se boa parte dele fica sobre o traço (não precisa estar centralizado)
    const inCol = b => { const ov = Math.min(b.x + b.w, x1) - Math.max(b.x, x0); return ov >= 0.4 * Math.max(b.w, 2) || (cx(b) > x0 && cx(b) < x1); };
    const inSup = n => { let r = n.parentRow; while (r && r.parent) { if (r.parent.t === 'sup') return true; r = r.parent.parentRow; } return false; };
    const rowBase = n => { const rb = n.parentRow && n.parentRow._box; return rb ? rb.base : (n._box.y + n._box.h); };
    const cands = allNodes().filter(n => n._box && n.t !== 'sup' && !inSup(n) && inCol(n._box) &&
      (n._float ? by > n._box.y + 0.85 * n._box.h : true) && (by > rowBase(n) - 0.12 * (n._box.s || S) || by < n._box.y + 0.12 * (n._box.s || S)));
    const tryDir = dir => {
      const near = cands.filter(n => dir < 0 ? (n._box.y + n._box.h <= by + 0.15 * S && by - (n._box.y + n._box.h) < 1.2 * uh)
        : (n._box.y >= by - 0.15 * S && n._box.y - by < 1.2 * uh));
      if (!near.length) return null;
      near.sort((a, b) => dir < 0 ? (by - a._box.y - a._box.h) - (by - b._box.y - b._box.h) : (a._box.y - by) - (b._box.y - by));
      const row = near[0].parentRow;
      const inRun = it => { const b = boxOf(it); return inCol(b) && (dir < 0 ? b.y + b.h <= by + 0.15 * S : b.y >= by - 0.15 * S); };
      let i0 = row.items.indexOf(near[0]), i1 = i0;
      while (i0 > 0 && inRun(row.items[i0 - 1])) i0--;
      while (i1 < row.items.length - 1 && inRun(row.items[i1 + 1])) i1++;
      if (row.items.slice(i0, i1 + 1).some(it => it.t === 'ch' && it.c === '=')) return null;
      const run = row.items.splice(i0, i1 - i0 + 1);
      const f = { t: 'frac' }; f.num = CalcEditor.newRow(f); f.den = CalcEditor.newRow(f);
      const target = dir < 0 ? f.num : f.den;
      run.forEach(it => { it.parentRow = target; target.items.push(it); });
      editor.insertAt(row, i0, f);
      editor.setCursorIn(dir < 0 ? f.den : f.num, 0);
      return f;
    };
    return tryDir(-1) || tryDir(1);
  }
  function hlineSpecial(R) {
    // segunda linha do "=" desenhada devagar
    for (const m of minusNodes()) {
      const b = visBox(m);
      const ov = Math.min(b.x + b.w, R.x + R.w) - Math.max(b.x, R.x);
      const dy = Math.abs(cyOf(R) - cyOf(b));
      if (ov > 0.4 * Math.min(b.w, R.w) && dy > 0.06 * S && dy < Math.max(0.75 * S, 0.5 * userH())) { m.c = '='; m._t = performance.now(); return { node: m }; }
    }
    // barra de uma raiz já existente
    for (const n of allNodes()) {
      if (n.t !== 'sqrt') continue;
      const rad = L.symbols.find(q => q.node === n && q.cls === '√'); if (!rad) continue;
      if (Math.abs(cyOf(R) - rad.y) < 0.3 * rad.h && R.x > rad.x + 0.3 * S && R.x < rad.x + rad.w + 0.5 * S) return { node: n, absorbed: true };
    }
    const f = barToFraction(R);
    if (f) { f._t = performance.now(); return { node: f, structural: true }; }
    return null;
  }

  function insertRaw(R, drop) {
    const now = performance.now();
    const uh = userH();
    if (R.cls === '-') {
      const sp = hlineSpecial(R);
      if (sp) return sp;
    }
    // índice da raiz (raiz cúbica etc.): número escrito no "bico" da raiz, no alto à esquerda
    if (/[0-9x]/.test(R.cls)) {
      for (const n of allNodes()) {
        if (n.t !== 'sqrt') continue;
        const rad = L.symbols.find(q => q.node === n && q.cls === '√'); if (!rad) continue;
        const bodyX = rad.x + 0.6 * (rad.node._box ? rad.node._box.s || S : S);
        if (cx(R) > rad.x - 0.9 * uh && cx(R) < bodyX && R.x < bodyX && R.y + R.h < rad.y + 0.62 * rad.h && cyOf(R) > rad.y - 1.2 * uh) {
          if (!n.idx) { n.idx = CalcEditor.newRow(n); }
          const node = { t: 'ch', c: R.cls, _t: now };
          editor.insertAt(n.idx, n.idx.items.length, node); setBox(node, R);
          editor.setCursorIn(n.body, n.body.items.length);
          return { node, structural: true };
        }
      }
    }
    // expoente: pequeno e no alto à direita de um número, de um ")" ou de um x — vale em qualquer nível da conta
    if (/[0-9x(]/.test(R.cls)) {
      let best = null;
      for (const n of allNodes()) {
        if (n.t !== 'ch' || !/[0-9x)]/.test(n.c)) continue;
        const B = effBox(n);
        const right = B.x + B.w;
        if (right < R.x - 0.6 * uh || right > R.x + 0.5 * R.w) continue;
        if (!raisedOver(R, B, uh)) continue;
        if (!best || right > best.right) best = { n, right };
      }
      if (best) {
        const n = best.n, r = n.parentRow, i = r.items.indexOf(n);
        // não confundir com o próximo dígito do mesmo número já existente
        const nxt = r.items[i + 1];
        const node = { t: 'ch', c: R.cls, _t: now };
        if (nxt && nxt.t === 'sup') editor.insertAt(nxt.body, nxt.body.items.length, node);
        else if (!nxt || !(nxt.t === 'ch' && /[0-9]/.test(nxt.c))) {
          const sp = { t: 'sup', _t: now }; sp.body = CalcEditor.newRow(sp);
          editor.insertAt(r, i + 1, sp); editor.insertAt(sp.body, 0, node); setBox(sp, R);
        } else best = null;
        if (best) { setBox(node, R); editor.setCursorAfter(node); return { node }; }
      }
    }
    if (R.cls !== '-' && R.cls !== '√') {
      const mf = minusToFraction(R);
      if (mf) {
        const node = { t: 'ch', c: R.cls, _t: now };
        editor.insertAt(mf.row, 0, node); setBox(node, R);
        editor.setCursorAfter(node);
        return { node };
      }
    }
    // linha onde o símbolo cai (principal, numerador, denominador, raiz...)
    const anchor = R.cls === '√' ? { x: R.x + 0.15 * R.w, y: R.y + 0.7 * R.h } : { x: cx(R), y: cyOf(R) };
    let row = regionFor(anchor, (R.cls === '√' || drop) ? null : R); // ao soltar um símbolo arrastado vale o ponto exato
    let idx = indexByX(row, R.cls === '√' ? R.x : cx(R));
    if (R.cls === '√') {
      // conteúdo que ficou debaixo da raiz entra nela — procura do nível de fora para dentro
      // (assim uma raiz grande pega a fração inteira, e uma raiz pequena dentro do denominador pega só o denominador)
      const x0 = R.x + Math.min(0.4 * R.h, 0.5 * R.w), x1 = R.x + R.w + 0.3 * S;
      const inside = it => {
        const b = boxOf(it);
        const ov = Math.min(b.x + b.w, x1) - Math.max(b.x, x0);
        return ov >= 0.5 * Math.max(b.w, 2) && cyOf(b) > R.y - 0.2 * R.h && cyOf(b) < R.y + R.h * 1.15 && b.y > R.y - 0.35 * R.h && b.y + b.h < R.y + R.h * 1.35;
      };
      const findRun = r => {
        const hits = r.items.map((it, i) => inside(it) ? i : -1).filter(i => i >= 0);
        if (hits.length) {
          let i0 = hits[0], i1 = hits[0];
          while (i1 + 1 < r.items.length && inside(r.items[i1 + 1])) i1++;
          return { row: r, i0, i1: i1 + 1 };
        }
        for (const it of r.items) for (const sub of CalcEditor.rowsOf(it)) { const f = findRun(sub); if (f) return f; }
        return null;
      };
      const fr = findRun(editor.root);
      const node = { t: 'sqrt', idx: null, _t: now }; node.body = CalcEditor.newRow(node);
      // número pequeno logo antes, no alto à esquerda da raiz = índice (escrito antes da raiz)
      const takeIdx = (r, i) => {
        const p = r.items[i - 1];
        if (!p || p.t !== 'ch' || !/[0-9x]/.test(p.c)) return;
        const b = boxOf(p);
        if (b.x + b.w < R.x + 0.45 * R.w && b.x + b.w > R.x - 0.6 * uh && b.y + b.h < R.y + 0.62 * R.h && b.h < 0.75 * R.h) {
          r.items.splice(i - 1, 1); node.idx = CalcEditor.newRow(node); p.parentRow = node.idx; node.idx.items.push(p);
          return true;
        }
      };
      if (fr) {
        const run = fr.row.items.splice(fr.i0, fr.i1 - fr.i0);
        run.forEach(it => { it.parentRow = node.body; node.body.items.push(it); });
        const at = takeIdx(fr.row, fr.i0) ? fr.i0 - 1 : fr.i0;
        editor.insertAt(fr.row, at, node); setBox(node, R);
        editor.setCursorAfter(node);
      } else {
        const at = takeIdx(row, idx) ? idx - 1 : idx;
        editor.insertAt(row, at, node); setBox(node, R);
        editor.setCursorIn(node.body, 0);
      }
      return { node, structural: true };
    }
    // ponto no meio da altura = multiplicação
    let c = R.cls;
    const prev = row.items[idx - 1];
    // vírgula: risquinho curto, embaixo, logo depois de um número (o reconhecedor vê "1", "/" ou ")")
    if (/^[1\/()|]$/.test(c) && prev && prev.t === 'ch' && /[0-9]/.test(prev.c)) {
      const b = boxOf(prev);
      const baixo = R.y > b.y + 0.42 * b.h && R.y + R.h > b.y + 0.78 * b.h;
      const curto = R.h < 0.62 * b.h && R.w < 0.6 * b.h;
      const perto = R.x - (b.x + b.w) < 0.9 * b.h;
      if (baixo && curto && perto) c = ',';
    }
    if ((c === '.' || c === ',') && prev && prev.t === 'ch' && /[0-9x)]/.test(prev.c)) {
      const b = boxOf(prev); const rel = (cyOf(R) - b.y) / (b.h || 1);
      if (rel > 0.22 && rel < 0.7) c = '·';
    }
    const node = { t: 'ch', c, _t: now };
    // expoente: menor e mais alto, logo depois de um número
    let base = prev, supNode = null;
    if (prev && prev.t === 'sup') { supNode = prev; base = row.items[idx - 2]; }
    const isOp = /[+\-×÷=%:·.,/)]/.test(c);
    const bb = base ? effBox(base) : null;
    const rowBase = row._box ? row._box.base : (bb ? bb.y + bb.h : 0);
    // sinal (+, −...) só entra no expoente se estiver bem acima da linha da escrita
    const startsExp = !isOp || (supNode && bb && (R.y + R.h) < Math.min(bb.y, rowBase - 0.9 * uh));
    let raised = false;
    if (startsExp && isOperandEnd(base)) {
      if (supNode) { // continuar o expoente: alto em relação à base e perto do expoente atual
        const sb = boxOf(supNode);
        raised = (R.y + R.h) < bb.y + 0.5 * bb.h - 0.08 * uh && cyOf(R) < bb.y + 0.25 * bb.h && R.x < sb.x + sb.w + 1.2 * uh && R.h < 0.85 * uh;
      } else raised = raisedOver(R, bb, uh);
    }
    if (raised) {
      if (supNode) { editor.insertAt(supNode.body, supNode.body.items.length, node); }
      else {
        const sp = { t: 'sup', _t: now }; sp.body = CalcEditor.newRow(sp);
        editor.insertAt(row, idx, sp); editor.insertAt(sp.body, 0, node);
        setBox(sp, R);
      }
      setBox(node, R);
      editor.setCursorAfter(node);
      return { node };
    }
    // escrevendo de novo na altura normal depois de um expoente: continua na linha
    editor.insertAt(row, idx, node); setBox(node, R);
    editor.setCursorAfter(node);
    return { node };
  }

  // ---------------- processamento dos traços ----------------
  function processPending() {
    timer = null;
    const strokes = pending; pending = [];
    if (!strokes.length) return;
    // tamanho de referência da letra nos traços: com zoom, o dedo escreve "menor" na folha
    const rh = userH() / Z;
    const before = JSON.stringify(editor.toJSON());
    snapshot();
    let changed = false;
    // 1) apagar: rabisco ou risco por cima
    const keep = [];
    for (const st of strokes) {
      if (HandRec.isScribble(st)) {
        const hits = scribbleHits(st);
        const sb = bboxOf([st]);
        const pend = keep.filter(k => { const kb = bboxOf([k]); return cx(kb) > sb.x - 6 && cx(kb) < sb.x + sb.w + 6 && cyOf(kb) > sb.y - 6 && cyOf(kb) < sb.y + sb.h + 6; });
        if (hits.length || pend.length) {
          deleteNodes(hits); pend.forEach(k => keep.splice(keep.indexOf(k), 1));
          changed = true; continue;
        }
        if (HandRec.reversals(st) >= 6) { changed = true; continue; }
      }
      if (HandRec.isLine(st, rh)) {
        const hits = strikeHits(st);
        if (hits.length) { deleteNodes(hits); changed = true; continue; }
      }
      keep.push(st);
    }
    // 2) completar o último símbolo (ex.: 4 feito devagar, "=" feito em dois tempos)
    let groups = groupStrokes(keep, rh);
    const reinsert = [];
    if (recent && recent.node.t === 'ch' && recent.node._float && editor.contains(recent.node.parentRow)) {
      const OB = bboxOf(recent.strokes);
      const pad = 0.05 * rh;
      const fracIn = (sts, B) => { let k = 0, n = 0; sts.forEach(st => st.forEach(p => { n++; if (p.x >= B.x - pad && p.x <= B.x + B.w + pad && p.y >= B.y - pad && p.y <= B.y + B.h + pad) k++; })); return n ? k / n : 0; };
      const segX = (a, b, c, d) => { const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)); return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b); };
      const linesCross = (s1, s2) => s1.length === 1 && s2.length === 1 && HandRec.isLine(s1[0], rh) && HandRec.isLine(s2[0], rh) &&
        segX(s1[0][0], s1[0][s1[0].length - 1], s2[0][0], s2[0][s2[0].length - 1]);
      groups = groups.filter(g => {
        const GB = bboxOf(g);
        // só completa se o traço novo cair EM CIMA da tinta do símbolo anterior
        if (!(Math.max(fracIn(g, OB), fracIn(recent.strokes, GB)) >= 0.35 || linesCross(recent.strokes, g))) return true;
        const comb = recent.strokes.concat(g);
        const CB = bboxOf(comb);
        if (CB.h > Math.max(1.7 * OB.h, 1.1 * rh) || CB.w > Math.max(1.8 * OB.w, 1.1 * rh)) return true;
        const r = classifyGroup(comb, rh);
        if (r.conf > 0.7 && r.cls !== '√' && r.cls !== '-' && r.cls !== recent.node.c) {
          // tira o símbolo antigo e recoloca o símbolo completo (ele pode mudar de lugar: ex. "6" no alto + perna = "4" na linha)
          editor.removeNode(recent.node);
          reinsert.push({ cls: r.cls, conf: r.conf, x: CB.x, y: CB.y, w: CB.w, h: CB.h, strokes: comb });
          recent = null; changed = true; return false;
        }
        return true;
      });
      if (reinsert.length) editor.cleanup();
    }
    // 3) reconhecer cada grupo e colocar na conta (da esquerda para a direita)
    const raws = groups.map(g => {
      const b = bboxOf(g);
      const r = classifyGroup(g, rh);
      return { cls: r.cls, conf: r.conf, x: b.x, y: b.y, w: b.w, h: b.h, strokes: g };
    }).concat(reinsert);
    // ordem quando tudo foi escrito de uma vez: primeiro o que está na linha / em cima,
    // depois os traços e raízes (que viram fração/raiz em volta do que já existe),
    // por último o que ficou embaixo de um traço (denominador)
    const bars = raws.filter(r => r.cls === '-');
    const underBar = r => r.cls !== '-' && r.cls !== '√' && bars.some(b => {
      const t = 2.5 * rh;
      const ov = Math.min(r.x + r.w, b.x + b.w + t) - Math.max(r.x, b.x - t);
      return ov > 0 && cyOf(r) > b.y + b.h / 2 && r.y > b.y + b.h / 2 - 0.3 * r.h && r.y < b.y + 4 * rh;
    });
    const phase = r => r.cls === '-' ? 1 : r.cls === '√' ? 2 : underBar(r) ? 3 : 0;
    raws.sort((a, b) => phase(a) - phase(b) || a.x - b.x);
    let last = null;
    if (window.__calcLog) window.__calcLog.push({ n: strokes.length, kept: keep.length, raws: raws.map(r => r.cls + '@' + Math.round(r.x) + ',' + Math.round(r.y) + ' ' + Math.round(r.w) + 'x' + Math.round(r.h) + ' p' + (r.conf || 0).toFixed(2)) });
    for (const R of raws) {
      const res = insertRaw(R);
      // aprende o tamanho da letra da pessoa (só dígitos na linha, não expoentes)
      if (res && res.node && res.node.t === 'ch' && /[0-9]/.test(res.node.c) && !(res.node.parentRow.parent && res.node.parentRow.parent.t === 'sup') && R.h > 0.3 * rh && Math.abs(Z - 1) < 0.25) noteUserH(R.h);
      if (res) {
        changed = true;
        if (res.structural) relayout(); // atualiza as caixas (numerador/denominador) para os próximos símbolos
        if (!res.structural && !res.absorbed && res.node.t === 'ch') last = { node: res.node, strokes: R.strokes.map(st => st.slice()), ink: { x: R.x, y: R.y, w: R.w, h: R.h }, t: performance.now() };
        else last = null;
      }
    }
    recent = last;
    editor.cleanup();
    if (!changed || JSON.stringify(editor.toJSON()) === before) { undoStack.pop(); updateButtons(); }
    afterChange(false);
    // mantém espaço livre à direita enquanto a pessoa escreve
    let fr = null;
    forEachNode(editor.root, n => { if (n._float && n._raw && (!fr || n._raw.x + n._raw.w > fr.x + fr.w)) fr = n._raw; });
    if (fr) { ensureVisible(fr); draw(); }
    scheduleSettle();
  }

  function anyFloat() { let f = false; forEachNode(editor.root, n => { if (n._float) f = true; }); return f; }
  function settle() {
    clearTimeout(settleTimer); settleTimer = null;
    if (pending.length || current) return;
    if (!anyFloat()) return;
    forEachNode(editor.root, n => { delete n._float; });
    recent = null;
    afterChange(true);
  }
  function scheduleSettle() { clearTimeout(settleTimer); settleTimer = setTimeout(settle, SETTLE_MS); }

  // ---------------- cálculo e painel ----------------
  function recompute() {
    let r;
    try { r = MathCore.computeItems(editor.items()); }
    catch (e) { r = { status: 'err', msg: 'não consegui ler a conta' }; console.error(e); }
    roles = new Map();
    if (r.roles) r.roles.forEach((v, sym) => { if (sym && sym.node) roles.set(sym.node, v); });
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
      if (s.kind === 'lin') {
        res = 'x = ' + F(s.roots[0]); const fr = MathCore.asFraction(s.roots[0]);
        sub = (r.racional ? 'x no denominador' + (s.excl ? ' · a outra resposta zera o denominador' : '') : '1º grau') + (fr ? ' · x = ' + fr : '');
      }
      else if (s.kind === 'quad') {
        const d = '2º grau · Δ = ' + F(s.delta);
        if (s.roots.length === 2) { res = 'x′ = ' + F(s.roots[0]) + '   x″ = ' + F(s.roots[1]); sub = d; }
        else if (s.roots.length === 1) { res = 'x = ' + F(s.roots[0]); sub = d + ' (raiz dupla)'; }
        else { res = 'Sem raízes reais'; st = 'warn'; sub = d + ' · x = ' + F(s.complex[0]) + ' ± ' + F(s.complex[1]) + 'i'; }
      } else {
        sub = s.degree + 'º grau';
        if (!s.roots.length) { res = 'Sem raízes reais'; st = 'warn'; }
        else res = s.roots.map((v, i) => 'x' + subIdx(i + 1) + ' = ' + F(v)).join('   ');
      }
    }
    lastGood = { expr: r.exprTxt, res };
    setPanel(r.exprTxt, res, sub, st);
  }
  function subIdx(n) { return String(n).split('').map(d => '₀₁₂₃₄₅₆₇₈₉'[+d]).join(''); }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

  function afterChange(follow) {
    document.body.classList.remove('drawing');
    if (window.CalcHist) try { window.CalcHist.onChange(); } catch (_) { /* histórico não pode travar a conta */ }
    relayout();
    document.body.classList.toggle('has-content', !editor.isEmpty());
    recompute();
    if (follow) {
      const c = L.caret;
      if (c) {
        // depois de alinhar, mostra o fim da conta com espaço livre à direita (sem zoom)
        if (Math.abs(Z - 1) < 0.02) { viewY = 0; viewX = clamp(c.x + Math.max(1.2 * S, 1.4 * userH()) - W, 0, Math.max(0, contentW - W)); }
        ensureVisible({ x: c.x - 4, y: c.top, w: 8, h: c.bot - c.top });
      }
    }
    save();
    updateButtons();
    draw();
  }

  // ---------------- teclado ----------------
  function pressKey(k) {
    sairAjuste();
    if (pending.length) { clearTimeout(timer); processPending(); }
    forEachNode(editor.root, n => { delete n._float; });
    if (k === 'clear') { sel = null; clearAll(); return; }
    if (k === 'close') { setKeyboard(false); return; }
    if (sel && (k === 'left' || k === 'right')) { editor.setCursorIn(sel.row, k === 'left' ? sel.a : sel.b); sel = null; caretOn = true; afterChange(true); return; }
    snapshot();
    if (sel) {
      // o que foi digitado entra no lugar do que estava selecionado
      apagarSelecao();
      if (k !== 'back') editor.key(k);
    } else editor.key(k);
    recent = null;
    if (!['pow', 'sq'].includes(k)) editor.cleanup();
    caretOn = true;
    afterChange(true);
  }
  function setKeyboard(open) {
    if (open && retomar) fecharRetomar(false);
    kbOpen = open; sel = null; kbSel = null; barraCursor = false;
    document.body.classList.toggle('kb-open', open);
    resize();
    $('#kbBtn').setAttribute('aria-pressed', open ? 'true' : 'false');
    if (open && pending.length) { clearTimeout(timer); processPending(); }
    afterChange(true);
  }
  setInterval(() => { if (kbOpen) { caretOn = !caretOn; draw(); } }, 530);

  // ---------------- ajuda (ⓘ da mensagem inicial) ----------------
  {
    const m = $('#modalAjuda');
    const abrir = () => { m.hidden = false; const c = m.querySelector('.ajuda'); c.scrollTop = 0; $('#ajX').focus({ preventScroll: true }); };
    const fechar = () => { m.hidden = true; };
    $('#hintInfo').addEventListener('click', abrir);
    $('#ajX').addEventListener('click', fechar); $('#ajOk').addEventListener('click', fechar);
    m.addEventListener('click', e => { if (e.target === m) fechar(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !m.hidden) fechar(); });
  }

  // ---------------- separar milhar (menu) ----------------
  const KEY_MILHAR = 'calcmao.v1.milhar';
  function setMilhar(on) {
    CalcEditor.opcoes.milhar = !!on; MathCore.opcoes.milhar = !!on;
    try { localStorage.setItem(KEY_MILHAR, on ? '1' : '0'); } catch (_) { /* ok */ }
    const b = document.getElementById('menuMilhar'); if (b) b.setAttribute('aria-checked', on ? 'true' : 'false');
    relayout(); recompute(); draw();
  }
  try { const v = localStorage.getItem(KEY_MILHAR); CalcEditor.opcoes.milhar = MathCore.opcoes.milhar = v !== '0'; } catch (_) { /* padrão: ligado */ }
  { const b = document.getElementById('menuMilhar'); if (b) b.setAttribute('aria-checked', CalcEditor.opcoes.milhar ? 'true' : 'false'); }

  // ---------------- ações ----------------
  function clearAll() {
    if (editor.isEmpty() && !pending.length) return;
    snapshot();
    if (window.CalcHist) try { window.CalcHist.onClear(); } catch (_) { /* ok */ } // guarda a conta nos recentes antes de limpar
    pending = []; clearTimeout(timer); recent = null;
    editor.reset(); viewX = 0; viewY = 0; Z = 1; clampView();
    afterChange(false);
  }
  function undo() {
    if (!undoStack.length) return;
    sel = null;
    const prev = JSON.parse(undoStack.pop());
    pending = []; clearTimeout(timer); recent = null;
    editor.load(prev);
    afterChange(true);
  }
  function updateButtons() { $('#undoBtn').disabled = !undoStack.length; }
  function setTheme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const tt = $('#temaTxt'); if (tt) tt.textContent = dark ? 'Modo claro' : 'Modo escuro';
    const mc = document.querySelector('meta[name="theme-color"]');
    if (mc) mc.setAttribute('content', dark ? '#1a1421' : '#642A90');
    draw();
  }

  $('#undoBtn').addEventListener('click', undo);
  $('#clearBtn').addEventListener('click', clearAll);
  $('#kbBtn').addEventListener('click', () => setKeyboard(!kbOpen));
  $('#keypad').addEventListener('pointerdown', e => {
    const b = e.target.closest('button[data-k]');
    if (!b) return;
    e.preventDefault();
    b.classList.add('down'); setTimeout(() => b.classList.remove('down'), 120);
    pressKey(b.dataset.k);
  });
  window.addEventListener('keydown', e => {
    // digitando nome/observação, ou com o painel de cálculos aberto: o teclado não vai para a conta
    if (e.target && e.target.closest && e.target.closest('input, textarea, .painel, .modal')) return;
    if (document.body.classList.contains('painel-aberto')) return;
    if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const map = { '*': '×', '/': '÷', '^': 'pow', 'Backspace': 'back', 'ArrowLeft': 'left', 'ArrowRight': 'right', 'Tab': 'next', 'Escape': 'close', 'Enter': '=', 'X': 'x', 'r': 'sqrt', 'R': 'sqrt', 'f': 'frac', 'F': 'frac' };
    const k = map[e.key] || e.key;
    if (!/^[0-9]$/.test(k) && !['+', '-', '×', '÷', '(', ')', '%', ',', '.', 'x', '=', 'pow', 'back', 'left', 'right', 'next', 'close', 'sqrt', 'frac'].includes(k)) return;
    e.preventDefault();
    if (k === 'close') { if (kbOpen) setKeyboard(false); return; }
    if (!kbOpen) setKeyboard(true);
    pressKey(k);
  });
  window.addEventListener('resize', resize);
  if ('ResizeObserver' in window) new ResizeObserver(() => resize()).observe(sheet);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);

  // ---------------- imagem do cálculo (para compartilhar) ----------------
  function wrapText(c, text, maxW) {
    const out = [];
    String(text || '').split(/\n/).forEach(par => {
      let line = '';
      par.split(/\s+/).forEach(w => {
        const t = line ? line + ' ' + w : w;
        if (c.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
      });
      out.push(line);
    });
    return out;
  }
  function renderCalcImage(tree, info) {
    info = info || {};
    const W0 = 1080, pad = 64, inner = W0 - 2 * pad;
    const ed = new CalcEditor.Editor(); ed.load(tree);
    const m0 = ed.measure(100);
    const sc = Math.min(1.2, (inner - 80) / Math.max(m0.w, 1), 520 / Math.max(m0.asc + m0.desc, 1));
    const s = 100 * sc, m = ed.measure(s);
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    const FONT = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
    const temTitulo = !!(info.title && info.title.trim());
    g.font = '700 54px ' + FONT; const titleLines = temTitulo ? wrapText(g, info.title.trim(), inner - 40).slice(0, 3) : [];
    g.font = '400 38px ' + FONT; const noteLines = info.note && info.note.trim() ? wrapText(g, info.note.trim(), inner - 80).slice(0, 14) : [];
    g.font = '700 64px ' + FONT; const resLines = wrapText(g, info.res || '', inner - 140).slice(0, 3);
    // topo roxo só com o título; meio branco de ponta a ponta; rodapé roxo com o nome do app e a data
    const corpo = !!info.corpo; // só o miolo (sem faixa roxa e sem rodapé): usado na folha com vários cálculos
    const headH = corpo ? (temTitulo ? 40 + titleLines.length * 66 : 0) : (temTitulo ? 70 + titleLines.length * 66 : 16);
    const mathH = m.asc + m.desc + 90;
    const capH = resLines.length ? 44 + resLines.length * 78 : 0;          // cápsula do resultado
    const cardH = mathH + (capH ? capH + 30 : 0) + (noteLines.length ? noteLines.length * 50 + 70 : 0) + 40;
    const footH = corpo ? 0 : 120;
    const H0 = headH + cardH + (corpo ? 0 : 40) + footH;
    c.width = W0; c.height = H0;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W0, H0);
    if (!corpo) { g.fillStyle = '#642A90'; g.fillRect(0, 0, W0, headH); }
    g.fillStyle = corpo ? '#642A90' : '#fff'; g.font = '700 54px ' + FONT; g.textBaseline = 'alphabetic';
    titleLines.forEach((l, i) => g.fillText(l, pad, (corpo ? 30 : 35) + 52 + i * 66));
    // rodapé
    const fy = H0 - footH;
    if (!corpo) {
    g.fillStyle = '#642A90'; g.fillRect(0, fy, W0, footH);
    const ly = fy + footH / 2 + 14;
    g.font = '800 42px ' + FONT; g.fillStyle = '#fff'; g.fillText('Math', pad, ly);
    const wMath = g.measureText('Math').width; g.fillStyle = '#99CC33'; g.fillText('Touch', pad + wMath, ly);
    if (info.date) { g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '400 32px ' + FONT; g.textAlign = 'right'; g.fillText(info.date, W0 - pad, ly - 2); g.textAlign = 'left'; }
    }
    const cy0 = headH + (corpo ? 0 : 10);
    const rr = (x, y, w, h, r) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); };
    // a conta, desenhada igual na folha
    const base = cy0 + 50 + m.asc;
    const x0 = pad + (inner - m.w) / 2;
    const old = { ctx, S, roles };
    try {
      ctx = g; S = s;
      const Lx = ed.layout(x0, base, s);
      const r2 = MathCore.computeItems(ed.items());
      roles = new Map(); if (r2.roles) r2.roles.forEach((v, sym) => { if (sym && sym.node) roles.set(sym.node, v); });
      Lx.symbols.forEach(sy => drawSymbol(sy, 1e15, '#2a2233'));
      if (Lx.seps) { g.fillStyle = '#2a2233'; Lx.seps.forEach(d => { g.beginPath(); g.arc(d.x, d.y, Math.max(2, d.r), 0, Math.PI * 2); g.fill(); }); }
    } finally { ctx = old.ctx; S = old.S; roles = old.roles; }
    let y = cy0 + mathH;
    if (capH) {
      // resultado numa cápsula roxinha clara, na largura toda
      const cx0 = pad + 36, cw = inner - 60;
      g.fillStyle = '#EDE3F6'; rr(cx0, y, cw, capH, capH / 2 > 60 ? 40 : capH / 2); g.fill();
      g.strokeStyle = '#D9C6EC'; g.lineWidth = 2; rr(cx0, y, cw, capH, capH / 2 > 60 ? 40 : capH / 2); g.stroke();
      g.fillStyle = '#642A90'; g.font = '700 64px ' + FONT; g.textAlign = 'center';
      resLines.forEach((l, i) => g.fillText(l, cx0 + cw / 2, y + 22 + 60 + i * 78));
      g.textAlign = 'left';
      y += capH + 30;
    }
    if (noteLines.length) {
      y += 10; g.fillStyle = '#ece6f2'; g.fillRect(pad + 40, y - 20, inner - 80, 2); y += 40;
      g.fillStyle = '#4b4257'; g.font = '400 38px ' + FONT; noteLines.forEach(l => { g.fillText(l, pad + 40, y); y += 50; });
    }
    return c;
  }

  // várias contas numa folha só, empilhadas: faixa roxa com o título, os cálculos um embaixo do outro
  // (separados por uma linha), e o rodapé roxo com o nome do app e a data
  function renderCalcsImage(lista, info) {
    info = info || {};
    const W0 = 1080, pad = 64;
    const FONT = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
    const partes = lista.map(x => renderCalcImage(x.tree, { title: x.title, note: x.note, res: x.res, corpo: true }));
    const headH = 70 + 66, footH = 120, sep = 50;
    let H0 = headH + 30 + partes.reduce((a, p) => a + p.height, 0) + sep * Math.max(0, partes.length - 1) + 30 + footH;
    // tela grande demais trava o celular: se passar do limite, a folha inteira encolhe junto
    const MAXH = 30000, esc = H0 > MAXH ? MAXH / H0 : 1;
    const c = document.createElement('canvas'); c.width = Math.round(W0 * esc); c.height = Math.round(H0 * esc);
    const g = c.getContext('2d'); g.scale(esc, esc);
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W0, H0);
    g.fillStyle = '#642A90'; g.fillRect(0, 0, W0, headH);
    g.fillStyle = '#fff'; g.font = '700 54px ' + FONT; g.textBaseline = 'alphabetic';
    g.fillText(info.title || (lista.length + ' cálculos'), pad, 35 + 52);
    let y = headH + 30;
    partes.forEach((p, i) => {
      if (i) { g.fillStyle = '#e4d9ee'; g.fillRect(pad, y + sep / 2 - 1, W0 - 2 * pad, 3); y += sep; }
      g.drawImage(p, 0, y); y += p.height;
    });
    const fy = H0 - footH, ly = fy + footH / 2 + 14;
    g.fillStyle = '#642A90'; g.fillRect(0, fy, W0, footH);
    g.font = '800 42px ' + FONT; g.fillStyle = '#fff'; g.fillText('Math', pad, ly);
    const wMath = g.measureText('Math').width; g.fillStyle = '#99CC33'; g.fillText('Touch', pad + wMath, ly);
    if (info.date) { g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '400 32px ' + FONT; g.textAlign = 'right'; g.fillText(info.date, W0 - pad, ly - 2); g.textAlign = 'left'; }
    return c;
  }

  // ---------------- tela acesa enquanto usa ----------------
  // Mantém a tela acesa enquanto a pessoa usa; depois de 70 s sem tocar, solta e o celular segue o tempo de bloqueio dele.
  (function telaAcesa() {
    if (!('wakeLock' in navigator)) return;
    let lock = null, last = Date.now();
    const pedir = async () => {
      last = Date.now();
      if (lock || document.hidden) return;
      try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch (_) { lock = null; }
    };
    ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, pedir, true));
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last < 70000) pedir(); });
    setInterval(() => { if (lock && Date.now() - last > 70000) { lock.release().catch(() => {}); lock = null; } }, 5000);
    window.__calcWake = () => ({ ativo: !!lock, parado: Date.now() - last });
  })();

  // ---------------- início ----------------
  // a conta da última vez NÃO volta direto para a folha: aparece num cartão embaixo
  // ("Continuar?"). Tocar no cartão continua; o X (ou começar a escrever) começa uma conta nova.
  load();
  setTheme(false); // sempre começa no modo claro
  resize();
  afterChange(true);
  // recarregou por causa de uma atualização do app: a conta continua na tela, sem perguntar
  let veioDeAtualizacao = false;
  try { veioDeAtualizacao = sessionStorage.getItem('calcmao.continuar') === '1'; sessionStorage.removeItem('calcmao.continuar'); } catch (_) { /* ok */ }
  if (!editor.isEmpty() && !veioDeAtualizacao) {
    const st0 = { tree: editor.toJSON(), expr: elExpr.textContent, res: elRes.textContent, ok: ['ok', 'true', 'false', 'warn'].includes(elTotal.dataset.state) && elRes.textContent !== '?' };
    retomar = st0;
    editor.reset(); viewX = 0; viewY = 0; Z = 1;
    afterChange(false);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(st0.tree)); } catch (_) { /* fica como estava */ } // a folha vazia não apaga a conta antes da escolha
  }
  undoStack = []; updateButtons();
  function mostrarRetomar() {
    const c = $('#retomar'); if (!c) return;
    if (!retomar) { c.hidden = true; return; }
    $('#rtExpr').textContent = retomar.expr || '';
    $('#rtRes').textContent = retomar.res || '';
    c.hidden = false; requestAnimationFrame(() => c.classList.add('on'));
  }
  function fecharRetomar(continuar) {
    if (!retomar) return;
    const r = retomar; retomar = null;
    const c = $('#retomar'); c.classList.remove('on'); setTimeout(() => { c.hidden = true; }, 200);
    if (continuar) {
      pending = []; clearTimeout(timer); recent = null; sel = null;
      editor.load(r.tree); editor.cleanup();
      Z = 1; viewY = 0; viewX = 0;
      afterChange(true);
      undoStack = []; updateButtons();
      if (window.CalcHist && window.CalcHist.retomado) try { window.CalcHist.retomado(true); } catch (_) { /* ok */ }
    } else {
      // conta nova: a anterior fica guardada nos Recentes
      if (window.CalcHist && window.CalcHist.retomado) try { window.CalcHist.retomado(false, r); } catch (_) { /* ok */ }
      if (editor.isEmpty()) save();
    }
  }
  {
    const c = $('#retomar');
    if (c) {
      $('#rtX').addEventListener('click', e => { e.stopPropagation(); fecharRetomar(false); });
      c.addEventListener('click', () => fecharRetomar(true));
    }
    // começou a escrever, abriu o teclado ou usou a folha: é conta nova
    cv.addEventListener('pointerdown', () => { if (retomar) fecharRetomar(false); }, true);
  }
  mostrarRetomar();
  $('#ver').textContent = 'v' + VERSION;
  // ---------------- atualização: aviso "há uma nova versão" ----------------
  (function atualizacoes() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    const banner = $('#updBanner');
    let waiting = null, recarregando = false;
    const mostrar = w => { waiting = w; banner.hidden = false; requestAnimationFrame(() => banner.classList.add('on')); };
    const tinhaControle = !!navigator.serviceWorker.controller;
    const manterConta = () => { try { if (!retomar) sessionStorage.setItem('calcmao.continuar', '1'); } catch (_) { /* ok */ } };
    banner.addEventListener('click', () => {
      manterConta();
      if (!waiting) { location.reload(); return; }
      banner.querySelector('.txt').textContent = 'Instalando a nova versão…';
      waiting.postMessage({ type: 'INSTALAR_AGORA' });
      setTimeout(() => { if (!recarregando) location.reload(); }, 4000); // garantia
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (recarregando) return; recarregando = true;
      if (tinhaControle) manterConta(); // na primeira instalação também dispara, mas aí não é atualização
      if (waiting) location.reload();
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      const vigiar = w => {
        if (!w) return;
        w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) mostrar(w); });
      };
      if (reg.waiting && navigator.serviceWorker.controller) mostrar(reg.waiting);
      vigiar(reg.installing);
      reg.addEventListener('updatefound', () => vigiar(reg.installing));
      const checar = () => reg.update().catch(() => { /* sem internet */ });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) checar(); });
      setInterval(checar, 30 * 60 * 1000);
    }).catch(() => { /* sem offline */ });
  })();

  // ligação com o histórico / salvos (historico.js)
  window.__calcApi = {
    state() {
      const t = elTotal.dataset.state;
      return { ok: ['ok', 'true', 'false', 'warn'].includes(t) && !editor.isEmpty() && elRes.textContent !== '?', empty: editor.isEmpty(), tree: editor.toJSON(), expr: elExpr.textContent, res: elRes.textContent, sub: elSub.textContent };
    },
    loadTree(tree) {
      if (retomar) { retomar = null; const c = $('#retomar'); if (c) c.hidden = true; } // abriu outra conta pelo histórico/câmera
      if (pending.length) { clearTimeout(timer); pending = []; }
      sel = null;
      snapshot(); recent = null;
      editor.load(tree); editor.cleanup();
      Z = 1; viewY = 0; viewX = 0;
      afterChange(true);
    },
    renderImage: renderCalcImage,
    renderImages: renderCalcsImage,
    // nome do cálculo salvo que está aberto na folha (aparece no topo do total)
    setTitle(nome) {
      const el = $('#cTitulo'); if (!el) return;
      el.hidden = !nome; el.querySelector('span').textContent = nome || '';
    },
    setTheme, isDark: () => document.documentElement.dataset.theme === 'dark',
    setMilhar, milhar: () => CalcEditor.opcoes.milhar,
    retomarPendente: () => !!retomar
  };

  // gancho para testes automatizados
  window.__calc = {
    get symbols() { return L.symbols; },
    get layout() { return L; },
    get sel() { return sel ? { a: sel.a, b: sel.b, raiz: sel.row === editor.root, linha: sel.row === editor.root ? 'raiz' : (sel.row.parent.t + ':' + (sel.row.parent.num === sel.row ? 'num' : sel.row.parent.den === sel.row ? 'den' : 'corpo')) } : null; },
    get alcas() { return alcas().map(h => { const r = cv.getBoundingClientRect(); return { tipo: h.tipo, x: r.left + (h.x - viewX) * Z, y: r.top + (h.y - viewY) * Z }; }); },
    get kbOpen() { return kbOpen; },
    get viewX() { return viewX; },
    get view() { return { x: viewX, y: viewY, z: Z }; },
    get dragging() { return drag ? drag.node.c : null; },
    get ajuste() { if (!ajusteValido()) return null; const r = cv.getBoundingClientRect(); return { t: ajuste.node.t, alcas: ajPontos(ajuste.node).map(h => ({ tipo: h.tipo, x: r.left + (h.x - viewX) * Z, y: r.top + (h.y - viewY) * Z })) }; },
    get estruturas() { const r = cv.getBoundingClientRect(); return L.symbols.filter(s => s.bar || s.cls === '√').map(s => ({ t: s.node.t, x: r.left + (s.x + (s.bar ? s.w / 2 : s.w * 0.75) - viewX) * Z, y: r.top + ((s.bar ? s.node._barY : s.y) - viewY) * Z })); },
    get retomar() { return retomar ? { expr: retomar.expr, res: retomar.res } : null; },
    get modoUm() { return modoUm ? modoUm.tipo + (modoUm.usado ? ':usado' : '') : null; },
    centerView,
    get contentW() { return contentW; },
    get W() { return W; },
    get S() { return S; },
    get json() { return editor.toJSON(); },
    get root() { return editor.root._box; },
    get rootItems() { return editor.root.items.map(it => ({ t: it.t, c: it.c, box: it._box, vbox: boxOf(it) })); },
    get total() { return { expr: elExpr.textContent, res: elRes.textContent, sub: elSub.textContent, state: elTotal.dataset.state }; },
    flush() { clearTimeout(timer); processPending(); },
    clearAll, undo, pressKey, setKeyboard, VERSION
  };
})();
