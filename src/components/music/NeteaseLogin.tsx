'use client';
import {useEffect,useRef,useState} from 'react';
import {musicApi,musicError} from '@/lib/music/api';
import type {QrChallenge} from '@/lib/music/types';
import {identityVersion} from '@/lib/auth-client';
export default function NeteaseLogin({onConnected}:{onConnected:()=>void}){
 const [qr,setQr]=useState<QrChallenge|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[expired,setExpired]=useState(false),request=useRef<AbortController|null>(null),ticket=useRef(0);
 useEffect(()=>()=>{ticket.current++;request.current?.abort();},[]);
 async function create(){const t=++ticket.current,v=identityVersion();request.current?.abort();const signal=(request.current=new AbortController()).signal;setQr(null);setBusy(true);setExpired(false);setMessage('');try{const q=await musicApi.createQr(signal);if(t===ticket.current&&v===identityVersion())setQr(q);}catch(e){if(!signal.aborted&&t===ticket.current)setMessage(musicError(e));}finally{if(t===ticket.current)setBusy(false);}}
 useEffect(()=>{if(!qr)return;const controller=new AbortController(),v=identityVersion();let timer:ReturnType<typeof setTimeout>|null=null,live=true;
  async function poll(){if(!live||v!==identityVersion())return;if(Date.now()>=Date.parse(qr!.expiresAt)){setExpired(true);setMessage('二维码已失效，请重新生成。');return;}try{const r=await musicApi.checkQr(qr!.id,controller.signal);if(!live||v!==identityVersion())return;if(r.state==='connected'){onConnected();return;}if(r.state==='expired'){setExpired(true);setMessage('二维码已失效，请重新生成。');return;}setMessage(r.state==='confirming'?'请在网易云 App 确认连接。':'用网易云 App 扫描二维码。');}catch(e){if(!live||controller.signal.aborted)return;setMessage(musicError(e));if(e instanceof Error&&['MUSIC_QR_EXPIRED','UNAUTHENTICATED'].includes(e.message)){setExpired(true);return;}}if(live)timer=setTimeout(()=>void poll(),2500);}
  timer=setTimeout(()=>void poll(),2500);return()=>{live=false;controller.abort();if(timer)clearTimeout(timer);};
 },[qr]);
 return <section className="music-login"><h3>连接你的网易云音乐</h3><p>用网易云 App 扫码。凭证只在服务器加密保存，本站不会展示网易账号资料。</p>{qr&&!expired&&<img className="music-qr" src={qr.image} alt="网易云连接二维码"/>}<button className="button primary" disabled={busy} onClick={()=>void create()}>{busy?'正在生成…':qr?'重新生成二维码':'生成连接二维码'}</button>{message&&<p role="status">{message}</p>}</section>;
}
