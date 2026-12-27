/**
 * ludo-core.js — Dual-Board Ludo Rules Engine (Classic 4P Cross + Grand 8P Ring)
 * Supports 2–8 custom seats, custom teams (A/B/C/D), safe stars, triple-6, and smart AI Bots.
 */
(function (global) {
  'use strict';

  // ==================== CLASSIC 4-PLAYER BOARD (15x15 Cross) ====================
  const SEAT_CONFIG_4 = [
    {
      idx: 0,
      key: 'red',
      label: 'Red',
      color: '#ef4444',
      dark: '#b91c1c',
      light: '#fee2e2',
      startTrack: 0,
      defaultTeam: 'A',
      yardOrigin: [0, 0],
      nameAnchor: [3.0, 0.72],
      yardTokens: [
        [2.05, 2.35],
        [3.95, 2.35],
        [2.05, 4.15],
        [3.95, 4.15],
      ],
      homeColumn: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
      finishCell: [6.35, 7.5],
    },
    {
      idx: 1,
      key: 'green',
      label: 'Green',
      color: '#22c55e',
      dark: '#15803d',
      light: '#dcfce7',
      startTrack: 13,
      defaultTeam: 'B',
      yardOrigin: [9, 0],
      nameAnchor: [12.0, 0.72],
      yardTokens: [
        [11.05, 2.35],
        [12.95, 2.35],
        [11.05, 4.15],
        [12.95, 4.15],
      ],
      homeColumn: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
      finishCell: [7.5, 6.35],
    },
    {
      idx: 2,
      key: 'yellow',
      label: 'Yellow',
      color: '#eab308',
      dark: '#a16207',
      light: '#fef9c3',
      startTrack: 26,
      defaultTeam: 'A',
      yardOrigin: [9, 9],
      nameAnchor: [12.0, 14.28],
      yardTokens: [
        [11.05, 10.75],
        [12.95, 10.75],
        [11.05, 12.55],
        [12.95, 12.55],
      ],
      homeColumn: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
      finishCell: [8.65, 7.5],
    },
    {
      idx: 3,
      key: 'blue',
      label: 'Blue',
      color: '#3b82f6',
      dark: '#1d4ed8',
      light: '#dbeafe',
      startTrack: 39,
      defaultTeam: 'B',
      yardOrigin: [0, 9],
      nameAnchor: [3.0, 14.28],
      yardTokens: [
        [2.05, 10.75],
        [3.95, 10.75],
        [2.05, 12.55],
        [3.95, 12.55],
      ],
      homeColumn: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
      finishCell: [7.5, 8.65],
    },
  ];

  const TRACK_COORDS_4 = [
    [1, 6], [2, 6], [3, 6], [4, 6], [5, 6],
    [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0],
    [7, 0], [8, 0],
    [8, 1], [8, 2], [8, 3], [8, 4], [8, 5],
    [9, 6], [10, 6], [11, 6], [12, 6], [13, 6], [14, 6],
    [14, 7], [14, 8],
    [13, 8], [12, 8], [11, 8], [10, 8], [9, 8],
    [8, 9], [8, 10], [8, 11], [8, 12], [8, 13], [8, 14],
    [7, 14], [6, 14],
    [6, 13], [6, 12], [6, 11], [6, 10], [6, 9],
    [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
    [0, 7], [0, 6],
  ];

  const SAFE_4 = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
  const START_4 = { 0: 0, 13: 1, 26: 2, 39: 3 };
  const STAR_4 = new Set([8, 21, 34, 47]);

  // ==================== GRAND 8-PLAYER RING BOARD (in [0..15] Grid Space) ====================
  const OCT_PALETTE = [
    { key: 'red', label: 'Red', color: '#ef4444', dark: '#b91c1c', light: '#fee2e2' },
    { key: 'orange', label: 'Orange', color: '#f97316', dark: '#c2410c', light: '#ffedd5' },
    { key: 'green', label: 'Green', color: '#22c55e', dark: '#15803d', light: '#dcfce7' },
    { key: 'teal', label: 'Teal', color: '#14b8a6', dark: '#0f766e', light: '#ccfbf1' },
    { key: 'yellow', label: 'Yellow', color: '#eab308', dark: '#a16207', light: '#fef9c3' },
    { key: 'pink', label: 'Pink', color: '#ec4899', dark: '#be185d', light: '#fce7f3' },
    { key: 'blue', label: 'Blue', color: '#3b82f6', dark: '#1d4ed8', light: '#dbeafe' },
    { key: 'purple', label: 'Purple', color: '#a855f7', dark: '#7e22ce', light: '#f3e8ff' },
  ];

  const OCT_CENTER = 7.5;
  const OCT_RING_R = 4.55;
  const OCT_YARD_R = 5.92;

  const TRACK_COORDS_8 = [];
  for (let i = 0; i < 40; i++) {
    const ang = -Math.PI * 0.75 + (i * Math.PI * 2) / 40;
    TRACK_COORDS_8.push([
      OCT_CENTER + OCT_RING_R * Math.cos(ang),
      OCT_CENTER + OCT_RING_R * Math.sin(ang),
    ]);
  }

  const SAFE_8 = new Set();
  const START_8 = {};
  const STAR_8 = new Set();

  const OCT_NAME_ANCHORS = [
    [2.1, 1.85],   // 0: Red (Top-Left)
    [7.5, 0.5],    // 1: Orange (Top)
    [12.9, 1.85],  // 2: Green (Top-Right)
    [13.42, 5.92], // 3: Teal (Right, above pod)
    [12.9, 13.15], // 4: Yellow (Bottom-Right)
    [7.5, 14.5],   // 5: Pink (Bottom)
    [2.1, 13.15],  // 6: Blue (Bottom-Left)
    [1.58, 5.92],  // 7: Purple (Left, above pod)
  ];

  const SEAT_CONFIG_8 = OCT_PALETTE.map((pal, k) => {
    const ang = -Math.PI * 0.75 + k * (Math.PI / 4);
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const tx = -sin;
    const ty = cos;

    const startTrack = k * 5;
    const starIdx = k * 5 + 2;
    SAFE_8.add(startTrack);
    SAFE_8.add(starIdx);
    START_8[startTrack] = k;
    STAR_8.add(starIdx);

    const ycX = OCT_CENTER + OCT_YARD_R * cos;
    const ycY = OCT_CENTER + OCT_YARD_R * sin;
    const yardTokens = [
      [-0.33, -0.31],
      [0.33, -0.31],
      [-0.33, 0.31],
      [0.33, 0.31],
    ].map(([u, v]) => [ycX + u * tx + v * cos, ycY + u * ty + v * sin]);

    const homeColumn = [3.82, 3.15, 2.48, 1.81].map((r) => [
      OCT_CENTER + r * cos,
      OCT_CENTER + r * sin,
    ]);

    return {
      idx: k,
      ...pal,
      angle: ang,
      startTrack,
      defaultTeam: k % 2 === 0 ? 'A' : 'B',
      yardCenter: [ycX, ycY],
      nameAnchor: OCT_NAME_ANCHORS[k],
      yardTokens,
      homeColumn,
      finishCell: [OCT_CENTER + 0.88 * cos, OCT_CENTER + 0.88 * sin],
    };
  });

  function getBoardMeta(boardTypeOrState) {
    const bType =
      typeof boardTypeOrState === 'string'
        ? boardTypeOrState
        : boardTypeOrState && boardTypeOrState.boardType === 'octagon8'
          ? 'octagon8'
          : 'classic4';

    if (bType === 'octagon8') {
      return {
        boardType: 'octagon8',
        maxSeats: 8,
        trackLen: 40,
        homeStart: 39,
        finishProg: 43,
        seatsCfg: SEAT_CONFIG_8,
        trackCoords: TRACK_COORDS_8,
        safeSet: SAFE_8,
        starSet: STAR_8,
        startMap: START_8,
        coordsCentered: true,
      };
    }

    return {
      boardType: 'classic4',
      maxSeats: 4,
      trackLen: 52,
      homeStart: 51,
      finishProg: 56,
      seatsCfg: SEAT_CONFIG_4,
      trackCoords: TRACK_COORDS_4,
      safeSet: SAFE_4,
      starSet: STAR_4,
      startMap: START_4,
      coordsCentered: false,
    };
  }

  function getAbsTrackIndex(boardTypeOrState, seatIdx, progress) {
    const meta = getBoardMeta(boardTypeOrState);
    if (progress < 0 || progress >= meta.homeStart) return -1;
    return (meta.seatsCfg[seatIdx].startTrack + progress) % meta.trackLen;
  }

  function isSafeAbsIndex(boardTypeOrState, absIdx) {
    return getBoardMeta(boardTypeOrState).safeSet.has(absIdx);
  }

  function getTokenGridPos(boardTypeOrState, seatIdx, tokenIdx, progress) {
    const meta = getBoardMeta(boardTypeOrState);
    const cfg = meta.seatsCfg[seatIdx];
    if (!cfg) return [7.5, 7.5];
    if (progress < 0) return cfg.yardTokens[tokenIdx];
    if (progress < meta.homeStart) {
      const absIdx = getAbsTrackIndex(meta.boardType, seatIdx, progress);
      const cell = meta.trackCoords[absIdx];
      return meta.coordsCentered ? cell : [cell[0] + 0.5, cell[1] + 0.5];
    }
    if (progress < meta.finishProg) {
      const cell = cfg.homeColumn[progress - meta.homeStart];
      return meta.coordsCentered ? cell : [cell[0] + 0.5, cell[1] + 0.5];
    }
    return cfg.finishCell;
  }

  function createMatchState(seatAssignments, options = {}) {
    const maxPlayers = Math.max(2, Math.min(8, Number(options.maxPlayers) || seatAssignments.length || 4));
    const boardType = maxPlayers > 4 ? 'octagon8' : 'classic4';
    const meta = getBoardMeta(boardType);
    const teamMode = options.teamMode === 'teams' ? 'teams' : 'ffa';
    const quickStart = Boolean(options.quickStart);
    const turnTimeoutSec = typeof options.turnTimeoutSec === 'number' ? options.turnTimeoutSec : 25;

    const seats = meta.seatsCfg.map((cfg) => {
      const raw = seatAssignments[cfg.idx] || {};
      const type = raw.type === 'human' || raw.type === 'bot' ? raw.type : 'empty';
      const tokens = [0, 1, 2, 3].map((ti) => ({
        idx: ti,
        progress: quickStart && ti === 0 ? 0 : -1,
      }));
      return {
        idx: cfg.idx,
        type,
        playerId: type === 'human' ? raw.playerId || null : type === 'bot' ? `bot_${cfg.idx}` : null,
        team: ['A', 'B', 'C', 'D'].includes(raw.team) ? raw.team : cfg.defaultTeam,
        tokens,
        captures: 0,
        finishedRank: null,
      };
    });

    const firstTurn = findNextActiveSeat(seats, -1);
    return {
      boardType,
      maxPlayers,
      teamMode,
      quickStart,
      turnTimeoutSec,
      seats,
      turnSeat: firstTurn >= 0 ? firstTurn : 0,
      phase: 'ROLL',
      dice: null,
      consecutiveSixes: 0,
      winner: null,
      turnNumber: 1,
      lastActionText: 'Roll the dice to begin!',
    };
  }

  function isSeatFinished(stateOrBoard, seat) {
    // Allow calling isSeatFinished(seat) or isSeatFinished(state, seat)
    let finishProg = 56;
    let s = stateOrBoard;
    if (seat !== undefined) {
      finishProg = getBoardMeta(stateOrBoard).finishProg;
      s = seat;
    }
    return !s || s.type === 'empty' || s.tokens.every((t) => t.progress === finishProg);
  }

  function findNextActiveSeat(seats, currentSeat, finishProgOverride) {
    const n = seats.length;
    const fProg = finishProgOverride || (n > 4 ? 43 : 56);
    for (let offset = 1; offset <= n; offset++) {
      const idx = (currentSeat + offset + n) % n;
      const s = seats[idx];
      if (s && s.type !== 'empty' && !s.tokens.every((t) => t.progress === fProg)) {
        return idx;
      }
    }
    return -1;
  }

  function getLegalMoves(state, seatIdx, dice) {
    if (!state || dice < 1 || dice > 6) return [];
    const meta = getBoardMeta(state);
    const seat = state.seats[seatIdx];
    if (!seat || seat.type === 'empty') return [];

    const moves = [];
    for (const t of seat.tokens) {
      if (t.progress >= meta.finishProg) continue;
      if (t.progress === -1) {
        if (dice === 6) {
          moves.push({ tokenIdx: t.idx, from: -1, to: 0, type: 'unlock' });
        }
      } else if (t.progress + dice <= meta.finishProg) {
        moves.push({
          tokenIdx: t.idx,
          from: t.progress,
          to: t.progress + dice,
          type: t.progress + dice === meta.finishProg ? 'home' : 'step',
        });
      }
    }
    return moves;
  }

  function applyDiceRoll(state, seatIdx, rollValue) {
    if (state.phase !== 'ROLL' || state.turnSeat !== seatIdx) {
      return { ok: false, reason: 'not_roll_phase' };
    }
    const meta = getBoardMeta(state);
    const dice = Math.max(1, Math.min(6, Number(rollValue) || 1));
    state.dice = dice;

    if (dice === 6) {
      state.consecutiveSixes += 1;
      if (state.consecutiveSixes >= 3) {
        const nextSeat = findNextActiveSeat(state.seats, seatIdx, meta.finishProg);
        state.consecutiveSixes = 0;
        state.turnSeat = nextSeat >= 0 ? nextSeat : seatIdx;
        state.phase = 'ROLL';
        state.turnNumber++;
        state.lastActionText = `${meta.seatsCfg[seatIdx].label} rolled three 6s — turn forfeited!`;
        return { ok: true, outcome: 'triple_six', dice, legalMoves: [], nextTurn: state.turnSeat };
      }
    } else {
      state.consecutiveSixes = 0;
    }

    const legalMoves = getLegalMoves(state, seatIdx, dice);
    if (legalMoves.length === 0) {
      const nextSeat = findNextActiveSeat(state.seats, seatIdx, meta.finishProg);
      state.consecutiveSixes = 0;
      state.turnSeat = nextSeat >= 0 ? nextSeat : seatIdx;
      state.phase = 'ROLL';
      state.turnNumber++;
      state.lastActionText = `${meta.seatsCfg[seatIdx].label} rolled ${dice} (no moves).`;
      return { ok: true, outcome: 'no_moves', dice, legalMoves: [], nextTurn: state.turnSeat };
    }

    state.phase = 'MOVE';
    state.lastActionText = `${meta.seatsCfg[seatIdx].label} rolled ${dice} — pick a token!`;
    return { ok: true, outcome: 'choose_move', dice, legalMoves };
  }

  function applyMove(state, seatIdx, tokenIdx) {
    if (state.phase !== 'MOVE' || state.turnSeat !== seatIdx) {
      return { ok: false, reason: 'not_move_phase' };
    }
    const meta = getBoardMeta(state);
    const dice = state.dice;
    const legalMoves = getLegalMoves(state, seatIdx, dice);
    const move = legalMoves.find((m) => m.tokenIdx === tokenIdx);
    if (!move) {
      return { ok: false, reason: 'illegal_move' };
    }

    const seat = state.seats[seatIdx];
    const token = seat.tokens[tokenIdx];
    const fromProg = token.progress;
    token.progress = move.to;

    const captured = [];
    let reachedSafe = false;

    if (move.to >= 0 && move.to < meta.homeStart) {
      const absIdx = getAbsTrackIndex(meta.boardType, seatIdx, move.to);
      if (isSafeAbsIndex(meta.boardType, absIdx)) {
        reachedSafe = true;
      } else {
        for (const otherSeat of state.seats) {
          if (otherSeat.idx === seatIdx || otherSeat.type === 'empty') continue;
          if (state.teamMode === 'teams' && otherSeat.team === seat.team) continue;

          for (const ot of otherSeat.tokens) {
            if (ot.progress >= 0 && ot.progress < meta.homeStart) {
              if (getAbsTrackIndex(meta.boardType, otherSeat.idx, ot.progress) === absIdx) {
                ot.progress = -1;
                seat.captures += 1;
                captured.push({ seatIdx: otherSeat.idx, tokenIdx: ot.idx });
              }
            }
          }
        }
      }
    }

    const seatDone = isSeatFinished(state, seat);
    if (seatDone && !seat.finishedRank) {
      const finishedCount = state.seats.filter((s) => s.finishedRank !== null).length;
      seat.finishedRank = finishedCount + 1;
    }

    const winner = evaluateWinner(state);
    if (winner) {
      state.winner = winner;
      state.phase = 'GAMEOVER';
      state.lastActionText = `${winner.label} wins the match!`;
      return {
        ok: true,
        fromProg,
        toProg: move.to,
        captured,
        reachedSafe,
        reachedHome: move.to === meta.finishProg,
        bonusRoll: false,
        winner,
      };
    }

    const bonusRoll = !seatDone && (dice === 6 || move.to === meta.finishProg || captured.length > 0);
    if (bonusRoll) {
      state.phase = 'ROLL';
      state.turnNumber++;
      state.lastActionText = captured.length > 0
        ? `${meta.seatsCfg[seatIdx].label} captured & gets a bonus roll!`
        : move.to === meta.finishProg
          ? `${meta.seatsCfg[seatIdx].label} reached Home! Bonus roll!`
          : `${meta.seatsCfg[seatIdx].label} rolled 6! Roll again!`;
    } else {
      state.consecutiveSixes = 0;
      const nextSeat = findNextActiveSeat(state.seats, seatIdx, meta.finishProg);
      state.turnSeat = nextSeat >= 0 ? nextSeat : seatIdx;
      state.phase = 'ROLL';
      state.turnNumber++;
      state.lastActionText = `${meta.seatsCfg[state.turnSeat].label}'s turn!`;
    }

    return {
      ok: true,
      fromProg,
      toProg: move.to,
      captured,
      reachedSafe,
      reachedHome: move.to === meta.finishProg,
      bonusRoll,
      winner: null,
    };
  }

  function evaluateWinner(state) {
    const meta = getBoardMeta(state);
    const activeSeats = state.seats.filter((s) => s.type !== 'empty');
    if (activeSeats.length === 0) return null;

    if (state.teamMode === 'teams') {
      const byTeam = new Map();
      for (const s of activeSeats) {
        if (!byTeam.has(s.team)) byTeam.set(s.team, []);
        byTeam.get(s.team).push(s);
      }
      for (const [team, list] of byTeam.entries()) {
        if (list.every((s) => isSeatFinished(state, s))) {
          return { type: 'team', team, label: `Team ${team}` };
        }
      }
      if (byTeam.size === 1) {
        const onlyTeam = nextFirstKey(byTeam);
        return { type: 'team', team: onlyTeam, label: `Team ${onlyTeam}` };
      }
      return null;
    }

    const finished = activeSeats.find((s) => isSeatFinished(state, s));
    if (finished) {
      return {
        type: 'seat',
        seatIdx: finished.idx,
        label: meta.seatsCfg[finished.idx].label,
      };
    }
    if (activeSeats.length === 1) {
      return {
        type: 'seat',
        seatIdx: activeSeats[0].idx,
        label: meta.seatsCfg[activeSeats[0].idx].label,
      };
    }
    return null;
  }

  function nextFirstKey(map) {
    return map.keys().next().value;
  }

  function chooseBotMove(state, seatIdx, dice) {
    const meta = getBoardMeta(state);
    const moves = getLegalMoves(state, seatIdx, dice);
    if (moves.length === 0) return null;
    if (moves.length === 1) return moves[0].tokenIdx;

    const mySeat = state.seats[seatIdx];
    let bestScore = -1e9;
    let bestToken = moves[0].tokenIdx;

    for (const m of moves) {
      let score = 0;
      if (m.to === meta.finishProg) score += 260;
      if (m.from === -1) score += 130;

      if (m.to >= 0 && m.to < meta.homeStart) {
        const destAbs = getAbsTrackIndex(meta.boardType, seatIdx, m.to);
        if (isSafeAbsIndex(meta.boardType, destAbs)) {
          score += 90;
        } else {
          for (const other of state.seats) {
            if (other.idx === seatIdx || other.type === 'empty') continue;
            if (state.teamMode === 'teams' && other.team === mySeat.team) continue;
            for (const ot of other.tokens) {
              if (ot.progress >= 0 && ot.progress < meta.homeStart && getAbsTrackIndex(meta.boardType, other.idx, ot.progress) === destAbs) {
                score += 210;
              }
            }
          }
        }
      }

      if (m.from >= 0 && m.from < meta.homeStart) {
        const curAbs = getAbsTrackIndex(meta.boardType, seatIdx, m.from);
        if (!isSafeAbsIndex(meta.boardType, curAbs)) {
          for (const other of state.seats) {
            if (other.idx === seatIdx || other.type === 'empty') continue;
            if (state.teamMode === 'teams' && other.team === mySeat.team) continue;
            for (const ot of other.tokens) {
              if (ot.progress >= 0 && ot.progress < meta.homeStart) {
                const otherAbs = getAbsTrackIndex(meta.boardType, other.idx, ot.progress);
                const dist = (curAbs - otherAbs + meta.trackLen) % meta.trackLen;
                if (dist >= 1 && dist <= 6) score += 55;
              }
            }
          }
        }
      }

      score += m.to * 1.4;
      if (score > bestScore) {
        bestScore = score;
        bestToken = m.tokenIdx;
      }
    }
    return bestToken;
  }

  function getStandings(state) {
    const meta = getBoardMeta(state);
    const active = state.seats.filter((s) => s.type !== 'empty');
    return active
      .map((s) => {
        const homeCount = s.tokens.filter((t) => t.progress === meta.finishProg).length;
        const totalProgress = s.tokens.reduce((acc, t) => acc + (t.progress < 0 ? 0 : t.progress + 1), 0);
        return {
          seatIdx: s.idx,
          playerId: s.playerId,
          type: s.type,
          team: s.team,
          label: meta.seatsCfg[s.idx].label,
          color: meta.seatsCfg[s.idx].color,
          homeCount,
          captures: s.captures,
          totalProgress,
          finishedRank: s.finishedRank,
        };
      })
      .sort((a, b) => {
        if (state.winner && state.teamMode === 'teams') {
          if (a.team === state.winner.team && b.team !== state.winner.team) return -1;
          if (b.team === state.winner.team && a.team !== state.winner.team) return 1;
        }
        if (a.finishedRank !== null && b.finishedRank !== null) return a.finishedRank - b.finishedRank;
        if (a.finishedRank !== null) return -1;
        if (b.finishedRank !== null) return 1;
        return b.homeCount - a.homeCount || b.totalProgress - a.totalProgress || b.captures - a.captures;
      });
  }

  global.LudoCore = {
    SEAT_CONFIG: SEAT_CONFIG_4,
    SEAT_CONFIG_4,
    SEAT_CONFIG_8,
    TRACK_COORDS: TRACK_COORDS_4,
    TRACK_COORDS_4,
    TRACK_COORDS_8,
    SAFE_4,
    SAFE_8,
    getBoardMeta,
    getAbsTrackIndex,
    isSafeAbsIndex,
    getTokenGridPos,
    createMatchState,
    isSeatFinished,
    findNextActiveSeat,
    getLegalMoves,
    applyDiceRoll,
    applyMove,
    evaluateWinner,
    chooseBotMove,
    getStandings,
  };
})(window);
