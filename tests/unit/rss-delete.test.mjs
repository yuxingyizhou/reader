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

async function fixture(t) {
 const module = new URL('../../src/server/cloudflare/library/rss/rss-delete.ts', import.meta.url);
 assert(existsSync(module), 'RSS deletion planner is required');
 const {previewRssDelete,confirmRssDelete} = await import(module);
 const sql = new DatabaseSync(':memory:');
 t.after(() => sql.close());
 sql.exec("CREATE TABLE user(id TEXT PRIMARY KEY); CREATE TABLE shelf_entries(id TEXT, user_id TEXT); INSERT INTO user VALUES('owner'),('other')");
 for (const file of ['0015_library.sql','0018_rss_article_state.sql','0022_rss_management.sql']) {
  sql.exec(readFileSync(new URL('../../cloudflare/migrations/'+file,import.meta.url),'utf8'));
 }
 const add = sql.prepare("INSERT INTO library_content_items(id,owner_id,kind,title,category,status,saved_at) VALUES(?,?,'newsletter',?,?,'following',1)");
 const ids = Array.from({length:4},(_,i)=>'00000000-0000-0000-0000-00000000000'+i);
 add.run(ids[0],'owner','Alpha','News');
 add.run(ids[1],'owner','Beta','News');
 add.run(ids[2],'other','Other','News');
 add.run(ids[3],'owner','Gamma','Elsewhere');
 const mark = sql.prepare("INSERT INTO library_rss_article_state VALUES(?,?,?,NULL,NULL,?,1)");
 mark.run(ids[0],'first','{"title":"first"}',1);
 mark.run(ids[0],'second','{"title":"second"}',0);
 const db = {prepare(query){return {bind(...values){return {all:async()=>({results:sql.prepare(query).all(...values)})}}}}};
 const confirm = async (selection, token, keep, requestId='retry') => {
  const plan = await confirmRssDelete(db,'owner',{selection,token,keep,requestId});
  sql.exec('BEGIN');
  try {
   for (const change of plan.statements) sql.prepare(change.sql).run(...change.params);
   sql.exec('COMMIT');
  } catch(error) {
   sql.exec('ROLLBACK');
   throw error;
  }
  return plan.result;
 };
 return {sql, ids, preview:selection=>previewRssDelete(db,'owner',{selection}), confirm};
}

test('selected sources leave an empty group and retry without archiving twice', async t => {
 const {sql,ids,preview,confirm}=await fixture(t);
 const selection={ids:ids.slice(0,2)};
 const view=await preview(selection);
 assert.deepEqual([view.sources,view.history,view.starred],[2,2,1]);
 const result=await confirm(selection,view.token,true);
 assert.deepEqual(await confirm(selection,view.token,true),result);
 assert.equal(sql.prepare("SELECT count(*) AS n FROM library_rss_archives").get().n,1);
 assert.equal(sql.prepare("SELECT count(*) AS n FROM library_rss_groups WHERE owner_id='owner' AND name='News'").get().n,1);
 assert.equal(sql.prepare("SELECT count(*) AS n FROM library_content_items").get().n,2);
});

test('a group delete rejects a changed star set with the same count and then removes the whole group', async t => {
 const {sql,ids,preview,confirm}=await fixture(t);
 const selection={group:'News'};
 const view=await preview(selection);
 sql.prepare('UPDATE library_rss_article_state SET starred=1-starred WHERE subscription_id=?').run(ids[0]);
 await assert.rejects(confirm(selection,view.token,false),/RSS_DELETE_CHANGED/);
 const current=await preview(selection);
 assert.equal(current.starred,1);
 await confirm(selection,current.token,false);
 assert.equal(sql.prepare("SELECT count(*) AS n FROM library_rss_archives").get().n,0);
 assert.equal(sql.prepare("SELECT count(*) AS n FROM library_rss_groups WHERE name='News'").get().n,1);
 assert.equal(sql.prepare("SELECT count(*) AS n FROM library_rss_article_state").get().n,0);
});

test('filtered select-all does not delete other group members or the group', async t => {
 const {sql,ids,preview,confirm}=await fixture(t);
 const selection={filter:{category:'News',query:'ALP'}};
 const view=await preview(selection);
 assert.equal(view.sources,1);
 await confirm(selection,view.token,true);
 assert(sql.prepare("SELECT id FROM library_content_items WHERE id=?").get(ids[1]));
 assert(sql.prepare("SELECT name FROM library_rss_groups WHERE owner_id='owner' AND name='News'").get());
});

test('another account’s subscriptions cannot be confirmed', async t => {
 const {ids,preview}=await fixture(t);
 await assert.rejects(preview({ids:[ids[2]]}),/RSS_DELETE_CHANGED/);
});

test('empty group cleanup excludes paused sources and other owners, rechecks and supports retries',async t=>{
 const {sql,preview,confirm}=await fixture(t);
 sql.exec("UPDATE library_content_items SET status='paused' WHERE title='Gamma'; INSERT INTO library_rss_groups(owner_id,name) VALUES('owner','Unused'),('other','Unused')");
 const selection={emptyGroups:true};
 const view=await preview(selection);
 assert.equal(view.emptyGroups,1);
 sql.exec("UPDATE library_content_items SET category='Unused' WHERE title='Alpha'");
 await assert.rejects(confirm(selection,view.token,false),/RSS_DELETE_CHANGED/);
 sql.exec("UPDATE library_content_items SET category='News' WHERE title='Alpha'");
 const result=await confirm(selection,view.token,false);
 assert.deepEqual(await confirm(selection,view.token,false),result);
 assert.equal((await preview(selection)).emptyGroups,0);
 assert.equal(sql.prepare("SELECT owner_id FROM library_rss_groups WHERE name='Unused'").get().owner_id,'other');
 assert.equal(sql.prepare("SELECT count(*) n FROM library_content_items").get().n,4);
 assert.equal(sql.prepare("SELECT count(*) n FROM library_rss_article_state").get().n,2);
 assert(sql.prepare("SELECT name FROM library_rss_groups WHERE name='Elsewhere'").get());
});
