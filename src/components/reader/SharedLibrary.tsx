'use client';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useEffect,useState} from 'react';
import {getSession,subscribeIdentity,subscribeIdentityInvalidation,type SessionView} from '@/lib/auth-client';
import AccountDialog from '../AccountDialog';
import SharedUploads from './SharedUploads';
import UploadEpub from './UploadEpub';
import RecentReading from './RecentReading';

export default function SharedLibrary(){
 const router=useRouter(),[session,setSession]=useState<SessionView>(null),[ready,setReady]=useState(false),[auth,setAuth]=useState(false),[revision,setRevision]=useState(0),[error,setError]=useState('');
 useEffect(()=>{let live=true;void getSession().then(s=>{if(live){setSession(s);setReady(true);}}).catch(()=>{if(live){setError('暂时无法连接账户服务，请刷新后重试。');setReady(true);}});const sub=subscribeIdentity(s=>{if(live){setSession(s);setReady(true);setRevision(0);}}),invalidate=subscribeIdentityInvalidation(()=>{setSession(null);setReady(false);setAuth(false);});return()=>{live=false;sub();invalidate();};},[]);
 const registered=session&&!session.user.isAnonymous;
 return <div className="site"><header className="site-header"><Link href="/" className="brand"><span>朝生暮死<small>ZHAOSHENG MUSI</small></span></Link><nav aria-label="主导航"><Link href="/">共读书房</Link><Link href="/bookshelf">我的书架</Link><Link href="/library" className="nav-active">共享书库</Link><button onClick={()=>setAuth(true)}>我的账户</button></nav></header><main className="shared-library-main"><div className="eyebrow">BOOKS WE BRING TOGETHER</div><h1>共享书库</h1><p className="shared-library-intro">带来一本书，也遇见别人带来的书。选好后，回到书房，在房间下方展开书页。</p>{!ready&&<p role="status">正在打开书库…</p>}{error&&<p role="alert">{error}</p>}
  {registered?<div key={session.user.id}><RecentReading userId={session.user.id} revision={revision} onContinue={item=>router.push('/?library='+encodeURIComponent(item.scope.bookId)+'&readerVersion='+item.scope.hash)}/><UploadEpub onUploaded={()=>setRevision(v=>v+1)}/><SharedUploads revision={revision} onOpen={item=>router.push('/?library='+encodeURIComponent(item.bookId))}/></div>:ready&&<div className="reader-empty"><p>共享书库向所有登录用户开放。</p><p className="small-copy">请用邮箱账户登录。访客仍然可以在房间里打开本地 EPUB。</p><button className="button primary" onClick={()=>setAuth(true)}>登录后打开书库</button></div>}
 </main><footer className="site-footer">共享文件与私人记录分开保存。删除文件后，阅读记录、笔记和琥珀仍会留下。</footer>{auth&&<AccountDialog onClose={()=>setAuth(false)}/>}</div>;
}
