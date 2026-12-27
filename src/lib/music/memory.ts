import type {MusicPlaylist,MusicTrack} from './types';
import type {PlayerState} from './player';
import {isLevel} from './quality';

export type Source={playlist:MusicPlaylist;page:number};
export const defaults={remember:true,compact:false,lyricMode:'original' as 'original'|'off'};
type Options=typeof defaults;
function artwork(url:unknown){
 if(typeof url!=='string'||url.length>4096)return null;
 try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/^(?:p\d+\.music\.126\.net|music\.163\.com)$/.test(u.hostname)?u.href:null}catch{return null}
}
const validId=(id:unknown)=>typeof id==='string'&&/^[1-9]\d{0,17}$/.test(id)
function track(t:MusicTrack):MusicTrack{
 if(!validId(t.id)||typeof t.title!=='string'||!Array.isArray(t.artists)||!t.artists.every(a=>typeof a==='string')||typeof t.album!=='string'||!Number.isFinite(t.durationMs))throw Error('Invalid track');
 return {id:t.id,title:t.title,album:t.album,artists:t.artists,coverUrl:artwork(t.coverUrl),durationMs:t.durationMs}
}
function source(s?:Source):Source|undefined{
 if(!s)return;
 const {playlist:p,page}=s;
 if(validId(p.id)&&typeof p.title==='string'&&Number.isFinite(p.trackCount)&&Number.isInteger(page)&&page>=1&&page<=200)
 return {playlist:{id:p.id,title:p.title,coverUrl:artwork(p.coverUrl),trackCount:p.trackCount},page}
}
export function readMusic(key:string,binding:string){
 let legacy=false;
 try{
 legacy=localStorage.getItem('reader-lyric-mode')==='off'
 const data=JSON.parse(localStorage.getItem(key)||'{}');
 const options:Options={remember:data.remember!==false,compact:data.compact===true,lyricMode:(data.lyricMode==='off'||(!data.lyricMode&&legacy))?'off':'original'}
 const quality=isLevel(data.quality)?data.quality:'auto' as const;
 const mode=data.mode==='single'?'single' as const:'order' as const;
 const volume=Number.isFinite(data.volume)&&data.volume>=0&&data.volume<=1?Number(data.volume):.5;
 const last=options.remember&&data.binding===binding?data.last:null;
 const queue:MusicTrack[]=Array.isArray(last?.queue)?last.queue.slice(0,50).map(track):[];
 const current=queue.find(t=>t.id===last?.id)
 return {options,quality,volume,mode,session:current?{current,queue,source:source(last.source),seconds:Number.isFinite(last.seconds)&&last.seconds>=0&&last.seconds<86400?Number(last.seconds):0}:undefined}
 }catch{return {options:{...defaults,lyricMode:legacy?'off' as const:'original' as const},quality:'auto' as const,mode:'order' as const,volume:.5,session:undefined}}
}
export function saveMusic(key:string,binding:string,options:Options,state:PlayerState){
 try{
 const {quality,mode,volume,currentTrack,queue,currentTime}=state;
 const last=options.remember&&currentTrack?{id:currentTrack.id,queue:queue.slice(0,50).map(track),source:source(state.source),seconds:currentTime}:undefined;
 localStorage.setItem(key,JSON.stringify({...options,binding,quality,mode,volume,last}))
 }catch{/* Storage can be disabled or full. Playback stays usable. */}
}
