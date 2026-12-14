import { afterEach, expect, it, vi } from 'vitest';
import { InputManager } from '../engine/InputManager';

afterEach(() => { vi.unstubAllGlobals(); });

it.each(['fine', 'coarse'])('starts with auto aim and manual fire on a %s pointer', pointer => {
  vi.stubGlobal('navigator', { userAgent: 'Test' });
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: pointer === 'coarse' }),
    addEventListener: vi.fn(),
  });
  const input = new InputManager(() => 'PLAYING');
  expect(input.getSnapshot()).toMatchObject({ aimMode: 'auto', autoFire: false, shoot: false });
});
