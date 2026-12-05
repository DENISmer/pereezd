import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanTitle, splitArtists, featFromTitle, versionTags, similarity, score,
  statusFor, buildQueries, matchTrack, norm,
} from '../lib/match.js';

const sp = (name, artists, sec = 0, id = 'x') => ({
  id, uri: `spotify:track:${id}`, name,
  artists: artists.map((n) => ({ name: n })),
  duration_ms: sec * 1000,
  album: { images: [{ url: 'big' }, { url: 'small' }] },
  external_urls: { spotify: `https://open.spotify.com/track/${id}` },
});

test('cleanTitle убирает feat, prod, скобки и Remastered', () => {
  assert.equal(cleanTitle('Get Lucky (feat. Pharrell Williams)'), 'Get Lucky');
  assert.equal(cleanTitle('Привет [prod. Кто-то]'), 'Привет');
  assert.equal(cleanTitle('Space Oddity - 2015 Remaster'), 'Space Oddity');
  assert.equal(cleanTitle('Song feat. X'), 'Song');
  assert.equal(cleanTitle('Hey - You'), 'Hey - You'); // обычное тире в названии сохраняем
  assert.equal(cleanTitle('(Intro)'), '(Intro)');     // не превращаем в пустую строку
});

test('splitArtists и featFromTitle', () => {
  assert.deepEqual(splitArtists('Баста, Смоки Мо & Guf'), ['Баста', 'Смоки Мо', 'Guf']);
  assert.deepEqual(splitArtists('A feat. B'), ['A', 'B']);
  assert.deepEqual(splitArtists('Макс Корж'), ['Макс Корж']);
  assert.deepEqual(featFromTitle('Song (feat. A & B)'), ['A', 'B']);
});

test('versionTags', () => {
  assert.deepEqual([...versionTags('Song (Remix)')], ['remix']);
  assert.deepEqual([...versionTags('Song (Ремикс)')], ['remix']);
  assert.equal(versionTags('Song - Remastered').size, 0);
  assert.equal(versionTags('Live Forever').size, 1); // «live» как слово: штраф, но не катастрофа
});

test('norm: транслит и мусор', () => {
  assert.equal(norm('Земфира'), 'zemfira');
  assert.equal(norm('Beyoncé!'), 'beyonce');
  assert.equal(norm('アイドル'), 'アイドル'); // нелатинские письменности не стираем
});

test('similarity: кириллица против латиницы', () => {
  assert.ok(similarity('Монеточка', 'Monetochka') > 0.9);
  assert.ok(similarity('Кино', 'Kino') === 1);
  assert.ok(similarity('Сплин', 'Би-2') < 0.3);
});

test('точное совпадение — ok', () => {
  const s = score({ artist: 'Кино', title: 'Группа крови', duration: 285 }, sp('Группа крови', ['Кино'], 286));
  assert.equal(statusFor(s), 'ok');
});

test('feat в названии ВК и отдельный артист в Spotify — ok', () => {
  const s = score(
    { artist: 'Daft Punk', title: 'Get Lucky (feat. Pharrell Williams)', duration: 369 },
    sp('Get Lucky (feat. Pharrell Williams & Nile Rodgers)', ['Daft Punk', 'Pharrell Williams', 'Nile Rodgers'], 369),
  );
  assert.equal(statusFor(s), 'ok');
});

test('исполнитель латиницей в ВК, кириллицей в Spotify — ok', () => {
  const s = score({ artist: 'Zemfira', title: 'Хочешь?', duration: 0 }, sp('Хочешь?', ['Земфира']));
  assert.equal(statusFor(s), 'ok');
});

test('ремикс вместо оригинала — не ok', () => {
  const s = score({ artist: 'Imagine Dragons', title: 'Believer', duration: 204 },
    sp('Believer (Kaskade Remix)', ['Imagine Dragons', 'Kaskade'], 215));
  assert.notEqual(statusFor(s), 'ok');
});

test('другой исполнитель с тем же названием — не ok', () => {
  const s = score({ artist: 'Сплин', title: 'Выхода нет', duration: 0 }, sp('Выхода нет', ['Неизвестный кавер-бэнд']));
  assert.notEqual(statusFor(s), 'ok');
});

test('трибьют-группа вместо оригинала — не ok', () => {
  const s = score({ artist: 'The Weeknd', title: 'Blinding Lights', duration: 200 },
    sp('Blinding Lights', ['The Weeknd Tribute Band'], 200));
  assert.notEqual(statusFor(s), 'ok');
});

test('караоке-версия — не ok', () => {
  const s = score({ artist: 'Queen', title: 'Bohemian Rhapsody' },
    sp('Bohemian Rhapsody', ['Karaoke Hits Band']));
  assert.notEqual(statusFor(s), 'ok');
});

test('совсем другой трек — miss', () => {
  const s = score({ artist: 'Кино', title: 'Звезда по имени Солнце' }, sp('Blinding Lights', ['The Weeknd']));
  assert.equal(statusFor(s), 'miss');
});

test('buildQueries', () => {
  assert.deepEqual(buildQueries({ artist: 'Баста, Guf', title: 'Самба белого мотылька (feat. X)' }), [
    'track:Самба белого мотылька artist:Баста',
    'Баста Самба белого мотылька',
  ]);
});

test('matchTrack: берёт лучший кандидат и останавливается после хорошего', async () => {
  const calls = [];
  const search = async (q) => {
    calls.push(q);
    return [sp('Believer (Remix)', ['Imagine Dragons'], 210, 'a'), sp('Believer', ['Imagine Dragons'], 204, 'b')];
  };
  const r = await matchTrack({ artist: 'Imagine Dragons', title: 'Believer', duration: 204 }, search);
  assert.equal(r.status, 'ok');
  assert.equal(r.match.id, 'b');
  assert.equal(r.match.image, 'small');
  assert.equal(calls.length, 1);
});

test('matchTrack: пустой поиск — miss', async () => {
  const r = await matchTrack({ artist: 'Никто', title: 'Ничего' }, async () => []);
  assert.deepEqual(r, { status: 'miss', score: 0, match: null });
});
