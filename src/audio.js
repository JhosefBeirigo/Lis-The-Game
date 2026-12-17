(function (G) {
  'use strict';

  function encodePathSegments(rawPath) {
    return String(rawPath)
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
  }

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      try {
        if (typeof localStorage !== 'undefined') {
          this.muted = localStorage.getItem('lis_game_muted') === '1';
        }
      } catch (_) {}

      // Dual-mode soundtrack state ('menu' -> 8-bit, 'gameplay' -> full original or 8-bit if user prefers)
      this.trackIndex = 0;
      this.musicMode = 'menu';
      this.prefer8bit = false;
      try {
        if (typeof localStorage !== 'undefined') {
          this.prefer8bit = localStorage.getItem('lis_game_prefer_8bit') === '1';
        }
      } catch (_) {}
      this.musicUnlocked = false;
      this.bgHidden = false;
      this.menuVolume = 0.42;
      this.gameplayVolume = 0.55;
      this._bgm = null;
      this._currentSrc = '';
      this._loadSeq = 0;
      this._pendingLoad = false;
      this._fadeRaf = null;
      this._errorRetries = 0;
      this.onTrackChange = null;
      this.onMusicUnlocked = null;
    }

    _ensureCtx() {
      if (this.muted || typeof window === 'undefined') return null;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    _getTracks() {
      return Array.isArray(G.SOUNDTRACK) ? G.SOUNDTRACK : [];
    }

    getCurrentTrack() {
      const tracks = this._getTracks();
      if (!tracks.length) return null;
      return tracks[this.trackIndex % tracks.length];
    }

    _cancelFade() {
      if (this._fadeRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._fadeRaf);
      }
      this._fadeRaf = null;
    }

    _ensureBgmElement() {
      if (this._bgm || typeof Audio === 'undefined') return this._bgm;
      const el = new Audio();
      el.preload = 'metadata';
      el.loop = false;
      el.addEventListener('ended', () => {
        this._errorRetries = 0;
        this.nextTrack(false);
      });
      el.addEventListener('error', () => {
        this._pendingLoad = false;
        const tracks = this._getTracks();
        if (tracks.length > 1 && this._errorRetries < tracks.length) {
          this._errorRetries++;
          this.nextTrack(false);
        }
      });
      this._bgm = el;
      return this._bgm;
    }

    isPlayingRetro() {
      return this._effectiveIsRetro();
    }

    _effectiveIsRetro() {
      return this.musicMode === 'menu' || this.prefer8bit;
    }

    _emitTrackChange() {
      if (typeof this.onTrackChange === 'function') {
        this.onTrackChange(this.getCurrentTrack(), this._effectiveIsRetro() ? '16bit' : 'full');
      }
    }

    _targetVolume() {
      return this._effectiveIsRetro() ? this.menuVolume : this.gameplayVolume;
    }

    _fadeInBgm(targetVol) {
      const bgm = this._bgm;
      if (!bgm) return;
      this._cancelFade();
      if (typeof requestAnimationFrame !== 'function') {
        bgm.volume = targetVol;
        return;
      }
      const startTs = performance.now();
      const dur = 320;
      bgm.volume = 0.02;
      const step = (now) => {
        if (!this._bgm || this.muted || this.bgHidden || this._bgm.paused) {
          this._fadeRaf = null;
          return;
        }
        const t = Math.min(1, (now - startTs) / dur);
        bgm.volume = Math.min(targetVol, 0.02 + (targetVol - 0.02) * t);
        if (t < 1) {
          this._fadeRaf = requestAnimationFrame(step);
        } else {
          this._fadeRaf = null;
        }
      };
      this._fadeRaf = requestAnimationFrame(step);
    }

    _attemptPlay(bgm, targetVol, withFade) {
      if (withFade) {
        this._fadeInBgm(targetVol);
      } else {
        this._cancelFade();
        bgm.volume = targetVol;
      }
      const playPromise = bgm.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            this._errorRetries = 0;
            this.musicUnlocked = true;
            if (typeof this.onMusicUnlocked === 'function') {
              this.onMusicUnlocked();
            }
          })
          .catch((err) => {
            if (err && err.name === 'NotAllowedError') {
              this.musicUnlocked = false;
            }
          });
      } else {
        this.musicUnlocked = true;
        if (typeof this.onMusicUnlocked === 'function') {
          this.onMusicUnlocked();
        }
      }
    }

    _playCurrentTrack(syncTimeSec) {
      const track = this.getCurrentTrack();
      if (!track) return;
      const bgm = this._ensureBgmElement();
      if (!bgm) return;

      const rawPath = this._effectiveIsRetro() ? (track.menuRetro || track.menu8bit) : track.full;
      const encodedUrl = encodePathSegments(rawPath);
      const needsSourceChange = this._currentSrc !== encodedUrl;

      this._emitTrackChange();

      if (this.muted || this.bgHidden || !this.musicUnlocked) {
        this._cancelFade();
        this._pendingLoad = false;
        if (needsSourceChange) {
          this._currentSrc = encodedUrl;
          bgm.src = encodedUrl;
        }
        bgm.pause();
        return;
      }

      const targetVol = this._targetVolume();

      if (!needsSourceChange) {
        // Do not interrupt an in-flight load or already playing track/fade
        if (this._pendingLoad || !bgm.paused) {
          return;
        }
        this._attemptPlay(bgm, targetVol, false);
        return;
      }

      const seq = ++this._loadSeq;
      this._pendingLoad = true;
      this._cancelFade();
      this._currentSrc = encodedUrl;
      bgm.pause();
      bgm.src = encodedUrl;

      const startPlayback = () => {
        if (seq !== this._loadSeq) return;
        this._pendingLoad = false;
        if (this.muted || this.bgHidden || !this.musicUnlocked) return;
        if (typeof syncTimeSec === 'number' && syncTimeSec > 0.35 && isFinite(bgm.duration) && bgm.duration > 3) {
          try {
            bgm.currentTime = Math.min(syncTimeSec, Math.max(0, bgm.duration - 2));
          } catch (_) {}
        }
        this._attemptPlay(bgm, targetVol, true);
      };

      if (typeof syncTimeSec === 'number' && syncTimeSec > 0.35) {
        bgm.addEventListener('loadedmetadata', startPlayback, { once: true });
        bgm.load();
      } else {
        bgm.load();
        startPlayback();
      }
    }

    unlockMusic() {
      this._ensureCtx();
      if (this.muted || this.bgHidden) return;
      // Fast no-op once unlocked and already playing or mid-load (prevents race conditions & DOM thrash)
      if (this.musicUnlocked && (this._pendingLoad || (this._bgm && !this._bgm.paused))) {
        return;
      }
      this.musicUnlocked = true;
      this._playCurrentTrack(null);
    }

    toggle8BitPreference() {
      this.prefer8bit = !this.prefer8bit;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('lis_game_prefer_8bit', this.prefer8bit ? '1' : '0');
        }
      } catch (_) {}

      const prevTime =
        this._bgm && (!this._bgm.paused || this._bgm.currentTime > 0.35)
          ? this._bgm.currentTime || 0
          : null;
      this.musicUnlocked = true;
      if (!this.muted && !this.bgHidden) {
        this._playCurrentTrack(prevTime);
      } else {
        this._emitTrackChange();
      }
      return this.prefer8bit;
    }

    setMusicMode(mode, syncTimestamp) {
      const normalized = mode === 'gameplay' ? 'gameplay' : 'menu';
      const prevWasRetro = this._effectiveIsRetro();
      this.musicMode = normalized;
      const nowIsRetro = this._effectiveIsRetro();
      const sourceChanged = prevWasRetro !== nowIsRetro;

      let prevTime = null;
      if (sourceChanged && syncTimestamp !== false && this._bgm && !this._bgm.paused) {
        prevTime = this._bgm.currentTime || 0;
      }
      if (sourceChanged) {
        this._playCurrentTrack(prevTime);
      } else if (
        this.musicUnlocked &&
        !this.muted &&
        !this.bgHidden &&
        !this._pendingLoad &&
        (!this._bgm || this._bgm.paused)
      ) {
        this._playCurrentTrack(null);
      } else {
        this._emitTrackChange();
      }
    }

    nextTrack(userInitiated) {
      const tracks = this._getTracks();
      if (!tracks.length) return null;
      if (userInitiated) this.musicUnlocked = true;
      this.trackIndex = (this.trackIndex + 1) % tracks.length;
      this._currentSrc = '';
      this._pendingLoad = false;
      this._playCurrentTrack(0);
      return this.getCurrentTrack();
    }

    prevTrack(userInitiated) {
      const tracks = this._getTracks();
      if (!tracks.length) return null;
      if (userInitiated) this.musicUnlocked = true;
      this.trackIndex = (this.trackIndex - 1 + tracks.length) % tracks.length;
      this._currentSrc = '';
      this._pendingLoad = false;
      this._playCurrentTrack(0);
      return this.getCurrentTrack();
    }

    setBackgroundHidden(hidden) {
      this.bgHidden = !!hidden;
      if (!this._bgm) return;
      if (this.bgHidden) {
        this._cancelFade();
        this._bgm.pause();
      } else if (this.musicUnlocked && !this.muted && !this._pendingLoad) {
        this._attemptPlay(this._bgm, this._targetVolume(), false);
      }
    }

    toggleMute() {
      this.muted = !this.muted;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('lis_game_muted', this.muted ? '1' : '0');
        }
      } catch (_) {}

      if (this.muted) {
        this._loadSeq++;
        this._cancelFade();
        this._pendingLoad = false;
        if (this._bgm) this._bgm.pause();
      } else {
        this._ensureCtx();
        this.musicUnlocked = true;
        this._playCurrentTrack(null);
      }
      return this.muted;
    }

    _tone(type, f0, f1, dur, vol, delay) {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime + (delay || 0);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, t0);
      if (f1 && f1 !== f0) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
      }
      gain.gain.setValueAtTime(vol, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.01);
    }

    playJump() {
      this._tone('square', 240, 540, 0.1, 0.07, 0);
    }

    playDoubleJump() {
      this._tone('square', 360, 740, 0.11, 0.07, 0);
      this._tone('triangle', 520, 880, 0.08, 0.05, 0.03);
    }

    playWallJump() {
      this._tone('square', 300, 640, 0.1, 0.07, 0);
      this._tone('triangle', 190, 420, 0.07, 0.06, 0);
    }

    playDash() {
      this._tone('sawtooth', 420, 140, 0.12, 0.075, 0);
      this._tone('triangle', 680, 260, 0.1, 0.05, 0.01);
    }

    playLand() {
      this._tone('triangle', 130, 65, 0.055, 0.08, 0);
    }

    playSpring() {
      this._tone('square', 220, 880, 0.19, 0.08, 0);
      this._tone('triangle', 440, 1040, 0.14, 0.06, 0.04);
    }

    playCrumble() {
      this._tone('sawtooth', 160, 55, 0.14, 0.06, 0);
    }

    playHeart() {
      this._tone('square', 587.33, 587.33, 0.07, 0.07, 0);
      this._tone('square', 880, 1046.5, 0.13, 0.07, 0.06);
    }

    playCheckpoint() {
      this._tone('triangle', 440, 659.25, 0.1, 0.07, 0);
      this._tone('triangle', 659.25, 880, 0.14, 0.07, 0.08);
    }

    playDeath() {
      this._tone('sawtooth', 290, 75, 0.22, 0.09, 0);
      this._tone('square', 190, 55, 0.22, 0.06, 0.03);
    }

    playSelect() {
      this._tone('square', 520, 680, 0.06, 0.05, 0);
    }

    playKissVictory() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5];
      const times = [0, 0.08, 0.16, 0.25, 0.37, 0.46];
      const durs = [0.1, 0.1, 0.1, 0.14, 0.1, 0.32];
      for (let i = 0; i < notes.length; i++) {
        this._tone('triangle', notes[i], notes[i] * 1.01, durs[i], 0.09, times[i]);
        this._tone('square', notes[i] * 0.5, notes[i] * 0.5, durs[i], 0.035, times[i]);
      }
      this._tone('sine', 420, 940, 0.07, 0.07, 0.22);
    }
  }

  G.encodePathSegments = encodePathSegments;
  G.SoundEngine = SoundEngine;
})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));
