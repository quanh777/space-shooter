import { describe, it, expect } from 'vitest';
import { FIELD_WEAPONS, type FieldWeaponId } from '../config/weapons';
import { EventBus } from '../engine/EventBus';
import { GameSimulation } from '../game/GameSimulation';
import { updateCombatSystem } from '../game/systems/CombatSystem';
import { createBoss } from '../game/systems/BossSystem';
import { createEnemy } from '../game/systems/EnemySystem';
import { updatePlayerSystem } from '../game/systems/PlayerSystem';

function setup(id: FieldWeaponId) {
  const bus = new EventBus();
  const sim = new GameSimulation(bus);
  sim.selectStarterWeapon(id);
  sim.startNewGame('interceptor', { tutorial: true });
  const s = sim.state;
  const p = s.player;
  p.facingAngle = 0;
  const add = (dx: number, dy: number) => {
    const e = createEnemy(s, 'medium', false, { x: p.x + dx, y: p.y + dy });
    e.hp = e.maxHp = 1000;
    s.enemies.push(e);
    return e;
  };
  const fire = () => updatePlayerSystem(s, {
    moveX: 0, moveY: 0, shoot: true, dash: false, bomb: false, vent: false, chrono: false,
    aimMode: 'mouse', autoFire: false, mouseArenaX: p.x + 150, mouseArenaY: p.y, mouseActive: true,
  }, bus, 1 / 60, 1000 / 60);
  const tick = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      s.simTimeMs += 1000 / 60;
      updateCombatSystem(s, bus, 1000 / 60, () => {});
    }
  };
  return { s, p, add, fire, tick, sim };
}

describe('Primary weapon fields', () => {
  it('supports multiple independent mounts, upgrades and ordinary fire together', () => {
    const { p, s, fire, tick } = setup('arc_weaver');
    const slot = p.loadout.slots.wing_l1!;
    p.loadout.slots.nose = { ...slot, weaponId: 'pulse_blaster', instanceId: 'nose' };
    p.loadout.slots.wing_r1 = { ...slot, weaponId: 'void_bloom', instanceId: 'right' };
    slot.upgrades = { multiBarrel: 1, pierce: 1, velocity: 1 };
    fire();
    expect(s.bullets).toHaveLength(1);
    expect(s.weaponFields).toHaveLength(2);
    expect(s.weaponFields[0].jumps).toBe(5);
    expect(s.weaponFields[0].radius).toBeGreaterThan(440);
    tick(26);
    fire();
    expect(s.weaponFields.map(f => f.kind)).toEqual(['void_bloom', 'arc_weaver']);
  });

  it.each(FIELD_WEAPONS)('%s can damage a boss', id => {
    const { p, s, fire, tick } = setup(id);
    const boss = createBoss(s, 0, []);
    s.boss = boss;
    Object.assign(boss, { x: p.x + 160, y: p.y, entering: false, pylons: [], clones: [] });
    const hp = boss.hp;
    fire();
    tick(30);
    expect(boss.hp).toBeLessThan(hp);
  });

  it.each(FIELD_WEAPONS)('%s respects cooldown, heat, expiry and restart', id => {
    const { s, p, fire, tick, sim } = setup(id);
    fire();
    fire();
    expect(s.bullets).toHaveLength(0);
    expect(s.weaponFields).toHaveLength(1);
    expect(s.weaponFields[0].kind).toBe(id);
    expect(p.heat).toBeGreaterThan(0);
    tick(45);
    expect(s.weaponFields).toHaveLength(0);
    sim.selectStarterWeapon('pulse_blaster');
    sim.startNewGame();
    expect(sim.state.player.loadout.slots.wing_l1?.weaponId).toBe(id);
  });

  it('chains through three distinct targets and stops at a gap', () => {
    const { s, add, fire, tick } = setup('arc_weaver');
    const group = [add(100, 0), add(160, 15), add(240, 23)];
    const distant = add(550, 0);
    fire();
    tick(3);
    expect(s.weaponFields[0].path).toHaveLength(4);
    expect(group.every(e => e.hp < e.maxHp)).toBe(true);
    expect(distant.hp).toBe(distant.maxHp);
  });

  it('burns only inside the forward sweep, once per enemy', () => {
    const { add, fire, tick } = setup('sun_crescent');
    const front = add(126, 50), behind = add(-100, 0);
    fire();
    tick(10);
    const hp = front.hp;
    expect(hp).toBeLessThan(front.maxHp);
    expect(front.burnMs).toBeGreaterThan(0);
    tick(8);
    expect(front.hp).toBe(hp);
    expect(behind.hp).toBe(behind.maxHp);
  });

  it('slows targets on both sides as the ice front reaches them', () => {
    const { add, fire, tick } = setup('frost_nova');
    const left = add(-140, 0), right = add(140, 0), far = add(0, 380);
    fire();
    tick(1);
    expect(left.hp).toBe(left.maxHp);
    tick(16);
    expect(left.ionizedMs).toBeGreaterThan(0);
    expect(right.ionizedMs).toBeGreaterThan(0);
    expect(far.hp).toBe(far.maxHp);
  });

  it('pulls before collapsing at the selected point and deals damage once', () => {
    const { add, p, s, fire, tick } = setup('void_bloom');
    const target = add(220, 0);
    fire();
    expect(s.weaponFields[0].x).toBeCloseTo(p.x + 150);
    tick(12);
    expect(target.x).toBeLessThan(p.x + 220);
    expect(target.hp).toBe(target.maxHp);
    tick(16);
    const hp = target.hp;
    expect(hp).toBeLessThan(target.maxHp);
    tick(13);
    expect(target.hp).toBe(hp);
  });
});
