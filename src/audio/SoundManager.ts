import type { AnimalId } from '../game/types';
import {
  BGM_THEMES,
  type BgmTheme,
  type BgmThemeId,
  type DrumHit,
  type LeadInstrument,
} from './bgmThemes';

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const ARP_INDEX_PATTERNS: Record<BgmTheme['arpStyle'], number[]> = {
  up: [-1, 0, -1, 1],
  updown: [-1, 1, -1, 2],
  waltz: [-1, 1, 2, -1],
  pluck: [-1, 2, -1, 1],
  bossa: [-1, -1, 1, -1],
  sparkle: [-1, 2, -1, 0],
};

/**
 * Generates a warm, silky stereo algorithmic concert-room impulse response
 * entirely in memory using 1-pole damped stereo noise (zero external audio files).
 */
function createReverbImpulse(ctx: AudioContext, durationSec = 1.35, decay = 2.6): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const preDelaySamples = Math.floor(sampleRate * 0.014);
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      if (i < preDelaySamples) {
        data[i] = 0;
        continue;
      }
      const progress = (i - preDelaySamples) / Math.max(1, length - preDelaySamples);
      const env = Math.pow(1 - progress, decay);
      // Gentle warm 1-pole lowpass damping removes metallic harshness
      const white = Math.random() * 2 - 1;
      const damp = 0.24 - progress * 0.14;
      lp = lp + (white - lp) * Math.max(0.06, damp);
      data[i] = lp * env;
    }
  }
  return buffer;
}

export class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private bgmMuted = false;
  private bgmTheme: BgmThemeId = 'title';
  private feverActive = false;
  private dangerActive = false;

  // BGM & Reverb DSP buses
  private bgmMasterGain: GainNode | null = null;
  private bgmFilter: BiquadFilterNode | null = null;
  private bgmMelodicDry: GainNode | null = null;
  private bgmMelodicRevSend: GainNode | null = null;
  private bgmDrumBus: BiquadFilterNode | null = null;
  private bgmDrumDry: GainNode | null = null;
  private bgmDrumRevSend: GainNode | null = null;
  private bgmConvolver: ConvolverNode | null = null;
  private bgmReverbOut: GainNode | null = null;
  private bgmCompressor: DynamicsCompressorNode | null = null;

  // SFX stereo bus with subtle hall shimmer
  private sfxMasterGain: GainNode | null = null;
  private sfxReverbSend: GainNode | null = null;

  // Pre-built additive custom waveforms & shared noise buffer
  private waveWarmPiano: PeriodicWave | null = null;
  private wavePluck: PeriodicWave | null = null;
  private waveFlute: PeriodicWave | null = null;
  private sharedNoiseBuffer: AudioBuffer | null = null;

  private bgmTimer: number | null = null;
  private bgmNextNoteTime = 0;
  private bgmStep = 0;
  private bgmCycle = 0;
  private bgmRunning = false;
  private visibilityBound = false;

  isAudioRunning(): boolean {
    return this.ctx?.state === 'running';
  }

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

  setBgmTheme(themeId: BgmThemeId): void {
    if (this.bgmTheme !== themeId) {
      this.bgmTheme = themeId;
      this.bgmStep = 0;
      this.bgmCycle = 0;
    }
  }

  private syncBgmFilter(): void {
    if (!this.ctx || !this.bgmFilter) return;
    const targetHz = this.feverActive ? 4600 : this.dangerActive ? 3400 : 2800;
    this.bgmFilter.frequency.setTargetAtTime(targetHz, this.ctx.currentTime, 0.16);
  }

  setFeverMode(active: boolean): void {
    if (this.feverActive === active) return;
    this.feverActive = active;
    this.syncBgmFilter();
  }

  setDangerMode(active: boolean): void {
    if (this.dangerActive === active) return;
    this.dangerActive = active;
    this.syncBgmFilter();
  }

  private buildCustomWaves(ctx: AudioContext): void {
    if (typeof ctx.createPeriodicWave !== 'function') return;
    const pianoReal = new Float32Array([0, 0, 0, 0, 0, 0, 0]);
    const pianoImag = new Float32Array([0, 1.0, 0.42, 0.18, 0.08, 0.04, 0.02]);
    this.waveWarmPiano = ctx.createPeriodicWave(pianoReal, pianoImag, { disableNormalization: false });

    const pluckReal = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0]);
    const pluckImag = new Float32Array([0, 1.0, 0.65, 0.42, 0.25, 0.15, 0.09, 0.05]);
    this.wavePluck = ctx.createPeriodicWave(pluckReal, pluckImag, { disableNormalization: false });

    const fluteReal = new Float32Array([0, 0, 0, 0, 0]);
    const fluteImag = new Float32Array([0, 1.0, 0.26, 0.07, 0.02]);
    this.waveFlute = ctx.createPeriodicWave(fluteReal, fluteImag, { disableNormalization: false });
  }

  private connectPanned(node: AudioNode, pan: number, dest: AudioNode): void {
    if (!this.ctx || typeof this.ctx.createStereoPanner !== 'function') {
      node.connect(dest);
      return;
    }
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(panner).connect(dest);
  }

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      this.buildCustomWaves(ctx);

      // Shared stereo algorithmic room reverb
      this.bgmConvolver = ctx.createConvolver();
      this.bgmConvolver.buffer = createReverbImpulse(ctx, 1.35, 2.6);

      this.bgmReverbOut = ctx.createGain();
      this.bgmReverbOut.gain.value = 1.0;

      // Soft master mastering compressor
      this.bgmCompressor = ctx.createDynamicsCompressor();
      this.bgmCompressor.threshold.value = -16;
      this.bgmCompressor.knee.value = 18;
      this.bgmCompressor.ratio.value = 3;
      this.bgmCompressor.attack.value = 0.008;
      this.bgmCompressor.release.value = 0.16;

      this.bgmMasterGain = ctx.createGain();
      this.bgmMasterGain.gain.value = this.muted || this.bgmMuted ? 0 : 0.14;

      // Melodic bus: warm lowpass -> dry + lush hall reverb send
      this.bgmFilter = ctx.createBiquadFilter();
      this.bgmFilter.type = 'lowpass';
      this.bgmFilter.frequency.value = 2800;
      this.bgmFilter.Q.value = 0.6;

      this.bgmMelodicDry = ctx.createGain();
      this.bgmMelodicDry.gain.value = 0.84;
      this.bgmMelodicRevSend = ctx.createGain();
      this.bgmMelodicRevSend.gain.value = 0.26;

      this.bgmFilter.connect(this.bgmMelodicDry).connect(this.bgmMasterGain);
      this.bgmFilter.connect(this.bgmMelodicRevSend).connect(this.bgmConvolver);

      // Separate dry, tight percussion bus (zero muddy echoed drums!)
      this.bgmDrumBus = ctx.createBiquadFilter();
      this.bgmDrumBus.type = 'lowpass';
      this.bgmDrumBus.frequency.value = 6500;

      this.bgmDrumDry = ctx.createGain();
      this.bgmDrumDry.gain.value = 0.92;
      this.bgmDrumRevSend = ctx.createGain();
      this.bgmDrumRevSend.gain.value = 0.06;

      this.bgmDrumBus.connect(this.bgmDrumDry).connect(this.bgmMasterGain);
      this.bgmDrumBus.connect(this.bgmDrumRevSend).connect(this.bgmConvolver);

      this.bgmConvolver.connect(this.bgmReverbOut).connect(this.bgmMasterGain);
      this.bgmMasterGain.connect(this.bgmCompressor).connect(ctx.destination);

      // Shared SFX master with light stereo reverb shimmer
      this.sfxMasterGain = ctx.createGain();
      this.sfxMasterGain.gain.value = 1.0;
      this.sfxMasterGain.connect(ctx.destination);

      this.sfxReverbSend = ctx.createGain();
      this.sfxReverbSend.gain.value = 0.18;
      this.sfxReverbSend.connect(this.bgmConvolver);

      // Reusable 0.6s white noise buffer
      const len = Math.floor(ctx.sampleRate * 0.6);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.sharedNoiseBuffer = buf;
      this.syncBgmFilter();
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Autoplay may stay suspended until user gesture
      });
    }

    if (!this.visibilityBound && typeof document !== 'undefined') {
      this.visibilityBound = true;
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) {
          void this.ctx.suspend();
        } else if (!this.muted) {
          void this.ctx.resume().catch(() => undefined);
          this.bgmNextNoteTime = this.ctx.currentTime + 0.08;
        }
      });
    }

    this.startBgmScheduler();
  }

  private syncBgmGain(): void {
    if (!this.ctx || !this.bgmMasterGain) return;
    const target = this.muted || this.bgmMuted ? 0 : 0.14;
    const now = this.ctx.currentTime;
    this.bgmMasterGain.gain.cancelScheduledValues(now);
    this.bgmMasterGain.gain.setTargetAtTime(target, now, 0.08);
  }

  private startBgmScheduler(): void {
    if (!this.ctx || this.bgmRunning) return;
    this.bgmRunning = true;
    this.bgmNextNoteTime = this.ctx.currentTime + 0.08;

    this.bgmTimer = window.setInterval(() => {
      if (!this.ctx || !this.bgmFilter || this.ctx.state !== 'running') return;
      const lookahead = 0.2;
      while (this.bgmNextNoteTime < this.ctx.currentTime + lookahead) {
        const theme = BGM_THEMES[this.bgmTheme];
        const effectiveBpm =
          theme.bpm * (this.feverActive ? 1.15 : this.dangerActive ? 1.05 : 1.0);
        const eighthDur = 60 / effectiveBpm / 2;
        this.scheduleBgmStep(this.bgmStep, this.bgmNextNoteTime, eighthDur);
        this.bgmNextNoteTime += eighthDur;
        this.bgmStep = (this.bgmStep + 1) % 64;
        if (this.bgmStep === 0) this.bgmCycle++;
      }
    }, 70);
  }

  private scheduleBgmStep(step: number, time: number, eighthDur: number): void {
    if (!this.ctx || !this.bgmFilter || !this.bgmDrumBus || this.muted || this.bgmMuted) return;
    const theme = BGM_THEMES[this.bgmTheme];
    const t = time + (step % 2 === 1 ? eighthDur * theme.swing : 0);
    const chordIdx = Math.floor(step / 4) % theme.chords.length;
    const chord = theme.chords[chordIdx];

    // 1. Lead melody with distinct stereo-placed instrument synthesis
    const leadNote = theme.melody[step];
    if (leadNote > 0) {
      this.playLeadVoice(leadNote, t, eighthDur, theme.leadInstrument);
      // Sparkling upper-octave chime on loop 2+ section C turnaround
      if (this.bgmCycle % 2 === 1 && step >= 48 && step % 2 === 0) {
        this.playBellVoice(leadNote + 12, t + 0.012, eighthDur * 1.35, 0.055, 0.16);
      }
    }

    // 2. Soft answering counter-melody / harmony (panned slightly left)
    const counterNote = theme.counter[step];
    if (counterNote > 0) {
      const midi = this.feverActive ? counterNote + 12 : counterNote;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      if (this.waveFlute) {
        osc.setPeriodicWave(this.waveFlute);
      } else {
        osc.type = 'sine';
      }
      osc.frequency.setValueAtTime(midiToHz(midi), t);
      const peak = this.feverActive ? 0.12 : 0.105;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, t + eighthDur * 2.0);
      osc.connect(gain);
      this.connectPanned(gain, -0.22, this.bgmFilter);
      osc.start(t);
      osc.stop(t + eighthDur * 2.1);
    }

    // 3. Clean warm triad pad cushion on half-bar downbeats (zero muddy bleed!)
    if (step % 4 === 0) {
      chord.forEach((m, idx) => {
        if (!this.ctx || !this.bgmFilter) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        const st = t + idx * 0.009;
        osc.frequency.setValueAtTime(midiToHz(m), st);
        gain.gain.setValueAtTime(0.001, st);
        gain.gain.linearRampToValueAtTime(0.068, st + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, st + eighthDur * 2.9);
        osc.connect(gain);
        this.connectPanned(gain, idx === 0 ? -0.24 : idx === 2 ? 0.24 : 0, this.bgmFilter);
        osc.start(st);
        osc.stop(st + eighthDur * 3.0);
      });
    }

    // Sparse, airy plucked arpeggio (leaves room for melody!)
    const arpPat = ARP_INDEX_PATTERNS[theme.arpStyle];
    const arpIdx = arpPat[step % 4];
    if (arpIdx >= 0 && chord.length > 0) {
      const m = chord[arpIdx % chord.length] + (theme.arpStyle === 'sparkle' ? 12 : 0);
      this.playArpPluck(m, t, eighthDur, theme.arpStyle === 'sparkle' ? 0.07 : 0.088, 0.24);
    }

    // 4. Warm anchored bassline
    const bassNote = theme.bass[step];
    if (bassNote > 0) {
      const hz = midiToHz(bassNote);
      const osc = this.ctx.createOscillator();
      const sub = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      sub.type = 'sine';
      sub.frequency.setValueAtTime(hz, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.24, t + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.001, t + eighthDur * 2.2);
      osc.connect(gain);
      sub.connect(gain);
      gain.connect(this.bgmFilter);
      osc.start(t);
      sub.start(t);
      osc.stop(t + eighthDur * 2.3);
      sub.stop(t + eighthDur * 2.3);
    }

    // 5. Crisp, dry synthesized percussion with soft bar-8 turnaround fill
    let drum: DrumHit = theme.drums[step % 16];
    if (step === 61) drum = 'W';
    else if (step === 62) drum = 'S';
    else if (step === 63) drum = 'C';
    if (drum !== '.') {
      this.playDrumHit(drum, t, eighthDur);
    } else if ((this.feverActive || this.dangerActive) && step % 2 === 1) {
      this.playDrumHit('H', t, eighthDur, 0.5);
    }
  }

  private playLeadVoice(midi: number, time: number, eighthDur: number, inst: LeadInstrument): void {
    if (!this.ctx || !this.bgmFilter) return;
    const hz = midiToHz(midi);

    if (inst === 'bell' || inst === 'celesta') {
      this.playBellVoice(
        midi,
        time,
        eighthDur * (inst === 'celesta' ? 2.4 : 2.1),
        inst === 'celesta' ? 0.25 : 0.22,
        0.04
      );
      return;
    }

    if (inst === 'warmPiano' || inst === 'rhodes') {
      const osc = this.ctx.createOscillator();
      const filt = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      if (this.waveWarmPiano) {
        osc.setPeriodicWave(this.waveWarmPiano);
      } else {
        osc.type = 'triangle';
      }
      osc.frequency.setValueAtTime(hz, time);

      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(inst === 'warmPiano' ? 3600 : 3000, time);
      filt.frequency.exponentialRampToValueAtTime(1100, time + eighthDur * 2.1);

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.32, time + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 2.4);

      osc.connect(filt).connect(gain);
      this.connectPanned(gain, -0.05, this.bgmFilter);
      osc.start(time);
      osc.stop(time + eighthDur * 2.5);
      return;
    }

    if (inst === 'flute') {
      const osc = this.ctx.createOscillator();
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      const gain = this.ctx.createGain();
      if (this.waveFlute) {
        osc.setPeriodicWave(this.waveFlute);
      } else {
        osc.type = 'triangle';
      }
      osc.frequency.setValueAtTime(hz, time);

      // Delayed gentle 5Hz vibrato for natural singing expression
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(5.0, time);
      lfoGain.gain.setValueAtTime(0.0, time);
      lfoGain.gain.linearRampToValueAtTime(hz * 0.007, time + 0.14);
      lfo.connect(lfoGain).connect(osc.frequency);

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.28, time + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 2.3);

      // Whisper-soft 45ms breath puff at attack
      if (this.sharedNoiseBuffer) {
        const puff = this.ctx.createBufferSource();
        puff.buffer = this.sharedNoiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = Math.min(4200, hz * 2.0);
        bp.Q.value = 3.0;
        const pGain = this.ctx.createGain();
        pGain.gain.setValueAtTime(0.001, time);
        pGain.gain.linearRampToValueAtTime(0.025, time + 0.012);
        pGain.gain.exponentialRampToValueAtTime(0.001, time + 0.045);
        puff.connect(bp).connect(pGain);
        this.connectPanned(pGain, -0.04, this.bgmFilter);
        puff.start(time);
        puff.stop(time + 0.055);
      }

      osc.connect(gain);
      this.connectPanned(gain, -0.04, this.bgmFilter);
      osc.start(time);
      lfo.start(time);
      osc.stop(time + eighthDur * 2.4);
      lfo.stop(time + eighthDur * 2.4);
      return;
    }

    if (inst === 'koto') {
      const osc = this.ctx.createOscillator();
      const filt = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      if (this.wavePluck) {
        osc.setPeriodicWave(this.wavePluck);
      } else {
        osc.type = 'sawtooth';
      }
      osc.frequency.setValueAtTime(hz * 1.012, time);
      osc.frequency.exponentialRampToValueAtTime(hz, time + 0.028);

      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(3800, time);
      filt.frequency.exponentialRampToValueAtTime(720, time + 0.14);

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.28, time + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 1.7);

      osc.connect(filt).connect(gain);
      this.connectPanned(gain, 0.04, this.bgmFilter);
      osc.start(time);
      osc.stop(time + eighthDur * 1.8);
      return;
    }

    // Marimba / Kalimba woody cute mallet voice
    const osc = this.ctx.createOscillator();
    const mallet = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const mGain = this.ctx.createGain();
    osc.type = inst === 'kalimba' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(hz, time);
    mallet.type = 'sine';
    mallet.frequency.setValueAtTime(hz * (inst === 'kalimba' ? 3 : 4), time);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.34, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * (inst === 'kalimba' ? 2.1 : 1.55));
    mGain.gain.setValueAtTime(0.001, time);
    mGain.gain.linearRampToValueAtTime(0.095, time + 0.004);
    mGain.gain.exponentialRampToValueAtTime(0.001, time + 0.038);

    osc.connect(gain);
    mallet.connect(mGain);
    this.connectPanned(gain, -0.03, this.bgmFilter);
    this.connectPanned(mGain, -0.03, this.bgmFilter);
    osc.start(time);
    mallet.start(time);
    osc.stop(time + eighthDur * 2.2);
    mallet.stop(time + 0.048);
  }

  /**
   * Pure harmonic crystal bell / celesta (1x, 2x octave, 3x fifth — ZERO out-of-tune ratios!)
   */
  private playBellVoice(midi: number, time: number, dur: number, peak: number, pan = 0): void {
    if (!this.ctx || !this.bgmFilter) return;
    const hz = midiToHz(midi);
    const osc = this.ctx.createOscillator();
    const oct = this.ctx.createOscillator();
    const fifth = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const oGain = this.ctx.createGain();
    const fGain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(hz, time);
    oct.type = 'sine';
    oct.frequency.setValueAtTime(hz * 2, time);
    fifth.type = 'sine';
    fifth.frequency.setValueAtTime(hz * 3, time);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.007);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    oGain.gain.setValueAtTime(0.001, time);
    oGain.gain.linearRampToValueAtTime(peak * 0.18, time + 0.005);
    oGain.gain.exponentialRampToValueAtTime(0.001, time + dur * 0.52);

    fGain.gain.setValueAtTime(0.001, time);
    fGain.gain.linearRampToValueAtTime(peak * 0.05, time + 0.004);
    fGain.gain.exponentialRampToValueAtTime(0.001, time + dur * 0.28);

    osc.connect(gain);
    oct.connect(oGain);
    fifth.connect(fGain);
    this.connectPanned(gain, pan, this.bgmFilter);
    this.connectPanned(oGain, pan, this.bgmFilter);
    this.connectPanned(fGain, pan, this.bgmFilter);

    osc.start(time);
    oct.start(time);
    fifth.start(time);
    osc.stop(time + dur + 0.04);
    oct.stop(time + dur * 0.56);
    fifth.stop(time + dur * 0.32);
  }

  private playArpPluck(
    midi: number,
    time: number,
    eighthDur: number,
    peak: number,
    pan = 0.22
  ): void {
    if (!this.ctx || !this.bgmFilter) return;
    const osc = this.ctx.createOscillator();
    const filt = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    if (this.wavePluck) {
      osc.setPeriodicWave(this.wavePluck);
    } else {
      osc.type = 'sine';
    }
    osc.frequency.setValueAtTime(midiToHz(midi), time);

    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(2800, time);
    filt.frequency.exponentialRampToValueAtTime(750, time + 0.12);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 1.45);
    osc.connect(filt).connect(gain);
    this.connectPanned(gain, pan, this.bgmFilter);
    osc.start(time);
    osc.stop(time + eighthDur * 1.5);
  }

  private playDrumHit(hit: DrumHit, time: number, eighthDur: number, scale = 1): void {
    if (!this.ctx || !this.bgmDrumBus) return;
    if (hit === 'K') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(122, time);
      osc.frequency.exponentialRampToValueAtTime(48, time + 0.11);
      gain.gain.setValueAtTime(0.24 * scale, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.13);
      osc.connect(gain).connect(this.bgmDrumBus);
      osc.start(time);
      osc.stop(time + 0.14);
    } else if (hit === 'T') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(168, time);
      osc.frequency.exponentialRampToValueAtTime(78, time + 0.14);
      gain.gain.setValueAtTime(0.2 * scale, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
      osc.connect(gain).connect(this.bgmDrumBus);
      osc.start(time);
      osc.stop(time + 0.17);
    } else if (hit === 'W') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(780, time);
      osc.frequency.exponentialRampToValueAtTime(400, time + 0.042);
      gain.gain.setValueAtTime(0.075 * scale, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
      osc.connect(gain);
      this.connectPanned(gain, 0.18, this.bgmDrumBus);
      osc.start(time);
      osc.stop(time + 0.055);
    } else if (hit === 'C') {
      // Soft tasteful high-C chime (MIDI 84 — never piercing!)
      this.playBellVoice(84, time, Math.max(0.18, eighthDur * 1.3), 0.048 * scale, 0.28);
    } else if (this.sharedNoiseBuffer && (hit === 'S' || hit === 'H')) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.sharedNoiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = hit === 'H' ? 5600 : 1900;
      const gain = this.ctx.createGain();
      const dur = hit === 'H' ? 0.038 : 0.09;
      gain.gain.setValueAtTime((hit === 'H' ? 0.04 : 0.068) * scale, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
      src.connect(filter).connect(gain);
      this.connectPanned(gain, hit === 'H' ? -0.18 : 0.08, this.bgmDrumBus);
      src.start(time);
      src.stop(time + dur + 0.01);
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

  private connectSfx(node: AudioNode, pan = 0, reverb = false): void {
    if (!this.ctx) return;
    const out = this.sfxMasterGain ?? this.ctx.destination;
    this.connectPanned(node, pan, out);
    if (reverb && this.sfxReverbSend) {
      node.connect(this.sfxReverbSend);
    }
  }

  playShoot(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Soft cushioned air-thump + bright bubble blip
    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(190, now);
    thump.frequency.exponentialRampToValueAtTime(92, now + 0.09);
    tGain.gain.setValueAtTime(0.001, now);
    tGain.gain.linearRampToValueAtTime(0.14, now + 0.01);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    thump.connect(tGain);
    this.connectSfx(tGain, 0, false);
    thump.start(now);
    thump.stop(now + 0.11);

    const blip = ctx.createOscillator();
    const bGain = ctx.createGain();
    blip.type = 'triangle';
    blip.frequency.setValueAtTime(300, now);
    blip.frequency.exponentialRampToValueAtTime(680, now + 0.075);
    blip.frequency.exponentialRampToValueAtTime(420, now + 0.13);
    bGain.gain.setValueAtTime(0.001, now);
    bGain.gain.linearRampToValueAtTime(0.12, now + 0.014);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    blip.connect(bGain);
    this.connectSfx(bGain, 0, true);
    blip.start(now);
    blip.stop(now + 0.15);
  }

  playWallBounce(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(560, now);
    osc.frequency.exponentialRampToValueAtTime(310, now + 0.065);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain);
    this.connectSfx(gain, Math.random() > 0.5 ? 0.25 : -0.25, false);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playSnap(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(145, now + 0.055);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    this.connectSfx(gain, 0, false);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playSwap(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [420, 620].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const st = now + i * 0.04;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 1.18, st + 0.06);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.085, st + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.09);
      osc.connect(gain);
      this.connectSfx(gain, i === 0 ? -0.15 : 0.15, true);
      osc.start(st);
      osc.stop(st + 0.1);
    });
  }

  playPop(chainStep: number): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
    const freq = scale[Math.min(chainStep, scale.length - 1)] * (0.985 + Math.random() * 0.03);
    const pan = (Math.random() - 0.5) * 0.5;
    const now = ctx.currentTime;

    // 1. Water-droplet pitch-up bubble pop
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.65, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.55, now + 0.055);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.15, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    this.connectSfx(gain, pan, true);
    osc.start(now);
    osc.stop(now + 0.12);

    // 2. Pure octave sparkle chime
    const chime = ctx.createOscillator();
    const cGain = ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(freq * 2, now);
    cGain.gain.setValueAtTime(0.001, now);
    cGain.gain.linearRampToValueAtTime(0.04, now + 0.005);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    chime.connect(cGain);
    this.connectSfx(cGain, pan, true);
    chime.start(now);
    chime.stop(now + 0.1);

    // 3. Crisp 25ms soap-film burst snap
    if (this.sharedNoiseBuffer) {
      const snap = ctx.createBufferSource();
      snap.buffer = this.sharedNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(4800, freq * 2.5);
      bp.Q.value = 1.6;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.05, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
      snap.connect(bp).connect(nGain);
      this.connectSfx(nGain, pan, false);
      snap.start(now);
      snap.stop(now + 0.03);
    }
  }

  playDrop(index: number): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const pent = [659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
    const base = pent[index % pent.length];
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.12, now + 0.08);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    this.connectSfx(gain, index % 2 === 0 ? -0.32 : 0.32, true);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playBomb(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Deep warm sub-punch
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.38);
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(620, now);
    filt.frequency.exponentialRampToValueAtTime(140, now + 0.35);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(filt).connect(gain);
    this.connectSfx(gain, 0, true);
    osc.start(now);
    osc.stop(now + 0.44);

    // Filtered mid-crackle + rising shimmer
    this.playNoiseBurst(0.28, 920, 0.2);
    this.playNoiseBurst(0.14, 2800, 0.08);
  }

  playLightning(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1750, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.22);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    this.connectSfx(gain, -0.2, true);
    osc.start(now);
    osc.stop(now + 0.26);

    this.playNoiseBurst(0.18, 2800, 0.14);
    // Sparkling chime accent
    [1046.5, 1318.51].forEach((f, i) => {
      const ch = ctx.createOscillator();
      const cg = ctx.createGain();
      ch.type = 'sine';
      ch.frequency.setValueAtTime(f, now + i * 0.04);
      cg.gain.setValueAtTime(0.001, now + i * 0.04);
      cg.gain.linearRampToValueAtTime(0.07, now + i * 0.04 + 0.01);
      cg.gain.exponentialRampToValueAtTime(0.001, now + i * 0.04 + 0.24);
      ch.connect(cg);
      this.connectSfx(cg, i === 0 ? 0.25 : -0.25, true);
      ch.start(now + i * 0.04);
      ch.stop(now + i * 0.04 + 0.26);
    });
  }

  playRainbow(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    // Lush 7-note ascending major-9th harp glissando through stereo reverb
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5, 1174.66, 1567.98];
    notes.forEach((f, idx) => {
      const now = ctx.currentTime + idx * 0.04;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      if (this.wavePluck) osc.setPeriodicWave(this.wavePluck);
      else osc.type = 'triangle';
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(3600, now);
      filt.frequency.exponentialRampToValueAtTime(1200, now + 0.3);
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.095, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc.connect(filt).connect(gain);
      this.connectSfx(gain, -0.35 + idx * 0.11, true);
      osc.start(now);
      osc.stop(now + 0.35);
    });
  }

  playIceCrack(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [1850, 2480, 3100].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const st = now + i * 0.022;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 0.62, st + 0.08);
      gain.gain.setValueAtTime(0.06, st);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.09);
      osc.connect(gain);
      this.connectSfx(gain, (i - 1) * 0.25, true);
      osc.start(st);
      osc.stop(st + 0.1);
    });
  }

  playSkillReady(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const notes = [659.25, 880, 1174.66, 1318.51];
    notes.forEach((f, idx) => {
      const now = ctx.currentTime + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(gain);
      this.connectSfx(gain, -0.2 + idx * 0.13, true);
      osc.start(now);
      osc.stop(now + 0.32);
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
      const ctx = this.getContext();
      if (ctx) {
        const now = ctx.currentTime;
        const sweep = ctx.createOscillator();
        const sweepGain = ctx.createGain();
        if (this.waveFlute) sweep.setPeriodicWave(this.waveFlute);
        else sweep.type = 'sine';
        sweep.frequency.setValueAtTime(360, now);
        sweep.frequency.exponentialRampToValueAtTime(1046.5, now + 0.18);
        sweep.frequency.exponentialRampToValueAtTime(659.25, now + 0.36);
        sweepGain.gain.setValueAtTime(0.001, now);
        sweepGain.gain.linearRampToValueAtTime(0.16, now + 0.03);
        sweepGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        sweep.connect(sweepGain);
        this.connectSfx(sweepGain, 0, true);
        sweep.start(now);
        sweep.stop(now + 0.42);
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
    [980, 1480].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      const st = now + i * 0.035;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 0.45, st + 0.09);
      gain.gain.setValueAtTime(0.055, st);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.1);
      osc.connect(gain);
      this.connectSfx(gain, i === 0 ? -0.18 : 0.18, true);
      osc.start(st);
      osc.stop(st + 0.11);
    });
    this.playNoiseBurst(0.08, 3200, 0.055);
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
    osc.connect(gain);
    this.connectSfx(gain, 0, true);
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
    osc.connect(gain);
    this.connectSfx(gain, 0, true);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playFeverStart(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    chord.forEach((f, i) => {
      const now = ctx.currentTime + i * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      if (this.waveWarmPiano) osc.setPeriodicWave(this.waveWarmPiano);
      else osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.13, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(gain);
      this.connectSfx(gain, -0.3 + i * 0.12, true);
      osc.start(now);
      osc.stop(now + 0.38);
    });
  }

  playCoin(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Iconic crisp golden bell coin: B5 -> E6 with subtle octave shimmer
    [987.77, 1318.51].forEach((f, i) => {
      const st = now + i * 0.065;
      const osc = ctx.createOscillator();
      const oct = ctx.createOscillator();
      const gain = ctx.createGain();
      const oGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, st);
      oct.type = 'sine';
      oct.frequency.setValueAtTime(f * 2, st);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.12, st + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, st + (i === 0 ? 0.14 : 0.32));
      oGain.gain.setValueAtTime(0.001, st);
      oGain.gain.linearRampToValueAtTime(0.035, st + 0.005);
      oGain.gain.exponentialRampToValueAtTime(0.001, st + 0.12);
      osc.connect(gain);
      oct.connect(oGain);
      this.connectSfx(gain, 0.1, true);
      this.connectSfx(oGain, 0.1, true);
      osc.start(st);
      oct.start(st);
      osc.stop(st + 0.34);
      oct.stop(st + 0.14);
    });
  }

  playCeilingWarn(): void {
    const ctx = this.getContext();
    if (!ctx) return;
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
      osc.connect(gain);
      this.connectSfx(gain, 0, false);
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
    osc.frequency.exponentialRampToValueAtTime(78, now + 0.24);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    this.connectSfx(gain, 0, false);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  playWin(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    // Harmonized joyful Nintendo-style Victory Fanfare!
    const melody = [
      { t: 0.0, f: 523.25, h: 392.0, d: 0.14 },
      { t: 0.09, f: 659.25, h: 523.25, d: 0.14 },
      { t: 0.18, f: 783.99, h: 587.33, d: 0.18 },
      { t: 0.28, f: 1046.5, h: 659.25, d: 0.22 },
      { t: 0.44, f: 987.77, h: 783.99, d: 0.16 },
      { t: 0.56, f: 1046.5, h: 659.25, d: 0.55 },
    ];
    melody.forEach((n, idx) => {
      const now = ctx.currentTime + n.t;
      [
        { f: n.f, pan: -0.1, v: 0.13 },
        { f: n.h, pan: 0.18, v: 0.085 },
      ].forEach((voice) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        if (this.waveWarmPiano) osc.setPeriodicWave(this.waveWarmPiano);
        else osc.type = 'triangle';
        osc.frequency.setValueAtTime(voice.f, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(voice.v, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + n.d);
        osc.connect(gain);
        this.connectSfx(gain, voice.pan, true);
        osc.start(now);
        osc.stop(now + n.d + 0.04);
      });
      if (idx === melody.length - 1) {
        // Warm C-major bass root + sparkling final harp flourish
        const bass = ctx.createOscillator();
        const bg = ctx.createGain();
        bass.type = 'triangle';
        bass.frequency.setValueAtTime(130.81, now);
        bg.gain.setValueAtTime(0.001, now);
        bg.gain.linearRampToValueAtTime(0.14, now + 0.02);
        bg.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
        bass.connect(bg);
        this.connectSfx(bg, 0, true);
        bass.start(now);
        bass.stop(now + 0.68);
        this.playRainbow();
      }
    });
  }

  playLose(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    // Gentle sympathetic descending flute cadence
    const notes = [440, 392, 349.23, 293.66];
    notes.forEach((f, idx) => {
      const now = ctx.currentTime + idx * 0.14;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      if (this.waveFlute) osc.setPeriodicWave(this.waveFlute);
      else osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (idx === 3 ? 0.45 : 0.28));
      osc.connect(gain);
      this.connectSfx(gain, 0, true);
      osc.start(now);
      osc.stop(now + 0.48);
    });
  }

  private playNoiseBurst(duration: number, cutoffHz: number, volume: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    let buffer = this.sharedNoiseBuffer;
    if (!buffer) {
      const sampleCount = Math.floor(ctx.sampleRate * Math.max(0.6, duration));
      buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.sharedNoiseBuffer = buffer;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoffHz;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter).connect(gain);
    this.connectSfx(gain, 0, false);
    noise.start(now);
    noise.stop(now + duration + 0.02);
  }
}
