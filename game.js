/**
 * game.js — Ludo Arena Canvas Engine, Free4Talk Profile-Iframe Overlay,
 * Custom Team Builder, Open/Join Seat Picker, and Dice/Token Animations.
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

  class LudoArenaApp {
    constructor() {
      this.prefs = this._loadPrefs();
      this.phase = 'lobby'; // 'lobby' | 'playing' | 'results'
      this.options = {
        maxPlayers: 4, // 2..8
        teamMode: 'ffa', // 'ffa' | 'teams'
        quickStart: false,
        turnTimeoutSec: 25,
      };

      // Default 4-seat setup: Host at Red (0), Green/Yellow/Blue auto-filled cleanly
      this.seatAssignments = Core.SEAT_CONFIG_4.map((cfg) => ({
        idx: cfg.idx,
        type: cfg.idx === 0 ? 'human' : cfg.idx === 2 ? 'bot' : 'empty',
        playerId: cfg.idx === 0 ? Net.clientId : null,
        team: cfg.defaultTeam,
      }));
      this._userCustomizedSeats = false;

      this.state = null; // Active LudoCore match state
      this.isRolling = false;
      this.diceAnimVal = 6;
      this.turnDeadlineTs = 0;

      // Per-token animations: seatIdx_tokenIdx -> { fromProg, toProg, startTs, durationMs, capturedList, reachedSafe, reachedHome }
      this.tokenAnims = new Map();
      this.particles = [];
      this._hoverTokenIdx = null;

      // Canvas sizing & DPR
      this._canvasCssW = 540;
      this._canvasCssH = 540;
      this._dpr = Math.min(2, global.devicePixelRatio || 1);

      // Persistent DOM maps for Profile iframe overlays (prevent iframe flicker)
      this._lastLobbyPeersSig = '';
      this._lastLobbySeatsSig = '';
      this._lastOverlaySig = '';
      this._lastRosterSig = '';
      this._lastTurnSig = '';
      this._yardBadgeEls = new Map(); // seatIdx -> HTMLElement
      this._followerEls = new Map(); // seatIdx -> HTMLElement
      this._openPickerSeatIdx = null;

      this._botTimer = null;
      this._diceTimer = null;
      this._moveTimers = new Set();
      this._toastTimer = null;
      this._rafId = null;

      this._cacheDom();
      this._applyPrefs();
      this._bindEvents();
      this._bootstrap();
      this._startLoop();
    }

    _loadPrefs() {
      const defaults = { volume: 50, musicEnabled: true, sfxEnabled: true };
      try {
        const raw = global.localStorage.getItem('ludo_arena_prefs_v1');
        if (!raw) return defaults;
        const p = JSON.parse(raw);
        return {
          volume: typeof p.volume === 'number' ? p.volume : 50,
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
        btnMute: document.getElementById('btn-mute'),
        btnLobbyBack: document.getElementById('btn-lobby-back'),

        boardWrap: document.querySelector('.board-wrap'),
        boardStage: document.getElementById('board-stage'),
        canvas: document.getElementById('ludo-canvas'),
        ctx: document.getElementById('ludo-canvas').getContext('2d', { alpha: false }),
        overlayLayer: document.getElementById('canvas-profile-overlay'),

        turnTimerPill: document.getElementById('turn-timer-pill'),
        turnPlayerDisplay: document.getElementById('turn-player-display'),
        btnRollDice: document.getElementById('btn-roll-dice'),
        diceFace: document.getElementById('dice-face'),
        diceHint: document.getElementById('dice-hint'),
        lastActionText: document.getElementById('last-action-text'),
        modePillMini: document.getElementById('mode-pill-mini'),
        matchRoster: document.getElementById('match-roster'),

        lobbyOverlay: document.getElementById('lobby-overlay'),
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
    }

    _bindEvents() {
      global.addEventListener('resize', () => {
        this._resizeBoard();
        this._closeSeatPicker();
      });

      document.addEventListener('pointerdown', () => Audio.unlock(), { once: true, passive: true });
      document.addEventListener('keydown', () => Audio.unlock(), { once: true, passive: true });
      document.addEventListener('pointerdown', (e) => {
        if (this._openPickerSeatIdx !== null) {
          if (!e.target.closest('#seat-picker-portal') && !e.target.closest('.seat-picker-btn')) {
            this._closeSeatPicker();
          }
        }
      });
      if (this.dom.lobbyCard) {
        this.dom.lobbyCard.addEventListener('scroll', () => {
          if (this._openPickerSeatIdx === null) return;
          const delta = Math.abs(this.dom.lobbyCard.scrollTop - (this._pickerOpenScrollTop || 0));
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
      Net.on('hostChange', ({ isHost }) => {
        this._syncHostPermissionsUi();
        if (this.phase === 'lobby') {
          this._renderLobbyPeers(Net.getPlayersArray());
          this._renderLobbySeats(true);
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

      // Top bar & lobby controls
      this.dom.btnMute.addEventListener('click', () => {
        Audio.unlock();
        Audio.toggleMute();
        this._syncAudioUi();
      });

      this.dom.btnMusicToggle.addEventListener('click', () => {
        Audio.unlock();
        this.prefs.musicEnabled = !this.prefs.musicEnabled;
        Audio.setMusicEnabled(this.prefs.musicEnabled);
        this._savePrefs();
        this._syncAudioUi();
        if (this.phase === 'playing' && this.prefs.musicEnabled) Audio.startMusic();
      });

      this.dom.btnLobbyBack.addEventListener('click', () => {
        if (Net.transport !== 'solo' && !Net.isHost) {
          this.showToast('Only Host can return everyone to Lobby');
          return;
        }
        if (Net.transport !== 'solo' && Net.isHost) {
          Net.sendPacket({ kind: 'RETURN_LOBBY' });
        }
        this._enterLobby();
      });

      // Standalone WS room buttons (hidden on Free4Talk / GitHub Pages)
      const setWsBusy = (busy) => {
        this.dom.btnCreateRoom.disabled = busy;
        this.dom.btnJoinRoom.disabled = busy;
      };

      this.dom.btnCreateRoom.addEventListener('click', async () => {
        if (this.dom.btnCreateRoom.disabled) return;
        setWsBusy(true);
        try {
          const res = await Net.joinOrCreateRoom('');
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

      this.dom.btnLeaveRoom.addEventListener('click', () => Net.leaveRoom());

      // Lobby rule option pills (Host only)
      this.dom.optMaxPlayers.addEventListener('click', (e) => {
        const pill = e.target.closest('.choice-pill');
        if (pill && pill.dataset.players && Net.isHost) {
          this._setMaxPlayers(Number(pill.dataset.players));
        }
      });
      this.dom.btnPlayersMinus.addEventListener('click', () => {
        if (Net.isHost) this._setMaxPlayers(this.options.maxPlayers - 1);
      });
      this.dom.btnPlayersPlus.addEventListener('click', () => {
        if (Net.isHost) this._setMaxPlayers(this.options.maxPlayers + 1);
      });

      this.dom.optTeamMode.addEventListener('click', (e) => {
        const btn = e.target.closest('.choice-pill');
        if (!btn || !Net.isHost) return;
        this.options.teamMode = btn.dataset.teamMode === 'teams' ? 'teams' : 'ffa';
        if (this.options.teamMode === 'teams') {
          const active = this.seatAssignments.filter((s) => s.type !== 'empty');
          const distinctTeams = new Set(active.map((s) => s.team));
          if (active.length >= 2 && distinctTeams.size < 2) {
            active[active.length - 1].team = active[0].team === 'A' ? 'B' : 'A';
          }
        }
        this._syncOptionsUi();
        this._renderLobbySeats(true);
        this._broadcastLobbyConfig();
      });

      this.dom.optQuickStart.addEventListener('click', (e) => {
        const btn = e.target.closest('.choice-pill');
        if (!btn || !Net.isHost) return;
        this.options.quickStart = btn.dataset.quick === '1';
        this._syncOptionsUi();
        this._broadcastLobbyConfig();
      });

      this.dom.optTurnTimer.addEventListener('click', (e) => {
        const btn = e.target.closest('.choice-pill');
        if (!btn || !Net.isHost) return;
        this.options.turnTimeoutSec = Number(btn.dataset.sec) || 0;
        this._syncOptionsUi();
        this._broadcastLobbyConfig();
      });

      this.dom.btnStartMatch.addEventListener('click', () => {
        Audio.unlock();
        Audio.play('click');
        this.startMatchAsHost();
      });

      this.dom.btnPlayAgain.addEventListener('click', () => {
        Audio.unlock();
        this.startMatchAsHost();
      });

      this.dom.btnResultsLobby.addEventListener('click', () => {
        if (Net.transport !== 'solo' && Net.isHost) {
          Net.sendPacket({ kind: 'RETURN_LOBBY' });
        }
        this._enterLobby();
      });

      this.dom.btnOpenSlots.addEventListener('click', () => {
        if (!Net.isHost) return;
        this._userCustomizedSeats = true;
        const limit = this.options.maxPlayers;
        const meta = this._getMeta();
        const seatOrder = limit > 4 ? [0, 4, 2, 6, 1, 5, 3, 7] : [0, 2, 1, 3];
        const allowed = new Set(seatOrder.slice(0, limit));
        for (const s of this.seatAssignments) {
          if (s.type !== 'human' && (allowed.has(s.idx) || s.type === 'bot')) {
            s.type = 'open';
            s.playerId = null;
          }
        }
        this._renderLobbySeats(true);
        this._broadcastLobbyConfig();
        this.showToast('Unassigned slots opened for Guests to join');
      });

      this.dom.btnFillBots.addEventListener('click', () => {
        if (!Net.isHost) return;
        this._userCustomizedSeats = true;
        let changed = false;
        for (const s of this.seatAssignments) {
          if (s.type === 'open') {
            s.type = 'bot';
            s.playerId = null;
            changed = true;
          }
        }
        this._renderLobbySeats(true);
        this._broadcastLobbyConfig();
        this.showToast(changed ? 'Open slots filled with AI Bots' : 'No open slots to fill');
      });

      // Dice roll & Canvas token click/hover
      this.dom.btnRollDice.addEventListener('click', () => this.requestRoll());
      this.dom.canvas.addEventListener('pointerdown', (e) => this._onCanvasClick(e));
      this.dom.canvas.addEventListener('pointermove', (e) => this._onCanvasMove(e));
      this.dom.canvas.addEventListener('pointerleave', () => {
        this._hoverTokenIdx = null;
        this.dom.canvas.style.cursor = 'default';
      });

      global.addEventListener('keydown', (e) => {
        if (e.code === 'Escape' && this._openPickerSeatIdx !== null) {
          this._closeSeatPicker();
          return;
        }
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
        if (
          e.code === 'Space' &&
          this.phase === 'playing' &&
          this.state &&
          this.state.phase !== 'GAMEOVER'
        ) {
          e.preventDefault();
          this.requestRoll();
        } else if (e.code === 'KeyM') {
          Audio.unlock();
          Audio.toggleMute();
          this._syncAudioUi();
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
      this._renderLobbySeats(true);
    }

    // ==================== PROFILE OVERLAY & IFRAME HELPERS ====================
    _buildProfileNode(playerId, fallbackText, mini = false, nameWidth = null) {
      const wrap = document.createElement('span');
      wrap.className = 'profile-inline';
      if (playerId && Bridge.isOfficialFree4Talk && Net.transport === 'postmessage') {
        const av = Bridge.createProfileIframe('avatar', playerId, mini ? { width: '15px', height: '15px' } : { width: '18px', height: '18px' });
        av.className = mini ? 'f4t-avatar-mini' : 'f4t-avatar-frame';
        const nm = Bridge.createProfileIframe('name', playerId, {
          fontSize: mini ? '10px' : '11px',
          fontWeight: '700',
          color: '#f8fafc',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          width: nameWidth || (mini ? '48px' : '72px'),
          height: mini ? '13px' : '15px',
        });
        nm.className = mini ? 'f4t-name-mini' : 'f4t-name-frame';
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
      return wrap;
    }

    _getMeta() {
      const bType =
        this.phase !== 'lobby' && this.state
          ? this.state.boardType
          : this.options.maxPlayers > 4
            ? 'octagon8'
            : 'classic4';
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

    _getPlayerFallbackLabel(playerId) {
      if (playerId === Net.clientId) return 'You';
      const idx = Math.max(0, Net.getPlayersArray().findIndex((p) => p.clientId === playerId));
      return `Player ${idx + 1}`;
    }

    // Convert [0..15] board grid coordinate to real CSS pixel coordinates matching Canvas size
    _boardToOverlayCss(gx, gy) {
      return {
        x: (gx / BOARD_CELLS) * this._canvasCssW,
        y: (gy / BOARD_CELLS) * this._canvasCssH,
      };
    }

    _rebuildOverlayNodes() {
      const seats = this.state ? this.state.seats : this.seatAssignments;
      const overlaySig =
        (this.phase === 'playing' ? 'play' : 'idle') +
        '|' +
        (Bridge.isOfficialFree4Talk ? 'f4t' : 'std') +
        '|' +
        this.options.teamMode +
        '|' +
        Net.isHost +
        '|' +
        seats
          .map((s) => {
            const p = s.playerId ? Net.players.get(s.playerId) : null;
            const online = s.type !== 'human' || s.playerId === Net.clientId || Boolean(p && p.online);
            return `${s.idx}:${s.type}:${s.playerId || ''}:${s.team}:${online ? 1 : 0}`;
          })
          .join(',');

      if (this._lastOverlaySig === overlaySig) return;
      this._lastOverlaySig = overlaySig;

      this.dom.overlayLayer.innerHTML = '';
      this._yardBadgeEls.clear();
      this._followerEls.clear();

      if (this.phase !== 'playing') return;

      const meta = this._getMeta();
      const seatsCfg = meta.seatsCfg;

      for (const seat of seats) {
        if (seat.type === 'empty') continue;
        const cfg = seatsCfg[seat.idx];
        if (!cfg) continue;
        const pInfo = seat.playerId ? Net.players.get(seat.playerId) : null;
        const isOnline = seat.type !== 'human' || seat.playerId === Net.clientId || Boolean(pInfo && pInfo.online);
        const isOffline = seat.type === 'human' && !isOnline;

        // 1) Corner/Yard Profile Nameplate (positioned dynamically from Canvas yard coordinates)
        const badge = document.createElement('div');
        badge.className = 'yard-profile-badge' + (isOffline ? ' is-offline' : '');
        badge.style.borderColor = cfg.color;

        const dot = document.createElement('span');
        dot.className = 'color-dot';
        dot.style.background = cfg.color;
        badge.appendChild(dot);

        badge.appendChild(
          this._buildProfileNode(
            seat.type === 'human' ? seat.playerId : null,
            this._getSeatDisplayLabel(seat),
            true
          )
        );

        if (this.options.teamMode === 'teams') {
          const tTag = document.createElement('span');
          tTag.className = `yard-team-tag ${teamClass(seat.team)}`;
          tTag.textContent = `T${seat.team}`;
          badge.appendChild(tTag);
        }

        if (isOffline) {
          const off = document.createElement('span');
          off.className = 'offline-tag';
          off.textContent = 'OFFLINE';
          badge.appendChild(off);
        }

        this.dom.overlayLayer.appendChild(badge);
        this._yardBadgeEls.set(seat.idx, badge);

        // 2) Live Token-Follower Profile Overlay (follows active moving character in CSS pixel coordinates)
        if (seat.type === 'human') {
          const follower = document.createElement('div');
          follower.className = 'token-follower-badge';
          follower.style.borderColor = cfg.color;
          follower.appendChild(
            this._buildProfileNode(seat.playerId, this._getPlayerFallbackLabel(seat.playerId), true)
          );
          this.dom.overlayLayer.appendChild(follower);
          this._followerEls.set(seat.idx, follower);
        }
      }
    }

    _syncOverlayPositions(nowTs) {
      if (this.phase !== 'playing' || !this.state) return;
      this._rebuildOverlayNodes();

      const meta = this._getMeta();
      const seatsCfg = meta.seatsCfg;
      // Scale yard badge softly on tight mobile screens or 8-player boards
      const baseScale = this._canvasCssW / 540;
      const scale = Math.max(0.66, Math.min(1.05, meta.maxSeats > 4 ? baseScale * 0.86 : baseScale));

      for (const seat of this.state.seats) {
        if (seat.type === 'empty') continue;
        const cfg = seatsCfg[seat.idx];
        if (!cfg) continue;
        const badge = this._yardBadgeEls.get(seat.idx);
        if (badge) {
          badge.classList.toggle('active-turn', this.state.turnSeat === seat.idx && this.state.phase !== 'GAMEOVER');
          const pos = this._boardToOverlayCss(cfg.nameAnchor[0], cfg.nameAnchor[1]);
          const halfW = Math.max(36, (badge.offsetWidth * scale) * 0.5 + 4);
          const halfH = Math.max(12, (badge.offsetHeight * scale) * 0.5 + 4);
          const clampedX = Math.max(halfW, Math.min(this._canvasCssW - halfW, pos.x));
          const clampedY = Math.max(halfH, Math.min(this._canvasCssH - halfH, pos.y));
          badge.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
        }

        // Sync Token-Follower Profile iframe right above the player's currently moving or lead board token
        const follower = this._followerEls.get(seat.idx);
        if (follower) {
          const targetToken = this._pickFollowerToken(seat, nowTs);
          if (!targetToken) {
            follower.style.display = 'none';
          } else {
            follower.style.display = 'inline-flex';
            const fScale = scale * 0.92;
            const vis = this._getTokenVisualGridPos(seat.idx, targetToken.idx, nowTs);
            const cssPos = this._boardToOverlayCss(vis.gx, vis.gy - 0.52);
            const fHalfW = Math.max(24, (follower.offsetWidth * fScale) * 0.5 + 4);
            const fHeight = Math.max(16, follower.offsetHeight * fScale + 4);
            const fx = Math.max(fHalfW, Math.min(this._canvasCssW - fHalfW, cssPos.x));
            const fy = Math.max(fHeight, Math.min(this._canvasCssH - 4, cssPos.y));
            follower.style.transform = `translate3d(${fx.toFixed(1)}px, ${fy.toFixed(1)}px, 0) translate(-50%, -100%) scale(${fScale.toFixed(3)})`;
          }
        }
      }
    }

    _pickFollowerToken(seat, nowTs) {
      const finishProg = this._getMeta().finishProg;
      for (const t of seat.tokens) {
        if (this.tokenAnims.has(`${seat.idx}_${t.idx}`)) return t;
      }
      let best = null;
      for (const t of seat.tokens) {
        if (t.progress >= 0 && t.progress < finishProg) {
          if (!best || t.progress > best.progress) best = t;
        }
      }
      return best;
    }

    // ==================== LOBBY & NETWORK SYNC ====================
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
      this._renderLobbySeats(true);
      if (broadcast) this._broadcastLobbyConfig();
    }

    _onPlayersUpdated(players) {
      if (Net.isHost) {
        this._reconcileSeatsWithPlayers(players);
        this._broadcastLobbyConfig();
      }
      this._renderLobbyPeers(players);
      this._renderLobbySeats(false);
      if (this.phase === 'playing') {
        this._renderMatchRoster();
        this._rebuildOverlayNodes();
      }
    }

    _autoAssignSeats(players) {
      const onlineHumans = players.filter((p) => p.online);
      if (onlineHumans.length > this.options.maxPlayers) {
        this.options.maxPlayers = Math.min(8, onlineHumans.length);
      }

      const maxP = Math.max(2, Math.min(8, Number(this.options.maxPlayers) || 4));
      const boardType = maxP > 4 ? 'octagon8' : 'classic4';
      const meta = Core.getBoardMeta(boardType);
      const seatOrder = maxP > 4 ? [0, 4, 2, 6, 1, 5, 3, 7] : [0, 2, 1, 3];

      this.seatAssignments = meta.seatsCfg.map((cfg) => ({
        idx: cfg.idx,
        type: 'empty',
        playerId: null,
        team: cfg.defaultTeam,
      }));

      // Assign online human participants to balanced opposing seats
      const activeIndices = seatOrder.slice(0, maxP);
      onlineHumans.slice(0, maxP).forEach((p, i) => {
        const sIdx = activeIndices[i];
        this.seatAssignments[sIdx].type = 'human';
        this.seatAssignments[sIdx].playerId = p.clientId;
      });

      // Solo defaults remaining active slots to AI Bots; multiplayer opens them for Guests to join
      const isMulti = Net.transport !== 'solo' && players.length > 1;
      for (const sIdx of activeIndices) {
        if (this.seatAssignments[sIdx].type === 'empty') {
          this.seatAssignments[sIdx].type = isMulti ? 'open' : 'bot';
        }
      }

      // Guarantee balanced alternating teams (A/B) across any chosen player count (2..8)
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

      // Ensure seatAssignments array matches active board size (4 vs 8)
      const targetLen = this.options.maxPlayers > 4 ? 8 : 4;
      if (this.seatAssignments.length !== targetLen) {
        this._autoAssignSeats(players);
        return;
      }

      // Reopen seats whose assigned participant left the room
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

    _renderLobbyPeers(players) {
      const sig =
        (Bridge.isOfficialFree4Talk ? 'f4t' : 'std') +
        '|' +
        Net.isHost +
        '|' +
        players.map((p) => `${p.clientId}:${p.role}:${p.online}`).join(',');
      if (this._lastLobbyPeersSig === sig) return;
      this._lastLobbyPeersSig = sig;

      this.dom.lobbyPeers.innerHTML = '';
      for (const p of players) {
        const chip = document.createElement('span');
        chip.className = 'peer-chip' + (p.online ? '' : ' offline');

        const dot = document.createElement('span');
        dot.className = p.online ? 'dot-online' : 'dot-offline';
        chip.appendChild(dot);

        chip.appendChild(this._buildProfileNode(p.clientId, this._getPlayerFallbackLabel(p.clientId), false));

        if (p.clientId === Net.ownerId) {
          const star = document.createElement('span');
          star.textContent = '★';
          chip.appendChild(star);
        }

        if (!p.online) {
          const off = document.createElement('span');
          off.className = 'offline-tag';
          off.textContent = 'OFFLINE';
          chip.appendChild(off);
        }

        this.dom.lobbyPeers.appendChild(chip);
      }
    }

    _renderLobbySeats(force = false) {
      const players = Net.getPlayersArray();
      const meta = this._getMeta();
      const seatsCfg = meta.seatsCfg;
      const sig =
        (force ? Math.random() : '') +
        (Bridge.isOfficialFree4Talk ? 'f4t' : 'std') +
        '|' +
        Net.isHost +
        '|' +
        Net.clientId +
        '|' +
        this.options.maxPlayers +
        '|' +
        this.options.teamMode +
        '|' +
        players.map((p) => `${p.clientId}:${p.online}`).join(',') +
        '|' +
        this.seatAssignments.map((s) => `${s.idx}:${s.type}:${s.playerId || ''}:${s.team}`).join(',');
      if (!force && this._lastLobbySeatsSig === sig) return;
      this._lastLobbySeatsSig = sig;

      this.dom.seatGrid.classList.toggle('seats-wide', seatsCfg.length > 4);
      this.dom.seatGrid.innerHTML = '';
      for (const cfg of seatsCfg) {
        const seat = this.seatAssignments[cfg.idx] || { idx: cfg.idx, type: 'empty', playerId: null, team: cfg.defaultTeam };
        const card = document.createElement('div');
        card.className = 'seat-card' + (seat.type === 'open' ? ' is-open-seat' : '');
        card.style.borderColor = seat.type === 'empty' ? 'rgba(255,255,255,0.09)' : cfg.color;

        const top = document.createElement('div');
        top.className = 'seat-card-top';
        const title = document.createElement('span');
        title.className = 'seat-color-label';
        title.innerHTML = `<span class="color-dot" style="background:${cfg.color}"></span><span>${cfg.label}</span>`;
        top.appendChild(title);

        if (this.options.teamMode === 'teams') {
          const teamBtn = document.createElement('button');
          teamBtn.type = 'button';
          teamBtn.className = `mini-btn team-toggle-btn ${teamClass(seat.team)}`;
          teamBtn.textContent = `Team ${seat.team}`;
          teamBtn.disabled = !Net.isHost;
          teamBtn.addEventListener('click', () => {
            if (!Net.isHost) return;
            this._userCustomizedSeats = true;
            const cycle = seatsCfg.length > 4 ? ['A', 'B', 'C', 'D'] : ['A', 'B'];
            seat.team = cycle[(cycle.indexOf(seat.team) + 1) % cycle.length];
            this._renderLobbySeats(true);
            this._broadcastLobbyConfig();
          });
          top.appendChild(teamBtn);
        } else if (seat.type === 'open') {
          const pill = document.createElement('span');
          pill.className = 'seat-status-pill seat-status-open';
          pill.textContent = 'OPEN';
          top.appendChild(pill);
        } else if (seat.type === 'empty') {
          const pill = document.createElement('span');
          pill.className = 'seat-status-pill seat-status-closed';
          pill.textContent = 'CLOSED';
          top.appendChild(pill);
        }
        card.appendChild(top);

        // Seat Position Picker (Host) OR Status/Join (Guest)
        const controls = document.createElement('div');
        controls.className = 'seat-controls';
        if (Net.isHost) {
          const pickerBtn = document.createElement('button');
          pickerBtn.type = 'button';
          pickerBtn.className = 'seat-picker-btn';
          pickerBtn.setAttribute('aria-label', `${cfg.label} Seat Assignment`);
          pickerBtn.setAttribute('aria-haspopup', 'listbox');

          const btnLabel = document.createElement('span');
          btnLabel.className = 'seat-picker-btn-label';
          if (seat.type === 'human' && seat.playerId) {
            btnLabel.appendChild(
              this._buildProfileNode(seat.playerId, this._getPlayerFallbackLabel(seat.playerId), false, '84px')
            );
          } else if (seat.type === 'open') {
            btnLabel.textContent = '🔓 Open for Join';
          } else if (seat.type === 'bot') {
            btnLabel.textContent = '🤖 AI Bot';
          } else {
            btnLabel.textContent = '🔒 Closed';
          }
          pickerBtn.appendChild(btnLabel);

          const caret = document.createElement('span');
          caret.className = 'seat-picker-caret';
          caret.textContent = '▾';
          pickerBtn.appendChild(caret);

          pickerBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (this._openPickerSeatIdx === cfg.idx && !this.dom.seatPickerPortal.classList.contains('hidden')) {
              this._closeSeatPicker();
            } else {
              this._openSeatPicker(cfg.idx, pickerBtn);
            }
          });
          controls.appendChild(pickerBtn);
        }
        card.appendChild(controls);

        // Live Profile Preview + Guest Join/Leave Actions
        const pObj = seat.playerId ? Net.players.get(seat.playerId) : null;
        const showOfflineBadge = seat.type === 'human' && pObj && !pObj.online;
        if (!Net.isHost || showOfflineBadge) {
          const prev = document.createElement('div');
          prev.className = 'seat-preview';
          const prevLeft = document.createElement('div');
          prevLeft.className = 'seat-preview-left';
          prevLeft.appendChild(
            this._buildProfileNode(
              seat.type === 'human' ? seat.playerId : null,
              this._getSeatDisplayLabel(seat),
              false
            )
          );
          if (showOfflineBadge) {
            const off = document.createElement('span');
            off.className = 'offline-tag';
            off.textContent = 'OFFLINE';
            prevLeft.appendChild(off);
          }
          prev.appendChild(prevLeft);

          if (!Net.isHost) {
            if (seat.type === 'open') {
              const joinBtn = document.createElement('button');
              joinBtn.type = 'button';
              joinBtn.className = 'mini-btn seat-join-btn';
              joinBtn.textContent = 'Join Seat';
              joinBtn.addEventListener('click', () => this.requestSeatClaim(cfg.idx));
              prev.appendChild(joinBtn);
            } else if (seat.type === 'human' && seat.playerId === Net.clientId) {
              const leaveBtn = document.createElement('button');
              leaveBtn.type = 'button';
              leaveBtn.className = 'mini-btn seat-leave-btn';
              leaveBtn.textContent = 'Leave Seat';
              leaveBtn.addEventListener('click', () => this.requestSeatLeave(cfg.idx));
              prev.appendChild(leaveBtn);
            }
          }

          card.appendChild(prev);
        }
        this.dom.seatGrid.appendChild(card);
      }
    }

    _closeSeatPicker() {
      this._openPickerSeatIdx = null;
      if (this.dom.seatPickerPortal) {
        this.dom.seatPickerPortal.classList.add('hidden');
        this.dom.seatPickerPortal.innerHTML = '';
      }
    }

    _openSeatPicker(seatIdx, anchorBtn) {
      if (!Net.isHost) return;
      const portal = this.dom.seatPickerPortal;
      const seat = this.seatAssignments[seatIdx];
      if (!portal || !seat) return;

      const meta = this._getMeta();
      const cfg = meta.seatsCfg[seatIdx] || { label: 'Player', color: '#60a5fa' };
      this._openPickerSeatIdx = seatIdx;
      this._pickerOpenedAt = performance.now();
      this._pickerOpenScrollTop = this.dom.lobbyCard ? this.dom.lobbyCard.scrollTop : 0;
      portal.innerHTML = '';

      const head = document.createElement('div');
      head.className = 'seat-picker-head';
      const title = document.createElement('span');
      title.className = 'seat-picker-title';
      title.innerHTML = `<span class="color-dot" style="background:${cfg.color}"></span><span>${cfg.label} Seat</span>`;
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

      const addOpt = (labelNodeOrText, isActive, onPick) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.role = 'option';
        item.className = 'seat-picker-item' + (isActive ? ' active' : '');
        const left = document.createElement('span');
        left.className = 'seat-picker-item-left';
        if (typeof labelNodeOrText === 'string') {
          left.textContent = labelNodeOrText;
        } else {
          left.appendChild(labelNodeOrText);
        }
        item.appendChild(left);
        if (isActive) {
          const check = document.createElement('span');
          check.textContent = '✓';
          item.appendChild(check);
        }
        item.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this._closeSeatPicker();
          onPick();
        });
        body.appendChild(item);
      };

      addOpt('🔓 Open for Join', seat.type === 'open', () => this._assignSeatOption(seatIdx, 'open', null));
      addOpt('🤖 AI Bot', seat.type === 'bot', () => this._assignSeatOption(seatIdx, 'bot', null));
      addOpt('🔒 Closed', seat.type === 'empty', () => this._assignSeatOption(seatIdx, 'empty', null));

      const players = Net.getPlayersArray();
      if (players.length > 0) {
        const sep = document.createElement('div');
        sep.className = 'seat-picker-sep';
        sep.textContent = 'Room Participants';
        body.appendChild(sep);

        for (const p of players) {
          const wrap = document.createElement('span');
          wrap.className = 'seat-picker-item-left';
          const dot = document.createElement('span');
          dot.className = p.online ? 'dot-online' : 'dot-offline';
          wrap.appendChild(dot);
          wrap.appendChild(
            this._buildProfileNode(p.clientId, this._getPlayerFallbackLabel(p.clientId), false, '118px')
          );
          if (p.clientId === Net.ownerId) {
            const star = document.createElement('span');
            star.textContent = '★';
            wrap.appendChild(star);
          }
          if (!p.online) {
            const off = document.createElement('span');
            off.className = 'offline-tag';
            off.textContent = 'OFFLINE';
            wrap.appendChild(off);
          }
          addOpt(
            wrap,
            seat.type === 'human' && seat.playerId === p.clientId,
            () => this._assignSeatOption(seatIdx, 'human', p.clientId)
          );
        }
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
      this._renderLobbySeats(true);
      this._broadcastLobbyConfig();
    }

    requestSeatClaim(seatIdx) {
      if (this.phase !== 'lobby') return;
      const seat = this.seatAssignments[seatIdx];
      if (!seat || seat.type !== 'open') return;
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

    _enterLobby() {
      this._closeSeatPicker();
      this._clearAllTimers();
      this.state = null;
      this.turnDeadlineTs = 0;
      this.phase = 'lobby';
      this.isRolling = false;
      this.dom.btnRollDice.classList.remove('rolling');
      this.tokenAnims.clear();
      Audio.stopMusic();
      this.dom.resultsOverlay.classList.add('hidden');
      this.dom.lobbyOverlay.classList.remove('hidden');
      this._rebuildOverlayNodes();
      this._syncHostPermissionsUi();
      this._renderLobbyPeers(Net.getPlayersArray());
      this._renderLobbySeats(true);
    }

    _beginMatch(state, seats, options) {
      this._closeSeatPicker();
      this._clearAllTimers();
      if (options) Object.assign(this.options, options);
      if (Array.isArray(seats)) this.seatAssignments = seats.map((s) => ({ ...s }));
      this.state = state;
      this.phase = 'playing';
      this.isRolling = false;
      this.dom.btnRollDice.classList.remove('rolling');
      this.tokenAnims.clear();
      this.particles = [];

      this.dom.lobbyOverlay.classList.add('hidden');
      this.dom.resultsOverlay.classList.add('hidden');
      this._syncOptionsUi();
      this._syncHostPermissionsUi();
      this._resizeBoard();
      this._onMatchStateRefreshed();

      if (this.prefs.musicEnabled) Audio.startMusic();
      Audio.play('turn');
      this._resetTurnDeadline();
      this._maybeScheduleTurnAutomation();
    }

    _handleNetPacket(msg, from) {
      if (!msg || typeof msg !== 'object') return;

      if (msg.kind === 'LOBBY_CONFIG' && !Net.isHost) {
        if (msg.options) Object.assign(this.options, msg.options);
        if (Array.isArray(msg.seats)) this.seatAssignments = msg.seats.map((s) => ({ ...s }));
        if (msg.hostPhase === 'lobby' && this.phase !== 'lobby') {
          this._enterLobby();
        } else {
          this._syncOptionsUi();
          this._renderLobbySeats(true);
        }
        return;
      }

      if (msg.kind === 'REQ_SEAT_CLAIM' && Net.isHost && this.phase === 'lobby') {
        const seat = this.seatAssignments[msg.seatIdx];
        if (seat && seat.type === 'open' && from) {
          this._assignSeatOption(seat.idx, 'human', from);
        }
        return;
      }

      if (msg.kind === 'REQ_SEAT_LEAVE' && Net.isHost && this.phase === 'lobby') {
        const seat = this.seatAssignments[msg.seatIdx];
        if (seat && seat.type === 'human' && seat.playerId === from) {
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
        if (Array.isArray(msg.seats)) this.seatAssignments = msg.seats.map((s) => ({ ...s }));
        this.state = msg.state;
        if (this.phase !== 'playing') {
          this._beginMatch(this.state, this.seatAssignments, this.options);
          if (this.state.phase === 'GAMEOVER') this._showResultsModal();
        } else {
          this._onMatchStateRefreshed();
          if (this.state.phase === 'GAMEOVER') this._showResultsModal();
        }
        if (msg.toast) this.showToast(msg.toast);
        return;
      }

      // Host authoritative execution of Guest action requests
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
        this.state = msg.state;
        this._animateDiceThenRefresh(msg.dice);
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

    requestRoll() {
      if (!this._isMyTurn() || this.state.phase !== 'ROLL' || this.isRolling) return;
      const now = performance.now();
      if (!Net.isHost && Net.transport !== 'solo' && this._lastNetReqAt && now - this._lastNetReqAt < 650) return;
      this._lastNetReqAt = now;
      Audio.unlock();
      if (Net.isHost || Net.transport === 'solo') {
        this._executeHostRoll(this.state.turnSeat);
      } else {
        Net.sendPacket({ kind: 'REQ_ROLL', seatIdx: this.state.turnSeat }, Net.ownerId, 'TCP');
      }
    }

    requestTokenMove(tokenIdx) {
      if (!this._isMyTurn() || this.state.phase !== 'MOVE' || this.isRolling) return;
      const now = performance.now();
      if (!Net.isHost && Net.transport !== 'solo' && this._lastNetReqAt && now - this._lastNetReqAt < 500) return;
      this._lastNetReqAt = now;
      Audio.unlock();
      if (Net.isHost || Net.transport === 'solo') {
        this._executeHostMove(this.state.turnSeat, tokenIdx);
      } else {
        Net.sendPacket({ kind: 'REQ_MOVE', seatIdx: this.state.turnSeat, tokenIdx }, Net.ownerId, 'TCP');
      }
    }

    _executeHostRoll(seatIdx) {
      if (!this.state || this.state.phase !== 'ROLL' || this.state.turnSeat !== seatIdx) return;
      const dice = 1 + Math.floor(Math.random() * 6);
      const res = Core.applyDiceRoll(this.state, seatIdx, dice);
      if (!res.ok) return;

      if (Net.transport !== 'solo') {
        Net.sendPacket({ kind: 'DICE_ROLL', dice, state: this.state });
      }
      this._animateDiceThenRefresh(dice, () => {
        if (!this.state) return;
        // Auto-play single legal move for speedy flow when desired or Bot turn
        if (this.state.phase === 'MOVE') {
          const seat = this.state.seats[seatIdx];
          if (seat.type === 'bot') {
            this._scheduleBotAction(420);
          } else if (res.legalMoves.length === 1) {
            this._scheduleAutoSingleMove(seatIdx, res.legalMoves[0].tokenIdx, 260);
          } else {
            this._resetTurnDeadline();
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
        winner: res.winner,
        state: this.state,
      };
      if (Net.transport !== 'solo') {
        Net.sendPacket(payload);
      }
      this._playMoveAnimationAndAdvance(payload);
    }

    _applyRemoteTokenMove(msg) {
      if (this._diceTimer) {
        global.clearInterval(this._diceTimer);
        this._diceTimer = null;
      }
      this.isRolling = false;
      this.dom.btnRollDice.classList.remove('rolling');
      this.state = msg.state;
      if (this.state && this.state.dice) {
        this.diceAnimVal = this.state.dice;
        this.dom.diceFace.setAttribute('data-val', String(this.state.dice));
      }
      this._onMatchStateRefreshed();
      this._playMoveAnimationAndAdvance(msg);
    }

    _animateDiceThenRefresh(finalVal, onDone) {
      if (this._diceTimer) {
        global.clearInterval(this._diceTimer);
        this._diceTimer = null;
      }
      this.isRolling = true;
      this.dom.btnRollDice.classList.add('rolling');
      Audio.play('dice');
      let ticks = 0;
      this._diceTimer = global.setInterval(() => {
        if (this.phase !== 'playing') {
          global.clearInterval(this._diceTimer);
          this._diceTimer = null;
          this.isRolling = false;
          this.dom.btnRollDice.classList.remove('rolling');
          return;
        }
        this.diceAnimVal = 1 + Math.floor(Math.random() * 6);
        this.dom.diceFace.setAttribute('data-val', String(this.diceAnimVal));
        ticks++;
        if (ticks >= 5) {
          global.clearInterval(this._diceTimer);
          this._diceTimer = null;
          this.isRolling = false;
          this.dom.btnRollDice.classList.remove('rolling');
          this.diceAnimVal = finalVal;
          this.dom.diceFace.setAttribute('data-val', String(finalVal));
          this._onMatchStateRefreshed();
          if (onDone) onDone();
        }
      }, 65);
    }

    _playMoveAnimationAndAdvance(info) {
      const steps = info.fromProg < 0 ? 1 : Math.max(1, info.toProg - info.fromProg);
      const durationMs = info.fromProg < 0 ? 280 : Math.min(720, steps * 95);
      const animKey = `${info.seatIdx}_${info.tokenIdx}`;
      this.tokenAnims.set(animKey, {
        fromProg: info.fromProg,
        toProg: info.toProg,
        startTs: performance.now(),
        durationMs,
        lastStepShown: 0,
      });

      Audio.play(info.fromProg < 0 ? 'unlock' : 'step');

      const tid = global.setTimeout(() => {
        this._moveTimers.delete(tid);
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
        }

        this._onMatchStateRefreshed();

        if (this.state && this.state.phase === 'GAMEOVER') {
          this._showResultsModal();
        } else {
          this._resetTurnDeadline();
          this._maybeScheduleTurnAutomation();
        }
      }, durationMs + 30);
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
      if (this._diceTimer) {
        global.clearInterval(this._diceTimer);
        this._diceTimer = null;
      }
      for (const tid of this._moveTimers) {
        global.clearTimeout(tid);
      }
      this._moveTimers.clear();
    }

    _scheduleBotAction(delayMs = 520) {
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

    _scheduleAutoSingleMove(seatIdx, tokenIdx, delayMs = 260) {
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
        this._scheduleBotAction(520);
      }
    }

    _resetTurnDeadline() {
      if (!this.options.turnTimeoutSec || this.phase !== 'playing' || !this.state || this.state.phase === 'GAMEOVER') {
        this.turnDeadlineTs = 0;
        return;
      }
      this.turnDeadlineTs = Date.now() + this.options.turnTimeoutSec * 1000;
    }

    _checkTurnTimerTimeout() {
      if (!this.turnDeadlineTs || this.phase !== 'playing' || !this.state || this.state.phase === 'GAMEOVER') {
        this.dom.turnTimerPill.classList.add('hidden');
        return;
      }
      const remMs = this.turnDeadlineTs - Date.now();
      const remSec = Math.max(0, Math.ceil(remMs / 1000));
      this.dom.turnTimerPill.classList.remove('hidden');
      this.dom.turnTimerPill.textContent = `${remSec}s`;
      this.dom.turnTimerPill.classList.toggle('urgent', remSec <= 5);

      if (remMs <= 0 && Net.isHost && !this.isRolling && this.tokenAnims.size === 0) {
        const seat = this.state.seats[this.state.turnSeat];
        this.turnDeadlineTs = 0;
        if (seat && seat.type === 'human') {
          if (seat.playerId) Net.flagMissedTurn(seat.playerId);
          if (this.state.phase === 'ROLL') {
            this._executeHostRoll(seat.idx);
          } else if (this.state.phase === 'MOVE') {
            const tok = Core.chooseBotMove(this.state, seat.idx, this.state.dice);
            if (tok !== null) this._executeHostMove(seat.idx, tok);
          }
        }
      }
    }

    // ==================== SIDE PANEL & MODALS ====================
    _onMatchStateRefreshed() {
      if (!this.state) return;
      const meta = this._getMeta();
      const seat = this.state.seats[this.state.turnSeat];
      const cfg = meta.seatsCfg[this.state.turnSeat];
      const myTurn = this._isMyTurn();
      document.documentElement.style.setProperty('--turn-color', cfg.color);

      this.dom.btnRollDice.disabled = !(myTurn && this.state.phase === 'ROLL' && !this.isRolling);
      this.dom.btnRollDice.classList.toggle('can-roll', myTurn && this.state.phase === 'ROLL' && !this.isRolling);
      this.dom.diceFace.setAttribute('data-val', String(this.state.dice || this.diceAnimVal || 6));

      this.dom.diceHint.textContent =
        this.state.phase === 'GAMEOVER'
          ? 'Match Complete!'
          : myTurn
            ? this.state.phase === 'ROLL'
              ? 'YOUR TURN — Roll Dice!'
              : 'YOUR TURN — Tap a glowing token!'
            : `${cfg.label}'s Turn`;
      this.dom.lastActionText.textContent = this.state.lastActionText || '';

      const turnSig = `${seat.idx}:${seat.type}:${seat.playerId || ''}:${Bridge.isOfficialFree4Talk}`;
      if (this._lastTurnSig !== turnSig) {
        this._lastTurnSig = turnSig;
        this.dom.turnPlayerDisplay.innerHTML = '';
        const dot = document.createElement('span');
        dot.className = 'color-dot';
        dot.style.background = cfg.color;
        this.dom.turnPlayerDisplay.appendChild(dot);
        this.dom.turnPlayerDisplay.appendChild(
          this._buildProfileNode(seat.type === 'human' ? seat.playerId : null, this._getSeatDisplayLabel(seat), false)
        );
      }

      this._renderMatchRoster();
      this._rebuildOverlayNodes();
    }

    _renderMatchRoster() {
      if (!this.state) return;
      const meta = this._getMeta();
      const finishProg = meta.finishProg;
      const sig =
        (Bridge.isOfficialFree4Talk ? 'f4t' : 'std') +
        '|' +
        meta.boardType +
        '|' +
        this.state.turnSeat +
        '|' +
        this.options.teamMode +
        '|' +
        Net.isHost +
        '|' +
        this.state.seats
          .map((s) => {
            const p = s.playerId ? Net.players.get(s.playerId) : null;
            const online = s.type !== 'human' || s.playerId === Net.clientId || Boolean(p && p.online);
            const home = s.tokens.filter((t) => t.progress === finishProg).length;
            return `${s.idx}:${s.type}:${s.playerId || ''}:${s.team}:${home}:${online ? 1 : 0}`;
          })
          .join(',');
      if (this._lastRosterSig === sig) return;
      this._lastRosterSig = sig;

      this.dom.matchRoster.innerHTML = '';
      for (const s of this.state.seats) {
        if (s.type === 'empty') continue;
        const cfg = meta.seatsCfg[s.idx];
        const pInfo = s.playerId ? Net.players.get(s.playerId) : null;
        const isOnline = s.type !== 'human' || s.playerId === Net.clientId || Boolean(pInfo && pInfo.online);
        const isOffline = s.type === 'human' && !isOnline;
        const homeCount = s.tokens.filter((t) => t.progress === finishProg).length;

        const row = document.createElement('div');
        row.className = 'roster-row' + (this.state.turnSeat === s.idx ? ' active-turn' : '');

        const left = document.createElement('div');
        left.className = 'roster-row-left';
        const dot = document.createElement('span');
        dot.className = 'color-dot';
        dot.style.background = cfg.color;
        left.appendChild(dot);
        left.appendChild(
          this._buildProfileNode(s.type === 'human' ? s.playerId : null, this._getSeatDisplayLabel(s), true)
        );
        if (this.options.teamMode === 'teams') {
          const tt = document.createElement('span');
          tt.className = `yard-team-tag ${teamClass(s.team)}`;
          tt.textContent = `T${s.team}`;
          left.appendChild(tt);
        }
        if (isOffline) {
          const off = document.createElement('span');
          off.className = 'offline-tag';
          off.textContent = 'OFFLINE';
          left.appendChild(off);
        }

        const right = document.createElement('div');
        right.className = 'roster-row-right';
        const pips = document.createElement('span');
        pips.className = 'home-pips';
        pips.setAttribute('aria-hidden', 'true');
        for (let pi = 0; pi < 4; pi++) {
          const pip = document.createElement('span');
          pip.className = 'home-pip' + (pi < homeCount ? ' filled' : '');
          if (pi < homeCount) {
            pip.style.background = cfg.color;
            pip.style.color = cfg.color;
          }
          pips.appendChild(pip);
        }
        right.appendChild(pips);

        const homePill = document.createElement('span');
        homePill.className = 'home-score-pill';
        homePill.textContent = `${homeCount}/4`;
        right.appendChild(homePill);

        row.appendChild(left);
        row.appendChild(right);
        this.dom.matchRoster.appendChild(row);
      }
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
        left.appendChild(
          this._buildProfileNode(st.type === 'human' ? st.playerId : null, this._getSeatDisplayLabel(seatObj), false)
        );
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

    // ==================== BOARD INTERACTION & CANVAS RENDERING ====================
    _resizeBoard() {
      const rect = this.dom.boardWrap.getBoundingClientRect();
      const size = Math.max(240, Math.floor(Math.min(rect.width, rect.height) - 4));
      this._canvasCssW = size;
      this._canvasCssH = size;
      this._dpr = Math.min(2, global.devicePixelRatio || 1);

      this.dom.boardStage.style.width = `${size}px`;
      this.dom.boardStage.style.height = `${size}px`;
      this.dom.canvas.style.width = `${size}px`;
      this.dom.canvas.style.height = `${size}px`;
      this.dom.canvas.width = Math.round(size * this._dpr);
      this.dom.canvas.height = Math.round(size * this._dpr);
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
            gy: p0[1] + (p1[1] - p0[1]) * ease - Math.sin(Math.PI * t) * 0.6,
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
        if (s0 > anim.lastStepShown) {
          anim.lastStepShown = s0;
          Audio.play('step');
        }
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
        [-0.2, -0.18],
        [0.2, -0.18],
        [-0.2, 0.2],
        [0.2, 0.2],
        [0, -0.25],
        [0, 0.25],
      ];
      const off = offsets[myIndex % offsets.length];
      return { gx: base[0] + off[0], gy: base[1] + off[1], lift: 0 };
    }

    _pickCanvasLegalToken(ev) {
      if (!this._isMyTurn() || !this.state || this.state.phase !== 'MOVE' || this.isRolling) return null;
      const rect = this.dom.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const gx = ((ev.clientX - rect.left) / rect.width) * BOARD_CELLS;
      const gy = ((ev.clientY - rect.top) / rect.height) * BOARD_CELLS;

      const seat = this.state.seats[this.state.turnSeat];
      const legal = Core.getLegalMoves(this.state, seat.idx, this.state.dice);
      const now = performance.now();
      let bestToken = null;
      let bestDist = 0.85;

      for (const m of legal) {
        const pos = this._getTokenVisualGridPos(seat.idx, m.tokenIdx, now);
        const d = Math.hypot(pos.gx - gx, pos.gy - gy);
        if (d < bestDist) {
          bestDist = d;
          bestToken = m.tokenIdx;
        }
      }
      return bestToken;
    }

    _onCanvasMove(ev) {
      this._hoverTokenIdx = this._pickCanvasLegalToken(ev);
      this.dom.canvas.style.cursor = this._hoverTokenIdx !== null ? 'pointer' : 'default';
    }

    _onCanvasClick(ev) {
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

        for (let i = this.particles.length - 1; i >= 0; i--) {
          const p = this.particles[i];
          p.gx += p.vx * dt;
          p.gy += p.vy * dt;
          p.life -= dt;
          if (p.life <= 0) this.particles.splice(i, 1);
        }

        if (this.phase === 'playing') {
          this._checkTurnTimerTimeout();
          this._syncOverlayPositions(nowTs);
        }

        this._renderCanvas(nowTs);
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
      if (meta.boardType === 'octagon8') {
        this._renderOctagonBoard(ctx, w, h, cell, meta);
      } else {
        this._renderClassicBoard(ctx, w, h, cell, meta);
      }

      // Active Match Tokens & Move Destination Beacons (shared renderer for Classic 4P & Ring 8P)
      if (this.state) {
        const seatsCfg = meta.seatsCfg;
        const isMyMove = this._isMyTurn() && this.state.phase === 'MOVE' && !this.isRolling;
        const legalMoves = isMyMove ? Core.getLegalMoves(this.state, this.state.turnSeat, this.state.dice) : [];
        const legalIds = new Set(legalMoves.map((m) => `${this.state.turnSeat}_${m.tokenIdx}`));
        const scaleMult = meta.maxSeats > 4 ? 0.78 : 1;

        // Draw animated destination landing preview rings for human legal moves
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
            const destR = cell * (hovered ? 0.36 : 0.3) * scaleMult * (1 + pulse * 0.07);
            ctx.save();
            ctx.strokeStyle = ringCol;
            ctx.lineWidth = Math.max(2, cell * (hovered ? 0.085 : 0.058));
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

        const teamRingColors = { A: '#fca5a5', B: '#7dd3fc', C: '#86efac', D: '#d8b4fe' };

        for (const item of drawOrder) {
          const { seat, token, movable } = item;
          const cfg = seatsCfg[seat.idx];
          if (!cfg) continue;
          const vis = this._getTokenVisualGridPos(seat.idx, token.idx, nowTs);
          const cx = vis.gx * cell;
          const cy = vis.gy * cell;
          const hovered = movable && this._hoverTokenIdx === token.idx;
          const baseR = token.progress === meta.finishProg ? 0.23 : 0.335;
          const r = cell * baseR * scaleMult * (1 + vis.lift * 0.14 + (hovered ? 0.06 : 0));

          if (movable) {
            const pulse = 0.5 + 0.5 * Math.sin(nowTs * 0.008);
            ctx.strokeStyle = hovered ? '#ffffff' : '#fde047';
            ctx.lineWidth = Math.max(2.5, cell * (hovered ? 0.1 : 0.08));
            ctx.beginPath();
            ctx.arc(cx, cy, r + cell * (0.09 + pulse * 0.08), 0, Math.PI * 2);
            ctx.stroke();
          }

          // Ground contact shadow
          ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
          ctx.beginPath();
          ctx.ellipse(cx, cy + r * 0.74 + vis.lift * cell * 0.24, r * 0.92, r * 0.44, 0, 0, Math.PI * 2);
          ctx.fill();

          // 3D glossy dome body
          const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.32, r * 0.08, cx, cy, r);
          grad.addColorStop(0, cfg.light);
          grad.addColorStop(0.28, cfg.color);
          grad.addColorStop(1, cfg.dark);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();

          ctx.lineWidth = Math.max(1.8, cell * 0.06);
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();

          // Inner specular dome gleam
          ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
          ctx.beginPath();
          ctx.arc(cx - r * 0.26, cy - r * 0.26, r * 0.25, 0, Math.PI * 2);
          ctx.fill();

          if (this.options.teamMode === 'teams') {
            ctx.strokeStyle = teamRingColors[seat.team] || '#ffffff';
            ctx.lineWidth = Math.max(1.5, cell * 0.05);
            ctx.beginPath();
            ctx.arc(cx, cy, r * 0.56, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }

      // Particles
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

    _renderClassicBoard(ctx, w, h, cell, meta) {
      const seatsCfg = meta.seatsCfg;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(0, 0, w, h);

      ctx.lineWidth = Math.max(1, cell * 0.032);
      ctx.strokeStyle = '#cbd5e1';

      for (let i = 0; i < meta.trackCoords.length; i++) {
        const [gx, gy] = meta.trackCoords[i];
        const startSeatIdx = meta.startMap[i];
        ctx.fillStyle = startSeatIdx !== undefined ? seatsCfg[startSeatIdx].color : '#ffffff';
        ctx.fillRect(gx * cell, gy * cell, cell, cell);
        if (startSeatIdx === undefined) {
          ctx.fillStyle = 'rgba(255,255,255,0.65)';
          ctx.fillRect(gx * cell + cell * 0.06, gy * cell + cell * 0.06, cell * 0.88, cell * 0.14);
        }
        ctx.strokeStyle = startSeatIdx !== undefined ? 'rgba(255,255,255,0.55)' : '#cbd5e1';
        ctx.strokeRect(gx * cell, gy * cell, cell, cell);

        if (startSeatIdx !== undefined) {
          this._drawStarGlyph(ctx, (gx + 0.5) * cell, (gy + 0.5) * cell, cell * 0.3, '#ffffff');
        } else if (meta.starSet.has(i)) {
          this._drawStarGlyph(ctx, (gx + 0.5) * cell, (gy + 0.5) * cell, cell * 0.3, '#94a3b8');
        }
      }

      // Directional arrows pointing into each home lane on the turn-in square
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
          const g = ctx.createLinearGradient(hx * cell, hy * cell, (hx + 1) * cell, (hy + 1) * cell);
          g.addColorStop(0, cfg.color);
          g.addColorStop(1, cfg.dark);
          ctx.fillStyle = g;
          ctx.fillRect(hx * cell, hy * cell, cell, cell);
          ctx.strokeStyle = 'rgba(255,255,255,0.55)';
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
        ctx.lineWidth = Math.max(1.5, cell * 0.055);
        ctx.strokeRect(ox * cell, oy * cell, 6 * cell, 6 * cell);

        const padX = (ox + 1.05) * cell;
        const padY = (oy + (oy === 0 ? 1.45 : 0.75)) * cell;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(padX, padY + cell * 0.08, 3.9 * cell, 3.7 * cell, cell * 0.48);
        } else {
          ctx.rect(padX, padY + cell * 0.08, 3.9 * cell, 3.7 * cell);
        }
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(padX, padY, 3.9 * cell, 3.7 * cell, cell * 0.48);
        } else {
          ctx.rect(padX, padY, 3.9 * cell, 3.7 * cell);
        }
        ctx.fill();

        for (const [tx, ty] of cfg.yardTokens) {
          ctx.fillStyle = cfg.light;
          ctx.strokeStyle = cfg.color;
          ctx.lineWidth = Math.max(1.5, cell * 0.06);
          ctx.beginPath();
          ctx.arc(tx * cell, ty * cell, cell * 0.44, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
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
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.5, cell * 0.05);
        ctx.stroke();
      }
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(cMidX, cMidY, cell * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
      ctx.lineWidth = Math.max(1.5, cell * 0.045);
      ctx.stroke();
      this._drawStarGlyph(ctx, cMidX, cMidY, cell * 0.24, '#fde047');
    }

    _renderOctagonBoard(ctx, w, h, cell, meta) {
      const seatsCfg = meta.seatsCfg;
      const cx = 7.5 * cell;
      const cy = 7.5 * cell;

      // Ambient dark tabletop backdrop
      const bgGrad = ctx.createRadialGradient(cx, cy, cell * 1.5, cx, cy, 8 * cell);
      bgGrad.addColorStop(0, '#1e293b');
      bgGrad.addColorStop(1, '#090f1d');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Regular 8-sided octagonal tabletop bezel & bright game plate
      const traceOctagon = (radius) => {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = -Math.PI * 0.75 + i * (Math.PI / 4);
          const x = cx + Math.cos(ang) * radius;
          const y = cy + Math.sin(ang) * radius;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
      };

      traceOctagon(7.42 * cell);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
      ctx.lineWidth = Math.max(2, cell * 0.07);
      ctx.stroke();

      traceOctagon(7.18 * cell);
      const plateGrad = ctx.createRadialGradient(cx, cy, cell, cx, cy, 7.1 * cell);
      plateGrad.addColorStop(0, '#f8fafc');
      plateGrad.addColorStop(1, '#cbd5e1');
      ctx.fillStyle = plateGrad;
      ctx.fill();

      // Recessed outer track ring groove
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = cell * 0.68;
      ctx.beginPath();
      ctx.arc(cx, cy, 4.55 * cell, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = cell * 0.56;
      ctx.beginPath();
      ctx.arc(cx, cy, 4.55 * cell, 0, Math.PI * 2);
      ctx.stroke();

      // Radial Home-Stretch guide paths + Finish wedges
      const sliceR = 1.34 * cell;
      const stepAng = Math.PI / 4;
      for (const cfg of seatsCfg) {
        ctx.strokeStyle = cfg.color;
        ctx.lineWidth = cell * 0.44;
        ctx.beginPath();
        ctx.moveTo((7.5 + 4.35 * Math.cos(cfg.angle)) * cell, (7.5 + 4.35 * Math.sin(cfg.angle)) * cell);
        ctx.lineTo(cx, cy);
        ctx.stroke();

        // Center pie wedge
        ctx.fillStyle = cfg.color;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, sliceR, cfg.angle - stepAng * 0.5, cfg.angle + stepAng * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.2, cell * 0.04);
        ctx.stroke();
      }

      // 40 Outer Ring Track Tiles
      for (let i = 0; i < meta.trackCoords.length; i++) {
        const [gx, gy] = meta.trackCoords[i];
        const startSeatIdx = meta.startMap[i];
        const tx = gx * cell;
        const ty = gy * cell;
        ctx.fillStyle = startSeatIdx !== undefined ? seatsCfg[startSeatIdx].color : '#ffffff';
        ctx.strokeStyle = startSeatIdx !== undefined ? '#ffffff' : '#475569';
        ctx.lineWidth = Math.max(1.2, cell * 0.038);
        ctx.beginPath();
        ctx.arc(tx, ty, cell * 0.31, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (startSeatIdx !== undefined) {
          this._drawStarGlyph(ctx, tx, ty, cell * 0.18, '#ffffff');
        } else if (meta.starSet.has(i)) {
          this._drawStarGlyph(ctx, tx, ty, cell * 0.18, '#94a3b8');
        }
      }

      // 4 Home-Column Tiles per arm
      for (const cfg of seatsCfg) {
        for (const [hx, hy] of cfg.homeColumn) {
          ctx.fillStyle = cfg.color;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1.2, cell * 0.04);
          ctx.beginPath();
          ctx.arc(hx * cell, hy * cell, cell * 0.25, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // 8 Outer Yard Pods
      for (const cfg of seatsCfg) {
        const [yx, yy] = cfg.yardCenter;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
        ctx.beginPath();
        ctx.arc(yx * cell, yy * cell + cell * 0.08, cell * 0.98, 0, Math.PI * 2);
        ctx.fill();

        const yGrad = ctx.createRadialGradient(yx * cell - cell * 0.2, yy * cell - cell * 0.2, cell * 0.1, yx * cell, yy * cell, cell * 0.96);
        yGrad.addColorStop(0, cfg.color);
        yGrad.addColorStop(1, cfg.dark);
        ctx.fillStyle = yGrad;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1.5, cell * 0.045);
        ctx.beginPath();
        ctx.arc(yx * cell, yy * cell, cell * 0.96, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(yx * cell, yy * cell, cell * 0.79, 0, Math.PI * 2);
        ctx.fill();

        for (const [tx, ty] of cfg.yardTokens) {
          ctx.fillStyle = cfg.light;
          ctx.strokeStyle = cfg.color;
          ctx.lineWidth = Math.max(1.2, cell * 0.04);
          ctx.beginPath();
          ctx.arc(tx * cell, ty * cell, cell * 0.24, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Center star medallion
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
      ctx.lineWidth = Math.max(1.4, cell * 0.04);
      ctx.stroke();
      this._drawStarGlyph(ctx, cx, cy, cell * 0.22, '#fde047');
    }

    _drawArrowGlyph(ctx, cx, cy, angle, size, color) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(size * 0.85, 0);
      ctx.lineTo(-size * 0.45, -size * 0.65);
      ctx.lineTo(-size * 0.18, 0);
      ctx.lineTo(-size * 0.45, size * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    _drawStarGlyph(ctx, cx, cy, outerR, color) {
      const innerR = outerR * 0.46;
      ctx.fillStyle = color;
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
      ctx.fill();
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
      const followers = {};
      for (const [sIdx, el] of this._followerEls.entries()) {
        followers[sIdx] = {
          visible: el.style.display !== 'none',
          transform: el.style.transform,
          iframeCount: el.querySelectorAll('iframe').length,
        };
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
        overlayFollowers: followers,
        yardBadgesCount: this._yardBadgeEls.size,
        turnSeat: this.state ? this.state.turnSeat : null,
        turnPhase: this.state ? this.state.phase : null,
        winner: this.state ? this.state.winner : null,
      };
    }
  }

  global.addEventListener('DOMContentLoaded', () => {
    global.__LUDO__ = new LudoArenaApp();
  });
})(window);
