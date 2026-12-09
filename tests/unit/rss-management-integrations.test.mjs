import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';

registerHooks({resolve(specifier,context,next){
 // OPML uses RSS URL validation. This fixture stays independent of the auth worker.
 if(specifier==='../auth'&&context.parentURL?.endsWith('/library/rss.ts')){
  return {url:'data:text/javascript,export function coordinator(){throw Error("unexpected coordinator call")}',shortCircuit:true};
 }
 if(specifier.startsWith('.')&&context.parentURL&&!specifier.endsWith('.ts')){
  const target=new URL(specifier+'.ts',context.parentURL);
  if(existsSync(target))return next(target.href,context);
 }
 return next(specifier,context);
}});

function fixture(t){
 const sql=new DatabaseSync(':memory:');
 t.after(()=>sql.close());
 sql.exec(`
  CREATE TABLE user(id TEXT PRIMARY KEY,banned INTEGER);
  INSERT INTO user VALUES('owner',0);
  CREATE TABLE shelf_entries(id TEXT PRIMARY KEY,user_id TEXT);
  CREATE TABLE session(id TEXT PRIMARY KEY,userId TEXT,expiresAt INTEGER);
  INSERT INTO session VALUES('session','owner',4102444800000);
  CREATE TABLE account_change_locks(user_id TEXT,expires_at INTEGER);
 `);
 for(const file of ['0015_library.sql','0018_rss_article_state.sql','0021_rss_feishu.sql','0022_rss_management.sql']){
  sql.exec(readFileSync(new URL('../../cloudflare/migrations/'+file,import.meta.url),'utf8'));
 }
 const DB={
  prepare(query){return {bind(...values){return {all:async()=>({results:sql.prepare(query).all(...values)}),
   run:async()=>({meta:{changes:Number(sql.prepare(query).run(...values).changes)}})};}};},
  async batch(statements){
   sql.exec('BEGIN');
   try{
    const result=[];
    for(const statement of statements)result.push(await statement.run());
    sql.exec('COMMIT');return result;
   }catch(error){sql.exec('ROLLBACK');throw error;}
  },
 };
 return {sql,DB,actor:{userId:'owner',sessionId:'session'}};
}

test('OPML still upgrades and deduplicates sources, and creates groups that remain when emptied',async t=>{
 const {rssImportChange,rssGroups}=await import('../../src/server/cloudflare/library/rss/rss-opml.ts');
 const {sql,DB}=fixture(t);
 const opml='<opml><body><outline text="News"><outline text="Title" xmlUrl="http://example.org/news"/><outline text="Duplicate" xmlUrl="https://example.org/news#again"/></outline></body></opml>';
 const change=await rssImportChange(DB,'owner',{opml,keepGroups:true},1);
 assert.deepEqual(change.result,{added:1,skipped:1,invalid:0});
 sql.prepare(change.statement.sql).run(...change.statement.params);
 assert.deepEqual((await rssImportChange(DB,'owner',{opml,keepGroups:true},2)).result,{added:0,skipped:2,invalid:0});
 const first=(await rssGroups(DB,'owner'))[0];
 assert.equal(first.name,'News');assert.equal(first.count,1);
 sql.exec("DELETE FROM library_content_items WHERE owner_id='owner'");
 assert.equal((await rssGroups(DB,'owner'))[0].count,0);
});

test('a Feishu run omits a source deleted during fetch and still sends the other source once',async t=>{
 const {routeFeishu,runFeishuDaily}=await import('../../src/server/cloudflare/library/rss/rss-feishu.ts');
 const {sql,DB,actor}=fixture(t);
 sql.exec(`INSERT INTO library_content_items(id,owner_id,kind,title,source_url,status,saved_at) VALUES
  ('removed','owner','newsletter','Removed','https://example.org/removed','following',1),
  ('active','owner','newsletter','Active','https://example.org/active','following',2)`);
 const env={DB,APP_ORIGIN:'https://reader.example.org',AUTH_SECRET:'local-mock-secret-not-a-real-secret-12345678',
  READING_COORDINATOR:{getByName:()=>({async rssDigestFeed(url){
   if(url.endsWith('/removed'))sql.exec("DELETE FROM library_content_items WHERE id='removed'");
   return {count:1,undated:0,articles:[{title:url.endsWith('/removed')?'Removed article':'Active article',url,publishedAt:null}]};
  }})}};
 const response=await routeFeishu(new Request('https://reader.example.org/api/library/rss/feishu',{
  method:'PATCH',body:JSON.stringify({enabled:true,time:'09:00',timezone:'UTC',revision:0,
   webhook:'https://open.feishu.cn/open-apis/bot/v2/hook/synthetic-test-token'}),
 }),env,actor);
 assert.equal(response.status,200);
 const {nextRunAt}=await response.json();
 const messages=[];
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(url,'https://open.feishu.cn/open-apis/bot/v2/hook/synthetic-test-token');
  messages.push(init.body);return Response.json({code:0});
 });
 await runFeishuDaily(env,nextRunAt);
 await runFeishuDaily(env,nextRunAt);
 assert.equal(messages.length,1);
 assert.match(messages[0],/Active article/);
 assert.doesNotMatch(messages[0],/Removed article/);
 const run=sql.prepare('SELECT status,source_count,article_count FROM library_rss_feishu_runs').get();
 assert.equal(run.status,'sent');assert.equal(run.source_count,1);assert.equal(run.article_count,1);
});
