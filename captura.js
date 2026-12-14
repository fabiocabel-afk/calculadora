/* Calc à Mão — Capturar conta pela câmera (ou foto da galeria)
 * 1) câmera  →  2) ajuste: recorte (cantos/arrastar) e borracha para tirar o que não é da conta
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
  let crop = null, apagar = [], borracha = false, lido = null;
  let esc = 1, offX = 0, offY = 0;          // foto → tela

  function aviso(t, tipo) {
    const el = $('#toast'); el.textContent = t; el.className = 'toast ' + (tipo || ''); el.hidden = false;
    clearTimeout(aviso._t); aviso._t = setTimeout(() => { el.hidden = true; }, tipo === 'err' ? 5000 : 2600);
  }
  function etapa(n) {
    ov.dataset.etapa = n;
    ['cam', 'sel', 'ajuste', 'res'].forEach(e => { $('#cap-' + e).hidden = e !== n; });
  }

  // ---------------- abrir / fechar ----------------
  async function abrir() {
    ov.hidden = false; document.body.classList.add('painel-aberto');
    foto = null; apagar = []; crop = null; lido = null; blocos = []; escolhido = -1;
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
    crop = null; blocos = []; escolhido = -1;
    etapa('sel');
    $('#capSelMsg').textContent = 'Lendo a foto…';
    $('#capSelInfo').hidden = true; $('#capSelUsar').disabled = true;
    requestAnimationFrame(() => { medirSel(); desenharSel(); setTimeout(analisar, 30); });
  }

  // ---------------- escolher a conta (como o "selecionar texto" do Google) ----------------
  // a foto inteira é lida; cada conta encontrada vira uma caixinha que dá para tocar
  const selTela = $('#capSelTela'), sg = selTela.getContext('2d');
  let blocos = [], escolhido = -1, sEsc = 1, sX = 0, sY = 0;
  function analisar() {
    let r = null;
    try { r = LeituraFoto.analisarFoto(foto); } catch (e) { r = null; }
    blocos = (r && r.blocos) || [];
    if (!blocos.length) {
      // nada encontrado: vai para o recorte manual
      crop = { x: foto.width * 0.05, y: foto.height * 0.2, w: foto.width * 0.9, h: foto.height * 0.6 };
      $('#capRefazer').textContent = 'Outra foto';
      etapa('ajuste'); medir(); desenhar();
      aviso('Não achei contas na foto. Enquadre a conta à mão.');
      return;
    }
    blocos.forEach(b => { b.texto = textoConta(b.calc, b.leitura); });
    escolhido = blocos.length === 1 ? 0 : -1;
    atualizarSel();
  }
  function textoConta(c, r) {
    let res = '';
    if (c.status === 'value') res = '= ' + MathCore.fmt(c.value);
    else if (c.status === 'eq' && c.sol && c.sol.roots.length) res = c.sol.roots.map(v => 'x = ' + MathCore.fmt(v)).join('   ');
    else if (c.status === 'check') res = c.ok ? 'Verdadeiro' : 'Falso';
    else res = 'Conta incompleta — dá para completar na folha.';
    return { lido: c.exprTxt || r.symbols.slice().sort((a, b) => a.x - b.x).map(s => s.cls).join(' '), res, ok: c.status === 'value' || c.status === 'eq' || c.status === 'check' };
  }
  function atualizarSel() {
    const n = blocos.length;
    $('#capSelMsg').textContent = escolhido < 0
      ? (n === 1 ? 'Encontrei 1 conta. Toque nela.' : 'Encontrei ' + n + ' contas. Toque na que você quer.')
      : 'Conta escolhida. Toque em outra para trocar.';
    const b = blocos[escolhido];
    $('#capSelInfo').hidden = !b;
    if (b) { $('#capSelLido').textContent = b.texto.lido; $('#capSelRes').textContent = b.texto.res; }
    $('#capSelUsar').disabled = !b;
    medirSel(); desenharSel();
  }
  function medirSel() {
    if (!foto) return;
    const r = selTela.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    selTela.width = Math.max(1, Math.round(r.width * dpr)); selTela.height = Math.max(1, Math.round(r.height * dpr));
    sEsc = Math.min(r.width / foto.width, r.height / foto.height);
    sX = (r.width - foto.width * sEsc) / 2; sY = (r.height - foto.height * sEsc) / 2;
    sg.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const caixaTela = b => {
    const m = 4; // folga para facilitar o toque
    return { x: sX + b.rect.x * sEsc - m, y: sY + b.rect.y * sEsc - m, w: b.rect.w * sEsc + 2 * m, h: b.rect.h * sEsc + 2 * m };
  };
  function desenharSel() {
    if (!foto) return;
    const r = selTela.getBoundingClientRect();
    sg.clearRect(0, 0, r.width, r.height);
    sg.drawImage(foto, sX, sY, foto.width * sEsc, foto.height * sEsc);
    if (!blocos.length) return;
    // escurece tudo e "acende" as contas
    sg.save(); sg.fillStyle = 'rgba(10,4,20,.5)'; sg.beginPath(); sg.rect(0, 0, r.width, r.height);
    blocos.forEach(b => { const c = caixaTela(b); rr(sg, c.x, c.y, c.w, c.h, 8, true); });
    sg.fill('evenodd'); sg.restore();
    blocos.forEach((b, i) => {
      const c = caixaTela(b), sel = i === escolhido;
      sg.save();
      if (sel) { sg.fillStyle = 'rgba(100,42,144,.22)'; sg.beginPath(); rr(sg, c.x, c.y, c.w, c.h, 8); sg.fill(); }
      sg.lineWidth = sel ? 3.5 : 2; sg.strokeStyle = sel ? '#EC357D' : (b.texto.ok ? '#99CC33' : '#FF9901');
      sg.beginPath(); rr(sg, c.x, c.y, c.w, c.h, 8); sg.stroke();
      // número da conta, no canto
      const t = String(i + 1), R = 11;
      sg.fillStyle = sel ? '#EC357D' : '#642A90'; sg.beginPath(); sg.arc(c.x + 2, c.y + 2, R, 0, Math.PI * 2); sg.fill();
      sg.fillStyle = '#fff'; sg.font = '700 12px system-ui, sans-serif'; sg.textAlign = 'center'; sg.textBaseline = 'middle';
      sg.fillText(t, c.x + 2, c.y + 2.5);
      sg.restore();
    });
  }
  function rr(g2, x, y, w, h, r) {
    g2.moveTo(x + r, y);
    g2.arcTo(x + w, y, x + w, y + h, r); g2.arcTo(x + w, y + h, x, y + h, r);
    g2.arcTo(x, y + h, x, y, r); g2.arcTo(x, y, x + w, y, r); g2.closePath();
  }
  selTela.addEventListener('click', e => {
    if (!blocos.length) return;
    const r = selTela.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    // a caixa tocada (ou a mais perto, se o toque caiu um pouquinho fora)
    let melhor = -1, md = 1e9;
    blocos.forEach((b, i) => {
      const c = caixaTela(b);
      const dx = Math.max(c.x - x, 0, x - (c.x + c.w)), dy = Math.max(c.y - y, 0, y - (c.y + c.h));
      const d = Math.hypot(dx, dy);
      if (d < md) { md = d; melhor = i; }
    });
    if (md > 28) return;
    escolhido = melhor === escolhido ? -1 : melhor;
    atualizarSel();
  });
  function usarEscolhido() {
    const b = blocos[escolhido]; if (!b) return;
    lido = b.leitura; usar();
  }
  function manual() {
    const b = blocos[escolhido];
    if (b) { const m = 0.3 * Math.min(b.rect.h, 200); crop = { x: Math.max(0, b.rect.x - m), y: Math.max(0, b.rect.y - m) }; crop.w = Math.min(foto.width, b.rect.x + b.rect.w + m) - crop.x; crop.h = Math.min(foto.height, b.rect.y + b.rect.h + m) - crop.y; }
    else crop = autoRecorte() || { x: foto.width * 0.05, y: foto.height * 0.2, w: foto.width * 0.9, h: foto.height * 0.6 };
    $('#capRefazer').textContent = 'Voltar';
    etapa('ajuste'); requestAnimationFrame(() => { medir(); desenhar(); });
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

  // recorte automático: acha onde está a tinta (lendo a foto inteira reduzida)
  function autoRecorte() {
    if (blocos.length) {
      const x0 = Math.min(...blocos.map(b => b.rect.x)), y0 = Math.min(...blocos.map(b => b.rect.y));
      const x1 = Math.max(...blocos.map(b => b.rect.x + b.rect.w)), y1 = Math.max(...blocos.map(b => b.rect.y + b.rect.h));
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    try {
      const r = LeituraFoto.lerRegiao(foto, { x: 0, y: 0, w: foto.width, h: foto.height }, []);
      if (!r.symbols.length) return null;
      const k = Math.min(1, 1400 / foto.width, 700 / foto.height);
      const xs = r.symbols.map(s => s.x / k), ys = r.symbols.map(s => s.y / k);
      const x1 = Math.max(...r.symbols.map(s => (s.x + s.w) / k)), y1 = Math.max(...r.symbols.map(s => (s.y + s.h) / k));
      const x0 = Math.min(...xs), y0 = Math.min(...ys);
      const m = 0.25 * (r.lineH || 40) / k;
      const c = { x: Math.max(0, x0 - m), y: Math.max(0, y0 - m) };
      c.w = Math.min(foto.width, x1 + m) - c.x; c.h = Math.min(foto.height, y1 + m) - c.y;
      if (c.w < 20 || c.h < 20) return null;
      return c;
    } catch (_) { return null; }
  }

  // ---------------- tela de ajuste ----------------
  function medir() {
    const r = tela.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    tela.width = Math.round(r.width * dpr); tela.height = Math.round(r.height * dpr);
    esc = Math.min(r.width / foto.width, r.height / foto.height);
    offX = (r.width - foto.width * esc) / 2; offY = (r.height - foto.height * esc) / 2;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const aTela = p => ({ x: offX + p.x * esc, y: offY + p.y * esc });
  const aFoto = (sx, sy) => ({ x: (sx - offX) / esc, y: (sy - offY) / esc });
  function desenhar() {
    if (!foto) return;
    const r = tela.getBoundingClientRect();
    g.clearRect(0, 0, r.width, r.height);
    g.drawImage(foto, offX, offY, foto.width * esc, foto.height * esc);
    // borracha (branco por cima)
    g.save(); g.strokeStyle = '#ffffff'; g.lineCap = 'round'; g.lineJoin = 'round';
    apagar.forEach(st => { g.lineWidth = st.r * 2 * esc; g.beginPath(); st.pts.forEach((p, i) => { const q = aTela(p); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); if (st.pts.length === 1) { const q = aTela(st.pts[0]); g.lineTo(q.x + 0.1, q.y); } g.stroke(); });
    g.restore();
    // escurece fora do recorte
    const a = aTela(crop), b = aTela({ x: crop.x + crop.w, y: crop.y + crop.h });
    g.save(); g.fillStyle = 'rgba(10,4,20,.55)';
    g.fillRect(0, 0, r.width, a.y); g.fillRect(0, b.y, r.width, r.height - b.y);
    g.fillRect(0, a.y, a.x, b.y - a.y); g.fillRect(b.x, a.y, r.width - b.x, b.y - a.y);
    g.strokeStyle = '#99CC33'; g.lineWidth = 2.5; g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    g.fillStyle = '#99CC33';
    [[a.x, a.y], [b.x, a.y], [a.x, b.y], [b.x, b.y]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2); g.fill(); });
    g.restore();
  }
  // arrastar cantos / o recorte inteiro; ou passar a borracha
  let arr = null;
  tela.addEventListener('pointerdown', e => {
    if (!foto) return;
    e.preventDefault(); tela.setPointerCapture(e.pointerId);
    const r = tela.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    const p = aFoto(sx, sy);
    if (borracha) { apagar.push({ r: 16 / esc, pts: [p] }); arr = { tipo: 'borracha' }; desenhar(); return; }
    const a = aTela(crop), b = aTela({ x: crop.x + crop.w, y: crop.y + crop.h });
    const cantos = [['tl', a.x, a.y], ['tr', b.x, a.y], ['bl', a.x, b.y], ['br', b.x, b.y]];
    const c = cantos.find(([, x, y]) => Math.hypot(sx - x, sy - y) < 32);
    if (c) arr = { tipo: c[0] };
    else if (sx > a.x && sx < b.x && sy > a.y && sy < b.y) arr = { tipo: 'mover', p0: p, c0: Object.assign({}, crop) };
    else arr = null;
  });
  tela.addEventListener('pointermove', e => {
    if (!arr) return;
    const r = tela.getBoundingClientRect();
    const p = aFoto(e.clientX - r.left, e.clientY - r.top);
    const W = foto.width, H = foto.height, min = 30;
    if (arr.tipo === 'borracha') { apagar[apagar.length - 1].pts.push(p); desenhar(); return; }
    if (arr.tipo === 'mover') {
      crop.x = Math.max(0, Math.min(W - crop.w, arr.c0.x + p.x - arr.p0.x));
      crop.y = Math.max(0, Math.min(H - crop.h, arr.c0.y + p.y - arr.p0.y));
    } else {
      let x0 = crop.x, y0 = crop.y, x1 = crop.x + crop.w, y1 = crop.y + crop.h;
      const px = Math.max(0, Math.min(W, p.x)), py = Math.max(0, Math.min(H, p.y));
      if (arr.tipo[1] === 'l') x0 = Math.min(px, x1 - min); else x1 = Math.max(px, x0 + min);
      if (arr.tipo[0] === 't') y0 = Math.min(py, y1 - min); else y1 = Math.max(py, y0 + min);
      crop = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    desenhar();
  });
  const fim = () => { arr = null; };
  tela.addEventListener('pointerup', fim); tela.addEventListener('pointercancel', fim);
  window.addEventListener('resize', () => {
    if (ov.hidden || !foto) return;
    if (ov.dataset.etapa === 'ajuste') { medir(); desenhar(); }
    if (ov.dataset.etapa === 'sel') { medirSel(); desenharSel(); }
  });

  function atualizarBorracha() {
    $('#capBorracha').classList.toggle('on', borracha);
    $('#capDica').textContent = borracha ? 'Passe o dedo sobre o que NÃO faz parte da conta.' : 'Arraste os cantos verdes para enquadrar só a conta.';
  }
  $('#capBorracha').addEventListener('click', () => { borracha = !borracha; atualizarBorracha(); });
  $('#capDesfazer').addEventListener('click', () => { apagar.pop(); desenhar(); });

  // ---------------- leitura ----------------
  function ler() {
    let r;
    try {
      // recorte com a borracha aplicada → procura as contas nele (tira letras em bolinha, sujeira…)
      const c = document.createElement('canvas'); c.width = Math.round(crop.w); c.height = Math.round(crop.h);
      const g2 = c.getContext('2d'); g2.fillStyle = '#fff'; g2.fillRect(0, 0, c.width, c.height);
      g2.drawImage(foto, crop.x, crop.y, crop.w, crop.h, 0, 0, c.width, c.height);
      if (apagar.length) {
        g2.lineCap = 'round'; g2.lineJoin = 'round';
        apagar.forEach(st => {
          // pinta com a cor do papel perto do traço
          const p0 = st.pts[0], d = g2.getImageData(Math.max(0, Math.min(c.width - 1, Math.round(p0.x - crop.x))), Math.max(0, Math.min(c.height - 1, Math.round(p0.y - crop.y - st.r * 1.5))), 1, 1).data;
          g2.strokeStyle = 'rgb(' + d[0] + ',' + d[1] + ',' + d[2] + ')';
          g2.lineWidth = st.r * 2; g2.beginPath();
          st.pts.forEach((p, i) => { if (i) g2.lineTo(p.x - crop.x, p.y - crop.y); else g2.moveTo(p.x - crop.x, p.y - crop.y); });
          if (st.pts.length === 1) g2.lineTo(st.pts[0].x - crop.x + 0.1, st.pts[0].y - crop.y);
          g2.stroke();
        });
      }
      const A = LeituraFoto.analisarFoto(c);
      // um bloco só: é ele. Vários: o maior (a conta enquadrada costuma ser a principal)
      if (A.blocos.length) r = A.blocos.slice().sort((a, b) => b.rect.w * b.rect.h - a.rect.w * a.rect.h)[0].leitura;
      if (A.blocos.length > 1) {
        const r2 = LeituraFoto.lerRegiao(foto, crop, apagar);
        if (r2 && r2.symbols.length > r.symbols.length) r = r2;
      }
      if (!r) r = LeituraFoto.lerRegiao(foto, crop, apagar);
    } catch (e) { try { r = LeituraFoto.lerRegiao(foto, crop, apagar); } catch (_) { r = null; } }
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
  $('#capRefazer').addEventListener('click', () => {
    if (blocos.length) { etapa('sel'); atualizarSel(); return; } // volta para a escolha das contas
    etapa('cam'); ligarCamera();
  });
  $('#capSelRefazer').addEventListener('click', () => { etapa('cam'); ligarCamera(); });
  $('#capSelManual').addEventListener('click', manual);
  $('#capSelUsar').addEventListener('click', usarEscolhido);
  $('#capLer').addEventListener('click', ler);
  $('#capVoltar').addEventListener('click', () => { etapa('ajuste'); medir(); desenhar(); });
  const voltarSel = $('#capVoltarSel');
  if (voltarSel) voltarSel.addEventListener('click', () => { etapa('sel'); atualizarSel(); });
  $('#capUsar').addEventListener('click', usar);
  const mi = $('#menuCapturar');
  if (mi) mi.addEventListener('click', () => { const m = $('#menu'); if (m) m.hidden = true; abrir(); });

  window.CalcCaptura = { abrir, fechar, usarImagem, aTela, get blocos() { return blocos; }, escolher(i) { escolhido = i; atualizarSel(); }, caixaTela, manual, get crop() { return crop; }, set crop(c) { crop = c; desenhar(); }, ler, usar };
})();
