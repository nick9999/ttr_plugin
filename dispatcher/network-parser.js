/**
 * @file Normalizes raw BGA data into our string-based game model.
 * Pure functions with no DOM or page-context dependencies -- fully
 * unit-testable in Node.
 *
 * BGA uses numeric IDs for cities, routes, card types, and color codes.
 * This module translates all of those into the string-based model defined
 * in utils/constants.js and data/europe-map.js.
 *
 * Depends on: utils/constants.js
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ================================================================== */
  /*  BGA → model mapping constants                                     */
  /* ================================================================== */

  /**
   * BGA numeric route color → RouteColor string.
   * Color 0 (gray) has no card equivalent; it accepts any single color set.
   */
  const BGA_ROUTE_COLOR = Object.freeze({
    0: 'gray', 1: 'pink', 2: 'white', 3: 'blue', 4: 'yellow',
    5: 'orange', 6: 'black', 7: 'red', 8: 'green',
  });

  /**
   * BGA numeric card type → CardColor string.
   * Type 0 = locomotive (wild); types 1-8 align with route colors 1-8.
   */
  const BGA_CARD_TYPE = Object.freeze({
    0: 'locomotive', 1: 'pink', 2: 'white', 3: 'blue', 4: 'yellow',
    5: 'orange', 6: 'black', 7: 'red', 8: 'green',
  });

  /** BGA city names that differ from our simplified ASCII convention. */
  const BGA_CITY_NORMALIZE = Object.freeze({
    'Zagrab':  'Zagreb',
    'Zürich':  'Zurich',
    'München': 'Munchen',
  });

  /**
   * BGA gamestate name → TurnPhase.
   * Unmapped states fall back to AWAITING_ACTION.
   */
  const BGA_STATE_TO_PHASE = Object.freeze({
    'gameSetup':                        TTR.TurnPhase.NOT_STARTED,
    'DealInitialDestinations':          TTR.TurnPhase.NOT_STARTED,
    'multiChooseInitialDestinations':   TTR.TurnPhase.DRAWING_TICKETS,
    'privateChooseInitialDestinations': TTR.TurnPhase.DRAWING_TICKETS,
    'chooseAction':                     TTR.TurnPhase.AWAITING_ACTION,
    'drawSecondCard':                   TTR.TurnPhase.DREW_FIRST_CARD,
    'chooseAdditionalDestinations':     TTR.TurnPhase.DRAWING_TICKETS,
    'confirmTunnel':                    TTR.TurnPhase.CLAIMING_ROUTE,
    'NextPlayer':                       TTR.TurnPhase.AWAITING_ACTION,
    'endScore':                         TTR.TurnPhase.GAME_OVER,
    'gameEnd':                          TTR.TurnPhase.GAME_OVER,
  });

  /* ================================================================== */
  /*  NetworkParser                                                      */
  /* ================================================================== */

  class NetworkParser {

    constructor() {
      /** @type {Map<number, string>} BGA city id → normalized name */
      this._cityMap = new Map();
      /** @type {Map<number, Object>} BGA route id → normalized route info */
      this._routeMap = new Map();
      this._initialized = false;
    }

    /** @returns {boolean} Whether init() has been called successfully. */
    get initialized() { return this._initialized; }

    /** @returns {number} Number of cities in the lookup table. */
    get cityCount() { return this._cityMap.size; }

    /** @returns {number} Number of routes in the lookup table. */
    get routeCount() { return this._routeMap.size; }

    /* -------------------------------------------------------------- */
    /*  Initialization from gamedatas.map                              */
    /* -------------------------------------------------------------- */

    /**
     * Build city and route lookup tables from the BGA map definition.
     * Must be called once before parseInitialState or parseNotification.
     * @param {Object} bgaMap - `gamedatas.map` with `cities` and `routes`.
     */
    init(bgaMap) {
      if (!bgaMap?.cities || !bgaMap?.routes) {
        throw new Error('NetworkParser.init: bgaMap must contain cities and routes');
      }

      this._cityMap.clear();
      for (const c of Object.values(bgaMap.cities)) {
        this._cityMap.set(Number(c.id), NetworkParser.normalizeCity(c.name));
      }

      this._routeMap.clear();
      for (const r of Object.values(bgaMap.routes)) {
        const id = Number(r.id);
        this._routeMap.set(id, {
          bgaId:      id,
          from:       this._cityMap.get(Number(r.from)),
          to:         this._cityMap.get(Number(r.to)),
          length:     r.spaces ? r.spaces.length : 0,
          color:      BGA_ROUTE_COLOR[r.color] || 'gray',
          isTunnel:   !!r.tunnel,
          ferryCount: r.locomotives || 0,
        });
      }

      this._initialized = true;
    }

    /* -------------------------------------------------------------- */
    /*  Static normalization helpers                                    */
    /* -------------------------------------------------------------- */

    /**
     * @param {string} bgaName - Raw city name from BGA.
     * @returns {string} Normalized ASCII city name.
     */
    static normalizeCity(bgaName) {
      return BGA_CITY_NORMALIZE[bgaName] || bgaName;
    }

    /**
     * @param {number} bgaType - BGA card type integer.
     * @returns {string} CardColor string.
     */
    static cardType(bgaType) {
      return BGA_CARD_TYPE[bgaType] ?? 'locomotive';
    }

    /**
     * @param {string} stateName - BGA gamestate name.
     * @returns {string} TurnPhase string.
     */
    static turnPhase(stateName) {
      return BGA_STATE_TO_PHASE[stateName] || TTR.TurnPhase.AWAITING_ACTION;
    }

    /* -------------------------------------------------------------- */
    /*  Lookup helpers                                                  */
    /* -------------------------------------------------------------- */

    /**
     * @param {number} bgaCityId
     * @returns {string|undefined}
     */
    resolveCity(bgaCityId) {
      return this._cityMap.get(Number(bgaCityId));
    }

    /**
     * @param {number} bgaRouteId
     * @returns {Object|undefined}
     */
    resolveRoute(bgaRouteId) {
      return this._routeMap.get(Number(bgaRouteId));
    }

    /* -------------------------------------------------------------- */
    /*  Parse initial gamedatas                                        */
    /* -------------------------------------------------------------- */

    /**
     * Extracts and normalizes the full initial game state from raw BGA
     * gamedatas.  Returns a plain object ready to populate GameState.
     * @param {Object} gd - The raw `gamedatas` object from BGA.
     * @returns {Object}
     */
    parseInitialState(gd) {
      this._assertReady();

      const players = {};
      for (const [pid, p] of Object.entries(gd.players || {})) {
        players[pid] = {
          id:                pid,
          name:              p.name || `Player ${pid}`,
          score:             Number(p.score) || 0,
          trainCarsPlayed:   Number(p.trainCarsCount) || 0,
          trainsRemaining:   Number(p.remainingTrainCarsCount) ?? TTR.INITIAL_TRAINS,
          stationsRemaining: Number(p.remainingStations) ?? TTR.INITIAL_STATIONS,
          destinationCount:  Number(p.destinationsCount) || 0,
          color:             p.color || '',
        };
      }

      const claimedRoutes = (gd.claimedRoutes || []).map(cr => ({
        bgaRouteId: Number(cr.routeId),
        playerId:   String(cr.playerId),
        route:      this._routeMap.get(Number(cr.routeId)) || null,
      }));

      const faceUpCards = [];
      for (const slot of Object.values(gd.visibleTrainCards || {})) {
        faceUpCards.push({
          bgaId: slot.id,
          slot:  Number(slot.location_arg),
          color: NetworkParser.cardType(slot.type),
        });
      }
      faceUpCards.sort((a, b) => a.slot - b.slot);

      const myHandCards = {};
      for (const card of (gd.handTrainCars || [])) {
        const color = NetworkParser.cardType(card.type);
        myHandCards[color] = (myHandCards[color] || 0) + 1;
      }

      const myDestinations = (gd.handDestinations || []).map(d => this._parseDestination(d));

      const phase = gd.gamestate
        ? NetworkParser.turnPhase(gd.gamestate.name)
        : TTR.TurnPhase.NOT_STARTED;

      const activePlayerId = gd.gamestate?.active_player
        ? String(gd.gamestate.active_player)
        : null;

      return {
        players,
        claimedRoutes,
        faceUpCards,
        myHandCards,
        myDestinations,
        builtStations:        gd.builtStations || [],
        trainDeckCount:       Number(gd.trainCarDeckCount) || 0,
        destinationDeckCount: Number(gd.destinationDeckCount) || 0,
        lastTurn:             !!gd.lastTurn,
        turnPhase:            phase,
        activePlayerId,
        playerOrder:          (gd.playerorder || []).map(String),
      };
    }

    /* -------------------------------------------------------------- */
    /*  Parse individual notifications                                 */
    /* -------------------------------------------------------------- */

    /**
     * Normalize a single BGA notification into a typed event.
     * @param {string} type - BGA notification type string.
     * @param {Object} args - Notification args payload.
     * @returns {{eventType: string, payload: Object}|null}
     */
    parseNotification(type, args) {
      this._assertReady();
      if (!args) return null;

      switch (type) {

        case TTR.BGANotification.ROUTE_CLAIMED:
          return {
            eventType: 'routeClaimed',
            payload: {
              playerId:   this._pid(args),
              bgaRouteId: Number(args.routeId ?? args.route_id),
              route:      this._routeMap.get(Number(args.routeId ?? args.route_id)) || null,
              cards:      (args.cards || []).map(c => NetworkParser.cardType(c.type)),
            },
          };

        case TTR.BGANotification.CARD_PICKED:
          return {
            eventType: 'cardPicked',
            payload: {
              playerId: this._pid(args),
              card:     args.card ? NetworkParser.cardType(args.card.type) : null,
              fromDeck: !!(args.fromDeck ?? args.from_deck),
              slot:     args.card?.location_arg != null ? Number(args.card.location_arg) : null,
            },
          };

        case TTR.BGANotification.CARD_DRAWN:
          return {
            eventType: 'cardDrawn',
            payload: {
              playerId: this._pid(args),
              card:     args.card ? NetworkParser.cardType(args.card.type) : null,
              count:    Number(args.count ?? args.nbr ?? 1),
            },
          };

        case TTR.BGANotification.TICKETS_DRAWN:
          return {
            eventType: 'ticketsDrawn',
            payload: {
              playerId:     this._pid(args),
              count:        Number(args.number ?? args.nbr ?? args.count ?? 0),
              destinations: (args.destinations || []).map(d => this._parseDestination(d)),
            },
          };

        case TTR.BGANotification.TICKETS_KEPT:
          return {
            eventType: 'ticketsKept',
            payload: {
              playerId:     this._pid(args),
              keptCount:    Number(args.keptCount ?? args.nbr ?? 0),
              destinations: (args.destinations || []).map(d => this._parseDestination(d)),
            },
          };

        case TTR.BGANotification.FACE_UP_REFRESH: {
          const cardSource = args.cards || Object.values(args.visibleTrainCards || {});
          return {
            eventType: 'faceUpRefresh',
            payload: {
              cards: cardSource.map(c => ({
                bgaId: c.id,
                slot:  Number(c.location_arg),
                color: NetworkParser.cardType(c.type),
              })),
            },
          };
        }

        case TTR.BGANotification.TURN_CHANGE:
          return {
            eventType: 'turnChanged',
            payload: {
              activePlayerId: String(
                args.activePlayerId ?? args.active_player ?? args.player_id ?? ''
              ),
            },
          };

        case TTR.BGANotification.SCORE_UPDATE:
          return {
            eventType: 'scoreUpdated',
            payload: {
              playerId: this._pid(args),
              score:    Number(args.score ?? args.player_score ?? 0),
            },
          };

        case TTR.BGANotification.STATION_BUILT:
          return {
            eventType: 'stationBuilt',
            payload: {
              playerId: this._pid(args),
              bgaCityId: Number(args.cityId ?? args.city_id),
              city:     this._cityMap.get(Number(args.cityId ?? args.city_id)) || null,
            },
          };

        case TTR.BGANotification.TUNNEL_ATTEMPT:
          return {
            eventType: 'tunnelAttempt',
            payload: {
              playerId:    this._pid(args),
              bgaRouteId:  Number(args.routeId ?? args.route_id),
              route:       this._routeMap.get(Number(args.routeId ?? args.route_id)) || null,
              drawnCards:  (args.cards || []).map(c => NetworkParser.cardType(c.type)),
              extraNeeded: Number(args.extraCards ?? args.additionalCards ?? 0),
            },
          };

        case TTR.BGANotification.TUNNEL_RESULT:
          return {
            eventType: 'tunnelResult',
            payload: {
              playerId:   this._pid(args),
              bgaRouteId: Number(args.routeId ?? args.route_id),
              success:    !!(args.success ?? args.claimed),
            },
          };

        case TTR.BGANotification.GAME_END:
          return {
            eventType: 'gameOver',
            payload: { scores: args.scores || {} },
          };

        default:
          return null;
      }
    }

    /* -------------------------------------------------------------- */
    /*  Private helpers                                                 */
    /* -------------------------------------------------------------- */

    /** @private */
    _assertReady() {
      if (!this._initialized) {
        throw new Error('NetworkParser not initialized -- call init(gamedatas.map) first');
      }
    }

    /** @private Extract player id as string from varying BGA arg shapes. */
    _pid(args) {
      return String(args.playerId ?? args.player_id ?? '');
    }

    /** @private Normalize a raw BGA destination ticket object. */
    _parseDestination(d) {
      return {
        bgaId:  d.id,
        from:   this._cityMap.get(Number(d.from)),
        to:     this._cityMap.get(Number(d.to)),
        points: Number(d.points),
      };
    }
  }

  /* ================================================================== */
  /*  Exports                                                            */
  /* ================================================================== */

  TTR.NetworkParser = NetworkParser;
  TTR.BGA_CARD_TYPE = BGA_CARD_TYPE;
  TTR.BGA_ROUTE_COLOR = BGA_ROUTE_COLOR;

})();
