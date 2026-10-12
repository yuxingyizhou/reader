'use client';
import {useEffect,useRef,useState} from 'react';
import {shelfApi} from '@/lib/bookshelf/api';
import {validIsbn} from '@/lib/bookshelf/normalize';
import {isbnLookupError,type OpenLibraryResult} from '@/lib/bookshelf/open-library';
import {Cover} from './BookCard';
type Found=Extract<OpenLibraryResult,{found:true}>;
export default function IsbnLookup({isbn,disabled=false,identityLocked=false,onApply}:{isbn:string;disabled?:boolean;identityLocked?:boolean;onApply:(result:Found)=>void}){
 const [result,setResult]=useState<OpenLibraryResult|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const request=useRef<AbortController|null>(null),latest=useRef('');latest.current=isbn.replace(/[\s-]/g,'').toUpperCase();
 useEffect(()=>{request.current?.abort();setResult(null);setError('');setBusy(false);return()=>request.current?.abort();},[isbn]);
 async function lookup(){if(busy||disabled)return;const input=latest.current;if(!validIsbn(input)){setError(isbnLookupError(new Error('INVALID_ISBN')));return;}
  request.current?.abort();const ctrl=new AbortController();request.current=ctrl;setBusy(true);setError('');setResult(null);
  try{const next=await shelfApi.lookupIsbn(input,ctrl.signal);if(!ctrl.signal.aborted&&latest.current===input)setResult(next);}
  catch(e){if(!ctrl.signal.aborted&&latest.current===input)setError(isbnLookupError(e));}
  finally{if(!ctrl.signal.aborted&&latest.current===input)setBusy(false);}
 }
 return <div className="isbn-lookup"><button type="button" className="button secondary" disabled={disabled||busy||!isbn.trim()} onClick={()=>void lookup()}>{busy?'正在查询 ISBN…':'通过 ISBN 查询资料'}</button><p className="small-copy">查询书名、作者和封面，确认后应用；优先 Open Library，可由极速数据补充未收录资料。</p>
 {busy&&<p role="status">正在取得这个 ISBN 的版本资料…</p>}{error&&<p role="alert" className="inline-error">{error}</p>}
 {result&&!result.found&&<p role="status">未找到这个 ISBN 的资料，请核对号码或手动填写。</p>}
 {result?.found&&<section className="isbn-preview" aria-label="ISBN 查询结果"><Cover item={{...result,coverUrl:result.coverUrl||null}} size="M"/><div><h3>{result.title}</h3><p>{result.author||'作者待补充'}</p><small>ISBN {result.isbn}</small><small>资料来源：{result.provider==='jisu'?'极速数据':result.provider==='openlibrary+jisu'?'Open Library + 极速数据':'Open Library'}</small>{result.warnings.map(w=><p key={w} className="import-warning">{w}</p>)}{identityLocked&&<p className="small-copy">已关联阅读记录，仅更新 ISBN、封面及版本标识；书名和作者保留。</p>}<button type="button" className="button primary" disabled={disabled||latest.current!==result.isbn} onClick={()=>{if(latest.current===result.isbn){onApply(result);setResult(null);}}}>应用查询资料</button></div></section>}
 </div>;
}
