'use client';
import {useState,useRef,useEffect} from 'react';
import {qualityNames,levels} from '@/lib/music/quality';
import {musicError} from '@/lib/music/api';
import {LoaderCircle,Pause,Play,Repeat,Settings2,SkipBack,SkipForward,Volume2} from 'lucide-react';
import Dialog from '../shared/Dialog';
import {useMusic} from './MusicProvider';
import NeteaseLogin from './NeteaseLogin';
import PlaylistView from './PlaylistView';
import SearchView from './SearchView';
import TrackList from './TrackList';
import MusicProgress from './MusicProgress';
import MusicArtwork from './MusicArtwork';

export default function MusicPanel(){
 const m=useMusic(),[tab,setTab]=useState<'playlists'|'search'|'queue'>('playlists');
 const settings=useRef<HTMLDetailsElement>(null),[qualities,show]=useState(false);
 useEffect(()=>{
  const close=(event:PointerEvent)=>{if(settings.current&&!settings.current.contains(event.target as Node))settings.current.open=false}
  document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close)
 },[])
 const connected=m.connection.enabled&&m.connection.connected&&!m.connection.requiresLogin;
 return <Dialog label="网易云音乐" className="music-dialog" onClose={()=>m.setOpen(false)}>
  <div className="music-panel">
   <header className="music-header">
    <div className="music-heading"><h2>音乐</h2><span className="music-connection">{connected?'已连接网易云':'让音乐陪着阅读'}</span></div>
    {connected&&<details className="music-settings" ref={settings} onToggle={e=>{if(!e.currentTarget.open)show(false)}} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();if(qualities)show(false);else e.currentTarget.open=false}}}><summary aria-label="音乐设置"><Settings2 size={17}/><span>设置</span></summary><div className="music-settings-menu">
     <button className="music-choice" aria-expanded={qualities} onClick={()=>show(!qualities)}>播放音质<span>{qualityNames[m.quality]} ﹀</span></button>
     {qualities&&<div className="music-levels" role="group" aria-label="播放音质">
     {(['auto',...levels] as const).map(level=><button key={level} aria-pressed={m.quality===level} onClick={()=>{m.setQuality(level);show(false)}}>{qualityNames[level]}</button>)}</div>}
     <button role="switch" aria-checked={m.lyricMode==='original'} disabled={m.compact} onClick={()=>m.configure({lyricMode:m.lyricMode==='off'?'original':'off'})}>显示歌词</button>
     <button role="switch" aria-checked={m.compact} onClick={()=>m.configure({compact:!m.compact})}>精简模式 <small>仅专辑封面</small></button>
     <button role="switch" aria-checked={m.remember} onClick={()=>m.configure({remember:!m.remember})}>恢复上次播放</button>
     <button onClick={()=>{if(confirm('断开网易云连接并清空播放队列？'))void m.disconnect();}}>断开连接</button>
     {m.currentTrack&&<button onClick={m.clear}>停止并清空</button>}
    </div></details>}
    {connected&&<nav className="music-tabs" aria-label="音乐内容">{Object.entries({playlists:'我的歌单',search:'搜索',queue:'队列'}).map(([v,label])=><button key={v} aria-label={label} aria-pressed={tab===v} onClick={()=>setTab(v as typeof tab)}>{label}{v==='queue'&&m.queue.length>0&&<small aria-hidden="true">{m.queue.length}</small>}</button>)}</nav>}
   </header>
   <div className="music-content" key={tab}>
    {m.connection.requiresLogin?<div className="music-empty"><h3>先登录朝生暮死</h3><p>使用「我的账户」登录邮箱账号后，就可以连接网易云音乐。</p></div>
     :!m.connection.enabled?<p role="status">{musicError(new Error(m.connection.configurationError||'MUSIC_UNCONFIGURED'))}</p>
     :!connected?<NeteaseLogin onConnected={()=>void m.refresh()}/>
     :tab==='playlists'?<PlaylistView/>:tab==='search'?<SearchView/>:m.queue.length?<><div className="music-section-heading"><h3>当前队列</h3><span>{m.queue.length} 首</span></div><TrackList items={m.queue}/></>:<div className="music-empty"><h3>还没有待播歌曲</h3><p>从歌单或搜索中选一首，这里的队列就会随之更新。</p><button className="music-subtle-button" onClick={()=>setTab('playlists')}>去我的歌单</button></div>}
   </div>
   <footer className="music-player-footer">
    {m.currentTrack?<div className="music-now">
     <div className="music-player-top"><div className="music-current-copy"><MusicArtwork key={m.currentTrack.id} url={m.currentTrack.coverUrl}/><div><h3 title={m.currentTrack.title}>{m.currentTrack.title}{m.actual&&<span className="music-quality">{qualityNames[m.actual]}</span>}</h3><p title={m.currentTrack.artists.join(' / ')}>{m.currentTrack.artists.join(' / ')}</p><small className="music-play-state">{m.loading?'正在加载音源':m.error?'播放遇到问题':m.playing?'正在播放':'已暂停'}{m.trial?' · 仅可试听':''}</small></div></div>
      <div className="music-transport"><button aria-label="上一首" onClick={()=>void m.previous()}><SkipBack/></button><button className="music-main-play" aria-label={m.loading?'正在加载音乐':m.playing?'暂停音乐':'播放音乐'} disabled={m.loading} onClick={()=>{if(m.playing)m.pause();else void m.resume();}}>{m.loading?<LoaderCircle className="music-spinner"/>:m.playing?<Pause/>:<Play/>}</button><button aria-label="下一首" onClick={()=>void m.next()}><SkipForward/></button></div>
     </div>
     <MusicProgress key={m.currentTrack.id}/>
     <div className="music-player-bottom"><button className="music-mode" aria-pressed={m.mode==='single'} onClick={()=>m.setMode(m.mode==='order'?'single':'order')}><Repeat size={14}/>{m.mode==='order'?'顺序播放':'单曲循环'}</button><label className="music-volume"><Volume2 size={15}/><span>音量</span><input aria-label="音乐音量" type="range" min={0} max={1} step=".01" value={m.volume} onChange={e=>m.setVolume(Number(e.target.value))}/></label></div>
    </div>:<p className="music-player-hint">选一首喜欢的歌，陪你读一会儿。</p>}
    {m.error&&<p role="alert" className="music-player-error">{m.error}</p>}
   </footer>
  </div>
 </Dialog>;
}
