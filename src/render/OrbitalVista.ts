import * as THREE from 'three';
import type { SectorMapState } from '../game/types';
import { createProceduralPlanetMaterial } from './shaders/gameShaders';

function layer(geometry: THREE.BufferGeometry, ring: boolean) {
  return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, forceSinglePass: true,
    blending: ring ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: { uTint: { value: new THREE.Color() } },
    vertexShader: /* glsl */ `
      out vec2 vLocal;
      void main() {
        vLocal = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      in vec2 vLocal;
      out vec4 fragColor;
      void main() {
        float r = length(vLocal);
        if (${ring}) {
          float x = r - 1.23;
          float w = max(.002, fwidth(x));
          float mask = smoothstep(.015,.22,x) * (1.-smoothstep(.79,1.,x));
          float shadow = smoothstep(-.47,.95,vLocal.x);
          float rings = .34 + .12 * sin(36.*x) + .07 * cos(79.*x);
          rings += .14 * sin(215.*x) * (1.-smoothstep(.008,.04,w));
          float gap = smoothstep(.018,.028+w,abs(x-.65));
          float wire = exp(-abs(x-.74)/w) + exp(-abs(x-.14)/w);
          float alpha = mask * (rings * gap + .43*wire) * (1.-.71*shadow);
          vec3 color = mix(uTint,vec3(.91,.68,.39),smoothstep(.21,.68,x));
          fragColor = vec4(color * (.42 + .4 * wire), alpha);
        } else {
          float h = max(0., r-1.);
          float sun = smoothstep(-1.,.9,dot(vLocal,vec2(-.85,.53)));
          float light = (.1 + sun) * (.23 * exp(-h * 38.) + .09 * exp(-h * 8.));
          fragColor = vec4(uTint,light * (1. - smoothstep(1.37,1.59,r)));
        }
      }
    `,
  }));
}

// Solar prominences and an eclipsed corona share the sky's seamless flow map.
function sunLayer(noise: THREE.Texture) {
  return new THREE.Mesh(new THREE.PlaneGeometry(4,4), new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false,
    uniforms: { uNoise: { value: noise }, uTime: { value: 0 }, uEclipse: { value: false } },
    vertexShader: /* glsl */ `
      out vec2 vLocal;
      void main() {
        vLocal = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      in vec2 vLocal;
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform bool uEclipse;
      out vec4 fragColor;
      vec2 flow(vec2 p) { return texture(uNoise,p).rg - .5; }
      void main() {
        float r = length(vLocal);
        float t = uTime * .024;
        vec2 dir = vLocal / max(r,.001);
        vec2 cell = flow(vLocal*.81 + vec2(t,0.));
        vec2 streak = flow((vLocal / max(r,.86)) * 1.84 + cell*.28 - .51*r + t);
        vec2 detail = flow(vLocal*3.6 + streak*.57 - t);
        float plasma = .59*cell.x + .68*streak.y + .28*detail.x;
        float d = abs(r-1.);
        float rim = exp(-d*94.) + .48*exp(-d*20.);
        float corona = exp(-max(0.,r-1.)*5.5) * smoothstep(-.29,.31,plasma);
        float disc = 1.-smoothstep(.987,1.006,r);
        vec3 color;
        if (uEclipse) {
          float bead = pow(max(0.,dot(dir,vec2(-.8,.6))),32.);
          color = vec3(.003,.001,.013) + vec3(.37,.065,.94) * corona * (1.-disc);
          color += mix(vec3(.42,.11,.95),vec3(1.,.61,.91),bead) * rim * (.42+1.8*bead);
          color += vec3(.82,.34,1.) * exp(-abs(vLocal.y-.6)*150.-abs(vLocal.x+.8)*2.7);
        } else {
          float fire = smoothstep(-.24,.37,plasma + .09*detail.y);
          float spots = smoothstep(-.37,.14,cell.y + .35*detail.x);
          color = mix(vec3(.091,.004,.009),vec3(.68,.113,.009),fire*spots) * disc;
          color += vec3(1.,.36,.041) * (.32*rim + .51*corona);
          color += vec3(.87,.16,.012) * exp(-abs(r-1.11-.49*plasma)*47.) * (1.-disc);
        }
        float fade = 1.-smoothstep(1.08,1.68,r);
        fragColor = vec4(color, fade * max(disc, .69));
      }
    `,
  }));
}

// Camera-relative framing keeps the center clear even after a long warp.
export class OrbitalVista extends THREE.Group {
  private readonly giant = new THREE.Group();
  private readonly globe = new THREE.Mesh(new THREE.SphereGeometry(1, 72, 48),
    createProceduralPlanetMaterial(0x09162e, 0x184366, 0x357a99, 0x4ad8ff));
  private readonly moon = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24),
    createProceduralPlanetMaterial(0x1f0d1c, 0x522130, 0xb86634, 0xff9f44));
  private readonly rings = layer(new THREE.RingGeometry(1.23, 2.24, 160), true);
  private readonly halo = layer(new THREE.PlaneGeometry(3.2,3.2), false);

  private readonly sun: ReturnType<typeof sunLayer>;

  constructor(noise: THREE.Texture) {
    super();
    this.sun = sunLayer(noise);
    this.sun.renderOrder = this.halo.renderOrder = -10;
    this.rings.renderOrder = -9;
    this.rings.rotation.x = 1.265;
    this.giant.add(this.globe, this.rings, this.halo, this.sun);
    this.add(this.giant, this.moon);
  }

  setSector(map: SectorMapState): void {
    const { planetA, planetB } = map.palette;
    const eclipse = map.biomeId === 'violet_abyss';
    this.sun.visible = eclipse || map.biomeId === 'crimson_forge';
    this.sun.material.uniforms.uEclipse.value = eclipse;
    this.globe.visible = this.halo.visible = !this.sun.visible;
    this.rings.visible = !this.sun.visible && map.biomeId !== 'emerald_veil';
    for (const body of [this.globe,this.moon]) {
      const palette = body === this.globe ? planetA : planetB;
      const u = body.material.uniforms;
      u.uColorDark.value.setHex(palette[0]);
      u.uColorMid.value.setHex(palette[1]);
      u.uColorBand.value.setHex(palette[2]);
      u.uAtmoColor.value.setHex(palette[3]);
    }
    this.halo.material.uniforms.uTint.value.setHex(planetA[3]);
    this.rings.material.uniforms.uTint.value.setHex(planetA[3]);
  }

  update(camera: THREE.PerspectiveCamera, map: SectorMapState, time: number,
    x: number, z: number, hangar: boolean, warp = 0): void {
    const { aspect } = camera;
    const depth = camera.position.y + 89;
    const height = depth * 2 / camera.projectionMatrix.elements[5];
    const a = map.planetAOffset, b = map.planetBOffset;
    const px = (.415 - .044 * Math.sin((x + a.x) * .019)) * aspect;
    const py = (hangar ? .329 : .255) + .05 * Math.sin((z + a.z) * .019);
    const size = Math.min(1, Math.max(.46, aspect));
    this.position.copy(camera.position);
    this.quaternion.copy(camera.quaternion);
    this.giant.position.set(px * height, py * height, -depth);
    const radius = this.sun.visible ? .135 : .215;
    this.giant.scale.setScalar(height * size * radius * (hangar ? .88 : 1) * a.scale);
    const tilt = map.biomeId === 'amber_frontier' ? -.48 : .33;
    this.giant.rotation.z = this.sun.visible ? 0 : tilt + .19 * Math.sin(a.x + time * .035);
    this.sun.material.uniforms.uTime.value = time;
    this.globe.rotation.set(-.29, time * .018, 0);
    this.moon.visible = !hangar;
    this.moon.position.set((-.34 - .068 * Math.sin((x+b.x)*.023)) * height * aspect,
      (-.265 + .074 * Math.sin((z+b.z)*.022)) * height, -depth);
    this.moon.scale.setScalar(.06 * height * size * b.scale);
    this.moon.rotation.set(.32, -.04*time, -.5);
    for (const object of [this.giant,this.moon]) {
      object.position.x *= 1 + warp * 3;
      object.position.y *= 1 + warp * 3;
    }
    for (const body of [this.globe, this.moon]) {
      const u = body.material.uniforms;
      u.uTime.value = time;
      u.uLightDir.value.set(-.89, .43, -.32).normalize().applyQuaternion(camera.quaternion);
    }
  }
}
