// GET /api/stream?id=VIDEO_ID -> { url, itag, mime, client, title, duration }
// Resolve a URL de áudio via escada de clientes (VISIONOS -> ANDROID_VR
// -> IOS). A URL é direta do googlevideo.com e expira em algumas horas;
// o frontend usa na hora, não guarda.
const { getStream } = require('./_yt');

module.exports = async (req, res) => {
  try {
    const id = (req.query.id || '').trim();
    if (!id) return res.status(400).json({ error: 'Informe o id da faixa (?id=...)' });
    const stream = await getStream(id);
    res.status(200).json(stream);
  } catch (e) {
    console.error('[api/stream]', e);
    res.status(502).json({ error: 'Não foi possível tocar esta faixa: ' + (e.message || e) });
  }
};
