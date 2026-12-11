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

export default function SeriesPage(){
 const parameters=useSearchParams(),router=useRouter();
 const id=contentId(parameters.get('series')),selectedId=contentId(parameters.get('chapter'));
 const [session,setSession]=useState<SessionView|undefined>(undefined),[login,setLogin]=useState(false);
 const [items,setItems]=useState<SeriesSummary[]|null>(null),[origins,setOrigins]=useState<string[]>([]);
 const [record,setRecord]=useState<{key:string;value:SeriesDetail}|null>(null),[error,setError]=useState('');
 const [revision,reload]=useState(0),[modal,setModal]=useState<'import'|'scan'|'chapters'|null>(null);
 const {setLesson,dockSpace}=useSeriesPlayer();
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
   setSession(undefined);setItems(null);setOrigins([]);setRecord(null);setModal(null);setError('');
  });
  return()=>{live=false;off();invalidation();};
 },[]);
 useEffect(()=>{
  if(!owner)return;
  const controller=new AbortController();
  void seriesApi.list(controller.signal).then(data=>{
   if(!controller.signal.aborted){setItems(data.items);setOrigins(data.origins);}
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
 function openChapter(){
  setModal(null);
  const heading=chapterHeading.current;
  if(heading&&heading.getBoundingClientRect().top<0)heading.scrollIntoView({block:'start',behavior:'instant'});
 }
 return <div ref={scrollport} className={id?styles.readingViewport:undefined} data-series-detail={id?'':undefined}
  style={id?{'--series-dock-space':dockSpace+'px'} as CSSProperties:undefined}>
 <div className={'site '+styles.site+(id?' '+styles.detailSite:'')} data-mode="library">
  <header className="site-header">
   <Link className="brand" href="/"><span>朝生暮死<small>ZHAOSHENG MUSI</small></span></Link>
   <ApplicationNav active="library" onAccount={()=>setLogin(true)}/>
  </header>
  <main className={styles.main}>
   {!id&&<nav className={styles.breadcrumb} aria-label="专栏导航"><Link href="/bookshelf">书库</Link><span aria-current="page">专栏</span></nav>}
   {!id&&<header className={styles.heading}><h1>专栏</h1>
    <div className={styles.headingActions}><LibraryAppearance/>{owner&&origins.length>0&&<button className="button primary" onClick={()=>setModal('import')}><Plus size={16}/>导入专栏</button>}</div>
   </header>}
   {error&&<p className={styles.error} role="alert">{error} <button type="button" onClick={()=>{
    setError('');if(!session)void getSession().then(setSession).catch(()=>setError('账户信息加载失败。'));
    reload(value=>value+1);
   }}>重试</button></p>}
   {session===undefined&&!error&&<p role="status">正在载入…</p>}
   {session!==undefined&&!owner&&<div className={styles.empty}><p>登录邮箱账户后，可导入和阅读私人专栏。</p><button className="button primary" onClick={()=>setLogin(true)}>登录</button></div>}
   {owner&&!id&&(items?items.length>0?<ul className={styles.collections}>
    {items.map(item=><li key={item.id}><Link href={href(item.id)}><BookOpen size={24}/><span><strong>{item.title}</strong><small>{[item.author,item.chapters+' 讲','已完成 '+item.completed+' 讲'].filter(Boolean).join(' · ')}</small></span></Link></li>)}
   </ul>:<div className={styles.empty}><p>{origins.length?'还没有专栏。':'站点暂未配置 OpenList。'}</p></div>:!error&&<p role="status">正在读取专栏…</p>)}
   {owner&&id&&!catalog&&!error&&<p role="status">正在读取章节…</p>}
   {owner&&catalog&&<>
    <header className={styles.detailHeading}>
     <div className={styles.courseName}><Link href="/series">专栏</Link><h1>{catalog.title}</h1></div>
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
  <LibraryFooter/>
  {login&&<AccountDialog onClose={()=>setLogin(false)} onChanged={()=>void getSession().then(setSession).catch(()=>{})}/>}
  {owner&&(modal==='import'||modal==='scan')&&<SeriesImport origins={origins} rescanId={modal==='scan'?catalog?.id:undefined}
   onClose={()=>setModal(null)} onSaved={saved}/>}
  {owner&&catalog&&modal==='chapters'&&<Dialog label="全部章节" header={<h2>全部章节</h2>} onClose={()=>setModal(null)}>
   <SeriesChapterDirectory seriesId={catalog.id} chapters={catalog.chapters} currentId={current?.id} onNavigate={openChapter}/>
  </Dialog>}
 </div></div>;
}
