/**
 * @file Global constants, enums, and configuration for the TTR Strategy Assistant.
 * All tunable weights, game rules, and enum values live here -- nothing is
 * hardcoded in logic modules.
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ------------------------------------------------------------------ */
  /*  Card & Route Color Enums                                          */
  /* ------------------------------------------------------------------ */

  /**
   * Train card colors that players collect and spend.
   * LOCOMOTIVE is the wild card.
   * @enum {string}
   */
  TTR.CardColor = Object.freeze({
    RED:        'red',
    ORANGE:     'orange',
    YELLOW:     'yellow',
    GREEN:      'green',
    BLUE:       'blue',
    PINK:       'pink',
    BLACK:      'black',
    WHITE:      'white',
    LOCOMOTIVE: 'locomotive',
  });

  /**
   * Route colors printed on the board.
   * GRAY routes accept any single color set.
   * @enum {string}
   */
  TTR.RouteColor = Object.freeze({
    RED:    'red',
    ORANGE: 'orange',
    YELLOW: 'yellow',
    GREEN:  'green',
    BLUE:   'blue',
    PINK:   'pink',
    BLACK:  'black',
    WHITE:  'white',
    GRAY:   'gray',
  });

  /** The eight non-wild card colors (order matches typical BGA display). */
  TTR.REGULAR_COLORS = Object.freeze([
    TTR.CardColor.RED,
    TTR.CardColor.ORANGE,
    TTR.CardColor.YELLOW,
    TTR.CardColor.GREEN,
    TTR.CardColor.BLUE,
    TTR.CardColor.PINK,
    TTR.CardColor.BLACK,
    TTR.CardColor.WHITE,
  ]);

  /* ------------------------------------------------------------------ */
  /*  Turn & Move Enums                                                 */
  /* ------------------------------------------------------------------ */

  /** @enum {string} Phases of a player's turn. */
  TTR.TurnPhase = Object.freeze({
    NOT_STARTED:     'not_started',
    AWAITING_ACTION: 'awaiting_action',
    DREW_FIRST_CARD: 'drew_first_card',
    CLAIMING_ROUTE:  'claiming_route',
    DRAWING_TICKETS: 'drawing_tickets',
    GAME_OVER:       'game_over',
  });

  /** @enum {string} All possible move types a player can perform. */
  TTR.MoveType = Object.freeze({
    CLAIM_ROUTE:      'claim_route',
    DRAW_CARD_FACEUP: 'draw_card_faceup',
    DRAW_CARD_DECK:   'draw_card_deck',
    DRAW_TICKETS:     'draw_tickets',
    BUILD_STATION:    'build_station',
  });

  /** @enum {string} Urgency levels for recommended moves. */
  TTR.Urgency = Object.freeze({
    LOW:      'low',
    MEDIUM:   'medium',
    HIGH:     'high',
    CRITICAL: 'critical',
  });

  /* ------------------------------------------------------------------ */
  /*  Scoring & Deck Constants                                          */
  /* ------------------------------------------------------------------ */

  /**
   * Points scored for claiming a route, keyed by route length.
   * TTR Europe uses lengths 1, 2, 3, 4, 6, and 8 only.
   * @type {Object<number, number>}
   */
  TTR.ROUTE_POINTS = Object.freeze({
    1: 1, 2: 2, 3: 4, 4: 7, 6: 15, 8: 21,
  });

  /** Cards of each regular color in the full deck. */
  TTR.CARDS_PER_COLOR = 12;

  /** Locomotive (wild) cards in the full deck. */
  TTR.LOCOMOTIVE_COUNT = 14;

  /** Total train cards in the deck: 12 x 8 + 14 = 110. */
  TTR.TOTAL_CARDS = 110;

  /** Cards dealt to each player at game start. */
  TTR.INITIAL_HAND_SIZE = 4;

  /** Train pieces each player begins with. */
  TTR.INITIAL_TRAINS = 45;

  /** Station tokens each player begins with. */
  TTR.INITIAL_STATIONS = 3;

  /** Face-up cards displayed in the card market. */
  TTR.FACE_UP_COUNT = 5;

  /**
   * Same-color cards required to build the Nth station (1-indexed).
   * 1st station = 1 card, 2nd = 2 cards, 3rd = 3 cards.
   * @type {number[]}
   */
  TTR.STATION_COSTS = Object.freeze([1, 2, 3]);

  /** Bonus points for the longest continuous path. */
  TTR.LONGEST_ROUTE_BONUS = 10;

  /** Points awarded per unused station at game end. */
  TTR.UNUSED_STATION_POINTS = 4;

  /** Game ends when any player's trains drop to this count or below. */
  TTR.END_GAME_TRAIN_THRESHOLD = 2;

  /* ------------------------------------------------------------------ */
  /*  Heuristic Weights (Conductor tuning)                              */
  /* ------------------------------------------------------------------ */

  /**
   * Scoring weights for the heuristic engine.
   * Higher values make that factor more influential in move ranking.
   * These are intentionally mutable so they can be tuned at runtime.
   * @type {Object<string, number>}
   */
  TTR.Weights = {
    TICKET_PROGRESS:  10.0,
    ROUTE_URGENCY:     8.0,
    BLOCKING_THREAT:   7.0,
    TEMPO:             6.0,
    POINT_EFFICIENCY:  5.0,
    CARD_EFFICIENCY:   4.0,
    STATION_VALUE:     4.0,
    LONGEST_ROUTE:     3.0,
  };

  /* ------------------------------------------------------------------ */
  /*  Message & Notification Types (content ↔ page script)              */
  /* ------------------------------------------------------------------ */

  /** @enum {string} Messages between the injected page script and content script. */
  TTR.MessageType = Object.freeze({
    GAME_DATA_INIT: 'ttr_game_data_init',
    NOTIFICATION:   'ttr_notification',
    STATE_REQUEST:  'ttr_state_request',
    READY:          'ttr_ready',
  });

  /**
   * BGA notification type strings we listen for.
   * Mapped from the TTR Europe server implementation.
   * @enum {string}
   */
  TTR.BGANotification = Object.freeze({
    ROUTE_CLAIMED:   'claimRoute',
    CARD_PICKED:     'pickCard',
    CARD_DRAWN:      'drawCard',
    TICKETS_DRAWN:   'drawDestinations',
    TICKETS_KEPT:    'keepDestinations',
    FACE_UP_REFRESH: 'refreshCards',
    TURN_CHANGE:     'updateTurn',
    SCORE_UPDATE:    'updateScore',
    STATION_BUILT:   'buildStation',
    GAME_END:        'endGame',
    TUNNEL_ATTEMPT:  'attemptTunnel',
    TUNNEL_RESULT:   'tunnelResult',
  });

})();
