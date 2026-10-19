'use client';
import type {ReaderTocItem} from '@/lib/reader/types';
export default function ReaderContents({items,onGo}:{items:ReaderTocItem[];onGo:(href:string)=>void}){return <ol className="reader-contents">{items.map(item=><li key={item.id||item.href}><button type="button" onClick={()=>onGo(item.href)}>{item.label}</button>{item.children.length>0&&<ReaderContents items={item.children} onGo={onGo}/>}</li>)}</ol>;}
