/**
 * @file Top-level Conductor facade with a pluggable engine interface.
 *
 * The default engine is HeuristicConductor.  Future engines (e.g.
 * Monte-Carlo tree search) can be swapped in via setEngine().
 *
 * Depends on: conductor/heuristic/heuristic-conductor.js
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ================================================================== */
  /*  Conductor                                                          */
  /* ================================================================== */

  class Conductor {

    constructor() {
      /** @type {{recommend: function(GameState): ScoredMove[]}} */
      this._engine = new TTR.HeuristicConductor();
    }

    /**
     * Replace the strategy engine.
     * Any object with a `recommend(state)` method is valid.
     * @param {{recommend: function}} engine
     */
    setEngine(engine) {
      if (typeof engine?.recommend !== 'function') {
        throw new Error('Engine must implement recommend(state)');
      }
      this._engine = engine;
    }

    /** @returns {string} Active engine class name. */
    get engineName() {
      return this._engine.constructor?.name || 'unknown';
    }

    /**
     * Produce ranked move recommendations for the given game state.
     * @param {GameState} state
     * @returns {ScoredMove[]} Best-first.
     */
    recommend(state) {
      return this._engine.recommend(state);
    }

    /**
     * Convenience: return only the top N moves.
     * @param {GameState} state
     * @param {number} [n=3]
     * @returns {ScoredMove[]}
     */
    topMoves(state, n = 3) {
      return this.recommend(state).slice(0, n);
    }
  }

  TTR.Conductor = Conductor;

})();
