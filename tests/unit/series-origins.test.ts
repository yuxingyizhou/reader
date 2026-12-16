import {it,expect} from 'vitest';
import type {Env} from '../../src/server/cloudflare/env';
import {allowsOpenList,canImportSeries} from '../../src/server/cloudflare/series/openlist';
const defaults={SERIES_PUBLIC_HTTPS:true,SERIES_OPENLIST_ORIGINS:''} as Env;
const site='https://books.example.org';
it('accepts public HTTPS domains by default only with the self-hosted transport',()=>{
 expect(canImportSeries(defaults)).toBe(true);
 expect(allowsOpenList(defaults,site)).toBe(true);
 expect(allowsOpenList(defaults,site+':8443')).toBe(true);
 expect(canImportSeries({} as Env)).toBe(false);
 for(const url of ['https://localhost','http://books.example.org','https://192.168.1.3','https://[::1]','https://dev.local',site+'/dav','https://x@books.example.org']){
  expect(allowsOpenList(defaults,url)).toBe(false);
 }
});
it('keeps configured restrictions and rejects malformed allowlists',()=>{
 const env={...defaults,SERIES_OPENLIST_ORIGINS:site};
 expect(allowsOpenList(env,site)).toBe(true);
 expect(allowsOpenList(env,'https://other.example.org')).toBe(false);
 expect(canImportSeries({...env,SERIES_OPENLIST_ORIGINS:'invalid'})).toBe(false);
});
