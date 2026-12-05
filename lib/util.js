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

export function toCSV(rows) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['artist', 'title', 'status', 'spotify_url', 'score'];
  const lines = rows.map((r) => [r.artist, r.title, r.status || '', r.match?.url || '', r.score ?? ''].map(q).join(','));
  return `﻿${[head.join(','), ...lines].join('\r\n')}`; // BOM: Excel понимает кириллицу
}

export const toPlainList = (tracks) => tracks.map((t) => `${t.artist} - ${t.title}`).join('\n');
