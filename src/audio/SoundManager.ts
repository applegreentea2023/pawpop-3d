import type { AnimalId } from '../game/types';

interface BgmTheme {
  bpm: number;
  melody: number[]; // MIDI notes (0 = rest)
  bass: number[]; // MIDI notes per bar (16 steps total, 1 chord/4 steps)
  chords: number[][]; // MIDI chord tones per 4-step beat group
  melodyWave: OscillatorType;
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// 6 cozy Nintendo / Animal-Crossing-inspired 16-step (eighth-note) looping BGM themes!
const BGM_THEMES: Record<AnimalId, BgmTheme> = {
  // Cat Café: warm C major cozy bounce (116 BPM)
  cat: {
    bpm: 116,
    melodyWave: 'triangle',
    melody: [72, 0, 76, 79, 81, 0, 79, 76, 77, 0, 74, 77, 76, 74, 72, 0],
    bass: [48, 55, 53, 55],
    chords: [
      [60, 64, 67],
      [60, 64, 67],
      [65, 69, 72],
      [62, 65, 67],
    ],
  },
  // Dog Park: sunny G major cheerful trot (124 BPM)
  dog: {
    bpm: 124,
    melodyWave: 'triangle',
    melody: [67, 71, 74, 0, 79, 76, 74, 71, 72, 0, 76, 79, 78, 76, 74, 0],
    bass: [55, 50, 48, 50],
    chords: [
      [62, 67, 71],
      [62, 67, 71],
      [60, 64, 67],
      [62, 66, 69],
    ],
  },
  // Bunny Candy House: dreamy F major sparkling arpeggios (120 BPM)
  bunny: {
    bpm: 120,
    melodyWave: 'sine',
    melody: [77, 81, 84, 81, 79, 76, 79, 0, 74, 77, 81, 77, 79, 76, 77, 0],
    bass: [53, 48, 50, 48],
    chords: [
      [65, 69, 72],
      [60, 64, 67],
      [62, 65, 69],
      [60, 64, 67],
    ],
  },
  // Panda Onsen: peaceful D major pentatonic kalimba (108 BPM)
  panda: {
    bpm: 108,
    melodyWave: 'sine',
    melody: [74, 0, 78, 81, 86, 0, 81, 78, 76, 0, 74, 76, 78, 0, 74, 0],
    bass: [50, 57, 55, 57],
    chords: [
      [62, 66, 69],
      [62, 66, 69],
      [59, 62, 67],
      [61, 64, 69],
    ],
  },
  // Penguin Ice Kingdom: crystalline Eb major winter music-box (114 BPM)
  penguin: {
    bpm: 114,
    melodyWave: 'sine',
    melody: [75, 79, 82, 0, 84, 82, 79, 75, 77, 80, 82, 0, 79, 77, 75, 0],
    bass: [51, 48, 53, 46],
    chords: [
      [63, 67, 70],
      [60, 63, 67],
      [65, 68, 72],
      [62, 65, 70],
    ],
  },
  // Snake Jade Garden: enchanted A minor / C pentatonic groove (118 BPM)
  snake: {
    bpm: 118,
    melodyWave: 'triangle',
    melody: [69, 0, 72, 76, 79, 76, 74, 0, 72, 74, 76, 0, 74, 72, 69, 0],
    bass: [45, 48, 50, 52],
    chords: [
      [57, 60, 64],
      [60, 64, 67],
      [62, 65, 69],
      [59, 62, 64],
    ],
  },
  // Capybara Yuzu Onsen: super chill lo-fi F major pentatonic (104 BPM)
  capybara: {
    bpm: 104,
    melodyWave: 'sine',
    melody: [69, 0, 72, 74, 77, 0, 74, 72, 69, 0, 72, 69, 67, 0, 65, 0],
    bass: [53, 50, 46, 48],
    chords: [
      [60, 65, 69],
      [58, 62, 65],
      [58, 62, 67],
      [60, 64, 67],
    ],
  },
  // Fox Shrine: spirited Japanese Yo-scale pentatonic dance (126 BPM)
  fox: {
    bpm: 126,
    melodyWave: 'triangle',
    melody: [74, 76, 79, 81, 86, 0, 81, 79, 76, 79, 81, 0, 79, 76, 74, 0],
    bass: [50, 55, 57, 55],
    chords: [
      [62, 67, 69],
      [67, 69, 74],
      [64, 69, 71],
      [62, 67, 71],
    ],
  },
  // Owl Starry Library: twinkling celesta waltz-feel (112 BPM)
  owl: {
    bpm: 112,
    melodyWave: 'sine',
    melody: [76, 79, 83, 84, 83, 79, 76, 0, 74, 78, 81, 83, 81, 78, 76, 0],
    bass: [52, 48, 50, 47],
    chords: [
      [64, 67, 71],
      [60, 64, 67],
      [62, 66, 69],
      [59, 63, 66],
    ],
  },
};

export class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private bgmMuted = false;
  private bgmTheme: AnimalId = 'cat';
  private feverActive = false;

  private bgmMasterGain: GainNode | null = null;
  private bgmFilter: BiquadFilterNode | null = null;
  private bgmTimer: number | null = null;
  private bgmNextNoteTime = 0;
  private bgmStep = 0;
  private bgmRunning = false;
  private visibilityBound = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncBgmGain();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setBgmMuted(muted: boolean): void {
    this.bgmMuted = muted;
    this.syncBgmGain();
    if (!muted && !this.muted && this.ctx) {
      this.startBgmScheduler();
    }
  }

  isBgmMuted(): boolean {
    return this.bgmMuted;
  }

  setBgmTheme(animalId: AnimalId): void {
    this.bgmTheme = animalId;
  }

  setFeverMode(active: boolean): void {
    this.feverActive = active;
    if (this.ctx && this.bgmFilter) {
      this.bgmFilter.frequency.setTargetAtTime(active ? 3600 : 2200, this.ctx.currentTime, 0.15);
    }
  }

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.bgmFilter = this.ctx.createBiquadFilter();
        this.bgmFilter.type = 'lowpass';
        this.bgmFilter.frequency.value = 2200;
        this.bgmFilter.Q.value = 0.7;

        this.bgmMasterGain = this.ctx.createGain();
        this.bgmMasterGain.gain.value = this.muted || this.bgmMuted ? 0 : 0.11;
        this.bgmFilter.connect(this.bgmMasterGain).connect(this.ctx.destination);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.visibilityBound && typeof document !== 'undefined') {
      this.visibilityBound = true;
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) {
          void this.ctx.suspend();
        } else if (!this.muted) {
          void this.ctx.resume();
          this.bgmNextNoteTime = this.ctx.currentTime + 0.08;
        }
      });
    }
    this.startBgmScheduler();
  }

  private syncBgmGain(): void {
    if (!this.ctx || !this.bgmMasterGain) return;
    const target = this.muted || this.bgmMuted ? 0 : 0.11;
    const now = this.ctx.currentTime;
    this.bgmMasterGain.gain.cancelScheduledValues(now);
    this.bgmMasterGain.gain.setTargetAtTime(target, now, 0.08);
  }

  private startBgmScheduler(): void {
    if (!this.ctx || this.bgmRunning) return;
    this.bgmRunning = true;
    this.bgmNextNoteTime = this.ctx.currentTime + 0.1;

    this.bgmTimer = window.setInterval(() => {
      if (!this.ctx || !this.bgmFilter || this.ctx.state !== 'running') return;
      const lookahead = 0.18;
      while (this.bgmNextNoteTime < this.ctx.currentTime + lookahead) {
        this.scheduleBgmStep(this.bgmStep, this.bgmNextNoteTime);
        const theme = BGM_THEMES[this.bgmTheme];
        const bpm = theme.bpm * (this.feverActive ? 1.16 : 1.0);
        const eighthDur = 60 / bpm / 2;
        this.bgmNextNoteTime += eighthDur;
        this.bgmStep = (this.bgmStep + 1) % 16;
      }
    }, 80);
  }

  private scheduleBgmStep(step: number, time: number): void {
    if (!this.ctx || !this.bgmFilter || this.muted || this.bgmMuted) return;
    const theme = BGM_THEMES[this.bgmTheme];
    const barBeat = Math.floor(step / 4);
    const eighthDur = 60 / theme.bpm / 2;

    // 1. Cute marimba/music-box melody voice
    const note = theme.melody[step];
    if (note > 0) {
      const hz = midiToHz(note);
      const osc = this.ctx.createOscillator();
      const harm = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const harmGain = this.ctx.createGain();

      osc.type = theme.melodyWave;
      osc.frequency.setValueAtTime(hz, time);
      harm.type = 'sine';
      harm.frequency.setValueAtTime(hz * 2, time);

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.42, time + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 1.65);

      harmGain.gain.setValueAtTime(0.001, time);
      harmGain.gain.linearRampToValueAtTime(0.09, time + 0.01);
      harmGain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 0.9);

      osc.connect(gain).connect(this.bgmFilter);
      harm.connect(harmGain).connect(this.bgmFilter);
      osc.start(time);
      osc.stop(time + eighthDur * 1.7);
      harm.start(time);
      harm.stop(time + eighthDur * 0.95);
    }

    // 2. Soft bouncy bass on each beat (steps 0, 4, 8, 12)
    if (step % 4 === 0) {
      const bassNote = theme.bass[barBeat];
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToHz(bassNote), time);
      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.32, time + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 3.4);
      osc.connect(gain).connect(this.bgmFilter);
      osc.start(time);
      osc.stop(time + eighthDur * 3.5);
    }

    // 3. Gentle warm chord pluck on off-beats (steps 2, 6, 10, 14)
    if (step % 4 === 2) {
      const chord = theme.chords[barBeat];
      chord.forEach((m, idx) => {
        if (!this.ctx || !this.bgmFilter) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(midiToHz(m), time + idx * 0.012);
        gain.gain.setValueAtTime(0.001, time + idx * 0.012);
        gain.gain.linearRampToValueAtTime(0.11, time + idx * 0.012 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 2.2);
        osc.connect(gain).connect(this.bgmFilter);
        osc.start(time + idx * 0.012);
        osc.stop(time + eighthDur * 2.3);
      });
    }
  }

  public dispose(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.bgmRunning = false;
  }

  private getContext(): AudioContext | null {
    if (this.muted) return null;
    this.unlock();
    return this.ctx;
  }

  playShoot(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playWallBounce(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.07);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playSnap(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.06);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playSwap(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(380, now);
    osc.frequency.exponentialRampToValueAtTime(580, now + 0.09);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playPop(chainStep: number): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
    const freq = scale[Math.min(chainStep, scale.length - 1)] * (0.98 + Math.random() * 0.04);
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.85, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.4, now + 0.055);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playDrop(index: number): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const base = 700 + (index % 6) * 85;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.25, now + 0.07);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playBomb(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Low boom
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.38);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.42);

    // Filtered noise burst
    this.playNoiseBurst(0.28, 850, 0.2);
  }

  playLightning(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1600, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.22);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);

    this.playNoiseBurst(0.16, 2600, 0.16);
  }

  playRainbow(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((f, idx) => {
      const now = ctx.currentTime + idx * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    });
  }

  playIceCrack(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [1850, 2400].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, now + i * 0.02);
      osc.frequency.exponentialRampToValueAtTime(f * 0.55, now + 0.08 + i * 0.02);
      gain.gain.setValueAtTime(0.05, now + i * 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09 + i * 0.02);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.02);
      osc.stop(now + 0.1 + i * 0.02);
    });
  }

  playSkillReady(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const notes = [659.25, 880, 1174.66];
    notes.forEach((f, idx) => {
      const now = ctx.currentTime + idx * 0.06;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.28);
    });
  }

  playUltimate(animalId: AnimalId): void {
    if (animalId === 'cat' || animalId === 'panda') {
      this.playBomb();
      this.playRainbow();
    } else if (animalId === 'dog') {
      this.playLightning();
      this.playRainbow();
    } else if (animalId === 'bunny') {
      this.playRainbow();
    } else if (animalId === 'snake') {
      // Shimmering emerald serpent sweep + harmonic chime
      const ctx = this.getContext();
      if (ctx) {
        const now = ctx.currentTime;
        const sweep = ctx.createOscillator();
        const sweepGain = ctx.createGain();
        sweep.type = 'sine';
        sweep.frequency.setValueAtTime(340, now);
        sweep.frequency.exponentialRampToValueAtTime(980, now + 0.16);
        sweep.frequency.exponentialRampToValueAtTime(620, now + 0.34);
        sweepGain.gain.setValueAtTime(0.001, now);
        sweepGain.gain.linearRampToValueAtTime(0.16, now + 0.03);
        sweepGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        sweep.connect(sweepGain).connect(ctx.destination);
        sweep.start(now);
        sweep.stop(now + 0.4);
      }
      this.playRainbow();
    } else if (animalId === 'fox') {
      this.playLightning();
      this.playBomb();
    } else if (animalId === 'capybara') {
      this.playRainbow();
      this.playDrop(2);
    } else if (animalId === 'owl') {
      this.playIceCrack();
      this.playSkillReady();
    } else {
      this.playIceCrack();
      this.playRainbow();
    }
  }

  playChainBreak(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [980, 1420].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, now + i * 0.035);
      osc.frequency.exponentialRampToValueAtTime(f * 0.45, now + 0.1 + i * 0.035);
      gain.gain.setValueAtTime(0.06, now + i * 0.035);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11 + i * 0.035);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.035);
      osc.stop(now + 0.12 + i * 0.035);
    });
    this.playNoiseBurst(0.08, 3200, 0.06);
  }

  playPortalWarp(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.24);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  playBossHit(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.16);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playFeverStart(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach((f, i) => {
      const now = ctx.currentTime + i * 0.05;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    });
  }

  playCoin(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [987.77, 1318.51].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.06);
      gain.gain.setValueAtTime(0.001, now + i * 0.06);
      gain.gain.linearRampToValueAtTime(0.12, now + i * 0.06 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.2);
    });
  }

  playCeilingWarn(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    // Crisp quick triple wooden/mechanical rattle so the player hears the ceiling trembling!
    [0, 0.085, 0.17].forEach((offset, idx) => {
      const now = ctx.currentTime + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = idx % 2 === 0 ? 165 : 210;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.62, now + 0.065);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.075);
    });
    this.playNoiseBurst(0.18, 920, 0.055);
  }

  playCeilingDrop(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(80, now + 0.24);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  playWin(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5, 1318.51];
    const times = [0, 0.09, 0.18, 0.27, 0.4, 0.48, 0.57];
    notes.forEach((f, idx) => {
      const now = ctx.currentTime + times[idx];
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);
    });
  }

  playLose(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const notes = [440, 392, 349.23, 293.66];
    notes.forEach((f, idx) => {
      const now = ctx.currentTime + idx * 0.13;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.28);
    });
  }

  private playNoiseBurst(duration: number, cutoffHz: number, volume: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const sampleCount = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.35));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoffHz;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start();
  }
}
