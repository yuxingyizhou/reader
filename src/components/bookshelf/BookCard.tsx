'use client';
import {useEffect,useState} from 'react';
import {safeCoverUrl} from '@/lib/bookshelf/urls';
import type {ShelfItem} from '@/lib/bookshelf/types';
export const statusLabel={want:'想读',reading:'在读',read:'已读'};
export function Cover({item}:{item:Pick<ShelfItem,'title'|'author'|'coverUrl'>}){
 const [failed,setFailed]=useState(false),url=safeCoverUrl(item.coverUrl);
 useEffect(()=>setFailed(false),[url]);
 return <div className="book-cover">{url&&!failed?<img src={url} alt={`${item.title} 封面`} loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:<div className="text-cover"><span>纸间藏书</span><strong>{item.title}</strong><small>{item.author}</small></div>}</div>;
}
export default function BookCard({item,onOpen}:{item:ShelfItem;onOpen:()=>void}){
 return <button className="shelf-book" onClick={onOpen} aria-label={`查看 ${item.title}`} data-entry-id={item.id}><Cover item={item}/><div className="book-caption"><strong title={item.title}>{item.title}</strong><small title={item.author}>{item.author}</small><span className={`shelf-status ${item.status}`}>{statusLabel[item.status]}</span>{item.amberCreatedAt&&<span className="amber-marker" title="本站累计五小时">✦ 琥珀</span>}</div></button>;
}
