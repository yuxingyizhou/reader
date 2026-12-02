'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {getSession,subscribeIdentity,identityVersion} from '@/lib/auth-client';
import RecentReading from './RecentReading';
import ReadingHistory from './ReadingHistory';
import './reading-history.css';
export default function ReadingStart({compact=false}:{compact?:boolean}){
 const [user,setUser]=useState<string|null>(null),[history,setHistory]=useState(false),[sessionReady,setSessionReady]=useState(false),router=useRouter();
 useEffect(()=>{let live=true;const epoch=identityVersion();const update=(s:Awaited<ReturnType<typeof getSession>>)=>{if(live){setUser(s&&!s.user.isAnonymous?s.user.id:null);setSessionReady(true);}};void getSession().then(s=>{if(epoch===identityVersion())update(s);}).catch(()=>{if(live)setSessionReady(true);});const stop=subscribeIdentity(update);return()=>{live=false;stop();};},[]);
 useEffect(()=>{if(compact)return;const sync=()=>setHistory(new URLSearchParams(location.search).get('view')==='history');sync();window.addEventListener('popstate',sync);return()=>window.removeEventListener('popstate',sync);},[compact]);
 function choose(next:boolean){setHistory(next);const url=new URL(location.href);if(next)url.searchParams.set('view','history');else url.searchParams.delete('view');window.history.replaceState(null,'',url);}
 if(compact&&!user)return null;
 return <section className={compact?'home-reading-start':'reading-start'} aria-label="阅读">
  {!compact&&<nav className="reading-history-tabs" aria-label="阅读内容"><button aria-current={!history?'page':undefined} onClick={()=>choose(false)}>继续阅读</button><button aria-current={history?'page':undefined} onClick={()=>choose(true)}>阅读记录</button></nav>}
  <div className="reading-start-heading"><div>{compact?<h2>继续阅读</h2>:<h1>{history?'过去阅读记录':'继续阅读'}</h1>}</div><Link className="button secondary" href="/bookshelf">打开我的书库</Link></div>
  {history?(user?<ReadingHistory key={user} userId={user}/>:sessionReady&&<p className="reading-start-copy">登录后查看过去的阅读记录。</p>):user?<RecentReading key={user} heading={false} userId={user} onContinue={(item,chooseVersions)=>router.push(`/read?book=${item.scope.bookId}&version=${item.scope.hash}${chooseVersions?'&versions=1':item.uploadId?'&upload='+item.uploadId:''}`)}/>:sessionReady&&<p className="reading-start-copy">登录后，这里会记住上次读到的位置。</p>}
  {!compact&&<Link className="quiet-link" href="/">去书房坐一会儿 →</Link>}
 </section>;
}
