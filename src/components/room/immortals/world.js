import * as T from 'three'
import {model,wood,dark,oak,gold,paper,jade,tau} from './model'
import {timber} from './timber'
import {garden} from './garden'
import {names} from './names'

function base(m,w,d,name){
 const {box,post,put,orb,curve,mesh,texture,brass,ao}=m
 for(const [y,a,h,c] of [[-.59,0,.65,dark],[-.19,.12,.15,wood],[-.085,.17,.07,oak],[-.27,.16,.035,gold],[-.75,.13,.06,oak],[-.85,.26,.125,0x46231c],[-.945,.12,.055,0xb27c45]]){
  if(y<-.3)box(0,y,0,w+a,h,d+a,c)
  else for(const s of [-1,1]){
   box(0,y,s*(d+a-.16)/2,w+a,h,.16,c)
   box(s*(w+a-.16)/2,y,0,.16,h,d+a-.32,c)
  }
 }
 for(const q of [-1,1])for(const f of [-1,1]){
  const x=(w/2-.36)*q,z=(d/2-.36)*f
  post(x,-1.08,z,.21,.32,dark);post(x,-1.2,z,.285,.122,wood);post(x,-1.14,z,.25,.031,gold)
  box(x,-.48,d/2*f,.25,.45,.1,oak)
 }
 for(const side of [0,1])for(const q of [-1,1]){
  const n=Math.floor((side?d:w)*1.44)
  for(let i=0;i<n;i++){
   const p=(i-(n-1)/2)*.67
   const pt=(x,y)=>side?[q*(w/2+.016),y,p+x]:[p+x,y,q*(d/2+.016)]
   for(const s of [-1,1])curve([pt(-.3,-.49),pt(-.16,-.49+s*.081),pt(0,-.49+s*.162),pt(.16,-.49+s*.081),pt(.3,-.49)],.022,0xc59052,'rod',5)
   orb(...pt(0,-.49),.057,.054,.054,gold)
  }
 }
 box(0,-.52,d/2+.112,2.52,.552,.13,0x43271c)
 box(0,-.52,d/2+.173,2.39,.472,.05,gold)
 const map=texture(1024,210,(ctx,w,h)=>{
  ctx.fillStyle='#efca85';ctx.fillRect(0,0,w,h)
  ctx.strokeStyle='#744620';ctx.lineWidth=6;ctx.strokeRect(11,11,w-22,h-22)
  ctx.font='bold 139px KaiTi, STKaiti, SimSun, serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#392115'
  ctx.fillText(name,w/2,h*.54)
  for(const x of [90,w-90]){ctx.save();ctx.translate(x,h/2);ctx.rotate(.785);ctx.strokeRect(-28,-28,56,56);ctx.restore()}
 })
 mesh(new T.PlaneGeometry(2.36,.451),new T.MeshBasicMaterial({map}),0,-.52,d/2+.204)
 for(const k of [1,1.26,1.72])ao(0,-1.28,0,w*k,d*k)
}

export function build(scene,n){
 const m=model(scene,n),b=timber(m,n),g=garden(m,b)
 m.seats=[]
 const {r,box,post,orb,put,mist,motion}=m
 const {rock,bank,bamboo,tree,falls,lotus,koi,bridge,tuft}=g
 const {hall,deck,roof,seat,table,rail,lamp,shelf,tea,cabinet}=b
 const W=n===6?14:n===2?12:10,D=n===6?12:9.4
 base(m,W,D,names[n]);g.water(W-.02,D-.02)
 function stairs(x,z,y,w,num,drop=.16,depth=.31){
  for(let i=0;i<num;i++){
   const Y=y-drop*i,Z=z+depth*i
   box(x,Y/2-.085,Z,w,Y+.1,depth+.012,0x978976)
   box(x,Y-.033,Z,w+.083,.072,depth+.024,i%2?0xdac7a8:0xc3b59d)
   if(i%2===0)for(const q of [-1,1])tuft(x+q*(w/2+.035),Y,Z,.14)
  }
 }
 function beacon(x,y,z){
  post(x,y+.21,z,.108,.42,0x7a796d);post(x,y+.39,z,.21,.091,0xb7aa91);lamp(x,y+.63,z,.87)
  put('twig',x,y+.87,z,.27,.135,.27,0x53605b)
  orb(x,y+.99,z,.063,.127,.063,gold)
 }
 function study(x,y,z,w,d){
  hall(x,y,z,w,d,2.81)
  for(const q of [-1,1])shelf(x+q*(w/2-.59),y,z-d/2+.33,1,2.28,5)
  table(x,y,z+d/2+.29,1.72,.86);seat(x,y,z+d/2+.29)
  for(const q of [-1,1])rail(x+q*w/2,z+d/2,x+q*w/2,z+d/2+1.23,y)
 }
 function tower(x,y,z,k,levels){
  for(let i=0;i<levels;i++){
   const Y=y+i*.97*k,s=k*(1-i*.12)
   box(x,Y+.416*k,z,s,.84*k,s,0xf3cd8a)
   for(const a of [-1,1])for(const q of [-1,1])post(x+s*.5*a,Y+.41*k,z+q*.5*s,.06,.87*k,wood)
   for(let j=-2;j<=2;j++)post(x+j*.18*s,Y+.4*k,z+s*.504,.025,.8*k,wood)
   roof(x,Y+.79*k,z,1.99*s,1.95*s,i===levels-1?.79*k:.37*k,true)
  }
 }
 if(n===1){
  bank(0,-2.11,7.8,1.13,4.69)
  study(.35,1.42,-2.45,5.05,2.61)
  cabinet(1.91,1.42,-2.04)
  stairs(.11,.11,1.4,1.94,7)
  bank(.45,2.63,2,.45,1.22)
  bank(3.36,2.15,2.61,.35,4.21)
  deck(3.04,.59,2.31,2.68,2.49);tea(3.04,.59,2.16)
  rail(4.29,1.18,4.29,3.44,.59)
  bridge(-1.63,2.6,2.46,.46)
  bank(-3.82,2.51,1.97,.4,2.28);beacon(-3.61,.46,2.51)
  falls(-3.58,-1.77,3.01,.68)
  tree(-3.46,2.82,-2.79,1.03,'pine')
  tree(4.01,.91,-.04,.71,'pink',-1)
  bamboo(4.05,1,-2.65,1.11)
  bamboo(-4.25,.39,.67,.74)
  beacon(1.52,.65,1.36);beacon(-1.24,1.15,.15)
  lotus(-3.17,3.93,1.04);lotus(-2.39,.72,.81);lotus(1.19,3.8,.7)
  koi(-.77,3.89,1.05);koi(.21,3.35,.91);koi(-2.02,1.59,1.15)
 }else if(n===2){
  for(const q of [-1,1]){
   const y=q<0?1.29:1.02
   bank(q*3.04,-2.22,4.53,y-.29,4.21)
   study(q*2.91,y,-2.41,3.69,2.4)
   stairs(q*3.21,.09,y,1.46,q<0?6:4,.143,.29)
   bank(q*3.99,2.43,3.49,.39,3.46)
   deck(q*3.37,.55,2.52,2.69,2.43)
   beacon(q*2.29,.55,3.4);beacon(q*2.29,.55,1.48)
   rail(q*4.63,1.43,q*4.63,3.59,.55)
  }
  falls(0,-3.51,3.79,.72)
  deck(0,1.13,-1.11,2.19,1.11);rail(-1,-1.55,1,-1.55,1.13)
  bridge(0,2.58,4.12,.55)
  tree(-5.09,.55,.63,.76,'pink')
  tree(5.26,.52,.48,.72,'red',-1)
  bamboo(-5.44,.35,-2.94,1.26);bamboo(5.39,.47,-2.67,1.13)
  tea(3.45,.55,2.49);shelf(-3.53,.55,1.6,1.72,1.31,3)
  cabinet(-3.87,.55,2.44)
  lotus(-1.65,3.98,.88);lotus(1.48,1.49,.72);lotus(-1.35,.14,.68)
  for(let i=0;i<5;i++)koi(r(-1.32,1.32),i%2?r(-.21,1.78):r(3.48,4.11),r(.82,1.14))
 }else{
  bank(.12,-2,10.41,1.12,7.49)
  deck(.05,1.49,-.48,9.86,5.81)
  hall(0,3.92,-4.14,7.45,1.81,2.31,true)
  for(const q of [-1,1]){
   shelf(q*2.34,3.92,-4.61,2.42,1.96,4)
   rail(q*.12,-2.11,q*2.82,-2.11,3.92)
   shelf(q*1.64,1.49,-2.89,3.16,2.33,5)
   for(const z of [-5,-2.21]){
    post(q*3.72,2.4,z,.14,2.87,wood)
    post(q*1.83,2.5,z,.105,2.65,wood)
   }
   box(q*3.68,3.68,-3.55,.19,.25,3,oak)
   lamp(q*2.8,3.32,-2.04,1,true)
   rail(q*4.69,.24,q*4.69,2.26,1.49)
  }
  deck(-4.33,3.92,-3.22,.75,2.49)
  table(0,3.92,-3.78,1.63,.62)
  for(let j=0;j<3;j++){
   box(-.37,4.765+j*.079,-3.78,.54,.067,.34,j===1?jade:wood)
   box(-.37,4.768+j*.079,-3.61,.49,.04,.009,paper)
  }
  lamp(.46,4.974,-3.75,.9)
  for(const q of [-1,1])m.line([-3.69+.46*q,1.47,1.52],[-3.69+.46*q,3.69,-2.09],.093,dark)
  for(let j=0;j<13;j++){
   const y=1.49+(j+1)*2.43/13,z=1.48-j*.29
   box(-3.69,y-.073,z,1.19,.17,.32,oak)
   for(const q of [-1,1]){
    box(-3.69+q*.52,y-.18,z,.09,.25,.34,dark)
    if(j%2===0)post(-3.69+q*.52,y+.25,z,.039,.59,wood)
   }
  }
  for(const q of [-1,1])m.line([-3.69+q*.52,2.21,1.48],[-3.69+q*.52,4.48,-2],.052,wood)
  table(.24,1.49,0,5.21,1.72)
  for(const q of [-1,1])for(let j=-1;j<=1;j++)seat(.24+j*1.69,1.49,-q*.53,q)
  cabinet(3.92,1.49,-.48);shelf(3.96,1.49,-1.59,1.26,1.47,3)
  stairs(-.34,2.45,1.5,2.36,7,.151,.283)
  bank(-1.72,4.62,5.2,.43,1.41)
  bridge(2.59,4.52,3.57,.5,true)
  bank(5.47,4.31,2.62,.44,2.73)
  beacon(4.68,.53,4.92);beacon(.54,.53,5.1);beacon(-2.05,.6,3.82)
  falls(-5.44,-1.81,4.4,.81)
  tree(-5.35,4.31,-3.03,1.07,'pine')
  bank(5.43,-3.93,2.5,2.16,2.86)
  tower(5.45,2.21,-4.12,1.04,4)
  bamboo(6.12,.48,-1.91,1.13)
  tree(-5.15,.77,2.19,.94,'red');tree(5.59,.79,2.03,.88,'pink',-1)
  deck(-3.44,.74,4.16,2.04,1.91)
  for(const q of [-1,1])for(const a of [-1,1])post(-3.44+q*.74,1.55,4.16+a*.68,.065,1.62,wood)
  roof(-3.44,2.34,4.16,2.18,2.18,.79,true);tea(-3.44,.74,3.93)
  lotus(-5.44,4.76,1.36);lotus(1.52,3.12,.93);koi(2.65,3.13,1.31);koi(-5.56,.66,1.22)
 }
 // Root ledges, stone paths and trailing foliage
 const ledges=n===1?[[-3.46,2.82,-2.79],[4.01,.91,-.04]]:n===2?[[-5.09,.55,.63],[5.26,.52,.48]]:[[-5.35,4.31,-3.03],[-5.15,.77,2.19],[5.59,.79,2.03]]
 for(const [x,y,z] of ledges){
  rock(x,z,.86,y+.2,.83)
  for(let j=0;j<6;j++)rock(x+.56*Math.sin(j),z+.57*Math.cos(j),.41,y*r(.61,.97)+.21,.44)
 }
 if(n!==2)for(let j=0;j<5;j++){
  const x=n===1?.14+.272*j:4.62+.33*j,z=(n===1?2.15:4.38)+Math.sin(j)*.07
  box(x,.481,z,.29,.067,.57,0xb5ad97,[0,.11*Math.cos(j),0])
 }
 for(const q of [-1,1]){
  for(let i=0;i<26;i++){
   const z=r(-D*.45,D*.46),x=q*(W/2-r(.23,.53)),h=(z<0?r(.72,2.04):r(.28,.91))
   rock(x,z,r(.25,.54),h,.43)
  }
  for(let i=0;i<14;i++)rock(q*(W/2-r(.21,1.4)),D*.45,r(.16,.36),r(.27,.6),.32)
 }
 for(let i=0;i<19;i++){
  const x=r(-W*.4,W*.4),y=r(.48,1.43),z=r(1.2,D*.46)
  const glow=mist(x,y,z,.104,.104,0xffe592,.8,true)
  motion.push(t=>{glow.position.y=y+.095*Math.sin(t+i);glow.material.opacity=.4+.37*Math.sin(1.2*t+i*4)})
 }
 for(let i=0;i<3;i++){
  const bird=new T.Group()
  for(const s of [-1,1]){
   const wing=new T.Mesh(new T.ConeGeometry(.027,.24,4),new T.MeshBasicMaterial({color:0x576765}))
   wing.position.x=s*.105;bird.add(wing)
  }
  scene.add(bird)
  motion.push(t=>{
   const u=(t*.034+i*.017)%1
   bird.position.set(W*(u-.5)*1.6,(n===6?6.65:5.19)+Math.sin(i*4)*.29+Math.sin(3*u)*.48,-D*.48)
   bird.visible=u>.12&&u<.88
   bird.scale.setScalar(Math.max(0,Math.min(1,(u-.12)*14,(.88-u)*14)))
   bird.children.forEach((wing,k)=>wing.rotation.z=(k?1:-1)*(1.24+.32*Math.sin(t*5+i)))
  })
 }
 for(let j=0;j<6;j++){
  const x=r(-.42,.42)*W,y=r(1.2,4.6),z=-D*.46
  const cloud=mist(x,y,z,5.4,1.16,0xf9ffff,n===6?.48:.33)
  motion.push(t=>cloud.position.x=x+.88*Math.sin(.14*t+j))
 }
 m.flush()
 return m
}
