/**
 * @file Structural validation tests for TTR Europe destination tickets.
 *
 * Run: node tests/ticket-data.test.js
 */
'use strict';

const assert = require('assert');

global.window = global;
require('../utils/constants.js');
require('../utils/graph.js');
require('../data/europe-map.js');
require('../data/europe-tickets.js');

const TTR           = global.TTR;
const EuropeMap     = TTR.EuropeMap;
const EuropeTickets = TTR.EuropeTickets;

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
console.log('\n=== Ticket Data Tests ===\n');
/* ==================================================================== */

const graph      = EuropeMap.buildGraph();
const allTickets = EuropeTickets.allTickets;
const longTix    = EuropeTickets.longTickets;
const shortTix   = EuropeTickets.shortTickets;

/* ---------- Counts ---------- */

test('exactly 46 total tickets', () => {
  assert.strictEqual(allTickets.length, 46);
});

test('exactly 6 long-route tickets', () => {
  assert.strictEqual(longTix.length, 6);
});

test('exactly 40 short-route tickets', () => {
  assert.strictEqual(shortTix.length, 40);
});

/* ---------- ID uniqueness ---------- */

test('all ticket IDs are unique', () => {
  const ids = allTickets.map(t => t.id);
  const unique = new Set(ids);
  assert.strictEqual(unique.size, ids.length, 'Duplicate ticket IDs found');
});

/* ---------- City references ---------- */

test('every ticket endpoint is a valid city on the board', () => {
  const citySet = new Set(EuropeMap.cities);
  for (const t of allTickets) {
    assert.ok(citySet.has(t.from),
      `Ticket ${t.id}: unknown city "${t.from}"`);
    assert.ok(citySet.has(t.to),
      `Ticket ${t.id}: unknown city "${t.to}"`);
  }
});

test('no ticket has from === to', () => {
  for (const t of allTickets) {
    assert.notStrictEqual(t.from, t.to,
      `Ticket ${t.id} has identical endpoints: ${t.from}`);
  }
});

/* ---------- Completability ---------- */

test('every ticket is completable (path exists between endpoints)', () => {
  for (const t of allTickets) {
    const result = graph.dijkstra(t.from, t.to, d => d.length);
    assert.ok(result,
      `Ticket ${t.id} (${t.from} -> ${t.to}) has no valid path on the board`);
  }
});

/* ---------- Point value ranges ---------- */

test('long tickets are worth 20-21 points', () => {
  for (const t of longTix) {
    assert.ok(t.points >= 20 && t.points <= 21,
      `Long ticket ${t.id} (${t.from}-${t.to}) has unexpected value: ${t.points}`);
  }
});

test('short tickets are worth 5-13 points', () => {
  for (const t of shortTix) {
    assert.ok(t.points >= 5 && t.points <= 13,
      `Short ticket ${t.id} (${t.from}-${t.to}) has unexpected value: ${t.points}`);
  }
});

test('all long tickets have isLong = true', () => {
  for (const t of longTix) {
    assert.strictEqual(t.isLong, true, `Ticket ${t.id} should be isLong`);
  }
});

test('all short tickets have isLong = false', () => {
  for (const t of shortTix) {
    assert.strictEqual(t.isLong, false, `Ticket ${t.id} should not be isLong`);
  }
});

/* ---------- Long ticket distance sanity ---------- */

test('long tickets require at least 12 trains via shortest path', () => {
  for (const t of longTix) {
    const result = graph.dijkstra(t.from, t.to, d => d.length);
    assert.ok(result.cost >= 12,
      `Long ticket ${t.from}-${t.to} (${t.points}pts) shortest path is only ${result.cost} trains`);
  }
});

/* ---------- No duplicate city pairs ---------- */

test('no two tickets connect the same city pair', () => {
  const seen = new Set();
  for (const t of allTickets) {
    const key = [t.from, t.to].sort().join('|');
    assert.ok(!seen.has(key),
      `Duplicate ticket city pair: ${t.from} - ${t.to}`);
    seen.add(key);
  }
});

/* ---------- Specific known tickets ---------- */

test('Edinburgh-Athina is a long ticket worth 21', () => {
  const t = allTickets.find(
    t => (t.from === 'Edinburgh' && t.to === 'Athina') ||
         (t.from === 'Athina' && t.to === 'Edinburgh'));
  assert.ok(t, 'Edinburgh-Athina ticket not found');
  assert.strictEqual(t.points, 21);
  assert.strictEqual(t.isLong, true);
});

/* ---------- Lookup helpers ---------- */

test('getById returns the correct ticket', () => {
  const first = allTickets[0];
  const found = EuropeTickets.getById(first.id);
  assert.deepStrictEqual(found, first);
});

test('getTicketsForCity returns tickets touching that city', () => {
  const parisTickets = EuropeTickets.getTicketsForCity('Paris');
  assert.ok(parisTickets.length > 0, 'Paris should appear in at least one ticket');
  for (const t of parisTickets) {
    assert.ok(t.from === 'Paris' || t.to === 'Paris');
  }
});

test('isTicketComplete returns true when cities are connected', () => {
  const ticket = longTix[0];
  const complete = EuropeTickets.isTicketComplete(ticket, graph, () => true);
  assert.strictEqual(complete, true, 'Should be complete when all edges are available');
});

/* ==================================================================== */
console.log(`\n  ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
