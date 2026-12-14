// Lightweight procedural Web Audio sound effects (no external audio assets needed)

class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('hc_muted') === '1';
  }

  _ensureCtx() {
    if (this.muted) return null;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('hc_muted', this.muted ? '1' : '0');
    return this.muted;
  }

  _tone({ freq = 440, endFreq = null, duration = 0.1, type = 'triangle', gain = 0.12, delay = 0 } = {}) {
    const ctx = this._ensureCtx();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(gain, now + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playTap() {
    this._tone({ freq: 520, endFreq: 320, duration: 0.06, type: 'sine', gain: 0.09 });
  }

  playLock() {
    this._tone({ freq: 440, endFreq: 660, duration: 0.08, type: 'triangle', gain: 0.1 });
  }

  playTick() {
    this._tone({ freq: 680, endFreq: 520, duration: 0.045, type: 'sine', gain: 0.06 });
  }

  playRun(runs) {
    if (runs >= 6) {
      // Crisp bat crack + 6 fanfare
      this._tone({ freq: 220, endFreq: 95, duration: 0.08, type: 'square', gain: 0.12 });
      this._tone({ freq: 523.25, duration: 0.12, type: 'triangle', gain: 0.11, delay: 0.04 });
      this._tone({ freq: 659.25, duration: 0.14, type: 'triangle', gain: 0.11, delay: 0.11 });
      this._tone({ freq: 783.99, duration: 0.24, type: 'triangle', gain: 0.13, delay: 0.18 });
    } else if (runs >= 4) {
      this._tone({ freq: 240, endFreq: 110, duration: 0.07, type: 'triangle', gain: 0.11 });
      this._tone({ freq: 587.33, duration: 0.15, type: 'sine', gain: 0.11, delay: 0.04 });
      this._tone({ freq: 739.99, duration: 0.18, type: 'sine', gain: 0.1, delay: 0.1 });
    } else {
      this._tone({ freq: 290 + runs * 45, endFreq: 180, duration: 0.08, type: 'triangle', gain: 0.09 });
    }
  }

  playWicket() {
    this._tone({ freq: 280, endFreq: 75, duration: 0.22, type: 'sawtooth', gain: 0.12 });
    this._tone({ freq: 195, endFreq: 65, duration: 0.28, type: 'square', gain: 0.09, delay: 0.07 });
  }

  playToss() {
    this._tone({ freq: 1180, endFreq: 1640, duration: 0.12, type: 'sine', gain: 0.1 });
    this._tone({ freq: 1560, endFreq: 1980, duration: 0.16, type: 'triangle', gain: 0.09, delay: 0.08 });
    this._tone({ freq: 1320, duration: 0.22, type: 'sine', gain: 0.08, delay: 0.18 });
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this._tone({ freq: f, duration: 0.22, type: 'triangle', gain: 0.12, delay: i * 0.09 });
    });
  }
}

export const sfx = new SoundFX();
