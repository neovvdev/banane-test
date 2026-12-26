import * as THREE from 'three';
import {GLTFLoader} from '../vendor/three/loaders/GLTFLoader.js';
import {KEYS,DEFAULTS,clamp,lerp} from './shared.js';
const I=new THREE.Quaternion(),ss=(a,b,x)=>{x=clamp((x-a)/(b-a));return x*x*(3-2*x)};
const g2=(x,y,cx,cy,sx,sy)=>Math.exp(-(((x-cx)/sx)**2)-(((y-cy)/sy)**2));
// contour lisse : 3 points par point MediaPipe, coins de l'oeil et de la bouche pointus, anneaux interieurs qui epousent la banane
const SUB=3,INN=[.25,.5,.75];
function dense(t,N){
  const R=(t.length/4-1)/N,o=[],c=t.slice(R*N*4),h=N/2,P=(r,i)=>(r*N+(i+N)%N)*4;
  for(let r=0;r<R;r++)for(let i=0;i<N;i++){const a=P(r,i%h===0?i:i-1),b=P(r,i),d=P(r,i+1),e=P(r,(i+1)%h===0?i+1:i+2);
    for(let s=0;s<SUB;s++){const u=s/SUB,u2=u*u,u3=u2*u;for(let k=0;k<4;k++)o.push(.5*(2*t[b+k]+(t[d+k]-t[a+k])*u+(2*t[a+k]-5*t[b+k]+4*t[d+k]-t[e+k])*u2+(3*t[b+k]-t[a+k]-3*t[d+k]+t[e+k])*u3))}}
  {const M=N*SUB*4,q=[];for(const f of INN)for(let i=0;i<M;i++)q.push(c[i%4]+(o[i]-c[i%4])*f);o.unshift(...q)}
  o.push(...c);return o}
export class Avatar{
  constructor(canvas){
    this.r=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,premultipliedAlpha:true,powerPreference:'high-performance'});
    this.r.setClearColor(0,0); this.scene=new THREE.Scene(); this.cam=new THREE.PerspectiveCamera(26,1,1,40);
    this.scene.add(new THREE.HemisphereLight(0xfffaf0,0x8d8a78,1.75));
    const k=new THREE.DirectionalLight(0xfff4e2,1.7);k.position.set(-3,6,6);this.scene.add(k);
    const b=new THREE.DirectionalLight(0xeaf2ff,.55);b.position.set(4,3,2);this.scene.add(b);
    this.root=new THREE.Group();this.scene.add(this.root);
    this.s={...DEFAULTS};this.w=new Float32Array(KEYS.length);this.tw=new Float32Array(KEYS.length);
    this.tv=new THREE.Vector3();this.q=new THREE.Quaternion();this.qn=new THREE.Quaternion();this.tq=new THREE.Quaternion();this.p=[0,0,0];this.tp=[0,0,0];
    this.last=-1e9;this.live=0;this.t=0;this.nextBlink=2;this.blink=0;this.patches=null;this.faceLive=0;
  }
  async load(){
    const g=await new GLTFLoader().loadAsync('./model/banane.glb');this.model=g.scene;this.root.add(g.scene);this.morphs=[];
    g.scene.traverse(o=>{ if(!o.isMesh)return; o.frustumCulled=false;
      if(o.material.map)o.material.map.anisotropy=4;
      if(o.morphTargetDictionary)this.morphs.push([o.morphTargetInfluences,KEYS.map(k=>o.morphTargetDictionary[k]??-1)]);
      if(o.name==='Fruit')this.pear=o});
    // le bas de la banane ne bouge pas : seul le cou s'etire et se vrille, la tete reste rigide
    {const G=this.pear.geometry,P=G.attributes.position,J=n=>this.pear.skeleton.bones.findIndex(b=>b.name===n),B=['Body','Neck1','Neck2','Head'].map(J),si=G.attributes.skinIndex,sw=G.attributes.skinWeight;
      for(let i=0;i<P.count;i++){const u=ss(.02,2.05,P.getY(i)),v=1-u;si.setXYZW(i,...B);sw.setXYZW(i,v*v*v,3*u*v*v,3*u*u*v,u*u*u)}si.needsUpdate=sw.needsUpdate=true}
    const B=n=>g.scene.getObjectByName(n);this.bones=['Neck1','Neck2','Head'].map(B);
    g.scene.updateWorldMatrix(true,true);
    this.rest=this.bones.map(b=>({l:b.quaternion.clone(),p:b.position.clone(),pw:b.parent.getWorldQuaternion(new THREE.Quaternion()),w:b.getWorldQuaternion(new THREE.Quaternion())}));
    // support des patchs webcam, solidaire de la tete
    this.face=new THREE.Group();this.face.matrixAutoUpdate=false;this.face.matrix.copy(this.bones[2].matrixWorld).invert();this.bones[2].add(this.face);
    this.height();this.sides();this.makePatches();await this.r.compileAsync(this.scene,this.cam);
  }
  height(){ // relief avant de la banane, pour y plaquer les images webcam
    const W=this.HW=140,H=this.HH=140,h=this.hf=new Float32Array(W*H),P=this.pear.geometry.attributes.position,ix=this.pear.geometry.index;
    const gx=i=>(P.getX(i)+1.5)/3*(W-1),gy=i=>(P.getY(i)-1.5)/2.3*(H-1);
    for(let t=0;t<ix.count;t+=3){const[a,b,c]=[ix.getX(t),ix.getX(t+1),ix.getX(t+2)];const ax=gx(a),ay=gy(a),bx=gx(b),by=gy(b),cx=gx(c),cy=gy(c),d=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);if(Math.abs(d)<1e-9)continue;
      for(let y=Math.max(0,Math.ceil(Math.min(ay,by,cy)));y<=Math.min(H-1,Math.max(ay,by,cy));y++)for(let x=Math.max(0,Math.ceil(Math.min(ax,bx,cx)));x<=Math.min(W-1,Math.max(ax,bx,cx));x++){
        const u=((by-cy)*(x-cx)+(cx-bx)*(y-cy))/d,v=((cy-ay)*(x-cx)+(ax-cx)*(y-cy))/d,w=1-u-v;if(u<-1e-4||v<-1e-4||w<-1e-4)continue;
        const z=u*P.getZ(a)+v*P.getZ(b)+w*P.getZ(c);if(z>h[y*W+x])h[y*W+x]=z}}
  }
  sides(){ // demi-largeur du fruit a chaque hauteur
    const P=this.pear.geometry.attributes.position,n=this.HH,l=this.sl=new Float32Array(n).fill(9),r=this.sr=new Float32Array(n).fill(-9);
    const X=this.pear.geometry.index,gy=i=>(P.getY(i)-1.5)/2.3*(n-1); // aretes : aucune ligne sans mesure
    for(let t=0;t<X.count;t++){const a=X.getX(t),b=X.getX(t%3===2?t-2:t+1),ya=gy(a),yb=gy(b);if(ya>yb)continue;for(let j=Math.max(0,Math.ceil(ya));j<=Math.min(n-1,yb);j++){const x=lerp(P.getX(a),P.getX(b),yb-ya<1e-6?0:(j-ya)/(yb-ya));l[j]=Math.min(l[j],x);r[j]=Math.max(r[j],x)}}
  }
  wrap(x,y,o){ // point du fruit pour une abscisse deroulee : au-dela du bord, on passe sur le cote
    const v=clamp((y-1.5)/2.3*(this.HH-1),0,this.HH-1.001),j=v|0;const l=lerp(this.sl[j],this.sl[j+1],v-j),r=lerp(this.sr[j],this.sr[j+1],v-j),c=(l+r)/2,w=(r-l)/2,q=(x-c)/w,a=Math.abs(q);
    o+=.02*ss(.55,.85,a);if(a<.72)return[x,this.z(x,y)+o,1];const f=Math.asin(.72)+(a-.72)*1.44,d=this.z(c,y),e=c+Math.sign(q)*(w+o)*Math.sin(f),z=(d+o)*Math.cos(f);
    const m=ss(.72,.86,a),X=lerp(x,e,m);return[X,Math.max(lerp(this.z(clamp(x,l,r),y)+o,z,m),this.z(X,y)+o),1-ss(1.0,1.12,a)]}
  z(x,y){const W=this.HW,H=this.HH,u=clamp((x+1.5)/3*(W-1),0,W-1.001),v=clamp((y-1.5)/2.3*(H-1),0,H-1.001),i=u|0,j=v|0,f=u-i,g=v-j,h=this.hf;
    return (h[j*W+i]*(1-f)+h[j*W+i+1]*f)*(1-g)+(h[(j+1)*W+i]*(1-f)+h[(j+1)*W+i+1]*f)*g}
  makePatches(){
    this.tex=new THREE.Texture();this.tex.colorSpace=THREE.NoColorSpace;this.tex.flipY=false;this.tex.generateMipmaps=false;this.tex.minFilter=THREE.LinearFilter;
    const base=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-40,
      uniforms:{map:{value:null},lip:{value:0},gain:{value:new THREE.Vector3(1,1,1)},fade:{value:0},px:{value:new THREE.Vector2(.004,.004)},oeil:{value:0}},
      vertexShader:'attribute vec2 a;varying vec2 vU,vA;varying vec3 vP;void main(){vU=uv;vA=a;vP=(modelViewMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*vec4(vP,1.);}',
      fragmentShader:`uniform sampler2D map;uniform vec2 px;uniform float lip,fade;uniform vec3 gain;uniform float oeil;varying vec2 vU,vA;varying vec3 vP;
// agrandissement bicubique (Catmull-Rom) : ni gros pixels ni flou
vec3 cub(vec2 u){vec2 p=u*768.,c=floor(p-.5)+.5,f=p-c,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w=w1+w2,a=(c-1.)/768.,b=(c+w2/w)/768.,d=(c+2.)/768.;
return max(texture2D(map,vec2(b.x,a.y)).rgb*w.x*w0.y+(texture2D(map,vec2(a.x,b.y)).rgb*w0.x+texture2D(map,b).rgb*w.x+texture2D(map,vec2(d.x,b.y)).rgb*w3.x)*w.y+texture2D(map,vec2(b.x,d.y)).rgb*w.x*w3.y,0.)/(w.x*w0.y+(w0.x+w.x+w3.x)*w.y+w.x*w3.y);}
void main(){vec2 e=max(px*1.4,vec2(1.4/768.));vec3 t=cub(vU),n=(texture2D(map,vU+vec2(e.x,0.)).rgb+texture2D(map,vU-vec2(e.x,0.)).rgb+texture2D(map,vU+vec2(0.,e.y)).rgb+texture2D(map,vU-vec2(0.,e.y)).rgb)*.25,d=t-n;
float s=smoothstep(.012,.05,length(d)); // grain de la camera lisse, vrais details renforces
vec2 g=e*2.6;vec3 L=(texture2D(map,vU+g).rgb+texture2D(map,vU-g).rgb+texture2D(map,vU+vec2(g.x,-g.y)).rgb+texture2D(map,vU+vec2(-g.x,g.y)).rgb)*.25;
vec3 D=n-L;float S=smoothstep(.015,.07,length(D)); // contours larges : cils, iris, dents
vec3 c=max(n+d*mix(.4,2.3,s)+clamp(D*S*.75,-.14,.14),0.)*gain;float l=dot(c,vec3(.3,.59,.11));
if(oeil>.5){float m=max(l-.09,0.)*1.38;c*=m/max(l,.01);l=m;}
c=max(mix(vec3(l),c,oeil>.5?1.22:1.12),0.);c=mix(c,c*c*(3.-2.*min(c,1.)),.35);
if(oeil<.5)c=mix(c,l*vec3(1.08,1.04,.98),(1.-smoothstep(0.,.6,vA.y))*smoothstep(.36,.6,l)*(1.-smoothstep(.15,.27,(c.r+.5*c.b-1.5*c.g)/max(c.r,.05)))*.75); // dents blanches ; le rose (langue, gencives) garde sa vraie couleur
vec3 pk=mix(vec3(.42,.0,.24),vec3(.98,.16,.62),smoothstep(.06,.42,l));pk=mix(pk,vec3(1.,.80,.93),smoothstep(.46,.95,l)*.6); // rose vif brillant
c=mix(c,pk,smoothstep(.2,.8,vA.y)*lip*(oeil>0.?0.:1.));c=c/(1.+max(max(c.r,max(c.g,c.b))-.92,0.));
float al=smoothstep(0.,1.,vA.x);if(oeil>0.)al*=smoothstep(.06,.22,abs(dot(normalize(cross(dFdx(vP),dFdy(vP))),normalize(vP)))); // rien ne depasse de profil
gl_FragColor=vec4(clamp(c,0.,1.),al*fade);}`});
    this.pms={};for(const n of['eyeA','eyeB','mouth']){const m=this.pms[n]=base.clone();m.uniforms.map.value=this.tex;m.uniforms.oeil.value=n==='mouth'?0:1;m.depthWrite=n==='mouth'}
    this.patches={};
    const mk=(n,N,al,lp)=>{const R=al.length,g=new THREE.BufferGeometry(),V=N*R+1,ix=[];const A=new Float32Array(V*2);
      for(let r=0;r<R;r++)for(let i=0;i<N;i++){A[(r*N+i)*2]=al[r];A[(r*N+i)*2+1]=lp[r];const j=(i+1)%N;if(r<R-1)ix.push(r*N+i,(r+1)*N+i,(r+1)*N+j,r*N+i,(r+1)*N+j,r*N+j);else 0}
      for(let i=0;i<N;i++)ix.push(N*R,i,(i+1)%N); A[N*R*2]=1;if(n!=='mouth')A[N*R*2+1]=1;
      g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(V*3),3).setUsage(THREE.DynamicDrawUsage));g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(V*2),2).setUsage(THREE.DynamicDrawUsage));g.setAttribute('a',new THREE.BufferAttribute(A,2));g.setIndex(ix);
      const m=new THREE.Mesh(g,this.pms[n]);m.frustumCulled=false;m.renderOrder=40;this.face.add(m);this.patches[n]={m,N,R,al:Float32Array.from(A),cur:null,tgt:null}};
    for(const n of['eyeA','eyeB'])mk(n,16*SUB,[1,1,1,1,1,0],[1,1,1,1,0,0]);mk('mouth',20*SUB,[1,1,1,1,1,1,0],[0,0,0,0,1,1,1]);
  }
  /* paquet du tracker : w poids, q rotation, p decalage, f points des patchs {n:[x,y,u,v,...]} */
  push(o,bitmap){
    this.last=performance.now();if(!o.ok){this.last=-1e9;return}
    this.tw.set(o.w);this.tq.fromArray(o.q);this.tp=o.p;
    if(bitmap&&o.f){this.seenAt=performance.now();for(const n in o.f){const P=this.patches[n];P.tgt=dense(o.f[n],P.N/SUB);if(!P.cur||P.cur.length!==P.tgt.length)P.cur=Float32Array.from(P.tgt)}
      if(this.tex.image&&this.tex.image.close)this.tex.image.close();
      if(!this.tex.image||this.tex.image.width!==bitmap.width)this.tex.dispose();
      this.tex.image=bitmap;this.tex.needsUpdate=true;if(o.px)for(const n in this.pms)this.pms[n].uniforms.px.value.fromArray(o.px[n]);if(o.gain)for(const n in this.pms)this.pms[n].uniforms.gain.value.fromArray(o.gain[n]);this.hasFace=true}
  }
  resize(w,h,pr=1){this.r.setPixelRatio(pr);this.r.setSize(w,h,false);this.cam.aspect=w/h;this.cam.updateProjectionMatrix()}
  update(dt){
    dt=Math.min(dt,.1);this.t+=dt;const s=this.s,W=this.w,on=performance.now()-this.last<700;
    this.live=clamp(this.live+(on?dt/.25:-dt/.6));
    // sans visage : repos vivant (respiration + clignements)
    if(!on){this.tw.fill(0);this.tq.setFromEuler(new THREE.Euler(Math.sin(this.t*.7)*.02,Math.sin(this.t*.43)*.05,Math.sin(this.t*.31)*.02));this.tp=[0,0,0];
      if(this.t>this.nextBlink){this.nextBlink=this.t+2.2+Math.random()*3.5;this.blink=.13}
      if(this.blink>0){this.blink-=dt;this.tw[20]=this.tw[21]=1}}
    const slow=on?1:.25,k=1-Math.exp(-dt/.022*slow),ke=1-Math.exp(-dt/.014),kq=1-Math.exp(-dt/.026*slow),kn=1-Math.exp(-dt/.075*slow);
    for(let i=0;i<W.length;i++)W[i]+=(this.tw[i]-W[i])*(i===20||i===21?ke:k);
    this.q.slerp(this.tq,kq);this.qn.slerp(this.tq,kn);for(let i=0;i<3;i++)this.p[i]+=(this.tp[i]-this.p[i])*kq;
    for(const[inf,map]of this.morphs)for(let i=0;i<map.length;i++)if(map[i]>=0)inf[map[i]]=W[i];
    // cou : 1/3, 2/3 (leger retard = souplesse), tete complete
    const e=new THREE.Euler().setFromQuaternion(this.qn),tw=new THREE.Quaternion(),vr=a=>tw.setFromEuler(new THREE.Euler(0,-e.z*a-this.p[0]*a,0)); // en se penchant, le cou se vrille un peu
    const w1=I.clone().slerp(this.qn,.30).multiply(vr(.55)),w2=I.clone().slerp(this.qn,.68).multiply(vr(.45)),wr=[w1,w2,this.q];let par=I.clone();
    const f=1+clamp(this.p[2],-.3,1)*.34,f3=Math.cbrt(f),up=Math.max(0,this.p[1])*.55+Math.max(0,this.p[2])*.16,lx=this.p[0]*.62-(this.lx||0)/3; // on avance : la tete grossit et le cou s'allonge
    wr.forEach((w,i)=>{const R=this.rest[i],d=par.clone().invert().multiply(w);this.bones[i].position.copy(this.tv.set(lx,up,0).applyQuaternion(par.clone().multiply(R.pw).invert())).add(R.p);this.bones[i].scale.setScalar(f3);this.bones[i].quaternion.copy(R.l).multiply(R.w.clone().invert().multiply(d).multiply(R.w));par=w.clone()});
    this.bones[0].position.y+=Math.sin(this.t*1.7)*.006;
    this.model.position.y=Math.min(0,this.p[1])*3.2; // se baisser : on descend derriere le bureau
    // sans webcam ou visage perdu : banane nue, sans visage
    const cam=this.hasFace&&performance.now()-this.seenAt<1600;this.faceLive=clamp((this.faceLive||0)+(cam?dt/.2:-dt/.3));
    for(const n in this.pms){const u=this.pms[n].uniforms;u.fade.value=this.faceLive;u.lip.value=s.lip}const showP=this.faceLive>0;
    for(const n in this.patches)this.patches[n].m.visible=showP;
    if(showP)this.patch(1-Math.exp(-dt/.018));
    this.root.position.set(s.x*3,-2.63-.10*s.scale+s.y*3,0);this.root.scale.setScalar(.80*s.scale); // coupee en bas de l'image, comme derriere un bureau
    // la tete ne sort jamais de l'image : c'est le cou qui compense, pas le corps
    this.root.updateWorldMatrix(true,true);const S=.80*s.scale,hx=this.face.localToWorld(this.tv.set(0,2.9,0)).x-s.x*3+(this.lx||0)*S,lim=Math.max(.15,2.63*this.cam.aspect-.98*s.scale*f),ov=Math.abs(hx)-lim*.6;
    this.lx=ov>0?Math.sign(hx)*(ov-lim*.4*Math.tanh(ov/(lim*.4)))/S:0;
    this.cam.position.set(0,0,11.4);
  }
  patch(k){
    const W=this.w,s=this.s;
    const C={eyeA:[-.55,3.10,s.eyeSize*2.9],eyeB:[.53,3.07,s.eyeSize*2.9],mouth:[-.01,2.45,s.mouthSize*2.52]};
    for(const n in this.patches){const P=this.patches[n];if(!P.tgt)continue;const c=P.cur,t=P.tgt,pos=P.m.geometry.attributes.position,uv=P.m.geometry.attributes.uv,V=t.length/4,N=P.N;
      const side=s.mirror?1:-1; // eyeA = oeil droit du sujet (gauche de l'image)
      const ctr=n==='mouth'?C.mouth:(n==='eyeA')===(side<0)?C.eyeA:C.eyeB;const eye=n!=='mouth';
      if(n==='mouth'){let a=0,b=-9;for(let i=0;i<N*2;i++){a=Math.max(a,Math.abs(c[i*4]));b=Math.max(b,c[i*4+1])} // grand sourire : reste sous les yeux
        ctr[2]*=Math.min(1,.86/(a*ctr[2]+1e-6));ctr[1]-=Math.max(0,ctr[1]+b*ctr[2]-2.84)}
      for(let i=0;i<V;i++){const j=i*4;c[j]+=(t[j]-c[j])*k;c[j+1]+=(t[j+1]-c[j+1])*k;uv.array[i*2]=t[j+2];uv.array[i*2+1]=t[j+3];
        let x=ctr[0]+c[j]*ctr[2],y=ctr[1]+c[j+1]*ctr[2];const r=i===V-1?0:(i/N)|0;
        let z;if(eye){let v;[x,z,v]=this.wrap(x,y,[.03,.03,.03,.03,.024,.018][r]);P.m.geometry.attributes.a.array[i*2]=P.al[i*2]*v}
        else z=this.z(x,y)+(i===V-1?.127:[.125,.12,.11,.095,.1,.03,.018][r]);
        // memes deformations que le fruit
        let w=W[0]*g2(x,y,0,2.1,.85,.42),dx=x*.07*w,dy=-.15*w,dz=.07*w;
        for(const[a,q]of[[2,-1],[3,1]]){w=W[a]*g2(x,y,q*.62,2.62,.36,.32);dx+=q*.09*w;dy+=.07*w;dz+=.05*w}
        w=(W[7]+W[8])*g2(x,y,0,2.6,.95,.42);dx-=x*.10*w;dz+=.05*w;w=W[6]*g2(x,y,0,2.5,1.1,.35);dx+=x*.08*w;w=(W[16]-W[15])*g2(x,y,0,2.15,1.2,.4);dx+=.1*w;
        pos.array[i*3]=x+dx;pos.array[i*3+1]=y+dy;pos.array[i*3+2]=z+dz}
      pos.needsUpdate=uv.needsUpdate=true;if(eye)P.m.geometry.attributes.a.needsUpdate=true}
  }
  render(){this.r.render(this.scene,this.cam)}
}
