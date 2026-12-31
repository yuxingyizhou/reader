'use client';
import {useEffect,useState} from 'react';
export default function Failure({error,reset}:{error:Error&{digest?:string};reset:()=>void}){
 const [catalog,set]=useState('');
 useEffect(()=>{
  const url=new URL(location.href);
  if(url.pathname.startsWith('/shelf-public')){
   url.searchParams.set('atlas','0');url.searchParams.delete('book');set(url.href);
  }
  try{
   const key='reader:chunk:'+location.pathname;
   if(/ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Failed to load chunk/i.test(error.name+' '+error.message)&&Date.now()-Number(sessionStorage.getItem(key))>60000){
    sessionStorage.setItem(key,String(Date.now()));location.reload();
   }
  }catch{}
 },[error]);
 return <main style={{minHeight:'100dvh',display:'grid',placeContent:'center',textAlign:'center',padding:'1rem',boxSizing:'border-box',background:'var(--color-bg,#f4efe3)',color:'var(--color-text,#29463b)'}}>
  <div style={{fontFamily:'Songti SC,SimSun,serif'}}>朝生暮死</div>
  <h1 style={{fontSize:26}}>{catalog?'书库暂时无法打开':'页面暂时无法打开'}</h1>
  <p>请检查网络连接，或稍后重试。</p>
  <div style={{display:'flex',gap:16,justifyContent:'center',alignItems:'center',flexWrap:'wrap'}}>
   <button style={{background:'var(--color-primary,#29463b)',color:'white',border:0,padding:'12px 22px',cursor:'pointer'}} onClick={()=>location.reload()}>重新加载</button>
   {catalog&&<a style={{color:'inherit'}} href={catalog}>打开普通书架</a>}
   <button onClick={()=>history.length>1?history.back():reset()}>返回上一页</button>
  </div>{error.digest&&<small>错误编号 {error.digest}</small>}
 </main>;
}
