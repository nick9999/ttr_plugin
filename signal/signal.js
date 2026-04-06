/**
 * @file In-page overlay that displays ranked move recommendations.
 *
 * Creates a floating, draggable panel that auto-updates when the
 * Dispatcher emits state-change events.  Runs the Conductor to
 * produce recommendations and renders them with urgency indicators.
 *
 * Supports spectator mode: when the user is not a player in the game,
 * they can select any player from a dropdown and click "Analyze" to
 * see recommendations from that player's perspective.
 *
 * Depends on: utils/constants.js, dispatcher/dispatcher.js,
 *             conductor/conductor.js, signal/signal.css
 */
(function () {
  'use strict';

  const TTR = window.TTR = window.TTR || {};

  /* ================================================================== */
  /*  Signal                                                             */
  /* ================================================================== */

  class Signal {

    constructor() {
      /** @type {HTMLElement|null} */
      this._panel = null;
      /** @type {Conductor|null} */
      this._conductor = null;
      /** @type {Dispatcher|null} */
      this._dispatcher = null;
      /** @type {boolean} */
      this._collapsed = false;
      /** @type {boolean} */
      this._visible = false;
      /** @type {ScoredMove[]} */
      this._lastMoves = [];
      /** @type {number} */
      this._lastUpdate = 0;
      /** @type {number|null} */
      this._pendingUpdate = null;
      /** @type {boolean} */
      this._spectatorMode = false;
      /** @type {string|null} Player ID currently being analyzed */
      this._analysisTargetId = null;
    }

    /* -------------------------------------------------------------- */
    /*  Lifecycle                                                       */
    /* -------------------------------------------------------------- */

    /**
     * Initialize the Signal overlay and wire it to the game pipeline.
     * @param {Dispatcher} dispatcher
     * @param {Conductor}  conductor
     */
    init(dispatcher, conductor) {
      this._dispatcher = dispatcher;
      this._conductor  = conductor;

      this._spectatorMode = !dispatcher.state.me;

      this._createPanel();
      this._populatePlayerSelect();
      this._attachEvents();

      if (this._spectatorMode) {
        this._analysisTargetId = dispatcher.state.activePlayerId;
        console.log('[TTR Signal] Spectator mode — auto-analyzing active player');
      }

      console.log('[TTR Signal] Initialized (spectator=%s)', this._spectatorMode);
    }

    /** Show the overlay panel. */
    show() {
      if (!this._panel) return;
      this._panel.classList.remove('ttr-hidden');
      this._visible = true;
      this._refresh();
    }

    /** Hide the overlay panel. */
    hide() {
      if (!this._panel) return;
      this._panel.classList.add('ttr-hidden');
      this._visible = false;
    }

    /** @returns {boolean} */
    get visible() { return this._visible; }

    /* -------------------------------------------------------------- */
    /*  DOM construction                                                */
    /* -------------------------------------------------------------- */

    /** @private */
    _createPanel() {
      if (this._panel) return;

      const panel = document.createElement('div');
      panel.className = 'ttr-panel ttr-hidden';
      panel.innerHTML = `
        <div class="ttr-header">
          <span class="ttr-header-title">
            TTR Assistant
            ${this._spectatorMode ? '<span class="ttr-spectator-badge">Spectator</span>' : ''}
          </span>
          <div class="ttr-header-controls">
            <button class="ttr-header-btn ttr-btn-collapse" title="Collapse">&#x2500;</button>
            <button class="ttr-header-btn ttr-btn-close" title="Hide">&times;</button>
          </div>
        </div>
        <div class="ttr-body">
          <div class="ttr-toolbar">
            <select class="ttr-player-select"></select>
            <button class="ttr-analyze-btn">Analyze</button>
          </div>
          <div class="ttr-status">
            <span class="ttr-status-turn"></span>
            <span class="ttr-status-phase"></span>
          </div>
          <div class="ttr-analyzing-label"></div>
          <div class="ttr-moves-section">
            <div class="ttr-moves-title">Recommendations</div>
            <div class="ttr-moves-list"></div>
          </div>
          <div class="ttr-tickets"></div>
          <div class="ttr-footer"></div>
        </div>
      `;

      document.body.appendChild(panel);
      this._panel = panel;

      this._initDrag(panel);
      this._initControls(panel);
    }

    /** @private */
    _populatePlayerSelect() {
      const select = this._panel.querySelector('.ttr-player-select');
      if (!select || !this._dispatcher?.ready) return;

      const state = this._dispatcher.state;
      select.innerHTML = '';

      for (const [pid, player] of state.players) {
        const opt = document.createElement('option');
        opt.value = pid;
        opt.textContent = player.name;
        if (pid === (this._analysisTargetId || state.activePlayerId)) {
          opt.selected = true;
        }
        select.appendChild(opt);
      }
    }

    /* -------------------------------------------------------------- */
    /*  Drag support                                                    */
    /* -------------------------------------------------------------- */

    /** @private */
    _initDrag(panel) {
      const header = panel.querySelector('.ttr-header');
      let dragging = false, offsetX = 0, offsetY = 0;

      header.addEventListener('mousedown', (e) => {
        if (e.target.closest('.ttr-header-btn')) return;
        dragging = true;
        offsetX = e.clientX - panel.offsetLeft;
        offsetY = e.clientY - panel.offsetTop;
        e.preventDefault();
      });

      document.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        panel.style.left = `${e.clientX - offsetX}px`;
        panel.style.top  = `${e.clientY - offsetY}px`;
        panel.style.right = 'auto';
      });

      document.addEventListener('mouseup', () => { dragging = false; });
    }

    /** @private */
    _initControls(panel) {
      panel.querySelector('.ttr-btn-collapse').addEventListener('click', () => {
        this._collapsed = !this._collapsed;
        panel.classList.toggle('ttr-collapsed', this._collapsed);
        const btn = panel.querySelector('.ttr-btn-collapse');
        btn.innerHTML = this._collapsed ? '&#x25A1;' : '&#x2500;';
        btn.title = this._collapsed ? 'Expand' : 'Collapse';
      });

      panel.querySelector('.ttr-btn-close').addEventListener('click', () => {
        this.hide();
      });

      panel.querySelector('.ttr-analyze-btn').addEventListener('click', () => {
        this._onAnalyzeClick();
      });
    }

    /** @private */
    _onAnalyzeClick() {
      const select = this._panel.querySelector('.ttr-player-select');
      if (!select) return;
      this._analysisTargetId = select.value;
      this._forceAnalyze();
    }

    /* -------------------------------------------------------------- */
    /*  Event wiring                                                    */
    /* -------------------------------------------------------------- */

    /** @private */
    _attachEvents() {
      if (!this._dispatcher) return;

      this._dispatcher.on('stateChanged', () => this._scheduleRefresh());
      this._dispatcher.on('myTurnReady', () => this._refresh());
      this._dispatcher.on('domSynced', () => this._scheduleRefresh());

      if (this._spectatorMode) {
        this._dispatcher.on('stateChanged', () => {
          const state = this._dispatcher.state;
          if (state.activePlayerId && state.activePlayerId !== this._analysisTargetId) {
            this._analysisTargetId = state.activePlayerId;
            this._updateSelectValue(state.activePlayerId);
          }
        });
      }
    }

    /** @private */
    _updateSelectValue(pid) {
      const select = this._panel?.querySelector('.ttr-player-select');
      if (select) select.value = pid;
    }

    /**
     * Debounce rapid updates to avoid flickering.
     * @private
     */
    _scheduleRefresh() {
      if (this._pendingUpdate) clearTimeout(this._pendingUpdate);
      this._pendingUpdate = setTimeout(() => {
        this._pendingUpdate = null;
        this._refresh();
      }, 200);
    }

    /* -------------------------------------------------------------- */
    /*  Proxy state for analyzing another player                       */
    /* -------------------------------------------------------------- */

    /**
     * Creates a lightweight proxy over the real GameState that overrides
     * myPlayerId so the Conductor evaluates from a different player's
     * perspective.  Uses prototype delegation so all other properties
     * (players, claimedRoutes, etc.) resolve from the real state.
     * @private
     */
    _makeProxyState(state, targetId) {
      const proxy = Object.create(state);
      proxy.myPlayerId = targetId;
      proxy.turnPhase = TTR.TurnPhase.AWAITING_ACTION;
      return proxy;
    }

    /* -------------------------------------------------------------- */
    /*  Rendering                                                       */
    /* -------------------------------------------------------------- */

    /** @private */
    _refresh() {
      if (!this._visible || !this._panel || !this._dispatcher?.ready) return;

      const state = this._dispatcher.state;
      this._renderStatus(state);

      if (this._spectatorMode && this._analysisTargetId) {
        this._forceAnalyze();
      } else if (state.isMyTurn) {
        this._renderMovesForState(state);
        this._renderTicketsForState(state, state.me);
        this._renderFooterForPlayer(state.me);
      } else {
        const list = this._panel.querySelector('.ttr-moves-list');
        if (this._lastMoves.length === 0) {
          list.innerHTML = '<div class="ttr-empty">Waiting for your turn — or pick a player and click Analyze</div>';
        }
        this._renderTicketsForState(state, state.me);
        this._renderFooterForPlayer(state.me);
      }

      this._lastUpdate = Date.now();
    }

    /** Run analysis for the selected player, regardless of turn. @private */
    _forceAnalyze() {
      if (!this._dispatcher?.ready || !this._analysisTargetId) return;

      const state = this._dispatcher.state;
      const targetPlayer = state.players.get(this._analysisTargetId);
      if (!targetPlayer) return;

      this._renderStatus(state);

      const label = this._panel.querySelector('.ttr-analyzing-label');
      label.textContent = `Analyzing: ${targetPlayer.name}`;

      const proxyState = this._makeProxyState(state, this._analysisTargetId);
      this._renderMovesForState(proxyState);
      this._renderTicketsForState(proxyState, targetPlayer);
      this._renderFooterForPlayer(targetPlayer);
    }

    /** @private */
    _renderStatus(state) {
      const turnEl  = this._panel.querySelector('.ttr-status-turn');
      const phaseEl = this._panel.querySelector('.ttr-status-phase');

      const active = state.players.get(state.activePlayerId);
      if (state.isMyTurn) {
        turnEl.textContent = 'YOUR TURN';
        turnEl.classList.remove('ttr-not-my-turn');
      } else {
        turnEl.textContent = active ? `${active.name}'s turn` : 'Waiting...';
        turnEl.classList.add('ttr-not-my-turn');
      }

      const phaseLabels = {
        [TTR.TurnPhase.NOT_STARTED]:     'Not started',
        [TTR.TurnPhase.AWAITING_ACTION]: 'Choose action',
        [TTR.TurnPhase.DREW_FIRST_CARD]: 'Draw 2nd card',
        [TTR.TurnPhase.CLAIMING_ROUTE]:  'Claiming route',
        [TTR.TurnPhase.DRAWING_TICKETS]: 'Choosing tickets',
        [TTR.TurnPhase.GAME_OVER]:       'Game over',
      };
      phaseEl.textContent = phaseLabels[state.turnPhase] || state.turnPhase;
    }

    /**
     * @private
     * @param {GameState} state - Real or proxy state
     */
    _renderMovesForState(state) {
      const list = this._panel.querySelector('.ttr-moves-list');

      if (state.turnPhase === TTR.TurnPhase.GAME_OVER) {
        list.innerHTML = '<div class="ttr-empty">Game over</div>';
        this._lastMoves = [];
        return;
      }

      try {
        const moves = this._conductor.topMoves(state, 5);
        this._lastMoves = moves;

        if (moves.length === 0) {
          list.innerHTML = '<div class="ttr-empty">No moves available</div>';
          return;
        }

        list.innerHTML = moves.map((m, i) => this._renderMove(m, i + 1)).join('');
      } catch (err) {
        console.error('[TTR Signal] Conductor error:', err);
        list.innerHTML = '<div class="ttr-empty">Analysis error — check console</div>';
      }
    }

    /**
     * @private
     * @param {ScoredMove} move
     * @param {number} rank
     * @returns {string} HTML
     */
    _renderMove(move, rank) {
      const urg = move.urgency.toLowerCase();
      const action = Signal._moveAction(move);
      const detail = move.explanation;
      const score = move.score.toFixed(1);

      return `
        <div class="ttr-move ttr-urgency-${urg}">
          <div class="ttr-move-rank">${rank}</div>
          <div class="ttr-move-body">
            <div class="ttr-move-action">${Signal._esc(action)}</div>
            <div class="ttr-move-detail">${Signal._esc(detail)}</div>
          </div>
          <div class="ttr-move-score">
            ${score}
            <span class="ttr-badge ttr-badge-${urg}">${urg}</span>
          </div>
        </div>
      `;
    }

    /**
     * Concise action label for a move.
     * @private
     */
    static _moveAction(move) {
      switch (move.type) {
        case TTR.MoveType.CLAIM_ROUTE:
          return `Claim ${move.route?.from || '?'}\u2013${move.route?.to || '?'} (${move.route?.length || '?'})`;
        case TTR.MoveType.DRAW_CARD_FACEUP:
          return `Draw ${move.cardColor} (slot ${move.slot})`;
        case TTR.MoveType.DRAW_CARD_DECK:
          return 'Draw from deck';
        case TTR.MoveType.DRAW_TICKETS:
          return 'Draw destination tickets';
        case TTR.MoveType.BUILD_STATION:
          return `Build station at ${move.city || '?'}`;
        default:
          return move.type;
      }
    }

    /**
     * @private
     * @param {GameState} state - Real or proxy state (for planner analysis)
     * @param {PlayerState|null} player - The player to show tickets for
     */
    _renderTicketsForState(state, player) {
      const container = this._panel.querySelector('.ttr-tickets');

      if (!player || player.destinations.length === 0) {
        container.innerHTML = '';
        return;
      }

      try {
        const planner  = new TTR.RoutePlanner();
        const analysis = planner.analyze(state);
        const tickets  = analysis.ticketStatus;

        let html = '<div class="ttr-tickets-title">Tickets</div>';

        for (const ts of tickets) {
          const t = ts.ticket;
          let statusClass, statusText;

          if (ts.complete) {
            statusClass = 'ttr-complete';
            statusText  = `+${t.points}`;
          } else if (ts.shortestCost === Infinity) {
            statusClass = 'ttr-blocked';
            statusText  = 'BLOCKED';
          } else {
            statusClass = 'ttr-incomplete';
            statusText  = `${ts.shortestCost} trains`;
          }

          html += `
            <div class="ttr-ticket ${statusClass}">
              <span class="ttr-ticket-route">${Signal._esc(t.from)}\u2013${Signal._esc(t.to)} (${t.points}pts)</span>
              <span class="ttr-ticket-status">${statusText}</span>
            </div>
          `;
        }

        container.innerHTML = html;
      } catch (err) {
        console.error('[TTR Signal] Ticket render error:', err);
        container.innerHTML = '';
      }
    }

    /**
     * @private
     * @param {PlayerState|null} player
     */
    _renderFooterForPlayer(player) {
      const footer = this._panel.querySelector('.ttr-footer');
      if (!player) { footer.innerHTML = ''; return; }

      footer.innerHTML = `
        <div class="ttr-stat">
          <span class="ttr-stat-value">${player.trainsRemaining}</span>
          Trains
        </div>
        <div class="ttr-stat">
          <span class="ttr-stat-value">${player.stationsRemaining}</span>
          Stations
        </div>
        <div class="ttr-stat">
          <span class="ttr-stat-value">${player.handSize}</span>
          Cards
        </div>
        <div class="ttr-stat">
          <span class="ttr-stat-value">${player.score}</span>
          Score
        </div>
      `;
    }

    /* -------------------------------------------------------------- */
    /*  Utility                                                         */
    /* -------------------------------------------------------------- */

    /** Basic HTML escaping. @private */
    static _esc(str) {
      const d = document.createElement('div');
      d.textContent = str;
      return d.innerHTML;
    }
  }

  TTR.Signal = new Signal();

})();
