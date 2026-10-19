'use client';
import {useEffect,useRef} from 'react';
import type {ReaderTocItem} from '@/lib/reader/types';
function itemsWithState(items:ReaderTocItem[],active:string,onGo:(href:string)=>void):React.ReactNode{
 const contains=(item:ReaderTocItem):boolean=>item.href===active||item.children.some(contains);
 return <ol className="reader-contents">{items.map(item=><li key={item.id||item.href}>{item.children.length?<details open={contains(item)}><summary><span>{item.label}</span></summary><button type="button" aria-current={item.href===active?'location':undefined} onClick={()=>onGo(item.href)}>阅读「{item.label}」</button>{itemsWithState(item.children,active,onGo)}</details>:<button type="button" aria-current={item.href===active?'location':undefined} onClick={()=>onGo(item.href)}>{item.label}</button>}</li>)}</ol>;
}
export default function ReaderContents({items,activeHref,onGo}:{items:ReaderTocItem[];activeHref?:string;onGo:(href:string)=>void}){
 const container=useRef<HTMLDivElement>(null);
 useEffect(()=>{container.current?.querySelector('[aria-current="location"]')?.scrollIntoView({block:'nearest'});},[activeHref]);
 return <div ref={container}>{itemsWithState(items,activeHref||'',onGo)}</div>;
}
