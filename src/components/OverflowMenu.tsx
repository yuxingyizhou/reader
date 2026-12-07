'use client';
import {useEffect,useId,useLayoutEffect,useRef,useState,type ReactNode,type RefObject} from 'react';
import {MoreHorizontal,UserRound} from 'lucide-react';
type Item={label:string;action:()=>void;disabled?:boolean;danger?:boolean;selected?:boolean;compact?:boolean};
export default function OverflowMenu({label,items,account=false,icon,scrollBoundary}:{label:string;items:Item[];account?:boolean;icon?:ReactNode;scrollBoundary?:RefObject<HTMLElement|null>}){
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),id=useId();
 const popover=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const boundary=scrollBoundary?.current,button=trigger.current,menu=popover.current;
  if(!open||!boundary||!button||!menu)return;
  const dialog=boundary.closest('dialog');
  const position=()=>{
   const bounds=boundary.getBoundingClientRect(),anchor=button.getBoundingClientRect();
   const body=dialog?.querySelector('.shelf-dialog-body')?.getBoundingClientRect();
   const top=Math.max(0,bounds.top,body?.top??0),bottom=Math.min(innerHeight,bounds.bottom,body?.bottom??innerHeight);
   const above=anchor.top-top-9,below=bottom-anchor.bottom-9;
   const opensUp=below<menu.scrollHeight&&above>below;
   menu.style.top=opensUp?'auto':'calc(100% + 7px)';
   menu.style.bottom=opensUp?'calc(100% + 7px)':'auto';
   menu.style.maxHeight=Math.max(0,opensUp?above:below)+'px';
   menu.style.overflowY='auto';
  };
  position();
  document.addEventListener('scroll',position,true);
  window.addEventListener('resize',position);
  return()=>{document.removeEventListener('scroll',position,true);window.removeEventListener('resize',position);};
 },[open,scrollBoundary]);
 useEffect(()=>{if(!open)return;const down=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))setOpen(false);};const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();setOpen(false);trigger.current?.focus();}};document.addEventListener('pointerdown',down);document.addEventListener('keydown',key);return()=>{document.removeEventListener('pointerdown',down);document.removeEventListener('keydown',key);};},[open]);
 return <div className="overflow-menu" ref={root}><button ref={trigger} type="button" className="overflow-trigger" aria-label={label} aria-expanded={open} aria-haspopup="menu" aria-controls={open?id:undefined} onClick={()=>setOpen(v=>!v)} onKeyDown={event=>{if(event.key==='ArrowDown'){event.preventDefault();setOpen(true);requestAnimationFrame(()=>Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')||[]).find(button=>button.offsetWidth)?.focus());}}}>{icon||(account?<UserRound size={19}/>:<MoreHorizontal size={22}/>)}</button>{open&&<div ref={popover} id={id} role="menu" aria-label={label} className="overflow-popover" onKeyDown={event=>{if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;event.preventDefault();const buttons=[...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')].filter(button=>button.offsetWidth),index=buttons.indexOf(document.activeElement as HTMLButtonElement),next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next]?.focus();}}>{items.map(item=><button type="button" role="menuitem" key={item.label} disabled={item.disabled} aria-current={item.selected||undefined} className={item.compact?'library-compact-action':item.danger?'menu-danger':''} onClick={()=>{setOpen(false);trigger.current?.focus();item.action();}}>{item.label}</button>)}</div>}</div>;
}
