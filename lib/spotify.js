// Работа со Spotify Web API: вход по OAuth PKCE (без секретного ключа),
// хранение токена в chrome.storage.local и запросы с учётом лимитов.

import { SPOTIFY, TRANSFER } from './config.js';

const SCOPES = SPOTIFY.scopes.join(' ');

let clientId = null;
let onWait = null; // (секунды) => void — интерфейс показывает «Spotify просит подождать»

export function setWaitHandler(fn) {
  onWait = fn;
}
let refreshing = null;
// какой путь сработал в режиме 'auto' (см. SPOTIFY.playlistItemsPath в config.js)
let playlistItemsPath = SPOTIFY.playlistItemsPath === 'auto' ? null : SPOTIFY.playlistItemsPath;

export function configure(id) {
  clientId = id || null;
}

export function redirectUri() {
  return chrome.identity.getRedirectURL(SPOTIFY.redirectPath);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Общая очередь: запросы уходят не чаще, чем раз в minRequestGapMs,
// сколько бы поисков ни шло параллельно.
let nextSlot = 0;
async function throttle() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + TRANSFER.minRequestGapMs;
  if (at > now) await sleep(at - now);
}

function fail(message, status, fatal = false) {
  const e = new Error(message);
  e.status = status;
  e.fatal = fatal;
  return e;
}

function b64url(bytes) {
  const arr = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes;
  let s = '';
  for (const b of arr) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomString(len) {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return b64url(a).slice(0, len);
}

// ---------- вход ----------

export async function login() {
  if (!clientId) throw fail('NO_CLIENT_ID', 0, true);
  const verifier = randomString(64);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = randomString(16);

  const url = new URL(SPOTIFY.authUrl);
  url.search = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SCOPES,
    state,
  });

  const redirect = await chrome.identity.launchWebAuthFlow({ url: url.href, interactive: true });
  const params = new URL(redirect).searchParams;
  if (params.get('error')) throw fail(params.get('error'), 0, true);
  if (params.get('state') !== state) throw fail('STATE_MISMATCH', 0, true);

  const token = await tokenRequest({
    grant_type: 'authorization_code',
    code: params.get('code'),
    redirect_uri: redirectUri(),
    client_id: clientId,
    code_verifier: verifier,
  });
  await saveToken(token);
}

export async function logout() {
  await chrome.storage.local.remove('token');
}

export async function isLoggedIn() {
  const { token } = await chrome.storage.local.get('token');
  return Boolean(token?.refresh || token?.access);
}

async function tokenRequest(params) {
  const r = await fetch(SPOTIFY.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw fail(j.error_description || j.error || `HTTP ${r.status}`, r.status, true);
  return j;
}

async function saveToken(t) {
  const { token: prev } = await chrome.storage.local.get('token');
  const token = {
    access: t.access_token,
    refresh: t.refresh_token || prev?.refresh,
    clientId, // токен действует только для приложения, которое его выдало
    expiresAt: Date.now() + (Number(t.expires_in || 3600) - 60) * 1000,
  };
  await chrome.storage.local.set({ token });
  return token;
}

async function accessToken(force = false) {
  const { token } = await chrome.storage.local.get('token');
  if (!token) throw fail('NOT_LOGGED_IN', 401, true);
  // Client ID сменили — токен старого приложения не используем (и его лимиты тоже)
  if (token.clientId !== clientId) {
    await logout();
    throw fail('NOT_LOGGED_IN', 401, true);
  }
  if (!force && Date.now() < token.expiresAt) return token.access;
  if (!token.refresh) throw fail('NOT_LOGGED_IN', 401, true);
  refreshing ??= tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: token.refresh,
    client_id: clientId,
  })
    .then(saveToken)
    .finally(() => { refreshing = null; });
  return (await refreshing).access;
}

// ---------- запросы ----------

export async function api(path, { method = 'GET', body, query, forceRefresh = false } = {}, attempt = 0) {
  const url = new URL(SPOTIFY.apiBase + path);
  if (query) for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);

  const token = await accessToken(forceRefresh);
  await throttle();
  // запрос не может висеть бесконечно
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TRANSFER.requestTimeoutMs);
  let r;
  try {
    r = await fetch(url, {
      method,
      signal: ctrl.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (attempt < 3) {
      await sleep(1000 * (attempt + 1));
      return api(path, { method, body, query }, attempt + 1);
    }
    throw fail(e.name === 'AbortError' ? 'SPOTIFY_TIMEOUT' : 'NETWORK', 0, true);
  } finally {
    clearTimeout(timer);
  }

  if (r.status === 429) {
    // Квота режима разработки отвечает {error:{reason:'QUOTA_EXCEEDED'}} и может не прислать Retry-After
    const reason = await r.json().then((j) => j?.error?.reason, () => undefined);
    const header = Number(r.headers.get('Retry-After'));
    const waitSec = header || (reason === 'QUOTA_EXCEEDED' ? 3600 : 2);
    // Spotify просит ждать дольше разумного — не висим, а сообщаем
    if (waitSec * 1000 > TRANSFER.maxRetryWaitMs || attempt >= 6) {
      const e = fail('RATE_LIMITED', 429, true);
      e.retryAfter = waitSec;
      e.reason = reason;
      e.clientId = clientId; // какое приложение ограничено: токен всегда от него (см. accessToken)
      throw e;
    }
    onWait?.(waitSec);
    await sleep(waitSec * 1000 + Math.random() * 500);
    onWait?.(0);
    return api(path, { method, body, query }, attempt + 1);
  }
  if (r.status >= 500 && attempt < 3) {
    await sleep(1000 * (attempt + 1));
    return api(path, { method, body, query }, attempt + 1);
  }
  if (r.status === 401 && !forceRefresh) {
    return api(path, { method, body, query, forceRefresh: true }, attempt + 1);
  }
  if (r.status === 204) return null;

  const text = await r.text();
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch { /* не JSON */ }
  if (!r.ok) {
    const msg = j?.error?.message || j?.error_description || text || `HTTP ${r.status}`;
    throw fail(msg, r.status, r.status === 401 || r.status === 403);
  }
  return j;
}

export function me() {
  return api('/me');
}

export async function searchTracks(q, limit = SPOTIFY.searchLimit) {
  const j = await api('/search', { query: { q, type: 'track', limit } });
  return j?.tracks?.items?.filter(Boolean) ?? [];
}

export async function createPlaylist(name, description, isPublic) {
  const body = { name, description, public: Boolean(isPublic) };
  const viaUser = async () => {
    const user = await me();
    return api(`/users/${encodeURIComponent(user.id)}/playlists`, { method: 'POST', body });
  };
  if (SPOTIFY.createPlaylistVia === 'user') return viaUser();
  try {
    return await api('/me/playlists', { method: 'POST', body });
  } catch (e) {
    if (SPOTIFY.createPlaylistVia === 'me' || (e.status !== 404 && e.status !== 405)) throw e;
    return viaUser();
  }
}

// Spotify переименовывает /tracks в /items; пробуем новый путь, потом старый.
export async function addToPlaylist(playlistId, uris) {
  const paths = playlistItemsPath ? [playlistItemsPath] : ['/items', '/tracks'];
  let lastErr;
  for (const p of paths) {
    try {
      const r = await api(`/playlists/${playlistId}${p}`, { method: 'POST', body: { uris } });
      playlistItemsPath = p;
      return r;
    } catch (e) {
      lastErr = e;
      if (e.status !== 404 && e.status !== 405) throw e;
    }
  }
  throw lastErr;
}

export function saveTracks(ids) {
  return api('/me/tracks', { method: 'PUT', body: { ids } });
}
