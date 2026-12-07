// PVSR Music Web — motor YouTube Music (youtubei.js), lado do servidor.
// NUNCA expor isso no navegador: o proxy é o /api/*.
//
// LIÇÃO DO APK (obrigatória): o cliente WEB_REMIX/YTMUSIC exige poToken
// para reprodução anônima. A escada de clientes para o player é:
//   VISIONOS -> ANDROID_VR -> TV -> TV_EMBEDDED -> WEB_EMBEDDED ->
//   TV_SIMPLY -> IOS
// (confirmado em sonda local 07/12: VISIONOS, ANDROID_VR, TV_SIMPLY e
// IOS devolvem URL de áudio real decifrada; TV às vezes dá UNPLAYABLE
// ou LOGIN_REQUIRED; TV_EMBEDDED/WEB_EMBEDDED dão "video unavailable"
// em vídeos sem embed liberado; IOS só tem AAC itag 140.)
// POR QUE A ESCADA É LONGA: no ar (Vercel, IP de datacenter) o YouTube
// devolve playability LOGIN_REQUIRED até no IOS — VISIONOS e ANDROID_VR,
// que funcionam desta VM, falham lá. Os clientes TV e EMBEDDED são os
// mais tolerantes a reprodução anônima a partir de servidor (não exigem
// poToken historicamente: é o caminho que yt-dlp e outros usam quando
// WEB/ANDROID passam a exigir poToken). WEB e YTMUSIC (WEB_REMIX) ficam
// FORA da escada: exigem poToken e só gastariam tempo.
// ATENÇÃO — as respostas do YouTube são INSTÁVEIS: o mesmo cliente e
// vídeo alternam entre OK, LOGIN_REQUIRED e UNPLAYABLE entre chamadas
// seguidas (provável rate-limit/flag por rajada de /player). Um
// LOGIN_REQUIRED numa chamada isolada NÃO prova que o cliente morreu.
// poToken: o youtubei.js v18 ACEITA um po_token (Innertube.create e
// getBasicInfo), mas NÃO GERA um — gerar exige rodar o BotGuard do
// YouTube (pacote externo bgutils-js, VM pesada, token curto e atrelado
// ao IP; frágil em serverless). Não vale a pena: a escada TV/embedded
// é o caminho suportado sem dependência nova.
// A sessão precisa ser COMPLETA (sem generate_session_locally), porque o
// player JS do YouTube é necessário para decifrar as URLs. Com sessão
// local, VISIONOS/ANDROID_VR devolvem LOGIN_REQUIRED.
// youtubei.js v18 é ESM-only: require() dele quebra no Node da Vercel
// (ERR_REQUIRE_ESM → FUNCTION_INVOCATION_FAILED no ar). O Node 24 local
// aceita require(esm), por isso o erro só aparecia em produção.
// Carregamento via import() dinâmico, disponível em todo módulo CommonJS.
const vm = require('node:vm');

/**
 * Avaliador JavaScript para o youtubei.js, com o módulo `vm` NATIVO do
 * Node — nenhuma dependência nova.
 * Por que precisa: o youtubei.js v18 NÃO traz avaliador JS no Node (o
 * shim padrão só lança "To decipher URLs, you must provide your own
 * JavaScript evaluator"). Sem ele, decifrar URLs com cipher ou com o
 * parâmetro `n` (n-signature) falha — e é exatamente o caso dos formatos
 * dos clientes MWEB, ANDROID e TV_SIMPLY. Os formatos de VISIONOS e IOS
 * vêm com URL direta (sem cipher/n), por isso decifravam sem avaliador.
 * Contrato: o youtubei.js monta `data.output` = JS do player + uma
 * função `process(n, sp, s)` que devolve { sig, n } + um `return
 * process(...)` NO TOPO do script. Por isso o script TEM que rodar
 * como corpo de função (IIFE): um `return` no topo é erro de sintaxe
 * num script comum, e o valor devolvido pela IIFE é o { sig, n } que
 * o youtubei.js espera. O código executado é o do próprio player do
 * YouTube, num sandbox sem require/process/acesso ao sistema.
 */
function nodeEvaluator(data, env) {
  const sandbox = { ...env };
  vm.createContext(sandbox);
  const script = new vm.Script(`(function(){\n${data.output}\n})()`, { filename: 'youtube-player.js' });
  return script.runInContext(sandbox, { timeout: 5000 });
}

let innertubePromise = null;
function getInnertube() {
  if (!innertubePromise) {
    innertubePromise = import('youtubei.js').then((m) => {
      m.Platform.shim.eval = nodeEvaluator;
      return m.Innertube;
    });
  }
  return innertubePromise;
}

const STREAM_CLIENTS = [
  'VISIONOS', 'ANDROID_VR',
  'TV', 'TV_EMBEDDED', 'WEB_EMBEDDED', 'TV_SIMPLY',
  'IOS',
];
// FORA DA ESCADA (provado em sonda local, 07/12): MWEB e ANDROID — o
// YouTube devolve os 29 formatos SEM url e SEM cipher (só metadados;
// reprodução por SABR com poToken, que não temos). YTMUSIC_ANDROID —
// o endpoint /player devolve HTTP 400 sempre para esse cliente.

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
      const status = info.playability_status?.status;
      if (status !== 'OK') {
        console.log(`[stream] ${videoId} cliente=${client} playability=${status} reason=${info.playability_status?.reason || ''}`);
        lastErr = new Error(`playability ${status} no cliente ${client}`);
        continue;
      }
      const formats = info.streaming_data?.adaptive_formats || [];
      // Opus 251 primeiro, AAC 140 como fallback; por último qualquer
      // formato só de áudio que tenha URL ou cipher (alguns clientes
      // devolvem os formatos sem URL — ex.: MWEB/ANDROID — e esses não
      // servem; o filtro abaixo evita escolher um deles).
      const hasPlayableUrl = (f) => f.url || f.signature_cipher || f.cipher;
      const fmt = formats.find((f) => f.itag === 251 && hasPlayableUrl(f))
        || formats.find((f) => f.itag === 140 && hasPlayableUrl(f))
        || formats.find((f) => String(f.mime_type || '').startsWith('audio/') && !f.has_video && hasPlayableUrl(f));
      if (!fmt) {
        console.log(`[stream] ${videoId} cliente=${client} playability=OK sem formato de áudio (formatos: ${formats.length})`);
        lastErr = new Error(`sem formato de áudio no cliente ${client}`);
        continue;
      }
      const url = await fmt.decipher(yt.session.player);
      if (!url) {
        console.log(`[stream] ${videoId} cliente=${client} playability=OK itag=${fmt.itag} URL vazia após decipher`);
        lastErr = new Error(`URL vazia no cliente ${client}`);
        continue;
      }
      console.log(`[stream] ${videoId} OK cliente=${client} itag=${fmt.itag}`);
      return {
        url,
        itag: fmt.itag,
        mime: fmt.mime_type,
        client,
        title: info.basic_info?.title || '',
        duration: info.basic_info?.duration || null,
      };
    } catch (e) {
      console.log(`[stream] ${videoId} cliente=${client} erro=${e && e.message || e}`);
      lastErr = e;
    }
  }
  throw lastErr || new Error('stream indisponível');
}

module.exports = { getYt, getStream, mapTrack, mapCard, shelfTitle, thumbOf, textOf };
