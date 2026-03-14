// ============================================================
// categories.js — Category management view
// ============================================================

import { getCategories, saveCategory, deleteCategory } from './data.js';
import { showToast, escapeHtml } from './utils.js';

const PRESET_COLORS = [
  '#4A90E2', '#7C4DFF', '#FF6B6B', '#2ECC71',
  '#FF8FAB', '#F39C12', '#1ABC9C', '#E67E22',
  '#95A5A6', '#E74C3C', '#3498DB', '#9B59B6',
];

let _editingId = null;  // null = new, otherwise editing existing

// ── DOM refs ──────────────────────────────
const listEl      = () => document.getElementById('categories-list');
const modal       = () => document.getElementById('category-modal');
const modalTitle  = () => document.getElementById('modal-title');
const nameInput   = () => document.getElementById('cat-name-input');
const colorInput  = () => document.getElementById('cat-color-input');
const colorPresets = () => document.getElementById('color-presets');

// ── Render list ───────────────────────────
function renderList() {
  const el = listEl();
  if (!el) return;
  const cats = getCategories();
  el.innerHTML = '';

  if (cats.length === 0) {
    el.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:30px 0;font-size:0.9rem">还没有类型，点击右上角 ＋ 添加</p>';
    return;
  }

  cats.forEach(cat => {
    const item = document.createElement('div');
    item.className = 'cat-item';
    item.innerHTML = `
      <div class="cat-item-dot" style="background:${cat.color}"></div>
      <span class="cat-item-name">${escapeHtml(cat.name)}</span>
      <div class="cat-item-actions">
        <button class="cat-action-btn edit-btn" data-id="${cat.id}" aria-label="编辑">✎</button>
        <button class="cat-action-btn del-btn" data-id="${cat.id}" aria-label="删除">✕</button>
      </div>
    `;
    el.appendChild(item);
  });

  // Bind edit buttons
  el.querySelectorAll('.edit-btn').forEach(btn => {
    btn.addEventListener('click', () => openModal(btn.dataset.id));
  });

  // Bind delete buttons
  el.querySelectorAll('.del-btn').forEach(btn => {
    btn.addEventListener('click', () => confirmDelete(btn.dataset.id));
  });
}

// ── Modal ─────────────────────────────────
function renderColorPresets(currentColor) {
  const el = colorPresets();
  if (!el) return;
  el.innerHTML = '';
  PRESET_COLORS.forEach(c => {
    const dot = document.createElement('button');
    dot.className = 'preset-dot' + (c.toLowerCase() === currentColor.toLowerCase() ? ' active' : '');
    dot.style.background = c;
    dot.setAttribute('aria-label', c);
    dot.addEventListener('click', () => {
      colorInput().value = c;
      // Update active state
      el.querySelectorAll('.preset-dot').forEach(d => d.classList.remove('active'));
      dot.classList.add('active');
    });
    el.appendChild(dot);
  });
}

function openModal(editId = null) {
  _editingId = editId;
  const cats = getCategories();
  const cat = editId ? cats.find(c => c.id === editId) : null;

  modalTitle().textContent = cat ? '编辑类型' : '新增类型';
  nameInput().value = cat ? cat.name : '';

  const initColor = cat ? cat.color : PRESET_COLORS[0];
  colorInput().value = initColor;
  renderColorPresets(initColor);

  modal().classList.remove('hidden');
  setTimeout(() => nameInput().focus(), 50);
}

function closeModal() {
  modal().classList.add('hidden');
  _editingId = null;
}

function saveFromModal() {
  const name = nameInput().value.trim();
  if (!name) {
    showToast('请输入类型名称');
    nameInput().focus();
    return;
  }
  const color = colorInput().value || PRESET_COLORS[0];

  const cat = { name, color };
  if (_editingId) cat.id = _editingId;

  saveCategory(cat);
  closeModal();
  renderList();
  showToast(_editingId ? '已更新' : '类型已添加');
}

function confirmDelete(id) {
  const cats = getCategories();
  const cat = cats.find(c => c.id === id);
  if (!cat) return;

  // Simple confirm via native dialog (best UX for mobile)
  if (!confirm(`删除「${cat.name}」？相关历史记录不受影响。`)) return;
  deleteCategory(id);
  renderList();
  showToast('已删除');
}

// ── Init ──────────────────────────────────
export function initCategories() {
  // Add category button
  document.getElementById('btn-add-category')?.addEventListener('click', () => openModal(null));

  // Modal close via backdrop
  document.querySelector('.modal-backdrop')?.addEventListener('click', closeModal);

  // Cancel
  document.getElementById('btn-cancel-category')?.addEventListener('click', closeModal);

  // Save
  document.getElementById('btn-save-category')?.addEventListener('click', saveFromModal);

  // Sync color picker <-> presets
  colorInput()?.addEventListener('input', () => {
    const val = colorInput().value;
    colorPresets()?.querySelectorAll('.preset-dot').forEach(d => {
      d.classList.toggle('active', d.style.background.toLowerCase() === val.toLowerCase());
    });
  });

  // Allow Enter key in name input
  nameInput()?.addEventListener('keydown', e => {
    if (e.key === 'Enter') saveFromModal();
  });
}

export function enterCategories() {
  renderList();
}


