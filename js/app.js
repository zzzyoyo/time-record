// ============================================================
// app.js — Application entry point
// ============================================================

import { storageGet, storageSet } from './storage.js';
import { saveCategory } from './data.js';
import { resumeIfActive, formatElapsed, getActiveEvent } from './timer.js';
import { initRouter, onViewEnter, navigateTo } from './router.js';
import { initHome, enterHome, renderTodayRecords } from './home.js';
import { initCategories, enterCategories } from './categories.js';
import { initSettings, enterSettings } from './settings.js';
import { initCalendar, enterCalendar } from './calendar.js';
import { initDay, enterDay } from './day.js';
import { initStats, enterStats } from './stats.js';
import { initIO } from './io.js';

// ── Default categories ────────────────────
const DEFAULT_CATEGORIES = [
  { name: '学习',   color: '#4A90E2', commonEvents: [] },
  { name: '工作',   color: '#7C4DFF', commonEvents: [] },
  { name: '娱乐',   color: '#FF6B6B', commonEvents: [] },
  { name: '运动',   color: '#2ECC71', commonEvents: [] },
  { name: '亲密关系', color: '#FF8FAB', commonEvents: [] },
  { name: '其他',   color: '#95A5A6', commonEvents: [] },
];

function seedDefaultCategories() {
  if (!storageGet('seeded', false)) {
    DEFAULT_CATEGORIES.forEach(cat => saveCategory(cat));
    storageSet('seeded', true);
  }
}

// ── Theme ─────────────────────────────────
function applyTheme(theme) {
  document.body.classList.toggle('theme-dark',  theme === 'dark');
  document.body.classList.toggle('theme-light', theme === 'light');
}

function initTheme() {
  const saved = storageGet('theme', 'dark');
  applyTheme(saved);

  document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
    const current = document.body.classList.contains('theme-dark') ? 'dark' : 'light';
    const next    = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    storageSet('theme', next);
  });
}

// ── Active-event recovery (on page reload) ─
function recoverActiveEvent() {
  const active = getActiveEvent();
  if (!active) return;

  // Silently resume ticking; the DOM will be populated when enterHome runs
  resumeIfActive(
    (elapsed) => {
      const el = document.getElementById('active-timer');
      if (el) el.textContent = formatElapsed(elapsed);
    },
    (_record) => {
      renderTodayRecords();
    }
  );
}

// ── Init ──────────────────────────────────
function init() {
  seedDefaultCategories();
  initTheme();

  // Wire up routing
  initRouter();

  onViewEnter('home',       () => enterHome());
  onViewEnter('calendar',   () => enterCalendar());
  onViewEnter('day',        (ds) => enterDay(ds));
  onViewEnter('settings',   () => enterSettings());
  onViewEnter('stats',      () => enterStats());

  // Init module event bindings
  initHome();
  initCategories();
  initSettings({ onEnterCategories: enterCategories });
  initCalendar();
  initDay();
  initStats();
  initIO();

  // Recover any in-progress event from previous session
  recoverActiveEvent();

  // Boot into home
  navigateTo('home');
}

document.addEventListener('DOMContentLoaded', init);
