// Сопоставление трека из ВК с результатами поиска Spotify.
// Чистые функции без chrome.*: их легко тестировать в Node.

import { MATCH, spotifyLinks } from './config.js';

export const OK = MATCH.ok;         // от этого балла — «нашлось»
export const UNSURE = MATCH.unsure; // от этого — «под вопросом», ниже — «нет»

const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
  э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'e', ґ: 'g',
};

export function translit(s) {
  return String(s ?? '').replace(/[а-яёіїєґ]/g, (c) => TRANSLIT[c] ?? c);
}

// Нижний регистр, транслит, без диакритики и пунктуации.
export function norm(s) {
  return translit(String(s ?? '').toLowerCase())
    .normalize('NFKD')
    .replace(/\p{Script=Latin}\p{M}+/gu, (m) => m[0]) // é → e, но не трогаем другие письменности
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

// Метки версии, которые меняют сам трек (а не просто оформление).
const VERSION_RE = /(?<![\p{L}\p{N}])(remix|rmx|live|acoustic|instrumental|cover|slowed|sped up|speed up|nightcore|karaoke|8d|ремикс|кавер|лайв|акустика|минус)(?![\p{L}])/giu;

export function versionTags(title) {
  const tags = new Set();
  for (const m of String(title ?? '').toLowerCase().matchAll(VERSION_RE)) {
    let t = m[1];
    if (t === 'rmx' || t === 'ремикс') t = 'remix';
    if (t === 'speed up') t = 'sped up';
    if (t === 'кавер') t = 'cover';
    if (t === 'лайв') t = 'live';
    if (t === 'акустика') t = 'acoustic';
    if (t === 'минус') t = 'instrumental';
    tags.add(t);
  }
  return tags;
}

const IMITATOR_RE = /(tribute|cover band|covers|karaoke|made famous|in the style of|originally performed|sound-?alike|orchestra plays|lullaby|трибьют|караоке)/i;

const FEAT_RE = /\s(?:feat\.?|ft\.?|featuring|при уч\.?|при участии)\s+(.+)$/i;

// «Song (feat. X) [prod. Y] - Remastered 2011» → «Song»
export function cleanTitle(title) {
  const src = String(title ?? '');
  let s = src.replace(/\s*[([{][^)\]}]*[)\]}]/g, ' ');
  s = s.replace(/\s(?:feat\.?|ft\.?|featuring|prod\.?|при уч\.?|при участии)\s.*$/i, ' ');
  s = s.replace(/\s[-–—]\s.*$/, (m) =>
    /remaster|version|edit|mix|live|mono|stereo|bonus|ремастер|версия/i.test(m) ? ' ' : m);
  s = s.replace(/["«»“”]/g, ' ').replace(/\s+/g, ' ').trim();
  return s || src.trim();
}

// Исполнители, упомянутые в названии: «Song (feat. A & B)»
export function featFromTitle(title) {
  const src = String(title ?? '');
  const inBrackets = src.match(/[([](?:feat\.?|ft\.?|featuring|при уч\.?)\s+([^)\]]+)[)\]]/i);
  const tail = src.replace(/\s*[([{][^)\]}]*[)\]}]/g, '').match(FEAT_RE);
  return splitArtists((inBrackets?.[1] || '') + (tail ? `, ${tail[1]}` : ''));
}

export function splitArtists(s) {
  return String(s ?? '')
    .split(/\s*(?:,|;|&|\/|\s\+\s|\sfeat\.?\s|\sft\.?\s|\sfeaturing\s|\sx\s|\s×\s|\sи\s|\sand\s|\svs\.?\s)\s*/i)
    .map((x) => x.trim())
    .filter(Boolean);
}

function bigrams(s) {
  const m = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const b = s.slice(i, i + 2);
    m.set(b, (m.get(b) || 0) + 1);
  }
  return m;
}

// Сходство строк 0..1 (коэффициент Дайса по биграммам + вхождение слова).
export function similarity(a, b) {
  a = norm(a);
  b = norm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  for (const [k, v] of A) inter += Math.min(v, B.get(k) || 0);
  let d = (2 * inter) / (a.length - 1 + (b.length - 1));
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length >= 4 && ` ${long} `.includes(` ${short} `)) d = Math.max(d, 0.85);
  return d;
}

function sameSet(a, b) {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

// vk: { artist, title, duration(сек) }; t: трек Spotify из /search
export function score(vk, t) {
  const titleSim = similarity(cleanTitle(vk.title), cleanTitle(t.name));

  const vkArtists = [...splitArtists(vk.artist), ...featFromTitle(vk.title)];
  const spArtists = (t.artists || []).map((a) => a.name);
  let artistSim = similarity(vk.artist, spArtists.join(', '));
  for (const a of vkArtists) for (const b of spArtists) artistSim = Math.max(artistSim, similarity(a, b));

  let s = 0.55 * titleSim + 0.45 * artistSim;
  // «The Weeknd Tribute Band», «Karaoke Hits» и т.п. — это не оригинал
  const imitator = (x) => IMITATOR_RE.test(String(x ?? ''));
  if (spArtists.some(imitator) && !imitator(vk.artist)) s -= 0.35;
  if (!sameSet(versionTags(vk.title), versionTags(t.name))) s -= 0.3; // ремикс ≠ оригинал
  if (vk.duration && t.duration_ms) {
    const diff = Math.abs(vk.duration - t.duration_ms / 1000);
    if (diff <= 3) s += 0.05;
    else if (diff > 40) s -= 0.1;
  }
  return Math.max(0, Math.min(1, s));
}

export function statusFor(s) {
  return s >= OK ? 'ok' : s >= UNSURE ? 'unsure' : 'miss';
}

export function buildQueries(vk) {
  const strip = (x) => String(x ?? '').replace(/["']/g, ' ').replace(/\s+/g, ' ').trim();
  const title = strip(cleanTitle(vk.title));
  const artist = strip(splitArtists(vk.artist)[0] || vk.artist);
  const qs = [];
  if (title && artist) qs.push(`track:${title} artist:${artist}`);
  qs.push(strip(`${artist} ${title}`));
  return [...new Set(qs.filter(Boolean))];
}

function slim(t) {
  const images = t.album?.images || [];
  return {
    id: t.id,
    uri: t.uri,
    name: t.name,
    artists: (t.artists || []).map((a) => a.name).join(', '),
    url: t.external_urls?.spotify || spotifyLinks.track(t.id),
    image: (images[images.length - 1] || images[0])?.url || null,
    duration: Math.round((t.duration_ms || 0) / 1000),
  };
}

// search(q) → Promise<трек[]>. Возвращает { status, score, match }.
export async function matchTrack(vk, search) {
  let best = null;
  const seen = new Set();
  for (const q of buildQueries(vk)) {
    const items = await search(q);
    for (const t of items || []) {
      if (!t?.id || seen.has(t.id)) continue;
      seen.add(t.id);
      const s = score(vk, t);
      if (!best || s > best.score) best = { score: s, t };
    }
    if (best && best.score >= OK) break;
  }
  if (!best) return { status: 'miss', score: 0, match: null };
  const status = statusFor(best.score);
  return {
    status,
    score: Math.round(best.score * 1000) / 1000,
    match: status === 'miss' ? null : slim(best.t),
  };
}
