import * as THREE from 'three';
import { arenaToWorldX, arenaToWorldZ, WORLD_SCALE } from '../config/constants';
import { FIELD_WEAPONS } from '../config/weapons';
import { CRESCENT_HALF_ANGLE, IMPLOSION_AT, waveProgress } from '../game/WeaponField';
import type { WeaponField } from '../game/types';
import { GLSL3_COMMON_AND_HASH } from './shaders/shaderLib';

// Each pulse occupies one quad, each linked pair one narrow strip.
export class WeaponFieldBatch extends THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  private readonly data: THREE.InstancedBufferAttribute;
  private readonly pose = new THREE.Object3D();

  constructor() {
    const capacity = 192;
    const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const data = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    geo.setAttribute('aField', data.setUsage(THREE.DynamicDrawUsage));
    super(geo, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      transparent: true, depthWrite: false, premultipliedAlpha: true,
      vertexShader: /* glsl */ `
        in vec3 aField;
        flat out vec3 vField;
        out vec2 vPos;
        void main() {
          vPos = uv * 2. - 1.;
          vField = aField;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: /* glsl */ `
        ${GLSL3_COMMON_AND_HASH}
        in vec2 vPos;
        flat in vec3 vField;
        out vec4 fragColor;

        float jitter(float x, float seed) {
          return mix(hash12(vec2(x, seed)), hash12(vec2(floor(x)+1., seed)), fract(x)) - .5;
        }
        void main() {
          vec2 p = vPos;
          float t = vField.y;
          float fade = 1. - smoothstep(.54, 1., t);
          if (vField.x == ${FIELD_WEAPONS.indexOf('arc_weaver')}.0) {
            float x = p.x * .5 + .5;
            float phase = floor(t * 5.) + vField.z;
            float line = sin(x * PI) * (jitter(x * 9., phase) + .38 * jitter(x * 26., phase + 22.));
            float h = p.y - line;
            float fork = h + sin(x * TAU * 1.5) * .34;
            vec3 c = vec3(.12,.39,1.) * (exp(-abs(h) * 4.) + .71 * exp(-abs(fork) * 33.));
            c += vec3(.91,1.,1.5) * (exp(-abs(h) * 24.) * 2.2 + exp(-length(vec2((1.-x)*5.,p.y))*6.));
            fragColor = vec4(c * fade * (1. - smoothstep(.67,1.,abs(p.y))), 0.);
            return;
          }
          float r = length(p);
          if (r > 1.) discard;
          float a = atan(p.y, p.x);
          float d = 1. - r;
          float aa = max(.003, fwidth(r));
          vec3 color;
          float opacity = 0.;
          if (vField.x == ${FIELD_WEAPONS.indexOf('sun_crescent')}.0) {
            float arc = 1. - smoothstep(${CRESCENT_HALF_ANGLE - .25}, ${CRESCENT_HALF_ANGLE}, abs(a));
            float flame = .5 + .26 * sin(a * 23. - t * 15. + d * 16.) + .24 * sin(a * 41. + t * 11.);
            float blade = exp(-d * 11. / (.08 + arc * flame));
            float cut = exp(-abs(d - .027) / (.011 + aa));
            float echo = exp(-abs(d - .18 - .06 * sin(a * 6. + t * 15.)) * 90.);
            color = (vec3(1.,.095,.006) * (blade * 2.1 + echo * flame + .24 * r * r)
                 + vec3(1.85,.94,.28) * cut) * arc;
          } else if (vField.x == ${FIELD_WEAPONS.indexOf('frost_nova')}.0) {
            float facet = a / TAU * 32.;
            float shard = abs(fract(facet) - .5);
            float height = .09 + .28 * hash12(vec2(floor(facet), 18.));
            float shape = smoothstep(.0,.03, d) * (1. - smoothstep(.81, 1., d/height + shard * 2.7));
            float ring = exp(-abs(d - .035) / (.009 + aa));
            color = vec3(.03,.76,.95) * (shape + .42 * exp(-d * 8.) + .28 * exp(-abs(d - .19) * 74.));
            color += vec3(.59,1.,1.45) * (ring + shape * step(.5,fract(facet)) * .62);
          } else {
            float pull = min(1., t / ${IMPLOSION_AT});
            float spiral = a * 4. + 12. * r + t * 23.;
            float band = .5 + .5 * cos(spiral + .48 * sin(3. * spiral - 8. * r));
            float core = .31 - .18 * pull;
            float hole = 1. - smoothstep(core - .02, core, r);
            float rim = exp(-abs(r-core) * 57.);
            float flash = exp(-abs(t - ${IMPLOSION_AT}) * 27.);
            color = vec3(.42,.036,1.) * (pow(band, 3.) * d * 1.3 + .49 * exp(-abs(d-.049)*63.));
            color = color * (1.-hole) + vec3(1.,.47,1.4) * rim;
            color += vec3(1.1,.61,1.92) * flash * (1. - r*r);
            opacity = (.88 * hole + .1 * d) * (1. - flash);
          }
          fragColor = vec4(color,opacity) * fade * smoothstep(0.,.016,d);
        }
      `,
    }), capacity);
    this.count = 0;
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.data = data;
    this.frustumCulled = false;
  }

  private put(x: number, y: number, angle: number, length: number, width: number,
    kind: number, t: number): void {
    if (this.count >= this.data.count) return;
    this.pose.position.set(arenaToWorldX(x), .28, arenaToWorldZ(y));
    this.pose.rotation.y = -angle;
    this.pose.scale.set(length * WORLD_SCALE, 1, width * WORLD_SCALE);
    this.pose.updateMatrix();
    this.setMatrixAt(this.count, this.pose.matrix);
    this.data.setXYZ(this.count, kind, t, this.count * 29);
    this.count++;
  }

  update(fields: WeaponField[]): void {
    this.count = 0;
    for (const field of fields) {
      const t = field.ageMs / field.durationMs;
      const type = FIELD_WEAPONS.indexOf(field.kind);
      if (field.kind === 'arc_weaver') {
        for (let i = 1; i < field.path.length; i++) {
          const a = field.path[i - 1], b = field.path[i];
          const dx = b.x - a.x, dy = b.y - a.y;
          this.put((a.x+b.x)/2, (a.y+b.y)/2, Math.atan2(dy, dx), Math.hypot(dx, dy)/2, 17, type, t);
        }
      } else {
        const radius = field.radius * (field.kind === 'void_bloom' ? 1 : waveProgress(field));
        this.put(field.x, field.y, field.angle, radius, radius, type, t);
      }
    }
    this.visible = this.count > 0;
    if (this.visible) {
      this.data.needsUpdate = true;
      this.instanceMatrix.needsUpdate = true;
    }
  }
}
