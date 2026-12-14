import { nextId, spawnParticleBurst, spawnShockwave } from '../GameState';
import type { EnemyEntity, GameState } from '../types';

export const ESCORT_COLORS = {
  guard: 0x62ffe6, striker: 0xff5429, wing: 0xffb13a,
};

// A relay protects its carrier only while the link is visible and intact.
export function linkedGuard(state: GameState, owner: number): boolean {
  return state.enemies.some(e => e.hp > 0 && e.escort?.ownerId === owner && e.escort.linked);
}

export function updateEscort(state: GameState, e: EnemyEntity, dt: number, ready: boolean): void {
  const unit = e.escort!;
  const p = state.player;
  const carrier = state.boss;
  const dist = Math.hypot(p.x - e.x, p.y - e.y);
  const aim = Math.atan2(p.y - e.y, p.x - e.x);
  const color = ESCORT_COLORS[unit.role];
  const move = (x: number, y: number, speed: number) => {
    const dx = x - e.x, dy = y - e.y;
    const k = Math.min(1, speed / Math.max(.01, Math.hypot(dx, dy)));
    e.x += dx * k;
    e.y += dy * k;
  };
  unit.linked = false;
  if (unit.role === 'guard' && carrier && carrier.id === unit.ownerId) {
    const a = e.orbitAngle + e.aiTimer * .018;
    const radius = carrier.radius + 56;
    move(carrier.x + Math.cos(a) * radius, carrier.y + Math.sin(a) * radius, e.speed * 1.8);
    unit.linked = !carrier.dying && !carrier.transitioning && carrier.staggerTimerMs <= 0 &&
      carrier.state !== 'RESTING' && !carrier.pylons.length && (e.ionizedMs ?? 0) <= 0 &&
      Math.hypot(e.x - carrier.x, e.y - carrier.y) < radius + 38;
    return;
  }
  if (e.aiState === 'dash') {
    e.faceAngle = e.telegraphAngle;
    const step = Math.min(1, e.dashTimer / Math.max(dt, .01)) * 8.6;
    e.x += step * e.dashDirX;
    e.y += step * e.dashDirY;
    e.dashTimer -= dt;
    if (e.dashTimer <= 0) {
      e.aiState = 'chase';
      e.sectorAngle = aim;
      e.flankSign = e.flankSign === 1 ? -1 : 1;
      unit.cooldown = 2380;
    }
    return;
  }
  if (e.aiState === 'windup') {
    e.faceAngle = e.telegraphAngle;
    e.telegraphTimerMs = Math.max(0, e.telegraphTimerMs - dt);
    if (e.telegraphTimerMs > 0) return;
    e.aiState = 'chase';
    unit.cooldown = 2040;
    if (!ready || dist > 485) return;
    if (unit.role === 'striker') {
      e.aiState = 'dash';
      e.dashTimer = 650;
    } else {
      for (const offset of [-.14, .14]) {
        const a = e.telegraphAngle + offset;
        state.bullets.push({
          id: nextId(state), x: e.x, y: e.y, dx: Math.cos(a), dy: Math.sin(a),
          speed: 4.3, damage: 8 + Math.min(9,state.wave), radius: 4, hex: color,
          color: '#ffb13a', visualStyle: 'bolt', isEnemy: true, pierceLeft: 0,
          age: 0, hitIds: new Set(), bounces: 0, isCritVisual: false,
        });
      }
    }
    e.lastShotMs = state.simTimeMs;
    spawnParticleBurst(state, e.x, e.y, color, 6, 2, 2, 12);
    return;
  }
  unit.cooldown -= dt;
  e.sectorAngle += e.flankSign * dt * .00069;
  const radius = unit.role === 'striker' ? 218 : 282;
  move(p.x + Math.cos(e.sectorAngle)*radius, p.y + Math.sin(e.sectorAngle)*radius, e.speed*1.32);
  if (unit.cooldown > 0 || !ready || dist > (unit.role === 'striker' ? 278 : 405) ||
      dist < 114 || e.lastShotMs > state.simTimeMs) return;
  // One active windup at a time. Dash direction stays locked through the warning.
  if (state.enemies.some(other => other.escort && other.aiState === 'windup')) return;
  e.aiState = 'windup';
  e.telegraphAngle = aim;
  e.dashDirX = Math.cos(aim);
  e.dashDirY = Math.sin(aim);
  e.telegraphTimerMs = e.telegraphMaxMs = unit.role === 'striker' ? 750 : 525;
  spawnShockwave(state,e.x,e.y,32,color,14);
}
