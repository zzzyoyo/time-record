// ============================================================
// settings.js — Settings view (AI settings + category settings)
// ============================================================

import { getAiSettings, saveAiSettings, getDefaultAiSettings } from './data.js';
import { showToast } from './utils.js';

let _enterCategories = () => {};

const apiKeyInput = () => document.getElementById('ai-api-key');
const modelNameInput = () => document.getElementById('ai-model-name');
const weightRoiInput = () => document.getElementById('weight-roi');
const weightFocusInput = () => document.getElementById('weight-focus');
const weightFragmentInput = () => document.getElementById('weight-fragment');
const weightStabilityInput = () => document.getElementById('weight-stability');
const weightTip = () => document.getElementById('ai-weight-sum-tip');
const aiBlock = () => document.getElementById('settings-ai-block');
const typeBlock = () => document.getElementById('settings-type-block');
const aiBody = () => document.getElementById('settings-ai-body');
const typeBody = () => document.getElementById('settings-type-body');

function readWeightInputs() {
  return {
    roi: Number(weightRoiInput()?.value || 0),
    focus: Number(weightFocusInput()?.value || 0),
    fragment: Number(weightFragmentInput()?.value || 0),
    stability: Number(weightStabilityInput()?.value || 0),
  };
}

function updateWeightSumTip() {
  const tip = weightTip();
  if (!tip) return { sum: 0, ok: false };
  const weights = readWeightInputs();
  const sum = [weights.roi, weights.focus, weights.fragment, weights.stability]
    .reduce((acc, val) => acc + (Number.isFinite(val) ? val : 0), 0);
  const ok = sum === 100;
  tip.textContent = `当前权重总和：${sum}%`;
  tip.classList.toggle('is-invalid', !ok);
  return { sum, ok };
}

function fillForm() {
  const conf = getAiSettings();
  if (apiKeyInput()) apiKeyInput().value = conf.apiKey;
  if (modelNameInput()) modelNameInput().value = conf.modelName;
  if (weightRoiInput()) weightRoiInput().value = String(conf.weights.roi);
  if (weightFocusInput()) weightFocusInput().value = String(conf.weights.focus);
  if (weightFragmentInput()) weightFragmentInput().value = String(conf.weights.fragment);
  if (weightStabilityInput()) weightStabilityInput().value = String(conf.weights.stability);
  updateWeightSumTip();
}

function saveSettingsFromForm() {
  const modelName = String(modelNameInput()?.value || '').trim();
  const apiKey = String(apiKeyInput()?.value || '').trim();
  const weights = readWeightInputs();

  const { ok } = updateWeightSumTip();
  if (!ok) {
    showToast('权重总和必须等于 100%');
    return;
  }

  saveAiSettings({
    apiKey,
    modelName,
    weights,
  });

  showToast('AI 设置已保存');
}

function resetWeights() {
  const defaults = getDefaultAiSettings();
  if (weightRoiInput()) weightRoiInput().value = String(defaults.weights.roi);
  if (weightFocusInput()) weightFocusInput().value = String(defaults.weights.focus);
  if (weightFragmentInput()) weightFragmentInput().value = String(defaults.weights.fragment);
  if (weightStabilityInput()) weightStabilityInput().value = String(defaults.weights.stability);
  updateWeightSumTip();
}

function setBlockOpen(blockName, open) {
  const isAi = blockName === 'ai';
  const block = isAi ? aiBlock() : typeBlock();
  const body = isAi ? aiBody() : typeBody();
  const head = block?.querySelector('.settings-block-head');
  if (!block || !body || !head) return;

  block.classList.toggle('is-open', open);
  body.classList.toggle('hidden', !open);
  head.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function toggleBlock(blockName) {
  const isAi = blockName === 'ai';
  const block = isAi ? aiBlock() : typeBlock();
  if (!block) return;
  const nextOpen = !block.classList.contains('is-open');
  setBlockOpen(blockName, nextOpen);

  if (blockName === 'type' && nextOpen) {
    _enterCategories();
  }
}

export function initSettings({ onEnterCategories } = {}) {
  _enterCategories = typeof onEnterCategories === 'function' ? onEnterCategories : () => {};

  document.getElementById('btn-save-ai-settings')?.addEventListener('click', saveSettingsFromForm);
  document.getElementById('btn-reset-ai-weights')?.addEventListener('click', resetWeights);

  [weightRoiInput(), weightFocusInput(), weightFragmentInput(), weightStabilityInput()]
    .forEach(input => {
      input?.addEventListener('input', updateWeightSumTip);
    });

  document.querySelectorAll('.settings-block-head[data-settings-block]').forEach(btn => {
    btn.addEventListener('click', () => {
      const blockName = btn.getAttribute('data-settings-block');
      if (!blockName) return;
      toggleBlock(blockName);
    });
  });
}

export function enterSettings() {
  fillForm();
  setBlockOpen('ai', true);
  setBlockOpen('type', false);
  _enterCategories();
}
