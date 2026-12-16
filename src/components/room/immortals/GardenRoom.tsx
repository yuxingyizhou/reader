'use client';
import {useEffect,useRef,useState} from 'react';
import {readingStatus,type RoomSceneProps} from '../RoomFallback';
import RoomPoster from '../RoomPoster';
import {mount} from './view';
import {names} from './names';

export default function GardenRoom({capacity,lowPower=false,seats,onSeat,currentUserId}:Partial<RoomSceneProps>&{capacity:number}){
 const host=useRef<HTMLDivElement>(null);
 const activeViewer=useRef<ReturnType<typeof mount>|null>(null);
 const avatar=seats?.find(s=>s.seatNo===1)?.avatar;
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  const el=host.current;
  if(!el||failed)return;
  const lost=()=>setFailed(true);
  try{
   const viewer=mount(el,capacity,lowPower);
   activeViewer.current=viewer;
   const canvas=viewer.renderer.domElement;
   canvas.addEventListener('webglcontextlost',lost);
   return ()=>{activeViewer.current=null;canvas.removeEventListener('webglcontextlost',lost);viewer.dispose()};
  }catch{el.replaceChildren();lost()}
 },[capacity,lowPower,failed]);
 useEffect(()=>{activeViewer.current?.setReader(avatar)},[avatar,capacity,lowPower,failed]);
 return <div style={{display:'flex',height:'100%',flexDirection:'column',gap:6}}>
  <div ref={host} style={{minHeight:0,flex:1,overflow:'hidden',borderRadius:16}} role="img" aria-label={names[capacity as keyof typeof names]+'，拖动旋转，滚轮或双指缩放'}>
   {failed&&<RoomPoster garden capacity={capacity} loading="eager"/>}
  </div>
  {seats&&onSeat&&<div role="group" aria-label="书房座位" style={{display:'flex',gap:6,overflowX:'auto',flexShrink:0}}>
   {Array.from({length:capacity},(_,i)=>{
    const no=i+1,s=seats.find(item=>item.seatNo===no);
    return <button key={no} className="button secondary" disabled={!!s} style={{flex:'1 0 auto',whiteSpace:'nowrap'}} data-seat-number={no} data-occupied={!!s} data-current-reader={!!s&&s.userId===currentUserId} onClick={()=>onSeat(no)}>
     {no} 号 · {s?(s.userId===currentUserId?'我':s.nickname)+' · '+readingStatus[s.state]:'空位'}
    </button>
   })}
  </div>}
 </div>;
}
