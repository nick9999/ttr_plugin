/**
 * @file Reads live game state directly from the BGA DOM.
 *
 * Acts as a secondary data source to complement/validate data received
 * through the network layer (NetworkParser).  When the network layer
 * misses an update (e.g. reconnect), the DomScraper provides a fallback.
 *
 * All selectors target BGA's Ticket to Ride: Europe table page.
 * If BGA changes their markup, only this file needs updating.
 *
 * Depends on: utils/constants.js, dispatcher/network-parser.js
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ================================================================== */
  /*  BGA DOM selectors (centralized for easy maintenance)              */
  /* ================================================================== */

  const SEL = Object.freeze({
    FACE_UP_CARD:       '#train-cards-stock .stockitem',
    PLAYER_BOARD:       '.player-board',
    PLAYER_NAME:        '.player-name a',
    PLAYER_SCORE:       '#player_score_',
    TRAIN_COUNT:        '#train-cars-count_',
    STATION_COUNT:      '#stations-count_',
    DESTINATION_COUNT:  '#destination-count_',
    HAND_CARD:          '#myhand_item_',
    HAND_STOCK:         '#myhand .stockitem',
    ACTIVE_PLAYER:      '#pagemaintitletext .playername',
    GAME_LOG:           '#logs .log',
    CLAIMED_ROUTE:      '.route-claimed',
  });

  /**
   * BGA face-up card CSS class patterns.
   * BGA assigns classes like `stockitem_type_0` through `stockitem_type_8`.
   */
  const CARD_TYPE_RE = /stockitem_type_(\d+)/;

  /* ================================================================== */
  /*  DomScraper                                                         */
  /* ================================================================== */

  class DomScraper {

    /**
     * @param {Dispatcher} dispatcher - The Dispatcher to push updates into.
     */
    constructor(dispatcher) {
      this._dispatcher = dispatcher;
      /** @type {MutationObserver|null} */
      this._observer = null;
      this._attached = false;
    }

    /** @returns {boolean} Whether the MutationObserver is active. */
    get attached() { return this._attached; }

    /* -------------------------------------------------------------- */
    /*  One-shot DOM reads                                             */
    /* -------------------------------------------------------------- */

    /**
     * Scrape face-up cards from the card market.
     * @returns {Array<{slot: number, color: string}>}
     */
    scrapeFaceUpCards() {
      const results = [];
      const items = document.querySelectorAll(SEL.FACE_UP_CARD);
      items.forEach((el, idx) => {
        const match = el.className.match(CARD_TYPE_RE);
        if (match) {
          results.push({
            slot:  idx + 1,
            color: TTR.NetworkParser.cardType(Number(match[1])),
          });
        }
      });
      return results;
    }

    /**
     * Read score for a specific player from the scoreboard.
     * @param {string} playerId
     * @returns {number|null}
     */
    scrapePlayerScore(playerId) {
      const el = document.querySelector(`${SEL.PLAYER_SCORE}${playerId}`);
      return el ? Number(el.textContent) : null;
    }

    /**
     * Read remaining train car count for a player.
     * @param {string} playerId
     * @returns {number|null}
     */
    scrapeTrainCount(playerId) {
      const el = document.querySelector(`${SEL.TRAIN_COUNT}${playerId}`);
      return el ? Number(el.textContent) : null;
    }

    /**
     * Read remaining station count for a player.
     * @param {string} playerId
     * @returns {number|null}
     */
    scrapeStationCount(playerId) {
      const el = document.querySelector(`${SEL.STATION_COUNT}${playerId}`);
      return el ? Number(el.textContent) : null;
    }

    /**
     * Read destination ticket count for a player.
     * @param {string} playerId
     * @returns {number|null}
     */
    scrapeDestinationCount(playerId) {
      const el = document.querySelector(`${SEL.DESTINATION_COUNT}${playerId}`);
      return el ? Number(el.textContent) : null;
    }

    /**
     * Scrape all cards in "my hand" from the DOM.
     * @returns {Object<string, number>} color → count
     */
    scrapeMyHand() {
      const hand = {};
      const items = document.querySelectorAll(SEL.HAND_STOCK);
      items.forEach(el => {
        const match = el.className.match(CARD_TYPE_RE);
        if (match) {
          const color = TTR.NetworkParser.cardType(Number(match[1]));
          hand[color] = (hand[color] || 0) + 1;
        }
      });
      return hand;
    }

    /**
     * Read all visible player info from the DOM.
     * @returns {Object<string, {score: number, trains: number, stations: number, destinations: number}>}
     */
    scrapeAllPlayerInfo() {
      const result = {};
      const boards = document.querySelectorAll(SEL.PLAYER_BOARD);
      boards.forEach(board => {
        const idMatch = board.id?.match(/player_board_(\d+)/);
        if (!idMatch) return;

        const pid = idMatch[1];
        result[pid] = {
          score:        this.scrapePlayerScore(pid),
          trains:       this.scrapeTrainCount(pid),
          stations:     this.scrapeStationCount(pid),
          destinations: this.scrapeDestinationCount(pid),
        };
      });
      return result;
    }

    /* -------------------------------------------------------------- */
    /*  Full DOM sync                                                   */
    /* -------------------------------------------------------------- */

    /**
     * Perform a full DOM scrape and reconcile with current GameState.
     * Used after reconnects or when network data might be stale.
     */
    syncWithGameState() {
      if (!this._dispatcher?.ready) return;
      const state = this._dispatcher.state;

      const domPlayers = this.scrapeAllPlayerInfo();
      for (const [pid, info] of Object.entries(domPlayers)) {
        const ps = state.players.get(pid);
        if (!ps) continue;
        if (info.score != null)        ps.score = info.score;
        if (info.trains != null)       ps.trainsRemaining = info.trains;
        if (info.stations != null)     ps.stationsRemaining = info.stations;
        if (info.destinations != null) ps.destinationCount = info.destinations;
      }

      const domFaceUp = this.scrapeFaceUpCards();
      if (domFaceUp.length > 0) {
        state.faceUpCards = domFaceUp;
      }

      if (state.myPlayerId) {
        const domHand = this.scrapeMyHand();
        const me = state.me;
        if (me && Object.keys(domHand).length > 0) {
          me.hand = domHand;
        }
      }

      this._dispatcher.emit('domSynced', state.toJSON());
    }

    /* -------------------------------------------------------------- */
    /*  MutationObserver                                                */
    /* -------------------------------------------------------------- */

    /**
     * Start observing the DOM for changes that indicate game state updates.
     * Debounces rapid mutations into a single sync call.
     */
    attach() {
      if (this._attached) return;

      let syncTimeout = null;
      const debouncedSync = () => {
        if (syncTimeout) clearTimeout(syncTimeout);
        syncTimeout = setTimeout(() => this.syncWithGameState(), 300);
      };

      this._observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          const target = m.target;
          if (!(target instanceof Element)) continue;

          const isRelevant =
            target.matches?.('.player-board, .player-board *') ||
            target.matches?.('#train-cards-stock, #train-cards-stock *') ||
            target.matches?.('#myhand, #myhand *') ||
            target.id?.startsWith('player_score_') ||
            target.classList?.contains('route-claimed');

          if (isRelevant) {
            debouncedSync();
            break;
          }
        }
      });

      const gameArea = document.getElementById('game_play_area') || document.body;
      this._observer.observe(gameArea, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style'],
      });

      this._attached = true;
    }

    /** Stop observing DOM mutations. */
    detach() {
      if (this._observer) {
        this._observer.disconnect();
        this._observer = null;
      }
      this._attached = false;
    }
  }

  TTR.DomScraper = DomScraper;

})();
