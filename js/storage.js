// ============================================================
// storage.js — localStorage read/write helpers
// ============================================================

const PREFIX = 'tr_';

export function storageGet(key, defaultValue = null) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return defaultValue;
    return JSON.parse(raw);
  } catch {
    return defaultValue;
  }
}

export function storageSet(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch (e) {
    console.error('[storage] write failed:', e);
  }
}

export function storageRemove(key) {
  localStorage.removeItem(PREFIX + key);
}
