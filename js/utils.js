// ============================================================
// utils.js — Shared utilities (no circular deps)
// ============================================================

let _toastTimeout = null;

/**
 * Show a brief toast notification.
 */
export function showToast(msg, durationMs = 2000) {
  const el = document.getElementById('toast');
  if (!el) return;
  if (_toastTimeout) clearTimeout(_toastTimeout);
  el.textContent = msg;
  el.classList.remove('hidden');
  _toastTimeout = setTimeout(() => {
    el.classList.add('hidden');
    _toastTimeout = null;
  }, durationMs);
}

/**
 * HTML escape helper.
 */
export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
