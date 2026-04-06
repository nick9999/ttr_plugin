#!/usr/bin/env node
/**
 * Bundles all TTR modules + CSS into a single file that can be
 * pasted into Chrome DevTools > Sources > Snippets.
 *
 * Usage:  node build/build-console.js
 * Output: build/ttr-console.js
 */
const fs   = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT  = path.join(__dirname, 'ttr-console.js');

const JS_FILES = [
  'utils/constants.js',
  'utils/graph.js',
  'data/europe-map.js',
  'data/europe-tickets.js',
  'dispatcher/network-parser.js',
  'dispatcher/dom-scraper.js',
  'dispatcher/dispatcher.js',
  'conductor/heuristic/route-planner.js',
  'conductor/heuristic/card-evaluator.js',
  'conductor/heuristic/blocking-detector.js',
  'conductor/heuristic/heuristic-conductor.js',
  'conductor/conductor.js',
  'signal/signal.js',
];

const CSS_FILE = 'signal/signal.css';

let out = '';

out += `// TTR Strategy Assistant — Console Injectable\n`;
out += `// Generated: ${new Date().toISOString()}\n`;
out += `// Paste into Chrome DevTools > Sources > Snippets, then run.\n`;
out += `// Or paste directly into the Console on a BGA TTR Europe game page.\n\n`;

out += `(function() {\n`;
out += `'use strict';\n\n`;

// Cleanup previous injection
out += `// ---- Cleanup previous injection ----\n`;
out += `if (window.__ttr_cleanup) { try { window.__ttr_cleanup(); } catch(e){} }\n\n`;

// Inject CSS
out += `// ---- Inject CSS ----\n`;
const css = fs.readFileSync(path.join(ROOT, CSS_FILE), 'utf-8');
const cssEscaped = css.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$');
out += `(function injectCSS() {\n`;
out += `  let existing = document.getElementById('ttr-injected-css');\n`;
out += `  if (existing) existing.remove();\n`;
out += `  const style = document.createElement('style');\n`;
out += `  style.id = 'ttr-injected-css';\n`;
out += `  style.textContent = \`${cssEscaped}\`;\n`;
out += `  document.head.appendChild(style);\n`;
out += `})();\n\n`;

// Load all JS modules
out += `// ---- Load Modules ----\n`;
for (const file of JS_FILES) {
  const content = fs.readFileSync(path.join(ROOT, file), 'utf-8');
  out += `// ==== ${file} ====\n`;
  out += content;
  out += `\n\n`;
}

// Bootstrap code (replaces page-script.js + injector.js for console mode)
out += `// ==== Console Bootstrap ====\n`;
out += `(function bootstrap() {\n`;
out += `  const TTR = window.TTR;\n`;
out += `  if (!TTR) { console.error('[TTR] Modules failed to load'); return; }\n\n`;

out += `  // Remove previous panel if re-running\n`;
out += `  const oldPanel = document.querySelector('.ttr-panel');\n`;
out += `  if (oldPanel) oldPanel.remove();\n\n`;

out += `  const dispatcher = new TTR.Dispatcher();\n`;
out += `  const domScraper = new TTR.DomScraper(dispatcher);\n`;
out += `  const conductor  = new TTR.Conductor();\n`;
out += `  // Re-create Signal instance so it's fresh on re-injection\n`;
out += `  const SignalClass = TTR.Signal.constructor;\n`;
out += `  const signal = new SignalClass();\n`;
out += `  TTR.Signal = signal;\n\n`;

out += `  TTR.dispatcher = dispatcher;\n`;
out += `  TTR.domScraper = domScraper;\n`;
out += `  TTR.conductor  = conductor;\n\n`;

out += `  function initPipeline(gui) {\n`;
out += `    const myPid = gui.player_id ? String(gui.player_id) : null;\n`;
out += `    console.log('[TTR Console] Initializing with player ID:', myPid);\n\n`;

out += `    dispatcher.initGame(gui.gamedatas, myPid);\n`;
out += `    signal.init(dispatcher, conductor);\n`;
out += `    domScraper.attach();\n`;
out += `    domScraper.syncWithGameState();\n`;
out += `    signal.show();\n\n`;

out += `    // Hook BGA notifications for live updates\n`;
out += `    hookNotifications(gui);\n\n`;

out += `    console.log('[TTR Console] Pipeline ready! Panel should be visible.');\n`;
out += `    console.log('[TTR Console] Spectator mode:', !dispatcher.state.me);\n`;
out += `  }\n\n`;

out += `  function hookNotifications(gui) {\n`;
out += `    if (gui.notifqueue && typeof gui.notifqueue.onNotification === 'function') {\n`;
out += `      const orig = gui.notifqueue.onNotification.bind(gui.notifqueue);\n`;
out += `      gui.notifqueue.onNotification = function(notif) {\n`;
out += `        if (notif?.type && dispatcher.ready) {\n`;
out += `          try { dispatcher.handleNotification(notif.type, notif.args || {}); }\n`;
out += `          catch(e) { console.warn('[TTR Console] Notification error:', e); }\n`;
out += `        }\n`;
out += `        return orig(notif);\n`;
out += `      };\n`;
out += `      console.log('[TTR Console] Hooked notifqueue.onNotification');\n`;
out += `      return;\n`;
out += `    }\n\n`;

out += `    if (gui.notifqueue && typeof gui.notifqueue.dispatchNotification === 'function') {\n`;
out += `      const orig = gui.notifqueue.dispatchNotification.bind(gui.notifqueue);\n`;
out += `      gui.notifqueue.dispatchNotification = function(notif) {\n`;
out += `        if (notif?.type && dispatcher.ready) {\n`;
out += `          try { dispatcher.handleNotification(notif.type, notif.args || {}); }\n`;
out += `          catch(e) { console.warn('[TTR Console] Notification error:', e); }\n`;
out += `        }\n`;
out += `        return orig(notif);\n`;
out += `      };\n`;
out += `      console.log('[TTR Console] Hooked notifqueue.dispatchNotification');\n`;
out += `      return;\n`;
out += `    }\n\n`;

out += `    console.warn('[TTR Console] Could not hook notifications — live updates unavailable');\n`;
out += `  }\n\n`;

// Cleanup function
out += `  window.__ttr_cleanup = function() {\n`;
out += `    domScraper.detach();\n`;
out += `    signal.hide();\n`;
out += `    const panel = document.querySelector('.ttr-panel');\n`;
out += `    if (panel) panel.remove();\n`;
out += `    const css = document.getElementById('ttr-injected-css');\n`;
out += `    if (css) css.remove();\n`;
out += `    console.log('[TTR Console] Cleaned up');\n`;
out += `  };\n\n`;

// Init: grab gameui or poll for it
out += `  const gui = window.gameui;\n`;
out += `  if (gui?.gamedatas?.map?.cities) {\n`;
out += `    initPipeline(gui);\n`;
out += `  } else {\n`;
out += `    console.log('[TTR Console] Waiting for gameui...');\n`;
out += `    let attempts = 0;\n`;
out += `    const poller = setInterval(() => {\n`;
out += `      attempts++;\n`;
out += `      const g = window.gameui;\n`;
out += `      if (g?.gamedatas?.map?.cities) {\n`;
out += `        clearInterval(poller);\n`;
out += `        initPipeline(g);\n`;
out += `      } else if (attempts > 60) {\n`;
out += `        clearInterval(poller);\n`;
out += `        console.error('[TTR Console] gameui not found after 30s — are you on a TTR Europe game page?');\n`;
out += `      }\n`;
out += `    }, 500);\n`;
out += `  }\n\n`;

out += `})();\n\n`;

out += `})();\n`;

fs.writeFileSync(OUT, out, 'utf-8');
const sizeKB = (fs.statSync(OUT).size / 1024).toFixed(1);
console.log(`✓ Built ${OUT} (${sizeKB} KB)`);
