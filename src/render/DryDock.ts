import * as THREE from 'three';

// Static dock hardware shares a single instanced surface. Local X follows the rail.
export function dryDock(): THREE.Group {
  const dock = new THREE.Group();
  const hardware = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({
    metalness: .48, roughness: .67,
  }), 1400);
  const lights = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(),128);
  hardware.count = lights.count = 0;
  const pose = new THREE.Object3D();
  function part(angle:number,r:number,y:number,w:number,h:number,d:number,color:number,lit=false) {
    const batch = lit ? lights : hardware;
    pose.position.set(r*Math.sin(angle),y,r*Math.cos(angle));
    pose.rotation.y=angle;
    pose.scale.set(w,h,d);
    pose.updateMatrix();
    batch.setMatrixAt(batch.count,pose.matrix);
    batch.setColorAt(batch.count++,new THREE.Color(color));
  }
  for(let i=0;i<48;i++){
    const a=i*Math.PI/24;
    part(a,3.65,-.34,.47,.55,1.2,0x23272c);
    part(a,3.67,-.058,.43,.1,.88,i%3===0?0x575a59:0x393f41);
    part(a,3.14,-.02,.385,.15,.072,0x90928d);
    part(a,4.29,-.17,.54,.33,.19,0x454948);
    for (let j=-2;j<=2;j++) part(a+j*.022,3.67,.008,.039,.024,.42,0x111518);
    for (const side of [-1,1]) part(a+side*.044,3.35,.023,.037,.04,.04,0xb2a48d);
    if(i%4===0){
      part(a,3.04,-.06,.37,.13,.055,0xff8638,true);
      part(a,4.52,-.6,.88,1.12,1.56,0x242728);
      part(a,4.52,.02,.69,.14,1.19,0x545451);
      part(a,4.03,.12,.68,.07,.18,0xca571e);
      for(let j=-2;j<=2;j++)part(a+j*.022,4.55,.116,.046,.038,.57,0x272a28);
      part(a,4.99,.09,.46,.034,.076,0xffb157,true);
    } else part(a,4.21,.013,.18,.013,.04,0xafa088);
    if(i%6===0){
      part(a,7.24,-1.26,1.21,.94,5.6,0x1d2429);
      for(let j=0;j<11;j++)part(a,5.34+j*.42,-.76,1.05,.15,.32,j%3?0x373b3b:0x50504b);
      for(const s of [-1,1])part(a+s*.067,6.24,-.655,.044,.026,1.28,0xffac54,true);
    }
  }
  dock.add(hardware,lights);
  const deck=new THREE.Mesh(new THREE.CylinderGeometry(3.16,3.16,.38,96),new THREE.ShaderMaterial({
    glslVersion:THREE.GLSL3,
    vertexShader:`out vec2 uvDeck;
      void main(){ uvDeck=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`in vec2 uvDeck;
      out vec4 fragColor;
      float hash(vec2 p){return fract(sin(dot(p,vec2(74.13,93.57)))*1882.87);}
      void main(){
        vec2 p=uvDeck;
        float r=length(p), angle=atan(p.y,p.x);
        vec2 cell=p*vec2(1.1,1.8);
        float grit=hash(floor(p*vec2(130.,310.)));
        vec2 f=abs(fract(cell)-.5);
        float join=1.-smoothstep(.477,.5,max(f.x,f.y));
        float panel=hash(floor(cell));
        vec3 steel=vec3(.038,.043,.047)*(.6+panel*.56)*(.3+.7*join);
        float edge=step(2.53,r)*step(r,2.77);
        float paint=step(.49,fract(angle*19.0986+r*1.28));
        steel=mix(steel,vec3(.54,.185,.025),edge*paint*.74);
        if(abs(r-2.22)<.016 || abs(r-2.88)<.024)steel=vec3(.39,.34,.26);
        if(abs(r-2.13)<.062 && fract(angle*30.558)<.16)steel=vec3(.65,.47,.21);
        steel*=.66+.44*grit+.05*sin(p.x*67.);
        steel*=.24+.76*smoothstep(.9,2.6,r);
        fragColor=vec4(steel,1.);
      }`,
  }));
  deck.position.y=-.32;
  dock.add(deck);
  return dock;
}
