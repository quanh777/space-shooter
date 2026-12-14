import * as THREE from 'three';
import { GLSL3_COMMON_AND_HASH } from './shaderLib';

// Bake two tileable noise fields once. Red and green give independent velocities
// for the dust. Blue adds high frequency flecks to the bright edges.
function makeCloudNoise(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  let seed = 0x62cc51;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const grid = Float32Array.from({ length: size * size }, random);
  function sample(x: number, y: number, period: number): number {
    const i = Math.floor(x), j = Math.floor(y);
    const nextI = (i + 1) % period, nextJ = (j + 1) % period;
    const u = (x-i) ** 2 * (3 - 2 * (x-i)), v = (y-j) ** 2 * (3 - 2 * (y-j));
    const a = grid[i+j*size] * (1-u) + grid[nextI+j*size] * u;
    const b = grid[i+nextJ*size] * (1-u) + grid[nextI+nextJ*size] * u;
    return (a * (1-v) + b * v) - .5;
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = 4 * (y * size + x);
      let value = 0;
      for (let period = 4, amp = .53; period <= size; period *= 2, amp *= .57) {
        value += amp * sample(x * period / size, y * period / size, period);
      }
      data[index] = Math.min(255, Math.max(0, 128 + 235 * value));
      data[index+2] = Math.floor(random() * 256);
      data[index+3] = 255;
    }
  }
  for (let i = 0; i < size * size; i++) data[i*4+1] = data[((i+27191) % (size*size))*4];
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createNebulaDriftMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthWrite: false,
    uniforms: {
      uNoise: { value: makeCloudNoise() },
      uTime: { value: 0 },
      uOffset: { value: new THREE.Vector2() },
      uSeed: { value: 0 },
      uCloud: { value: new THREE.Color() },
      uLight: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uBossTint: { value: new THREE.Color() },
      uThreat: { value: 0 },
      uWarp: { value: 0 },
      uDetail: { value: 1 },
      uMenu: { value: 0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      flat out float vAspect;
      void main(){
        vUv = uv;
        vAspect = projectionMatrix[1][1] / projectionMatrix[0][0];
        gl_Position = vec4(position.xy, 1., 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      ${GLSL3_COMMON_AND_HASH}
      in vec2 vUv;
      flat in float vAspect;
      uniform sampler2D uNoise;
      uniform vec2 uOffset;
      uniform float uTime, uSeed, uWarp, uThreat, uDetail, uMenu;
      uniform vec3 uCloud, uLight, uHorizon, uBossTint;
      out vec4 fragColor;

      vec2 field(vec2 p) { return texture(uNoise, p).rg - .5; }

      vec3 starDust(vec2 p, float freq) {
        vec2 id = floor(p * freq);
        vec2 rand = hash22(id);
        vec2 q = fract(p * freq) - .16 - .68 * rand;
        float lum = hash12(id + 219.);
        float d = length(q);
        float star = exp(-d * 90.) + .054 * exp(-d * 14.);
        float glitter = .8 + .2 * sin(uTime * 1.7 + rand.x * TAU);
        return mix(vec3(.46,.77,1.),vec3(1.,.71,.42),rand.y) * star * pow(lum,4.) * glitter;
      }

      void main(){
        vec2 screen = vUv - .5;
        vec2 p = screen * vec2(vAspect, 1.);
        float dist = length(screen);
        float quiet = smoothstep(.13, .53, dist);
        vec2 drift = vec2(.003, -.0012) * uTime;
        vec2 uv = p * (1. - .16 * uWarp) + uOffset;
        vec2 q = uv + vec2(uSeed, .31);
        vec2 flow = field(q * .52 + drift);
        vec2 fold = field(q * 1.18 + .24 * flow - drift);
        vec2 gas = field(q * 2.74 + .26 * flow + .106 * fold + drift * .45);
        vec3 detail = texture(uNoise, q * 9.6 + .28 * gas).rgb;
        float grain = detail.r - .5 + .16 * (detail.b - .5);
        float haze = dot(flow, vec2(.39, .23)) + .27 * fold.y + .115 * gas.x + .05 * grain;
        float arc = screen.y - .37 + .19 * sin(p.x * 3.1 + uSeed * 1.8) + haze;
        float veil = screen.y + .44 + .18 * cos(p.x * 3.7 - uSeed) - .9 * haze;
        float top = exp(-abs(arc) * 7.3);
        float bottom = exp(-abs(veil) * 9.2);
        float gasLight = smoothstep(-.32,.33, fold.x + gas.y * .74 + grain * .24);
        float clouds = max(top, bottom) * (.28 + .92 * gasLight);
        float strata = exp(-abs(arc + .018 * grain) * 40.) + .58 * exp(-abs(veil + .03 * gas.y) * 36.);
        float density = smoothstep(-.25,.39, haze + .12 * fold.x + .12 * gas.x);
        vec3 base = vec3(.004,.008,.026) + uCloud * (.037 + .085 * density);
        vec3 light = mix(uLight, uBossTint, .54 * uThreat);
        vec3 dust = mix(uCloud, uHorizon, smoothstep(.05,.86, bottom + fold.y * .45));
        vec3 glow = dust * (clouds * .65 + .095 * density);
        glow += light * (strata * (.024 + .24 * gasLight) + clouds * clouds * .15);
        float silhouette = smoothstep(-.06,.4, gas.x * .23 + fold.x * .42 + flow.y * .59);
        glow *= 1. - .85 * silhouette;

        // A curtain of refracted light rises from the upper stream.
        float beamX = p.x + p.y * .53 + .045 * flow.x;
        float beam = field(vec2(beamX * 3., .25 + drift.x)).r;
        float rays = smoothstep(-.16, .41, beam + .36 * sin(beamX * 18. - uTime * .16));
        glow += light * rays * .066 * smoothstep(-.19, .54, p.y);
        if (uDetail > .5) {
          float eddies = field(q * 17. + .55 * gas + .14 * fold).y;
          glow *= 1. + .56 * eddies;
        }

        // The far sun lights up the other side of the frame from the ringed planet.
        vec2 sun = vec2(-.32 * vAspect, .225 + .041 * sin(uSeed * 7.));
        vec2 v = p - sun + uOffset * .24;
        float d = length(v);
        vec3 flare = mix(uHorizon, vec3(1.,.81,.61), .56);
        glow += flare * (.074 * exp(-d * 8.) + .4 * exp(-d * 62.) + 1.75 * exp(-d * 360.));
        glow += flare * .25 * exp(-abs(v.x)*14. - abs(v.y)*630.);
        glow += light * .17 * exp(-abs(v.y)*48. - abs(v.x)*680.);
        vec3 stars = starDust(uv, 56.);
        if (uDetail > .5) stars += starDust(uv + .56, 105.) * .69;
        vec3 color = base + glow * (.13 + .8 * quiet) + stars * (.28 + .94 * quiet);
        color *= 1. - .25 * uThreat + .4 * uWarp;
        // Suspended ash in the light of distant fires along the horizon.
        float luminance = dot(color,vec3(.23,.69,.08));
        color = mix(color,vec3(luminance)*vec3(1.04,.99,.91),.42+.25*uMenu);
        float ash = smoothstep(.03,.36,haze+.21*gas.y);
        color += vec3(.25,.067,.014)*ash*top*quiet;
        color *= mix(1., .56 + .3 * quiet, uMenu);
        fragColor = vec4(color,1.);
      }
    `,
  });
}
