# TTR Strategy Assistant — Project Plan

Chrome extension to assist with optimal move selection during Ticket to Ride: Europe on [Board Game Arena](https://boardgamearena.com/).

## Architecture

| Component | Role | Status |
|-----------|------|--------|
| **Dispatcher** ("eyes") | Captures game state from BGA via network interception + DOM scraping | **Done** |
| **Conductor** ("brain") | Evaluates positions and ranks candidate moves using heuristics | **Done** |
| **Signal** ("voice") | Renders recommended moves as an in-page overlay | **Done** |

**Latency target**: full decision cycle in 30-40 seconds (player has 2 min per turn).

---

## Milestones

### M1 — Foundation ✅

Static data, graph algorithms, and validation infrastructure.

- [x] Chrome extension scaffold (Manifest V3, popup, content scripts)
- [x] Constants & enums (`CardColor`, `RouteColor`, `TurnPhase`, `MoveType`, scoring tables)
- [x] Europe map data — **47 cities, 101 routes** (11 double pairs, 18 tunnels, 13 ferries)
- [x] Destination tickets — **6 long-route + 40 regular = 46 total**
- [x] BGA ground-truth extraction script + fixture (`bga-ground-truth.json`)
- [x] Data validated field-by-field against BGA `gamedatas` (route count, colors, lengths, tunnels, ferries, ticket points)
- [x] Graph utility library:
  - [x] Adjacency list with parallel-edge support (double routes)
  - [x] Dijkstra shortest path (single-pair with early exit)
  - [x] Dijkstra single-source all-destinations (`dijkstraAll`)
  - [x] BFS with goal function + `isConnected`
  - [x] Connected components
  - [x] Longest simple path (DFS backtracking, for longest-route bonus)
  - [x] Subgraph extraction (filter by edge predicate)
  - [x] Reachable nodes, degree, edge count
  - [x] **Steiner tree approximation** (MST-of-metric-closure, 2-approx, with leaf pruning)
  - [x] UnionFind (disjoint-set) for Kruskal's MST
- [x] Test suite — **108 tests, 0 failures** (M1)
  - [x] `map-data.test.js` — 27 structural checks (counts, connectivity, hubs, doubles, ferries)
  - [x] `ticket-data.test.js` — 17 checks (counts, endpoints, completability, point ranges)
  - [x] `graph.test.js` — 54 checks (basics, Dijkstra, BFS, components, longest path, Steiner tree on synthetic + real board)
  - [x] `bga-ground-truth.test.js` — 10 checks (route counts, colors, tunnels, ferries, ticket pairs, points, long/short classification)

### M2 — Dispatcher ("eyes") ✅

Capture every game event from BGA and maintain a live `GameState` object.

- [x] **Network parser** (`dispatcher/network-parser.js`)
  - [x] BGA numeric city/route/color ID → string name lookup tables built from `gamedatas.map`
  - [x] Parse full initial `gamedatas` into normalized state object
  - [x] Parse 12 notification types (`claimRoute`, `pickCard`, `drawDestinations`, `tunnelAttempt`, etc.)
  - [x] Static helpers: `normalizeCity`, `cardType`, `turnPhase`
- [x] **GameState model** (`dispatcher/dispatcher.js`)
  - [x] `PlayerState` class: hand cards, destinations, claimed routes, scores, trains, stations
  - [x] `GameState` class: full game snapshot with event application (12 event types)
  - [x] `Dispatcher` orchestrator: event bus (on/off/emit), `initGame`, `handleNotification`, `handleNotificationBatch`
  - [x] Graph filter helpers: `availableRouteFilter`, `playerRouteFilter`
  - [x] Auto-detect last-turn trigger, face-up locomotive special rules, turn phase transitions
- [x] **DOM scraper** (`dispatcher/dom-scraper.js`)
  - [x] Scrape face-up cards, player scores/trains/stations/destinations from DOM
  - [x] `scrapeMyHand` for hand card reconciliation
  - [x] `MutationObserver` with debounced sync for real-time updates
  - [x] `syncWithGameState` for reconnect/fallback recovery
- [x] **Page script injection** (`content/injector.js` + `content/page-script.js`)
  - [x] `page-script.js`: polls for `gameui`, hooks `notifqueue.onNotification` (with XHR fallback)
  - [x] `injector.js`: injects page script, wires Dispatcher + DomScraper, handles `postMessage` bridge
  - [x] Visibility change listener for reconnect sync
- [x] **Test suite** — **78 new tests** (38 network-parser + 40 dispatcher)

### M3 — Conductor ("brain") ✅

Pure-logic strategy engine — unit-testable without a live BGA session.

- [x] **Route planner** (`conductor/heuristic/route-planner.js`)
  - [x] Annotated board graph: bridges static route IDs to BGA claimed routes via property matching
  - [x] Steiner tree plan for all incomplete ticket cities (with tunnel/ferry cost penalties)
  - [x] Per-ticket progress: complete flag, shortest remaining path, missing edges
  - [x] Route urgency ranking: bottleneck detection, multi-ticket shared edges, route length factor
  - [x] Needed colors: aggregated card requirements from planned unclaimed routes
  - [x] Claimable routes: affordability check (colored/gray/ferry), best-color selection for gray
  - [x] Tunnel extra cost estimator (probabilistic model from remaining deck composition)
- [x] **Card evaluator** (`conductor/heuristic/card-evaluator.js`)
  - [x] Deck composition estimation (subtract known cards from full 110-card deck)
  - [x] Per-color relevance scoring: direct need, gray flexibility, locomotive bonus, diminishing returns
  - [x] Face-up card ranking (locomotive special rules on first/second draw)
  - [x] Blind deck-draw expected value (weighted by color relevance × deck probability)
- [x] **Blocking detector** (`conductor/heuristic/blocking-detector.js`)
  - [x] Per-route threat assessment: nearby opponent routes, bottleneck flag, double-route discount
  - [x] Station placement evaluation: identifies cities that rescue blocked tickets via opponent routes
  - [x] Overall risk score for defensive prioritization
- [x] **Heuristic conductor** (`conductor/heuristic/heuristic-conductor.js`)
  - [x] Full move enumeration: claim route, draw face-up, draw deck, draw tickets, build station
  - [x] Weighted scoring across 8 factors (`TTR.Weights`): ticket progress, route urgency, blocking threat, point efficiency, tempo, card efficiency, station value, longest route
  - [x] Phase-aware: AWAITING_ACTION (full menu) vs DREW_FIRST_CARD (draw-only)
  - [x] Tempo model: early-game card accumulation vs late-game claiming pressure
  - [x] Urgency classification: LOW / MEDIUM / HIGH / CRITICAL
- [x] **Conductor orchestrator** (`conductor/conductor.js`)
  - [x] Pluggable engine via `setEngine()` (HeuristicConductor default)
  - [x] `recommend(state)` → ranked `ScoredMove[]` with breakdowns and explanations
  - [x] `topMoves(state, n)` convenience method
- [x] **Test suite** — **54 tests** covering all modules with synthetic game states

### M4 — Signal + Integration ("voice") ✅

Overlay UI and end-to-end wiring.

- [x] **Signal overlay** (`signal/signal.js` + `signal/signal.css`)
  - [x] Floating, draggable, collapsible dark-themed panel (fixed top-right)
  - [x] Top 5 ranked moves with scores and explanations
  - [x] Color-coded urgency indicators (LOW blue / MEDIUM orange / HIGH red / CRITICAL pulsing red)
  - [x] Ticket progress section: complete / incomplete / blocked status
  - [x] Footer stats: remaining trains, stations, hand size, score
  - [x] Auto-refresh on `stateChanged`, `myTurnReady`, and `domSynced` events (200 ms debounce)
- [x] **Popup** (`popup/popup.html` + `popup/popup.js`)
  - [x] Activation toggle (enable/disable overlay via chrome.runtime messaging)
  - [x] Live status display: active state, game detected, current turn phase
  - [x] 8 weight sliders (range 0–15, step 0.5) for tuning heuristic preferences
  - [x] Reset-to-defaults button
  - [x] Weights persisted to `chrome.storage.local` and hot-applied via messaging
- [x] **End-to-end wiring** (`content/injector.js`)
  - [x] Full Dispatcher → Conductor → Signal pipeline: page-script captures data, Dispatcher normalizes, Conductor evaluates, Signal renders
  - [x] Popup ↔ content script communication: `ttr_status`, `ttr_toggle`, `ttr_weights` messages via `chrome.runtime.onMessage`
  - [x] Persisted weight loading on startup from `chrome.storage.local`
  - [x] Visibility change handler for reconnect sync
  - [x] Manifest script load order fixed (heuristic modules before conductor facade)
- [x] **Full test suite**: 240 tests across 7 suites, 0 failures

---

## File Map

```
ttr_plugin/
├── manifest.json              # Chrome extension config (MV3)
├── package.json               # npm test scripts
├── PLAN.md                    # This file
│
├── utils/
│   ├── constants.js           # Enums, scoring tables, weights, message types
│   └── graph.js               # Graph, MinHeap, UnionFind, Dijkstra, Steiner tree
│
├── data/
│   ├── europe-map.js          # 47 cities + 101 routes (validated against BGA)
│   └── europe-tickets.js      # 46 destination tickets (validated against BGA)
│
├── dispatcher/                # M2 — game state capture ✅
│   ├── network-parser.js      # BGA → model normalization (IDs, colors, cities)
│   ├── dispatcher.js          # GameState, PlayerState, Dispatcher event bus
│   └── dom-scraper.js         # DOM reads + MutationObserver fallback
│
├── conductor/                 # M3 — strategy engine ✅
│   ├── conductor.js           # Top-level facade with pluggable engine
│   └── heuristic/
│       ├── route-planner.js        # Steiner tree planning, urgency, affordability
│       ├── card-evaluator.js       # Deck estimation, card relevance scoring
│       ├── blocking-detector.js    # Threat detection, bottlenecks, station evaluation
│       └── heuristic-conductor.js  # Move enumeration, weighted scoring, recommendations
│
├── signal/                    # M4 — overlay UI ✅
│   ├── signal.js              # Signal class: draggable panel, move rendering, ticket progress
│   └── signal.css             # Dark-themed panel styles, urgency colors, animations
│
├── content/                   # Page script injection + pipeline wiring ✅
│   ├── injector.js            # Content script: injects page-script, wires full pipeline, popup messaging
│   └── page-script.js         # Page world: gameui polling, notif hooks, XHR fallback
│
├── popup/                     # Extension popup ✅
│   ├── popup.html             # Status display, weight sliders, activation toggle
│   └── popup.js               # Popup logic: messaging, settings persistence
│
└── tests/
    ├── map-data.test.js            # 27 structural tests
    ├── ticket-data.test.js         # 17 ticket tests
    ├── graph.test.js               # 54 graph algorithm tests
    ├── bga-ground-truth.test.js    # 10 BGA validation tests
    ├── network-parser.test.js      # 38 network-parser tests
    ├── dispatcher.test.js          # 40 dispatcher/gamestate tests
    ├── conductor.test.js           # 54 conductor/heuristic tests
    └── fixtures/
        ├── bga-extract-script.js   # Run in BGA DevTools to extract gamedatas
        └── bga-ground-truth.json   # Extracted BGA data fixture
```

---

## Test Commands

```bash
npm test              # map + tickets + graph (quick, 98 tests)
npm run test:graph    # graph algorithms only
npm run test:bga      # BGA ground-truth validation
npm run test:m2       # network-parser + dispatcher (78 tests)
npm run test:m3       # conductor + heuristics (54 tests)
npm run test:all      # everything (240 tests)
```
