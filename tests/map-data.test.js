/**
 * @file Structural validation tests for the TTR Europe map data.
 * Verifies invariants that must hold regardless of individual route values.
 *
 * Run: node tests/map-data.test.js
 */
'use strict';

const assert = require('assert');

/* ------ Bootstrap: load modules into a fake browser environment ------ */
global.window = global;
require('../utils/constants.js');
require('../utils/graph.js');
require('../data/europe-map.js');

const TTR       = global.TTR;
const EuropeMap = TTR.EuropeMap;
const RC        = TTR.RouteColor;
const VALID_LENGTHS = new Set([1, 2, 3, 4, 6, 8]);
const VALID_COLORS  = new Set(Object.values(RC));

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  \x1b[32m✓\x1b[0m ${name}`);
    passed++;
  } catch (err) {
    console.log(`  \x1b[31m✗\x1b[0m ${name}`);
    console.log(`    ${err.message}`);
    failed++;
  }
}

/* ==================================================================== */
console.log('\n=== Map Structure Tests ===\n');
/* ==================================================================== */

const cities = EuropeMap.cities;
const routes = EuropeMap.routes;
const graph  = EuropeMap.buildGraph();

/* ---------- City-level checks ---------- */

test('board has exactly 47 cities', () => {
  assert.strictEqual(cities.length, 47);
});

test('no duplicate city names', () => {
  const unique = new Set(cities);
  assert.strictEqual(unique.size, cities.length,
    `Found duplicates: ${cities.filter((c, i) => cities.indexOf(c) !== i)}`);
});

test('graph has the same number of nodes as the city list', () => {
  assert.strictEqual(graph.nodeCount, cities.length);
});

/* ---------- Route-level structural checks ---------- */

test('all route IDs are unique', () => {
  const ids = routes.map(r => r.id);
  const unique = new Set(ids);
  assert.strictEqual(unique.size, ids.length, 'Duplicate route IDs found');
});

test('every route endpoint is a valid city', () => {
  const citySet = new Set(cities);
  for (const r of routes) {
    assert.ok(citySet.has(r.from), `Unknown city in route ${r.id}: "${r.from}"`);
    assert.ok(citySet.has(r.to),   `Unknown city in route ${r.id}: "${r.to}"`);
  }
});

test('no self-loops (from !== to)', () => {
  for (const r of routes) {
    assert.notStrictEqual(r.from, r.to, `Self-loop on route ${r.id}: ${r.from}`);
  }
});

test('all route lengths are valid TTR Europe values (1,2,3,4,6,8)', () => {
  for (const r of routes) {
    assert.ok(VALID_LENGTHS.has(r.length),
      `Route ${r.id} (${r.from}-${r.to}) has invalid length: ${r.length}`);
  }
});

test('all route colors are valid RouteColor enum values', () => {
  for (const r of routes) {
    assert.ok(VALID_COLORS.has(r.color),
      `Route ${r.id} (${r.from}-${r.to}) has invalid color: "${r.color}"`);
  }
});

test('ferryCount is a non-negative integer', () => {
  for (const r of routes) {
    assert.ok(Number.isInteger(r.ferryCount) && r.ferryCount >= 0,
      `Route ${r.id} has bad ferryCount: ${r.ferryCount}`);
  }
});

test('isTunnel is a boolean', () => {
  for (const r of routes) {
    assert.strictEqual(typeof r.isTunnel, 'boolean',
      `Route ${r.id} isTunnel is not boolean: ${r.isTunnel}`);
  }
});

test('ferryCount does not exceed route length', () => {
  for (const r of routes) {
    assert.ok(r.ferryCount <= r.length,
      `Route ${r.id} (${r.from}-${r.to}): ferryCount ${r.ferryCount} > length ${r.length}`);
  }
});

/* ---------- Double route pairing ---------- */

test('double routes come in matched pairs (same endpoints, both flagged)', () => {
  const doubled = routes.filter(r => r.isDouble);
  const pairMap = new Map();
  for (const r of doubled) {
    const key = [r.from, r.to].sort().join('|');
    if (!pairMap.has(key)) pairMap.set(key, []);
    pairMap.get(key).push(r);
  }
  for (const [key, group] of pairMap) {
    assert.strictEqual(group.length, 2,
      `Double route ${key} has ${group.length} entries (expected 2)`);
  }
});

test('double routes in a pair have the same length', () => {
  const doubled = routes.filter(r => r.isDouble);
  const pairMap = new Map();
  for (const r of doubled) {
    const key = [r.from, r.to].sort().join('|');
    if (!pairMap.has(key)) pairMap.set(key, []);
    pairMap.get(key).push(r);
  }
  for (const [key, group] of pairMap) {
    assert.strictEqual(group[0].length, group[1].length,
      `Double route ${key}: lengths differ (${group[0].length} vs ${group[1].length})`);
  }
});

test('double routes in a pair have different colors (unless both gray)', () => {
  const doubled = routes.filter(r => r.isDouble);
  const pairMap = new Map();
  for (const r of doubled) {
    const key = [r.from, r.to].sort().join('|');
    if (!pairMap.has(key)) pairMap.set(key, []);
    pairMap.get(key).push(r);
  }
  for (const [key, group] of pairMap) {
    if (group[0].color !== RC.GRAY) {
      assert.notStrictEqual(group[0].color, group[1].color,
        `Double route ${key}: both are ${group[0].color}`);
    }
  }
});

test('exactly 11 double-route pairs exist', () => {
  const doubled = routes.filter(r => r.isDouble);
  assert.strictEqual(doubled.length, 22, `Expected 22 doubled entries (11 pairs), got ${doubled.length}`);
});

/* ---------- Graph connectivity ---------- */

test('graph is fully connected (every city reachable from every other)', () => {
  const start = cities[0];
  for (const city of cities) {
    assert.ok(graph.isConnected(start, city),
      `${start} cannot reach ${city}`);
  }
});

test('every city has at least 2 route connections', () => {
  const degrees = EuropeMap.getCityDegrees();
  for (const [city, deg] of degrees) {
    assert.ok(deg >= 2, `${city} has only ${deg} connection(s)`);
  }
});

/* ---------- Known values from the board ---------- */

test('Paris has exactly 10 connections (biggest hub)', () => {
  const deg = EuropeMap.getRoutesForCity('Paris').length;
  assert.strictEqual(deg, 10, `Paris has ${deg} connections`);
});

test('Edinburgh connects only to London (2 double routes)', () => {
  const edinRoutes = EuropeMap.getRoutesForCity('Edinburgh');
  assert.strictEqual(edinRoutes.length, 2);
  for (const r of edinRoutes) {
    const other = r.from === 'Edinburgh' ? r.to : r.from;
    assert.strictEqual(other, 'London', `Edinburgh unexpectedly connects to ${other}`);
  }
});

test('Edinburgh-London is a double route of length 4', () => {
  const pair = EuropeMap.getRoutesBetween('Edinburgh', 'London');
  assert.strictEqual(pair.length, 2);
  assert.strictEqual(pair[0].length, 4);
  assert.strictEqual(pair[1].length, 4);
  assert.ok(pair[0].isDouble && pair[1].isDouble);
});

test('Wien-Budapest is a double route of length 1', () => {
  const pair = EuropeMap.getRoutesBetween('Wien', 'Budapest');
  assert.strictEqual(pair.length, 2);
  assert.strictEqual(pair[0].length, 1);
  assert.strictEqual(pair[1].length, 1);
});

test('exactly one route of length 8 exists (Petrograd-Stockholm)', () => {
  const len8 = routes.filter(r => r.length === 8);
  assert.strictEqual(len8.length, 1, `Found ${len8.length} routes of length 8`);
  const r = len8[0];
  const cities8 = [r.from, r.to].sort();
  assert.deepStrictEqual(cities8, ['Petrograd', 'Stockholm']);
});

test('Berlin-Warszawa is a double route of length 4', () => {
  const pair = EuropeMap.getRoutesBetween('Berlin', 'Warszawa');
  assert.strictEqual(pair.length, 2);
  assert.strictEqual(pair[0].length, 4);
  assert.strictEqual(pair[1].length, 4);
  assert.ok(pair[0].isDouble && pair[1].isDouble);
});

/* ---------- Ferry route sanity ---------- */

test('ferry routes only exist where water crossings are expected', () => {
  const waterCities = new Set([
    'London', 'Amsterdam', 'Dieppe', 'Essen', 'Kobenhavn', 'Stockholm',
    'Petrograd', 'Sevastopol', 'Sochi', 'Constantinople', 'Smyrna',
    'Athina', 'Brindisi', 'Palermo', 'Roma', 'Erzurum',
  ]);
  const ferries = routes.filter(r => r.ferryCount > 0);
  for (const r of ferries) {
    const touchesWater = waterCities.has(r.from) || waterCities.has(r.to);
    assert.ok(touchesWater,
      `Ferry route ${r.from}-${r.to} does not touch a known water city`);
  }
});

/* ---------- Route length distribution sanity ---------- */

test('route length distribution is plausible', () => {
  const dist = {};
  for (const r of routes) dist[r.length] = (dist[r.length] || 0) + 1;

  assert.ok(dist[2] > 15, `Too few 2-length routes: ${dist[2]}`);
  assert.ok(dist[3] > 10, `Too few 3-length routes: ${dist[3]}`);
  assert.ok(dist[4] > 10, `Too few 4-length routes: ${dist[4]}`);
  assert.ok((dist[1] || 0) < 10, `Too many 1-length routes: ${dist[1]}`);
});

/* ---------- Dijkstra sanity ---------- */

test('Dijkstra finds a path from Lisboa to Erzurum', () => {
  const result = graph.dijkstra('Lisboa', 'Erzurum', d => d.length);
  assert.ok(result, 'No path found');
  assert.ok(result.cost > 0, 'Path cost should be positive');
  assert.ok(result.path.length >= 5, 'Path should traverse multiple cities');
});

test('shortest Edinburgh-London path costs 4 trains', () => {
  const result = graph.dijkstra('Edinburgh', 'London', d => d.length);
  assert.strictEqual(result.cost, 4);
});

/* ==================================================================== */
console.log(`\n  ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
