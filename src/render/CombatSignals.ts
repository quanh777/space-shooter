import * as THREE from 'three';
import type { GameState } from '../game/types';
import { arenaToWorldX, arenaToWorldZ, WORLD_SCALE } from '../config/constants';
import { ESCORT_COLORS } from '../game/systems/Escorts';

// One overlay batch. Bars show committed paths, reticles close as the cast completes.
export class CombatSignals extends THREE.InstancedMesh {
  private readonly pose = new THREE.Object3D();
  private readonly tone = new THREE.Color();
  private readonly signal = new THREE.InstancedBufferAttribute(new Float32Array(48*2),2);
  constructor(){
    const geo = new THREE.PlaneGeometry().rotateX(-Math.PI/2);
    super(geo,new THREE.ShaderMaterial({
      glslVersion:THREE.GLSL3, transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
      vertexShader:`
        in vec2 aSignal;
        out vec2 vUv, vSignal;
        out vec3 vColor;
        void main(){
          vUv=uv;vSignal=aSignal;vColor=instanceColor;
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        in vec2 vUv, vSignal;
        in vec3 vColor;
        out vec4 fragColor;
        void main(){
          vec2 p=vUv*2.-1.;
          float t=vSignal.y;
          float alpha;
          if(vSignal.x<.5){
            float r=length(p);
            float angle=atan(p.y,p.x)/6.283185+.5;
            float line=1.-smoothstep(.014,.014+max(.01,fwidth(r)),abs(r-.86));
            float dial=step(.3,fract(angle*28.))*step(.73,r)*step(r,.94);
            float progress=step(angle,t)*step(.64,r)*step(r,.77);
            alpha=.55*line+.35*dial+progress+.35*exp(-abs(r-.86)*14.);
          }else{
            float y=abs(p.y);
            float arrows=step(.78,fract(vUv.x*12.-y*.46-t*3.));
            float edges=1.-smoothstep(.04,.14,abs(y-.88));
            alpha=vSignal.x>1.5 ? (.75+.24*sin(vUv.x*68.-t*14.))*(1.-y*y)
              : (.11+.26*arrows+.54*edges+.34*exp(-y*9.))*(.44+.56*t);
          }
          fragColor=vec4(vColor,clamp(alpha,0.,1.));
        }`,
    }),48);
    this.count=0;
    this.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(48*3),3);
    this.renderOrder=2;
    this.frustumCulled=false;
    this.geometry.setAttribute('aSignal',this.signal);
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  private mark(x:number,y:number,angle:number,length:number,width:number,hex:number,mode:number,t:number){
    if(this.count>=this.instanceMatrix.count)return;
    const half=mode===0?0:length*.5;
    this.pose.position.set(arenaToWorldX(x+Math.cos(angle)*half),.17,arenaToWorldZ(y+Math.sin(angle)*half));
    this.pose.rotation.y=-angle;
    this.pose.scale.set(length*WORLD_SCALE,1,width*WORLD_SCALE);
    this.pose.updateMatrix();
    this.setMatrixAt(this.count,this.pose.matrix);
    this.setColorAt(this.count,this.tone.setHex(hex));
    this.signal.setXY(this.count++,mode,t);
  }

  sync(s:GameState){
    this.count=0;
    if(s.phase!=='PLAYING'||s.warpTransition.active)return;
    const b=s.boss;
    if(b && !b.dying){
      for(const zone of b.hazardZones){
        if(zone.detonated)continue;
        const t=1-zone.warningMs/Math.max(1,zone.maxWarningMs);
        const diameter=2*zone.radius/.86;
        this.mark(zone.x,zone.y,0,diameter,diameter,0xff692e,0,t);
      }
    }
    if(b && !b.dying && b.cast){
      const t=1-b.cast.remainingMs/b.cast.durationMs;
      const size=b.radius*(3.7-.74*t);
      this.mark(b.x,b.y,0,size,size,0xff8537,0,t);
      if(b.cast.skill==='shotgunBlast'||b.cast.skill==='crossBurst'){
        const cross=b.cast.skill==='crossBurst';
        for(let i=cross?0:-3;i<=3;i++)
          this.mark(b.x,b.y,b.cast.angle+i*(cross?Math.PI/2:.145),390,9,0xff5634,1,t);
      }
    }
    for(const e of s.enemies){
      if(!e.escort || e.ingressActive || e.hp<=0)continue;
      const hex=ESCORT_COLORS[e.escort.role];
      const winding=e.aiState==='windup';
      const t=winding?1-e.telegraphTimerMs/e.telegraphMaxMs:0;
      this.mark(e.x,e.y,0,43,43,hex,0,t);
      if(e.escort.linked && b){
        this.mark(e.x,e.y,Math.atan2(b.y-e.y,b.x-e.x),Math.hypot(b.x-e.x,b.y-e.y),4,hex,2,s.simTimeMs*.002);
      }else if(winding){
        if(e.escort.role==='striker') this.mark(e.x,e.y,e.telegraphAngle,335,25,hex,1,t);
        else for(const side of [-1,1]) this.mark(e.x,e.y,e.telegraphAngle+side*.14,420,9,hex,1,t);
      }
    }
    if(this.count){
      this.instanceMatrix.needsUpdate=true;
      this.instanceColor!.needsUpdate=true;
      this.signal.needsUpdate=true;
    }
  }
}
