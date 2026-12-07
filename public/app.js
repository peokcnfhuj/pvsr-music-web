// PVSR Music Web — frontend (sem framework).
// Motor no servidor (/api/*). Áudio real via <audio> + Media Session API.
(function () {
  'use strict';

  const $ = (s) => document.querySelector(s);

  // ---------- player: YouTube IFrame API (áudio no navegador) ----------
  // O áudio toca no player oficial do YouTube, no NAVEGADOR DE QUEM OUVE
  // (IP/conexão confiável). O servidor da Vercel é bloqueado pelo YouTube
  // (LOGIN_REQUIRED no /api/stream), então a reprodução não passa mais por
  // ele. O adapter abaixo expõe a mesma interface do <audio> antigo
  // (play/pause/currentTime/duration/volume/paused + eventos play/pause/
  // ended/error/timeupdate/loadedmetadata), então o resto do app não muda.
  const audio = (function makeYTAdapter() {
    const bus = document.createElement('div'); // só para addEventListener/dispatch
    let yt = null;            // YT.Player
    let apiReady = false;     // iframe_api carregou e chamou o callback
    let apiFailed = false;    // script não carregou / demorou demais
    let playerReady = false;  // onReady do player disparou
    let createTries = 0;
    let pendingId = null;     // vídeo pedido antes do player existir
    let duration = 0;
    let currentTime = 0;
    let paused = true;
    let volume = 0.8;
    let timer = null;
    let endedEmitted = false;
    let lastError = null; // código do último onError do YT (2, 5, 100, 101, 150)
    let apiAttempts = 0;     // tentativas de carregar o script já iniciadas
    let apiLoading = false;  // há um <script> da API pendente
    let apiRetryScheduled = false; // retry já agendado (evita agendar 2x)
    let apiTimer = null;     // timeout da tentativa atual
    let apiStatus = 'loading'; // 'loading' | 'ready' | 'failed' (visível no mini-player)
    const MAX_API_ATTEMPTS = 4;               // tentativas automáticas por rodada
    const API_RETRY_DELAYS = [1500, 3000, 6000]; // espera entre as tentativas 1→2, 2→3, 3→4
    const API_ATTEMPT_TIMEOUT = 12000;        // ms esperando cada tentativa

    function emit(name) { bus.dispatchEvent(new Event(name)); }
    function applyVolume() {
      if (yt && playerReady) { try { yt.setVolume(Math.round(volume * 100)); } catch (e) {} }
    }
    function tick() {
      if (!yt || !playerReady) return;
      try {
        const d = yt.getDuration();
        const t = yt.getCurrentTime();
        if (d && !isNaN(d)) duration = d;
        if (t != null && !isNaN(t)) currentTime = t;
        emit('timeupdate');
      } catch (e) {}
    }
    function startTimer() { stopTimer(); timer = setInterval(tick, 250); }
    function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

    function onStateChange(ev) {
      const S = window.YT && window.YT.PlayerState;
      if (!S) return;
      if (ev.data === S.PLAYING) {
        paused = false;
        endedEmitted = false;
        emit('play');
        startTimer();
        tick();
      } else if (ev.data === S.PAUSED) {
        paused = true;
        stopTimer();
        tick();
        emit('pause');
      } else if (ev.data === S.ENDED) {
        paused = true;
        stopTimer();
        if (!endedEmitted) { endedEmitted = true; emit('ended'); }
      } else if (ev.data === S.CUED) {
        try { const d = yt.getDuration(); if (d) duration = d; } catch (e) {}
        emit('loadedmetadata');
      }
      emit('ytstatechange'); // mini-player mostra "Carregando…" enquanto bufferiza
    }

    function onError(ev) {
      // 2=parâmetro inválido, 5=erro do player, 100=vídeo não existe,
      // 101/150=incorporação desativada pelo dono do vídeo.
      lastError = ev && ev.data;
      paused = true;
      stopTimer();
      emit('error');
    }

    function createPlayer() {
      if (!window.YT || !window.YT.Player || yt) return;
      if (createTries >= 5) return;
      createTries += 1;
      try {
        yt = new window.YT.Player('yt-player', {
          width: '1',
          height: '1',
          playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, playsinline: 1, rel: 0, origin: location.origin },
          events: {
            onReady: () => {
              playerReady = true;
              applyVolume();
              if (pendingId) { const id = pendingId; pendingId = null; loadId(id); }
            },
            onStateChange,
            onError,
          },
        });
      } catch (e) {
        yt = null;
        setTimeout(createPlayer, 1000);
      }
    }

    function loadId(id) {
      if (!id) return;
      if (!yt || !playerReady) { pendingId = id; ensureAPI(); return; }
      pendingId = null;
      try { yt.loadVideoById({ videoId: id, startSeconds: 0 }); } catch (e) { /* onError cobre */ }
    }

    // Carrega a IFrame API (https://www.youtube.com/iframe_api) COM RETRY.
    // No celular do usuário o script pode falhar (navegador embutido de
    // outro app, rede instável): em vez de desistir de vez, tenta de novo
    // sozinho até MAX_API_ATTEMPTS vezes, com espera crescente. Se esgotar,
    // o próximo toque do usuário numa música começa uma nova rodada.
    function setApiStatus(s) {
      if (apiStatus === s) return;
      apiStatus = s;
      emit('apistatus');
    }
    function apiAttemptFailed() {
      apiLoading = false;
      clearTimeout(apiTimer);
      apiTimer = null;
      if (apiReady) return;
      if (apiAttempts < MAX_API_ATTEMPTS) {
        if (apiRetryScheduled) return;
        apiRetryScheduled = true;
        const delay = API_RETRY_DELAYS[apiAttempts - 1] || 6000;
        setTimeout(() => { apiRetryScheduled = false; loadAPI(); }, delay);
      } else {
        apiFailed = true;
        setApiStatus('failed');
        toast('Não consegui carregar o player do YouTube. Toque numa música para tentar de novo.');
      }
    }
    function loadAPI() {
      if (apiReady) { createPlayer(); return; }
      if (apiLoading) return; // já há uma tentativa em curso
      if (apiAttempts >= MAX_API_ATTEMPTS) {
        apiFailed = true;
        setApiStatus('failed');
        return;
      }
      if (window.YT && window.YT.Player) {
        apiReady = true;
        setApiStatus('ready');
        createPlayer();
        return;
      }
      apiAttempts += 1;
      apiRetryScheduled = false;
      apiFailed = false;
      apiLoading = true;
      setApiStatus('loading');
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      s.onerror = () => apiAttemptFailed();
      document.head.appendChild(s);
      clearTimeout(apiTimer);
      apiTimer = setTimeout(() => { if (!apiReady) apiAttemptFailed(); }, API_ATTEMPT_TIMEOUT);
    }
    // Chamado quando o usuário toca numa música / play: se a API ainda não
    // está pronta, (re)dispara o carregamento em vez de ficar parado.
    function ensureAPI() {
      if (apiReady) { createPlayer(); return; }
      if (apiLoading) return;
      if (apiAttempts >= MAX_API_ATTEMPTS) apiAttempts = 0; // nova rodada por toque do usuário
      loadAPI();
    }
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(apiTimer);
      apiTimer = null;
      apiLoading = false;
      apiRetryScheduled = false;
      apiReady = true;
      apiFailed = false;
      setApiStatus('ready');
      createPlayer();
    };
    loadAPI();

    const adapter = {
      _src: '',
      get src() { return this._src; },
      set src(v) { this._src = v || ''; },
      get paused() { return paused; },
      get duration() { return duration; },
      get currentTime() { return currentTime; },
      set currentTime(v) {
        currentTime = +v || 0;
        if (yt && playerReady) { try { yt.seekTo(currentTime, true); } catch (e) {} }
      },
      get volume() { return volume; },
      set volume(v) { volume = Math.max(0, Math.min(1, +v || 0)); applyVolume(); },
      addEventListener: (n, f, o) => bus.addEventListener(n, f, o),
      removeEventListener: (n, f, o) => bus.removeEventListener(n, f, o),
      play() {
        if (yt && playerReady) { try { yt.playVideo(); } catch (e) {} }
        else if (adapter._src) { loadId(adapter._src.replace(/^yt:/, '')); }
        return Promise.resolve();
      },
      pause() {
        if (yt && playerReady) { try { yt.pauseVideo(); } catch (e) {} }
        return Promise.resolve();
      },
      // Troca a faixa: carrega o vídeo no player oficial (dá play sozinho).
      loadVideo(id) {
        adapter._src = 'yt:' + id;
        paused = true;
        currentTime = 0;
        duration = 0;
        loadId(id);
      },
      // Depuração/testes: estado do player do YouTube (-1 = sem player).
      get _ytState() {
        try { return yt && playerReady ? yt.getPlayerState() : -1; } catch (e) { return -1; }
      },
      get _apiReady() { return apiReady; },
      get _apiStatus() { return apiStatus; },
      get _apiAttempts() { return apiAttempts; },
      get _playerReady() { return playerReady; },
      get _apiFailed() { return apiFailed; },
      get _lastError() { return lastError; },
    };
    return adapter;
  })();
  window.__pvsrAudio = audio; // depuração/testes automatizados

  // ---------- estado ----------
  const state = {
    queue: [],
    index: -1,
    current: null,
    playing: false,
    gridExpanded: false,
    trendingExpanded: false,
    madeForYou: [],
    trending: [],
    likes: loadLikes(),
  };

  function loadLikes() {
    try { return JSON.parse(localStorage.getItem('pvsr-likes') || '[]'); } catch (e) { return []; }
  }
  function saveLikes() {
    try { localStorage.setItem('pvsr-likes', JSON.stringify(state.likes)); } catch (e) {}
  }
  function isLiked(id) { return state.likes.some((t) => t.id === id); }

  // ---------- util ----------
  function fmtTime(sec) {
    if (sec == null || isNaN(sec)) return '0:00';
    sec = Math.floor(sec);
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 3500);
  }
  function esc(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---------- abas ----------
  const views = { home: $('#view-home'), search: $('#view-search'), library: $('#view-library') };
  function showView(name) {
    Object.entries(views).forEach(([k, el]) => { el.hidden = k !== name; });
    document.querySelectorAll('.nav-item').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === name);
    });
    if (name === 'library') renderLikes();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.addEventListener('click', () => showView(b.dataset.view));
  });

  // ---------- saudação ----------
  (function greeting() {
    const h = new Date().getHours();
    $('#greeting').textContent = h >= 5 && h < 12 ? 'Bom dia' : h >= 12 && h < 18 ? 'Boa tarde' : 'Boa noite';
  })();

  // ---------- home ----------
  async function loadHome() {
    $('#home-loading').hidden = false;
    $('#home-error').hidden = true;
    $('#home-content').hidden = true;
    try {
      const res = await fetch('/api/home');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha ao carregar');
      state.madeForYou = data.madeForYou || [];
      state.trending = data.trending || [];
      renderGrid();
      renderTrending();
      $('#home-content').hidden = false;
    } catch (e) {
      const el = $('#home-error');
      el.innerHTML = 'Não consegui carregar a Início. ' + esc(e.message) + ' <button id="retry-home">Tentar de novo</button>';
      el.hidden = false;
      const btn = $('#retry-home');
      if (btn) btn.addEventListener('click', loadHome);
    } finally {
      $('#home-loading').hidden = true;
    }
  }

  function renderGrid() {
    const cards = state.gridExpanded ? state.madeForYou : state.madeForYou.slice(0, 4);
    $('#grid-made').innerHTML = cards.map((c, i) => (
      '<button class="card" data-i="' + i + '">' +
        (c.thumbnail ? '<img src="' + esc(c.thumbnail) + '" alt="" loading="lazy">' : '<span class="note-icon">♫</span>') +
        '<span class="card-body" style="display:block">' +
          '<span class="card-title">' + esc(c.title || 'Sem título') + '</span>' +
          '<span class="card-sub">' + esc(c.subtitle || '') + '</span>' +
        '</span>' +
      '</button>'
    )).join('') || '<p class="hint">Nenhum cartão no momento.</p>';
    $('#toggle-grid').textContent = state.gridExpanded ? 'Ver menos' : 'Ver tudo';
    document.querySelectorAll('#grid-made .card').forEach((el) => {
      el.addEventListener('click', () => {
        const card = (state.gridExpanded ? state.madeForYou : state.madeForYou.slice(0, 4))[+el.dataset.i];
        openCard(card);
      });
    });
  }

  function trackRowHTML(t, i) {
    const sub = [t.artist, t.durationText].filter(Boolean).join(' • ');
    return '<div class="track-row' + (state.current && state.current.id === t.id ? ' playing' : '') + '" data-i="' + i + '">' +
      '<img class="track-thumb" src="' + esc(t.thumbnail || '') + '" alt="" loading="lazy">' +
      '<div class="track-info"><div class="track-title">' + esc(t.title) + '</div>' +
      '<div class="track-sub">' + esc(sub) + '</div></div>' +
      '<button class="track-menu" data-menu="' + i + '" aria-label="Opções">•••</button>' +
    '</div>';
  }

  function bindTrackRows(container, list) {
    container.querySelectorAll('.track-row').forEach((row) => {
      row.addEventListener('click', (ev) => {
        if (ev.target.closest('.track-menu')) return;
        playTrack(list[+row.dataset.i], list);
      });
    });
    container.querySelectorAll('.track-menu').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openMenu(list[+btn.dataset.menu], list);
      });
    });
  }

  function renderTrending() {
    const tracks = state.trendingExpanded ? state.trending.slice(0, 20) : state.trending.slice(0, 5);
    const el = $('#list-trending');
    el.innerHTML = tracks.map(trackRowHTML).join('') || '<p class="hint">Nada em alta no momento.</p>';
    bindTrackRows(el, tracks);
    $('#toggle-trending').textContent = state.trendingExpanded ? 'Ver menos' : 'Ver tudo';
  }

  $('#toggle-grid').addEventListener('click', () => { state.gridExpanded = !state.gridExpanded; renderGrid(); });
  $('#toggle-trending').addEventListener('click', () => { state.trendingExpanded = !state.trendingExpanded; renderTrending(); });

  async function openCard(card) {
    if (!card) return;
    if (card.playlistId) {
      toast('Carregando playlist…');
      try {
        const res = await fetch('/api/playlist?id=' + encodeURIComponent(card.playlistId));
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Falha na playlist');
        if (!data.tracks?.length) { toast('Playlist vazia.'); return; }
        playTrack(data.tracks[0], data.tracks);
      } catch (e) {
        toast(e.message);
      }
    } else if (card.videoId) {
      playTrack({ id: card.videoId, title: card.title, artist: card.subtitle || '', thumbnail: card.thumbnail }, [ { id: card.videoId, title: card.title, artist: card.subtitle || '', thumbnail: card.thumbnail } ]);
    }
  }

  // ---------- busca ----------
  let searchTimer = null;
  $('#search-input').addEventListener('input', (ev) => {
    const q = ev.target.value.trim();
    clearTimeout(searchTimer);
    if (!q) {
      $('#list-search').innerHTML = '';
      $('#search-hint').hidden = false;
      return;
    }
    searchTimer = setTimeout(() => doSearch(q), 400);
  });
  $('#search-input').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      clearTimeout(searchTimer);
      const q = ev.target.value.trim();
      if (q) doSearch(q);
    }
  });

  async function doSearch(q) {
    $('#search-hint').hidden = true;
    $('#search-loading').hidden = false;
    $('#search-error').hidden = true;
    try {
      const res = await fetch('/api/search?q=' + encodeURIComponent(q));
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha na busca');
      const el = $('#list-search');
      el.innerHTML = (data.tracks || []).map(trackRowHTML).join('') || '<p class="hint">Nada encontrado para “' + esc(q) + '”.</p>';
      bindTrackRows(el, data.tracks || []);
    } catch (e) {
      const el = $('#search-error');
      el.textContent = e.message;
      el.hidden = false;
    } finally {
      $('#search-loading').hidden = true;
    }
  }

  // ---------- biblioteca (curtidas) ----------
  function renderLikes() {
    const el = $('#list-likes');
    el.innerHTML = state.likes.map(trackRowHTML).join('');
    bindTrackRows(el, state.likes);
    $('#likes-empty').hidden = state.likes.length > 0;
    refreshPlayingRow();
  }

  function toggleLike(track) {
    if (!track) return;
    const i = state.likes.findIndex((t) => t.id === track.id);
    if (i >= 0) {
      state.likes.splice(i, 1);
      toast('Removido das curtidas.');
    } else {
      state.likes.unshift({
        id: track.id, title: track.title, artist: track.artist || '',
        album: track.album || '', duration: track.duration ?? null,
        durationText: track.durationText || '', thumbnail: track.thumbnail || '',
      });
      toast('Adicionado às curtidas.');
    }
    saveLikes();
    updateLikeButtons();
    if (!views.library.hidden) renderLikes();
  }

  // ---------- menu "..." ----------
  let menuTrack = null, menuQueue = null;
  function openMenu(track, queue) {
    menuTrack = track; menuQueue = queue;
    $('#menu-title').textContent = track.title + (track.artist ? ' — ' + track.artist : '');
    $('#menu-like').innerHTML = (isLiked(track.id) ? '♥&nbsp; Descurtir' : '♡&nbsp; Curtir');
    $('#menu-sheet').hidden = false;
    $('#menu-backdrop').hidden = false;
  }
  function closeMenu() {
    $('#menu-sheet').hidden = true;
    $('#menu-backdrop').hidden = true;
    menuTrack = null;
  }
  $('#menu-close').addEventListener('click', closeMenu);
  $('#menu-backdrop').addEventListener('click', closeMenu);
  $('#menu-play').addEventListener('click', () => { const t = menuTrack, q = menuQueue; closeMenu(); if (t) playTrack(t, q || [t]); });
  $('#menu-like').addEventListener('click', () => { const t = menuTrack; closeMenu(); if (t) toggleLike(t); });

  // ---------- player ----------
  function playTrack(track, queue) {
    if (!track) return;
    state.queue = Array.isArray(queue) && queue.length ? queue : [track];
    state.index = Math.max(0, state.queue.findIndex((t) => t.id === track.id));
    state.current = state.queue[state.index];
    updatePlayerUI();
    setMediaSession(state.current);
    $('#mini-player').hidden = false;
    // O áudio toca no player oficial do YouTube (IFrame API) no navegador
    // de quem ouve — sem passar pelo /api/stream do servidor.
    audio.loadVideo(state.current.id);
  }

  function playIndex(i) {
    if (i < 0 || i >= state.queue.length) return;
    playTrack(state.queue[i], state.queue);
  }
  function nextTrack() { if (state.index + 1 < state.queue.length) playIndex(state.index + 1); else toast('Fim da fila.'); }
  function prevTrack() {
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    if (state.index - 1 >= 0) playIndex(state.index - 1);
  }

  // Legenda do mini-player: mostra o estado do player do YouTube quando
  // ele ainda não está pronto, para o usuário VER o que está acontecendo
  // em vez de uma falha silenciosa.
  function miniSubtitle() {
    const t = state.current;
    if (!t) return '—';
    const st = audio._apiStatus;
    if (st === 'loading') return (t.artist || '') + ' • Carregando player…';
    if (st === 'failed') return (t.artist || '') + ' • Toque para tentar de novo';
    // API pronta mas o vídeo ainda bufferizando (3) ou na fila (5):
    // mostra que está carregando em vez de só o nome do artista.
    if (!state.playing && (audio._ytState === 3 || audio._ytState === 5)) return (t.artist || '') + ' • Carregando…';
    return (t.artist || '') + (state.playing ? ' • Tocando agora' : '');
  }

  function updatePlayerUI() {
    const t = state.current;
    if (!t) return;
    const thumb = t.thumbnail || '';
    $('#mini-cover').src = thumb;
    $('#mini-title').textContent = t.title;
    $('#mini-artist').textContent = miniSubtitle();
    $('#player-cover').src = thumb;
    $('#player-title').textContent = t.title;
    $('#player-artist').textContent = t.artist || '';
    $('#time-total').textContent = fmtTime(t.duration);
    updateLikeButtons();
    refreshPlayingRow();
  }

  function updateLikeButtons() {
    const liked = state.current ? isLiked(state.current.id) : false;
    const heart = liked ? '♥' : '♡';
    $('#mini-like').textContent = heart;
    $('#mini-like').classList.toggle('liked', liked);
    $('#player-like').textContent = heart;
    $('#player-like').classList.toggle('liked', liked);
  }

  function refreshPlayingRow() {
    document.querySelectorAll('.track-row').forEach((row) => {
      const list = row.closest('#list-trending') ? state.trending : row.closest('#list-likes') ? state.likes : null;
      if (!list) return;
      const t = list[+row.dataset.i];
      row.classList.toggle('playing', !!(t && state.current && t.id === state.current.id));
    });
  }

  function setPlayingUI(playing) {
    state.playing = playing;
    $('#mini-play').textContent = playing ? '⏸' : '▶';
    $('#btn-play').textContent = playing ? '⏸' : '▶';
    if (state.current) $('#mini-artist').textContent = miniSubtitle();
    if ('mediaSession' in navigator) {
      try { navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'; } catch (e) {}
    }
  }

  // ---------- Media Session API ----------
  // Android/Chrome: áudio continua com a tela desligada e aparece na tela
  // de bloqueio. iPhone/Safari: melhora, mas o Safari pode pausar ao
  // bloquear a tela ou trocar de app — não é garantido como no APK.
  function setMediaSession(track) {
    if (!('mediaSession' in navigator)) return;
    try {
      const artwork = track.thumbnail ? [{ src: track.thumbnail, sizes: '512x512', type: 'image/jpeg' }] : [];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title || 'PVSR Music',
        artist: track.artist || 'PVSR Music',
        album: track.album || 'PVSR Music',
        artwork,
      });
      navigator.mediaSession.setActionHandler('play', () => audio.play());
      navigator.mediaSession.setActionHandler('pause', () => audio.pause());
      navigator.mediaSession.setActionHandler('previoustrack', prevTrack);
      navigator.mediaSession.setActionHandler('nexttrack', nextTrack);
      try {
        navigator.mediaSession.setActionHandler('seekto', (d) => {
          if (d.seekTime != null) audio.currentTime = d.seekTime;
        });
      } catch (e) {}
    } catch (e) { /* navegador sem suporte total — segue sem Media Session */ }
  }

  // ---------- eventos do áudio ----------
  audio.addEventListener('apistatus', () => { if (state.current) $('#mini-artist').textContent = miniSubtitle(); });
  audio.addEventListener('ytstatechange', () => { if (state.current) $('#mini-artist').textContent = miniSubtitle(); });
  audio.addEventListener('play', () => setPlayingUI(true));
  audio.addEventListener('pause', () => setPlayingUI(false));
  audio.addEventListener('ended', nextTrack);
  audio.addEventListener('error', () => {
    if (!audio.src) return;
    toast('Erro ao tocar o áudio. Tente outra música.');
    // Faixa não incorporável (ou outro erro do player): pula para a
    // próxima sem travar o app.
    const badId = state.current && state.current.id;
    setTimeout(() => {
      if (state.current && state.current.id === badId) nextTrack();
    }, 800);
  });
  audio.addEventListener('timeupdate', () => {
    if (audio.duration && !$('#player-seek').matches(':active')) {
      $('#player-seek').value = (audio.currentTime / audio.duration) * 100;
    }
    $('#time-now').textContent = fmtTime(audio.currentTime);
    if (audio.duration) $('#time-total').textContent = fmtTime(audio.duration);
  });
  audio.addEventListener('loadedmetadata', () => {
    if (audio.duration) $('#time-total').textContent = fmtTime(audio.duration);
  });

  // ---------- controles ----------
  function togglePlay() {
    if (!state.current) { toast('Escolha uma música para tocar.'); return; }
    if (audio.paused) audio.play().catch((e) => toast(e.message));
    else audio.pause();
  }
  $('#mini-play').addEventListener('click', togglePlay);
  $('#btn-play').addEventListener('click', togglePlay);
  $('#btn-next').addEventListener('click', nextTrack);
  $('#btn-prev').addEventListener('click', prevTrack);
  $('#mini-like').addEventListener('click', () => toggleLike(state.current));
  $('#player-like').addEventListener('click', () => toggleLike(state.current));
  $('#mini-info').addEventListener('click', () => { if (state.current) $('#player-sheet').hidden = false; });
  $('#mini-cover').addEventListener('click', () => { if (state.current) $('#player-sheet').hidden = false; });
  $('#player-close').addEventListener('click', () => { $('#player-sheet').hidden = true; });
  $('#player-seek').addEventListener('input', (ev) => {
    if (audio.duration) audio.currentTime = (ev.target.value / 100) * audio.duration;
  });
  $('#player-volume').addEventListener('input', (ev) => { audio.volume = ev.target.value / 100; });
  audio.volume = 0.8;

  // ---------- PWA ----------
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    $('#btn-install').hidden = false;
  });
  $('#btn-install').addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice.catch(() => {});
    deferredPrompt = null;
    $('#btn-install').hidden = true;
  });
  // iPhone: sem evento de instalação — mostra a dica na Biblioteca.
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (isIOS) $('#ios-install-hint').hidden = false;

  // ---------- início ----------
  loadHome();
})();
