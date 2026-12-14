import * as THREE from 'three';
import type { HullClassId } from '../config/hulls';
import type { BulletEntity } from '../game/types';
import { GLSL3_COMMON_AND_HASH } from './shaders/shaderLib';

export const COMET = { helix: 0, tide: 1, ribbon: 2, solar: 3, vortex: 4, flare: 5, hostile: 6 } as const;
const pulse = { interceptor: COMET.tide, carrier: COMET.helix, sniper: COMET.ribbon, juggernaut: COMET.solar };

export function cometStyle(b: Pick<BulletEntity, 'isEnemy' | 'element' | 'homing' | 'visualStyle' | 'bounces'>, hull: HullClassId) {
  if (b.isEnemy) return COMET.hostile;
  if (b.element === 'parried') return COMET.flare;
  if (b.element === 'burn') return COMET.solar;
  if (b.homing || b.visualStyle === 'petal') return COMET.vortex;
  if (b.visualStyle === 'needle' || b.element === 'ion') return COMET.ribbon;
  if (b.visualStyle === 'orb') return COMET.solar;
  return b.bounces ? COMET.helix : pulse[hull];
}

// Local origin is the luminous tip. Reveal the wake as the projectile travels,
// so a freshly fired volley never paints across the ship.
export class CometBatch extends THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  private readonly params: THREE.InstancedBufferAttribute;

  constructor(capacity: number) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(-0.4, 0, 0);
    const params = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    geo.setAttribute('aComet', params.setUsage(THREE.DynamicDrawUsage));
    super(geo, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        in vec3 aComet;
        flat out vec3 vComet;
        out vec2 vUv;
        void main() {
          vUv = uv;
          vComet = aComet;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: /* glsl */ `
        ${GLSL3_COMMON_AND_HASH}
        uniform float uTime;
        flat in vec3 vComet;
        in vec2 vUv;
        out vec4 fragColor;

        float ink(float d, float w, float aa) {
          return (1. - smoothstep(w - aa, w + aa, abs(d))) * smoothstep(0., aa, w);
        }
        float zig(float x) { return abs(fract(x) - .5) * 4. - 1.; }
        void main() {
          float x = (.90 - vUv.x) / .90;
          float y = vUv.y * 2. - 1.;
          float aa = max(.006, fwidth(y) * .52);
          float s = max(0., x);
          float fade = 1. - smoothstep(vComet.z - .18, vComet.z, s);
          if (fade <= .001) discard;
          int kind = int(vComet.x);
          float time = uTime * 5.7 + vComet.y;
          float u = s * 13. - time;
          float widen = smoothstep(.016, .29, s);
          float w = widen * (1. - .65 * s);
          float tail = 1. - smoothstep(.17, 1., s);
          float axial = exp(-abs(y) * 6. - abs(x) * 5.);
          vec3 light = vec3(0.);
          vec3 glow;
          if (kind == 6) {
            // Keep red collision markers legible through overlapping enemy fire.
            glow = vec3(1., .018, .052);
            float spine = ink(y, .17 * tail, aa);
            float forks = ink(abs(y) - .28 * w, .052 * tail, aa);
            light = glow * (.65 * spine + .42 * forks) * tail;
          } else if (kind == 0) {
            glow = vec3(.19, 1., .018);
            for (int i = 0; i < 2; i++) {
              float a = s * 18. - time + float(i) * PI;
              float h = y - .71 * w * sin(a);
              float width = (.086 + .057 * cos(a)) * (1. - s * .78);
              light += mix(glow * .32, vec3(.82, 1.45, .025), .5 + .5 * cos(a)) *
                (ink(h, width, aa) + .5 * ink(h - width * 1.45, .014, aa));
            }
            light += glow * ink(y, .024, aa);
          } else if (kind == 1) {
            glow = vec3(.012, 1., .54);
            float flow = y - .52 * w * sin(u + .76 * sin(u * 1.22));
            float width = (.19 + .135 * sin(u + .55)) * (1. - s * .74);
            light = glow * (.78 * ink(flow, width, aa) + .4 * ink(flow + .21 * w, width * .73, aa));
            light += vec3(.39, 1., .78) * ink(flow - width * .68, .034 * tail, aa);
            light += glow * (.62 * ink(flow - .32 * w, .064 * tail, aa)
              + .75 * ink(y + .42 * w * sin(u - .8), .056 * tail, aa));
          } else if (kind == 2) {
            glow = vec3(.028, .21, 1.);
            for (int i = 0; i < 3; i++) {
              float a = u * .69 + float(i) * 2.09;
              float h = y - w * (.64 * sin(a) + .09 * sin(u * 2.));
              float width = (.084 + .072 * cos(a)) * (1. - s * .68);
              light += mix(vec3(.16, .025, .93), vec3(.12, .86, 1.45), .5 + .5 * cos(a)) *
                (ink(h, width, aa) + .44 * ink(h + .13 * w, .014, aa));
            }
          } else if (kind == 3) {
            glow = vec3(1., .18, .004);
            float fire = y + w * (.21 * zig(u * .34) - .09 * zig(u * .91));
            float width = (.2 + .084 * zig(u * .55)) * tail;
            light = glow * ink(fire, width, aa) + vec3(1.5, .76, .015) * ink(fire - width * .58, width * .43, aa);
            float fork = abs(fire) - w * (.52 + .26 * zig(u * .41));
            light += vec3(1., .43, .01) * ink(fork, (.032 + .051 * zig(u * .49)) * tail, aa);
          } else if (kind == 4) {
            glow = vec3(.55, .015, 1.);
            float h = y - .39 * w * sin(u * 1.32);
            light = glow * .8 * ink(h, .27 * tail, aa);
            // Roll the outer flame into a row of spiral eddies.
            float cell = 3.8 * s - time * .19;
            vec2 q = vec2((fract(cell) - .5) * 1.62, h - .18 * sin(floor(cell) * 2.));
            float r = length(q);
            float curl = .5 + .5 * sin(atan(q.y, q.x) + r * 13. - time);
            light += mix(glow * .25, vec3(1., .18, 1.32), smoothstep(.28, .95, curl))
               * (1. - smoothstep(.18 + .31 * curl, .21 + .33 * curl, r)) * widen;
            light += glow * ink(h + .35 * w, .046 * tail, aa);
          } else {
            glow = vec3(1., .014, .41);
            float lane = floor(y * 9.);
            vec2 scatter = hash22(vec2(lane, vComet.y));
            float streak = fract(s * .92 - time * .114 + scatter.x + y * .31);
            float h = y + w * .18 * sin(u + sin(u * 2.));
            light = glow * (ink(h, (.29 - .28 * streak) * tail, aa) +
              ink(h + .33 * w * sin(u), .053, aa) +
              .86 * smoothstep(.67, .92, streak) * ink(h, .44 * tail, aa));
          }
          float behind = smoothstep(.004, .091, x);
          // Hairline highlights and small fragments shed by the moving tail.
          if (kind != 6) {
            float row = floor((y + 1.) * 16.);
            vec2 grain = hash22(vec2(row, vComet.y));
            float track = abs(fract((y + 1.) * 16.) - .5);
            float motes = fract(s * 1.2 - time * .13 + grain.x);
            light += glow * (1. - smoothstep(.07, .36, track)) * smoothstep(.87, .995, motes)
              * smoothstep(.26, .81, grain.y) * tail;
          }
          vec3 col = light * behind * (1. - .66 * s);
          col += glow * (.16 * axial + .12 * exp(-4. * abs(y)) * tail * behind);
          // Split, arrow-shaped head with a white cutting edge and a soft corona.
          float tip = max(abs(y) - (.036 + 1.19 * x), x - .123 - abs(y) * .31);
          float head = 1. - smoothstep(-aa, aa, tip);
          float hot = exp(-length(vec2(x * 7. - .42, y * 1.55)) * 3.9);
          col += glow * hot * 1.55 + (vec3(2.3) + glow) * (head + hot * .57);
          if (kind == 6) col *= vec3(.85, .08, .11);
          col += (glow + .38) * ink(y, .049 * tail, aa) * behind * (1. - smoothstep(.12, .43, s));
          float edge = (1. - smoothstep(.52, .98, abs(y))) * smoothstep(-.1, -.018, x);
          fragColor = vec4(col * fade * edge, 1.);
        }
      `,
    }), capacity);
    this.count = 0;
    this.params = params;
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.frustumCulled = false;
  }

  put(index: number, matrix: THREE.Matrix4, style: number, id: number, reveal: number): void {
    this.setMatrixAt(index, matrix);
    this.params.setXYZ(index, style, (id % 109) * 2.39996, Math.min(1, reveal + .18));
  }

  finish(count: number, time: number): void {
    this.material.uniforms.uTime.value = time;
    this.count = count;
    this.visible = count > 0;
    if (count) {
      this.params.needsUpdate = true;
      this.instanceMatrix.needsUpdate = true;
    }
  }
}
