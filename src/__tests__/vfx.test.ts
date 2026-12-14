import * as THREE from 'three';
import { describe, it, expect } from 'vitest';
import { arenaToWorldX, arenaToWorldZ } from '../config/constants';
import { createInitialGameState } from '../game/GameState';
import type { BulletEntity } from '../game/types';
import { BlastBatch } from '../render/BlastBatch';
import { COMET, CometBatch, cometStyle } from '../render/CometBatch';
import { VFXSystem } from '../render/VFXSystem';

const shot: BulletEntity = {
  id: 1, x: 320, y: 240, dx: 0, dy: -1, speed: 12, radius: 4, damage: 1,
  color: '#ffffff', hex: 0xffffff, isEnemy: false, pierceLeft: 0, hitIds: new Set(),
  age: 8, bounces: 0, isCritVisual: false, visualStyle: 'bolt',
};

describe('Combat effects', () => {
  it('leaves exhaust to the nozzle shaders when the ship turns or dashes', () => {
    const state = createInitialGameState();
    const fx = new VFXSystem();
    state.phase = 'PLAYING';
    state.player.moving = true;
    for (let i = 0; i < 30; i++) {
      state.player.x += 3;
      state.player.facingAngle += .07;
      state.player.dashActive = i >= 20;
      fx.update(state, i / 60);
      const extraWake = fx.group.children.some(mesh =>
        mesh instanceof THREE.Mesh && mesh.visible && mesh.geometry.hasAttribute('color')
      );
      expect(extraWake).toBe(false);
    }
  });

  it('varies wake speed with projectile speed while keeping the flow bounded', () => {
    const state = createInitialGameState();
    const fx = new VFXSystem();
    state.phase = 'PLAYING';
    state.bullets = [1, 8, 40].map((speed, id) => ({ ...shot, id, speed }));
    fx.update(state, .2);
    const batch = fx.group.children.find((child): child is CometBatch => child instanceof CometBatch)!;
    const params = batch.geometry.getAttribute('aComet');
    expect(params.getW(0)).toBeCloseTo(2.8);
    expect(params.getW(1)).toBeCloseTo(8 * .1 * 36 / 7.8);
    expect(params.getW(2)).toBeCloseTo(4.2);
    expect(batch.material.uniforms.uTime.value).toBe(.2);
  });

  it('distinguishes incoming shots, hull pulses, upgrades and reflected shots', () => {
    expect(cometStyle(shot, 'interceptor')).toBe(COMET.tide);
    expect(cometStyle(shot, 'carrier')).toBe(COMET.helix);
    expect(cometStyle(shot, 'juggernaut')).toBe(COMET.solar);
    expect(cometStyle(shot, 'sniper')).toBe(COMET.ribbon);
    expect(cometStyle({ ...shot, homing: true }, 'carrier')).toBe(COMET.vortex);
    expect(cometStyle({ ...shot, element: 'parried' }, 'carrier')).toBe(COMET.flare);
    expect(cometStyle({ ...shot, element: 'burn' }, 'carrier')).toBe(COMET.solar);
    expect(cometStyle({ ...shot, element: 'burn', isEnemy: true }, 'carrier')).toBe(COMET.hostile);
  });

  it('caps burst slots and removes expired effects even when a slot is reused', () => {
    const batch = new BlastBatch(2);
    batch.spawn(0, 0, 5, 3, 'fire');
    batch.spawn(0, 1, 6, .4, 'arc');
    batch.spawn(1, 0, 7, .2, 'crystal');
    batch.update(.3);
    expect(batch.count).toBe(2);
    expect(batch.visible).toBe(true);
    expect(batch.geometry.getAttribute('aBurst').getX(0)).toBe(1);
    batch.update(.15);
    expect(batch.visible).toBe(false);
    expect(batch.count).toBe(0);
  });

  it('keeps the leading point aligned and batches a dense volley without changing simulation data', () => {
    const state = createInitialGameState();
    const fx = new VFXSystem();
    state.phase = 'PLAYING';
    state.bullets = Array.from({ length: 600 }, (_, id) => ({ ...shot, id, isEnemy: id >= 300 }));
    for (let i = 0; i < 32; i++) fx.spawnExplosion(i * 10, 400, 'medium', 0x66eeff, 'arc');
    fx.update(state, .1);
    const comets = fx.group.children.find((child): child is CometBatch => child instanceof CometBatch)!;
    const blasts = fx.group.children.find((child): child is BlastBatch => child instanceof BlastBatch)!;
    expect(comets.count).toBe(600);
    expect(blasts.count).toBe(24);
    const transform = new THREE.Matrix4();
    comets.getMatrixAt(0, transform);
    const head = new THREE.Vector3().applyMatrix4(transform);
    expect(head.x).toBeCloseTo(arenaToWorldX(shot.x));
    expect(head.z).toBeCloseTo(arenaToWorldZ(shot.y));
    expect(new THREE.Vector3(-.9, 0, 0).applyMatrix4(transform).z).toBeGreaterThan(head.z);
    expect(state.bullets[1]).toEqual(shot);
    state.phase = 'MENU';
    state.bullets = [];
    fx.update(state, .2);
    expect(comets.visible).toBe(false);
    expect(blasts.visible).toBe(false);
  });
});
