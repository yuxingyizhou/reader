import {describe,it,expect,vi} from 'vitest';
import {normalizeWereadAnnual,loadWereadAnnual,shanghaiYear} from '../src/lib/weread/annual';
describe('WeRead annual statistics',()=>{
 it('uses Shanghai year boundaries including the first eight hours of January',async()=>{
  expect(shanghaiYear(Date.parse('2026-12-31T15:59:59Z'))).toBe(2026);
  expect(shanghaiYear(Date.parse('2026-12-31T16:00:00Z'))).toBe(2027);
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-31T16:00:00Z'));
  try{expect((await loadWereadAnnual('wrk-test',2027,{fetcher:(async()=>Response.json({totalReadTime:0})) as typeof fetch,signal:new AbortController().signal})).year).toBe(2027);}finally{vi.useRealTimers();}
 });
 it('uses authoritative seconds and does not infer totals from truncated buckets',()=>{
  const r=normalizeWereadAnnual({totalReadTime:28260,readDays:20,readTimes:{[Date.UTC(2025,0,1)/1000]:60},preferTime:Array.from({length:24},(_,i)=>i),preferAuthor:[{name:'x',readTime:'5小时30分钟',user:{secret:'private'}}],readLongest:[{book:{bookId:'b',title:'Book',author:'Writer',cover:'https://example.com'},readTime:500}]},2025,0);
  expect(r.totalReadSeconds).toBe(28260);expect(r.months[0]).toBe(60);expect(r.months[1]).toBeNull();expect(r.hourly.find(x=>x.hour===0)?.seconds).toBe(18);expect(JSON.stringify(r)).not.toContain('secret');expect(JSON.stringify(r)).not.toContain('https://');
 });
 it('rejects missing or invalid totals rather than showing zero',()=>{
  for(const totalReadTime of [undefined,-1,'300',Infinity])expect(()=>normalizeWereadAnnual({totalReadTime},2025)).toThrow('UPSTREAM_INVALID');
 });
 it('excludes buckets outside requested year and keeps unknown daily data empty',()=>{
  const r=normalizeWereadAnnual({totalReadTime:0,readTimes:{[Date.UTC(2024,0,1)/1000]:10},readDays:0},2025);
  expect(r.months.every(x=>x===null)).toBe(true);expect(r.daily).toEqual([]);
 });
 it('calls official annual endpoint with Unix seconds and never forwards redirects',async()=>{
  const fetcher=vi.fn(async()=>Response.json({totalReadTime:3600,readDays:1,upgrade_info:{}}));
  const r=await loadWereadAnnual('wrk-test',2025,{fetcher:fetcher as typeof fetch,signal:new AbortController().signal});
  expect(r.totalReadSeconds).toBe(3600);const req=fetcher.mock.calls[0] as unknown as [string,RequestInit];
  const b=JSON.parse(String(req[1].body));expect(b.api_name).toBe('/readdata/detail');expect(b.mode).toBe('annually');expect(b.baseTime).toBeLessThan(1e11);expect(req[1].redirect).toBe('manual');
 });
 it('sanitizes provider authentication errors',async()=>{
  await expect(loadWereadAnnual('wrk-test',2025,{fetcher:(async()=>new Response('secret', {status:401})) as typeof fetch,signal:new AbortController().signal})).rejects.toThrow('KEY_REJECTED');
 });
});
