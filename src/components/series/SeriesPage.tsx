'use client';
import Link from 'next/link';
import {useRouter,useSearchParams} from 'next/navigation';
import {useEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import {BookOpen,List,Music2,Plus} from 'lucide-react';
import ApplicationNav from '@/components/shared/ApplicationNav';
import AccountDialog from '@/components/account/AccountDialog';
import Dialog from '@/components/shared/Dialog';
import OverflowMenu from '@/components/shared/OverflowMenu';
import {LibraryAppearance,LibraryFooter} from '@/components/library/LibraryChrome';
import {useMusic} from '@/components/music/MusicProvider';
import {getSession,subscribeIdentity,subscribeIdentityInvalidation,type SessionView} from '@/lib/auth-client';
import {seriesApi,seriesError} from '@/lib/series/api';
import type {SeriesDetail,SeriesSummary} from '@/lib/series/types';
import SeriesChapterDirectory,{chapterNumber} from './SeriesChapterDirectory';
import SeriesImport from './SeriesImport';
import SeriesPdf from './SeriesPdf';
import {useSeriesPlayer,type SeriesTrack} from './SeriesPlayer';
import styles from './series.module.css';

function contentId(value:string|null){return value&&/^[a-f0-9]{32}$/.test(value)?value:null;}

function href(id:string,chapter?:string){
 return '/series?series='+id+(chapter?'&chapter='+chapter:'');
}

export default function SeriesPage({embedded=false}:{embedded?:boolean}={}){
 const parameters=useSearchParams(),router=useRouter();
 const id=embedded?null:contentId(parameters.get('series')),selectedId=contentId(parameters.get('chapter'));
 const [session,setSession]=useState<SessionView|undefined>(undefined),[login,setLogin]=useState(false);
 const [items,setItems]=useState<SeriesSummary[]|null>(null),[canImport,setCanImport]=useState(false);
 const [record,setRecord]=useState<{key:string;value:SeriesDetail}|null>(null),[error,setError]=useState('');
 const [revision,reload]=useState(0),[modal,setModal]=useState<'import'|'scan'|'chapters'|null>(null);
 const [manage,setManage]=useState(false),[target,setTarget]=useState<SeriesSummary|null>(null);
 const [mode,setMode]=useState<'files'|'all'>('files'),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const {stopSeries,setLesson,dockSpace}=useSeriesPlayer();
 const music=useMusic();
 const scrollport=useRef<HTMLDivElement>(null);
 const chapterHeading=useRef<HTMLDivElement>(null);
 const owner=session?.user&&!session.user.isAnonymous?session.user.id:null;
 const key=[id,selectedId,revision].join(':');
 const detail=record?.key===key?record.value:null;
 const catalog=record?.value.id===id?record.value:null;

 useEffect(()=>{
  let live=true;
  void getSession().then(value=>{if(live)setSession(value);}).catch(()=>{if(live){setSession(null);setError('账户信息加载失败。');}});
  const off=subscribeIdentity(value=>{setSession(value);setLogin(false);});
  const invalidation=subscribeIdentityInvalidation(()=>{
   setTarget(null);setManage(false);setNotice('');setSession(undefined);setItems(null);setCanImport(false);setRecord(null);setModal(null);setError('');
  });
  return()=>{live=false;off();invalidation();};
 },[]);
 useEffect(()=>{
  if(!owner)return;
  const controller=new AbortController();
  void seriesApi.list(controller.signal).then(data=>{
   if(!controller.signal.aborted){setItems(data.items);setCanImport(data.canImport);}
  }).catch(cause=>{if(!controller.signal.aborted)setError(seriesError(cause,'专栏列表加载失败。'));});
  return()=>controller.abort();
 },[owner,revision]);
 useEffect(()=>{
  if(!owner||!id)return;
  const controller=new AbortController();
  setError('');
  void seriesApi.detail(id,controller.signal).then(value=>{
   if(!controller.signal.aborted)setRecord({key,value});
  }).catch(cause=>{if(!controller.signal.aborted)setError(seriesError(cause,'专栏加载失败。'));});
  return()=>controller.abort();
 },[owner,id,key]);

 const current=catalog?.chapters.find(item=>item.id===selectedId)??catalog?.chapters.find(item=>item.pdf?.available||item.audio?.available)??catalog?.chapters[0];
 const chapter=detail?current:null;
 const tracks=useMemo<SeriesTrack[]>(()=>detail?.chapters.flatMap(item=>item.audio?.available?
  [{seriesId:detail.id,chapterId:item.id,title:item.title,asset:item.audio}]:[])??[],[detail]);
 useEffect(()=>{
  const track=tracks.find(item=>item.chapterId===chapter?.id);
  setLesson(owner&&track?{track,queue:tracks}:null);
  return()=>setLesson(null);
 },[owner,chapter?.id,tracks,setLesson]);
 function saved(nextId:string){
  setModal(null);reload(value=>value+1);router.replace(href(nextId));
 }
 async function remove(){
  if(!target||busy)return;
  setBusy(true);setNotice('');
  try{
   await seriesApi.remove(target,mode);
   stopSeries(target.id);
   setTarget(null);
   setItems(list=>list?.filter(item=>item.id!==target.id)??null);
   setManage(false);
   setNotice(mode==='files'?'已移除文件关联。进入专栏重新扫描即可恢复。':'已删除该专栏和全部进度。');
   reload(value=>value+1);
  }catch(cause){setNotice(seriesError(cause,'删除失败，请重试。'));}
  finally{setBusy(false);}
 }
 function openChapter(){
  setModal(null);
  const heading=chapterHeading.current;
  if(heading&&heading.getBoundingClientRect().top<0)heading.scrollIntoView({block:'start',behavior:'instant'});
 }
 return <div ref={scrollport} className={id?styles.readingViewport:undefined} data-series-detail={id?'':undefined}
  style={id?{'--series-dock-space':dockSpace+'px'} as CSSProperties:undefined}>
 <div className={embedded?undefined:'site '+styles.site+(id?' '+styles.detailSite:'')} data-mode="library">
  {!embedded&&<header className="site-header">
   <Link className="brand" href="/"><span>朝生暮死<small>ZHAOSHENG MUSI</small></span></Link>
   <ApplicationNav active="library" onAccount={()=>setLogin(true)}/>
  </header>}
  <main className={embedded?'shelf-main':styles.main}>
   {!embedded&&!id&&<nav className={styles.breadcrumb} aria-label="专栏导航"><Link href="/bookshelf">书库</Link><span aria-current="page">专栏</span></nav>}
   {!id&&<header className={styles.heading}><h1>专栏</h1>
    <div className={styles.headingActions}>{!embedded&&<LibraryAppearance/>}{owner&&!!items?.length&&<button className="button secondary" aria-pressed={manage} onClick={()=>{setManage(!manage);setNotice('');}}>{manage?'完成':'管理专栏'}</button>}{owner&&canImport&&<button className="button primary" onClick={()=>setModal('import')}><Plus size={16}/>导入专栏</button>}</div>
   </header>}
   {error&&<p className={styles.error} role="alert">{error} <button type="button" onClick={()=>{
    setError('');if(!session)void getSession().then(setSession).catch(()=>setError('账户信息加载失败。'));
    reload(value=>value+1);
   }}>重试</button></p>}
   {session===undefined&&!error&&<p role="status">正在载入…</p>}
   {session!==undefined&&!owner&&<div className={styles.empty}><p>登录邮箱账户后，可导入和阅读私人专栏。</p><button className="button primary" onClick={()=>setLogin(true)}>登录</button></div>}
   {!target&&notice&&<p role="status">{notice}</p>}
   {owner&&!id&&(items?items.length>0?<ul className={styles.collections}>
    {items.map(item=><li key={item.id} className={styles.manageRow}><Link href={href(item.id)}><BookOpen size={24}/><span><strong>{item.title}</strong><small>{[item.author,item.chapters+' 讲',item.hasFiles?'已完成 '+item.completed+' 讲':'文件已移除 · 可重新扫描'].filter(Boolean).join(' · ')}</small></span></Link>{manage&&<button className="button secondary" aria-label={'删除 '+item.title} onClick={()=>{setTarget(item);setMode(item.hasFiles?'files':'all');setNotice('');}}>删除</button>}</li>)}
   </ul>:<div className={styles.empty}><p>{canImport?'点击「导入专栏」，连接你的 OpenList。':<>站点暂未配置专栏服务。推荐管理员自行部署 <a href="https://github.com/OpenListTeam/OpenList" target="_blank" rel="noopener noreferrer">OpenList</a>。</>}</p></div>:!error&&<p role="status">正在读取专栏…</p>)}
   {owner&&id&&!catalog&&!error&&<p role="status">正在读取章节…</p>}
   {owner&&catalog&&<>
    <header className={styles.detailHeading}>
     <div className={styles.courseName}><Link href="/bookshelf?manageTab=series">专栏</Link><h1>{catalog.title}</h1></div>
     <div className={styles.headingActions}>
      <button type="button" className={styles.musicAction} aria-label="打开音乐面板" aria-expanded={music.open} onClick={()=>music.setOpen(!music.open)}><Music2 size={16}/></button>
      <LibraryAppearance/>
      <OverflowMenu label="专栏更多操作" items={[{label:'重新扫描',action:()=>setModal('scan')}]}/>
     </div>
    </header>
    <div className={styles.workspace}>
     <aside className={styles.desktopChapters} aria-label="全部章节">
      <SeriesChapterDirectory key={catalog.id} seriesId={catalog.id} chapters={catalog.chapters} currentId={current?.id} onNavigate={openChapter}/>
     </aside>
     <article className={styles.chapter}>
      <div ref={chapterHeading} className={styles.chapterHeading}>
       {chapter&&<h2>{chapterNumber(chapter)&&<span className={styles.chapterNumber}>{chapterNumber(chapter)} </span>}{chapter.title}</h2>}
       <button type="button" className={styles.mobileChapters} aria-label="全部章节" onClick={()=>setModal('chapters')}><List size={18}/></button>
      </div>
      {chapter?<>
      {chapter.pdf?.available&&<SeriesPdf key={chapter.id+':'+revision} chapter={chapter.id} asset={chapter.pdf} owner={owner}
       scrollport={scrollport} reload={()=>reload(value=>value+1)}/>}
      {!chapter.pdf?.available&&!chapter.audio?.available&&<p>原文件已找不到，可重新扫描专栏。</p>}
      {chapter.pdf&&!chapter.pdf.available&&chapter.audio?.available&&<p>PDF 文件已找不到，音频仍可播放。</p>}
      {chapter.audio&&!chapter.audio.available&&chapter.pdf?.available&&<p>音频文件已找不到，可继续阅读 PDF。</p>}
      </>:!error&&<p role={detail?undefined:'status'}>{detail?'还没有可阅读的章节。':'正在读取章节…'}</p>}
     </article>
    </div>
   </>}
  </main>
  {!embedded&&<LibraryFooter/>}
  {owner&&target&&<Dialog label="删除专栏" header={<h2>删除专栏</h2>} onClose={()=>{if(!busy){setTarget(null);setNotice('');}}}>
   <div className={styles.removeForm}>
    <strong>{target.title}</strong>
    {!!target.hasFiles&&<label><input type="radio" name="removeMode" checked={mode==='files'} disabled={busy} onChange={()=>setMode('files')}/>仅移除文件关联，保留章节和阅读、播放进度</label>}
    <label><input type="radio" name="removeMode" checked={mode==='all'} disabled={busy} onChange={()=>setMode('all')}/>删除整个专栏及全部进度，无法撤销</label>
    <p>两种操作均不删除 OpenList 上的 PDF 和 MP3 原件。</p>
    {notice&&<p className={styles.error} role="alert">{notice}</p>}
    <div className={styles.headingActions}>
     <button className="button secondary" disabled={busy} onClick={()=>{setTarget(null);setNotice('');}}>取消</button>
     <button className="button primary" disabled={busy} onClick={remove}>{busy?'处理中…':mode==='files'?'确认移除关联':'确认全部删除'}</button>
    </div>
   </div>
  </Dialog>}
  {login&&<AccountDialog onClose={()=>setLogin(false)} onChanged={()=>void getSession().then(setSession).catch(()=>{})}/>}
  {owner&&(modal==='import'||modal==='scan')&&<SeriesImport rescanId={modal==='scan'?catalog?.id:undefined}
   onClose={()=>setModal(null)} onSaved={saved}/>}
  {owner&&catalog&&modal==='chapters'&&<Dialog label="全部章节" header={<h2>全部章节</h2>} onClose={()=>setModal(null)}>
   <SeriesChapterDirectory seriesId={catalog.id} chapters={catalog.chapters} currentId={current?.id} onNavigate={openChapter}/>
  </Dialog>}
 </div></div>;
}
