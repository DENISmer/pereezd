// Боковая панель: состояние, экраны и обработчики кнопок.
// Логика живёт в lib/ (Spotify, ВК, сопоставление, перенос), здесь только связка с интерфейсом.
import * as sp from './lib/spotify.js';
import * as vk from './lib/vk.js';
import { matchAll, addToSpotify, pendingTracks, mergeResults, countStatuses, trackKey } from './lib/transfer.js';
import { SPOTIFY, TRANSFER, DONATE, spotifyLinks, vkMusicUrl } from './lib/config.js';
import { plural, tracksWord, today, toCSV, toPlainList, sleep, savedTime } from './lib/util.js';
import {
  $, $$, esc, show, toast, tween, resetNumber, pop, setBusy, shake,
  confetti, download, setRing, resetRing,
} from './ui/dom.js';
import { humanError, untilText, afterText } from './ui/errors.js';

// Открыли panel.html просто в браузере (без расширения)? Включаем демо-режим.
if (!globalThis.chrome?.storage) await import('./dev/mock.js');

const local = chrome.storage.local;
const CLIENT_RE = /^[0-9a-f]{32}$/i;
const LINKS = { dashboard: SPOTIFY.dashboardUrl, donate: DONATE.url };

const state = {
  clientId: null, // активное Spotify-приложение
  apps: [],       // [{ id, name }] — все добавленные приложения
  lockUntil: 0,   // до какого времени Spotify ограничил поиск (на аккаунт, не на приложение)
  transfers: 0,   // сколько раз успешно переносили
  donatedAt: 0,   // когда нажимали «Поддержать» — потом благодарим, а не просим
  user: null,
  tracks: [],
  results: [],
  playlist: null, // { id, url, name } — куда уже добавляли из этого списка; дополняем его же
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
  const id = $('#client-id').value.trim().toLowerCase();
  if (!CLIENT_RE.test(id)) { shake($('#client-field')); return; }
  const typed = $('#app-name').value.trim();
  const known = state.apps.find((a) => a.id === id);
  if (known) { if (typed) known.name = typed; }
  else state.apps.push({ id, name: typed || `Приложение ${state.apps.length + 1}` });
  await saveApps();
  await activateApp(id, e.currentTarget);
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
    toast(`Spotify подключён через «${appName(state.clientId)}»`, 'ok');
    goHome();
    return true;
  } catch (err) {
    toast(humanError(err), 'err');
    return false;
  } finally {
    setBusy(btn, false);
  }
}

// ================= главный экран =================

// ================= донаты =================
// Просим только после пользы (перенос завершён) и тихо — там, где человек и так ждёт.
// Никогда: на онбординге, при ошибках и ограничениях Spotify. После нажатия — благодарим.

const DONATE_QUIET_DAYS = 60;
const recentlyDonated = () => Date.now() - state.donatedAt < DONATE_QUIET_DAYS * 86_400_000;

// Логика просьб о поддержке:
// • сердечко в шапке главной — всегда, тихо; после доната закрашено и говорит «спасибо»;
// • строка внизу главной — только когда «Переезд» уже принёс пользу (что-то перенесено);
//   пока Spotify не пускает дальше, текст про ожидание — человеку всё равно некуда спешить;
// • во время долгого поиска, на «Часть перенесена» и «Переезд завершён» — свои места (см. ниже);
// • до первой пользы и в момент решений (настройка, проверка результата) не просим;
// • после нажатия «Поддержать» 60 дней не просим, только благодарим.
function renderDonate(screen) {
  if (!DONATE.url) return;
  const thanked = recentlyDonated();
  const heart = $('#btn-top-donate');
  heart.classList.toggle('thanked', thanked);
  heart.title = heart.ariaLabel = thanked ? 'Спасибо за поддержку!' : 'Поддержать проект';
  if (screen === 'home') {
    const helped = state.transfers > 0 || state.results.some((r) => r.added);
    $('#home-donate').hidden = thanked || !helped;
    $('#home-donate-text').textContent = lockLeft() && searchState().partial
      ? 'Пока ждём Spotify: «Переезд» делается в свободное время'
      : 'Бесплатно, без рекламы и с открытым кодом';
  }
  if (screen === 'done') {
    $('#donate-ask').hidden = recentlyDonated();
    $('#donate-thanks').hidden = !recentlyDonated();
  }
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('a[data-link="donate"]')) return;
  state.donatedAt = Date.now();
  local.set({ donatedAt: state.donatedAt });
  renderDonate('home');
  // на экране «Готово» сразу меняем просьбу на «спасибо»
  if ($('.screen.active')?.dataset.screen === 'done' && !$('#done-donate').hidden) {
    setTimeout(() => { $('#done-donate').hidden = true; }, 400);
  } else if ($('.screen.active')?.dataset.screen === 'done') {
    setTimeout(() => { renderDonate('done'); pop($('#donate-thanks')); }, 400);
  }
});

function goHome() {
  renderDonate('home');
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
    const left = lockLeft();
    const app = esc(appName(state.clientId));
    const sub = left
      ? `<small class="err"><span class="status-dot err"></span><span>Поиск ограничен Spotify ${untilText(left)}</span></small>`
      : `<small><span class="status-dot"></span><span>Подключён · «${app}»</span></small>`;
    acc.innerHTML = `
      <div class="avatar">${img ? `<img src="${esc(img)}" alt="">` : esc(name[0]?.toUpperCase())}</div>
      <div class="acc-main"><b>${esc(name)}</b>${sub}</div>
      <button class="btn small ghost" id="btn-acc-apps">Сменить</button>`;
    $('#btn-acc-apps').addEventListener('click', openApps);
  } else {
    const sub = state.clientId
      ? `Приложение «${esc(appName(state.clientId))}» · нужно войти`
      : 'Собрать и выгрузить список можно и без него';
    acc.innerHTML = `
      <div class="avatar ghost">♪</div>
      <div class="acc-main"><b>Spotify не подключён</b><small><span>${sub}</span></small></div>
      <button class="btn small primary" id="btn-connect">Подключить</button>`;
    $('#btn-connect').addEventListener('click', (e) => (state.clientId ? connect(e.currentTarget) : openSetup()));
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
  renderMatchButton();
}

// Сколько ещё не искали. Считаем один раз на рендер: на тысячах треков это пара миллисекунд
function searchState() {
  const left = state.results.length ? pendingTracks(state.tracks, state.results).length : state.tracks.length;
  return { left, checked: state.tracks.length - left, partial: state.results.length > 0 && left > 0 };
}

function renderMatchButton() {
  renderDonate('home');
  const { left, checked, partial } = searchState();
  const note = $('#match-note');
  let text = '';
  if (partial) {
    $('#btn-match').textContent = state.user ? `Продолжить поиск: ${tracksWord(left)}` : 'Подключить Spotify и продолжить';
    const wait = lockLeft();
    text = wait
      ? `Проверено ${checked} из ${state.tracks.length}. Spotify разрешит продолжить ${afterText(wait)}.`
      : `Проверено ${checked} из ${state.tracks.length}. Уже найденное искать заново не будем.`;
  } else {
    $('#btn-match').textContent = state.user ? 'Найти в Spotify' : 'Подключить Spotify и перенести';
    // большой список: одна спокойная строка заранее, без цифр, которых Spotify не публикует
    if (!state.results.length && state.tracks.length >= TRANSFER.bigListHint) {
      text = 'Spotify ограничивает число запросов. Если поиск прервётся, найденное сохранится и продолжится с того же места.';
    }
  }
  note.textContent = text;
  note.hidden = !text;
  const last = $('#btn-last-result');
  last.hidden = !state.results.length;
  last.textContent = partial ? 'Открыть найденное' : 'Открыть прошлый результат';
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
      state.playlist = null;
      await local.set({ tracks: res.tracks, results: [] });
      await local.remove('lastPlaylist');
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
    if (!state.clientId) { openSetup(); return; }
    await connect(e.currentTarget);
    if (!state.user) return;
  }
  // Spotify уже сказал ждать — не дёргаем его зря, лимит от этого только дольше
  const left = lockLeft();
  if (left) {
    toast(humanError({ message: 'RATE_LIMITED', retryAfter: left }), 'err');
    return;
  }
  runMatch();
});

// ================= поиск в Spotify =================

function resetProgress(title, withStats) {
  $('#progress-title').textContent = title;
  $('#progress-stats').hidden = !withStats;
  $('#btn-stop-match').hidden = !withStats;
  $('#progress-now').textContent = '';
  // долгий поиск — ненавязчивая строчка внизу; при добавлении и после доната не показываем
  $('#progress-donate').hidden = !DONATE.url || !withStats || state.tracks.length < 50 || recentlyDonated();
  for (const k of ['ok', 'unsure', 'miss']) resetNumber($(`#st-${k}`));
  resetRing();
}

async function runMatch() {
  state.stop = false;
  resetProgress('Ищем в Spotify', true);
  show('progress');

  const now = $('#progress-now');
  let current = null;
  let waiting = false;
  const showCurrent = () => {
    if (!current || waiting || state.stop) return;
    now.innerHTML = `<b>${esc(current.artist)}</b> — ${esc(current.title)}`;
  };
  setRing(0, state.tracks.length);
  sp.setWaitHandler((sec) => {
    waiting = sec > 0;
    if (waiting) now.textContent = `Spotify просит подождать ${sec} сек…`;
    else showCurrent();
  });

  // Поиск прерывался — продолжаем с места остановки. Список проверен целиком — ищем заново,
  // но помним, что уже добавлено в Spotify.
  const { partial } = searchState();
  const prev = partial ? state.results : [];
  const addedKeys = new Set(state.results.filter((r) => r.added).map(trackKey));
  const todo = partial ? pendingTracks(state.tracks, prev) : state.tracks;
  const total = state.tracks.length;
  const base = total - todo.length;
  const baseCounts = countStatuses(prev);
  setRing(base, total);
  for (const k of ['ok', 'unsure', 'miss']) resetNumber($(`#st-${k}`), baseCounts[k]);

  // Промежуточное сохранение: закрытая панель или вылет не теряют найденное.
  // Пишем не чаще раза в 10 секунд — на больших списках запись в storage не бесплатна.
  const fresh = [];
  let savedAt = Date.now();
  const saveProgress = () => {
    savedAt = Date.now();
    return local.set({ results: mergeResults(state.tracks, prev, fresh) });
  };

  let outcome;
  try {
    outcome = await matchAll(todo, {
      shouldStop: () => state.stop,
      onStart: (track) => { current = track; showCurrent(); },
      onItem: ({ result, counts, done }) => {
        if (addedKeys.has(trackKey(result))) { result.added = true; result.selected = false; }
        fresh.push(result);
        setRing(base + done, total);
        tween($(`#st-${result.status}`), baseCounts[result.status] + counts[result.status], 250);
        if (Date.now() - savedAt > 10_000) saveProgress();
      },
    });
  } finally {
    sp.setWaitHandler(null);
  }
  outcome.results = mergeResults(state.tracks, prev, outcome.results);
  for (const r of outcome.results) if (addedKeys.has(trackKey(r))) { r.added = true; r.selected = false; }
  outcome.counts = countStatuses(outcome.results);

  const { fatal } = outcome;
  if (fatal) {
    const partial = fatal.status === 429 && outcome.results.length;
    toast(humanError(fatal), 'err');
    if (fatal.status === 429 && fatal.retryAfter) {
      state.lockUntil = Date.now() + fatal.retryAfter * 1000;
      await local.set({ spotifyLockUntil: state.lockUntil });
    }
    if (fatal.status === 401) state.user = null;
    // лимит Spotify: найденное не теряем, показываем на проверке
    if (!partial) {
      if (outcome.results.length) await local.set({ results: outcome.results });
      state.results = outcome.results;
      goHome();
      return;
    }
  }

  state.results = outcome.results;
  await local.set({ results: state.results });
  if (outcome.stopped) toast(`Остановлено. Проверено ${state.results.length} из ${total}, продолжить можно с главной`);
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

// added — уже отправлен в Spotify раньше (поиск продолжали частями): второй раз не добавляем
const isPicked = (r) => r.selected && r.match && !r.added;

function groups() {
  const g = { ok: [], unsure: [], miss: [] };
  state.results.forEach((r, i) => g[r.status].push(i));
  return g;
}

function itemHtml(r, ri, k) {
  const m = r.match;
  const chk = r.added
    ? '<span class="added-mark" title="Уже добавлен в Spotify" aria-label="Уже добавлен">✓</span>'
    : m
      ? `<label class="chk" title="Добавить"><input type="checkbox" data-ri="${ri}" ${r.selected ? 'checked' : ''}><span></span></label>`
      : '';
  const cover = m?.image
    ? `<img class="cover" src="${esc(m.image)}" alt="" loading="lazy">`
    : '<div class="cover">?</div>';
  const sub = m
    ? `<span class="arrow">→</span> <a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.name)}</a> · ${esc(m.artists)}`
    : `<a href="${esc(spotifyLinks.search(`${r.artist} ${r.title}`))}" target="_blank" rel="noopener">Поискать в Spotify вручную ↗</a>`;
  const score = m && r.status === 'unsure' ? `<span class="score">${Math.round(r.score * 100)}%</span>` : '';
  return `<li style="--i:${Math.min(k, 20)}"${r.added ? ' class="added"' : ''}>${chk}${cover}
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
  $('#list-tools').innerHTML = idx.some((ri) => !state.results[ri].added) && state.tab !== 'miss'
    ? '<button data-all="1">Выбрать все</button><button data-all="0">Снять все</button>'
    : '';
  // поиск прерван: одна строка о том, что остальное подтянется позже
  const { left, partial } = searchState();
  const note = $('#review-partial');
  note.hidden = !partial;
  if (partial) {
    const wait = lockLeft();
    note.textContent = `Ещё не проверено: ${tracksWord(left)}. ` + (wait
      ? `Продолжить можно ${afterText(wait)}, а найденное — добавить уже сейчас.`
      : 'Поиск можно продолжить с главной, а найденное — добавить уже сейчас.');
  }
  renderDest();
  updateAddCount();
}

// Если часть уже добавлена в плейлист, по умолчанию дополняем его, а не создаём второй
function renderDest() {
  const pl = state.playlist;
  const row = $('#dest-existing');
  row.hidden = !pl;
  if (pl) {
    $('#dest-existing-name').textContent = `«${pl.name}»`;
    if (!row.dataset.shown) { $('input[name="dest"][value="existing"]').checked = true; row.dataset.shown = '1'; }
  } else {
    delete row.dataset.shown;
    if ($('input[name="dest"][value="existing"]').checked) $('input[name="dest"][value="playlist"]').checked = true;
  }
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
  for (const ri of groups()[state.tab]) {
    const r = state.results[ri];
    if (r.match && !r.added) r.selected = b.dataset.all === '1';
  }
  renderReview();
  persistResults();
});

$('#btn-review-back').addEventListener('click', goHome);

// ================= добавление =================

$('#btn-add').addEventListener('click', async () => {
  const uris = state.results.filter(isPicked).map((r) => r.match.uri);
  if (!uris.length) return;
  const dest = $('input[name="dest"]:checked').value;
  const name = dest === 'existing' ? state.playlist.name : ($('#pl-name').value.trim() || TRANSFER.playlistName());

  resetProgress('Добавляем в Spotify', false);
  show('progress');
  try {
    const { added, url, playlist } = await addToSpotify(uris, {
      dest,
      name,
      playlist: state.playlist,
      isPublic: $('#pl-public').checked,
      onStage: (text) => { $('#progress-now').textContent = text; },
      onProgress: (n, total) => {
        setRing(n, total);
        $('#progress-now').textContent = `Добавлено ${n} из ${total}`;
      },
    });

    // Отмечаем добавленное: при продолжении поиска оно не уйдёт в Spotify второй раз
    for (const r of state.results) if (isPicked(r)) { r.added = true; r.selected = false; }
    if (playlist) state.playlist = playlist;
    await local.set({ results: state.results, lastPlaylist: state.playlist });

    const missed = state.results.filter((r) => !r.added).length;
    const { left } = searchState();
    const where = dest === 'liked' ? 'в «Любимых треках»' : `в плейлисте «${esc(name)}»`;
    $('#done-title').textContent = left ? 'Часть перенесена' : 'Переезд завершён!';
    $('#done-text').innerHTML = `<b>${tracksWord(added)}</b> теперь ${where}.` + (left
      ? ` Ещё ${tracksWord(left)} не проверено: продолжи поиск с главной` + (dest === 'liked' ? '.' : ', новые треки допишутся в этот же плейлист.')
      : missed ? ` Не перенесено: ${missed}. Их можно скачать списком и поискать вручную.` : ' Перенесено всё!');
    $('#btn-export-miss').hidden = !missed || left > 0;
    // Промежуточный шаг — без поздравлений и просьб о поддержке: они уместны, когда переезд закончен
    const total = state.results.filter((r) => r.added).length;
    $('[data-screen="done"] .donate').hidden = !DONATE.url || left > 0;
    // Промежуточный итог — только тихая строчка внизу, и лишь когда перенесено заметно много
    $('#done-donate').hidden = !DONATE.url || !left || total < 20 || recentlyDonated();
    if (!left) {
      state.transfers++;
      local.set({ transfers: state.transfers });
      $('#donate-stat').hidden = total < 20;
      $('#donate-saved').textContent = savedTime(total);
      $('#donate-text').innerHTML = total >= 20
        ? `Примерно столько ушло бы на перенос ${tracksWord(total)} вручную. «Переезд» бесплатный и без рекламы. Если он пригодился, можно поддержать автора.`
        : '«Переезд» бесплатный и без рекламы. Если он пригодился, можно поддержать автора.';
      renderDonate('done');
    }
    $('#btn-open-spotify').href = url;
    await sleep(350);
    show('done');
    if (!left) confetti();
  } catch (e) {
    toast(humanError(e), 'err');
    show('review');
  }
});

$('#btn-export-miss').addEventListener('click', () => {
  download(`not-transferred-${today()}.csv`, toCSV(state.results.filter((r) => !r.added && !isPicked(r))));
});
$('#btn-done-home').addEventListener('click', goHome);

// ================= настройки =================

$('#btn-settings').addEventListener('click', () => {
  $('#set-app-summary').textContent = state.clientId
    ? `Сейчас: «${appName(state.clientId)}» (…${state.clientId.slice(-4)}). Всего приложений: ${state.apps.length}.`
    : 'Приложение ещё не добавлено.';
  show('settings');
});
$('#btn-open-apps').addEventListener('click', openApps);

// ================= Spotify-приложения =================
// Каждое приложение — свой Client ID. Квоты Spotify считает по аккаунту разработчика,
// а не по Client ID, поэтому лимит поиска общий для всех приложений.
// Вход выдаётся конкретному приложению: при смене входим заново.

function appName(id) {
  return state.apps.find((a) => a.id === id)?.name || (id ? `…${id.slice(-4)}` : '');
}

function lockLeft() {
  return state.lockUntil > Date.now() ? Math.ceil((state.lockUntil - Date.now()) / 1000) : 0;
}

async function saveApps() {
  await local.set({ apps: state.apps });
}

async function activateApp(id, btn) {
  if (id !== state.clientId) {
    await sp.logout(); // вход старого приложения новому не подходит
    state.user = null;
  }
  state.clientId = id;
  sp.configure(id);
  await local.set({ clientId: id, exportOnly: false });
  if (state.user) { goHome(); return; }
  const ok = await connect(btn);
  if (!ok && $('.screen.active')?.dataset.screen === 'apps') renderApps();
}

function openSetup() {
  const adding = state.apps.length > 0;
  $('#setup-title').textContent = adding ? 'Новое Spotify-приложение' : 'Подключим Spotify';
  $('#setup-lead').textContent = adding
    ? 'Пригодится, если прежнее приложение удалено или перестало пускать. Лимиты поиска у всех твоих приложений общие. Аккаунт Spotify тот же, Redirect URI тоже.'
    : 'Это нужно один раз и займёт пару минут. Расширение работает на твоём собственном ключе Spotify: без серверов и без общих лимитов.';
  $('#btn-skip').hidden = adding;
  $('#client-id').value = '';
  $('#app-name').value = '';
  $('#app-name').placeholder = `Название, например «Переезд ${state.apps.length + 1}» (необязательно)`;
  validateField($('#client-id'), $('#client-field'), $('#client-hint'));
  $('#btn-save-client').disabled = true;
  show('setup');
  $('#btn-top-back').hidden = !adding;
}

function renderApps() {
  const list = $('#apps-list');
  const left = lockLeft();
  $('#apps-lock').hidden = !left;
  if (left) {
    $('#apps-lock').innerHTML = `<b>Поиск ограничен Spotify ${untilText(left)}.</b> Ограничение общее для всех твоих приложений: Spotify считает лимиты по аккаунту, а не по Client ID. Смена приложения его не снимет, войти при этом можно.`;
  }
  list.innerHTML = state.apps.map((a) => {
    const active = a.id === state.clientId;
    const status = left ? '<span class="err">поиск ограничен</span>'
      : active && state.user ? '<span class="ok">вход выполнен</span>' : active ? 'нужно войти' : 'можно включить';
    const action = active
      ? (state.user ? '<span class="app-badge">Активно</span>' : `<button class="btn small primary" data-use="${a.id}">Войти</button>`)
      : `<button class="btn small" data-use="${a.id}">Включить</button>`;
    return `<li class="app${active ? ' active' : ''}">
      <div class="app-main"><b>${esc(a.name)}</b><small>…${a.id.slice(-4)} · ${status}</small></div>
      ${action}
      ${active ? '' : `<button class="app-del" data-del="${a.id}" title="Удалить" aria-label="Удалить">✕</button>`}
    </li>`;
  }).join('') || '<li class="muted small">Пока нет ни одного приложения.</li>';
}

function openApps() {
  renderApps();
  show('apps');
}

$('#apps-list').addEventListener('click', async (e) => {
  const use = e.target.closest('[data-use]');
  if (use) { await activateApp(use.dataset.use, use); return; }
  const del = e.target.closest('[data-del]');
  if (!del) return;
  // удаляем вторым нажатием
  if (!del.classList.contains('confirm')) {
    del.classList.add('confirm');
    del.textContent = 'Удалить?';
    setTimeout(() => { del.classList.remove('confirm'); del.textContent = '✕'; }, 3000);
    return;
  }
  state.apps = state.apps.filter((a) => a.id !== del.dataset.del);
  await saveApps();
  toast('Приложение удалено из списка');
  renderApps();
});
$('#btn-add-app').addEventListener('click', openSetup);
$('#btn-apps-back').addEventListener('click', goHome);

$('#btn-logout').addEventListener('click', async () => {
  await sp.logout();
  state.user = null;
  toast('Ты вышел из Spotify');
  goHome();
});
async function clearTracks() {
  state.tracks = [];
  state.results = [];
  state.playlist = null;
  await local.remove(['tracks', 'results', 'lastPlaylist']);
  toast('Список очищен — открой нужную страницу и собери заново');
  goHome();
}
$('#btn-clear').addEventListener('click', clearTracks);

// На главной — с подтверждением вторым нажатием, чтобы не стереть случайно
let clearConfirmTimer;
$('#btn-clear-home').addEventListener('click', (e) => {
  const btn = e.currentTarget;
  if (btn.classList.contains('confirm')) {
    clearTimeout(clearConfirmTimer);
    btn.classList.remove('confirm');
    btn.textContent = 'Очистить список и собрать заново';
    clearTracks();
    return;
  }
  btn.classList.add('confirm');
  btn.textContent = 'Точно очистить? Нажми ещё раз';
  clearConfirmTimer = setTimeout(() => {
    btn.classList.remove('confirm');
    btn.textContent = 'Очистить список и собрать заново';
  }, 3000);
});
$('#btn-top-back').addEventListener('click', goHome);
$('#btn-settings-back').addEventListener('click', () => show('home'));

// ================= старт =================

async function init() {
  for (const a of $$('[data-link]')) a.href = LINKS[a.dataset.link];
  for (const el of $$('[data-donate]')) el.hidden = !DONATE.url;
  for (const b of $$('.donate-btn')) b.textContent = `Поддержать на ${DONATE.service}`;
  const uri = sp.redirectUri();
  $('#redirect-uri').textContent = uri;
  $('#redirect-uri-2').textContent = uri;

  local.remove(['rateLimit', 'spotifyLock']); // старые записи блокировки могли быть приписаны не тому приложению
  const saved = await local.get(['clientId', 'apps', 'spotifyLocks', 'spotifyLockUntil', 'tracks', 'results', 'lastPlaylist', 'exportOnly', 'transfers', 'donatedAt']);
  state.transfers = saved.transfers || 0;
  state.donatedAt = saved.donatedAt || 0;
  state.clientId = saved.clientId || null;
  state.apps = saved.apps || [];
  // раньше лимиты хранились по приложениям — берём самый поздний
  state.lockUntil = Math.max(saved.spotifyLockUntil || 0, ...Object.values(saved.spotifyLocks || {}));
  if (saved.spotifyLocks) { local.remove('spotifyLocks'); local.set({ spotifyLockUntil: state.lockUntil }); }
  // версия до списка приложений: был один Client ID
  if (state.clientId && !state.apps.some((a) => a.id === state.clientId)) {
    state.apps.push({ id: state.clientId, name: `Приложение ${state.apps.length + 1}` });
    await saveApps();
  }
  state.tracks = saved.tracks || [];
  state.results = saved.results || [];
  state.playlist = saved.lastPlaylist || null;
  sp.configure(state.clientId);

  if (!state.clientId && !saved.exportOnly) { openSetup(); return; }
  if (state.clientId && await sp.isLoggedIn()) {
    try { state.user = await sp.me(); } catch { state.user = null; }
  }
  goHome();
}

init();
