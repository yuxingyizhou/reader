import {sha256Hex} from '../../../../lib/digest';
import type {Statement} from '../../protocol';
import type {RssDeletePreview,RssDeleteResult} from '../../../../lib/library/rss';
import {one,read,statement} from '../../db';
import {fail} from '../../errors';
import {keys,record,text} from '../validation';

type Source = {id:string;title:string;revision:number};
type History = {subscription_id:string;article_id:string;starred:number};

function scope(input:unknown){
 const value=record(input);
 keys(value,['all','group','ids','filter','emptyGroups']);
 if(Object.keys(value).length!==1)fail('INVALID_INPUT');
 if('emptyGroups' in value){
  if(value.emptyGroups!==true)fail('INVALID_INPUT');
  return {emptyGroups:true,group:null,condition:'0=1',params:[],requested:null};
 }
 if('all' in value){
  if(value.all!==true)fail('INVALID_INPUT');
  return {group:null,condition:'1=1',params:[],requested:null};
 }
 if('group' in value){
  const group=text(value.group,80,false)!;
  return {group,condition:'category=?',params:[group],requested:null};
 }
 if('ids' in value){
  if(!Array.isArray(value.ids)||value.ids.length===0||value.ids.length>1000)fail('INVALID_INPUT');
  const ids=[...new Set(value.ids.map(id=>text(id,100,false)!))].sort();
  return {group:null,condition:'id IN (SELECT value FROM json_each(?))',params:[JSON.stringify(ids)],requested:ids.length};
 }
 const filter=record(value.filter);
 keys(filter,['category','query']);
 const category=text(filter.category,80)||'', query=(text(filter.query,120)||'').toLowerCase();
 return {group:null,condition:"(?='' OR category=?) AND instr(lower(title||' '||COALESCE(author,'')),?)>0",
  params:[category,category,query],requested:null};
}

const unused=`NOT EXISTS (SELECT 1 FROM library_content_items c
 WHERE c.owner_id=library_rss_groups.owner_id AND c.kind='newsletter' AND c.category=library_rss_groups.name)`;
async function plan(db:D1Database,owner:string,input:unknown){
 const selection=scope(input);
 if(selection.emptyGroups){
  const rows=await read<{name:string}>(db,statement(
   'SELECT name FROM library_rss_groups WHERE owner_id=? AND '+unused+' ORDER BY name',owner));
  const names=rows.map(row=>row.name);
  const token=await sha256Hex(new TextEncoder().encode(JSON.stringify([owner,'emptyGroups',names])));
  const preview:RssDeletePreview={token,emptyGroups:names.length,sources:0,history:0,starred:0,published:0,sample:names.slice(0,5)};
  return {group:null,ids:'[]',preview,names};
 }
 const {group,condition,params,requested}=selection;
 if(group&&!await one(db,'SELECT 1 FROM library_rss_groups WHERE owner_id=? AND name=?',[owner,group]))fail('RSS_DELETE_CHANGED',409);
 const sources=await read<Source>(db,statement(
  "SELECT id,title,revision FROM library_content_items WHERE owner_id=? AND kind='newsletter' AND "+condition+" ORDER BY id",owner,...params
 ));
 if((!group&&!sources.length)||(requested!==null&&sources.length!==requested))fail('RSS_DELETE_CHANGED',409);
 const ids=JSON.stringify(sources.map(source=>source.id));
 const history=await read<History>(db,statement(
  `SELECT subscription_id,article_id,starred FROM library_rss_article_state
   WHERE subscription_id IN (SELECT value FROM json_each(?)) ORDER BY subscription_id,article_id`,ids
 ));
 const publication=await one<{revision:number;selected:number}>(db,`
  SELECT revision,(SELECT count(*) FROM json_each(selection_json,'$.contentIds')
    WHERE value IN (SELECT value FROM json_each(?))) AS selected
  FROM library_publications WHERE owner_id=?`,[ids,owner]);
 const published=publication?.selected||0;
 const tokenBytes=new TextEncoder().encode(JSON.stringify([owner,group,sources,history,published?publication:null]));
 const token=await sha256Hex(tokenBytes);
 const preview:RssDeletePreview={token,sources:sources.length,history:history.length,
  starred:history.reduce((sum,row)=>sum+row.starred,0),published,sample:sources.slice(0,5).map(source=>source.title)};
 return {group,ids,preview};
}

export async function previewRssDelete(db:D1Database,owner:string,input:Record<string,unknown>){
 keys(input,['selection']);
 return (await plan(db,owner,input.selection)).preview;
}

export async function confirmRssDelete(db:D1Database,owner:string,input:Record<string,unknown>){
 keys(input,['selection','token','requestId','keep']);
 const token=text(input.token,64,false)!, receiptId='rss-delete:'+text(input.requestId,80,false)!;
 if(typeof input.keep!=='boolean')fail('INVALID_INPUT');
 // The scope is normalized before comparison so a retry may send the IDs in a different order.
 const payload=JSON.stringify([scope(input.selection),token,input.keep]);
 const prior=await one<{payload:string;result:string}>(db,
  'SELECT payload,result FROM library_receipts WHERE owner_id=? AND request_id=?',[owner,receiptId]);
 if(prior){
  if(prior.payload!==payload)fail('SEQ_CONFLICT',409);
  return {result:JSON.parse(prior.result) as RssDeleteResult,statements:[] as Statement[]};
 }
 const {group,ids,preview,names}=await plan(db,owner,input.selection);
 if(token!==preview.token)fail('RSS_DELETE_CHANGED',409);
 const statements:Statement[]=[];
 if(input.keep&&preview.starred)statements.push(statement(`
  INSERT INTO library_rss_archives(owner_id,subscription_id,article_id,source_title,source_url,article_json,saved_at)
  SELECT c.owner_id,c.id,s.article_id,c.title,c.source_url,s.article_json,s.updated_at
  FROM library_content_items c JOIN library_rss_article_state s ON s.subscription_id=c.id
  WHERE c.owner_id=? AND c.kind='newsletter' AND s.starred=1 AND c.id IN (SELECT value FROM json_each(?))`,owner,ids));
 if(names)statements.push(statement(
  'DELETE FROM library_rss_groups WHERE owner_id=? AND name IN (SELECT value FROM json_each(?)) AND '+unused,owner,JSON.stringify(names)
 ));
 else statements.push(statement(
  "DELETE FROM library_content_items WHERE owner_id=? AND kind='newsletter' AND id IN (SELECT value FROM json_each(?))",owner,ids
 ));
 if(group)statements.push(statement('DELETE FROM library_rss_groups WHERE owner_id=? AND name=?',owner,group));
 const result:RssDeleteResult={sources:preview.sources,history:preview.history,kept:input.keep?preview.starred:0,removedIds:JSON.parse(ids) as string[]};
 statements.push(statement('INSERT INTO library_receipts(owner_id,request_id,payload,result) VALUES(?,?,?,?)',
  owner,receiptId,payload,JSON.stringify(result)));
 return {result,statements};
}
