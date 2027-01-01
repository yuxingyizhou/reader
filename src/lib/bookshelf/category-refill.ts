import Papa from 'papaparse';
import type {LibraryBook} from '../library/models';
import {bookCategories,isBookCategory} from './categories';

import {refillBatchSize,type CategoryUpdate,type CategoryResult} from './refill-contract';
type Change=CategoryUpdate&{title:string};
export type RefillProgress={saved:number;existing:number;failed:string[];waiting:boolean};
export const initialProgress=():RefillProgress=>({saved:0,existing:0,failed:[],waiting:false});
export type Refill={changes:Change[];errors:string[];blank:number;existing:number};
const clean=(s:string)=>s.replace(/^'(?=[=+@\-\t\r])/,'').trim().normalize('NFC');
const key=(title:string,author:string)=>JSON.stringify([clean(title),clean(author)]);

// Prefer the immutable shelf entry ID. Old Reader CSVs have no ID and
// require an unambiguous exact title/author pair. Never infer from row order.
export function categoryRefill(text:string,books:LibraryBook[]):Refill{
 const result:Refill={changes:[],errors:[],blank:0,existing:0};
 const parsed=Papa.parse<string[]>(text.replace(/^\uFEFF/,''),{skipEmptyLines:'greedy'});
 const [header=[],...rows]=parsed.data;
 const cols=header.map(c=>c.trim());
 const title=cols.indexOf('title'),author=cols.indexOf('author'),category=cols.indexOf('category'),id=cols.indexOf('readerEntryId');
 if(parsed.errors.length||!rows.length||Math.min(title,author,category)<0||new Set(cols).size!==cols.length){
  result.errors.push('请使用导出的 UTF-8 CSV，保留原表头及书名、作者、分类列。');return result;
 }
 const byId=new Map<string,LibraryBook>(),byName=new Map<string,LibraryBook|null>(),seen=new Map<string,Change>(),conflicts=new Set<string>();
 for(const book of books){
  const k=key(book.title,book.author||'');
  byId.set(book.id,book);byName.set(k,byName.has(k)?null:book);
 }
 rows.forEach((row,index)=>{
  const error=(reason:string)=>result.errors.push('第 '+(index+2)+' 条 · '+reason);
  if(row.length!==cols.length)return error('列数不符');
  const name=row[category].trim();
  if(!name){result.blank++;return;}
  if(!isBookCategory(name))return error('分类须为 '+bookCategories.join('、'));
  const k=key(row[title],row[author]);
  const book=id>=0?byId.get(row[id].trim()):byName.get(k);
  if(!book||book.hidden||key(book.title,book.author||'')!==k)return error('书籍未找到、重名或资料已改变，请重新导出');
  const previous=seen.get(book.id);
  if(previous){
   if(previous.category!==name)conflicts.add(book.id);
   return error(previous.category===name?'重复行已忽略':'同一本书有不同分类，已跳过该书');
  }
  if(book.details.category){result.existing++;return;}
  seen.set(book.id,{id:book.id,title:book.title,category:name,expectedRevision:book.details.revision});
 });
 result.changes=Array.from(seen.values()).filter(c=>!conflicts.has(c.id));
 return result;
}

const reasons={changed:'资料已更新，请重新核对',missing:'已移除或不可访问',invalid:'分类无效'};
export async function applyRefill(plan:Refill,save:(rows:CategoryUpdate[])=>Promise<CategoryResult[]>,
 progress:(state:RefillProgress)=>void,valid:()=>boolean,
 pause=()=>new Promise<void>(resolve=>setTimeout(resolve,61000))){
 const state=initialProgress();
 const report=()=>{if(valid())progress({...state,failed:[...state.failed]});};
 async function submit(batch:Change[],retry=true):Promise<void>{
  if(!valid())return;
  const rows=batch.map(({id,category,expectedRevision})=>({id,category,expectedRevision}));
  let results:CategoryResult[];
  try{
   results=await save(rows);
   if(!Array.isArray(results)||results.length!==rows.length||results.some((r,i)=>r.id!==rows[i].id))throw Error('BAD_RESPONSE');
  }catch(err){
   const code=err instanceof Error?err.message:'';
   if(!valid())return;
   if(code==='RATE_LIMITED'&&retry){
    state.waiting=true;report();
    await pause();
    state.waiting=false;report();
    return submit(batch,false);
   }
   if(batch.length>1&&['INVALID_INPUT','VERSION_CONFLICT'].includes(code)){
    const mid=Math.floor(batch.length/2);
    await submit(batch.slice(0,mid));await submit(batch.slice(mid));return;
   }
   if(['UNAUTHENTICATED','FORBIDDEN','RATE_LIMITED'].includes(code))throw err;
   for(const c of batch)state.failed.push(c.title+' · 保存未确认');
   report();return;
  }
  for(const [i,r] of results.entries()){
   if(r.status==='saved')state.saved++;
   else if(r.status==='existing')state.existing++;
   else state.failed.push(batch[i].title+' · '+(reasons[r.status]||'保存未确认'));
  }
  report();
 }
 for(let i=0;i<plan.changes.length&&valid();i+=refillBatchSize){
  await submit(plan.changes.slice(i,i+refillBatchSize));
 }
}
