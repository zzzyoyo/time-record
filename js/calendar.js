// ============================================================
// calendar.js — Monthly calendar view
// ============================================================

import { getRecords, getDatesWithRecords, getCategories } from './data.js';
import { navigateTo } from './router.js';

let _year  = new Date().getFullYear();
let _month = new Date().getMonth(); // 0-indexed

const MONTH_NAMES = ['一月','二月','三月','四月','五月','六月',
                     '七月','八月','九月','十月','十一月','十二月'];

// ── DOM refs ──────────────────────────────
const titleEl  = () => document.getElementById('cal-title');
const gridEl   = () => document.getElementById('calendar-grid');

// ── Render ────────────────────────────────
function render() {
  const title = titleEl();
  const grid  = gridEl();
  if (!title || !grid) return;

  title.textContent = `${_year} 年 ${MONTH_NAMES[_month]}`;
  grid.innerHTML = '';

  const today = new Date();
  const todayStr = dateStr(today.getFullYear(), today.getMonth(), today.getDate());

  // Collect dates with records + colors
  const datesWithRecords = new Set(getDatesWithRecords());
  const categories = getCategories();

  // First day of month (0=Sun)
  const firstDay = new Date(_year, _month, 1).getDay();
  // Total days in month
  const daysInMonth = new Date(_year, _month + 1, 0).getDate();
  // Days from previous month
  const prevMonthDays = new Date(_year, _month, 0).getDate();

  // Grid = 6 rows × 7 cols = 42 cells
  const totalCells = 42;

  for (let i = 0; i < totalCells; i++) {
    const cell = document.createElement('div');
    cell.className = 'cal-day';

    let day, month, year, isOther = false;

    if (i < firstDay) {
      // Previous month
      day  = prevMonthDays - firstDay + i + 1;
      month = _month - 1;
      year  = _year;
      if (month < 0) { month = 11; year--; }
      isOther = true;
    } else if (i >= firstDay + daysInMonth) {
      // Next month
      day  = i - firstDay - daysInMonth + 1;
      month = _month + 1;
      year  = _year;
      if (month > 11) { month = 0; year++; }
      isOther = true;
    } else {
      day   = i - firstDay + 1;
      month = _month;
      year  = _year;
    }

    const ds = dateStr(year, month, day);
    const isToday = ds === todayStr;

    cell.classList.toggle('other-month', isOther);
    cell.classList.toggle('today', isToday);

    const dayLabel = document.createElement('span');
    dayLabel.textContent = day;
    cell.appendChild(dayLabel);

    // Color dots for recorded days
    if (datesWithRecords.has(ds)) {
      cell.classList.add('has-records');

      const records = getRecords(ds).filter(r => r.endTime);
      const colorSet = new Set();
      const catColors = [];
      records.forEach(r => {
        const recCategoryIds = Array.isArray(r.categoryIds)
          ? r.categoryIds
          : (r.categoryId ? [r.categoryId] : []);
        recCategoryIds.forEach(catId => {
          const cat = categories.find(c => c.id === catId);
          if (cat && !colorSet.has(cat.color)) {
            colorSet.add(cat.color);
            catColors.push(cat.color);
          }
        });
      });

      if (!isOther && catColors.length > 0) {
        const dots = document.createElement('div');
        dots.className = 'cal-dots';
        catColors.slice(0, 4).forEach(color => {
          const dot = document.createElement('div');
          dot.className = 'cal-dot';
          dot.style.background = color;
          dots.appendChild(dot);
        });
        cell.appendChild(dots);
      }
    }

    // All dates in current month can enter day detail, even without records.
    if (!isOther) {
      cell.addEventListener('click', () => navigateTo('day', ds));
    }

    grid.appendChild(cell);
  }
}

// ── Navigation ────────────────────────────
function prevMonth() {
  _month--;
  if (_month < 0) { _month = 11; _year--; }
  render();
}

function nextMonth() {
  _month++;
  if (_month > 11) { _month = 0; _year++; }
  render();
}

// ── Init ──────────────────────────────────
export function initCalendar() {
  document.getElementById('cal-prev')?.addEventListener('click', prevMonth);
  document.getElementById('cal-next')?.addEventListener('click', nextMonth);
}

export function enterCalendar() {
  // Reset to current month when entering
  _year  = new Date().getFullYear();
  _month = new Date().getMonth();
  render();
}

// ── Utility ───────────────────────────────
function dateStr(y, m, d) {
  return `${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}
