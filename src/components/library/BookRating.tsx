'use client';
import {useEffect,useRef,useState} from 'react';
import {libraryApi} from '@/lib/library/api';
import type {LibraryDetails} from '@/lib/library/models';
export default function BookRating({entryId,title,details,onSaved}:{entryId:string;title:string;details?:LibraryDetails;onSaved?:(value:LibraryDetails)=>void}){
 const [current,setCurrent]=useState<LibraryDetails|undefined>(details),[busy,setBusy]=useState(false),[error,setError]=useState('');const live=useRef(true);
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 useEffect(()=>{if(details)setCurrent(details);},[details]);
 async function rate(rating:number|null){if(busy)return;setBusy(true);setError('');try{const previous=current||await libraryApi.details(entryId);if(!live.current)return;const next=await libraryApi.updateDetails(entryId,{rating,expectedRevision:previous.revision});if(live.current){setCurrent(next);onSaved?.(next);}}catch(e){if(live.current){const conflict=String(e).includes('CONFLICT');setError(conflict?'评分已在其他设备更新，请核对后重试。':'评分未保存，请登录后重试。');if(conflict){try{const fresh=await libraryApi.details(entryId);if(live.current)setCurrent(fresh);}catch{}}}}finally{if(live.current)setBusy(false);}}
 return <div className="book-rating"><div role="group" aria-label={`给《${title}》评分`} className="book-rating-controls"><span>我的评分</span>{[1,2,3,4,5].map(n=><button key={n} type="button" aria-label={`给《${title}》评 ${n} 星`} aria-pressed={current?.rating===n} disabled={busy} className={(current?.rating||0)>=n?'is-filled':''} onClick={()=>void rate(n)}>★</button>)}{current?.rating!=null&&<button type="button" className="book-rating-clear" disabled={busy} aria-label={`清除《${title}》评分`} onClick={()=>void rate(null)}>清除</button>}</div>{busy&&<small role="status">正在保存评分…</small>}{error&&<small role="alert">{error}</small>}</div>;
}
