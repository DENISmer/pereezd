// Собирает треки со страницы ВКонтакте. Ничего не отправляет наружу:
// только отдаёт список боковой панели расширения по её запросу.
//
// Как находим треки, не завися от названий классов ВК (они меняются):
//   1. классическая вёрстка — JSON в атрибуте data-audio;
//   2. любая другая — у каждой строки трека есть длительность «4:20».
//      От неё поднимаемся до строки, а в строке берём название и исполнителя.
// Если открыто окно плейлиста, работаем только внутри него.
(() => {
  if (window.__pereezdLoaded) return;
  window.__pereezdLoaded = true;

  // Типы сообщений — синхронно с MSG в lib/config.js
  const MSG_PING = 'pereezd:ping';
  const MSG_COLLECT = 'pereezd:collect';
  const MSG_STOP = 'pereezd:stop';
  const MSG_PROGRESS = 'pereezd:progress';

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let stopRequested = false;

  // ---------- текст ----------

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

  const DUR_RE = /^\d{1,2}:\d{2}(?::\d{2})?$/;

  function parseDuration(s) {
    const m = String(s ?? '').match(/(\d+):(\d{2})(?::(\d{2}))?/);
    if (!m) return 0;
    return m[3] ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
  }

  // Видимые строки текста элемента: innerText склеивает ссылки
  // «Nikitata, ROMANTICA» в одну строку и учитывает переносы блоков.
  function lines(el) {
    return (el.innerText || '').split('\n').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  }

  // Метки, которые не являются ни названием, ни исполнителем
  const JUNK_RE = /^(E|18\+|explicit|hq|lyrics|текст|новинка|new)$/i;

  // ---------- где искать ----------

  function isVisible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 5 || r.height < 5) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
  }

  // Открытое окно поверх страницы (плейлист, альбом) важнее страницы под ним.
  function findModal() {
    const candidates = new Set(document.querySelectorAll('[role="dialog"], [aria-modal="true"]'));
    // ВК может рисовать окна без role: ищем fixed-слой под центром экрана
    let el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    while (el && el !== document.body && el !== document.documentElement) {
      if (getComputedStyle(el).position === 'fixed') candidates.add(el);
      el = el.parentElement;
    }
    const withTracks = [...candidates].filter((c) => isVisible(c) && rowsByDuration(c).length > 0);
    // самый вложенный слой с треками — это и есть окно
    return withTracks.find((c) => !withTracks.some((o) => o !== c && c.contains(o))) || null;
  }

  // ---------- строки ----------

  function rowsByDuration(root) {
    const rows = new Set();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (DUR_RE.test(n.nodeValue.trim()) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const row = climbToRow(n.parentElement, root);
      if (row) rows.add(row);
    }
    return [...rows];
  }

  // Поднимаемся от длительности, пока не появятся название и исполнитель.
  // Если в элементе оказалось две длительности — мы перескочили строку.
  function climbToRow(el, root) {
    let cur = el;
    for (let i = 0; i < 8 && cur && cur !== root.parentElement; i++) {
      const ls = lines(cur);
      if (ls.filter((t) => DUR_RE.test(t)).length > 1) return null;
      if (ls.filter((t) => !DUR_RE.test(t) && !JUNK_RE.test(t)).length >= 2) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function findRows(root) {
    const classic = [...root.querySelectorAll('[data-audio], .audio_row')]
      .filter((el) => !el.parentElement?.closest('[data-audio], .audio_row'));
    if (classic.length) return classic;
    return rowsByDuration(root);
  }

  function parseRow(el) {
    const holder = el.hasAttribute('data-audio') ? el : el.querySelector('[data-audio]');
    if (holder) {
      try {
        const a = JSON.parse(holder.getAttribute('data-audio'));
        if (Array.isArray(a) && (a[3] || a[4])) {
          return { title: decode(a[3]), artist: decode(a[4]), duration: Number(a[5]) || 0 };
        }
      } catch { /* разбираем по тексту */ }
    }
    const ls = lines(el);
    const dur = ls.find((t) => DUR_RE.test(t));
    const text = ls.filter((t) => !DUR_RE.test(t) && !JUNK_RE.test(t));
    if (text.length < 2) return null;
    // В ВК сверху название, под ним исполнитель
    // значки вроде «E» (explicit) могут стоять в одной строке с названием
    const title = text[0].replace(/\s+(E|18\+)$/i, '');
    return { title, artist: text[1], duration: parseDuration(dur) };
  }

  function harvest(root, found) {
    const rows = findRows(root);
    for (const row of rows) {
      const t = parseRow(row);
      if (!t?.title || !t.artist) continue;
      const key = `${t.artist}\u0001${t.title}`.toLowerCase();
      if (!found.has(key)) found.set(key, t);
    }
    return rows;
  }

  // ---------- прокрутка ----------

  function findScroller(row) {
    let el = row?.parentElement;
    while (el && el !== document.body && el !== document.documentElement) {
      const st = getComputedStyle(el);
      if (/(auto|scroll|overlay)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 10) return el;
      el = el.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  // В виртуальных списках порядок в DOM может не совпадать с экранным.
  function lowestRow(rows) {
    let best = null;
    let bottom = -Infinity;
    for (const r of rows) {
      const b = r.getBoundingClientRect().bottom;
      if (b > bottom) { bottom = b; best = r; }
    }
    return best;
  }

  function progress(data) {
    chrome.runtime.sendMessage({ type: MSG_PROGRESS, ...data }).catch(() => {});
  }

  async function collect() {
    stopRequested = false;
    const found = new Map();

    // Где ищем: окно плейлиста или вся страница
    const modal = findModal();
    const root = modal || document.body;
    const scope = modal ? 'modal' : 'page';

    let rows = harvest(root, found);
    if (!rows.length) {
      await sleep(1500); // страница могла ещё догружаться
      rows = harvest(root, found);
    }
    progress({ count: found.size, scope, rows: rows.length });
    if (!rows.length) {
      return { ok: true, tracks: [], reason: 'no-rows', scope, url: location.href };
    }

    let scroller = findScroller(rows[0]);
    const started = Date.now();
    let stableAtBottom = 0;
    let lastSize = found.size;
    let stuck = 0;
    let lastNewAt = Date.now();
    let idle = false;
    const IDLE_MS = 8000; // листаем, а новых треков нет — бесконечная лента, хватит

    // Ставим самую нижнюю отрисованную строку наверх: следующая порция
    // начнётся с неё, и ничего не проскочит, даже если страница
    // перерисовывается с задержкой (тогда просто ждём).
    while (!stopRequested && Date.now() - started < 15 * 60 * 1000) {
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
      if (atBottom) {
        stableAtBottom = found.size === lastSize ? stableAtBottom + 1 : 0;
        lastSize = found.size;
        if (stableAtBottom >= 4) break; // ~2 секунды без новых треков
        await sleep(500);
      } else {
        stableAtBottom = 0;
        lastSize = found.size;
        const before = scroller.scrollTop;
        const last = lowestRow(rows);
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

      const sizeBefore = found.size;
      rows = harvest(root, found);
      if (rows.length) scroller = findScroller(rows[0]);
      if (found.size > sizeBefore) lastNewAt = Date.now();
      else if (Date.now() - lastNewAt > IDLE_MS) { idle = true; break; }
      if (found.size !== lastSize) progress({ count: found.size, scope });
    }

    progress({ count: found.size, scope, done: true });
    scroller.scrollTo({ top: 0 });
    return { ok: true, tracks: [...found.values()], scope, url: location.href, stopped: stopRequested, idle };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === MSG_PING) {
      const modal = findModal();
      sendResponse({ ok: true, scope: modal ? 'modal' : 'page', rows: findRows(modal || document.body).length });
    } else if (msg?.type === MSG_COLLECT) {
      collect().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
      return true; // ответ придёт асинхронно
    } else if (msg?.type === MSG_STOP) {
      stopRequested = true;
      sendResponse({ ok: true });
    }
  });
})();
