import * as THREE from 'three';
import { GLSL3_COMMON_AND_HASH, GLSL3_NOISE } from './shaders/shaderLib';

export const BLAST = { fire: 0, arc: 1, crystal: 2, void: 3 } as const;
export type BlastKind = keyof typeof BLAST;

// One bounded batch for ground fractures, shock fronts, sparks and elemental bursts.
// Geometry grows on the GPU. Instance data changes only on spawn and during aging.
export class BlastBatch extends THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  private readonly bursts: THREE.InstancedBufferAttribute;
  private readonly lives: Float32Array;
  private readonly transform = new THREE.Matrix4();
  private next = 0;

  constructor(capacity = 24) {
    const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const bursts = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    geo.setAttribute('aBurst', bursts.setUsage(THREE.DynamicDrawUsage));
    super(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, premultipliedAlpha: true,
      glslVersion: THREE.GLSL3,
      vertexShader: /* glsl */ `
        in vec3 aBurst;
        flat out vec3 vBurst;
        out vec2 vP;
        void main() {
          vBurst = aBurst;
          if (aBurst.x >= 1.) {
            gl_Position = vec4(2., 2., 2., 1.);
            vP = vec2(0.);
            return;
          }
          float spread = 1. - pow(1. - min(1., aBurst.x * 2.55), 3.);
          vP = (uv * 2. - 1.) * spread;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position * spread, 1.);
        }
      `,
      fragmentShader: /* glsl */ `
        ${GLSL3_COMMON_AND_HASH}
        ${GLSL3_NOISE}
        flat in vec3 vBurst;
        in vec2 vP;
        out vec4 fragColor;

        // Stable, angular fractures. Interpolate linearly between kinks.
        float fracture(float x, float seed) {
          float i = floor(x);
          return mix(hash12(vec2(i, seed)), hash12(vec2(i + 1., seed)), fract(x)) - .5;
        }
        void main() {
          float t = vBurst.x;
          float seed = vBurst.y;
          int kind = int(vBurst.z);
          vec2 p = vP;
          float r = length(p);
          float pixel = max(.002, fwidth(r));
          if (r >= 1.) discard;
          float angle = atan(p.y, p.x) / TAU + .5;
          float spread = 1. - pow(1. - min(1., t * 2.55), 3.);
          vec3 edge = kind == 0 ? vec3(1., .071, .003) :
                      kind == 1 ? vec3(.024, .20, 1.) :
                      kind == 2 ? vec3(.012, .66, 1.) : vec3(.51, .016, 1.);
          vec3 hot = kind == 0 ? vec3(1.85, .76, .045) :
                     kind == 3 ? vec3(1.32, .27, 1.45) : vec3(.39, 1.21, 1.95);

          // Forks break off the parent at the same radius on every frame.
          float sectors = kind == 1 ? 8. : 11.;
          float lane = angle * sectors + seed;
          float id = mod(floor(lane), sectors) + floor(seed);
          vec2 rnd = hash22(vec2(id, seed));
          float jitter = kind == 1 ? floor(t * 13.) * 19. : 0.;
          float lateral = (fract(lane) - .5) * r;
          float bend = fracture(r * 12., id + jitter) * .51 + fracture(r * 29., id + 92. + jitter) * .19;
          float d = lateral - bend * r;
          float split = .19 + rnd.y * .32;
          float fork = d + sign(rnd.x - .5) * max(0., r - split) * .81;
          float line = min(abs(d), abs(fork) * 1.7);
          float reach = min(spread, .54 + rnd.x * .42);
          float mask = 1. - smoothstep(reach * .65, reach, r);
          float strength = (kind == 1 ? 1.3 : .66) * mask * (1. - smoothstep(.23, .92, t));
          vec3 col = (edge * exp(-line * 42.) + hot * (1. - smoothstep(.002, .008 + pixel, line))) * strength;
          if (kind == 2) {
            // Alternating facets, with a bevel and a long tapered point.
            float h = r / max(.001, reach);
            float width = (.065 + .041 * rnd.y) * min(h * 6., (1. - h) * 1.56);
            float shard = 1. - smoothstep(width - pixel, width + pixel, abs(lateral));
            float facet = smoothstep(-pixel, pixel, lateral - .018 * sin(h * 5.));
            col += shard * mix(edge * .55, hot, facet) * (1. - smoothstep(.34, .84, t));
          }

          // An incandescent rim and a slower, broken echo.
          float front = .92 * spread;
          float dust = gradientNoise(p * 7.7 + seed - t * 2.1);
          front += .026 * dust * spread;
          float rim = exp(-abs(r - front) / (.009 + pixel));
          float wake = exp(-abs(r - front + .038) * 17.);
          float echo = exp(-abs(r - front * .68 - bend * .06) * 83.);
          float ring = (.74 + .22 * cos(10. * angle * TAU - t * 8.) + dust * .49);
          col += (rim * hot + edge * (wake * .88 + echo * .52)) * ring * (1. - smoothstep(.09, .49, t));
          float flash = 1. - smoothstep(.035, .25, t);
          col += flash * (vec3(3.) * exp(-11. * r) + hot * exp(-abs(p.y) * 105. - abs(p.x) * 4.));
          col += edge * exp(-r * 5.) * (1. - t) * 1.4;

          // Independent glints travel past the wave front and linger in the smoke.
          float sector = angle * 38. + seed;
          vec2 star = hash22(vec2(floor(sector), seed + 57.));
          float dist = (.27 + star.x * .69) * (1. - pow(1. - t, 5.));
          vec2 q = abs(vec2(fract(sector) - .5, r - dist) * vec2(r * .165, 1.));
          float ray = exp(-q.x * 210. - q.y * 29.) + exp(-q.y * 237. - q.x * 57.);
          float twinkle = .65 + .35 * sin(t * 28. + star.y * 18.);
          col += (hot * ray + edge * exp(-length(q) * 44.)) * twinkle * (1. - smoothstep(.43, .93, t));
          // Premultiplied soot can darken the arena while the sparks stay additive.
          float soot = 0.;
          if (kind == 0) {
            vec2 cloud = p * (5.8 - t * 2.8) + vec2(seed, -t);
            float curl = gradientNoise(cloud * 3. + dust);
            float smoke = gradientNoise(cloud + curl * .44) + .56 * curl + .32 * dust;
            float halo = abs(r - (.26 + .34 * t));
            float density = smoothstep(.45, .84, .81 - halo * 1.58 + smoke * .48);
            soot = density * smoothstep(.21, .46, t) * (1. - smoothstep(.55, .97, t)) * .83;
            col += soot * vec3(.035, .013, .021);
            float coal = smoke + .09 * gradientNoise(cloud * 7.) - halo;
            col += (edge * smoothstep(.28, .61, coal) + hot * smoothstep(.53, .82, coal))
              * (1. - smoothstep(.29, .91, t)) * smoothstep(.08, .19, t);
          }
          float boundary = 1. - smoothstep(.94, 1., r / max(.001, spread));
          fragColor = vec4(col, soot) * boundary * (1. - smoothstep(.89, 1., r));
        }
      `,
    }), capacity);
    this.bursts = bursts;
    this.lives = new Float32Array(capacity);
    this.frustumCulled = false;
    this.renderOrder = 1;
    this.reset();
  }

  reset(): void {
    this.count = this.next = 0;
    this.visible = false;
    this.lives.fill(0);
  }

  spawn(x: number, z: number, radius: number, duration: number, kind: BlastKind): void {
    const i = this.next;
    this.next = (i + 1) % this.lives.length;
    this.count = Math.max(this.count, i + 1);
    this.lives[i] = duration;
    this.bursts.setXYZ(i, 0, Math.random() * 193, BLAST[kind]);
    this.setMatrixAt(i, this.transform.makeScale(radius, 1, radius).setPosition(x, .23, z));
    this.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    let active = 0;
    for (let i = 0; i < this.count; i++) {
      if (!this.lives[i]) continue;
      const t = this.bursts.getX(i) + dt / this.lives[i];
      this.bursts.setX(i, Math.min(t, 1));
      if (t >= 1) this.lives[i] = 0;
      else active++;
    }
    this.visible = active > 0;
    if (!active) this.count = this.next = 0;
    else this.bursts.needsUpdate = true;
  }
}
