// ============================================================
// io.js — Import / Export (JSON file backup & restore)
// ============================================================

import { storageGet, storageSet } from './storage.js';
import { showToast } from './utils.js';

// Keys to include in the export (without the tr_ prefix, matching storage.js convention)
const EXPORT_KEYS = ['categories', 'records', 'active', 'theme', 'seeded'];
const FORMAT_VERSION = 1;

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

export function importData(file) {
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);

      if (!data._version) throw new Error('文件格式不正确，缺少版本信息');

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

  document.getElementById('import-file-input')?.addEventListener('change', (e) => {
    importData(e.target.files[0]);
    e.target.value = ''; // allow re-importing the same file
  });
}
