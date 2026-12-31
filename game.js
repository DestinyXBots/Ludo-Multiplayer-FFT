/**
 * game.js — Ludo Arena Ludo King Canvas Engine, Cached Free4Talk Profile Overlay,
 * Flanking Player Cards, Open/Join Seat Picker, Custom Teams & Synced Audio Cues.
 */
(function (global) {
  'use strict';

  const Audio = global.LudoAudio;
  const Bridge = global.F4TBridge;
  const Core = global.LudoCore;
  const Net = global.LudoNet;

  const BOARD_CELLS = 15;

  function teamClass(team) {
    return `team-${String(team || 'A').toLowerCase()}`;
  }

  function buildSeatOrder(maxPlayers) {
    if (maxPlayers <= 4) return [0, 2, 1, 3];
    if (maxPlayers <= 6) return [0, 3, 2, 5, 1, 4];
    return [0, 4, 2, 6, 1, 5, 3, 7];
  }

  function getWingSide(boardType, seatIdx) {
    if (boardType === 'hex6') {
      return seatIdx === 0 || seatIdx === 4 || seatIdx === 5 ? 'left' : 'right';
    }
    if (boardType === 'octagon8') {
      return seatIdx === 0 || seatIdx >= 5 ? 'left' : 'right';
    }
    return seatIdx === 0 || seatIdx === 3 ? 'left' : 'right';
  }

  function getWingVisualOrder(boardType) {
    if (boardType === 'hex6') {
      return { left: [0, 5, 4], right: [1, 2, 3] };
    }
    if (boardType === 'octagon8') {
      return { left: [0, 7, 6, 5], right: [1, 2, 3, 4] };
    }
    return { left: [0, 3], right: [1, 2] };
  }

  class LudoArenaApp {
    constructor() {
      this.prefs = this._loadPrefs();
      this.phase = 'lobby';
      this.options = {
        maxPlayers: 4,
        teamMode: 'ffa',
        quickStart: false,
        turnTimeoutSec: 25,
      };

      this.seatAssignments = Core.SEAT_CONFIG_4.map((cfg) => ({
        idx: cfg.idx,
        type: cfg.idx === 0 ? 'human' : cfg.idx === 2 ? 'bot' : 'empty',
        playerId: cfg.idx === 0 ? Net.clientId : null,
        team: cfg.defaultTeam,
      }));
      this._userCustomizedSeats = false;

      this.state = null;
      this.isRolling = false;
      this.diceAnimVal = 6;
      this.turnDeadlineTs = 0;
      this._lastTickSec = -1;
      this._lastTurnCueKey = '';

      this.tokenAnims = new Map();
      this.particles = [];
      this._hoverTokenIdx = null;

      this._canvasCssW = 540;
      this._canvasCssH = 540;
      this._dpr = Math.min(2, global.devicePixelRatio || 1);

      // Persistent DOM & Profile Iframe Caches (prevents iframe reloads on state updates)
      this._lastLobbyPeersSig = '';
      this._lastLobbySeatsSig = '';
      this._lastMatchCardsSig = '';
      this._lastOverlaySig = '';
      this._lastHitSig = '';

      this._peerChipEls = new Map();
      this._lobbyCardRefs = new Map();
      this._matchCardRefs = new Map();
      this._yardBadgeEls = new Map();
      this._hitBtnEls = new Map();
      this._pickerRowCache = new Map();
      this._pickerInitDone = false;
      this._pickerBodyEl = null;
      this._pickerTitleEl = null;
      this._pickerSepEl = null;
      this._iframeCreations = 0;

      this._openPickerSeatIdx = null;
      this._pickerOpenedAt = 0;
      this._pickerOpenScrollTop = 0;

      this._botTimer = null;
      this._diceTimer = null;
      this._diceSafetyTimer = null;
      this._finishRollAnim = null;
      this._rollAnimStartedAt = 0;
      this._moveTimers = new Set();
      this._toastTimer = null;
      this._rafId = null;
      this._resizeRaf = 0;
      this._resetRuntimeFlags();

      this._cacheDom();
      this._applyPrefs();
      this._bindEvents();
      this._bootstrap();
      this._startLoop();
    }

    _loadPrefs() {
      const defaults = { volume: 55, musicEnabled: true, sfxEnabled: true };
      try {
        const raw = global.localStorage.getItem('ludo_arena_prefs_v1');
        if (!raw) return defaults;
        const p = JSON.parse(raw);
        return {
          volume: typeof p.volume === 'number' ? p.volume : 55,
          musicEnabled: typeof p.musicEnabled === 'boolean' ? p.musicEnabled : true,
          sfxEnabled: typeof p.sfxEnabled === 'boolean' ? p.sfxEnabled : true,
        };
      } catch (_) {
        return defaults;
      }
    }

    _savePrefs() {
      try {
        global.localStorage.setItem('ludo_arena_prefs_v1', JSON.stringify(this.prefs));
      } catch (_) {}
    }

    _cacheDom() {
      this.dom = {
        badgeTransport: document.getElementById('badge-transport'),
        badgeRole: document.getElementById('badge-role'),
        roomCodePill: document.getElementById('room-code-pill'),
        modePillMini: document.getElementById('mode-pill-mini'),
        btnMute: document.getElementById('btn-mute'),
        btnMusicTop: document.getElementById('btn-music-top'),
        btnLobbyBack: document.getElementById('btn-lobby-back'),
        turnBannerPill: document.getElementById('turn-banner-pill'),
        turnTimerPill: document.getElementById('turn-timer-pill'),
        diceHint: document.getElementById('dice-hint'),
        lastActionText: document.getElementById('last-action-text'),

        matchStage: document.getElementById('match-stage'),
        wingLeft: document.getElementById('wing-left'),
        wingRight: document.getElementById('wing-right'),
        boardWrap: document.querySelector('.board-wrap'),
        boardStage: document.getElementById('board-stage'),
        canvas: document.getElementById('ludo-canvas'),
        ctx: document.getElementById('ludo-canvas').getContext('2d', { alpha: true }),
        overlayLayer: document.getElementById('canvas-profile-overlay'),
        hitOverlay: document.getElementById('canvas-hit-overlay'),

        lobbyOverlay: document.getElementById('lobby-overlay'),
        lobbyScrollBody: document.querySelector('.lobby-scroll-body'),
        btnMusicToggle: document.getElementById('btn-music-toggle'),
        btnCreateRoom: document.getElementById('btn-create-room'),
        btnCopyInvite: document.getElementById('btn-copy-invite'),
        joinGroup: document.getElementById('join-group'),
        inputRoomCode: document.getElementById('input-room-code'),
        btnJoinRoom: document.getElementById('btn-join-room'),
        btnLeaveRoom: document.getElementById('btn-leave-room'),

        optMaxPlayers: document.getElementById('opt-max-players'),
        btnPlayersMinus: document.getElementById('btn-players-minus'),
        btnPlayersPlus: document.getElementById('btn-players-plus'),
        playersCountVal: document.getElementById('players-count-val'),
        optTeamMode: document.getElementById('opt-team-mode'),
        optQuickStart: document.getElementById('opt-quick-start'),
        optTurnTimer: document.getElementById('opt-turn-timer'),
        lobbyCard: document.querySelector('.lobby-card'),
        lobbyPeers: document.getElementById('lobby-peers'),
        hostSeatActions: document.getElementById('host-seat-actions'),
        btnOpenSlots: document.getElementById('btn-open-slots'),
        btnFillBots: document.getElementById('btn-fill-bots'),
        seatGrid: document.getElementById('seat-grid'),
        seatPickerPortal: document.getElementById('seat-picker-portal'),
        btnStartMatch: document.getElementById('btn-start-match'),

        resultsOverlay: document.getElementById('results-overlay'),
        resultsTitle: document.getElementById('results-title'),
        resultsSub: document.getElementById('results-sub'),
        resultsStandings: document.getElementById('results-standings'),
        btnPlayAgain: document.getElementById('btn-play-again'),
        btnResultsLobby: document.getElementById('btn-results-lobby'),
        toast: document.getElementById('toast'),
      };
    }

    _applyPrefs() {
      Audio.setVolume(this.prefs.volume / 100);
      Audio.setMusicEnabled(this.prefs.musicEnabled);
      Audio.setSfxEnabled(this.prefs.sfxEnabled);
      this._syncAudioUi();
    }

    _syncAudioUi() {
      const st = Audio.getState();
      this.dom.btnMute.textContent = st.userMuted ? '🔇' : '🔊';
      this.dom.btnMusicToggle.textContent = st.musicEnabled ? '🎵 Music ON' : '🎵 Music OFF';
      if (this.dom.btnMusicTop) {
        this.dom.btnMusicTop.textContent = st.musicEnabled ? '🎵' : '🎶';
        this.dom.btnMusicTop.style.opacity = st.musicEnabled ? '1' : '0.58';
      }
    }

    /** Deduplicates synthetic click events that follow a primary pointerdown on touch/mouse. */
    _shouldTriggerPointerEvent(ev, tsField, windowMs = 450) {
      if (!ev) return false;
      if (ev.type === 'pointerdown') {
        if (ev.isPrimary === false) return false;
        if (ev.pointerType === 'mouse' && ev.button !== 0) return false;
        this[tsField] = performance.now();
        return true;
      }
      if (ev.type === 'click') {
        if (ev.button !== 0) return false;
        return !this[tsField] || performance.now() - this[tsField] >= windowMs;
      }
      return ev.isPrimary !== false;
    }

    _scheduleResize() {
      if (this._resizeRaf) return;
      this._resizeRaf = global.requestAnimationFrame(() => {
        this._resizeRaf = 0;
        this._resizeBoard();
      });
    }

    _bindEvents() {
      global.addEventListener('resize', () => {
        this._scheduleResize();
        this._closeSeatPicker();
      });
      if (typeof ResizeObserver === 'function' && this.dom.boardWrap) {
        this._boardResizeObs = new ResizeObserver(() => this._scheduleResize());
        this._boardResizeObs.observe(this.dom.boardWrap);
      }

      const unlockOnce = () => Audio.unlock();
      document.addEventListener('pointerdown', unlockOnce, { passive: true });
      document.addEventListener('touchstart', unlockOnce, { passive: true });
      document.addEventListener('keydown', unlockOnce, { passive: true });

      document.addEventListener('pointerdown', (e) => {
        if (this._openPickerSeatIdx !== null) {
          if (!e.target.closest('#seat-picker-portal') && !e.target.closest('.seat-picker-btn')) {
            this._closeSeatPicker();
          }
        }
      });

      const scrollTarget = this.dom.lobbyScrollBody || this.dom.lobbyCard;
      if (scrollTarget) {
        scrollTarget.addEventListener('scroll', () => {
          if (this._openPickerSeatIdx === null) return;
          const delta = Math.abs(scrollTarget.scrollTop - (this._pickerOpenScrollTop || 0));
          if (delta > 10 && performance.now() - (this._pickerOpenedAt || 0) > 180) {
            this._closeSeatPicker();
          }
        }, { passive: true });
      }

      document.addEventListener('visibilitychange', () => {
        Audio.setAutoMuted(document.hidden || Bridge.isMinimized);
      });

      Bridge.onDisplayModeChange(({ minimized }) => {
        Audio.setAutoMuted(minimized || document.hidden);
      });

      Net.on('status', (st) => this._updateNetworkUi(st));
      Net.on('players', ({ players }) => this._onPlayersUpdated(players));
      Net.on('clientIdChange', ({ prevClientId, clientId }) => {
        if (!prevClientId || !clientId || prevClientId === clientId) return;
        for (const s of this.seatAssignments) {
          if (s.type === 'human' && s.playerId === prevClientId) {
            s.playerId = clientId;
          }
        }
        if (this.state && Array.isArray(this.state.seats)) {
          for (const s of this.state.seats) {
            if (s.type === 'human' && s.playerId === prevClientId) {
              s.playerId = clientId;
            }
          }
        }
        this._lastLobbySeatsSig = '';
        this._lastMatchCardsSig = '';
        this._lastOverlaySig = '';
        if (this.phase === 'lobby') {
          this._renderLobbySeats();
        } else if (this.phase === 'playing' && this.state) {
          this._onMatchStateRefreshed();
        }
      });
      Net.on('hostChange', ({ isHost }) => {
        this._syncHostPermissionsUi();
        if (this.phase === 'lobby') {
          this._renderLobbyPeers(Net.getPlayersArray());
          this._renderLobbySeats();
        } else if (this.phase === 'playing' && this.state) {
          this._updateMatchPlayerCardsState();
        }
        if (isHost) {
          this.showToast('You are now the Match Host!');
          if (this.phase === 'playing') {
            this._resetTurnDeadline();
            this._maybeScheduleTurnAutomation();
          }
        }
      });
      Net.on('peerHello', ({ clientId }) => {
        if (Net.isHost && clientId !== Net.clientId) {
          this._broadcastLobbyConfig(clientId);
          if (this.phase === 'playing' && this.state) {
            Net.sendPacket({ kind: 'MATCH_SYNC', state: this.state, seats: this.seatAssignments, options: this.options }, clientId);
          }
        }
      });
      Net.on('packet', ({ msg, from }) => this._handleNetPacket(msg, from));
      Net.on('error', (err) => this.showToast(err.message || 'Network error'));

      this.dom.btnMute.addEventListener('click', (e) => {
        if (e && e.detail > 0 && e.currentTarget) e.currentTarget.blur();
        Audio.unlock();
        Audio.toggleMute();
        this._syncAudioUi();
      });

      const toggleMusic = (e) => {
        if (e && e.detail > 0 && e.currentTarget) e.currentTarget.blur();
        Audio.unlock();
        this.prefs.musicEnabled = !this.prefs.musicEnabled;
        Audio.setMusicEnabled(this.prefs.musicEnabled);
        this._savePrefs();
        this._syncAudioUi();
        if (this.phase === 'playing' && this.prefs.musicEnabled) Audio.startMusic();
        Audio.play('click');
      };
      this.dom.btnMusicToggle.addEventListener('click', toggleMusic);
      if (this.dom.btnMusicTop) this.dom.btnMusicTop.addEventListener('click', toggleMusic);

      this.dom.btnLobbyBack.addEventListener('click', (e) => {
        if (e && e.detail > 0 && e.currentTarget) e.currentTarget.blur();
        Audio.play('click');
        if (Net.transport !== 'solo' && !Net.isHost) {
          this.showToast('Only Host can return everyone to Lobby');
          return;
        }
        if (Net.transport !== 'solo' && Net.isHost) {
          Net.sendPacket({ kind: 'RETURN_LOBBY' });
        }
        this._enterLobby();
      });

      const setWsBusy = (busy) => {
        this.dom.btnCreateRoom.disabled = busy;
        this.dom.btnJoinRoom.disabled = busy;
      };

      this.dom.btnCreateRoom.addEventListener('click', async () => {
        if (this.dom.btnCreateRoom.disabled) return;
        setWsBusy(true);
        try {
          const res = await Net.joinOrCreateRoom('');
          Audio.play('join');
          this.showToast(`Room ${res.roomCode} created!`);
        } catch (err) {
          this.showToast(err.message || 'Could not create room');
        } finally {
          setWsBusy(false);
        }
      });

      this.dom.btnJoinRoom.addEventListener('click', async () => {
        if (this.dom.btnJoinRoom.disabled) return;
        const code = this.dom.inputRoomCode.value.trim().toUpperCase();
        if (!code) {
          this.showToast('Enter a room code');
          return;
        }
        setWsBusy(true);
        try {
          const res = await Net.joinOrCreateRoom(code);
          Audio.play('join');
          this.showToast(`Joined ${res.roomCode}!`);
        } catch (err) {
          this.showToast(err.message || 'Room not found');
        } finally {
          setWsBusy(false);
        }
      });

      this.dom.inputRoomCode.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this.dom.btnJoinRoom.click();
        }
      });

      this.dom.btnCopyInvite.addEventListener('click', () => {
        const url = `${global.location.origin}${global.location.pathname}?room=${Net.roomCode}`;
        const fallbackCopy = () => {
          try {
            const ta = document.createElement('textarea');
            ta.value = url;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            this.showToast(ok ? 'Invite link copied!' : `Room code: ${Net.roomCode}`);
          } catch (_) {
            this.showToast(`Room code: ${Net.roomCode}`);
          }
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(() => this.showToast('Invite link copied!')).catch(fallbackCopy);
        } else {
          fallbackCopy();
        }
      });

      this.dom.btnLeaveRoom.addEventListener('click', () => {
        Audio.play('leave');
        Net.leaveRoom();
      });

      this.dom.optMaxPlayers.addEventListener('click', (e) => {
        const pill = e.target.closest('.choice-pill');
        if (pill && pill.dataset.players && Net.isHost) {
          Audio.play('click');
          this._setMaxPlayers(Number(pill.dataset.players));
        }
      });
      this.dom.btnPlayersMinus.addEventListener('click', () => {
        if (Net.isHost) {
          Audio.play('click');
          this._setMaxPlayers(this.options.maxPlayers - 1);
        }
      });
      this.dom.btnPlayersPlus.addEventListener('click', () => {
        if (Net.isHost) {
          Audio.play('click');
          this._setMaxPlayers(this.options.maxPlayers + 1);
        }
      });

      this.dom.optTeamMode.addEventListener('click', (e) => {
        const btn = e.target.closest('.choice-pill');
        if (!btn || !Net.isHost) return;
        Audio.play('click');
        this.options.teamMode = btn.dataset.teamMode === 'teams' ? 'teams' : 'ffa';
        if (this.options.teamMode === 'teams') {
          const active = this.seatAssignments.filter((s) => s.type !== 'empty');
          const distinctTeams = new Set(active.map((s) => s.team));
          if (active.length >= 2 && distinctTeams.size < 2) {
            active[active.length - 1].team = active[0].team === 'A' ? 'B' : 'A';
          }
        }
        this._syncOptionsUi();
        this._renderLobbySeats();
        this._broadcastLobbyConfig();
      });

      this.dom.optQuickStart.addEventListener('click', (e) => {
        const btn = e.target.closest('.choice-pill');
        if (!btn || !Net.isHost) return;
        Audio.play('click');
        this.options.quickStart = btn.dataset.quick === '1';
        this._syncOptionsUi();
        this._broadcastLobbyConfig();
      });

      this.dom.optTurnTimer.addEventListener('click', (e) => {
        const btn = e.target.closest('.choice-pill');
        if (!btn || !Net.isHost) return;
        Audio.play('click');
        this.options.turnTimeoutSec = Number(btn.dataset.sec) || 0;
        this._syncOptionsUi();
        this._broadcastLobbyConfig();
      });

      this.dom.btnStartMatch.addEventListener('click', () => {
        Audio.unlock();
        this.startMatchAsHost();
      });

      this.dom.btnPlayAgain.addEventListener('click', () => {
        Audio.unlock();
        this.startMatchAsHost();
      });

      this.dom.btnResultsLobby.addEventListener('click', () => {
        Audio.play('click');
        if (Net.transport !== 'solo' && Net.isHost) {
          Net.sendPacket({ kind: 'RETURN_LOBBY' });
        }
        this._enterLobby();
      });

      this.dom.btnOpenSlots.addEventListener('click', () => {
        if (!Net.isHost) return;
        Audio.play('click');
        this._userCustomizedSeats = true;
        const limit = this.options.maxPlayers;
        const allowed = new Set(buildSeatOrder(limit).slice(0, limit));
        for (const s of this.seatAssignments) {
          if (s.type !== 'human' && (allowed.has(s.idx) || s.type === 'bot')) {
            s.type = 'open';
            s.playerId = null;
          }
        }
        this._renderLobbySeats();
        this._broadcastLobbyConfig();
        this.showToast('Unassigned slots opened for Guests to join');
      });

      this.dom.btnFillBots.addEventListener('click', () => {
        if (!Net.isHost) return;
        Audio.play('click');
        this._userCustomizedSeats = true;
        let changed = false;
        for (const s of this.seatAssignments) {
          if (s.type === 'open') {
            s.type = 'bot';
            s.playerId = null;
            changed = true;
          }
        }
        this._renderLobbySeats();
        this._broadcastLobbyConfig();
        this.showToast(changed ? 'Open slots filled with AI Bots' : 'No open slots to fill');
      });

      const onCanvasTrigger = (e) => {
        if (!this._shouldTriggerPointerEvent(e, '_lastCanvasPointerDownAt', 700)) return;
        this._onCanvasClick(e);
      };
      this.dom.canvas.addEventListener('pointerdown', onCanvasTrigger);
      this.dom.canvas.addEventListener('click', onCanvasTrigger);
      this.dom.canvas.addEventListener('pointermove', (e) => this._onCanvasMove(e));
      this.dom.canvas.addEventListener('pointerleave', () => {
        if (this._hoverTokenIdx !== null) {
          this._hoverTokenIdx = null;
          this._canvasDirty = true;
        }
        this.dom.canvas.style.cursor = 'default';
      });

      global.addEventListener('keydown', (e) => {
        if (e.code === 'Escape' && this._openPickerSeatIdx !== null) {
          this._closeSeatPicker();
          return;
        }
        if (e.repeat) return;
        if (
          e.target &&
          (e.target.tagName === 'INPUT' ||
            e.target.tagName === 'SELECT' ||
            e.target.tagName === 'TEXTAREA' ||
            e.target.isContentEditable)
        ) {
          return;
        }
        if (e.code === 'KeyM') {
          Audio.unlock();
          Audio.toggleMute();
          this._syncAudioUi();
          return;
        }
        if (this.phase !== 'playing' || !this.state || this.state.phase === 'GAMEOVER') return;

        const targetBtn = e.target && e.target.closest ? e.target.closest('button') : null;
        if (
          targetBtn &&
          !targetBtn.classList.contains('dice-btn') &&
          !targetBtn.classList.contains('token-hit-btn') &&
          targetBtn.offsetParent !== null
        ) {
          return;
        }

        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          if (!this._isMyTurn() || this.isRolling) return;
          if (this.state.phase === 'ROLL') {
            this.requestRoll();
          } else if (this.state.phase === 'MOVE') {
            if (targetBtn && targetBtn.classList.contains('token-hit-btn')) {
              const idx = Number(targetBtn.dataset.tokenIdx);
              if (Number.isInteger(idx)) {
                this.requestTokenMove(idx);
                return;
              }
            }
            const legal = Core.getLegalMoves(this.state, this.state.turnSeat, this.state.dice);
            if (!legal.length) return;
            const chosen = Core.chooseBotMove(this.state, this.state.turnSeat, this.state.dice);
            this.requestTokenMove(chosen !== null ? chosen : legal[0].tokenIdx);
          }
          return;
        }

        let keyTokenIdx = -1;
        if (e.code === 'Digit1' || e.code === 'Numpad1') keyTokenIdx = 0;
        else if (e.code === 'Digit2' || e.code === 'Numpad2') keyTokenIdx = 1;
        else if (e.code === 'Digit3' || e.code === 'Numpad3') keyTokenIdx = 2;
        else if (e.code === 'Digit4' || e.code === 'Numpad4') keyTokenIdx = 3;

        if (keyTokenIdx >= 0 && this.state.phase === 'MOVE' && this._isMyTurn() && !this.isRolling) {
          const legal = Core.getLegalMoves(this.state, this.state.turnSeat, this.state.dice);
          if (!legal.length) return;
          e.preventDefault();
          const exact = legal.find((m) => m.tokenIdx === keyTokenIdx);
          const pick = exact || (legal.length === 1 ? legal[0] : legal[keyTokenIdx]);
          if (pick) {
            this.requestTokenMove(pick.tokenIdx);
          }
        }
      });
    }

    async _bootstrap() {
      this._resizeBoard();
      Bridge.init();
      const params = new URLSearchParams(global.location.search);
      const room = params.get('room');
      if (room && Net.hasWsBackend()) {
        try {
          await Net.joinOrCreateRoom(room);
          return;
        } catch (_) {}
      }
      Net.initSolo();
      this._autoAssignSeats(Net.getPlayersArray());
      this._syncOptionsUi();
      this._renderLobbyPeers(Net.getPlayersArray());
      this._renderLobbySeats();
    }

    // ==================== CACHED PROFILE RENDERER (ZERO REDUNDANT IFRAME RELOADS) ====================
    _createAvatarSvg(color, isBot) {
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 64 56');
      svg.innerHTML = isBot
        ? `<rect width="64" height="56" fill="#dbeafe"/>
           <circle cx="32" cy="52" r="22" fill="${color}"/>
           <rect x="17" y="12" width="30" height="24" rx="7" fill="#1e293b" stroke="${color}" stroke-width="2.5"/>
           <rect x="22" y="19" width="20" height="7" rx="3" fill="#38bdf8"/>
           <circle cx="27" cy="22.5" r="2" fill="#fff"/>
           <circle cx="37" cy="22.5" r="2" fill="#fff"/>
           <line x1="32" y1="6" x2="32" y2="12" stroke="#475569" stroke-width="2.5"/>
           <circle cx="32" cy="5.5" r="3" fill="${color}"/>`
        : `<rect width="64" height="56" fill="#e2e8f0"/>
           <circle cx="32" cy="54" r="23" fill="${color}"/>
           <circle cx="32" cy="22" r="13" fill="#fde68a" stroke="#0f172a" stroke-width="1.6"/>
           <path d="M19 20 C20 9, 44 9, 45 20 C42 15, 22 15, 19 20 Z" fill="#1e293b"/>
           <circle cx="27" cy="23" r="1.7" fill="#0f172a"/>
           <circle cx="37" cy="23" r="1.7" fill="#0f172a"/>
           <path d="M27 28 Q32 32 37 28" stroke="#991b1b" stroke-width="1.8" fill="none" stroke-linecap="round"/>`;
      return svg;
    }

    /**
     * Updates a DOM slot in-place ONLY if its profile signature actually changed.
     * Prevents Free4Talk profile iframes from ever reloading across turns/moves.
     */
    _syncProfileSlot(slotEl, opts) {
      if (!slotEl) return false;
      const {
        mode = 'inline', // 'inline' | 'avatar' | 'name'
        playerId = null,
        fallbackText = '',
        seatColor = '#3b82f6',
        isBot = false,
        mini = false,
        nameWidth = null,
      } = opts;

      const isF4T = Boolean(playerId && Bridge.isOfficialFree4Talk && Net.transport === 'postmessage');
      const sig = `${mode}|${isF4T ? 1 : 0}|${isF4T ? playerId : ''}|${isF4T ? '' : fallbackText}|${isBot ? seatColor : ''}|${mini ? 1 : 0}|${nameWidth || ''}`;
      if (slotEl.dataset.profileSig === sig) return false;

      slotEl.dataset.profileSig = sig;
      slotEl.innerHTML = '';

      if (mode === 'avatar') {
        if (isF4T) {
          const av = Bridge.createProfileIframe('avatar', playerId, { width: '100%', height: '100%' });
          av.className = 'f4t-profile-iframe f4t-avatar-frame';
          this._iframeCreations++;
          slotEl.appendChild(av);
        } else {
          slotEl.appendChild(this._createAvatarSvg(seatColor, isBot));
        }
        return true;
      }

      if (mode === 'name') {
        if (isF4T) {
          const nm = Bridge.createProfileIframe('name', playerId, {
            fontSize: mini ? '10px' : '11px',
            fontWeight: '800',
            color: '#ffffff',
            textAlign: 'center',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            width: nameWidth || '72px',
            height: mini ? '14px' : '15px',
          });
          nm.className = 'f4t-profile-iframe f4t-name-frame';
          this._iframeCreations++;
          slotEl.appendChild(nm);
        } else {
          const span = document.createElement('span');
          span.textContent = fallbackText;
          span.style.overflow = 'hidden';
          span.style.textOverflow = 'ellipsis';
          span.style.whiteSpace = 'nowrap';
          slotEl.appendChild(span);
        }
        return true;
      }

      // Combined inline avatar + name (used on Lobby strip, dropdown, board overlay badges, podium)
      const wrap = document.createElement('span');
      wrap.className = 'profile-inline';
      if (isF4T) {
        const av = Bridge.createProfileIframe('avatar', playerId, mini ? { width: '15px', height: '15px' } : { width: '18px', height: '18px' });
        av.className = `f4t-profile-iframe ${mini ? 'f4t-avatar-mini' : 'f4t-avatar-frame'}`;
        const nm = Bridge.createProfileIframe('name', playerId, {
          fontSize: mini ? '10px' : '11px',
          fontWeight: '700',
          color: '#f8fafc',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          width: nameWidth || (mini ? '48px' : '74px'),
          height: mini ? '13px' : '15px',
        });
        nm.className = `f4t-profile-iframe ${mini ? 'f4t-name-mini' : 'f4t-name-frame'}`;
        this._iframeCreations += 2;
        wrap.appendChild(av);
        wrap.appendChild(nm);
      } else {
        const span = document.createElement('span');
        span.textContent = fallbackText;
        span.style.overflow = 'hidden';
        span.style.textOverflow = 'ellipsis';
        span.style.whiteSpace = 'nowrap';
        wrap.appendChild(span);
      }
      slotEl.appendChild(wrap);
      return true;
    }

    _getMeta() {
      const bType =
        this.phase !== 'lobby' && this.state
          ? this.state.boardType
          : Core.getBoardTypeForPlayers(this.options.maxPlayers);
      return Core.getBoardMeta(bType);
    }

    _getSeatDisplayLabel(seat) {
      const seatsCfg = this._getMeta().seatsCfg;
      const cfg = seatsCfg[seat ? seat.idx : 0] || seatsCfg[0];
      if (!seat || seat.type === 'empty') return 'Closed';
      if (seat.type === 'open') return 'Open to Join';
      if (seat.type === 'bot') return `${cfg.label} Bot`;
      if (seat.playerId === Net.clientId) return `You (${cfg.label})`;
      const idx = Math.max(0, Net.getPlayersArray().findIndex((p) => p.clientId === seat.playerId));
      return `Player ${idx + 1}`;
    }

    _getShortSeatName(seat) {
      const seatsCfg = this._getMeta().seatsCfg;
      const cfg = seatsCfg[seat ? seat.idx : 0] || seatsCfg[0];
      if (!seat || seat.type === 'empty') return 'Closed';
      if (seat.type === 'open') return 'Open';
      if (seat.type === 'bot') return `${cfg.label} Bot`;
      if (seat.playerId === Net.clientId) return 'You';
      const idx = Math.max(0, Net.getPlayersArray().findIndex((p) => p.clientId === seat.playerId));
      return `Player ${idx + 1}`;
    }

    _getPlayerFallbackLabel(playerId) {
      if (playerId === Net.clientId) return 'You';
      const idx = Math.max(0, Net.getPlayersArray().findIndex((p) => p.clientId === playerId));
      return `Player ${idx + 1}`;
    }

    _boardToOverlayCss(gx, gy) {
      return {
        x: (gx / BOARD_CELLS) * this._canvasCssW,
        y: (gy / BOARD_CELLS) * this._canvasCssH,
      };
    }

    // ==================== FLANKING LUDO KING PLAYER CARDS (CACHED IN-PLACE) ====================
    _syncMatchPlayerCardsStructure() {
      if (!this.state) return;
      const meta = this._getMeta();
      const sig =
        meta.boardType +
        '|' +
        this.state.seats.map((s) => `${s.idx}:${s.type}:${s.playerId || ''}`).join(',');
      if (this._lastMatchCardsSig === sig) {
        this._updateMatchPlayerCardsState();
        return;
      }
      this._lastMatchCardsSig = sig;

      this.dom.wingLeft.innerHTML = '';
      this.dom.wingRight.innerHTML = '';
      this._matchCardRefs.clear();

      let leftCount = 0;
      let rightCount = 0;

      const seatByIdx = new Map(this.state.seats.map((s) => [s.idx, s]));
      const visOrder = getWingVisualOrder(meta.boardType);
      const orderedSeats = [...visOrder.left, ...visOrder.right]
        .map((i) => seatByIdx.get(i))
        .filter((s) => s && s.type !== 'empty');

      for (const s of orderedSeats) {
        const cfg = meta.seatsCfg[s.idx];
        const side = getWingSide(meta.boardType, s.idx);
        if (side === 'left') leftCount++;
        else rightCount++;

        const card = document.createElement('div');
        card.className = 'lk-card';
        card.dataset.seat = String(s.idx);
        const onCardRollTap = (ev) => {
          if (ev && ev.target && ev.target.closest && ev.target.closest('.lk-dice-box')) return;
          if (!this._shouldTriggerPointerEvent(ev, '_lastDicePointerDownAt', 800)) return;
          if (this._isMyTurn() && this.state && this.state.turnSeat === s.idx && this.state.phase === 'ROLL') {
            this.requestRoll();
          }
        };
        card.addEventListener('pointerdown', onCardRollTap);
        card.addEventListener('click', onCardRollTap);

        const stats = document.createElement('div');
        stats.className = 'lk-card-stats';
        const capBadge = document.createElement('span');
        capBadge.className = 'lk-stat-badge';
        const capIcon = document.createElement('span');
        capIcon.textContent = '★';
        const capVal = document.createElement('span');
        capVal.className = 'lk-cap-val';
        capVal.textContent = '0';
        capBadge.appendChild(capIcon);
        capBadge.appendChild(capVal);

        const teamBadge = document.createElement('span');
        teamBadge.className = `lk-team-badge ${teamClass(s.team)}`;
        teamBadge.textContent = `T${s.team}`;

        const offTag = document.createElement('span');
        offTag.className = 'offline-tag hidden';
        offTag.textContent = 'OFFLINE';

        stats.appendChild(capBadge);
        stats.appendChild(teamBadge);
        stats.appendChild(offTag);

        const mainRow = document.createElement('div');
        mainRow.className = 'lk-card-main';

        const frame = document.createElement('div');
        frame.className = 'lk-card-frame';
        const turnRing = document.createElement('div');
        turnRing.className = 'lk-turn-ring';
        const avatarSlot = document.createElement('div');
        avatarSlot.className = 'lk-avatar-slot';
        const nameRibbon = document.createElement('div');
        nameRibbon.className = 'lk-name-ribbon';
        nameRibbon.style.background = `linear-gradient(180deg, ${cfg.color} 0%, ${cfg.dark} 100%)`;
        const nameSlot = document.createElement('div');
        nameSlot.className = 'lk-name-slot';
        nameRibbon.appendChild(nameSlot);

        const bubble = document.createElement('span');
        bubble.className = 'lk-chat-bubble hidden';
        bubble.textContent = '•••';

        frame.appendChild(turnRing);
        frame.appendChild(avatarSlot);
        frame.appendChild(nameRibbon);
        frame.appendChild(bubble);

        // Dedicated per-seat Dice Box (only visible when it is this player's turn)
        const diceBox = document.createElement('div');
        diceBox.className = 'lk-dice-box';
        diceBox.dataset.seat = String(s.idx);
        diceBox.style.setProperty('--seat-color', cfg.color);
        diceBox.setAttribute('aria-hidden', 'true');

        const diceBtn = document.createElement('button');
        diceBtn.type = 'button';
        diceBtn.className = 'dice-btn seat-dice-btn';
        diceBtn.dataset.seat = String(s.idx);
        diceBtn.setAttribute('aria-label', `Roll ${cfg.label} Dice`);
        diceBtn.disabled = true;

        const diceFace = document.createElement('span');
        diceFace.className = 'dice-face';
        diceFace.setAttribute('data-val', '6');
        for (let pi = 0; pi < 9; pi++) {
          const pip = document.createElement('span');
          pip.className = 'pip';
          diceFace.appendChild(pip);
        }
        diceBtn.appendChild(diceFace);

        const rollTag = document.createElement('span');
        rollTag.className = 'roll-prompt-tag hidden';
        rollTag.textContent = 'ROLL';

        const onSeatDiceTrigger = (ev) => {
          if (ev) ev.stopPropagation();
          if (!this._shouldTriggerPointerEvent(ev, '_lastDicePointerDownAt', 800)) return;
          if (this._isMyTurn() && this.state && this.state.turnSeat === s.idx && this.state.phase === 'ROLL') {
            this.requestRoll();
          }
        };
        diceBox.addEventListener('pointerdown', onSeatDiceTrigger);
        diceBox.addEventListener('click', onSeatDiceTrigger);
        diceBtn.addEventListener('pointerdown', onSeatDiceTrigger);
        diceBtn.addEventListener('click', onSeatDiceTrigger);

        diceBox.appendChild(diceBtn);
        diceBox.appendChild(rollTag);

        mainRow.appendChild(frame);
        mainRow.appendChild(diceBox);

        const pipsBar = document.createElement('div');
        pipsBar.className = 'lk-pips-bar';
        const pipEls = [];
        for (let pi = 0; pi < 4; pi++) {
          const pip = document.createElement('span');
          pip.className = 'lk-pip';
          pipsBar.appendChild(pip);
          pipEls.push(pip);
        }

        card.appendChild(stats);
        card.appendChild(mainRow);
        card.appendChild(pipsBar);

        const container = side === 'left' ? this.dom.wingLeft : this.dom.wingRight;
        container.appendChild(card);

        this._matchCardRefs.set(s.idx, {
          card,
          avatarSlot,
          nameSlot,
          capVal,
          teamBadge,
          offTag,
          bubble,
          diceBox,
          diceBtn,
          diceFace,
          rollTag,
          pipEls,
        });
      }

      this.dom.wingLeft.classList.toggle('wing-3plus', leftCount >= 3);
      this.dom.wingRight.classList.toggle('wing-3plus', rightCount >= 3);
      this.dom.wingLeft.classList.toggle('wing-2col', leftCount >= 4);
      this.dom.wingRight.classList.toggle('wing-2col', rightCount >= 4);
      this._updateMatchPlayerCardsState();
    }

    _syncActiveDiceRollingUi(isRolling, faceVal = null, seatIdxOverride = null) {
      const targetSeat =
        seatIdxOverride !== null && seatIdxOverride !== undefined
          ? seatIdxOverride
          : this.state
            ? this.state.turnSeat
            : -1;
      const isOver = !this.state || this.state.phase === 'GAMEOVER';
      for (const [sIdx, refs] of this._matchCardRefs.entries()) {
        const active = !isOver && sIdx === targetSeat;
        refs.diceBox.classList.toggle('is-turn-dice', active);
        refs.diceBox.setAttribute('aria-hidden', active ? 'false' : 'true');
        refs.diceBtn.classList.toggle('rolling', active && isRolling);
        if (active && faceVal !== null && faceVal !== undefined) {
          refs.diceFace.setAttribute('data-val', String(faceVal));
        }
      }
    }

    _updateMatchPlayerCardsState() {
      if (!this.state) return;
      const meta = this._getMeta();
      const finishProg = meta.finishProg;
      const myTurn = this._isMyTurn();
      const shownVal = this.isRolling ? this.diceAnimVal : (this.state.dice || this.diceAnimVal || 6);

      for (const s of this.state.seats) {
        const refs = this._matchCardRefs.get(s.idx);
        if (!refs) continue;
        const cfg = meta.seatsCfg[s.idx];
        const pInfo = s.playerId ? Net.players.get(s.playerId) : null;
        const isOnline = s.type !== 'human' || s.playerId === Net.clientId || Boolean(pInfo && pInfo.online);
        const isOffline = s.type === 'human' && !isOnline;
        const isActive = this.state.turnSeat === s.idx && this.state.phase !== 'GAMEOVER';
        const canRollHere = isActive && myTurn && this.state.phase === 'ROLL' && !this.isRolling && this.tokenAnims.size === 0;

        refs.card.classList.toggle('is-active-turn', isActive);
        refs.card.classList.toggle('is-my-turn', canRollHere);
        refs.card.classList.toggle('is-offline', isOffline);
        refs.bubble.classList.toggle('hidden', !isActive);

        refs.diceBox.classList.toggle('is-turn-dice', isActive);
        refs.diceBox.setAttribute('aria-hidden', isActive ? 'false' : 'true');
        refs.diceBtn.disabled = !canRollHere;
        refs.diceBtn.classList.toggle('can-roll', canRollHere);
        refs.diceBtn.classList.toggle('rolling', isActive && this.isRolling);
        refs.diceBtn.style.borderColor = canRollHere ? '#fef08a' : cfg.light;
        refs.rollTag.classList.toggle('hidden', !canRollHere);
        if (isActive) {
          refs.diceFace.setAttribute('data-val', String(shownVal));
        }

        refs.capVal.textContent = String(s.captures || 0);
        refs.teamBadge.classList.toggle('hidden', this.state.teamMode !== 'teams');
        refs.teamBadge.className = `lk-team-badge ${teamClass(s.team)}` + (this.state.teamMode !== 'teams' ? ' hidden' : '');
        refs.teamBadge.textContent = `T${s.team}`;
        refs.offTag.classList.toggle('hidden', !isOffline);

        const homeCount = s.tokens.filter((t) => t.progress === finishProg).length;
        for (let i = 0; i < 4; i++) {
          refs.pipEls[i].classList.toggle('filled', i < homeCount);
        }

        // Cached in-place sync (returns immediately unless playerId or Free4Talk origin changed)
        this._syncProfileSlot(refs.avatarSlot, {
          mode: 'avatar',
          playerId: s.type === 'human' ? s.playerId : null,
          fallbackText: '',
          seatColor: cfg.color,
          isBot: s.type === 'bot',
        });
        this._syncProfileSlot(refs.nameSlot, {
          mode: 'name',
          playerId: s.type === 'human' ? s.playerId : null,
          fallbackText: this._getShortSeatName(s),
          seatColor: cfg.color,
          isBot: s.type === 'bot',
          mini: false,
          nameWidth: '72px',
        });
      }
    }

    // ==================== BOARD OVERLAY: CACHED YARD NAMEPLATES ====================
    _rebuildOverlayNodes() {
      const seats = this.state ? this.state.seats : this.seatAssignments;
      const sig =
        (this.phase === 'playing' ? 'play' : 'idle') +
        '|' +
        (this.state ? this.state.boardType : this._getMeta().boardType) +
        '|' +
        (Bridge.isOfficialFree4Talk ? 'f4t' : 'std') +
        '|' +
        this.options.teamMode +
        '|' +
        seats.map((s) => `${s.idx}:${s.type}:${s.playerId || ''}:${s.team}`).join(',');

      if (this._lastOverlaySig === sig) {
        this._refreshOverlayDynamicClasses();
        return;
      }
      this._lastOverlaySig = sig;

      this.dom.overlayLayer.innerHTML = '';
      this._yardBadgeEls.clear();

      if (this.phase !== 'playing') return;

      const meta = this._getMeta();
      const seatsCfg = meta.seatsCfg;

      for (const seat of seats) {
        if (seat.type === 'empty') continue;
        const cfg = seatsCfg[seat.idx];
        if (!cfg) continue;
        const isF4T = Boolean(seat.type === 'human' && seat.playerId && Bridge.isOfficialFree4Talk && Net.transport === 'postmessage');
        if (!isF4T) continue;

        // Cached Yard Edge Profile Badge (Free4Talk name/avatar iframe docked on colored Yard section)
        const badge = document.createElement('div');
        badge.className = 'yard-profile-badge';
        badge.style.borderColor = cfg.color;
        const dot = document.createElement('span');
        dot.className = 'color-dot';
        dot.style.background = cfg.color;
        badge.appendChild(dot);

        const badgeProfileSlot = document.createElement('span');
        this._syncProfileSlot(badgeProfileSlot, {
          mode: 'inline',
          playerId: seat.playerId,
          fallbackText: this._getShortSeatName(seat),
          mini: true,
        });
        badge.appendChild(badgeProfileSlot);

        const offTag = document.createElement('span');
        offTag.className = 'offline-tag hidden';
        offTag.textContent = 'OFFLINE';
        badge.appendChild(offTag);

        this.dom.overlayLayer.appendChild(badge);
        this._yardBadgeEls.set(seat.idx, { badge, offTag });
      }

      this._refreshOverlayDynamicClasses();
      this._syncOverlayPositions(performance.now());
    }

    _refreshOverlayDynamicClasses() {
      if (this.phase !== 'playing' || !this.state) return;
      for (const s of this.state.seats) {
        const entry = this._yardBadgeEls.get(s.idx);
        if (!entry) continue;
        const pInfo = s.playerId ? Net.players.get(s.playerId) : null;
        const isOnline = s.type !== 'human' || s.playerId === Net.clientId || Boolean(pInfo && pInfo.online);
        const isOffline = s.type === 'human' && !isOnline;
        entry.badge.classList.toggle('active-turn', this.state.turnSeat === s.idx && this.state.phase !== 'GAMEOVER');
        entry.badge.classList.toggle('is-offline', isOffline);
        entry.offTag.classList.toggle('hidden', !isOffline);
      }
    }

    _syncOverlayPositions(nowTs = performance.now()) {
      this._syncTokenHitPositions(nowTs);
      if (this.phase !== 'playing' || !this.state || this._yardBadgeEls.size === 0) return;
      const meta = this._getMeta();
      const scale = Math.max(0.42, Math.min(1.06, this._canvasCssW / 540));
      const needsMeasure = this._overlayMeasuredCanvasW !== this._canvasCssW;

      for (const seat of this.state.seats) {
        if (seat.type === 'empty') continue;
        const cfg = meta.seatsCfg[seat.idx];
        if (!cfg) continue;

        const entry = this._yardBadgeEls.get(seat.idx);
        if (entry) {
          const badge = entry.badge;
          if (needsMeasure || !entry.w) {
            entry.w = badge.offsetWidth || 64;
            entry.h = badge.offsetHeight || 20;
          }
          const pos = this._boardToOverlayCss(cfg.nameAnchor[0], cfg.nameAnchor[1]);
          const halfW = Math.max(24, (entry.w * scale) * 0.5 + 2);
          const halfH = Math.max(9, (entry.h * scale) * 0.5 + 2);
          const clampedX = Math.max(halfW, Math.min(this._canvasCssW - halfW, pos.x));
          const clampedY = Math.max(halfH, Math.min(this._canvasCssH - halfH, pos.y));
          const tf = `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
          if (entry.lastTransform !== tf) {
            entry.lastTransform = tf;
            badge.style.transform = tf;
          }
        }
      }
      this._overlayMeasuredCanvasW = this._canvasCssW;
    }

    _syncTokenHitButtons() {
      const layer = this.dom.hitOverlay;
      if (!layer) return;

      const canPick =
        this.phase === 'playing' &&
        this._isMyTurn() &&
        this.state &&
        this.state.phase === 'MOVE' &&
        !this.isRolling;

      const seat = canPick ? this.state.seats[this.state.turnSeat] : null;
      const legal = canPick && seat ? Core.getLegalMoves(this.state, seat.idx, this.state.dice) : [];
      const meta = this._getMeta();
      layer.classList.toggle('board-dense', meta.maxSeats > 4);

      const sig =
        canPick && legal.length > 0
          ? `${meta.boardType}|${seat.idx}|${this.state.dice}|${legal.map((m) => `${m.tokenIdx}:${m.from}`).join(',')}`
          : 'none';

      if (this._lastHitSig !== sig) {
        this._lastHitSig = sig;
        layer.innerHTML = '';
        this._hitBtnEls.clear();

        if (canPick && legal.length > 0) {
          const cfg = meta.seatsCfg[seat.idx] || meta.seatsCfg[0];
          const frag = document.createDocumentFragment();
          for (const m of legal) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = m.from === -1 ? 'token-hit-btn is-unlock' : 'token-hit-btn';
            btn.dataset.tokenIdx = String(m.tokenIdx);
            const actionVerb = m.from === -1 ? 'Unlock' : 'Move';
            btn.setAttribute('aria-label', `${actionVerb} ${cfg.label} token ${m.tokenIdx + 1}`);
            btn.title = `${actionVerb} token ${m.tokenIdx + 1}`;

            const triggerMove = (ev) => {
              if (!this._shouldTriggerPointerEvent(ev, '_lastCanvasPointerDownAt', 700)) return;
              if (ev.type === 'pointerdown') {
                ev.preventDefault();
              } else if (ev.currentTarget && ev.detail > 0) {
                ev.currentTarget.blur();
              }
              this._hoverTokenIdx = null;
              this._canvasDirty = true;
              this.requestTokenMove(m.tokenIdx);
            };
            btn.addEventListener('pointerdown', triggerMove);
            btn.addEventListener('click', triggerMove);
            btn.addEventListener('pointerenter', () => {
              if (this._hoverTokenIdx !== m.tokenIdx) {
                this._hoverTokenIdx = m.tokenIdx;
                this._canvasDirty = true;
              }
            });
            btn.addEventListener('pointerleave', () => {
              if (this._hoverTokenIdx === m.tokenIdx) {
                this._hoverTokenIdx = null;
                this._canvasDirty = true;
              }
            });

            frag.appendChild(btn);
            this._hitBtnEls.set(m.tokenIdx, { btn, seatIdx: seat.idx, lastLeft: '', lastTop: '' });
          }
          layer.appendChild(frag);
        }
      }

      if (this._hitBtnEls.size > 0) {
        this._syncTokenHitPositions(performance.now());
      }
    }

    _syncTokenHitPositions(nowTs = performance.now()) {
      if (this.phase !== 'playing' || !this.state || this._hitBtnEls.size === 0) return;
      const meta = this._getMeta();
      const scaleMult = meta.maxSeats <= 4 ? 1 : meta.maxSeats <= 6 ? 0.92 : 0.80;
      const centerYOffset = 0.16 * scaleMult;
      for (const [tokenIdx, entry] of this._hitBtnEls.entries()) {
        const pos = this._getTokenVisualGridPos(entry.seatIdx, tokenIdx, nowTs);
        const leftPct = `${((pos.gx / BOARD_CELLS) * 100).toFixed(2)}%`;
        const topPct = `${(((pos.gy - centerYOffset) / BOARD_CELLS) * 100).toFixed(2)}%`;
        if (entry.lastLeft !== leftPct) {
          entry.lastLeft = leftPct;
          entry.btn.style.left = leftPct;
        }
        if (entry.lastTop !== topPct) {
          entry.lastTop = topPct;
          entry.btn.style.top = topPct;
        }
        entry.btn.classList.toggle('is-hovered', this._hoverTokenIdx === tokenIdx);
      }
    }

    // ==================== LOBBY & NETWORK SYNC (CACHED IN-PLACE UPDATES) ====================
    _updateNetworkUi(st) {
      if (st.transport === 'postmessage') {
        this.dom.badgeTransport.textContent = 'Free4Talk Relay';
        this.dom.roomCodePill.textContent = 'ROOM: F4T';
        this.dom.roomCodePill.classList.remove('hidden');
        this.dom.btnCreateRoom.classList.add('hidden');
        this.dom.btnCopyInvite.classList.add('hidden');
        this.dom.joinGroup.classList.add('hidden');
        this.dom.btnLeaveRoom.classList.add('hidden');
      } else if (st.transport === 'ws') {
        this.dom.badgeTransport.textContent = 'Online Room';
        this.dom.roomCodePill.textContent = `ROOM: ${st.roomCode}`;
        this.dom.roomCodePill.classList.remove('hidden');
        this.dom.btnCreateRoom.classList.add('hidden');
        this.dom.btnCopyInvite.classList.remove('hidden');
        this.dom.joinGroup.classList.add('hidden');
        this.dom.btnLeaveRoom.classList.remove('hidden');
      } else {
        const hasWs = Net.hasWsBackend();
        this.dom.badgeTransport.textContent = hasWs ? 'Solo + Bots' : 'Static · Solo';
        this.dom.roomCodePill.classList.add('hidden');
        this.dom.btnCreateRoom.classList.toggle('hidden', !hasWs);
        this.dom.btnCopyInvite.classList.add('hidden');
        this.dom.joinGroup.classList.toggle('hidden', !hasWs);
        this.dom.btnLeaveRoom.classList.add('hidden');
      }

      this.dom.badgeRole.textContent = st.isHost ? 'HOST' : 'GUEST';
      this.dom.badgeRole.className = 'badge ' + (st.isHost ? 'badge-host' : 'badge-guest');
      this._syncHostPermissionsUi();
    }

    _syncHostPermissionsUi() {
      const host = Net.isHost;
      if (!host) this._closeSeatPicker();
      for (const el of this.dom.lobbyOverlay.querySelectorAll('.choice-pill, .seat-picker-btn, .team-toggle-btn, #btn-players-minus, #btn-players-plus, #btn-open-slots, #btn-fill-bots')) {
        el.disabled = !host;
      }
      if (this.dom.hostSeatActions) {
        this.dom.hostSeatActions.classList.toggle('hidden', !host);
      }
      if (host) {
        this.dom.btnPlayersMinus.disabled = this.options.maxPlayers <= 2;
        this.dom.btnPlayersPlus.disabled = this.options.maxPlayers >= 8;
      }
      this.dom.btnStartMatch.disabled = !host;
      this.dom.btnStartMatch.textContent = host ? '▶ START MATCH' : 'Waiting for Host...';
      if (this.dom.btnPlayAgain) {
        this.dom.btnPlayAgain.disabled = !host;
        this.dom.btnResultsLobby.disabled = !host && Net.transport !== 'solo';
      }
      this.dom.btnLobbyBack.classList.toggle('hidden', this.phase !== 'playing' || (!host && Net.transport !== 'solo'));
      if (this.dom.turnBannerPill) {
        this.dom.turnBannerPill.classList.toggle('hidden', this.phase !== 'playing');
      }
    }

    _syncOptionsUi() {
      for (const b of this.dom.optMaxPlayers.querySelectorAll('.choice-pill')) {
        b.classList.toggle('active', Number(b.dataset.players) === this.options.maxPlayers);
      }
      this.dom.playersCountVal.textContent = String(this.options.maxPlayers);
      for (const b of this.dom.optTeamMode.querySelectorAll('.choice-pill')) {
        b.classList.toggle('active', b.dataset.teamMode === this.options.teamMode);
      }
      for (const b of this.dom.optQuickStart.querySelectorAll('.choice-pill')) {
        b.classList.toggle('active', (b.dataset.quick === '1') === this.options.quickStart);
      }
      for (const b of this.dom.optTurnTimer.querySelectorAll('.choice-pill')) {
        b.classList.toggle('active', Number(b.dataset.sec) === this.options.turnTimeoutSec);
      }
      this.dom.modePillMini.textContent =
        this.options.teamMode === 'teams'
          ? `${this.options.maxPlayers}P TEAMS`
          : `${this.options.maxPlayers}P FFA`;
      this._syncHostPermissionsUi();
    }

    _setMaxPlayers(nextCount, broadcast = true) {
      this._closeSeatPicker();
      const clamped = Math.max(2, Math.min(8, Number(nextCount) || 4));
      this.options.maxPlayers = clamped;
      this._userCustomizedSeats = false;
      this._autoAssignSeats(Net.getPlayersArray());
      this._syncOptionsUi();
      this._renderLobbySeats();
      this._resizeBoard();
      if (broadcast) this._broadcastLobbyConfig();
    }

    _onPlayersUpdated(players) {
      if (Net.isHost) {
        this._reconcileSeatsWithPlayers(players);
        this._broadcastLobbyConfig();
      }
      this._renderLobbyPeers(players);
      this._renderLobbySeats();
      if (this.phase === 'playing') {
        this._syncMatchPlayerCardsStructure();
        this._rebuildOverlayNodes();
        this._maybeScheduleTurnAutomation();
      }
    }

    _autoAssignSeats(players) {
      const onlineHumans = players.filter((p) => p.online);
      if (onlineHumans.length > this.options.maxPlayers) {
        this.options.maxPlayers = Math.min(8, onlineHumans.length);
      }

      const maxP = Math.max(2, Math.min(8, Number(this.options.maxPlayers) || 4));
      const boardType = Core.getBoardTypeForPlayers(maxP);
      const meta = Core.getBoardMeta(boardType);
      const seatOrder = buildSeatOrder(maxP);

      this.seatAssignments = meta.seatsCfg.map((cfg) => ({
        idx: cfg.idx,
        type: 'empty',
        playerId: null,
        team: cfg.defaultTeam,
      }));

      const activeIndices = seatOrder.slice(0, maxP);
      onlineHumans.slice(0, maxP).forEach((p, i) => {
        const sIdx = activeIndices[i];
        this.seatAssignments[sIdx].type = 'human';
        this.seatAssignments[sIdx].playerId = p.clientId;
      });

      const isMulti = Net.transport !== 'solo' && players.length > 1;
      for (const sIdx of activeIndices) {
        if (this.seatAssignments[sIdx].type === 'empty') {
          this.seatAssignments[sIdx].type = isMulti ? 'open' : 'bot';
        }
      }

      const sortedActive = activeIndices.slice().sort((a, b) => a - b);
      sortedActive.forEach((sIdx, orderIdx) => {
        this.seatAssignments[sIdx].team = orderIdx % 2 === 0 ? 'A' : 'B';
      });
    }

    _reconcileSeatsWithPlayers(players) {
      const knownIds = new Set(players.map((p) => p.clientId));
      const onlineCount = players.filter((p) => p.online).length;
      if (onlineCount > this.options.maxPlayers && this.options.maxPlayers < 8) {
        this.options.maxPlayers = Math.min(8, onlineCount);
        this._syncOptionsUi();
      }

      if (this.phase === 'lobby') {
        const targetLen = Core.getBoardMeta(Core.getBoardTypeForPlayers(this.options.maxPlayers)).maxSeats;
        if (this.seatAssignments.length !== targetLen) {
          this._autoAssignSeats(players);
          return;
        }
        for (const s of this.seatAssignments) {
          if (s.type === 'human' && (!s.playerId || !knownIds.has(s.playerId))) {
            s.type = 'open';
            s.playerId = null;
          }
        }
        if (!this._userCustomizedSeats) {
          this._autoAssignSeats(players);
        }
      }
    }

    _renderLobbyPeers(players) {
      const sig =
        (Bridge.isOfficialFree4Talk ? 'f4t' : 'std') +
        '|' +
        Net.isHost +
        '|' +
        players.map((p) => `${p.clientId}:${p.role}:${p.online}`).join(',');
      if (this._lastLobbyPeersSig === sig) return;
      this._lastLobbyPeersSig = sig;

      const activeIds = new Set(players.map((p) => p.clientId));
      for (const [cid, refs] of this._peerChipEls.entries()) {
        if (!activeIds.has(cid)) {
          refs.chip.remove();
          this._peerChipEls.delete(cid);
        }
      }

      for (const p of players) {
        let refs = this._peerChipEls.get(p.clientId);
        if (!refs) {
          const chip = document.createElement('span');
          chip.className = 'peer-chip';
          const dot = document.createElement('span');
          const profileSlot = document.createElement('span');
          const star = document.createElement('span');
          star.textContent = '★';
          const off = document.createElement('span');
          off.className = 'offline-tag';
          off.textContent = 'OFFLINE';
          chip.appendChild(dot);
          chip.appendChild(profileSlot);
          chip.appendChild(star);
          chip.appendChild(off);
          this.dom.lobbyPeers.appendChild(chip);
          refs = { chip, dot, profileSlot, star, off };
          this._peerChipEls.set(p.clientId, refs);
        }

        refs.chip.className = 'peer-chip' + (p.online ? '' : ' offline');
        refs.dot.className = p.online ? 'dot-online' : 'dot-offline';
        refs.star.classList.toggle('hidden', p.clientId !== Net.ownerId);
        refs.off.classList.toggle('hidden', p.online);
        this._syncProfileSlot(refs.profileSlot, {
          mode: 'inline',
          playerId: p.clientId,
          fallbackText: this._getPlayerFallbackLabel(p.clientId),
          mini: false,
        });
      }
    }

    _renderLobbySeats(forceRebuild = false) {
      const meta = this._getMeta();
      const seatsCfg = meta.seatsCfg;

      if (forceRebuild || this._lobbyCardRefs.size !== seatsCfg.length) {
        this.dom.seatGrid.innerHTML = '';
        this._lobbyCardRefs.clear();
        this.dom.seatGrid.classList.toggle('seats-wide', seatsCfg.length === 6);
        this.dom.seatGrid.classList.toggle('seats-oct', seatsCfg.length === 8);

        for (const cfg of seatsCfg) {
          const card = document.createElement('div');
          card.className = 'seat-card';

          const top = document.createElement('div');
          top.className = 'seat-card-top';
          const title = document.createElement('span');
          title.className = 'seat-color-label';
          title.innerHTML = `<span class="color-dot" style="background:${cfg.color}"></span><span>${cfg.label}</span>`;
          top.appendChild(title);

          const teamBtn = document.createElement('button');
          teamBtn.type = 'button';
          teamBtn.className = 'mini-btn team-toggle-btn';
          teamBtn.addEventListener('click', () => {
            if (!Net.isHost) return;
            Audio.play('click');
            this._userCustomizedSeats = true;
            const seatObj = this.seatAssignments[cfg.idx];
            if (!seatObj) return;
            const cycle = seatsCfg.length > 4 ? ['A', 'B', 'C', 'D'] : ['A', 'B'];
            seatObj.team = cycle[(cycle.indexOf(seatObj.team) + 1) % cycle.length];
            this._renderLobbySeats();
            this._broadcastLobbyConfig();
          });

          const statusPill = document.createElement('span');
          statusPill.className = 'seat-status-pill';
          top.appendChild(teamBtn);
          top.appendChild(statusPill);
          card.appendChild(top);

          const controls = document.createElement('div');
          controls.className = 'seat-controls';
          const pickerBtn = document.createElement('button');
          pickerBtn.type = 'button';
          pickerBtn.className = 'seat-picker-btn';
          pickerBtn.setAttribute('aria-label', `${cfg.label} Seat Assignment`);
          pickerBtn.setAttribute('aria-haspopup', 'listbox');
          const btnLabel = document.createElement('span');
          btnLabel.className = 'seat-picker-btn-label';
          const caret = document.createElement('span');
          caret.className = 'seat-picker-caret';
          caret.textContent = '▾';
          pickerBtn.appendChild(btnLabel);
          pickerBtn.appendChild(caret);
          pickerBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            Audio.play('click');
            if (this._openPickerSeatIdx === cfg.idx && !this.dom.seatPickerPortal.classList.contains('hidden')) {
              this._closeSeatPicker();
            } else {
              this._openSeatPicker(cfg.idx, pickerBtn);
            }
          });
          controls.appendChild(pickerBtn);
          card.appendChild(controls);

          const prev = document.createElement('div');
          prev.className = 'seat-preview';
          const prevLeft = document.createElement('div');
          prevLeft.className = 'seat-preview-left';
          const prevProfileSlot = document.createElement('span');
          const prevOffTag = document.createElement('span');
          prevOffTag.className = 'offline-tag hidden';
          prevOffTag.textContent = 'OFFLINE';
          prevLeft.appendChild(prevProfileSlot);
          prevLeft.appendChild(prevOffTag);

          const joinBtn = document.createElement('button');
          joinBtn.type = 'button';
          joinBtn.className = 'mini-btn seat-join-btn hidden';
          joinBtn.textContent = 'Join Seat';
          joinBtn.addEventListener('click', () => this.requestSeatClaim(cfg.idx));

          const leaveBtn = document.createElement('button');
          leaveBtn.type = 'button';
          leaveBtn.className = 'mini-btn seat-leave-btn hidden';
          leaveBtn.textContent = 'Leave Seat';
          leaveBtn.addEventListener('click', () => this.requestSeatLeave(cfg.idx));

          prev.appendChild(prevLeft);
          prev.appendChild(joinBtn);
          prev.appendChild(leaveBtn);
          card.appendChild(prev);

          this.dom.seatGrid.appendChild(card);
          this._lobbyCardRefs.set(cfg.idx, {
            cfg,
            card,
            teamBtn,
            statusPill,
            controls,
            pickerBtn,
            btnLabel,
            prev,
            prevProfileSlot,
            prevOffTag,
            joinBtn,
            leaveBtn,
          });
        }
      }

      // In-place updates (iframes inside seat cards remain mounted untouched!)
      for (const cfg of seatsCfg) {
        const refs = this._lobbyCardRefs.get(cfg.idx);
        const seat = this.seatAssignments[cfg.idx] || { idx: cfg.idx, type: 'empty', playerId: null, team: cfg.defaultTeam };
        if (!refs) continue;

        refs.card.className = 'seat-card' + (seat.type === 'open' ? ' is-open-seat' : '');
        refs.card.style.borderColor = seat.type === 'empty' ? 'rgba(147,197,253,0.16)' : cfg.color;

        const isTeams = this.options.teamMode === 'teams';
        refs.teamBtn.className = `mini-btn team-toggle-btn ${teamClass(seat.team)}` + (isTeams ? '' : ' hidden');
        refs.teamBtn.textContent = `Team ${seat.team}`;
        refs.teamBtn.disabled = !Net.isHost;

        if (!isTeams && seat.type === 'open') {
          refs.statusPill.className = 'seat-status-pill seat-status-open';
          refs.statusPill.textContent = 'OPEN';
        } else if (!isTeams && seat.type === 'empty') {
          refs.statusPill.className = 'seat-status-pill seat-status-closed';
          refs.statusPill.textContent = 'CLOSED';
        } else {
          refs.statusPill.className = 'seat-status-pill hidden';
        }

        refs.controls.classList.toggle('hidden', !Net.isHost);
        refs.pickerBtn.disabled = !Net.isHost;

        if (seat.type === 'human' && seat.playerId) {
          this._syncProfileSlot(refs.btnLabel, {
            mode: 'inline',
            playerId: seat.playerId,
            fallbackText: this._getPlayerFallbackLabel(seat.playerId),
            nameWidth: '84px',
          });
        } else {
          const text = seat.type === 'open' ? '🔓 Open for Join' : seat.type === 'bot' ? '🤖 AI Bot' : '🔒 Closed';
          this._syncProfileSlot(refs.btnLabel, {
            mode: 'inline',
            playerId: null,
            fallbackText: text,
          });
        }

        const pObj = seat.playerId ? Net.players.get(seat.playerId) : null;
        const showOfflineBadge = seat.type === 'human' && pObj && !pObj.online;
        refs.prev.classList.toggle('hidden', Net.isHost && !showOfflineBadge);
        refs.prevOffTag.classList.toggle('hidden', !showOfflineBadge);
        this._syncProfileSlot(refs.prevProfileSlot, {
          mode: 'inline',
          playerId: seat.type === 'human' ? seat.playerId : null,
          fallbackText: this._getSeatDisplayLabel(seat),
        });

        refs.joinBtn.classList.toggle('hidden', Net.isHost || seat.type !== 'open');
        refs.leaveBtn.classList.toggle('hidden', Net.isHost || !(seat.type === 'human' && seat.playerId === Net.clientId));
      }
    }

    _ensurePickerScaffold() {
      const portal = this.dom.seatPickerPortal;
      if (!portal || this._pickerInitDone) return;
      this._pickerInitDone = true;
      portal.innerHTML = '';

      const head = document.createElement('div');
      head.className = 'seat-picker-head';
      const title = document.createElement('span');
      title.className = 'seat-picker-title';
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'seat-picker-close';
      closeBtn.setAttribute('aria-label', 'Close seat options');
      closeBtn.title = 'Close (Esc)';
      closeBtn.textContent = '✕';
      closeBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this._closeSeatPicker();
      });
      head.appendChild(title);
      head.appendChild(closeBtn);
      portal.appendChild(head);

      const body = document.createElement('div');
      body.className = 'seat-picker-body';
      portal.appendChild(body);

      const makeStaticOpt = (key, label) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.role = 'option';
        item.className = 'seat-picker-item';
        const left = document.createElement('span');
        left.className = 'seat-picker-item-left';
        left.textContent = label;
        const check = document.createElement('span');
        check.textContent = '✓';
        check.className = 'hidden';
        item.appendChild(left);
        item.appendChild(check);
        item.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const idx = this._openPickerSeatIdx;
          this._closeSeatPicker();
          if (idx !== null) this._assignSeatOption(idx, key, null);
        });
        body.appendChild(item);
        return { item, check };
      };

      this._pickerStaticOpts = {
        open: makeStaticOpt('open', '🔓 Open for Join'),
        bot: makeStaticOpt('bot', '🤖 AI Bot'),
        empty: makeStaticOpt('empty', '🔒 Closed'),
      };

      const sep = document.createElement('div');
      sep.className = 'seat-picker-sep';
      sep.textContent = 'Room Participants';
      body.appendChild(sep);

      this._pickerTitleEl = title;
      this._pickerBodyEl = body;
      this._pickerSepEl = sep;
    }

    _closeSeatPicker() {
      this._openPickerSeatIdx = null;
      if (this.dom.seatPickerPortal) {
        this.dom.seatPickerPortal.classList.add('hidden');
      }
    }

    _openSeatPicker(seatIdx, anchorBtn) {
      if (!Net.isHost) return;
      const portal = this.dom.seatPickerPortal;
      const seat = this.seatAssignments[seatIdx];
      if (!portal || !seat) return;

      this._ensurePickerScaffold();
      const meta = this._getMeta();
      const cfg = meta.seatsCfg[seatIdx] || { label: 'Player', color: '#60a5fa' };
      const scrollTarget = this.dom.lobbyScrollBody || this.dom.lobbyCard;

      this._openPickerSeatIdx = seatIdx;
      this._pickerOpenedAt = performance.now();
      this._pickerOpenScrollTop = scrollTarget ? scrollTarget.scrollTop : 0;

      this._pickerTitleEl.innerHTML = `<span class="color-dot" style="background:${cfg.color}"></span><span>${cfg.label} Seat</span>`;

      for (const [key, ref] of Object.entries(this._pickerStaticOpts)) {
        const active = seat.type === key;
        ref.item.classList.toggle('active', active);
        ref.check.classList.toggle('hidden', !active);
      }

      const players = Net.getPlayersArray();
      this._pickerSepEl.classList.toggle('hidden', players.length === 0);
      const activeIds = new Set(players.map((p) => p.clientId));

      for (const [cid, row] of this._pickerRowCache.entries()) {
        if (!activeIds.has(cid)) row.item.classList.add('hidden');
      }

      for (const p of players) {
        let row = this._pickerRowCache.get(p.clientId);
        if (!row) {
          const item = document.createElement('button');
          item.type = 'button';
          item.role = 'option';
          item.className = 'seat-picker-item';
          const left = document.createElement('span');
          left.className = 'seat-picker-item-left';
          const dot = document.createElement('span');
          const pSlot = document.createElement('span');
          const star = document.createElement('span');
          star.textContent = '★';
          const off = document.createElement('span');
          off.className = 'offline-tag';
          off.textContent = 'OFFLINE';
          const check = document.createElement('span');
          check.textContent = '✓';
          left.appendChild(dot);
          left.appendChild(pSlot);
          left.appendChild(star);
          left.appendChild(off);
          item.appendChild(left);
          item.appendChild(check);
          item.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const sIdx = this._openPickerSeatIdx;
            this._closeSeatPicker();
            if (sIdx !== null) this._assignSeatOption(sIdx, 'human', p.clientId);
          });
          this._pickerBodyEl.appendChild(item);
          row = { item, dot, pSlot, star, off, check };
          this._pickerRowCache.set(p.clientId, row);
        }

        const isActive = seat.type === 'human' && seat.playerId === p.clientId;
        row.item.classList.remove('hidden');
        row.item.classList.toggle('active', isActive);
        row.dot.className = p.online ? 'dot-online' : 'dot-offline';
        row.star.classList.toggle('hidden', p.clientId !== Net.ownerId);
        row.off.classList.toggle('hidden', p.online);
        row.check.classList.toggle('hidden', !isActive);
        this._syncProfileSlot(row.pSlot, {
          mode: 'inline',
          playerId: p.clientId,
          fallbackText: this._getPlayerFallbackLabel(p.clientId),
          nameWidth: '118px',
        });
      }

      portal.classList.remove('hidden');
      portal.style.width = '';
      const rect = anchorBtn.getBoundingClientRect();
      const vw = global.innerWidth;
      const vh = global.innerHeight;
      const finalW = Math.min(280, vw - 16, Math.round(Math.max(rect.width, portal.offsetWidth || 220)));
      portal.style.width = `${finalW}px`;
      const ph = portal.offsetHeight || 220;
      const left = Math.max(8, Math.min(vw - finalW - 8, rect.left));
      const openBelow = rect.bottom + ph + 8 <= vh || rect.top < ph + 8;
      const top = openBelow ? Math.min(vh - ph - 8, rect.bottom + 4) : Math.max(8, rect.top - ph - 4);
      portal.style.left = `${Math.round(left)}px`;
      portal.style.top = `${Math.round(top)}px`;
    }

    _assignSeatOption(seatIdx, nextType, nextId = null) {
      if (!Net.isHost) return;
      const seat = this.seatAssignments[seatIdx];
      if (!seat) return;
      this._userCustomizedSeats = true;

      if (nextType === 'human' && nextId) {
        for (const other of this.seatAssignments) {
          if (other.idx !== seat.idx && other.type === 'human' && other.playerId === nextId) {
            other.type = 'open';
            other.playerId = null;
          }
        }
        seat.type = 'human';
        seat.playerId = nextId;
      } else if (nextType === 'bot') {
        seat.type = 'bot';
        seat.playerId = null;
      } else if (nextType === 'open') {
        seat.type = 'open';
        seat.playerId = null;
      } else {
        seat.type = 'empty';
        seat.playerId = null;
      }
      this._renderLobbySeats();
      this._broadcastLobbyConfig();
    }

    requestSeatClaim(seatIdx) {
      if (this.phase !== 'lobby') return;
      const seat = this.seatAssignments[seatIdx];
      if (!seat || seat.type !== 'open') return;
      Audio.play('join');
      if (Net.isHost || Net.transport === 'solo') {
        this._assignSeatOption(seatIdx, 'human', Net.clientId);
      } else {
        Net.sendPacket({ kind: 'REQ_SEAT_CLAIM', seatIdx }, Net.ownerId, 'TCP');
      }
    }

    requestSeatLeave(seatIdx) {
      if (this.phase !== 'lobby') return;
      const seat = this.seatAssignments[seatIdx];
      if (!seat || seat.type !== 'human' || seat.playerId !== Net.clientId) return;
      Audio.play('leave');
      if (Net.isHost || Net.transport === 'solo') {
        this._assignSeatOption(seatIdx, 'open', null);
      } else {
        Net.sendPacket({ kind: 'REQ_SEAT_LEAVE', seatIdx }, Net.ownerId, 'TCP');
      }
    }

    _broadcastLobbyConfig(targetId = null) {
      if (!Net.isHost || Net.transport === 'solo') return;
      Net.sendPacket(
        {
          kind: 'LOBBY_CONFIG',
          hostPhase: this.phase,
          options: this.options,
          seats: this.seatAssignments,
        },
        targetId,
        'TCP'
      );
    }

    // ==================== MATCH LIFECYCLE & NETWORK PACKETS ====================
    startMatchAsHost() {
      if (!Net.isHost && Net.transport !== 'solo') return;
      this._closeSeatPicker();

      const activeSeats = this.seatAssignments.filter((s) => s.type === 'human' || s.type === 'bot');
      if (activeSeats.length < 2) {
        this.showToast('Assign at least 2 players or bots to start!');
        return;
      }
      if (this.options.teamMode === 'teams') {
        const distinctTeams = new Set(activeSeats.map((s) => s.team));
        if (distinctTeams.size < 2) {
          this.showToast('Custom Teams mode needs at least 2 different teams!');
          return;
        }
      }

      const nextState = Core.createMatchState(this.seatAssignments, this.options);
      if (Net.transport !== 'solo') {
        Net.sendPacket({
          kind: 'START_MATCH',
          state: nextState,
          seats: this.seatAssignments,
          options: this.options,
        });
      }
      this._beginMatch(nextState, this.seatAssignments, this.options);
    }

    /** Clears transient per-turn timing/canvas/input flags without dropping resize handles. */
    _resetRuntimeFlags() {
      this._lastRollReqAt = 0;
      this._lastMoveReqAt = 0;
      this._rollAnimStartedAt = 0;
      this._lastDicePointerDownAt = 0;
      this._lastCanvasPointerDownAt = 0;
      this._moveEpoch = 0;
      this._canvasDirty = true;
      this._lastRenderTs = 0;
      this._lastTimerVis = null;
      this._lastTimerText = '';
      this._lastTimerUrgent = null;
      this._overlayMeasuredCanvasW = 0;
    }

    _enterLobby() {
      this._closeSeatPicker();
      this._clearAllTimers();
      Audio.clearHopSequences();
      this.state = null;
      this.turnDeadlineTs = 0;
      this._lastTickSec = -1;
      this._lastTurnCueKey = '';
      this._lastMatchCardsSig = '';
      this.phase = 'lobby';
      this.isRolling = false;
      this._resetRuntimeFlags();
      this._syncActiveDiceRollingUi(false, null);
      this.tokenAnims.clear();
      Audio.stopMusic();
      this.dom.resultsOverlay.classList.add('hidden');
      this.dom.lobbyOverlay.classList.remove('hidden');
      this._rebuildOverlayNodes();
      this._syncTokenHitButtons();
      this._syncHostPermissionsUi();
      this._renderLobbyPeers(Net.getPlayersArray());
      this._renderLobbySeats();
    }

    _beginMatch(state, seats, options) {
      this._closeSeatPicker();
      this._clearAllTimers();
      Audio.clearHopSequences();
      if (options) Object.assign(this.options, options);
      if (Array.isArray(seats)) {
        this.seatAssignments = seats.map((s) => ({ ...s }));
        if (!Net.isHost) this._userCustomizedSeats = true;
      }
      this.state = state;
      this.phase = 'playing';
      this.isRolling = false;
      this._resetRuntimeFlags();
      this._lastTickSec = -1;
      this._lastTurnCueKey = '';
      this._syncActiveDiceRollingUi(false, null);
      this.tokenAnims.clear();
      this.particles = [];

      this.dom.lobbyOverlay.classList.add('hidden');
      this.dom.resultsOverlay.classList.add('hidden');
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      this._syncOptionsUi();
      this._syncHostPermissionsUi();
      this._syncMatchPlayerCardsStructure();
      this._resizeBoard();
      this._onMatchStateRefreshed();

      if (this.prefs.musicEnabled) Audio.startMusic();
      Audio.play('start');
      this._playTurnSignIfNeeded();
      this._resetTurnDeadline();
      this._maybeScheduleTurnAutomation();
    }

    _playTurnSignIfNeeded() {
      if (!this.state || this.phase !== 'playing' || this.state.phase === 'GAMEOVER') return;
      const cueKey = `${this.state.turnNumber}:${this.state.turnSeat}:${this.state.phase}`;
      if (cueKey === this._lastTurnCueKey) return;
      this._lastTurnCueKey = cueKey;

      if (this.state.phase === 'ROLL') {
        if (this._isMyTurn()) {
          Audio.play('yourTurn');
        } else {
          Audio.play('turn');
        }
      }
    }

    _handleNetPacket(msg, from) {
      if (!msg || typeof msg !== 'object') return;

      if (msg.kind === 'LOBBY_CONFIG' && !Net.isHost) {
        if (msg.options) Object.assign(this.options, msg.options);
        if (Array.isArray(msg.seats)) {
          this.seatAssignments = msg.seats.map((s) => ({ ...s }));
          this._userCustomizedSeats = true;
        }
        if (msg.hostPhase === 'lobby' && this.phase !== 'lobby') {
          this._enterLobby();
        } else {
          this._syncOptionsUi();
          this._renderLobbySeats();
        }
        return;
      }

      if (msg.kind === 'REQ_SEAT_CLAIM' && Net.isHost && this.phase === 'lobby') {
        const seat = this.seatAssignments[msg.seatIdx];
        if (seat && seat.type === 'open' && from) {
          Audio.play('join');
          this._assignSeatOption(seat.idx, 'human', from);
        }
        return;
      }

      if (msg.kind === 'REQ_SEAT_LEAVE' && Net.isHost && this.phase === 'lobby') {
        const seat = this.seatAssignments[msg.seatIdx];
        if (seat && seat.type === 'human' && seat.playerId === from) {
          Audio.play('leave');
          this._assignSeatOption(seat.idx, 'open', null);
        }
        return;
      }

      if (msg.kind === 'START_MATCH' && msg.state) {
        this._beginMatch(msg.state, msg.seats, msg.options);
        return;
      }

      if (msg.kind === 'RETURN_LOBBY') {
        this._enterLobby();
        return;
      }

      if (msg.kind === 'MATCH_SYNC' && msg.state && !Net.isHost) {
        if (msg.options) Object.assign(this.options, msg.options);
        if (Array.isArray(msg.seats)) {
          this.seatAssignments = msg.seats.map((s) => ({ ...s }));
          this._userCustomizedSeats = true;
        }
        this.state = msg.state;
        if (this.phase !== 'playing') {
          this._beginMatch(this.state, this.seatAssignments, this.options);
          if (this.state.phase === 'GAMEOVER') this._showResultsModal();
        } else {
          this._clearDiceRollAnim();
          this.isRolling = false;
          this._moveEpoch++;
          this.tokenAnims.clear();
          this._syncActiveDiceRollingUi(false, this.state ? this.state.dice : null);
          this._lastRollReqAt = 0;
          this._lastMoveReqAt = 0;
          this._lastDicePointerDownAt = 0;
          this._lastCanvasPointerDownAt = 0;
          this._onMatchStateRefreshed();
          if (this.state.phase === 'GAMEOVER') this._showResultsModal();
        }
        if (msg.toast) this.showToast(msg.toast);
        return;
      }

      if (msg.kind === 'REQ_ROLL' && Net.isHost && this.phase === 'playing' && this.state) {
        const seat = this.state.seats[msg.seatIdx];
        if (seat && seat.type === 'human' && seat.playerId === from && this.state.turnSeat === seat.idx && this.state.phase === 'ROLL') {
          this._executeHostRoll(seat.idx);
        }
        return;
      }

      if (msg.kind === 'REQ_MOVE' && Net.isHost && this.phase === 'playing' && this.state) {
        const seat = this.state.seats[msg.seatIdx];
        if (seat && seat.type === 'human' && seat.playerId === from && this.state.turnSeat === seat.idx && this.state.phase === 'MOVE') {
          this._executeHostMove(seat.idx, msg.tokenIdx);
        }
        return;
      }

      if (msg.kind === 'DICE_ROLL' && msg.state && !Net.isHost) {
        this._flushFinishedTokenAnims(0, true);
        this.state = msg.state;
        this._lastRollReqAt = 0;
        this._lastMoveReqAt = 0;
        const rSeat = typeof msg.seatIdx === 'number' ? msg.seatIdx : msg.state.turnSeat;
        this._animateDiceThenRefresh(msg.dice, rSeat, () => {
          if (msg.outcome === 'triple_six') {
            this.showToast('Three 6s — turn forfeited!');
          }
          this._playTurnSignIfNeeded();
        });
        return;
      }

      if (msg.kind === 'TOKEN_MOVE' && msg.state && !Net.isHost) {
        this._applyRemoteTokenMove(msg);
      }
    }

    // ==================== GAMEPLAY: ROLL, MOVE & BOT TURN ====================
    _isMyTurn() {
      if (this.phase !== 'playing' || !this.state || this.state.phase === 'GAMEOVER') return false;
      const seat = this.state.seats[this.state.turnSeat];
      if (!seat || seat.type !== 'human') return false;
      return Net.transport === 'solo' ? seat.playerId === Net.clientId || seat.idx === 0 : seat.playerId === Net.clientId;
    }

    _flushFinishedTokenAnims(minElapsedMs = 0, forceAll = false) {
      if (this.tokenAnims.size === 0) return;
      const now = performance.now();
      const ready = [];
      for (const anim of this.tokenAnims.values()) {
        const elapsed = now - anim.startTs;
        if (forceAll || elapsed >= anim.durationMs || (minElapsedMs > 0 && elapsed >= minElapsedMs)) {
          if (typeof anim.onFinish === 'function') ready.push(anim.onFinish);
        }
      }
      for (const fn of ready) fn();
    }

    requestRoll() {
      if (this.tokenAnims.size > 0 && this._isMyTurn() && this.state && this.state.phase === 'ROLL') {
        this._flushFinishedTokenAnims(120);
      }
      if (!this._isMyTurn() || this.state.phase !== 'ROLL' || this.isRolling || this.tokenAnims.size > 0) return;
      const now = performance.now();
      if (!Net.isHost && Net.transport !== 'solo' && this._lastRollReqAt && now - this._lastRollReqAt < 650) return;
      this._lastRollReqAt = now;
      Audio.unlock();
      if (Net.isHost || Net.transport === 'solo') {
        this._executeHostRoll(this.state.turnSeat);
      } else {
        const targetHostId = Net.ownerId && Net.ownerId !== Net.clientId ? Net.ownerId : null;
        Net.sendPacket({ kind: 'REQ_ROLL', seatIdx: this.state.turnSeat }, targetHostId, 'TCP');
      }
    }

    requestTokenMove(tokenIdx) {
      if (!this._isMyTurn() || this.state.phase !== 'MOVE' || this.isRolling) return;
      const now = performance.now();
      if (!Net.isHost && Net.transport !== 'solo' && this._lastMoveReqAt && now - this._lastMoveReqAt < 200) return;
      this._lastMoveReqAt = now;
      Audio.unlock();
      if (Net.isHost || Net.transport === 'solo') {
        this._executeHostMove(this.state.turnSeat, tokenIdx);
      } else {
        const targetHostId = Net.ownerId && Net.ownerId !== Net.clientId ? Net.ownerId : null;
        Net.sendPacket({ kind: 'REQ_MOVE', seatIdx: this.state.turnSeat, tokenIdx }, targetHostId, 'TCP');
      }
    }

    _executeHostRoll(seatIdx) {
      if (!this.state || this.state.phase !== 'ROLL' || this.state.turnSeat !== seatIdx) return;
      this._moveEpoch++;
      const dice = Core.rollDiceForSeat(this.state, seatIdx);
      const res = Core.applyDiceRoll(this.state, seatIdx, dice);
      if (!res.ok) return;

      if (Net.transport !== 'solo') {
        Net.sendPacket({ kind: 'DICE_ROLL', dice, seatIdx, outcome: res.outcome, state: this.state });
      }
      this._animateDiceThenRefresh(dice, seatIdx, () => {
        if (!this.state) return;
        if (res.outcome === 'triple_six') {
          this.showToast('Three 6s — turn forfeited!');
        }
        this._playTurnSignIfNeeded();
        if (this.state.phase === 'MOVE') {
          const seat = this.state.seats[seatIdx];
          if (seat.type === 'bot') {
            this._scheduleBotAction(400);
          } else if (res.legalMoves.length === 1) {
            this._scheduleAutoSingleMove(seatIdx, res.legalMoves[0].tokenIdx, 240);
          } else {
            this._resetTurnDeadline();
            this._maybeScheduleTurnAutomation();
          }
        } else {
          this._resetTurnDeadline();
          this._maybeScheduleTurnAutomation();
        }
      });
    }

    _executeHostMove(seatIdx, tokenIdx) {
      if (!this.state || this.state.phase !== 'MOVE' || this.state.turnSeat !== seatIdx) return;
      this._clearBotTimer();
      this._clearDiceRollAnim();
      this._flushFinishedTokenAnims(0, true);
      this.isRolling = false;
      this._lastRollReqAt = 0;
      this._lastMoveReqAt = 0;
      if (this.state.dice) {
        this.diceAnimVal = this.state.dice;
      }
      this._syncActiveDiceRollingUi(false, this.state.dice);
      const res = Core.applyMove(this.state, seatIdx, tokenIdx);
      if (!res.ok) return;

      const payload = {
        kind: 'TOKEN_MOVE',
        seatIdx,
        tokenIdx,
        fromProg: res.fromProg,
        toProg: res.toProg,
        captured: res.captured,
        reachedSafe: res.reachedSafe,
        reachedHome: res.reachedHome,
        bonusRoll: res.bonusRoll,
        winner: res.winner,
        state: this.state,
      };
      if (Net.transport !== 'solo') {
        Net.sendPacket(payload);
      }
      this._playMoveAnimationAndAdvance(payload);
    }

    _applyRemoteTokenMove(msg) {
      this._clearDiceRollAnim();
      this._flushFinishedTokenAnims(0, true);
      this.isRolling = false;
      this._lastRollReqAt = 0;
      this._lastMoveReqAt = 0;
      this.state = msg.state;
      if (this.state && this.state.dice) {
        this.diceAnimVal = this.state.dice;
      }
      this._syncActiveDiceRollingUi(false, this.state ? this.state.dice : null);
      this._playMoveAnimationAndAdvance(msg);
    }

    _clearDiceRollAnim() {
      if (this._diceTimer) {
        global.clearInterval(this._diceTimer);
        this._diceTimer = null;
      }
      if (this._diceSafetyTimer) {
        global.clearTimeout(this._diceSafetyTimer);
        this._diceSafetyTimer = null;
      }
      this._finishRollAnim = null;
      this._rollAnimStartedAt = 0;
    }

    _animateDiceThenRefresh(finalVal, rollingSeatIdx, onDone) {
      this._clearDiceRollAnim();
      const rSeat =
        rollingSeatIdx !== null && rollingSeatIdx !== undefined
          ? rollingSeatIdx
          : this.state
            ? this.state.turnSeat
            : -1;
      this.isRolling = true;
      this._rollAnimStartedAt = performance.now();
      this._syncActiveDiceRollingUi(true, null, rSeat);
      Audio.play('dice');

      let completed = false;
      const finishRoll = () => {
        if (completed) return;
        completed = true;
        this._clearDiceRollAnim();
        this.isRolling = false;
        if (this.phase !== 'playing') {
          this._syncActiveDiceRollingUi(false, null, null);
          return;
        }
        this.diceAnimVal = finalVal;
        this._syncActiveDiceRollingUi(false, finalVal, rSeat);
        this._lastRollReqAt = 0;
        this._lastMoveReqAt = 0;
        this._lastCanvasPointerDownAt = 0;
        this._onMatchStateRefreshed();
        if (onDone) onDone();
      };
      this._finishRollAnim = finishRoll;

      let ticks = 0;
      this._diceTimer = global.setInterval(() => {
        if (this.phase !== 'playing') {
          finishRoll();
          return;
        }
        this.diceAnimVal = 1 + Math.floor(Math.random() * 6);
        this._syncActiveDiceRollingUi(true, this.diceAnimVal, rSeat);
        ticks++;
        if (ticks >= 4) {
          finishRoll();
        }
      }, 48);

      this._diceSafetyTimer = global.setTimeout(finishRoll, 240);
    }

    _playMoveAnimationAndAdvance(info) {
      const steps = info.fromProg < 0 ? 1 : Math.max(1, info.toProg - info.fromProg);
      const durationMs = info.fromProg < 0 ? 280 : Math.min(720, steps * 95);
      const animKey = `${info.seatIdx}_${info.tokenIdx}`;
      const epoch = ++this._moveEpoch;
      let finished = false;
      let tid = null;

      const finishMove = () => {
        if (finished) return;
        finished = true;
        if (tid !== null) {
          global.clearTimeout(tid);
          this._moveTimers.delete(tid);
          tid = null;
        }
        this.tokenAnims.delete(animKey);
        if (this.phase !== 'playing' || !this.state) return;

        if (info.captured && info.captured.length > 0) {
          Audio.play('capture');
          const pos = Core.getTokenGridPos(this.state, info.seatIdx, info.tokenIdx, info.toProg);
          this._spawnParticles(pos[0], pos[1], this._getMeta().seatsCfg[info.seatIdx].color, 18);
        } else if (info.reachedHome) {
          Audio.play('home');
          const meta = this._getMeta();
          const pos = Core.getTokenGridPos(this.state, info.seatIdx, info.tokenIdx, meta.finishProg);
          this._spawnParticles(pos[0], pos[1], '#fde047', 22);
        } else if (info.reachedSafe) {
          Audio.play('safe');
        } else if (info.bonusRoll) {
          Audio.play('bonus');
        }

        if (epoch !== this._moveEpoch || this.isRolling) {
          this._syncMatchPlayerCardsStructure();
          this._rebuildOverlayNodes();
          this._syncTokenHitButtons();
          return;
        }

        this._lastRollReqAt = 0;
        this._lastMoveReqAt = 0;
        this._lastDicePointerDownAt = 0;
        this._onMatchStateRefreshed();

        if (this.state && this.state.phase === 'GAMEOVER') {
          this._showResultsModal();
        } else {
          this._playTurnSignIfNeeded();
          this._resetTurnDeadline();
          this._maybeScheduleTurnAutomation();
        }
      };

      this.tokenAnims.set(animKey, {
        fromProg: info.fromProg,
        toProg: info.toProg,
        startTs: performance.now(),
        durationMs,
        onFinish: finishMove,
      });
      this._onMatchStateRefreshed();

      if (info.fromProg < 0) {
        Audio.play('unlock');
      } else {
        Audio.playHopSequence(steps, durationMs);
      }

      tid = global.setTimeout(finishMove, durationMs + 30);
      this._moveTimers.add(tid);
    }

    _clearBotTimer() {
      if (this._botTimer) {
        global.clearTimeout(this._botTimer);
        this._botTimer = null;
      }
    }

    _clearAllTimers() {
      this._clearBotTimer();
      this._clearDiceRollAnim();
      for (const tid of this._moveTimers) {
        global.clearTimeout(tid);
      }
      this._moveTimers.clear();
    }

    _scheduleBotAction(delayMs = 480) {
      this._clearBotTimer();
      this._botTimer = global.setTimeout(() => {
        if (this.phase !== 'playing' || !this.state || !Net.isHost) return;
        const seat = this.state.seats[this.state.turnSeat];
        if (!seat || seat.type !== 'bot') return;
        if (this.state.phase === 'ROLL') {
          this._executeHostRoll(seat.idx);
        } else if (this.state.phase === 'MOVE') {
          const tok = Core.chooseBotMove(this.state, seat.idx, this.state.dice);
          if (tok !== null) this._executeHostMove(seat.idx, tok);
        }
      }, delayMs);
    }

    _scheduleAutoSingleMove(seatIdx, tokenIdx, delayMs = 240) {
      this._clearBotTimer();
      this._botTimer = global.setTimeout(() => {
        if (this.phase !== 'playing' || !this.state || !Net.isHost) return;
        if (this.state.turnSeat === seatIdx && this.state.phase === 'MOVE') {
          this._executeHostMove(seatIdx, tokenIdx);
        }
      }, delayMs);
    }

    _maybeScheduleTurnAutomation() {
      if (!this.state || !Net.isHost || this.phase !== 'playing' || this.state.phase === 'GAMEOVER') return;
      const seat = this.state.seats[this.state.turnSeat];
      if (!seat) return;
      if (seat.type === 'bot') {
        this._scheduleBotAction(480);
        return;
      }
      if (seat.type === 'human' && seat.playerId && seat.playerId !== Net.clientId) {
        const pInfo = Net.players.get(seat.playerId);
        if (pInfo && !pInfo.online && !this._botTimer && !this.isRolling && this.tokenAnims.size === 0) {
          this._botTimer = global.setTimeout(() => {
            this._botTimer = null;
            if (this.phase !== 'playing' || !this.state || !Net.isHost) return;
            const cur = this.state.seats[this.state.turnSeat];
            const latestP = cur && cur.playerId ? Net.players.get(cur.playerId) : null;
            if (!cur || cur.idx !== seat.idx || !latestP || latestP.online) return;
            if (this.state.phase === 'ROLL') {
              this._executeHostRoll(cur.idx);
            } else if (this.state.phase === 'MOVE') {
              const tok = Core.chooseBotMove(this.state, cur.idx, this.state.dice);
              if (tok !== null) this._executeHostMove(cur.idx, tok);
            }
          }, 3000);
        }
      }
    }

    _resetTurnDeadline() {
      this._lastTickSec = -1;
      if (!this.options.turnTimeoutSec || this.phase !== 'playing' || !this.state || this.state.phase === 'GAMEOVER') {
        this.turnDeadlineTs = 0;
        return;
      }
      this.turnDeadlineTs = Date.now() + this.options.turnTimeoutSec * 1000;
    }

    _checkTurnTimerTimeout() {
      if (!this.turnDeadlineTs || this.phase !== 'playing' || !this.state || this.state.phase === 'GAMEOVER') {
        if (this._lastTimerVis !== false) {
          this._lastTimerVis = false;
          this.dom.turnTimerPill.classList.add('hidden');
        }
        return;
      }
      const remMs = this.turnDeadlineTs - Date.now();
      const remSec = Math.max(0, Math.ceil(remMs / 1000));
      const txt = `${remSec}s`;
      const urgent = remSec <= 5;
      if (this._lastTimerVis !== true) {
        this._lastTimerVis = true;
        this.dom.turnTimerPill.classList.remove('hidden');
      }
      if (this._lastTimerText !== txt) {
        this._lastTimerText = txt;
        this.dom.turnTimerPill.textContent = txt;
      }
      if (this._lastTimerUrgent !== urgent) {
        this._lastTimerUrgent = urgent;
        this.dom.turnTimerPill.classList.toggle('urgent', urgent);
      }

      if (remSec <= 5 && remSec > 0 && remSec !== this._lastTickSec && this._isMyTurn()) {
        this._lastTickSec = remSec;
        Audio.play('tick');
      }

      if (remMs <= 0 && Net.isHost && !this.isRolling && this.tokenAnims.size === 0) {
        const seat = this.state.seats[this.state.turnSeat];
        this.turnDeadlineTs = 0;
        if (seat && seat.type === 'human') {
          if (seat.playerId) Net.flagMissedTurn(seat.playerId);
          Audio.play('timeout');
          if (this.state.phase === 'ROLL') {
            this._executeHostRoll(seat.idx);
          } else if (this.state.phase === 'MOVE') {
            const tok = Core.chooseBotMove(this.state, seat.idx, this.state.dice);
            if (tok !== null) this._executeHostMove(seat.idx, tok);
          }
        }
      }
    }

    // ==================== STATE REFRESH & MODALS ====================
    _onMatchStateRefreshed() {
      if (!this.state) return;
      this._canvasDirty = true;
      const meta = this._getMeta();
      const cfg = meta.seatsCfg[this.state.turnSeat];
      const myTurn = this._isMyTurn();
      document.documentElement.style.setProperty('--turn-color', cfg.color);

      const hasYardUnlock =
        myTurn &&
        this.state.phase === 'MOVE' &&
        !this.isRolling &&
        Core.getLegalMoves(this.state, this.state.turnSeat, this.state.dice).some((m) => m.from === -1);

      this.dom.diceHint.textContent =
        this.state.phase === 'GAMEOVER'
          ? 'Match Complete!'
          : myTurn
            ? this.state.phase === 'ROLL'
              ? 'YOUR TURN — Tap your Dice (or Space)!'
              : hasYardUnlock
                ? 'ROLLED 6 — Tap a glowing token in Yard to unlock (or Space / 1–4)!'
                : 'YOUR TURN — Tap glowing token (or Space / 1–4)!'
            : `${cfg.label}'s Turn`;
      this.dom.lastActionText.textContent = this.state.lastActionText || '';

      this._syncMatchPlayerCardsStructure();
      this._rebuildOverlayNodes();
      this._syncTokenHitButtons();
    }

    _showResultsModal() {
      if (!this.state || !this.state.winner) return;
      Audio.stopMusic();
      Audio.play('win');
      const w = this.state.winner;
      this.dom.resultsTitle.textContent = `${w.label.toUpperCase()} WINS!`;
      this.dom.resultsSub.textContent =
        this.state.teamMode === 'teams'
          ? 'Custom Team Match Victory'
          : this.state.boardType === 'hex6'
            ? '6-Player Ludo King Victory'
            : this.state.boardType === 'octagon8'
              ? '8-Player Ring Ludo Victory'
              : 'Classic Ludo Victory';

      const standings = Core.getStandings(this.state);
      this.dom.resultsStandings.innerHTML = '';
      standings.forEach((st, idx) => {
        const row = document.createElement('div');
        row.className = 'standing-row';
        const left = document.createElement('div');
        left.className = 'profile-inline';
        const medal = document.createElement('span');
        medal.textContent = ['#1 🏆', '#2 🥈', '#3 🥉'][idx] || `#${idx + 1}`;
        const dot = document.createElement('span');
        dot.className = 'color-dot';
        dot.style.background = st.color;
        left.appendChild(medal);
        left.appendChild(dot);
        const seatObj = this.state.seats[st.seatIdx];
        const pSlot = document.createElement('span');
        this._syncProfileSlot(pSlot, {
          mode: 'inline',
          playerId: st.type === 'human' ? st.playerId : null,
          fallbackText: this._getSeatDisplayLabel(seatObj),
        });
        left.appendChild(pSlot);
        if (this.state.teamMode === 'teams') {
          const tt = document.createElement('span');
          tt.className = `yard-team-tag ${teamClass(st.team)}`;
          tt.textContent = `Team ${st.team}`;
          left.appendChild(tt);
        }

        const right = document.createElement('span');
        right.textContent = `${st.homeCount}/4 Home • ${st.captures} Captures`;
        row.appendChild(left);
        row.appendChild(right);
        this.dom.resultsStandings.appendChild(row);
      });

      this._syncHostPermissionsUi();
      this.dom.resultsOverlay.classList.remove('hidden');
    }

    // ==================== BOARD SIZING, INTERACTION & LUDO KING CANVAS ENGINE ====================
    _resizeBoard() {
      const rect = this.dom.boardWrap.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const size = Math.max(120, Math.floor(Math.min(rect.width, rect.height) - 4));
      const dpr = Math.min(2, global.devicePixelRatio || 1);
      if (this._canvasCssW === size && this._canvasCssH === size && this._dpr === dpr) return;

      this._canvasCssW = size;
      this._canvasCssH = size;
      this._dpr = dpr;
      this._overlayMeasuredCanvasW = 0;

      this.dom.boardStage.style.width = `${size}px`;
      this.dom.boardStage.style.height = `${size}px`;
      this.dom.canvas.style.width = `${size}px`;
      this.dom.canvas.style.height = `${size}px`;
      const targetPx = Math.round(size * dpr);
      if (this.dom.canvas.width !== targetPx || this.dom.canvas.height !== targetPx) {
        this.dom.canvas.width = targetPx;
        this.dom.canvas.height = targetPx;
      }
      this._canvasDirty = true;
      this._syncTokenHitPositions(performance.now());
    }

    _getTokenVisualGridPos(seatIdx, tokenIdx, nowTs) {
      const meta = this._getMeta();
      const seats = this.state ? this.state.seats : null;
      const seat = seats ? seats[seatIdx] : null;
      const token = seat ? seat.tokens[tokenIdx] : null;
      if (!token) return { gx: 0, gy: 0, lift: 0 };

      const anim = this.tokenAnims.get(`${seatIdx}_${tokenIdx}`);
      if (anim) {
        const t = Math.min(1, Math.max(0, (nowTs - anim.startTs) / anim.durationMs));
        if (anim.fromProg < 0) {
          const p0 = Core.getTokenGridPos(meta.boardType, seatIdx, tokenIdx, -1);
          const p1 = Core.getTokenGridPos(meta.boardType, seatIdx, tokenIdx, anim.toProg);
          const ease = 1 - Math.pow(1 - t, 3);
          return {
            gx: p0[0] + (p1[0] - p0[0]) * ease,
            gy: p0[1] + (p1[1] - p0[1]) * ease - Math.sin(Math.PI * t) * 0.58,
            lift: Math.sin(Math.PI * t),
          };
        }
        const totalSteps = Math.max(1, anim.toProg - anim.fromProg);
        const exactStep = anim.fromProg + t * totalSteps;
        const s0 = Math.floor(exactStep);
        const s1 = Math.min(anim.toProg, s0 + 1);
        const frac = exactStep - s0;
        const p0 = Core.getTokenGridPos(meta.boardType, seatIdx, tokenIdx, s0);
        const p1 = Core.getTokenGridPos(meta.boardType, seatIdx, tokenIdx, s1);
        const hop = Math.sin(Math.PI * frac);
        return {
          gx: p0[0] + (p1[0] - p0[0]) * frac,
          gy: p0[1] + (p1[1] - p0[1]) * frac - hop * 0.34,
          lift: hop,
        };
      }

      const base = Core.getTokenGridPos(meta.boardType, seatIdx, tokenIdx, token.progress);
      if (token.progress < 0) return { gx: base[0], gy: base[1], lift: 0 };

      const coOccupants = [];
      for (const s of seats) {
        if (s.type === 'empty') continue;
        for (const ot of s.tokens) {
          if (ot.progress < 0) continue;
          const matchesSame =
            (token.progress === meta.finishProg && ot.progress === meta.finishProg && s.idx === seatIdx) ||
            (token.progress >= meta.homeStart &&
              token.progress < meta.finishProg &&
              ot.progress === token.progress &&
              s.idx === seatIdx) ||
            (token.progress < meta.homeStart &&
              ot.progress < meta.homeStart &&
              Core.getAbsTrackIndex(meta.boardType, s.idx, ot.progress) ===
                Core.getAbsTrackIndex(meta.boardType, seatIdx, token.progress));
          if (matchesSame) coOccupants.push(`${s.idx}_${ot.idx}`);
        }
      }
      if (coOccupants.length <= 1) return { gx: base[0], gy: base[1], lift: 0 };

      const myIndex = coOccupants.indexOf(`${seatIdx}_${tokenIdx}`);
      const offsets = [
        [-0.21, -0.18],
        [0.21, -0.18],
        [-0.21, 0.20],
        [0.21, 0.20],
        [0, -0.24],
        [0, 0.24],
      ];
      const off = offsets[myIndex % offsets.length];
      return { gx: base[0] + off[0], gy: base[1] + off[1], lift: 0 };
    }

    _pointInPolygon(px, py, poly) {
      if (!Array.isArray(poly) || poly.length < 3) return false;
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i][0];
        const yi = poly[i][1];
        const xj = poly[j][0];
        const yj = poly[j][1];
        const intersects = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
        if (intersects) inside = !inside;
      }
      return inside;
    }

    _pickCanvasLegalToken(ev) {
      if (!ev || (ev.type === 'pointerdown' && ev.isPrimary === false)) return null;
      if (!this._isMyTurn() || !this.state || this.state.phase !== 'MOVE' || this.isRolling) return null;
      const rect = this.dom.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const gx = ((ev.clientX - rect.left) / rect.width) * BOARD_CELLS;
      const gy = ((ev.clientY - rect.top) / rect.height) * BOARD_CELLS;

      const seat = this.state.seats[this.state.turnSeat];
      const legal = Core.getLegalMoves(this.state, seat.idx, this.state.dice);
      const meta = this._getMeta();
      const scaleMult = meta.maxSeats <= 4 ? 1 : meta.maxSeats <= 6 ? 0.92 : 0.80;
      const headOffset = 0.36 * scaleMult;
      const cellPx = rect.width / BOARD_CELLS;
      const isCoarseDefault =
        typeof global.matchMedia === 'function' && global.matchMedia('(pointer: coarse)').matches;
      const isTouchLike =
        ev.pointerType === 'touch' ||
        ev.pointerType === 'pen' ||
        (isCoarseDefault && ev.pointerType !== 'mouse');
      const now = performance.now();
      const legalDist = (m) => {
        const pos = this._getTokenVisualGridPos(seat.idx, m.tokenIdx, now);
        return Math.min(
          Math.hypot(pos.gx - gx, pos.gy - gy),
          Math.hypot(pos.gx - gx, pos.gy - headOffset - gy)
        );
      };

      // 1. Direct tap/click hit on any legal token takes highest priority.
      let bestToken = null;
      let closeDist = Math.max(isTouchLike ? 0.68 : 0.56, (isTouchLike ? 18 : 11) / cellPx);
      for (const m of legal) {
        const d = legalDist(m);
        if (d < closeDist) {
          closeDist = d;
          bestToken = m.tokenIdx;
        }
      }

      // 2. If user tapped inside their own colored Yard (not touching a track token), prefer unlocking a locked Yard token.
      const yardLegal = legal.filter((m) => m.from === -1);
      if (bestToken === null && yardLegal.length > 0) {
        const cfg = meta.seatsCfg[seat.idx];
        let inMyYard = false;
        if (cfg) {
          if (meta.boardType === 'classic4') {
            const [ox, oy] = cfg.yardOrigin || [0, 0];
            inMyYard = gx >= ox && gx <= ox + 6 && gy >= oy && gy <= oy + 6;
          } else {
            inMyYard =
              (cfg.yardPoly && this._pointInPolygon(gx, gy, cfg.yardPoly)) ||
              (cfg.nameAnchor && Math.hypot(cfg.nameAnchor[0] - gx, cfg.nameAnchor[1] - gy) <= 1.05);
          }
        }
        if (inMyYard) {
          let fallbackDist = Infinity;
          for (const m of yardLegal) {
            const d = legalDist(m);
            if (d < fallbackDist) {
              fallbackDist = d;
              bestToken = m.tokenIdx;
            }
          }
        }
      }

      // 3. Generous near-miss radial fallback across all legal tokens, then Yard radius.
      if (bestToken === null) {
        let bestDist = Math.max(isTouchLike ? 1.24 : 0.94, (isTouchLike ? 28 : 16) / cellPx);
        for (const m of legal) {
          const d = legalDist(m);
          if (d < bestDist) {
            bestDist = d;
            bestToken = m.tokenIdx;
          }
        }
      }
      if (bestToken === null && yardLegal.length > 0) {
        const baseYardRadius = meta.boardType === 'classic4' ? 1.95 : 1.55;
        let bestYardDist = Math.max(baseYardRadius, (isTouchLike ? 34 : 22) / cellPx);
        for (const m of yardLegal) {
          const d = legalDist(m);
          if (d < bestYardDist) {
            bestYardDist = d;
            bestToken = m.tokenIdx;
          }
        }
      }
      return bestToken;
    }

    _onCanvasMove(ev) {
      const next = this._pickCanvasLegalToken(ev);
      if (next !== this._hoverTokenIdx) {
        this._hoverTokenIdx = next;
        this._canvasDirty = true;
        this._syncTokenHitPositions(performance.now());
      }
      this.dom.canvas.style.cursor = this._hoverTokenIdx !== null ? 'pointer' : 'default';
    }

    _onCanvasClick(ev) {
      if (!ev || (ev.type === 'pointerdown' && ev.isPrimary === false)) return;
      if ((ev.pointerType === 'mouse' || ev.type === 'click') && ev.button !== 0) return;

      if (
        this.isRolling &&
        this.phase === 'playing' &&
        this.state &&
        this.state.phase === 'MOVE' &&
        this._isMyTurn() &&
        typeof this._finishRollAnim === 'function'
      ) {
        this._finishRollAnim();
      }

      const bestToken = this._pickCanvasLegalToken(ev);
      if (bestToken !== null) {
        this._hoverTokenIdx = null;
        this.dom.canvas.style.cursor = 'default';
        this.requestTokenMove(bestToken);
      }
    }

    _spawnParticles(gx, gy, color, count = 16) {
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const spd = 1.6 + Math.random() * 2.8;
        this.particles.push({
          gx,
          gy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          color,
          life: 0.45 + Math.random() * 0.25,
          maxLife: 0.7,
        });
      }
    }

    _startLoop() {
      let prevTs = performance.now();
      const tick = (nowTs) => {
        const dt = Math.min(0.05, Math.max(0, (nowTs - prevTs) / 1000));
        prevTs = nowTs;

        const hasParticles = this.particles.length > 0;
        for (let i = this.particles.length - 1; i >= 0; i--) {
          const p = this.particles[i];
          p.gx += p.vx * dt;
          p.gy += p.vy * dt;
          p.life -= dt;
          if (p.life <= 0) this.particles.splice(i, 1);
        }

        if (this.phase === 'playing') {
          this._flushFinishedTokenAnims(0);
          this._checkTurnTimerTimeout();
          this._syncOverlayPositions(nowTs);
        }

        const activeAnim = this.tokenAnims.size > 0 || hasParticles || this.particles.length > 0;
        const pulseMove =
          this.phase === 'playing' &&
          this._isMyTurn() &&
          this.state &&
          this.state.phase === 'MOVE' &&
          !this.isRolling;

        const shouldDraw =
          this._canvasDirty ||
          (this.phase === 'playing' && (activeAnim || (pulseMove && nowTs - this._lastRenderTs >= 40)));

        if (shouldDraw) {
          this._canvasDirty = false;
          this._lastRenderTs = nowTs;
          this._renderCanvas(nowTs);
        }
        this._rafId = global.requestAnimationFrame(tick);
      };
      this._rafId = global.requestAnimationFrame(tick);
    }

    _renderCanvas(nowTs) {
      const ctx = this.dom.ctx;
      const w = this.dom.canvas.width;
      const h = this.dom.canvas.height;
      const cell = w / BOARD_CELLS;
      const meta = this._getMeta();

      ctx.save();
      if (meta.boardType === 'classic4') {
        this._renderClassicBoard(ctx, w, h, cell, meta);
      } else {
        this._renderRadialBoard(ctx, w, h, cell, meta, nowTs);
      }

      if (this.state) {
        const seatsCfg = meta.seatsCfg;
        const isMyMove = this._isMyTurn() && this.state.phase === 'MOVE' && !this.isRolling;
        const legalMoves = isMyMove ? Core.getLegalMoves(this.state, this.state.turnSeat, this.state.dice) : [];
        const legalIds = new Set(legalMoves.map((m) => `${this.state.turnSeat}_${m.tokenIdx}`));
        const scaleMult = meta.maxSeats <= 4 ? 1 : meta.maxSeats <= 6 ? 0.92 : 0.80;

        if (isMyMove && legalMoves.length > 0) {
          const activeSeat = this.state.seats[this.state.turnSeat];
          const pulse = 0.5 + 0.5 * Math.sin(nowTs * 0.008);
          for (const m of legalMoves) {
            const [dgx, dgy] = Core.getTokenGridPos(meta.boardType, activeSeat.idx, m.tokenIdx, m.to);
            const dx = dgx * cell;
            const dy = dgy * cell;
            let ringCol = '#fde047';
            if (m.to === meta.finishProg) {
              ringCol = '#22c55e';
            } else if (m.to >= 0 && m.to < meta.homeStart) {
              const destAbs = Core.getAbsTrackIndex(meta.boardType, activeSeat.idx, m.to);
              if (Core.isSafeAbsIndex(meta.boardType, destAbs)) {
                ringCol = '#38bdf8';
              } else {
                const hitsEnemy = this.state.seats.some(
                  (os) =>
                    os.idx !== activeSeat.idx &&
                    os.type !== 'empty' &&
                    !(this.state.teamMode === 'teams' && os.team === activeSeat.team) &&
                    os.tokens.some(
                      (ot) =>
                        ot.progress >= 0 &&
                        ot.progress < meta.homeStart &&
                        Core.getAbsTrackIndex(meta.boardType, os.idx, ot.progress) === destAbs
                    )
                );
                if (hitsEnemy) ringCol = '#ef4444';
              }
            }
            const hovered = this._hoverTokenIdx === m.tokenIdx;
            const destR = cell * (hovered ? 0.36 : 0.29) * scaleMult * (1 + pulse * 0.07);
            ctx.save();
            ctx.strokeStyle = ringCol;
            ctx.lineWidth = Math.max(2, cell * (hovered ? 0.08 : 0.055));
            ctx.setLineDash([cell * 0.14, cell * 0.1]);
            ctx.beginPath();
            ctx.arc(dx, dy, destR, 0, Math.PI * 2);
            ctx.stroke();
            if (hovered) {
              ctx.globalAlpha = 0.22;
              ctx.fillStyle = ringCol;
              ctx.fill();
            }
            ctx.restore();
          }
        }

        const drawOrder = [];
        for (const s of this.state.seats) {
          if (s.type === 'empty') continue;
          for (const t of s.tokens) {
            drawOrder.push({ seat: s, token: t, movable: legalIds.has(`${s.idx}_${t.idx}`) });
          }
        }
        drawOrder.sort((a, b) => Number(a.movable) - Number(b.movable));

        for (const item of drawOrder) {
          const { seat, token, movable } = item;
          const cfg = seatsCfg[seat.idx];
          if (!cfg) continue;
          const vis = this._getTokenVisualGridPos(seat.idx, token.idx, nowTs);
          const cx = vis.gx * cell;
          const cy = vis.gy * cell;
          const hovered = movable && this._hoverTokenIdx === token.idx;
          const baseScale = (token.progress === meta.finishProg ? 0.78 : 1.0) * scaleMult;
          this._drawPinToken(ctx, cx, cy, cell, baseScale, cfg, vis.lift, movable, hovered, seat.team, nowTs);
        }
      }

      for (const p of this.particles) {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.gx * cell, p.gy * cell, cell * 0.14, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    _drawPinToken(ctx, cx, cy, cell, scale, cfg, lift, movable, hovered, team, nowTs) {
      const r = cell * 0.39 * scale * (1 + lift * 0.14 + (hovered ? 0.08 : 0));
      const tipY = cy + r * 0.28 - lift * cell * 0.24;
      const headY = tipY - r * 1.10;

      if (movable) {
        const pulse = 0.5 + 0.5 * Math.sin(nowTs * 0.0085);
        ctx.strokeStyle = hovered ? '#ffffff' : '#fde047';
        ctx.lineWidth = Math.max(2.6, cell * 0.075);
        ctx.beginPath();
        ctx.arc(cx, cy - lift * cell * 0.16, r * (1.26 + pulse * 0.18), 0, Math.PI * 2);
        ctx.stroke();
      }

      // Ground contact shadow
      ctx.fillStyle = 'rgba(2, 6, 23, 0.44)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.32, r * 0.90, r * 0.40, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rich full-color teardrop pawn body (saturated player color, no white outer body)
      ctx.save();
      const bodyGrad = ctx.createRadialGradient(
        cx - r * 0.28,
        headY - r * 0.32,
        r * 0.08,
        cx,
        (headY + tipY) * 0.52,
        r * 1.48
      );
      bodyGrad.addColorStop(0, cfg.light);
      bodyGrad.addColorStop(0.18, cfg.color);
      bodyGrad.addColorStop(1, cfg.dark);
      ctx.fillStyle = bodyGrad;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(1.5, r * 0.13);
      ctx.beginPath();
      ctx.moveTo(cx, tipY);
      ctx.bezierCurveTo(cx - r * 1.15, tipY - r * 0.62, cx - r * 1.08, headY - r * 0.88, cx, headY - r * 0.98);
      ctx.bezierCurveTo(cx + r * 1.08, headY - r * 0.88, cx + r * 1.15, tipY - r * 0.62, cx, tipY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Delicate collar bevel + saturated inner crown dome
      const coreR = r * 0.64;
      ctx.fillStyle = cfg.color;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
      ctx.lineWidth = Math.max(0.9, r * 0.065);
      ctx.beginPath();
      ctx.arc(cx, headY, coreR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Distinct crisp per-color geometric emblem so each color looks unique at any size
      this._drawColorEmblem(ctx, cfg.key, cx, headY, coreR * 0.56);

      // Subtle glossy gleam
      ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
      ctx.beginPath();
      ctx.arc(cx - coreR * 0.32, headY - coreR * 0.34, coreR * 0.22, 0, Math.PI * 2);
      ctx.fill();

      if (this.options.teamMode === 'teams') {
        const teamCols = { A: '#fca5a5', B: '#7dd3fc', C: '#86efac', D: '#d8b4fe' };
        ctx.fillStyle = teamCols[team] || '#ffffff';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1, r * 0.08);
        ctx.beginPath();
        ctx.arc(cx, tipY - r * 0.28, r * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawColorEmblem(ctx, key, cx, cy, sz) {
      const darkContrast = key === 'yellow';
      ctx.save();
      ctx.fillStyle = darkContrast ? '#713f12' : '#ffffff';
      ctx.strokeStyle = darkContrast ? '#713f12' : '#ffffff';
      ctx.lineWidth = Math.max(1.2, sz * 0.28);

      if (key === 'red') {
        // 4-point Diamond
        ctx.beginPath();
        ctx.moveTo(cx, cy - sz);
        ctx.lineTo(cx + sz * 0.85, cy);
        ctx.lineTo(cx, cy + sz);
        ctx.lineTo(cx - sz * 0.85, cy);
        ctx.closePath();
        ctx.fill();
      } else if (key === 'green') {
        // 5-point Star
        this._drawStarGlyph(ctx, cx, cy, sz * 1.05, '#ffffff');
      } else if (key === 'yellow') {
        // High-contrast Crown Bullseye (prevents Yellow from washing out)
        ctx.beginPath();
        ctx.arc(cx, cy, sz * 0.78, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, sz * 0.34, 0, Math.PI * 2);
        ctx.fill();
      } else if (key === 'blue') {
        // Crisp Shield Triangle
        ctx.beginPath();
        ctx.moveTo(cx, cy - sz * 0.92);
        ctx.lineTo(cx + sz * 0.88, cy + sz * 0.72);
        ctx.lineTo(cx - sz * 0.88, cy + sz * 0.72);
        ctx.closePath();
        ctx.fill();
      } else if (key === 'orange') {
        // Bold Hexagon
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i - Math.PI / 6;
          const px = cx + Math.cos(a) * sz * 0.92;
          const py = cy + Math.sin(a) * sz * 0.92;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      } else if (key === 'purple') {
        // Bold Cross / Plus
        const arm = sz * 0.92;
        const thick = sz * 0.34;
        ctx.fillRect(cx - thick * 0.5, cy - arm, thick, arm * 2);
        ctx.fillRect(cx - arm, cy - thick * 0.5, arm * 2, thick);
      } else if (key === 'teal') {
        // Open Halo Ring
        ctx.beginPath();
        ctx.arc(cx, cy, sz * 0.72, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // Pink / fallback: Dot inside Ring
        ctx.beginPath();
        ctx.arc(cx, cy, sz * 0.82, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, sz * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _renderClassicBoard(ctx, w, h, cell, meta) {
      const seatsCfg = meta.seatsCfg;
      ctx.fillStyle = '#091634';
      ctx.fillRect(0, 0, w, h);

      // Outer Ludo King board bevel frame
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < meta.trackCoords.length; i++) {
        const [gx, gy] = meta.trackCoords[i];
        const startSeatIdx = meta.startMap[i];
        ctx.fillStyle = startSeatIdx !== undefined ? seatsCfg[startSeatIdx].color : '#ffffff';
        ctx.fillRect(gx * cell, gy * cell, cell, cell);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = Math.max(1, cell * 0.036);
        ctx.strokeRect(gx * cell, gy * cell, cell, cell);

        if (startSeatIdx !== undefined) {
          this._drawStarGlyph(ctx, (gx + 0.5) * cell, (gy + 0.5) * cell, cell * 0.31, '#ffffff');
        } else if (meta.starSet.has(i)) {
          this._drawStarGlyph(ctx, (gx + 0.5) * cell, (gy + 0.5) * cell, cell * 0.31, '#94a3b8');
        }
      }

      const homeEntries = [
        [0.5, 7.5, 0, seatsCfg[0].color],
        [7.5, 0.5, Math.PI / 2, seatsCfg[1].color],
        [14.5, 7.5, Math.PI, seatsCfg[2].color],
        [7.5, 14.5, -Math.PI / 2, seatsCfg[3].color],
      ];
      for (const [ex, ey, ang, col] of homeEntries) {
        this._drawArrowGlyph(ctx, ex * cell, ey * cell, ang, cell * 0.28, col);
      }

      for (const cfg of seatsCfg) {
        for (const [hx, hy] of cfg.homeColumn) {
          ctx.fillStyle = cfg.color;
          ctx.fillRect(hx * cell, hy * cell, cell, cell);
          ctx.strokeStyle = '#334155';
          ctx.strokeRect(hx * cell, hy * cell, cell, cell);
        }
      }

      for (const cfg of seatsCfg) {
        const [ox, oy] = cfg.yardOrigin;
        const yGrad = ctx.createLinearGradient(ox * cell, oy * cell, (ox + 6) * cell, (oy + 6) * cell);
        yGrad.addColorStop(0, cfg.color);
        yGrad.addColorStop(1, cfg.dark);
        ctx.fillStyle = yGrad;
        ctx.fillRect(ox * cell, oy * cell, 6 * cell, 6 * cell);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1.8, cell * 0.06);
        ctx.strokeRect(ox * cell, oy * cell, 6 * cell, 6 * cell);

        const padX = (ox + 1.05) * cell;
        const padY = (oy + (oy === 0 ? 1.45 : 0.75)) * cell;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(padX, padY, 3.9 * cell, 3.7 * cell, cell * 0.45);
        } else {
          ctx.rect(padX, padY, 3.9 * cell, 3.7 * cell);
        }
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1.2, cell * 0.04);
        ctx.stroke();

        for (const [tx, ty] of cfg.yardTokens) {
          ctx.fillStyle = cfg.light;
          ctx.strokeStyle = cfg.color;
          ctx.lineWidth = Math.max(1.5, cell * 0.06);
          ctx.beginPath();
          ctx.arc(tx * cell, ty * cell, cell * 0.45, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        const seatObj = this.state ? this.state.seats[cfg.idx] : this.seatAssignments[cfg.idx];
        const usesF4TBanner = Boolean(seatObj && seatObj.type === 'human' && seatObj.playerId && Bridge.isOfficialFree4Talk && Net.transport === 'postmessage');
        if (!usesF4TBanner && seatObj && seatObj.type !== 'empty') {
          ctx.font = `900 ${Math.max(10, Math.round(cell * 0.36))}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = cfg.key === 'yellow' ? '#0f172a' : '#ffffff';
          ctx.fillText(this._getShortSeatName(seatObj), cfg.nameAnchor[0] * cell, cfg.nameAnchor[1] * cell, cell * 4.4);
        }
      }

      const cLeft = 6 * cell;
      const cTop = 6 * cell;
      const cRight = 9 * cell;
      const cBottom = 9 * cell;
      const cMidX = 7.5 * cell;
      const cMidY = 7.5 * cell;

      const tris = [
        { color: seatsCfg[0].color, pts: [[cLeft, cTop], [cMidX, cMidY], [cLeft, cBottom]] },
        { color: seatsCfg[1].color, pts: [[cLeft, cTop], [cRight, cTop], [cMidX, cMidY]] },
        { color: seatsCfg[2].color, pts: [[cRight, cTop], [cRight, cBottom], [cMidX, cMidY]] },
        { color: seatsCfg[3].color, pts: [[cLeft, cBottom], [cMidX, cMidY], [cRight, cBottom]] },
      ];
      for (const tri of tris) {
        ctx.fillStyle = tri.color;
        ctx.beginPath();
        ctx.moveTo(tri.pts[0][0], tri.pts[0][1]);
        ctx.lineTo(tri.pts[1][0], tri.pts[1][1]);
        ctx.lineTo(tri.pts[2][0], tri.pts[2][1]);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1.4, cell * 0.045);
        ctx.stroke();
      }

      // Clean Golden Ludo Home Finish Medallion (center dice moved to each player's box)
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(cMidX, cMidY, cell * 0.46, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(cMidX, cMidY, cell * 0.36, 0, Math.PI * 2);
      ctx.fill();
      this._drawStarGlyph(ctx, cMidX, cMidY, cell * 0.25, '#92400e');
    }

    /**
     * Unified Authentic Ludo King Radial Tiled Board Renderer (handles both 6P hex6 and 8P octagon8).
     */
    _renderRadialBoard(ctx, w, h, cell, meta, nowTs) {
      const cx = 7.5 * cell;
      const cy = 7.5 * cell;
      const s = meta.tileSize * cell;
      const rIn = meta.innerApothem * cell;
      const cols = meta.cols;
      const seatsCfg = meta.seatsCfg;

      // Transparent outside the polygon board so it floats over the Ludo King royal navy pattern
      ctx.clearRect(0, 0, w, h);

      // 1. Draw the 3x5 rectangular track arms (white tiles, colored Start, Star ★, Home Stretch, Tip Arrow)
      for (const arm of meta.armsMeta) {
        const seatCfg = seatsCfg[arm.idx];
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(arm.armAng);

        for (let c = 0; c < cols; c++) {
          const x = rIn + c * s;
          for (let lane = -1; lane <= 1; lane++) {
            const y = (lane - 0.5) * s;
            let fill = '#ffffff';
            if (lane === 0 && c < cols - 1) {
              fill = seatCfg.color; // Home column tiles
            } else if (lane === 1 && c === cols - 2) {
              fill = seatCfg.color; // Colored start square
            }

            ctx.fillStyle = fill;
            ctx.fillRect(x, y, s, s);
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = Math.max(1.1, cell * 0.036);
            ctx.strokeRect(x, y, s, s);

            if (lane === -1 && c === cols - 2) {
              this._drawStarGlyph(ctx, x + s * 0.5, 0 + lane * s, s * 0.34, '#64748b', true);
            } else if (lane === 0 && c === cols - 1) {
              // Outermost tip arrow pointing inward toward Home Column
              this._drawArrowGlyph(ctx, x + s * 0.5, 0, Math.PI, s * 0.32, seatCfg.color);
            }
          }
        }
        ctx.restore();
      }

      // 2. Draw colored Finish Trapezoids bridging Center Hub -> Arms
      const hubR = meta.hubR * cell;
      for (const arm of meta.armsMeta) {
        const seatCfg = seatsCfg[arm.idx];
        const a0 = arm.armAng - Math.PI / meta.maxSeats;
        const a1 = arm.armAng + Math.PI / meta.maxSeats;
        const rEdge = meta.vertexR * cell;

        ctx.fillStyle = seatCfg.color;
        ctx.beginPath();
        ctx.moveTo(cx + hubR * Math.cos(a0), cy + hubR * Math.sin(a0));
        ctx.lineTo(cx + rEdge * Math.cos(a0), cy + rEdge * Math.sin(a0));
        ctx.lineTo(cx + rEdge * Math.cos(a1), cy + rEdge * Math.sin(a1));
        ctx.lineTo(cx + hubR * Math.cos(a1), cy + hubR * Math.sin(a1));
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1.5, cell * 0.045);
        ctx.stroke();
      }

      // 3. Draw Outer Triangular Color Yards + Crisp Inner White Triangle + Token Sockets + Outer Colored Name Ribbon
      const turnSeatIdx = this.state ? this.state.turnSeat : -1;
      for (const cfg of seatsCfg) {
        const [pApex, pRight, pLeft] = cfg.yardPoly;

        ctx.fillStyle = cfg.color;
        ctx.beginPath();
        ctx.moveTo(pApex[0] * cell, pApex[1] * cell);
        ctx.lineTo(pRight[0] * cell, pRight[1] * cell);
        ctx.lineTo(pLeft[0] * cell, pLeft[1] * cell);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1.8, cell * 0.052);
        ctx.stroke();

        // Outer beveled Colored Banner Strip along Yard flat outer edge (matching Jenny / Sophia / Mark in ref!)
        const bDepth = meta.bannerDepth * cell;
        const ux = Math.cos(cfg.angle);
        const uy = Math.sin(cfg.angle);
        const vx = -uy;
        const vy = ux;
        const bInset = s * 0.22;
        const b1 = [pLeft[0] * cell, pLeft[1] * cell];
        const b2 = [pRight[0] * cell, pRight[1] * cell];
        const b3 = [b2[0] + ux * bDepth - vx * bInset, b2[1] + uy * bDepth - vy * bInset];
        const b4 = [b1[0] + ux * bDepth + vx * bInset, b1[1] + uy * bDepth + vy * bInset];

        ctx.fillStyle = cfg.color;
        ctx.beginPath();
        ctx.moveTo(b1[0], b1[1]);
        ctx.lineTo(b2[0], b2[1]);
        ctx.lineTo(b3[0], b3[1]);
        ctx.lineTo(b4[0], b4[1]);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1.5, cell * 0.045);
        ctx.stroke();

        // Draw crisp rotated Ludo King Yard Banner text when not overlaid by Free4Talk Profile iframe
        const seatObj = this.state ? this.state.seats[cfg.idx] : this.seatAssignments[cfg.idx];
        const usesF4TBanner = Boolean(seatObj && seatObj.type === 'human' && seatObj.playerId && Bridge.isOfficialFree4Talk && Net.transport === 'postmessage');
        if (!usesF4TBanner && seatObj && seatObj.type !== 'empty') {
          let textRot = cfg.angle + Math.PI / 2;
          while (textRot > Math.PI) textRot -= Math.PI * 2;
          while (textRot < -Math.PI) textRot += Math.PI * 2;
          if (textRot > Math.PI / 2) textRot -= Math.PI;
          else if (textRot < -Math.PI / 2) textRot += Math.PI;

          const bx = cfg.nameAnchor[0] * cell;
          const by = cfg.nameAnchor[1] * cell;
          ctx.save();
          ctx.translate(bx, by);
          ctx.rotate(textRot);
          ctx.font = `900 ${Math.max(10, Math.round(s * 0.42))}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = cfg.key === 'yellow' ? '#0f172a' : '#ffffff';
          ctx.fillText(this._getShortSeatName(seatObj), 0, 0, s * 3.1);
          ctx.restore();
        }

        // Inner White Triangle holding the 4 token sockets
        const lerpPt = (pt, k) => [
          pt[0] * cell + (cfg.yardCenter[0] * cell - pt[0] * cell) * k,
          pt[1] * cell + (cfg.yardCenter[1] * cell - pt[1] * cell) * k,
        ];
        const wApex = lerpPt(pApex, 0.24);
        const wRight = lerpPt(pRight, 0.18);
        const wLeft = lerpPt(pLeft, 0.18);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(wApex[0], wApex[1]);
        ctx.lineTo(wRight[0], wRight[1]);
        ctx.lineTo(wLeft[0], wLeft[1]);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1.2, cell * 0.036);
        ctx.stroke();

        for (const [tx, ty] of cfg.yardTokens) {
          ctx.fillStyle = cfg.light;
          ctx.strokeStyle = cfg.color;
          ctx.lineWidth = Math.max(1.2, cell * 0.04);
          ctx.beginPath();
          ctx.arc(tx * cell, ty * cell, s * 0.34, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        // Active Turn Golden Arrow at Yard Apex (like Mark's Blue Yard in the reference photo!)
        if (this.phase === 'playing' && turnSeatIdx === cfg.idx && this.state && this.state.phase !== 'GAMEOVER') {
          const bounce = 0.08 * Math.sin(nowTs * 0.01);
          const ax = pApex[0] * cell - ux * (s * (0.05 + bounce));
          const ay = pApex[1] * cell - uy * (s * (0.05 + bounce));
          this._drawArrowGlyph(ctx, ax, ay, cfg.angle + Math.PI, s * 0.44, '#facc15', '#0f172a');
        }
      }

      // 4. Clean Central Home Crown Medallion (per-player dice boxes sit in each player's corner panel)
      ctx.fillStyle = '#0b183d';
      ctx.beginPath();
      for (let i = 0; i < meta.maxSeats; i++) {
        const ang = seatsCfg[i].armAngle - Math.PI / meta.maxSeats;
        const x = cx + hubR * Math.cos(ang);
        const y = cy + hubR * Math.sin(ang);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(1.8, cell * 0.05);
      ctx.stroke();

      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(cx, cy, hubR * 0.44, 0, Math.PI * 2);
      ctx.fill();
      this._drawStarGlyph(ctx, cx, cy, hubR * 0.30, '#92400e');
    }

    _drawArrowGlyph(ctx, cx, cy, angle, size, color, strokeColor = null) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(size * 0.9, 0);
      ctx.lineTo(-size * 0.45, -size * 0.68);
      ctx.lineTo(-size * 0.18, 0);
      ctx.lineTo(-size * 0.45, size * 0.68);
      ctx.closePath();
      ctx.fill();
      if (strokeColor) {
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = Math.max(1.2, size * 0.14);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawStarGlyph(ctx, cx, cy, outerR, color, outlineOnly = false) {
      const innerR = outerR * 0.46;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const ang = -Math.PI / 2 + (Math.PI * i) / 5;
        const r = i % 2 === 0 ? outerR : innerR;
        const x = cx + Math.cos(ang) * r;
        const y = cy + Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      if (outlineOnly) {
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.2, outerR * 0.18);
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.fill();
      }
    }

    showToast(msg) {
      this.dom.toast.textContent = msg;
      this.dom.toast.classList.remove('hidden');
      if (this._toastTimer) global.clearTimeout(this._toastTimer);
      this._toastTimer = global.setTimeout(() => {
        this.dom.toast.classList.add('hidden');
      }, 2600);
    }

    getDiagnostics() {
      const activeDiceSeats = [];
      for (const [sIdx, refs] of this._matchCardRefs.entries()) {
        if (refs.diceBox && refs.diceBox.classList.contains('is-turn-dice')) {
          activeDiceSeats.push(sIdx);
        }
      }
      return {
        phase: this.phase,
        boardType: this._getMeta().boardType,
        maxPlayers: this.options.maxPlayers,
        transport: Net.transport,
        isHost: Net.isHost,
        clientId: Net.clientId,
        ownerId: Net.ownerId,
        teamMode: this.options.teamMode,
        canvasCss: { w: this._canvasCssW, h: this._canvasCssH },
        audio: Audio.getState(),
        overlayFollowers: {},
        activeDiceSeats,
        tokenFollowersDomCount: this.dom.overlayLayer ? this.dom.overlayLayer.querySelectorAll('.token-follower-badge').length : 0,
        tokenHitBtnsCount: this._hitBtnEls.size,
        yardBadgesCount: this._yardBadgeEls.size,
        wingLeftCards: this.dom.wingLeft.querySelectorAll('.lk-card').length,
        wingRightCards: this.dom.wingRight.querySelectorAll('.lk-card').length,
        iframeCreations: this._iframeCreations,
        turnSeat: this.state ? this.state.turnSeat : null,
        turnPhase: this.state ? this.state.phase : null,
        winner: this.state ? this.state.winner : null,
      };
    }
  }

  const initLudoApp = () => {
    if (!global.__LUDO__) global.__LUDO__ = new LudoArenaApp();
  };
  if (document.readyState === 'loading') {
    global.addEventListener('DOMContentLoaded', initLudoApp, { once: true });
  } else {
    initLudoApp();
  }
})(window);
