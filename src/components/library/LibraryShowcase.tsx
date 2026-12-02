'use client';
import {useEffect,useRef,useState} from 'react';
import {libraryApi} from '@/lib/library/api';
import type {LibraryOverview,LibraryProfile,PublicLibraryBook,PublicLibraryContent} from '@/lib/library/models';
import {coverImageUrl} from '@/lib/bookshelf/cover-image';
import LibraryShareDialog from './LibraryShareDialog';
import JevSettingsDialog from './JevSettingsDialog';
import PublicBookCollection from './PublicBookCollection';
import OverflowMenu from '../OverflowMenu';
import Dialog from '../bookshelf/Dialog';
import styles from './showcase.module.css';
import publicStyles from './public.module.css';
export default function LibraryShowcase({userId,revision,onManage,onEditBook}:{userId:string;revision:number;onManage:()=>void;onEditBook?:(id:string)=>void}){
 const [tab,setTab]=useState('books'),[overview,setOverview]=useState<LibraryOverview|null>(null),[content,setContent]=useState<PublicLibraryContent[]>([]),[profile,setProfile]=useState<LibraryProfile|null>(null),[localRevision,setLocalRevision]=useState(0),[share,setShare]=useState(false),[jev,setJev]=useState(false),[editing,setEditing]=useState(false),[draft,setDraft]=useState<LibraryProfile|null>(null),[error,setError]=useState(''),[semantic,setSemantic]=useState(''),[enabled,setEnabled]=useState(false),[searching,setSearching]=useState(false),[motion,setMotion]=useState(true),[linksText,setLinksText]=useState(''),[busy,setBusy]=useState(false),[source,setSource]=useState(''),[recommended,setRecommended]=useState<string[]|null>(null),[searchError,setSearchError]=useState('');const [optionalError,setOptionalError]=useState(''),[publicationReady,setPublicationReady]=useState(false);const live=useRef(true),request=useRef<AbortController|null>(null);
 useEffect(()=>{live.current=true;const params=new URLSearchParams(location.search);setSemantic((params.get('ask')||'').slice(0,500));const t=params.get('tab');if(t&&['books','articles','newsletters'].includes(t))setTab(t);try{setMotion(localStorage.getItem('library-motion:'+userId)!=='off');}catch{}return()=>{live.current=false;request.current?.abort();};},[userId]);
 useEffect(()=>{
  let active=true;const abort=new AbortController();request.current?.abort();setSearching(false);setRecommended(null);setError('');setOptionalError('');setEnabled(false);setPublicationReady(false);
  void libraryApi.overview(abort.signal).then(o=>{if(active&&live.current)setOverview(o);}).catch(()=>{if(active&&live.current&&!abort.signal.aborted)setError('书库加载失败，请重试。');});
  void Promise.allSettled([libraryApi.profile(),libraryApi.publication(),libraryApi.export(),libraryApi.capabilities()]).then(([p,pub,e,c])=>{
   if(!active||!live.current)return;
   if(p.status==='fulfilled')setProfile(p.value);
   if(pub.status==='fulfilled')setPublicationReady(true);
   if(e.status==='fulfilled')setContent(e.value.content.map(v=>({kind:v.kind,title:v.title,author:v.author,category:v.category,tags:v.tags})));
   if(c.status==='fulfilled')setEnabled(c.value.semanticSearch.enabled);
   if([p,pub,e,c].some(v=>v.status==='rejected'))setOptionalError('部分设置未能载入，书籍搜索仍可使用。');
  });
  return()=>{active=false;abort.abort();};
 },[userId,revision,localRevision]);
 const toPublic=(b:NonNullable<typeof overview>['books'][number]):PublicLibraryBook=>({title:b.title,author:b.author,coverUrl:coverImageUrl(b,'L')||undefined,intro:b.intro,isbn:b.isbn,rating:b.details.rating,pages:b.details.pages,publicationYear:b.details.publicationYear,category:b.details.category,tags:b.details.tags});
 const entries=(overview?.books||[]).filter(b=>!source||b.source===source),shownEntries=recommended?recommended.map(id=>entries.find(b=>b.id===id)).filter((b):b is NonNullable<typeof b>=>!!b):entries,shown=shownEntries.map(toPublic);
 useEffect(()=>{
  const restore=()=>{const value=new URLSearchParams(location.search).get('tab');setTab(value==='articles'||value==='newsletters'?value:'books');};
  window.addEventListener('popstate',restore);
  return ()=>window.removeEventListener('popstate',restore);
 },[]);
 const scrollByTab=useRef<Record<string,number>>({});
 useEffect(()=>{
  const offset=scrollByTab.current[tab];
  if(offset===undefined)return;
  const frame=requestAnimationFrame(()=>window.scrollTo(0,offset));
  return ()=>cancelAnimationFrame(frame);
 },[tab]);
 function choose(next:string){
  if(next===tab)return;
  scrollByTab.current[tab]=window.scrollY;
  const url=new URL(location.href);url.searchParams.set('tab',next);
  history.pushState(null,'',url);setTab(next);
 }
 function refresh(){setLocalRevision(v=>v+1);}
 async function search(){request.current?.abort();const abort=new AbortController();request.current=abort;setSearching(true);setRecommended(null);setSearchError('');const url=new URL(location.href);url.searchParams.set('ask',semantic);history.replaceState(null,'',url);try{const v=await libraryApi.search(semantic.trim(),abort.signal);if(live.current&&!abort.signal.aborted)setRecommended(v.results.map(r=>r.entryId));}catch{if(live.current&&!abort.signal.aborted)setSearchError('Jev 推荐暂不可用，请检查设置或今日额度。仍可搜索书名和作者。');}finally{if(live.current&&!abort.signal.aborted)setSearching(false);}}
 return <div className={styles.showcase}><nav className={styles.navigation} aria-label="书库内容"><div className={styles.tabs}>{[['books','书籍'],['newsletters','订阅'],['articles','文章']].map(([id,label])=><button key={id} aria-current={tab===id?'page':undefined} onClick={()=>choose(id)}>{label}</button>)}</div><div className={styles.navActions}><button onClick={onManage}>我的书架</button><button className={styles.desktopShare} disabled={!publicationReady} onClick={()=>setShare(true)}>分享管理</button><OverflowMenu label="书库设置" items={[
 {label:'分享管理',compact:true,disabled:!publicationReady,action:()=>setShare(true)},
 {label:'编辑展示资料',disabled:!profile,action:()=>{setDraft(profile);setLinksText(profile?.links.join('\n')||'');setEditing(true);}},
 {label:'Jev 设置',action:()=>setJev(true)},
 {label:motion?'减少动画':'开启动画',action:()=>{setMotion(!motion);try{localStorage.setItem('library-motion:'+userId,motion?'off':'on');}catch{}}}
 ]}/></div></nav>
 <header className={styles.intro}><div><h1>{tab==='books'?'书库展示':tab==='articles'?'文章':'订阅'}</h1>{profile?.bio&&<p>{profile.bio}</p>}<div className={styles.profileLinks}>{profile?.links.map(link=><a key={link} href={link} target="_blank" rel="noopener noreferrer">{new URL(link).hostname} ↗</a>)}</div></div></header>
 <div hidden={tab!=='books'}> {enabled&&<details className={styles.recommendation}><summary>向书库提问</summary><><form className={styles.semantic} onSubmit={e=>{e.preventDefault();void search();}}><input aria-label="向书库提问" placeholder="想读一本怎样的书？" value={semantic} maxLength={500} onChange={e=>{request.current?.abort();setSearching(false);setRecommended(null);setSearchError('');setSemantic(e.target.value);}}/><button className="button primary" disabled={searching||!semantic.trim()}>Jev 推荐</button>{searching&&<button type="button" onClick={()=>{request.current?.abort();setSearching(false);}}>取消</button>}{recommended&&<button type="button" onClick={()=>{setRecommended(null);setSemantic('');const url=new URL(location.href);url.searchParams.delete('ask');history.replaceState(null,'',url);}}>全部书籍</button>}</form><div className={styles.suggestions}>{['适合安静夜晚读的书','关于人生与选择','下一本读什么？'].map(v=><button key={v} onClick={()=>{request.current?.abort();setSearching(false);setRecommended(null);setSemantic(v);}}>{v}</button>)}</div></>{searching&&<p role="status">正在推荐…</p>}{searchError&&<p role="alert">{searchError}</p>}</details>}
</div>
 {error&&<p role="alert">{error} <button onClick={refresh}>重新载入</button></p>}{optionalError&&<p className={styles.optionalError} role="status">{optionalError} <button onClick={refresh}>重试设置</button></p>}{!overview&&!error&&<p role="status">正在加载书库…</p>}
 <section className={styles.collection}><div hidden={tab!=='books'}>{recommended&&<p role="status">推荐结果</p>}<PublicBookCollection key={recommended?'recommended':'all'} sourceKey={source} books={shown} onEditBook={onEditBook?index=>{const book=shownEntries[index];if(book)onEditBook(book.id);}:undefined} extraFilters={<select aria-label="按来源浏览书库" value={source} onChange={e=>{request.current?.abort();setSearching(false);setSource(e.target.value);setRecommended(null);}}><option value="">全部来源</option>{[['manual','手动添加'],['file','本地文件'],['goodreads','Goodreads'],['weread','微信读书'],['site','站内书籍']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>} motion={motion} sourceFiltered={!!source}/></div><div hidden={tab!=='articles'}><PublicContent items={content.filter(c=>c.kind==='article')}/></div><div hidden={tab!=='newsletters'}><PublicContent items={content.filter(c=>c.kind==='newsletter')}/></div></section>
 {share&&<LibraryShareDialog onClose={()=>setShare(false)} onChanged={refresh}/>} {jev&&<JevSettingsDialog onClose={()=>setJev(false)} onChanged={refresh}/>} {editing&&draft&&<Dialog label="展示资料" onClose={()=>{if(!busy)setEditing(false);}}><h2>展示资料</h2><form onSubmit={e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');void libraryApi.updateProfile({displayTitle:draft.displayTitle,bio:draft.bio,links:linksText.split('\n').map(v=>v.trim()).filter(Boolean),expectedRevision:draft.revision}).then(p=>{if(live.current){setProfile(p);setEditing(false);}}).catch(()=>{if(live.current)setError('资料保存失败，请重新打开核对。');}).finally(()=>{if(live.current)setBusy(false);});}}><label className="field">书库名称<input maxLength={120} value={draft.displayTitle} onChange={e=>setDraft({...draft,displayTitle:e.target.value})}/></label><label className="field">简介<textarea maxLength={1000} value={draft.bio} onChange={e=>setDraft({...draft,bio:e.target.value})}/></label><label className="field">个人链接（每行一个）<textarea value={linksText} onChange={e=>setLinksText(e.target.value)}/></label><button className="button primary" disabled={busy}>保存</button></form>{error&&<p role="alert">{error}</p>}</Dialog>}
 </div>;
}
function PublicContent({items}:{items:PublicLibraryContent[]}){const [query,setQuery]=useState('');const shown=items.filter(c=>[c.title,c.author,c.category,...(c.tags||[])].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase()));return <><div className={publicStyles.filters}><input aria-label="搜索文章与订阅" placeholder="搜索标题、作者、分类或标签" value={query} onChange={e=>setQuery(e.target.value)}/></div><div className={styles.contentGrid}>{shown.map((c,i)=><article className={styles.contentCard} key={i}><h2>{c.title}</h2><p>{c.author}</p>{c.category&&<p>{c.category}</p>}{c.tags?.length?<p>{c.tags.join(' · ')}</p>:null}</article>)}</div>{!shown.length&&<p>暂无符合条件的内容。</p>}</>;}
