// GET /api/home -> { madeForYou: [cards], trending: [tracks] }
// "Feito para você": primeira prateleira da home do YTM com cartões
// (playlists). "Tocando agora em alta": prateleira "Em alta" do Explorar
// (parada oficial, 20 faixas). Sem login, sem poToken.
const { getYt, mapTrack, mapCard, shelfTitle } = require('./_yt');

module.exports = async (req, res) => {
  try {
    const yt = await getYt();
    const [home, explore] = await Promise.all([
      yt.music.getHomeFeed(),
      yt.music.getExplore(),
    ]);

    // Feito para você: primeira prateleira com cartões (TwoRowItem).
    let madeForYou = [];
    for (const s of home.sections || []) {
      if (s.type !== 'MusicCarouselShelf' || !s.contents?.length) continue;
      const cards = s.contents.map(mapCard).filter(Boolean);
      if (cards.length) { madeForYou = cards; break; }
    }
    // Fallback: qualquer prateleira da home com itens.
    if (!madeForYou.length) {
      for (const s of home.sections || []) {
        if (s.contents?.length) {
          madeForYou = s.contents.map(mapCard).filter(Boolean);
          if (madeForYou.length) break;
        }
      }
    }

    // Tocando agora em alta: prateleira "Em alta" do Explorar.
    let trending = [];
    const alta = (explore.sections || []).find(
      (s) => shelfTitle(s).toLowerCase().includes('em alta')
    );
    if (alta?.contents?.length) {
      trending = alta.contents.map(mapTrack).filter(Boolean);
    }
    // Fallback: faixas de qualquer prateleira do Explorar.
    if (!trending.length) {
      for (const s of explore.sections || []) {
        const tracks = (s.contents || []).map(mapTrack).filter(Boolean);
        if (tracks.length) { trending = tracks; break; }
      }
    }

    res.status(200).json({ madeForYou, trending });
  } catch (e) {
    console.error('[api/home]', e);
    res.status(500).json({ error: 'Falha ao carregar a Início: ' + (e.message || e) });
  }
};
