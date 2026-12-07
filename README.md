# PVSR Music — versão WEB

App web de música do Pedro Reis, do zero (não reaproveita o código Kotlin
do APK). Mesma cara do app: fundo preto `#000000`, verde `#1DB954`,
logo das barrinhas, saudação por horário, "Feito para você" em grade 2x2
e "Tocando agora em alta" com as músicas virais.

## Como funciona

- **Frontend estático** (`public/`): HTML/CSS/JS puro, mobile-first.
  Início, Buscar, Biblioteca, player com áudio de verdade e mini-player.
  Curtidas salvas só no aparelho (`localStorage`).
- **Motor** (`api/`): YouTube Music via `youtubei.js`, rodando no servidor
  (funções serverless da Vercel). O navegador nunca fala com o YouTube
  direto — só com o `/api/*`.
- **Áudio**: a função `/api/stream` resolve a URL de áudio (Opus itag 251)
  com a escada de clientes **VISIONOS → ANDROID_VR → IOS** (lição do APK:
  o cliente WEB_REMIX/YTMUSIC exige poToken e não toca anônimo).
- **PWA**: `manifest.webmanifest` + `sw.js` (cache do app shell, nunca do
  áudio) + ícones gerados da logo das barrinhas. Instalável pelo
  "Adicionar à tela inicial" no Chrome/Android e no Safari/iOS.
- **Media Session API**: metadata + play/pause/anterior/próxima — no
  Android/Chrome o áudio continua com a tela desligada e aparece na tela
  de bloqueio. No iPhone o Safari pode pausar ao bloquear a tela (limite
  do navegador, não do app).

## Rodar local

```bash
npm install
npm run dev   # http://localhost:3000
```

`dev-server.js` é o equivalente local ao `vercel dev` (serve `public/` e
roteia `/api/*` para as funções em `api/`). A rota `/proxy` existe só
nele, para testes nesta VM — não vai para a Vercel.

## Publicar (só com a aprovação do Reis)

```bash
vercel --prod
```

Projeto Vercel novo (estático + funções). Não há repo GitHub nem projeto
criado — a entrega é este código local.

## Endpoints

| Rota | O que faz |
| --- | --- |
| `GET /api/home` | "Feito para você" (cartões) + "Tocando agora em alta" (20 faixas) |
| `GET /api/search?q=...` | Busca no YouTube Music (até 20 músicas) |
| `GET /api/stream?id=...` | URL de áudio (Opus 251 ou AAC 140) + cliente usado |
| `GET /api/playlist?id=...` | Faixas de um cartão "Feito para você" |

## Testes

- `node test-stream3.js` — prova do motor (escada de clientes + HEAD 206).
- `node audit.js` — auditoria final no navegador headless (27 checagens).
- Capturas: `screenshot-home.png`, `screenshot-player.png`.

## Limites conhecidos

- Sem download/offline. Sem login (só anônimo).
- Primeira chamada após cold start leva ~5 s (criação da sessão YTM);
  as seguintes, < 1 s.
- No iOS, o Safari pode interromper a reprodução ao bloquear a tela ou
  trocar de app — o PWA instalado melhora, mas não garante igual ao APK.
- Alguns vídeos oficiais exigem login e não tocam (ex.: o clipe oficial
  de "Blinding Lights"); a busca usa as versões de áudio, que tocam.
- O conteúdo da home varia a cada sessão — é o YouTube Music que decide
  as prateleiras do dia.
