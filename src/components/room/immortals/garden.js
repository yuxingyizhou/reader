import * as T from 'three'
import {grid,tau,V,wood,oak,dark,paper,gold} from './model'
export function garden(m,b){
 const {r,pick,put,box,post,orb,line,curve,mesh,wind,shade,lit,mist,motion,time}=m
 const rockShapes=Array.from({length:7},()=>{
  const n=9,R=Array.from({length:n},()=>r(.81,1.14))
  return grid(n,4,(u,v)=>{
   const i=Math.round(u*n)%n,a=i*tau/n,s=R[i]*[.92,1,.87,.66,0][v*4]
   return [Math.cos(a)*s+.12*v,[0,.43,.83,.96,1][v*4]+Math.sin(a)*v*.055,Math.sin(a)*s]
  }).toNonIndexed()
 })
 rockShapes.forEach(g=>g.computeVertexNormals())
 function tuft(x,y,z,s,flower=false){
  for(let i=0;i<7;i++){
   const a=i*2.4
   put('leaf',x+Math.sin(a)*s*.4,y+s*.56,z+Math.cos(a)*s*.4,.23*s,s*r(.57,.94),.083*s,pick([0x63923b,0x98ae3f,0x345a2b,0xb7bb55]),[.7,a,0],wind)
  }
  if(flower)for(let i=0;i<5;i++)put('bud',x+r(-s,s),y+s*r(.84,1.44),z+r(-s,s),.052,.045,.056,pick([0xfff2ce,0xe89d79,0xfae3bc,0xd5795a]))
 }
 function rock(x,z,w,h,d,y=-.1,moss=true){
  const g=pick(rockShapes),col=pick([0x667575,0x798482,0x526367,0x939184,0x586668])
  put(g,x,y,z,w,h,d,col,null,shade)
  if(moss&&h>1.5){
   for(let j=-1;j<=1;j++)for(let k=0;k<9;k++){
    const v=k/9
    put('leaf',x+j*w*.32+.065*Math.sin(k*2),y+h*(.98-v*(.3+j*.13)),z+d*(.65+v*.28),.071,.119,.056,k%2?0x648636:0x99ad55,[.67,k*2.4,.42],wind)
   }
  }
  if(moss){
   put(g,x+w*.035,y+h*.884,z,w*.74,.13*h,d*.76,pick([0x667a35,0x768739,0x94a549,0x526731]),null,shade)
   if(w>.24)tuft(x,y+h,z,Math.min(.29,w*.49),r(0,1)>.4)
  }
  return y+h
 }
 function bank(x,z,w,h,d){
  box(x,h/2-.11,z,w-.12,h+.16,d-.12,0x595e52)
  box(x,h-.07,z,w,.17,d,0x819051)
  for(let i=0;i<w*2.7;i++){
   const X=x+r(-.45,.45)*w,Z=z+d/2+r(-.19,.04)
   rock(X,Z,r(.22,.52),h*r(.78,1.18)+.11,r(.22,.42))
  }
  for(let i=0;i<d*2;i++)for(const q of [-1,1])rock(x+q*(w*.5-.12),z+r(-.44,.44)*d,.35,h+.16,.46)
 }
 function tree(x,y,z,s,type,lean=1){
  const pine=type==='pine',pink=type==='pink'
  const colors=pine?[0x173e32,0x25543c,0x3d6842,0x638049,0x91a651]:pink?[0xbb5860,0xe98681,0xffaea2,0xffc4b3,0xffe0cc]:[0x7e251d,0xb9381e,0xde4b1c,0xfb7122,0xff9b38]
  const p=(a,b,c)=>[x+a*s*lean,y+b*s,z+c*s]
  const trunk=[p(0,-.11,0),p(-.23,.66,.1),p(.15,1.43,.04),p(.04,2.22,-.1),p(.49,2.78,.03)]
  for(let i=0;i<4;i++){
   line(trunk[i],trunk[i+1],s*(.205-i*.042),0x593822,'twig')
   orb(...trunk[i],s*(.158-i*.032),s*.16,s*(.154-i*.03),0x583523)
  }
  for(let i=0;i<6;i++)line(trunk[1],p(Math.sin(i)*.55,.02,Math.cos(i)*.51),.106*s,0x61422d,'twig')
  for(let j=0;j<11;j++){
   const n=1+Math.floor(j/3),a=j*2.4,rad=(1.7-j*.091)*r(.69,1.04)
   const X=.15+Math.cos(a)*rad,Y=1.48+j*.155,Z=Math.sin(a)*rad*.66
   const k=p(X*.69,Y-.34,Z*.79),end=p(X,Y,Z)
   line(trunk[n],k,.084*s,0x573322,'twig')
   line(k,end,.061*s,0x5e3626,'twig')
   for(let f=0;f<4;f++){
    const ang=f*1.62+a,dx=X+.4*Math.cos(ang),dy=Y+r(-.17,.18),dz=Z+.34*Math.sin(ang)
    line(k,p(dx,dy,dz),s*.031,0x654631,'twig')
    for(let q=0;q<13;q++){
     const angle=q*2.4,dist=Math.sqrt(q/13)*.42
     const pos=p(dx+Math.cos(angle)*dist,dy+(pine?.09:.23)*(1-dist*3)+r(-.08,.09),dz+Math.sin(angle)*dist)
     put('bud',...pos,s*r(.18,.34),s*(pine?.11:.16),s*.21,colors[Math.floor(r(0,3.9))],[0,angle,r(-.24,.24)],shade)
     for(let j=0;j<4;j++)put(pine?'leaf':'bud',pos[0]+s*r(-.22,.22),pos[1]+s*r(.05,.19),pos[2]+s*r(-.21,.21),s*(pine?.044:.062),s*(pine?.16:.057),s*.066,pick(colors.slice(1)),[.85,r(-3,3),.76],wind)
    }
   }
  }
  if(pink)for(let j=0;j<19;j++){
   const petal=mesh(new T.OctahedronGeometry(.04),new T.MeshBasicMaterial({color:0xffada2})),phase=r(0,10)
   motion.push(t=>{
    const a=(t*.096+phase)%1
    petal.position.set(x+Math.sin(phase*41)*s+Math.sin(t+phase)*.27,y+(1-a)*2.59*s,z+Math.cos(phase)*.7+a)
    petal.rotation.set(t*.96,phase,t*.68)
   })
  }
 }
 function bamboo(x,y,z,s){
  for(let j=0;j<9;j++){
   const X=x+r(-.53,.53),Z=z+r(-.42,.42),a=r(-.23,.23),h=s*r(1.9,3.78)
   const point=t=>[X+a*h*t,y+h*t,Z+.12*t]
   line(point(0),point(1),.034,0x7d9339,'twig')
   for(let i=1;i<=9;i++){
    const [u,v,w]=point(i/9)
    post(u,v,w,.036,.039,0x4a6d35)
    if(i<4)continue
    const dx=r(-.62,.62),dz=r(-.24,.24)
    line([u,v,w],[u+dx,v+.22,w+dz],.014,0x758439,'twig')
    for(let k=0;k<10;k++)put('leaf',u+dx*k/9,v+.19*k/9,w+dz*k/9,.049,r(.15,.32),.02,pick([0x45672e,0x84983a,0x658642,0x94aa51]),[r(-.8,.8),r(-.7,.7),r(-1.4,1.4)],wind)
   }
  }
 }
 function falls(x,z,h,w){
  for(let i=-1;i<=1;i+=2)for(let j=0;j<3;j++)rock(x+i*(w*.52+.25),z+.56-j*.49,r(.31,x===0?.42:.56),h*r(.64,1.19),.62)
  rock(x,z-.54,w*1.18,h+.2,.75)
  const geo=grid(8,30,(u,v)=>[x+(u-.5)*w*(1-.16*Math.sin(v*3)),.05+h*(1-v**1.6),z+.52*Math.sqrt(v)+.12*v])
  geo.setAttribute('uv',new T.Float32BufferAttribute(Array.from({length:279},(_,i)=>[i%9/8,Math.floor(i/9)/30]).flat(),2))
  const mat=new T.ShaderMaterial({uniforms:{t:time},transparent:true,side:T.DoubleSide,depthWrite:false,
   vertexShader:'varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:`varying vec2 st; uniform float t;void main(){
   float f=sin(58.*st.x+cos(11.*st.y-t*3.))+sin(64.*st.x+st.y*17.-t*5.);
   gl_FragColor=vec4(mix(vec3(.45,.83,.8),vec3(.96,1.,.99),.44+f*.15+.3*pow(st.y,6.)),.74+f*.08);}`})
  mesh(geo,mat)
  for(let i=0;i<29;i++)orb(x+r(-w,w)*.63,r(.015,.09),z+r(.46,.9),.12,.065,.11,0xc8f2e3)
  mist(x,.19,z+.88,2.4,.75,0xe9fff9,.78)
 }
 function water(W,D){
  const mat=new T.MeshPhongMaterial({color:0x26abaf,specular:0xe1fffe,shininess:42,transparent:true,opacity:.49,depthWrite:false,reflectivity:.07,envMap:m.scene.environment})
  mat.onBeforeCompile=s=>{
   s.uniforms.t=time
   s.vertexShader='varying vec2 coord;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ncoord=position.xy;')
   s.fragmentShader='uniform float t; varying vec2 coord;\n'+s.fragmentShader.replace('#include <normal_fragment_begin>',`#include <normal_fragment_begin>
    vec2 uvw=coord*vec2(5.,13.);
    float w=sin(uvw.x+sin(uvw.y+t)+t*.46)*sin(uvw.y+sin(uvw.x*1.33-t*.48));
    normal=normalize(normal+vec3(.07*w,.19*w,.06*cos(uvw.y+t)));
    diffuseColor.rgb+=smoothstep(.68,1.,w)*.29;`)
  }
  mesh(new T.PlaneGeometry(W,D),mat).rotation.x=-Math.PI/2
  box(0,-.24,0,W,.04,D,0x1b6470)
  for(let j=0;j<56;j++)put('ring',r(-W*.46,W*.46),-.18,r(-D*.46,D*.46),.14,.19,.15,0x42807b,[-Math.PI/2,0,0])
 }
 function lotus(x,z,s){
  for(let i=0;i<9;i++)put('tile',x+r(-.58,.58)*s,.045+i*.003,z+r(-.38,.38)*s,.2*s,.021,.17*s,pick([0x59904a,0x769d48,0x3c7541]),[0,r(0,5),.08])
  for(let i=0;i<13;i++)put('bud',x+Math.sin(i*2.4)*.115*s,.168,z+Math.cos(i*2.4)*.115*s,.072*s,.13*s,.059*s,i%3?0xffb8aa:paper,[.7,i*2.4,0])
  orb(x,.21,z,.075,.091,.072,gold)
 }
 function koi(x,z,s){
  const group=new T.Group();m.scene.add(group)
  function part(px,py,pz,a,b,c,color){
   const obj=new T.Mesh(new T.SphereGeometry(1,10,7),new T.MeshBasicMaterial({color}))
   obj.position.set(px,py,pz);obj.scale.set(a,b,c);group.add(obj);return obj
  }
  part(0,0,0,.105,.072,.29,0xfff4d5)
  part(0,.033,.134,.091,.057,.108,0xff581d)
  part(.025,.04,-.04,.07,.044,.062,0xf15423)
  const tail=part(0,0,-.31,.09,.031,.123,0xffb576)
  group.scale.setScalar(s)
  motion.push(t=>{
   const a=t*.28+x*4
   group.position.set(x+.53*Math.sin(a),-.065,z+.19*Math.cos(a));group.rotation.y=Math.atan2(.53*Math.cos(a),-.29*Math.sin(a));tail.position.x=Math.sin(t*3)*.048
  })
 }
 function bridge(x,z,w,y,stone=false){
  const C=stone?0xc4b398:oak,n=18
  for(let i=0;i<=n;i++){
   const X=x+w*(i/n-.5),Y=y+.49*Math.sin(i/n*Math.PI)
   box(X,Y,z,w/n+.024,.13,.95,C,[0,0,Math.atan(1.56/w*Math.cos(i/n*Math.PI))])
   for(const q of [-1,1]){
    const Z=z+q*.44
    if(i%3===0){post(X,Y+.3,Z,.049,.61,stone?C:wood);orb(X,Y+.631,Z,.065,.078,.065,gold)}
    if(i<n)for(const v of [-.109,.21,.52])line([X,Y+v,Z],[X+w/n,y+v+.49*Math.sin((i+1)/n*Math.PI),Z],v<0?.105:.04,stone?C:v<0?dark:wood)
   }
  }
 }
 return {water,rock,tuft,bank,tree,bamboo,falls,lotus,koi,bridge}
}
