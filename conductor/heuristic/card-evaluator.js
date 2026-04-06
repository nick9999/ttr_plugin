/**
 * @file Scores card-draw actions by relevance to the current route plan.
 *
 * Provides:
 *  - Per-color relevance scoring based on planned route needs.
 *  - Face-up card scoring (accounts for locomotive special rules).
 *  - Blind deck-draw expected value.
 *  - Deck composition estimation (known cards subtracted from full deck).
 *
 * Depends on: utils/constants.js, conductor/heuristic/route-planner.js
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ================================================================== */
  /*  CardEvaluator                                                      */
  /* ================================================================== */

  class CardEvaluator {

    /**
     * Estimate remaining deck composition.
     * Subtracts known locations (hands, face-up, discards implied by
     * claimed routes) from the full 110-card deck.
     *
     * @param {GameState} state
     * @returns {{counts: Object<string,number>, total: number}}
     */
    static estimateDeck(state) {
      const counts = {};
      for (const c of TTR.REGULAR_COLORS) counts[c] = TTR.CARDS_PER_COLOR;
      counts[TTR.CardColor.LOCOMOTIVE] = TTR.LOCOMOTIVE_COUNT;

      const subtract = (color, n) => {
        counts[color] = Math.max(0, (counts[color] || 0) - n);
      };

      const me = state.me;
      if (me) {
        for (const [color, n] of Object.entries(me.hand)) subtract(color, n);
      }

      for (const fc of state.faceUpCards) subtract(fc.color, 1);

      for (const [, { route }] of state.claimedRoutes) {
        if (!route) continue;
        if (route.color !== 'gray') {
          subtract(route.color, route.length);
        }
      }

      const total = Object.values(counts).reduce((s, n) => s + n, 0);
      return { counts, total };
    }

    /**
     * Score how relevant a card color is to the current plan.
     *
     * Factors:
     *  - Direct need: the plan requires N cards of this color.
     *  - Gray flex: gray routes could use any color; colors matching
     *    our largest gray need get a boost.
     *  - Locomotive bonus: always useful for tunnels/ferries.
     *  - Diminishing returns: extra copies above what's needed are less useful.
     *
     * @param {string} color - CardColor value.
     * @param {Object<string,number>} neededColors - From RoutePlanner.analyze.
     * @param {Object<string,number>} hand - Current hand.
     * @returns {number} Relevance score in [0, 1].
     */
    static scoreColorRelevance(color, neededColors, hand) {
      if (color === TTR.CardColor.LOCOMOTIVE) {
        const locoNeed = neededColors.locomotive || 0;
        const grayNeed = neededColors.gray || 0;
        const held = hand[TTR.CardColor.LOCOMOTIVE] || 0;
        const deficit = Math.max(0, locoNeed - held);
        const grayBonus = grayNeed > 0 ? 0.2 : 0;
        return Math.min(1, deficit * 0.25 + 0.3 + grayBonus);
      }

      const directNeed = neededColors[color] || 0;
      const grayNeed   = neededColors.gray || 0;
      const held       = hand[color] || 0;
      const deficit    = Math.max(0, directNeed - held);

      let score = 0;
      if (deficit > 0) {
        score += Math.min(deficit * 0.2, 0.6);
      } else if (directNeed > 0) {
        score += 0.1;
      }

      if (grayNeed > 0) {
        score += 0.15;
      }

      return Math.min(1, score);
    }

    /**
     * Score each face-up card as a draw candidate.
     *
     * @param {GameState} state
     * @param {Object<string,number>} neededColors
     * @param {boolean} isSecondDraw - True if player already drew one card this turn.
     * @returns {Array<{slot: number, color: string, score: number}>}
     */
    static scoreFaceUpCards(state, neededColors, isSecondDraw) {
      const hand = state.me?.hand || {};

      return state.faceUpCards.map(fc => {
        if (isSecondDraw && fc.color === TTR.CardColor.LOCOMOTIVE) {
          return { slot: fc.slot, color: fc.color, score: -1 };
        }

        let score = CardEvaluator.scoreColorRelevance(fc.color, neededColors, hand);

        if (!isSecondDraw && fc.color === TTR.CardColor.LOCOMOTIVE) {
          score *= 0.85;
        }

        return { slot: fc.slot, color: fc.color, score };
      }).sort((a, b) => b.score - a.score);
    }

    /**
     * Expected value of a blind deck draw, based on deck composition
     * and color relevance.
     *
     * @param {GameState} state
     * @param {Object<string,number>} neededColors
     * @returns {number} Expected relevance score in [0, 1].
     */
    static scoreDeckDraw(state, neededColors) {
      const hand = state.me?.hand || {};
      const { counts, total } = CardEvaluator.estimateDeck(state);
      if (total <= 0) return 0;

      let ev = 0;
      for (const [color, count] of Object.entries(counts)) {
        const p = count / total;
        ev += p * CardEvaluator.scoreColorRelevance(color, neededColors, hand);
      }
      return ev;
    }
  }

  TTR.CardEvaluator = CardEvaluator;

})();
