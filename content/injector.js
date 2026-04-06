/**
 * @file Content script entry point — wires the full pipeline.
 *
 * Runs in the content-script isolated world.  Responsibilities:
 *   1. Inject page-script.js into the main page world.
 *   2. Listen for messages from the page script (postMessage).
 *   3. Wire Dispatcher → Conductor → Signal pipeline.
 *   4. Handle popup messages (chrome.runtime.onMessage).
 *   5. Load persisted weight settings from chrome.storage.
 *
 * Depends on: All other TTR modules loaded before this by manifest.json.
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ================================================================== */
  /*  Only run on TTR game pages                                         */
  /* ================================================================== */

  if (!window.location.href.includes('boardgamearena.com')) return;

  const isTTRPage = /tickettorideeurope/i.test(window.location.pathname);
  if (!isTTRPage) {
    console.log('[TTR Injector] Not a TTR Europe game page, standing by');
    return;
  }

  console.log('[TTR Injector] TTR Europe game page detected');

  /* ================================================================== */
  /*  State                                                              */
  /* ================================================================== */

  let active = true;

  /* ================================================================== */
  /*  Inject page-script.js into the page world                         */
  /* ================================================================== */

  function injectPageScript() {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('content/page-script.js');
    script.onload = () => script.remove();
    (document.head || document.documentElement).appendChild(script);
    console.log('[TTR Injector] page-script.js injected');
  }

  /* ================================================================== */
  /*  Wire up Dispatcher, Conductor, Signal                              */
  /* ================================================================== */

  const dispatcher = new TTR.Dispatcher();
  const domScraper = new TTR.DomScraper(dispatcher);
  const conductor  = new TTR.Conductor();
  const signal     = TTR.Signal;

  TTR.dispatcher = dispatcher;
  TTR.domScraper = domScraper;
  TTR.conductor  = conductor;

  /* ================================================================== */
  /*  Load persisted weights                                             */
  /* ================================================================== */

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    chrome.storage.local.get('ttrWeights', (result) => {
      if (result.ttrWeights) {
        Object.assign(TTR.Weights, result.ttrWeights);
        console.log('[TTR Injector] Loaded persisted weights');
      }
    });
  }

  /* ================================================================== */
  /*  Listen for page-script messages                                    */
  /* ================================================================== */

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (event.data?.source !== 'ttr-page-script') return;

    const { type, payload } = event.data;

    switch (type) {

      case 'ttr_game_data_init':
        if (!dispatcher.ready && payload?.gamedatas) {
          console.log('[TTR Injector] Received gamedatas, initializing pipeline');
          dispatcher.initGame(payload.gamedatas, payload.myPlayerId);

          signal.init(dispatcher, conductor);
          domScraper.attach();
          domScraper.syncWithGameState();

          if (active) {
            setTimeout(() => signal.show(), 300);
          }
        }
        break;

      case 'ttr_notification':
        if (dispatcher.ready && payload) {
          dispatcher.handleNotification(payload.type, payload.args);
        }
        break;

      default:
        break;
    }
  });

  /* ================================================================== */
  /*  Handle popup messages (chrome.runtime.onMessage)                   */
  /* ================================================================== */

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      const respond = () => ({
        active,
        gameDetected: dispatcher.ready,
        turnPhase: dispatcher.ready
          ? dispatcher.state.turnPhase
          : null,
      });

      switch (message.type) {

        case 'ttr_status':
          sendResponse(respond());
          break;

        case 'ttr_toggle':
          if (message.action === 'activate') {
            active = true;
            if (dispatcher.ready) signal.show();
          } else {
            active = false;
            signal.hide();
          }
          sendResponse(respond());
          break;

        case 'ttr_weights':
          if (message.weights) {
            Object.assign(TTR.Weights, message.weights);
            console.log('[TTR Injector] Weights updated from popup');
          }
          sendResponse({ ok: true });
          break;

        default:
          sendResponse(null);
      }

      return true;
    });
  }

  /* ================================================================== */
  /*  Reconnect handling                                                 */
  /* ================================================================== */

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && dispatcher.ready) {
      domScraper.syncWithGameState();
    }
  });

  /* ================================================================== */
  /*  Boot                                                               */
  /* ================================================================== */

  injectPageScript();

})();
