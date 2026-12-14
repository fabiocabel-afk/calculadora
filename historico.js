/* Calc à Mão — menu, histórico (recentes), cálculos salvos, favoritos e compartilhar */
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
  const VAZIO = {
    recentes: ['<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm.5 5H11v6l5.2 3.2.8-1.3-4.5-2.7V7z"/></svg>', 'Nenhum cálculo ainda.<br>As contas que você fizer aparecem aqui sozinhas.'],
    salvos: ['<svg viewBox="0 0 24 24"><path d="M17 3H7a2 2 0 0 0-2 2v16l7-3 7 3V5a2 2 0 0 0-2-2z"/></svg>', 'Nenhum cálculo salvo.<br>Use o menu ☰ → “Salvar cálculo” para guardar com um nome.'],
    favoritos: [ICON_STAR, 'Nenhum favorito.<br>Toque na estrela de um cálculo para favoritar.']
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
  const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const dataTxt = iso => { try { return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------------- recentes automáticos ----------------
  let atualId = null, tRec = null;
  function registrarRecente() {
    tRec = null;
    const st = A.state();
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
    // limita os recentes (favoritos nunca são apagados sozinhos)
    const rec = copia.filter(x => x.kind === 'recent' && !x.fav).sort((a, b) => b.date.localeCompare(a.date));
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
    menuAbrir(false);
    const m = b.dataset.m;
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
  let aba = 'recentes', detalheId = null;
  function abrirPainel(qual) {
    aba = qual || 'recentes'; detalheId = null;
    painel.hidden = false; document.body.classList.add('painel-aberto');
    try { history.pushState({ calcPainel: 1 }, ''); } catch (_) { /* ok */ }
    listar();
  }
  function fecharPainel() {
    painel.hidden = true; document.body.classList.remove('painel-aberto'); detalheId = null;
  }
  $('#pVoltar').addEventListener('click', () => {
    if (detalheId) { detalheId = null; listar(); return; }
    if (history.state && history.state.calcPainel) history.back(); else fecharPainel();
  });
  window.addEventListener('popstate', () => {
    if (!$('#modalSalvar').hidden) { fecharSalvar(); return; }
    if (!$('#modalShare').hidden) { fecharCompartilhar(); return; }
    if (!painel.hidden) fecharPainel();
  });
  $('#abas').addEventListener('click', e => {
    const b = e.target.closest('button[data-aba]'); if (!b) return;
    aba = b.dataset.aba; detalheId = null; listar();
  });

  function doAba() {
    const l = aba === 'recentes' ? itens.filter(x => x.kind === 'recent')
      : aba === 'salvos' ? itens.filter(x => x.kind === 'saved') : itens.filter(x => x.fav);
    return l.slice().sort((a, b) => b.date.localeCompare(a.date));
  }
  function listar() {
    detalhe.hidden = true; lista.hidden = false; $('#abas').hidden = false;
    $('#pTitulo').textContent = 'Meus cálculos';
    document.querySelectorAll('#abas button').forEach(b => b.classList.toggle('on', b.dataset.aba === aba));
    const l = doAba();
    if (!l.length) { lista.innerHTML = '<div class="vazio">' + VAZIO[aba][0] + VAZIO[aba][1] + '</div>'; return; }
    lista.innerHTML = l.map(x => {
      const tit = x.kind === 'saved' ? x.name : x.expr;
      return '<div class="card" data-id="' + esc(x.id) + '"><div class="info">' +
        '<div class="tit">' + esc(tit) + '</div>' +
        (x.kind === 'saved' ? '<div class="exp">' + esc(x.expr) + '</div>' : '') +
        '<div class="res">' + esc(x.res) + '</div>' +
        '<div class="data">' + (x.kind === 'saved' ? '<span class="tag">salvo</span>' : '') + esc(dataTxt(x.date)) + '</div>' +
        '</div><button class="estrela' + (x.fav ? ' on' : '') + '" data-fav="' + esc(x.id) + '" aria-label="Favoritar">' + ICON_STAR + '</button></div>';
    }).join('');
  }
  lista.addEventListener('click', e => {
    const f = e.target.closest('[data-fav]');
    if (f) { e.stopPropagation(); favoritar(f.dataset.fav); listar(); return; }
    const c = e.target.closest('.card'); if (c) abrirDetalhe(c.dataset.id);
  });
  function favoritar(id) {
    const copia = itens.map(x => x.id === id ? Object.assign({}, x, { fav: !x.fav }) : x);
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
      '<div class="dmeta"><span>' + esc(dataTxt(x.date)) + (x.kind === 'saved' ? ' · salvo' : ' · recente') + '</span>' +
      '<button class="estrela' + (x.fav ? ' on' : '') + '" id="dFav" aria-label="Favoritar">' + ICON_STAR + '</button></div>' +
      (img ? '<img class="prev" id="dPrev" alt="Imagem do cálculo" src="' + img + '">' : '') +
      (x.kind === 'saved' ? '<label for="dNome">Nome</label><input id="dNome" maxlength="60" value="' + esc(x.name) + '">' : '') +
      '<label for="dObs">Observação <small>(aparece ao compartilhar)</small></label>' +
      '<textarea id="dObs" maxlength="600" rows="3" placeholder="Escreva um texto sobre este cálculo">' + esc(x.note || '') + '</textarea>' +
      '<div class="dbotoes">' +
      '<button class="prim largo" id="dShare">' + ICON_SHARE + 'Compartilhar</button>' +
      '<button class="sec" id="dAbrir">' + ICON_OPEN + 'Abrir na folha</button>' +
      (x.kind === 'saved' ? '<button class="sec" id="dGuardar">' + ICON_SAVE + 'Salvar alterações</button>' : '<button class="sec" id="dSalvarNome">' + ICON_SAVE + 'Salvar com nome</button>') +
      '<button class="perigo largo" id="dExcluir">' + ICON_TRASH + 'Excluir</button>' +
      '</div>';
    $('#dFav').addEventListener('click', () => { favoritar(id); abrirDetalhe(id); });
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

  // ---------------- compartilhar ----------------
  // compartilha só o que foi preenchido: título e texto são opcionais
  async function compartilhar(x) {
    if (!x) return;
    const titulo = (x.title || '').trim(), nota = (x.note || '').trim();
    const cnv = A.renderImage(x.tree, { title: titulo, note: nota, res: x.res, date: x.date ? dataTxt(x.date) : dataTxt(new Date().toISOString()) });
    const blob = await new Promise(r => cnv.toBlob(r, 'image/png'));
    const nomeArq = (titulo || 'calculo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 40) || 'calculo';
    const file = new File([blob], nomeArq + '.png', { type: 'image/png' });
    const texto = [titulo, (x.expr + ' ' + (x.res || '')).trim(), nota, '— Calc à Mão'].filter(Boolean).join('\n\n');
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
  function abrirCompartilhar() {
    const st = A.state();
    if (st.empty) { aviso('Escreva uma conta na folha primeiro.'); return; }
    shareDados = { tree: st.tree, expr: st.expr, res: st.ok ? st.res : '' };
    const ab = itemAberto();
    $('#cpNome').value = ab ? ab.name : ''; $('#cpObs').value = ab ? (ab.note || '') : '';
    $('#modalShare').hidden = false;
    atualizarPrevia();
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
  definirAberto(abertoId);

  // ---------------- ligações com a folha ----------------
  window.CalcHist = {
    onChange() { clearTimeout(tRec); tRec = setTimeout(registrarRecente, 2500); },
    onClear() { clearTimeout(tRec); registrarRecente(); atualId = null; definirAberto(null); },
    abrirPainel, abrirSalvar, get itens() { return itens; }, registrarAgora: registrarRecente
  };
})();
