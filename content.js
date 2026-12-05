// Собирает треки со страницы ВКонтакте. Ничего не отправляет наружу:
// только отдаёт список боковой панели расширения по её запросу.
(() => {
  if (window.__pereezdLoaded) return;
  window.__pereezdLoaded = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let stopRequested = false;

  // ---------- разбор ----------

  const ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…',
  };

  // Без innerHTML/DOMParser: на страницах с Trusted Types они могут падать.
  function decode(s) {
    return String(s ?? '')
      .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
        if (e[0] === '#') {
          const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
          try { return String.fromCodePoint(code); } catch { return m; }
        }
        return ENTITIES[e.toLowerCase()] ?? m;
      })
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

  function parseDuration(s) {
    const m = String(s ?? '').match(/(\d+):(\d{2})(?::(\d{2}))?/);
    if (!m) return 0;
    return m[3] ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
  }

  // Строки треков: от самой надёжной стратегии к самой общей.
  const ROW_SELECTORS = [
    '[data-audio]',                    // классическая вёрстка: JSON в атрибуте
    '.audio_row',
    '[data-testid*="audio_row" i]',
    '[data-testid*="audiorow" i]',
    '[class*="AudioRow" i]',
    '[data-testid*="track_row" i]',
    '[data-testid*="trackrow" i]',
  ];
  const TITLE_SELECTORS = [
    '.audio_row__title_inner',
    '[data-testid*="title" i]',
    '[class*="title_inner" i]',
    '[class*="__title" i]',
    '[class*="Title"]',
  ];
  const ARTIST_SELECTORS = [
    '.audio_row__performers',
    '[data-testid*="artist" i]',
    '[data-testid*="performer" i]',
    '[class*="performer" i]',
    '[class*="artist" i]',
    '[class*="subtitle" i]',
  ];
  const DURATION_SELECTORS = ['.audio_row__duration', '[data-testid*="duration" i]', '[class*="duration" i]'];

  function firstText(root, selectors) {
    for (const sel of selectors) {
      const n = root.querySelector(sel);
      const t = n && clean(n.textContent);
      if (t) return t;
    }
    return '';
  }

  function findRows() {
    for (const sel of ROW_SELECTORS) {
      const list = [...document.querySelectorAll(sel)];
      // убираем вложенные совпадения того же селектора
      const rows = list.filter((el) => !el.parentElement?.closest(sel));
      if (rows.length) return rows;
    }
    return [];
  }

  function parseRow(el) {
    const holder = el.hasAttribute('data-audio') ? el : el.querySelector('[data-audio]');
    if (holder) {
      try {
        const a = JSON.parse(holder.getAttribute('data-audio'));
        if (Array.isArray(a) && (a[3] || a[4])) {
          return { title: decode(a[3]), artist: decode(a[4]), duration: Number(a[5]) || 0 };
        }
      } catch { /* падаем на разбор по классам */ }
    }
    const title = firstText(el, TITLE_SELECTORS);
    const artist = firstText(el, ARTIST_SELECTORS);
    if (!title || !artist || title === artist) return null;
    return { title, artist, duration: parseDuration(firstText(el, DURATION_SELECTORS)) };
  }

  function harvest(found) {
    for (const row of findRows()) {
      const t = parseRow(row);
      if (!t || !t.title) continue;
      const key = `${t.artist}\u0001${t.title}`.toLowerCase();
      if (!found.has(key)) found.set(key, t);
    }
  }

  // ---------- прокрутка ----------

  function findScroller() {
    let el = findRows()[0]?.parentElement;
    while (el && el !== document.body && el !== document.documentElement) {
      const st = getComputedStyle(el);
      if (/(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 10) return el;
      el = el.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  // В виртуальных списках порядок в DOM может не совпадать с экранным.
  function lowestRow() {
    let best = null;
    let bottom = -Infinity;
    for (const r of findRows()) {
      const b = r.getBoundingClientRect().bottom;
      if (b > bottom) { bottom = b; best = r; }
    }
    return best;
  }

  function progress(count, done = false) {
    chrome.runtime.sendMessage({ type: 'pereezd:progress', count, done }).catch(() => {});
  }

  // Листаем по экрану, а не прыжком в конец: в виртуальных списках
  // строки посередине иначе так и не появятся в DOM.
  async function collect() {
    stopRequested = false;
    const found = new Map();
    const started = Date.now();
    let scroller = findScroller();
    let stableAtBottom = 0;
    let lastSize = -1;
    let stuck = 0;

    while (!stopRequested && Date.now() - started < 30 * 60 * 1000) {
      harvest(found);
      if (found.size !== lastSize) progress(found.size);

      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
      if (atBottom) {
        stableAtBottom = found.size === lastSize ? stableAtBottom + 1 : 0;
        lastSize = found.size;
        if (stableAtBottom >= 6) break; // ~4 секунды без новых треков
        await sleep(700);
        scroller = findScroller();
      } else {
        stableAtBottom = 0;
        lastSize = found.size;
        // Ставим самую нижнюю отрисованную строку наверх: следующая порция
        // начнётся с неё, и ничего не проскочит, даже если страница
        // перерисовывается с задержкой (тогда просто ждём).
        const before = scroller.scrollTop;
        const last = lowestRow();
        if (last) last.scrollIntoView({ block: 'start' });
        if (Math.abs(scroller.scrollTop - before) < 2) {
          stuck++;
          if (stuck >= 8) { // строки не двигают прокрутку — листаем по экрану
            scroller.scrollBy(0, Math.max(200, scroller.clientHeight * 0.5));
            stuck = 0;
          }
        } else {
          stuck = 0;
        }
        await sleep(250);
      }
    }

    harvest(found);
    progress(found.size, true);
    scroller.scrollTo({ top: 0 });
    return { ok: true, tracks: [...found.values()], url: location.href, stopped: stopRequested };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'pereezd:ping') {
      sendResponse({ ok: true, rows: findRows().length, url: location.href });
    } else if (msg?.type === 'pereezd:collect') {
      collect().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
      return true; // ответ придёт асинхронно
    } else if (msg?.type === 'pereezd:stop') {
      stopRequested = true;
      sendResponse({ ok: true });
    }
  });
})();
