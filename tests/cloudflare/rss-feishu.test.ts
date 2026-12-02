import {describe,expect,it} from 'vitest';
import {createHmac} from 'node:crypto';
import {articlesInWindow,digestPayload,feishuSign,localDay,scheduleNext,validateWebhook} from '../../src/server/cloudflare/library/rss-feishu';
describe('RSS Feishu digest',()=>{
 it('schedules in the selected timezone and handles midnight',()=>{
  const now=Date.parse('2026-12-01T23:59:00Z');
  expect(scheduleNext(now,'08:00','Asia/Shanghai')).toBe(Date.parse('2026-12-02T00:00:00Z'));
  expect(scheduleNext(now,'00:00','UTC')).toBe(Date.parse('2026-12-02T00:00:00Z'));
  expect(localDay(now,'Asia/Tokyo')).toBe('2026-12-02');
  expect(()=>scheduleNext(now,'24:00','UTC')).toThrow();
 });
 it('rejects arbitrary webhook hosts, redirects and credentials in URL',()=>{
  expect(validateWebhook('https://open.feishu.cn/open-apis/bot/v2/hook/12345678-1234-1234-1234-123456789012')).toContain('open.feishu.cn');
  for(const url of ['https://example.org/hook','https://open.feishu.cn.evil.test/open-apis/bot/v2/hook/12345678-1234-1234','https://open.feishu.cn/open-apis/bot/v2/hook/12345678-1234-1234?x=1'])expect(()=>validateWebhook(url)).toThrow();
 });
 it('matches the official empty-message HMAC signature',async()=>{
  expect(await feishuSign('1700000000','secret')).toBe(createHmac('sha256','1700000000\nsecret').update('').digest('base64'));
 });
 it('uses a non-overlapping 24 hour publication window',()=>{
  const end=Date.parse('2026-12-02T00:00:00Z');
  const item=(id:string,publishedAt:string|null)=>({id,title:id,url:'https://example.org/'+id,publishedAt,summary:''});
  const items=[item('old','2026-12-01T00:00:00Z'),item('new','2026-12-01T00:00:01Z'),item('end','2026-12-02T00:00:00Z'),item('future','2026-12-02T00:00:01Z'),item('unknown',null)];
  expect(articlesInWindow(items,end).map(a=>a.id)).toEqual(['new','end']);
  expect(JSON.stringify(digestPayload('2026-12-02',[{title:'Test',articles:articlesInWindow(items,end),failed:false,undated:1}],0,'https://reader.example.org'))).toContain('新增 2 篇');
 });
});
