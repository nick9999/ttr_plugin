/**
 * @file Injected into the BGA page's main world (not content-script world).
 *
 * Has direct access to BGA's `gameui` object, the notification queue,
 * and the game's gamedatas.  Communicates with the content script via
 * window.postMessage.
 *
 * Message protocol (page → content script):
 *   { source: 'ttr-page-script', type: 'ttr_game_data_init', payload }
 *   { source: 'ttr-page-script', type: 'ttr_notification',   payload }
 *
 * Message protocol (content script → page):
 *   { source: 'ttr-content-script', type: 'ttr_state_request' }
 *
 * Depends on: nothing (standalone, runs in page world)
 */
(function () {
  'use strict';

  const MSG_SOURCE = 'ttr-page-script';
  const POLL_INTERVAL_MS = 500;
  const MAX_POLL_ATTEMPTS = 120; // 60 seconds total

  /* ================================================================== */
  /*  Messaging helpers                                                  */
  /* ================================================================== */

  function post(type, payload) {
    window.postMessage({ source: MSG_SOURCE, type, payload }, '*');
  }

  /* ================================================================== */
  /*  gameui polling                                                     */
  /* ================================================================== */

  /**
   * Polls for BGA's `gameui` object and its `gamedatas` property.
   * Once found, sends the full initial game state to the content script
   * and hooks into the notification system.
   */
  function waitForGameui() {
    let attempts = 0;

    const poller = setInterval(() => {
      attempts++;

      const gui = window.gameui;
      if (!gui?.gamedatas?.map?.cities) {
        if (attempts >= MAX_POLL_ATTEMPTS) {
          clearInterval(poller);
          console.warn('[TTR PageScript] Gave up waiting for gameui after', attempts, 'attempts');
        }
        return;
      }

      clearInterval(poller);
      onGameuiReady(gui);
    }, POLL_INTERVAL_MS);
  }

  /**
   * Called once `gameui` and its gamedatas are available.
   * @param {Object} gui - BGA's gameui object.
   */
  function onGameuiReady(gui) {
    console.log('[TTR PageScript] gameui detected, sending initial state');

    const myPlayerId = gui.player_id
      ? String(gui.player_id)
      : (gui.gamedatas?.gamestate?.active_player
          ? String(gui.gamedatas.gamestate.active_player)
          : null);

    post('ttr_game_data_init', {
      gamedatas:  gui.gamedatas,
      myPlayerId: myPlayerId,
    });

    hookNotifications(gui);
  }

  /* ================================================================== */
  /*  Notification interception                                          */
  /* ================================================================== */

  /**
   * Wraps BGA's notification dispatch mechanism to forward game
   * notifications to the content script.
   *
   * Strategy (in order of preference):
   *   1. Wrap `notifqueue.onNotification` if available.
   *   2. Wrap `gameui.onNotif` as fallback.
   *   3. Monkey-patch XHR as last resort.
   *
   * @param {Object} gui
   */
  function hookNotifications(gui) {
    let hooked = false;

    // Strategy 1: notifqueue.onNotification (most reliable)
    if (gui.notifqueue && typeof gui.notifqueue.onNotification === 'function') {
      const origOnNotif = gui.notifqueue.onNotification.bind(gui.notifqueue);
      gui.notifqueue.onNotification = function (notif) {
        forwardNotification(notif);
        return origOnNotif(notif);
      };
      hooked = true;
      console.log('[TTR PageScript] Hooked notifqueue.onNotification');
    }

    // Strategy 2: gameui notification handlers
    if (!hooked && gui.notifqueue) {
      const origDispatch = gui.notifqueue.dispatchNotification;
      if (typeof origDispatch === 'function') {
        gui.notifqueue.dispatchNotification = function (notif) {
          forwardNotification(notif);
          return origDispatch.call(gui.notifqueue, notif);
        };
        hooked = true;
        console.log('[TTR PageScript] Hooked notifqueue.dispatchNotification');
      }
    }

    // Strategy 3: XHR fallback
    if (!hooked) {
      hookXHR();
      console.log('[TTR PageScript] Using XHR interception fallback');
    }
  }

  /**
   * Extract and forward the notification type and args.
   * @param {Object} notif - BGA notification object.
   */
  function forwardNotification(notif) {
    if (!notif?.type) return;
    try {
      post('ttr_notification', {
        type: notif.type,
        args: notif.args || {},
      });
    } catch (e) {
      console.error('[TTR PageScript] Failed to forward notification:', e);
    }
  }

  /* ================================================================== */
  /*  XHR fallback                                                       */
  /* ================================================================== */

  /**
   * Monkey-patches XMLHttpRequest to intercept BGA's notification
   * polling responses.  Used only when direct notifqueue hooks fail.
   */
  function hookXHR() {
    const OrigXHR = window.XMLHttpRequest;

    function PatchedXHR() {
      const xhr = new OrigXHR();
      const origOpen = xhr.open.bind(xhr);
      let url = '';

      xhr.open = function (method, reqUrl, ...rest) {
        url = reqUrl;
        return origOpen(method, reqUrl, ...rest);
      };

      const origOnReady = Object.getOwnPropertyDescriptor(
        OrigXHR.prototype, 'onreadystatechange'
      );

      xhr.addEventListener('readystatechange', function () {
        if (xhr.readyState !== 4) return;
        if (!url.includes('/notificationHistory/')) return;

        try {
          const data = JSON.parse(xhr.responseText);
          const notifs = data?.data || [];
          for (const notif of notifs) {
            forwardNotification(notif);
          }
        } catch (_) { /* ignore parse errors for non-JSON responses */ }
      });

      return xhr;
    }

    PatchedXHR.prototype = OrigXHR.prototype;
    window.XMLHttpRequest = PatchedXHR;
  }

  /* ================================================================== */
  /*  Listen for content script requests                                 */
  /* ================================================================== */

  window.addEventListener('message', (event) => {
    if (event.data?.source !== 'ttr-content-script') return;

    if (event.data.type === 'ttr_state_request') {
      const gui = window.gameui;
      if (gui?.gamedatas) {
        post('ttr_game_data_init', {
          gamedatas:  gui.gamedatas,
          myPlayerId: gui.player_id ? String(gui.player_id) : null,
        });
      }
    }
  });

  /* ================================================================== */
  /*  Boot                                                               */
  /* ================================================================== */

  waitForGameui();
  console.log('[TTR PageScript] Loaded, polling for gameui...');

})();
