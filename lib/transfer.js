// Сценарии переноса без DOM: поиск всех треков и добавление в Spotify.
// Интерфейс узнаёт о ходе работы через колбэки.
import * as sp from './spotify.js';
import { matchTrack } from './match.js';
import { TRANSFER, spotifyLinks } from './config.js';

// onStart(track) — перед поиском; onItem({ index, track, result, counts, done, total }) — после.
// При фатальной ошибке (нет доступа, лимит Spotify) не бросает, а возвращает
// уже найденное и fatal — интерфейс решает, что показать.
export async function matchAll(tracks, { onStart, onItem, shouldStop = () => false } = {}) {
  const total = tracks.length;
  const results = new Array(total);
  const counts = { ok: 0, unsure: 0, miss: 0 };
  let next = 0;
  let done = 0;
  let fatal = null;

  const worker = async () => {
    while (!shouldStop() && !fatal) {
      const i = next++;
      if (i >= total) return;
      const t = tracks[i];
      onStart?.(t);
      let r;
      try {
        r = await matchTrack(t, (q) => sp.searchTracks(q));
      } catch (e) {
        if (e.fatal) { fatal = e; return; }
        r = { status: 'miss', score: 0, match: null, error: e.message };
      }
      results[i] = { ...t, ...r, selected: r.status === 'ok' };
      counts[r.status]++;
      done++;
      onItem?.({ index: i, track: t, result: results[i], counts, done, total });
    }
  };

  await Promise.all(Array.from({ length: Math.min(TRANSFER.searchWorkers, total) }, worker));
  return { results: results.filter(Boolean), counts, stopped: shouldStop(), fatal };
}

// dest: 'playlist' | 'liked'. onProgress(added, total). Возвращает ссылку в Spotify.
export async function addToSpotify(uris, { dest, name, isPublic, onProgress, onStage } = {}) {
  const unique = [...new Set(uris)];
  let added = 0;

  if (dest === 'playlist') {
    onStage?.(`Создаю плейлист «${name}»…`);
    const pl = await sp.createPlaylist(name, TRANSFER.playlistDescription, isPublic);
    for (let i = 0; i < unique.length; i += TRANSFER.playlistChunk) {
      const chunk = unique.slice(i, i + TRANSFER.playlistChunk);
      await sp.addToPlaylist(pl.id, chunk);
      added += chunk.length;
      onProgress?.(added, unique.length);
    }
    return { added, url: pl.external_urls?.spotify || spotifyLinks.playlist(pl.id) };
  }

  // «Любимые»: в обратном порядке, чтобы верх списка ВК оказался вверху
  const ids = unique.map((u) => u.split(':').pop()).reverse();
  for (let i = 0; i < ids.length; i += TRANSFER.likedChunk) {
    const chunk = ids.slice(i, i + TRANSFER.likedChunk);
    await sp.saveTracks(chunk);
    added += chunk.length;
    onProgress?.(added, ids.length);
  }
  return { added, url: spotifyLinks.likedSongs() };
}
