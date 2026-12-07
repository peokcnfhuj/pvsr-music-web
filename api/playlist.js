// GET /api/playlist?id=PLAYLIST_ID -> { id, title, tracks: [...] }
// Carrega as faixas de um cartão "Feito para você" (playlist do YTM).
const { getYt, mapTrack, textOf } = require('./_yt');

module.exports = async (req, res) => {
  try {
    const id = (req.query.id || '').trim();
    if (!id) return res.status(400).json({ error: 'Informe o id da playlist (?id=...)' });
    const yt = await getYt();
    const pl = await yt.music.getPlaylist(id);
    const tracks = (pl.items || []).map(mapTrack).filter(Boolean);
    const title = textOf(pl.title) || textOf(pl.header?.title);
    res.status(200).json({ id, title, tracks });
  } catch (e) {
    console.error('[api/playlist]', e);
    res.status(500).json({ error: 'Falha ao carregar a playlist: ' + (e.message || e) });
  }
};
