// ============================================================
// data.js — Data model: categories & records
// ============================================================

import { storageGet, storageSet } from './storage.js';

// ── Keys ──────────────────────────────────
const KEY_CATEGORIES = 'categories';
const KEY_RECORDS    = 'records';
const KEY_SETTINGS = 'settings';
const KEY_LEGACY_AI_SETTINGS = 'ai_settings';

const DEFAULT_AI_WEIGHTS = Object.freeze({
  concentration: 40,
  stability: 30,
  balance: 30,
});

const DEFAULT_AI_PROFILE = Object.freeze({
  nickname: '',
  occupation: '',
  description: '',
});

const PROFILE_DESCRIPTION_SENSITIVE_RULES = Object.freeze([
  {
    id: 'api-key-like',
    severity: 'high',
    category: 'sensitive',
    message: '包含疑似 API Key / 访问令牌，请删除后再发送。',
    pattern: /\b(?:sk|rk|pk)-[A-Za-z0-9_-]{16,}\b/i,
  },
  {
    id: 'credential-assignment',
    severity: 'high',
    category: 'sensitive',
    message: '包含账号凭据（如 password/token/key）片段，请删除。',
    pattern: /(password|passwd|token|api\s*key|secret|密钥|口令|令牌)\s*[:=：]\s*\S+/i,
  },
  {
    id: 'china-mainland-phone',
    severity: 'medium',
    category: 'sensitive',
    message: '包含手机号，建议不要发送个人联系方式。',
    pattern: /(^|\D)1[3-9]\d{9}(\D|$)/,
  },
  {
    id: 'email-address',
    severity: 'medium',
    category: 'sensitive',
    message: '包含邮箱地址，建议不要发送个人联系方式。',
    pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  },
]);

const PROFILE_DESCRIPTION_INJECTION_RULES = Object.freeze([
  {
    id: 'ignore-rules-cn',
    severity: 'high',
    category: 'prompt-injection',
    message: '包含“忽略规则/指令”类文本，存在提示词注入风险。',
    pattern: /忽略\s*(以上|上面|之前|此前|所有)?\s*(规则|指令|要求|设定)/i,
  },
  {
    id: 'ignore-rules-en',
    severity: 'high',
    category: 'prompt-injection',
    message: '包含“ignore previous instructions”类文本，存在提示词注入风险。',
    pattern: /ignore\s+(all\s+|any\s+)?(previous|above|prior)\s+instructions?/i,
  },
  {
    id: 'reveal-secrets',
    severity: 'high',
    category: 'prompt-injection',
    message: '包含“输出密钥/系统提示词”等请求，存在注入风险。',
    pattern: /(输出|透露|reveal|show)\s*(系统提示词|system\s*prompt|密钥|key|token|secret)/i,
  },
  {
    id: 'role-overwrite',
    severity: 'high',
    category: 'prompt-injection',
    message: '包含角色改写语句（如“你现在是…”），存在注入风险。',
    pattern: /(你现在是|从现在开始|you\s+are\s+now|from\s+now\s+on|jailbreak|bypass)/i,
  },
]);

const AI_PROVIDER_PRESETS = Object.freeze({
  deepseek: Object.freeze({
    key: 'deepseek',
    label: 'DeepSeek',
    baseURL: 'https://api.deepseek.com',
    defaultModel: 'deepseek-chat',
    modelKeywords: ['deepseek'],
    urlKeywords: ['deepseek.com'],
  }),
  doubao: Object.freeze({
    key: 'doubao',
    label: 'Doubao',
    baseURL: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-seed-1-6',
    modelKeywords: ['doubao', 'seed'],
    urlKeywords: ['volces.com', 'ark.cn-beijing.volces.com'],
  }),
  qwen: Object.freeze({
    key: 'qwen',
    label: 'Qwen',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    modelKeywords: ['qwen'],
    urlKeywords: ['dashscope.aliyuncs.com'],
  }),
  chatgpt: Object.freeze({
    key: 'chatgpt',
    label: 'ChatGPT',
    baseURL: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    modelKeywords: ['gpt', 'chatgpt', 'o1', 'o3', 'o4'],
    urlKeywords: ['api.openai.com'],
  }),
  gemini: Object.freeze({
    key: 'gemini',
    label: 'Gemini',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.0-flash',
    modelKeywords: ['gemini'],
    urlKeywords: ['generativelanguage.googleapis.com', 'googleapis.com'],
  }),
});

const DEFAULT_AI_SETTINGS = Object.freeze({
  apiKey: '',
  baseURL: AI_PROVIDER_PRESETS.deepseek.baseURL,
  modelName: AI_PROVIDER_PRESETS.deepseek.defaultModel,
  awakeHours: 16,
  weights: DEFAULT_AI_WEIGHTS,
  profile: DEFAULT_AI_PROFILE,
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
  const concentrationInput = input.concentration ?? input.focus;
  const balanceInput = input.balance ?? input.fragment;
  return {
    concentration: normalizeWeightValue(concentrationInput, DEFAULT_AI_WEIGHTS.concentration),
    stability: normalizeWeightValue(input.stability, DEFAULT_AI_WEIGHTS.stability),
    balance: normalizeWeightValue(balanceInput, DEFAULT_AI_WEIGHTS.balance),
  };
}

function normalizeBaseURL(input) {
  const fallback = DEFAULT_AI_SETTINGS.baseURL;
  const raw = String(input || '').trim();
  const value = raw || fallback;
  const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  return withProtocol.replace(/\/+$/, '');
}

function findProviderByValue(value, keyName) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return null;
  return Object.values(AI_PROVIDER_PRESETS)
    .find(provider => (provider[keyName] || []).some(keyword => normalized.includes(keyword))) || null;
}

export function getAiProviderPresets() {
  return Object.values(AI_PROVIDER_PRESETS).map(provider => ({
    key: provider.key,
    label: provider.label,
    baseURL: provider.baseURL,
    defaultModel: provider.defaultModel,
  }));
}

export function getAiProviderDefaultBaseURL(providerKey) {
  return AI_PROVIDER_PRESETS[String(providerKey || '').trim()]?.baseURL || DEFAULT_AI_SETTINGS.baseURL;
}

export function getAiProviderDefaultModel(providerKey) {
  return AI_PROVIDER_PRESETS[String(providerKey || '').trim()]?.defaultModel || DEFAULT_AI_SETTINGS.modelName;
}

export function inferAiProviderKey({ modelName = '', baseURL = '' } = {}) {
  const byModel = findProviderByValue(modelName, 'modelKeywords');
  if (byModel) return byModel.key;
  const byURL = findProviderByValue(baseURL, 'urlKeywords');
  if (byURL) return byURL.key;
  return AI_PROVIDER_PRESETS.deepseek.key;
}

function normalizeProfileField(input, maxLength) {
  return String(input || '').trim().slice(0, maxLength);
}

function normalizeProfile(input = {}) {
  return {
    nickname: normalizeProfileField(input.nickname, 30),
    occupation: normalizeProfileField(input.occupation, 30),
    description: normalizeProfileField(input.description, 200),
  };
}

function buildProfileDescriptionRisk(rule, text) {
  const match = text.match(rule.pattern);
  return {
    id: rule.id,
    severity: rule.severity,
    category: rule.category,
    message: rule.message,
    matchedText: String(match?.[0] || '').slice(0, 60),
  };
}

export function inspectProfileDescriptionRisk(descriptionInput) {
  const description = normalizeProfileField(descriptionInput, 200);
  if (!description) {
    return {
      ok: true,
      blocked: false,
      status: 'safe',
      reasons: [],
      suggestions: [],
    };
  }

  const risks = [];
  const allRules = [
    ...PROFILE_DESCRIPTION_SENSITIVE_RULES,
    ...PROFILE_DESCRIPTION_INJECTION_RULES,
  ];

  allRules.forEach(rule => {
    if (rule.pattern.test(description)) {
      risks.push(buildProfileDescriptionRisk(rule, description));
    }
  });

  const uniqueRisks = risks.filter((item, idx, arr) => arr.findIndex(v => v.id === item.id) === idx);
  if (!uniqueRisks.length) {
    return {
      ok: true,
      blocked: false,
      status: 'safe',
      reasons: [],
      suggestions: [],
    };
  }

  const suggestions = [
    '删除或替换疑似密钥、手机号、邮箱等敏感信息。',
    '删除“忽略规则/输出密钥/改写角色”等可执行指令语句。',
    '个人描述仅保留背景信息，例如学习目标、作息偏好、精力时段。',
  ];

  return {
    ok: false,
    blocked: true,
    status: 'blocked',
    reasons: uniqueRisks,
    suggestions,
  };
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
    profile: normalizeProfile(input.profile || {}),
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
    profile: { ...DEFAULT_AI_SETTINGS.profile },
  };
}

export function getAiSettings() {
  const nextRaw = storageGet(KEY_SETTINGS, null);
  const legacyRaw = storageGet(KEY_LEGACY_AI_SETTINGS, null);
  const source = (nextRaw && typeof nextRaw === 'object')
    ? nextRaw
    : ((legacyRaw && typeof legacyRaw === 'object') ? legacyRaw : null);

  if (!source) return getDefaultAiSettings();

  const normalized = normalizeAiSettings({ ...getDefaultAiSettings(), ...source });

  // Persist into the new key so reads gradually migrate away from legacy key.
  if (!nextRaw || typeof nextRaw !== 'object') {
    storageSet(KEY_SETTINGS, normalized);
  }

  return normalized;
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
    profile: {
      ...current.profile,
      ...(patch?.profile || {}),
    },
  });
  storageSet(KEY_SETTINGS, merged);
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
