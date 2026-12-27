/**
 * audio.js — Pure WebAudio Chiptune & Board SFX Synthesizer for Ludo Arena
 * Zero external audio assets; auto-mutes immediately when Free4Talk minimizes the iframe.
 */
(function (global) {
  'use strict';

  const MELODY_NOTES = [
    261.63, 329.63, 392.0, 523.25, 440.0, 392.0, 329.63, 293.66,
    261.63, 329.63, 392.0, 493.88, 440.0, 349.23, 329.63, 293.66,
  ];

  class SoundManager {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.volume = 0.5;
      this.sfxEnabled = true;
      this.musicEnabled = true;
      this.userMuted = false;
      this.autoMuted = false;
      this._musicTimer = null;
      this._step = 0;
    }

    _ensureContext() {
      if (this.ctx) return this.ctx;
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
        this.masterGain = this.ctx.createGain();
        this.masterGain.connect(this.ctx.destination);
        this._syncGain();
      } catch (_) {
        this.ctx = null;
      }
      return this.ctx;
    }

    unlock() {
      const ctx = this._ensureContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      this._syncGain();
    }

    _syncGain() {
      if (!this.masterGain || !this.ctx) return;
      const muted = this.userMuted || this.autoMuted;
      const target = muted ? 0 : Math.max(0, Math.min(1, this.volume));
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.02);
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

    _tone(freq, dur, type = 'triangle', gainVal = 0.16, delay = 0, slideTo = null) {
      if (!this.sfxEnabled || this.userMuted || this.autoMuted) return;
      const ctx = this._ensureContext();
      if (!ctx || ctx.state === 'suspended') return;
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t0 + dur);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(gainVal, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }

    play(name) {
      if (!this.sfxEnabled || this.userMuted || this.autoMuted) return;
      switch (name) {
        case 'click':
          this._tone(540, 0.055, 'sine', 0.12, 0, 680);
          break;
        case 'dice':
          this._tone(240, 0.045, 'square', 0.08, 0, 320);
          this._tone(310, 0.045, 'square', 0.08, 0.06, 220);
          this._tone(390, 0.055, 'triangle', 0.10, 0.12, 480);
          break;
        case 'step':
          this._tone(420, 0.06, 'triangle', 0.11, 0, 520);
          break;
        case 'unlock':
          this._tone(440, 0.08, 'triangle', 0.14, 0);
          this._tone(554.37, 0.08, 'triangle', 0.14, 0.07);
          this._tone(659.25, 0.14, 'triangle', 0.16, 0.14);
          break;
        case 'safe':
          this._tone(587.33, 0.09, 'sine', 0.14, 0);
          this._tone(880, 0.14, 'sine', 0.14, 0.08);
          break;
        case 'capture':
          this._tone(280, 0.12, 'sawtooth', 0.16, 0, 110);
          this._tone(660, 0.10, 'triangle', 0.15, 0.08);
          this._tone(880, 0.16, 'triangle', 0.16, 0.15);
          break;
        case 'home':
          [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
            this._tone(f, 0.13, 'triangle', 0.15, idx * 0.075);
          });
          break;
        case 'turn':
          this._tone(493.88, 0.07, 'sine', 0.10, 0);
          this._tone(659.25, 0.09, 'sine', 0.10, 0.06);
          break;
        case 'kick':
          this._tone(240, 0.14, 'sawtooth', 0.12, 0, 130);
          break;
        case 'win':
          [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5].forEach((f, idx) => {
            this._tone(f, idx === 5 ? 0.35 : 0.13, 'triangle', 0.18, idx * 0.11);
          });
          break;
      }
    }

    startMusic() {
      this.stopMusic();
      if (!this.musicEnabled) return;
      this._musicTimer = global.setInterval(() => {
        if (!this.musicEnabled || this.userMuted || this.autoMuted) return;
        const ctx = this._ensureContext();
        if (!ctx || ctx.state !== 'running') return;
        const note = MELODY_NOTES[this._step % MELODY_NOTES.length];
        this._step++;
        const t0 = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(note, t0);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(0.032, t0 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.32);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.35);
      }, 360);
    }

    stopMusic() {
      if (this._musicTimer) {
        global.clearInterval(this._musicTimer);
        this._musicTimer = null;
      }
    }
  }

  global.LudoAudio = new SoundManager();
})(window);
