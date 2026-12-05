// Мелкие чистые функции без DOM и chrome.*

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

export const tracksWord = (n) => `${n} ${plural(n, 'трек', 'трека', 'треков')}`;

export const today = () => new Date().toLocaleDateString('ru-RU');

// Сколько времени заняло бы перенести вручную: ~30 секунд на трек
// (найти, проверить, добавить). 218 → «~2 ч», 40 → «~20 мин».
export function savedTime(tracks) {
  const min = Math.round((tracks * 30) / 60);
  if (min < 60) return `~${Math.max(1, min)} мин`;
  const h = Math.round((min / 60) * 2) / 2; // до получаса
  return `~${String(h).replace('.', ',')} ч`;
}

export function toCSV(rows) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['artist', 'title', 'status', 'spotify_url', 'score'];
  const lines = rows.map((r) => [r.artist, r.title, r.status || '', r.match?.url || '', r.score ?? ''].map(q).join(','));
  return `﻿${[head.join(','), ...lines].join('\r\n')}`; // BOM: Excel понимает кириллицу
}

export const toPlainList = (tracks) => tracks.map((t) => `${t.artist} - ${t.title}`).join('\n');
