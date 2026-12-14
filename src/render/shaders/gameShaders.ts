import * as THREE from 'three';
import {
  GLSL3_COLOR_AND_SHADING,
  GLSL3_COMMON_AND_HASH,
  GLSL3_NOISE,
  GLSL3_PATTERN,
} from './shaderLib';

// Current lines bend around a slow swell, with a sonar pulse from the ship.
export function createArenaDeckMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPlayerWorldXZ: { value: new THREE.Vector2(0, 0) },
      uAccentColor: { value: new THREE.Color(0x38c8ff) },
      uAlertLevel: { value: 0 },
      uPulseOriginXZ: { value: new THREE.Vector2(0, 0) },
      uPulseAge: { value: 10.0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vWorldXZ;
      out vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldXZ = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_PATTERN}

      uniform float uTime;
      uniform vec2 uPlayerWorldXZ;
      uniform vec3 uAccentColor;
      uniform float uAlertLevel;
      uniform vec2 uPulseOriginXZ;
      uniform float uPulseAge;

      in vec2 vWorldXZ;
      in vec2 vUv;
      out vec4 fragColor;

      void main() {
        // Box-filtered major and minor grid lines so perspective distance never moire-flickers
        vec2 swell = vWorldXZ + 2.1 * sin(vWorldXZ.yx * 0.21 + uTime * vec2(0.19, -0.16));
        swell += 0.58 * sin(swell.yx * 0.62 - uTime * 0.23);
        vec2 majorCoord = swell * 0.1;
        vec2 minorCoord = swell * 0.30;
        vec2 majorW = fwidth(majorCoord);
        vec2 minorW = fwidth(minorCoord);

        float majorLines = filteredGrid(majorCoord, majorW, 38.0);
        float minorLines = filteredGrid(minorCoord, minorW, 56.0);

        // Soft floor glow around the player ship so it feels grounded in open void
        float distPlayer = length(vWorldXZ - uPlayerWorldXZ);
        float shipGlow = exp(-distPlayer * 0.032);

        // Lazy sonar ping radiating out from the cockpit
        float sweepDist = mod(uTime * 16.0, 68.0);
        float sweepRing = cubicPulse(sweepDist, 2.4, distPlayer) * (1.0 - sweepDist / 68.0);

        // Flash the star-chart grid whenever a big shockwave passes over it
        float blastRadius = uPulseAge * 48.0;
        float blastRing = cubicPulse(blastRadius, 3.2, length(vWorldXZ - uPulseOriginXZ))
                        * exp(-uPulseAge * 2.2);

        float gridIntensity = majorLines * (0.028 + 0.08 * shipGlow + 0.16 * sweepRing + 0.45 * blastRing)
                            + minorLines * (0.006 + 0.02 * shipGlow);

        vec3 baseCol = mix(uAccentColor, vec3(1.0, 0.22, 0.28), uAlertLevel);
        vec3 col = baseCol * gridIntensity;
        col += vec3(0.95, 0.72, 0.32) * blastRing * (majorLines * 0.9 + 0.12);

        // A dim pool of skylight with refracted shafts, even without the high-tier smoke pass.
        vec2 depth = vWorldXZ - uPlayerWorldXZ;
        float ray = depth.x * 0.74 + depth.y * 0.39 + 0.14 * swell.y;
        float bands = sin(ray * 0.29 + uTime * 0.17) + 0.42 * sin(ray * 0.73 - uTime * 0.12);
        float light = smoothstep(-0.9, 1.42, bands) * (1.0 - smoothstep(-52.0, 24.0, depth.y));
        vec3 water = mix(vec3(0.002, 0.006, 0.016), vec3(0.002, 0.033, 0.052), light);
        float alpha = saturate(gridIntensity + blastRing * 0.2);
        fragColor = vec4(water + col * alpha, 1.0);
      }
    `,
  });
}

// Glowing cylinder fence marking the Storm Ring ("step outside and regret it").
export function createStormWallMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0x38e8ff) },
      uOpacity: { value: 0.28 },
      uPulse: { value: 0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${GLSL3_COMMON_AND_HASH}

      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uPulse;

      in vec2 vUv;
      out vec4 fragColor;

      void main() {
        float h = vUv.y;
        float angle = vUv.x * TAU;
        float wave = sin(17. * angle - 2.1 * uTime) * .055 + sin(31. * angle + uTime) * .029;
        float curtain = .5 + .5 * cos(156. * angle + 12. * wave + h * 2.8);
        float base = exp(-h * 5.8);
        float edge = exp(-abs(h - .42 - wave) * 36.);
        float stream = .5 + .5 * sin(7. * angle + uTime * 1.4);
        float filaments = pow(curtain, 6.) * (.19 + .51 * stream);
        float pulse = cubicPulse(1. - uPulse, .24, h) * uPulse;
        float alpha = saturate((base + edge * .49 + filaments + pulse * 1.8) *
          (1. - smoothstep(.19, 1., h)) * uOpacity);
        vec3 col = mix(uColor, vec3(.82,.94,1.), .24 * edge + pulse * .56);
        fragColor = vec4(col, alpha);
      }
    `,
  });
}

// Procedural swirling gas-giant shader so background planets aren't flat painted beach balls.
export function createProceduralPlanetMaterial(
  colorDarkHex: number,
  colorMidHex: number,
  colorBandHex: number,
  atmoHex: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uColorDark: { value: new THREE.Color(colorDarkHex) },
      uColorMid: { value: new THREE.Color(colorMidHex) },
      uColorBand: { value: new THREE.Color(colorBandHex) },
      uAtmoColor: { value: new THREE.Color(atmoHex) },
      uLightDir: { value: new THREE.Vector3(0.55, 0.7, 0.45).normalize() },
    },
    vertexShader: /* glsl */ `
      out vec3 vNormalW;
      out vec3 vLocalPos;
      out vec3 vViewDirW;
      void main() {
        vLocalPos = normalize(position);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDirW = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_NOISE}
      ${GLSL3_COLOR_AND_SHADING}

      uniform float uTime;
      uniform vec3 uColorDark;
      uniform vec3 uColorMid;
      uniform vec3 uColorBand;
      uniform vec3 uAtmoColor;
      uniform vec3 uLightDir;

      in vec3 vNormalW;
      in vec3 vLocalPos;
      in vec3 vViewDirW;
      out vec4 fragColor;

      void main() {
        vec3 n = normalize(vNormalW);
        vec3 v = normalize(vViewDirW);
        vec3 l = normalize(uLightDir);

        // Wrap storm bands around a tilted planet without a longitude seam.
        float lat = asin(clamp(vLocalPos.y, -1.0, 1.0));
        vec2 p = vec2(vLocalPos.x * 1.9 + vLocalPos.z * 1.22 + uTime * .012, lat * 5.1);
        vec2 q, r;
        float w = warpedFbm(p, .67, 2, q, r);
        float spin = lat * 18. + w * 2.2 + r.x * 1.65;
        float band = .5 + .28 * sin(spin) + .12 * cos(spin * 2.21 + q.y * 4.)
                     + .095 * sin(spin * 5. + w * 3.2);
        vec3 albedo = mixOklab(uColorDark, uColorMid, smoothstep(.12, .74, band));
        albedo = mixOklab(albedo, uColorBand, smoothstep(.47, 1., band + w * .36));
        float nl = dot(n,l);
        float day = smoothstep(-.06,.81,nl);
        vec3 lit = albedo * (.052 + .97 * day) + vec3(.003,.005,.016);
        float rim = saturate(1. - dot(n,v));
        float limb = smoothstep(-.34,.86,nl);
        lit += uAtmoColor * (pow(rim,3.) * (.11 + limb * 1.24) + .11 * day * rim);
        lit += vec3(.59,.77,1.) * pow(rim,8.) * limb;

        fragColor = vec4(lit, 1.0);
      }
    `,
  });
}

// Hexagonal Voronoi Fresnel bubble shielding the player ship.
export function createHexShieldMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      out vec3 vNormalV;
      out vec3 vViewDirV;
      out vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDirV = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_PATTERN}
      ${GLSL3_COLOR_AND_SHADING}

      uniform float uTime;
      uniform float uOpacity;

      in vec3 vNormalV;
      in vec3 vViewDirV;
      in vec3 vLocalDir;
      out vec4 fragColor;

      void main() {
        vec3 n = normalize(vNormalV);
        vec3 v = normalize(vViewDirV);

        // Wrap hex cells in spherical coordinates
        vec2 sphUv = vec2(atan(vLocalDir.z, vLocalDir.x) / PI, vLocalDir.y) * vec2(7.0, 5.5);
        vec4 hx = hexGrid(sphUv);
        float edgeD = hexEdgeDistance(hx.xy);
        float cellRand = hash12(hx.zw);

        // Crisp cell seams pulsing down the bubble
        float line = 1.0 - smoothstep(0.02, 0.09, edgeD);
        float wave = 0.5 + 0.5 * sin(vLocalDir.y * 6.0 - uTime * 7.5 + cellRand * TAU);
        float cellPulse = smoothstep(0.72, 0.98, wave) * 0.32;

        float NoV = abs(dot(n, v));
        float fresnel = fresnelSchlick(NoV, vec3(0.06)).r;

        vec3 iceCyan = vec3(0.14, 0.88, 1.0);
        vec3 hotCore = vec3(0.85, 0.98, 1.0);
        vec3 col = mixOklab(iceCyan, hotCore, saturate(line * 0.65 + fresnel * 0.5));

        float limb = 1. - smoothstep(.06, .94, NoV);
        float scan = exp(-abs(vLocalDir.y - sin(uTime * 2.4)) * 22.);
        float alpha = (fresnel * .75 + (line * (.38 + .27 * wave) + cellPulse + scan * .31)
          * (.08 + .92 * limb)) * uOpacity;
        fragColor = vec4(col * 1.35, saturate(alpha));
      }
    `,
  });
}

// Angry blackbody/plasma reactor core shader tailored to each of the 6 Boss archetypes.
export function createBossCoreMaterial(archetype: 0 | 1 | 2 | 3 | 4 | 5): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.4 },
      uHitFlash: { value: 0 },
      uPhase: { value: 0 },
      uArchetype: { value: archetype },
    },
    vertexShader: /* glsl */ `
      out vec3 vLocalPos;
      out vec3 vNormalV;
      out vec3 vViewDirV;
      void main() {
        vLocalPos = normalize(position);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDirV = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_NOISE}
      ${GLSL3_COLOR_AND_SHADING}

      uniform float uTime;
      uniform float uEnergy;
      uniform float uHitFlash;
      uniform float uPhase;
      uniform int uArchetype;

      in vec3 vLocalPos;
      in vec3 vNormalV;
      in vec3 vViewDirV;
      out vec4 fragColor;

      void main() {
        float speedMult = 1.0 + uPhase * 0.55;
        vec3 p = vLocalPos * (2.8 + uPhase * 0.65) + vec3(0.0, -uTime * 0.85 * speedMult, uTime * 0.45 * speedMult);
        float turb = turbulence3(p, 4);
        float rim = rimLight(normalize(vNormalV), normalize(vViewDirV), 2.2);
        float phaseBoost = 1.0 + uPhase * 0.36;

        vec3 col;
        if (uArchetype == 0) {
          // Destroyer: white-hot industrial fusion core (1500K up to 10kK+)
          float kelvin = mix(1500.0, 6800.0 + uEnergy * 3200.0 + uPhase * 1600.0, saturate(turb * 1.15 + uEnergy * 0.35));
          col = blackbody(kelvin) * (1.25 + uEnergy * 1.4) * phaseBoost;
        } else if (uArchetype == 1) {
          // Summoner: swirling abyssal purple rift plasma
          vec3 deepVoid = vec3(0.18, 0.02, 0.38);
          vec3 voidArc  = vec3(0.92, 0.36, 1.0);
          col = mixOklab(deepVoid, voidArc, saturate(turb * 1.3 + rim * 0.45)) * (1.3 + uEnergy * 1.5) * phaseBoost;
        } else if (uArchetype == 2) {
          // Overlord: miniature angry sun
          float kelvin = mix(2600.0, 10500.0 + uEnergy * 3500.0, saturate(turb * 1.2 + rim * 0.3));
          col = blackbody(kelvin) * (1.45 + uEnergy * 1.5) * phaseBoost;
        } else if (uArchetype == 3) {
          // Leviathan: toxic deep-sea emerald bio-reactor
          vec3 deepJade = vec3(0.02, 0.24, 0.20);
          vec3 bioVenom = vec3(0.12, 1.0, 0.72);
          col = mixOklab(deepJade, bioVenom, saturate(turb * 1.35 + rim * 0.4)) * (1.35 + uEnergy * 1.4) * phaseBoost;
        } else if (uArchetype == 4) {
          // Gemini: cyan and magenta polarity soup fighting inside one core
          vec3 polCyan = vec3(0.14, 0.92, 1.0);
          vec3 polMag  = vec3(1.0, 0.18, 0.56);
          float polWave = 0.5 + 0.5 * sin(uTime * 3.5 + turb * 5.0);
          col = mixOklab(polCyan, polMag, polWave) * (1.35 + uEnergy * 1.45) * phaseBoost;
        } else {
          // Bastion: superheated tungsten forge ready to melt its own armor off
          float kelvin = mix(1900.0, 9200.0 + uEnergy * 3600.0 + uPhase * 2200.0, saturate(turb * 1.25 + rim * 0.35));
          col = blackbody(kelvin) * (1.4 + uEnergy * 1.55) * phaseBoost;
        }

        col += vec3(1.0) * (uHitFlash * 1.6 + rim * (0.55 + uPhase * 0.22));
        fragColor = vec4(col, 1.0);
      }
    `,
  });
}

export { createNebulaDriftMaterial } from './sectorSky';

// Glowing plasma bullet shader with white-hot core and Oklab neon rim (supports InstancedMesh).
export function createPlasmaProjectileMaterial(
  baseOpacity = 0.92,
  coreMix = 0.72,
  boost = 1.65
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: baseOpacity },
      uCoreMix: { value: coreMix },
      uBoost: { value: boost },
    },
    vertexShader: /* glsl */ `
      out vec3 vNormalV;
      out vec3 vViewDirV;
      out vec3 vInstColor;
      out vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        vInstColor = vec3(1.0);
        mat4 mvMat = modelViewMatrix;
        #ifdef USE_INSTANCING
          mvMat = modelViewMatrix * instanceMatrix;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #endif
        vec4 mvPos = mvMat * vec4(position, 1.0);
        vNormalV = normalize(transpose(inverse(mat3(mvMat))) * normal);
        vViewDirV = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_COLOR_AND_SHADING}

      uniform float uTime;
      uniform float uOpacity;
      uniform float uCoreMix;
      uniform float uBoost;

      in vec3 vNormalV;
      in vec3 vViewDirV;
      in vec3 vInstColor;
      in vec3 vLocalPos;
      out vec4 fragColor;

      void main() {
        vec3 n = normalize(vNormalV);
        vec3 v = normalize(vViewDirV);
        float NoV = abs(dot(n, v));

        // Hot white center fading out to saturated bullet neon at grazing edges
        float coreHeat = pow(NoV, 1.55);
        float pulse = 0.92 + 0.08 * sin(uTime * 18.0 + vLocalPos.x * 6.0);
        vec3 hotWhite = vec3(1.0, 0.98, 0.94);
        vec3 col = mixOklab(vInstColor, hotWhite, coreHeat * uCoreMix) * uBoost * pulse;

        float alpha = saturate((0.48 + 0.52 * coreHeat) * uOpacity);
        fragColor = vec4(col, alpha);
      }
    `,
  });
}

// Axial billboard with a white nozzle, lime filaments and a mint dash flare.
export function createThrusterPlumeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, forceSinglePass: true,
    uniforms: { uTime: { value: 0 }, uDash: { value: 0 }, uBank: { value: 0 } },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      flat out float vPhase;
      void main() {
        vUv = uv;
        vPhase = modelMatrix[3].x * .21 + modelMatrix[3].z * .33;
        vec3 axis = normalize(modelViewMatrix[0].xyz);
        vec3 side = normalize(vec3(-axis.y, axis.x, .0001));
        vec3 p = (modelViewMatrix * vec4(position.x, 0., 0., 1.)).xyz;
        p += side * position.z * length(modelViewMatrix[2].xyz);
        gl_Position = projectionMatrix * vec4(p, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_NOISE}
      uniform float uTime;
      uniform float uDash;
      uniform float uBank;
      in vec2 vUv;
      flat in float vPhase;
      out vec4 fragColor;
      void main() {
        float x = .954 - vUv.x;
        float t = max(x, 0.);
        float speed = uTime * 12. + vPhase;
        float y = vUv.y * 2. - 1. + t * .065 * sin(13. * t - speed) + uBank * t * t;
        float width = .35 * (1. - t) * (1. + .08 * sin(t * 32. - speed * 2.));
        float n = gradientNoise(vec2(t * 4. - speed, y * 9.));
        float fibre = gradientNoise(vec2(t * 2. - speed, y * 24. + vPhase));
        float d = abs(y) / max(.03, width);
        float veil = exp(-3.7 * abs(y)) * (1. - t) * (.48 + .3 * n);
        float plume = 1. - smoothstep(.35, 1.32, d + n * .4);
        float core = 1. - smoothstep(.12, .53, d + fibre * .64 + t * .33);
        float threads = exp(-abs(d - .83 + .24 * n) * 11.) * (.66 + .64 * fibre);
        float lip = exp(-t * 23. - d * d * 1.5);
        vec3 green = mix(vec3(.135, 1., .018), vec3(.014, 1., .39), uDash);
        vec3 col = green * (veil + plume * 1.26 + threads * 1.75);
        col += vec3(1.72, 2.3, 1.15) * (core * (1. - t) + lip * 2.);
        float fade = smoothstep(-.044, .008, x) * (1. - smoothstep(.37, .95, t));
        fragColor = vec4(col * fade * (1. - smoothstep(.48, .96, abs(y))), 1.);
      }
    `,
  });
}

// Screaming plasma death-ray shader for bosses who dislike sharing the arena.
export function createDeathRayMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uTint: { value: new THREE.Color(0xff3818) },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      out vec3 vNormalV;
      out vec3 vViewDirV;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDirV = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_NOISE}
      ${GLSL3_COLOR_AND_SHADING}

      uniform float uTime;
      uniform vec3 uTint;

      in vec2 vUv;
      in vec3 vNormalV;
      in vec3 vViewDirV;
      out vec4 fragColor;

      void main() {
        float NoV = abs(dot(normalize(vNormalV), normalize(vViewDirV)));
        float theta = vUv.x * TAU;
        float pulse = vUv.y * 82. - uTime * 22.;
        float filament = pow(.5 + .5 * cos(5. * theta - pulse * .42 + sin(pulse * .32)), 7.);
        float n = gradientNoise(vec2(cos(theta) * 9., pulse * .21));
        float streak = smoothstep(.04, .49, n + filament * .45);
        float edge = 1. - smoothstep(.2, .68, NoV);
        vec3 col = uTint * (.24 + streak * .72) + (vec3(.46) + uTint) * filament * .46;
        float alpha = saturate(.87 - edge * .76 + .21 * n);
        fragColor = vec4(col * 1.85, alpha);
      }
    `,
  });
}

// Boiling displacement fireball shader cooling from white-hot flash to dark soot wisps.
export function createExplosionFireballMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uSeed: { value: 0 },
      uPlasma: { value: false },
      uTint: { value: new THREE.Color(0xff5522) },
    },
    vertexShader: /* glsl */ `
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_NOISE}

      uniform float uTime;
      uniform float uProgress;
      uniform float uSeed;
      uniform bool uPlasma;

      out vec3 vLocalPos;
      out vec3 vNormalV;
      out vec3 vViewDirV;
      out float vDisp;

      void main() {
        vec3 nLocal = normalize(position);
        float swell = sin(clamp(uProgress, 0.0, 1.0) * PI);
        float nVal = fbm(nLocal * 2.1 + vec3(uSeed, uTime * 1.35, -uSeed * 0.6), 3);
        vDisp = nVal;
        vec3 displaced = position + nLocal * (nVal * 0.44 * (0.35 + 0.65 * swell));

        vLocalPos = normalize(displaced);
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDirV = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_NOISE}
      ${GLSL3_COLOR_AND_SHADING}

      uniform float uTime;
      uniform float uProgress;
      uniform float uSeed;
      uniform bool uPlasma;
      uniform vec3 uTint;

      in vec3 vLocalPos;
      in vec3 vNormalV;
      in vec3 vViewDirV;
      in float vDisp;
      out vec4 fragColor;

      void main() {
        float t = saturate(uProgress);
        vec3 sampleP = vLocalPos * 2.5 + vec3(uSeed * 1.7, -uTime * 1.5, uSeed * 0.8);
        float turb = turbulence3(sampleP, 4);
        float NoV = abs(dot(normalize(vNormalV), normalize(vViewDirV)));
        // Combustion travels around billows, leaving an eroding shell of soot.
        float billow = turb * 1.65 + vDisp * .84;
        float heat = saturate(.89 + billow * .72 + NoV * .18 - t * 1.76);
        vec3 coal = vec3(.019, .007, .014) + vec3(.064, .045, .061) * billow;
        vec3 ember = mix(vec3(1.12, .024, .002), vec3(1.8, .42, .012), smoothstep(.30, .69, heat));
        vec3 fire = mix(ember, blackbody(5500.) * 2.65, smoothstep(.68, 1., heat));
        vec3 finalCol = mix(coal, fire, smoothstep(.19, .49, heat));
        finalCol += uTint * (1. - smoothstep(.0, .31, t)) * 1.6;
        finalCol += vec3(1.6, 1., .46) * exp(-abs(heat - .53) * 24.);
        if (uPlasma) {
          finalCol = uTint * (1.45 * heat + billow * 1.8) + vec3(pow(heat, 4.) * 1.8);
        }
        float density = smoothstep(-.12, .22, billow + NoV * .33 - t * .56);
        float alpha = density * smoothstep(.01, .44, NoV) * (1. - smoothstep(.61, 1., t));
        if (alpha < .012) discard;

        fragColor = vec4(finalCol, alpha);
      }
    `,
  });
}

// Sharp Mach compression shockwave ring shader with a wispy inner wake.
export function createShockwaveRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uColor: { value: new THREE.Color(0x2be4ff) },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_NOISE}
      ${GLSL3_COLOR_AND_SHADING}

      uniform float uTime;
      uniform float uProgress;
      uniform vec3 uColor;

      in vec2 vUv;
      out vec4 fragColor;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;

        float t = saturate(uProgress);
        float angle = atan(p.y, p.x);
        float n = ridgedFbm(vec2(angle * 2.5 + t * 1.4, r * 5.0 - uTime * 3.8), 3);

        float front = .90 + (n - .5) * .036;
        float outerFront = cubicPulse(front, .017 + fwidth(r), r);
        float echo = cubicPulse(.69 + n * .04, .025, r) * .52;
        float wake = exp(-abs(r - front + .064) * 14.) * saturate(.42 + n);
        vec3 hotCol = uColor * (wake * .86 + echo) + (uColor + .34) * outerFront;
        float fade = pow(1. - t, 1.22);
        float alpha = 1.;
        fragColor = vec4(hotCol * fade * (1. - smoothstep(.94, 1., r)), alpha);
      }
    `,
  });
}

// Fresnel-lit hemispherical shock dome with subtle hex grid shimmer.
export function createBlastDomeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uColor: { value: new THREE.Color(0x38e8ff) },
    },
    vertexShader: /* glsl */ `
      out vec3 vNormalV;
      out vec3 vViewDirV;
      out vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDirV = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_PATTERN}
      ${GLSL3_COLOR_AND_SHADING}

      uniform float uTime;
      uniform float uProgress;
      uniform vec3 uColor;

      in vec3 vNormalV;
      in vec3 vViewDirV;
      in vec3 vLocalDir;
      out vec4 fragColor;

      void main() {
        float t = saturate(uProgress);
        float NoV = abs(dot(normalize(vNormalV), normalize(vViewDirV)));
        float fresnel = fresnelSchlick(NoV, vec3(0.04)).r;

        vec2 sphUv = vec2(atan(vLocalDir.z, vLocalDir.x) / PI, vLocalDir.y) * vec2(8.0, 5.0);
        vec4 hx = hexGrid(sphUv + vec2(0.0, -uTime * 0.8));
        float hexLine = 1.0 - smoothstep(0.03, 0.11, hexEdgeDistance(hx.xy));

        float fade = 1. - smoothstep(.08, 1., t);
        float latitude = vLocalDir.y;
        float band = exp(-abs(latitude - .23 - .27 * t) * 19.);
        float limb = pow(1. - NoV, 2.5);
        vec3 col = uColor * (.11 + .93 * limb + .47 * band + hexLine * .09);
        col += vec3(1., .77, .43) * fresnel * .62;
        float alpha = fade;
        fragColor = vec4(col * 1.45 * fade, alpha);
      }
    `,
  });
}

// Boss arrival floor sigil shader: drops tactical target locks, void rifts, or solar halos depending on archetype.
export function createBossPortalMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uProgress: { value: 0.0 },
      uColor: { value: new THREE.Color(0xff3344) },
      uArchetype: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_NOISE}
      ${GLSL3_PATTERN}
      ${GLSL3_COLOR_AND_SHADING}

      uniform float uTime;
      uniform float uProgress;
      uniform vec3 uColor;
      uniform float uArchetype;

      in vec2 vUv;
      out vec4 fragColor;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float d = length(p);
        if (d > 1.0) discard;

        float prog = saturate(uProgress);
        float ang = atan(p.y, p.x);
        float radialMask = smoothstep(1.0, 0.72, d);
        float intensity = 0.0;
        vec3 col = uColor;

        if (uArchetype < 0.5) {
          // Orbital drop targeting reticle
          float ringOuter = cubicPulse(0.86, 0.045, d);
          float ringInner = cubicPulse(0.54, 0.035, d);
          float coreBull = cubicPulse(0.18, 0.06, d) * (0.7 + 0.3 * sin(uTime * 12.0));

          float spinA = mod(ang + PI + uTime * 1.4, TAU * 0.25);
          float brackets = step(0.18, spinA) * step(spinA, 0.92) * cubicPulse(0.70, 0.055, d);

          float ticks = cubicPulse(0.93, 0.025, d) * step(0.55, cos((ang - uTime * 0.9) * 16.0));
          float sweepAng = mod(ang - uTime * 3.8 + TAU * 4.0, TAU);
          float sweepBeam = smoothstep(0.9, 0.0, sweepAng) * smoothstep(0.12, 0.86, d) * (1.0 - step(0.87, d));

          vec4 hx = hexGrid(p * 4.5 + vec2(0.0, -uTime * 0.6));
          float hexLine = (1.0 - smoothstep(0.02, 0.08, hexEdgeDistance(hx.xy))) * smoothstep(0.85, 0.25, d);

          intensity = ringOuter * 1.35 + ringInner * 1.05 + coreBull * 1.5
                    + brackets * 1.45 + ticks * 0.95 + sweepBeam * 0.65 + hexLine * 0.28;
          col = mixOklab(uColor, blackbody(4600.0), saturate((brackets + coreBull) * 0.55));
        } else if (uArchetype < 1.5) {
          // Abyssal void singularity rift
          vec2 swirled = rot2(uTime * 1.35 + (1.0 - d) * 3.8) * p;
          vec2 q, r;
          float f = warpedFbm(swirled * 2.8 - vec2(uTime * 0.45, -uTime * 0.3), 1.35, 3, q, r);
          float swirlRidge = ridgedFbm(vec2(ang * 3.0 + d * 7.0 - uTime * 3.2, d * 5.0), 3);

          float horizon = cubicPulse(0.46, 0.11, d) * (1.2 + 0.5 * f);
          float outerTendrils = smoothstep(0.2, 0.78, f + swirlRidge * 0.45) * smoothstep(0.98, 0.42, d);
          float abyssCore = 1.0 - smoothstep(0.12, 0.42, d);

          intensity = horizon * 1.7 + outerTendrils * 0.95 + cubicPulse(0.76, 0.05, d) * 0.75;
          intensity *= (1.0 - abyssCore * 0.78);
          col = mixOklab(uColor, vec3(0.42, 0.88, 1.0), saturate(horizon * 0.65));
          col = mixOklab(col, vec3(1.0, 0.95, 1.0), saturate(swirlRidge * horizon * 0.55));
        } else {
          // Celestial solar archon seal
          vec2 p1 = rot2(uTime * 0.85) * p;
          vec2 p2 = rot2(-uTime * 0.85 + PI * 0.1666) * p;
          float tri1 = max(abs(p1.x) * 0.866025 + p1.y * 0.5, -p1.y);
          float tri2 = max(abs(p2.x) * 0.866025 + p2.y * 0.5, -p2.y);
          float starLines = cubicPulse(0.42, 0.032, tri1) + cubicPulse(0.42, 0.032, tri2);

          float halo1 = cubicPulse(0.88, 0.038, d);
          float halo2 = cubicPulse(0.64, 0.032, d);
          float halo3 = cubicPulse(0.24, 0.055, d);
          float rays = pow(max(0.0, cos(ang * 6.0 - uTime * 2.2)), 6.0) * smoothstep(0.15, 0.88, d);

          intensity = starLines * 1.15 + halo1 * 1.3 + halo2 * 1.1 + halo3 * 1.5 + rays * 0.85;
          col = mixOklab(uColor, blackbody(6200.0), saturate((halo3 + rays * 0.6 + starLines * 0.4) * 0.75));
        }

        float alpha = saturate(intensity * radialMask * prog);
        if (alpha < 0.01) discard;
        fragColor = vec4(col * (1.55 + prog * 0.75) * prog * radialMask * intensity, alpha);
      }
    `,
  });
}

// World-space drifting smoke layer so clouds glide smoothly past when the ship flies instead of snapping.
export function createAtmosphericSmokeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uColorPrimary: { value: new THREE.Color(0x1f6aa8) },
      uColorSecondary: { value: new THREE.Color(0x0a1830) },
      uOpacity: { value: 0.30 },
      uDrift: { value: new THREE.Vector2(0.24, 0.42) },
      uScale: { value: 0.036 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      out vec2 vWorldXZ;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldXZ = worldPos.xz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${GLSL3_COMMON_AND_HASH}
      ${GLSL3_NOISE}
      ${GLSL3_COLOR_AND_SHADING}

      uniform float uTime;
      uniform vec3 uColorPrimary;
      uniform vec3 uColorSecondary;
      uniform float uOpacity;
      uniform vec2 uDrift;
      uniform float uScale;

      in vec2 vUv;
      in vec2 vWorldXZ;
      out vec4 fragColor;

      void main() {
        vec2 radial = vUv * 2.0 - 1.0;
        float edgeFade = 1. - smoothstep(.28, .96, length(radial));
        if (edgeFade < 0.005) discard;

        vec2 pA = vWorldXZ * uScale + uDrift * uTime;
        float billow = 0.5 + 0.5 * fbm(pA, 2);

        vec2 pB = vWorldXZ * (uScale * 1.65) - vec2(uDrift.y * 0.7, -uDrift.x * 0.7) * uTime * 1.15 + vec2(billow * 0.65);
        float detail = 0.5 + 0.5 * fbm(pB, 2);

        float smokeField = saturate(billow * 0.68 + detail * 0.44 - 0.18);
        float density = smoothstep(0.14, 0.86, smokeField);
        float alpha = saturate(density * edgeFade * uOpacity);
        if (alpha < 0.008) discard;

        vec3 col = mix(uColorSecondary, uColorPrimary, saturate(density * 0.85 + detail * 0.25));
        fragColor = vec4(col, alpha);
      }
    `,
  });
}

// GPU-wrapped scrolling starfield & atmospheric ember points (zero per-frame CPU buffer uploads).
export function createScrollingPointsMaterial(
  size: number,
  opacity: number,
  additive: boolean,
  mapTex?: THREE.Texture
): THREE.ShaderMaterial {
  const hasMap = Boolean(mapTex);
  const uniforms: Record<string, THREE.IUniform> = {
    uPlayerXZ: { value: new THREE.Vector2(0, 0) },
    uOffsetXZ: { value: new THREE.Vector2(0, 0) },
    uHalfSpanXZ: { value: new THREE.Vector2(120, 95) },
    uTime: { value: 0 },
    uWaveAmp: { value: 0 },
    uSize: { value: size },
    uPointScale: { value: 400 },
    uOpacity: { value: opacity },
  };
  if (hasMap && mapTex) {
    uniforms.uMap = { value: mapTex };
  }

  const fragmentShader = hasMap
    ? /* glsl */ `
      precision mediump float;
      uniform float uOpacity;
      uniform sampler2D uMap;

      in vec3 vColor;
      out vec4 fragColor;

      void main() {
        vec4 tex = texture(uMap, gl_PointCoord);
        float alpha = uOpacity * tex.a;
        if (alpha < 0.01) discard;
        fragColor = vec4(vColor * tex.rgb, alpha);
      }
    `
    : /* glsl */ `
      precision mediump float;
      uniform float uOpacity;

      in vec3 vColor;
      out vec4 fragColor;

      void main() {
        float dist = length(gl_PointCoord - 0.5) * 2.0;
        float alpha = uOpacity * (1. - smoothstep(.2, 1., dist));
        if (alpha < 0.01) discard;
        fragColor = vec4(vColor, alpha);
      }
    `;

  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms,
    vertexShader: /* glsl */ `
      in vec3 aColor;
      in float aPhase;

      uniform vec2 uPlayerXZ;
      uniform vec2 uOffsetXZ;
      uniform vec2 uHalfSpanXZ;
      uniform float uTime;
      uniform float uWaveAmp;
      uniform float uSize;
      uniform float uPointScale;

      out vec3 vColor;

      void main() {
        vec2 span2 = uHalfSpanXZ * 2.0;
        vec2 rel = mod(position.xz + uOffsetXZ - uPlayerXZ + uHalfSpanXZ, span2) - uHalfSpanXZ;
        float wy = position.y + sin(uTime * 1.15 + aPhase) * uWaveAmp;
        vec4 mvPos = modelViewMatrix * vec4(uPlayerXZ.x + rel.x, wy, uPlayerXZ.y + rel.y, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp(uSize * (uPointScale / max(1.0, -mvPos.z)), 1.25, 48.0);
        vColor = aColor * (.86 + .14 * sin(aPhase + uTime * 1.16));
      }
    `,
    fragmentShader,
  });
}
