/**
 * @file Destination ticket data for Ticket to Ride: Europe.
 * 6 long-route tickets (blue) + 40 regular tickets = 46 total.
 *
 * DATA ACCURACY: Validated against BGA gamedatas (ground-truth extraction).
 * City names use simplified ASCII to match europe-map.js.
 *
 * Depends on: (none -- pure data)
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ================================================================== */
  /*  Ticket definition helper                                           */
  /* ================================================================== */

  /**
   * @typedef {Object} TicketDefinition
   * @property {string} id     - Unique ticket identifier.
   * @property {string} from   - Origin city (as printed on the board).
   * @property {string} to     - Destination city.
   * @property {number} points - Point value (positive if completed, negative if not).
   * @property {boolean} isLong - True for long-route (blue) tickets.
   */

  let _nextId = 0;

  /**
   * @param {string} from
   * @param {string} to
   * @param {number} points
   * @param {boolean} [isLong=false]
   * @returns {TicketDefinition}
   */
  function TK(from, to, points, isLong = false) {
    return Object.freeze({
      id: `t${_nextId++}`,
      from,
      to,
      points,
      isLong,
    });
  }

  /* ================================================================== */
  /*  Long-route tickets (blue background, 20-21 points)                 */
  /* ================================================================== */

  /** @type {TicketDefinition[]} */
  const LONG_TICKETS = Object.freeze([
    TK('Lisboa',     'Danzig',     20, true),
    TK('Brest',      'Petrograd',  20, true),
    TK('Palermo',    'Moskva',     20, true),
    TK('Edinburgh',  'Athina',     21, true),
    TK('Cadiz',      'Stockholm',  21, true),
    TK('Kobenhavn',  'Erzurum',    21, true),
  ]);

  /* ================================================================== */
  /*  Regular tickets (5-13 points)                                      */
  /* ================================================================== */

  /** @type {TicketDefinition[]} */
  const SHORT_TICKETS = Object.freeze([
    TK('Amsterdam',     'Pamplona',       7),
    TK('Amsterdam',     'Wilno',         12),
    TK('Angora',        'Kharkov',       10),
    TK('Athina',        'Angora',         5),
    TK('Athina',        'Wilno',         11),
    TK('Barcelona',     'Bruxelles',      8),
    TK('Barcelona',     'Munchen',        8),
    TK('Berlin',        'Bucuresti',      8),
    TK('Berlin',        'Moskva',        12),
    TK('Berlin',        'Roma',           9),
    TK('Brest',         'Marseille',      7),
    TK('Brest',         'Venezia',        8),
    TK('Bruxelles',     'Danzig',         9),
    TK('Budapest',      'Sofia',          5),
    TK('Edinburgh',     'Paris',          7),
    TK('Essen',         'Kyiv',          10),
    TK('Frankfurt',     'Kobenhavn',      5),
    TK('Frankfurt',     'Smolensk',      13),
    TK('Kyiv',          'Petrograd',      6),
    TK('London',        'Berlin',         7),
    TK('London',        'Wien',          10),
    TK('Madrid',        'Zurich',         8),
    TK('Marseille',     'Essen',          8),
    TK('Palermo',       'Constantinople', 8),
    TK('Paris',         'Wien',           8),
    TK('Paris',         'Zagreb',         7),
    TK('Riga',          'Bucuresti',     10),
    TK('Roma',          'Smyrna',         8),
    TK('Sarajevo',      'Sevastopol',     8),
    TK('Smolensk',      'Rostov',         8),
    TK('Sofia',         'Smyrna',         5),
    TK('Stockholm',     'Wien',          11),
    TK('Venezia',       'Constantinople',10),
    TK('Warszawa',      'Smolensk',       6),
    TK('Kyiv',          'Sochi',          8),
    TK('Madrid',        'Dieppe',         8),
    TK('Zagreb',        'Brindisi',       6),
    TK('Zurich',        'Brindisi',       6),
    TK('Zurich',        'Budapest',       6),
    TK('Rostov',        'Erzurum',        5),
  ]);

  /* ================================================================== */
  /*  EuropeTickets class                                                */
  /* ================================================================== */

  /**
   * Provides access to the full set of TTR Europe destination tickets
   * and lookup utilities.
   */
  class EuropeTickets {

    /** @returns {TicketDefinition[]} The 6 long-route tickets. */
    static get longTickets() { return LONG_TICKETS; }

    /** @returns {TicketDefinition[]} The 40 regular tickets. */
    static get shortTickets() { return SHORT_TICKETS; }

    /** @returns {TicketDefinition[]} All 46 tickets combined. */
    static get allTickets() { return [...LONG_TICKETS, ...SHORT_TICKETS]; }

    /**
     * Finds a ticket by its unique id.
     * @param {string} id
     * @returns {TicketDefinition|undefined}
     */
    static getById(id) {
      return LONG_TICKETS.find(t => t.id === id) ||
             SHORT_TICKETS.find(t => t.id === id);
    }

    /**
     * Returns every ticket whose origin or destination matches the city.
     * @param {string} city
     * @returns {TicketDefinition[]}
     */
    static getTicketsForCity(city) {
      return this.allTickets.filter(t => t.from === city || t.to === city);
    }

    /**
     * Checks whether a ticket is completed given a set of connected city
     * pairs. Uses the provided graph and edge filter to test connectivity.
     * @param {TicketDefinition} ticket
     * @param {Graph} graph
     * @param {function} edgeFilter - Only edges where this returns true
     *   are considered (typically: route claimed by the current player,
     *   or reachable via their station).
     * @returns {boolean}
     */
    static isTicketComplete(ticket, graph, edgeFilter) {
      return graph.isConnected(ticket.from, ticket.to, edgeFilter);
    }
  }

  TTR.EuropeTickets = EuropeTickets;

})();
