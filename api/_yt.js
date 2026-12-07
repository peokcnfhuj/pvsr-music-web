// PVSR Music Web — motor YouTube Music (youtubei.js), lado do servidor.
// NUNCA expor isso no navegador: o proxy é o /api/*.
//
// LIÇÃO DO APK (obrigatória): o cliente WEB_REMIX/YTMUSIC exige poToken
// para reprodução anônima. A escada de clientes para o player é:
//   VISIONOS -> ANDROID_VR -> IOS
// (confirmado em teste real: VISIONOS e ANDROID_VR devolvem Opus itag 251
// com HEAD 206; IOS devolve AAC itag 140. YTMUSIC/ANDROID falham sem
// login ou sem avaliador JS próprio.)
// A sessão precisa ser COMPLETA (sem generate_session_locally), porque o
// player JS do YouTube é necessário para decifrar as URLs. Com sessão
// local, VISIONOS/ANDROID_VR devolvem LOGIN_REQUIRED.
// youtubei.js v18 é ESM-only: require() dele quebra no Node da Vercel
// (ERR_REQUIRE_ESM → FUNCTION_INVOCATION_FAILED no ar). O Node 24 local
// aceita require(esm), por isso o erro só aparecia em produção.
// Carregamento via import() dinâmico, disponível em todo módulo CommonJS.
let innertubePromise = null;
function getInnertube() {
  if (!innertubePromise) {
    innertubePromise = import('youtubei.js').then((m) => m.Innertube);
  }
  return innertubePromise;
}

const STREAM_CLIENTS = ['VISIONOS', 'ANDROID_VR', 'IOS'];

let ytPromise = null;
function getYt() {
  if (!ytPromise) {
    ytPromise = getInnertube().then((Innertube) => Innertube.create({
      client_type: 'YTMUSIC',
      lang: 'pt',
      location: 'BR',
    })).catch((e) => { ytPromise = null; throw e; });
  }
  return ytPromise;
}

/** Melhor capa disponível de um item do parser. */
function thumbOf(it) {
  if (!it) return null;
  if (Array.isArray(it.thumbnail) && it.thumbnail.length) return it.thumbnail[it.thumbnail.length - 1]?.url || it.thumbnail[0]?.url;
  if (Array.isArray(it.thumbnails) && it.thumbnails.length) return it.thumbnails[it.thumbnails.length - 1]?.url || it.thumbnails[0]?.url;
  if (it.thumbnail?.thumbnails?.length) {
    const arr = it.thumbnail.thumbnails;
    return arr[arr.length - 1]?.url || arr[0]?.url;
  }
  return null;
}

function textOf(v) {
  if (!v) return '';
  if (typeof v === 'string') return v;
  return v.text || '';
}

/** Faixa normalizada para o frontend. */
function mapTrack(it) {
  if (!it) return null;
  const id = it.id || it.endpoint?.payload?.videoId;
  if (!id) return null;
  let artist = (it.artists || []).map((a) => a.name).filter(Boolean).join(', ');
  let duration = it.duration?.seconds ?? null;
  let durationText = it.duration?.text || '';
  // Itens tipo "video" (ex.: prateleira "Em alta"): o parser não preenche
  // artists/duration — a info está nas flex_columns ("Artista • X views").
  if (!artist || !durationText) {
    const second = it.flex_columns?.[1]?.title?.text || '';
    if (!artist && second) artist = second.split(' • ')[0].trim();
    if (!durationText) {
      const m = second.match(/(\d+:\d{2})\s*$/);
      if (m) durationText = m[1];
    }
  }
  return {
    id,
    title: textOf(it.title),
    artist: artist || (it.author?.name || ''),
    album: it.album?.name || '',
    duration,
    durationText,
    thumbnail: thumbOf(it) || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
}

/** Cartão "Feito para você" (playlist ou faixa). */
function mapCard(it) {
  if (!it) return null;
  const playlistId = it.endpoint?.payload?.playlistId || null;
  const videoId = it.endpoint?.payload?.videoId || it.id || null;
  if (!playlistId && !videoId) return null;
  const artist = (it.artists || []).map((a) => a.name).filter(Boolean).join(', ')
    || (it.flex_columns?.[1]?.title?.text || '').split(' • ')[0].trim();
  return {
    id: it.id || playlistId || videoId,
    playlistId,
    videoId,
    title: textOf(it.title),
    subtitle: textOf(it.subtitle) || artist,
    thumbnail: thumbOf(it),
  };
}

function shelfTitle(s) {
  return s.title?.text || s.header?.title?.text || '';
}

/**
 * Resolve a URL de áudio de uma faixa.
 * Tenta a escada de clientes até uma retornar playability OK + formato
 * de áudio (Opus itag 251 primeiro, AAC itag 140 como fallback).
 * Retorna { url, itag, mime, client, title, duration }.
 */
async function getStream(videoId) {
  const yt = await getYt();
  let lastErr = null;
  for (const client of STREAM_CLIENTS) {
    try {
      const info = await yt.getBasicInfo(videoId, { client });
      if (info.playability_status?.status !== 'OK') {
        lastErr = new Error(`playability ${info.playability_status?.status} no cliente ${client}`);
        continue;
      }
      const formats = info.streaming_data?.adaptive_formats || [];
      const fmt = formats.find((f) => f.itag === 251) || formats.find((f) => f.itag === 140);
      if (!fmt) { lastErr = new Error(`sem formato de áudio no cliente ${client}`); continue; }
      const url = await fmt.decipher(yt.session.player);
      if (!url) { lastErr = new Error(`URL vazia no cliente ${client}`); continue; }
      return {
        url,
        itag: fmt.itag,
        mime: fmt.mime_type,
        client,
        title: info.basic_info?.title || '',
        duration: info.basic_info?.duration || null,
      };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('stream indisponível');
}

module.exports = { getYt, getStream, mapTrack, mapCard, shelfTitle, thumbOf, textOf };
