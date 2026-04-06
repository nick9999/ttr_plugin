/**
 * @file Combines all heuristic sub-modules to produce ranked move
 *       recommendations for the current game state.
 *
 * Pipeline:
 *   1. RoutePlanner.analyze()   → plan, ticket status, urgencies
 *   2. CardEvaluator            → face-up / deck draw scores
 *   3. BlockingDetector.analyze → threats, station options
 *   4. Enumerate all legal moves
 *   5. Score each move with weighted heuristic factors
 *   6. Sort and return top recommendations
 *
 * Depends on: utils/constants.js, data/europe-map.js,
 *             conductor/heuristic/route-planner.js,
 *             conductor/heuristic/card-evaluator.js,
 *             conductor/heuristic/blocking-detector.js
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ================================================================== */
  /*  Move type definitions                                              */
  /* ================================================================== */

  /**
   * @typedef {Object} ScoredMove
   * @property {string}  type        - MoveType enum value.
   * @property {number}  score       - Composite score (higher = better).
   * @property {string}  urgency     - Urgency enum value.
   * @property {string}  explanation - Human-readable reasoning.
   * @property {Object}  [route]     - Route data (CLAIM_ROUTE).
   * @property {string}  [bestColor] - Color to play (CLAIM_ROUTE on gray).
   * @property {string}  [cardColor] - Card color (DRAW_CARD_FACEUP).
   * @property {number}  [slot]      - Face-up slot (DRAW_CARD_FACEUP).
   * @property {string}  [city]      - City name (BUILD_STATION).
   * @property {Object}  breakdown   - Sub-scores for debugging.
   */

  /* ================================================================== */
  /*  HeuristicConductor                                                 */
  /* ================================================================== */

  class HeuristicConductor {

    /**
     * Generate ranked move recommendations for the current game state.
     *
     * @param {GameState} state
     * @returns {ScoredMove[]} Sorted best-first.
     */
    recommend(state) {
      const me = state.me;
      if (!me || state.turnPhase === TTR.TurnPhase.GAME_OVER) return [];

      const planner  = new TTR.RoutePlanner();
      const analysis = planner.analyze(state);
      const threats  = TTR.BlockingDetector.analyze(state, analysis);
      const tempo    = HeuristicConductor._tempoFactor(state);

      const moves = [];

      if (state.turnPhase === TTR.TurnPhase.AWAITING_ACTION) {
        moves.push(...this._scoreClaimMoves(state, analysis, threats, tempo));
        moves.push(...this._scoreDrawMoves(state, analysis, tempo));
        moves.push(...this._scoreTicketDraw(state, analysis, tempo));
        moves.push(...this._scoreStationMoves(state, analysis, threats, tempo));
      } else if (state.turnPhase === TTR.TurnPhase.DREW_FIRST_CARD) {
        moves.push(...this._scoreSecondDraw(state, analysis));
      }

      for (const m of moves) {
        m.urgency = HeuristicConductor._urgencyFromScore(m.score);
      }

      moves.sort((a, b) => b.score - a.score);
      return moves;
    }

    /* -------------------------------------------------------------- */
    /*  Claim route scoring                                            */
    /* -------------------------------------------------------------- */

    /** @private */
    _scoreClaimMoves(state, analysis, threats, tempo) {
      const { claimableRoutes, plan, plannedRoutes, ticketStatus } = analysis;
      const W = TTR.Weights;
      const moves = [];

      for (const cr of claimableRoutes) {
        const edge = cr.edge;
        const points = TTR.ROUTE_POINTS[edge.length] || 0;
        const planned = plannedRoutes.find(pr => pr.edge.id === edge.id);

        const ticketProgress = planned
          ? planned.urgency
          : HeuristicConductor._adhocTicketValue(edge, ticketStatus);

        const routeUrgency = planned ? planned.urgency : 0;
        const blockScore = TTR.BlockingDetector.scoreClaimUrgency(edge, threats);

        const pointEff = Math.min(points / 21, 1);
        const tempoScore = HeuristicConductor._claimTempo(edge, state, tempo);

        const longestBonus = edge.length >= 4 ? 0.2 : edge.length >= 3 ? 0.1 : 0;

        const breakdown = {
          ticketProgress, routeUrgency, blockScore,
          pointEff, tempoScore, longestBonus,
        };

        const score =
          W.TICKET_PROGRESS  * ticketProgress +
          W.ROUTE_URGENCY    * routeUrgency +
          W.BLOCKING_THREAT  * blockScore +
          W.POINT_EFFICIENCY * pointEff +
          W.TEMPO            * tempoScore +
          W.LONGEST_ROUTE    * longestBonus;

        const inPlan = cr.inPlan;
        const explanation = inPlan
          ? `Claim ${edge.from}–${edge.to} (${edge.length}${edge.color !== 'gray' ? ' ' + edge.color : ''}): in plan, +${points}pts`
          : `Claim ${edge.from}–${edge.to} (${edge.length}): opportunistic, +${points}pts`;

        moves.push({
          type: TTR.MoveType.CLAIM_ROUTE,
          score, urgency: '', explanation, breakdown,
          route: edge, bestColor: cr.bestColor,
        });
      }

      return moves;
    }

    /** Route-claim tempo score: higher when trains are scarce. @private */
    static _claimTempo(edge, state, tempo) {
      const me = state.me;
      if (!me) return 0;

      const trainRatio = edge.length / me.trainsRemaining;
      if (state.lastTurn) return 0.9;
      return 0.3 + tempo * 0.4 + trainRatio * 0.2;
    }

    /**
     * Check if a non-plan route still helps ticket progress
     * (e.g. it's adjacent to our network and moves toward a ticket city).
     * @private
     */
    static _adhocTicketValue(edge, ticketStatus) {
      const incomplete = ticketStatus.filter(t => !t.complete);
      if (incomplete.length === 0) return 0;

      for (const ts of incomplete) {
        const cities = [ts.ticket.from, ts.ticket.to];
        if (cities.includes(edge.from) || cities.includes(edge.to)) return 0.15;
      }
      return 0;
    }

    /* -------------------------------------------------------------- */
    /*  Card draw scoring                                              */
    /* -------------------------------------------------------------- */

    /** @private */
    _scoreDrawMoves(state, analysis, tempo) {
      const W = TTR.Weights;
      const { neededColors } = analysis;
      const moves = [];

      const faceUps = TTR.CardEvaluator.scoreFaceUpCards(state, neededColors, false);
      for (const fc of faceUps) {
        if (fc.score < 0) continue;

        const drawTempo = state.lastTurn ? 0.1 : (1 - tempo) * 0.5;

        const score =
          W.CARD_EFFICIENCY * fc.score +
          W.TEMPO           * drawTempo;

        moves.push({
          type: TTR.MoveType.DRAW_CARD_FACEUP,
          score, urgency: '', breakdown: { cardScore: fc.score, drawTempo },
          explanation: `Draw ${fc.color} from face-up slot ${fc.slot}`,
          cardColor: fc.color, slot: fc.slot,
        });
      }

      const deckEV = TTR.CardEvaluator.scoreDeckDraw(state, neededColors);
      const deckTempo = state.lastTurn ? 0.1 : (1 - tempo) * 0.5;
      const deckScore =
        W.CARD_EFFICIENCY * deckEV +
        W.TEMPO           * deckTempo;

      moves.push({
        type: TTR.MoveType.DRAW_CARD_DECK,
        score: deckScore, urgency: '',
        breakdown: { deckEV, deckTempo },
        explanation: `Draw from deck (EV: ${(deckEV * 100).toFixed(0)}% relevance)`,
      });

      return moves;
    }

    /** Score card draws when we've already drawn one card. @private */
    _scoreSecondDraw(state, analysis) {
      const W = TTR.Weights;
      const { neededColors } = analysis;
      const moves = [];

      const faceUps = TTR.CardEvaluator.scoreFaceUpCards(state, neededColors, true);
      for (const fc of faceUps) {
        if (fc.score < 0) continue;
        moves.push({
          type: TTR.MoveType.DRAW_CARD_FACEUP,
          score: W.CARD_EFFICIENCY * fc.score,
          urgency: '', breakdown: { cardScore: fc.score },
          explanation: `Draw ${fc.color} (2nd card, slot ${fc.slot})`,
          cardColor: fc.color, slot: fc.slot,
        });
      }

      const deckEV = TTR.CardEvaluator.scoreDeckDraw(state, neededColors);
      moves.push({
        type: TTR.MoveType.DRAW_CARD_DECK,
        score: W.CARD_EFFICIENCY * deckEV,
        urgency: '', breakdown: { deckEV },
        explanation: `Draw from deck (2nd card, EV: ${(deckEV * 100).toFixed(0)}%)`,
      });

      return moves;
    }

    /* -------------------------------------------------------------- */
    /*  Ticket draw scoring                                            */
    /* -------------------------------------------------------------- */

    /** @private */
    _scoreTicketDraw(state, analysis, tempo) {
      if (state.destinationDeckCount <= 0) return [];
      if (state.lastTurn) return [];

      const me = state.me;
      if (!me) return [];

      const completedCount = analysis.ticketStatus.filter(t => t.complete).length;
      const totalTickets   = me.destinations.length;
      const allComplete    = totalTickets > 0 && completedCount === totalTickets;

      let score = 0;
      if (allComplete) {
        score = TTR.Weights.TICKET_PROGRESS * 0.6;
      } else if (totalTickets === 0) {
        score = TTR.Weights.TICKET_PROGRESS * 0.8;
      } else {
        const progressRatio = completedCount / totalTickets;
        score = TTR.Weights.TICKET_PROGRESS * progressRatio * 0.2;
      }

      score *= (1 - tempo * 0.5);

      const explanation = allComplete
        ? 'Draw tickets: all current tickets complete'
        : totalTickets === 0
          ? 'Draw tickets: no destinations yet'
          : `Draw tickets (${completedCount}/${totalTickets} complete)`;

      return [{
        type: TTR.MoveType.DRAW_TICKETS,
        score, urgency: '', explanation,
        breakdown: { completedCount, totalTickets, tempo },
      }];
    }

    /* -------------------------------------------------------------- */
    /*  Station scoring                                                */
    /* -------------------------------------------------------------- */

    /** @private */
    _scoreStationMoves(state, analysis, threats, tempo) {
      if (!state.me || state.me.stationsRemaining <= 0) return [];

      const stationOpts = threats.stations;
      if (!stationOpts || stationOpts.length === 0) return [];

      const W = TTR.Weights;

      return stationOpts.slice(0, 3).map(opt => {
        const score =
          W.STATION_VALUE    * opt.value +
          W.TICKET_PROGRESS  * opt.rescuedTickets.length * 0.15 +
          W.TEMPO            * (state.lastTurn ? 0.5 : 0.1);

        return {
          type: TTR.MoveType.BUILD_STATION,
          score, urgency: '',
          explanation: `Build station at ${opt.city} (rescues ${opt.rescuedTickets.length} ticket${opt.rescuedTickets.length !== 1 ? 's' : ''})`,
          city: opt.city, breakdown: { value: opt.value, rescued: opt.rescuedTickets },
        };
      });
    }

    /* -------------------------------------------------------------- */
    /*  Tempo and urgency helpers                                      */
    /* -------------------------------------------------------------- */

    /**
     * Game tempo factor: 0 = early game (plenty of time),
     * 1 = late game (trains running out).
     * @param {GameState} state
     * @returns {number}
     */
    static _tempoFactor(state) {
      const me = state.me;
      if (!me) return 0.5;
      if (state.lastTurn) return 1.0;

      const trainUsed = TTR.INITIAL_TRAINS - me.trainsRemaining;
      return Math.min(1, trainUsed / TTR.INITIAL_TRAINS + state.claimedRoutes.size / 80);
    }

    /**
     * Map a raw score to an urgency label.
     * @param {number} score
     * @returns {string}
     */
    static _urgencyFromScore(score) {
      if (score >= 50) return TTR.Urgency.CRITICAL;
      if (score >= 30) return TTR.Urgency.HIGH;
      if (score >= 15) return TTR.Urgency.MEDIUM;
      return TTR.Urgency.LOW;
    }
  }

  TTR.HeuristicConductor = HeuristicConductor;

})();
