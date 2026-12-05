// ВСЕ внешние адреса и переключатели расширения — здесь.
// Поменял значение → перезагрузил расширение на chrome://extensions.
//
// ⚠ Список доменов также указан в manifest.json (host_permissions и
//   content_scripts.matches): Chrome не умеет читать его отсюда.
//   tests/config.test.js проверяет, что они совпадают.

// ---------- ВКонтакте ----------
export const VK = {
  // Куда ведёт кнопка «Открыть мои аудиозаписи»: 'vk.com' или 'vk.ru'
  domain: 'vk.com',
  musicPath: '/audio',
  // Где работает сборщик треков
  hosts: ['vk.com', 'm.vk.com', 'vk.ru', 'm.vk.ru'],
  // По этим путям панель понимает, что открыта страница с музыкой
  musicPathRe: /\/(audio|music)/,
};

// ---------- Spotify ----------
export const SPOTIFY = {
  authUrl: 'https://accounts.spotify.com/authorize',
  tokenUrl: 'https://accounts.spotify.com/api/token',
  apiBase: 'https://api.spotify.com/v1',
  webBase: 'https://open.spotify.com',
  dashboardUrl: 'https://developer.spotify.com/dashboard',
  connectedAppsUrl: 'https://www.spotify.com/account/apps/',
  // Последний сегмент Redirect URI: https://<id>.chromiumapp.org/<redirectPath>
  redirectPath: 'spotify',
  scopes: [
    'playlist-modify-private',
    'playlist-modify-public',
    'user-library-modify',
    'user-read-private',
  ],

  // Spotify переносит часть методов на новые адреса. 'auto' — пробуем
  // новый, при 404 падаем на старый. Можно зафиксировать вариант вручную.
  playlistItemsPath: 'auto', // 'auto' | '/items' | '/tracks'
  createPlaylistVia: 'auto', // 'auto' | 'me' (/me/playlists) | 'user' (/users/{id}/playlists)

  searchLimit: 10,
};

export const spotifyLinks = {
  track: (id) => `${SPOTIFY.webBase}/track/${id}`,
  playlist: (id) => `${SPOTIFY.webBase}/playlist/${id}`,
  likedSongs: () => `${SPOTIFY.webBase}/collection/tracks`,
  search: (q) => `${SPOTIFY.webBase}/search/${encodeURIComponent(q)}`,
};

// ---------- Поддержка проекта ----------
// Пустая строка в url — кнопки доната нигде не показываются.
export const DONATE = {
  url: 'https://boosty.to/mrdenisg/donate',
  service: 'Boosty',
};

// ---------- Перенос ----------
export const TRANSFER = {
  bigListHint: 300,       // с какого размера списка заранее говорить о лимитах Spotify
  searchWorkers: 1,        // параллельных поисков (больше — чаще упираемся в лимит 429)
  minRequestGapMs: 500,    // не чаще 2 запросов в секунду: за всплески Spotify ограничивает поиск на сутки
  playlistChunk: 100,      // лимит Spotify на одно добавление в плейлист
  likedChunk: 50,          // лимит Spotify на одно сохранение в «Любимые»
  maxRetryWaitMs: 60_000,  // просит ждать дольше — останавливаемся с сообщением
  requestTimeoutMs: 20_000, // один запрос к Spotify не ждём дольше
  playlistDescription: 'Перенесено из ВКонтакте расширением «Переезд»',
  playlistName: () => `Из ВК · ${new Date().toLocaleDateString('ru-RU')}`,
};

// ---------- Сопоставление ----------
export const MATCH = {
  ok: 0.8,       // от этого балла — «нашлось»
  unsure: 0.55,  // от этого — «под вопросом», ниже — «нет»
};

// ---------- Сообщения между панелью и content.js ----------
// content.js — обычный скрипт без import, там эти строки продублированы.
export const MSG = {
  ping: 'pereezd:ping',
  collect: 'pereezd:collect',
  stop: 'pereezd:stop',
  progress: 'pereezd:progress',
};

export const vkMusicUrl = () => `https://${VK.domain}${VK.musicPath}`;

export function isVkUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && VK.hosts.includes(u.hostname);
  } catch {
    return false;
  }
}

export function isVkMusicUrl(url) {
  return isVkUrl(url) && VK.musicPathRe.test(new URL(url).pathname);
}
