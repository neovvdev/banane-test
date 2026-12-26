import {FaceLandmarker,FilesetResolver} from '../vendor/mp/vision_bundle.mjs';
import {KEYS,RINGS,CELLS,clamp,lerp} from './shared.js';
// filtre One Euro : stable a l'arret, rapide en mouvement
class Euro{constructor(){this.x=null;this.d=0}
  f(v,dt,min,beta){if(this.x===null){this.x=v;return v}const a=c=>1/(1+1/(2*Math.PI*c*dt)),d=(v-this.x)/dt;this.d+=(d-this.d)*a(1.2);this.x+=(v-this.x)*a(min+beta*Math.abs(this.d));return this.x}}
const ramp=(v,a,b)=>clamp((v-a)/(b-a));
export class Tracker{
  constructor(s){this.s=s;this.fil=KEYS.map(()=>new Euro());this.qf=[0,1,2,3].map(()=>new Euro());this.pf=[0,1,2].map(()=>new Euro());this.lf={};this.run=0;this.crop=new OffscreenCanvas(768,768);this.cx=this.crop.getContext('2d',{alpha:false});this.cx.imageSmoothingQuality='high';this.tiny=new OffscreenCanvas(12,12);this.tx=this.tiny.getContext('2d',{willReadFrequently:true});this.gain=null;this.fps=0;this.ms=0;this.ew={terminate(){}};this.ew.onmessage=e=>{this.enc=false;if(e.data&&this.pend&&this.seen)this.out(this.pend,e.data)};this.n=0;this.t0=0}
  async init(){
    const f=await FilesetResolver.forVisionTasks(new URL('./vendor/mp/wasm',document.baseURI).href);
    const o=d=>({baseOptions:{modelAssetPath:'./vendor/mp/face_landmarker.task',delegate:d},runningMode:'VIDEO',numFaces:1,outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true,minFaceDetectionConfidence:.5,minFacePresenceConfidence:.5,minTrackingConfidence:.5});
    try{this.lm=await FaceLandmarker.createFromOptions(f,o('GPU'));this.delegate='GPU'}catch(e){console.warn('GPU indisponible, tracking CPU',e);this.lm=await FaceLandmarker.createFromOptions(f,o('CPU'));this.delegate='CPU'}
  }
  async start(id){ // demande 60 i/s, accepte ce que la webcam sait faire
    this.stop();const me=++this.run;
    const ask=o=>navigator.mediaDevices.getUserMedia({audio:false,video:{...(id?{deviceId:{exact:id}}:this.user?{facingMode:'user'}:{}),...o}});
    let st;try{st=await ask({width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:60,min:24}})} // Full HD si la webcam tient la cadence : yeux et bouche plus nets
    catch(e){if(e.name!=='OverconstrainedError')throw e;st=await ask({width:{ideal:1280},height:{ideal:720},frameRate:{ideal:60}})}
    if(me!==this.run){st.getTracks().forEach(t=>t.stop());return}
    this.stream=st;const tr=st.getVideoTracks()[0];tr.addEventListener('ended',()=>me===this.run&&this.onend&&this.onend());
    if(this.video||!window.MediaStreamTrackProcessor){ // telephone : lecture par une balise video
      const v=this.video=this.video||document.createElement('video');v.muted=true;v.playsInline=true;v.srcObject=st;await v.play();
      const go=()=>{if(me!==this.run)return;try{if(v.videoWidth)this.frame(v)}catch(e){console.error(e)}v.requestVideoFrameCallback?v.requestVideoFrameCallback(go):requestAnimationFrame(go)};go();return tr.getSettings()}
    // lecture directe des images : independante de la visibilite de la fenetre
    const rd=new MediaStreamTrackProcessor({track:tr,maxBufferSize:1}).readable.getReader();
    (async()=>{for(;;){const{value:v,done}=await rd.read();if(done||me!==this.run){v&&v.close();break}try{this.frame(v)}catch(e){console.error(e)}finally{v.close()}}})();
    return tr.getSettings();
  }
  stop(){this.run++;if(this.stream)this.stream.getTracks().forEach(t=>t.stop());this.stream=null}
  calibrate(){this.cal={n:0,bs:{},q:[0,0,0,0],p:[0,0,0],c:{},gap:0}}
  frame(v){
    const T=performance.timeOrigin+performance.now(),t=performance.now();const ts=Math.max(t,(this.lt||0)+1),dt=clamp((ts-(this.lt||ts-33))/1000,.004,.2);this.lt=ts;
    const w=v.displayWidth||v.videoWidth,h=v.displayHeight||v.videoHeight;
    if(this.onraw)this.onraw(v,w,h);
    const r=this.lm.detectForVideo(v,ts);this.ms=lerp(this.ms||10,performance.now()-t,.1);
    this.n++;if(t-this.t0>1000){this.fps=Math.round(this.n*1000/(t-this.t0));this.n=0;this.t0=t}
    if(!r.faceLandmarks.length){if(this.seen){this.seen=false;this.out({ok:false})}this.lmk=null;return}
    this.seen=true;const L=this.lmk=r.faceLandmarks[0],M=r.facialTransformationMatrixes[0].data,B={};for(const c of r.faceBlendshapes[0].categories)B[c.categoryName]=c.score;
    // --- repere de tete (matrice colonne) et points redresses de face
    const sc=Math.hypot(M[0],M[1],M[2]),R=[0,1,2,4,5,6,8,9,10].map(i=>M[i]/sc);
    const c0=L[168],un=i=>{const p=L[i],x=(p.x-c0.x)*w,y=-(p.y-c0.y)*h,z=-(p.z-c0.z)*w;return[R[0]*x+R[1]*y+R[2]*z,R[3]*x+R[4]*y+R[5]*z]};
    const e1=un(33),e2=un(263),U=Math.hypot(e1[0]-e2[0],e1[1]-e2[1])||1;const gap=Math.max(0,(un(13)[1]-un(14)[1])/U);
    const q=mat2q(R),p=[M[12],M[13],M[14]];
    const ctr={};for(const n in RINGS){const g=RINGS[n][n==='mouth'?1:0];let x=0,y=0;for(const i of g){const a=un(i);x+=a[0];y+=a[1]}ctr[n]=[x/g.length/U,y/g.length/U]}
    // --- calibration : moyenne du visage au repos
    const ab=q2e(q);this.front=Math.abs(ab[1])<.3&&Math.abs(ab[0])<.45&&Math.abs(ab[2])<.3&&gap<.09&&Math.min(B.eyeBlinkLeft,B.eyeBlinkRight)<.45;
    if(this.cal&&!this.front){this.cal={n:0,bs:{},q:[0,0,0,0],p:[0,0,0],c:{},gap:0}} // pose incorrecte : on attend, sans enregistrer
    else if(this.cal){const c=this.cal;if(c.n&&c.q[0]*q[0]+c.q[1]*q[1]+c.q[2]*q[2]+c.q[3]*q[3]<0)q.forEach((_,i)=>q[i]*=-1);
      c.n++;for(const k in B)c.bs[k]=(c.bs[k]||0)+B[k];q.forEach((a,i)=>c.q[i]+=a);p.forEach((a,i)=>c.p[i]+=a);c.gap+=gap;for(const n in ctr){c.c[n]=c.c[n]||[0,0];c.c[n][0]+=ctr[n][0];c.c[n][1]+=ctr[n][1]}
      c.start=c.start||t;if(t-c.start>1400&&c.n>8){const n=c.n,l=Math.hypot(...c.q);for(const k in c.bs)c.bs[k]/=n;for(const k in c.c)c.c[k]=c.c[k].map(a=>a/n);
        this.s.calib={bs:c.bs,q:c.q.map(a=>a/l),p:c.p.map(a=>a/n),gap:c.gap/n,c:c.c};this.cal=null;this.oncal&&this.oncal(this.s.calib)}}
    const C=this.s.calib,s=this.s,mir=s.mirror;
    const b=k=>{const n=C&&C.bs[k]||0;return clamp((B[k]-n*.9)/(1-n*.9))},av=k=>(b(k+'Left')+b(k+'Right'))/2;
    // --- expressions. La fermeture des levres vient de la geometrie : nette sur M/B/P
    const o={},lr=(k,f)=>{const l=f('Left'),r=f('Right');o[k+'Left']=mir?l:r;o[k+'Right']=mir?r:l};
    const m=s.mouth,ey=s.eyes,br=s.brows,open=clamp((gap-(C?C.gap:0)-.012)/.36*m,0,1.2),jaw=clamp(Math.max(b('jawOpen')*1.25*m,open),0,1.2);
    o.jawOpen=jaw;o.mouthClose=clamp(jaw-open,0,jaw);
    lr('mouthSmile',k=>clamp(b('mouthSmile'+k)*1.15*m,0,1.15));lr('mouthFrown',k=>clamp(b('mouthFrown'+k)*2*m));
    o.mouthPucker=clamp(ramp(b('mouthPucker'),.12,.95)*m);o.mouthFunnel=clamp(b('mouthFunnel')*1.7*m);
    o.mouthStretch=clamp(av('mouthStretch')*1.4*m);const vis=ramp(open,.02,.12);o.mouthUpperUp=clamp(av('mouthUpperUp')*1.3*m)*vis;o.mouthLowerDown=clamp(av('mouthLowerDown')*1.1*m)*vis;
    o.mouthRollUpper=clamp(b('mouthRollUpper')*1.5*m);o.mouthRollLower=clamp(b('mouthRollLower')*1.4*m);
    const sh=(b('mouthLeft')-b('mouthRight'))*1.4*m*(mir?1:-1),js=(b('jawLeft')-b('jawRight'))*3*m*(mir?1:-1);o.mouthLeft=clamp(sh);o.mouthRight=clamp(-sh);o.jawLeft=clamp(js);o.jawRight=clamp(-js);o.cheekPuff=clamp(b('cheekPuff')*2*m);
    o.browInnerUp=clamp(Math.max(b('browInnerUp'),av('browOuterUp'))*1.3*br,0,1.15);o.browDown=clamp(av('browDown')*1.3*br);
    const ld=av('eyeLookDown'),bk=k=>ramp(b('eyeBlink'+k)-.28*ld,.16,.40);let bl=bk('Left'),brr=bk('Right');const he=q2e(C?mul(q,conj(C.q)):q),yw=he[1];if(Math.abs(he[0])>.35)bl=brr=Math.min(bl,brr); // tete tres penchee : pas de faux clin d'oeil
    if(Math.abs(yw)>.35){const v=ramp(Math.abs(yw),.35,.6),e=yw>0?brr:bl;bl=lerp(bl,e,v);brr=lerp(brr,e,v)} // de profil : l'oeil visible commande
    if(Math.abs(bl-brr)<.3)bl=brr=Math.max(bl,brr);else if(bl>brr){bl=ramp(bl,.05,.55);brr*=.4}else{brr=ramp(brr,.05,.55);bl*=.4} // clin d'oeil franc
    lr('eyeBlink',k=>k==='Left'?bl:brr);lr('eyeWide',k=>clamp(b('eyeWide'+k)*2.2*ey+b('browInnerUp')*.35*ey)*(1-(k==='Left'?bl:brr)));lr('eyeSquint',k=>clamp(ramp(b('eyeSquint'+k),.12,.75)*ey)*(1-(k==='Left'?bl:brr)));
    const gx=((b('eyeLookOutLeft')+b('eyeLookInRight'))-(b('eyeLookInLeft')+b('eyeLookOutRight')))/2*1.25*ey*(mir?1:-1),up=clamp(av('eyeLookUp')*1.5*ey),dn=clamp(ld*1.2*ey)*(1-Math.max(bl,brr)*.8);
    for(const k of['Left','Right']){o['eyeGazeLeft'+k]=clamp(gx);o['eyeGazeRight'+k]=clamp(-gx);o['eyeLookUp'+k]=up;o['eyeLookDown'+k]=dn}
    // evite les combinaisons qui cassent la bouche
    const nar=o.mouthPucker+o.mouthFunnel;if(nar>1){o.mouthPucker/=nar;o.mouthFunnel/=nar}for(const k of['mouthSmileLeft','mouthSmileRight','mouthStretch'])o[k]*=1-.75*Math.min(1,nar);
    const mc=lerp(9,1.3,s.smooth),bt=lerp(3.5,1.2,s.smooth);
    const W=KEYS.map((k,i)=>{const fast=k.startsWith('eyeBlink')||k==='jawOpen'||k==='mouthClose';return +this.fil[i].f(o[k]||0,dt,fast?Math.max(5,mc*1.6):mc,bt).toFixed(4)});
    // --- tete : relative a la calibration, amplifiee, bornee
    let qr=C?mul(q,conj(C.q)):q;if(qr[3]<0)qr=qr.map(a=>-a);if(mir)qr=[qr[0],-qr[1],-qr[2],qr[3]];
    let[pit,yaw,rol]=q2e(qr);const H=s.head;yaw=soft(yaw*1.3*H,1.35);pit=soft(pit*1.05*H,.55);rol=soft(rol*1.1*H,.66);qr=e2q(pit,yaw,rol);
    const Q=qr.map((a,i)=>this.qf[i].f(a,dt,lerp(6,.8,s.smooth),lerp(4,2.2,s.smooth))),ql=Math.hypot(...Q);
    const p0=C?C.p:p,Z=-p[2]||50,off=[clamp((p[0]/Z-p0[0]/-p0[2])*(mir?-1:1)*1.4*H,-.5,.5),clamp((p[1]/Z-p0[1]/-p0[2])*1.7*H,-.6,.4),clamp((-p0[2]/Z-1)*1.4*H,-.3,.95)].map((a,i)=>+this.pf[i].f(a,dt,lerp(4,.6,s.smooth),2).toFixed(4));
    const msg={ok:true,t:T,w:W,q:Q.map(a=>+(a/ql).toFixed(5)),p:off};
    this.face(v,w,h,L,un,U,C?C.c:ctr,mir,msg,dt);
  }
  face(v,w,h,L,un,U,C,mir,msg,dt){ // yeux + bouche redresses de face, et l'image recadree correspondante
    const F={},X={};const ex=(c,a,k)=>[c[0]+(a[0]-c[0])*k,c[1]+(a[1]-c[1])*k];
    for(const n in RINGS){let x0=1,y0=1,x1=0,y1=0;const rs=RINGS[n],N=rs[0].length,pts=[];const rows=rs.map(g=>g.map(i=>[...un(i).map(a=>a/U),L[i].x,L[i].y]));
      if(n==='mouth')rows.splice(1,0,rows[0].map(p=>[...p])); // anneau double : dents non teintees
      else{const mid=rows[0].map((p,i)=>p.map((a,k)=>a+(rows[1][i][k]-a)*.55));const m=rows[0].reduce((a,p)=>a.map((q,i)=>q+p[i]/N),[0,0,0,0]);for(const i of[0,8])mid[i]=mid[i].map((a,k)=>m[k]+(a-m[k])*1.12);rows.length=1;rows.push(mid)} // decoupe en amande, au ras des cils
      const cen=rows[0].reduce((a,p)=>a.map((q,i)=>q+p[i]/N),[0,0,0,0]);const last=rows[rows.length-1];
      const ext=k=>last.map(p=>p.map((a,i)=>cen[i]+(a-cen[i])*k));rows.push(ext(n==='mouth'?1.035:1.06)); // bord net
      for(const r of rows)for(const p of r)pts.push(p);pts.push(cen);const O=n==='mouth'?C[n]:[C[n][0]+.75*(cen[0]-C[n][0]),C[n][1]+.75*(cen[1]-C[n][1])];
      const f=this.lf[n]=this.lf[n]||pts.map(()=>[new Euro(),new Euro()]);
      F[n]=pts.map((p,i)=>{x0=Math.min(x0,p[2]);x1=Math.max(x1,p[2]);y0=Math.min(y0,p[3]);y1=Math.max(y1,p[3]);
        const X=(p[0]-O[0])*(mir?-1:1),Y=p[1]-O[1];return[f[i][0].f(X,dt,lerp(10,2,this.s.smooth),12),f[i][1].f(Y,dt,lerp(10,2,this.s.smooth),12),p[2],p[3]]});
      x0=clamp(x0-.004);y0=clamp(y0-.004);x1=clamp(x1+.004);y1=clamp(y1+.004);if(x1-x0<.004||y1-y0<.002)return;X[n]=[x0,y0,x1-x0,y1-y0]}
    const px={};for(const n in F){const[a,b,cw,ch]=X[n],[ox,oy,mw,mh]=CELLS[n],W=Math.min(mw,Math.max(16,Math.round(cw*w))),H=Math.min(mh,Math.max(16,Math.round(ch*h))); // pixels d'origine : l'agrandissement se fait sur la carte graphique
      px[n]=[+(W/(cw*w)/768).toFixed(5),+(H/(ch*h)/768).toFixed(5)]; // taille d'un pixel de webcam dans la planche
      F[n]=F[n].flatMap(p=>[+p[0].toFixed(4),+p[1].toFixed(4),+((ox+clamp((p[2]-a)/cw,.004,.996)*W)/768).toFixed(5),+((oy+clamp((p[3]-b)/ch,.004,.996)*H)/768).toFixed(5)]);
      this.cx.drawImage(v,a*w,b*h,cw*w,ch*h,ox,oy,W,H)}
    if((this.gc=(this.gc||0)+1)%5===1){ // peau sous chaque oeil + joues : chaque zone recoit sa propre lumiere
      const u=Math.hypot((L[33].x-L[263].x)*w,(L[33].y-L[263].y)*h)*.13;[119,50,348,280].forEach((i,k)=>this.tx.drawImage(v,L[i].x*w-u/2,L[i].y*h-u/2,u,u,k*3,0,3,3));
      const d=this.tx.getImageData(0,0,12,3).data,sm=(a,b)=>{const c=[0,0,0];for(let y=0;y<3;y++)for(let x=a*3;x<b*3;x++)for(let j=0;j<3;j++)c[j]+=d[(y*12+x)*4+j]/255/((b-a)*9);return c};
      const yw=Math.abs(L[4].x-L[33].x)/(Math.abs(L[4].x-L[33].x)+Math.abs(L[4].x-L[263].x)+1e-6),A=sm(0,2),B=sm(2,4),mixc=(a,b,t)=>a.map((q,i)=>q+(b[i]-q)*t),lum=c=>{const l=Math.max(c[0]*.3+c[1]*.59+c[2]*.11,.05),k=Math.pow(clamp(.62/l,.5,3),.7);return[1.28,.92,.70].map((t,j)=>clamp(k*Math.pow(t*l/Math.max(c[j],.02),.42),.4,3.2))}; // vraie couleur de la personne, lumiere et dominante bleue adoucies
      
      this.tg={eyeA:lum(mixc(A,B,clamp((.3-yw)*5))),eyeB:lum(mixc(B,A,clamp((yw-.7)*5))),mouth:lum(mixc(A,B,.5))}} // de profil, la joue cachee n'est pas fiable
    this.gain=this.gain||this.tg;for(const n in this.tg)this.gain[n]=this.gain[n].map((a,i)=>a+(this.tg[n][i]-a)*.35);
    msg.f=F;msg.px=px;msg.gain=Object.fromEntries(Object.entries(this.gain).map(([k,q])=>[k,q.map(a=>+a.toFixed(3))]));
    if(this.enc)return;this.enc=true; // une seule image en cours d'encodage : jamais de retard accumule
    this.pend=msg;const bm=this.crop.transferToImageBitmap();this.ew.postMessage(bm,[bm]);
  }
}
const soft=(x,m)=>m*Math.tanh(x/m),conj=q=>[-q[0],-q[1],-q[2],q[3]];
const mul=(a,b)=>[a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
function mat2q(R){const[a,b,c,d,e,f,g,h,i]=R,t=a+e+i;let q;if(t>0){const s=.5/Math.sqrt(t+1);q=[(f-h)*s,(g-c)*s,(b-d)*s,.25/s]}else if(a>e&&a>i){const s=2*Math.sqrt(1+a-e-i);q=[.25*s,(d+b)/s,(g+c)/s,(f-h)/s]}else if(e>i){const s=2*Math.sqrt(1+e-a-i);q=[(d+b)/s,.25*s,(h+f)/s,(g-c)/s]}else{const s=2*Math.sqrt(1+i-a-e);q=[(g+c)/s,(h+f)/s,.25*s,(b-d)/s]}return q}
function q2e([x,y,z,w]){return[Math.atan2(2*(w*x-y*z),1-2*(x*x+y*y)),Math.asin(clamp(2*(w*y+x*z),-1,1)),Math.atan2(2*(w*z-x*y),1-2*(y*y+z*z))]} // ordre XYZ
function e2q(x,y,z){const a=[Math.sin(x/2),0,0,Math.cos(x/2)],b=[0,Math.sin(y/2),0,Math.cos(y/2)],c=[0,0,Math.sin(z/2),Math.cos(z/2)];return mul(mul(a,b),c)}
