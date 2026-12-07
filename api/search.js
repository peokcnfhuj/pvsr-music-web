// GET /api/search?q=... -> { tracks: [...] }
// Busca real no YouTube Music (prateleira "Músicas", até 20 faixas).
const { getYt, mapTrack } = require('./_yt');

module.exports = async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    if (!q) return res.status(400).json({ error: 'Informe o termo da busca (?q=...)' });
    const yt = await getYt();
    const search = await yt.music.search(q, { type: 'song' });
    const shelf = (search.contents || []).find((c) => c.type === 'MusicShelf');
    const tracks = (shelf?.contents || []).map(mapTrack).filter(Boolean);
    res.status(200).json({ tracks });
  } catch (e) {
    console.error('[api/search]', e);
    res.status(500).json({ error: 'Falha na busca: ' + (e.message || e) });
  }
};
