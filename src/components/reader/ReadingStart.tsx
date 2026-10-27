'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {getSession,subscribeIdentity,identityVersion} from '@/lib/auth-client';
import RecentReading from './RecentReading';
export default function ReadingStart({compact=false}:{compact?:boolean}){
 const [user,setUser]=useState<string|null>(null),router=useRouter();
 useEffect(()=>{let live=true;const epoch=identityVersion();const update=(s:Awaited<ReturnType<typeof getSession>>)=>{if(live)setUser(s&&!s.user.isAnonymous?s.user.id:null);};void getSession().then(s=>{if(epoch===identityVersion())update(s);}).catch(()=>{});const stop=subscribeIdentity(update);return()=>{live=false;stop();};},[]);
 if(compact&&!user)return null;
 return <section className={compact?'home-reading-start':'reading-start'} aria-label="选择继续阅读"><div className="reading-start-heading"><div><span className="section-kicker">把书接着读下去</span><h1>{compact?'从上次那一页继续':'今天，读哪一本？'}</h1></div><Link className="button secondary" href="/bookshelf">打开我的书库</Link></div>{user?<RecentReading userId={user} onContinue={item=>router.push(`/read?book=${item.scope.bookId}&version=${item.scope.hash}${item.uploadId?'&upload='+item.uploadId:''}`)}/>:<p className="reading-start-copy">可以在书库选择一本书开始，或进入书房读手边的纸书。登录后，这里会记住你上次读到的位置。</p>}{!compact&&<Link className="quiet-link" href="/">去书房坐一会儿 →</Link>}</section>;
}
