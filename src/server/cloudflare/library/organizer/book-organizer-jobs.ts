import type {OrganizerActivity,OrganizerBookSummary,OrganizerField,OrganizerJob} from '../../../../lib/library/book-organizer';
import type {Env} from '../../env';
import {one,read,statement,version} from '../../db';
import {fail,mapError} from '../../errors';
import {write} from '../../reading/reading';
import {OrganizerCatalogRetry} from './book-organizer-evidence';
import {automation,previewOrganizer} from './book-organizer';
import {planOrganizerWrite} from './book-organizer-write';
import {keys,text} from '../validation';

type JobRow={owner_id:string;entry_id:string;attempts:number;cache_only:number;automatic:number;target:OrganizerField|'all'};
const targetFields=(target:JobRow['target'])=>({intro:target==='all'||target==='intro',category:target==='all'||target==='category',tags:target==='all'||target==='tags'});
const leaseMs=15*60*1000;
const missing={
 intro:"trim(coalesce(json_extract(e.metadata,'$.intro'),''))='' AND coalesce(e.epub_intro,'')=''",
 category:"trim(coalesce(d.category,''))=''",
 tags:"coalesce(json_array_length(d.tags_json),0)=0"
};
export async function organizerBooks(db:D1Database,owner:string,q:string,page:number){
 const query=text(q,120)||'';
 if(!Number.isSafeInteger(page)||page<1||page>2000)fail('INVALID_INPUT');
 const filter="FROM shelf_entries e WHERE e.user_id=? AND e.hidden=0 AND instr(lower(json_extract(e.metadata,'$.title')||' '||coalesce(json_extract(e.metadata,'$.author'),'')),lower(?))>0";
 const [rows,total]=await Promise.all([
  read<{id:string;title:string;author:string;isbn:string|null}>(db,statement(
   "SELECT id,json_extract(metadata,'$.title') title,json_extract(metadata,'$.author') author,json_extract(metadata,'$.isbn') isbn "+filter+
   " ORDER BY added_at DESC,id LIMIT 30 OFFSET ?",owner,query,(page-1)*30)),
  one<{count:number}>(db,'SELECT count(*) count '+filter,[owner,query])
 ]);
 return {rows,total:total?.count||0};
}
function batchFilter(owner:string,input:Record<string,unknown>){
 keys(input,['entryIds','field','q']);
 const field=input.field??'all';
 if(field!=='all'&&field!=='intro'&&field!=='category'&&field!=='tags')fail('INVALID_INPUT');
 const ids=input.entryIds??[];
 if(!Array.isArray(ids)||ids.length>50)fail('INVALID_INPUT');
 const selected=JSON.stringify(ids.map(value=>text(value,100,false)));
 const filter:OrganizerField[]=field==='all'?Object.keys(missing) as OrganizerField[]:[field as OrganizerField];
 const conditions=filter.map(key=>"("+missing[key]+" AND NOT EXISTS (SELECT 1 FROM library_organizer_field_locks l WHERE l.owner_id=e.user_id AND l.entry_id=e.id AND l.field='"+key+"'))");
 return {sql:`FROM shelf_entries e LEFT JOIN library_entry_details d ON d.entry_id=e.id AND d.owner_id=e.user_id
  WHERE e.user_id=? AND e.hidden=0 AND (json_array_length(?)=0 OR e.id IN (SELECT value FROM json_each(?)))
   AND instr(lower(json_extract(e.metadata,'$.title')||' '||coalesce(json_extract(e.metadata,'$.author'),'')),lower(?))>0
   AND (${conditions.join(' OR ')})`,args:[owner,selected,selected,text(input.q,120)||'']};
}
async function batchTotal(db:D1Database,owner:string,input:Record<string,unknown>){
 const {sql,args}=batchFilter(owner,input);
 return (await one<{count:number}>(db,'SELECT count(*) count '+sql,args))?.count||0;
}
export async function previewOrganizerBatch(db:D1Database,owner:string,input:Record<string,unknown>){
 const {sql,args}=batchFilter(owner,input);
 const [total,examples]=await Promise.all([
  batchTotal(db,owner,input),
  read<OrganizerBookSummary>(db,statement(`SELECT e.id,json_extract(e.metadata,'$.title') title,
   json_extract(e.metadata,'$.author') author,json_extract(e.metadata,'$.isbn') isbn ${sql} ORDER BY e.added_at DESC,e.id LIMIT 12`,...args))
 ]);
 return {total,cacheOnly:total>30,examples};
}
export async function enqueueOrganizerBatch(db:D1Database,owner:string,input:Record<string,unknown>,now:number){
 const flags=await automation(db,owner);
 if(!flags?.pilot_verified_at)fail('ORGANIZER_PILOT_REQUIRED',409);
 const {sql,args}=batchFilter(owner,input);
 const total=await batchTotal(db,owner,input);
 const result={total,cacheOnly:total>30};
 return {result,statements:[statement(`INSERT INTO library_organizer_jobs(owner_id,entry_id,status,available_at,cache_only,target)
  SELECT e.user_id,e.id,'queued',?,?,? ${sql}
  ON CONFLICT(owner_id,entry_id) DO UPDATE SET status='queued',reason=NULL,attempts=0,available_at=excluded.available_at,
   lease=NULL,cache_only=excluded.cache_only,automatic=0,target=excluded.target WHERE library_organizer_jobs.status NOT IN ('queued','running')`,
  now,Number(result.cacheOnly),input.field??'all',...args)]};
}
export async function organizerActivity(db:D1Database,owner:string):Promise<OrganizerActivity>{
 const [jobs,audits,pending]=await Promise.all([
  read<OrganizerJob>(db,statement(`SELECT j.entry_id entryId,json_extract(e.metadata,'$.title') title,j.status,j.reason
   FROM library_organizer_jobs j JOIN shelf_entries e ON e.id=j.entry_id
   WHERE j.owner_id=? AND e.hidden=0 ORDER BY CASE j.status WHEN 'needs_review' THEN 0 WHEN 'failed' THEN 1 WHEN 'queued' THEN 2 WHEN 'running' THEN 2 ELSE 3 END,j.available_at DESC LIMIT 60`,owner)),
  read<{id:string;entryId:string;title:string;fields:string;createdAt:number;undoneAt:number|null}>(db,statement(`SELECT a.id,a.entry_id entryId,
   json_extract(e.metadata,'$.title') title,a.created_at createdAt,a.undone_at undoneAt,
   (SELECT json_group_array(field) FROM library_organizer_audit_fields WHERE audit_id=a.id) fields
   FROM library_organizer_audits a JOIN shelf_entries e ON e.id=a.entry_id
   WHERE a.owner_id=? ORDER BY a.created_at DESC LIMIT 40`,owner)),
  one<{count:number}>(db,"SELECT count(*) count FROM library_organizer_jobs WHERE owner_id=? AND status IN ('queued','running')",[owner])
 ]);
 return {jobs,audits:audits.map(row=>({...row,fields:JSON.parse(row.fields) as OrganizerField[]})),pending:pending?.count||0};
}
export async function organizerReceipt(db:D1Database,owner:string,id:string){
 const row=await one<{evidence:string}>(db,'SELECT evidence FROM library_organizer_audits WHERE id=? AND owner_id=?',[id,owner]);
 if(!row)fail('NOT_FOUND',404);
 return {evidence:JSON.parse(row.evidence),fields:await read<{field:OrganizerField;before_value:string;after_value:string;active:number;public_active:number}>(db,
  statement('SELECT field,before_value,after_value,active,public_active FROM library_organizer_audit_fields WHERE audit_id=?',id))};
}

export async function processOrganizerJobs(env:Env,limit=2,fetcher=fetch,clock=Date.now) {
 const db=env.DB;
 let processed=0;
 for(let count=0;count<limit;count++){
  const now=clock();
  const due=await one<JobRow>(db,`SELECT j.owner_id,j.entry_id,j.attempts,j.cache_only,j.automatic,j.target
   FROM library_organizer_jobs j JOIN user u ON u.id=j.owner_id
   JOIN library_organizer_automation a ON a.owner_id=j.owner_id
   WHERE j.status IN ('queued','running') AND j.available_at<=? AND a.pilot_verified_at IS NOT NULL AND (j.automatic=0 OR a.auto_fill=1) AND COALESCE(u.banned,0)=0
   ORDER BY j.available_at,j.entry_id LIMIT 1`,[now]);
  if(!due)break;
  const {owner_id:owner,entry_id:entry}=due, lease=crypto.randomUUID();
  const claimed=await db.prepare(`UPDATE library_organizer_jobs SET status='running',available_at=?,lease=?,attempts=attempts+1
   WHERE owner_id=? AND entry_id=? AND status IN ('queued','running') AND available_at<=?`)
   .bind(now+leaseMs,lease,owner,entry,now).run();
  if(!claimed.meta.changes)continue;
  const complete=(status:string,reason:string|null,retryAt=clock())=>statement(
   'UPDATE library_organizer_jobs SET status=?,reason=?,available_at=?,lease=NULL WHERE owner_id=? AND entry_id=? AND lease=?',
   status,reason,retryAt,owner,entry,lease
  );
  try{
   if(due.attempts>=3)fail('ORGANIZER_QUEUE_ATTEMPTS',409);
   if(!await batchTotal(db,owner,{entryIds:[entry],field:due.target})){
    const query=complete('skipped','no_writable_fields');
    await db.prepare(query.sql).bind(...query.params).run();
    continue;
   }
   const planned=await previewOrganizer(env,owner,{entryId:entry},fetcher,!!due.cache_only);
   for(let attempt=0;;attempt++){
    const base=await version(db,'business');
    try{
     const [permitted,flags]=await Promise.all([
      one<{role:'user'|'admin'}>(db,'SELECT role FROM user WHERE id=? AND COALESCE(banned,0)=0',[owner]),
      automation(db,owner)
     ]);
     const allowed=permitted&&flags?.pilot_verified_at&&(!due.automatic||flags.auto_fill);
     const change=allowed&&planned.proposal?
      await planOrganizerWrite(env,{userId:owner,role:permitted.role},planned.proposal,targetFields(due.target),clock()):null;
     const reason=!allowed?'permission_changed':planned.data.reason??(change?.result.auditId?null:planned.data.introReason??planned.data.classificationReason);
     const status=reason==='permission_changed'?'skipped':change?.result.auditId?'applied':
      planned.data.reason==='no_version'?'no_evidence':planned.data.status==='needs_review'?'needs_review':'no_evidence';
     await write(db,[...change?.statements??[],complete(status,reason)],base);
     break;
    }catch(error){
     if(attempt>=3||mapError(error).code!=='VERSION_CONFLICT')throw error;
    }
   }
  }catch(error){
   const mapped=mapError(error),retry=due.attempts<2&&(mapped.retryable||mapped.code==='ORGANIZER_UPSTREAM');
   const query=complete(mapped.code==='FORBIDDEN'?'skipped':retry?'queued':'failed',mapped.code,
    retry?clock()+Math.max(error instanceof OrganizerCatalogRetry?error.retryAfterMs:0,60000*(2**due.attempts))+Math.floor(Math.random()*15000):clock());
   await db.prepare(query.sql).bind(...query.params).run();
  }
  processed++;
 }
 return processed;
}
