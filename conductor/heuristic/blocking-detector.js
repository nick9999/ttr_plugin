/**
 * @file Detects threats from opponents and evaluates defensive options.
 *
 * Responsibilities:
 *  - Identify planned routes that opponents are converging on.
 *  - Flag critical bottleneck routes (no alternative path exists).
 *  - Evaluate station placements that would rescue broken tickets.
 *
 * Depends on: utils/constants.js, utils/graph.js, data/europe-map.js,
 *             dispatcher/dispatcher.js, conductor/heuristic/route-planner.js
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ================================================================== */
  /*  BlockingDetector                                                   */
  /* ================================================================== */

  class BlockingDetector {

    /**
     * Full threat analysis against the current plan.
     *
     * @param {GameState}        state
     * @param {RoutePlanAnalysis} analysis - From RoutePlanner.analyze().
     * @returns {ThreatReport}
     *
     * @typedef {Object} ThreatReport
     * @property {RouteThreat[]}   threats    - Per-route threat assessment.
     * @property {StationOption[]} stations   - Rated station placements.
     * @property {number}          overallRisk - Aggregate risk score 0-1.
     */
    static analyze(state, analysis) {
      const { graph, plan, ticketStatus, plannedRoutes } = analysis;
      const myId = state.myPlayerId;

      const threats  = BlockingDetector._assessThreats(state, graph, plan, myId);
      const stations = BlockingDetector._evaluateStations(state, graph, ticketStatus, myId);

      const overallRisk = threats.length > 0
        ? threats.reduce((s, t) => s + t.risk, 0) / threats.length
        : 0;

      return { threats, stations, overallRisk };
    }

    /* -------------------------------------------------------------- */
    /*  Threat assessment                                              */
    /* -------------------------------------------------------------- */

    /**
     * @typedef {Object} RouteThreat
     * @property {Object} edge            - The threatened route edge data.
     * @property {number} risk            - 0-1 threat level.
     * @property {string[]} threateningPlayers - Player IDs building near this route.
     * @property {boolean} bottleneck     - No viable alternative exists.
     */

    /** @private */
    static _assessThreats(state, graph, plan, myId) {
      if (!plan?.edges) return [];

      const unclaimed = plan.edges.filter(e => !e.claimedBy);
      const opponentIds = [...state.players.keys()].filter(id => id !== myId);

      return unclaimed.map(edge => {
        const nearby = BlockingDetector._opponentsNearRoute(
          graph, edge, opponentIds
        );

        const availNoEdge = (d) => {
          if (d.id === edge.id) return false;
          return !d.claimedBy || d.claimedBy === myId;
        };
        const alt = graph.dijkstra(edge.from, edge.to, d => d.length, availNoEdge);
        const bottleneck = !alt;

        let risk = 0;
        if (bottleneck) risk += 0.4;
        if (nearby.length > 0) risk += 0.2 * Math.min(nearby.length, 2);
        if (edge.isDouble) risk -= 0.15;
        risk = Math.max(0, Math.min(1, risk));

        return {
          edge,
          risk,
          threateningPlayers: nearby,
          bottleneck,
        };
      }).sort((a, b) => b.risk - a.risk);
    }

    /**
     * Find opponents who have claimed routes adjacent to the given route,
     * suggesting they may be building toward the same corridor.
     * @private
     */
    static _opponentsNearRoute(graph, edge, opponentIds) {
      const endpoints = [edge.from, edge.to];
      const nearby = new Set();

      for (const city of endpoints) {
        for (const { data } of graph.getNeighbors(city)) {
          if (data.claimedBy && opponentIds.includes(data.claimedBy)) {
            nearby.add(data.claimedBy);
          }
        }
      }

      return [...nearby];
    }

    /* -------------------------------------------------------------- */
    /*  Station evaluation                                             */
    /* -------------------------------------------------------------- */

    /**
     * @typedef {Object} StationOption
     * @property {string} city          - City to build a station on.
     * @property {number} value         - 0-1 value score for building here.
     * @property {string[]} rescuedTickets - Ticket IDs this station would help complete.
     * @property {number} cost          - Cards required (1, 2, or 3).
     */

    /** @private */
    static _evaluateStations(state, graph, ticketStatus, myId) {
      const me = state.me;
      if (!me || me.stationsRemaining <= 0) return [];

      const stationCost = TTR.STATION_COSTS[TTR.INITIAL_STATIONS - me.stationsRemaining];
      const failedTickets = ticketStatus.filter(t => !t.complete && t.shortestCost === Infinity);
      if (failedTickets.length === 0) return [];

      const myFilter = (d) => d.claimedBy === myId;
      const candidates = new Map();

      for (const ts of failedTickets) {
        const { ticket } = ts;
        const myReachableFrom = graph.getReachableNodes(ticket.from, myFilter);
        const myReachableTo   = graph.getReachableNodes(ticket.to, myFilter);

        for (const city of myReachableFrom) {
          for (const { to: neighbor, data } of graph.getNeighbors(city)) {
            if (!data.claimedBy || data.claimedBy === myId) continue;

            const opponentReach = graph.getReachableNodes(neighbor, (d) => {
              return d.claimedBy === data.claimedBy || d.claimedBy === myId;
            });

            if (myReachableTo.has(neighbor) || [...opponentReach].some(n => myReachableTo.has(n))) {
              if (!candidates.has(city)) {
                candidates.set(city, { city, rescuedTickets: [], cost: stationCost });
              }
              const c = candidates.get(city);
              if (!c.rescuedTickets.includes(ticket.id || `${ticket.from}-${ticket.to}`)) {
                c.rescuedTickets.push(ticket.id || `${ticket.from}-${ticket.to}`);
              }
            }
          }
        }
      }

      return [...candidates.values()]
        .map(c => ({
          ...c,
          value: Math.min(1, c.rescuedTickets.length * 0.3 +
            (c.cost <= 1 ? 0.3 : c.cost <= 2 ? 0.15 : 0.05)),
        }))
        .sort((a, b) => b.value - a.value);
    }

    /* -------------------------------------------------------------- */
    /*  Scoring helper for move evaluation                             */
    /* -------------------------------------------------------------- */

    /**
     * Score a potential route-claim move from a blocking perspective.
     * High score = claiming this route is defensive/critical.
     *
     * @param {Object}       edge   - Route edge data.
     * @param {ThreatReport} report - From analyze().
     * @returns {number} 0-1 blocking urgency score.
     */
    static scoreClaimUrgency(edge, report) {
      const threat = report.threats.find(t => t.edge.id === edge.id);
      if (!threat) return 0;
      return threat.risk;
    }
  }

  TTR.BlockingDetector = BlockingDetector;

})();
