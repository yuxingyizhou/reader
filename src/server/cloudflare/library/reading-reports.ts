import type {WereadAnnualReport,LocalAnnualReadingReport} from '../../../lib/weread/annual';
import {shanghaiYear} from '../../../lib/weread/annual';
import {one,read,statement} from '../db';
import {dailyPieces} from '../reading/ledger';
import {MIN_READING_SECONDS} from '../../../lib/reading-policy';
import {fail} from '../errors';
import {canonical} from '../receipts';
import {revision} from './validation';
export function reportYear(value:unknown):number{if(typeof value!=='number'||!Number.isInteger(value)||value<2000||value>shanghaiYear())fail('INVALID_INPUT');return value;}
export async function annualSnapshot(db:D1Database,owner:string,year:number):Promise<{report:WereadAnnualReport|null;snapshotRevision:number}>{
 const row=await one<{report_json:string|null;revision:number}>(db,'SELECT report_json,revision FROM library_weread_annual_snapshots WHERE owner_id=? AND year=?',[owner,year]);
 return {report:row?.report_json?JSON.parse(row.report_json):null,snapshotRevision:row?.revision??0};
}
export async function reserveAnnualSnapshot(db:D1Database,owner:string,v:Record<string,unknown>){
 const year=reportYear(v.year),old=await one<{revision:number;fetch_generation:number}>(db,'SELECT revision,fetch_generation FROM library_weread_annual_snapshots WHERE owner_id=? AND year=?',[owner,year]);
 if(v.expectedRevision!==undefined)revision(v.expectedRevision,old?.revision??0);
 // The latest successfully reserved attempt owns the result, even if upstream
 // fails or returns identical facts. Content revision remains independently idempotent.
 const result={snapshotRevision:old?.revision??0,fetchGeneration:(old?.fetch_generation??0)+1};
 return {result,statement:statement('INSERT INTO library_weread_annual_snapshots(owner_id,year,report_json,revision,fetch_generation) VALUES(?,?,NULL,0,?) ON CONFLICT(owner_id,year) DO UPDATE SET fetch_generation=excluded.fetch_generation',owner,year,result.fetchGeneration)};
}
export async function annualSnapshotChange(db:D1Database,owner:string,action:string,v:Record<string,unknown>){
 const year=reportYear(v.year),old=await annualSnapshot(db,owner,year);revision(v.expectedRevision,old.snapshotRevision);
 if(action==='annual.save'){
  const current=await one<{fetch_generation:number}>(db,'SELECT fetch_generation FROM library_weread_annual_snapshots WHERE owner_id=? AND year=?',[owner,year]);
  if(!Number.isSafeInteger(v.fetchGeneration)||!current||v.fetchGeneration!==current.fetch_generation)fail('REVISION_CONFLICT',409);
 }
 const report=action==='annual.delete'?null:v.report as WereadAnnualReport;
 if(action==='annual.save'&&(!report||report.year!==year||report.source!=='weread'))fail('INVALID_INPUT');
 // Preserve the original observation time when all normalized facts repeat.
 const same=report&&old.report&&canonical({...report,fetchedAt:''})===canonical({...old.report,fetchedAt:''});
 if(same)return {result:old,statement:null};
 const result={report,snapshotRevision:old.snapshotRevision+1};
 return {result,statement:statement(`INSERT INTO library_weread_annual_snapshots(owner_id,year,report_json,revision) VALUES(?,?,?,?) ON CONFLICT(owner_id,year) DO UPDATE SET report_json=excluded.report_json,revision=excluded.revision${action==='annual.delete'?',fetch_generation=fetch_generation+1':''}`,owner,year,report?JSON.stringify(report):null,result.snapshotRevision)};
}
export async function localAnnualReport(db:D1Database,owner:string,year:number,now=Date.now()):Promise<LocalAnnualReadingReport>{
 const pieces=dailyPieces(`user_id=? AND visit_id IN (SELECT id FROM reading_visits WHERE user_id=? AND seconds>=${MIN_READING_SECONDS})`);
 const rows=await read<{day:string;seconds:number}>(db,{sql:`WITH pieces AS (${pieces}) SELECT day,SUM(seconds) seconds FROM pieces WHERE day>=? AND day<? GROUP BY day HAVING SUM(seconds)>0 ORDER BY day`,params:[owner,owner,owner,owner,`${year}-01-01`,`${year+1}-01-01`]});
 const daily=rows.map(r=>({date:r.day,seconds:r.seconds})),months=Array(12).fill(0) as number[];for(const r of daily)months[Number(r.date.slice(5,7))-1]+=r.seconds;
 return {year,timeSeconds:daily.reduce((sum,r)=>sum+r.seconds,0),readDays:daily.length,months,daily,asOf:new Date(now).toISOString()};
}
