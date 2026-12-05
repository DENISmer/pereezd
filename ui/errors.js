// Понятные тексты вместо технических ошибок Chrome и Spotify.
export function humanError(e) {
  const m = String(e?.message || e);
  if (/did not approve|user cancel|closed/i.test(m)) return 'Вход отменён. Если Spotify показал ошибку — проверь Redirect URI (шаг 3) и Client ID.';
  if (/could not be loaded/i.test(m)) return 'Не открылась страница Spotify. Проверь интернет и Client ID.';
  if (/invalid_client|invalid client/i.test(m)) return 'Spotify не узнал Client ID. Проверь, что скопировал его целиком.';
  if (/redirect/i.test(m)) return 'Redirect URI не совпадает. Скопируй адрес из инструкции ещё раз.';
  if (/not registered|developer dashboard/i.test(m) || e?.status === 403) {
    return 'Spotify не пускает этот аккаунт. Открой своё приложение на developer.spotify.com → User Management и добавь свой email.';
  }
  if (/NOT_LOGGED_IN/.test(m) || e?.status === 401) return 'Сессия Spotify истекла. Войди заново.';
  if (/Receiving end does not exist|Could not establish connection/i.test(m)) return 'Страница ВК ещё не готова. Обнови её (⌘R / F5) и попробуй снова.';
  if (/Cannot access|chrome:\/\//i.test(m)) return 'На этой вкладке расширение не работает. Открой ВКонтакте.';
  return m;
}
