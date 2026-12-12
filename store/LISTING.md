# Карточка в Chrome Web Store

Тексты и ответы для формы в [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole). Картинки лежат рядом в этой папке, ZIP собирается командой `npm run pack` (→ `dist/`).

## Вкладка «Store listing»

**Название** (берётся из manifest.json): Переезд: VK → Spotify

**Краткое описание** (до 132 символов, из manifest.json):
> Переносит твои аудиозаписи и плейлисты из ВКонтакте в Spotify. Без серверов: всё работает в твоём браузере.

**Подробное описание:**

```
«Переезд» переносит музыку из ВКонтакте в Spotify: аудиозаписи, плейлисты и альбомы.

Как это работает
1. Открой в ВК «Музыку», плейлист или альбом и нажми на иконку расширения — справа откроется панель.
2. «Собрать треки»: расширение само пролистает список и соберёт «Исполнитель — Название».
3. «Найти в Spotify»: для каждого трека ищется лучшее совпадение с учётом транслита, feat., ремиксов, live-версий и длительности.
4. Проверь результат и добавь треки в новый плейлист или в «Любимые треки».

Что важно
• Без серверов. Всё работает в твоём браузере, данные уходят только в Spotify.
• Без пароля от ВК. Треки читаются со страницы, на которой ты уже вошёл.
• Честное сопоставление: «нашлось», «под вопросом» и «нет». Перед добавлением можно всё проверить.
• Большие коллекции. Если Spotify ограничит число запросов, найденное сохранится: его можно добавить сразу, а поиск потом продолжится с того же места в тот же плейлист.
• Не нашлось? Список ненайденного можно скачать в CSV.
• Нет Spotify? Список можно просто скопировать или скачать.
• Музыку не скачивает: переносятся только названия, в Spotify добавляются его собственные версии.

Подключение Spotify
Один раз, около двух минут: расширение по шагам поможет создать своё бесплатное приложение на developer.spotify.com и вставить Client ID. Так чужие запросы не расходуют твои лимиты Spotify. Нужен Spotify Premium: без него Spotify не запускает приложения разработчиков.

Бесплатно, без рекламы, с открытым кодом: github.com/DENISmer/pereezd
Поддержать автора: boosty.to/mrdenisg/donate

Расширение не связано с VK и Spotify и не одобрено ими.
```

**Категория:** Инструменты (Tools)
**Язык:** русский

**Картинки:**
- Значок 128×128 — `icons/icon128.png`
- Скриншоты 1280×800 — `screenshot-1-collect.png` … `screenshot-4-done.png` (в этом порядке)
- Малая промо-плитка 440×280 — `promo-440x280.png`

**Сайт:** https://github.com/DENISmer/pereezd
**Поддержка:** https://github.com/DENISmer/pereezd/issues

## Вкладка «Privacy practices»

**Single purpose (единственное назначение):**
> Перенос списка треков пользователя из ВКонтакте в его библиотеку Spotify.

**Обоснование разрешений:**

| Разрешение | Зачем |
|---|---|
| `sidePanel` | Интерфейс расширения — боковая панель рядом со страницей ВК. |
| `storage` | Хранить локально настройки (Spotify Client ID), токен входа, собранный список треков и результаты поиска. |
| `identity` | Вход в Spotify через официальное окно авторизации (OAuth PKCE, `chrome.identity.launchWebAuthFlow`). |
| `scripting` | Подключить сборщик треков к уже открытой вкладке ВК, если она была открыта до установки расширения. |
| Хосты `vk.com`, `m.vk.com`, `vk.ru`, `m.vk.ru` | Прочитать список треков на странице музыки, которую пользователь открыл сам, по нажатию кнопки «Собрать треки». |
| Хосты `accounts.spotify.com`, `api.spotify.com` | Вход в Spotify, поиск треков и добавление их в плейлист или «Любимые треки» пользователя. |

**Remote code:** No, I am not using remote code. (Весь код в пакете, внешние скрипты не загружаются.)

**Data usage — отметить:**
- ☑ Authentication information — токен Spotify, хранится только локально.
- ☑ Website content — список треков со страницы ВК.

Остальные категории не отмечать.

**Подтвердить все три пункта:**
- ☑ I do not sell or transfer user data to third parties, outside of the approved use cases
- ☑ I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- ☑ I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** https://github.com/DENISmer/pereezd/blob/main/PRIVACY.md

## Вкладка «Distribution»

- **Visibility:** Public (или Unlisted, если сначала хочешь проверить по ссылке)
- **Regions:** все

## Примечание для проверяющих (Test instructions)

```
The extension works on vk.com music pages and requires the user's own Spotify Developer app (Client ID).
To test without a VK account: open the side panel, choose "Пока без Spotify" to see the UI.
Full flow: create a free app at developer.spotify.com, add the Redirect URI shown in the extension, paste the Client ID, sign in, open https://vk.com/audio (logged in), click "Собрать треки", then "Найти в Spotify".
No data is sent anywhere except the Spotify Web API.
```
