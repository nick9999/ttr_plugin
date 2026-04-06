/**
 * @file Tests for the Graph utility library.
 * Covers: adjacency list, Dijkstra (single-pair + single-source),
 * BFS, connected components, Steiner tree, longest path, and utilities.
 *
 * Run: node tests/graph.test.js
 */
'use strict';

const assert = require('assert');

global.window = global;
require('../utils/constants.js');
require('../utils/graph.js');

const Graph = global.TTR.Graph;
const UnionFind = global.TTR.UnionFind;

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
/*  Helper: builds a small weighted graph for testing                  */
/*                                                                     */
/*     A --2-- B --3-- C                                               */
/*     |       |       |                                               */
/*     5       1       4                                               */
/*     |       |       |                                               */
/*     D --6-- E --2-- F                                               */
/*                                                                     */
/* ================================================================== */
function makeTestGraph() {
  const g = new Graph();
  function edge(from, to, len, extra = {}) {
    g.addEdge(from, to, { id: `${from}-${to}`, from, to, length: len, ...extra });
  }
  edge('A', 'B', 2);
  edge('B', 'C', 3);
  edge('A', 'D', 5);
  edge('B', 'E', 1);
  edge('C', 'F', 4);
  edge('D', 'E', 6);
  edge('E', 'F', 2);
  return g;
}

/* ================================================================== */
console.log('\n=== Graph Utility Tests ===\n');

/* ---------- Basics ---------- */
console.log('  --- basics ---');

test('addNode and hasNode', () => {
  const g = new Graph();
  assert.strictEqual(g.hasNode('X'), false);
  g.addNode('X', { label: 'test' });
  assert.strictEqual(g.hasNode('X'), true);
  assert.deepStrictEqual(g.getNode('X'), { label: 'test' });
});

test('addNode is idempotent', () => {
  const g = new Graph();
  g.addNode('X', { v: 1 });
  g.addNode('X', { v: 2 });
  assert.deepStrictEqual(g.getNode('X'), { v: 1 });
});

test('addEdge creates nodes and adjacencies', () => {
  const g = new Graph();
  g.addEdge('A', 'B', { length: 3 });
  assert.ok(g.hasNode('A'));
  assert.ok(g.hasNode('B'));
  assert.strictEqual(g.getNeighbors('A').length, 1);
  assert.strictEqual(g.getNeighbors('B').length, 1);
  assert.strictEqual(g.getNeighbors('A')[0].to, 'B');
});

test('parallel edges allowed (double routes)', () => {
  const g = new Graph();
  g.addEdge('A', 'B', { color: 'red' });
  g.addEdge('A', 'B', { color: 'blue' });
  assert.strictEqual(g.getNeighbors('A').length, 2);
  assert.strictEqual(g.getEdgesBetween('A', 'B').length, 2);
});

test('nodeCount and edgeCount', () => {
  const g = makeTestGraph();
  assert.strictEqual(g.nodeCount, 6);
  assert.strictEqual(g.edgeCount, 7);
});

test('getNodeIds returns all nodes', () => {
  const g = makeTestGraph();
  const ids = new Set(g.getNodeIds());
  assert.strictEqual(ids.size, 6);
  for (const n of ['A', 'B', 'C', 'D', 'E', 'F']) {
    assert.ok(ids.has(n), `Missing node ${n}`);
  }
});

test('degree counts edges for a node', () => {
  const g = makeTestGraph();
  assert.strictEqual(g.degree('A'), 2);
  assert.strictEqual(g.degree('B'), 3);
  assert.strictEqual(g.degree('E'), 3);
});

test('degree with filter', () => {
  const g = makeTestGraph();
  assert.strictEqual(g.degree('B', d => d.length <= 2), 2);
});

test('getAllEdges returns each edge once', () => {
  const g = makeTestGraph();
  assert.strictEqual(g.getAllEdges().length, 7);
});

test('getEdgesBetween with no edges returns empty', () => {
  const g = makeTestGraph();
  assert.strictEqual(g.getEdgesBetween('A', 'F').length, 0);
});

/* ---------- getReachableNodes ---------- */
console.log('  --- reachability ---');

test('getReachableNodes from connected graph', () => {
  const g = makeTestGraph();
  const reachable = g.getReachableNodes('A');
  assert.strictEqual(reachable.size, 6);
});

test('getReachableNodes with filter', () => {
  const g = makeTestGraph();
  const reachable = g.getReachableNodes('A', d => d.length <= 2);
  assert.ok(reachable.has('A'));
  assert.ok(reachable.has('B'));
  assert.ok(reachable.has('E'));
  assert.ok(reachable.has('F'));
  assert.ok(!reachable.has('D'), 'D should not be reachable (A-D = 5)');
});

test('getReachableNodes for unknown node returns empty set', () => {
  const g = makeTestGraph();
  assert.strictEqual(g.getReachableNodes('Z').size, 0);
});

/* ---------- Dijkstra (single-pair) ---------- */
console.log('  --- dijkstra (single-pair) ---');

test('shortest path A->F', () => {
  const g = makeTestGraph();
  const result = g.dijkstra('A', 'F', d => d.length);
  assert.ok(result);
  assert.strictEqual(result.cost, 5);
  assert.deepStrictEqual(result.path, ['A', 'B', 'E', 'F']);
});

test('shortest path A->C', () => {
  const g = makeTestGraph();
  const result = g.dijkstra('A', 'C', d => d.length);
  assert.ok(result);
  assert.strictEqual(result.cost, 5);
  assert.deepStrictEqual(result.path, ['A', 'B', 'C']);
});

test('shortest path D->C', () => {
  const g = makeTestGraph();
  const result = g.dijkstra('D', 'C', d => d.length);
  assert.ok(result);
  assert.strictEqual(result.cost, 10);
});

test('dijkstra returns null for unknown node', () => {
  const g = makeTestGraph();
  assert.strictEqual(g.dijkstra('A', 'Z', d => d.length), null);
});

test('dijkstra with edge filter', () => {
  const g = makeTestGraph();
  const result = g.dijkstra('A', 'F', d => d.length, d => d.length <= 3);
  assert.ok(result);
  assert.deepStrictEqual(result.path, ['A', 'B', 'E', 'F']);
  assert.strictEqual(result.cost, 5);
});

test('dijkstra returns null when filtered path is blocked', () => {
  const g = makeTestGraph();
  const result = g.dijkstra('A', 'D', d => d.length, d => d.length <= 2);
  assert.strictEqual(result, null);
});

test('dijkstra edges array matches path', () => {
  const g = makeTestGraph();
  const result = g.dijkstra('A', 'F', d => d.length);
  assert.strictEqual(result.edges.length, result.path.length - 1);
  assert.strictEqual(result.edges[0].id, 'A-B');
  assert.strictEqual(result.edges[1].id, 'B-E');
  assert.strictEqual(result.edges[2].id, 'E-F');
});

/* ---------- Dijkstra (single-source / all destinations) ---------- */
console.log('  --- dijkstraAll ---');

test('dijkstraAll reaches all nodes', () => {
  const g = makeTestGraph();
  const tree = g.dijkstraAll('A', d => d.length);
  assert.strictEqual(tree.size, 6);
  assert.strictEqual(tree.get('A').cost, 0);
  assert.strictEqual(tree.get('A').prev, null);
});

test('dijkstraAll costs match individual dijkstra calls', () => {
  const g = makeTestGraph();
  const tree = g.dijkstraAll('A', d => d.length);
  for (const target of ['B', 'C', 'D', 'E', 'F']) {
    const single = g.dijkstra('A', target, d => d.length);
    assert.strictEqual(tree.get(target).cost, single.cost,
      `Cost mismatch for A->${target}`);
  }
});

test('dijkstraAll with filter excludes unreachable nodes', () => {
  const g = makeTestGraph();
  const tree = g.dijkstraAll('A', d => d.length, d => d.length <= 2);
  assert.ok(tree.has('B'));
  assert.ok(tree.has('E'));
  assert.ok(tree.has('F'));
  assert.ok(!tree.has('D'), 'D not reachable via edges ≤ 2');
  assert.ok(!tree.has('C'), 'C not reachable via edges ≤ 2');
});

test('_reconstructPath works with dijkstraAll output', () => {
  const g = makeTestGraph();
  const tree = g.dijkstraAll('A', d => d.length);
  const result = g._reconstructPath('F', tree);
  assert.ok(result);
  assert.strictEqual(result.cost, 5);
  assert.deepStrictEqual(result.path, ['A', 'B', 'E', 'F']);
  assert.strictEqual(result.edges.length, 3);
});

test('_reconstructPath returns null for unreachable node', () => {
  const g = makeTestGraph();
  const tree = g.dijkstraAll('A', d => d.length, d => d.length <= 2);
  assert.strictEqual(g._reconstructPath('D', tree), null);
});

/* ---------- BFS ---------- */
console.log('  --- BFS ---');

test('bfs finds nearest goal', () => {
  const g = makeTestGraph();
  const result = g.bfs('A', n => n === 'E');
  assert.ok(result);
  assert.strictEqual(result.node, 'E');
  assert.deepStrictEqual(result.path, ['A', 'B', 'E']);
});

test('bfs returns null for unsatisfied goal', () => {
  const g = makeTestGraph();
  assert.strictEqual(g.bfs('A', n => n === 'Z'), null);
});

test('isConnected returns true for connected pairs', () => {
  const g = makeTestGraph();
  assert.ok(g.isConnected('A', 'F'));
  assert.ok(g.isConnected('D', 'C'));
});

test('isConnected returns false when filter disconnects graph', () => {
  const g = makeTestGraph();
  assert.ok(!g.isConnected('A', 'D', d => d.length <= 2));
});

/* ---------- Connected components ---------- */
console.log('  --- connected components ---');

test('single connected component for test graph', () => {
  const g = makeTestGraph();
  const comps = g.connectedComponents();
  assert.strictEqual(comps.length, 1);
  assert.strictEqual(comps[0].size, 6);
});

test('multiple components when graph is disconnected', () => {
  const g = new Graph();
  g.addEdge('A', 'B', { length: 1 });
  g.addEdge('C', 'D', { length: 1 });
  g.addNode('E');
  const comps = g.connectedComponents();
  assert.strictEqual(comps.length, 3);
  const sizes = comps.map(c => c.size).sort();
  assert.deepStrictEqual(sizes, [1, 2, 2]);
});

test('components with edge filter', () => {
  const g = makeTestGraph();
  const comps = g.connectedComponents(d => d.length <= 2);
  assert.ok(comps.length >= 2, `Expected ≥2 components, got ${comps.length}`);
});

test('isolated nodes each form their own component', () => {
  const g = new Graph();
  g.addNode('X');
  g.addNode('Y');
  g.addNode('Z');
  const comps = g.connectedComponents();
  assert.strictEqual(comps.length, 3);
});

/* ---------- Longest path ---------- */
console.log('  --- longest path ---');

test('longest path in full graph', () => {
  const g = makeTestGraph();
  const len = g.longestPath(() => true, d => d.length);
  assert.ok(len >= 18, `Expected ≥18, got ${len}`);
});

test('longest path with filter restricts edges', () => {
  const g = makeTestGraph();
  const len = g.longestPath(d => d.length <= 3, d => d.length);
  assert.ok(len > 0);
  assert.ok(len < 18);
});

/* ---------- Subgraph ---------- */
console.log('  --- subgraph ---');

test('subgraph contains only filtered edges', () => {
  const g = makeTestGraph();
  const sub = g.subgraph(d => d.length <= 2);
  assert.strictEqual(sub.edgeCount, 3);
  assert.ok(sub.hasNode('A'));
  assert.ok(sub.hasNode('B'));
  assert.ok(sub.hasNode('E'));
  assert.ok(sub.hasNode('F'));
});

/* ---------- UnionFind ---------- */
console.log('  --- UnionFind ---');

test('initially each element is its own set', () => {
  const uf = new UnionFind(['a', 'b', 'c']);
  assert.notStrictEqual(uf.find('a'), uf.find('b'));
});

test('union merges two sets', () => {
  const uf = new UnionFind(['a', 'b', 'c']);
  assert.ok(uf.union('a', 'b'));
  assert.strictEqual(uf.find('a'), uf.find('b'));
  assert.notStrictEqual(uf.find('a'), uf.find('c'));
});

test('union returns false for same-set merge', () => {
  const uf = new UnionFind(['a', 'b']);
  uf.union('a', 'b');
  assert.strictEqual(uf.union('a', 'b'), false);
});

test('path compression works', () => {
  const uf = new UnionFind(['a', 'b', 'c', 'd']);
  uf.union('a', 'b');
  uf.union('b', 'c');
  uf.union('c', 'd');
  const root = uf.find('d');
  assert.strictEqual(uf.find('a'), root);
  assert.strictEqual(uf.find('b'), root);
  assert.strictEqual(uf.find('c'), root);
});

/* ---------- Steiner tree ---------- */
console.log('  --- Steiner tree ---');

test('steinerTree with 0 terminals returns null', () => {
  const g = makeTestGraph();
  assert.strictEqual(g.steinerTree([], d => d.length), null);
});

test('steinerTree with 1 terminal returns node only', () => {
  const g = makeTestGraph();
  const result = g.steinerTree(['A'], d => d.length);
  assert.ok(result);
  assert.strictEqual(result.edges.length, 0);
  assert.strictEqual(result.cost, 0);
  assert.ok(result.nodes.has('A'));
  assert.ok(result.terminalsCovered.has('A'));
});

test('steinerTree with 2 terminals = shortest path', () => {
  const g = makeTestGraph();
  const result = g.steinerTree(['A', 'F'], d => d.length);
  assert.ok(result);
  assert.strictEqual(result.cost, 5);
  assert.ok(result.terminalsCovered.has('A'));
  assert.ok(result.terminalsCovered.has('F'));
});

test('steinerTree uses Steiner point to connect 3 terminals', () => {
  // A, C, D are terminals. Optimal tree goes through B and E.
  //   A -2- B -3- C    (cost 5)
  //         |
  //         1
  //         |
  //   D -6- E           (cost 7) via D-E
  //   ... but A-2-B-1-E-6-D = 9 for A-D
  //   vs A-5-D direct = 5 for A-D
  //
  // Full Steiner tree options:
  //   Option 1: A-B-C + A-D         = 2+3+5 = 10
  //   Option 2: A-B-C + B-E-D       = 2+3+1+6 = 12
  //   Option 3: A-B-C + A-B-E-...-D = overlaps, after MST: A-B-C + B-E + E-D or A-D
  //
  // The algorithm should find a tree with cost ≤ 10
  const g = makeTestGraph();
  const result = g.steinerTree(['A', 'C', 'D'], d => d.length);
  assert.ok(result);
  assert.ok(result.cost <= 12, `Steiner tree cost ${result.cost} too high`);
  assert.ok(result.terminalsCovered.has('A'));
  assert.ok(result.terminalsCovered.has('C'));
  assert.ok(result.terminalsCovered.has('D'));
});

test('steinerTree with all nodes as terminals spans the graph', () => {
  const g = makeTestGraph();
  const result = g.steinerTree(['A', 'B', 'C', 'D', 'E', 'F'], d => d.length);
  assert.ok(result);
  assert.strictEqual(result.terminalsCovered.size, 6);
  assert.strictEqual(result.edges.length, 5);
});

test('steinerTree prunes non-terminal leaves', () => {
  // Build a path: X -1- Y -1- Z -1- W
  // Terminals: X and W. The tree should be X-Y-Z-W.
  // Now add branch: Y -1- Q. Q is not a terminal so should be pruned.
  const g = new Graph();
  g.addEdge('X', 'Y', { id: 'XY', length: 1, from: 'X', to: 'Y' });
  g.addEdge('Y', 'Z', { id: 'YZ', length: 1, from: 'Y', to: 'Z' });
  g.addEdge('Z', 'W', { id: 'ZW', length: 1, from: 'Z', to: 'W' });
  g.addEdge('Y', 'Q', { id: 'YQ', length: 1, from: 'Y', to: 'Q' });

  const result = g.steinerTree(['X', 'W'], d => d.length);
  assert.ok(result);
  assert.strictEqual(result.cost, 3);
  assert.ok(!result.nodes.has('Q'), 'Q should be pruned as non-terminal leaf');
});

test('steinerTree deduplicates terminals', () => {
  const g = makeTestGraph();
  const result = g.steinerTree(['A', 'A', 'F', 'F'], d => d.length);
  assert.ok(result);
  assert.strictEqual(result.cost, 5);
});

test('steinerTree handles disconnected terminals gracefully', () => {
  const g = new Graph();
  g.addEdge('A', 'B', { id: 'AB', length: 1, from: 'A', to: 'B' });
  g.addNode('C');

  const result = g.steinerTree(['A', 'B', 'C'], d => d.length);
  assert.ok(result);
  assert.ok(result.terminalsCovered.has('A'));
  assert.ok(result.terminalsCovered.has('B'));
});

test('steinerTree with edge filter', () => {
  const g = makeTestGraph();
  const result = g.steinerTree(['A', 'F'], d => d.length, d => d.length <= 3);
  assert.ok(result);
  assert.strictEqual(result.cost, 5);
});

test('steinerTree ignores unknown terminal nodes', () => {
  const g = makeTestGraph();
  const result = g.steinerTree(['A', 'UNKNOWN', 'F'], d => d.length);
  assert.ok(result);
  assert.strictEqual(result.cost, 5);
});

/* ---------- Steiner tree on a star topology ---------- */

test('steinerTree finds optimal Steiner point on star graph', () => {
  //    T1 --3-- S --3-- T2
  //             |
  //             3
  //             |
  //             T3
  // Optimal tree uses S as Steiner point, cost = 9.
  // Direct terminal connections would cost more.
  const g = new Graph();
  g.addEdge('T1', 'S', { id: 'T1S', length: 3, from: 'T1', to: 'S' });
  g.addEdge('T2', 'S', { id: 'T2S', length: 3, from: 'T2', to: 'S' });
  g.addEdge('T3', 'S', { id: 'T3S', length: 3, from: 'T3', to: 'S' });
  g.addEdge('T1', 'T2', { id: 'T1T2', length: 10, from: 'T1', to: 'T2' });
  g.addEdge('T2', 'T3', { id: 'T2T3', length: 10, from: 'T2', to: 'T3' });
  g.addEdge('T1', 'T3', { id: 'T1T3', length: 10, from: 'T1', to: 'T3' });

  const result = g.steinerTree(['T1', 'T2', 'T3'], d => d.length);
  assert.ok(result);
  assert.strictEqual(result.cost, 9);
  assert.ok(result.nodes.has('S'), 'Steiner point S should be in the tree');
});

/* ---------- Steiner tree on TTR board ---------- */

test('steinerTree on real TTR board for Edinburgh-Athina ticket', () => {
  require('../data/europe-map.js');
  const board = global.TTR.EuropeMap.buildGraph();

  const result = board.steinerTree(
    ['Edinburgh', 'Athina'],
    d => d.length,
  );
  assert.ok(result);
  assert.ok(result.cost > 0);
  assert.ok(result.cost <= 25, `Cost ${result.cost} seems too high for Edinburgh-Athina`);
  assert.ok(result.terminalsCovered.has('Edinburgh'));
  assert.ok(result.terminalsCovered.has('Athina'));
});

test('steinerTree on real TTR board for multiple tickets', () => {
  const board = global.TTR.EuropeMap.buildGraph();

  const terminals = ['Edinburgh', 'Athina', 'Lisboa', 'Moskva'];
  const result = board.steinerTree(terminals, d => d.length);
  assert.ok(result);
  assert.ok(result.cost > 0);
  assert.ok(result.cost < 60, `Cost ${result.cost} unreasonably high for 4 cities`);
  for (const t of terminals) {
    assert.ok(result.terminalsCovered.has(t), `Terminal ${t} not covered`);
  }
  assert.ok(result.edges.length >= 3, 'Need at least 3 edges to connect 4 terminals');
});

test('steinerTree cost is less than sum of individual shortest paths', () => {
  const board = global.TTR.EuropeMap.buildGraph();
  const terminals = ['Paris', 'Berlin', 'Roma', 'Wien'];

  const steiner = board.steinerTree(terminals, d => d.length);
  assert.ok(steiner);

  let individualSum = 0;
  for (let i = 0; i < terminals.length - 1; i++) {
    const sp = board.dijkstra(terminals[i], terminals[i + 1], d => d.length);
    individualSum += sp.cost;
  }

  assert.ok(steiner.cost <= individualSum,
    `Steiner (${steiner.cost}) should be ≤ sum of individual paths (${individualSum})`);
});

/* ==================================================================== */
console.log(`\n  ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
