import {useState} from 'react';
import {bookCategories} from '@/lib/bookshelf/categories';
import type {PublicLibrary,PublicLibraryBook,SharedArticle} from '@/lib/library/models';
import type {Navigate} from './useLibraryRoute';
import {PublicCover} from './PublicBookCollection';
import {mapCategory} from './atlas/regions';
import v from './museum.module.css';

export function Subscriptions({data,params,navigate}:{data:PublicLibrary;params:URLSearchParams;navigate:Navigate}){
 const feeds=data.content.filter(c=>c.kind==='newsletter');
 const articles:SharedArticle[]=[...(data.starred||[])];
 for(const item of data.content){
  if(item.kind==='article'&&!articles.some(a=>a.title===item.title&&(!item.author||item.author===a.sourceTitle)))
   articles.push({title:item.title,sourceTitle:item.author||'文章',source:''});
 }
 const source=params.get('source'),term=params.get('articleQ')||'';
 const count=Math.max(12,Number(params.get('limit'))||12);
 const visible=articles.filter(a=>(!source||a.source===source)&&[a.title,a.sourceTitle].join(' ').toLowerCase().includes(term.trim().toLowerCase()));
 return <div className={v.submain}>
  <div className={v.subHero}><div><small>SUBSCRIPTIONS</small><h1>订阅</h1></div><p>{feeds.length} 个订阅源 · {articles.length} 篇文章</p></div>
  <h2 className={v.boardTitle}>订阅展板</h2>
  <div className={v.feedgrid}>{feeds.map((f,i)=><button key={i} className={v.feedCard} disabled={!f.source} aria-pressed={!!source&&source===f.source} onClick={()=>{
   navigate({source:source===f.source?null:f.source||null,limit:null});document.getElementById('articles')?.scrollIntoView();
  }}><span className={v.feedIcon}>{f.title[0]}</span><span><strong>{f.title}</strong><p>{[f.author,f.category,...f.tags||[]].filter(Boolean).join(' · ')}</p></span><span className={v.arrow}>↘</span></button>)}</div>
  {!feeds.length&&<p>馆主暂未展示订阅源。</p>}
  <section id="articles"><div className={v.sectionHeading}><h2>收藏文章</h2><button onClick={()=>navigate({source:null,articleQ:null,limit:null})}>全部来源 · 清空筛选</button></div>
   <div className={v['article-tools']}><input type="search" placeholder="搜索文章、来源" aria-label="搜索文章" value={term} onChange={e=>navigate({articleQ:e.target.value,limit:null},false)}/></div>
   <div className={v['article-list']}>{visible.slice(0,count).map((a,i)=><article key={i} className={v.articleCard}><div><small>{a.sourceTitle} {a.publishedAt?.slice(0,10)}</small><h3>{a.url?<a href={a.url} target="_blank" rel="noopener noreferrer">{a.title} ↗</a>:a.title}</h3></div></article>)}</div>
   {!visible.length&&<p>{source||term?'没有匹配的文章':data.starred?'暂无收藏文章':'馆主暂未公开收藏'}</p>}
   {visible.length>count&&<button onClick={()=>navigate({limit:count+12})}>加载更多</button>}
  </section>
 </div>;
}

const states={read:'已读',reading:'在读',want:'想读'};
const colors={read:'#486858',reading:'#bd9456',want:'#9baea5'};
const keys=Object.keys(states) as (keyof typeof states)[];
export function Insights({data,open,filter}:{data:PublicLibrary;open:(b:PublicLibraryBook)=>void;filter:(p:Record<string,string>)=>void}){
 const [all,setAll]=useState(false);
 const {books,reading}=data;
 const hasStatus=books.some(b=>b.status);
 const groups=bookCategories.map(name=>({name,items:books.filter(b=>mapCategory(b)===name)})).sort((a,b)=>b.items.length-a.items.length);
 const rated=books.filter(b=>b.status==='read'&&Number.isInteger(b.rating)&&b.rating!>=1&&b.rating!<=5);
 const favorites=hasStatus&&books.some(b=>b.rating)?rated.filter(b=>b.rating===5):(reading?.fiveStarBookIndexes||[]).map(i=>books[i]).filter(Boolean);
 return <div className={v.insight}>
  <div className={v.insightHero}><div><small>READING INSIGHTS</small><h1>阅读洞察</h1></div><p>仅统计馆主公开的藏书与阅读记录</p></div>
  <div className={v.overview}><button className={v.metric} onClick={()=>filter({})}><span>公开藏书</span><strong>{books.length}</strong></button>
   {hasStatus&&keys.map(k=><button className={v.metric} key={k} onClick={()=>filter({status:k})}><span>{states[k]}</span><strong>{books.filter(b=>b.status===k).length}</strong></button>)}
  </div>
  <div className={v.metricsChart}><section className={v.insightPanel}><h2>知识结构</h2>
   {hasStatus&&<div className={v.legend}>{keys.map(k=><span key={k}><i style={{background:colors[k]}}/>{states[k]}</span>)}</div>}
   {groups.map(({items,name})=><button key={name} className={v.chartRow} onClick={()=>filter({category:name})}>
    <span className={v.categoryLabel}>{name}</span><span className={v.track}><span style={{display:'flex',background:'#bcc3bb',width:100*items.length/(groups[0].items.length||1)+'%'}}>
     {keys.map(k=><i key={k} style={{background:colors[k],width:100*items.filter(b=>b.status===k).length/(items.length||1)+'%'}}/>)}</span></span><strong>{items.length}</strong></button>)}
  </section><section className={v.insightPanel}><h2>阅读评价</h2>
   {rated.length?<><div className={v.score}><strong>{(rated.reduce((s,b)=>s+b.rating!,0)/rated.length).toFixed(1)}</strong><p>平均评分<br/>{rated.length} 本已读并评分</p></div>
    {[5,4,3,2,1].map(n=>{const count=rated.filter(b=>b.rating===n).length;return <button className={v.scoreRow} key={n} onClick={()=>filter({status:'read',rating:String(n)})}>{'★'.repeat(n)}<span className={v.ratingTrack}><i style={{width:100*count/rated.length+'%'}}/></span><small>{count}</small></button>})}</>:<p>暂无公开的已读评分</p>}
  </section></div>
  <div className={v.sectionHeading}><h2>阅读摘记</h2></div>
  <div className={v.noteWall}>{(['curator','popular'] as const).map(kind=>{
   const notes=data.highlights?.filter(n=>n.kind===kind&&books[n.index]);
   return <section className={v.noteEmpty} key={kind}><span className={v.quoteMark}>“</span><h3>{kind==='curator'?'馆主精选':'读者共鸣'}</h3>
    {notes?.length?notes.map((n,i)=><div key={i}><p>{n.text}</p>{n.comment&&<p>{n.comment}</p>}<footer><button onClick={()=>open(books[n.index])}>《{books[n.index].title}》{books[n.index].author} {n.chapter}</button>{kind==='popular'&&<span>微信读书 {n.heat? n.heat+' 人划线':''}</span>}</footer></div>):<p>暂无公开摘记</p>}</section>;
  })}</div>
  {!!favorites.length&&<><div className={v.sectionHeading}><h2>值得重读</h2>{favorites.length>7&&<button onClick={()=>setAll(!all)}>{all?'收起':'查看全部'}</button>}</div>
   <div className={v.starGrid}>{favorites.slice(0,all?undefined:7).map((book,i)=><button className={v.book} key={i} onClick={()=>open(book)}><span className={v.cover}><PublicCover book={book} decorative/></span><h4>{book.title}</h4></button>)}</div></>}
  {!!reading?.years.length&&<section><div className={v.sectionHeading}><h2>年度阅读</h2></div>{reading.years.map(y=><p key={y.year}>{y.year} 年 · {y.count} 本</p>)}</section>}
 </div>;
}
