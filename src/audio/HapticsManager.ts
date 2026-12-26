export type HapticKind = 'shoot' | 'pop' | 'special' | 'ceilingWarn' | 'fever' | 'win' | 'pet';

export class HapticsManager {
  private enabled = true;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public trigger(kind: HapticKind): void {
    if (!this.enabled) return;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const pattern: Record<HapticKind, number | number[]> = {
      shoot: 10,
      pop: 14,
      special: [22, 28, 36],
      ceilingWarn: [20, 40, 20, 40, 28],
      fever: [30, 25, 45, 25, 60],
      win: [35, 35, 35, 40, 80],
      pet: [12, 22, 12],
    };

    try {
      navigator.vibrate(pattern[kind]);
    } catch {
      // ignore unsupported or blocked vibration calls
    }
  }
}
