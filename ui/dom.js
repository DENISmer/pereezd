// Работа с DOM и анимации панели.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Переключение экранов с поочерёдным появлением блоков
export function show(name) {
  for (const s of $$('.screen')) {
    const on = s.dataset.screen === name;
    s.classList.toggle('active', on);
    if (on) [...s.children].forEach((c, i) => c.style.setProperty('--d', i));
  }
  $('#btn-settings').hidden = name !== 'home';
  // сердечко «Поддержать» — рядом с настройками, только на главной и если ссылка задана
  const heart = $('#btn-top-donate');
  if (heart) heart.hidden = name !== 'home' || !heart.getAttribute('href');
  // «Назад» сверху — там, откуда есть куда вернуться (не во время поиска)
  $('#btn-top-back').hidden = !['review', 'done', 'settings', 'apps'].includes(name);
  window.scrollTo({ top: 0 });
}

let toastTimer;
export function toast(msg, kind = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = `toast ${kind}`; }, kind === 'err' ? 6000 : 3500);
}

// Плавный счётчик
export function tween(el, to, dur = 450) {
  const from = Number(el.dataset.v || 0);
  el.dataset.v = to;
  cancelAnimationFrame(el._raf);
  if (reduceMotion || from === to) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = () => {
    // время берём сами: отметка кадра из requestAnimationFrame бывает раньше t0
    const k = Math.min(1, (performance.now() - t0) / dur);
    el.textContent = Math.round(from + (to - from) * (1 - (1 - k) ** 3));
    if (k < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}

export function resetNumber(el, v = 0) {
  cancelAnimationFrame(el._raf);
  el.dataset.v = v;
  el.textContent = v;
}

// Перезапуск анимации появления для блока, который только что показали
export function pop(el) {
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
}

export function setBusy(btn, on) {
  if (!btn) return;
  btn.disabled = on;
  btn.classList.toggle('busy', on);
}

export function shake(el) {
  el.classList.add('shake');
  setTimeout(() => el.classList.remove('shake'), 400);
}

export function confetti() {
  if (reduceMotion) return;
  const box = $('#confetti');
  const colors = ['#2787f5', '#1ed760', '#f5b041', '#ffffff', '#7fb6ff'];
  const v = (min, max) => (min + Math.random() * (max - min)).toFixed(2);
  box.innerHTML = Array.from({ length: 60 }, () => (
    `<i style="--x:${v(0, 100)}%;--dx:${v(-80, 80)}px;--r:${v(-720, 720)}deg;--t:${v(1.6, 2.8)}s;--delay:${v(0, 0.5)}s;--c:${colors[Math.floor(Math.random() * colors.length)]}"></i>`
  )).join('');
  setTimeout(() => { box.innerHTML = ''; }, 3500);
}

export function download(name, text, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

// Кольцо прогресса
const RING = 2 * Math.PI * 52;
export function setRing(done, total) {
  const frac = total ? done / total : 0;
  $('#ring-fg').style.strokeDashoffset = String(RING * (1 - frac));
  $('#progress-pct').textContent = `${Math.round(frac * 100)}%`;
  $('#progress-of').textContent = `${done} из ${total}`;
}
export function resetRing() {
  const fg = $('#ring-fg');
  fg.style.transition = 'none';
  setRing(0, 0);
  fg.getBoundingClientRect(); // применить без анимации назад
  fg.style.transition = '';
}
