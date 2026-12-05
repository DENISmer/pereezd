import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackKey, pendingTracks, mergeResults, countStatuses } from '../lib/transfer.js';

const T = (artist, title, duration = 200) => ({ artist, title, duration });
const R = (t, status, extra = {}) => ({ ...t, status, score: 1, match: status === 'miss' ? null : { uri: `u:${t.title}` }, ...extra });

const tracks = [T('Кино', 'Звезда'), T('Земфира', 'Хочешь?'), T('Сплин', 'Выхода нет'), T('ДДТ', 'Осень')];

test('pendingTracks: после лимита ищем только остаток', () => {
  const results = [R(tracks[0], 'ok'), R(tracks[1], 'miss')];
  assert.deepEqual(pendingTracks(tracks, results), tracks.slice(2));
});

test('pendingTracks: трек с сетевой ошибкой ищем ещё раз', () => {
  const results = [R(tracks[0], 'ok'), R(tracks[1], 'miss', { error: 'NETWORK' })];
  assert.deepEqual(pendingTracks(tracks, results), tracks.slice(1));
});

test('pendingTracks: всё проверено — искать нечего', () => {
  assert.deepEqual(pendingTracks(tracks, tracks.map((t) => R(t, 'ok'))), []);
});

test('trackKey: регистр не важен, длительность важна', () => {
  assert.equal(trackKey(T('КИНО', 'ЗВЕЗДА')), trackKey(T('кино', 'звезда')));
  assert.notEqual(trackKey(T('Кино', 'Звезда', 200)), trackKey(T('Кино', 'Звезда', 310)));
});

test('mergeResults: порядок как в списке ВК, отметки и выбор сохраняются', () => {
  const prev = [R(tracks[0], 'ok', { added: true, selected: false }), R(tracks[2], 'unsure', { selected: true })];
  const fresh = [R(tracks[1], 'ok'), R(tracks[3], 'miss')];
  const merged = mergeResults(tracks, prev, fresh);
  assert.deepEqual(merged.map((r) => r.title), tracks.map((t) => t.title));
  assert.equal(merged[0].added, true);
  assert.equal(merged[2].selected, true);
});

test('mergeResults: свежий результат заменяет ошибочный', () => {
  const prev = [R(tracks[0], 'miss', { error: 'NETWORK' })];
  const merged = mergeResults(tracks.slice(0, 1), prev, [R(tracks[0], 'ok')]);
  assert.equal(merged[0].status, 'ok');
  assert.equal(merged[0].error, undefined);
});

test('mergeResults: треки, которых больше нет в списке, отбрасываются', () => {
  const merged = mergeResults(tracks.slice(0, 2), tracks.map((t) => R(t, 'ok')));
  assert.equal(merged.length, 2);
});

test('countStatuses: ошибки не считаются проверенными', () => {
  const c = countStatuses([R(tracks[0], 'ok'), R(tracks[1], 'miss'), R(tracks[2], 'miss', { error: 'x' })]);
  assert.deepEqual(c, { ok: 1, unsure: 0, miss: 1 });
});

test('pendingTracks: 5000 треков считаются быстро', () => {
  const big = Array.from({ length: 5000 }, (_, i) => T(`A${i}`, `T${i}`));
  const res = big.slice(0, 3000).map((t) => R(t, 'ok'));
  const t0 = performance.now();
  assert.equal(pendingTracks(big, res).length, 2000);
  mergeResults(big, res, big.slice(3000).map((t) => R(t, 'miss')));
  assert.ok(performance.now() - t0 < 50, 'слишком медленно');
});
