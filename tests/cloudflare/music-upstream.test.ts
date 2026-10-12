import {afterEach,describe,expect,it,vi} from 'vitest';
import {netease,toTrack,toPlaylist,toPlayback} from '../../src/server/cloudflare/music/upstream';
const env={NETEASE_API_BASE:'https://music-api.yuxingyizhou.top'} as any;
afterEach(()=>vi.unstubAllGlobals());
describe('music upstream boundary',()=>{
 it('drops account fields and validates media URLs',()=>{
  const raw={id:1,name:'Song',ar:[{name:'Artist',id:987}],al:{name:'Album',picUrl:'http://p1.music.126.net/a.jpg'},dt:120000,cookie:'PRIVATE',profile:{userId:99}};
  expect(toTrack(raw)).toEqual({id:'1',title:'Song',artists:['Artist'],album:'Album',coverUrl:'https://p1.music.126.net/a.jpg',durationMs:120000});
  expect(toPlaylist({id:2,name:'List',coverImgUrl:'https://evil.test/a',trackCount:5,creator:{nickname:'PRIVATE'}})).toEqual({id:'2',title:'List',coverUrl:null,trackCount:5});
  expect(()=>toPlayback({url:'https://evil.test/a.mp3'})).toThrow();
  expect(toPlayback({url:'http://m701.music.126.net/a.mp3',freeTrialInfo:{end:30}}).trial).toBe(true);
 });
 it('uses an explicit POST action and keeps credentials out of the URL',async()=>{
  const fetch=vi.fn(async()=>Response.json({code:200,data:[]}));vi.stubGlobal('fetch',fetch);
  await netease(env,'playback',{id:'1'},'PRIVATE');
  const [url,opts]=fetch.mock.calls[0] as any;expect(url).not.toContain('PRIVATE');expect(new URL(url).pathname).toBe('/song/url/v1');
  expect(opts.method).toBe('POST');expect(opts.body.get('cookie')).toBe('PRIVATE');expect(opts.body.get('level')).toBe('standard');expect(opts.body.has('unblock')).toBe(false);
  await expect(netease(env,'evil' as any,{})).rejects.toThrow();await expect(netease(env,'search',{proxy:'https://evil.test'})).rejects.toThrow();
 });
 it('rejects upstream failure, redirects, oversized JSON and malformed JSON without disclosing bodies',async()=>{
  for(const response of [new Response('PRIVATE',{status:404}),new Response(null,{status:302,headers:{location:'https://evil.test'}}),new Response('PRIVATE'),new Response('x'.repeat(2*1024*1024+1))]){
   vi.stubGlobal('fetch',vi.fn(async()=>response));await expect(netease(env,'search',{keywords:'piano'})).rejects.toThrow(/^MUSIC_UPSTREAM_/);
  }
 });
});
