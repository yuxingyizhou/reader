import * as T from 'three'
import {wood,oak,gold,jade,dark,paper,grid,tau} from './model'

export function timber(m,capacity){
 const {r,pick,put,box,post,orb,line,curve,mesh,lit,brass,texture,ao,mist,motion}=m
 const amber=0xffcf63, vermilion=0xa3381f
 function lamp(x,y,z,s=1,hanging=false){
  const k=hanging?vermilion:dark
  post(x,y,z,.14*s,.36*s,0xffdc86,lit)
  for(const sign of [-1,1]){
   post(x,y+sign*.19*s,z,.17*s,.055*s,k)
   post(x,y+sign*.22*s,z,.12*s,.025*s,gold,brass)
  }
  for(let i=0;i<6;i++)post(x+Math.cos(i*tau/6)*.143*s,y,z+Math.sin(i*tau/6)*.143*s,.011*s,.36*s,oak)
  if(hanging){post(x,y-.34*s,z,.023*s,.23*s,vermilion);post(x,y+.32*s,z,.013*s,.21*s,dark)}
  const glow=mist(x,y,z+.05,1.34*s,1.34*s,0xff9b32,.64,true)
  motion.push(t=>{glow.material.opacity=.58+.055*Math.sin(t*1.9+x*7)})
 }
 function roof(x,y,z,w,d,h,pavilion=false){
  const a=w/2,b=d/2,l=pavilion?0:a*.57
  const edge=(u,v)=>y+h*((1-v)**2*.72+(1-v)*.28+.32*v**2*Math.abs(u)**4)
  for(const sign of [-1,1])for(const front of [true,false]){
   const point=(t,v)=>{
    const u=2*t-1
    return front?[x+u*(l+(a-l)*v),edge(u,v),z+sign*v*b]:
     [x+sign*(l+(a-l)*v),edge(u,v)+.32*h*v*v*(1-u**4),z+b*u*v]
   }
   const count=Math.ceil((front?w:d)/.145),geo=grid(count*2,9,point)
   put(geo,0,0,0,1,1,1,0x253b42)
   for(let i=0;i<=count;i++){
    const t=i/count, pts=Array.from({length:7},(_,j)=>point(t,j/6))
    const color=pick([0x456069,0x384e56,0x546a70,0x405762])
    for(let j=1;j<7;j++)line(pts[j-1],pts[j],.038,color)
    const [px,py,pz]=pts[6]
    orb(px,py-.018,pz,.042,.048,.042,0x9a8459)
    if(i){
     const prev=point((i-1)/count,1)
     for(const [off,rad,col] of [[-.08,.085,dark],[-.16,.037,oak],[-.2,.016,gold]]){
      line([prev[0],prev[1]+off,prev[2]],[px,py+off,pz],rad,col)
     }
    }
   }
   if(front)for(const t of [0,1]){
    const pts=Array.from({length:8},(_,j)=>{const [px,py,pz]=point(t,j/7);return [px,py+.06,pz]})
    const [px,py,pz]=pts[7],sx=t?1:-1
    pts.push([px+.14*sx,py+.13,pz+.09*sign],[px+.15*sx,py+.26,pz+.1*sign])
    curve(pts,.076,0x314447,'rod',16)
    curve(pts.map(([i,j,k])=>[i,j+.065,k]),.021,0xc4984e,'rod',16)
    orb(px+.15*sx,py+.26,pz+.1*sign,.055,.075,.055,gold)
   }
  }
  if(l){
   box(x,y+h+.09,z,l*2,.17,.19,0x253637)
   box(x,y+h+.19,z,l*2,.035,.2,0xc89850)
   for(const sign of [-1,1])curve([[x+sign*(l-.28),y+h+.13,z],[x+sign*l,y+h+.22,z],[x+sign*(l+.09),y+h+.43,z],[x+sign*(l-.005),y+h+.48,z]],.073,0xb38042)
  }else{
   post(x,y+h+.21,z,.075,.44,0xc59043);orb(x,y+h+.32,z,.15,.15,.15,gold,undefined,brass)
  }
 }
 function deck(x,y,z,w,d){
  box(x,y-.22,z,w,.3,d,dark)
  const n=Math.ceil(d/.23)
  for(let i=0;i<n;i++)box(x,y-.045,z-d/2+d*(i+.5)/n,w,.09,d/n-.007,pick([0xcb8c50,0xbe7841,0xd49a61,0xc38450]))
  box(x,y-.17,z+d/2,w,.095,.04,oak)
  for(const a of [-1,1])for(const b of [-1,1])post(x+a*(w/2-.18),y/2-.22,z+b*(d/2-.16),.105,y+.017,dark)
 }
 function rail(x,z,X,Z,y){
  const n=Math.ceil(Math.hypot(X-x,Z-z)/.78)
  for(const h of [.12,.42,.51])line([x,y+h,z],[X,y+h,Z],.035,h===.51?oak:wood)
  for(let i=0;i<=n*3;i++){
   const a=x+(X-x)*i/n/3,b=z+(Z-z)*i/n/3
   post(a,y+.28,b,i%3?.021:.057,i%3?.33:.56,wood)
   if(i%3===0)orb(a,y+.59,b,.064,.08,.064,gold)
  }
 }
 function hall(x,y,z,w,d,h,tall=false){
  deck(x,y,z+.56,w+.46,d+1.45)
  const a=w/2,b=d/2
  for(const s of [-1,1]){
   for(const q of [-1,1]){
    const X=x+s*a,Z=z+q*b
    post(X,y+h/2,Z,.104,h,wood)
    post(X,y+.095,Z,.158,.19,0x988673)
    for(const v of [.22,h-.52,h-.23])post(X,y+v,Z,.116,.052,gold,brass)
    for(let j=0;j<3;j++){
     box(X,y+h-.42+j*.12,Z,.31+j*.19,.105,.32+j*.15,j===1?jade:oak)
    }
    if(q===1)lamp(X-s*.39,y+h-.7,Z+.13,.94,true)
   }
   box(x,y+h-.13,z+s*b,w+.24,.25,.23,wood)
   box(x,y+h-.27,z+s*b,w,.07,.2,jade)
   box(x,y+h-.305,z+s*b,w,.016,.21,gold)
   box(x+s*a,y+h-.13,z,.22,.25,d,wood)
   for(let i=1;i<8;i++)post(x+s*a,y+h*.47,z-b+d*.55*i/8,.026,h*.93,oak)
   for(const v of [.45,1.68])box(x+s*a,y+v,z-b+d*.275,.07,.06,d*.55,wood)
  }
  if(w>4.3){
   const X=x-.99,Z=z-b+.102
   const map=texture(128,384,(ctx,w,h)=>{
    ctx.fillStyle='#f6e4bb';ctx.fillRect(0,0,w,h)
    ctx.fillStyle='#c55731';ctx.beginPath();ctx.arc(86,78,16,0,tau);ctx.fill()
    for(let j=0;j<5;j++){
     ctx.fillStyle=['#a6b5a7','#859887','#657a72','#445f55','#364740'][j]
     ctx.beginPath();ctx.moveTo(0,h)
     for(let i=0;i<=w;i++)ctx.lineTo(i,167+j*44+45*Math.sin(i*.029-j*3)+11*Math.sin(i*.09+j)+3*Math.cos(i*.53))
     ctx.lineTo(w,h);ctx.fill()
    }
   })
   mesh(new T.PlaneGeometry(.35,1.16),new T.MeshLambertMaterial({map}),X,y+1.34,Z)
   for(const dy of [.75,1.93])line([X-.21,y+dy,Z],[X+.21,y+dy,Z],.022,dark)
  }
  const radius=Math.min(.79,w*.197,h*.285)
  const wy=y+h*.47,wz=z-b+.04
  // Round landscape window framed by a warm plaster wall with a real opening.
  const shape=new T.Shape()
  shape.moveTo(-a,-h*.47);shape.lineTo(a,-h*.47);shape.lineTo(a,h*.53);shape.lineTo(-a,h*.53)
  const hole=new T.Path();hole.absarc(0,0,radius,0,tau,true);shape.holes.push(hole)
  const wall=mesh(new T.ExtrudeGeometry(shape,{depth:.09,bevelEnabled:false,curveSegments:32}),new T.MeshLambertMaterial({color:paper}),x,wy,wz-.12)
  wall.receiveShadow=true
  put('ring',x,wy,wz,radius,radius,radius,wood)
  put('ring',x,wy,wz+.025,radius*.95,radius*.95,.24,gold)
  for(let i=-1;i<=1;i++)box(x+i*.44*radius,wy-.58*radius,wz,.03,.51*radius,.035,oak)
  box(x,wy-radius*.34,wz,1.9*radius,.04,.05,wood)
  for(let i=-a+.12;i<a;i+=.185)box(x+i,y+h-.14,z+b+.12,.072,.105,.025,0xd69b54)
  roof(x,y+h+.02,z,w+1,d+.85,tall?1.22:.94)
 }
 function shelf(x,y,z,w,h,rows=4){
  box(x,y+h*.5,z-.15,w,h,.08,0x532b1a)
  for(const q of [-1,1])box(x+q*w*.49,y+h/2,z,.065,h,.41,wood)
  for(let j=0;j<=rows;j++){
   const Y=y+j*h/rows
   box(x,Y,z,w+.08,.06,.43,oak)
   if(j===rows)continue
   let X=x-w/2+.07
   while(X<x+w/2-.14){
    const bw=r(.065,.12),bh=h/rows*r(.53,.82),col=pick([0x415768,0x445857,0xab542c,0xd5974b,0xe8cd92,0x683726])
    box(X+bw/2,Y+.03+bh/2,z+.03,bw-.008,bh,.264,col)
    box(X+bw/2,Y+.038+bh,z+.03,bw*.82,.015,.245,paper)
    box(X+bw/2,Y+bh*.78,z+.165,bw*.51,bh*.29,.009,paper)
    box(X+bw/2,Y+.073,z+.166,bw,.018,.01,gold)
    X+=bw
   }
  }
 }
 function seat(x,y,z,side=1){
  const Z=z-.83*side
  m.seats.push([x,y+.61,Z,side])
  ao(x,y,Z,1.18,1.05)
  for(const q of [-1,1])for(const f of [-1,1])post(x+.25*q,y+.24,Z+.21*f,.037,.48,dark)
  box(x,y+.45,Z,.64,.075,.58,wood)
  box(x,y+.51,Z,.55,.065,.5,0x51736a)
  for(const s of [-1,1])post(x+s*.29,y+.59,Z+.11*side,.031,.34,oak)
  box(x,y+.78,Z-.24*side,.18,.52,.052,wood)
  curve([[-.3,.75,.18],[-.29,.96,-.16],[0,1.02,-.29],[.29,.96,-.16],[.3,.75,.18]].map(([a,b,c])=>[x+a,y+b,Z+c*side]),.043,wood)
  box(x,y+.004,Z,1.02,.013,.96,0x9d4630)
  box(x,y+.013,Z,.96,.009,.9,0xd19958)
  const Y=y+.815
  box(x,Y,z,.78,.009,.43,0x557269)
  for(const q of [-1,1]){
   const rot=[0,0,-q*.12]
   box(x+.124*q,Y+.035,z,.256,.051,.341,paper,rot)
   for(let j=0;j<5;j++)box(x+q*(.045+j*.037),Y+.073-j*.0045,z,.009,.006,.235,0x816543)
  }
  box(x,Y+.07,z+.15,.023,.01,.176,0xaa2919)
  box(x-.59,Y,z,.21,.01,.33,paper)
  const X=x+(capacity===1?.684:.46)
  post(X,Y+.04,z+.12,.105,.07,dark)
  lamp(X,Y+.265,z+.12,.77)
  const light=mist(X,Y+.29,z+.12,.89,.89,amber,.44,true)
  light.renderOrder=3
  post(x-.438,Y+.04,z-.065,.069,.08,paper)
  post(x-.438,Y+.082,z-.065,.054,.008,wood)
  orb(x-.345,Y+.024,z+.115,.067,.025,.095,0x222521)
  line([x-.31,Y+.06,z-.16],[x-.31,Y+.06,z+.17],.014,dark)
 }
 function table(x,y,z,w,d){
  ao(x,y,z,w*1.45,d*1.6)
  box(x,y+.744,z,w,.13,d,oak)
  box(x,y+.633,z,w-.11,.11,d-.12,dark)
  box(x,y+.677,z,w+.015,.027,d+.015,gold)
  for(const q of [-1,1])for(const f of [-1,1]){
   const X=x+q*(w/2-.12),Z=z+f*(d/2-.11)
   box(X,y+.31,Z,.105,.62,.105,wood);box(X,y+.062,Z,.143,.12,.143,dark)
  }
 }
 function tea(x,y,z){
  box(x,y+.14,z,1.34,.27,.59,wood)
  box(x,y+.31,z,1.48,.09,.68,oak)
  orb(x-.61,y+.44,z-.16,.09,.071,.09,jade)
  post(x-.61,y+.49,z-.16,.072,.025,gold)
  for(let j=-1;j<=1;j++)line([x-.61,y+.5,z-.16],[x-.61+.041*j,y+.7,z-.16],.006,dark)
  orb(x,y+.45,z,.164,.129,.154,0xf9e3b3)
  post(x,y+.59,z,.077,.05,jade)
  line([x+.1,y+.44,z],[x+.255,y+.542,z],.047,paper,'twig')
  for(const s of [-1,1]){
   post(x+s*.41,y+.402,z+.07,.085,.097,paper)
   post(x+s*.41,y+.454,z+.07,.067,.007,wood)
   post(x+s*.47,y+.078,z+.68,.282,.13,0xc18b47)
  }
 }
 function cabinet(x,y,z){
  box(x,y+.34,z,.95,.68,.42,wood)
  for(const a of [-1,1])for(let i=0;i<3;i++){
   box(x+a*.226,y+.123+i*.211,z+.215,.422,.183,.04,oak)
   orb(x+a*.226,y+.123+i*.211,z+.25,.039,.034,.033,gold)
  }
  orb(x-.21,y+.8,z,.106,.174,.11,0x8bc5ae)
  post(x-.21,y+.94,z,.056,.15,jade)
  for(let i=0;i<3;i++)line([x,y+.732+i*.09,z],[x+.38,y+.732+i*.09,z],.05,paper)
 }
 return {hall,roof,deck,rail,lamp,shelf,seat,table,tea,cabinet}
}
