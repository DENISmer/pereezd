// Боковая панель: состояние, экраны и обработчики кнопок.
// Логика живёт в lib/ (Spotify, ВК, сопоставление, перенос), здесь только связка с интерфейсом.
import * as sp from './lib/spotify.js';
import * as vk from './lib/vk.js';
import { matchAll, addToSpotify } from './lib/transfer.js';
import { SPOTIFY, TRANSFER, DONATE, spotifyLinks, vkMusicUrl } from './lib/config.js';
import { plural, tracksWord, today, toCSV, toPlainList, sleep } from './lib/util.js';
import {
  $, $$, esc, show, toast, tween, resetNumber, pop, setBusy, shake,
  confetti, download, setRing, resetRing,
} from './ui/dom.js';
import { humanError } from './ui/errors.js';

// Открыли panel.html просто в браузере (без расширения)? Включаем демо-режим.
if (!globalThis.chrome?.storage) await import('./dev/mock.js');

const local = chrome.storage.local;
const CLIENT_RE = /^[0-9a-f]{32}$/i;
const LINKS = { dashboard: SPOTIFY.dashboardUrl, donate: DONATE.url };

const state = {
  clientId: null,
  user: null,
  tracks: [],
  results: [],
  tab: 'ok',
  vkTab: null,
  collecting: false,
  stop: false,
};

// ================= онбординг =================

function validateField(input, field, hintEl) {
  const v = input.value.trim();
  const ok = CLIENT_RE.test(v);
  field.classList.toggle('valid', ok);
  field.classList.toggle('invalid', Boolean(v) && !ok);
  if (hintEl) {
    hintEl.textContent = v && !ok ? 'Client ID — это 32 символа из цифр и букв a–f.' : '';
    hintEl.classList.toggle('err', Boolean(v) && !ok);
  }
  return ok;
}

$('#client-id').addEventListener('input', (e) => {
  $('#btn-save-client').disabled = !validateField(e.target, $('#client-field'), $('#client-hint'));
});

$('#btn-save-client').addEventListener('click', async (e) => {
  const id = $('#client-id').value.trim();
  if (!CLIENT_RE.test(id)) { shake($('#client-field')); return; }
  await local.set({ clientId: id, exportOnly: false });
  state.clientId = id;
  sp.configure(id);
  await connect(e.currentTarget);
});

$('#btn-skip').addEventListener('click', async () => {
  await local.set({ exportOnly: true });
  goHome();
});

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  try {
    await navigator.clipboard.writeText($(b.dataset.copy).textContent);
    b.classList.add('done');
    b.textContent = 'Скопировано ✓';
    setTimeout(() => { b.classList.remove('done'); b.textContent = 'Копировать'; }, 1600);
  } catch {
    toast('Не получилось скопировать: выдели адрес и скопируй вручную', 'err');
  }
});

async function connect(btn) {
  setBusy(btn, true);
  try {
    await sp.login();
    state.user = await sp.me();
    toast(`Spotify подключён${state.user?.display_name ? `: ${state.user.display_name}` : ''}`, 'ok');
    goHome();
  } catch (err) {
    toast(humanError(err), 'err');
  } finally {
    setBusy(btn, false);
  }
}

// ================= главный экран =================

function goHome() {
  renderAccount();
  renderTracks();
  refreshVk();
  show('home');
}

function renderAccount() {
  const acc = $('#account');
  if (state.user) {
    const img = state.user.images?.[0]?.url;
    const name = state.user.display_name || state.user.id || 'Spotify';
    acc.innerHTML = `
      <div class="avatar">${img ? `<img src="${esc(img)}" alt="">` : esc(name[0]?.toUpperCase())}</div>
      <div class="acc-main"><b>${esc(name)}</b><small><span class="status-dot"></span>Spotify подключён</small></div>`;
  } else {
    acc.innerHTML = `
      <div class="avatar ghost">♪</div>
      <div class="acc-main"><b>Spotify не подключён</b><small>Собрать и выгрузить список можно и без него</small></div>
      <button class="btn small primary" id="btn-connect">Подключить</button>`;
    $('#btn-connect').addEventListener('click', (e) => (state.clientId ? connect(e.currentTarget) : show('setup')));
  }
}

function renderTracks() {
  const n = state.tracks.length;
  const card = $('#tracks-card');
  const wasHidden = card.hidden;
  card.hidden = n === 0;
  if (!n) return;
  if (wasHidden) pop(card);
  $('#tracks-count').textContent = tracksWord(n);
  const shown = state.tracks.slice(0, 60);
  $('#tracks-preview').innerHTML = shown.map((t, i) => `
    <li style="--i:${Math.min(i, 20)}">
      <div class="cover">${i + 1}</div>
      <div class="t-main"><div class="t-title">${esc(t.title)}</div><div class="t-sub">${esc(t.artist)}</div></div>
    </li>`).join('') + (n > shown.length ? `<li class="more">и ещё ${tracksWord(n - shown.length)}…</li>` : '');
  $('#btn-match').textContent = state.user ? 'Найти в Spotify' : 'Подключить Spotify и перенести';
  $('#btn-last-result').hidden = !state.results.length;
}

const VK_STATUS = {
  music: ['', 'Открыта страница с музыкой. Можно собирать.'],
  modal: ['', 'Открыт плейлист. Можно собирать треки из него.'],
  vk: ['warn', 'Это не страница музыки. Открой «Музыку» или нужный плейлист — тогда кнопка станет активной.'],
  other: ['off', 'Открой свои аудиозаписи во ВКонтакте — расширение соберёт их прямо со страницы.'],
};

async function refreshVk() {
  if (state.collecting) return;
  const t = await vk.activeTab().catch(() => null);
  let kind = vk.pageKind(t?.url || '');
  // Окно плейлиста или альбома можно открыть и с другой страницы ВК
  if (kind === 'vk') {
    const p = await vk.probe(t.id);
    if (p?.scope === 'modal' && p.rows > 0) kind = 'modal';
  }
  state.vkTab = kind === 'other' ? null : t;
  const [dot, text] = VK_STATUS[kind];
  $('#vk-status').innerHTML = `<span class="status-dot ${dot}"></span><span>${text}</span>`;
  $('#btn-collect').disabled = kind === 'other' || kind === 'vk';
  $('#btn-open-vk').hidden = kind === 'music' || kind === 'modal';
}

chrome.tabs.onActivated.addListener(() => refreshVk());
chrome.tabs.onUpdated.addListener((_id, info) => { if (info.url || info.status === 'complete') refreshVk(); });
chrome.windows?.onFocusChanged?.addListener(() => refreshVk());
// окно плейлиста в ВК открывается без перезагрузки — перепроверяем, когда возвращаешься в панель
window.addEventListener('focus', () => refreshVk());

$('#btn-open-vk').addEventListener('click', () => chrome.tabs.create({ url: vkMusicUrl() }));

function setCollecting(on) {
  state.collecting = on;
  $('#btn-collect').hidden = on;
  $('#btn-stop-collect').hidden = !on;
  $('#collect-counter').hidden = !on;
  if (on) {
    $('#btn-open-vk').hidden = true;
    $('#vk-status').innerHTML = '<span class="status-dot"></span><span>Листаю страницу и собираю треки. Не закрывай вкладку.</span>';
    resetNumber($('#collect-count'));
  }
}

const SCOPE_TEXT = {
  modal: 'Листаю открытый плейлист и собираю треки. Не закрывай вкладку.',
  page: 'Листаю страницу и собираю треки. Не закрывай вкладку.',
};

$('#btn-collect').addEventListener('click', async () => {
  const t = state.vkTab;
  if (!t) { toast('Сначала открой ВКонтакте', 'err'); return; }
  setCollecting(true);
  try {
    const res = await vk.collectTracks(t.id, ({ count, scope }) => {
      tween($('#collect-count'), count, 300);
      if (scope) $('#vk-status').innerHTML = `<span class="status-dot"></span><span>${SCOPE_TEXT[scope]}</span>`;
    });
    if (res.reason === 'no-rows') {
      toast('Не вижу на странице ни одного трека. Открой плейлист или раздел с треками так, чтобы список был виден, и попробуй снова.', 'err');
    } else if (!res.tracks.length) {
      toast('Треки не собрались. Похоже, ВК поменял вёрстку — напиши в issues на GitHub.', 'err');
    } else {
      state.tracks = res.tracks;
      state.results = [];
      await local.set({ tracks: res.tracks, results: [] });
      const where = res.scope === 'modal' ? ' из открытого плейлиста' : '';
      const note = res.stopped ? ' (остановлено)' : res.idle ? ' — новые треки перестали появляться, сбор остановлен' : '';
      toast(`Собрано${where}: ${tracksWord(res.tracks.length)}${note}`, 'ok');
    }
  } catch (e) {
    toast(humanError(e), 'err');
  } finally {
    setCollecting(false);
    renderTracks();
    refreshVk();
  }
});

$('#btn-stop-collect').addEventListener('click', () => { if (state.vkTab) vk.stopCollecting(state.vkTab.id); });

$('#btn-copy-list').addEventListener('click', async () => {
  await navigator.clipboard.writeText(toPlainList(state.tracks));
  toast('Список скопирован. Его можно вставить, например, в TuneMyMusic или Soundiiz.', 'ok');
});

$('#btn-csv').addEventListener('click', () => download(`vk-tracks-${today()}.csv`, toCSV(state.tracks)));
$('#btn-last-result').addEventListener('click', () => { renderReview(); show('review'); });

$('#btn-match').addEventListener('click', async (e) => {
  if (!state.user) {
    if (!state.clientId) { show('setup'); return; }
    await connect(e.currentTarget);
    if (!state.user) return;
  }
  runMatch();
});

// ================= поиск в Spotify =================

function resetProgress(title, withStats) {
  $('#progress-title').textContent = title;
  $('#progress-stats').hidden = !withStats;
  $('#btn-stop-match').hidden = !withStats;
  $('#progress-now').textContent = '';
  for (const k of ['ok', 'unsure', 'miss']) resetNumber($(`#st-${k}`));
  resetRing();
}

async function runMatch() {
  state.stop = false;
  resetProgress('Ищем в Spotify', true);
  show('progress');

  let outcome;
  try {
    outcome = await matchAll(state.tracks, {
      shouldStop: () => state.stop,
      onItem: ({ track, result, counts, done, total }) => {
        $('#progress-now').innerHTML = `<b>${esc(track.artist)}</b> — ${esc(track.title)}`;
        setRing(done, total);
        tween($(`#st-${result.status}`), counts[result.status], 250);
      },
    });
  } catch (fatal) {
    toast(humanError(fatal), 'err');
    if (fatal.status === 401) state.user = null;
    goHome();
    return;
  }

  state.results = outcome.results;
  await local.set({ results: state.results });
  if (outcome.stopped) toast(`Остановлено. Проверено: ${tracksWord(state.results.length)}`);
  const { counts } = outcome;
  state.tab = counts.ok ? 'ok' : counts.unsure ? 'unsure' : 'miss';
  $('#pl-name').value ||= TRANSFER.playlistName();
  renderReview();
  show('review');
}

$('#btn-stop-match').addEventListener('click', () => {
  state.stop = true;
  $('#progress-now').textContent = 'Останавливаюсь…';
});

// ================= проверка =================

const isPicked = (r) => r.selected && r.match;

function groups() {
  const g = { ok: [], unsure: [], miss: [] };
  state.results.forEach((r, i) => g[r.status].push(i));
  return g;
}

function itemHtml(r, ri, k) {
  const m = r.match;
  const chk = m
    ? `<label class="chk" title="Добавить"><input type="checkbox" data-ri="${ri}" ${r.selected ? 'checked' : ''}><span></span></label>`
    : '';
  const cover = m?.image
    ? `<img class="cover" src="${esc(m.image)}" alt="" loading="lazy">`
    : '<div class="cover">?</div>';
  const sub = m
    ? `<span class="arrow">→</span> <a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.name)}</a> · ${esc(m.artists)}`
    : `<a href="${esc(spotifyLinks.search(`${r.artist} ${r.title}`))}" target="_blank" rel="noopener">Поискать в Spotify вручную ↗</a>`;
  const score = m && r.status === 'unsure' ? `<span class="score">${Math.round(r.score * 100)}%</span>` : '';
  return `<li style="--i:${Math.min(k, 20)}">${chk}${cover}
    <div class="t-main"><div class="t-title">${esc(r.artist)} — ${esc(r.title)}</div><div class="t-sub">${sub}</div></div>${score}</li>`;
}

const EMPTY = {
  ok: 'Пока ничего не нашлось',
  unsure: 'Сомнительных совпадений нет 🎉',
  miss: 'Нашлось всё! 🎉',
};

function renderReview() {
  const g = groups();
  for (const b of $$('.tabs button')) {
    b.classList.toggle('active', b.dataset.tab === state.tab);
    $('.pill', b).textContent = g[b.dataset.tab].length;
  }
  const idx = g[state.tab];
  $('#review-list').innerHTML = idx.length
    ? idx.map((ri, k) => itemHtml(state.results[ri], ri, k)).join('')
    : `<li class="empty">${EMPTY[state.tab]}</li>`;
  $('#list-tools').innerHTML = idx.length && state.tab !== 'miss'
    ? '<button data-all="1">Выбрать все</button><button data-all="0">Снять все</button>'
    : '';
  updateAddCount();
}

function updateAddCount() {
  const n = state.results.filter(isPicked).length;
  tween($('#add-count'), n, 300);
  $('#btn-add').disabled = n === 0;
  $('#add-word').textContent = plural(n, 'трек', 'трека', 'треков');
  $('#btn-add').setAttribute('aria-label', `Добавить ${tracksWord(n)}`);
}

let saveTimer;
function persistResults() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => local.set({ results: state.results }), 400);
}

$('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b || b.dataset.tab === state.tab) return;
  state.tab = b.dataset.tab;
  renderReview();
});

$('#review-list').addEventListener('change', (e) => {
  const ri = e.target.dataset?.ri;
  if (ri == null) return;
  state.results[ri].selected = e.target.checked;
  updateAddCount();
  persistResults();
});

$('#list-tools').addEventListener('click', (e) => {
  const b = e.target.closest('[data-all]');
  if (!b) return;
  for (const ri of groups()[state.tab]) if (state.results[ri].match) state.results[ri].selected = b.dataset.all === '1';
  renderReview();
  persistResults();
});

$('#btn-review-back').addEventListener('click', goHome);

// ================= добавление =================

$('#btn-add').addEventListener('click', async () => {
  const uris = state.results.filter(isPicked).map((r) => r.match.uri);
  if (!uris.length) return;
  const dest = $('input[name="dest"]:checked').value;
  const name = $('#pl-name').value.trim() || TRANSFER.playlistName();

  resetProgress('Добавляем в Spotify', false);
  show('progress');
  try {
    const { added, url } = await addToSpotify(uris, {
      dest,
      name,
      isPublic: $('#pl-public').checked,
      onStage: (text) => { $('#progress-now').textContent = text; },
      onProgress: (n, total) => {
        setRing(n, total);
        $('#progress-now').textContent = `Добавлено ${n} из ${total}`;
      },
    });

    const missed = state.results.filter((r) => !isPicked(r)).length;
    const where = dest === 'playlist' ? `в плейлисте «${esc(name)}»` : 'в «Любимых треках»';
    $('#done-text').innerHTML = `<b>${tracksWord(added)}</b> теперь ${where}.` +
      (missed ? ` Не перенесено: ${missed}. Их можно скачать списком и поискать вручную.` : ' Перенесено всё!');
    $('#btn-export-miss').hidden = !missed;
    $('#donate-text').innerHTML = `Перенесено <b>${tracksWord(added)}</b>. «Переезд» бесплатный и без рекламы — если он сэкономил тебе время, можно поддержать автора на ${esc(DONATE.service)}.`;
    $('#btn-open-spotify').href = url;
    await sleep(350);
    show('done');
    confetti();
  } catch (e) {
    toast(humanError(e), 'err');
    show('review');
  }
});

$('#btn-export-miss').addEventListener('click', () => {
  download(`not-transferred-${today()}.csv`, toCSV(state.results.filter((r) => !isPicked(r))));
});
$('#btn-done-home').addEventListener('click', goHome);

// ================= настройки =================

$('#btn-settings').addEventListener('click', () => {
  $('#set-client-id').value = state.clientId || '';
  validateField($('#set-client-id'), $('#set-client-field'));
  show('settings');
});
$('#set-client-id').addEventListener('input', (e) => validateField(e.target, $('#set-client-field')));
$('#btn-save-settings').addEventListener('click', async () => {
  const id = $('#set-client-id').value.trim();
  if (!CLIENT_RE.test(id)) { toast('Client ID — это 32 символа из цифр и букв a–f', 'err'); return; }
  if (id !== state.clientId) {
    await sp.logout();
    state.user = null;
  }
  state.clientId = id;
  sp.configure(id);
  await local.set({ clientId: id, exportOnly: false });
  toast('Сохранено', 'ok');
  goHome();
});
$('#btn-show-guide').addEventListener('click', () => {
  $('#client-id').value = state.clientId || '';
  $('#btn-save-client').disabled = !validateField($('#client-id'), $('#client-field'), $('#client-hint'));
  show('setup');
});
$('#btn-logout').addEventListener('click', async () => {
  await sp.logout();
  state.user = null;
  toast('Ты вышел из Spotify');
  goHome();
});
$('#btn-clear').addEventListener('click', async () => {
  state.tracks = [];
  state.results = [];
  await local.remove(['tracks', 'results']);
  toast('Собранные треки удалены');
  goHome();
});
$('#btn-settings-back').addEventListener('click', () => show('home'));

// ================= старт =================

async function init() {
  for (const a of $$('[data-link]')) a.href = LINKS[a.dataset.link];
  for (const el of $$('[data-donate]')) el.hidden = !DONATE.url;
  const uri = sp.redirectUri();
  $('#redirect-uri').textContent = uri;
  $('#redirect-uri-2').textContent = uri;

  const saved = await local.get(['clientId', 'tracks', 'results', 'exportOnly']);
  state.clientId = saved.clientId || null;
  state.tracks = saved.tracks || [];
  state.results = saved.results || [];
  sp.configure(state.clientId);

  if (!state.clientId && !saved.exportOnly) { show('setup'); return; }
  if (state.clientId && await sp.isLoggedIn()) {
    try { state.user = await sp.me(); } catch { state.user = null; }
  }
  goHome();
}

init();
