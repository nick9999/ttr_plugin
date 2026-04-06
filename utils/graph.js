/**
 * @file Weighted undirected graph with pathfinding algorithms.
 * Used to represent the TTR Europe board and run shortest-path,
 * connectivity, longest-path, and Steiner tree queries.
 *
 * Depends on: (none -- standalone utility)
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ================================================================== */
  /*  MinHeap – compact binary-heap priority queue for Dijkstra          */
  /* ================================================================== */

  class MinHeap {
    constructor() {
      /** @type {Array<{key: string, priority: number}>} */
      this._data = [];
    }

    /** @returns {number} */
    get size() { return this._data.length; }

    /**
     * @param {string} key
     * @param {number} priority
     */
    push(key, priority) {
      this._data.push({ key, priority });
      this._bubbleUp(this._data.length - 1);
    }

    /** @returns {{key: string, priority: number}|undefined} */
    pop() {
      if (this._data.length === 0) return undefined;
      const top = this._data[0];
      const last = this._data.pop();
      if (this._data.length > 0) {
        this._data[0] = last;
        this._sinkDown(0);
      }
      return top;
    }

    /** @private */
    _bubbleUp(i) {
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (this._data[i].priority >= this._data[parent].priority) break;
        [this._data[i], this._data[parent]] = [this._data[parent], this._data[i]];
        i = parent;
      }
    }

    /** @private */
    _sinkDown(i) {
      const n = this._data.length;
      while (true) {
        let smallest = i;
        const left = 2 * i + 1;
        const right = 2 * i + 2;
        if (left < n && this._data[left].priority < this._data[smallest].priority) smallest = left;
        if (right < n && this._data[right].priority < this._data[smallest].priority) smallest = right;
        if (smallest === i) break;
        [this._data[i], this._data[smallest]] = [this._data[smallest], this._data[i]];
        i = smallest;
      }
    }
  }

  /* ================================================================== */
  /*  UnionFind – disjoint-set for Kruskal's MST                        */
  /* ================================================================== */

  class UnionFind {
    constructor(elements) {
      this._parent = new Map();
      this._rank = new Map();
      for (const e of elements) {
        this._parent.set(e, e);
        this._rank.set(e, 0);
      }
    }

    find(x) {
      if (this._parent.get(x) !== x) {
        this._parent.set(x, this.find(this._parent.get(x)));
      }
      return this._parent.get(x);
    }

    /**
     * @returns {boolean} true if a merge actually occurred (x, y were in different sets).
     */
    union(x, y) {
      const rx = this.find(x);
      const ry = this.find(y);
      if (rx === ry) return false;
      if (this._rank.get(rx) < this._rank.get(ry)) {
        this._parent.set(rx, ry);
      } else if (this._rank.get(rx) > this._rank.get(ry)) {
        this._parent.set(ry, rx);
      } else {
        this._parent.set(ry, rx);
        this._rank.set(rx, this._rank.get(rx) + 1);
      }
      return true;
    }
  }

  /* ================================================================== */
  /*  Graph                                                              */
  /* ================================================================== */

  /**
   * Weighted undirected graph using adjacency lists.
   * Each node has a string id. Edges carry arbitrary data objects and
   * may be filtered during traversal (e.g. to ignore claimed routes).
   */
  class Graph {
    constructor() {
      /** @type {Map<string, Object>} node id → node data */
      this._nodes = new Map();

      /**
       * Adjacency list.  Each entry stores all edges leaving that node.
       * For undirected graphs, every addEdge call creates entries in both
       * directions.
       * @type {Map<string, Array<{to: string, data: Object}>>}
       */
      this._adj = new Map();
    }

    /* ---------------------------------------------------------------- */
    /*  Mutation                                                         */
    /* ---------------------------------------------------------------- */

    /**
     * Adds a node (city) to the graph. Idempotent.
     * @param {string} id   - Unique node identifier.
     * @param {Object} [data={}] - Arbitrary metadata attached to the node.
     */
    addNode(id, data = {}) {
      if (!this._nodes.has(id)) {
        this._nodes.set(id, data);
        this._adj.set(id, []);
      }
    }

    /**
     * Adds an undirected edge (route) between two nodes.
     * Both endpoints are created automatically if absent.
     * Multiple parallel edges between the same pair are allowed
     * (double routes in TTR).
     * @param {string} from - Source node id.
     * @param {string} to   - Target node id.
     * @param {Object} [data={}] - Edge payload (color, length, tunnel, …).
     */
    addEdge(from, to, data = {}) {
      this.addNode(from);
      this.addNode(to);
      this._adj.get(from).push({ to, data });
      this._adj.get(to).push({ to: from, data });
    }

    /* ---------------------------------------------------------------- */
    /*  Read accessors                                                   */
    /* ---------------------------------------------------------------- */

    /** @returns {number} Total node count. */
    get nodeCount() { return this._nodes.size; }

    /** @returns {number} Total unique edge count (each undirected edge counted once). */
    get edgeCount() {
      let count = 0;
      for (const edges of this._adj.values()) count += edges.length;
      return count / 2;
    }

    /** @returns {string[]} All node ids. */
    getNodeIds() { return [...this._nodes.keys()]; }

    /**
     * @param {string} id
     * @returns {Object|undefined} Node data, or undefined if absent.
     */
    getNode(id) { return this._nodes.get(id); }

    /** @param {string} id  @returns {boolean} */
    hasNode(id) { return this._nodes.has(id); }

    /**
     * Returns the degree (number of edges) of a node, optionally filtered.
     * @param {string} id
     * @param {function} [filterFn] - Edge filter.
     * @returns {number}
     */
    degree(id, filterFn) {
      const edges = this._adj.get(id) || [];
      return filterFn ? edges.filter(e => filterFn(e.data)).length : edges.length;
    }

    /**
     * Returns all edges from a node, optionally filtered.
     * @param {string} id - Node to query.
     * @param {function} [filterFn] - `(edgeData) => boolean`. Only edges
     *   where filterFn returns true are included.
     * @returns {Array<{to: string, data: Object}>}
     */
    getNeighbors(id, filterFn) {
      const edges = this._adj.get(id) || [];
      return filterFn ? edges.filter(e => filterFn(e.data)) : edges;
    }

    /**
     * Returns every edge between two specific nodes (handles double routes).
     * @param {string} from
     * @param {string} to
     * @returns {Object[]} Array of edge data objects.
     */
    getEdgesBetween(from, to) {
      return (this._adj.get(from) || [])
        .filter(e => e.to === to)
        .map(e => e.data);
    }

    /**
     * Collects every unique edge in the graph (each undirected edge once).
     * @returns {Array<{from: string, to: string, data: Object}>}
     */
    getAllEdges() {
      const seen = new Set();
      const result = [];
      for (const [from, edges] of this._adj) {
        for (const { to, data } of edges) {
          const key = from < to ? `${from}|${to}|${data.id || ''}` : `${to}|${from}|${data.id || ''}`;
          if (!seen.has(key)) {
            seen.add(key);
            result.push({ from, to, data });
          }
        }
      }
      return result;
    }

    /**
     * Returns the set of all node ids reachable from `start`, respecting
     * the optional edge filter. Includes `start` itself.
     * @param {string} start
     * @param {function} [filterFn]
     * @returns {Set<string>}
     */
    getReachableNodes(start, filterFn) {
      if (!this.hasNode(start)) return new Set();
      const visited = new Set([start]);
      const stack = [start];
      while (stack.length > 0) {
        const u = stack.pop();
        for (const { to } of this.getNeighbors(u, filterFn)) {
          if (!visited.has(to)) {
            visited.add(to);
            stack.push(to);
          }
        }
      }
      return visited;
    }

    /* ---------------------------------------------------------------- */
    /*  Dijkstra's shortest path                                         */
    /* ---------------------------------------------------------------- */

    /**
     * Finds the shortest weighted path between two nodes.
     * Uses early termination when `end` is settled.
     * @param {string} start - Source node id.
     * @param {string} end   - Destination node id.
     * @param {function} [weightFn] - `(edgeData) => number`. Defaults to
     *   `edgeData.length` (route segment count).
     * @param {function} [filterFn] - `(edgeData) => boolean`. Edges where
     *   this returns false are skipped (e.g. claimed by another player).
     * @returns {{path: string[], edges: Object[], cost: number}|null}
     *   Shortest path info, or null if unreachable.
     */
    dijkstra(start, end, weightFn, filterFn) {
      if (!this.hasNode(start) || !this.hasNode(end)) return null;

      const wFn = weightFn || (d => d.length || 1);
      const dist = new Map();
      const prev = new Map();
      const prevEdge = new Map();
      const heap = new MinHeap();

      dist.set(start, 0);
      heap.push(start, 0);

      while (heap.size > 0) {
        const { key: u, priority: d } = heap.pop();
        if (d > (dist.get(u) ?? Infinity)) continue;
        if (u === end) break;

        for (const { to: v, data } of this.getNeighbors(u, filterFn)) {
          const alt = d + wFn(data);
          if (alt < (dist.get(v) ?? Infinity)) {
            dist.set(v, alt);
            prev.set(v, u);
            prevEdge.set(v, data);
            heap.push(v, alt);
          }
        }
      }

      if (!dist.has(end)) return null;

      const path = [];
      const edges = [];
      for (let cur = end; cur !== undefined; cur = prev.get(cur)) {
        path.push(cur);
        if (prevEdge.has(cur)) edges.push(prevEdge.get(cur));
      }
      path.reverse();
      edges.reverse();

      return { path, edges, cost: dist.get(end) };
    }

    /**
     * Single-source Dijkstra: computes shortest paths from `start` to
     * every reachable node. Returns a Map keyed by node id.
     * @param {string} start
     * @param {function} [weightFn] - `(edgeData) => number`.
     * @param {function} [filterFn] - Edge filter.
     * @returns {Map<string, {cost: number, prev: string|null, prevEdge: Object|null}>}
     */
    dijkstraAll(start, weightFn, filterFn) {
      const wFn = weightFn || (d => d.length || 1);
      const result = new Map();
      const heap = new MinHeap();

      result.set(start, { cost: 0, prev: null, prevEdge: null });
      heap.push(start, 0);

      while (heap.size > 0) {
        const { key: u, priority: d } = heap.pop();
        if (d > (result.get(u)?.cost ?? Infinity)) continue;

        for (const { to: v, data } of this.getNeighbors(u, filterFn)) {
          const alt = d + wFn(data);
          if (alt < (result.get(v)?.cost ?? Infinity)) {
            result.set(v, { cost: alt, prev: u, prevEdge: data });
            heap.push(v, alt);
          }
        }
      }

      return result;
    }

    /**
     * Reconstructs the path from `start` to `end` using the output
     * of {@link dijkstraAll}.
     * @param {string} end
     * @param {Map} spTree - Result from dijkstraAll.
     * @returns {{path: string[], edges: Object[], cost: number}|null}
     */
    _reconstructPath(end, spTree) {
      if (!spTree.has(end)) return null;
      const path = [];
      const edges = [];
      for (let cur = end; cur !== null; cur = spTree.get(cur)?.prev ?? null) {
        path.push(cur);
        const entry = spTree.get(cur);
        if (entry?.prevEdge) edges.push(entry.prevEdge);
      }
      path.reverse();
      edges.reverse();
      return { path, edges, cost: spTree.get(end).cost };
    }

    /* ---------------------------------------------------------------- */
    /*  BFS (unweighted shortest path / connectivity)                    */
    /* ---------------------------------------------------------------- */

    /**
     * Breadth-first search from `start`. Returns the first node that
     * satisfies `goalFn`, along with the path to it.
     * @param {string} start
     * @param {function} goalFn - `(nodeId) => boolean`.
     * @param {function} [filterFn] - Edge filter.
     * @returns {{node: string, path: string[]}|null}
     */
    bfs(start, goalFn, filterFn) {
      if (!this.hasNode(start)) return null;
      const visited = new Set([start]);
      const prev = new Map();
      const queue = [start];

      while (queue.length > 0) {
        const u = queue.shift();
        if (goalFn(u)) {
          const path = [];
          for (let cur = u; cur !== undefined; cur = prev.get(cur)) path.push(cur);
          path.reverse();
          return { node: u, path };
        }
        for (const { to: v } of this.getNeighbors(u, filterFn)) {
          if (!visited.has(v)) {
            visited.add(v);
            prev.set(v, u);
            queue.push(v);
          }
        }
      }
      return null;
    }

    /**
     * Tests whether two nodes are connected under the given edge filter.
     * @param {string} a
     * @param {string} b
     * @param {function} [filterFn] - Edge filter.
     * @returns {boolean}
     */
    isConnected(a, b, filterFn) {
      const result = this.bfs(a, n => n === b, filterFn);
      return result !== null;
    }

    /* ---------------------------------------------------------------- */
    /*  Connected components                                             */
    /* ---------------------------------------------------------------- */

    /**
     * Finds all connected components, optionally considering only edges
     * that pass the filter. Each component is a Set of node ids.
     * @param {function} [filterFn] - Edge filter.
     * @returns {Array<Set<string>>}
     */
    connectedComponents(filterFn) {
      const visited = new Set();
      const components = [];

      for (const nodeId of this._nodes.keys()) {
        if (visited.has(nodeId)) continue;

        const component = this.getReachableNodes(nodeId, filterFn);
        for (const id of component) visited.add(id);
        components.push(component);
      }

      return components;
    }

    /* ---------------------------------------------------------------- */
    /*  Longest simple path (for longest-route bonus)                    */
    /* ---------------------------------------------------------------- */

    /**
     * Finds the longest simple path (by total edge weight) in the subgraph
     * defined by `edgeFilter`. Uses DFS with backtracking -- feasible
     * because player route networks are small (~10-20 edges).
     * @param {function} edgeFilter - `(edgeData) => boolean`.
     * @param {function} [weightFn] - Defaults to `edgeData.length`.
     * @returns {number} Length of the longest continuous path.
     */
    longestPath(edgeFilter, weightFn) {
      const wFn = weightFn || (d => d.length || 1);
      const relevantNodes = new Set();

      for (const [node, edges] of this._adj) {
        for (const { data } of edges) {
          if (edgeFilter(data)) relevantNodes.add(node);
        }
      }

      let maxLen = 0;

      const dfs = (node, visitedEdges, currentLen) => {
        if (currentLen > maxLen) maxLen = currentLen;

        for (const { to, data } of this._adj.get(node) || []) {
          if (!edgeFilter(data)) continue;
          const edgeId = data.id || `${Math.min(node, to)}-${Math.max(node, to)}`;
          if (visitedEdges.has(edgeId)) continue;

          visitedEdges.add(edgeId);
          dfs(to, visitedEdges, currentLen + wFn(data));
          visitedEdges.delete(edgeId);
        }
      };

      for (const node of relevantNodes) {
        dfs(node, new Set(), 0);
      }

      return maxLen;
    }

    /* ---------------------------------------------------------------- */
    /*  Subgraph extraction                                              */
    /* ---------------------------------------------------------------- */

    /**
     * Builds a new Graph containing only edges that pass the filter.
     * Useful for analysing a single player's claimed network.
     * @param {function} edgeFilter - `(edgeData) => boolean`.
     * @returns {Graph}
     */
    subgraph(edgeFilter) {
      const g = new Graph();
      for (const { from, to, data } of this.getAllEdges()) {
        if (edgeFilter(data)) {
          g.addEdge(from, to, data);
        }
      }
      return g;
    }

    /* ---------------------------------------------------------------- */
    /*  Steiner tree approximation                                       */
    /* ---------------------------------------------------------------- */

    /**
     * Approximates the minimum-weight Steiner tree connecting a set of
     * terminal nodes. Uses the MST-of-metric-closure heuristic, which
     * guarantees a cost within 2x of optimal.
     *
     * Algorithm:
     *   1. Run single-source Dijkstra from each terminal.
     *   2. Build a complete graph (metric closure) on terminals using
     *      shortest-path weights.
     *   3. Find MST of the metric closure (Prim's).
     *   4. Map MST edges back to original-graph paths; collect all
     *      original edges used.
     *   5. Find MST of this subgraph (Kruskal's) to remove cycles
     *      from overlapping paths.
     *   6. Iteratively prune non-terminal leaf nodes.
     *
     * Complexity: O(k · (V log V + E)) where k = |terminals|.
     *
     * @param {string[]} terminals - Node ids that must be connected.
     * @param {function} [weightFn] - `(edgeData) => number`.
     * @param {function} [filterFn] - Edge filter.
     * @returns {{
     *   edges: Object[],
     *   nodes: Set<string>,
     *   terminalsCovered: Set<string>,
     *   cost: number,
     * }|null} null only when 0 terminals given.
     */
    steinerTree(terminals, weightFn, filterFn) {
      const wFn = weightFn || (d => d.length || 1);

      const uniqueTerminals = [...new Set(terminals)].filter(t => this.hasNode(t));
      if (uniqueTerminals.length === 0) return null;
      if (uniqueTerminals.length === 1) {
        return {
          edges: [],
          nodes: new Set(uniqueTerminals),
          terminalsCovered: new Set(uniqueTerminals),
          cost: 0,
        };
      }

      // --- Step 1: single-source Dijkstra from each terminal ---
      const spTrees = new Map();
      for (const t of uniqueTerminals) {
        spTrees.set(t, this.dijkstraAll(t, wFn, filterFn));
      }

      // --- Step 2: metric closure (complete graph on terminals) ---
      // Store shortest-path cost and reconstructed path for each pair.
      const pairCost = new Map(); // "u|v" -> cost
      const pairPath = new Map(); // "u|v" -> {path, edges}
      for (let i = 0; i < uniqueTerminals.length; i++) {
        const u = uniqueTerminals[i];
        const tree = spTrees.get(u);
        for (let j = i + 1; j < uniqueTerminals.length; j++) {
          const v = uniqueTerminals[j];
          const key = u < v ? `${u}|${v}` : `${v}|${u}`;
          const result = this._reconstructPath(v, tree);
          if (result) {
            pairCost.set(key, result.cost);
            pairPath.set(key, result);
          }
        }
      }

      // --- Step 3: Prim's MST on the metric closure ---
      const inMST = new Set([uniqueTerminals[0]]);
      const mstPairKeys = [];

      while (inMST.size < uniqueTerminals.length) {
        let bestKey = null;
        let bestCost = Infinity;
        let bestTo = null;

        for (const u of inMST) {
          for (const v of uniqueTerminals) {
            if (inMST.has(v)) continue;
            const key = u < v ? `${u}|${v}` : `${v}|${u}`;
            const cost = pairCost.get(key);
            if (cost !== undefined && cost < bestCost) {
              bestCost = cost;
              bestKey = key;
              bestTo = v;
            }
          }
        }

        if (!bestTo) break;
        inMST.add(bestTo);
        mstPairKeys.push(bestKey);
      }

      const terminalsCovered = new Set(inMST);

      // --- Step 4: map MST edges to original-graph edges ---
      const collectedEdges = new Map(); // edge id -> {from, to, data, weight}
      for (const key of mstPairKeys) {
        const pathInfo = pairPath.get(key);
        if (!pathInfo) continue;
        for (const edgeData of pathInfo.edges) {
          const eid = edgeData.id || key;
          if (!collectedEdges.has(eid)) {
            collectedEdges.set(eid, { data: edgeData, weight: wFn(edgeData) });
          }
        }
      }

      if (collectedEdges.size === 0) {
        return { edges: [], nodes: terminalsCovered, terminalsCovered, cost: 0 };
      }

      // --- Step 5: Kruskal's MST on the subgraph to remove cycles ---
      // Gather all nodes touched by collected edges.
      const subNodes = new Set();
      for (const { data } of collectedEdges.values()) {
        subNodes.add(data.from || '');
        subNodes.add(data.to || '');
      }
      // Also need node ids from the path reconstruction.
      for (const key of mstPairKeys) {
        const pathInfo = pairPath.get(key);
        if (pathInfo) {
          for (const n of pathInfo.path) subNodes.add(n);
        }
      }
      subNodes.delete('');

      // Build edge list sorted by weight for Kruskal's.
      // We need from/to for each edge in the subgraph.
      const edgeList = [];
      for (const key of mstPairKeys) {
        const pathInfo = pairPath.get(key);
        if (!pathInfo) continue;
        for (let i = 0; i < pathInfo.edges.length; i++) {
          const eData = pathInfo.edges[i];
          const eid = eData.id || `anon_${i}`;
          edgeList.push({
            from: pathInfo.path[i],
            to: pathInfo.path[i + 1],
            data: eData,
            weight: wFn(eData),
            id: eid,
          });
        }
      }

      // Deduplicate edges (same id) and sort by weight.
      const uniqueEdgeMap = new Map();
      for (const e of edgeList) {
        if (!uniqueEdgeMap.has(e.id)) uniqueEdgeMap.set(e.id, e);
      }
      const sortedEdges = [...uniqueEdgeMap.values()].sort((a, b) => a.weight - b.weight);

      const uf = new UnionFind(subNodes);
      const mstEdges = [];
      let totalCost = 0;

      for (const e of sortedEdges) {
        if (uf.union(e.from, e.to)) {
          mstEdges.push(e);
          totalCost += e.weight;
        }
      }

      // --- Step 6: prune non-terminal leaves ---
      const termSet = new Set(uniqueTerminals);
      const adjCount = new Map();
      const adjEdges = new Map(); // node -> [{edgeIdx, neighbor}]

      for (const n of subNodes) {
        adjCount.set(n, 0);
        adjEdges.set(n, []);
      }
      const alive = new Array(mstEdges.length).fill(true);

      for (let i = 0; i < mstEdges.length; i++) {
        const { from, to } = mstEdges[i];
        adjCount.set(from, adjCount.get(from) + 1);
        adjCount.set(to, adjCount.get(to) + 1);
        adjEdges.get(from).push({ edgeIdx: i, neighbor: to });
        adjEdges.get(to).push({ edgeIdx: i, neighbor: from });
      }

      let changed = true;
      while (changed) {
        changed = false;
        for (const n of subNodes) {
          if (termSet.has(n)) continue;
          if (adjCount.get(n) !== 1) continue;

          for (const { edgeIdx, neighbor } of adjEdges.get(n)) {
            if (!alive[edgeIdx]) continue;
            alive[edgeIdx] = false;
            totalCost -= mstEdges[edgeIdx].weight;
            adjCount.set(n, adjCount.get(n) - 1);
            adjCount.set(neighbor, adjCount.get(neighbor) - 1);
            changed = true;
          }
        }
      }

      const finalEdges = [];
      const finalNodes = new Set();
      for (let i = 0; i < mstEdges.length; i++) {
        if (!alive[i]) continue;
        finalEdges.push(mstEdges[i].data);
        finalNodes.add(mstEdges[i].from);
        finalNodes.add(mstEdges[i].to);
      }
      for (const t of terminalsCovered) finalNodes.add(t);

      return {
        edges: finalEdges,
        nodes: finalNodes,
        terminalsCovered,
        cost: totalCost,
      };
    }
  }

  TTR.Graph = Graph;
  TTR.UnionFind = UnionFind;

})();
