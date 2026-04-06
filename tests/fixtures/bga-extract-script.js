/**
 * BGA Ground-Truth Extraction Script
 * ====================================
 *
 * HOW TO USE:
 *   1. Open a Ticket to Ride: Europe game on boardgamearena.com
 *   2. Wait for the game to fully load (you should see the board)
 *   3. Open DevTools (F12) → Console tab
 *   4. Paste this entire script into the console and press Enter
 *   5. A JSON file will be downloaded automatically
 *   6. Move the file to: tests/fixtures/bga-ground-truth.json
 *   7. Run: node tests/bga-ground-truth.test.js
 *
 * WHAT IT EXTRACTS:
 *   - All route definitions (cities, colors, lengths, tunnel/ferry flags)
 *   - All destination tickets (city pairs and point values)
 *   - The raw gamedatas keys for debugging
 *
 * NOTE: BGA's internal field names may vary across game updates.
 *   If extraction fails, inspect `gameui.gamedatas` manually in the
 *   console and update the field mappings below.
 */
(function () {
  'use strict';

  /* ---- Locate the game data object ---- */
  const gameui = window.gameui || window.bgaUniversalModals?.game;
  if (!gameui) {
    console.error('[TTR Extract] No gameui found. Are you on an active game page?');
    return;
  }

  const gd = gameui.gamedatas;
  if (!gd) {
    console.error('[TTR Extract] gameui exists but gamedatas is empty. Is the game loaded?');
    return;
  }

  console.log('[TTR Extract] gamedatas keys:', Object.keys(gd));

  /* ---- Extract routes ---- */
  // BGA TTR Europe typically stores route/connection info under keys like:
  //   gd.map, gd.routes, gd.board, gd.connections, gd.material.routes
  // We try several known patterns and fall back to a raw dump.

  let rawRoutes = gd.routes || gd.connections || gd.board?.routes ||
                  gd.material?.routes || gd.map?.routes || null;

  /* ---- Extract tickets ---- */
  let rawTickets = gd.destinations || gd.tickets || gd.destination_tickets ||
                   gd.material?.destinations || null;

  /* ---- Extract face-up / deck info (bonus) ---- */
  let rawCards = gd.cards || gd.card_types || gd.material?.cards || null;

  /* ---- Build output ---- */
  const output = {
    _meta: {
      extractedAt: new Date().toISOString(),
      url: window.location.href,
      gamedatasKeys: Object.keys(gd),
      gameId: gd.game_id || gd.table_id || 'unknown',
    },
    routes: rawRoutes,
    tickets: rawTickets,
    cards: rawCards,
    rawGamedatas: gd,
  };

  /* ---- Download as JSON ---- */
  const json = JSON.stringify(output, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href     = url;
  anchor.download = 'bga-ground-truth.json';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);

  console.log('[TTR Extract] Download started.');
  console.log('[TTR Extract] Move the file to tests/fixtures/bga-ground-truth.json');
  console.log('[TTR Extract] Then run:  node tests/bga-ground-truth.test.js');

  /* ---- Also log a summary to console for quick inspection ---- */
  if (rawRoutes) {
    const routeCount = Array.isArray(rawRoutes)
      ? rawRoutes.length
      : Object.keys(rawRoutes).length;
    console.log(`[TTR Extract] Routes found: ${routeCount}`);
  } else {
    console.warn('[TTR Extract] Could not auto-detect routes. Check rawGamedatas.');
  }

  if (rawTickets) {
    const ticketCount = Array.isArray(rawTickets)
      ? rawTickets.length
      : Object.keys(rawTickets).length;
    console.log(`[TTR Extract] Tickets found: ${ticketCount}`);
  } else {
    console.warn('[TTR Extract] Could not auto-detect tickets. Check rawGamedatas.');
  }
})();
