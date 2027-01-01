import {saveNotes} from './notes';
import type {Env} from '../env';
import {jevChange} from './jev/jev';
import type {Actor,Statement} from '../protocol';
import {one,read,statement,version} from '../db';
import {write} from '../reading/reading';
import {registered} from '../reader/reader-file-state';
import {fail} from '../errors';
import {rateStatement} from '../rate-limits';
import {canonical} from '../receipts';
import {record,text} from './validation';
import {overview,profile,profileChange} from './insights';
import {planCategories} from './category-refill';
import {getDetails,detailsStatement} from './metadata';
import {contentList,contentChange,contentRow} from './content-items';
import {rssMarkChange,rssSettingsChange} from './rss/rss-state';
import {rssImportChange} from './rss/rss-opml';
import {confirmRssDelete} from './rss/rss-delete';
import {organizerSettingsChange,verifyOrganizerPilot} from './organizer/book-organizer';
import {applyBookProposal,setOrganizerLocks,undoOrganizerWrite,withdrawOrganizerSource} from './organizer/book-organizer-write';
import {enqueueOrganizerBatch} from './organizer/book-organizer-jobs';
import {publication,previewPublication,publicationChange} from './publications';
import {annualSnapshot,reserveAnnualSnapshot,annualSnapshotChange,localAnnualReport,reportYear} from './reading-reports';
export async function libraryRead(db:D1Database,actor:Actor,action:string,args:Record<string,unknown>):Promise<unknown>{registered(actor);
 if(action==='overview')return overview(db,actor);
 if(action==='annual')return annualSnapshot(db,actor.userId,reportYear(args.year));
 if(action==='reading.annual')return localAnnualReport(db,actor.userId,reportYear(args.year));
 if(action==='details')return getDetails(db,actor,String(args.id));
 if(action==='content')return contentList(db,actor,args);
 if(action==='profile')return profile(db,actor);
 if(action==='publication')return publication(db,actor);
 if(action==='publication.preview')return previewPublication(db,actor,args);
 if(action==='export')return {version:1,books:(await overview(db,actor)).books,content:(await read<Record<string,unknown>>(db,{sql:'SELECT * FROM library_content_items WHERE owner_id=? ORDER BY saved_at DESC,id',params:[actor.userId]})).map(contentRow),profile:await profile(db,actor)};
 fail('NOT_FOUND',404);
}
export async function libraryMutate(db:D1Database,actor:Actor,action:string,id:string,input:unknown,now:number,enforceSession=false,env?:Env):Promise<unknown>{registered(actor);const base=await version(db,'business'),v=record(input),statements:Statement[]=[];
 if(enforceSession)statements.push(statement('INSERT INTO library_write_auth(owner_id,session_id,checked_at) VALUES(?,?,?)',actor.userId,actor.sessionId,now),statement('DELETE FROM library_write_auth WHERE owner_id=? AND session_id=?',actor.userId,actor.sessionId));
 if(action==='notes.reserve'){
  await write(db,[...statements,await rateStatement(db,'notes:'+actor.userId,60,now)],base);
  return {ok:true};
 }
 if(action==='notes.save'){
  const plan=await saveNotes(db,actor.userId,id,v,now);
  await write(db,[...statements,plan.change],base);
  return plan.result;
 }
 if(action==='category.refill'){
  const plan=await planCategories(db,actor.userId,v,now);
  if(plan.writes.length)await write(db,[...statements,...plan.writes],base);
  return plan.results;
 }
 if(action==='rss.reserve'){await write(db,[...statements,await rateStatement(db,`rss:${actor.userId}`,120,now)],base);return {ok:true};}
 if(action==='annual-reserve'){const reserved=await reserveAnnualSnapshot(db,actor.userId,v);await write(db,[...statements,await rateStatement(db,`library-annual:${actor.userId}`,3,now),reserved.statement],base);return reserved.result;}
 if(action==='annual.save'||action==='annual.delete'){
  if(action==='annual.save'&&(v.expectedUserId!==actor.userId||v.expectedSessionId!==actor.sessionId))fail('UNAUTHENTICATED',401);
  const changed=await annualSnapshotChange(db,actor.userId,action,v);if(changed.statement)statements.push(changed.statement);await write(db,statements,base);return changed.result;
 }
 if(action==='organizer.reserve'){
  await write(db,[...statements,await rateStatement(db,`book-organizer:${actor.userId}`,40,now)],base);
  return {ok:true};
 }
 if(action.startsWith('organizer.')&&env){
  const change=action==='organizer.settings'?await organizerSettingsChange(env,actor,v):
   action==='organizer.apply'?await applyBookProposal(env,actor,v,now):
   action==='organizer.queue'?await enqueueOrganizerBatch(db,actor.userId,v,now):
   action==='organizer.withdraw'?await withdrawOrganizerSource(db,actor.userId,v,now):
   action==='organizer.undo'?await undoOrganizerWrite(db,actor.userId,v,now):
   action==='organizer.locks'?await setOrganizerLocks(db,actor.userId,v):
   action==='organizer.pilot'?await verifyOrganizerPilot(env,actor.userId,v,now):null;
  if(!change)fail('NOT_FOUND',404);
  if(change.statements.length)await write(db,[...statements,...change.statements],base);
  return change.result;
 }
 if(action==='rss.delete'){
  const change=await confirmRssDelete(db,actor.userId,v);
  if(change.statements.length)await write(db,[...statements,...change.statements],base);
  return change.result;
 }
 let receiptId:string|null=null,payload:string|null=null;
 if(action==='content.create'){receiptId=text(v.requestId,100,false)!;payload=canonical(v);const receipt=await one<{payload:string;result:string}>(db,'SELECT payload,result FROM library_receipts WHERE owner_id=? AND request_id=?',[actor.userId,receiptId]);if(receipt){if(receipt.payload!==payload)fail('SEQ_CONFLICT',409);return JSON.parse(receipt.result);}}
 const changed=action==='rss.settings'?rssSettingsChange(actor.userId,v):
  action==='rss.import'?await rssImportChange(db,actor.userId,v,now):
  action==='rss.mark'?await rssMarkChange(db,actor,id,v,now):action.startsWith('jev.')&&env?await jevChange(env,actor,action,v):action==='details'?await detailsStatement(db,actor,id,v,now):action.startsWith('content.')?await contentChange(db,actor,action,id,v,now):action==='profile'?await profileChange(db,actor,v):action.startsWith('publication.')?await publicationChange(db,actor,action,v,now):null;
 if(!changed)fail('NOT_FOUND',404);statements.push(changed.statement);
 if('avatarStatement' in changed)statements.push(changed.avatarStatement);
 if(receiptId)statements.push(statement('INSERT INTO library_receipts(owner_id,request_id,payload,result) VALUES(?,?,?,?)',actor.userId,receiptId,payload,JSON.stringify(changed.result)));
 await write(db,statements,base);return changed.result;
}
