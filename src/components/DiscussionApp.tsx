'use client';
import {useEffect,useRef,useState} from 'react';
import {initialize,configured,getClient,resetIdentity} from '@/lib/supabase';
import {booksApi,bookError} from '@/lib/books';
import {discussionDraft,excerptOf,textLength} from '@/lib/writing';
import type {Book,Discussion,DiscussionPost} from '@/lib/types';
import BookPicker from './BookPicker';
import MarkdownText from './MarkdownText';
import PostReader from './PostReader';

export default function DiscussionApp(){
 const [book,setBook]=useState<Book|null>(null),[data,setData]=useState<Discussion|null>(null),[choose,setChoose]=useState(false);
 const [body,setBody]=useState(''),[excerpt,setExcerpt]=useState(''),[edit,setEdit]=useState<DiscussionPost|null>(null),[reading,setReading]=useState<DiscussionPost|null>(null),[preview,setPreview]=useState(false);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[user,setUser]=useState(''),[offset,setOffset]=useState(0),[more,setMore]=useState(false);
 const [deleting,setDeleting]=useState<string|null>(null);
 const epoch=useRef(0),request=useRef(0);
 useEffect(()=>{
  let live=true,currentUser:string|null=null;
  const sync=async()=>{
   const token=++epoch.current;request.current++;setUser('');setBook(null);setData(null);setEdit(null);setBody('');setExcerpt('');setReading(null);setDeleting(null);setPreview(false);setChoose(false);setBusy(false);
   if(!configured()){setError('阅读服务尚未连接。');return;}
   try{const identity=await initialize();if(!live||token!==epoch.current)return;currentUser=identity.profile.id;setUser(identity.profile.id);const q=new URLSearchParams(location.search),requested=q.get('book');q.delete('book');history.replaceState(null,'',location.pathname+(q.size?'?'+q:'')+location.hash);if(requested&&/^[0-9a-f-]{36}$/i.test(requested)){const {data:chosen}=await getClient().from('books').select('id,title,author').eq('id',requested).maybeSingle();if(!live||token!==epoch.current)return;if(chosen){await load(chosen);return;}}setChoose(true);}catch(e){if(live&&token===epoch.current)setError(bookError(e));}
  };
  void sync();
  const sub=configured()?getClient().auth.onAuthStateChange((event,session)=>{
   const next=session?.user.id||null;if(['SIGNED_OUT','SIGNED_IN'].includes(event)&&next!==currentUser){currentUser=next;resetIdentity();epoch.current++;request.current++;setUser('');setBook(null);setData(null);setEdit(null);setBody('');setExcerpt('');setReading(null);setTimeout(()=>{if(live)void sync();},0);}
  }).data.subscription:null;
  return()=>{live=false;epoch.current++;request.current++;sub?.unsubscribe();};
 },[]);
 async function load(b:Book,skip=0){
  const token=epoch.current,n=++request.current;setBusy(true);setError('');
  try{const result=await booksApi.discussion(b.id,skip);if(token!==epoch.current||n!==request.current)return;setBook(b);setData(v=>({...result,posts:skip?[...(v?.posts||[]),...result.posts]:result.posts}));setOffset(skip);setMore(result.posts.length===30);setChoose(false);
  }catch(e){if(token===epoch.current&&n===request.current)setError(bookError(e));}finally{if(token===epoch.current&&n===request.current)setBusy(false);}
 }
 async function submit(e:React.FormEvent){
  e.preventDefault();if(!book||busy)return;const token=epoch.current,key=`discussion-pending:${user}:${book.id}`;setBusy(true);setError('');
  try{
   if(edit)await booksApi.edit(edit.id,body,edit.withdrawn,excerpt);
   else{
    const saved=sessionStorage.getItem(key),pending=saved?JSON.parse(saved):{id:crypto.randomUUID(),body:body.trim(),excerpt:excerpt.trim(),kind:(data?.usage.summaries||0)<3?'summary':'reflection'};
    const pendingExcerpt=pending.excerpt??excerptOf(pending.body);
    if(pending.body!==body.trim()||pendingExcerpt!==excerpt.trim())throw new Error('SEQ_CONFLICT');
    sessionStorage.setItem(key,JSON.stringify(pending));await booksApi.publish(book.id,pending.body,pending.kind,pending.id,pendingExcerpt);
    if(token!==epoch.current)return;sessionStorage.removeItem(key);
   }
   if(token!==epoch.current)return;
   if(edit)cancelEdit();
   else{sessionStorage.removeItem(`discussion:${user}:${book.id}`);setBody('');setExcerpt('');setPreview(false);setEdit(null);}
   await load(book);
  }catch(e){if(token===epoch.current){if(!edit&&/SUMMARY_LIMIT|REFLECTION_NOT_READY|INVALID_INPUT|INVALID_EXCERPT|INVALID_BOOK|PROFILE_REQUIRED|FORBIDDEN|RATE_LIMITED|POST_DELETED/.test(String(e))){sessionStorage.removeItem(key);await load(book);}if(token===epoch.current)setError(bookError(e));}}finally{if(token===epoch.current)setBusy(false);}
 }
 async function withdraw(post:DiscussionPost){
  if(!book||busy)return;const token=epoch.current;setBusy(true);setError('');
  try{await booksApi.edit(post.id,post.body,true,post.excerpt);if(token===epoch.current){if(edit?.id===post.id)cancelEdit();await load(book);}}
  catch(e){if(token===epoch.current)setError(bookError(e));}finally{if(token===epoch.current)setBusy(false);}
 }
 async function remove(post:DiscussionPost){
  if(!book||busy)return;const token=epoch.current;setBusy(true);setError('');
  try{await booksApi.deletePost(post.id);if(token!==epoch.current)return;if(edit?.id===post.id)cancelEdit();if(reading?.id===post.id)setReading(null);setDeleting(null);await load(book);}
  catch(e){if(token===epoch.current)setError(bookError(e));}finally{if(token===epoch.current)setBusy(false);}
 }
 function select(b:Book){
  const pending=sessionStorage.getItem(`discussion-pending:${user}:${b.id}`),draft=discussionDraft(pending||sessionStorage.getItem(`discussion:${user}:${b.id}`));
  setBody(draft.body);setExcerpt(draft.excerpt);setEdit(null);setReading(null);setDeleting(null);setPreview(false);void load(b);
 }
 function updateDraft(nextBody:string,nextExcerpt:string){setBody(nextBody);setExcerpt(nextExcerpt);if(book&&!edit)sessionStorage.setItem(`discussion:${user}:${book.id}`,JSON.stringify({body:nextBody,excerpt:nextExcerpt}));}
 function startEdit(post:DiscussionPost){setEdit(post);setBody(post.body);setExcerpt(post.excerpt??excerptOf(post.body));setPreview(false);setError('');}
 function cancelEdit(){setEdit(null);setPreview(false);if(book){const pending=sessionStorage.getItem(`discussion-pending:${user}:${book.id}`),draft=discussionDraft(pending||sessionStorage.getItem(`discussion:${user}:${book.id}`));setBody(draft.body);setExcerpt(draft.excerpt);}}
 const used=data?.usage.summaries||0,done=used===3&&data?.usage.reflection;
 const valid=Boolean(body.trim()&&excerpt.trim()&&textLength(body.trim())<=6000&&textLength(excerpt.trim())<=200);
 return <div className="site discussion-site">
  <header className="site-header"><a className="brand" href="/">纸间<small>SHIJIAN</small></a><nav><a href="/">共读书房</a><span className="nav-active">匿名讨论</span></nav></header>
  <main className="discussion-main"><div className="eyebrow">THOUGHTS BETWEEN THE PAGES</div><h1>读过之后，留下几句话。</h1><p className="discussion-intro">每本书使用独立的随机匿名名称和唯一 ID。私人笔记仍只属于你。</p>
   {book&&<div className="discussion-book"><div><h2>{book.title}</h2><p>{book.author}</p></div><button className="button secondary" disabled={busy} onClick={()=>setChoose(true)}>换一本书</button></div>}
   {choose&&user&&<section className="discussion-picker"><BookPicker key={user} onPick={select}/></section>}
   {book&&data&&!choose&&<div className="discussion-layout">
    <section className="discussion-posts"><h2>这本书的阅读体会</h2>{!data.posts.length&&<p className="empty-copy">还没有人写下体会，你可以留下第一篇。</p>}
     {data.posts.map(post=><article key={post.id} className={`discussion-post ${post.withdrawn?'withdrawn':''}`}>
      <header><strong>{post.alias}</strong><span>{post.kind==='reflection'?'后续感想':'阅读总结'}{post.mine?' · 我的':''}</span></header>
      {post.anonymousId&&<small className="anonymous-id">匿名 ID：{post.anonymousId}</small>}
      <p className="discussion-excerpt">{post.excerpt??excerptOf(post.body)}</p>
      <footer><time>{new Date(post.createdAt).toLocaleDateString('zh-CN')}</time><button className="read-post" onClick={()=>setReading(post)}>阅读全文</button>{post.withdrawn&&<span>已撤下 · 不占名额</span>}{post.mine&&<><button disabled={busy} onClick={()=>startEdit(post)}>编辑</button>{!post.withdrawn&&<button disabled={busy} onClick={()=>void withdraw(post)}>撤下</button>}<button disabled={busy} onClick={()=>setDeleting(post.id)}>删除</button></>}</footer>
      {post.mine&&deleting===post.id&&<div className="post-delete-confirm"><p>删除这篇内容？删除后会释放名额，文字无法恢复。</p><button disabled={busy} onClick={()=>void remove(post)}>确认删除</button><button disabled={busy} onClick={()=>setDeleting(null)}>取消</button></div>}
     </article>)}
     {more&&<button className="button secondary" disabled={busy} onClick={()=>void load(book,offset+30)}>更早的总结</button>}
    </section>
    <aside className="discussion-compose">
     {data.identity&&<div className="discussion-identity"><strong>{data.identity.alias}</strong><small className="anonymous-id">匿名 ID：{data.identity.id}</small><p className="small-copy">此身份在这本书中固定，换书后使用另一套。</p></div>}
     <h2>{edit?'修改我的内容':used<3?'写一篇阅读总结':'后来，又想到了什么？'}</h2><p className="small-copy">总结 {used} / 3 · 后续感想 {data.usage.reflection?1:0} / 1<br/>仅已发表内容占名额，撤下或删除会释放。</p>
     {done&&!edit?<p className="empty-copy">这本书的名额已用完。你可以编辑已有内容，或在私人笔记里继续记录。</p>:<form onSubmit={submit}>
      <label className="compose-label">简介<textarea required aria-label="阅读简介" rows={3} placeholder="为读者写一段简介，显示在讨论列表里。" value={excerpt} disabled={busy} onChange={e=>updateDraft(body,e.target.value)}/></label><small>{textLength(excerpt)} / 200 · 列表最多显示四行</small>
      <div className="compose-toolbar"><span>正文</span><button type="button" disabled={busy} onClick={()=>setPreview(!preview)}>{preview?'继续编辑':'预览排版'}</button></div>
      {preview?<div className="compose-preview"><MarkdownText body={body||'还没有写下正文。'}/></div>:<textarea required rows={10} aria-label="匿名阅读总结" placeholder="写下你的理解和体会…支持 Markdown 标题、列表、引用和代码。" value={body} disabled={busy} onChange={e=>updateDraft(e.target.value,excerpt)}/>}
      <small>{textLength(body)} / 6000 · 发表后公开可见</small><button className="button primary" disabled={busy||!valid}>{busy?'正在保存…':edit?'保存修改':used<3?'匿名发表总结':'追加一次后续感想'}</button>
      {edit&&<button type="button" disabled={busy} className="text-button" onClick={cancelEdit}>取消编辑</button>}
     </form>}
    </aside>
   </div>}
   {error&&<p className="inline-error" role="alert">{error}</p>}{busy&&<p className="small-copy">正在连接书友的文字…</p>}
  </main>
  {reading&&book&&<PostReader post={reading} book={book} onClose={()=>setReading(null)}/>}
  <footer className="site-footer">纸间 · 留给阅读与思考的空间。</footer>
 </div>;
}
