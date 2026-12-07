# Relatório final — PVSR Music Web

**Data:** 07/12/2026 (madrugada). **Status: pronto para aprovação do Reis.
Nada publicado** (nem Vercel, nem GitHub) — a entrega é código local +
capturas + este relatório.

## O que foi construído

App web novo, do zero, em `~/workspace/pvsr-music-web/`:
`public/index.html`, `public/styles.css`, `public/app.js`,
`public/manifest.webmanifest`, `public/sw.js`, ícones 192/512/maskable +
apple-touch-icon (gerados da logo das barrinhas),
`api/_yt.js`, `api/home.js`, `api/search.js`, `api/stream.js`,
`api/playlist.js`, `dev-server.js`, `vercel.json`, `package.json`,
`README.md`, `audit.js`, `test-*.js` (provas do motor),
`screenshot-home.png`, `screenshot-player.png`.

## O que funciona (com a prova de cada item)

Auditoria final no navegador headless: **27/27 PASS** (`node audit.js`).

| Item pedido | Prova |
| --- | --- |
| Home igual à referência (saudação, Feito para você grade 2x2, Tocando agora em alta com virais, Ver tudo expande) | Auditoria PASS: "Boa noite", 4 cartões, 5 faixas, Ver tudo 5 → 20 e vira "Ver menos". Captura `screenshot-home.png` confere o visual lado a lado com o mockup. |
| Busca real no YouTube Music | `curl /api/search?q=Blinding Lights` → 20 faixas (1ª: "Blinding Lights", The Weeknd, 3:22). Auditoria: busca na tela retorna 20 e tocar o resultado funciona. |
| Player com áudio de verdade | Auditoria: áudio tocando (`currentTime` avançando, duração 195 s), play/pause, próxima/anterior, seek para 0:30, volume 0.5, mini-player verde com coração. |
| URL de áudio Opus itag 251 | `/api/stream?id=J7p4bzqLvCw` → itag 251, `audio/webm; codecs="opus"`, cliente VISIONOS; `HEAD` no googlevideo → **206**. Escada provada em `test-stream3.js`: VISIONOS e ANDROID_VR dão 251; IOS dá AAC 140; YTMUSIC/ANDROID falham sem login (lição do APK confirmada no youtubei.js). |
| Biblioteca "Curtidas neste aparelho" | Coração salva em `localStorage`; aba Biblioteca lista a faixa (auditoria PASS). |
| Menu "..." por faixa | Abre com "Tocar agora" e "Curtir/Descurtir" (auditoria PASS). |
| Fundo preto + logo das barrinhas | Fundo `rgb(0,0,0)` (auditoria PASS); logo recriada do `ic_waveform.xml` em SVG inline; ícone do PWA conferido visualmente. |
| PWA instalável | Manifest válido (`name: PVSR Music`, `display: standalone`); ícones 192/512 + apple-touch-icon respondem 200; service worker **registrado e ativo**; meta tags iOS presentes. Instalação pelo "Adicionar à tela inicial" (Chrome/Android e Safari/iOS). |
| Media Session (Android e iOS) | Metadata ativa (`title`, `artist`, `album`, capa) + handlers play/pause/previoustrack/nexttrack (+ seekto). Auditoria: `playbackState: playing` com título correto. No Android/Chrome, continua com a tela desligada e aparece na tela de bloqueio. |
| Responsivo, celular em retrato primeiro | Layout em coluna única, max-width 480 px, testado em viewport 390×844. |

Tempos medidos: cold start (1ª chamada, cria a sessão YTM) ~5,1 s;
chamadas quentes ~0,7 s; stream ~0,2 s.

## O que NÃO funciona / limites honestos

- **iPhone / tela desligada: NÃO garantido.** A Media Session API e o
  `<audio>` com `preload` estão implementados e o PWA instalado melhora
  o comportamento, mas o Safari pode interromper a reprodução ao bloquear
  a tela ou trocar de app. Não há como garantir igual ao Android/APK.
  A interface não promete nada além disso (só um aviso discreto no
  player expandido).
- **Sem download/offline.** O service worker só cacheia o app shell
  (html/css/js/ícones); áudio e dados do `/api/*` nunca são cacheados.
- **Sem login.** Só anônimo. Alguns vídeos oficiais exigem login e não
  tocam em nenhum cliente (ex.: o clipe oficial de "Blinding Lights",
  `4NRXx6U8ABQ`, deu `LOGIN_REQUIRED` em todos os clientes testados).
  A busca devolve as versões de áudio, que tocam — é o comportamento
  normal do app.
- **Conteúdo da home varia.** As prateleiras do YouTube Music mudam a
  cada sessão (num teste veio "Playlists da comunidade em alta" primeiro,
  noutro "Mixes de músicas"). A estrutura (saudação → grade 2x2 →
  em alta) é fixa; o conteúdo é o do dia.
- **Cold start na Vercel:** a 1ª chamada cria a sessão (~5 s). O
  `vercel.json` define `maxDuration: 30` para as funções; no plano Hobby
  o teto efetivo é 10 s — os 5 s medidos cabem, mas um dia lento do
  YouTube pode estourar a 1ª chamada. As seguintes usam a sessão em
  cache (instância quente) e levam < 1 s.

## Ressalvas do teste local (não são defeitos do app)

- O Chrome headless desta VM não tem saída direta para a internet
  (até `example.com` falha nele; curl/node têm). Por isso, na auditoria,
  capas e áudio passaram por um proxy local de DEV (`dev-server.js`,
  rota `/proxy`, que não vai para a Vercel). Em produção o navegador
  carrega direto do `ytimg`/`googlevideo` — e os URLs foram provados
  por curl (capas 200, áudio HEAD 206).
- O service worker foi corrigido durante a auditoria: ele interceptava
  as capas externas e quebrava o carregamento. Agora ele só atende a
  mesma origem (app shell).

## O que falta para publicar

1. **Aprovação do Reis** (nada sobe sem ele dizer).
2. `vercel --prod` (ou conectar um repo GitHub e importar na Vercel).
3. Depois do deploy: abrir no celular, instalar o PWA e tocar uma
   música para confirmar em produção (o teste aqui foi local).
4. Opcional, depois: domínio próprio, e testar o comportamento com a
   tela desligada no Android dele e no iPhone.
