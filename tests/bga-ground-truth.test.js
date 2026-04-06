/**
 * @file Validates our map and ticket data against ground truth extracted
 * from a live Board Game Arena TTR Europe session.
 *
 * BGA stores routes and tickets using numeric IDs for cities and colors.
 * This test resolves those IDs and compares field-by-field against our
 * local data files.
 *
 * Before running this, you must:
 *   1. Extract data using tests/fixtures/bga-extract-script.js
 *   2. Save the output to tests/fixtures/bga-ground-truth.json
 *
 * Run: node tests/bga-ground-truth.test.js
 */
'use strict';

const assert = require('assert');
const fs     = require('fs');
const path   = require('path');

global.window = global;
require('../utils/constants.js');
require('../utils/graph.js');
require('../data/europe-map.js');
require('../data/europe-tickets.js');

const TTR           = global.TTR;
const EuropeMap     = TTR.EuropeMap;
const EuropeTickets = TTR.EuropeTickets;

let passed  = 0;
let failed  = 0;
let skipped = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  \x1b[32m✓\x1b[0m ${name}`);
    passed++;
  } catch (err) {
    if (err.message?.startsWith('SKIP:')) {
      console.log(`  \x1b[33m⊘\x1b[0m ${name} — ${err.message}`);
      skipped++;
    } else {
      console.log(`  \x1b[31m✗\x1b[0m ${name}`);
      console.log(`    ${err.message}`);
      failed++;
    }
  }
}

function skip(reason) { throw new Error(`SKIP: ${reason}`); }

/* ==================================================================== */
/*  BGA data helpers                                                     */
/* ==================================================================== */

const BGA_COLOR_MAP = {
  0: 'gray', 1: 'pink', 2: 'white', 3: 'blue', 4: 'yellow',
  5: 'orange', 6: 'black', 7: 'red', 8: 'green',
};

const BGA_CITY_NORMALIZE = {
  'Zagrab':  'Zagreb',
  'Zürich':  'Zurich',
  'München': 'Munchen',
};

function normCity(name) {
  return BGA_CITY_NORMALIZE[name] || name;
}

function resolveBgaRoutes(fixture) {
  const map = fixture.rawGamedatas?.map;
  if (!map?.cities || !map?.routes) return null;

  const cityName = {};
  for (const c of Object.values(map.cities)) {
    cityName[c.id] = normCity(c.name);
  }

  return Object.values(map.routes).map(r => ({
    from:      cityName[r.from],
    to:        cityName[r.to],
    length:    r.spaces.length,
    color:     BGA_COLOR_MAP[r.color] || `unknown(${r.color})`,
    isTunnel:  !!r.tunnel,
    ferryCount: r.locomotives || 0,
  }));
}

function resolveBgaTickets(fixture) {
  const map = fixture.rawGamedatas?.map;
  if (!map?.cities || !map?.destinations) return null;

  const cityName = {};
  for (const c of Object.values(map.cities)) {
    cityName[c.id] = normCity(c.name);
  }

  const shortAll = Object.values(map.destinations['1'] || {});
  const longAll  = Object.values(map.destinations['2'] || {});

  const shortBase = shortAll.filter(t => t.id <= 40);
  const longBase  = longAll.filter(t => t.id <= 6);

  return [
    ...shortBase.map(t => ({ from: cityName[t.from], to: cityName[t.to], points: t.points, isLong: false })),
    ...longBase.map(t  => ({ from: cityName[t.from], to: cityName[t.to], points: t.points, isLong: true })),
  ];
}

function pairKey(from, to) {
  return [from, to].sort().join('|');
}

/* ==================================================================== */
console.log('\n=== BGA Ground-Truth Validation ===\n');
/* ==================================================================== */

const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'bga-ground-truth.json');

let fixture = null;
try {
  const raw = fs.readFileSync(FIXTURE_PATH, 'utf-8');
  fixture = JSON.parse(raw);
} catch (_err) {
  /* fixture not available yet */
}

test('fixture file exists and is valid JSON', () => {
  if (!fixture) {
    skip('No fixture file yet. Run bga-extract-script.js in a live BGA game first.');
  }
  assert.ok(fixture._meta, 'Fixture is missing _meta field');
  console.log(`    Extracted: ${fixture._meta.extractedAt}`);
  console.log(`    Game URL:  ${fixture._meta.url || 'N/A'}`);
});

/* -------------------------------------------------------------------- */
/*  Route comparison                                                     */
/* -------------------------------------------------------------------- */

const bgaRoutes = fixture ? resolveBgaRoutes(fixture) : null;

test('BGA route count matches our route count', () => {
  if (!bgaRoutes) skip('No route data in fixture');
  console.log(`    BGA routes: ${bgaRoutes.length}, Ours: ${EuropeMap.routes.length}`);
  assert.strictEqual(bgaRoutes.length, EuropeMap.routes.length,
    `Route count mismatch: BGA=${bgaRoutes.length} vs ours=${EuropeMap.routes.length}`);
});

test('every BGA route has a matching route in our data (by city pair + length + color)', () => {
  if (!bgaRoutes) skip('No route data in fixture');

  function routeKey(from, to, length, color) {
    return pairKey(from, to) + '|' + length + '|' + color;
  }

  const ourCounts = new Map();
  for (const r of EuropeMap.routes) {
    const k = routeKey(r.from, r.to, r.length, r.color);
    ourCounts.set(k, (ourCounts.get(k) || 0) + 1);
  }

  const missing = [];
  for (const r of bgaRoutes) {
    const k = routeKey(r.from, r.to, r.length, r.color);
    const count = ourCounts.get(k) || 0;
    if (count <= 0) {
      missing.push(`${r.from} -> ${r.to}, len=${r.length}, color=${r.color}`);
    } else {
      ourCounts.set(k, count - 1);
    }
  }

  if (missing.length > 0) {
    assert.fail(`${missing.length} BGA route(s) not found in our data:\n` +
      missing.map(m => `      ${m}`).join('\n'));
  }
});

test('route colors match between BGA and our data', () => {
  if (!bgaRoutes) skip('No route data in fixture');

  const bgaByPairLen = new Map();
  for (const r of bgaRoutes) {
    const k = pairKey(r.from, r.to) + '|' + r.length;
    if (!bgaByPairLen.has(k)) bgaByPairLen.set(k, []);
    bgaByPairLen.get(k).push(r.color);
  }

  const ourByPairLen = new Map();
  for (const r of EuropeMap.routes) {
    const k = pairKey(r.from, r.to) + '|' + r.length;
    if (!ourByPairLen.has(k)) ourByPairLen.set(k, []);
    ourByPairLen.get(k).push(r.color);
  }

  const mismatches = [];
  for (const [k, bgaColors] of bgaByPairLen) {
    const ourColors = ourByPairLen.get(k);
    if (!ourColors) continue;
    const bgaSorted = [...bgaColors].sort();
    const ourSorted = [...ourColors].sort();
    if (JSON.stringify(bgaSorted) !== JSON.stringify(ourSorted)) {
      mismatches.push(`${k}: BGA=[${bgaSorted}] ours=[${ourSorted}]`);
    }
  }

  if (mismatches.length > 0) {
    assert.fail(`${mismatches.length} color mismatch(es):\n` +
      mismatches.map(m => `      ${m}`).join('\n'));
  }
});

test('tunnel flags match between BGA and our data', () => {
  if (!bgaRoutes) skip('No route data in fixture');

  function routeKey(from, to, length, color) {
    return pairKey(from, to) + '|' + length + '|' + color;
  }

  const ourByKey = new Map();
  for (const r of EuropeMap.routes) {
    ourByKey.set(routeKey(r.from, r.to, r.length, r.color), r);
  }

  const mismatches = [];
  for (const bgaR of bgaRoutes) {
    const k = routeKey(bgaR.from, bgaR.to, bgaR.length, bgaR.color);
    const ours = ourByKey.get(k);
    if (ours && bgaR.isTunnel !== ours.isTunnel) {
      mismatches.push(
        `${bgaR.from}-${bgaR.to} (${bgaR.color}): BGA tunnel=${bgaR.isTunnel} ours=${ours.isTunnel}`);
    }
  }

  if (mismatches.length > 0) {
    assert.fail(`${mismatches.length} tunnel mismatch(es):\n` +
      mismatches.map(m => `      ${m}`).join('\n'));
  }
});

test('ferry counts match between BGA and our data', () => {
  if (!bgaRoutes) skip('No route data in fixture');

  function routeKey(from, to, length, color) {
    return pairKey(from, to) + '|' + length + '|' + color;
  }

  const ourByKey = new Map();
  for (const r of EuropeMap.routes) {
    ourByKey.set(routeKey(r.from, r.to, r.length, r.color), r);
  }

  const mismatches = [];
  for (const bgaR of bgaRoutes) {
    const k = routeKey(bgaR.from, bgaR.to, bgaR.length, bgaR.color);
    const ours = ourByKey.get(k);
    if (ours && bgaR.ferryCount !== ours.ferryCount) {
      mismatches.push(
        `${bgaR.from}-${bgaR.to} (${bgaR.color}): BGA ferry=${bgaR.ferryCount} ours=${ours.ferryCount}`);
    }
  }

  if (mismatches.length > 0) {
    assert.fail(`${mismatches.length} ferry mismatch(es):\n` +
      mismatches.map(m => `      ${m}`).join('\n'));
  }
});

/* -------------------------------------------------------------------- */
/*  Ticket comparison                                                    */
/* -------------------------------------------------------------------- */

const bgaTickets = fixture ? resolveBgaTickets(fixture) : null;

test('BGA base-game ticket count matches ours (6 long + 40 short)', () => {
  if (!bgaTickets) skip('No ticket data in fixture');
  console.log(`    BGA tickets: ${bgaTickets.length}, Ours: ${EuropeTickets.allTickets.length}`);
  assert.strictEqual(bgaTickets.length, EuropeTickets.allTickets.length,
    `Ticket count mismatch: BGA=${bgaTickets.length} vs ours=${EuropeTickets.allTickets.length}`);
});

test('every BGA ticket has a matching ticket in our data (by city pair)', () => {
  if (!bgaTickets) skip('No ticket data in fixture');

  const ourKeys = new Set(
    EuropeTickets.allTickets.map(t => pairKey(t.from, t.to)));

  const missing = [];
  for (const t of bgaTickets) {
    const k = pairKey(t.from, t.to);
    if (!ourKeys.has(k)) {
      missing.push(`${t.from} - ${t.to}: ${t.points}pts`);
    }
  }

  if (missing.length > 0) {
    assert.fail(`${missing.length} BGA ticket(s) not in our data:\n` +
      missing.map(m => `      ${m}`).join('\n'));
  }
});

test('ticket point values match between BGA and our data', () => {
  if (!bgaTickets) skip('No ticket data in fixture');

  const ourMap = new Map();
  for (const t of EuropeTickets.allTickets) {
    ourMap.set(pairKey(t.from, t.to), t);
  }

  const mismatches = [];
  for (const t of bgaTickets) {
    const k = pairKey(t.from, t.to);
    const ours = ourMap.get(k);
    if (ours && ours.points !== t.points) {
      mismatches.push(`${t.from}-${t.to}: BGA=${t.points}pts ours=${ours.points}pts`);
    }
  }

  if (mismatches.length > 0) {
    assert.fail(`${mismatches.length} point-value mismatch(es):\n` +
      mismatches.map(m => `      ${m}`).join('\n'));
  }
});

test('ticket long/short classification matches BGA', () => {
  if (!bgaTickets) skip('No ticket data in fixture');

  const ourMap = new Map();
  for (const t of EuropeTickets.allTickets) {
    ourMap.set(pairKey(t.from, t.to), t);
  }

  const mismatches = [];
  for (const t of bgaTickets) {
    const k = pairKey(t.from, t.to);
    const ours = ourMap.get(k);
    if (ours && ours.isLong !== t.isLong) {
      mismatches.push(`${t.from}-${t.to}: BGA isLong=${t.isLong} ours=${ours.isLong}`);
    }
  }

  if (mismatches.length > 0) {
    assert.fail(`${mismatches.length} long/short mismatch(es):\n` +
      mismatches.map(m => `      ${m}`).join('\n'));
  }
});

/* ==================================================================== */
console.log(`\n  ${passed} passed, ${failed} failed, ${skipped} skipped\n`);

if (skipped > 0 && failed === 0) {
  console.log('  To get full coverage, extract BGA data:');
  console.log('    1. Open a TTR Europe game on boardgamearena.com');
  console.log('    2. Paste tests/fixtures/bga-extract-script.js in DevTools console');
  console.log('    3. Save output to tests/fixtures/bga-ground-truth.json');
  console.log('    4. Re-run this test\n');
}

process.exit(failed > 0 ? 1 : 0);
