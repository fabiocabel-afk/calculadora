/* Calc à Mão — Capturar conta pela câmera (ou foto da galeria)
 * 1) câmera  →  2) ajuste: quadrilátero de 8 pontas (cantos livres, meios retos) e borracha
 * 3) confere o que foi lido  →  coloca na folha (dá para desfazer)
 */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const A = window.__calcApi;
  if (!A || !window.LeituraFoto) return;

  const ov = $('#captura');
  const video = $('#capVideo'), tela = $('#capTela'), g = tela.getContext('2d');
  let stream = null, foto = null;           // foto: canvas com a imagem original
  let quad = null, apagar = [], borracha = false, lido = null;
  let esc = 1, offX = 0, offY = 0;          // foto → tela

  function aviso(t, tipo) {
    const el = $('#toast'); el.textContent = t; el.className = 'toast ' + (tipo || ''); el.hidden = false;
    clearTimeout(aviso._t); aviso._t = setTimeout(() => { el.hidden = true; }, tipo === 'err' ? 5000 : 2600);
  }
  function etapa(n) {
    ov.dataset.etapa = n;
    ['cam', 'ajuste', 'res'].forEach(e => { $('#cap-' + e).hidden = e !== n; });
  }

  // ---------------- abrir / fechar ----------------
  async function abrir() {
    ov.hidden = false; document.body.classList.add('painel-aberto');
    foto = null; apagar = []; quad = null; lido = null;
    etapa('cam');
    $('#capMsg').textContent = 'Aponte para a conta e toque no botão.';
    await ligarCamera();
  }
  function fechar() {
    desligarCamera();
    ov.hidden = true; document.body.classList.remove('painel-aberto');
  }
  async function ligarCamera() {
    desligarCamera();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('#capMsg').textContent = 'Este navegador não libera a câmera aqui. Use “Galeria” para escolher uma foto.';
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      video.srcObject = stream; await video.play().catch(() => {});
    } catch (e) {
      $('#capMsg').textContent = 'Não consegui abrir a câmera (permissão negada ou câmera em uso). Você pode usar “Galeria”.';
    }
  }
  function desligarCamera() {
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    video.srcObject = null;
  }

  // ---------------- foto ----------------
  function usarImagem(src, w, h) {
    const k = Math.min(1, 2400 / Math.max(w, h));
    foto = document.createElement('canvas');
    foto.width = Math.round(w * k); foto.height = Math.round(h * k);
    foto.getContext('2d').drawImage(src, 0, 0, foto.width, foto.height);
    desligarCamera();
    apagar = []; borracha = false; atualizarBorracha();
    // começa com uma faixa no meio da foto; a pessoa ajusta pelas 8 pontas
    const W = foto.width, H = foto.height, bw = W * 0.8, bh = Math.min(H * 0.14, bw * 0.45);
    const x0 = (W - bw) / 2, y0 = (H - bh) / 2;
    quad = [{ x: x0, y: y0 }, { x: x0 + bw, y: y0 }, { x: x0 + bw, y: y0 + bh }, { x: x0, y: y0 + bh }];
    etapa('ajuste');
    requestAnimationFrame(() => { medir(); desenhar(); });
  }

  function capturar() {
    if (!stream || !video.videoWidth) { aviso('A câmera ainda não está pronta.'); return; }
    usarImagem(video, video.videoWidth, video.videoHeight);
  }
  $('#capArquivo').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const url = URL.createObjectURL(f);
      const img = new Image();
      await new Promise((ok, erro) => { img.onload = ok; img.onerror = erro; img.src = url; });
      usarImagem(img, img.naturalWidth, img.naturalHeight);
      URL.revokeObjectURL(url);
    } catch (_) { aviso('Não consegui abrir essa imagem.', 'err'); }
  });

  // ---------------- tela de ajuste: quadrilátero com 8 pontas ----------------
  // cantos: cada um anda livre (acompanha papel torto/inclinado)
  // meios: empurram aquele lado reto, sem entortar (alarga/estreita)
  // dentro: arrasta tudo
  // zoom com dois dedos (pinça) e arrastar a foto com dois dedos
  let zoom = 1, panX = 0, panY = 0, escBase = 1, baseX = 0, baseY = 0;
  function medir(semZerar) {
    const r = tela.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    tela.width = Math.round(r.width * dpr); tela.height = Math.round(r.height * dpr);
    escBase = Math.min(r.width / foto.width, r.height / foto.height);
    baseX = (r.width - foto.width * escBase) / 2; baseY = (r.height - foto.height * escBase) / 2;
    if (!semZerar) { zoom = 1; panX = 0; panY = 0; }
    aplicarVista();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function aplicarVista() {
    esc = escBase * zoom;
    // a foto não pode sumir da tela: o centro da tela sempre cai dentro dela
    const r = tela.getBoundingClientRect(), fw = foto.width * esc, fh = foto.height * esc;
    const lim = (v, base, tam, tela0) => Math.max(tela0 / 2 - tam - base, Math.min(tela0 / 2 - base, v));
    if (zoom > 1) { panX = lim(panX, baseX * zoom, fw, r.width); panY = lim(panY, baseY * zoom, fh, r.height); }
    offX = baseX * zoom + panX; offY = baseY * zoom + panY;
  }
  const aTela = p => ({ x: offX + p.x * esc, y: offY + p.y * esc });
  const aFoto = (sx, sy) => ({ x: (sx - offX) / esc, y: (sy - offY) / esc });
  const meio = i => { const a = quad[i], b = quad[(i + 1) % 4]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  function pontas() { // 0-3 cantos, 4-7 meios dos lados (cima, direita, baixo, esquerda)
    return quad.map((p, i) => ({ i, tipo: 'canto', p })).concat([0, 1, 2, 3].map(i => ({ i, tipo: 'lado', p: meio(i) })));
  }
  function desenhar() {
    if (!foto || !quad) return;
    const r = tela.getBoundingClientRect();
    g.clearRect(0, 0, r.width, r.height);
    g.drawImage(foto, offX, offY, foto.width * esc, foto.height * esc);
    const Q = quad.map(aTela);
    // escurece fora do recorte
    g.save(); g.fillStyle = 'rgba(10,4,20,.58)'; g.beginPath(); g.rect(0, 0, r.width, r.height);
    g.moveTo(Q[0].x, Q[0].y); for (let i = 1; i < 4; i++) g.lineTo(Q[i].x, Q[i].y); g.closePath();
    g.fill('evenodd'); g.restore();
    // borracha: marca rosa transparente por cima do que vai ser ignorado
    g.save(); g.strokeStyle = 'rgba(236,53,125,.55)'; g.lineCap = 'round'; g.lineJoin = 'round';
    apagar.forEach(st => { g.lineWidth = st.r * 2 * esc; g.beginPath(); st.pts.forEach((p, i) => { const q = aTela(p); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); if (st.pts.length === 1) { const q = aTela(st.pts[0]); g.lineTo(q.x + 0.1, q.y); } g.stroke(); });
    g.restore();
    // contorno + pontas
    g.save(); g.strokeStyle = '#99CC33'; g.lineWidth = 2.5; g.beginPath();
    g.moveTo(Q[0].x, Q[0].y); for (let i = 1; i < 4; i++) g.lineTo(Q[i].x, Q[i].y); g.closePath(); g.stroke();
    if (!borracha) pontas().forEach(h => {
      const q = aTela(h.p), ativo = arr && arr.ponta && arr.ponta.tipo === h.tipo && arr.ponta.i === h.i;
      g.beginPath();
      if (h.tipo === 'canto') { g.fillStyle = '#99CC33'; g.arc(q.x, q.y, ativo ? 14 : 11, 0, Math.PI * 2); g.fill(); }
      else {
        const A0 = aTela(quad[h.i]), B0 = aTela(quad[(h.i + 1) % 4]);
        if (Math.hypot(B0.x - A0.x, B0.y - A0.y) < 56) return; // lado curto na tela: só os cantos (dá zoom com dois dedos)
        // ponta do meio: pílula branca com contorno verde, deitada ao longo do lado
        const a = aTela(quad[h.i]), b = aTela(quad[(h.i + 1) % 4]), ang = Math.atan2(b.y - a.y, b.x - a.x);
        g.save(); g.translate(q.x, q.y); g.rotate(ang);
        const w = ativo ? 30 : 24, hh = ativo ? 12 : 10;
        g.fillStyle = '#fff'; g.strokeStyle = '#99CC33'; g.lineWidth = 3; g.beginPath();
        if (g.roundRect) g.roundRect(-w / 2, -hh / 2, w, hh, hh / 2); else g.rect(-w / 2, -hh / 2, w, hh);
        g.fill(); g.stroke(); g.restore();
      }
    });
    g.restore();
  }
  // o quadrilátero tem que continuar "de pé": convexo, sem se cruzar, e não minúsculo
  function valido(q) {
    let sinal = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cr) < 1e-6) return false;
      const sg = Math.sign(cr); if (!sinal) sinal = sg; else if (sg !== sinal) return false;
    }
    for (let i = 0; i < 4; i++) if (Math.hypot(q[i].x - q[(i + 1) % 4].x, q[i].y - q[(i + 1) % 4].y) < 24) return false;
    return true;
  }
  const dentroQuad = (q, p) => { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; const cr = Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)); if (!s) s = cr; else if (cr && cr !== s) return false; } return true; };
  const prender = p => ({ x: Math.max(0, Math.min(foto.width, p.x)), y: Math.max(0, Math.min(foto.height, p.y)) });
  let arr = null;
  const dedos = new Map(); let pinca = null;
  const inicioPinca = () => {
    const [a, b] = [...dedos.values()];
    pinca = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, z0: zoom, px0: panX, py0: panY };
  };
  tela.addEventListener('pointerdown', e => {
    if (!foto || !quad) return;
    e.preventDefault(); try { tela.setPointerCapture(e.pointerId); } catch (_) {}
    const r = tela.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    dedos.set(e.pointerId, { x: sx, y: sy });
    if (dedos.size === 2) {
      // segundo dedo: desfaz o que o primeiro começou e vira zoom
      if (arr && arr.q0) quad = arr.q0;
      if (arr && arr.tipo === 'borracha') apagar.pop();
      arr = null; inicioPinca(); desenhar(); return;
    }
    if (dedos.size > 2) return;
    const p = aFoto(sx, sy);
    if (borracha) { apagar.push({ r: 16 / esc, pts: [p] }); arr = { tipo: 'borracha' }; desenhar(); return; }
    // ponta mais perto (cantos ganham empate)
    // ponta mais perto (cantos ganham empate); dentro de um quadro pequeno, só bem em cima da ponta
    const dentro = dentroQuad(quad, p);
    let melhor = null, md = dentro ? 20 : 34;
    pontas().forEach(h => {
      if (h.tipo === 'lado') { const A0 = aTela(quad[h.i]), B0 = aTela(quad[(h.i + 1) % 4]); if (Math.hypot(B0.x - A0.x, B0.y - A0.y) < 56) return; }
      const q = aTela(h.p), d = Math.hypot(sx - q.x, sy - q.y) - (h.tipo === 'canto' ? 3 : 0); if (d < md) { md = d; melhor = h; }
    });
    if (melhor) arr = { tipo: 'ponta', ponta: melhor, p0: p, q0: quad.map(o => Object.assign({}, o)) };
    else if (dentro) arr = { tipo: 'mover', p0: p, q0: quad.map(o => Object.assign({}, o)) };
    else if (zoom > 1) arr = { tipo: 'pan', s0: { x: sx, y: sy }, px0: panX, py0: panY }; // com zoom, um dedo fora do quadro passeia pela foto
    else arr = null;
    desenhar();
  });
  tela.addEventListener('pointermove', e => {
    const r = tela.getBoundingClientRect();
    if (dedos.has(e.pointerId)) dedos.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
    if (pinca && dedos.size >= 2) {
      const [a, b] = [...dedos.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const z = Math.max(1, Math.min(8, pinca.z0 * d / pinca.d0));
      // o ponto da foto que estava entre os dedos continua entre os dedos
      const fx = (pinca.m0.x - (baseX * pinca.z0 + pinca.px0)) / (escBase * pinca.z0), fy = (pinca.m0.y - (baseY * pinca.z0 + pinca.py0)) / (escBase * pinca.z0);
      zoom = z; panX = m.x - baseX * z - fx * escBase * z; panY = m.y - baseY * z - fy * escBase * z;
      if (zoom === 1) { panX = 0; panY = 0; }
      aplicarVista(); desenhar(); return;
    }
    if (!arr) return;
    const p = aFoto(e.clientX - r.left, e.clientY - r.top);
    if (arr.tipo === 'borracha') { apagar[apagar.length - 1].pts.push(p); desenhar(); return; }
    if (arr.tipo === 'pan') { panX = arr.px0 + (e.clientX - r.left - arr.s0.x); panY = arr.py0 + (e.clientY - r.top - arr.s0.y); aplicarVista(); desenhar(); return; }
    let dx = p.x - arr.p0.x, dy = p.y - arr.p0.y, novo = arr.q0.map(o => Object.assign({}, o));
    if (arr.tipo === 'mover') {
      // não deixa sair da foto
      const xs = novo.map(o => o.x), ys = novo.map(o => o.y);
      dx = Math.max(-Math.min(...xs), Math.min(foto.width - Math.max(...xs), dx));
      dy = Math.max(-Math.min(...ys), Math.min(foto.height - Math.max(...ys), dy));
      novo.forEach(o => { o.x += dx; o.y += dy; });
    } else if (arr.ponta.tipo === 'canto') {
      novo[arr.ponta.i] = prender({ x: arr.q0[arr.ponta.i].x + dx, y: arr.q0[arr.ponta.i].y + dy });
    } else {
      // lado: anda só na direção perpendicular a ele (sobe/desce reto, ou vai para os lados reto)
      const i = arr.ponta.i, a = arr.q0[i], b = arr.q0[(i + 1) % 4];
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
      const t = dx * nx + dy * ny;
      [i, (i + 1) % 4].forEach(k => { novo[k] = prender({ x: arr.q0[k].x + t * nx, y: arr.q0[k].y + t * ny }); });
    }
    if (valido(novo)) quad = novo;
    desenhar();
  });
  const fim = e => {
    dedos.delete(e.pointerId);
    if (dedos.size < 2) pinca = null;
    if (arr) { arr = null; desenhar(); }
  };
  tela.addEventListener('pointerup', fim); tela.addEventListener('pointercancel', fim);
  window.addEventListener('resize', () => {
    if (ov.hidden || !foto) return;
    if (ov.dataset.etapa === 'ajuste') { medir(true); desenhar(); }
  });

  function atualizarBorracha() {
    $('#capBorracha').classList.toggle('on', borracha);
    $('#capDica').textContent = borracha ? 'Passe o dedo sobre o que NÃO faz parte da conta.'
      : 'Enquadre só a conta: puxe os cantos (pode entortar) ou os meios dos lados (anda reto). Dois dedos dão zoom.';
    if (foto && quad) desenhar();
  }
  $('#capBorracha').addEventListener('click', () => { borracha = !borracha; atualizarBorracha(); });
  $('#capDesfazer').addEventListener('click', () => { apagar.pop(); desenhar(); });

  // ---------------- leitura ----------------
  function ler() {
    let r = null;
    try { r = LeituraFoto.lerQuad(foto, quad, apagar); } catch (e) { r = null; }
    // mostra o pedaço já endireitado, do jeito que foi lido
    try {
      const R = LeituraFoto.recortarQuad(foto, quad, apagar), pv = $('#capPrev');
      const k = Math.min(1, 640 / R.img.width, 160 / R.img.height);
      const t = document.createElement('canvas'); t.width = R.img.width; t.height = R.img.height; t.getContext('2d').putImageData(R.img, 0, 0);
      pv.width = Math.max(1, Math.round(R.img.width * k)); pv.height = Math.max(1, Math.round(R.img.height * k));
      pv.getContext('2d').drawImage(t, 0, 0, pv.width, pv.height);
    } catch (_) {}
    lido = r;
    etapa('res');
    if (!r || !r.tree.length) {
      $('#capLido').textContent = 'Não encontrei uma conta nessa parte da foto.';
      $('#capRes').textContent = 'Ajuste o recorte, use a borracha ou tire outra foto.';
      $('#capUsar').disabled = true;
      return;
    }
    const c = MathCore.computeItems(r.items);
    $('#capLido').textContent = c.exprTxt || r.symbols.slice().sort((a, b) => a.x - b.x).map(s => s.cls).join(' ');
    let res = '';
    if (c.status === 'value') res = '= ' + MathCore.fmt(c.value);
    else if (c.status === 'eq' && c.sol.roots.length) res = c.sol.roots.map(v => 'x = ' + MathCore.fmt(v)).join('   ');
    else if (c.status === 'check') res = c.ok ? 'Verdadeiro' : 'Falso';
    else res = 'Conta incompleta — dá para completar na folha.';
    $('#capRes').textContent = res;
    $('#capUsar').disabled = false;
  }
  function usar() {
    if (!lido || !lido.tree.length) return;
    A.loadTree(lido.tree);
    fechar();
    aviso('Conta lida da foto. Confira e, se precisar, corrija na folha.', 'ok');
  }

  // ---------------- botões ----------------
  $('#capFechar').addEventListener('click', fechar);
  $('#capFechar2').addEventListener('click', fechar);
  $('#capFoto').addEventListener('click', capturar);
  $('#capGaleria').addEventListener('click', () => $('#capArquivo').click());
  $('#capRefazer').addEventListener('click', () => { etapa('cam'); ligarCamera(); });
  $('#capLer').addEventListener('click', ler);
  $('#capVoltar').addEventListener('click', () => { etapa('ajuste'); medir(true); desenhar(); });
  $('#capUsar').addEventListener('click', usar);
  const mi = $('#menuCapturar');
  if (mi) mi.addEventListener('click', () => { const m = $('#menu'); if (m) m.hidden = true; abrir(); });

  window.CalcCaptura = { abrir, fechar, usarImagem, aTela, get quad() { return quad; }, set quad(q) { quad = q; desenhar(); }, get escala() { return foto ? foto.width : 0; }, ler, usar };
})();
