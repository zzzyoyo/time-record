// ============================================================
// settings.js — Settings view (AI settings + category settings)
// ============================================================

import { getAiSettings, saveAiSettings, getDefaultAiSettings } from './data.js';
import { testAiHello } from './ai.js';
import { showToast } from './utils.js';

let _enterCategories = () => {};

const apiKeyInput = () => document.getElementById('ai-api-key');
const baseURLInput = () => document.getElementById('ai-base-url');
const modelNameInput = () => document.getElementById('ai-model-name');
const profileNicknameInput = () => document.getElementById('ai-profile-nickname');
const profileOccupationInput = () => document.getElementById('ai-profile-occupation');
const profileDescriptionInput = () => document.getElementById('ai-profile-description');
const weightConcentrationInput = () => document.getElementById('weight-concentration');
const weightStabilityInput = () => document.getElementById('weight-stability');
const weightBalanceInput = () => document.getElementById('weight-balance');
const awakeHoursInput = () => document.getElementById('metric-awake-hours');
const weightTip = () => document.getElementById('ai-weight-sum-tip');

function getBlockEls(blockName) {
  const block = document.getElementById(`settings-${blockName}-block`);
  const body = document.getElementById(`settings-${blockName}-body`);
  return { block, body };
}

function readWeightInputs() {
  return {
    concentration: Number(weightConcentrationInput()?.value || 0),
    stability: Number(weightStabilityInput()?.value || 0),
    balance: Number(weightBalanceInput()?.value || 0),
  };
}

function readAwakeHoursInput() {
  const value = Number(awakeHoursInput()?.value || 0);
  if (!Number.isFinite(value)) return 16;
  return Math.max(1, Math.min(24, value));
}

function validateAwakeHoursInput() {
  const input = awakeHoursInput();
  const raw = String(input?.value || '').trim();
  const value = Number(raw);
  const ok = Number.isFinite(value) && value >= 1 && value <= 24;
  input?.classList.toggle('is-invalid', !ok);
  return { ok, value };
}

function updateWeightSumTip() {
  const tip = weightTip();
  if (!tip) return { sum: 0, ok: false };
  const weights = readWeightInputs();
  const sum = [weights.concentration, weights.stability, weights.balance]
    .reduce((acc, val) => acc + (Number.isFinite(val) ? val : 0), 0);
  const ok = sum === 100;
  tip.textContent = `当前权重总和：${sum}%`;
  tip.classList.toggle('is-invalid', !ok);
  return { sum, ok };
}

function fillForm() {
  const conf = getAiSettings();
  const profile = conf.profile || {};
  if (apiKeyInput()) apiKeyInput().value = conf.apiKey;
  if (baseURLInput()) baseURLInput().value = conf.baseURL;
  if (modelNameInput()) modelNameInput().value = conf.modelName;
  if (profileNicknameInput()) profileNicknameInput().value = profile.nickname || '';
  if (profileOccupationInput()) profileOccupationInput().value = profile.occupation || '';
  if (profileDescriptionInput()) profileDescriptionInput().value = profile.description || '';
  if (weightConcentrationInput()) weightConcentrationInput().value = String(conf.weights.concentration);
  if (weightStabilityInput()) weightStabilityInput().value = String(conf.weights.stability);
  if (weightBalanceInput()) weightBalanceInput().value = String(conf.weights.balance);
  if (awakeHoursInput()) awakeHoursInput().value = String(conf.awakeHours || 16);
  updateWeightSumTip();
}

function saveAiConnectionFromForm() {
  saveAiSettings({
    apiKey: String(apiKeyInput()?.value || '').trim(),
    baseURL: String(baseURLInput()?.value || '').trim(),
    modelName: String(modelNameInput()?.value || '').trim(),
  });
}

function saveProfileFromForm() {
  saveAiSettings({
    profile: {
      nickname: String(profileNicknameInput()?.value || '').trim(),
      occupation: String(profileOccupationInput()?.value || '').trim(),
      description: String(profileDescriptionInput()?.value || '').trim(),
    },
  });
}

function saveProfileSettingsFromForm() {
  saveProfileFromForm();
  showToast('个人信息已保存');
}

function saveMetricSettingsFromForm() {
  const weights = readWeightInputs();
  const awakeValidation = validateAwakeHoursInput();

  const { ok } = updateWeightSumTip();
  if (!ok) {
    showToast('权重总和必须等于 100%');
    return;
  }

  if (!awakeValidation.ok) {
    showToast('清醒时间必须在 1 到 24 小时之间');
    awakeHoursInput()?.focus();
    return;
  }

  const awakeHours = awakeValidation.value;

  saveAiSettings({
    awakeHours,
    weights,
  });

  showToast('指标设置已保存');
}

function resetWeights() {
  const defaults = getDefaultAiSettings();
  if (weightConcentrationInput()) weightConcentrationInput().value = String(defaults.weights.concentration);
  if (weightStabilityInput()) weightStabilityInput().value = String(defaults.weights.stability);
  if (weightBalanceInput()) weightBalanceInput().value = String(defaults.weights.balance);
  if (awakeHoursInput()) awakeHoursInput().value = String(defaults.awakeHours);
  updateWeightSumTip();
}

async function testAiConnectionFromSettings() {
  saveAiConnectionFromForm();
  try {
    const btn = document.getElementById('btn-test-ai-settings');
    if (btn) btn.disabled = true;
    const conf = getAiSettings();
    const result = await testAiHello(conf);
    const preview = String(result?.markdown || '').replace(/\s+/g, ' ').slice(0, 60);
    showToast(`连接成功：${preview || '已收到响应'}`);
  } catch (error) {
    showToast(String(error?.message || '连接测试失败'));
  } finally {
    const btn = document.getElementById('btn-test-ai-settings');
    if (btn) btn.disabled = false;
  }
}

function setBlockOpen(blockName, open) {
  const { block, body } = getBlockEls(blockName);
  const head = block?.querySelector('.settings-block-head');
  if (!block || !body || !head) return;

  block.classList.toggle('is-open', open);
  body.classList.toggle('hidden', !open);
  head.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function toggleBlock(blockName) {
  const { block } = getBlockEls(blockName);
  if (!block) return;
  const nextOpen = !block.classList.contains('is-open');
  setBlockOpen(blockName, nextOpen);

  if (blockName === 'type' && nextOpen) {
    _enterCategories();
  }
}

export function initSettings({ onEnterCategories } = {}) {
  _enterCategories = typeof onEnterCategories === 'function' ? onEnterCategories : () => {};

  document.getElementById('btn-save-metric-settings')?.addEventListener('click', saveMetricSettingsFromForm);
  document.getElementById('btn-save-profile-settings')?.addEventListener('click', saveProfileSettingsFromForm);
  document.getElementById('btn-reset-ai-weights')?.addEventListener('click', resetWeights);
  document.getElementById('btn-test-ai-settings')?.addEventListener('click', testAiConnectionFromSettings);

  [apiKeyInput(), baseURLInput(), modelNameInput()].forEach(input => {
    input?.addEventListener('change', saveAiConnectionFromForm);
    input?.addEventListener('blur', saveAiConnectionFromForm);
  });

  [profileNicknameInput(), profileOccupationInput(), profileDescriptionInput()].forEach(input => {
    input?.addEventListener('change', saveProfileFromForm);
    input?.addEventListener('blur', saveProfileFromForm);
  });

  [
    weightConcentrationInput(),
    weightStabilityInput(),
    weightBalanceInput(),
    awakeHoursInput(),
  ]
    .forEach(input => {
      input?.addEventListener('input', () => {
        updateWeightSumTip();
      });
    });

  awakeHoursInput()?.addEventListener('input', () => {
    validateAwakeHoursInput();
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
  setBlockOpen('profile', false);
  setBlockOpen('ai', false);
  setBlockOpen('metric', false);
  setBlockOpen('type', false);
  _enterCategories();
}
