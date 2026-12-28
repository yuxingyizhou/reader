'use client';
import Link from 'next/link';
import {BookOpen} from 'lucide-react';
import {useRouter,useSearchParams} from 'next/navigation';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useReading} from '@/lib/use-reading';
import {booksApi} from '@/lib/books';
import {shelfApi} from '@/lib/bookshelf/api';
import {getSession,identityVersion} from '@/lib/auth-client';
import {listUploads} from '@/lib/reader/shared-api';
import {readerSyncApi} from '@/lib/reader/sync-api';
import {MIN_READING_SECONDS} from '@/lib/reading-policy';
import {duration} from '@/lib/format';
import {textLength} from '@/lib/writing';
import type {Book} from '@/lib/types';
import RoomBookReader from './RoomBookReader';
import ReadingStart from './ReadingStart';
import ApplicationNav from '../shared/ApplicationNav';
import AccountDialog from '../account/AccountDialog';
import Dialog from '../shared/Dialog';
type Intent={book:string;hash?:string;upload?:string;chooseVersions?:boolean};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export default function DirectReader(){
 const query=useSearchParams();
 // A continuation link can change only the query while staying on /read.
 const key=JSON.stringify(['book','version','upload','versions'].map(name=>query.get(name)));
 return <ReadingSession key={key}/>;
}
function ReadingSession(){
 const app=useReading({restore:false}),router=useRouter(),[start,setStart]=useState(false),[intent,setIntent]=useState<Intent|null>(null),[book,setBook]=useState<Book|null>(null),[version,setVersion]=useState<{hash?:string;upload?:string}>({}),[loading,setLoading]=useState(true),[error,setError]=useState(''),[auth,setAuth]=useState(false),[exit,setExit]=useState(false),[exiting,setExiting]=useState(false),[note,setNote]=useState(''),[finished,setFinished]=useState(false);
 const leaveGuard=useRef<(()=>Promise<boolean>)|null>(null),target=useRef('/bookshelf'),resume=useRef(false),opened=useRef('');const registerLeave=useCallback((guard:()=>Promise<boolean>)=>{leaveGuard.current=guard;return()=>{if(leaveGuard.current===guard)leaveGuard.current=null;};},[]);
 const userId=app.identity?.profile.id,snapshot=app.reading?.snapshot,visit=snapshot?.visit;
 useEffect(()=>{const q=new URLSearchParams(location.search),id=q.get('book'),hash=q.get('version'),upload=q.get('upload');if(!id){setStart(true);setLoading(false);return;}if(!uuid.test(id)||hash&&!/^[a-f0-9]{64}$/.test(hash)||upload&&!uuid.test(upload)){setError(id?'阅读链接不完整，请从自己的书架重新打开。':'请从自己的书架选择一本书。');setLoading(false);return;}setIntent({book:id,hash:hash||undefined,upload:upload||undefined,chooseVersions:q.get('versions')==='1'});},[]);
 useEffect(()=>{if(!intent||!userId)return;let live=true;const c=new AbortController(),epoch=identityVersion(),key=userId+':'+intent.book;setLoading(true);setBook(null);setError('');setFinished(false);void(async()=>{
  try{const owned=await booksApi.get(intent.book),session=await getSession();if(!live||epoch!==identityVersion())return;let hash=intent.hash,upload=intent.upload;
   if(session&&!session.user.isAnonymous&&!intent.chooseVersions){try{if(!hash){const recent=await readerSyncApi.recentBook(intent.book,c.signal);hash=recent.items[0]?.scope.hash;upload=recent.items[0]?.uploadId||undefined;}const files=await listUploads(intent.book,1,c.signal,hash);if(!hash){hash=files.items[0]?.sha256;upload=files.items[0]?.id;}else if(!upload)upload=files.items[0]?.id;}catch(e){if(c.signal.aborted)throw e;/* Local EPUB reading remains available when cloud files are unavailable. */}}
   if(!live||epoch!==identityVersion())return;setBook(owned);setVersion({hash,upload});if(opened.current!==key){const active=await shelfApi.readingContext();if(!live||epoch!==identityVersion())return;if(active&&active.bookId!==owned.id){setError('你正在阅读另一本书。请先结束原来的阅读，再打开这本书。');return;}opened.current=key;if(active&&active.roomId!==app.identity!.soloRoomId)app.setTakeover({id:app.identity!.soloRoomId});else await app.open(app.identity!.soloRoomId,undefined,false,owned.id);}
  }catch{if(live)setError('这本书或文件暂时无法打开。请确认登录的是上传时的账户，或回到书架重试。');}finally{if(live)setLoading(false);}
 })();return()=>{live=false;c.abort();};},[intent,userId,app.open]);
 const [,tick]=useState(0);useEffect(()=>{if(!visit)return;const timer=setInterval(()=>tick(n=>n+1),1000);return()=>clearInterval(timer);},[visit?.id]);
 const seconds=snapshot?.visitSeconds||0,displaySeconds=seconds+(visit?.state==='reading'&&app.reading?.connection==='connected'?Math.min(15,Math.max(0,(Date.now()-(app.reading.receivedAt||Date.now()))/1000)):0);
 async function requestExit(path='/bookshelf'){if(exiting||exit)return;if(leaveGuard.current&&!await leaveGuard.current())return;target.current=path;if(!visit){app.clearReading();router.push(path);return;}resume.current=visit.state==='reading';app.setWritingNote(true);setExit(true);setExiting(true);try{if(resume.current)await app.send('rest');}finally{setExiting(false);}}
 async function cancelExit(){if(exiting)return;setExit(false);app.setWritingNote(false);if(resume.current&&app.reading?.snapshot?.visit?.state==='resting')await app.send('resume');}
 async function finish(){if(exiting)return;setExiting(true);try{await app.leave(seconds>=MIN_READING_SECONDS?note:'');setExit(false);setFinished(true);router.push(target.current);}finally{setExiting(false);}}
 async function openAccount(){
  if(leaveGuard.current&&!await leaveGuard.current())return;
  setAuth(true);
 }
 async function returnToRoom(){if(leaveGuard.current&&!await leaveGuard.current())return;router.push('/');}
 const navigate=(event:React.MouseEvent<HTMLAnchorElement>,path:string)=>{if(snapshot){event.preventDefault();void requestExit(path).catch(()=>{});}};
 return <div className="direct-reader-site" data-mode="reader"><header className="direct-reader-header"><Link href="/" onClick={e=>navigate(e,'/')} className="brand">朝生暮死</Link><ApplicationNav active="reader" onRoom={()=>void returnToRoom()} onNavigate={path=>{if(snapshot)void requestExit(path).catch(()=>{});else router.push(path);}} onAccount={openAccount}/></header><main className="direct-reader-main">{start&&<ReadingStart/>}{loading&&<p role="status" className="direct-reader-message">正在打开你的书…</p>}{(error||app.error)&&<div className="direct-reader-message" role="alert"><p>{error||app.error}</p><button onClick={()=>{opened.current='';app.setError(null);setIntent(old=>old?{...old}:null);}}>重试</button><Link href="/bookshelf">返回我的书架</Link></div>}{book&&snapshot?.book&&userId&&!finished&&<RoomBookReader onBack={()=>void requestExit('/bookshelf').catch(()=>{})} onAccount={openAccount} onReturnRoom={()=>void returnToRoom()} key={userId+':'+book.id} userId={userId} book={book} requestedHash={version.hash} chooseVersions={intent?.chooseVersions} autoOpenUploadId={version.upload} state={visit?.state||null} seconds={displaySeconds} connection={app.reading?.connection||'offline'} onRest={()=>app.send('rest')} onResume={()=>app.send('resume')} onExit={()=>void requestExit().catch(()=>{})} registerLeaveGuard={registerLeave} registerDocument={app.registerReaderDocument} pageSound={false}/>} {!start&&!loading&&!snapshot&&!app.takeover&&!error&&!app.error&&<p className="direct-reader-message"><Link href="/bookshelf">回到我的书架，选择一本 EPUB</Link></p>}
 {visit?.state==='prompt'&&!exit&&<Dialog label="阅读确认" onClose={()=>{}}><h2>还在和书相伴吗？</h2><p>已暂停计时。确认后继续；也可以结束这次阅读。</p><button className="button primary" onClick={()=>void app.send('confirm')}>我还在读</button><button className="button secondary" onClick={()=>void requestExit().catch(()=>{})}>先读到这里</button></Dialog>}
 {app.takeover&&book&&<Dialog label="在这里继续阅读" className="resume-reading-dialog" onClose={()=>app.setTakeover(null)}>
  <h2><BookOpen aria-hidden="true" size={26}/>在这里继续读？</h2>
  <div className="resume-reading-actions">
   <Link className="button secondary" href="/">返回书房</Link>
   <button className="button primary" disabled={app.busy} onClick={()=>void app.open(app.takeover!.id,app.takeover!.invite,true,book.id)}>在这里继续</button>
  </div>
 </Dialog>}
 {exit&&<Dialog label="结束直接阅读" onClose={()=>void cancelExit().catch(()=>{})}><h2>结束这次阅读</h2><p>已确认 {duration(seconds)}。{seconds>=MIN_READING_SECONDS&&'可以留下一句话，也可以直接结束。'}</p>{seconds>=MIN_READING_SECONDS&&<label className="field">一句话（仅自己可见）<textarea aria-label="本次阅读笔记" rows={3} value={note} onChange={e=>setNote(e.target.value)}/><small>{textLength(note)} / 50</small></label>}<div className="shelf-actions"><button className="button primary" disabled={exiting||textLength(note)>50} onClick={()=>void finish().catch(()=>{})}>直接结束阅读</button><button disabled={exiting} onClick={()=>void cancelExit().catch(()=>{})}>返回阅读</button></div></Dialog>}{auth&&<AccountDialog readingActive={!!visit} onClose={()=>setAuth(false)} onNavigate={path=>{setAuth(false);void requestExit(path).catch(()=>{});}}/>}</main></div>;
}
