/**
 * @file Tests for the BGA → model normalization layer.
 * Uses real data from the BGA ground-truth fixture.
 *
 * Run: node tests/network-parser.test.js
 */
'use strict';

const assert = require('assert');
const path   = require('path');
const fs     = require('fs');

global.window = global;
require('../utils/constants.js');
require('../utils/graph.js');
require('../data/europe-map.js');
require('../data/europe-tickets.js');
require('../dispatcher/network-parser.js');

const TTR           = global.TTR;
const NetworkParser = TTR.NetworkParser;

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

/* ================================================================== */
/*  Load BGA fixture                                                   */
/* ================================================================== */

const fixturePath = path.join(__dirname, 'fixtures', 'bga-ground-truth.json');
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf-8'));
const bgaMap  = fixture.rawGamedatas.map;
const bgaGD   = fixture.rawGamedatas;

/* ================================================================== */
console.log('\n=== NetworkParser Tests ===\n');

/* ---------- Static helpers ---------- */
console.log('  --- static helpers ---');

test('normalizeCity maps Zagrab → Zagreb', () => {
  assert.strictEqual(NetworkParser.normalizeCity('Zagrab'), 'Zagreb');
});

test('normalizeCity maps Zürich → Zurich', () => {
  assert.strictEqual(NetworkParser.normalizeCity('Zürich'), 'Zurich');
});

test('normalizeCity maps München → Munchen', () => {
  assert.strictEqual(NetworkParser.normalizeCity('München'), 'Munchen');
});

test('normalizeCity passes through normal names', () => {
  assert.strictEqual(NetworkParser.normalizeCity('Paris'), 'Paris');
  assert.strictEqual(NetworkParser.normalizeCity('Edinburgh'), 'Edinburgh');
});

test('cardType maps 0 → locomotive', () => {
  assert.strictEqual(NetworkParser.cardType(0), 'locomotive');
});

test('cardType maps 1-8 to regular colors', () => {
  assert.strictEqual(NetworkParser.cardType(1), 'pink');
  assert.strictEqual(NetworkParser.cardType(5), 'orange');
  assert.strictEqual(NetworkParser.cardType(8), 'green');
});

test('cardType defaults unknown types to locomotive', () => {
  assert.strictEqual(NetworkParser.cardType(99), 'locomotive');
  assert.strictEqual(NetworkParser.cardType(undefined), 'locomotive');
});

test('turnPhase maps BGA state names correctly', () => {
  assert.strictEqual(NetworkParser.turnPhase('chooseAction'), TTR.TurnPhase.AWAITING_ACTION);
  assert.strictEqual(NetworkParser.turnPhase('drawSecondCard'), TTR.TurnPhase.DREW_FIRST_CARD);
  assert.strictEqual(NetworkParser.turnPhase('confirmTunnel'), TTR.TurnPhase.CLAIMING_ROUTE);
  assert.strictEqual(NetworkParser.turnPhase('gameEnd'), TTR.TurnPhase.GAME_OVER);
  assert.strictEqual(NetworkParser.turnPhase('chooseAdditionalDestinations'), TTR.TurnPhase.DRAWING_TICKETS);
});

test('turnPhase defaults unknown states to AWAITING_ACTION', () => {
  assert.strictEqual(NetworkParser.turnPhase('someFutureState'), TTR.TurnPhase.AWAITING_ACTION);
});

/* ---------- Initialization ---------- */
console.log('  --- initialization ---');

test('init throws without cities/routes', () => {
  const np = new NetworkParser();
  assert.throws(() => np.init({}), /cities and routes/);
  assert.throws(() => np.init(null), /cities and routes/);
});

test('init with BGA fixture populates 47 cities and 101 routes', () => {
  const np = new NetworkParser();
  np.init(bgaMap);
  assert.strictEqual(np.cityCount, 47);
  assert.strictEqual(np.routeCount, 101);
  assert.strictEqual(np.initialized, true);
});

test('resolveCity returns correct names', () => {
  const np = new NetworkParser();
  np.init(bgaMap);
  assert.strictEqual(np.resolveCity(1), 'Amsterdam');
  assert.strictEqual(np.resolveCity(5), 'Berlin');
  assert.strictEqual(np.resolveCity(30), 'Paris');
  assert.strictEqual(np.resolveCity(46), 'Zagreb');
  assert.strictEqual(np.resolveCity(47), 'Zurich');
  assert.strictEqual(np.resolveCity(27), 'Munchen');
});

test('resolveRoute returns normalized route info', () => {
  const np = new NetworkParser();
  np.init(bgaMap);

  const r1 = np.resolveRoute(1);
  assert.ok(r1);
  assert.strictEqual(r1.from, 'Bruxelles');
  assert.strictEqual(r1.to, 'Paris');
  assert.strictEqual(r1.length, 2);
  assert.strictEqual(r1.color, 'red');
  assert.strictEqual(r1.isTunnel, false);

  const r100 = np.resolveRoute(100);
  assert.ok(r100);
  assert.strictEqual(r100.from, 'Petrograd');
  assert.strictEqual(r100.to, 'Stockholm');
  assert.strictEqual(r100.length, 8);
  assert.strictEqual(r100.isTunnel, true);
});

test('resolveRoute returns undefined for invalid id', () => {
  const np = new NetworkParser();
  np.init(bgaMap);
  assert.strictEqual(np.resolveRoute(9999), undefined);
});

/* ---------- parseInitialState ---------- */
console.log('  --- parseInitialState ---');

let parsedState;
const np = new NetworkParser();
np.init(bgaMap);

test('parseInitialState throws if not initialized', () => {
  const uninit = new NetworkParser();
  assert.throws(() => uninit.parseInitialState(bgaGD), /not initialized/);
});

test('parseInitialState extracts 4 players', () => {
  parsedState = np.parseInitialState(bgaGD);
  assert.strictEqual(Object.keys(parsedState.players).length, 4);
});

test('player fields are correctly normalized', () => {
  const p = parsedState.players['92238204'];
  assert.ok(p);
  assert.strictEqual(p.name, 'NSW22');
  assert.strictEqual(p.score, 4);
  assert.strictEqual(p.trainCarsPlayed, 7);
  assert.strictEqual(p.trainsRemaining, 42);
  assert.strictEqual(p.stationsRemaining, 3);
  assert.strictEqual(p.destinationCount, 4);
});

test('claimed routes are normalized with resolved route info', () => {
  assert.strictEqual(parsedState.claimedRoutes.length, 3);
  const first = parsedState.claimedRoutes[0];
  assert.strictEqual(first.bgaRouteId, 25);
  assert.strictEqual(first.playerId, '93963117');
  assert.ok(first.route);
  assert.strictEqual(first.route.from, 'Brest');
  assert.strictEqual(first.route.to, 'Dieppe');
});

test('face-up cards are parsed and sorted by slot', () => {
  assert.strictEqual(parsedState.faceUpCards.length, 5);
  assert.strictEqual(parsedState.faceUpCards[0].slot, 1);
  assert.strictEqual(parsedState.faceUpCards[4].slot, 5);
  const colors = parsedState.faceUpCards.map(c => c.color);
  assert.ok(colors.every(c => typeof c === 'string'));
});

test('face-up card colors match expected BGA types', () => {
  const cards = parsedState.faceUpCards;
  assert.strictEqual(cards[0].color, 'black');
  assert.strictEqual(cards[1].color, 'white');
  assert.strictEqual(cards[2].color, 'orange');
  assert.strictEqual(cards[3].color, 'locomotive');
  assert.strictEqual(cards[4].color, 'green');
});

test('deck counts are captured', () => {
  assert.strictEqual(parsedState.trainDeckCount, 60);
  assert.strictEqual(parsedState.destinationDeckCount, 28);
});

test('gamestate phase is parsed', () => {
  assert.strictEqual(parsedState.turnPhase, TTR.TurnPhase.DREW_FIRST_CARD);
  assert.strictEqual(parsedState.activePlayerId, '92238204');
});

test('lastTurn flag is captured', () => {
  assert.strictEqual(parsedState.lastTurn, false);
});

test('player order is captured as string array', () => {
  assert.deepStrictEqual(parsedState.playerOrder, ['99193625', '92238204', '93626536', '93963117']);
});

/* ---------- parseNotification ---------- */
console.log('  --- parseNotification ---');

test('parseNotification returns null for unknown type', () => {
  assert.strictEqual(np.parseNotification('unknownType', {}), null);
});

test('parseNotification returns null for null args', () => {
  assert.strictEqual(np.parseNotification(TTR.BGANotification.ROUTE_CLAIMED, null), null);
});

test('routeClaimed notification', () => {
  const result = np.parseNotification(TTR.BGANotification.ROUTE_CLAIMED, {
    playerId: 92238204,
    routeId: 1,
    cards: [{ type: 7 }, { type: 7 }],
  });
  assert.strictEqual(result.eventType, 'routeClaimed');
  assert.strictEqual(result.payload.playerId, '92238204');
  assert.strictEqual(result.payload.bgaRouteId, 1);
  assert.strictEqual(result.payload.route.from, 'Bruxelles');
  assert.strictEqual(result.payload.route.to, 'Paris');
  assert.deepStrictEqual(result.payload.cards, ['red', 'red']);
});

test('cardPicked notification (face-up)', () => {
  const result = np.parseNotification(TTR.BGANotification.CARD_PICKED, {
    player_id: 93626536,
    card: { type: 3, location_arg: 2 },
    fromDeck: false,
  });
  assert.strictEqual(result.eventType, 'cardPicked');
  assert.strictEqual(result.payload.playerId, '93626536');
  assert.strictEqual(result.payload.card, 'blue');
  assert.strictEqual(result.payload.fromDeck, false);
  assert.strictEqual(result.payload.slot, 2);
});

test('cardPicked notification (deck)', () => {
  const result = np.parseNotification(TTR.BGANotification.CARD_PICKED, {
    player_id: 93626536,
    card: null,
    fromDeck: true,
  });
  assert.strictEqual(result.payload.card, null);
  assert.strictEqual(result.payload.fromDeck, true);
});

test('ticketsDrawn notification', () => {
  const result = np.parseNotification(TTR.BGANotification.TICKETS_DRAWN, {
    playerId: 99193625,
    number: 3,
    destinations: [
      { id: 10, from: 5, to: 33, points: 9 },
    ],
  });
  assert.strictEqual(result.eventType, 'ticketsDrawn');
  assert.strictEqual(result.payload.count, 3);
  assert.strictEqual(result.payload.destinations[0].from, 'Berlin');
  assert.strictEqual(result.payload.destinations[0].to, 'Roma');
  assert.strictEqual(result.payload.destinations[0].points, 9);
});

test('ticketsKept notification', () => {
  const result = np.parseNotification(TTR.BGANotification.TICKETS_KEPT, {
    player_id: 99193625,
    keptCount: 2,
    destinations: [
      { id: 10, from: 5, to: 33, points: 9 },
      { id: 15, from: 15, to: 30, points: 7 },
    ],
  });
  assert.strictEqual(result.eventType, 'ticketsKept');
  assert.strictEqual(result.payload.keptCount, 2);
  assert.strictEqual(result.payload.destinations.length, 2);
  assert.strictEqual(result.payload.destinations[1].from, 'Edinburgh');
  assert.strictEqual(result.payload.destinations[1].to, 'Paris');
});

test('faceUpRefresh notification', () => {
  const result = np.parseNotification(TTR.BGANotification.FACE_UP_REFRESH, {
    cards: [
      { id: 50, location_arg: 1, type: 0 },
      { id: 51, location_arg: 2, type: 4 },
    ],
  });
  assert.strictEqual(result.eventType, 'faceUpRefresh');
  assert.strictEqual(result.payload.cards.length, 2);
  assert.strictEqual(result.payload.cards[0].color, 'locomotive');
  assert.strictEqual(result.payload.cards[1].color, 'yellow');
});

test('turnChanged notification', () => {
  const result = np.parseNotification(TTR.BGANotification.TURN_CHANGE, {
    active_player: 93963117,
  });
  assert.strictEqual(result.eventType, 'turnChanged');
  assert.strictEqual(result.payload.activePlayerId, '93963117');
});

test('scoreUpdated notification', () => {
  const result = np.parseNotification(TTR.BGANotification.SCORE_UPDATE, {
    player_id: 92238204,
    player_score: 11,
  });
  assert.strictEqual(result.eventType, 'scoreUpdated');
  assert.strictEqual(result.payload.playerId, '92238204');
  assert.strictEqual(result.payload.score, 11);
});

test('stationBuilt notification', () => {
  const result = np.parseNotification(TTR.BGANotification.STATION_BUILT, {
    playerId: 99193625,
    cityId: 30,
  });
  assert.strictEqual(result.eventType, 'stationBuilt');
  assert.strictEqual(result.payload.city, 'Paris');
});

test('tunnelAttempt notification', () => {
  const result = np.parseNotification(TTR.BGANotification.TUNNEL_ATTEMPT, {
    player_id: 92238204,
    route_id: 92,
    cards: [{ type: 5 }, { type: 0 }, { type: 2 }],
    extraCards: 1,
  });
  assert.strictEqual(result.eventType, 'tunnelAttempt');
  assert.strictEqual(result.payload.route.from, 'Paris');
  assert.strictEqual(result.payload.route.to, 'Zurich');
  assert.strictEqual(result.payload.route.isTunnel, true);
  assert.deepStrictEqual(result.payload.drawnCards, ['orange', 'locomotive', 'white']);
  assert.strictEqual(result.payload.extraNeeded, 1);
});

test('tunnelResult notification', () => {
  const result = np.parseNotification(TTR.BGANotification.TUNNEL_RESULT, {
    playerId: 92238204,
    routeId: 92,
    success: true,
  });
  assert.strictEqual(result.eventType, 'tunnelResult');
  assert.strictEqual(result.payload.success, true);
});

test('gameOver notification', () => {
  const result = np.parseNotification(TTR.BGANotification.GAME_END, {
    scores: { '92238204': 120, '93626536': 95 },
  });
  assert.strictEqual(result.eventType, 'gameOver');
  assert.deepStrictEqual(result.payload.scores, { '92238204': 120, '93626536': 95 });
});

/* ==================================================================== */
console.log(`\n  ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
