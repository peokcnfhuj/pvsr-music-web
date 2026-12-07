// PVSR Music Web — servidor local de desenvolvimento.
// Equivalente ao `vercel dev`: serve public/ e roteia /api/* para as
// funções serverless em api/ (mesmo formato req/res da Vercel).
// Uso: npm run dev  (abre http://localhost:3000)
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    // DEV-ONLY: /proxy?url=... — repassa um recurso externo pelo servidor.
    // Existe só porque o Chrome headless desta VM não tem saída direta
    // para a internet (curl/node têm). NÃO vai para a Vercel: em produção
    // o navegador carrega capas e áudio direto do googlevideo/ytimg.
    // Repassa método + corpo (o player do YouTube chama youtubei/v1 por
    // POST) e o header Range (o vídeo vem em pedaços, 206).
    if (url.pathname === '/proxy') {
      const target = url.searchParams.get('url');
      if (!target) return send(res, 400, { error: 'informe ?url=' });
      // Repassa TODOS os cabeçalhos do navegador (o player do YouTube
      // manda X-Goog-Api-Key, X-Youtube-Client-Name/Version, Origin etc.
      // e o youtubei/v1 devolve 400 sem eles). Exceções: host e
      // connection (o fetch define), content-length (vai do corpo) e
      // accept-encoding (o fetch gerencia e descomprime sozinho).
      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) {
        const lk = k.toLowerCase();
        if (lk === 'host' || lk === 'connection' || lk === 'content-length' || lk === 'accept-encoding') continue;
        headers[k] = v;
      }
      let body;
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        body = Buffer.concat(chunks);
      }
      const t0 = Date.now();
      let upstream;
      try {
        upstream = await fetch(target, { method: req.method, headers, body });
      } catch (e) {
        console.error(`[proxy] FALHA ${req.method} ${target.slice(0, 110)} :: ${e.code || e.message} (${Date.now() - t0}ms)`);
        return send(res, 502, { error: 'proxy: ' + (e.code || e.message) });
      }
      // O node fetch descomprime (gzip/br): o corpo é o DESCOMPRIMIDO.
      // Repassar o content-length do upstream (tamanho COMPRIMIDO)
      // truncava a resposta no meio — o www-widgetapi.js chegava com
      // 8.900 B em vez de 27.034 B e quebrava com "Unexpected end of
      // input". O tamanho certo é o do buffer, calculado aqui.
      const buf = Buffer.from(await upstream.arrayBuffer());
      const out = {
        'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
        'Content-Length': buf.length,
      };
      for (const h of ['content-range', 'accept-ranges']) {
        const v = upstream.headers.get(h);
        if (v) out[h] = v;
      }
      res.writeHead(upstream.status, out);
      res.end(buf);
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5).split('/')[0];
      const file = path.join(__dirname, 'api', name + '.js');
      if (!fs.existsSync(file)) return send(res, 404, { error: 'endpoint inexistente' });
      const handler = require(file);
      const reqShim = { query: Object.fromEntries(url.searchParams.entries()), method: req.method, url: req.url };
      const resShim = {
        _code: 200,
        status(code) { this._code = code; return this; },
        json(obj) { send(res, this._code, obj); },
        setHeader() {},
      };
      await handler(reqShim, resShim);
      return;
    }
    let filePath = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!filePath.startsWith(PUBLIC)) return send(res, 403, 'proibido', 'text/plain');
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(PUBLIC, 'index.html');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: String(e && e.message || e) });
  }
});

server.listen(PORT, () => {
  console.log(`PVSR Music Web rodando em http://localhost:${PORT}`);
});
