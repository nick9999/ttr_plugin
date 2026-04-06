/**
 * @file Static data for the Ticket to Ride: Europe board.
 * Contains all 47 cities and 101 routes with their properties.
 *
 * DATA ACCURACY: Validated against BGA gamedatas (ground-truth extraction).
 * City names use simplified ASCII (BGA uses Zagrab/Zürich/München; we
 * normalize to Zagreb/Zurich/Munchen for consistency).
 *
 * Depends on: utils/constants.js, utils/graph.js
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};
  const RC  = TTR.RouteColor;

  /* ================================================================== */
  /*  City list                                                          */
  /* ================================================================== */

  /**
   * Every city on the TTR Europe board, using the names printed on the map.
   * @type {string[]}
   */
  const CITIES = Object.freeze([
    'Edinburgh', 'London', 'Dieppe', 'Brest', 'Paris', 'Amsterdam',
    'Bruxelles', 'Essen', 'Frankfurt', 'Kobenhavn', 'Stockholm',
    'Berlin', 'Danzig', 'Warszawa', 'Wilno', 'Riga', 'Petrograd',
    'Moskva', 'Smolensk', 'Kyiv', 'Kharkov', 'Rostov', 'Sochi',
    'Sevastopol', 'Constantinople', 'Angora', 'Erzurum', 'Smyrna',
    'Athina', 'Sofia', 'Bucuresti', 'Budapest', 'Wien', 'Munchen',
    'Zurich', 'Marseille', 'Pamplona', 'Barcelona', 'Madrid',
    'Lisboa', 'Cadiz', 'Venezia', 'Roma', 'Palermo', 'Brindisi',
    'Zagreb', 'Sarajevo',
  ]);

  /* ================================================================== */
  /*  Route definitions                                                  */
  /* ================================================================== */

  /**
   * @typedef {Object} RouteDefinition
   * @property {string} id       - Unique route identifier.
   * @property {string} from     - Source city name.
   * @property {string} to       - Destination city name.
   * @property {number} length   - Number of train cars required.
   * @property {string} color    - Route color (RouteColor enum value).
   * @property {boolean} isTunnel - True if this is a tunnel route.
   * @property {number} ferryCount - Locomotive icons on the route (0 = not a ferry).
   * @property {boolean} isDouble  - True if a parallel route exists between the same cities.
   */

  let _nextId = 0;

  /**
   * Shorthand factory to reduce repetition in the route table.
   * @param {string} from
   * @param {string} to
   * @param {number} length
   * @param {string} color
   * @param {Object} [opts]
   * @param {boolean} [opts.tunnel=false]
   * @param {number}  [opts.ferry=0]
   * @param {boolean} [opts.double=false]
   * @returns {RouteDefinition}
   */
  function R(from, to, length, color, opts = {}) {
    return Object.freeze({
      id:         `r${_nextId++}`,
      from,
      to,
      length,
      color,
      isTunnel:   opts.tunnel || false,
      ferryCount: opts.ferry  || 0,
      isDouble:   opts.double || false,
    });
  }

  const T   = { tunnel: true };
  const D   = { double: true };
  const TD  = { tunnel: true, double: true };
  const F1  = { ferry: 1 };
  const F2  = { ferry: 2 };
  const F1D = { ferry: 1, double: true };
  const F2D = { ferry: 2, double: true };

  /**
   * Complete route table for TTR Europe (101 routes).
   * Organised geographically for readability.
   * @type {RouteDefinition[]}
   */
  const ROUTES = Object.freeze([

    /* ---------- British Isles & Channel ---------- */
    R('Edinburgh',  'London',     4, RC.ORANGE, D),
    R('Edinburgh',  'London',     4, RC.BLACK,  D),
    R('London',     'Amsterdam',  2, RC.GRAY,   F2),
    R('London',     'Dieppe',     2, RC.GRAY,   F1D),
    R('London',     'Dieppe',     2, RC.GRAY,   F1D),

    /* ---------- France ---------- */
    R('Dieppe',    'Paris',      1, RC.PINK),
    R('Dieppe',    'Brest',      2, RC.ORANGE),
    R('Brest',     'Paris',      3, RC.BLACK),
    R('Brest',     'Pamplona',   4, RC.PINK),
    R('Bruxelles', 'Dieppe',     2, RC.GREEN),
    R('Marseille', 'Zurich',     2, RC.PINK,    T),
    R('Paris',     'Marseille',  4, RC.GRAY),
    R('Paris',     'Zurich',     3, RC.GRAY,    T),
    R('Marseille', 'Roma',       4, RC.GRAY,    T),

    /* ---------- Iberian Peninsula ---------- */
    R('Pamplona',  'Paris',      4, RC.BLUE,    D),
    R('Pamplona',  'Paris',      4, RC.GREEN,   D),
    R('Pamplona',  'Marseille',  4, RC.RED),
    R('Pamplona',  'Barcelona',  2, RC.GRAY,    T),
    R('Pamplona',  'Madrid',     3, RC.BLACK,   TD),
    R('Pamplona',  'Madrid',     3, RC.WHITE,   TD),
    R('Madrid',    'Barcelona',  2, RC.YELLOW),
    R('Madrid',    'Lisboa',     3, RC.PINK),
    R('Madrid',    'Cadiz',      3, RC.ORANGE),
    R('Lisboa',    'Cadiz',      2, RC.BLUE),
    R('Barcelona', 'Marseille',  4, RC.GRAY),

    /* ---------- Benelux & Germany ---------- */
    R('Amsterdam',  'Bruxelles',  1, RC.BLACK),
    R('Amsterdam',  'Essen',      3, RC.YELLOW),
    R('Amsterdam',  'Frankfurt',  2, RC.WHITE),
    R('Bruxelles',  'Paris',      2, RC.RED,    D),
    R('Bruxelles',  'Paris',      2, RC.YELLOW, D),
    R('Bruxelles',  'Frankfurt',  2, RC.BLUE),
    R('Essen',      'Frankfurt',  2, RC.GREEN),
    R('Essen',      'Berlin',     2, RC.BLUE),
    R('Essen',      'Kobenhavn',  3, RC.GRAY,   F1D),
    R('Essen',      'Kobenhavn',  3, RC.GRAY,   F1D),
    R('Frankfurt',  'Paris',      3, RC.WHITE,  D),
    R('Frankfurt',  'Paris',      3, RC.ORANGE, D),
    R('Frankfurt',  'Munchen',    2, RC.PINK),

    /* ---------- Central Europe ---------- */
    R('Berlin',    'Wien',       3, RC.GREEN),
    R('Berlin',    'Frankfurt',  3, RC.RED,     D),
    R('Berlin',    'Frankfurt',  3, RC.BLACK,   D),
    R('Berlin',    'Danzig',     4, RC.GRAY),
    R('Berlin',    'Warszawa',   4, RC.PINK,    D),
    R('Berlin',    'Warszawa',   4, RC.YELLOW,  D),
    R('Munchen',   'Wien',       3, RC.ORANGE),
    R('Munchen',   'Zurich',     2, RC.YELLOW,  T),
    R('Munchen',   'Venezia',    2, RC.BLUE,    T),
    R('Zurich',    'Venezia',    2, RC.GREEN,   T),
    R('Wien',      'Budapest',   1, RC.RED,     D),
    R('Wien',      'Budapest',   1, RC.WHITE,   D),
    R('Wien',      'Zagreb',     2, RC.GRAY),

    /* ---------- Italy ---------- */
    R('Venezia',  'Roma',       2, RC.BLACK),
    R('Venezia',  'Zagreb',     2, RC.GRAY),
    R('Roma',     'Brindisi',   2, RC.WHITE),
    R('Roma',     'Palermo',    4, RC.GRAY,    F1),
    R('Palermo',  'Brindisi',   3, RC.GRAY,    F1),
    R('Palermo',  'Smyrna',     6, RC.GRAY,    F2),

    /* ---------- Balkans ---------- */
    R('Zagreb',    'Budapest',    2, RC.ORANGE),
    R('Zagreb',    'Sarajevo',    3, RC.RED),
    R('Budapest',  'Sarajevo',    3, RC.PINK),
    R('Budapest',  'Bucuresti',   4, RC.GRAY,   T),
    R('Budapest',  'Kyiv',        6, RC.GRAY,   T),
    R('Sarajevo',  'Sofia',       2, RC.GRAY,   T),
    R('Sarajevo',  'Athina',      4, RC.GREEN),
    R('Sofia',     'Athina',      3, RC.PINK),
    R('Sofia',     'Bucuresti',   2, RC.GRAY,   T),
    R('Sofia',     'Constantinople', 3, RC.BLUE),
    R('Bucuresti', 'Constantinople', 3, RC.YELLOW),
    R('Bucuresti', 'Kyiv',        4, RC.GRAY),
    R('Bucuresti', 'Sevastopol',  4, RC.WHITE),

    /* ---------- Greek & Aegean Sea ---------- */
    R('Athina',   'Brindisi',    4, RC.GRAY,   F1),
    R('Athina',   'Smyrna',      2, RC.GRAY,   F1),

    /* ---------- Scandinavia & Baltic ---------- */
    R('Stockholm', 'Kobenhavn',   3, RC.WHITE,  D),
    R('Stockholm', 'Kobenhavn',   3, RC.YELLOW, D),
    R('Stockholm', 'Petrograd',   8, RC.GRAY,   T),

    /* ---------- Eastern Europe ---------- */
    R('Danzig',    'Warszawa',    2, RC.GRAY),
    R('Danzig',    'Riga',        3, RC.BLACK),
    R('Warszawa',  'Wilno',       3, RC.RED),
    R('Warszawa',  'Wien',        4, RC.BLUE),
    R('Warszawa',  'Kyiv',        4, RC.GRAY),
    R('Wilno',     'Petrograd',   4, RC.BLUE),
    R('Wilno',     'Riga',        4, RC.GREEN),
    R('Wilno',     'Smolensk',    3, RC.YELLOW),
    R('Wilno',     'Kyiv',        2, RC.GRAY),
    R('Riga',      'Petrograd',   4, RC.GRAY),
    R('Petrograd', 'Moskva',      4, RC.WHITE),
    R('Smolensk',  'Moskva',      2, RC.ORANGE),
    R('Smolensk',  'Kyiv',        3, RC.RED),
    R('Moskva',    'Kharkov',     4, RC.GRAY),
    R('Kharkov',   'Kyiv',        4, RC.GRAY),
    R('Kharkov',   'Rostov',      2, RC.GREEN),

    /* ---------- Black Sea & Turkey ---------- */
    R('Rostov',        'Sochi',            2, RC.GRAY),
    R('Rostov',        'Sevastopol',       4, RC.GRAY),
    R('Sochi',         'Erzurum',          3, RC.RED,    T),
    R('Sochi',         'Sevastopol',       2, RC.GRAY,   F1),
    R('Sevastopol',    'Erzurum',          4, RC.GRAY,   F2),
    R('Sevastopol',    'Constantinople',   4, RC.GRAY,   F2),
    R('Constantinople', 'Angora',          2, RC.GRAY,   T),
    R('Constantinople', 'Smyrna',          2, RC.GRAY,   T),
    R('Angora',        'Erzurum',          3, RC.BLACK),
    R('Angora',        'Smyrna',           3, RC.ORANGE, T),
  ]);

  /* ================================================================== */
  /*  EuropeMap class                                                    */
  /* ================================================================== */

  /**
   * Provides access to the static TTR Europe board data and builds
   * a {@link Graph} from it.
   */
  class EuropeMap {

    /** @returns {string[]} All city names on the board. */
    static get cities() { return CITIES; }

    /** @returns {RouteDefinition[]} All route definitions. */
    static get routes() { return ROUTES; }

    /**
     * Constructs a Graph populated with every city and route.
     * Each edge's `data` property is the full RouteDefinition,
     * augmented with a mutable `claimedBy` field (initially null).
     * @returns {Graph}
     */
    static buildGraph() {
      const graph = new TTR.Graph();

      for (const city of CITIES) {
        graph.addNode(city, { name: city });
      }

      for (const route of ROUTES) {
        graph.addEdge(route.from, route.to, {
          ...route,
          claimedBy: null,
        });
      }

      return graph;
    }

    /**
     * Returns the subset of routes connecting two specific cities.
     * Useful for checking double-route availability.
     * @param {string} cityA
     * @param {string} cityB
     * @returns {RouteDefinition[]}
     */
    static getRoutesBetween(cityA, cityB) {
      return ROUTES.filter(
        r => (r.from === cityA && r.to === cityB) ||
             (r.from === cityB && r.to === cityA),
      );
    }

    /**
     * Returns all routes that touch the given city.
     * @param {string} city
     * @returns {RouteDefinition[]}
     */
    static getRoutesForCity(city) {
      return ROUTES.filter(r => r.from === city || r.to === city);
    }

    /**
     * Counts the routes adjacent to each city.
     * @returns {Map<string, number>}
     */
    static getCityDegrees() {
      const degrees = new Map();
      for (const city of CITIES) degrees.set(city, 0);
      for (const r of ROUTES) {
        degrees.set(r.from, degrees.get(r.from) + 1);
        degrees.set(r.to, degrees.get(r.to) + 1);
      }
      return degrees;
    }
  }

  TTR.EuropeMap = EuropeMap;

})();
