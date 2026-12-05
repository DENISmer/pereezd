// Сценарии переноса без DOM: поиск всех треков и добавление в Spotify.
// Интерфейс узнаёт о ходе работы через колбэки.
import * as sp from './spotify.js';
import { matchTrack } from './match.js';
import { TRANSFER, spotifyLinks } from './config.js';

// ---------- продолжение поиска ----------
// Spotify может прервать поиск лимитом до суток. Чтобы не тратить квоту на уже
// найденное, результаты сопоставляем с треками по ключу и ищем только остаток.

export const trackKey = (t) => `${t.artist}\u0001${t.title}\u0001${t.duration || ''}`.toLowerCase();

// Результат считается готовым, если поиск дошёл до ответа (сетевую ошибку повторим)
const isSearched = (r) => r && !r.error;

// Треки, которые ещё не искали
export function pendingTracks(tracks, results) {
  const done = new Set(results.filter(isSearched).map(trackKey));
  return tracks.filter((t) => !done.has(trackKey(t)));
}

// Результаты в порядке треков; свежие поверх старых
export function mergeResults(tracks, ...lists) {
  const byKey = new Map();
  for (const list of lists) for (const r of list) if (r) byKey.set(trackKey(r), r);
  return tracks.map((t) => byKey.get(trackKey(t))).filter(Boolean);
}

export function countStatuses(results) {
  const counts = { ok: 0, unsure: 0, miss: 0 };
  for (const r of results) if (isSearched(r)) counts[r.status]++;
  return counts;
}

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

// dest: 'playlist' | 'existing' (дополнить playlist = { id, url }) | 'liked'.
// onProgress(added, total). Возвращает ссылку в Spotify и плейлист, если он был.
export async function addToSpotify(uris, { dest, name, isPublic, playlist, onProgress, onStage } = {}) {
  const unique = [...new Set(uris)];
  let added = 0;

  if (dest === 'playlist' || dest === 'existing') {
    let pl;
    if (dest === 'existing') {
      onStage?.(`Дополняю плейлист «${name}»…`);
      pl = { id: playlist.id, external_urls: { spotify: playlist.url } };
    } else {
      onStage?.(`Создаю плейлист «${name}»…`);
      pl = await sp.createPlaylist(name, TRANSFER.playlistDescription, isPublic);
    }
    for (let i = 0; i < unique.length; i += TRANSFER.playlistChunk) {
      const chunk = unique.slice(i, i + TRANSFER.playlistChunk);
      await sp.addToPlaylist(pl.id, chunk);
      added += chunk.length;
      onProgress?.(added, unique.length);
    }
    const url = pl.external_urls?.spotify || spotifyLinks.playlist(pl.id);
    return { added, url, playlist: { id: pl.id, url, name } };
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
