import { describe, expect, it } from 'vitest';
import { resolveSecondaryDialogCloseAction } from '../HudController';

describe('resolveSecondaryDialogCloseAction', () => {
  it('re-opens result dialog when closing Wardrobe/Levels after winning', () => {
    expect(resolveSecondaryDialogCloseAction('won', false, false)).toBe('reopen-result');
  });

  it('re-opens result dialog when closing Wardrobe/Levels after losing', () => {
    expect(resolveSecondaryDialogCloseAction('lost', false, false)).toBe('reopen-result');
  });

  it('does nothing while another secondary dialog is still open (switching Levels -> Story)', () => {
    expect(resolveSecondaryDialogCloseAction('won', true, false)).toBe('none');
    expect(resolveSecondaryDialogCloseAction('won', false, false)).toBe('reopen-result');
  });

  it('does nothing when phase has already transitioned back to playing (selecting a level)', () => {
    expect(resolveSecondaryDialogCloseAction('playing', false, false)).toBe('none');
  });

  it('resumes gameplay when closing Wardrobe/Levels during paused play', () => {
    expect(resolveSecondaryDialogCloseAction('paused', false, false)).toBe('resume');
  });

  it('does nothing when closing Wardrobe/Levels on the title screen', () => {
    expect(resolveSecondaryDialogCloseAction('title', false, false)).toBe('none');
  });

  it('does nothing if the result dialog is already open', () => {
    expect(resolveSecondaryDialogCloseAction('won', false, true)).toBe('none');
    expect(resolveSecondaryDialogCloseAction('lost', false, true)).toBe('none');
  });
});
