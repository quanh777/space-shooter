import * as THREE from 'three';
import type { WarpTransitionState } from '../game/types';

// Perspective projection down a cylinder. Flight distance and gate positions
// are functions of simulation progress, including after a pause or frame drop.
export class JumpCorridor extends THREE.Mesh<THREE.PlaneGeometry,THREE.ShaderMaterial> {
  constructor() {
    super(new THREE.PlaneGeometry(2,2), new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false,
      uniforms: { uTravel: { value: 0 }, uAccent: { value: new THREE.Color() } },
      vertexShader: /* glsl */ `
        out vec2 p;
        void main(){
          p = .5*position.xy*vec2(projectionMatrix[1][1]/projectionMatrix[0][0],1.);
          gl_Position=vec4(position.xy,.999,1.);
        }`,
      fragmentShader: /* glsl */ `
        in vec2 p;
        uniform float uTravel;
        uniform vec3 uAccent;
        out vec4 fragColor;
        float hash(float n){return fract(sin(n*13.157)*3647.13);}
        float streaks(float a,float z,float speed,float count){
          float id=floor(a*count);
          float x=fract(a*count)-.5;
          float r=hash(id+count);
          float y=fract(z*(.38+.55*r)+hash(id+14.3)-speed*(.4+.7*r));
          return exp(-abs(x)*(10.+25.*r)-y*6.) * smoothstep(.16,.9,r);
        }
        void main(){
          float t=uTravel;
          float fly=smoothstep(.02,.33,t)*(1.-smoothstep(.72,1.,t));
          float travel=t*t*(3.-2.*t);
          vec2 q=p-vec2(.038*sin(t*6.28),.022*sin(t*12.56))*fly;
          float r=max(.001,length(q));
          float a=atan(q.y,q.x)/6.2831853+.5;
          float z=1./(r+.018);
          float swirl=a+.014*sin(z*.62-6.*travel)+.046*travel;
          float seg=fract(swirl*64.);
          float depth=z*.45-8.*travel;
          float d=abs(fract(depth)-.5);
          float w=max(.012,fwidth(depth));
          float rim=exp(-d/w)*min(1.,.028/w);
          float plate=(1.-smoothstep(.16,.24,d))*smoothstep(.025,.09,seg);
          float rail=exp(-abs(seg-.5)*40.);
          float sparks=streaks(a,z,travel*13.,187.) + .58*streaks(a,z,travel*23.,379.);
          float aperture=.085+.43*pow(abs(2.*t-1.),3.);
          float shock=exp(-abs(r-aperture)*92.);
          vec3 ice=mix(vec3(.15,.53,1.),uAccent,.4);
          vec3 brass=vec3(1.,.31,.057);
          vec3 color=vec3(.005,.011,.023)+ice*(.025+.09*plate+.29*rail+.73*rim);
          color+=mix(ice,brass,step(.64,hash(floor(swirl*64.))))*(.18+rim)*plate;
          color+=mix(vec3(.49,.84,1.),brass,step(.72,hash(floor(a*187.))))*sparks*5.;
          color+=ice*(.7*exp(-abs(r-.115)*13.)+1.7*shock);
          color+=vec3(1.,.76,.45)*exp(-abs(p.y)*90.-r*3.)*fly;
          float alpha=smoothstep(.0,.21,t)*(1.-smoothstep(.79,1.,t));
          fragColor=vec4(color,alpha*(.35+.65*smoothstep(.026,.132,r)));
        }`,
    }));
    this.frustumCulled=false;
    this.renderOrder=-2;
    this.visible=false;
  }

  sync(jump: WarpTransitionState): void {
    this.visible=jump.active;
    if (!this.visible) return;
    this.material.uniforms.uTravel.value=THREE.MathUtils.clamp(jump.elapsedMs/Math.max(1,jump.durationMs),0,1);
    this.material.uniforms.uAccent.value.setHex(jump.accentHex);
  }
}
