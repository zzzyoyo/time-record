// ============================================================
// timer.js — Active event state & live stopwatch
// ============================================================

import { storageGet, storageSet, storageRemove } from './storage.js';
import { createRecord, finishRecord } from './data.js';

const KEY_ACTIVE = 'active';

let _tickInterval = null;
let _onTickCallback = null;   // called every second with elapsed seconds
let _onStopCallback = null;   // called when event stops

// ── Persist / restore ──────────────────────
export function getActiveEvent() {
  const active = storageGet(KEY_ACTIVE, null);
  if (!active) return null;
  const categoryIds = Array.isArray(active.categoryIds)
    ? [...new Set(active.categoryIds.filter(Boolean).map(String))]
    : (active.categoryId ? [String(active.categoryId)] : []);
  return { ...active, categoryIds };
}

function saveActive(active) {
  storageSet(KEY_ACTIVE, active);
}

function clearActive() {
  storageRemove(KEY_ACTIVE);
}

// ── Stopwatch ──────────────────────────────
function startTicking(startTime) {
  stopTicking();
  _tickInterval = setInterval(() => {
    const elapsed = Math.floor((Date.now() - startTime) / 1000);
    if (_onTickCallback) _onTickCallback(elapsed);
  }, 1000);
}

function stopTicking() {
  if (_tickInterval) {
    clearInterval(_tickInterval);
    _tickInterval = null;
  }
}

// ── Public API ─────────────────────────────

/**
 * Start tracking a new event.
 * @param {string[]} categoryIds
 * @param {string} detail
 * @param {function} onTick  - called each second with (elapsedSeconds)
 * @param {function} onStop  - called when the event is stopped
 */
export function startEvent(categoryIds, detail, onTick, onStop) {
  // Guard: don't allow double-start
  if (getActiveEvent()) return;

  const normalizedCategoryIds = [...new Set((Array.isArray(categoryIds) ? categoryIds : []).filter(Boolean).map(String))];
  if (normalizedCategoryIds.length === 0) return;

  const startTime = Date.now();
  const record = createRecord({ categoryIds: normalizedCategoryIds, detail, startTime });

  const active = { recordId: record.id, categoryIds: normalizedCategoryIds, detail, startTime };
  saveActive(active);

  _onTickCallback = onTick;
  _onStopCallback = onStop;
  startTicking(startTime);
}

/**
 * Stop the current event, persist endTime.
 * Returns the finished record.
 */
export function stopEvent() {
  const active = getActiveEvent();
  if (!active) return null;

  stopTicking();
  clearActive();

  const endTime = Date.now();
  const record = finishRecord(active.recordId, endTime);
  const stopped = record ? { ...record, totalDurationMs: endTime - active.startTime } : null;

  if (_onStopCallback) _onStopCallback(stopped);
  _onTickCallback = null;
  _onStopCallback = null;

  return stopped;
}

/**
 * Resume ticking after a page reload if there's an active event in storage.
 * @param {function} onTick
 * @param {function} onStop
 */
export function resumeIfActive(onTick, onStop) {
  const active = getActiveEvent();
  if (!active) return false;

  _onTickCallback = onTick;
  _onStopCallback = onStop;
  startTicking(active.startTime);
  return true;
}

// ── Formatting ─────────────────────────────
export function formatElapsed(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h, m, s].map(n => String(n).padStart(2, '0')).join(':');
}

export function formatDuration(ms) {
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 60) return `${totalMin} 分钟`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`;
}
