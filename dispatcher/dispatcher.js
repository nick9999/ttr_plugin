/**
 * @file Central game-state manager and event bus.
 *
 * PlayerState  – immutable snapshot of one player's assets/progress.
 * GameState    – complete game snapshot (players, routes, cards, phase).
 * Dispatcher   – orchestrator that wires NetworkParser events into
 *                GameState mutations and emits typed events for the
 *                Conductor and Signal layers.
 *
 * Depends on: utils/constants.js, utils/graph.js, data/europe-map.js,
 *             data/europe-tickets.js, dispatcher/network-parser.js
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ================================================================== */
  /*  PlayerState                                                        */
  /* ================================================================== */

  class PlayerState {
    /**
     * @param {Object} opts
     * @param {string} opts.id
     * @param {string} opts.name
     * @param {number} opts.score
     * @param {number} opts.trainsRemaining
     * @param {number} opts.stationsRemaining
     * @param {number} opts.destinationCount
     * @param {string} opts.color
     */
    constructor(opts) {
      this.id                = opts.id;
      this.name              = opts.name;
      this.score             = opts.score ?? 0;
      this.trainsRemaining   = opts.trainsRemaining ?? TTR.INITIAL_TRAINS;
      this.stationsRemaining = opts.stationsRemaining ?? TTR.INITIAL_STATIONS;
      this.destinationCount  = opts.destinationCount ?? 0;
      this.color             = opts.color ?? '';

      /** @type {Object<string, number>} color → count (only for "me") */
      this.hand = {};
      /** @type {Object[]} destination tickets (only for "me") */
      this.destinations = [];
      /** @type {number[]} BGA route IDs claimed by this player */
      this.claimedRouteIds = [];
    }

    /** Total cards in hand. */
    get handSize() {
      return Object.values(this.hand).reduce((s, n) => s + n, 0);
    }

    /** @returns {PlayerState} deep copy */
    clone() {
      const ps = new PlayerState({
        id: this.id, name: this.name, score: this.score,
        trainsRemaining: this.trainsRemaining,
        stationsRemaining: this.stationsRemaining,
        destinationCount: this.destinationCount,
        color: this.color,
      });
      ps.hand = { ...this.hand };
      ps.destinations = this.destinations.map(d => ({ ...d }));
      ps.claimedRouteIds = [...this.claimedRouteIds];
      return ps;
    }
  }

  /* ================================================================== */
  /*  GameState                                                          */
  /* ================================================================== */

  class GameState {
    constructor() {
      /** @type {Map<string, PlayerState>} pid → PlayerState */
      this.players = new Map();
      /** @type {string|null} Our own player id */
      this.myPlayerId = null;
      /** @type {string|null} Currently active player */
      this.activePlayerId = null;
      /** @type {string[]} Turn order */
      this.playerOrder = [];

      /** @type {string} TurnPhase enum value */
      this.turnPhase = TTR.TurnPhase.NOT_STARTED;
      /** @type {boolean} */
      this.lastTurn = false;

      /**
       * Claimed routes: bgaRouteId → { playerId, route }
       * @type {Map<number, {playerId: string, route: Object}>}
       */
      this.claimedRoutes = new Map();

      /** @type {Array<{bgaId: *, slot: number, color: string}>} */
      this.faceUpCards = [];
      /** @type {number} */
      this.trainDeckCount = 0;
      /** @type {number} */
      this.destinationDeckCount = 0;

      /** @type {Array<{playerId: string, bgaCityId: number, city: string}>} */
      this.builtStations = [];

      /** @type {number} Monotonic counter for event ordering */
      this._eventSeq = 0;
    }

    /** Convenience: our PlayerState. */
    get me() {
      return this.myPlayerId ? this.players.get(this.myPlayerId) : null;
    }

    /** @returns {boolean} Whether it's our turn. */
    get isMyTurn() {
      return this.activePlayerId === this.myPlayerId;
    }

    /** Number of unclaimed routes (for tempo estimation). */
    get unclaimedRouteCount() {
      return (TTR.EuropeMap?.edgeCount ?? 101) - this.claimedRoutes.size;
    }

    /* -------------------------------------------------------------- */
    /*  State initialization                                           */
    /* -------------------------------------------------------------- */

    /**
     * Populate state from the normalized initial-state object returned
     * by NetworkParser.parseInitialState().
     * @param {Object}  parsed    - Output of NetworkParser.parseInitialState.
     * @param {string}   myPid    - The current user's player id.
     */
    initFromParsed(parsed, myPid) {
      this.myPlayerId    = String(myPid);
      this.activePlayerId = parsed.activePlayerId;
      this.playerOrder   = parsed.playerOrder;
      this.turnPhase     = parsed.turnPhase;
      this.lastTurn      = parsed.lastTurn;
      this.trainDeckCount       = parsed.trainDeckCount;
      this.destinationDeckCount = parsed.destinationDeckCount;

      this.players.clear();
      for (const [pid, pData] of Object.entries(parsed.players)) {
        const ps = new PlayerState({
          id:                pData.id,
          name:              pData.name,
          score:             pData.score,
          trainsRemaining:   pData.trainsRemaining,
          stationsRemaining: pData.stationsRemaining,
          destinationCount:  pData.destinationCount,
          color:             pData.color,
        });
        this.players.set(pid, ps);
      }

      const me = this.players.get(this.myPlayerId);
      if (me) {
        me.hand = { ...parsed.myHandCards };
        me.destinations = parsed.myDestinations.map(d => ({ ...d }));
      }

      this.claimedRoutes.clear();
      for (const cr of parsed.claimedRoutes) {
        this.claimedRoutes.set(cr.bgaRouteId, {
          playerId: cr.playerId,
          route:    cr.route,
        });
        const player = this.players.get(cr.playerId);
        if (player) {
          player.claimedRouteIds.push(cr.bgaRouteId);
        }
      }

      this.faceUpCards = parsed.faceUpCards.map(c => ({ ...c }));
      this.builtStations = (parsed.builtStations || []).map(s => ({ ...s }));
    }

    /* -------------------------------------------------------------- */
    /*  Apply notification events                                      */
    /* -------------------------------------------------------------- */

    /**
     * Apply a parsed notification to mutate game state.
     * @param {{eventType: string, payload: Object}} event
     * @returns {boolean} Whether state was actually mutated.
     */
    applyEvent(event) {
      if (!event) return false;
      const { eventType, payload } = event;

      switch (eventType) {

        case 'routeClaimed':
          return this._applyRouteClaimed(payload);

        case 'cardPicked':
          return this._applyCardPicked(payload);

        case 'cardDrawn':
          return this._applyCardDrawn(payload);

        case 'ticketsDrawn':
          return this._applyTicketsDrawn(payload);

        case 'ticketsKept':
          return this._applyTicketsKept(payload);

        case 'faceUpRefresh':
          this.faceUpCards = payload.cards.map(c => ({ ...c }));
          return true;

        case 'turnChanged':
          this.activePlayerId = payload.activePlayerId;
          this.turnPhase = TTR.TurnPhase.AWAITING_ACTION;
          return true;

        case 'scoreUpdated': {
          const p = this.players.get(payload.playerId);
          if (p) p.score = payload.score;
          return true;
        }

        case 'stationBuilt':
          return this._applyStationBuilt(payload);

        case 'tunnelAttempt':
          this.turnPhase = TTR.TurnPhase.CLAIMING_ROUTE;
          return true;

        case 'tunnelResult':
          if (payload.success) {
            this.turnPhase = TTR.TurnPhase.AWAITING_ACTION;
          }
          return true;

        case 'gameOver':
          this.turnPhase = TTR.TurnPhase.GAME_OVER;
          return true;

        default:
          return false;
      }
    }

    /* -------------------------------------------------------------- */
    /*  Event application helpers                                      */
    /* -------------------------------------------------------------- */

    /** @private */
    _applyRouteClaimed(p) {
      this.claimedRoutes.set(p.bgaRouteId, {
        playerId: p.playerId,
        route:    p.route,
      });

      const player = this.players.get(p.playerId);
      if (!player) return true;

      player.claimedRouteIds.push(p.bgaRouteId);
      if (p.route) {
        player.trainsRemaining -= p.route.length;
        player.score += TTR.ROUTE_POINTS[p.route.length] || 0;
      }

      if (p.playerId === this.myPlayerId && p.cards) {
        for (const color of p.cards) {
          if (player.hand[color]) player.hand[color]--;
          if (player.hand[color] <= 0) delete player.hand[color];
        }
      }

      if (player.trainsRemaining <= TTR.END_GAME_TRAIN_THRESHOLD) {
        this.lastTurn = true;
      }
      return true;
    }

    /** @private */
    _applyCardPicked(p) {
      if (p.playerId === this.myPlayerId && p.card) {
        const me = this.me;
        me.hand[p.card] = (me.hand[p.card] || 0) + 1;
      }

      if (!p.fromDeck && p.slot != null) {
        this.faceUpCards = this.faceUpCards.filter(c => c.slot !== p.slot);
      }

      if (p.fromDeck) {
        this.trainDeckCount = Math.max(0, this.trainDeckCount - 1);
      }

      if (this.turnPhase === TTR.TurnPhase.AWAITING_ACTION) {
        const isLoco = p.card === TTR.CardColor.LOCOMOTIVE && !p.fromDeck;
        this.turnPhase = isLoco
          ? TTR.TurnPhase.AWAITING_ACTION
          : TTR.TurnPhase.DREW_FIRST_CARD;
      } else if (this.turnPhase === TTR.TurnPhase.DREW_FIRST_CARD) {
        this.turnPhase = TTR.TurnPhase.AWAITING_ACTION;
      }

      return true;
    }

    /** @private */
    _applyCardDrawn(p) {
      if (p.playerId === this.myPlayerId && p.card) {
        const me = this.me;
        me.hand[p.card] = (me.hand[p.card] || 0) + (p.count || 1);
      }
      return true;
    }

    /** @private */
    _applyTicketsDrawn(p) {
      const player = this.players.get(p.playerId);
      if (player) {
        this.destinationDeckCount = Math.max(0, this.destinationDeckCount - (p.count || 0));
      }
      if (p.playerId === this.myPlayerId) {
        this.turnPhase = TTR.TurnPhase.DRAWING_TICKETS;
      }
      return true;
    }

    /** @private */
    _applyTicketsKept(p) {
      const player = this.players.get(p.playerId);
      if (player) {
        player.destinationCount += (p.keptCount || 0);
      }
      if (p.playerId === this.myPlayerId && p.destinations?.length) {
        const me = this.me;
        for (const d of p.destinations) {
          me.destinations.push({ ...d });
        }
      }
      this.turnPhase = TTR.TurnPhase.AWAITING_ACTION;
      return true;
    }

    /** @private */
    _applyStationBuilt(p) {
      this.builtStations.push({
        playerId:  p.playerId,
        bgaCityId: p.bgaCityId,
        city:      p.city,
      });
      const player = this.players.get(p.playerId);
      if (player) {
        player.stationsRemaining = Math.max(0, player.stationsRemaining - 1);
      }
      return true;
    }

    /* -------------------------------------------------------------- */
    /*  Graph annotation                                                */
    /* -------------------------------------------------------------- */

    /**
     * Returns a filter function for the board graph that keeps only
     * unclaimed routes (or routes claimed by the specified player).
     * @param {string} [allowPlayer] - Player id whose routes to include.
     * @returns {function}
     */
    availableRouteFilter(allowPlayer) {
      return (edgeData) => {
        const claim = this.claimedRoutes.get(edgeData.bgaId);
        if (!claim) return true;
        return allowPlayer ? claim.playerId === allowPlayer : false;
      };
    }

    /**
     * Returns a filter function that keeps only routes claimed by
     * the specified player.
     * @param {string} playerId
     * @returns {function}
     */
    playerRouteFilter(playerId) {
      return (edgeData) => {
        const claim = this.claimedRoutes.get(edgeData.bgaId);
        return claim?.playerId === playerId;
      };
    }

    /* -------------------------------------------------------------- */
    /*  Snapshot                                                        */
    /* -------------------------------------------------------------- */

    /** @returns {Object} Serializable snapshot for debugging. */
    toJSON() {
      const playersObj = {};
      for (const [pid, ps] of this.players) playersObj[pid] = ps;
      return {
        turnPhase:        this.turnPhase,
        activePlayerId:   this.activePlayerId,
        myPlayerId:       this.myPlayerId,
        lastTurn:         this.lastTurn,
        players:          playersObj,
        claimedRouteCount: this.claimedRoutes.size,
        faceUpCards:       this.faceUpCards,
        trainDeckCount:    this.trainDeckCount,
        destDeckCount:     this.destinationDeckCount,
        builtStations:     this.builtStations,
      };
    }
  }

  /* ================================================================== */
  /*  Dispatcher                                                         */
  /* ================================================================== */

  /**
   * Orchestrator that connects data sources (NetworkParser, DomScraper)
   * to the GameState and emits events for downstream consumers
   * (Conductor, Signal).
   */
  class Dispatcher {
    constructor() {
      /** @type {TTR.NetworkParser} */
      this.parser = new TTR.NetworkParser();
      /** @type {GameState} */
      this.state = new GameState();
      /** @type {Map<string, Set<function>>} event name → listeners */
      this._listeners = new Map();
      /** @type {boolean} */
      this._ready = false;
    }

    /** @returns {boolean} Whether the dispatcher has been initialized. */
    get ready() { return this._ready; }

    /* -------------------------------------------------------------- */
    /*  Event bus                                                       */
    /* -------------------------------------------------------------- */

    /**
     * Register a listener for a specific event type.
     * @param {string} eventType
     * @param {function} callback
     */
    on(eventType, callback) {
      if (!this._listeners.has(eventType)) {
        this._listeners.set(eventType, new Set());
      }
      this._listeners.get(eventType).add(callback);
    }

    /**
     * Remove a listener.
     * @param {string} eventType
     * @param {function} callback
     */
    off(eventType, callback) {
      this._listeners.get(eventType)?.delete(callback);
    }

    /**
     * Emit an event to all registered listeners.
     * @param {string} eventType
     * @param {Object} payload
     */
    emit(eventType, payload) {
      const listeners = this._listeners.get(eventType);
      if (!listeners) return;
      for (const cb of listeners) {
        try { cb(payload, this.state); }
        catch (e) { console.error(`[Dispatcher] listener error on ${eventType}:`, e); }
      }
    }

    /* -------------------------------------------------------------- */
    /*  Initialization                                                  */
    /* -------------------------------------------------------------- */

    /**
     * Initialize the dispatcher from raw BGA gamedatas.
     * @param {Object} rawGamedatas - Full gamedatas from BGA.
     * @param {string} myPlayerId   - Current user's BGA player id.
     */
    initGame(rawGamedatas, myPlayerId) {
      this.parser.init(rawGamedatas.map);
      const parsed = this.parser.parseInitialState(rawGamedatas);
      this.state.initFromParsed(parsed, myPlayerId);
      this._ready = true;
      this.emit('stateInitialized', this.state.toJSON());
    }

    /* -------------------------------------------------------------- */
    /*  Handle incoming BGA notifications                               */
    /* -------------------------------------------------------------- */

    /**
     * Process a single BGA notification, update state, and emit events.
     * @param {string} type - BGA notification type.
     * @param {Object} args - Notification args.
     */
    handleNotification(type, args) {
      if (!this._ready) return;

      const event = this.parser.parseNotification(type, args);
      if (!event) return;

      const mutated = this.state.applyEvent(event);
      if (mutated) {
        this.emit(event.eventType, event.payload);
        this.emit('stateChanged', {
          eventType: event.eventType,
          payload:   event.payload,
          state:     this.state,
        });

        if (this.state.isMyTurn &&
            this.state.turnPhase === TTR.TurnPhase.AWAITING_ACTION) {
          this.emit('myTurnReady', this.state);
        }
      }
    }

    /**
     * Process a batch of notifications (e.g. from replay or reconnect).
     * @param {Array<{type: string, args: Object}>} notifications
     */
    handleNotificationBatch(notifications) {
      for (const { type, args } of notifications) {
        this.handleNotification(type, args);
      }
    }
  }

  /* ================================================================== */
  /*  Exports                                                            */
  /* ================================================================== */

  TTR.PlayerState = PlayerState;
  TTR.GameState   = GameState;
  TTR.Dispatcher  = Dispatcher;

})();
