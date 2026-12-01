'use client';
import {useEffect,useRef,useState} from 'react';
import DOMPurify from 'dompurify';
import {rssImageUrl,type FeedArticle} from '@/lib/library/rss';
import styles from './rss.module.css';

const tags=['p','div','span','br','h1','h2','h3','h4','h5','h6','ul','ol','li','blockquote','pre','code','strong','em','b','i','s','del','sup','sub','hr','a','img','figure','figcaption','table','thead','tbody','tr','td','th'];
function externalLink(value:string,base:string){
 if(!value)return null;
 try{const url=new URL(value,base);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url.href:null;}
 catch{return null;}
}

export default function RssArticleBody({article}:{article:FeedArticle}){
 const root=useRef<HTMLDivElement>(null),[inlineImage,setInlineImage]=useState(false),[hasContent,setHasContent]=useState(false);
 const content=article.content;
 useEffect(()=>{
  const host=root.current;
  if(!host||content?.format!=='html'){setInlineImage(false);setHasContent(false);return;}
  const fragment=DOMPurify.sanitize(content.value,{RETURN_DOM_FRAGMENT:true,ALLOWED_TAGS:tags,
   ALLOWED_ATTR:['href','src','alt','title','id','colspan','rowspan','start'],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false});
  const targets=new Map<string,string>();
  fragment.querySelectorAll('[id]').forEach((node,index)=>{
   const id=node.id,next='rss-article-anchor-'+index;
   if(!targets.has(id))targets.set(id,next);
   node.id=next;
  });
  fragment.querySelectorAll('a').forEach(anchor=>{
   const raw=anchor.getAttribute('href')||'';
   let hash='';try{if(raw.startsWith('#'))hash=decodeURIComponent(raw.slice(1));}catch{/* Use the external URL fallback. */}
   const local=targets.get(hash);
   if(local){anchor.href='#'+local;anchor.dataset.rssAnchor=local;return;}
   const href=externalLink(raw,article.url);
   if(!href){anchor.removeAttribute('href');return;}
   anchor.href=href;anchor.target='_blank';anchor.rel='noopener noreferrer';anchor.referrerPolicy='no-referrer';
  });
  fragment.querySelectorAll('img').forEach(image=>{
   const src=rssImageUrl(image.getAttribute('src')||'',article.url);
   if(!src){image.remove();return;}
   image.referrerPolicy='no-referrer';image.loading='lazy';image.src=src;
   image.addEventListener('error',()=>image.remove(),{once:true});
  });
  setInlineImage(Boolean(fragment.querySelector('img')));
  setHasContent(Boolean(fragment.textContent?.trim()||fragment.querySelector('img')));
  host.replaceChildren(fragment);
  return ()=>host.replaceChildren();
 },[content,article.url]);
 const imageUrl=rssImageUrl(article.imageUrl||'',article.url);
 return <>
  {imageUrl&&!inlineImage&&<img key={imageUrl} className={styles.hero} src={imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={event=>{event.currentTarget.hidden=true;}}/>}
  {content?.format==='html'&&<div ref={root} className={styles.articleBody} onClick={event=>{
   const target=(event.target as Element).closest('a[data-rss-anchor]') as HTMLAnchorElement|null;
   if(!target)return;
   const section=Array.from(event.currentTarget.querySelectorAll('[id]')).find(node=>node.id===target.dataset.rssAnchor);
   if(section){event.preventDefault();section.scrollIntoView({block:'start'});}
  }}/>}
  {content?.format==='text'?<p className={styles.articleText}>{content.value}</p>:!hasContent&&<p className={styles.articleText}>{article.summary||'订阅源未提供摘要。'}</p>}
  {content?.truncated&&<p className={styles.meta}>正文较长，可打开原文继续阅读。</p>}
 </>;
}
