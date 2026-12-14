import type { WeaponField } from './types';

export const CRESCENT_HALF_ANGLE = 1.04;
export const IMPLOSION_AT = .68;

// Shared by simulation and renderer so the bright edge marks the damage front.
export function waveProgress(field: WeaponField): number {
  const t = Math.min(1, field.ageMs / field.durationMs / .86);
  return 1 - (1 - t) ** 2;
}
