/**
 * @file Steiner-tree-based route planning for destination tickets.
 *
 * Builds an annotated board graph from the current GameState, computes
 * the optimal set of routes to complete all held tickets, and ranks
 * each planned route by urgency.
 *
 * Depends on: utils/constants.js, utils/graph.js, data/europe-map.js,
 *             data/europe-tickets.js, dispatcher/dispatcher.js
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ================================================================== */
  /*  RoutePlanner                                                       */
  /* ================================================================== */

  class RoutePlanner {

    /**
     * Primary analysis entry point.
     * Builds an annotated graph, evaluates ticket progress, computes the
     * Steiner tree plan, and scores routes by urgency.
     *
     * @param {GameState} state - Current game state.
     * @returns {RoutePlanAnalysis}
     *
     * @typedef {Object} RoutePlanAnalysis
     * @property {Graph}           graph          - Board graph with claimedBy annotations.
     * @property {TicketProgress[]} ticketStatus  - Per-ticket completion data.
     * @property {Object|null}     plan           - Steiner tree result (edges, nodes, cost).
     * @property {Object<string,number>} neededColors - Cards still needed by color.
     * @property {PlannedRoute[]}  plannedRoutes  - Routes in plan ranked by urgency.
     * @property {ClaimableRoute[]} claimableRoutes - Routes we can afford to claim now.
     */
    analyze(state) {
      const graph = this._buildAnnotatedGraph(state);
      const myId  = state.myPlayerId;
      const me    = state.me;
      const hand  = me ? me.hand : {};

      const ticketStatus = this._evaluateTickets(state, graph);
      const plan         = this._computeSteinerPlan(myId, graph, ticketStatus);
      const neededColors = this._computeNeededColors(plan, myId);
      const plannedRoutes = this._rankRouteUrgencies(graph, plan, myId, ticketStatus);
      const claimableRoutes = this._findClaimableRoutes(state, graph, hand, plan);

      return { graph, ticketStatus, plan, neededColors, plannedRoutes, claimableRoutes };
    }

    /* -------------------------------------------------------------- */
    /*  Annotated graph                                                */
    /* -------------------------------------------------------------- */

    /**
     * Build a fresh board graph and annotate each edge with its claimed
     * status from GameState.  Uses (sorted cities, color, length) to
     * match BGA claimed routes to static route definitions.
     * @private
     */
    _buildAnnotatedGraph(state) {
      const graph = TTR.EuropeMap.buildGraph();

      const claimLookup = new Map();
      for (const [, { playerId, route }] of state.claimedRoutes) {
        if (!route) continue;
        const key = RoutePlanner._edgeKey(route.from, route.to, route.color, route.length);
        if (!claimLookup.has(key)) claimLookup.set(key, []);
        claimLookup.get(key).push(playerId);
      }

      for (const { data } of graph.getAllEdges()) {
        const key = RoutePlanner._edgeKey(data.from, data.to, data.color, data.length);
        const claims = claimLookup.get(key);
        if (claims && claims.length > 0) {
          data.claimedBy = claims.shift();
        }
      }

      return graph;
    }

    /**
     * Canonical key for matching routes across ID systems.
     * @param {string} from @param {string} to
     * @param {string} color @param {number} length
     * @returns {string}
     */
    static _edgeKey(from, to, color, length) {
      const [a, b] = from < to ? [from, to] : [to, from];
      return `${a}|${b}|${color}|${length}`;
    }

    /* -------------------------------------------------------------- */
    /*  Ticket evaluation                                              */
    /* -------------------------------------------------------------- */

    /**
     * @typedef {Object} TicketProgress
     * @property {Object}    ticket       - The destination ticket.
     * @property {boolean}   complete     - Whether from/to are connected through our routes.
     * @property {number}    shortestCost - Trains to complete (0 if already done).
     * @property {Object[]}  missingEdges - Graph edges we still need.
     */

    /**
     * @private
     * @returns {TicketProgress[]}
     */
    _evaluateTickets(state, graph) {
      const me = state.me;
      if (!me) return [];

      const myFilter   = (d) => d.claimedBy === state.myPlayerId;
      const availFilter = (d) => !d.claimedBy || d.claimedBy === state.myPlayerId;

      return me.destinations.map(ticket => {
        const complete = graph.isConnected(ticket.from, ticket.to, myFilter);

        if (complete) {
          return { ticket, complete: true, shortestCost: 0, missingEdges: [] };
        }

        const sp = graph.dijkstra(ticket.from, ticket.to, d => d.length, availFilter);

        if (!sp) {
          return { ticket, complete: false, shortestCost: Infinity, missingEdges: [] };
        }

        const missing = sp.edges.filter(e => e.claimedBy !== state.myPlayerId);
        const cost = missing.reduce((s, e) => s + e.length, 0);

        return { ticket, complete: false, shortestCost: cost, missingEdges: missing };
      });
    }

    /* -------------------------------------------------------------- */
    /*  Steiner tree plan                                              */
    /* -------------------------------------------------------------- */

    /** @private */
    _computeSteinerPlan(myId, graph, ticketStatus) {
      const incomplete = ticketStatus.filter(t => !t.complete && t.shortestCost < Infinity);
      if (incomplete.length === 0) return null;

      const terminalSet = new Set();
      for (const ts of incomplete) {
        terminalSet.add(ts.ticket.from);
        terminalSet.add(ts.ticket.to);
      }
      const terminals = [...terminalSet];

      const availFilter = (d) => !d.claimedBy || d.claimedBy === myId;
      const weightFn    = (d) => {
        let w = d.length;
        if (d.claimedBy === myId) w = 0;
        if (d.isTunnel) w += 0.5;
        if (d.ferryCount) w += d.ferryCount * 0.3;
        return w;
      };

      return graph.steinerTree(terminals, weightFn, availFilter);
    }

    /* -------------------------------------------------------------- */
    /*  Needed colors                                                  */
    /* -------------------------------------------------------------- */

    /** @private */
    _computeNeededColors(plan, myId) {
      const needs = { locomotive: 0, gray: 0 };

      if (!plan?.edges) return needs;

      for (const edge of plan.edges) {
        if (edge.claimedBy === myId) continue;

        const base = edge.length - (edge.ferryCount || 0);
        needs.locomotive += (edge.ferryCount || 0);

        if (edge.color === 'gray') {
          needs.gray += base;
        } else {
          needs[edge.color] = (needs[edge.color] || 0) + base;
        }
      }
      return needs;
    }

    /* -------------------------------------------------------------- */
    /*  Route urgency ranking                                          */
    /* -------------------------------------------------------------- */

    /**
     * @typedef {Object} PlannedRoute
     * @property {Object}  edge        - Graph edge data.
     * @property {number}  urgency     - 0-1 urgency score.
     * @property {number}  ticketCount - Tickets that use this edge.
     * @property {boolean} bottleneck  - True if no alternative exists.
     */

    /** @private */
    _rankRouteUrgencies(graph, plan, myId, ticketStatus) {
      if (!plan?.edges) return [];

      const unclaimed = plan.edges.filter(e => e.claimedBy !== myId);
      if (unclaimed.length === 0) return [];

      const ticketEdgeSets = ticketStatus
        .filter(t => !t.complete)
        .map(t => new Set(t.missingEdges.map(e => e.id)));

      return unclaimed.map(edge => {
        const ticketCount = ticketEdgeSets.filter(s => s.has(edge.id)).length;

        const availNoEdge = (d) => {
          if (d.id === edge.id) return false;
          return !d.claimedBy || d.claimedBy === myId;
        };
        const alt = graph.dijkstra(edge.from, edge.to, d => d.length, availNoEdge);
        const bottleneck = !alt;
        const altCostRatio = alt ? alt.cost / edge.length : Infinity;

        let urgency = 0;
        urgency += bottleneck ? 0.4 : 0.4 * (1 - 1 / (1 + altCostRatio));
        urgency += Math.min(ticketCount / 3, 1) * 0.35;
        urgency += (edge.length <= 3 ? 0.15 : 0.05);
        urgency += (edge.isTunnel ? -0.05 : 0);
        urgency = Math.max(0, Math.min(1, urgency));

        return { edge, urgency, ticketCount, bottleneck };
      }).sort((a, b) => b.urgency - a.urgency);
    }

    /* -------------------------------------------------------------- */
    /*  Claimable routes                                               */
    /* -------------------------------------------------------------- */

    /**
     * @typedef {Object} ClaimableRoute
     * @property {Object}  edge      - Graph edge data.
     * @property {boolean} inPlan    - Whether this route is in the Steiner plan.
     * @property {string}  bestColor - Optimal color to use (for gray routes).
     */

    /** @private */
    _findClaimableRoutes(state, graph, hand, plan) {
      const me = state.me;
      if (!me || me.trainsRemaining < 1) return [];

      const planEdgeIds = new Set((plan?.edges || []).map(e => e.id));
      const results = [];

      for (const { data } of graph.getAllEdges()) {
        if (data.claimedBy) continue;
        if (data.length > me.trainsRemaining) continue;

        const affordResult = RoutePlanner.canAffordRoute(data, hand);
        if (!affordResult.affordable) continue;

        results.push({
          edge:      data,
          inPlan:    planEdgeIds.has(data.id),
          bestColor: affordResult.bestColor,
        });
      }

      return results;
    }

    /* -------------------------------------------------------------- */
    /*  Affordability check                                            */
    /* -------------------------------------------------------------- */

    /**
     * Can the player claim this route given their current hand?
     * @param {Object} route - Route edge data.
     * @param {Object<string,number>} hand - Card counts by color.
     * @returns {{affordable: boolean, bestColor: string|null}}
     */
    static canAffordRoute(route, hand) {
      const locos = hand[TTR.CardColor.LOCOMOTIVE] || 0;
      const ferryNeed = route.ferryCount || 0;

      if (locos < ferryNeed) return { affordable: false, bestColor: null };

      if (route.color !== 'gray') {
        const colorCards = hand[route.color] || 0;
        if (colorCards + locos >= route.length) {
          return { affordable: true, bestColor: route.color };
        }
        return { affordable: false, bestColor: null };
      }

      let bestColor = null;
      let bestSurplus = -Infinity;

      for (const color of TTR.REGULAR_COLORS) {
        const colorCards = hand[color] || 0;
        const total = colorCards + locos;
        if (total >= route.length) {
          const surplus = total - route.length;
          if (surplus > bestSurplus) {
            bestSurplus = surplus;
            bestColor = color;
          }
        }
      }

      return { affordable: bestColor !== null, bestColor };
    }

    /* -------------------------------------------------------------- */
    /*  Tunnel extra cost estimate                                     */
    /* -------------------------------------------------------------- */

    /**
     * Expected additional cards needed when claiming a tunnel route.
     * @param {Object} route - Route edge data (must be tunnel).
     * @param {Object<string,number>} deckEstimate - Estimated remaining deck composition.
     * @param {number} deckSize - Total cards remaining in deck.
     * @returns {number} Expected extra cards (0-3).
     */
    static tunnelExtraCost(route, deckEstimate, deckSize) {
      if (!route.isTunnel || deckSize <= 0) return 0;

      const matchColor = route.color !== 'gray' ? route.color : null;
      let matchingCards = (deckEstimate[TTR.CardColor.LOCOMOTIVE] || 0);
      if (matchColor) {
        matchingCards += (deckEstimate[matchColor] || 0);
      } else {
        let maxColor = 0;
        for (const c of TTR.REGULAR_COLORS) {
          maxColor = Math.max(maxColor, deckEstimate[c] || 0);
        }
        matchingCards += maxColor;
      }

      const pMatch = Math.min(matchingCards / deckSize, 1);
      return 3 * pMatch;
    }
  }

  TTR.RoutePlanner = RoutePlanner;

})();
