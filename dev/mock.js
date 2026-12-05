// ДЕМО-РЕЖИМ. Подключается, только если panel.html открыт обычной страницей,
// а не как расширение (нет chrome.storage). Нужен, чтобы править интерфейс
// без ВК и Spotify:  npx serve .  или  python3 -m http.server  → /panel.html
// В ZIP для Chrome Web Store эта папка не попадает (scripts/pack.sh).

import { TRANSFER } from '../lib/config.js';

// в демо не нужно беречь квоту Spotify — ищем быстро
TRANSFER.minRequestGapMs = 20;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'pereezd-demo';
const mem = JSON.parse(localStorage.getItem(KEY) || '{}');
const save = () => localStorage.setItem(KEY, JSON.stringify(mem));
const listeners = [];
let stopCollect = false;

const SAMPLE = [
  ['Кино', 'Группа крови'], ['Земфира', 'Хочешь?'], ['Daft Punk', 'Get Lucky (feat. Pharrell Williams)'],
  ['Сплин', 'Выхода нет'], ['Монеточка', 'Каждый раз'], ['The Weeknd', 'Blinding Lights'],
  ['ДДТ', 'Что такое осень'], ['Arctic Monkeys', 'Do I Wanna Know?'], ['Imagine Dragons', 'Believer'],
  ['Би-2', 'Полковнику никто не пишет'], ['Мумий Тролль', 'Владивосток 2000'], ['Queen', 'Bohemian Rhapsody'],
  ['Ленинград', 'В Питере — пить'], ['Noize MC', 'Вселенная бесконечна?'], ['Linkin Park', 'Numb'],
  ['Макс Корж', 'Мотылёк'], ['Nirvana', 'Smells Like Teen Spirit'], ['Звери', 'Районы-кварталы'],
  ['Неизвестный исполнитель', 'Запись с концерта 2009'], ['DJ Вася', 'Мой ремикс на всё (Remix)'],
  ['Coldplay', 'Viva la Vida'], ['Ария', 'Беспечный ангел'], ['Muse', 'Uprising'], ['Агата Кристи', 'Как на войне'],
  ['Massive Attack', 'Teardrop'], ['Король и Шут', 'Лесник'], ['Radiohead', 'Creep'], ['Polnalyubvi', 'Сирена'],
  ['Pink Floyd', 'Wish You Were Here'], ['Скриптонит', 'Космос'],
].map(([artist, title], i) => ({ artist, title, duration: 150 + ((i * 37) % 160) }));

function hash(s) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.codePointAt(0)) | 0;
  return Math.abs(h);
}

function cover(seed) {
  const a = seed % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${a},70%,55%)"/><stop offset="1" stop-color="hsl(${(a + 70) % 360},70%,40%)"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function fakeSearch(q) {
  const m = q.match(/^track:(.+) artist:(.+)$/);
  if (!m) return [];
  const [, title, artist] = m;
  const h = hash(q);
  const mk = (name, artistName, id) => ({
    id: `demo${id}`, uri: `spotify:track:demo${id}`, name,
    artists: [{ name: artistName }], duration_ms: 200000,
    album: { images: [{ url: cover(id) }] },
    external_urls: { spotify: 'https://open.spotify.com/' },
  });
  if (/Неизвестный/.test(artist)) return [];
  if (h % 7 === 0) return [mk(`${title} (Live)`, artist, h)];
  if (h % 11 === 0) return [mk(title, `${artist} Tribute Band`, h)];
  return [mk(title, artist, h)];
}

const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json' },
});

// Сценарии для проверки руками (в консоли страницы, потом перезагрузить):
//   localStorage['pereezd-demo-limit'] = 40   — после 40 поисков Spotify «ограничит» поиск на сутки
//   localStorage['pereezd-demo-size'] = 2000  — «собрать» столько треков (большая коллекция)
let searches = 0;
const demoLimit = Number(localStorage.getItem('pereezd-demo-limit')) || 0;
const demoSize = Number(localStorage.getItem('pereezd-demo-size')) || 0;
const tracksForDemo = () => (demoSize
  ? Array.from({ length: demoSize }, (_, i) => ({ ...SAMPLE[i % SAMPLE.length], title: `${SAMPLE[i % SAMPLE.length].title}${i >= SAMPLE.length ? ` ${Math.floor(i / SAMPLE.length) + 1}` : ''}` }))
  : SAMPLE);

const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input instanceof Request ? input.url : input), location.href);
  if (!/spotify\.com$/.test(url.hostname)) return realFetch(input, init);
  await sleep(60 + Math.random() * 140);
  if (url.pathname === '/api/token') return json({ access_token: 'demo', refresh_token: 'demo', expires_in: 3600 });
  if (url.pathname === '/v1/me') return json({ id: 'demo', display_name: 'Демо-пользователь', images: [] });
  if (url.pathname === '/v1/search') {
    globalThis.__demoSearches = ++searches;
    if (demoLimit && searches > demoLimit) {
      return new Response(JSON.stringify({ error: { status: 429, message: 'API rate limit exceeded' } }), {
        status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '72000' },
      });
    }
    return json({ tracks: { items: fakeSearch(url.searchParams.get('q') || '') } });
  }
  if (url.pathname === '/v1/me/playlists') return json({ id: 'demo-playlist', external_urls: { spotify: 'https://open.spotify.com/' } }, 201);
  return json({ snapshot_id: 'demo' });
};

globalThis.chrome = {
  storage: {
    local: {
      async get(keys) {
        if (keys == null) return { ...mem };
        const list = Array.isArray(keys) ? keys : [keys];
        return Object.fromEntries(list.filter((k) => k in mem).map((k) => [k, mem[k]]));
      },
      async set(obj) { Object.assign(mem, obj); save(); },
      async remove(keys) { [].concat(keys).forEach((k) => delete mem[k]); save(); },
    },
  },
  identity: {
    getRedirectURL: (p = '') => `https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/${p}`,
    async launchWebAuthFlow({ url }) {
      await sleep(700);
      const state = new URL(url).searchParams.get('state');
      return `${chrome.identity.getRedirectURL('spotify')}?code=demo&state=${state}`;
    },
  },
  tabs: {
    async query() { return [{ id: 1, url: 'https://vk.com/audio' }]; },
    async create({ url }) { window.open(url, '_blank'); },
    async sendMessage(_id, msg) {
      if (msg.type === 'pereezd:ping') return { ok: true };
      if (msg.type === 'pereezd:stop') { stopCollect = true; return { ok: true }; }
      if (msg.type === 'pereezd:collect') {
        stopCollect = false;
        const out = [];
        const all = tracksForDemo();
        for (let i = 0; i < all.length; i++) {
          if (stopCollect) break;
          out.push(all[i]);
          if (i % Math.ceil(all.length / 30) === 0 || i === all.length - 1) {
            listeners.forEach((f) => f({ type: 'pereezd:progress', count: out.length, scope: 'page' }));
            await sleep(70);
          }
        }
        return { ok: true, tracks: out, scope: 'page', stopped: stopCollect };
      }
      return null;
    },
    onActivated: { addListener() {} },
    onUpdated: { addListener() {} },
  },
  windows: { onFocusChanged: { addListener() {} } },
  runtime: {
    onMessage: {
      addListener: (f) => listeners.push(f),
      removeListener: (f) => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); },
    },
    sendMessage: async () => {},
  },
  scripting: { async executeScript() {} },
};

console.info('[Переезд] демо-режим: ВК и Spotify подменены заглушками');
