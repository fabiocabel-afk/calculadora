/* MathTouch — menu, histórico (recentes), cálculos salvos, favoritos e compartilhar */
(function () {
  'use strict';
  const KEY = 'calcmao.v1.calculos';
  const MAX_RECENTES = 100;
  const A = window.__calcApi;
  const $ = s => document.querySelector(s);
  if (!A) return;

  const ICON_STAR = '<svg viewBox="0 0 24 24"><path d="M12 17.3 18.2 21l-1.6-7 5.4-4.7-7.2-.6L12 2 9.2 8.7 2 9.3l5.4 4.7-1.6 7z"/></svg>';
  const ICON_SHARE = '<svg viewBox="0 0 24 24"><path d="M18 16a3 3 0 0 0-2.4 1.2l-6.7-3.4a3 3 0 0 0 0-1.6l6.7-3.4A3 3 0 1 0 15 7l-6.7 3.4a3 3 0 1 0 0 3.2L15 17a3 3 0 1 0 3-1z"/></svg>';
  const ICON_OPEN = '<svg viewBox="0 0 24 24"><path d="M3 17.3V21h3.8L17.8 9.9l-3.7-3.7L3 17.3zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8 3.7 3.7L20.7 7z"/></svg>';
  const ICON_SAVE = '<svg viewBox="0 0 24 24"><path d="M17 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7l-4-4zm-5 16a3 3 0 1 1 0-6 3 3 0 0 1 0 6zm3-10H5V5h10v4z"/></svg>';
  const ICON_TRASH = '<svg viewBox="0 0 24 24"><path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>';
  const ICON_PIN = '<svg viewBox="0 0 24 24"><path d="M16 3H8v2h1v6l-3 3v2h5.2v5h1.6v-5H18v-2l-3-3V5h1V3z"/></svg>';
  const ICON_PASTA = '<svg viewBox="0 0 24 24"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>';
  const ICON_CHEV = '<svg viewBox="0 0 24 24"><path d="M9.3 6.7 10.7 5.3 17.4 12l-6.7 6.7-1.4-1.4 5.3-5.3z"/></svg>';
  const ICON_MAIS = '<svg viewBox="0 0 24 24"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>';
  const ICON_CHECK = '<svg viewBox="0 0 24 24"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>';
  const ICON_X = '<svg viewBox="0 0 24 24"><path d="M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"/></svg>';
  const ICON_ALCA = '<svg viewBox="0 0 24 24"><path d="M9 6a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm9 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM9 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm9 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM9 18a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm9 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z"/></svg>';
  const VAZIO = {
    recentes: ['<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm.5 5H11v6l5.2 3.2.8-1.3-4.5-2.7V7z"/></svg>', 'Nenhum cálculo ainda.<br>As contas que você fizer aparecem aqui sozinhas.'],
    salvos: ['<svg viewBox="0 0 24 24"><path d="M17 3H7a2 2 0 0 0-2 2v16l7-3 7 3V5a2 2 0 0 0-2-2z"/></svg>', 'Nenhum cálculo salvo.<br>Use o menu ☰ → “Salvar cálculo” para guardar com um nome.'],
    favoritos: [ICON_STAR, 'Nenhum favorito.<br>Toque na estrela de um cálculo para favoritar.'],
    pastas: [ICON_PASTA, 'Nenhuma pasta ainda.<br>Segure o dedo num cálculo para selecionar e toque em <b>Pasta</b> — ou crie uma pasta aqui em cima.'],
    pasta: [ICON_PASTA, 'Esta pasta está vazia.<br>Nos Recentes ou Salvos, segure o dedo num cálculo e toque em <b>Pasta</b> para colocar aqui.']
  };

  // ---------------- armazenamento ----------------
  function ler() {
    try {
      const a = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(a) ? a.filter(x => x && x.id && Array.isArray(x.tree)) : [];
    } catch (e) { return []; }
  }
  let itens = ler();
  // grava e confere; se falhar, nada do que já estava salvo é perdido
  function gravar(novos) {
    try {
      const txt = JSON.stringify(novos);
      localStorage.setItem(KEY, txt);
      if (localStorage.getItem(KEY) !== txt) throw new Error('conferência falhou');
      itens = novos;
      return true;
    } catch (e) {
      aviso('Não foi possível salvar (memória do navegador cheia ou bloqueada). Nada do que já estava salvo foi perdido.', 'err');
      return false;
    }
  }
  // ---------------- pastas ----------------
  // cada cálculo fica em no máximo uma pasta (campo "pasta" no próprio cálculo);
  // a lista de pastas (nome) fica numa chave própria
  const KEY_PASTAS = 'calcmao.v1.pastas';
  function lerPastas() {
    try { const a = JSON.parse(localStorage.getItem(KEY_PASTAS) || '[]'); return Array.isArray(a) ? a.filter(p => p && p.id && typeof p.nome === 'string') : []; }
    catch (e) { return []; }
  }
  let pastas = lerPastas();
  function gravarPastas(novas) {
    try {
      const txt = JSON.stringify(novas);
      localStorage.setItem(KEY_PASTAS, txt);
      if (localStorage.getItem(KEY_PASTAS) !== txt) throw new Error('conferência falhou');
      pastas = novas; return true;
    } catch (e) { aviso('Não foi possível salvar a pasta. Nada do que já estava salvo foi perdido.', 'err'); return false; }
  }
  const pastaDe = id => pastas.find(p => p.id === id);
  const nomePasta = x => { const p = x && x.pasta && pastaDe(x.pasta); return p ? p.nome : ''; };
  const pastasOrdenadas = () => pastas.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base', numeric: true }));
  const contarPasta = id => itens.filter(x => x.pasta === id).length;
  const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const dataTxt = iso => { try { return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------------- recentes automáticos ----------------
  let atualId = null, tRec = null;
  function registrarRecente(dado) {
    tRec = null;
    const st = dado || A.state();
    if (!st.ok) return;
    const json = JSON.stringify(st.tree);
    const agora = new Date().toISOString();
    const copia = itens.map(x => Object.assign({}, x));
    let e = atualId && copia.find(x => x.id === atualId && x.kind === 'recent');
    if (e) {
      if (JSON.stringify(e.tree) === json && e.res === st.res) return;
      Object.assign(e, { tree: st.tree, expr: st.expr, res: st.res, date: agora });
    } else {
      const ult = copia.filter(x => x.kind === 'recent').sort((a, b) => b.date.localeCompare(a.date))[0];
      if (ult && JSON.stringify(ult.tree) === json) { atualId = ult.id; return; }
      e = { id: novoId(), kind: 'recent', tree: st.tree, expr: st.expr, res: st.res, date: agora, fav: false };
      copia.push(e); atualId = e.id;
    }
    // limita os recentes (favoritos e os que estão numa pasta nunca são apagados sozinhos)
    const rec = copia.filter(x => x.kind === 'recent' && !x.fav && !(x.pasta && pastaDe(x.pasta))).sort((a, b) => b.date.localeCompare(a.date));
    const sobra = new Set(rec.slice(MAX_RECENTES).map(x => x.id));
    gravar(copia.filter(x => !sobra.has(x.id)));
    if (!$('#painel').hidden && aba === 'recentes' && !detalheId) listar();
  }

  // ---------------- aviso rápido ----------------
  let tAviso = null;
  function aviso(txt, tipo) {
    const t = $('#toast');
    t.textContent = txt; t.className = 'toast ' + (tipo || ''); t.hidden = false;
    clearTimeout(tAviso); tAviso = setTimeout(() => { t.hidden = true; }, tipo === 'err' ? 5000 : 2200);
  }

  // ---------------- menu ----------------
  const menu = $('#menu'), menuBtn = $('#menuBtn');
  function menuAbrir(abrir) {
    menu.hidden = !abrir; menuBtn.setAttribute('aria-expanded', abrir ? 'true' : 'false');
  }
  menuBtn.addEventListener('click', e => { e.stopPropagation(); menuAbrir(menu.hidden); });
  document.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !menuBtn.contains(e.target)) menuAbrir(false); }, true);
  menu.addEventListener('click', e => {
    const b = e.target.closest('button[data-m]'); if (!b) return;
    const m = b.dataset.m;
    if (m === 'milhar') { A.setMilhar(!A.milhar()); return; } // chave: o menu fica aberto para ver a mudança
    menuAbrir(false);
    if (m === 'tema') A.setTheme(!A.isDark());
    else if (m === 'salvar') abrirSalvar();
    else if (m === 'compartilhar') abrirCompartilhar();
    else abrirPainel(m);
  });

  // ---------------- janela "Salvar cálculo" ----------------
  let salvarDe = null; // item recente a partir do qual se salva (ou null = conta da folha)
  function abrirSalvar(deItem) {
    let tree, expr, res;
    if (deItem) { tree = deItem.tree; expr = deItem.expr; res = deItem.res; }
    else {
      const st = A.state();
      if (st.empty) { aviso('Escreva uma conta na folha primeiro.'); return; }
      registrarRecente();
      tree = st.tree; expr = st.expr; res = st.res;
    }
    salvarDe = { tree, expr, res, daFolha: !deItem };
    $('#sConta').textContent = expr + '  ' + (res || '');
    const ab = !deItem && itemAberto();
    $('#sNome').value = ab ? ab.name : ''; $('#sObs').value = ab ? (ab.note || '') : '';
    $('#modalSalvar').hidden = false;
    setTimeout(() => $('#sNome').focus(), 60);
  }
  function fecharSalvar() { $('#modalSalvar').hidden = true; salvarDe = null; }
  $('#sCancelar').addEventListener('click', fecharSalvar);
  $('#modalSalvar').addEventListener('pointerdown', e => { if (e.target.id === 'modalSalvar') fecharSalvar(); });
  $('#sNome').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#sOk').click(); } });
  $('#sOk').addEventListener('click', () => {
    if (!salvarDe) return;
    const nome = $('#sNome').value.trim();
    if (!nome) { aviso('Dê um nome para o cálculo.', 'err'); $('#sNome').focus(); return; }
    const e = { id: novoId(), kind: 'saved', name: nome, note: $('#sObs').value.trim(), tree: salvarDe.tree, expr: salvarDe.expr, res: salvarDe.res, date: new Date().toISOString(), fav: false };
    if (gravar(itens.concat([e]))) {
      if (salvarDe.daFolha) definirAberto(e.id);
      fecharSalvar();
      aviso('Cálculo salvo: ' + nome, 'ok');
      if (!$('#painel').hidden) { if (detalheId) abrirDetalhe(e.id); else listar(); }
    }
  });

  // ---------------- painel (Recentes / Salvos / Favoritos) ----------------
  const painel = $('#painel'), lista = $('#lista'), detalhe = $('#detalhe');
  let aba = 'recentes', detalheId = null, pastaAberta = null;
  function abrirPainel(qual) {
    aba = qual || 'recentes'; detalheId = null; pastaAberta = null;
    painel.hidden = false; document.body.classList.add('painel-aberto');
    try { history.pushState({ calcPainel: 1 }, ''); } catch (_) { /* ok */ }
    listar();
  }
  function fecharPainel() {
    painel.hidden = true; document.body.classList.remove('painel-aberto'); detalheId = null; pastaAberta = null; sairSel(true);
  }
  $('#pVoltar').addEventListener('click', () => {
    if (selIds) { sairSel(); return; }
    if (detalheId) { detalheId = null; listar(); return; }
    if (pastaAberta) { pastaAberta = null; listar(); return; }
    if (history.state && history.state.calcPainel) history.back(); else fecharPainel();
  });
  window.addEventListener('popstate', () => {
    if (pularPop) { pularPop = false; return; }
    if (!$('#resMenu').hidden) { fecharResMenu(true); return; }
    if (!$('#modalSalvar').hidden) { fecharSalvar(); return; }
    if (!$('#modalApp').hidden) { fecharApp(); return; }
    if (!$('#modalShare').hidden) { fecharCompartilhar(); return; }
    const manter = () => { try { history.pushState({ calcPainel: 1 }, ''); } catch (_) { /* ok */ } };
    if (!$('#modalCopiar').hidden) { fecharCopiar(); if (!painel.hidden) manter(); return; }
    if (!$('#modalPasta').hidden) { fecharEscolha(); if (!painel.hidden) manter(); return; }
    if (!$('#modalNome').hidden) { fecharNome(); if (!painel.hidden) manter(); return; }
    // dentro de um cálculo ou de uma pasta, o voltar do celular volta uma etapa
    if (!painel.hidden && !selIds && detalheId) { detalheId = null; listar(); manter(); return; }
    if (!painel.hidden && !selIds && pastaAberta) { pastaAberta = null; listar(); manter(); return; }
    // voltar do celular com cálculos selecionados: só cancela a seleção (o painel continua aberto)
    if (!painel.hidden && selIds) { sairSel(); try { history.pushState({ calcPainel: 1 }, ''); } catch (_) { /* ok */ } return; }
    if (!painel.hidden) fecharPainel();
  });
  $('#abas').addEventListener('click', e => {
    const b = e.target.closest('button[data-aba]'); if (!b) return;
    aba = b.dataset.aba; detalheId = null; pastaAberta = null; sairSel(true); listar();
  });

  // ---------------- seleção de vários cálculos ----------------
  // segurar o dedo num cálculo entra no modo de seleção; sem soltar, arrastar marca os outros
  // pelo caminho; depois, cada toque marca/desmarca. A barra embaixo das abas mostra a contagem,
  // Compartilhar (todos numa folha só), Excluir e o X para cancelar.
  let selIds = null, engolirClique = false;
  const barSel = $('#hSel');
  function atualizarBarSel() {
    const n = selIds ? selIds.size : 0;
    barSel.hidden = !selIds; painel.classList.toggle('selecionando', !!selIds);
    $('#hsN').textContent = String(n);
    $('#hsX').setAttribute('aria-label', 'Cancelar seleção (' + n + (n === 1 ? ' selecionado)' : ' selecionados)'));
    desarmarExcluir();
    lista.querySelectorAll('.card').forEach(c => c.classList.toggle('sel', !!selIds && selIds.has(c.dataset.id)));
  }
  function entrarSel(id) {
    if (!selIds) selIds = new Set();
    selIds.add(id); atualizarBarSel();
  }
  function alternarSel(id) {
    if (!selIds) return;
    if (selIds.has(id)) selIds.delete(id); else selIds.add(id);
    if (!selIds.size) { sairSel(); return; } // tirou o último: sai do modo de seleção
    atualizarBarSel();
  }
  function sairSel(semRedesenhar) {
    if (!selIds) return;
    selIds = null; varre = null;
    if (!semRedesenhar) atualizarBarSel(); else { barSel.hidden = true; painel.classList.remove('selecionando'); }
  }
  const selecionados = () => doAba().filter(x => selIds && selIds.has(x.id)); // na ordem em que aparecem na lista
  let armado = null;
  function desarmarExcluir() {
    if (armado) { clearTimeout(armado); armado = null; }
    const b = $('#hsExc'); b.classList.remove('armado'); b.lastChild.textContent = 'Excluir';
  }
  $('#hsX').addEventListener('click', () => sairSel());
  $('#hsPasta').addEventListener('click', () => { const l = selecionados(); if (l.length) escolherPasta(l.map(x => x.id)); });
  $('#hsExc').addEventListener('click', ev => {
    if (!selIds || !selIds.size) return;
    const b = ev.currentTarget, n = selIds.size;
    if (!armado) { // primeiro toque só arma: excluir é sério
      b.classList.add('armado'); b.lastChild.textContent = 'Confirmar (' + n + ')';
      armado = setTimeout(desarmarExcluir, 4000); return;
    }
    const tirar = new Set(selIds);
    if (gravar(itens.filter(i => !tirar.has(i.id)))) {
      if (abertoId && tirar.has(abertoId)) definirAberto(null);
      sairSel(true); listar();
      aviso(n === 1 ? 'Cálculo excluído' : n + ' cálculos excluídos');
    }
  });
  $('#hsComp').addEventListener('click', async () => {
    const l = selecionados(); if (!l.length) return;
    const ok = await compartilharVarios(l.map(paraCompartilhar));
    if (ok) { sairSel(); }
  });

  // segurar uma pasta: opções (renomear / excluir)
  let pcToque = null;
  lista.addEventListener('pointerdown', e => {
    const pc = e.target.closest('.pcard'); if (!pc) return;
    const t = { id: e.pointerId, x: e.clientX, y: e.clientY, feito: false };
    t.timer = setTimeout(() => { if (pcToque !== t) return; t.feito = true; limparSelecaoTexto(); if (navigator.vibrate) try { navigator.vibrate(25); } catch (_) {} opcoesPasta(pc.dataset.pasta); }, 500);
    pcToque = t;
  });
  lista.addEventListener('pointermove', e => { if (pcToque && !pcToque.feito && e.pointerId === pcToque.id && Math.hypot(e.clientX - pcToque.x, e.clientY - pcToque.y) > 10) { clearTimeout(pcToque.timer); pcToque = null; } });
  const fimPc = e => { if (pcToque && e.pointerId === pcToque.id) { clearTimeout(pcToque.timer); if (!pcToque.feito) pcToque = null; else setTimeout(() => { pcToque = null; }, 350); } };
  lista.addEventListener('pointerup', fimPc); lista.addEventListener('pointercancel', fimPc);
  lista.addEventListener('contextmenu', e => { if (e.target.closest('.pcard')) e.preventDefault(); });

  // segurar 0,5 s
  let toque = null, varre = null, rolaTimer = null;
  lista.addEventListener('pointerdown', e => {
    if (e.button > 0 || e.target.closest('[data-alca]') && !selIds) return;
    const c = e.target.closest('.card'); if (!c) return;
    const t = { id: e.pointerId, x: e.clientX, y: e.clientY, card: c };
    t.timer = setTimeout(() => {
      if (toque !== t) return;
      toque = null;
      const ja = selIds && selIds.has(c.dataset.id);
      entrarSel(c.dataset.id); limparSelecaoTexto();
      engolirClique = true; // o clique que vem ao soltar não desmarca
      if (navigator.vibrate) try { navigator.vibrate(25); } catch (_) {}
      const ids = [...lista.querySelectorAll('.card')].map(k => k.dataset.id);
      varre = { id: e.pointerId, ini: ids.indexOf(c.dataset.id), base: new Set(selIds), y: e.clientY, x: e.clientX, ja };
    }, 500);
    toque = t;
  });
  lista.addEventListener('pointermove', e => {
    if (toque && e.pointerId === toque.id && Math.hypot(e.clientX - toque.x, e.clientY - toque.y) > 10) { clearTimeout(toque.timer); toque = null; }
    if (!varre || e.pointerId !== varre.id) return;
    e.preventDefault();
    varre.x = e.clientX; varre.y = e.clientY;
    varrer(); rolarNaBorda();
  });
  // enquanto marca arrastando, a lista não rola com o dedo (só rola sozinha encostando na borda)
  lista.addEventListener('touchmove', e => { if (varre) e.preventDefault(); }, { passive: false });
  function varrer() {
    if (!varre || !selIds) return;
    const el = document.elementFromPoint(lista.getBoundingClientRect().left + 30, varre.y);
    const c = el && el.closest && el.closest('#lista .card'); if (!c) return;
    const cards = [...lista.querySelectorAll('.card')];
    const k = cards.indexOf(c); if (k < 0) return;
    // marca tudo entre o primeiro e o que está embaixo do dedo (voltar o dedo desmarca o que passou)
    const novo = new Set(varre.base);
    const a = Math.min(k, varre.ini), b = Math.max(k, varre.ini);
    for (let i = a; i <= b; i++) novo.add(cards[i].dataset.id);
    selIds = novo; atualizarBarSel();
  }
  function rolarNaBorda() {
    clearInterval(rolaTimer); rolaTimer = null;
    if (!varre) return;
    const r = lista.getBoundingClientRect(), borda = 56;
    const v = varre.y < r.top + borda ? -1 : varre.y > r.bottom - borda ? 1 : 0;
    if (!v) return;
    rolaTimer = setInterval(() => {
      if (!varre) { clearInterval(rolaTimer); rolaTimer = null; return; }
      lista.scrollTop += v * 14; varrer();
    }, 30);
  }
  const fimToque = e => {
    if (toque && e.pointerId === toque.id) { clearTimeout(toque.timer); toque = null; }
    if (varre && e.pointerId === varre.id) { varre = null; clearInterval(rolaTimer); rolaTimer = null; setTimeout(() => { engolirClique = false; }, 350); }
  };
  lista.addEventListener('pointerup', fimToque); lista.addEventListener('pointercancel', fimToque);
  lista.addEventListener('contextmenu', e => { if (e.target.closest('.card')) e.preventDefault(); });
  // garantia extra: nada de seleção de texto dentro da lista (e limpa se o navegador já marcou algo)
  lista.addEventListener('selectstart', e => e.preventDefault());
  // o clique que vem ao soltar o dedo depois de segurar é engolido em qualquer lugar: a barra de seleção
  // aparece e empurra a lista, e o dedo podia cair no X (cancelava) ou, na pasta, num botão da janela
  document.addEventListener('click', e => {
    if (engolirClique || (pcToque && pcToque.feito)) {
      e.preventDefault(); e.stopPropagation();
      engolirClique = false; pcToque = null;
    }
  }, true);
  const limparSelecaoTexto = () => { try { const s = window.getSelection && window.getSelection(); if (s && s.rangeCount) s.removeAllRanges(); } catch (_) { /* ok */ } };

  // ---------------- fixados (alfinete) ----------------
  // um número "pin" no próprio cálculo: maior = mais em cima. Como é o mesmo cálculo,
  // fixar nos Salvos aparece fixado nos Favoritos (e vice-versa), na mesma ordem.
  const podeFixar = x => x.kind === 'saved' || x.fav;
  const fixado = x => typeof x.pin === 'number' && podeFixar(x);
  function doAba() {
    if (aba === 'pastas') return pastaAberta ? itens.filter(x => x.pasta === pastaAberta).sort((a, b) => b.date.localeCompare(a.date)) : [];
    const l = aba === 'recentes' ? itens.filter(x => x.kind === 'recent')
      : aba === 'salvos' ? itens.filter(x => x.kind === 'saved') : itens.filter(x => x.fav);
    const porData = (a, b) => b.date.localeCompare(a.date);
    if (aba === 'recentes') return l.slice().sort(porData);
    return l.filter(fixado).sort((a, b) => b.pin - a.pin).concat(l.filter(x => !fixado(x)).sort(porData));
  }
  function fixar(id) {
    const x = itens.find(i => i.id === id); if (!x || !podeFixar(x)) return;
    let copia;
    if (fixado(x)) copia = itens.map(i => { if (i.id !== id) return i; const c = Object.assign({}, i); delete c.pin; return c; });
    else {
      const topo = Math.max(0, ...itens.filter(fixado).map(i => i.pin));
      copia = itens.map(i => i.id === id ? Object.assign({}, i, { pin: topo + 1 }) : i); // entra acima de todos
    }
    if (gravar(copia)) aviso(fixado(x) ? 'Desafixado' : 'Fixado no topo');
  }
  // nova ordem dos fixados que aparecem nesta aba; os fixados que não aparecem aqui
  // ficam na mesma casa, e a ordem geral é renumerada (vale para Salvos e Favoritos)
  function reordenarFixados(idsVisiveisNaOrdem) {
    const geral = itens.filter(fixado).sort((a, b) => b.pin - a.pin).map(x => x.id);
    const vis = new Set(idsVisiveisNaOrdem);
    let k = 0;
    const nova = geral.map(id => (vis.has(id) ? idsVisiveisNaOrdem[k++] : id));
    const pinDe = {}; nova.forEach((id, i) => { pinDe[id] = nova.length - i; });
    return gravar(itens.map(i => (pinDe[i.id] != null ? Object.assign({}, i, { pin: pinDe[i.id] }) : i)));
  }
  function cabecalhoPasta() {
    const p = pastaDe(pastaAberta), n = contarPasta(pastaAberta);
    return '<div class="ptopo"><button class="pt-volta" data-pvolta aria-label="Voltar para as pastas">' + ICON_CHEV + '</button>' +
      '<span class="pt-ic">' + ICON_PASTA + '</span><span class="pt-nome">' + esc(p.nome) + '<small>' + n + (n === 1 ? ' cálculo' : ' cálculos') + '</small></span>' +
      '<button class="pt-op" data-pop="' + esc(p.id) + '">Opções</button></div>';
  }
  function listarPastas() {
    const ps = pastasOrdenadas();
    let html = '<button class="nova-pasta" data-nova>' + ICON_MAIS + 'Nova pasta</button>';
    if (!ps.length) html += '<div class="vazio">' + VAZIO.pastas[0] + VAZIO.pastas[1] + '</div>';
    html += ps.map(p => {
      const n = contarPasta(p.id);
      return '<div class="pcard" data-pasta="' + esc(p.id) + '" role="button" tabindex="0"><span class="pc-ic">' + ICON_PASTA + '</span>' +
        '<span class="pc-info"><span class="pc-nome">' + esc(p.nome) + '</span><span class="pc-n">' + (n ? n + (n === 1 ? ' cálculo' : ' cálculos') : 'vazia') + '</span></span>' +
        '<span class="pc-chev">' + ICON_CHEV + '</span></div>';
    }).join('');
    lista.innerHTML = html;
  }
  function abrirPasta(id) { pastaAberta = id; detalheId = null; sairSel(true); listar(); lista.scrollTop = 0; }
  function listar() {
    detalhe.hidden = true; lista.hidden = false; $('#abas').hidden = false;
    $('#pTitulo').textContent = 'Meus cálculos';
    document.querySelectorAll('#abas button').forEach(b => b.classList.toggle('on', b.dataset.aba === aba));
    if (aba === 'pastas' && pastaAberta && !pastaDe(pastaAberta)) pastaAberta = null;
    if (aba === 'pastas' && !pastaAberta) { listarPastas(); return; }
    const l = doAba();
    const topoPasta = aba === 'pastas' ? cabecalhoPasta() : '';
    if (!l.length) { lista.innerHTML = topoPasta + '<div class="vazio">' + VAZIO[aba === 'pastas' ? 'pasta' : aba][0] + VAZIO[aba === 'pastas' ? 'pasta' : aba][1] + '</div>'; return; }
    const comPino = aba === 'salvos' || aba === 'favoritos';
    const nFix = comPino ? l.filter(fixado).length : 0;
    const card = x => {
      const tit = x.kind === 'saved' ? x.name : x.expr, fx = comPino && fixado(x);
      const marcado = selIds && selIds.has(x.id);
      return '<div class="card' + (fx ? ' fixo' : '') + (marcado ? ' sel' : '') + '" data-id="' + esc(x.id) + '">' +
        (fx && nFix > 1 ? '<span class="alca" data-alca="' + esc(x.id) + '" aria-label="Arrastar para mudar a posição" title="Arraste para mudar a posição">' + ICON_ALCA + '</span>' : '') +
        '<div class="info">' +
        '<div class="tit">' + esc(tit) + '</div>' +
        (x.kind === 'saved' ? '<div class="exp">' + esc(x.expr) + '</div>' : '') +
        '<div class="res">' + esc(x.res) + '</div>' +
        '<div class="data">' + (x.kind === 'saved' ? '<span class="tag">salvo</span>' : '') + (aba !== 'pastas' && nomePasta(x) ? '<span class="tag tpasta">' + ICON_PASTA + esc(nomePasta(x)) + '</span>' : '') + esc(dataTxt(x.date)) + '</div>' +
        '</div>' +
        (comPino ? '<button class="pino' + (fx ? ' on' : '') + '" data-pin="' + esc(x.id) + '" aria-label="' + (fx ? 'Desafixar' : 'Fixar no topo') + '" title="' + (fx ? 'Desafixar' : 'Fixar no topo') + '">' + ICON_PIN + '</button>' : '') +
        '<button class="estrela' + (x.fav ? ' on' : '') + '" data-fav="' + esc(x.id) + '" aria-label="Favoritar">' + ICON_STAR + '</button>' +
        '<span class="marca" aria-hidden="true">' + ICON_CHECK + '</span></div>';
    };
    let html = topoPasta;
    if (nFix) {
      html += '<div class="secao">' + ICON_PIN + 'Fixados' + (nFix > 1 ? '<small>arraste ⠿ para mudar a ordem</small>' : '') + '</div>';
      html += '<div class="fixos">' + l.slice(0, nFix).map(card).join('') + '</div>';
      if (l.length > nFix) html += '<div class="secao">Outros</div>';
    }
    html += l.slice(nFix).map(card).join('');
    lista.innerHTML = html;
  }
  lista.addEventListener('click', e => {
    if (pcToque && pcToque.feito) { pcToque = null; return; }
    if (e.target.closest('[data-nova]')) { pedirNome('Nova pasta', '', 'Criar', nome => criarPasta(nome) && (listar(), true)); return; }
    if (e.target.closest('[data-pvolta]')) { pastaAberta = null; sairSel(true); listar(); return; }
    const op = e.target.closest('[data-pop]'); if (op) { opcoesPasta(op.dataset.pop); return; }
    const pc = e.target.closest('.pcard'); if (pc) { abrirPasta(pc.dataset.pasta); return; }
    if (engolirClique) { engolirClique = false; return; }
    if (selIds) { const c = e.target.closest('.card'); if (c) alternarSel(c.dataset.id); return; } // no modo de seleção, tocar marca/desmarca
    if (arrastou) { arrastou = false; return; }
    if (e.target.closest('[data-alca]')) return;
    const pn = e.target.closest('[data-pin]');
    if (pn) { e.stopPropagation(); fixar(pn.dataset.pin); listar(); return; }
    const f = e.target.closest('[data-fav]');
    if (f) { e.stopPropagation(); favoritar(f.dataset.fav); listar(); return; }
    const c = e.target.closest('.card'); if (c) abrirDetalhe(c.dataset.id);
  });
  // arrastar um fixado pela alça ⠿: só anda entre os fixados
  let arrastou = false, arr = null;
  lista.addEventListener('pointerdown', e => {
    const h = e.target.closest('[data-alca]'); if (!h) return;
    e.preventDefault();
    const box = lista.querySelector('.fixos'); if (!box) return;
    const cards = [...box.querySelectorAll('.card')], el = h.closest('.card');
    const ini = cards.indexOf(el);
    const alt = el.getBoundingClientRect().height + 10; // altura + margem
    try { h.setPointerCapture(e.pointerId); } catch (_) {}
    const meios = cards.map(c => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; });
    const tops = cards.map(c => c.getBoundingClientRect().top), base = el.getBoundingClientRect();
    arr = { el, cards, ini, alvo: ini, alt, y0: e.clientY, id: e.pointerId, meios, minDy: tops[0] - base.top, maxDy: cards[cards.length - 1].getBoundingClientRect().bottom - base.bottom };
    el.classList.add('arrastando');
    if (navigator.vibrate) try { navigator.vibrate(15); } catch (_) {}
  });
  lista.addEventListener('pointermove', e => {
    if (!arr || e.pointerId !== arr.id) return;
    e.preventDefault();
    const n = arr.cards.length;
    const dy = Math.max(arr.minDy, Math.min(arr.maxDy, e.clientY - arr.y0));
    arr.el.style.transform = 'translateY(' + dy + 'px)';
    // nova casa: quantos outros cartões ficaram com o meio acima do meio do que está sendo arrastado
    const centro = arr.meios[arr.ini] + dy;
    const meia = (arr.alt - 10) / 2; // metade da altura do cartão arrastado
    const desce = arr.meios.filter((m, i) => i > arr.ini && centro + meia > m).length;  // a borda de baixo passou do meio do vizinho
    const sobe = arr.meios.filter((m, i) => i < arr.ini && centro - meia < m).length;   // a borda de cima passou do meio do vizinho
    arr.alvo = arr.ini + desce - sobe;
    arr.alvo = Math.max(0, Math.min(n - 1, arr.alvo));
    arr.cards.forEach((c, i) => {
      if (c === arr.el) return;
      let d = 0;
      if (arr.alvo > arr.ini && i > arr.ini && i <= arr.alvo) d = -arr.alt;
      if (arr.alvo < arr.ini && i < arr.ini && i >= arr.alvo) d = arr.alt;
      c.style.transform = d ? 'translateY(' + d + 'px)' : '';
    });
  });
  const soltar = e => {
    if (!arr || (e && e.pointerId !== arr.id)) return;
    const { cards, ini, alvo, el } = arr; arr = null;
    el.classList.remove('arrastando');
    if (alvo === ini) { cards.forEach(c => { c.style.transform = ''; }); return; }
    arrastou = true; setTimeout(() => { arrastou = false; }, 0); // só engole o clique que vem do próprio soltar
    const ids = cards.map(c => c.dataset.id);
    const [m] = ids.splice(ini, 1); ids.splice(alvo, 0, m);
    if (reordenarFixados(ids)) aviso('Ordem dos fixados atualizada');
    listar();
  };
  lista.addEventListener('pointerup', soltar); lista.addEventListener('pointercancel', soltar);

  function favoritar(id) {
    const copia = itens.map(x => {
      if (x.id !== id) return x;
      const c = Object.assign({}, x, { fav: !x.fav });
      if (!c.fav && c.kind !== 'saved') delete c.pin; // recente que sai dos favoritos não tem onde ficar fixado
      return c;
    });
    const it = copia.find(x => x.id === id);
    if (it && gravar(copia)) aviso(it.fav ? 'Adicionado aos favoritos' : 'Removido dos favoritos');
  }

  // ---------------- detalhe de um cálculo ----------------
  function abrirDetalhe(id) {
    const x = itens.find(i => i.id === id); if (!x) { listar(); return; }
    detalheId = id;
    lista.hidden = true; $('#abas').hidden = true; detalhe.hidden = false;
    $('#pTitulo').textContent = x.kind === 'saved' ? x.name : 'Cálculo recente';
    let img = '';
    try { img = A.renderImage(x.tree, { title: x.kind === 'saved' ? x.name : 'Cálculo', note: x.note, res: x.res, date: dataTxt(x.date) }).toDataURL('image/png'); } catch (e) { img = ''; }
    detalhe.innerHTML =
      '<div class="dmeta"><span>' + esc(dataTxt(x.date)) + (x.kind === 'saved' ? ' · salvo' : ' · recente') + (nomePasta(x) ? ' · pasta ' + esc(nomePasta(x)) : '') + '</span>' +
      '<span class="dacoes">' + (podeFixar(x) ? '<button class="pino' + (fixado(x) ? ' on' : '') + '" id="dPin" aria-label="' + (fixado(x) ? 'Desafixar' : 'Fixar no topo') + '">' + ICON_PIN + '</button>' : '') +
      '<button class="estrela' + (x.fav ? ' on' : '') + '" id="dFav" aria-label="Favoritar">' + ICON_STAR + '</button></span></div>' +
      (img ? '<img class="prev" id="dPrev" alt="Imagem do cálculo" src="' + img + '">' : '') +
      (x.kind === 'saved' ? '<label for="dNome">Nome</label><input id="dNome" maxlength="60" value="' + esc(x.name) + '">' : '') +
      '<label for="dObs">Observação <small>(aparece ao compartilhar)</small></label>' +
      '<textarea id="dObs" maxlength="600" rows="3" placeholder="Escreva um texto sobre este cálculo">' + esc(x.note || '') + '</textarea>' +
      '<div class="dbotoes">' +
      '<button class="prim largo" id="dShare">' + ICON_SHARE + 'Compartilhar</button>' +
      '<button class="sec" id="dAbrir">' + ICON_OPEN + 'Abrir na folha</button>' +
      (x.kind === 'saved' ? '<button class="sec" id="dGuardar">' + ICON_SAVE + 'Salvar alterações</button>' : '<button class="sec" id="dSalvarNome">' + ICON_SAVE + 'Salvar com nome</button>') +
      '<button class="sec largo" id="dPasta">' + ICON_PASTA + (nomePasta(x) ? 'Pasta: ' + esc(nomePasta(x)) : 'Colocar numa pasta') + '</button>' +
      '<button class="perigo largo" id="dExcluir">' + ICON_TRASH + 'Excluir</button>' +
      '</div>';
    $('#dFav').addEventListener('click', () => { favoritar(id); abrirDetalhe(id); });
    $('#dPasta').addEventListener('click', () => { guardarEdicoes(id, true); escolherPasta([id]); });
    if ($('#dPin')) $('#dPin').addEventListener('click', () => { fixar(id); abrirDetalhe(id); });
    $('#dAbrir').addEventListener('click', () => { atualId = null; A.loadTree(x.tree); definirAberto(x.kind === 'saved' ? x.id : null); fecharPainel(); if (history.state && history.state.calcPainel) history.back(); });
    $('#dShare').addEventListener('click', () => { guardarEdicoes(id, true); compartilhar(paraCompartilhar(itens.find(i => i.id === id))); });
    if (x.kind === 'saved') $('#dGuardar').addEventListener('click', () => { if (guardarEdicoes(id)) { aviso('Alterações salvas', 'ok'); abrirDetalhe(id); } });
    else $('#dSalvarNome').addEventListener('click', () => { guardarEdicoes(id, true); abrirSalvar(itens.find(i => i.id === id)); $('#sObs').value = $('#dObs') ? $('#dObs').value : ''; });
    $('#dObs').addEventListener('blur', () => guardarEdicoes(id, true));
    let confirma = false;
    $('#dExcluir').addEventListener('click', ev => {
      if (!confirma) { confirma = true; ev.currentTarget.lastChild.textContent = 'Toque de novo para excluir'; return; }
      if (gravar(itens.filter(i => i.id !== id))) { if (id === abertoId) definirAberto(null); aviso('Cálculo excluído'); detalheId = null; listar(); }
    });
  }
  function guardarEdicoes(id, silencioso) {
    const x = itens.find(i => i.id === id); if (!x) return false;
    const nota = $('#dObs') ? $('#dObs').value.trim() : x.note;
    const nome = $('#dNome') ? $('#dNome').value.trim() : x.name;
    if (x.kind === 'saved' && !nome) { if (!silencioso) aviso('O nome não pode ficar vazio.', 'err'); return false; }
    if ((x.note || '') === nota && (x.name || '') === (nome || '')) return true;
    const copia = itens.map(i => i.id === id ? Object.assign({}, i, { note: nota }, x.kind === 'saved' ? { name: nome } : {}) : i);
    const okG = gravar(copia);
    if (okG && id === abertoId) definirAberto(id); // nome no topo da folha acompanha a mudança
    return okG;
  }

  // ---------------- janela "Colocar na pasta" ----------------
  let escolha = null; // ids dos cálculos que vão para a pasta
  function escolherPasta(ids) {
    escolha = ids.slice();
    const n = ids.length;
    $('#ppQtd').textContent = n === 1 ? '1 cálculo' : n + ' cálculos';
    $('#ppNome').value = '';
    const atuais = new Set(ids.map(id => (itens.find(i => i.id === id) || {}).pasta).filter(Boolean));
    const unica = atuais.size === 1 && ids.every(id => (itens.find(i => i.id === id) || {}).pasta) ? [...atuais][0] : null;
    const ps = pastasOrdenadas();
    $('#ppLista').innerHTML = ps.length ? ps.map(p => '<button class="pp-item' + (p.id === unica ? ' atual' : '') + '" data-pp="' + esc(p.id) + '"' + (p.id === unica ? ' disabled' : '') + '>' + ICON_PASTA +
      '<span>' + esc(p.nome) + '</span><small>' + (p.id === unica ? 'está aqui' : contarPasta(p.id) + '') + '</small></button>').join('')
      : '<p class="pp-vazio">Você ainda não tem pastas. Dê um nome acima para criar a primeira.</p>';
    $('#ppTirar').hidden = !atuais.size;
    $('#ppTit').textContent = 'Colocar na pasta';
    $('#modalPasta').hidden = false;
  }
  function fecharEscolha() { $('#modalPasta').hidden = true; escolha = null; }
  function moverPara(pastaId) {
    if (!escolha) return false;
    const ids = new Set(escolha), n = ids.size;
    const copia = itens.map(i => {
      if (!ids.has(i.id)) return i;
      const c = Object.assign({}, i);
      if (pastaId) c.pasta = pastaId; else delete c.pasta;
      return c;
    });
    if (!gravar(copia)) return false;
    const p = pastaId && pastaDe(pastaId);
    fecharEscolha(); sairSel(true);
    if (detalheId) abrirDetalhe(detalheId); else listar();
    aviso(p ? (n === 1 ? 'Cálculo colocado em ' : n + ' cálculos colocados em ') + '“' + p.nome + '”' : (n === 1 ? 'Cálculo tirado da pasta' : n + ' cálculos tirados da pasta'), 'ok');
    return true;
  }
  function criarPasta(nome) {
    nome = (nome || '').trim().replace(/\s+/g, ' ');
    if (!nome) { aviso('Dê um nome para a pasta.', 'err'); return null; }
    const ja = pastas.find(p => p.nome.localeCompare(nome, 'pt-BR', { sensitivity: 'base' }) === 0);
    if (ja) return ja;
    const p = { id: 'p' + novoId(), nome, date: new Date().toISOString() };
    return gravarPastas(pastas.concat([p])) ? p : null;
  }
  $('#ppCriar').addEventListener('click', () => {
    const nome = $('#ppNome').value.trim();
    if (!nome) { aviso('Digite o nome da nova pasta.', 'err'); $('#ppNome').focus(); return; }
    const p = criarPasta(nome); if (p) moverPara(p.id);
  });
  $('#ppNome').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#ppCriar').click(); } });
  $('#ppLista').addEventListener('click', e => { const b = e.target.closest('[data-pp]'); if (b && !b.disabled) moverPara(b.dataset.pp); });
  $('#ppTirar').addEventListener('click', () => moverPara(null));
  $('#ppCancelar').addEventListener('click', fecharEscolha);
  $('#modalPasta').addEventListener('pointerdown', e => { if (e.target.id === 'modalPasta') fecharEscolha(); });

  // ---------------- janela de nome (nova pasta / renomear) e opções da pasta ----------------
  let aoConfirmarNome = null, opPasta = null, tExcPasta = null;
  function pedirNome(titulo, valor, botao, fn, comExcluir) {
    aoConfirmarNome = fn;
    $('#pnTit').textContent = titulo; $('#pnNome').value = valor || ''; $('#pnOk').textContent = botao;
    $('#pnExcluir').hidden = !comExcluir; desarmarExcPasta();
    $('#modalNome').hidden = false;
    setTimeout(() => { const i = $('#pnNome'); i.focus(); i.select(); }, 60);
  }
  function fecharNome() { $('#modalNome').hidden = true; aoConfirmarNome = null; opPasta = null; desarmarExcPasta(); }
  function desarmarExcPasta() { clearTimeout(tExcPasta); tExcPasta = null; const b = $('#pnExcluir'); b.classList.remove('armado'); b.lastChild.textContent = 'Excluir pasta'; }
  $('#pnOk').addEventListener('click', () => {
    const fn = aoConfirmarNome; if (!fn) return;
    if (fn($('#pnNome').value)) fecharNome();
  });
  $('#pnNome').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#pnOk').click(); } });
  $('#pnCancelar').addEventListener('click', fecharNome);
  $('#modalNome').addEventListener('pointerdown', e => { if (e.target.id === 'modalNome') fecharNome(); });
  function opcoesPasta(id) {
    const p = pastaDe(id); if (!p) return;
    opPasta = id;
    pedirNome('Pasta “' + p.nome + '”', p.nome, 'Renomear', nome => {
      nome = (nome || '').trim().replace(/\s+/g, ' ');
      if (!nome) { aviso('O nome não pode ficar vazio.', 'err'); return false; }
      const outra = pastas.find(q => q.id !== id && q.nome.localeCompare(nome, 'pt-BR', { sensitivity: 'base' }) === 0);
      if (outra) { aviso('Já existe uma pasta com esse nome.', 'err'); return false; }
      if (nome === p.nome) return true;
      if (!gravarPastas(pastas.map(q => q.id === id ? Object.assign({}, q, { nome }) : q))) return false;
      listar(); aviso('Pasta renomeada', 'ok'); return true;
    }, true);
    opPasta = id;
  }
  $('#pnExcluir').addEventListener('click', ev => {
    const id = opPasta, p = id && pastaDe(id); if (!p) return;
    if (!tExcPasta) { // primeiro toque só arma
      ev.currentTarget.classList.add('armado'); ev.currentTarget.lastChild.textContent = 'Toque de novo para excluir';
      tExcPasta = setTimeout(desarmarExcPasta, 4000); return;
    }
    // os cálculos não são apagados: só saem da pasta (primeiro grava os cálculos, depois a lista de pastas)
    const copia = itens.map(i => { if (i.pasta !== id) return i; const c = Object.assign({}, i); delete c.pasta; return c; });
    if (!gravar(copia)) return;
    if (!gravarPastas(pastas.filter(q => q.id !== id))) return;
    if (pastaAberta === id) pastaAberta = null;
    fecharNome(); listar();
    aviso('Pasta “' + p.nome + '” excluída. Os cálculos continuam salvos.', 'ok');
  });

  // ---------------- compartilhar ----------------
  // compartilha só o que foi preenchido: título e texto são opcionais
  async function compartilhar(x) {
    if (!x) return;
    const titulo = (x.title || '').trim(), nota = (x.note || '').trim();
    const cnv = A.renderImage(x.tree, { title: titulo, note: nota, res: x.res, date: x.date ? dataTxt(x.date) : dataTxt(new Date().toISOString()) });
    const texto = [titulo, (x.expr + ' ' + (x.res || '')).trim(), nota, '— MathTouch'].filter(Boolean).join('\n\n');
    return enviarImagem(cnv, titulo, texto);
  }
  // vários cálculos: uma folha só, empilhada, e todos no mesmo texto
  async function compartilharVarios(l) {
    if (!l || !l.length) return false;
    if (l.length === 1) return compartilhar(l[0]);
    const titulo = l.length + ' cálculos';
    let cnv;
    try { cnv = A.renderImages(l, { title: titulo, date: dataTxt(new Date().toISOString()) }); }
    catch (e) { aviso('Não foi possível montar a imagem.', 'err'); return false; }
    const blocos = l.map(x => [(x.title || '').trim(), (x.expr + ' ' + (x.res || '')).trim(), (x.note || '').trim()].filter(Boolean).join('\n'));
    const texto = blocos.join('\n\n') + '\n\n— MathTouch';
    return enviarImagem(cnv, titulo, texto);
  }
  async function enviarImagem(cnv, titulo, texto) {
    const blob = await new Promise(r => cnv.toBlob(r, 'image/png'));
    const nomeArq = (titulo || 'calculo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 40) || 'calculo';
    const file = new File([blob], nomeArq + '.png', { type: 'image/png' });
    const dados = { files: [file], text: texto }; if (titulo) dados.title = titulo;
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share(dados); return true; }
      if (navigator.share) { const d2 = { text: texto }; if (titulo) d2.title = titulo; await navigator.share(d2); return true; }
    } catch (e) { if (e && e.name === 'AbortError') return false; }
    // sem compartilhamento no aparelho: baixa a imagem e copia o texto
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    try { await navigator.clipboard.writeText(texto); } catch (_) { /* ok */ }
    aviso('Imagem baixada e texto copiado.', 'ok');
    return true;
  }
  const paraCompartilhar = x => ({ tree: x.tree, expr: x.expr, res: x.res, title: x.kind === 'saved' ? x.name : '', note: x.note, date: x.date });

  // ---------------- compartilhar o que está na folha (menu) ----------------
  let tPrev = null, shareDados = null;
  function atualizarPrevia() {
    if (!shareDados) return;
    try { $('#cpPrev').src = A.renderImage(shareDados.tree, { title: $('#cpNome').value, note: $('#cpObs').value, res: shareDados.res, date: dataTxt(new Date().toISOString()) }).toDataURL('image/png'); } catch (_) { /* ok */ }
  }
  // primeira camada: compartilhar a conta da folha; lá embaixo, "Compartilhar aplicativo" abre a segunda
  function abrirCompartilhar() {
    const st = A.state(), vazia = st.empty;
    shareDados = vazia ? null : { tree: st.tree, expr: st.expr, res: st.ok ? st.res : '' };
    const ab = itemAberto();
    $('#cpNome').value = ab ? ab.name : ''; $('#cpObs').value = ab ? (ab.note || '') : '';
    // folha vazia: a janela abre igual, mas sem conta para mostrar (só dá para compartilhar o app)
    $('#cpVazio').hidden = !vazia; $('#cpPrev').hidden = vazia;
    $('#cpCampos').hidden = vazia; $('#cpOk').disabled = vazia;
    $('#modalShare').hidden = false;
    if (!vazia) atualizarPrevia();
  }
  function fecharCompartilhar() { $('#modalShare').hidden = true; shareDados = null; }
  ['#cpNome', '#cpObs'].forEach(sel => $(sel).addEventListener('input', () => { clearTimeout(tPrev); tPrev = setTimeout(atualizarPrevia, 250); }));
  $('#cpCancelar').addEventListener('click', fecharCompartilhar);
  $('#modalShare').addEventListener('pointerdown', e => { if (e.target.id === 'modalShare') fecharCompartilhar(); });
  $('#cpOk').addEventListener('click', async () => {
    if (!shareDados) return;
    const d = Object.assign({}, shareDados, { title: $('#cpNome').value, note: $('#cpObs').value });
    fecharCompartilhar();
    await compartilhar(d);
  });

  // ---------------- compartilhar o aplicativo (QR Code, redes, copiar link) ----------------
  const APP_URL = 'https://fabiocabel-afk.github.io/calculadora/';
  const APP_TXT = 'MathTouch — a calculadora que entende a conta escrita à mão. Experimente:';
  let appDoShare = false; // aberto a partir do Compartilhar: ao fechar, volta para ele
  function abrirApp() { $('#modalApp').hidden = false; $('#modalApp .app-share').scrollTop = 0; }
  function fecharApp() {
    $('#modalApp').hidden = true;
    if (appDoShare) { appDoShare = false; $('#modalShare').hidden = false; }
  }
  async function copiarLink() {
    let ok = false;
    try { await navigator.clipboard.writeText(APP_URL); ok = true; } catch (_) {
      // navegador sem acesso à área de transferência: seleciona e copia do jeito antigo
      try { const t = document.createElement('textarea'); t.value = APP_URL; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); ok = document.execCommand('copy'); t.remove(); } catch (_) { ok = false; }
    }
    aviso(ok ? 'Link copiado' : 'Não deu para copiar. O link é ' + APP_URL, ok ? 'ok' : 'err');
    return ok;
  }
  const enc = encodeURIComponent;
  const REDES = {
    whatsapp: () => 'https://wa.me/?text=' + enc(APP_TXT + ' ' + APP_URL),
    teams: () => 'https://teams.microsoft.com/share?href=' + enc(APP_URL) + '&msgText=' + enc(APP_TXT),
    facebook: () => 'https://www.facebook.com/sharer/sharer.php?u=' + enc(APP_URL),
    telegram: () => 'https://t.me/share/url?url=' + enc(APP_URL) + '&text=' + enc(APP_TXT),
    x: () => 'https://twitter.com/intent/tweet?url=' + enc(APP_URL) + '&text=' + enc(APP_TXT),
    linkedin: () => 'https://www.linkedin.com/sharing/share-offsite/?url=' + enc(APP_URL),
    email: () => 'mailto:?subject=' + enc('MathTouch — calculadora escrita à mão') + '&body=' + enc(APP_TXT + '\n' + APP_URL)
  };
  const abrirLink = url => { if (url.startsWith('mailto:')) location.href = url; else window.open(url, '_blank', 'noopener'); };
  async function compartilharSistema() {
    if (!navigator.share) return false;
    try { await navigator.share({ title: 'MathTouch', text: APP_TXT, url: APP_URL }); } catch (e) { /* cancelou */ }
    return true;
  }
  // a primeira camada só se esconde (o que foi digitado nela continua lá ao voltar)
  $('#cpApp').addEventListener('click', () => { $('#modalShare').hidden = true; appDoShare = true; abrirApp(); });
  $('#apX').addEventListener('click', fecharApp);
  $('#modalApp').addEventListener('pointerdown', e => { if (e.target.id === 'modalApp') fecharApp(); });
  $('#apCopiar').addEventListener('click', copiarLink);
  $('#modalApp .ap-grade').addEventListener('click', async e => {
    const b = e.target.closest('[data-rede]'); if (!b) return;
    const r = b.dataset.rede;
    if (REDES[r]) { abrirLink(REDES[r]()); return; }
    if (r === 'instagram') {
      // o Instagram não aceita link pronto pelo navegador: usa o compartilhar do celular (aparece o Instagram)
      if (await compartilharSistema()) return;
      if (await copiarLink()) aviso('Link copiado — cole no Instagram', 'ok');
      abrirLink('https://www.instagram.com/direct/inbox/');
      return;
    }
    if (r === 'mais') { if (!(await compartilharSistema())) copiarLink(); }
  });
  window.__calcApp = { REDES, APP_URL, abrirApp };

  // ---------------- cálculo salvo aberto na folha (nome no topo) ----------------
  const KEY_ABERTO = 'calcmao.v1.aberto';
  let abertoId = null;
  try { abertoId = localStorage.getItem(KEY_ABERTO) || null; } catch (_) { abertoId = null; }
  function itemAberto() { const x = abertoId && itens.find(i => i.id === abertoId && i.kind === 'saved'); return x || null; }
  function definirAberto(id) {
    abertoId = id || null;
    try { if (abertoId) localStorage.setItem(KEY_ABERTO, abertoId); else localStorage.removeItem(KEY_ABERTO); } catch (_) { /* ok */ }
    const x = itemAberto();
    A.setTitle(x ? x.name : null);
  }
  // com o cartão "Continuar?" na tela, o nome do salvo só aparece se a pessoa continuar
  if (A.retomarPendente && A.retomarPendente()) A.setTitle(null); else definirAberto(abertoId);

  // ---------------- ligações com a folha ----------------
  // ---------------- tocar no resultado: Salvar / Pasta / Compartilhar (da conta da folha) ----------------
  const resMenu = $('#resMenu'), totalEl = $('#total');
  let pularPop = false;
  function abrirResMenu() {
    const st = A.state();
    if (st.empty) { aviso('Escreva uma conta na folha para salvar, colocar numa pasta ou compartilhar.'); return; }
    const r = totalEl.getBoundingClientRect();
    resMenu.hidden = false;
    const w = resMenu.offsetWidth;
    resMenu.style.top = Math.round(r.bottom + 6) + 'px';
    resMenu.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))) + 'px';
    try { history.pushState({ calcMenuRes: 1 }, ''); } catch (_) { /* ok */ } // o voltar do celular fecha o menu
  }
  function fecharResMenu(peloVoltar) {
    if (resMenu.hidden) return;
    resMenu.hidden = true;
    if (!peloVoltar && history.state && history.state.calcMenuRes) { pularPop = true; history.back(); }
  }
  // fecha o menu e troca a entrada do histórico dele pela da janela que vai abrir (o voltar fecha a janela)
  function trocarPorJanela() { resMenu.hidden = true; }
  totalEl.addEventListener('click', () => { if (resMenu.hidden) abrirResMenu(); else fecharResMenu(); });
  document.addEventListener('pointerdown', e => {
    if (resMenu.hidden || resMenu.contains(e.target) || totalEl.contains(e.target)) return;
    fecharResMenu();
    // tocar na folha só fecha o menu: não vira um ponto na conta
    if (e.target.closest && e.target.closest('#sheet')) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  // cálculo da folha como item: o salvo aberto (se não mudou) ou o recente da conta atual
  function idDaFolha() {
    const st = A.state(); if (st.empty) return null;
    const ab = itemAberto();
    if (ab && JSON.stringify(ab.tree) === JSON.stringify(st.tree)) return ab.id;
    if (!st.ok) return null;
    clearTimeout(tRec); registrarRecente();
    const x = atualId && itens.find(i => i.id === atualId);
    return x ? x.id : null;
  }
  $('#rmSalvar').addEventListener('click', () => { trocarPorJanela(); abrirSalvar(); });
  $('#rmComp').addEventListener('click', () => { trocarPorJanela(); abrirCompartilhar(); });
  $('#rmPasta').addEventListener('click', () => {
    const id = idDaFolha();
    if (!id) { fecharResMenu(); aviso('Termine a conta para colocar numa pasta.', 'err'); return; }
    trocarPorJanela(); escolherPasta([id]);
  });

  // ---------------- copiar cálculo / resultado ----------------
  // os dois marcados: "Cálculo: …" em cima e "Resultado: …" embaixo; só um: só aquele valor
  let copia = null;
  const semIgual = r => String(r || '').replace(/^\s*=\s*/, '');
  function textoCopia() {
    if (!copia) return '';
    const c = $('#cpyConta').classList.contains('on'), r = $('#cpyRes').classList.contains('on');
    if (c && r) return 'Cálculo: ' + copia.expr + '\nResultado: ' + copia.res;
    if (c) return copia.expr;
    if (r) return copia.res;
    return '';
  }
  function atualizarCopia() {
    const t = textoCopia(), pv = $('#cpyPrev');
    pv.textContent = t || 'Marque o cálculo, o resultado ou os dois.';
    pv.classList.toggle('vazio', !t);
  }
  function abrirCopiar() {
    const st = A.state();
    if (st.empty) { aviso('Escreva uma conta na folha primeiro.'); return; }
    copia = { expr: st.expr, res: st.ok && st.res ? semIgual(st.res) : '' };
    $('#cpyContaTxt').textContent = copia.expr;
    $('#cpyResTxt').textContent = copia.res || '—';
    $('#cpyConta').classList.add('on'); $('#cpyConta').setAttribute('aria-pressed', 'true');
    const temRes = !!copia.res;
    $('#cpyRes').classList.toggle('on', temRes); $('#cpyRes').setAttribute('aria-pressed', temRes ? 'true' : 'false'); $('#cpyRes').disabled = !temRes;
    atualizarCopia();
    $('#modalCopiar').hidden = false;
  }
  function fecharCopiar() { $('#modalCopiar').hidden = true; copia = null; }
  ['#cpyConta', '#cpyRes'].forEach(id => $(id).addEventListener('click', e => {
    const b = e.currentTarget; b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on') ? 'true' : 'false'); atualizarCopia();
  }));
  async function paraAreaDeTransferencia(texto) {
    try { await navigator.clipboard.writeText(texto); return true; } catch (_) {
      try { const t = document.createElement('textarea'); t.value = texto; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; } catch (_) { return false; }
    }
  }
  $('#cpyOk').addEventListener('click', async () => {
    const t = textoCopia();
    if (!t) { aviso('Marque o cálculo, o resultado ou os dois.', 'err'); return; }
    const c = $('#cpyConta').classList.contains('on'), r = $('#cpyRes').classList.contains('on');
    const ok = await paraAreaDeTransferencia(t);
    if (!ok) { aviso('Não deu para copiar neste navegador.', 'err'); return; }
    fecharCopiar();
    aviso(c && r ? 'Cálculo e resultado copiados' : c ? 'Cálculo copiado' : 'Resultado copiado', 'ok');
  });
  $('#cpyCancelar').addEventListener('click', fecharCopiar);
  $('#modalCopiar').addEventListener('pointerdown', e => { if (e.target.id === 'modalCopiar') fecharCopiar(); });
  $('#rmCopiar').addEventListener('click', () => { trocarPorJanela(); abrirCopiar(); });

  window.CalcHist = {
    onChange() { clearTimeout(tRec); tRec = setTimeout(registrarRecente, 2500); },
    onClear() { clearTimeout(tRec); registrarRecente(); atualId = null; definirAberto(null); },
    abrirPainel, abrirSalvar, get itens() { return itens; }, registrarAgora: registrarRecente, aviso,
    // resposta do cartão "Continuar?": continuou (volta o nome do salvo) ou começou outra (guarda a anterior nos Recentes)
    retomado(continuou, r) {
      if (continuou) { definirAberto(abertoId); return; }
      if (r && r.ok && r.tree && r.tree.length) { atualId = null; registrarRecente({ ok: true, tree: r.tree, expr: r.expr, res: r.res }); atualId = null; }
      definirAberto(null);
    }
  };
})();
