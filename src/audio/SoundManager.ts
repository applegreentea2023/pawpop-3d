import type { AnimalId } from '../game/types';
import { BGM_THEMES, type BgmTheme, type DrumHit, type LeadInstrument } from './bgmThemes';

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const ARP_INDEX_PATTERNS: Record<BgmTheme['arpStyle'], number[]> = {
  up: [0, 1, 2, 3],
  updown: [0, 1, 2, 1],
  waltz: [0, 2, 1, 2],
  pluck: [0, 2, 3, 1],
  bossa: [0, -1, 1, 2],
  sparkle: [0, 2, 3, 2],
};

export class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private bgmMuted = false;
  private bgmTheme: AnimalId = 'cat';
  private feverActive = false;
  private dangerActive = false;

  private bgmMasterGain: GainNode | null = null;
  private bgmFilter: BiquadFilterNode | null = null;
  private bgmDryGain: GainNode | null = null;
  private bgmDelay: DelayNode | null = null;
  private bgmDelayFilter: BiquadFilterNode | null = null;
  private bgmDelayFeedback: GainNode | null = null;
  private bgmDelayWet: GainNode | null = null;
  private bgmCompressor: DynamicsCompressorNode | null = null;
  private sharedNoiseBuffer: AudioBuffer | null = null;

  private bgmTimer: number | null = null;
  private bgmNextNoteTime = 0;
  private bgmStep = 0;
  private bgmCycle = 0;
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
    if (this.bgmTheme !== animalId) {
      this.bgmTheme = animalId;
      this.bgmStep = 0;
      this.bgmCycle = 0;
    }
  }

  private syncBgmFilter(): void {
    if (!this.ctx || !this.bgmFilter) return;
    const targetHz = this.feverActive ? 4400 : this.dangerActive ? 3100 : 2600;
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

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();

        // Warm master filter -> dry + gentle stereo-feel echo send -> master gain -> soft compressor
        this.bgmFilter = this.ctx.createBiquadFilter();
        this.bgmFilter.type = 'lowpass';
        this.bgmFilter.frequency.value = 2600;
        this.bgmFilter.Q.value = 0.65;

        this.bgmDryGain = this.ctx.createGain();
        this.bgmDryGain.gain.value = 0.86;

        this.bgmDelay = this.ctx.createDelay(0.5);
        this.bgmDelay.delayTime.value = 0.21;

        this.bgmDelayFilter = this.ctx.createBiquadFilter();
        this.bgmDelayFilter.type = 'lowpass';
        this.bgmDelayFilter.frequency.value = 1800;

        this.bgmDelayFeedback = this.ctx.createGain();
        this.bgmDelayFeedback.gain.value = 0.24;

        this.bgmDelayWet = this.ctx.createGain();
        this.bgmDelayWet.gain.value = 0.22;

        this.bgmMasterGain = this.ctx.createGain();
        this.bgmMasterGain.gain.value = this.muted || this.bgmMuted ? 0 : 0.13;

        this.bgmCompressor = this.ctx.createDynamicsCompressor();
        this.bgmCompressor.threshold.value = -16;
        this.bgmCompressor.knee.value = 18;
        this.bgmCompressor.ratio.value = 3;
        this.bgmCompressor.attack.value = 0.008;
        this.bgmCompressor.release.value = 0.16;

        // Routing: bgmFilter -> dry -> master
        this.bgmFilter.connect(this.bgmDryGain).connect(this.bgmMasterGain);
        // Routing: bgmFilter -> delay -> delayFilter -> wet -> master (+ feedback loop)
        this.bgmFilter.connect(this.bgmDelay);
        this.bgmDelay.connect(this.bgmDelayFilter);
        this.bgmDelayFilter.connect(this.bgmDelayWet).connect(this.bgmMasterGain);
        this.bgmDelayFilter.connect(this.bgmDelayFeedback).connect(this.bgmDelay);

        this.bgmMasterGain.connect(this.bgmCompressor).connect(this.ctx.destination);

        // Pre-allocate one reusable white noise buffer for percussion & SFX
        const len = Math.floor(this.ctx.sampleRate * 0.6);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        this.sharedNoiseBuffer = buf;
        this.syncBgmFilter();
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
    const target = this.muted || this.bgmMuted ? 0 : 0.13;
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
      const lookahead = 0.2;
      while (this.bgmNextNoteTime < this.ctx.currentTime + lookahead) {
        const theme = BGM_THEMES[this.bgmTheme];
        const effectiveBpm = theme.bpm * (this.feverActive ? 1.15 : this.dangerActive ? 1.05 : 1.0);
        const eighthDur = 60 / effectiveBpm / 2;
        this.scheduleBgmStep(this.bgmStep, this.bgmNextNoteTime, eighthDur);
        this.bgmNextNoteTime += eighthDur;
        this.bgmStep = (this.bgmStep + 1) % 64;
        if (this.bgmStep === 0) this.bgmCycle++;
      }
    }, 70);
  }

  private scheduleBgmStep(step: number, time: number, eighthDur: number): void {
    if (!this.ctx || !this.bgmFilter || this.muted || this.bgmMuted) return;
    const theme = BGM_THEMES[this.bgmTheme];
    const t = time + (step % 2 === 1 ? eighthDur * theme.swing : 0);
    const chordIdx = Math.floor(step / 4) % theme.chords.length;
    const chord = theme.chords[chordIdx];

    // 1. Lead melody with distinct per-stage instrument synthesis
    const leadNote = theme.melody[step];
    if (leadNote > 0) {
      this.playLeadVoice(leadNote, t, eighthDur, theme.leadInstrument);
      // Subtle sparkle octave shimmer on the 2nd+ loop's C section turnaround!
      if (this.bgmCycle % 2 === 1 && step >= 48 && step % 2 === 0) {
        this.playBellVoice(leadNote + 12, t + 0.01, eighthDur * 1.1, 0.06);
      }
    }

    // 2. Singing counter-melody / harmony (octave lifted & brighter in Fever!)
    const counterNote = theme.counter[step];
    if (counterNote > 0) {
      const midi = this.feverActive ? counterNote + 12 : counterNote;
      const hz = midiToHz(midi);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = this.feverActive ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(hz, t);
      const peak = this.feverActive ? 0.14 : 0.12;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + eighthDur * 2.1);
      osc.connect(gain).connect(this.bgmFilter);
      osc.start(t);
      osc.stop(t + eighthDur * 2.2);
    }

    // 3. Flowing arpeggio + warm chord cushion on downbeats
    if (step % 4 === 0) {
      chord.forEach((m, idx) => {
        if (!this.ctx || !this.bgmFilter) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        const st = t + idx * 0.01;
        osc.frequency.setValueAtTime(midiToHz(m), st);
        gain.gain.setValueAtTime(0.001, st);
        gain.gain.linearRampToValueAtTime(0.075, st + 0.045);
        gain.gain.exponentialRampToValueAtTime(0.001, st + eighthDur * 3.8);
        osc.connect(gain).connect(this.bgmFilter);
        osc.start(st);
        osc.stop(st + eighthDur * 3.9);
      });
    }
    const arpPat = ARP_INDEX_PATTERNS[theme.arpStyle];
    const arpIdx = arpPat[step % 4];
    if (arpIdx >= 0 && chord.length > 0) {
      const m = chord[arpIdx % chord.length] + (theme.arpStyle === 'sparkle' ? 12 : 0);
      this.playArpPluck(m, t, eighthDur, theme.arpStyle === 'sparkle' ? 0.075 : 0.09);
    }

    // 4. Expressive walking / bossa / festival bassline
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
      gain.gain.linearRampToValueAtTime(0.28, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, t + eighthDur * 2.4);
      osc.connect(gain);
      sub.connect(gain);
      gain.connect(this.bgmFilter);
      osc.start(t);
      sub.start(t);
      osc.stop(t + eighthDur * 2.5);
      sub.stop(t + eighthDur * 2.5);
    }

    // 5. Cozy synthesized percussion with bar-8 fills & dynamic Fever/Danger energy
    let drum: DrumHit = theme.drums[step % 16];
    if (step === 60) drum = 'T';
    else if (step === 61) drum = 'W';
    else if (step === 62) drum = 'S';
    else if (step === 63) drum = 'C';
    if (drum !== '.') {
      this.playDrumHit(drum, t, eighthDur);
    } else if ((this.feverActive || this.dangerActive) && step % 2 === 1) {
      this.playDrumHit('H', t, eighthDur, 0.55);
    }
  }

  private playLeadVoice(midi: number, time: number, eighthDur: number, inst: LeadInstrument): void {
    if (!this.ctx || !this.bgmFilter) return;
    const hz = midiToHz(midi);

    if (inst === 'bell' || inst === 'celesta') {
      this.playBellVoice(midi, time, eighthDur * (inst === 'celesta' ? 2.4 : 2.1), inst === 'celesta' ? 0.24 : 0.22);
      return;
    }

    if (inst === 'flute') {
      const osc = this.ctx.createOscillator();
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, time);
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(5.5, time);
      lfoGain.gain.setValueAtTime(hz * 0.008, time);
      lfo.connect(lfoGain).connect(osc.frequency);

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.28, time + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 2.3);
      osc.connect(gain).connect(this.bgmFilter);
      osc.start(time);
      lfo.start(time);
      osc.stop(time + eighthDur * 2.4);
      lfo.stop(time + eighthDur * 2.4);
      return;
    }

    if (inst === 'koto') {
      const osc = this.ctx.createOscillator();
      const harm = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const hGain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(hz * 1.015, time);
      osc.frequency.exponentialRampToValueAtTime(hz, time + 0.035);
      harm.type = 'triangle';
      harm.frequency.setValueAtTime(hz * 2, time);

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.18, time + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 1.45);
      hGain.gain.setValueAtTime(0.001, time);
      hGain.gain.linearRampToValueAtTime(0.08, time + 0.005);
      hGain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 0.75);

      osc.connect(gain).connect(this.bgmFilter);
      harm.connect(hGain).connect(this.bgmFilter);
      osc.start(time);
      harm.start(time);
      osc.stop(time + eighthDur * 1.5);
      harm.stop(time + eighthDur * 0.8);
      return;
    }

    if (inst === 'rhodes') {
      const osc = this.ctx.createOscillator();
      const tine = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const tGain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, time);
      tine.type = 'triangle';
      tine.frequency.setValueAtTime(hz * 2, time);

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.32, time + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 2.5);
      tGain.gain.setValueAtTime(0.001, time);
      tGain.gain.linearRampToValueAtTime(0.075, time + 0.008);
      tGain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 0.8);

      osc.connect(gain).connect(this.bgmFilter);
      tine.connect(tGain).connect(this.bgmFilter);
      osc.start(time);
      tine.start(time);
      osc.stop(time + eighthDur * 2.6);
      tine.stop(time + eighthDur * 0.85);
      return;
    }

    // marimba / kalimba woody cute attack
    const osc = this.ctx.createOscillator();
    const harm = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const harmGain = this.ctx.createGain();
    osc.type = inst === 'kalimba' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(hz, time);
    harm.type = 'sine';
    harm.frequency.setValueAtTime(hz * (inst === 'kalimba' ? 3 : 4), time);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.36, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * (inst === 'kalimba' ? 2.1 : 1.55));
    harmGain.gain.setValueAtTime(0.001, time);
    harmGain.gain.linearRampToValueAtTime(0.11, time + 0.004);
    harmGain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 0.45);

    osc.connect(gain).connect(this.bgmFilter);
    harm.connect(harmGain).connect(this.bgmFilter);
    osc.start(time);
    harm.start(time);
    osc.stop(time + eighthDur * 2.2);
    harm.stop(time + eighthDur * 0.5);
  }

  private playBellVoice(midi: number, time: number, dur: number, peak: number): void {
    if (!this.ctx || !this.bgmFilter) return;
    const hz = midiToHz(midi);
    const osc = this.ctx.createOscillator();
    const over = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const oGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(hz, time);
    over.type = 'sine';
    over.frequency.setValueAtTime(hz * 2.756, time);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    oGain.gain.setValueAtTime(0.001, time);
    oGain.gain.linearRampToValueAtTime(peak * 0.25, time + 0.004);
    oGain.gain.exponentialRampToValueAtTime(0.001, time + dur * 0.42);
    osc.connect(gain).connect(this.bgmFilter);
    over.connect(oGain).connect(this.bgmFilter);
    osc.start(time);
    over.start(time);
    osc.stop(time + dur + 0.04);
    over.stop(time + dur * 0.46);
  }

  private playArpPluck(midi: number, time: number, eighthDur: number, peak: number): void {
    if (!this.ctx || !this.bgmFilter) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(midiToHz(midi), time);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, time + eighthDur * 1.4);
    osc.connect(gain).connect(this.bgmFilter);
    osc.start(time);
    osc.stop(time + eighthDur * 1.45);
  }

  private playDrumHit(hit: DrumHit, time: number, eighthDur: number, scale = 1): void {
    if (!this.ctx || !this.bgmFilter) return;
    if (hit === 'K') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(128, time);
      osc.frequency.exponentialRampToValueAtTime(48, time + 0.11);
      gain.gain.setValueAtTime(0.24 * scale, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.13);
      osc.connect(gain).connect(this.bgmFilter);
      osc.start(time);
      osc.stop(time + 0.14);
    } else if (hit === 'T') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(175, time);
      osc.frequency.exponentialRampToValueAtTime(76, time + 0.16);
      gain.gain.setValueAtTime(0.2 * scale, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
      osc.connect(gain).connect(this.bgmFilter);
      osc.start(time);
      osc.stop(time + 0.19);
    } else if (hit === 'W') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(840, time);
      osc.frequency.exponentialRampToValueAtTime(420, time + 0.045);
      gain.gain.setValueAtTime(0.08 * scale, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.055);
      osc.connect(gain).connect(this.bgmFilter);
      osc.start(time);
      osc.stop(time + 0.06);
    } else if (hit === 'C') {
      this.playBellVoice(96, time, Math.max(0.18, eighthDur * 1.4), 0.045 * scale);
    } else if (this.sharedNoiseBuffer && (hit === 'S' || hit === 'H')) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.sharedNoiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = hit === 'H' ? 5400 : 1800;
      const gain = this.ctx.createGain();
      const dur = hit === 'H' ? 0.042 : 0.095;
      gain.gain.setValueAtTime((hit === 'H' ? 0.045 : 0.075) * scale, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
      src.connect(filter).connect(gain).connect(this.bgmFilter);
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

    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(now);
    noise.stop(now + duration + 0.02);
  }
}
