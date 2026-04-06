/**
 * @file Extension popup: activation toggle, status, weight sliders.
 *
 * Communicates with the content script via chrome.tabs.sendMessage.
 * Persists weight preferences to chrome.storage.local.
 */
(function () {
  'use strict';

  /* ================================================================== */
  /*  DOM references                                                     */
  /* ================================================================== */

  const statusDot    = document.getElementById('statusDot');
  const statusText   = document.getElementById('statusText');
  const gameDetected = document.getElementById('gameDetected');
  const turnPhase    = document.getElementById('turnPhase');
  const toggleBtn    = document.getElementById('toggleBtn');
  const weightsEl    = document.getElementById('weightsContainer');
  const resetBtn     = document.getElementById('resetWeights');

  let isActive = false;

  /* ================================================================== */
  /*  Weight definitions (must match TTR.Weights keys)                   */
  /* ================================================================== */

  const WEIGHT_DEFS = [
    { key: 'TICKET_PROGRESS',  label: 'Ticket Progress', default: 10 },
    { key: 'ROUTE_URGENCY',    label: 'Route Urgency',   default: 8 },
    { key: 'BLOCKING_THREAT',  label: 'Blocking Threat',  default: 7 },
    { key: 'TEMPO',            label: 'Tempo',            default: 6 },
    { key: 'POINT_EFFICIENCY', label: 'Point Efficiency', default: 5 },
    { key: 'CARD_EFFICIENCY',  label: 'Card Efficiency',  default: 4 },
    { key: 'STATION_VALUE',    label: 'Station Value',    default: 4 },
    { key: 'LONGEST_ROUTE',    label: 'Longest Route',    default: 3 },
  ];

  /* ================================================================== */
  /*  Content script messaging                                           */
  /* ================================================================== */

  async function sendToContentScript(message) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return null;
    try {
      return await chrome.tabs.sendMessage(tab.id, message);
    } catch (_) {
      return null;
    }
  }

  /* ================================================================== */
  /*  UI updates                                                         */
  /* ================================================================== */

  function updateUI(active, gameFound, phase) {
    isActive = active;
    statusDot.className    = `status-dot ${active ? 'active' : 'inactive'}`;
    statusText.textContent = active ? 'Active' : 'Inactive';
    gameDetected.textContent = gameFound ? 'Yes' : 'No';
    toggleBtn.textContent  = active ? 'Deactivate Assistant' : 'Activate Assistant';
    toggleBtn.className    = `toggle-btn ${active ? 'deactivate' : 'activate'}`;
    turnPhase.textContent  = phase || '—';
  }

  /* ================================================================== */
  /*  Weight sliders                                                     */
  /* ================================================================== */

  function buildWeightSliders(currentWeights) {
    weightsEl.innerHTML = '';

    for (const def of WEIGHT_DEFS) {
      const val = currentWeights[def.key] ?? def.default;
      const row = document.createElement('div');
      row.className = 'weight-row';
      row.innerHTML = `
        <span class="weight-label">${def.label}</span>
        <input class="weight-slider" type="range" min="0" max="15" step="0.5"
               value="${val}" data-key="${def.key}">
        <span class="weight-value">${val}</span>
      `;
      weightsEl.appendChild(row);

      const slider = row.querySelector('.weight-slider');
      const display = row.querySelector('.weight-value');

      slider.addEventListener('input', () => {
        display.textContent = slider.value;
      });

      slider.addEventListener('change', () => {
        const weights = collectWeights();
        chrome.storage.local.set({ ttrWeights: weights });
        sendToContentScript({ type: 'ttr_weights', weights });
      });
    }
  }

  function collectWeights() {
    const weights = {};
    for (const slider of weightsEl.querySelectorAll('.weight-slider')) {
      weights[slider.dataset.key] = parseFloat(slider.value);
    }
    return weights;
  }

  resetBtn.addEventListener('click', () => {
    const defaults = {};
    for (const def of WEIGHT_DEFS) defaults[def.key] = def.default;
    chrome.storage.local.set({ ttrWeights: defaults });
    buildWeightSliders(defaults);
    sendToContentScript({ type: 'ttr_weights', weights: defaults });
  });

  /* ================================================================== */
  /*  Toggle button                                                      */
  /* ================================================================== */

  toggleBtn.addEventListener('click', async () => {
    const action   = isActive ? 'deactivate' : 'activate';
    const response = await sendToContentScript({ type: 'ttr_toggle', action });
    if (response) {
      updateUI(response.active, response.gameDetected, response.turnPhase);
    }
  });

  /* ================================================================== */
  /*  Init                                                               */
  /* ================================================================== */

  (async function init() {
    const response = await sendToContentScript({ type: 'ttr_status' });
    updateUI(
      response?.active ?? false,
      response?.gameDetected ?? false,
      response?.turnPhase ?? null,
    );

    const stored = await chrome.storage.local.get('ttrWeights');
    const weights = stored.ttrWeights || {};
    const merged = {};
    for (const def of WEIGHT_DEFS) {
      merged[def.key] = weights[def.key] ?? def.default;
    }
    buildWeightSliders(merged);
  })();

})();
