import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';

registerHooks({resolve(specifier, context, next) {
 if (specifier.startsWith('.') && context.parentURL && !specifier.endsWith('.ts')) {
  const target = new URL(specifier + '.ts', context.parentURL);
  if (existsSync(target)) return next(target.href, context);
 }
 return next(specifier, context);
}});

async function fixture(t){
 const path=new URL('../src/server/cloudflare/library/book-organizer.ts',import.meta.url);
 assert(existsSync(path),'Reader book organizer is required');
 const organizer=await import(path);
 const sql=new DatabaseSync(':memory:');
 t.after(()=>sql.close());
 sql.exec("CREATE TABLE user(id TEXT PRIMARY KEY); INSERT INTO user VALUES('owner'),('other'); CREATE TABLE shelf_entries(id TEXT PRIMARY KEY,user_id TEXT,metadata TEXT,status TEXT,hidden INTEGER)");
 for(const file of ['0015_library.sql','0023_book_organizer.sql']){
  sql.exec(readFileSync(new URL('../cloudflare/migrations/'+file,import.meta.url),'utf8'));
 }
 sql.prepare("INSERT INTO shelf_entries VALUES('book','owner',?,'want',0)").run(JSON.stringify({title:'City History',author:'Example Author',isbn:'9780306406157'}));
 const DB={prepare(query){return {bind(...values){return {all:async()=>({results:sql.prepare(query).all(...values)})}}}}};
 const env={DB,AUTH_SECRET:'local-test-secret-only-not-a-real-key-0123456789'};
 const fetcher=async(url,init)=>{
  if(url==='https://openlibrary.org/isbn/9780306406157.json'){
   return Response.json({key:'/books/OL123M',isbn_13:['9780306406157'],title:'City History',description:'A verified excerpt about a city.'});
  }
  assert.equal(url,'https://api.deepseek.com/chat/completions');
  assert.equal(init.headers.Authorization,'Bearer synthetic-key');
  const prompt=JSON.parse(init.body).messages[1].content;
  assert(!prompt.includes('owner')&&!prompt.includes('bookId'));
  return Response.json({choices:[{message:{content:'{"useExcerpt":true,"tagIds":["history"]}'}}]});
 };
 function commit(plan){for(const change of plan.statements)sql.prepare(change.sql).run(...change.params);return plan.result;}
 commit(await organizer.organizerSettingsChange(env,'owner',{revision:0,provider:'deepseek',model:'synthetic-model',
  key:'synthetic-key',terms:[{id:'history',kind:'topic',label:'历史',definition:'历史题材'}]}));
 return {sql,organizer,env,fetcher,commit};
}

test('acceptance skips a new manual intro and merges existing freeform tags',async t=>{
 const {sql,organizer,env,fetcher,commit}=await fixture(t);
 const preview=await organizer.generateBookProposal(env,'owner',{entryId:'book'},fetcher);
 assert.equal(preview.evidence.url,'https://openlibrary.org/books/OL123M');
 sql.exec(`UPDATE shelf_entries SET status='read',metadata=json_set(metadata,'$.intro','Manual intro') WHERE id='book';
   INSERT INTO library_entry_details(entry_id,owner_id,rating,tags_json,updated_at) VALUES('book','owner',4,'["My tag"]',1);`);
 const outcome=commit(await organizer.applyBookProposal(env,'owner',{token:preview.token,intro:true,tags:true},2));
 assert.deepEqual(outcome,{intro:'conflict',tags:'saved'});
 const book=sql.prepare("SELECT status,json_extract(metadata,'$.intro') AS intro FROM shelf_entries").get();
 assert.equal(book.status,'read');assert.equal(book.intro,'Manual intro');
 const detail=sql.prepare("SELECT rating,tags_json FROM library_entry_details").get();
 assert.equal(detail.rating,4);assert.deepEqual(JSON.parse(detail.tags_json),['My tag','历史']);
});

test('a proposal is scoped to its owner and its evidence is tied to the edition',async t=>{
 const {organizer,env,fetcher}=await fixture(t);
 const preview=await organizer.generateBookProposal(env,'owner',{entryId:'book'},fetcher);
 await assert.rejects(organizer.applyBookProposal(env,'other',{token:preview.token,intro:true,tags:false},2),/ORGANIZER_PROPOSAL/);
 await assert.rejects(organizer.generateBookProposal(env,'other',{entryId:'book'},fetcher),/FORBIDDEN/);
});

test('the normal shelf RPC accepts the missing-field filter',async()=>{
 const {validateRpc}=await import('../src/server/cloudflare/rpc-contracts.ts');
 assert.equal(validateRpc({method:'my_personal_shelf',args:{p_page:2,p_missing:'intro'}}).args.p_missing,'intro');
 assert.throws(()=>validateRpc({method:'my_removed_shelf',args:{p_missing:'intro'}}),/INVALID_INPUT/);
});
