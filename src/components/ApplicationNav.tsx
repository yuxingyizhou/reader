'use client';
import Link from 'next/link';
import OverflowMenu from './OverflowMenu';
export default function ApplicationNav({active,onNavigate,onRoom,onRead,onAccount,onProfile}:{active:'library'|'reader'|'room';onNavigate?:(path:string)=>void;onRoom?:()=>void;onRead?:()=>void;onAccount:()=>void;onProfile?:()=>void}){
 const links=[{mode:'library',label:'书库',href:'/bookshelf'},{mode:'reader',label:'阅读',href:'/read'},{mode:'room',label:'书房',href:'/'}] as const;
 return <nav aria-label="主导航" className="application-nav">{links.map(link=><Link key={link.mode} href={link.href} aria-current={active===link.mode?'page':undefined} className={active===link.mode?'nav-active':''} onClick={event=>{const action=link.mode==='room'?onRoom:link.mode==='reader'?onRead:undefined;if(action||onNavigate){event.preventDefault();if(action)action();else onNavigate?.(link.href);}}}>{link.label}</Link>)}<span className="application-nav-divider"/><OverflowMenu label="账户与资料" account items={[...(onProfile?[{label:'个人资料',action:onProfile}]:[]),{label:'我的账户',action:onAccount}]}/></nav>;
}
