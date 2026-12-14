import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GraphicsQuality } from '../game/types';

const formation = [
  [0, 0, 10.8], [-10, -8.6, 5.1], [-13, 5.4, 4.4], [-18, -13, 3.2], [-21, -.8, 3.8],
];

// The whole school shares the Blender surface and a single draw call.
// UV bands distinguish fins, tail and cephalic lobes on the same mesh.
export class RaySchool extends THREE.Group {
  private readonly pose = new THREE.Object3D();
  private school?: THREE.InstancedMesh;
  private readonly shader = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true,
    uniforms: {
      uTime: { value: 0 }, uTint: { value: new THREE.Color() },
      uVisibility: { value: 1 }, uPlayer: { value: new THREE.Vector2() },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uPlayer;
      out vec2 vUV;
      out float vPhase, vStrength;
      void main() {
        vUV = vec2(uv.x, 1.-uv.y);
        float phase = uTime * 1.55 + float(gl_InstanceID) * 1.45;
        vec3 p = position;
        float span = abs(p.z);
        float wave = phase + p.x * 2.6 - span * 2.8;
        p.y += span * span * (.51 * sin(wave) + .08);
        p.z *= 1. - .13 * span * abs(sin(wave));
        float tail = max(0., -p.x-.34);
        p.z += tail * tail * .124 * sin(phase + p.x * 3.6);
        p.y += tail * .11 * sin(phase + p.x * 2.);
        vec4 wp = modelMatrix * instanceMatrix * vec4(p,1.);
        vStrength = smoothstep(9.,34.,length(wp.xz - uPlayer));
        vPhase = phase;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      uniform float uVisibility;
      in vec2 vUV;
      in float vPhase, vStrength;
      out vec4 fragColor;
      void main() {
        float s = abs(vUV.x*2.-1.);
        float v = vUV.y / .9;
        float glow;
        if (vUV.y < .95) {
          float line = .24 + .24 * s + .055 * sin(s*14.);
          float dots = smoothstep(.32, .97, cos(s*67.)) * exp(-abs(v-line)*42.);
          float vein = pow(.5+.5*cos(62.*s + v*6.), 7.) * sin(3.14*v);
          glow = .81 * exp(-18.*v) + .32 * exp(-23.*abs(v-.96)) + .07*vein;
          glow += .93*dots + .24*exp(-abs(v-line)*11.) + .41*exp(-s*27.);
          glow *= .71 + .29*sin(vPhase*1.3 - s*7.);
        } else {
          glow = .21 + .32*smoothstep(.58,1.,vUV.x);
        }
        vec3 color = vec3(.002,.009,.028) + uTint * (.026 + glow * .57);
        fragColor = vec4(color, (.23 + .57*vStrength) * uVisibility);
      }
    `,
  });

  constructor() {
    super();
    new GLTFLoader().load('./assets/models/ambient_manta.glb', asset => {
      const ray = asset.scene.getObjectByProperty('isMesh', true) as THREE.Mesh;
      this.school = new THREE.InstancedMesh(ray.geometry, this.shader, formation.length);
      this.school.frustumCulled = false;
      this.school.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.school.renderOrder = -5;
      this.add(this.school);
    }, undefined, () => console.warn('Ambient ray mesh unavailable'));
  }

  setTint(hex: number): void {
    this.shader.uniforms.uTint.value.setHex(hex).lerp(new THREE.Color(0x5cf9ee), .46);
  }

  update(time: number, x: number, z: number, quality: GraphicsQuality, visibility: number): void {
    if (!this.school) return;
    const travel = ((time * 3.4 + 59) % 218) - 96;
    const fade = 1 - THREE.MathUtils.smoothstep(Math.abs(travel - 13), 67, 107);
    this.visible = visibility * fade > .01;
    if (!this.visible) return;
    const u = this.shader.uniforms;
    u.uTime.value = time;
    u.uVisibility.value = visibility * fade;
    u.uPlayer.value.set(x,z);
    this.school.count = quality === 'high' ? formation.length : 3;
    for (let i = 0; i < this.school.count; i++) {
      const [dx,dz,size] = formation[i];
      const a = time * .23 - .44 * i;
      const pose = this.pose;
      pose.position.set(x * .78 + travel + dx, -13.5 - i * 1.75 + Math.sin(a),
        z * .78 + 16.5 + dz - .14 * travel + Math.sin(a) * 3.6);
      pose.rotation.set(.19 * Math.sin(a), .14 - .23 * Math.cos(a), .055 * Math.cos(time + i));
      pose.scale.setScalar(size);
      pose.updateMatrix();
      this.school.setMatrixAt(i, pose.matrix);
    }
    this.school.instanceMatrix.needsUpdate = true;
  }
}
