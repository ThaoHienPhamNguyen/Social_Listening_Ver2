import { beforeEach, afterEach, vi, type MockInstance } from 'vitest';

/**
 * Silences console.log/console.error for every test in the calling file: the
 * sources under test log operational messages (pipeline tier, per-chunk
 * fallbacks) that would otherwise clutter test output. Tests can still assert
 * on them with `expect(console.log).toHaveBeenCalledWith(...)`.
 */
export function quietConsole(): void {
  let spies: MockInstance[] = [];
  beforeEach(() => {
    spies = [
      vi.spyOn(console, 'log').mockImplementation(() => {}),
      vi.spyOn(console, 'error').mockImplementation(() => {}),
    ];
  });
  afterEach(() => {
    for (const s of spies) s.mockRestore();
  });
}
