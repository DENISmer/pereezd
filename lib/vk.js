// Связь панели со вкладкой ВК: какая вкладка открыта, подключить сборщик,
// запустить и остановить сбор.
import { MSG, isVkUrl, isVkMusicUrl } from './config.js';

export async function activeTab() {
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t;
}

// 'music' — страница с музыкой, 'vk' — другая страница ВК, 'other' — не ВК
export function pageKind(url) {
  if (isVkMusicUrl(url)) return 'music';
  if (isVkUrl(url)) return 'vk';
  return 'other';
}

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: MSG.ping });
  } catch {
    // вкладку открыли до установки расширения — подключаем сборщик вручную
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  }
}

// onProgress({ count, scope }) вызывается по мере сбора.
// Возвращает { tracks, scope: 'modal'|'page', reason?: 'no-rows', stopped }.
export async function collectTracks(tabId, onProgress) {
  const listener = (msg) => { if (msg?.type === MSG.progress) onProgress?.(msg); };
  chrome.runtime.onMessage.addListener(listener);
  try {
    await ensureContentScript(tabId);
    const res = await chrome.tabs.sendMessage(tabId, { type: MSG.collect });
    if (!res?.ok) throw new Error(res?.error || 'Не удалось собрать треки');
    return res;
  } finally {
    chrome.runtime.onMessage.removeListener?.(listener);
  }
}

// Есть ли на вкладке открытое окно плейлиста с треками (без подключения сборщика)
export async function probe(tabId) {
  try {
    return await chrome.tabs.sendMessage(tabId, { type: MSG.ping });
  } catch {
    return null;
  }
}

export function stopCollecting(tabId) {
  return chrome.tabs.sendMessage(tabId, { type: MSG.stop }).catch(() => {});
}
