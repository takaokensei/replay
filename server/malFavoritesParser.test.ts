import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseMalFavoritesHtml } from './malFavoritesParser';

const SAMPLE_MAL_PROFILE_HTML = `
  <h2>Favorites</h2>
  <h5>Anime (10)</h5>
  <div class="fav-slide-block mb12" id="anime_favorites">
    <div class="btn-fav-slide-side left"><span class="btn-inner"></span></div>
    <div class="btn-fav-slide-side right"><span class="btn-inner"></span></div>
    <div class="fav-slide-outer">
      <ul class="fav-slide" data-slide="10">
        <li class="btn-fav" title="Shigatsu wa Kimi no Uso">
          <a href="https://myanimelist.net/anime/23273/Shigatsu_wa_Kimi_no_Uso" class="link bg-center">
            <span class="title fs10">Shigatsu wa Kimi no Uso</span>
            <span class="users">TV&middot;2014</span>
            <img src="https://cdn.myanimelist.net/images/spacer.gif" data-src="https://cdn.myanimelist.net/r/140x220/images/anime/1405/143284.jpg?s=abc" class="image lazyload" alt="Shigatsu wa Kimi no Uso">
          </a>
        </li>
        <li class="btn-fav" title="Sousou no Frieren">
          <a href="https://myanimelist.net/anime/52991/Sousou_no_Frieren" class="link bg-center">
            <span class="title fs10">Sousou no Frieren</span>
            <img src="https://cdn.myanimelist.net/images/spacer.gif" data-src="https://cdn.myanimelist.net/r/140x220/images/anime/1015/138006.jpg?s=def" class="image lazyload" alt="Sousou no Frieren">
          </a>
        </li>
      </ul>
    </div>
  </div>
  <h5>Character (10)</h5>
  <div class="fav-slide-block mb12" id="character_favorites">
    <div class="btn-fav-slide-side left"><span class="btn-inner"></span></div>
    <div class="btn-fav-slide-side right"><span class="btn-inner"></span></div>
    <div class="fav-slide-outer">
      <ul class="fav-slide" data-slide="10">
        <li class="btn-fav" title="Miyazono, Kaori">
          <a href="/character/69411/Kaori_Miyazono" class="link bg-center">
            <span class="title fs10">Miyazono, Kaori</span>
            <img src="https://cdn.myanimelist.net/images/spacer.gif" data-src="https://cdn.myanimelist.net/r/140x220/images/characters/14/269375.jpg?s=xyz" class="image lazyload" alt="Miyazono, Kaori">
          </a>
        </li>
      </ul>
    </div>
  </div>
`;

describe('parseMalFavoritesHtml', () => {
  it('extracts anime and character favorites from nested MAL fav-slide-block markup', () => {
    const parsed = parseMalFavoritesHtml(SAMPLE_MAL_PROFILE_HTML);
    assert.equal(parsed.anime.length, 2);
    assert.equal(parsed.anime[0].malId, 23273);
    assert.equal(parsed.anime[0].title, 'Shigatsu wa Kimi no Uso');
    assert.equal(
      parsed.anime[0].imageUrl,
      'https://cdn.myanimelist.net/images/anime/1405/143284.jpg'
    );
    assert.equal(parsed.anime[1].malId, 52991);

    assert.equal(parsed.characters.length, 1);
    assert.equal(parsed.characters[0].malId, 69411);
    assert.equal(parsed.characters[0].name, 'Miyazono, Kaori');
    assert.equal(
      parsed.characters[0].imageUrl,
      'https://cdn.myanimelist.net/images/characters/14/269375.jpg'
    );
  });

  it('returns empty arrays cleanly for WAF challenge or empty HTML', () => {
    const parsed = parseMalFavoritesHtml('<html><body><script>challenge()</script></body></html>');
    assert.deepEqual(parsed, { anime: [], characters: [] });
  });
});
