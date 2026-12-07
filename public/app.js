// PVSR Music Web — frontend (sem framework).
// Motor no servidor (/api/*). Áudio real via <audio> + Media Session API.
(function () {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const audio = $('#audio');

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
  async function playTrack(track, queue) {
    if (!track) return;
    state.queue = Array.isArray(queue) && queue.length ? queue : [track];
    state.index = Math.max(0, state.queue.findIndex((t) => t.id === track.id));
    state.current = state.queue[state.index];
    updatePlayerUI();
    setMediaSession(state.current);
    $('#mini-player').hidden = false;
    try {
      const res = await fetch('/api/stream?id=' + encodeURIComponent(state.current.id));
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha ao tocar');
      audio.src = data.url;
      audio.play().catch((e) => toast('Não consegui tocar: ' + e.message));
    } catch (e) {
      toast(e.message);
    }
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

  function updatePlayerUI() {
    const t = state.current;
    if (!t) return;
    const thumb = t.thumbnail || '';
    $('#mini-cover').src = thumb;
    $('#mini-title').textContent = t.title;
    $('#mini-artist').textContent = (t.artist || '') + (state.playing ? ' • Tocando agora' : '');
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
    if (state.current) {
      $('#mini-artist').textContent = (state.current.artist || '') + (playing ? ' • Tocando agora' : '');
    }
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
  audio.addEventListener('play', () => setPlayingUI(true));
  audio.addEventListener('pause', () => setPlayingUI(false));
  audio.addEventListener('ended', nextTrack);
  audio.addEventListener('error', () => {
    if (audio.src) toast('Erro ao tocar o áudio. Tente outra música.');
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
