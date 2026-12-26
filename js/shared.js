export const KEYS=['jawOpen','mouthClose','mouthSmileLeft','mouthSmileRight','mouthFrownLeft','mouthFrownRight','mouthStretch','mouthFunnel','mouthPucker','mouthUpperUp','mouthLowerDown','mouthRollUpper','mouthRollLower','mouthLeft','mouthRight','jawLeft','jawRight','browInnerUp','browDown','cheekPuff',
'eyeBlinkLeft','eyeBlinkRight','eyeWideLeft','eyeWideRight','eyeSquintLeft','eyeSquintRight','eyeLookUpLeft','eyeLookUpRight','eyeLookDownLeft','eyeLookDownRight','eyeGazeLeftLeft','eyeGazeLeftRight','eyeGazeRightLeft','eyeGazeRightRight'];
export const DEFAULTS={cam:'',tracking:true,mirror:true,mouth:1,eyes:1,brows:1,head:1,smooth:.4,x:0,y:0,scale:1,bg:'transparent',lip:0,eyeSize:1,mouthSize:1,fps:60,calib:null,faceDone:false,obsDone:false};
export const clamp=(v,a=0,b=1)=>v<a?a:v>b?b:v;
export const lerp=(a,b,t)=>a+(b-a)*t;
export function connect(role,on){ // reconnexion automatique
  const c={ws:null,send(d){if(c.ws&&c.ws.readyState===1&&c.ws.bufferedAmount<600000)c.ws.send(d)}};
  (function go(){const w=c.ws=new WebSocket(`ws://${location.host}/?role=${role}`);w.binaryType='arraybuffer';
    w.onopen=()=>on.open&&on.open(); w.onclose=()=>{on.close&&on.close();setTimeout(go,1000)};
    w.onmessage=e=>typeof e.data==='string'?on.json(JSON.parse(e.data)):on.bin&&on.bin(e.data)})();
  return c}
export function pack(o,jpeg){const j=new TextEncoder().encode(JSON.stringify(o)),b=new Uint8Array(4+j.length+(jpeg?jpeg.byteLength:0));
  new DataView(b.buffer).setUint32(0,j.length);b.set(j,4);if(jpeg)b.set(new Uint8Array(jpeg),4+j.length);return b}
export function unpack(buf){const n=new DataView(buf).getUint32(0);return{o:JSON.parse(new TextDecoder().decode(new Uint8Array(buf,4,n))),jpeg:buf.byteLength>4+n?new Uint8Array(buf,4+n):null}}
// planche 768x768 envoyee a l'avatar : chaque oeil et la bouche ont leur propre case, en pleine definition
export const CELLS={eyeA:[0,0,384,256],eyeB:[384,0,384,256],mouth:[0,256,768,512]};
// anneaux MediaPipe (points correspondants d'un anneau a l'autre)
export const RINGS={
 eyeA:[[33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246],[130,25,110,24,23,22,26,112,243,190,56,28,27,29,30,247],[226,31,228,229,230,231,232,233,244,189,221,222,223,224,225,113]],
 eyeB:[[263,249,390,373,374,380,381,382,362,398,384,385,386,387,388,466],[359,255,339,254,253,252,256,341,463,414,286,258,257,259,260,467],[446,261,448,449,450,451,452,453,464,413,441,442,443,444,445,342]],
 mouth:[[78,95,88,178,87,14,317,402,318,324,308,415,310,311,312,13,82,81,80,191],[61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185]]};
