// Понятные тексты вместо технических ошибок Chrome и Spotify.
// 90 → «2 мин», 86400 → «24 ч»
export function waitText(sec = 60) {
  const min = Math.max(1, Math.ceil(sec / 60));
  return min >= 60 ? `~${Math.ceil(min / 60)} ч` : `~${min} мин`;
}

// время окончания ограничения: «до 14:30» или «до завтра, 14:30»
export function untilText(sec) {
  const d = new Date(Date.now() + sec * 1000);
  const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return `до ${hm}`;
  const tomorrow = new Date(Date.now() + 86_400_000);
  return d.toDateString() === tomorrow.toDateString() ? `до завтра, ${hm}` : `до ${d.toLocaleDateString('ru-RU')}, ${hm}`;
}

// «после 21:38» / «завтра после 21:38» / «после 08.12.2026, 21:38» — когда можно продолжить
export function afterText(sec) {
  const d = new Date(Date.now() + sec * 1000);
  const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return `после ${hm}`;
  const tomorrow = new Date(Date.now() + 86_400_000);
  return d.toDateString() === tomorrow.toDateString() ? `завтра после ${hm}` : `после ${d.toLocaleDateString('ru-RU')}, ${hm}`;
}

export function humanError(e) {
  const m = String(e?.message || e);
  if (/did not approve|user cancel|closed/i.test(m)) return 'Вход отменён. Если Spotify показал ошибку — проверь Redirect URI (шаг 3) и Client ID.';
  if (/could not be loaded/i.test(m)) return 'Не открылась страница Spotify. Проверь интернет и Client ID.';
  if (/invalid_client|invalid client/i.test(m)) return 'Spotify не узнал Client ID. Проверь, что скопировал его целиком.';
  if (/redirect/i.test(m)) return 'Redirect URI не совпадает. Скопируй адрес из инструкции ещё раз.';
  if (/premium/i.test(m)) return 'Spotify требует Premium у владельца приложения. Без активной подписки приложения разработчиков не работают.';
  if (/not registered|developer dashboard/i.test(m) || e?.status === 403) {
    return 'Spotify не пускает этот аккаунт. Открой своё приложение на developer.spotify.com → User Management и добавь свой email. И проверь, что у владельца приложения активен Premium.';
  }
  if (/RATE_LIMITED/.test(m)) {
    // Квоты Spotify считаются по аккаунту разработчика, а не по Client ID (changelog июль 2026), новое приложение не поможет
    return `Spotify ограничил поиск для твоего аккаунта ${untilText(e.retryAfter || 60)} (${waitText(e.retryAfter)}). Смена приложения тут не поможет. Найденное сохранено, потом поиск продолжится с того же места.`;
  }
  if (/SPOTIFY_TIMEOUT/.test(m)) return 'Spotify слишком долго не отвечает. Проверь интернет и попробуй ещё раз.';
  if (/^NETWORK$/.test(m)) return 'Нет связи со Spotify. Проверь интернет и попробуй ещё раз.';
  if (/NOT_LOGGED_IN/.test(m) || e?.status === 401) return 'Сессия Spotify истекла. Войди заново.';
  if (/Receiving end does not exist|Could not establish connection/i.test(m)) return 'Страница ВК ещё не готова. Обнови её (⌘R / F5) и попробуй снова.';
  if (/Cannot access|chrome:\/\//i.test(m)) return 'На этой вкладке расширение не работает. Открой ВКонтакте.';
  return m;
}
