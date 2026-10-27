'use client';
import {useEffect,useRef,useState,type PointerEvent} from 'react';
import {BookOpen} from 'lucide-react';
import {safeCoverUrl} from '@/lib/bookshelf/urls';
import {openLibraryCoverUrl,type OpenLibraryFields} from '@/lib/bookshelf/open-library';
import type {ShelfItem} from '@/lib/bookshelf/types';
export const statusLabel={want:'想读',reading:'在读',read:'已读'};
export function Cover({item,size='L'}:{item:Pick<ShelfItem,'title'|'author'|'coverUrl'>&Partial<Pick<ShelfItem,'status'>>&OpenLibraryFields;size?:'M'|'L'}){
 const [failed,setFailed]=useState(false),url=openLibraryCoverUrl(item,size)||safeCoverUrl(item.coverUrl);
 const cover=useRef<HTMLDivElement>(null),frame=useRef<number|null>(null);
 function reset(){
  if(frame.current!==null){cancelAnimationFrame(frame.current);frame.current=null;}
  for(const name of ['--cover-rx','--cover-ry','--cover-sheen'])cover.current?.style.removeProperty(name);
 }
 function tilt(event:PointerEvent<HTMLDivElement>){
  if(event.pointerType!=='mouse'||!matchMedia('(hover: hover) and (pointer: fine)').matches){reset();return;}
  const stage=event.currentTarget,x=event.clientX,y=event.clientY;
  if(frame.current!==null)cancelAnimationFrame(frame.current);
  frame.current=requestAnimationFrame(()=>{
   frame.current=null;const node=cover.current;if(!node)return;
   // Use the stationary stage so the transformed cover never feeds back into pointer geometry.
   const box=stage.getBoundingClientRect();if(!box.width||!box.height)return;
   const dx=Math.max(-.5,Math.min(.5,(x-box.left)/box.width-.5)),dy=Math.max(-.5,Math.min(.5,(y-box.top)/box.height-.5));
   node.style.setProperty('--cover-ry',`${dx*6}deg`);node.style.setProperty('--cover-rx',`${-dy*4}deg`);node.style.setProperty('--cover-sheen',`${30+dx*50}%`);
  });
 }
 useEffect(()=>setFailed(false),[url]);
 useEffect(()=>()=>{if(frame.current!==null)cancelAnimationFrame(frame.current);},[]);
 return <div className="book-cover-stage" onPointerMove={tilt} onPointerLeave={reset} onPointerCancel={reset}><div className="book-cover" ref={cover}>{url&&!failed?<img src={url} alt={`${item.title} 封面`} loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:<div className="text-cover"><span>朝生暮死藏书</span><strong>{item.title}</strong><small>{item.author}</small></div>}{item.status==='reading'&&<span className="book-reading-badge"><BookOpen size={11} strokeWidth={1.7} aria-hidden="true"/><span>在读</span></span>}</div></div>;
}
export default function BookCard({item,onOpen}:{item:ShelfItem;onOpen:()=>void}){
 return <button className="shelf-book" onClick={onOpen} aria-label={`查看 ${item.title}`} data-entry-id={item.id}><Cover item={item} size="M"/><div className="book-caption"><strong title={item.title}>{item.title}</strong><small title={item.author}>{item.author}</small>{item.status!=='reading'&&<span className={`shelf-status ${item.status}`}>{statusLabel[item.status]}</span>}{item.amberCreatedAt&&<span className="amber-marker" title="累计五小时（本站与微信读书取较大值）">✦ 琥珀</span>}</div></button>;
}
