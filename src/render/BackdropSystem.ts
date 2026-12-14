import * as THREE from 'three';
import { RaySchool } from './RaySchool';
import { OrbitalVista } from './OrbitalVista';
import {
  TUTORIAL_HOLD_MS,
  arenaToWorldX,
  arenaToWorldZ,
} from '../config/constants';
import type { GameState, GraphicsQuality, SectorMapProp } from '../game/types';
import {
  createArenaDeckMaterial,
  createAtmosphericSmokeMaterial,
  createNebulaDriftMaterial,
  createScrollingPointsMaterial,
} from './shaders/gameShaders';

const HORIZON = {
  azure_rift: 0x8a54e3, crimson_forge: 0xffa73e, emerald_veil: 0x3475ed,
  violet_abyss: 0xf354a6, amber_frontier: 0xe35337,
} as const;

const ATMO_PARTICLE_COUNT = 340;
const ATMO_HALF_X = 110;
const ATMO_HALF_Z = 90;

export class BackdropSystem {
  public readonly group = new THREE.Group();

  private quality: GraphicsQuality = 'high';
  private readonly sky = createNebulaDriftMaterial();
  private readonly vista = new OrbitalVista(this.sky.uniforms.uNoise.value);
  private readonly rays = new RaySchool();
  private smokeNearMat: THREE.ShaderMaterial;
  private smokeNearPlane: THREE.Mesh;
  private atmoParticles: THREE.Points;
  private atmoParticleMat: THREE.ShaderMaterial;
  private atmoDriftX = 0.85;
  private atmoDriftZ = 2.35;
  private atmoOffsetX = 0;
  private atmoOffsetZ = 0;

  private arenaDeckMat: THREE.ShaderMaterial;
  private deckPlane: THREE.Mesh;
  private starLayerNear: THREE.Points;
  private starLayerNearMat: THREE.ShaderMaterial;
  private starNearOffsetX = 0;
  private starNearOffsetZ = 0;
  private starLayerFar: THREE.Points;
  private starLayerFarMat: THREE.ShaderMaterial;
  private starFarOffsetX = 0;
  private starFarOffsetZ = 0;
  // Scenery stays beneath the collision plane.
  private mapPropsGroup = new THREE.Group();
  private rockGeos: THREE.BufferGeometry[];
  private propEntries: Array<{
    mesh: THREE.Object3D; materials: THREE.Material[]; rotSpeed: number; baseY: number; phase: number;
  }> = [];
  private beaconPulses: Array<{ mat: THREE.MeshStandardMaterial; phase: number }> = [];
  private lastMapSeed = -1;

  // Opening green warmup pad
  private tutorialGroup = new THREE.Group();
  private tutorialOuterRing: THREE.Mesh;
  private tutorialProgressMesh: THREE.Mesh;
  private tutorialGuideLine: THREE.Line;
  private tutorialGuidePos: Float32Array;

  private floorPulseAge = 10;
  private warpTravelX = 0;
  private warpTravelZ = 0;
  private warpSmokeTime = 0;

  constructor() {
    const background = new THREE.Mesh(new THREE.PlaneGeometry(2,2), this.sky);
    background.frustumCulled = false;
    background.renderOrder = -100;
    this.group.add(background, this.vista, this.rays);

    // Two parallax star layers wrapped on GPU around the player
    const farBuilt = this.createStarLayer(520, -30, -16, 0.34, 0.72);
    this.starLayerFar = farBuilt.points;
    this.starLayerFarMat = farBuilt.mat;
    const nearBuilt = this.createStarLayer(260, -14, -4, 0.48, 0.9);
    this.starLayerNear = nearBuilt.points;
    this.starLayerNearMat = nearBuilt.mat;
    this.group.add(this.starLayerFar, this.starLayerNear);

    // Single dual-octave atmospheric cosmic smoke veil so fill-rate stays lean
    this.smokeNearMat = createAtmosphericSmokeMaterial();
    this.smokeNearPlane = new THREE.Mesh(new THREE.PlaneGeometry(290, 290), this.smokeNearMat);
    this.smokeNearPlane.rotation.x = -Math.PI / 2;
    this.smokeNearPlane.position.set(0, -6.8, 0);
    this.smokeNearPlane.renderOrder = -3;
    this.group.add(this.smokeNearPlane);

    // Floating space dust / embers — wrapped on GPU in a box around the ship
    const pPos = new Float32Array(ATMO_PARTICLE_COUNT * 3);
    const pCol = new Float32Array(ATMO_PARTICLE_COUNT * 3);
    const pPhase = new Float32Array(ATMO_PARTICLE_COUNT);
    for (let i = 0; i < ATMO_PARTICLE_COUNT; i++) {
      const rx = ((i * 73 + 19) % 997) / 997;
      const ry = ((i * 137 + 41) % 991) / 991;
      const rz = ((i * 211 + 83) % 983) / 983;
      const baseY = -15.0 + ry * 19.0;
      pPos[i * 3] = (rx - 0.5) * ATMO_HALF_X * 2;
      pPos[i * 3 + 1] = baseY;
      pPos[i * 3 + 2] = (rz - 0.5) * ATMO_HALF_Z * 2;
      pPhase[i] = (i * 0.618033988) % (Math.PI * 2);
      pCol[i * 3] = 0.6;
      pCol[i * 3 + 1] = 0.85;
      pCol[i * 3 + 2] = 1.0;
    }
    const atmoGeo = new THREE.BufferGeometry();
    atmoGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    atmoGeo.setAttribute('aColor', new THREE.BufferAttribute(pCol, 3));
    atmoGeo.setAttribute('aPhase', new THREE.BufferAttribute(pPhase, 1));
    this.atmoParticleMat = createScrollingPointsMaterial(0.62, 0.66, true, this.createSoftParticleTexture());
    this.atmoParticleMat.uniforms.uHalfSpanXZ.value.set(ATMO_HALF_X, ATMO_HALF_Z);
    this.atmoParticleMat.uniforms.uWaveAmp.value = 0.42;
    this.atmoParticles = new THREE.Points(atmoGeo, this.atmoParticleMat);
    this.atmoParticles.frustumCulled = false;
    this.atmoParticles.renderOrder = -1;
    this.group.add(this.atmoParticles);

    // Reuse the same rock geometry across all sectors.
    this.rockGeos = [
      this.buildCraggyRockGeometry(0),
      this.buildCraggyRockGeometry(1),
      this.buildCraggyRockGeometry(2),
    ];

    this.arenaDeckMat = createArenaDeckMaterial();
    this.deckPlane = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), this.arenaDeckMat);
    this.deckPlane.rotation.x = -Math.PI / 2;
    this.deckPlane.position.y = -0.75;
    this.group.add(this.deckPlane);
    this.group.add(this.mapPropsGroup);

    // Green starting circle for Wave 0 warmup
    this.tutorialOuterRing = new THREE.Mesh(
      new THREE.RingGeometry(5.3, 5.85, 48),
      new THREE.MeshBasicMaterial({
        color: 0x38f288,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    );
    this.tutorialOuterRing.rotation.x = -Math.PI / 2;

    const fillDisc = new THREE.Mesh(
      new THREE.CircleGeometry(5.3, 48),
      new THREE.MeshBasicMaterial({
        color: 0x22ff77,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      })
    );
    fillDisc.rotation.x = -Math.PI / 2;

    this.tutorialProgressMesh = new THREE.Mesh(
      new THREE.RingGeometry(4.0, 4.9, 48),
      new THREE.MeshBasicMaterial({
        color: 0x88ffcc,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    this.tutorialProgressMesh.rotation.x = -Math.PI / 2;
    this.tutorialProgressMesh.position.y = 0.05;

    this.tutorialGroup.add(this.tutorialOuterRing, fillDisc, this.tutorialProgressMesh);
    this.tutorialGroup.visible = false;
    this.group.add(this.tutorialGroup);

    this.tutorialGuidePos = new Float32Array(6);
    const guideGeo = new THREE.BufferGeometry();
    guideGeo.setAttribute('position', new THREE.BufferAttribute(this.tutorialGuidePos, 3));
    this.tutorialGuideLine = new THREE.Line(
      guideGeo,
      new THREE.LineBasicMaterial({ color: 0x38f288, transparent: true, opacity: 0.55 })
    );
    this.tutorialGuideLine.visible = false;
    this.group.add(this.tutorialGuideLine);
  }

  private createSoftParticleTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.75)');
    grad.addColorStop(0.75, 'rgba(255,255,255,0.2)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildCraggyRockGeometry(variant: 0 | 1 | 2): THREE.BufferGeometry {
    const geo = new THREE.IcosahedronGeometry(1.18, 2);
    const pos = geo.attributes.position;
    const freqA = 2.6 + variant * 0.7;
    const freqB = 4.1 + variant * 0.9;
    const squashY = variant === 1 ? 0.68 : variant === 2 ? 1.18 : 0.84;
    const stretchX = variant === 0 ? 1.24 : variant === 2 ? 0.88 : 1.05;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const ridge =
        Math.sin(x * freqA + variant * 1.4) * Math.cos(z * freqB) * 0.24 +
        Math.cos(y * 3.5 - x * 2.1 + variant) * 0.16;
      const disp = Math.max(0.55, 1.0 + ridge);
      pos.setXYZ(i, x * disp * stretchX, y * disp * squashY, z * disp);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }

  triggerFloorPulse(arenaX: number, arenaY: number): void {
    this.arenaDeckMat.uniforms.uPulseOriginXZ.value.set(
      arenaToWorldX(arenaX),
      arenaToWorldZ(arenaY)
    );
    this.floorPulseAge = 0;
  }

  setQuality(q: GraphicsQuality): void {
    this.quality = q;
    this.sky.uniforms.uDetail.value = q === 'low' ? 0 : 1;
    if (q === 'high') {
      this.atmoParticles.geometry.setDrawRange(0, ATMO_PARTICLE_COUNT);
    } else if (q === 'medium') {
      this.atmoParticles.geometry.setDrawRange(0, Math.floor(ATMO_PARTICLE_COUNT * 0.5));
    }
  }

  setPointScale(framebufferHeight: number): void {
    const scale = Math.max(120, framebufferHeight * 0.5);
    this.starLayerFarMat.uniforms.uPointScale.value = scale;
    this.starLayerNearMat.uniforms.uPointScale.value = scale;
    this.atmoParticleMat.uniforms.uPointScale.value = scale;
  }

  private createStarLayer(
    count: number,
    yMin: number,
    yMax: number,
    size: number,
    opacity: number
  ): { points: THREE.Points; mat: THREE.ShaderMaterial } {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const palette = [
      new THREE.Color(0xf4f7ff),
      new THREE.Color(0x99ddff),
      new THREE.Color(0xffcc88),
      new THREE.Color(0xd0e2ff),
    ];

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 240;
      positions[i * 3 + 1] = yMin + Math.random() * (yMax - yMin);
      positions[i * 3 + 2] = (Math.random() - 0.5) * 190;
      phases[i] = i * 0.43;

      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const mat = createScrollingPointsMaterial(size, opacity, true);
    mat.uniforms.uHalfSpanXZ.value.set(120, 95);
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = -8;
    return { points, mat };
  }

  private buildLandmarkVisual(p: SectorMapProp): THREE.Object3D {
    const baseMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(p.hex).multiplyScalar(.12),
      emissive: p.hex,
      emissiveIntensity: p.stratum === 'deep' ? .025 : .05,
      roughness: p.kind === 'asteroid' || p.kind === 'debris_cluster' ? 0.88 : 0.42,
      metalness: p.kind === 'asteroid' ? 0.16 : 0.72,
    });

    if (p.kind === 'asteroid') {
      const rock = new THREE.Mesh(this.rockGeos[p.variant % this.rockGeos.length], baseMat);
      rock.userData.cachedGeo = true;
      return rock;
    }

    const g = new THREE.Group();
    const accentMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(p.accentHex).multiplyScalar(.22),
      emissive: p.accentHex,
      emissiveIntensity: p.stratum === 'deep' ? .075 : .14,
      roughness: 0.28,
      metalness: 0.5,
    });

    if (p.kind === 'crystal') {
      const baseRock = new THREE.Mesh(this.rockGeos[p.variant % this.rockGeos.length], baseMat);
      baseRock.scale.set(0.75, 0.55, 0.75);
      baseRock.userData.cachedGeo = true;
      g.add(baseRock);
      const spireCount = 3 + (p.variant % 2);
      for (let i = 0; i < spireCount; i++) {
        const ang = (i / spireCount) * Math.PI * 2 + p.seedPhase;
        const spire = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), accentMat);
        spire.scale.set(0.46, 1.55 + (i % 2) * 0.45, 0.46);
        spire.position.set(Math.cos(ang) * 0.34, 0.35, Math.sin(ang) * 0.34);
        spire.rotation.set(Math.sin(ang) * 0.38, ang, Math.cos(ang) * 0.38);
        g.add(spire);
      }
      return g;
    }

    if (p.kind === 'ruin_ring') {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.19, 8, 22), baseMat);
      g.add(ring);
      const innerArc = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.06, 6, 20), accentMat);
      g.add(innerArc);
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.48, 0.32), baseMat);
        pylon.position.set(Math.cos(ang) * 1.55, Math.sin(ang) * 1.55, 0);
        pylon.rotation.z = ang;
        g.add(pylon);
      }
      return g;
    }

    if (p.kind === 'beacon_spire') {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.48, 2.8, 8), baseMat);
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.08, 6, 14), baseMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 0.62;
      const tipMat = accentMat.clone();
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), tipMat);
      beacon.position.y = 1.55;
      this.beaconPulses.push({ mat: tipMat, phase: p.seedPhase });
      g.add(mast, collar, beacon);
      return g;
    }

    if (p.kind === 'derelict_hulk') {
      const spine = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.72, 0.96), baseMat);
      g.add(spine);
      for (let r = -1; r <= 1; r++) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.05, 1.35), baseMat);
        rib.position.x = r * 0.75;
        g.add(rib);
      }
      const brokenWing = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.14, 1.65), baseMat);
      brokenWing.position.set(0.35, 0.28, 0.78);
      brokenWing.rotation.set(0.32, -0.25, 0.18);
      g.add(brokenWing);
      const warnMat = accentMat.clone();
      const warnLamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), warnMat);
      warnLamp.position.set(-0.9, 0.44, 0);
      this.beaconPulses.push({ mat: warnMat, phase: p.seedPhase });
      g.add(warnLamp);
      return g;
    }

    // Scrap cluster: twisted beam plus a few angry-looking rock shards
    baseMat.dispose();
    accentMat.dispose();
    const shardMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(p.hex).multiplyScalar(.12),
      emissive: p.hex,
      emissiveIntensity: 0.18,
      roughness: 0.78,
      metalness: 0.56,
    });
    const shardCount = 4 + (p.variant % 2);
    for (let i = 0; i < shardCount; i++) {
      const isPlate = i % 2 === 0;
      const piece = new THREE.Mesh(
        isPlate ? new THREE.BoxGeometry(0.68, 0.16, 0.46) : this.rockGeos[i % this.rockGeos.length],
        shardMat
      );
      if (!isPlate) {
        piece.userData.cachedGeo = true;
        piece.scale.setScalar(0.38);
      }
      const a = (i / shardCount) * Math.PI * 2 + p.seedPhase;
      piece.position.set(Math.cos(a) * 0.85, Math.sin(a * 1.7) * 0.35, Math.sin(a) * 0.85);
      piece.rotation.set(a * 0.7, a, i * 0.5);
      g.add(piece);
    }
    const girder = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.6, 6), shardMat);
    girder.rotation.set(0.45, 0.2, 1.1);
    g.add(girder);
    return g;
  }

  private clearMapPropsGroup(): void {
    const disposedMats = new Set<THREE.Material>();
    this.mapPropsGroup.traverse((node) => {
      const m = node as THREE.Mesh;
      if (m.isMesh) {
        if (!m.userData.cachedGeo && m.geometry) {
          m.geometry.dispose();
        }
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (mat && !disposedMats.has(mat)) {
            disposedMats.add(mat);
            mat.dispose();
          }
        }
      }
    });
    while (this.mapPropsGroup.children.length > 0) {
      this.mapPropsGroup.remove(this.mapPropsGroup.children[0]);
    }
    this.propEntries = [];
    this.beaconPulses = [];
  }

  private syncSectorMap(state: GameState): void {
    const map = state.sectorMap;
    if (map.seed === this.lastMapSeed) return;
    this.lastMapSeed = map.seed;

    // Swap biome colors when warping into a new sector
    const pal = map.palette;
    const sky = this.sky.uniforms;
    sky.uSeed.value = ((map.seed * 41) % 107) * .037;
    sky.uCloud.value.setHex(pal.nebulaTintHex);
    sky.uLight.value.setHex(pal.gridHex);
    sky.uHorizon.value.setHex(HORIZON[map.biomeId]);
    this.arenaDeckMat.uniforms.uAccentColor.value.setHex(pal.gridHex);
    this.vista.setSector(map);
    this.rays.setTint(pal.gridHex);

    // Retint drifting smoke sheet & space dust for the new sector
    const atmo = map.atmosphere;
    (this.smokeNearMat.uniforms.uColorPrimary.value as THREE.Color).setHex(atmo.smokePrimaryHex);
    (this.smokeNearMat.uniforms.uColorSecondary.value as THREE.Color).setHex(atmo.smokeSecondaryHex);
    this.smokeNearMat.uniforms.uOpacity.value = atmo.smokeOpacity * 0.28;
    this.smokeNearMat.uniforms.uScale.value = atmo.smokeScale;
    (this.smokeNearMat.uniforms.uDrift.value as THREE.Vector2).set(atmo.smokeSpeedX, atmo.smokeSpeedZ);

    const colAttr = this.atmoParticles.geometry.getAttribute('aColor') as THREE.BufferAttribute;
    const cPrim = new THREE.Color(atmo.particleHex);
    const cAlt = new THREE.Color(atmo.particleAltHex);
    for (let i = 0; i < ATMO_PARTICLE_COUNT; i++) {
      const c = i % 3 === 0 ? cAlt : cPrim;
      colAttr.setXYZ(i, c.r, c.g, c.b);
    }
    colAttr.needsUpdate = true;
    this.atmoParticleMat.uniforms.uSize.value = atmo.particleSize;
    this.atmoParticleMat.uniforms.uOpacity.value = Math.min(0.22, atmo.particleOpacity * 0.52);
    const nextBlending =
      atmo.particleKind === 'ash' ? THREE.NormalBlending : THREE.AdditiveBlending;
    if (this.atmoParticleMat.blending !== nextBlending) {
      this.atmoParticleMat.blending = nextBlending;
      this.atmoParticleMat.needsUpdate = true;
    }
    this.atmoDriftX = atmo.particleDriftX;
    this.atmoDriftZ = atmo.particleDriftZ;

    // Swap in fresh landmark props
    this.clearMapPropsGroup();
    for (const p of map.props) {
      if (p.stratum === 'near' || (p.scale < 1.2 && p.id % 2 === 0)) continue;
      const obj = this.buildLandmarkVisual(p);
      const wx = arenaToWorldX(p.x);
      const wz = arenaToWorldZ(p.y);
      const depth = p.depthY - 7;
      obj.position.set(wx, depth, wz);
      obj.scale.setScalar(p.scale);
      obj.rotation.set(p.seedPhase, p.seedPhase * 0.7, 0);
      this.mapPropsGroup.add(obj);
      const materials = new Set<THREE.Material>();
      obj.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        node.renderOrder = -6;
        node.material.transparent = true;
        node.material.depthWrite = false;
        materials.add(node.material);
      });
      this.propEntries.push({ mesh: obj, materials: [...materials], rotSpeed: p.rotSpeed, baseY: depth, phase: p.seedPhase });
    }
  }

  update(state: GameState, elapsedSec: number, dtSec: number, camera: THREE.PerspectiveCamera): void {
    this.syncSectorMap(state);
    const inMenu = state.phase === 'MENU';
    const isLow = this.quality === 'low';
    const hangar = inMenu || state.phase === 'SHOP';
    this.mapPropsGroup.visible = !hangar;
    this.deckPlane.visible = !hangar;
    this.smokeNearPlane.visible = !hangar && !isLow;
    this.atmoParticles.visible = !hangar && !isLow;

    const playerWX = inMenu ? 0 : arenaToWorldX(state.player.x);
    const playerWZ = inMenu ? 0 : arenaToWorldZ(state.player.y);

    const warpProg =
      !inMenu && state.warpTransition.active
        ? Math.min(1, state.warpTransition.elapsedMs / Math.max(1, state.warpTransition.durationMs))
        : 0;
    const warpBell = warpProg > 0 ? Math.sin(Math.PI * warpProg) : 0;
    const shipDirX = Math.cos(state.player.facingAngle);
    const shipDirZ = Math.sin(state.player.facingAngle);

    if (warpBell > 0.001) {
      this.warpTravelX += shipDirX * warpBell * 185 * dtSec;
      this.warpTravelZ += shipDirZ * warpBell * 185 * dtSec;
    }
    this.warpSmokeTime += dtSec * (1 + warpBell * 10.5);

    for (const pe of this.propEntries) {
      const dx = pe.mesh.position.x - playerWX;
      const dz = pe.mesh.position.z - playerWZ;
      const dist = Math.sqrt(dx*dx + dz*dz);
      const limit = isLow ? 82 : 125;
      const fade = THREE.MathUtils.smoothstep(dist, 11, 38) *
        (1 - THREE.MathUtils.smoothstep(dist, limit - 21, limit)) * (1 - warpBell);
      pe.mesh.visible = fade > .02;
      if (!pe.mesh.visible || hangar) continue;
      for (const m of pe.materials) m.opacity = fade * (pe.baseY < -24 ? .28 : .48);
      pe.mesh.rotation.y += pe.rotSpeed * dtSec;
      pe.mesh.position.y = pe.baseY + Math.sin(elapsedSec * 0.9 + pe.phase) * 0.25;
    }

    for (const bp of this.beaconPulses) {
      bp.mat.emissiveIntensity = 0.11 + 0.15 * (0.5 + 0.5 * Math.sin(elapsedSec * 3.4 + bp.phase));
    }

    // Wrap stars purely on GPU via uniform offsets (zero CPU per-particle buffer uploads)
    const starFarWarpVx = -shipDirX * warpBell * 185 * 0.68;
    const starFarWarpVz = -shipDirZ * warpBell * 185 * 0.68;
    this.starFarOffsetX = (this.starFarOffsetX + starFarWarpVx * dtSec) % 240;
    this.starFarOffsetZ = (this.starFarOffsetZ + (1.35 + starFarWarpVz) * dtSec) % 190;
    (this.starLayerFarMat.uniforms.uPlayerXZ.value as THREE.Vector2).set(playerWX, playerWZ);
    (this.starLayerFarMat.uniforms.uOffsetXZ.value as THREE.Vector2).set(
      this.starFarOffsetX,
      this.starFarOffsetZ
    );

    const starNearWarpVx = -shipDirX * warpBell * 185 * 1.2;
    const starNearWarpVz = -shipDirZ * warpBell * 185 * 1.2;
    this.starNearOffsetX = (this.starNearOffsetX + starNearWarpVx * dtSec) % 240;
    this.starNearOffsetZ = (this.starNearOffsetZ + (3.4 + starNearWarpVz) * dtSec) % 190;
    (this.starLayerNearMat.uniforms.uPlayerXZ.value as THREE.Vector2).set(playerWX, playerWZ);
    (this.starLayerNearMat.uniforms.uOffsetXZ.value as THREE.Vector2).set(
      this.starNearOffsetX,
      this.starNearOffsetZ
    );

    if (!inMenu && !isLow) {
      const atmoWarpVx = -shipDirX * warpBell * 150;
      const atmoWarpVz = -shipDirZ * warpBell * 150;
      this.atmoOffsetX = (this.atmoOffsetX + (this.atmoDriftX + atmoWarpVx) * dtSec) % (ATMO_HALF_X * 2);
      this.atmoOffsetZ = (this.atmoOffsetZ + (this.atmoDriftZ + atmoWarpVz) * dtSec) % (ATMO_HALF_Z * 2);
      (this.atmoParticleMat.uniforms.uPlayerXZ.value as THREE.Vector2).set(playerWX, playerWZ);
      (this.atmoParticleMat.uniforms.uOffsetXZ.value as THREE.Vector2).set(
        this.atmoOffsetX,
        this.atmoOffsetZ
      );
      this.atmoParticleMat.uniforms.uTime.value = elapsedSec;

      this.smokeNearPlane.position.set(playerWX, -6.8, playerWZ);
      this.smokeNearMat.uniforms.uTime.value = this.warpSmokeTime;
    }

    const sx = hangar ? 0 : playerWX + this.warpTravelX * .65;
    const sz = hangar ? 0 : playerWZ + this.warpTravelZ * .65;
    this.vista.update(camera, state.sectorMap, elapsedSec, sx, sz, hangar, warpBell);
    const sky = this.sky.uniforms;
    sky.uOffset.value.set(sx * .0013, -sz * .0013);
    sky.uTime.value = this.warpSmokeTime;
    sky.uMenu.value = hangar ? 1 : 0;
    sky.uWarp.value = warpBell;
    const boss = state.boss && !state.boss.dying ? state.boss : null;
    if (boss) sky.uBossTint.value.setHex(boss.hex);
    const threat = boss ? 1 : 0;
    this.rays.update(elapsedSec, playerWX, playerWZ, this.quality,
      hangar || state.sectorMap.biomeId !== 'emerald_veil' ? 0 : (1 - warpBell) * (1 - sky.uThreat.value));
    sky.uThreat.value += (threat - sky.uThreat.value) * (1 - Math.exp(-dtSec * 2.6));

    // Snap the deck in 10u grid steps shifted by warp distance so floor lines race under your wings
    const deckOffX = ((this.warpTravelX % 10) + 10) % 10;
    const deckOffZ = ((this.warpTravelZ % 10) + 10) % 10;
    this.deckPlane.position.set(
      Math.round(playerWX / 10) * 10 - deckOffX,
      -0.75,
      Math.round(playerWZ / 10) * 10 - deckOffZ
    );

    this.starLayerFarMat.uniforms.uTime.value = elapsedSec;
    this.starLayerNearMat.uniforms.uTime.value = elapsedSec;

    // Update analytically filtered star-chart shader
    this.floorPulseAge = Math.min(10, this.floorPulseAge + dtSec);
    this.arenaDeckMat.uniforms.uTime.value = elapsedSec;
    this.arenaDeckMat.uniforms.uPulseAge.value = this.floorPulseAge;
    this.arenaDeckMat.uniforms.uPlayerWorldXZ.value.set(playerWX, playerWZ);

    const lowHp = state.phase === 'PLAYING' && state.player.health / state.player.maxHealth <= 0.3;
    const outsideStorm = state.phase === 'PLAYING' && state.stormRing.outsideStorm;
    const bossAlert = Boolean(state.boss && !state.boss.dying);
    const alertLevel = outsideStorm
      ? 0.85 + Math.sin(elapsedSec * 10) * 0.15
      : bossAlert
        ? 0.6 + Math.sin(elapsedSec * 5) * 0.25
        : lowHp
          ? 0.5 + Math.sin(elapsedSec * 8) * 0.35
          : 0;
    this.arenaDeckMat.uniforms.uAlertLevel.value = alertLevel;

    // Tutorial 3D holographic zone
    if (state.phase === 'PLAYING' && state.tutorialCircle) {
      const tc = state.tutorialCircle;
      const wx = arenaToWorldX(tc.x);
      const wz = arenaToWorldZ(tc.y);
      this.tutorialGroup.visible = true;
      this.tutorialGroup.position.set(wx, -0.15, wz);

      const pulseScale = 1 + Math.sin(elapsedSec * 4) * 0.04;
      this.tutorialOuterRing.scale.set(pulseScale, pulseScale, 1);

      const ratio = Math.max(0.01, Math.min(1, tc.progressMs / TUTORIAL_HOLD_MS));
      this.tutorialProgressMesh.visible = tc.progressMs > 0;
      this.tutorialProgressMesh.scale.set(ratio, ratio, 1);

      this.tutorialGuideLine.visible = true;
      this.tutorialGuidePos[0] = arenaToWorldX(state.player.x);
      this.tutorialGuidePos[1] = 0.2;
      this.tutorialGuidePos[2] = arenaToWorldZ(state.player.y);
      this.tutorialGuidePos[3] = wx;
      this.tutorialGuidePos[4] = 0.2;
      this.tutorialGuidePos[5] = wz;
      (this.tutorialGuideLine.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate =
        true;
    } else {
      this.tutorialGroup.visible = false;
      this.tutorialGuideLine.visible = false;
    }
  }
}
