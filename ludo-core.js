/**
 * ludo-core.js — Authoritative Ludo Arena Rules & Board Engine
 * Supports 3 authentic Ludo King board topologies:
 * - 'classic4' (2–4 players): 15x15 classic cross board, 52 outer track tiles, 4 corner yards
 * - 'hex6'     (5–6 players): 6-arm radial dodecagon board, 66 outer tiles, 6 triangular yards
 * - 'octagon8' (7–8 players): 8-arm radial hexadecagon board, 88 outer tiles, 8 triangular yards
 */
(function (global) {
  'use strict';

  const CLASSIC_PALETTE = [
    { key: 'red',    label: 'Red',    color: '#ef4444', dark: '#991b1b', light: '#fee2e2' },
    { key: 'green',  label: 'Green',  color: '#22c55e', dark: '#15803d', light: '#dcfce7' },
    { key: 'yellow', label: 'Yellow', color: '#eab308', dark: '#a16207', light: '#fef9c3' },
    { key: 'blue',   label: 'Blue',   color: '#3b82f6', dark: '#1d4ed8', light: '#dbeafe' },
  ];

  // Matches the 6-player Ludo King layout clockwise from Top (-90°):
  // Red (Top), Green (Top-Right), Orange (Bottom-Right), Blue (Bottom), Yellow (Bottom-Left), Purple (Top-Left)
  const HEX_PALETTE = [
    { key: 'red',    label: 'Red',    color: '#ef4444', dark: '#991b1b', light: '#fee2e2' },
    { key: 'green',  label: 'Green',  color: '#22c55e', dark: '#15803d', light: '#dcfce7' },
    { key: 'orange', label: 'Orange', color: '#f97316', dark: '#c2410c', light: '#ffedd5' },
    { key: 'blue',   label: 'Blue',   color: '#3b82f6', dark: '#1d4ed8', light: '#dbeafe' },
    { key: 'yellow', label: 'Yellow', color: '#eab308', dark: '#a16207', light: '#fef9c3' },
    { key: 'purple', label: 'Purple', color: '#a855f7', dark: '#7e22ce', light: '#f3e8ff' },
  ];

  const OCT_PALETTE = [
    { key: 'red',    label: 'Red',    color: '#ef4444', dark: '#991b1b', light: '#fee2e2' },
    { key: 'orange', label: 'Orange', color: '#f97316', dark: '#c2410c', light: '#ffedd5' },
    { key: 'green',  label: 'Green',  color: '#22c55e', dark: '#15803d', light: '#dcfce7' },
    { key: 'teal',   label: 'Teal',   color: '#14b8a6', dark: '#0f766e', light: '#ccfbf1' },
    { key: 'yellow', label: 'Yellow', color: '#eab308', dark: '#a16207', light: '#fef9c3' },
    { key: 'pink',   label: 'Pink',   color: '#ec4899', dark: '#be185d', light: '#fce7f3' },
    { key: 'blue',   label: 'Blue',   color: '#3b82f6', dark: '#1d4ed8', light: '#dbeafe' },
    { key: 'purple', label: 'Purple', color: '#a855f7', dark: '#7e22ce', light: '#f3e8ff' },
  ];

  // ==================== CLASSIC 4-PLAYER BOARD (15x15) ====================
  const TRACK_COORDS_4 = [
    [0, 6], [1, 6], [2, 6], [3, 6], [4, 6], [5, 6],
    [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0],
    [7, 0],
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5],
    [9, 6], [10, 6], [11, 6], [12, 6], [13, 6], [14, 6],
    [14, 7],
    [14, 8], [13, 8], [12, 8], [11, 8], [10, 8], [9, 8],
    [8, 9], [8, 10], [8, 11], [8, 12], [8, 13], [8, 14],
    [7, 14],
    [6, 14], [6, 13], [6, 12], [6, 11], [6, 10], [6, 9],
    [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
    [0, 7],
  ];

  const SAFE_4 = new Set([1, 9, 14, 22, 27, 35, 40, 48]);
  const STAR_4 = new Set([9, 22, 35, 48]);
  const START_4 = { 1: 0, 14: 1, 27: 2, 40: 3 };

  const SEAT_CONFIG_4 = [
    {
      ...CLASSIC_PALETTE[0],
      idx: 0,
      startTrack: 1,
      defaultTeam: 'A',
      yardOrigin: [0, 0],
      nameAnchor: [3.0, 0.72],
      yardCenter: [3.0, 3.0],
      yardTokens: [[2.15, 2.55], [3.85, 2.55], [2.15, 4.05], [3.85, 4.05]],
      homeColumn: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
      finishCell: [6.48, 7.5],
    },
    {
      ...CLASSIC_PALETTE[1],
      idx: 1,
      startTrack: 14,
      defaultTeam: 'B',
      yardOrigin: [9, 0],
      nameAnchor: [12.0, 0.72],
      yardCenter: [12.0, 3.0],
      yardTokens: [[11.15, 2.55], [12.85, 2.55], [11.15, 4.05], [12.85, 4.05]],
      homeColumn: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
      finishCell: [7.5, 6.48],
    },
    {
      ...CLASSIC_PALETTE[2],
      idx: 2,
      startTrack: 27,
      defaultTeam: 'A',
      yardOrigin: [9, 9],
      nameAnchor: [12.0, 14.28],
      yardCenter: [12.0, 12.0],
      yardTokens: [[11.15, 10.95], [12.85, 10.95], [11.15, 12.45], [12.85, 12.45]],
      homeColumn: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
      finishCell: [8.52, 7.5],
    },
    {
      ...CLASSIC_PALETTE[3],
      idx: 3,
      startTrack: 40,
      defaultTeam: 'B',
      yardOrigin: [0, 9],
      nameAnchor: [3.0, 14.28],
      yardCenter: [3.0, 12.0],
      yardTokens: [[2.15, 10.95], [3.85, 10.95], [2.15, 12.45], [3.85, 12.45]],
      homeColumn: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
      finishCell: [7.5, 8.52],
    },
  ];

  // ==================== SHARED N-ARM LUDO KING POLYGON GENERATOR (6P & 8P) ====================
  const GRID_CENTER = 7.5;

  function toBoardPoint(ang, alongR, orthoOffset) {
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    const vx = -uy; // Clockwise tangent when facing outward along u
    const vy = ux;
    return [
      GRID_CENTER + alongR * ux + orthoOffset * vx,
      GRID_CENTER + alongR * uy + orthoOffset * vy,
    ];
  }

  function buildRadialLudoBoard(boardType, numArms, tileSize, cols, palette, hubR) {
    const halfArmW = 1.5 * tileSize;
    const sectorHalfAng = Math.PI / numArms;
    const innerApothem = halfArmW / Math.tan(sectorHalfAng);
    const vertexR = innerApothem / Math.cos(sectorHalfAng);
    const outerArmR = innerApothem + cols * tileSize;
    const yardChordR = outerArmR * Math.cos(sectorHalfAng) + halfArmW * Math.sin(sectorHalfAng);
    const bannerDepth = tileSize * 0.72;
    const trackPerArm = cols * 2 + 1; // cols out + 1 mid outer tip + cols in
    const trackLen = numArms * trackPerArm;

    const trackCoords = [];
    const safeSet = new Set();
    const starSet = new Set();
    const startMap = {};
    const armsMeta = [];
    const seatsCfg = [];

    for (let k = 0; k < numArms; k++) {
      // Yard k sits at yardAng (Top = -90° for k=0); Arm k sits counter-clockwise of Yard k
      const yardAng = -Math.PI / 2 + k * ((Math.PI * 2) / numArms);
      const armAng = yardAng - sectorHalfAng;
      armsMeta.push({ idx: k, armAng, arrowSeatIdx: k });

      // Build outer perimeter tiles clockwise: out[0..cols-1] -> mid[outer] -> in[cols-1..0]
      for (let c = 0; c < cols; c++) {
        const rMid = innerApothem + (c + 0.5) * tileSize;
        const absIdx = trackCoords.length;
        trackCoords.push(toBoardPoint(armAng, rMid, -tileSize));
        if (c === cols - 2) {
          safeSet.add(absIdx);
          starSet.add(absIdx);
        }
      }

      // Outermost center arrow tile
      trackCoords.push(toBoardPoint(armAng, innerApothem + (cols - 0.5) * tileSize, 0));

      // Clockwise inner lane walking back toward center hub
      for (let c = cols - 1; c >= 0; c--) {
        const rMid = innerApothem + (c + 0.5) * tileSize;
        const absIdx = trackCoords.length;
        trackCoords.push(toBoardPoint(armAng, rMid, tileSize));
        if (c === cols - 2) {
          safeSet.add(absIdx);
          startMap[absIdx] = k;
        }
      }

      // Yard outer corner points connect CW outer edge of arm k to CCW outer edge of arm k+1
      const nextArmAng = armAng + sectorHalfAng * 2;
      const pOuterLeft = toBoardPoint(armAng, outerArmR, halfArmW);
      const pOuterRight = toBoardPoint(nextArmAng, outerArmR, -halfArmW);
      const pApex = toBoardPoint(yardAng, vertexR, 0);

      // Compute Ludo King 4-pin triangle cluster inside white inner triangle
      const chordHalfW = outerArmR * Math.sin(sectorHalfAng) - halfArmW * Math.cos(sectorHalfAng);
      const insetApexR = vertexR + tileSize * 0.95;
      const insetBaseR = yardChordR - tileSize * 0.32;
      const pinTopR = insetApexR + (insetBaseR - insetApexR) * 0.25;
      const pinMidR = insetApexR + (insetBaseR - insetApexR) * 0.56;
      const pinBaseR = insetApexR + (insetBaseR - insetApexR) * 0.80;
      const spreadX = Math.min(tileSize * 0.82, chordHalfW * 0.42);
      const yardTokens = [
        toBoardPoint(yardAng, pinTopR, 0),
        toBoardPoint(yardAng, pinMidR, 0),
        toBoardPoint(yardAng, pinBaseR, -spreadX),
        toBoardPoint(yardAng, pinBaseR, spreadX),
      ];

      // Colored Home-Stretch squares running inward along center lane of Arm k (c = cols-2 down to 0)
      const homeColumn = [];
      for (let c = cols - 2; c >= 0; c--) {
        homeColumn.push(toBoardPoint(armAng, innerApothem + (c + 0.5) * tileSize, 0));
      }

      const startTrack = k * trackPerArm + cols + 2; // in[cols - 2]
      const finishR = hubR + (innerApothem - hubR) * 0.56;
      const finishCell = toBoardPoint(armAng, finishR, 0);
      const bannerAnchor = toBoardPoint(yardAng, yardChordR + bannerDepth * 0.52, 0);

      seatsCfg.push({
        idx: k,
        ...palette[k],
        angle: yardAng,
        armAngle: armAng,
        startTrack,
        defaultTeam: k % 2 === 0 ? 'A' : 'B',
        yardCenter: toBoardPoint(yardAng, (vertexR + yardChordR) * 0.54, 0),
        nameAnchor: bannerAnchor,
        yardPoly: [pApex, pOuterRight, pOuterLeft],
        yardTokens,
        homeColumn,
        finishCell,
      });
    }

    return {
      boardType,
      maxSeats: numArms,
      trackLen,
      homeStart: trackLen - 1, // lands on own outermost arrow cell before entering homeColumn
      finishProg: trackLen - 1 + (cols - 1), // cols-1 home tiles + 1 step into center finish wedge
      tileSize,
      cols,
      halfArmW,
      innerApothem,
      vertexR,
      outerArmR,
      yardChordR,
      bannerDepth,
      hubR,
      armsMeta,
      seatsCfg,
      trackCoords,
      safeSet,
      starSet,
      startMap,
      coordsCentered: true,
    };
  }

  const META_CLASSIC4 = {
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

  const META_HEX6 = buildRadialLudoBoard('hex6', 6, 0.80, 5, HEX_PALETTE, 1.06);
  const META_OCTAGON8 = buildRadialLudoBoard('octagon8', 8, 0.70, 5, OCT_PALETTE, 1.16);

  function getBoardMeta(boardTypeOrState) {
    let bType = 'classic4';
    if (typeof boardTypeOrState === 'string') {
      bType = boardTypeOrState;
    } else if (boardTypeOrState && typeof boardTypeOrState === 'object') {
      bType = boardTypeOrState.boardType || 'classic4';
    }
    if (bType === 'hex6') return META_HEX6;
    if (bType === 'octagon8') return META_OCTAGON8;
    return META_CLASSIC4;
  }

  function getBoardTypeForPlayers(maxPlayers) {
    const n = Math.max(2, Math.min(8, Number(maxPlayers) || 4));
    if (n <= 4) return 'classic4';
    if (n <= 6) return 'hex6';
    return 'octagon8';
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
    const boardType = getBoardTypeForPlayers(maxPlayers);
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
        drySixCount: 0,
        finishedRank: null,
      };
    });

    const firstTurn = findNextActiveSeat(seats, -1, meta.finishProg);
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
    const fProg = finishProgOverride || (n <= 4 ? 56 : n <= 6 ? 69 : 91);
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

  /**
   * Fair dice roller with locked-yard anti-drought protection:
   * Normal uniform 1–6 whenever any token is out or for the first 3 locked rolls;
   * gently boosts 6 odds if all 4 tokens stay locked in Yard for 3+ turns so no player gets stuck.
   */
  function rollDiceForSeat(state, seatIdx) {
    const r = Math.random();
    const seat = state && state.seats ? state.seats[seatIdx] : null;
    const allLocked = Boolean(seat && seat.tokens.every((t) => t.progress === -1));
    if (allLocked) {
      const dry = seat.drySixCount || 0;
      if (dry >= 5) return 6;
      if (dry === 4) return r >= 0.45 ? 6 : 1 + Math.floor((r / 0.45) * 5);
      if (dry === 3) return r >= 0.67 ? 6 : 1 + Math.floor((r / 0.67) * 5);
    }
    return 1 + Math.floor(r * 6);
  }

  function applyDiceRoll(state, seatIdx, rollValue) {
    if (state.phase !== 'ROLL' || state.turnSeat !== seatIdx) {
      return { ok: false, reason: 'not_roll_phase' };
    }
    const meta = getBoardMeta(state);
    const seat = state.seats[seatIdx];
    const dice = Math.max(1, Math.min(6, Number(rollValue) || 1));
    state.dice = dice;

    if (seat) {
      const allLocked = seat.tokens.every((t) => t.progress === -1);
      if (dice === 6 || !allLocked) {
        seat.drySixCount = 0;
      } else {
        seat.drySixCount = (seat.drySixCount || 0) + 1;
      }
    }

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
                if (otherSeat.tokens.every((t) => t.progress === -1)) {
                  otherSeat.drySixCount = 0;
                }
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

    // Standard Ludo bonus roll: rolling a 6, capturing/eliminating an opponent, or reaching Home grants another roll (unless seat just finished).
    const bonusRoll = !seatDone && (dice === 6 || captured.length > 0 || move.to === meta.finishProg);
    if (bonusRoll) {
      state.phase = 'ROLL';
      state.turnNumber++;
      state.lastActionText =
        captured.length > 0
          ? `${meta.seatsCfg[seatIdx].label} eliminated an opponent! Bonus roll!`
          : move.to === meta.finishProg
            ? `${meta.seatsCfg[seatIdx].label} reached Home! Bonus roll!`
            : `${meta.seatsCfg[seatIdx].label} rolled 6! Roll again!`;
    } else {
      state.consecutiveSixes = 0;
      const nextSeat = findNextActiveSeat(state.seats, seatIdx, meta.finishProg);
      state.turnSeat = nextSeat >= 0 ? nextSeat : seatIdx;
      state.phase = 'ROLL';
      state.turnNumber++;
      const nextLabel = meta.seatsCfg[state.turnSeat].label;
      state.lastActionText = captured.length > 0
        ? `${meta.seatsCfg[seatIdx].label} captured! ${nextLabel}'s turn!`
        : move.to === meta.finishProg
          ? `${meta.seatsCfg[seatIdx].label} reached Home! ${nextLabel}'s turn!`
          : `${nextLabel}'s turn!`;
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
    SEAT_CONFIG_6: META_HEX6.seatsCfg,
    SEAT_CONFIG_8: META_OCTAGON8.seatsCfg,
    TRACK_COORDS: TRACK_COORDS_4,
    TRACK_COORDS_4,
    TRACK_COORDS_6: META_HEX6.trackCoords,
    TRACK_COORDS_8: META_OCTAGON8.trackCoords,
    SAFE_4,
    SAFE_6: META_HEX6.safeSet,
    SAFE_8: META_OCTAGON8.safeSet,
    getBoardMeta,
    getBoardTypeForPlayers,
    getAbsTrackIndex,
    isSafeAbsIndex,
    getTokenGridPos,
    createMatchState,
    isSeatFinished,
    findNextActiveSeat,
    getLegalMoves,
    rollDiceForSeat,
    applyDiceRoll,
    applyMove,
    evaluateWinner,
    chooseBotMove,
    getStandings,
  };
})(window);
