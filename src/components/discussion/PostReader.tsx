'use client';
import {useEffect,useRef} from 'react';
import type {Book,DiscussionPost} from '@/lib/types';
import MarkdownText from '../shared/MarkdownText';
export default function PostReader({post,book,onClose}:{post:DiscussionPost;book:Book;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=ref.current;dialog?.showModal();return()=>{dialog?.close();};},[]);
 return <dialog ref={ref} className="post-reader" aria-label="阅读体会全文" onClose={onClose}>
  <header className="post-reader-header"><div><small>《{book.title}》 · {post.kind==='reflection'?'后续感想':'阅读总结'}</small><p>{post.alias} · {new Date(post.createdAt).toLocaleDateString('zh-CN')}</p>{post.anonymousId&&<small className="anonymous-id">匿名 ID：{post.anonymousId}</small>}</div><button autoFocus aria-label="关闭全文" onClick={()=>ref.current?.close()}>关闭 ×</button></header>
  <div className="post-reader-body"><MarkdownText body={post.body}/></div>
 </dialog>;
}
