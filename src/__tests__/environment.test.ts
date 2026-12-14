import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { generateSectorMap } from '../game/map/SectorMapGenerator';
import { OrbitalVista } from '../render/OrbitalVista';
import { createNebulaDriftMaterial } from '../render/shaders/sectorSky';

describe('Sector scenery', () => {
  it('wraps the same cloud field across sector transitions', () => {
    const cloud = () => createNebulaDriftMaterial().uniforms.uNoise.value as THREE.DataTexture;
    const first = cloud();
    expect(first.wrapS).toBe(THREE.RepeatWrapping);
    expect(first.wrapT).toBe(THREE.RepeatWrapping);
    expect(Buffer.from(first.image.data).equals(Buffer.from(cloud().image.data))).toBe(true);
  });

  it.each([390 / 844, 16 / 10, 21 / 9])('frames distant bodies at aspect %s after travel', aspect => {
    const camera = new THREE.PerspectiveCamera(58, aspect, 1, 560);
    camera.position.set(-41, 76, 60);
    camera.lookAt(-41, 0, 44);
    camera.updateMatrixWorld();
    const vista = new OrbitalVista(new THREE.Texture());
    for (const seed of [1001, 1002, 1003, 1007, 1008]) {
      const map = generateSectorMap(seed);
      vista.setSector(map);
      for (const hangar of [true, false]) {
        vista.update(camera, map, 13, 584, -790, hangar);
        const [giant, moon] = vista.children;
        const screen = giant.getWorldPosition(new THREE.Vector3()).project(camera);
        expect(screen.x).toBeGreaterThan(.7);
        expect(screen.y).toBeGreaterThan(.4);
        expect(Math.max(screen.x, screen.y, Math.abs(screen.z))).toBeLessThan(1);
        expect(moon.visible).toBe(!hangar);
        const visible = giant.children.filter(obj => obj.visible);
        expect(visible.length).toBe(map.biomeId === 'emerald_veil' ? 2 :
          ['violet_abyss', 'crimson_forge'].includes(map.biomeId) ? 1 : 3);
      }
    }
  });

  it('exports one instancable manta mesh with separate wing, tail and horn UV bands', async () => {
    const bytes = readFileSync('public/assets/models/ambient_manta.glb');
    const model = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
    const meshes = model.scene.getObjectsByProperty('isMesh', true);
    expect(meshes).toHaveLength(1);
    const { position, uv } = (meshes[0] as THREE.Mesh).geometry.attributes;
    expect(uv.count).toBe(position.count);
    const bands = new Set<number>();
    for (let i = 0; i < uv.count; i++) bands.add(Math.floor(1 - uv.getY(i)));
    expect([...bands].sort()).toEqual([0, 1, 2]);
  });
});
