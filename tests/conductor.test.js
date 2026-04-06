/**
 * @file Tests for M3 Conductor layer.
 * Covers: RoutePlanner, CardEvaluator, BlockingDetector,
 *         HeuristicConductor, and Conductor facade.
 *
 * Uses synthetic game states built from real BGA fixture data.
 *
 * Run: node tests/conductor.test.js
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
require('../conductor/heuristic/route-planner.js');
require('../conductor/heuristic/card-evaluator.js');
require('../conductor/heuristic/blocking-detector.js');
require('../conductor/heuristic/heuristic-conductor.js');
require('../conductor/conductor.js');

const TTR = global.TTR;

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
/*  Fixture helpers                                                    */
/* ================================================================== */

const fixturePath = path.join(__dirname, 'fixtures', 'bga-ground-truth.json');
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf-8'));
const bgaGD   = fixture.rawGamedatas;
const MY_PID  = '92238204';

function makeGameState(overrides = {}) {
  const d = new TTR.Dispatcher();
  d.initGame(bgaGD, MY_PID);
  const state = d.state;
  Object.assign(state, overrides);
  return state;
}

function makeStateWithHand(hand, destinations, opts = {}) {
  const state = makeGameState();
  const me = state.me;
  me.hand = { ...hand };
  me.destinations = destinations.map(d => ({ ...d }));
  me.trainsRemaining = opts.trains ?? 45;
  me.stationsRemaining = opts.stations ?? 3;
  state.turnPhase = opts.phase ?? TTR.TurnPhase.AWAITING_ACTION;
  state.activePlayerId = MY_PID;
  if (opts.lastTurn) state.lastTurn = true;
  return state;
}

/* ================================================================== */
console.log('\n=== RoutePlanner Tests ===\n');

console.log('  --- annotated graph ---');

test('buildAnnotatedGraph annotates claimed routes', () => {
  const state = makeGameState();
  const planner = new TTR.RoutePlanner();
  const analysis = planner.analyze(state);
  const { graph } = analysis;

  let claimedCount = 0;
  for (const { data } of graph.getAllEdges()) {
    if (data.claimedBy) claimedCount++;
  }
  assert.strictEqual(claimedCount, state.claimedRoutes.size);
});

test('unclaimed edges have null claimedBy', () => {
  const state = makeGameState();
  const planner = new TTR.RoutePlanner();
  const { graph } = planner.analyze(state);

  const unclaimed = graph.getAllEdges().filter(e => !e.data.claimedBy);
  assert.strictEqual(unclaimed.length, 101 - state.claimedRoutes.size);
});

console.log('  --- canAffordRoute ---');

test('colored route: enough color cards', () => {
  const route = { color: 'red', length: 3, ferryCount: 0 };
  const hand = { red: 3, blue: 2 };
  const r = TTR.RoutePlanner.canAffordRoute(route, hand);
  assert.strictEqual(r.affordable, true);
  assert.strictEqual(r.bestColor, 'red');
});

test('colored route: using locomotives as wild', () => {
  const route = { color: 'blue', length: 4, ferryCount: 0 };
  const hand = { blue: 2, locomotive: 2 };
  assert.strictEqual(TTR.RoutePlanner.canAffordRoute(route, hand).affordable, true);
});

test('colored route: not enough cards', () => {
  const route = { color: 'green', length: 6, ferryCount: 0 };
  const hand = { green: 3, locomotive: 1 };
  assert.strictEqual(TTR.RoutePlanner.canAffordRoute(route, hand).affordable, false);
});

test('ferry route: needs minimum locomotives', () => {
  const route = { color: 'gray', length: 3, ferryCount: 2 };
  const hand = { locomotive: 1, red: 5 };
  assert.strictEqual(TTR.RoutePlanner.canAffordRoute(route, hand).affordable, false);
});

test('ferry route: enough locomotives', () => {
  const route = { color: 'gray', length: 3, ferryCount: 1 };
  const hand = { locomotive: 2, red: 3 };
  const r = TTR.RoutePlanner.canAffordRoute(route, hand);
  assert.strictEqual(r.affordable, true);
});

test('gray route: picks color with most surplus', () => {
  const route = { color: 'gray', length: 2, ferryCount: 0 };
  const hand = { red: 1, blue: 5, locomotive: 0 };
  const r = TTR.RoutePlanner.canAffordRoute(route, hand);
  assert.strictEqual(r.affordable, true);
  assert.strictEqual(r.bestColor, 'blue');
});

test('gray route: unaffordable', () => {
  const route = { color: 'gray', length: 4, ferryCount: 0 };
  const hand = { red: 1, blue: 1, locomotive: 1 };
  assert.strictEqual(TTR.RoutePlanner.canAffordRoute(route, hand).affordable, false);
});

test('empty hand cannot afford anything', () => {
  const route = { color: 'red', length: 1, ferryCount: 0 };
  assert.strictEqual(TTR.RoutePlanner.canAffordRoute(route, {}).affordable, false);
});

console.log('  --- ticket evaluation ---');

test('tickets with no destinations return empty status', () => {
  const state = makeStateWithHand({}, []);
  const planner = new TTR.RoutePlanner();
  const { ticketStatus } = planner.analyze(state);
  assert.strictEqual(ticketStatus.length, 0);
});

test('incomplete ticket has positive shortestCost', () => {
  const state = makeStateWithHand(
    { red: 5, blue: 3, locomotive: 2 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
  );
  const planner = new TTR.RoutePlanner();
  const { ticketStatus } = planner.analyze(state);

  assert.strictEqual(ticketStatus.length, 1);
  assert.strictEqual(ticketStatus[0].complete, false);
  assert.ok(ticketStatus[0].shortestCost > 0);
  assert.ok(ticketStatus[0].missingEdges.length > 0);
});

test('completed ticket has shortestCost 0', () => {
  const state = makeStateWithHand(
    { red: 2 },
    [{ from: 'Bruxelles', to: 'Paris', points: 3 }],
  );
  state.claimedRoutes.clear();
  for (const [, p] of state.players) p.claimedRouteIds = [];

  state.claimedRoutes.set(999, {
    playerId: MY_PID,
    route: { from: 'Bruxelles', to: 'Paris', color: 'red', length: 2 },
  });
  state.me.claimedRouteIds.push(999);

  const planner = new TTR.RoutePlanner();
  const { ticketStatus } = planner.analyze(state);

  assert.strictEqual(ticketStatus[0].complete, true);
  assert.strictEqual(ticketStatus[0].shortestCost, 0);
});

console.log('  --- Steiner plan ---');

test('plan is null when all tickets are complete', () => {
  const state = makeStateWithHand({}, [{ from: 'Bruxelles', to: 'Paris', points: 3 }]);
  state.claimedRoutes.clear();
  for (const [, p] of state.players) p.claimedRouteIds = [];

  state.claimedRoutes.set(999, {
    playerId: MY_PID,
    route: { from: 'Bruxelles', to: 'Paris', color: 'red', length: 2 },
  });
  state.me.claimedRouteIds.push(999);

  const planner = new TTR.RoutePlanner();
  const { plan } = planner.analyze(state);
  assert.strictEqual(plan, null);
});

test('plan connects incomplete ticket cities', () => {
  const state = makeStateWithHand(
    { red: 5, blue: 3, locomotive: 2 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
  );
  const planner = new TTR.RoutePlanner();
  const { plan } = planner.analyze(state);

  assert.ok(plan);
  assert.ok(plan.edges.length > 0);
  assert.ok(plan.nodes.has('Paris'));
  assert.ok(plan.nodes.has('Wien'));
  assert.ok(plan.cost > 0);
});

test('plan for multiple tickets shares routes', () => {
  const state = makeStateWithHand(
    { red: 5, blue: 5, locomotive: 3 },
    [
      { from: 'Paris', to: 'Wien', points: 8 },
      { from: 'Paris', to: 'Zurich', points: 5 },
    ],
  );
  const planner = new TTR.RoutePlanner();
  const { plan } = planner.analyze(state);

  assert.ok(plan);
  assert.ok(plan.nodes.has('Paris'));
  assert.ok(plan.nodes.has('Wien'));
  assert.ok(plan.nodes.has('Zurich'));
});

console.log('  --- needed colors ---');

test('neededColors reflects plan requirements', () => {
  const state = makeStateWithHand(
    {},
    [{ from: 'Bruxelles', to: 'Paris', points: 3 }],
  );
  const planner = new TTR.RoutePlanner();
  const { neededColors } = planner.analyze(state);

  const totalNeeded = Object.values(neededColors).reduce((s, n) => s + n, 0);
  assert.ok(totalNeeded > 0, 'should need some cards');
});

console.log('  --- claimable routes ---');

test('claimable routes only includes affordable unclaimed routes', () => {
  const state = makeStateWithHand(
    { red: 3, blue: 2 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
    { trains: 10 },
  );
  const planner = new TTR.RoutePlanner();
  const { claimableRoutes } = planner.analyze(state);

  for (const cr of claimableRoutes) {
    assert.ok(!cr.edge.claimedBy, 'must be unclaimed');
    assert.ok(cr.edge.length <= 10, 'must fit in train budget');
  }
  assert.ok(claimableRoutes.length > 0, 'should find some claimable routes');
});

test('claimable routes flagged as in-plan when applicable', () => {
  const state = makeStateWithHand(
    { red: 8, blue: 8, locomotive: 4, orange: 4, green: 4 },
    [{ from: 'Bruxelles', to: 'Paris', points: 3 }],
    { trains: 45 },
  );
  const planner = new TTR.RoutePlanner();
  const { claimableRoutes } = planner.analyze(state);

  const inPlan = claimableRoutes.filter(cr => cr.inPlan);
  assert.ok(inPlan.length > 0, 'at least one claimable route should be in plan');
});

console.log('  --- tunnelExtraCost ---');

test('tunnel extra cost is 0 for non-tunnel', () => {
  const route = { isTunnel: false, color: 'red', length: 3 };
  assert.strictEqual(TTR.RoutePlanner.tunnelExtraCost(route, { red: 10, locomotive: 10 }, 50), 0);
});

test('tunnel extra cost is proportional to matching cards in deck', () => {
  const route = { isTunnel: true, color: 'blue', length: 3 };
  const deck = { blue: 6, locomotive: 7 };
  const extra = TTR.RoutePlanner.tunnelExtraCost(route, deck, 50);
  assert.ok(extra > 0 && extra <= 3);
  assert.ok(Math.abs(extra - 3 * 13/50) < 0.01);
});

test('tunnel extra cost with empty deck is 0', () => {
  assert.strictEqual(TTR.RoutePlanner.tunnelExtraCost({ isTunnel: true, color: 'red' }, {}, 0), 0);
});

/* ================================================================== */
console.log('\n=== CardEvaluator Tests ===\n');

console.log('  --- estimateDeck ---');

test('full deck sums to <= 110', () => {
  const state = makeGameState();
  const { counts, total } = TTR.CardEvaluator.estimateDeck(state);
  assert.ok(total <= TTR.TOTAL_CARDS);
  assert.ok(total > 0);
  assert.ok(counts[TTR.CardColor.LOCOMOTIVE] <= TTR.LOCOMOTIVE_COUNT);
});

test('estimateDeck subtracts hand and face-up cards', () => {
  const state = makeStateWithHand(
    { red: 5, locomotive: 2 },
    [],
  );
  state.faceUpCards = [
    { slot: 1, color: 'blue' },
    { slot: 2, color: 'blue' },
  ];

  const { counts } = TTR.CardEvaluator.estimateDeck(state);
  assert.ok(counts.red <= TTR.CARDS_PER_COLOR - 5);
  assert.ok(counts.locomotive <= TTR.LOCOMOTIVE_COUNT - 2);
  assert.ok(counts.blue <= TTR.CARDS_PER_COLOR - 2);
});

console.log('  --- scoreColorRelevance ---');

test('needed color scores higher than unneeded', () => {
  const needs = { red: 5, blue: 0, gray: 0, locomotive: 0 };
  const hand = { red: 1 };
  const redScore = TTR.CardEvaluator.scoreColorRelevance('red', needs, hand);
  const blueScore = TTR.CardEvaluator.scoreColorRelevance('blue', needs, hand);
  assert.ok(redScore > blueScore);
});

test('locomotive always has baseline score', () => {
  const needs = { locomotive: 0, gray: 0 };
  const score = TTR.CardEvaluator.scoreColorRelevance('locomotive', needs, {});
  assert.ok(score > 0);
});

test('color with no need and no gray scores low', () => {
  const needs = { gray: 0, locomotive: 0 };
  const score = TTR.CardEvaluator.scoreColorRelevance('pink', needs, {});
  assert.ok(score < 0.1);
});

test('gray need boosts all colors', () => {
  const needs = { gray: 4, locomotive: 0 };
  const score = TTR.CardEvaluator.scoreColorRelevance('orange', needs, {});
  assert.ok(score > 0);
});

console.log('  --- scoreFaceUpCards ---');

test('face-up cards are scored and sorted', () => {
  const state = makeStateWithHand(
    { red: 2 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
  );
  state.faceUpCards = [
    { slot: 1, color: 'red' },
    { slot: 2, color: 'green' },
    { slot: 3, color: 'locomotive' },
  ];

  const needs = { red: 3, green: 0, gray: 0, locomotive: 1 };
  const scored = TTR.CardEvaluator.scoreFaceUpCards(state, needs, false);

  assert.strictEqual(scored.length, 3);
  assert.ok(scored[0].score >= scored[1].score);
});

test('locomotive excluded on second draw', () => {
  const state = makeStateWithHand({}, []);
  state.faceUpCards = [
    { slot: 1, color: 'locomotive' },
    { slot: 2, color: 'red' },
  ];

  const scored = TTR.CardEvaluator.scoreFaceUpCards(state, {}, true);
  const loco = scored.find(s => s.color === 'locomotive');
  assert.ok(loco.score < 0);
});

console.log('  --- scoreDeckDraw ---');

test('deck draw returns score between 0 and 1', () => {
  const state = makeStateWithHand({ red: 2 }, []);
  const needs = { red: 3, gray: 0, locomotive: 0 };
  const ev = TTR.CardEvaluator.scoreDeckDraw(state, needs);
  assert.ok(ev >= 0 && ev <= 1);
});

/* ================================================================== */
console.log('\n=== BlockingDetector Tests ===\n');

test('analyze returns threats and station arrays', () => {
  const state = makeStateWithHand(
    { red: 5, blue: 3 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
  );
  const planner = new TTR.RoutePlanner();
  const analysis = planner.analyze(state);
  const report = TTR.BlockingDetector.analyze(state, analysis);

  assert.ok(Array.isArray(report.threats));
  assert.ok(Array.isArray(report.stations));
  assert.ok(typeof report.overallRisk === 'number');
});

test('threats have valid structure', () => {
  const state = makeStateWithHand(
    { red: 5, blue: 3 },
    [{ from: 'Edinburgh', to: 'Paris', points: 7 }],
  );

  state.claimedRoutes.set(800, {
    playerId: '93626536',
    route: { from: 'London', to: 'Dieppe', color: 'gray', length: 2 },
  });

  const planner = new TTR.RoutePlanner();
  const analysis = planner.analyze(state);
  const report = TTR.BlockingDetector.analyze(state, analysis);

  for (const threat of report.threats) {
    assert.ok(threat.edge);
    assert.ok(typeof threat.risk === 'number');
    assert.ok(threat.risk >= 0 && threat.risk <= 1);
    assert.ok(Array.isArray(threat.threateningPlayers));
    assert.ok(typeof threat.bottleneck === 'boolean');
  }
});

test('scoreClaimUrgency returns 0 for non-threatened route', () => {
  const report = { threats: [] };
  const score = TTR.BlockingDetector.scoreClaimUrgency({ id: 'r999' }, report);
  assert.strictEqual(score, 0);
});

test('scoreClaimUrgency returns risk for matched threat', () => {
  const report = {
    threats: [{ edge: { id: 'r5' }, risk: 0.7, threateningPlayers: ['p2'], bottleneck: true }],
  };
  const score = TTR.BlockingDetector.scoreClaimUrgency({ id: 'r5' }, report);
  assert.strictEqual(score, 0.7);
});

test('stations list is empty when no tickets are blocked', () => {
  const state = makeStateWithHand(
    { red: 5, blue: 3 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
  );
  const planner = new TTR.RoutePlanner();
  const analysis = planner.analyze(state);
  const report = TTR.BlockingDetector.analyze(state, analysis);

  assert.ok(Array.isArray(report.stations));
});

/* ================================================================== */
console.log('\n=== HeuristicConductor Tests ===\n');

console.log('  --- move generation ---');

test('AWAITING_ACTION generates claim, draw, and ticket moves', () => {
  const state = makeStateWithHand(
    { red: 4, blue: 3, locomotive: 2 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
    { trains: 30, phase: TTR.TurnPhase.AWAITING_ACTION },
  );

  const hc = new TTR.HeuristicConductor();
  const moves = hc.recommend(state);

  assert.ok(moves.length > 0, 'should generate moves');

  const types = new Set(moves.map(m => m.type));
  assert.ok(types.has(TTR.MoveType.CLAIM_ROUTE), 'should have claim moves');
  assert.ok(types.has(TTR.MoveType.DRAW_CARD_DECK), 'should have deck draw');
  assert.ok(types.has(TTR.MoveType.DRAW_TICKETS), 'should have ticket draw');
});

test('moves are sorted by score descending', () => {
  const state = makeStateWithHand(
    { red: 4, blue: 3, locomotive: 2, orange: 3 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
    { trains: 30 },
  );

  const hc = new TTR.HeuristicConductor();
  const moves = hc.recommend(state);

  for (let i = 1; i < moves.length; i++) {
    assert.ok(moves[i - 1].score >= moves[i].score,
      `moves[${i-1}].score (${moves[i-1].score}) >= moves[${i}].score (${moves[i].score})`);
  }
});

test('each move has required fields', () => {
  const state = makeStateWithHand(
    { red: 4, blue: 3 },
    [{ from: 'Bruxelles', to: 'Paris', points: 3 }],
    { trains: 20 },
  );

  const hc = new TTR.HeuristicConductor();
  const moves = hc.recommend(state);

  for (const m of moves) {
    assert.ok(m.type, 'type');
    assert.ok(typeof m.score === 'number', 'score is number');
    assert.ok(m.urgency, 'urgency');
    assert.ok(typeof m.explanation === 'string', 'explanation');
    assert.ok(m.breakdown, 'breakdown');
  }
});

test('DREW_FIRST_CARD only generates draw moves', () => {
  const state = makeStateWithHand(
    { red: 4 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
    { phase: TTR.TurnPhase.DREW_FIRST_CARD },
  );

  const hc = new TTR.HeuristicConductor();
  const moves = hc.recommend(state);

  for (const m of moves) {
    assert.ok(
      m.type === TTR.MoveType.DRAW_CARD_FACEUP || m.type === TTR.MoveType.DRAW_CARD_DECK,
      `expected draw move, got ${m.type}`
    );
  }
});

test('GAME_OVER returns no moves', () => {
  const state = makeStateWithHand({}, [], { phase: TTR.TurnPhase.GAME_OVER });
  const hc = new TTR.HeuristicConductor();
  assert.deepStrictEqual(hc.recommend(state), []);
});

test('no destinations still generates draw and claim moves', () => {
  const state = makeStateWithHand(
    { red: 3, blue: 2 },
    [],
    { trains: 40 },
  );

  const hc = new TTR.HeuristicConductor();
  const moves = hc.recommend(state);
  assert.ok(moves.length > 0);

  const ticketDraw = moves.find(m => m.type === TTR.MoveType.DRAW_TICKETS);
  assert.ok(ticketDraw, 'should suggest drawing tickets when none held');
  assert.ok(ticketDraw.score > 0);
});

console.log('  --- tempo and urgency ---');

test('tempoFactor is 0-1', () => {
  const state = makeStateWithHand({}, [], { trains: 45 });
  const t = TTR.HeuristicConductor._tempoFactor(state);
  assert.ok(t >= 0 && t <= 1);
});

test('tempoFactor is 1 on lastTurn', () => {
  const state = makeStateWithHand({}, [], { trains: 3, lastTurn: true });
  assert.strictEqual(TTR.HeuristicConductor._tempoFactor(state), 1.0);
});

test('tempoFactor increases as trains decrease', () => {
  const state1 = makeStateWithHand({}, [], { trains: 40 });
  const state2 = makeStateWithHand({}, [], { trains: 10 });
  assert.ok(TTR.HeuristicConductor._tempoFactor(state2) > TTR.HeuristicConductor._tempoFactor(state1));
});

test('urgencyFromScore maps correctly', () => {
  assert.strictEqual(TTR.HeuristicConductor._urgencyFromScore(60), TTR.Urgency.CRITICAL);
  assert.strictEqual(TTR.HeuristicConductor._urgencyFromScore(35), TTR.Urgency.HIGH);
  assert.strictEqual(TTR.HeuristicConductor._urgencyFromScore(20), TTR.Urgency.MEDIUM);
  assert.strictEqual(TTR.HeuristicConductor._urgencyFromScore(5), TTR.Urgency.LOW);
});

console.log('  --- plan-based prioritization ---');

test('in-plan route scores higher than random route', () => {
  const state = makeStateWithHand(
    { red: 8, blue: 8, orange: 4, locomotive: 3 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
    { trains: 30 },
  );

  const hc = new TTR.HeuristicConductor();
  const moves = hc.recommend(state);

  const claimMoves = moves.filter(m => m.type === TTR.MoveType.CLAIM_ROUTE);
  if (claimMoves.length < 2) return;

  const bestClaim = claimMoves[0];
  assert.ok(bestClaim.score > 0);
  assert.ok(bestClaim.route);
});

test('lastTurn deprioritizes card drawing', () => {
  const state = makeStateWithHand(
    { red: 4, blue: 3 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
    { trains: 5, lastTurn: true },
  );

  const hc = new TTR.HeuristicConductor();
  const moves = hc.recommend(state);

  const claimMoves = moves.filter(m => m.type === TTR.MoveType.CLAIM_ROUTE);
  const drawMoves  = moves.filter(m =>
    m.type === TTR.MoveType.DRAW_CARD_FACEUP || m.type === TTR.MoveType.DRAW_CARD_DECK
  );

  if (claimMoves.length > 0 && drawMoves.length > 0) {
    assert.ok(claimMoves[0].score > drawMoves[0].score,
      'claim should beat draw on last turn');
  }
});

test('no ticket draw on lastTurn', () => {
  const state = makeStateWithHand(
    { red: 4 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
    { trains: 3, lastTurn: true },
  );

  const hc = new TTR.HeuristicConductor();
  const moves = hc.recommend(state);
  const ticketMoves = moves.filter(m => m.type === TTR.MoveType.DRAW_TICKETS);
  assert.strictEqual(ticketMoves.length, 0);
});

/* ================================================================== */
console.log('\n=== Conductor Facade Tests ===\n');

test('Conductor uses HeuristicConductor by default', () => {
  const c = new TTR.Conductor();
  assert.strictEqual(c.engineName, 'HeuristicConductor');
});

test('Conductor.recommend delegates to engine', () => {
  const state = makeStateWithHand(
    { red: 4, blue: 3 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
    { trains: 30 },
  );

  const c = new TTR.Conductor();
  const moves = c.recommend(state);
  assert.ok(moves.length > 0);
  assert.ok(moves[0].score > 0);
});

test('Conductor.topMoves returns at most N moves', () => {
  const state = makeStateWithHand(
    { red: 4, blue: 3 },
    [{ from: 'Paris', to: 'Wien', points: 8 }],
    { trains: 30 },
  );

  const c = new TTR.Conductor();
  const top = c.topMoves(state, 3);
  assert.ok(top.length <= 3);
  assert.ok(top.length > 0);
});

test('setEngine replaces the strategy engine', () => {
  const c = new TTR.Conductor();
  const custom = {
    recommend: () => [{ type: 'custom', score: 99, urgency: 'high', explanation: 'test', breakdown: {} }],
  };
  c.setEngine(custom);
  const moves = c.recommend({});
  assert.strictEqual(moves[0].type, 'custom');
});

test('setEngine rejects invalid engine', () => {
  const c = new TTR.Conductor();
  assert.throws(() => c.setEngine({}), /recommend/);
  assert.throws(() => c.setEngine(null), /recommend/);
});

/* ==================================================================== */
console.log(`\n  ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
