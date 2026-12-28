/**
 * audio.js — Crisp, Non-Sticking WebAudio Synthesizer & Lookahead Sequencer for Ludo Arena
 * Features:
 * - DynamicsCompressor master bus to prevent clipping/distortion
 * - Clean envelope ramps & automatic AudioNode disconnection (zero popping or stuck oscillators)
 * - Hardware-clock lookahead music scheduler (never stutters or bunches up when tabs lag)
 * - Sample-accurate pawn hop & dice-roll sound sequences synced to board motion
 * - Full set of Ludo King-style sign & event audio cues (yourTurn, tick, join, start, dice, step, unlock, safe, capture, home, bonus, timeout, win)
 */
(function (global) {
  'use strict';

  const MELODY_PATTERN = [
    { n: 523.25, d: 0.22 }, // C5
    { n: 659.25, d: 0.22 }, // E5
    { n: 783.99, d: 0.22 }, // G5
    { n: 659.25, d: 0.22 }, // E5
    { n: 698.46, d: 0.22 }, // F5
    { n: 880.00, d: 0.22 }, // A5
    { n: 783.99, d: 0.34 }, // G5
    { n: 0, d: 0.14 },
    { n: 587.33, d: 0.22 }, // D5
    { n: 739.99, d: 0.22 }, // F#5
    { n: 880.00, d: 0.22 }, // A5
    { n: 783.99, d: 0.22 }, // G5
    { n: 659.25, d: 0.22 }, // E5
    { n: 587.33, d: 0.22 }, // D5
    { n: 523.25, d: 0.38 }, // C5
    { n: 0, d: 0.18 },
  ];

  const STEP_SEC = 0.28;
  const LOOKAHEAD_MS = 95;
  const SCHEDULE_AHEAD_SEC = 0.28;

  class SoundManager {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.compressor = null;
      this._noiseBuffer = null;

      this.volume = 0.55;
      this.sfxEnabled = true;
      this.musicEnabled = true;
      this.userMuted = false;
      this.autoMuted = false;

      this._musicPlaying = false;
      this._musicTimer = null;
      this._musicStep = 0;
      this._nextNoteTime = 0;
      this._hopTimers = new Set();
    }

    _ensureContext() {
      if (this.ctx) return this.ctx;
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
        this.masterGain = this.ctx.createGain();
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-16, this.ctx.currentTime);
        this.compressor.knee.setValueAtTime(18, this.ctx.currentTime);
        this.compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
        this.compressor.attack.setValueAtTime(0.004, this.ctx.currentTime);
        this.compressor.release.setValueAtTime(0.14, this.ctx.currentTime);

        this.masterGain.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);
        this._buildNoiseBuffer();
        this._syncGain();
      } catch (_) {
        this.ctx = null;
      }
      return this.ctx;
    }

    _buildNoiseBuffer() {
      if (!this.ctx || this._noiseBuffer) return;
      const len = Math.floor(this.ctx.sampleRate * 0.15);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this._noiseBuffer = buf;
    }

    unlock() {
      const ctx = this._ensureContext();
      if (!ctx || ctx.state === 'running' || this._resuming) return;
      if (ctx.state === 'suspended') {
        this._resuming = true;
        ctx.resume().then(() => {
          this._resuming = false;
          this._syncGain();
          if (this._musicPlaying && this.musicEnabled) {
            this._nextNoteTime = Math.max(this._nextNoteTime, ctx.currentTime + 0.05);
          }
        }).catch(() => {
          this._resuming = false;
        });
      } else {
        this._syncGain();
      }
    }

    _syncGain() {
      if (!this.masterGain || !this.ctx) return;
      const muted = this.userMuted || this.autoMuted;
      const target = muted ? 0 : Math.max(0, Math.min(1, this.volume));
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(target, now, 0.018);
    }

    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      this._syncGain();
    }

    setSfxEnabled(on) {
      this.sfxEnabled = Boolean(on);
    }

    setMusicEnabled(on) {
      this.musicEnabled = Boolean(on);
      if (!this.musicEnabled) {
        this.stopMusic();
      }
    }

    toggleMute() {
      this.userMuted = !this.userMuted;
      this._syncGain();
      return this.userMuted;
    }

    setAutoMuted(muted) {
      this.autoMuted = Boolean(muted);
      this._syncGain();
    }

    getState() {
      return {
        volume: Math.round(this.volume * 100),
        sfxEnabled: this.sfxEnabled,
        musicEnabled: this.musicEnabled,
        userMuted: this.userMuted,
        autoMuted: this.autoMuted,
      };
    }

    _withRunningCtx(cb) {
      const ctx = this._ensureContext();
      if (!ctx) return;
      if (ctx.state === 'running') {
        cb(ctx);
        return;
      }
      if (ctx.state === 'suspended') {
        const reqAt = performance.now();
        ctx.resume().then(() => {
          this._syncGain();
          if (performance.now() - reqAt <= 260 && ctx.state === 'running') {
            cb(ctx);
          }
        }).catch(() => {});
      }
    }

    _scheduleTone(ctx, freq, dur, type = 'triangle', peakGain = 0.16, delay = 0, slideTo = null) {
      const t0 = ctx.currentTime + Math.max(0, delay);
      const tAttack = t0 + Math.min(0.012, dur * 0.25);
      const tEnd = t0 + Math.max(0.03, dur);

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(40, freq), t0);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), tEnd);
      }

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(Math.max(0.001, peakGain), tAttack);
      gain.gain.exponentialRampToValueAtTime(0.0001, tEnd);
      gain.gain.linearRampToValueAtTime(0, tEnd + 0.008);

      osc.connect(gain);
      gain.connect(this.masterGain);

      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch (_) {}
      };
      osc.start(t0);
      osc.stop(tEnd + 0.015);
    }

    _scheduleNoiseBurst(ctx, centerFreq, q, dur, peakGain, delay = 0) {
      if (!this._noiseBuffer) return;
      const t0 = ctx.currentTime + Math.max(0, delay);
      const tEnd = t0 + Math.max(0.025, dur);

      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(centerFreq, t0);
      filter.Q.setValueAtTime(q, t0);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(peakGain, t0 + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);

      src.onended = () => {
        try {
          src.disconnect();
          filter.disconnect();
          gain.disconnect();
        } catch (_) {}
      };
      src.start(t0);
      src.stop(tEnd + 0.01);
    }

    play(name, opt = {}) {
      if (!this.sfxEnabled || this.userMuted || this.autoMuted) return;
      this._withRunningCtx((ctx) => {
        switch (name) {
          case 'click':
            this._scheduleTone(ctx, 640, 0.048, 'triangle', 0.13, 0, 820);
            break;

          case 'join':
            this._scheduleTone(ctx, 523.25, 0.08, 'triangle', 0.14, 0);
            this._scheduleTone(ctx, 659.25, 0.09, 'triangle', 0.14, 0.065);
            this._scheduleTone(ctx, 783.99, 0.14, 'sine', 0.16, 0.13);
            break;

          case 'leave':
            this._scheduleTone(ctx, 659.25, 0.08, 'sine', 0.11, 0);
            this._scheduleTone(ctx, 493.88, 0.12, 'sine', 0.11, 0.07);
            break;

          case 'start':
            [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
              this._scheduleTone(ctx, f, idx === 3 ? 0.24 : 0.10, 'triangle', 0.16, idx * 0.07);
            });
            break;

          case 'yourTurn':
            // Crisp unmistakably cheerful double-bell "your turn" sign chime
            this._scheduleTone(ctx, 783.99, 0.09, 'triangle', 0.16, 0);
            this._scheduleTone(ctx, 1046.5, 0.19, 'sine', 0.18, 0.08);
            this._scheduleTone(ctx, 1567.98, 0.14, 'sine', 0.07, 0.08);
            break;

          case 'turn':
            this._scheduleTone(ctx, 587.33, 0.07, 'sine', 0.08, 0, 659.25);
            break;

          case 'tick':
            this._scheduleTone(ctx, 980, 0.036, 'sine', 0.09, 0, 720);
            break;

          case 'dice':
            // 3 tactile dice shaker impacts synced cleanly to the 325ms dice tumble
            [0, 0.09, 0.18, 0.26].forEach((dl, i) => {
              this._scheduleNoiseBurst(ctx, 1300 + i * 240, 2.2, 0.042, 0.18, dl);
              this._scheduleTone(ctx, 290 + i * 45, 0.04, 'triangle', 0.10, dl, 210);
            });
            break;

          case 'step': {
            const idx = Math.max(0, Number(opt.stepIdx) || 0);
            const freq = 440 * Math.pow(1.055, Math.min(8, idx));
            this._scheduleTone(ctx, freq, 0.055, 'triangle', 0.13, 0, freq * 1.18);
            break;
          }

          case 'unlock':
            [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
              this._scheduleTone(ctx, f, idx === 3 ? 0.18 : 0.08, 'triangle', 0.15, idx * 0.055);
            });
            break;

          case 'safe':
            this._scheduleTone(ctx, 587.33, 0.11, 'sine', 0.13, 0);
            this._scheduleTone(ctx, 880.0, 0.12, 'sine', 0.14, 0.06);
            this._scheduleTone(ctx, 1174.66, 0.18, 'sine', 0.12, 0.12);
            break;

          case 'capture':
            // Crisp Ludo King cut punch + triumphant counter accent (no harsh buzz)
            this._scheduleTone(ctx, 680, 0.11, 'triangle', 0.20, 0, 190);
            this._scheduleNoiseBurst(ctx, 900, 1.4, 0.07, 0.16, 0.02);
            this._scheduleTone(ctx, 587.33, 0.09, 'triangle', 0.15, 0.10);
            this._scheduleTone(ctx, 880.0, 0.18, 'triangle', 0.17, 0.17);
            break;

          case 'bonus':
            this._scheduleTone(ctx, 880.0, 0.08, 'sine', 0.13, 0);
            this._scheduleTone(ctx, 1174.66, 0.14, 'sine', 0.14, 0.065);
            break;

          case 'home':
            [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((f, idx) => {
              this._scheduleTone(ctx, f, idx === 4 ? 0.28 : 0.10, 'triangle', 0.16, idx * 0.065);
            });
            break;

          case 'timeout':
            this._scheduleTone(ctx, 440, 0.09, 'sine', 0.12, 0);
            this._scheduleTone(ctx, 329.63, 0.14, 'sine', 0.12, 0.085);
            break;

          case 'win':
            [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5].forEach((f, idx) => {
              const dur = idx === 5 ? 0.42 : 0.12;
              this._scheduleTone(ctx, f, dur, 'triangle', 0.18, idx * 0.105);
              if (idx === 5) {
                this._scheduleTone(ctx, 523.25, 0.42, 'sine', 0.12, idx * 0.105);
                this._scheduleTone(ctx, 783.99, 0.42, 'sine', 0.10, idx * 0.105);
              }
            });
            break;
        }
      });
    }

    /**
     * Schedule an exact, frame-jitter-free sequence of pawn hop taps onto WebAudio hardware clock.
     */
    playHopSequence(steps, durationMs) {
      this.clearHopSequences();
      if (!this.sfxEnabled || this.userMuted || this.autoMuted) return;
      const count = Math.max(1, Math.min(6, Number(steps) || 1));
      const stepDelaySec = Math.max(0.055, (durationMs / 1000) / count);

      this._withRunningCtx((ctx) => {
        for (let i = 0; i < count; i++) {
          const freq = 450 * Math.pow(1.06, i);
          this._scheduleTone(ctx, freq, 0.052, 'triangle', 0.13, i * stepDelaySec, freq * 1.18);
        }
      });
    }

    clearHopSequences() {
      for (const id of this._hopTimers) global.clearTimeout(id);
      this._hopTimers.clear();
    }

    startMusic() {
      this.stopMusic();
      if (!this.musicEnabled) return;
      this._musicPlaying = true;
      const ctx = this._ensureContext();
      if (ctx) {
        this._nextNoteTime = ctx.currentTime + 0.08;
      }
      this._musicTimer = global.setInterval(() => this._scheduleMusicAhead(), LOOKAHEAD_MS);
      this._scheduleMusicAhead();
    }

    _scheduleMusicAhead() {
      if (!this._musicPlaying || !this.musicEnabled || this.userMuted || this.autoMuted) return;
      const ctx = this._ensureContext();
      if (!ctx || ctx.state !== 'running') return;

      const now = ctx.currentTime;
      // If backgrounded / frame-stalled, snap forward cleanly rather than dumping piled-up notes
      if (this._nextNoteTime < now - 0.15 || this._nextNoteTime === 0) {
        this._nextNoteTime = now + 0.05;
      }

      while (this._nextNoteTime < now + SCHEDULE_AHEAD_SEC) {
        const stepObj = MELODY_PATTERN[this._musicStep % MELODY_PATTERN.length];
        if (stepObj.n > 0) {
          this._scheduleMusicNote(ctx, stepObj.n, stepObj.d, this._nextNoteTime);
        }
        this._nextNoteTime += STEP_SEC;
        this._musicStep++;
      }
    }

    _scheduleMusicNote(ctx, freq, dur, t0) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.026, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      gain.gain.linearRampToValueAtTime(0, t0 + dur + 0.008);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch (_) {}
      };
      osc.start(t0);
      osc.stop(t0 + dur + 0.015);
    }

    stopMusic() {
      this._musicPlaying = false;
      if (this._musicTimer) {
        global.clearInterval(this._musicTimer);
        this._musicTimer = null;
      }
    }
  }

  global.LudoAudio = new SoundManager();
})(window);
