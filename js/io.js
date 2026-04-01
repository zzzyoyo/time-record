// ============================================================
// io.js — Import / Export (JSON file backup & restore)
// ============================================================

import { storageGet, storageSet } from './storage.js';
import { showToast } from './utils.js';

// Keys to include in the export (without the tr_ prefix, matching storage.js convention)
const AI_REPORT_CACHE_KEY = 'ai_report_cache_v1';
const AI_REPORT_CACHE_LIMIT = 30;
const EXPORT_KEYS = ['categories', 'records', 'active', 'theme', 'seeded', 'settings', AI_REPORT_CACHE_KEY];
const FORMAT_VERSION = 1;
let _pendingImportFile = null;
let _pendingImportMode = null;

function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function normalizeCommonEvents(input) {
  if (!Array.isArray(input)) return [];
  return [...new Set(input
    .map(item => String(item || '').trim())
    .filter(Boolean))];
}

function normalizeCategory(category) {
  if (!category || typeof category !== 'object') return null;
  const name = String(category.name || '').trim();
  if (!name) return null;
  return {
    ...category,
    name,
    id: String(category.id || genId()),
    commonEvents: normalizeCommonEvents(category.commonEvents),
  };
}

function categoryNameKey(name) {
  return String(name || '').trim().toLowerCase();
}

function toDateStr(timestamp) {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function normalizeRecordForMerge(record, categoryIdMap) {
  if (!record || typeof record !== 'object') return null;

  const id = String(record.id || genId());
  const rawIds = Array.isArray(record.categoryIds)
    ? record.categoryIds
    : (record.categoryId ? [record.categoryId] : []);
  const categoryIds = [...new Set(rawIds
    .map(cid => String(cid || '').trim())
    .filter(Boolean)
    .map(cid => categoryIdMap.get(cid) || cid))];

  const startTime = Number(record.startTime);
  const next = {
    ...record,
    id,
    categoryIds,
    detail: String(record.detail || '').trim(),
  };

  delete next.categoryId;

  if (!next.date && Number.isFinite(startTime)) {
    next.date = toDateStr(startTime);
  }

  return next;
}

function normalizeCacheMap(input) {
  if (!input || typeof input !== 'object') return {};
  const next = {};
  Object.keys(input).forEach(key => {
    const item = input[key];
    if (!item || typeof item !== 'object') return;
    const markdown = String(item.markdown || '').trim();
    if (!markdown) return;
    next[key] = {
      markdown,
      updatedAt: Number(item.updatedAt || 0),
    };
  });
  return next;
}

function mergeCacheMap(localMap, importMap) {
  const merged = { ...localMap };

  Object.keys(importMap).forEach(key => {
    const localItem = merged[key];
    const importItem = importMap[key];
    if (!localItem || Number(importItem.updatedAt || 0) >= Number(localItem.updatedAt || 0)) {
      merged[key] = importItem;
    }
  });

  const keys = Object.keys(merged);
  if (keys.length > AI_REPORT_CACHE_LIMIT) {
    keys
      .map(key => ({ key, updatedAt: Number(merged[key]?.updatedAt || 0) }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(AI_REPORT_CACHE_LIMIT)
      .forEach(item => {
        delete merged[item.key];
      });
  }

  return merged;
}

function mergeImportData(data) {
  const localCategoriesRaw = storageGet('categories', []);
  const localRecordsRaw = storageGet('records', []);

  const localCategories = Array.isArray(localCategoriesRaw)
    ? localCategoriesRaw.map(normalizeCategory).filter(Boolean)
    : [];
  const localRecords = Array.isArray(localRecordsRaw) ? localRecordsRaw : [];
  const importCategories = Array.isArray(data.categories)
    ? data.categories.map(normalizeCategory).filter(Boolean)
    : [];
  const importRecords = Array.isArray(data.records) ? data.records : [];

  const categoryIdMap = new Map();
  const localByName = new Map();
  localCategories.forEach(cat => {
    localByName.set(categoryNameKey(cat.name), cat);
  });

  let mergedCategoriesAdded = 0;
  importCategories.forEach(impCat => {
    const key = categoryNameKey(impCat.name);
    const localCat = localByName.get(key);

    if (localCat) {
      categoryIdMap.set(impCat.id, localCat.id);
      localCat.commonEvents = [...new Set([
        ...normalizeCommonEvents(localCat.commonEvents),
        ...normalizeCommonEvents(impCat.commonEvents),
      ])];
      return;
    }

    localCategories.push(impCat);
    localByName.set(key, impCat);
    categoryIdMap.set(impCat.id, impCat.id);
    mergedCategoriesAdded += 1;
  });

  const recordIdSet = new Set(localRecords
    .map(rec => rec && rec.id)
    .filter(Boolean)
    .map(id => String(id)));

  const mergedRecords = [...localRecords];
  let mergedRecordsAdded = 0;

  importRecords.forEach(rec => {
    const normalized = normalizeRecordForMerge(rec, categoryIdMap);
    if (!normalized) return;
    if (recordIdSet.has(normalized.id)) return;
    mergedRecords.push(normalized);
    recordIdSet.add(normalized.id);
    mergedRecordsAdded += 1;
  });

  storageSet('categories', localCategories);
  storageSet('records', mergedRecords);

  let settingsUpdated = false;
  if (data.settings && typeof data.settings === 'object') {
    storageSet('settings', data.settings);
    settingsUpdated = true;
  }

  const localCacheMap = normalizeCacheMap(storageGet(AI_REPORT_CACHE_KEY, {}));
  const importCacheMap = normalizeCacheMap(data[AI_REPORT_CACHE_KEY]);
  const mergedCacheMap = mergeCacheMap(localCacheMap, importCacheMap);
  const cacheUpdated = Object.keys(mergedCacheMap).length > 0 && Object.keys(importCacheMap).length > 0;
  if (Object.keys(mergedCacheMap).length > 0 || Object.keys(importCacheMap).length > 0) {
    storageSet(AI_REPORT_CACHE_KEY, mergedCacheMap);
  }

  return {
    mergedCategoriesAdded,
    mergedRecordsAdded,
    settingsUpdated,
    cacheUpdated,
  };
}

function openImportModeModal() {
  const modal = document.getElementById('import-mode-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
}

function closeImportModeModal() {
  const modal = document.getElementById('import-mode-modal');
  if (!modal) return;
  modal.classList.add('hidden');
}

function openImportConfirmModal(mode) {
  const modal = document.getElementById('import-confirm-modal');
  const title = document.getElementById('import-confirm-title');
  const note = document.getElementById('import-confirm-note');
  const okBtn = document.getElementById('btn-import-confirm-ok');
  if (!modal || !title || !note || !okBtn) return;

  if (mode === 'merge') {
    title.textContent = '确认合并导入';
    note.textContent = '将保留当前类型与记录并执行合并；文件中的设置与缓存会同步更新到本地。';
    okBtn.textContent = '确认合并';
  } else {
    title.textContent = '确认覆盖导入';
    note.textContent = '当前本地数据（含设置与缓存）将被文件内容替换，此操作不可撤销。';
    okBtn.textContent = '确认覆盖';
  }

  _pendingImportMode = mode === 'merge' ? 'merge' : 'overwrite';
  modal.classList.remove('hidden');
}

function closeImportConfirmModal() {
  const modal = document.getElementById('import-confirm-modal');
  if (!modal) return;
  modal.classList.add('hidden');
}

// ── Export ────────────────────────────────

export function exportData() {
  const payload = { _version: FORMAT_VERSION, _exportedAt: new Date().toISOString() };
  EXPORT_KEYS.forEach(k => {
    payload[k] = storageGet(k, null);
  });

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `time-record-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('数据已导出 ✓');
}

// ── Import ────────────────────────────────

export function importData(file, options = {}) {
  if (!file) return;

  const mode = options.mode === 'merge' ? 'merge' : 'overwrite';

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);

      if (!data._version) throw new Error('文件格式不正确，缺少版本信息');

      if (mode === 'merge') {
        const result = mergeImportData(data);
        const mergedCount = (result?.mergedCategoriesAdded || 0) + (result?.mergedRecordsAdded || 0);
        const detail = [];
        detail.push(`新增 ${result.mergedCategoriesAdded} 个类型`);
        detail.push(`新增 ${result.mergedRecordsAdded} 条记录`);
        if (result?.settingsUpdated) detail.push('设置已更新');
        if (result?.cacheUpdated) detail.push('缓存已更新');

        if (mergedCount === 0 && !result?.settingsUpdated && !result?.cacheUpdated) {
          showToast('合并完成：没有新增或更新的数据');
        } else {
          showToast(`合并成功：${detail.join('，')}`);
        }
        setTimeout(() => location.reload(), 1400);
        return;
      }

      let restored = 0;
      EXPORT_KEYS.forEach(k => {
        if (data[k] !== undefined && data[k] !== null) {
          storageSet(k, data[k]);
          restored++;
        }
      });

      if (restored === 0) throw new Error('文件中没有可恢复的数据');

      showToast('导入成功，即将刷新…');
      setTimeout(() => location.reload(), 1400);
    } catch (err) {
      showToast('导入失败：' + err.message);
    }
  };

  reader.onerror = () => showToast('文件读取失败，请重试');
  reader.readAsText(file);
}

// ── Init ──────────────────────────────────

export function initIO() {
  document.getElementById('btn-export')?.addEventListener('click', exportData);

  document.getElementById('btn-import-trigger')?.addEventListener('click', () => {
    document.getElementById('import-file-input')?.click();
  });

  document.getElementById('btn-import-cancel')?.addEventListener('click', () => {
    _pendingImportFile = null;
    _pendingImportMode = null;
    closeImportModeModal();
    closeImportConfirmModal();
  });

  document.getElementById('btn-import-overwrite')?.addEventListener('click', () => {
    const file = _pendingImportFile;
    if (!file) return;
    closeImportModeModal();
    openImportConfirmModal('overwrite');
  });

  document.getElementById('btn-import-merge')?.addEventListener('click', () => {
    const file = _pendingImportFile;
    if (!file) return;
    closeImportModeModal();
    openImportConfirmModal('merge');
  });

  document.getElementById('btn-import-confirm-cancel')?.addEventListener('click', () => {
    _pendingImportMode = null;
    closeImportConfirmModal();
    if (_pendingImportFile) openImportModeModal();
  });

  document.getElementById('btn-import-confirm-ok')?.addEventListener('click', () => {
    const file = _pendingImportFile;
    const mode = _pendingImportMode;
    if (!file || !mode) return;

    _pendingImportFile = null;
    _pendingImportMode = null;
    closeImportConfirmModal();
    importData(file, { mode });
  });

  document.querySelector('#import-mode-modal .modal-backdrop')?.addEventListener('click', () => {
    _pendingImportFile = null;
    _pendingImportMode = null;
    closeImportModeModal();
    closeImportConfirmModal();
  });

  document.querySelector('#import-confirm-modal .modal-backdrop')?.addEventListener('click', () => {
    _pendingImportMode = null;
    closeImportConfirmModal();
    if (_pendingImportFile) openImportModeModal();
  });

  document.getElementById('import-file-input')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0] || null;
    if (!file) {
      e.target.value = '';
      return;
    }

    _pendingImportFile = file;
    openImportModeModal();
    e.target.value = ''; // allow re-importing the same file
  });
}
