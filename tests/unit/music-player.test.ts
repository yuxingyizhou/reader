import {expect,it,vi} from 'vitest';
import {MusicPlayer} from '../../src/lib/music/player';
function deferred(){let resolve!:(value:any)=>void;const promise=new Promise<any>(r=>resolve=r);return {promise,resolve};}
const song={id:'1',title:'Song',artists:['A'],album:'Album',coverUrl:null,durationMs:120000};
function fixture(play=async()=>{}){const audio=Object.assign(new EventTarget(),{src:'',currentTime:0,duration:120,volume:1,play:vi.fn(play),pause:vi.fn(),load:vi.fn(),removeAttribute(name:string){if(name==='src')this.src='';}});return audio;}
it('does not pause the latest song when an earlier play promise completes late',async()=>{
 const held=deferred(),audio=fixture(),p=new MusicPlayer(audio as any,async id=>({url:'https://m701.music.126.net/'+id,trial:false,expiresAt:null}),()=>0);
 audio.play.mockImplementationOnce(()=>held.promise);
 const old=p.play(song);await vi.waitFor(()=>expect(audio.play).toHaveBeenCalledTimes(1));
 await p.play({...song,id:'2'});audio.pause.mockClear();held.resolve(undefined);await old;
 expect(audio.src).toBe('https://m701.music.126.net/2');expect(p.state.playing).toBe(true);
 expect(audio.pause).not.toHaveBeenCalled();p.dispose();
});
it('starts paused, ignores a late playback URL after clear and rejects autoplay accurately',async()=>{const audio=fixture(),held=deferred(),p=new MusicPlayer(audio as any,()=>held.promise,()=>0);expect(p.state.playing).toBe(false);const request=p.play(song,[song]);p.clear();held.resolve({url:'https://m701.music.126.net/song',trial:false,expiresAt:null});await request;expect(audio.src).toBe('');expect(p.state.queue).toEqual([]);expect(audio.play).not.toHaveBeenCalled();p.dispose();const denied=new MusicPlayer(fixture(async()=>{throw Error('denied');}) as any,async()=>({url:'https://m701.music.126.net/song',trial:false,expiresAt:null}),()=>0);await denied.play(song,[song]);expect(denied.state.playing).toBe(false);expect(denied.state.error).toBe('PLAY_DENIED');denied.dispose();});
it('bounds seeking, advances the queue, pauses, and rejects old identity responses',async()=>{let identity=0;const audio=fixture(),p=new MusicPlayer(audio as any,async()=>({url:'https://m701.music.126.net/song',trial:true,expiresAt:null}),()=>identity);await p.play(song,[song,{...song,id:'2'}]);expect(p.state.playing).toBe(true);p.seek(999);expect(audio.currentTime).toBe(120);await p.next();expect(p.state.currentTrack?.id).toBe('2');p.pause();expect(p.state.playing).toBe(false);p.setMode('single');await p.resume();audio.dispatchEvent(new Event('ended'));await new Promise(r=>setTimeout(r,0));expect(p.state.currentTrack?.id).toBe('2');p.dispose();const held=deferred(),old=new MusicPlayer(audio as any,()=>held.promise,()=>identity);const pending=old.play(song);identity++;held.resolve({url:'PRIVATE_OLD_URL',trial:false,expiresAt:null});await pending;expect(audio.src).not.toBe('PRIVATE_OLD_URL');old.dispose();});
it('retries a failed media URL only once',async()=>{const audio=fixture(),request=vi.fn(async()=>({url:'https://m701.music.126.net/song',trial:false,expiresAt:null})),p=new MusicPlayer(audio as any,request,()=>0);await p.play(song);audio.dispatchEvent(new Event('error'));await new Promise(r=>setTimeout(r,0));audio.dispatchEvent(new Event('error'));await new Promise(r=>setTimeout(r,0));expect(request).toHaveBeenCalledTimes(2);expect(p.state.playing).toBe(false);p.dispose();});
it('never resumes the previous song when the newly selected song fails',async()=>{const audio=fixture(),resolve=vi.fn(async(id:string)=>{if(id==='2')throw Error('MUSIC_UNPLAYABLE');return {url:'https://m701.music.126.net/song-a',trial:false,expiresAt:null};}),p=new MusicPlayer(audio as any,resolve,()=>0);await p.play(song);await p.play({...song,id:'2',title:'Song B'});expect(p.state.currentTrack?.id).toBe('2');expect(p.state.error).toBe('MUSIC_UNPLAYABLE');await p.resume();expect(resolve).toHaveBeenCalledTimes(3);expect(p.state.playing).toBe(false);expect(audio.src).not.toBe('https://m701.music.126.net/song-a');p.dispose();});
it('keeps explicit pause and mute when an old media error or ended event arrives',async()=>{const audio=fixture(),resolve=vi.fn(async()=>({url:'https://m701.music.126.net/song',trial:false,expiresAt:null})),p=new MusicPlayer(audio as any,resolve,()=>0);await p.play(song,[song,{...song,id:'2'}]);p.pause();audio.dispatchEvent(new Event('error'));audio.dispatchEvent(new Event('ended'));await new Promise(r=>setTimeout(r,0));expect(resolve).toHaveBeenCalledTimes(1);expect(p.state.playing).toBe(false);expect(p.state.currentTrack?.id).toBe('1');p.dispose();});
it('seeks precisely within the actual audio duration, including a short trial, without resuming paused audio',async()=>{const audio=fixture(),p=new MusicPlayer(audio as any,async()=>({url:'https://m701.music.126.net/song',trial:true,expiresAt:null}),()=>0);await p.play(song);audio.duration=30;p.pause();p.seek(90);expect(audio.currentTime).toBe(30);p.seek(18.7);expect(audio.currentTime).toBe(18.7);expect(p.state.duration).toBe(30);expect(p.state.playing).toBe(false);expect(audio.play).toHaveBeenCalledTimes(1);p.dispose();});
it('clears the previous timeline while resolving a different song and ignores seeks during loading',async()=>{const audio=fixture(),held=deferred(),p=new MusicPlayer(audio as any,async id=>id==='2'?held.promise:{url:'https://m701.music.126.net/song',trial:true,expiresAt:null},()=>0);await p.play(song);p.seek(50);const pending=p.play({...song,id:'2'});expect(p.state.duration).toBe(0);expect(p.state.trial).toBe(false);p.seek(70);expect(audio.currentTime).not.toBe(70);held.resolve({url:'https://m701.music.126.net/song-b',trial:false,expiresAt:null});await pending;p.dispose();});
import {defaults,saveMusic,readMusic} from '../../src/lib/music/memory';
it('restores paused and preserves position through quality changes and decode fallback',async()=>{
 const audio=fixture(), levels:string[]=[];
 const p=new MusicPlayer(audio as any,async(_,__,level)=>{
  levels.push(level);
  return {url:'https://m701.music.126.net/test',level,trial:false,expiresAt:null};
 },()=>0);
 const source={playlist:{id:'2',title:'Study',coverUrl:null,trackCount:1},page:1};
 p.restore(song,[song],23,source);
 expect(levels).toEqual([]);
 await p.resume();
 audio.dispatchEvent(new Event('loadedmetadata'));
 expect(audio.currentTime).toBe(23);
 Object.assign(audio,{error:{code:3}});
 audio.dispatchEvent(new Event('error'));
 await vi.waitFor(()=>expect(p.state.actual).toBe('lossless'));
 p.setQuality('exhigh');
 await vi.waitFor(()=>expect(p.state.actual).toBe('exhigh'));
 expect(levels).toEqual(['hires','lossless','exhigh']);
 expect(p.state.currentTime).toBe(23);
 p.clear();
 expect(p.state.source).toBeUndefined();
 expect(p.state.actual).toBeUndefined();
 p.dispose();
});
it('isolates music memory by account and binding and discards disabled history',()=>{
 const storage=new Map<string,string>();
 vi.stubGlobal('localStorage',{getItem:storage.get.bind(storage),setItem:storage.set.bind(storage)});
 try{
  const p=new MusicPlayer(fixture() as any,async()=>{throw Error()},()=>0);
  const track={...song,url:'signed-playback-url'};
  p.restore(track,[track],17);
  saveMusic('user1','a',defaults,p.state);
  expect(storage.get('user1')).not.toContain(track.url);
  expect(readMusic('user1','a').session?.seconds).toBe(17);
  expect(readMusic('user2','a').session).toBeUndefined();
  expect(readMusic('user1','b').session).toBeUndefined();
  saveMusic('user1','a',{...defaults,remember:false},p.state);
  expect(readMusic('user1','a').session).toBeUndefined();
  p.dispose();
 }finally{vi.unstubAllGlobals()}
});
