// ============================================================
// data.js — Data model: categories & records
// ============================================================

import { storageGet, storageSet } from './storage.js';

// ── Keys ──────────────────────────────────
const KEY_CATEGORIES = 'categories';
const KEY_RECORDS    = 'records';
const KEY_AI_SETTINGS = 'ai_settings';

const DEFAULT_AI_WEIGHTS = Object.freeze({
  focus: 35,
  fragment: 30,
  stability: 35,
});

const DEFAULT_PERSONALITY_THRESHOLDS = Object.freeze({
  deepAvgSessionMinutes: 45,
  deepLongRatioPercent: 25,
  deepMaxSwitchesPerDay: 6,
  fragmentedMaxSessionMinutes: 25,
  fragmentedShortRatioPercent: 40,
  fragmentedMinSwitchesPerDay: 15,
  drivenTopCategoryPercent: 60,
  explorerMinCategoryCount: 4,
  explorerMinBalancePercent: 65,
});

const DEFAULT_AI_SETTINGS = Object.freeze({
  apiKey: '',
  baseURL: 'https://api.deepseek.com',
  modelName: 'deepseek-chat',
  awakeHours: 16,
  weights: DEFAULT_AI_WEIGHTS,
  personalityThresholds: DEFAULT_PERSONALITY_THRESHOLDS,
});

// ── ID generator ──────────────────────────
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// ── Helpers ───────────────────────────────
function toDateStr(timestamp) {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function normalizeCategoryIds(input, fallbackCategoryId = null) {
  const raw = Array.isArray(input)
    ? input
    : (input ? [input] : (fallbackCategoryId ? [fallbackCategoryId] : []));
  return [...new Set(raw.filter(Boolean).map(String))];
}

function normalizeCommonEvents(input) {
  if (!Array.isArray(input)) return [];
  return [...new Set(input
    .map(item => String(item || '').trim())
    .filter(Boolean))];
}

function normalizeCategory(category) {
  if (!category || typeof category !== 'object') return category;
  return {
    ...category,
    commonEvents: normalizeCommonEvents(category.commonEvents),
  };
}

function normalizeWeightValue(input, fallback) {
  const num = Number(input);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function normalizeWeights(input = {}) {
  return {
    focus: normalizeWeightValue(input.focus, DEFAULT_AI_WEIGHTS.focus),
    fragment: normalizeWeightValue(input.fragment, DEFAULT_AI_WEIGHTS.fragment),
    stability: normalizeWeightValue(input.stability, DEFAULT_AI_WEIGHTS.stability),
  };
}

function normalizeRangeValue(input, fallback, min, max, digits = 0) {
  const num = Number(input);
  if (!Number.isFinite(num)) return fallback;
  const safe = Math.max(min, Math.min(max, num));
  if (digits <= 0) return Math.round(safe);
  return Number(safe.toFixed(digits));
}

function normalizePersonalityThresholds(input = {}) {
  return {
    deepAvgSessionMinutes: normalizeRangeValue(input.deepAvgSessionMinutes, DEFAULT_PERSONALITY_THRESHOLDS.deepAvgSessionMinutes, 5, 240),
    deepLongRatioPercent: normalizeRangeValue(input.deepLongRatioPercent, DEFAULT_PERSONALITY_THRESHOLDS.deepLongRatioPercent, 0, 100),
    deepMaxSwitchesPerDay: normalizeRangeValue(input.deepMaxSwitchesPerDay, DEFAULT_PERSONALITY_THRESHOLDS.deepMaxSwitchesPerDay, 0, 80),
    fragmentedMaxSessionMinutes: normalizeRangeValue(input.fragmentedMaxSessionMinutes, DEFAULT_PERSONALITY_THRESHOLDS.fragmentedMaxSessionMinutes, 5, 180),
    fragmentedShortRatioPercent: normalizeRangeValue(input.fragmentedShortRatioPercent, DEFAULT_PERSONALITY_THRESHOLDS.fragmentedShortRatioPercent, 0, 100),
    fragmentedMinSwitchesPerDay: normalizeRangeValue(input.fragmentedMinSwitchesPerDay, DEFAULT_PERSONALITY_THRESHOLDS.fragmentedMinSwitchesPerDay, 0, 80),
    drivenTopCategoryPercent: normalizeRangeValue(input.drivenTopCategoryPercent, DEFAULT_PERSONALITY_THRESHOLDS.drivenTopCategoryPercent, 0, 100),
    explorerMinCategoryCount: normalizeRangeValue(input.explorerMinCategoryCount, DEFAULT_PERSONALITY_THRESHOLDS.explorerMinCategoryCount, 1, 20),
    explorerMinBalancePercent: normalizeRangeValue(input.explorerMinBalancePercent, DEFAULT_PERSONALITY_THRESHOLDS.explorerMinBalancePercent, 0, 100),
  };
}

function normalizeBaseURL(input) {
  const fallback = DEFAULT_AI_SETTINGS.baseURL;
  const raw = String(input || '').trim();
  const value = raw || fallback;
  const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  return withProtocol.replace(/\/+$/, '');
}

function normalizeAiSettings(input = {}) {
  const awakeRaw = Number(input.awakeHours);
  const awakeHours = Number.isFinite(awakeRaw) ? Math.max(1, Math.min(24, awakeRaw)) : DEFAULT_AI_SETTINGS.awakeHours;
  return {
    apiKey: String(input.apiKey || '').trim(),
    baseURL: normalizeBaseURL(input.baseURL),
    modelName: String(input.modelName || '').trim(),
    awakeHours: Number(awakeHours.toFixed(1)),
    weights: normalizeWeights(input.weights || {}),
    personalityThresholds: normalizePersonalityThresholds(input.personalityThresholds || {}),
  };
}

function isOtherCategoryName(name) {
  return String(name || '').trim() === '其他';
}

function normalizeRecord(record) {
  if (!record || typeof record !== 'object') return record;
  const categoryIds = normalizeCategoryIds(record.categoryIds, record.categoryId);
  return {
    ...record,
    categoryIds,
  };
}

function normalizeTimestamp(input) {
  const value = Number(input);
  return Number.isFinite(value) ? Math.floor(value) : null;
}

function isWithinDateScope(timestamp, dateScope) {
  if (!dateScope) return true;
  return toDateStr(timestamp) === dateScope;
}

function validateTimeRange(startTime, endTime, dateScope = null) {
  const start = normalizeTimestamp(startTime);
  const end = normalizeTimestamp(endTime);
  if (start === null || end === null) return null;
  if (end <= start) return null;
  if (!isWithinDateScope(start, dateScope) || !isWithinDateScope(end, dateScope)) return null;
  return { startTime: start, endTime: end };
}

// ════════════════════════════════════════════
// CATEGORIES
// ════════════════════════════════════════════

export function getCategories() {
  return storageGet(KEY_CATEGORIES, []).map(normalizeCategory);
}

export function getCategoryById(id) {
  return getCategories().find(c => c.id === id) || null;
}

/**
 * Save (add or update) a category.
 * If cat.id is falsy, a new id is assigned.
 */
export function saveCategory(cat) {
  const list = storageGet(KEY_CATEGORIES, []).map(normalizeCategory);
  const nextCat = normalizeCategory(cat || {});

  if (!nextCat.id) {
    nextCat.id = genId();
    nextCat.createdAt = Date.now();
    list.push(nextCat);
  } else {
    const idx = list.findIndex(c => c.id === nextCat.id);
    if (idx >= 0) {
      list[idx] = normalizeCategory({ ...list[idx], ...nextCat });
    } else {
      list.push(nextCat);
    }
  }

  storageSet(KEY_CATEGORIES, list);
  return nextCat;
}

export function deleteCategory(id) {
  const categories = getCategories();
  const target = categories.find(c => c.id === id);
  if (!target) {
    return { ok: false, reason: 'not-found' };
  }

  if (isOtherCategoryName(target.name)) {
    return { ok: false, reason: 'other-protected' };
  }

  const nextCategories = categories.filter(c => c.id !== id);
  let otherCategory = nextCategories.find(c => isOtherCategoryName(c.name));
  let createdOther = false;

  if (!otherCategory) {
    otherCategory = normalizeCategory({
      id: genId(),
      name: '其他',
      color: '#95A5A6',
      createdAt: Date.now(),
      commonEvents: [],
    });
    nextCategories.push(otherCategory);
    createdOther = true;
  }

  const records = storageGet(KEY_RECORDS, []).map(normalizeRecord);
  let reassignedToOtherCount = 0;
  let removedFromMultiCount = 0;

  const nextRecords = records.map(rec => {
    const ids = normalizeCategoryIds(rec.categoryIds, rec.categoryId);
    if (!ids.includes(id)) return rec;

    if (ids.length <= 1) {
      reassignedToOtherCount += 1;
      return {
        ...rec,
        categoryIds: [otherCategory.id],
      };
    }

    removedFromMultiCount += 1;
    return {
      ...rec,
      categoryIds: ids.filter(cid => cid !== id),
    };
  });

  storageSet(KEY_CATEGORIES, nextCategories);
  storageSet(KEY_RECORDS, nextRecords);

  return {
    ok: true,
    deletedCategoryName: target.name,
    reassignedToOtherCount,
    removedFromMultiCount,
    createdOther,
  };
}

// ════════════════════════════════════════════
// AI SETTINGS
// ════════════════════════════════════════════

export function getDefaultAiSettings() {
  return {
    apiKey: DEFAULT_AI_SETTINGS.apiKey,
    baseURL: DEFAULT_AI_SETTINGS.baseURL,
    modelName: DEFAULT_AI_SETTINGS.modelName,
    awakeHours: DEFAULT_AI_SETTINGS.awakeHours,
    weights: { ...DEFAULT_AI_SETTINGS.weights },
    personalityThresholds: { ...DEFAULT_AI_SETTINGS.personalityThresholds },
  };
}

export function getAiSettings() {
  const raw = storageGet(KEY_AI_SETTINGS, null);
  if (!raw || typeof raw !== 'object') return getDefaultAiSettings();
  return normalizeAiSettings({ ...getDefaultAiSettings(), ...raw });
}

export function saveAiSettings(patch) {
  const current = getAiSettings();
  const merged = normalizeAiSettings({
    ...current,
    ...(patch || {}),
    weights: {
      ...current.weights,
      ...(patch?.weights || {}),
    },
    personalityThresholds: {
      ...current.personalityThresholds,
      ...(patch?.personalityThresholds || {}),
    },
  });
  storageSet(KEY_AI_SETTINGS, merged);
  return merged;
}

export function isAiSummaryConfigured() {
  const conf = getAiSettings();
  return conf.apiKey.length > 0 && conf.modelName.length > 0 && conf.baseURL.length > 0;
}

// ════════════════════════════════════════════
// RECORDS
// ════════════════════════════════════════════

export function getRecords(dateStr = null) {
  const all = storageGet(KEY_RECORDS, []).map(normalizeRecord);
  if (!dateStr) return all;
  return all.filter(r => r.date === dateStr);
}

/** Returns all unique dates (YYYY-MM-DD) that have at least one record */
export function getDatesWithRecords() {
  const all = storageGet(KEY_RECORDS, []);
  return [...new Set(all.map(r => r.date))];
}

/**
 * Create a new in-progress record (endTime = null).
 * Returns the new record.
 */
export function createRecord({ categoryIds, categoryId, detail, startTime }) {
  const normalizedCategoryIds = normalizeCategoryIds(categoryIds, categoryId);
  const record = {
    id: genId(),
    categoryIds: normalizedCategoryIds,
    detail: (detail || '').trim(),
    startTime,
    endTime: null,
    date: toDateStr(startTime),
  };
  const list = storageGet(KEY_RECORDS, []);
  list.push(record);
  storageSet(KEY_RECORDS, list);
  return record;
}

/**
 * Finish an in-progress record by setting its endTime.
 */
export function finishRecord(id, endTime) {
  const list = storageGet(KEY_RECORDS, []).map(normalizeRecord);
  const idx = list.findIndex(r => r.id === id);
  if (idx >= 0) {
    const current = list[idx];

    if (!current || endTime <= current.startTime) return null;

    const startDate = toDateStr(current.startTime);
    const endDate = toDateStr(endTime);

    // Same day: update in place
    if (startDate === endDate) {
      list[idx].endTime = endTime;
      storageSet(KEY_RECORDS, list);
      return list[idx];
    }

    // Cross-day: split into multiple finished records by date boundary
    const segments = [];
    let segStart = current.startTime;
    let isFirst = true;

    while (segStart < endTime) {
      const d = new Date(segStart);
      const nextDayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
      const segEnd = Math.min(endTime, nextDayStart);

      segments.push({
        ...current,
        id: isFirst ? current.id : genId(),
        startTime: segStart,
        endTime: segEnd,
        date: toDateStr(segStart),
      });

      segStart = segEnd;
      isFirst = false;
    }

    list.splice(idx, 1, ...segments);
    storageSet(KEY_RECORDS, list);
    return segments[0] || null;
  }
  return null;
}

/**
 * Create a finished record in one step.
 */
export function createFinishedRecord({ categoryIds, categoryId, detail, startTime, endTime, dateScope = null }) {
  const normalizedCategoryIds = normalizeCategoryIds(categoryIds, categoryId);
  if (normalizedCategoryIds.length === 0) return null;

  const validRange = validateTimeRange(startTime, endTime, dateScope);
  if (!validRange) return null;

  const record = {
    id: genId(),
    categoryIds: normalizedCategoryIds,
    detail: (detail || '').trim(),
    startTime: validRange.startTime,
    endTime: validRange.endTime,
    date: toDateStr(validRange.startTime),
  };

  const list = storageGet(KEY_RECORDS, []);
  list.push(record);
  storageSet(KEY_RECORDS, list);
  return record;
}

/**
 * Update an existing record.
 */
export function updateRecord(id, { categoryIds, detail, startTime, endTime, dateScope = null }) {
  const list = storageGet(KEY_RECORDS, []).map(normalizeRecord);
  const idx = list.findIndex(r => r.id === id);
  if (idx < 0) return null;

  const current = list[idx];
  const nextCategoryIds = normalizeCategoryIds(categoryIds, null);
  const hasStartUpdate = startTime !== undefined;
  const hasEndUpdate = endTime !== undefined;

  let nextStartTime = current.startTime;
  let nextEndTime = current.endTime;

  if (hasStartUpdate || hasEndUpdate) {
    nextStartTime = hasStartUpdate ? startTime : current.startTime;
    nextEndTime = hasEndUpdate ? endTime : current.endTime;

    if (nextEndTime !== null) {
      const validRange = validateTimeRange(nextStartTime, nextEndTime, dateScope);
      if (!validRange) return null;
      nextStartTime = validRange.startTime;
      nextEndTime = validRange.endTime;
    } else {
      const normalizedStart = normalizeTimestamp(nextStartTime);
      if (normalizedStart === null || !isWithinDateScope(normalizedStart, dateScope)) return null;
      nextStartTime = normalizedStart;
    }
  }

  const next = {
    ...current,
    categoryIds: nextCategoryIds.length > 0 ? nextCategoryIds : current.categoryIds,
    detail: typeof detail === 'string' ? detail.trim() : current.detail,
    startTime: nextStartTime,
    endTime: nextEndTime,
    date: toDateStr(nextStartTime),
  };

  list[idx] = next;
  storageSet(KEY_RECORDS, list);
  return next;
}

export function deleteRecord(id) {
  const list = storageGet(KEY_RECORDS, []).filter(r => r.id !== id);
  storageSet(KEY_RECORDS, list);
}
