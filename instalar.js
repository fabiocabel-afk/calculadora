/* Calc à Mão — convite para instalar o aplicativo (mesma mecânica da Bíblia PWA)
 *  • cartão na abertura com "Instalar" e um X que pergunta: "Instalar mais tarde" ou "Não ver mais";
 *  • no menu, "Instalar aplicativo" fica SEMPRE disponível enquanto o app não estiver instalado;
 *  • se o navegador oferece a instalação nativa, ela é disparada na hora;
 *  • senão (iPhone, Instagram, TikTok…), mostra as instruções certas para o ambiente,
 *    com botão para abrir no Chrome / Safari quando está dentro do Instagram ou TikTok.
 */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const PREF = 'calcmao.instalarNaoVerMais';
  let promptInstalar = null, instalado = false, dispensadoSessao = false;

  const getPref = () => { try { return localStorage.getItem(PREF) === '1'; } catch (_) { return false; } };
  const setPref = () => { try { localStorage.setItem(PREF, '1'); } catch (_) { /* ok */ } };

  /* Já está instalado e aberto como app? (standalone/minimal-ui/fullscreen, iOS, Android TWA).
   * Se o navegador ofereceu a instalação, com certeza NÃO está instalado. */
  function estaInstalado() {
    if (promptInstalar) return false;
    const comoApp = ['standalone', 'minimal-ui', 'fullscreen'].some(m => window.matchMedia && window.matchMedia('(display-mode: ' + m + ')').matches);
    return comoApp || window.navigator.standalone === true || (document.referrer || '').startsWith('android-app://');
  }
  /* Ambiente: os navegadores internos do Instagram e do TikTok não instalam PWA; iOS nunca dispara o evento. */
  function ambiente() {
    const ua = navigator.userAgent || '';
    const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const android = /Android/.test(ua);
    const insta = /Instagram|FBAN|FBAV|FB_IAB|FBIOS/.test(ua);
    const tiktok = /musical_ly|BytedanceWebview|ByteLocale|Trill|TikTok/i.test(ua);
    return { ios, android, insta, tiktok, webview: insta || tiktok };
  }

  function atualizarBotaoMenu() { const b = $('#menuInstalar'); if (b) b.hidden = !!instalado; }
  function mostrarCartao() {
    if (instalado || dispensadoSessao || getPref()) return;
    const c = $('#cartaoInstalar'); if (c) c.hidden = false;
  }
  function esconderCartao() { const c = $('#cartaoInstalar'); if (c) c.hidden = true; }

  /* Caminho único, igual para o cartão e para o menu. */
  function instalarApp() {
    if (promptInstalar) {
      const p = promptInstalar; promptInstalar = null; // o evento só serve uma vez
      esconderCartao();
      try { p.prompt(); } catch (_) { mostrarInstrucoes(); return; }
      Promise.resolve(p.userChoice).catch(() => {}).then(atualizarBotaoMenu);
      return;
    }
    mostrarInstrucoes();
  }

  function mostrarInstrucoes() {
    const env = ambiente();
    const corpo = $('#instruCorpo'), btnAbrir = $('#instruAbrir');
    const nomeApp = env.insta ? 'do Instagram' : env.tiktok ? 'do TikTok' : 'deste app';
    let html, abrir = false, rotulo = 'Abrir no navegador';
    if (env.webview && env.android) {
      html = '<p>Você abriu a calculadora dentro ' + nomeApp + ', e esse navegador interno não deixa instalar.</p><ol>' +
        '<li>Toque em <b>Abrir no Chrome</b> aqui embaixo (ou nos <b>⋮</b> no canto da tela e em “Abrir no Chrome”).</li>' +
        '<li>No Chrome, toque no menu <b>⋮</b> e escolha <b>Instalar aplicativo</b>.</li></ol>';
      abrir = true; rotulo = 'Abrir no Chrome';
    } else if (env.webview && env.ios) {
      html = '<p>Você abriu a calculadora dentro ' + nomeApp + ', e aqui não dá para instalar.</p><ol>' +
        '<li>Toque nos <b>⋯</b> no canto da tela e escolha <b>Abrir no navegador</b> (Safari).</li>' +
        '<li>No Safari, toque em <b>Compartilhar</b> (o quadrado com a seta para cima).</li>' +
        '<li>Escolha <b>Adicionar à Tela de Início</b>.</li></ol>';
      abrir = true; rotulo = 'Tentar abrir o Safari';
    } else if (env.ios) {
      html = '<ol><li>Toque no botão <b>Compartilhar</b> (o quadrado com a seta para cima), na barra do Safari.</li>' +
        '<li>Escolha <b>Adicionar à Tela de Início</b>.</li><li>Confirme em <b>Adicionar</b>.</li></ol>';
    } else if (env.android) {
      html = '<ol><li>Toque no menu <b>⋮</b> do navegador (canto superior).</li>' +
        '<li>Escolha <b>Instalar aplicativo</b> ou <b>Adicionar à tela inicial</b>.</li></ol>';
    } else {
      html = '<p>No seu navegador, procure o ícone de <b>instalar</b> na barra de endereço (um monitor com uma seta para baixo), ou abra o menu <b>⋮</b> e escolha <b>Instalar</b>.</p>' +
        '<p>Funciona no Chrome, Edge e Opera. No Firefox e no Safari de computador a instalação não fica disponível.</p>';
    }
    corpo.innerHTML = html;
    btnAbrir.hidden = !abrir; btnAbrir.textContent = rotulo;
    $('#instruVeu').hidden = false;
  }
  function fecharInstrucoes() { $('#instruVeu').hidden = true; }

  /* Tira a pessoa do navegador interno: Android abre o Chrome direto na página; iOS tenta o Safari. */
  function abrirNoNavegador() {
    const env = ambiente();
    if (env.android) {
      const semEsquema = location.href.replace(/^https?:\/\//, '');
      location.href = 'intent://' + semEsquema + '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(location.href) + ';end';
    } else if (env.ios) {
      location.href = 'x-safari-' + location.href;
    }
  }

  /* X do cartão: só por agora (volta na próxima abertura) ou nunca mais.
   * Tocar fora = "mais tarde". O item do menu continua lá enquanto não instalar. */
  function perguntarDispensar() {
    dispensadoSessao = true; esconderCartao();
    $('#dispVeu').hidden = false;
  }
  function responderDispensar(naoVerMais) {
    $('#dispVeu').hidden = true;
    if (naoVerMais) setPref();
  }

  // ---------------- ligações ----------------
  instalado = estaInstalado();
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();             // sem o mini-banner automático do navegador
    promptInstalar = e;             // guardado para o clique
    instalado = false;
    atualizarBotaoMenu(); mostrarCartao();
  });
  window.addEventListener('appinstalled', () => {
    instalado = true; promptInstalar = null;
    esconderCartao(); atualizarBotaoMenu();
  });
  const mi = $('#menuInstalar');
  if (mi) mi.addEventListener('click', () => { const m = $('#menu'); if (m) m.hidden = true; instalarApp(); });
  $('#ciInstalar').addEventListener('click', instalarApp);
  $('#ciX').addEventListener('click', perguntarDispensar);
  $('#instruFechar').addEventListener('click', fecharInstrucoes);
  $('#instruAbrir').addEventListener('click', abrirNoNavegador);
  $('#instruVeu').addEventListener('pointerdown', e => { if (e.target.id === 'instruVeu') fecharInstrucoes(); });
  $('#dispMaisTarde').addEventListener('click', () => responderDispensar(false));
  $('#dispNaoVer').addEventListener('click', () => responderDispensar(true));
  $('#dispVeu').addEventListener('pointerdown', e => { if (e.target.id === 'dispVeu') responderDispensar(false); });

  atualizarBotaoMenu();
  mostrarCartao();

  window.CalcInstalar = { instalarApp, estaInstalado: () => instalado };
})();
