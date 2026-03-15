// ============================================================
// home.js — Home view: idle state & active state
// ============================================================

import { getCategories, getRecords } from './data.js';
import { getActiveEvent, startEvent, stopEvent, resumeIfActive, formatElapsed, formatDuration } from './timer.js';
import { showToast, escapeHtml } from './utils.js';

let _selectedCategoryIds = [];

// ── DOM refs ──────────────────────────────
const idlePanel    = () => document.getElementById('idle-panel');
const activePanel  = () => document.getElementById('active-panel');
const categoryGrid = () => document.getElementById('category-grid');
const eventDetail  = () => document.getElementById('event-detail');
const homeCommonEvents = () => document.getElementById('home-common-events');
const homeCommonEventsList = () => document.getElementById('home-common-events-list');
const btnStart     = () => document.getElementById('btn-start');
const btnStop      = () => document.getElementById('btn-stop');
const activeDot    = () => document.getElementById('active-dot');
const activeCatName = () => document.getElementById('active-category-name');
const activeDetailEl = () => document.getElementById('active-detail');
const activeTimer  = () => document.getElementById('active-timer');
const todayList    = () => document.getElementById('today-records-list');
const todayEmpty   = () => document.getElementById('today-empty');

// ── Helpers ──────────────────────────────
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function formatTime(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}

function normalizeCommonEvents(input) {
  if (!Array.isArray(input)) return [];
  return [...new Set(input
    .map(item => String(item || '').trim())
    .filter(Boolean))];
}

function hideHomeCommonEventSuggestions() {
  const wrap = homeCommonEvents();
  const list = homeCommonEventsList();
  if (!wrap || !list) return;
  wrap.classList.add('hidden');
  list.innerHTML = '';
}

function renderHomeCommonEventSuggestions() {
  const wrap = homeCommonEvents();
  const list = homeCommonEventsList();
  if (!wrap || !list) return;

  if (_selectedCategoryIds.length !== 1) {
    hideHomeCommonEventSuggestions();
    return;
  }

  const selected = getCategories().find(cat => cat.id === _selectedCategoryIds[0]);
  const events = normalizeCommonEvents(selected?.commonEvents);
  if (events.length === 0) {
    hideHomeCommonEventSuggestions();
    return;
  }

  list.innerHTML = '';
  events.forEach(text => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'common-event-chip';
    chip.textContent = text;
    chip.setAttribute('aria-label', `选择常用事件：${text}`);
    chip.addEventListener('mousedown', (e) => e.preventDefault());
    chip.addEventListener('click', () => {
      const input = eventDetail();
      if (!input) return;
      input.value = text;
      input.focus();
    });
    list.appendChild(chip);
  });

  wrap.classList.remove('hidden');
}

// ── Render category grid ───────────────────
function renderCategoryGrid() {
  const grid = categoryGrid();
  if (!grid) return;
  const cats = getCategories();
  grid.innerHTML = '';

  if (cats.length === 0) {
    grid.innerHTML = '<p style="color:var(--text-muted);font-size:0.85rem;grid-column:1/-1;text-align:center;padding:10px 0">尚无类型，请先前往「类型」页添加</p>';
    return;
  }

  cats.forEach(cat => {
    const btn = document.createElement('button');
    btn.className = 'cat-btn' + (_selectedCategoryIds.includes(cat.id) ? ' selected' : '');
    btn.style.setProperty('--cat-color', cat.color);
    btn.dataset.id = cat.id;
    btn.innerHTML = `<span class="dot"></span><span class="cat-label">${escapeHtml(cat.name)}</span>`;
    btn.addEventListener('click', () => toggleCategory(cat.id));
    grid.appendChild(btn);
  });
}

function toggleCategory(id) {
  if (_selectedCategoryIds.includes(id)) {
    _selectedCategoryIds = _selectedCategoryIds.filter(catId => catId !== id);
  } else {
    _selectedCategoryIds = [..._selectedCategoryIds, id];
  }
  renderCategoryGrid();
  updateStartBtn();

  if (document.activeElement === eventDetail()) {
    renderHomeCommonEventSuggestions();
  } else {
    hideHomeCommonEventSuggestions();
  }
}

function updateStartBtn() {
  const btn = btnStart();
  if (btn) btn.disabled = _selectedCategoryIds.length === 0;
}

// ── Today's records ────────────────────────
export function renderTodayRecords() {
  const list = todayList();
  const empty = todayEmpty();
  if (!list) return;

  const cats = getCategories();
  const records = getRecords(todayStr())
    .filter(r => r.endTime)
    .sort((a, b) => b.startTime - a.startTime)
    .slice(0, 8);

  list.innerHTML = '';

  if (records.length === 0) {
    if (empty) empty.classList.remove('hidden');
    return;
  }

  if (empty) empty.classList.add('hidden');

  records.forEach(rec => {
    const recCategoryIds = Array.isArray(rec.categoryIds)
      ? rec.categoryIds
      : (rec.categoryId ? [rec.categoryId] : []);
    const recCats = recCategoryIds
      .map(catId => cats.find(c => c.id === catId))
      .filter(Boolean);
    const color = recCats[0]?.color || '#888';
    const catName = recCats.length > 0 ? recCats.map(c => c.name).join(' / ') : '未知';
    const dur = formatDuration(rec.endTime - rec.startTime);

    const item = document.createElement('div');
    item.className = 'record-item';
    item.style.setProperty('--item-color', color);
    item.innerHTML = `
      <div class="rec-info">
        <div class="rec-cat">${escapeHtml(catName)}</div>
        <div class="rec-detail">${rec.detail ? escapeHtml(rec.detail) : '—'}</div>
      </div>
      <div class="rec-time">${formatTime(rec.startTime)}<br>${dur}</div>
    `;
    list.appendChild(item);
  });
}

// ── Active / Idle state ────────────────────
function showActiveState(active, cats) {
  const activeCategoryIds = Array.isArray(active.categoryIds)
    ? active.categoryIds
    : (active.categoryId ? [active.categoryId] : []);
  const activeCats = activeCategoryIds
    .map(catId => cats.find(c => c.id === catId))
    .filter(Boolean);
  const color = activeCats[0]?.color || '#888';

  idlePanel().classList.add('hidden');
  activePanel().classList.remove('hidden');

  activeDot().style.background = color;
  activeCatName().textContent = activeCats.length > 0 ? activeCats.map(c => c.name).join(' / ') : '';
  activeDetailEl().textContent = active.detail || '';

  // Immediately sync elapsed time
  const elapsed = Math.floor((Date.now() - active.startTime) / 1000);
  activeTimer().textContent = formatElapsed(elapsed);
}

function showIdleState() {
  activePanel().classList.add('hidden');
  idlePanel().classList.remove('hidden');
  _selectedCategoryIds = [];
  eventDetail().value = '';
  hideHomeCommonEventSuggestions();
  renderCategoryGrid();
  updateStartBtn();
}

// ── Event handlers ─────────────────────────
function onTick(elapsed) {
  const el = activeTimer();
  if (el) el.textContent = formatElapsed(elapsed);
}

function onStop(record) {
  const dur = record
    ? formatDuration(record.totalDurationMs ?? (record.endTime - record.startTime))
    : '';
  showIdleState();
  renderTodayRecords();
  if (dur) showToast(`已记录 ${dur}`);
}

// ── Init ───────────────────────────────────
export function initHome() {
  // Start button
  btnStart()?.addEventListener('click', () => {
    if (_selectedCategoryIds.length === 0) return;
    const detail = eventDetail()?.value.trim() || '';
    const cats = getCategories();

    startEvent(_selectedCategoryIds, detail, onTick, onStop);
    hideHomeCommonEventSuggestions();

    const selectedNames = _selectedCategoryIds
      .map(catId => cats.find(c => c.id === catId)?.name)
      .filter(Boolean)
      .join(' / ');
    showActiveState(getActiveEvent(), cats);
    showToast(`开始记录：${selectedNames}`);
  });

  // Stop button
  btnStop()?.addEventListener('click', () => {
    stopEvent(); // onStop callback fires automatically
  });

  eventDetail()?.addEventListener('focus', () => {
    renderHomeCommonEventSuggestions();
  });

  eventDetail()?.addEventListener('blur', () => {
    setTimeout(() => {
      if (document.activeElement !== eventDetail()) {
        hideHomeCommonEventSuggestions();
      }
    }, 60);
  });
}

// ── Enter view ─────────────────────────────
export function enterHome() {
  const cats = getCategories();
  const active = getActiveEvent();

  if (active) {
    showActiveState(active, cats);
    // resume ticking (in case navigated away and back)
    resumeIfActive(onTick, onStop);
  } else {
    showIdleState();
    renderTodayRecords();
  }
}


