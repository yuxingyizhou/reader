'use client';
import {useEffect,useRef,useState} from 'react';
import type {EpubEngine} from '@/lib/reader/epub-engine';
import type {ReaderSearchResult} from '@/lib/reader/types';
export default function ReaderSearch({engine,onGo}:{engine:EpubEngine;onGo:(cfi:string)=>void}){
 const [query,setQuery]=useState(''),[results,setResults]=useState<ReaderSearchResult[]>([]),[searching,setSearching]=useState(false),[status,setStatus]=useState('输入关键词，在这本书中查找。');
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>{pending.current?.abort();},[engine]);
 const cancel=()=>{pending.current?.abort();setSearching(false);setStatus('已取消搜索。');};
 async function search(){const text=query.trim();if(!text)return;pending.current?.abort();const request=new AbortController();pending.current=request;setSearching(true);setResults([]);setStatus('正在搜索…');try{const found=await engine.search(text,{signal:request.signal,onProgress:(done,total)=>{if(!request.signal.aborted)setStatus(`正在搜索 ${done} / ${total} 个章节`);}});if(request.signal.aborted)return;setResults(found);setStatus(found.length?`找到 ${found.length} 处${found.length>=200?'，先显示前 200 处':''}`:'没有找到，试试更短的关键词。');}catch{if(!request.signal.aborted)setStatus('搜索暂时未完成，请重试。');}finally{if(pending.current===request)setSearching(false);}}
 return <><form className="reader-search-form" onSubmit={event=>{event.preventDefault();void search();}}><label className="reader-sr-only" htmlFor="reader-search-query">搜索书中内容</label><input id="reader-search-query" value={query} maxLength={120} onChange={event=>setQuery(event.target.value)} placeholder="搜索书中内容" autoFocus/><button type="submit" disabled={!query.trim()||searching}>开始搜索</button>{searching&&<button type="button" onClick={cancel}>取消搜索</button>}</form><p className="reader-panel-hint" role="status">{status}</p><ol className="reader-search-results">{results.map((result,index)=><li key={result.cfi+':'+index}><button type="button" onClick={()=>onGo(result.cfi)}><strong>{result.sectionLabel}</strong><span>{result.excerpt}</span></button></li>)}</ol></>;
}
