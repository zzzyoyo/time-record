// ============================================================
// router.js — Simple view switcher
// ============================================================

let _currentView = 'home';
const _viewCallbacks = {}; // { viewId: enterFn }

/**
 * Register a callback to run each time a view becomes active.
 */
export function onViewEnter(viewId, fn) {
  _viewCallbacks[viewId] = fn;
}

/**
 * Navigate to a view.
 * @param {string} viewId  - 'home' | 'calendar' | 'day' | 'categories'
 * @param {*}      payload - optional data passed to the enter callback
 */
export function navigateTo(viewId, payload = null) {
  // hide current
  const prev = document.getElementById(`view-${_currentView}`);
  if (prev) prev.classList.remove('active');

  // update nav items
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.view === viewId);
  });

  // show new view (some views like 'day' have no nav item)
  const next = document.getElementById(`view-${viewId}`);
  if (next) next.classList.add('active');

  _currentView = viewId;

  // fire enter callback
  if (_viewCallbacks[viewId]) _viewCallbacks[viewId](payload);
}

export function getCurrentView() {
  return _currentView;
}

/**
 * Bind bottom nav tabs.
 */
export function initRouter() {
  document.querySelectorAll('.nav-item').forEach(el => {
    el.addEventListener('click', () => navigateTo(el.dataset.view));
  });
}
