'use client';

import {useEffect,useMemo,useState} from 'react';
import * as THREE from 'three';
import type {Seat} from '../../lib/types';
import {windBell,Model,ModelMeshes,useFinishes,makeTexture,clothGeometry,addShelf,append,plant,arch,GroundContact,TexturedRug,SoloArmchair,PlushReader,UpholsteryNap} from './SoloSunroom';
import type {Vec,Parts,Materials} from './SoloSunroom';

type Kind='armchair'|'sofa'|'wood'|'beanbag'|'rattan';
export type SharedLocation={seatNo:number;position:Vec;rotation:number;kind:Kind;scale:number;labelHeight:number;readerOffset?:number;readerX?:number};
// This is the only seat map: both the rendered furniture and DOM controls use it.
export const duoSeats:SharedLocation[]=[
 {seatNo:1,position:[-1.55,0,-0.45],rotation:0.48,kind:'armchair',scale:1.18,labelHeight:2.7},
 {seatNo:2,position:[1.25,0,-0.45],rotation:-0.38,kind:'armchair',scale:1.18,labelHeight:2.7},
];
export const groupSeats:SharedLocation[]=[
 {seatNo:1,position:[-2.55,0,-0.5],rotation:0.28,kind:'sofa',scale:1,labelHeight:2.45,readerX:.40},
 {seatNo:2,position:[-0.35,0,-2.0],rotation:0.42,kind:'armchair',scale:1.05,labelHeight:2.5},
 {seatNo:3,position:[1.35,0,-2.7],rotation:Math.PI,kind:'wood',scale:1,labelHeight:2.45},
 {seatNo:4,position:[3.05,0,-2.15],rotation:Math.PI*0.70,kind:'wood',scale:1,labelHeight:2.45},
 {seatNo:5,position:[-1.95,0,2.20],rotation:0.4,kind:'beanbag',scale:1.12,labelHeight:2.1,readerOffset:-0.24},
 {seatNo:6,position:[2.25,0,1.45],rotation:-0.25,kind:'rattan',scale:1.08,labelHeight:2.5},
];

const wood='#b58a62',cream='#e6d9bd',sage='#8c987a',books=['#9b9f7c','#bd936b','#e6d7b6','#7b8b73'];
function stacks(m:Model,p:Vec,count=3){for(let i=0;i<count;i++){
 m.box([0.60,0.077,0.43],[p[0]+i*0.025,p[1]+i*0.085,p[2]],books[i%4],'matte',0.012,[0,i%2?0.10:-0.05,0]);
 m.box([0.55,0.048,0.435],[p[0]+i*0.025,p[1]+i*0.085,p[2]],'#eee0c3','matte',0);
}}
function mug(m:Model,p:Vec){m.cylinder(p,0.105,0.19,'#eee2c9','matte',0.115);m.cylinder([p[0],p[1]+0.098,p[2]],0.089,0.004,'#826048','matte');m.add(new THREE.TorusGeometry(0.065,0.017,10,20),'#eee2c9','matte',[p[0]+0.13,p[1],p[2]]);m.cylinder([p[0],p[1]-0.10,p[2]],0.15,0.018,'#c5ae84');}
function sideTable(m:Model,p:Vec){m.cylinder([p[0],0.78,p[2]],0.41,0.10,wood);for(const a of [0,2.1,4.2])m.cylinder([p[0]+Math.cos(a)*0.24,0.37,p[2]+Math.sin(a)*0.24],0.045,0.73,wood);mug(m,[p[0]+0.09,0.93,p[2]+0.05]);plant(m,[p[0]-0.17,0.85,p[2]-0.07],0.34);}
function cabinet(m:Model,p:Vec,width=1.0){m.box([width,0.9,0.73],[p[0],0.48,p[2]],wood,'wood',0.045);for(const side of [-1,1]){m.box([width/2-0.05,0.76,0.03],[p[0]+side*width/4,0.47,p[2]+0.382],'#b78e63');m.ball([p[0]+side*0.10,0.54,p[2]+0.41],[0.035,0.035,0.03],'#856544');}m.box([width+0.07,0.08,0.80],[p[0],0.96,p[2]],'#c19b70');}
function lamp(m:Model,p:Vec,standing=false){const base=standing?.06:p[1]-.37;m.cylinder([p[0],base,p[2]],standing?.24:.16,.065,'#ad8757');m.cylinder([p[0],(base+p[1]-.03)/2,p[2]],.035,p[1]-.03-base,'#b28d5c');}
function ceramic(m:Model,p:Vec,rabbit=false){m.ball(p,[.11,.16,.10],'#eee2c8');m.ball([p[0],p[1]+.18,p[2]],[.105,.10,.095],'#eee2c8');for(const side of [-1,1]){m.ball([p[0]+side*.062,p[1]+(rabbit?.36:.28),p[2]],[.034,rabbit?.12:.06,.032],'#eee2c8');m.ball([p[0]+side*.04,p[1]+.18,p[2]+.09],[.008,.010,.004],'#8d7157');}}
function print(m:Model,p:Vec,scale=1,left=false){const local=new Model();local.box([0.60*scale,0.76*scale,0.075],[0,0,0],wood);local.box([0.48*scale,0.63*scale,0.015],[0,0,0.047],'#eee2c6','matte');for(let i=0;i<5;i++)local.ball([(i%2?1:-1)*0.05*scale,(-0.22+i*0.10)*scale,0.065],[0.09*scale,0.032*scale,0.004],'#8c9b70','matte',[0,0,i%2?-0.45:0.45]);append(m,local.build(),p,[0,left?Math.PI/2:0,0]);}
function house(m:Model,p:Vec){m.box([0.36,0.39,0.36],p,'#caa47a');for(const side of [-1,1])m.box([0.30,0.045,0.48],[p[0]+side*0.10,p[1]+0.24,p[2]],'#ac7d50','wood',0.012,[0,0,side*0.65]);for(const x of [-0.09,0.09])m.box([0.065,0.075,0.01],[p[0]+x,p[1]+0.04,p[2]+0.19],'#826547','matte',0);}
function footstool(m:Model,p:Vec,green=false){m.ball(p,[0.59,0.35,0.55],green?sage:cream,'fabric');for(let i=0;i<32;i++)for(const side of [-1,1]){
 const points:Vec[]=[];for(let j=0;j<=40;j++){const t=0.1+j/40*2.48,a=i*Math.PI*2/32+side*0.021+Math.sin(t*22+side*Math.PI/2)*0.015;points.push([p[0]+Math.cos(a)*0.60*Math.sin(t),p[1]+Math.cos(t)*0.36,p[2]+Math.sin(a)*0.56*Math.sin(t)]);}m.tube(points,0.013,green?'#a0aa8c':'#e8dbc1','fabric',96);
}}

function environment(group:boolean){
 const m=new Model(),w=group?9.2:7.8,d=group?8.2:7.0,h=group?4.75:4.35,back=-d/2,cx=group?1.75:1.40,r=group?1.46:1.24,bottom=group?1.70:1.30,spring=group?3.03:2.65;
 m.box([w+0.16,0.44,d+0.16],[0,-0.25,0],'#a17a53','wood',0.08);
 for(let col=0;col<18;col++)for(let row=0;row<5;row++)m.box([w/18-0.01,0.065,d/5-0.015],[-w/2+(col+0.5)*w/18,-0.025,back+(row+0.5)*d/5],['#bf9569','#c69f74','#b58b60'][(col+row)%3],'wood',0);
 m.box([0.18,h,d+0.1],[-w/2,h/2-0.03,0],'#e3d4b9','matte',0.075);
 const wall=new THREE.Shape();wall.moveTo(-w/2,0);wall.lineTo(w/2,0);wall.lineTo(w/2,h);wall.lineTo(-w/2,h);wall.closePath();wall.holes.push(new THREE.Path(arch(r,bottom,spring,cx).getPoints(24)));
 m.add(new THREE.ExtrudeGeometry(wall,{depth:0.16,bevelEnabled:true,bevelSize:0.04,bevelThickness:0.025,bevelSegments:2,curveSegments:24}),'#eddfc6','matte',[0,0,back-0.02]);
 const frame=arch(r,bottom-0.01,spring,cx);frame.holes.push(new THREE.Path(arch(r-0.13,bottom+0.12,spring,cx).getPoints(24)));m.add(new THREE.ExtrudeGeometry(frame,{depth:0.13,bevelEnabled:true,bevelSize:0.025,bevelThickness:0.025,bevelSegments:2,curveSegments:24}),wood,'wood',[0,0,back+0.15]);
 for(const x of [-0.48,0.48])m.box([0.075,spring-bottom+0.90,0.09],[cx+x,(spring+bottom+0.82)/2,back+0.30],wood);
 m.box([r*1.91,0.075,0.09],[cx,spring,back+0.30],wood);
 m.box([r*2+0.25,0.11,0.42],[cx,bottom-0.07,back+0.20],wood);
 m.box([w,0.13,0.10],[0,0.08,back+0.13],'#c5a47a');m.box([0.10,0.13,d],[-w/2+0.12,0.08,0],'#c5a47a');
 const shelfX=-w/2+0.42,shelfZ=group?-1.2:-0.9,shelfH=group?4.05:3.65,shelfW=group?5.45:4.25;
 addShelf(m,[shelfX,0,shelfZ],shelfW,shelfH,Math.PI/2,5);
 // A centre divider makes the long case read as adjoining furniture.
 m.box([0.64,shelfH,0.11],[shelfX,shelfH/2,shelfZ],wood);
 for(const z of [shelfZ-shelfW*.33,shelfZ+shelfW*.33])plant(m,[shelfX,shelfH+0.08,z],0.9,true);
 house(m,[shelfX+0.05,shelfH+0.29,shelfZ-0.25]);if(group)house(m,[shelfX+0.05,shelfH+0.29,shelfZ+0.35]);
 m.ball([shelfX+0.31,1.73,shelfZ+0.70],[0.22,0.22,0.22],'#7e998b');m.cylinder([shelfX+0.31,1.46,shelfZ+0.70],0.13,0.06,'#b29262');
 for(let i=0;i<7;i++)m.ball([shelfX+0.50,1.73+Math.sin(i*1.7)*0.14,shelfZ+0.70+Math.cos(i*1.7)*0.12],[0.02,0.05,0.07],'#c8b382');
 print(m,[shelfX+0.33,2.65,shelfZ-1.0],0.65,true);
 addShelf(m,[w/2-0.48,0,back+0.48],0.80,group?3.20:2.95,0,4);plant(m,[w/2-0.48,group?3.28:3.03,back+0.47],0.7,true);plant(m,[w/2-0.63,0,group?0.15:-1.45],1.6);
 if(group){
  // Window desk is two real seats, not a decorative bench with phantom occupants.
  m.box([3.55,0.15,0.83],[1.85,1.46,back+0.65],wood);for(const x of [0.18,3.48])m.box([0.14,1.38,0.62],[x,0.69,back+0.66],wood);
  plant(m,[0.35,1.55,back+0.64],0.50);plant(m,[3.2,1.55,back+0.65],0.5);stacks(m,[2.15,1.60,back+0.57],2);
  // Leaning library ladder, with separate rungs and softly rounded rails.
  const ladder=new Model();for(const side of [-1,1])ladder.box([0.085,3.20,0.105],[side*0.30,1.6,0],wood);for(let i=0;i<8;i++)ladder.box([0.60,0.095,0.20],[0,0.25+i*0.36,0],wood);append(m,ladder.build(),[-3.20,0.08,-2.58],[-0.16,Math.PI/2,0]);
 }else addShelf(m,[cx,0,back+0.51],2.72,1.12,0,1);
 const bench=group?1.55:1.28;
 plant(m,[cx+0.68,bench,back+0.5],0.5);stacks(m,[cx+0.54,bench+0.08,back+0.85]);print(m,[cx+.17,bench+0.31,back+0.69],0.58);
 if(!group){ceramic(m,[cx-.24,bench+.15,back+.57]);ceramic(m,[w/2-.48,1.2,back+.79],true);}
 m.ball([cx-0.75,bench+0.17,back+0.55],[0.16,0.20,0.15],'#aba981');
 for(let i=0;i<12;i++){const a=i*2.4,x=cx-0.75+Math.cos(a)*0.17,z=back+0.55+Math.sin(a)*0.17,y=bench+0.63+i%4*0.05;m.tube([[cx-0.75,bench+0.31,back+0.55],[x,y,z]],0.006,'#8c9869');m.ball([x,y,z],[0.033,0.027,0.033],'#f0e7cd');}
 print(m,[-1.75,3.15,back+0.15],1.02);print(m,[-1.10,2.22,back+0.15],0.66);
 print(m,[-w/2+0.15,2.35,d/2-1.10],0.95,true);plant(m,[-w/2+0.22,2.95,d/2-0.75],0.43,true);
 cabinet(m,[-w/2+0.67,0,group?2.45:2.20],group?1.55:1.20);plant(m,[-w/2+0.69,1.03,group?2.16:2.3],0.58);
 const lamps:Vec[]=[[ -w/2+0.82,1.62,group?2.70:1.98]];if(group)lamps.push([-1.28,2.02,back+.92]);
 if(group){cabinet(m,[-2.65,0,3.33],1.30);stacks(m,[-2.85,1.07,3.3]);plant(m,[-3.09,1.04,3.05],0.62);lamps.push([-2.30,1.62,3.25],[3.32,2.04,back+0.95]);}
 lamps.forEach((p,i)=>lamp(m,p,group&&i===1));
 // Soft green wall lamp and the handwritten pinboard below it.
 if(!group){const x=cx+r+.18;m.tube([[x,3.14,back+.17],[x,3.4,back+.20],[x,3.4,back+.72],[x,3.18,back+.76]],.025,'#8c7752');m.cylinder([x,3.06,back+.76],.20,.26,sage,'matte',.07);m.ball([x,2.92,back+.76],[.10,.08,.10],'#ffe3ab');print(m,[-w/2+.15,1.5,d/2-1.1],.66,true);}
 if(group){m.box([2.25,0.16,1.18],[0,0.75,0.25],wood,'wood',0.14);for(const x of [-0.83,0.83])for(const z of [-0.13,0.64])m.box([0.16,0.67,0.16],[x,0.35,z],wood);stacks(m,[-0.50,0.88,0.25]);plant(m,[0.48,0.86,0.22],0.55);mug(m,[0.73,0.96,0.56]);footstool(m,[0.67,0.37,1.62],true);sideTable(m,[-0.57,0,2.9]);sideTable(m,[3.50,0,1.6]);}
 else{m.cylinder([0,0.74,1.22],0.83,0.15,wood);for(const a of [0,2.1,4.2])m.cylinder([Math.cos(a)*0.55,0.35,1.22+Math.sin(a)*0.55],0.065,0.66,wood);stacks(m,[-0.24,0.88,1.35]);plant(m,[0.25,0.84,1.05],0.55);mug(m,[0.52,0.98,1.38]);sideTable(m,[0.0,0,-1.1]);footstool(m,[1.75,0.37,1.96]);}
 m.box([1.65,0.14,0.53],[0,-0.22,d/2+0.16],wood,'wood',0.03);m.box([1.47,0.06,0.57],[0,-0.11,d/2+0.13],cream,'fabric',0.025);for(const x of [-0.98,0.98])m.box([0.15,0.15,0.70],[x,-0.13,d/2+0.08],wood);
 // A bound edge and fringe surround the expanded thick checker rug.
 const rw=group?6.5:5.2,rd=group?5.47:4.38,rz=group?0.55:0.80;
 for(const z of [rz-rd/2,rz+rd/2])m.tube([[-rw/2,0.063,z],[0,0.063,z],[rw/2,0.063,z]],0.027,cream,'fabric');
 for(const x of [-rw/2,rw/2])m.tube([[x,0.063,rz-rd/2],[x,0.063,rz+rd/2]],0.027,cream,'fabric');
 for(let i=0;i<80;i++)for(const side of [-1,1])m.tube([[-rw/2+i*rw/80,0.05,rz+side*rd/2],[-rw/2+i*rw/80,0.045,rz+side*(rd/2+0.09)]],0.011,cream,'fabric');
 windBell(m,cx,spring+r-.05,back+.29);
 return {parts:m.build(),lamps,window:{back,cx,r,bottom,spring}};
}

function furniture(kind:Kind):Parts {
 const m=new Model();
 if(kind==='sofa'){
  for(const x of [-0.93,0.93])for(const z of [-0.38,0.38])m.cylinder([x,0.16,z],0.065,0.30,wood);
  m.cushion([2.45,0.42,1.27],[0,0.48,0],sage);m.cushion([2.5,1.38,0.53],[0,1.10,-0.43],sage,[-0.12,0,0]);
  for(const x of [-0.54,0.54]){m.cushion([1.02,0.31,1.02],[x,0.74,0.09],'#a0aa8b');m.cushion([1.05,0.90,0.31],[x,1.15,-0.17],'#99a485',[-0.12,0,0]);}
  for(const x of [-1.20,1.20])m.cushion([0.44,0.66,1.24],[x,0.80,0.03],'#8d9b7b');
  m.cushion([0.50,0.56,0.20],[-0.73,1.20,0.0],'#d5bc92',[-0.1,0,0.15]);for(let i=0;i<6;i++){m.box([0.48,0.01,0.008],[-0.73,1.0+i*0.07,0.116],'#efe0bb','fabric',0);m.box([0.01,0.48,0.008],[-0.93+i*0.075,1.22,0.117],'#efe0bb','fabric',0);}
 }else if(kind==='beanbag'){
  m.ball([0,0.43,0.04],[0.81,0.40,0.75],cream,'fabric');m.ball([0,0.87,-0.44],[0.73,0.43,0.25],cream,'fabric',[-0.24,0,0]);m.ball([0,0.54,0.08],[0.49,0.12,0.47],'#efe2cb','fabric');
  for(let i=0;i<18;i++){const a=i*Math.PI*2/18;m.tube([[Math.cos(a)*0.50,0.73,Math.sin(a)*0.50],[Math.cos(a)*0.81,0.43,Math.sin(a)*0.74],[Math.cos(a)*0.55,0.15,Math.sin(a)*0.54]],0.009,'#cbbc9f','fabric');}
 }else{
  for(const x of [-0.43,0.43])for(const z of [-0.35,0.35])m.cylinder([x,0.37,z],0.058,0.74,wood);
  m.box([0.98,0.12,0.96],[0,0.70,0],wood,'wood',0.06);m.cushion([0.87,0.20,0.82],[0,0.80,0.01],kind==='rattan'?'#cdb693':sage);
  for(const x of [-0.43,0.43])m.cylinder([x,1.1,-0.36],0.065,1.22,wood);
  if(kind==='wood'){
   m.box([0.98,0.16,0.12],[0,1.58,-0.36],wood,'wood',0.07);for(let i=0;i<5;i++)m.cylinder([-0.32+i*.16,1.19,-0.36],0.027,0.63,wood);
   m.box([0.94,0.12,0.12],[0,0.99,-0.36],wood);
  }else{
   m.cushion([0.84,0.75,0.16],[0,1.20,-0.35],'#dac6a5',[-0.1,0,0]);
   for(const side of [-1,1]){m.tube([[side*.48,0.68,.44],[side*.55,1.10,.43],[side*.54,1.16,-.28],[side*.43,1.53,-.40]],0.055,'#c29a6c','wood');for(let i=0;i<15;i++){const z=-.32+i*.05;m.tube([[side*.50,.77,z],[side*.55,1.11,z]],.012,'#cdb08a','wood');}}
   for(let i=0;i<17;i++)m.tube([[-.48,.98+i*.034,-.42],[0,1.0+i*.034,-.49],[.48,.98+i*.034,-.42]],.018,'#c9a77a','wood');
  }
 }
 return m.build();
}

function SofaThrow({materials}:{materials:Materials}){
 const cloth=useMemo(()=>clothGeometry(true),[]),map=useMemo(()=>makeTexture('plaid'),[]),fringe=useMemo(()=>{const m=new Model(),p=cloth.attributes.position,uv=cloth.attributes.uv;for(let i=0;i<p.count;i++){if(uv.getX(i)>0.001)continue;const x=p.getX(i),y=p.getY(i),z=p.getZ(i);m.tube([[x,y,z],[x-.01,y-.07,z-.01],[x-.02,y-.13,z]],.009,'#dfbd91','fabric');}return m.build();},[cloth]);
 useEffect(()=>()=>{cloth.dispose();map.dispose();Object.values(fringe).forEach(g=>g?.dispose());},[cloth,map,fringe]);
 return <group position={[-.55,0,0]}><mesh geometry={cloth} castShadow receiveShadow><meshStandardMaterial map={map} bumpMap={map} bumpScale={.035} roughness={1} side={THREE.DoubleSide}/></mesh><ModelMeshes parts={fringe} materials={materials}/></group>;
}

function SharedChair({location,seat,materials,onSeat,currentUserId,lowPower,currentUserBookTint}: {location:SharedLocation;seat?:Seat;materials:Materials;onSeat:(n:number)=>void;currentUserId?:string;lowPower:boolean;currentUserBookTint?:string}){
 const parts=useMemo(()=>furniture(location.kind),[location.kind]),[hover,setHover]=useState(false),mine=!!seat&&seat.userId===currentUserId;
 useEffect(()=>()=>Object.values(parts).forEach(g=>g?.dispose()),[parts]);
 return <group name={`seat-${location.seatNo}`} position={location.position} rotation={[0,location.rotation,0]} scale={location.scale}>
  <mesh visible={false} position={[0,location.kind==='beanbag'?.65:.9,0]} onPointerOver={e=>{e.stopPropagation();if(!seat)setHover(true);}} onPointerOut={()=>setHover(false)} onClick={e=>{e.stopPropagation();if(!seat&&e.delta<4)onSeat(location.seatNo);}}><boxGeometry args={location.kind==='sofa'?[2.7,1.85,1.5]:location.kind==='beanbag'?[1.8,1.3,1.6]:[1.15,1.85,1.2]}/><meshBasicMaterial/></mesh>
  <ModelMeshes parts={parts} materials={materials}/>{parts.fabric&&<UpholsteryNap surface={parts.fabric}/>}
  {location.kind==='sofa'&&<SofaThrow materials={materials}/>}
  <mesh position={[0,0.025,0]} rotation={[-Math.PI/2,0,0]}><ringGeometry args={[.79,.83,48]}/><meshBasicMaterial color={mine?'#69865f':'#a6b394'} transparent opacity={mine ? .46 : hover ? .44 : 0} depthWrite={false}/></mesh>
  {seat?<group position={[location.readerX||0,location.readerOffset||0,0]}><PlushReader seat={seat} materials={materials} lowPower={lowPower} tint={mine?currentUserBookTint:undefined}/></group>:<mesh position={[location.readerX||0,location.kind==='beanbag'?.68:.925,.19]} rotation={[0,.12,0]}><boxGeometry args={[.33,.055,.42]}/><meshStandardMaterial color="#aa8f6b" roughness={1}/></mesh>}
 </group>;
}

export function SharedSunroom({capacity,seats,onSeat,currentUserId,lowPower,currentUserBookTint}:{capacity:2|6;seats:Seat[];onSeat:(n:number)=>void;currentUserId?:string;lowPower:boolean;currentUserBookTint?:string}){
 const group=capacity===6,materials=useFinishes(),room=useMemo(()=>environment(group),[group]),map=useMemo(()=>makeTexture('view'),[]);
 const view=useMemo(()=>{const {r,bottom,spring,cx}=room.window,g=new THREE.ShapeGeometry(arch(r-.01,bottom,spring,cx),24),uv=g.getAttribute('uv');for(let i=0;i<uv.count;i++)uv.setXY(i,(uv.getX(i)-cx+r)/(2*r),(uv.getY(i)-bottom)/(spring+r-bottom));return g;},[room]);
 useEffect(()=>()=>{Object.values(room.parts).forEach(g=>g?.dispose());},[room]);useEffect(()=>()=>map.dispose(),[map]);useEffect(()=>()=>view.dispose(),[view]);
 const locations=group?groupSeats:duoSeats;
 return <group name={group?'room-v2-group_01':'room-v2-duo_01'}>
  <group scale={group?1.32:1.15}><GroundContact/></group><ModelMeshes parts={room.parts} materials={materials}/>
  <mesh geometry={view} position={[0,0,room.window.back-.04]}><meshBasicMaterial map={map} toneMapped={false}/></mesh>
  <group position={group?[-.075,0,-.8]:[-.06,0,-.28]} scale={group?[1.5,1,1.5]:[1.2,1,1.2]}><TexturedRug/></group>
  {locations.map(location=>location.kind==='armchair'?<SoloArmchair key={location.seatNo} location={location} scale={location.scale} cream={!group&&location.seatNo===2} seat={seats.find(s=>s.seatNo===location.seatNo)} materials={materials} onSeat={onSeat} currentUserId={currentUserId} lowPower={lowPower} currentUserBookTint={currentUserBookTint}/>:<SharedChair key={location.seatNo} location={location} seat={seats.find(s=>s.seatNo===location.seatNo)} materials={materials} onSeat={onSeat} currentUserId={currentUserId} lowPower={lowPower} currentUserBookTint={currentUserBookTint}/>)}
  {room.lamps.map((p,i)=><group key={i}><mesh position={p} scale={[.30,.23,.30]}><sphereGeometry args={[1,24,16,0,Math.PI*2,0,Math.PI/2]}/><meshStandardMaterial color="#ffe2a1" emissive="#ffcd83" emissiveIntensity={.65} roughness={.8}/></mesh><pointLight position={[p[0],p[1]-.04,p[2]+.08]} color="#ffcd86" intensity={2.5} distance={3.6} decay={2}/></group>)}
  <mesh position={[1.6,.018,group?-2.0:-1.3]} rotation={[-Math.PI/2,0,-.4]}><planeGeometry args={[2.3,2.6]}/><meshBasicMaterial color="#ffe4a0" transparent opacity={.12} depthWrite={false}/></mesh>
 </group>;
}
