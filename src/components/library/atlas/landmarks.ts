import * as T from 'three';
import {block,group,place} from './models';
import {tau,type Palette} from './surfaces';

function oval(root:T.Group,mat:T.Material,x:number,y:number,z:number,w:number,h:number,d:number){
 const part=place(root,new T.SphereGeometry(1,14,10),mat,x,y,z);
 part.scale.set(w,h,d);return part;
}
function drum(root:T.Group,mat:T.Material,y:number,top:number,base:number,h:number,n=18){
 return place(root,new T.CylinderGeometry(top,base,h,n),mat,0,y,0);
}

// Sweep the eave upwards at both the ridge ends and the outer corners.
export function eaves(root:T.Group,m:Palette,y:number,w:number,d:number,rise:number){
 for(const side of [-1,1]){
  const geo=new T.PlaneGeometry(1,1,20,8),p=geo.attributes.position;
  for(let i=0;i<p.count;i++){
   const u=p.getX(i)*2,v=p.getY(i)+.5;
   // Jiangnan roofLift: a shallow sag in the slope and upswept outer ends.
   const corner=Math.max(0,Math.abs(u)-.7)/.3;
   const tip=.11*u**6+v*v*(.084+.24*corner)-.29*v*(1-v);
   p.setXYZ(i,side*u*w*(.41+.09*v),rise*((1-v)**1.28+tip),side*v*d*.5);
  }
  geo.computeVertexNormals();place(root,geo,m.ink,0,y,0);
  // Follow the roof surface so tile runs turn upwards at the hip.
  for(let col=0;col<=20;col+=2){
   const run=Array.from({length:9},(_,j)=>new T.Vector3().fromBufferAttribute(p,j*21+col));
   place(root,new T.TubeGeometry(new T.CatmullRomCurve3(run),8,.009,4),m.ink,0,y+.003,0);
  }
  const lip=Array.from({length:21},(_,i)=>new T.Vector3().fromBufferAttribute(p,i));
  place(root,new T.TubeGeometry(new T.CatmullRomCurve3(lip),22,.022,5),m.ink,0,y,0);
 }
 block(root,m.ink,0,y+rise,0,w*.87,.06,.075);
}
export function waterHouse(root:T.Group,m:Palette,storeys=2){
 for(let j=0;j<storeys;j++){
  const floor=group(root,0,j*.49,0,1-j*.06);
  block(floor,m.wall,0,.16,0,.89,.69,.71);
  for(const side of [-1,1]){
   // Bracket arms support the overhang. Recess the upper gallery behind its rail.
   for(const x of [-.395,0,.395]){
    block(floor,m.red,x,.419,.413*side,.064,.042,.17);
    block(floor,m.wood,x,.453,.469*side,.145,.029,.055);
    block(floor,m.gold,x,.418,.505*side,.045,.035,.014);
   }
   if(j>0){
    block(floor,m.wood,0,.067,.424*side,.94,.043,.172);
    for(let k=-5;k<=5;k++){
     block(floor,m.red,k*.087,.137,.492*side,.019,.133,.02);
    }
    block(floor,m.wood,0,.205,.492*side,.94,.029,.036);
    block(floor,m.gold,0,.176,.492*side,.92,.009,.014);
   }
   block(floor,m.wood,0,.45,.36*side,.94,.052,.055);
   for(let k=-1;k<=1;k++){
    // Jiangnan buildings.mjs lattice: diamond tracery inside the upper lights.
    if(j>0)for(const u of [-1,1])for(const v of [-1,1]){
     block(floor,m.wood,k*.264+.034*u,.28+.022*v,.39*side,.083,.009,.012).rotation.z=-u*v*.56;
    }
    for(const y of [.236,.329])block(floor,m.wood,k*.264,y,.389*side,.202,.015,.015);
    block(floor,m.window,k*.264,.265,.361*side,.192,.246,.031);
    for(let i=-1;i<=1;i++)block(floor,m.wood,k*.264+i*.071,.264,.386*side,.016,.27,.016);
   }
   block(floor,m.wood,side*.407,.2,.369,.048,.54,.056);
   for(let pane=-1;pane<=1;pane++){
    block(floor,m.window,side*.45,.28,pane*.194,.027,.211,.146);
    block(floor,m.wood,side*.467,.28,pane*.194,.018,.22,.012);
   }
   block(floor,m.wood,side*.455,.14,0,.046,.04,.62);
   block(floor,m.wall,side*.435,.52,0,.069,.114,.51);
   block(floor,m.ink,side*.435,.574,0,.098,.034,.5);
  }
  // Recess the white gables under the roof, keeping the tile surface continuous.
  eaves(floor,m,.48,1.18,1.09,j===storeys-1?.32:.15);
 }
 block(root,m.rock,0,-.055,0,.99,.112,.81);
 block(root,m.wood,0,.21,.391,.235,.425,.04);
 for(const side of [-1,1]){
  for(let row=0;row<3;row++){
   block(root,m.red,side*.061,.09+row*.116,.414,.098,.095,.009);
  }
  block(root,m.gold,side*.038,.188,.416,.019,.025,.016);
  block(root,m.wood,side*.127,.21,.416,.019,.43,.037);
  for(const y of [.18,.32])block(root,m.wood,side*.264,y,.397,.212,.014,.02);
 }
 block(root,m.wood,0,.437,.416,.342,.052,.049);
 for(let j=0;j<2;j++)block(root,m.rock,0,-.022+j*.024,.495-.058*j,.321,.047,.08);
 for(const x of [-.404,.404]){
  oval(root,m.red,x,.29,.475,.065,.099,.065);
  block(root,m.gold,x,.16,.475,.012,.109,.012);
 }
}
export function monument(root:T.Group,m:Palette,marx:boolean){
 const stone=m.patina;
 block(root,m.rock,0,-.06,0,1.35,.35,1.05);
 block(root,stone,0,.18,0,1.06,.25,.83);
 if(!marx){
  block(root,m.rock,0,.284,0,1.57,.042,.94);
  block(root,m.gold,0,.257,0,1.31,.017,.87);
 }
 block(root,m.gold,0,.22,.422,.52,.13,.026);
 const sign=document.createElement('canvas');sign.width=256;sign.height=64;
 const ctx=sign.getContext('2d')!;
 ctx.fillStyle='#554028';ctx.fillRect(0,0,256,64);
 ctx.fillStyle='#ffe4a0';ctx.font='bold 46px serif';ctx.textAlign='center';
 ctx.fillText(marx?'马克思':'鲁迅',128,48);
 const map=new T.CanvasTexture(sign);map.colorSpace=T.SRGBColorSpace;
 const plaque=new T.MeshBasicMaterial({map});
 plaque.addEventListener('dispose',()=>map.dispose());
 place(root,new T.PlaneGeometry(.52,.13),plaque,0,.22,.438);
}
export function academy(root:T.Group,m:Palette){
 const hall=group(root,0,.08,0,1.16);
 waterHouse(hall,m,2);
 block(root,m.rock,0,-.04,0,1.56,.22,1.23);
 for(const side of [-1,1]){
  const shelf=group(root,side*.504,.078,.55);
  block(shelf,m.wood,0,.199,0,.34,.43,.095);
  const covers=[m.red,m.patina,m.gold,m.slate,m.wall];
  for(let row=0;row<3;row++){
   block(shelf,m.wood,0,.03+row*.124,.05,.356,.023,.104);
   for(let j=0;j<9;j++){
    const h=.076+.009*((j*7+row)%4);
    block(shelf,covers[(j+3*row)%5],(j-4)*.034,.041+row*.124+h/2,.05,.03,h,.085);
   }
  }
  block(root,m.wood,side*.69,.34,.62,.055,.66,.055);
 }
 eaves(group(root,0,0,.47),m,.64,1.65,.49,.15);
 for(let i=0;i<2;i++)block(root,m.rock,0,.025+i*.032,.744-.081*i,.56,.047,.092);
}
export function gate(root:T.Group,m:Palette){
 for(const s of [-1,1]){
  const wing=group(root,.54*s,0,0);
  block(wing,m.rock,0,.028,0,.65,.12,.151);
  block(wing,m.wall,0,.22,0,.65,.285,.119);
  block(wing,m.ink,0,.373,0,.657,.036,.172);
  for(let i=-5;i<=5;i++)block(wing,m.ink,i*.058,.394,0,.02,.022,.181);
  block(wing,m.wood,0,.221,.064,.188,.166,.012);
  for(let i=-2;i<=2;i++){
   block(wing,m.wall,i*.036,.221,.077,.009,.166,.012);
   block(wing,m.wall,0,.221+i*.032,.077,.19,.009,.012);
  }
  block(root,m.wood,.216*s,.28,0,.066,.59,.29);
  oval(root,m.silk,.17*s,.31,.183,.046,.074,.046);
 }
 block(root,m.wood,0,.56,0,.68,.113,.36);
 eaves(root,m,.6,.94,.61,.24);
}
export function roofDome(root:T.Group,m:Palette,white:T.Material){
 drum(root,white,.05,.753,.753,.12,48);
 drum(root,m.ink,.12,.739,.739,.035,48);
 const turret=group(root,0,.136,0);turret.rotation.y=.32;
 // Polar axis along X, so the edges of the slot are parallel.
 for(const side of [-1,1]){
  const shell=group(turret,0,0,0);shell.rotation.z=-side*Math.PI/2;
  const aperture=Math.acos(.145/.714);
  place(shell,new T.SphereGeometry(.714,40,18,side>0?-Math.PI/2:Math.PI/2,Math.PI,0,aperture),white);
  for(let i=1;i<=5;i++){
   const angle=i*aperture/5;
   place(shell,new T.TorusGeometry(.715*Math.sin(angle),i===5?.013:.005,6,40,Math.PI),m.rock,0,.714*Math.cos(angle),0).rotation.set(Math.PI/2,0,side>0?Math.PI/2:-Math.PI/2);
  }
 }
 place(turret,new T.SphereGeometry(.638,32,14,0,tau,0,Math.PI/2),m.ink);
 const tube=group(turret,0,0,0);tube.rotation.x=.88;
 drum(tube,m.gold,.62,.117,.135,.88,32);
 drum(tube,m.ink,1.04,.14,.14,.134,32);
 drum(tube,m.ink,1.106,.112,.112,.009,32);
 drum(tube,m.slate,1.113,.095,.095,.009,32);
}
