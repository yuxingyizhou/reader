import type {Actor,ApiRequest,Statement} from './protocol';
import type {DiscussionPost} from '../../lib/types';
import {one,read,statement,version} from './db';
import {write} from './reading/reading';
import {fail} from './errors';
import {canonical} from './receipts';
import {iso} from './clock';
import {hashInvite} from './rooms/rooms';
import {rateStatement} from './rate-limits';
type Identity={anonymous_id:string;alias:string};
type Post={id:string;user_id:string;book_id:string;slot:number;kind:'summary'|'reflection';body:string;excerpt:string;withdrawn:number;deleted:number;created_at:number;updated_at:number};
export async function requireBook(db:D1Database,id:unknown){if(typeof id!=='string'||!await one(db,'SELECT id FROM books WHERE id=?',[id]))fail('INVALID_BOOK');}
async function identityPlan(db:D1Database,actor:Actor,bookId:string):Promise<{identity:Identity;statements:Statement[]}>{
 const current=await one<Identity>(db,'SELECT anonymous_id,alias FROM anonymous_identities WHERE user_id=? AND book_id=?',[actor.userId,bookId]);if(current)return {identity:current,statements:[]};
 const places=['山间','月下','湖畔','林中','云边','夜航','春日','雪原'],names=['书客','微光','青叶','飞鸟','小鹿','拾页人','听雨者','远行者'];
 for(let attempt=0;attempt<3;attempt++){
  const id=crypto.randomUUID(),random=crypto.getRandomValues(new Uint8Array(2)),alias=`${places[random[0]%places.length]}${names[random[1]%names.length]} · ${id.slice(0,8)}`;
  if(await one(db,'SELECT user_id FROM anonymous_identities WHERE anonymous_id=? OR alias=?',[id,alias]))continue;
  return {identity:{anonymous_id:id,alias},statements:[statement('INSERT INTO anonymous_identities(user_id,book_id,anonymous_id,alias) VALUES(?,?,?,?)',actor.userId,bookId,id,alias)]};
 }fail('BUSY',503,true);
}
async function postJson(db:D1Database,actor:Actor,p:Post):Promise<DiscussionPost>{
 if(p.deleted)fail('POST_DELETED',409);const identity=await one<Identity>(db,'SELECT anonymous_id,alias FROM anonymous_identities WHERE user_id=? AND book_id=?',[p.user_id,p.book_id]);if(!identity)fail('SERVICE_UNAVAILABLE',503,true);
 return {id:p.id,body:p.body,excerpt:p.excerpt,kind:p.kind,createdAt:iso(p.created_at),updatedAt:iso(p.updated_at),alias:identity.alias,anonymousId:identity.anonymous_id,mine:p.user_id===actor.userId,withdrawn:!!p.withdrawn};
}
async function slots(db:D1Database,actor:Actor,bookId:string){return (await read<{slot:number}>(db,{sql:'SELECT slot FROM discussion_posts WHERE user_id=? AND book_id=? AND withdrawn=0 AND deleted=0',params:[actor.userId,bookId]})).map(p=>p.slot);}
function chooseSlot(used:number[],kind:string){if(kind==='reflection'){if(used.filter(s=>s<4).length<3)fail('REFLECTION_NOT_READY',409);if(used.includes(4))fail('SUMMARY_LIMIT',409);return 4;}const available=[1,2,3].find(s=>!used.includes(s));if(!available)fail('SUMMARY_LIMIT',409);return available;}
function textInput(a:Record<string,unknown>){
 if(typeof a.p_body!=='string'||!a.p_body.trim()||Array.from(a.p_body.trim()).length>6000)fail('INVALID_INPUT');const body=a.p_body.trim();
 const excerpt=a.p_excerpt===null||a.p_excerpt===undefined?Array.from(body.replace(/\s+/g,' ')).slice(0,200).join(''):typeof a.p_excerpt==='string'?a.p_excerpt.replace(/\s+/g,' ').trim():'';
 if(!excerpt||Array.from(excerpt).length>200)fail('INVALID_EXCERPT');return {body,excerpt};
}
export async function executeDiscussion(db:D1Database,actor:Actor,input:ApiRequest,now:number){
 if(typeof input.args.p_book_id==='string'&&await one(db,'SELECT book_id FROM private_books WHERE book_id=?',[input.args.p_book_id]))fail('PRIVATE_BOOK',403);
 const a=input.args,base=await version(db,'business');
 if(input.method==='discussion_list'){
  await requireBook(db,a.p_book_id);const plan=await identityPlan(db,actor,String(a.p_book_id));await write(db,plan.statements,base);
  const offset=Number(a.p_offset)||0;if(!Number.isInteger(offset)||offset<0||offset>100000)fail('INVALID_INPUT');
  const posts=await read<Post&Identity>(db,{sql:'SELECT p.*,i.anonymous_id,i.alias FROM discussion_posts p JOIN anonymous_identities i ON i.user_id=p.user_id AND i.book_id=p.book_id WHERE p.book_id=? AND p.deleted=0 AND (p.withdrawn=0 OR p.user_id=?) ORDER BY p.created_at DESC,p.id DESC LIMIT 30 OFFSET ?',params:[a.p_book_id,actor.userId,offset]});
  const used=await slots(db,actor,String(a.p_book_id));return {posts:posts.map(p=>({id:p.id,body:p.body,excerpt:p.excerpt,kind:p.kind,createdAt:iso(p.created_at),updatedAt:iso(p.updated_at),alias:p.alias,anonymousId:p.anonymous_id,mine:p.user_id===actor.userId,withdrawn:!!p.withdrawn})),usage:{summaries:used.filter(s=>s<4).length,reflection:used.includes(4)},identity:{id:plan.identity.anonymous_id,alias:plan.identity.alias}};
 }
 if(input.method==='publish_summary'){
  const {body,excerpt}=textInput(a),kind=String(a.p_kind??'summary');if(!['summary','reflection'].includes(kind)||typeof a.p_request_id!=='string'||!a.p_request_id||a.p_request_id.length>100)fail('INVALID_INPUT');
  const hash=await hashInvite(canonical({book:a.p_book_id,kind,body,excerpt}));
  const prior=await one<{payload_hash:string;post_id:string}>(db,'SELECT payload_hash,post_id FROM discussion_receipts WHERE user_id=? AND request_id=?',[actor.userId,a.p_request_id]);
  if(prior){const p=await one<Post>(db,'SELECT * FROM discussion_posts WHERE id=? AND user_id=?',[prior.post_id,actor.userId]);if(!p||p.deleted)fail('POST_DELETED',409);if(hash!==prior.payload_hash)fail('SEQ_CONFLICT',409);return postJson(db,actor,p);}
  await requireBook(db,a.p_book_id);const book=String(a.p_book_id),slot=chooseSlot(await slots(db,actor,book),kind),plan=await identityPlan(db,actor,book),id=crypto.randomUUID();
  await write(db,[...plan.statements,await rateStatement(db,`post:${actor.userId}`,20,now),statement('INSERT INTO discussion_posts(id,user_id,book_id,slot,kind,body,excerpt,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',id,actor.userId,book,slot,kind,body,excerpt,now,now),statement('INSERT INTO discussion_receipts(user_id,request_id,payload_hash,post_id) VALUES(?,?,?,?)',actor.userId,a.p_request_id,hash,id)],base);
  return postJson(db,actor,(await one<Post>(db,'SELECT * FROM discussion_posts WHERE id=?',[id]))!);
 }
 const p=await one<Post>(db,'SELECT * FROM discussion_posts WHERE id=?',[a.p_post_id]);if(!p||p.user_id!==actor.userId)fail('FORBIDDEN',403);
 if(input.method==='delete_summary'){await write(db,[statement("UPDATE discussion_posts SET body='',excerpt='',deleted=1,withdrawn=1,updated_at=? WHERE id=? AND user_id=?",now,p.id,actor.userId)],base);return null;}
 if(p.deleted)fail('POST_DELETED',409);
 if(input.method==='edit_summary'){
  const {body,excerpt}=textInput(a);if(typeof a.p_withdraw!=='boolean')fail('INVALID_INPUT');let slot=p.slot;
  if(p.withdrawn&&!a.p_withdraw)slot=chooseSlot(await slots(db,actor,p.book_id),p.kind);
  await write(db,[statement('UPDATE discussion_posts SET body=?,excerpt=?,slot=?,withdrawn=?,updated_at=? WHERE id=? AND user_id=?',body,excerpt,slot,a.p_withdraw?1:0,now,p.id,actor.userId)],base);return postJson(db,actor,{...p,body,excerpt,slot,withdrawn:a.p_withdraw?1:0,updated_at:now});
 }fail('UNKNOWN_METHOD',404);
}
