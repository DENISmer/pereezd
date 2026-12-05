import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VK, SPOTIFY, MSG, isVkUrl, isVkMusicUrl, vkMusicUrl, spotifyLinks } from '../lib/config.js';

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url)));
const content = readFileSync(new URL('../content.js', import.meta.url), 'utf8');

test('домены ВК в manifest.json совпадают с config.js', () => {
  const expected = VK.hosts.map((h) => `https://${h}/*`).sort();
  assert.deepEqual([...manifest.content_scripts[0].matches].sort(), expected);
  for (const m of expected) assert.ok(manifest.host_permissions.includes(m), `нет в host_permissions: ${m}`);
});

test('домены Spotify из config.js разрешены в manifest.json', () => {
  for (const url of [SPOTIFY.authUrl, SPOTIFY.tokenUrl, SPOTIFY.apiBase]) {
    const origin = `${new URL(url).origin}/*`;
    assert.ok(manifest.host_permissions.includes(origin), `нет в host_permissions: ${origin}`);
  }
});

test('content.js использует те же типы сообщений, что config.js', () => {
  for (const type of Object.values(MSG)) assert.ok(content.includes(`'${type}'`), `нет в content.js: ${type}`);
});

test('распознавание страниц ВК', () => {
  assert.ok(isVkMusicUrl('https://vk.com/audio'));
  assert.ok(isVkMusicUrl('https://vk.ru/music/playlist/1_2'));
  assert.ok(isVkUrl('https://m.vk.com/feed') && !isVkMusicUrl('https://m.vk.com/feed'));
  assert.ok(!isVkUrl('https://vk.com.evil.example/audio'));
  assert.ok(!isVkUrl('http://vk.com/audio'));
  assert.ok(!isVkUrl('chrome://extensions'));
  assert.equal(vkMusicUrl(), `https://${VK.domain}${VK.musicPath}`);
});

test('ссылки Spotify', () => {
  assert.equal(spotifyLinks.track('abc'), 'https://open.spotify.com/track/abc');
  assert.equal(spotifyLinks.search('a b'), 'https://open.spotify.com/search/a%20b');
});
