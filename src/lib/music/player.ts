import {lower,type Level,type Quality} from './quality';
import type {MusicTrack,Playback} from './types';
import {requestAudioFocus} from './audio-focus';
import type {Source} from './memory';
export type PlayerState={source?:Source;quality:Quality;actual?:Level;queue:MusicTrack[];currentTrack:MusicTrack|null;playing:boolean;loading:boolean;volume:number;currentTime:number;duration:number;mode:'order'|'single';trial:boolean;error:string};
export const emptyPlayer=():PlayerState=>({source:undefined,actual:undefined,quality:'auto',queue:[],currentTrack:null,playing:false,loading:false,volume:.5,currentTime:0,duration:0,mode:'order',trial:false,error:''});
/** Audio lifecycle independent of React; every asynchronous result belongs to a generation and an identity. */
export class MusicPlayer{
 state=emptyPlayer();private offset=0;
 private sourceLevel?:Level;
 private generation=0;private abort:AbortController|null=null;private retries=0;private wanted=false;private listeners=new Set<(s:PlayerState)=>void>();
 constructor(private audio:HTMLAudioElement,private resolve:(id:string,signal:AbortSignal,level:Level)=>Promise<Playback>,private identity:()=>number){audio.volume=.5;audio.addEventListener('timeupdate',this.time);audio.addEventListener('loadedmetadata',this.time);audio.addEventListener('ended',this.ended);audio.addEventListener('error',this.failed);audio.addEventListener('pause',this.paused);}
 subscribe(fn:(s:PlayerState)=>void){this.listeners.add(fn);return()=>{this.listeners.delete(fn);};}
 private update(next:Partial<PlayerState>){this.state={...this.state,...next};for(const f of this.listeners)f(this.state);}
 private time=()=>{
 if(!this.audio.src)return;
 if(this.offset>0){
  if(!Number.isFinite(this.audio.duration)||!this.audio.duration)return;
  const offset=this.offset;this.offset=0;
  if(offset<this.audio.duration)try{this.audio.currentTime=offset}catch{this.update({error:'MUSIC_SEEK_UNAVAILABLE'})}
 }
 this.update({currentTime:Number.isFinite(this.audio.currentTime)?this.audio.currentTime:0,duration:Number.isFinite(this.audio.duration)&&this.audio.duration>0?this.audio.duration:this.state.duration});};
 private paused=()=>this.update({playing:false});
 private ended=()=>{if(!this.wanted)return;this.update({playing:false});if(this.state.mode==='single'&&this.state.currentTrack)void this.play(this.state.currentTrack,this.state.queue);else void this.next(true);};
 private failed=()=>{if(!this.wanted||!this.state.currentTrack||!this.audio.src||this.audio.error===null)return;const next=this.sourceLevel&&lower(this.sourceLevel);
 if(next&&[3,4].includes(this.audio.error?.code||0))void this.load(this.state.currentTrack,this.state.queue,this.state.currentTime,next);
 else if(this.retries++===0)void this.load(this.state.currentTrack,this.state.queue,this.state.currentTime,this.sourceLevel);else{this.pause();this.update({error:'MUSIC_UNPLAYABLE'});}};
 async play(track:MusicTrack,queue:MusicTrack[]=[track],source=queue===this.state.queue?this.state.source:undefined){this.state={...this.state,source};this.retries=0;await this.load(track,queue);}
 restore(track:MusicTrack,queue:MusicTrack[],seconds:number,source?:Source){
  this.update({currentTrack:track,queue,source,currentTime:seconds,duration:track.durationMs/1000})
 }
 setQuality(quality:Quality){
  if(quality===this.state.quality)return;
  const {currentTrack,queue,currentTime}=this.state;
  this.update({quality});
  if(!currentTrack)return;
  if(this.state.playing||this.state.loading){this.retries=0;void this.load(currentTrack,queue,currentTime)}
  else{this.pause();this.audio.removeAttribute('src');this.audio.load();this.update({actual:undefined})}
 }
 private async load(track:MusicTrack,queue:MusicTrack[],seconds=0,level:Level=this.state.quality==='auto'?'hires':this.state.quality){
  this.abort?.abort();const abort=this.abort=new AbortController(),token=++this.generation,identity=this.identity();this.offset=seconds;this.sourceLevel=undefined;this.wanted=true;this.audio.pause();this.audio.removeAttribute('src');this.audio.load();this.update({currentTrack:track,queue:queue.some(x=>x.id===track.id)?queue:[track,...queue],loading:true,playing:false,error:'',actual:undefined,currentTime:seconds,duration:0,trial:false});
  const valid=()=>token===this.generation&&identity===this.identity()&&!abort.signal.aborted;
  try{const result=await this.resolve(track.id,abort.signal,level);if(!valid())return;requestAudioFocus('music');this.sourceLevel=result.level??result.requested??level;this.audio.src=result.url;this.audio.load();this.update({trial:result.trial,actual:result.level});try{await this.audio.play();}catch(e){
   if(!valid())return;
   const next=lower(this.sourceLevel);
   if(next&&e instanceof Error&&e.name==='NotSupportedError'){await this.load(track,queue,seconds,next);return}
   this.update({error:'PLAY_DENIED',playing:false});return;}if(valid())this.update({playing:true});}
  catch(e){if(valid())this.update({error:e instanceof Error?e.message:'MUSIC_UNPLAYABLE',playing:false});}
  finally{if(valid())this.update({loading:false});}
 }
 pause(){this.wanted=false;this.generation++;this.abort?.abort();this.audio.pause();this.update({playing:false,loading:false});}
 async resume(){if(!this.state.currentTrack)return;if(!this.audio.src||this.state.error==='MUSIC_UNPLAYABLE'){this.retries=0;await this.load(this.state.currentTrack,this.state.queue,this.state.currentTime);return;}this.wanted=true;const token=++this.generation;requestAudioFocus('music');try{await this.audio.play();if(token===this.generation)this.update({playing:true,error:''});}catch{if(token===this.generation)this.update({playing:false,error:'PLAY_DENIED'});}}
 async next(ended=false){const i=this.state.queue.findIndex(x=>x.id===this.state.currentTrack?.id),track=this.state.queue[i+1];if(track)await this.play(track,this.state.queue);else if(ended)this.pause();}
 async previous(){if(this.state.currentTime>3){this.seek(0);return;}const i=this.state.queue.findIndex(x=>x.id===this.state.currentTrack?.id),track=this.state.queue[Math.max(0,i-1)];if(track)await this.play(track,this.state.queue);}
 seek(seconds:number){if(!this.audio.src&&!this.state.loading&&this.state.currentTrack&&Number.isFinite(seconds)){this.update({currentTime:Math.max(0,Math.min(seconds,this.state.duration))});return}const duration=this.audio.duration;if(this.state.loading||!this.audio.src||!Number.isFinite(seconds)||!Number.isFinite(duration)||duration<=0)return;try{this.audio.currentTime=Math.max(0,Math.min(duration,seconds));this.time();}catch{this.update({error:'MUSIC_SEEK_UNAVAILABLE'});}}
 setVolume(n:number){const volume=Math.max(0,Math.min(1,Number.isFinite(n)?n:0));this.audio.volume=volume;this.update({volume});}
 setMode(mode:'order'|'single'){this.update({mode});}
 clear(){this.pause();this.audio.removeAttribute('src');this.audio.load();this.update({...emptyPlayer(),quality:this.state.quality,volume:this.state.volume,mode:this.state.mode});}
 dispose(){this.clear();this.audio.removeEventListener('timeupdate',this.time);this.audio.removeEventListener('loadedmetadata',this.time);this.audio.removeEventListener('ended',this.ended);this.audio.removeEventListener('error',this.failed);this.audio.removeEventListener('pause',this.paused);this.listeners.clear();}
}
