// ============================================================
// categories.js — Category management view
// ============================================================

import { getCategories, getRecords, saveCategory, deleteCategory } from './data.js';
import { showToast, escapeHtml } from './utils.js';

const PRESET_COLORS = [
  '#4A90E2', '#7C4DFF', '#FF6B6B', '#2ECC71',
  '#FF8FAB', '#F39C12', '#1ABC9C', '#E67E22',
  '#95A5A6', '#E74C3C', '#3498DB', '#9B59B6',
];
const MAX_COMMON_EVENTS = 10;
const MAX_COMMON_EVENT_LEN = 30;

let _editingId = null;  // null = new, otherwise editing existing
let _pendingDeleteId = null;

// ── DOM refs ──────────────────────────────
const listEl      = () => document.getElementById('categories-list');
const modal       = () => document.getElementById('category-modal');
const modalTitle  = () => document.getElementById('modal-title');
const nameInput   = () => document.getElementById('cat-name-input');
const colorInput  = () => document.getElementById('cat-color-input');
const colorPresets = () => document.getElementById('color-presets');
const commonEventsList = () => document.getElementById('cat-common-events-list');
const deleteModal = () => document.getElementById('delete-category-modal');
const deleteNote = () => document.getElementById('delete-category-note');

function openDeleteModal(cat) {
  _pendingDeleteId = cat?.id || null;

  let toOtherCount = 0;
  let removeOnlyCount = 0;
  const records = getRecords();
  records.forEach(rec => {
    const ids = Array.isArray(rec.categoryIds)
      ? rec.categoryIds
      : (rec.categoryId ? [rec.categoryId] : []);
    if (!ids.includes(cat?.id)) return;
    if (ids.length <= 1) {
      toOtherCount += 1;
    } else {
      removeOnlyCount += 1;
    }
  });

  const note = deleteNote();
  if (note) {
    note.textContent = `将删除「${cat?.name || ''}」。处理规则：仅有该类型的记录会改为“其他”；有多个类型的记录会只移除该类型。影响范围：${toOtherCount} 条将改为“其他”，${removeOnlyCount} 条将仅移除该类型。`;
  }
  document.body.classList.add('modal-open');
  deleteModal()?.classList.remove('hidden');
}

function closeDeleteModal() {
  _pendingDeleteId = null;
  deleteModal()?.classList.add('hidden');
  document.body.classList.remove('modal-open');
}

function executeDeletePendingCategory() {
  const id = _pendingDeleteId;
  if (!id) {
    closeDeleteModal();
    return;
  }

  const result = deleteCategory(id);
  closeDeleteModal();

  if (!result?.ok) {
    if (result?.reason === 'other-protected') {
      showToast('“其他”类型不可删除');
      return;
    }
    showToast('删除失败，请重试');
    return;
  }

  renderList();
  showToast('删除成功', 4500);
}

function makeCommonEventRow(value = '') {
  const row = document.createElement('div');
  row.className = 'common-event-editor-row';
  row.innerHTML = `
    <input type="text" class="input common-event-input" placeholder="例如：英语听力" maxlength="${MAX_COMMON_EVENT_LEN}" value="${escapeHtml(value)}" />
    <button type="button" class="cat-action-btn common-event-remove" aria-label="删除常用事件">✕</button>
  `;
  row.querySelector('.common-event-remove')?.addEventListener('click', () => {
    row.remove();
    ensureAtLeastOneCommonEventRow();
  });
  return row;
}

function ensureAtLeastOneCommonEventRow() {
  const list = commonEventsList();
  if (!list) return;
  if (list.children.length === 0) {
    list.appendChild(makeCommonEventRow(''));
  }
}

function addCommonEventRow(value = '') {
  const list = commonEventsList();
  if (!list) return;
  if (list.children.length >= MAX_COMMON_EVENTS) {
    showToast(`最多添加 ${MAX_COMMON_EVENTS} 条常用事件`);
    return;
  }
  list.appendChild(makeCommonEventRow(value));
}

function renderCommonEventRows(values = []) {
  const list = commonEventsList();
  if (!list) return;
  list.innerHTML = '';
  values.slice(0, MAX_COMMON_EVENTS).forEach(v => addCommonEventRow(v));
  ensureAtLeastOneCommonEventRow();
}

function collectCommonEvents() {
  const list = commonEventsList();
  if (!list) return [];
  const values = Array.from(list.querySelectorAll('.common-event-input'))
    .map(input => input.value.trim())
    .filter(Boolean);
  return [...new Set(values)];
}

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
    const isOther = String(cat.name || '').trim() === '其他';
    const item = document.createElement('div');
    item.className = 'cat-item';
    item.innerHTML = `
      <div class="cat-item-dot" style="background:${cat.color}"></div>
      <span class="cat-item-name">${escapeHtml(cat.name)}</span>
      <div class="cat-item-actions">
        <button class="cat-action-btn edit-btn" data-id="${cat.id}" aria-label="编辑">✎</button>
        ${isOther
          ? '<button class="cat-action-btn del-btn is-disabled" type="button" aria-label="不可删除" title="“其他”类型不可删除" disabled>✕</button>'
          : `<button class="cat-action-btn del-btn" data-id="${cat.id}" aria-label="删除">✕</button>`}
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
  renderCommonEventRows(cat?.commonEvents || []);

  const initColor = cat ? cat.color : PRESET_COLORS[0];
  colorInput().value = initColor;
  renderColorPresets(initColor);

  document.body.classList.add('modal-open');
  modal().classList.remove('hidden');
  setTimeout(() => nameInput().focus(), 50);
}

function closeModal() {
  modal().classList.add('hidden');
  document.body.classList.remove('modal-open');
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
  const commonEvents = collectCommonEvents();

  const cat = { name, color, commonEvents };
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

  if (String(cat.name || '').trim() === '其他') {
    showToast('“其他”类型不可删除');
    return;
  }
  openDeleteModal(cat);
}

// ── Init ──────────────────────────────────
export function initCategories() {
  // Add category button
  document.getElementById('btn-add-category')?.addEventListener('click', () => openModal(null));

  // Modal close via backdrop
  modal()?.querySelector('.modal-backdrop')?.addEventListener('click', closeModal);
  deleteModal()?.querySelector('.modal-backdrop')?.addEventListener('click', closeDeleteModal);

  // Cancel
  document.getElementById('btn-cancel-category')?.addEventListener('click', closeModal);
  document.getElementById('btn-delete-category-cancel')?.addEventListener('click', closeDeleteModal);
  document.getElementById('btn-delete-category-confirm')?.addEventListener('click', executeDeletePendingCategory);

  // Save
  document.getElementById('btn-save-category')?.addEventListener('click', saveFromModal);
  document.getElementById('btn-add-common-event')?.addEventListener('click', () => addCommonEventRow(''));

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


