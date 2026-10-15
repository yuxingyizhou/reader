'use client';
import {useEffect,useRef,useState} from 'react';
import {musicApi,musicError} from '@/lib/music/api';
import {identityVersion} from '@/lib/auth-client';
import type {TrackPage} from '@/lib/music/types';
import TrackList from './TrackList';
export default function SearchView(){const [query,setQuery]=useState(''),[submitted,setSubmitted]=useState(''),[result,setResult]=useState<TrackPage|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),request=useRef<AbortController|null>(null);useEffect(()=>()=>request.current?.abort(),[]);
 async function search(term:string,page=1){const q=term.trim();if(!q)return;request.current?.abort();const controller=request.current=new AbortController(),v=identityVersion();setBusy(true);setError('');setResult(null);setSubmitted(q);try{const r=await musicApi.search(q,page,controller.signal);if(!controller.signal.aborted&&v===identityVersion())setResult(r);}catch(e){if(!controller.signal.aborted&&v===identityVersion())setError(musicError(e));}finally{if(!controller.signal.aborted&&v===identityVersion())setBusy(false);}}
 return <section><form className="music-search" onSubmit={e=>{e.preventDefault();void search(query);}}><input aria-label="搜索音乐" placeholder="歌名、歌手或专辑" maxLength={100} required value={query} onChange={e=>setQuery(e.target.value)}/><button disabled={busy||!query.trim()}>{busy?'搜索中…':'搜索'}</button></form>{error&&<p role="alert">{error}</p>}{result&&<><TrackList items={result.items}/>{!result.items.length&&<p>没有找到歌曲。</p>}<div className="music-pagination"><button disabled={busy||result.page<=1} onClick={()=>void search(submitted,result.page-1)}>上一页</button><span>第 {result.page} 页</span><button disabled={busy||!result.hasMore} onClick={()=>void search(submitted,result.page+1)}>下一页</button></div></>}</section>;
}
