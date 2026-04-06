/**
 * @file Tests for GameState, PlayerState, and Dispatcher.
 * Uses real data from the BGA ground-truth fixture.
 *
 * Run: node tests/dispatcher.test.js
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
require('../dispatcher/dispatcher.js');

const TTR         = global.TTR;
const PlayerState = TTR.PlayerState;
const GameState   = TTR.GameState;
const Dispatcher  = TTR.Dispatcher;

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
const bgaGD   = fixture.rawGamedatas;

const MY_PID = '92238204';

/* ================================================================== */
console.log('\n=== PlayerState Tests ===\n');

test('constructor sets defaults', () => {
  const ps = new PlayerState({ id: '1', name: 'Alice' });
  assert.strictEqual(ps.id, '1');
  assert.strictEqual(ps.name, 'Alice');
  assert.strictEqual(ps.score, 0);
  assert.strictEqual(ps.trainsRemaining, 45);
  assert.strictEqual(ps.stationsRemaining, 3);
  assert.strictEqual(ps.handSize, 0);
});

test('handSize sums card counts', () => {
  const ps = new PlayerState({ id: '1', name: 'Bob' });
  ps.hand = { red: 3, blue: 2, locomotive: 1 };
  assert.strictEqual(ps.handSize, 6);
});

test('clone produces independent copy', () => {
  const ps = new PlayerState({ id: '1', name: 'Eve', score: 10 });
  ps.hand = { red: 5 };
  ps.destinations = [{ from: 'Paris', to: 'Berlin', points: 7 }];
  ps.claimedRouteIds = [1, 2];

  const copy = ps.clone();
  assert.deepStrictEqual(copy.hand, { red: 5 });
  assert.strictEqual(copy.destinations.length, 1);
  assert.deepStrictEqual(copy.claimedRouteIds, [1, 2]);

  copy.hand.red = 0;
  copy.destinations.push({ from: 'Wien', to: 'Moskva', points: 13 });
  copy.claimedRouteIds.push(3);

  assert.strictEqual(ps.hand.red, 5, 'original hand unchanged');
  assert.strictEqual(ps.destinations.length, 1, 'original destinations unchanged');
  assert.strictEqual(ps.claimedRouteIds.length, 2, 'original routes unchanged');
});

/* ================================================================== */
console.log('\n=== GameState Tests ===\n');

console.log('  --- initialization from BGA fixture ---');

let state;

test('initFromParsed populates from BGA fixture', () => {
  const np = new TTR.NetworkParser();
  np.init(bgaGD.map);
  const parsed = np.parseInitialState(bgaGD);

  state = new GameState();
  state.initFromParsed(parsed, MY_PID);

  assert.strictEqual(state.myPlayerId, MY_PID);
  assert.strictEqual(state.players.size, 4);
  assert.strictEqual(state.activePlayerId, '92238204');
  assert.strictEqual(state.turnPhase, TTR.TurnPhase.DREW_FIRST_CARD);
  assert.strictEqual(state.lastTurn, false);
});

test('player data matches fixture', () => {
  const me = state.me;
  assert.ok(me);
  assert.strictEqual(me.name, 'NSW22');
  assert.strictEqual(me.score, 4);
  assert.strictEqual(me.trainsRemaining, 42);
  assert.strictEqual(me.stationsRemaining, 3);
  assert.strictEqual(me.destinationCount, 4);

  const p2 = state.players.get('93963117');
  assert.strictEqual(p2.name, 'dannyhelada');
  assert.strictEqual(p2.trainsRemaining, 43);
});

test('claimed routes are populated', () => {
  assert.strictEqual(state.claimedRoutes.size, 3);
  const claim25 = state.claimedRoutes.get(25);
  assert.strictEqual(claim25.playerId, '93963117');
  assert.ok(claim25.route);
});

test('face-up cards are present', () => {
  assert.strictEqual(state.faceUpCards.length, 5);
});

test('deck counts are correct', () => {
  assert.strictEqual(state.trainDeckCount, 60);
  assert.strictEqual(state.destinationDeckCount, 28);
});

test('player order is correct', () => {
  assert.deepStrictEqual(state.playerOrder, ['99193625', '92238204', '93626536', '93963117']);
});

test('isMyTurn returns true when active player is me', () => {
  assert.strictEqual(state.isMyTurn, true);
});

test('toJSON produces serializable object', () => {
  const json = state.toJSON();
  assert.strictEqual(typeof json, 'object');
  assert.strictEqual(json.turnPhase, TTR.TurnPhase.DREW_FIRST_CARD);
  assert.strictEqual(json.claimedRouteCount, 3);
});

/* -------------------------------------------------------------- */
console.log('  --- event application ---');

test('routeClaimed updates state', () => {
  const before = state.claimedRoutes.size;
  state.applyEvent({
    eventType: 'routeClaimed',
    payload: {
      playerId: MY_PID,
      bgaRouteId: 1,
      route: { from: 'Bruxelles', to: 'Paris', length: 2, color: 'red' },
      cards: ['red', 'red'],
    },
  });

  assert.strictEqual(state.claimedRoutes.size, before + 1);
  assert.strictEqual(state.claimedRoutes.get(1).playerId, MY_PID);

  const me = state.me;
  assert.ok(me.claimedRouteIds.includes(1));
  assert.strictEqual(me.trainsRemaining, 40);
  assert.strictEqual(me.score, 4 + TTR.ROUTE_POINTS[2]);
});

test('cardPicked from face-up adds to hand and removes from display', () => {
  const me = state.me;
  const beforeBlue = me.hand['blue'] || 0;
  const slot = state.faceUpCards[0].slot;

  state.turnPhase = TTR.TurnPhase.AWAITING_ACTION;
  state.applyEvent({
    eventType: 'cardPicked',
    payload: { playerId: MY_PID, card: 'blue', fromDeck: false, slot },
  });

  assert.strictEqual(me.hand['blue'], beforeBlue + 1);
  assert.ok(!state.faceUpCards.some(c => c.slot === slot));
  assert.strictEqual(state.turnPhase, TTR.TurnPhase.DREW_FIRST_CARD);
});

test('cardPicked from deck decrements deck count', () => {
  const before = state.trainDeckCount;
  state.turnPhase = TTR.TurnPhase.DREW_FIRST_CARD;
  state.applyEvent({
    eventType: 'cardPicked',
    payload: { playerId: MY_PID, card: 'green', fromDeck: true, slot: null },
  });
  assert.strictEqual(state.trainDeckCount, before - 1);
  assert.strictEqual(state.turnPhase, TTR.TurnPhase.AWAITING_ACTION);
});

test('face-up locomotive pick does not advance turn phase', () => {
  state.turnPhase = TTR.TurnPhase.AWAITING_ACTION;
  state.applyEvent({
    eventType: 'cardPicked',
    payload: { playerId: MY_PID, card: 'locomotive', fromDeck: false, slot: 3 },
  });
  assert.strictEqual(state.turnPhase, TTR.TurnPhase.AWAITING_ACTION);
});

test('faceUpRefresh replaces all face-up cards', () => {
  state.applyEvent({
    eventType: 'faceUpRefresh',
    payload: {
      cards: [
        { bgaId: 10, slot: 1, color: 'red' },
        { bgaId: 11, slot: 2, color: 'orange' },
      ],
    },
  });
  assert.strictEqual(state.faceUpCards.length, 2);
  assert.strictEqual(state.faceUpCards[0].color, 'red');
});

test('turnChanged updates active player and phase', () => {
  state.applyEvent({
    eventType: 'turnChanged',
    payload: { activePlayerId: '93626536' },
  });
  assert.strictEqual(state.activePlayerId, '93626536');
  assert.strictEqual(state.turnPhase, TTR.TurnPhase.AWAITING_ACTION);
  assert.strictEqual(state.isMyTurn, false);
});

test('scoreUpdated changes player score', () => {
  state.applyEvent({
    eventType: 'scoreUpdated',
    payload: { playerId: '93626536', score: 25 },
  });
  assert.strictEqual(state.players.get('93626536').score, 25);
});

test('stationBuilt adds station and decrements remaining', () => {
  const before = state.players.get('99193625').stationsRemaining;
  state.applyEvent({
    eventType: 'stationBuilt',
    payload: { playerId: '99193625', bgaCityId: 30, city: 'Paris' },
  });
  assert.strictEqual(state.builtStations.length, 1);
  assert.strictEqual(state.builtStations[0].city, 'Paris');
  assert.strictEqual(state.players.get('99193625').stationsRemaining, before - 1);
});

test('ticketsDrawn decrements destination deck', () => {
  const before = state.destinationDeckCount;
  state.applyEvent({
    eventType: 'ticketsDrawn',
    payload: { playerId: MY_PID, count: 3, destinations: [] },
  });
  assert.strictEqual(state.destinationDeckCount, before - 3);
  assert.strictEqual(state.turnPhase, TTR.TurnPhase.DRAWING_TICKETS);
});

test('ticketsKept adds to my destinations', () => {
  const before = state.me.destinations.length;
  state.applyEvent({
    eventType: 'ticketsKept',
    payload: {
      playerId: MY_PID,
      keptCount: 2,
      destinations: [
        { bgaId: 5, from: 'Paris', to: 'Berlin', points: 7 },
        { bgaId: 8, from: 'Wien', to: 'Roma', points: 8 },
      ],
    },
  });
  assert.strictEqual(state.me.destinations.length, before + 2);
  assert.strictEqual(state.me.destinationCount, 6);
  assert.strictEqual(state.turnPhase, TTR.TurnPhase.AWAITING_ACTION);
});

test('tunnelAttempt sets phase to CLAIMING_ROUTE', () => {
  state.applyEvent({
    eventType: 'tunnelAttempt',
    payload: { playerId: MY_PID, bgaRouteId: 92, route: {}, drawnCards: ['orange'], extraNeeded: 1 },
  });
  assert.strictEqual(state.turnPhase, TTR.TurnPhase.CLAIMING_ROUTE);
});

test('tunnelResult success resets phase', () => {
  state.applyEvent({
    eventType: 'tunnelResult',
    payload: { playerId: MY_PID, bgaRouteId: 92, success: true },
  });
  assert.strictEqual(state.turnPhase, TTR.TurnPhase.AWAITING_ACTION);
});

test('gameOver sets GAME_OVER phase', () => {
  state.applyEvent({
    eventType: 'gameOver',
    payload: { scores: {} },
  });
  assert.strictEqual(state.turnPhase, TTR.TurnPhase.GAME_OVER);
});

test('unknown eventType returns false', () => {
  assert.strictEqual(state.applyEvent({ eventType: 'banana', payload: {} }), false);
});

test('null event returns false', () => {
  assert.strictEqual(state.applyEvent(null), false);
});

/* -------------------------------------------------------------- */
console.log('  --- graph filters ---');

test('availableRouteFilter excludes claimed routes', () => {
  const filter = state.availableRouteFilter();
  assert.strictEqual(filter({ bgaId: 1 }), false, 'route 1 is claimed');
  assert.strictEqual(filter({ bgaId: 9999 }), true, 'unclaimed route passes');
});

test('availableRouteFilter includes own claimed routes with allowPlayer', () => {
  const filter = state.availableRouteFilter(MY_PID);
  assert.strictEqual(filter({ bgaId: 1 }), true, 'own claimed route included');
});

test('playerRouteFilter keeps only that player\'s routes', () => {
  const filter = state.playerRouteFilter(MY_PID);
  assert.strictEqual(filter({ bgaId: 1 }), true, 'my route');
  assert.strictEqual(filter({ bgaId: 25 }), false, 'not my route');
  assert.strictEqual(filter({ bgaId: 9999 }), false, 'unclaimed route');
});

/* -------------------------------------------------------------- */
console.log('  --- lastTurn trigger ---');

test('lastTurn triggers when trains drop to threshold', () => {
  const freshState = new GameState();
  const np = new TTR.NetworkParser();
  np.init(bgaGD.map);
  freshState.initFromParsed(np.parseInitialState(bgaGD), MY_PID);

  const me = freshState.me;
  me.trainsRemaining = 4;

  freshState.applyEvent({
    eventType: 'routeClaimed',
    payload: {
      playerId: MY_PID,
      bgaRouteId: 50,
      route: { length: 2 },
      cards: ['red', 'red'],
    },
  });

  assert.strictEqual(me.trainsRemaining, 2);
  assert.strictEqual(freshState.lastTurn, true);
});

/* ================================================================== */
console.log('\n=== Dispatcher Tests ===\n');

console.log('  --- initialization ---');

test('initGame sets up parser, state, and emits stateInitialized', () => {
  const d = new Dispatcher();
  let emitted = null;
  d.on('stateInitialized', (payload) => { emitted = payload; });

  d.initGame(bgaGD, MY_PID);

  assert.strictEqual(d.ready, true);
  assert.strictEqual(d.state.myPlayerId, MY_PID);
  assert.strictEqual(d.state.players.size, 4);
  assert.ok(emitted);
  assert.strictEqual(emitted.turnPhase, TTR.TurnPhase.DREW_FIRST_CARD);
});

test('handleNotification does nothing before init', () => {
  const d = new Dispatcher();
  d.handleNotification(TTR.BGANotification.SCORE_UPDATE, {
    player_id: MY_PID, player_score: 99,
  });
  assert.strictEqual(d.state.players.size, 0);
});

/* -------------------------------------------------------------- */
console.log('  --- event flow ---');

let dispatcher;

test('setup dispatcher for event tests', () => {
  dispatcher = new Dispatcher();
  dispatcher.initGame(bgaGD, MY_PID);
});

test('handleNotification emits typed event', () => {
  let received = null;
  dispatcher.on('scoreUpdated', (payload) => { received = payload; });

  dispatcher.handleNotification(TTR.BGANotification.SCORE_UPDATE, {
    player_id: MY_PID, player_score: 50,
  });

  assert.ok(received);
  assert.strictEqual(received.score, 50);
  assert.strictEqual(dispatcher.state.me.score, 50);
});

test('handleNotification emits stateChanged meta-event', () => {
  let meta = null;
  dispatcher.on('stateChanged', (payload) => { meta = payload; });

  dispatcher.handleNotification(TTR.BGANotification.SCORE_UPDATE, {
    player_id: '93626536', player_score: 30,
  });

  assert.ok(meta);
  assert.strictEqual(meta.eventType, 'scoreUpdated');
  assert.strictEqual(meta.payload.score, 30);
});

test('myTurnReady emitted when it becomes my turn', () => {
  dispatcher.state.activePlayerId = '93626536';
  dispatcher.state.turnPhase = TTR.TurnPhase.AWAITING_ACTION;

  let turnState = null;
  dispatcher.on('myTurnReady', (st) => { turnState = st; });

  dispatcher.handleNotification(TTR.BGANotification.TURN_CHANGE, {
    active_player: MY_PID,
  });

  assert.ok(turnState);
  assert.strictEqual(turnState.activePlayerId, MY_PID);
});

test('myTurnReady NOT emitted for other player\'s turn', () => {
  let fired = false;
  const cb = () => { fired = true; };
  dispatcher.on('myTurnReady', cb);

  dispatcher.handleNotification(TTR.BGANotification.TURN_CHANGE, {
    active_player: '93963117',
  });

  assert.strictEqual(fired, false);
  dispatcher.off('myTurnReady', cb);
});

test('on/off correctly manages listeners', () => {
  let count = 0;
  const cb = () => { count++; };

  dispatcher.on('scoreUpdated', cb);
  dispatcher.handleNotification(TTR.BGANotification.SCORE_UPDATE, {
    player_id: MY_PID, player_score: 55,
  });
  assert.strictEqual(count, 1);

  dispatcher.off('scoreUpdated', cb);
  dispatcher.handleNotification(TTR.BGANotification.SCORE_UPDATE, {
    player_id: MY_PID, player_score: 60,
  });
  assert.strictEqual(count, 1, 'listener was removed');
});

test('handleNotificationBatch processes multiple notifications', () => {
  const d = new Dispatcher();
  d.initGame(bgaGD, MY_PID);

  const events = [];
  d.on('stateChanged', (e) => events.push(e.eventType));

  d.handleNotificationBatch([
    { type: TTR.BGANotification.SCORE_UPDATE, args: { player_id: MY_PID, player_score: 10 } },
    { type: TTR.BGANotification.TURN_CHANGE, args: { active_player: '93626536' } },
    { type: TTR.BGANotification.SCORE_UPDATE, args: { player_id: '93626536', player_score: 20 } },
  ]);

  assert.deepStrictEqual(events, ['scoreUpdated', 'turnChanged', 'scoreUpdated']);
  assert.strictEqual(d.state.activePlayerId, '93626536');
});

test('listener errors are caught and do not block other listeners', () => {
  const d = new Dispatcher();
  d.initGame(bgaGD, MY_PID);

  let secondFired = false;
  d.on('scoreUpdated', () => { throw new Error('intentional'); });
  d.on('scoreUpdated', () => { secondFired = true; });

  const origError = console.error;
  const errors = [];
  console.error = (...args) => errors.push(args);

  d.handleNotification(TTR.BGANotification.SCORE_UPDATE, {
    player_id: MY_PID, player_score: 99,
  });

  console.error = origError;

  assert.strictEqual(secondFired, true, 'second listener still ran');
  assert.ok(errors.length > 0, 'error was logged');
});

/* ==================================================================== */
console.log(`\n  ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
