import Papa from 'papaparse';
import type {LibraryBook} from '../library/models';
import {bookCategories,isBookCategory,type BookCategory} from './categories';

type Change={id:string;title:string;category:BookCategory;expectedRevision:number};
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
 const byId=new Map<string,LibraryBook>(),byName=new Map<string,LibraryBook|null>(),seen=new Set<string>();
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
  if(seen.has(book.id))return error('重复书籍');
  seen.add(book.id);
  if(book.details.category){result.existing++;return;}
  result.changes.push({id:book.id,title:book.title,category:name,expectedRevision:book.details.revision});
 });
 return result;
}

export async function applyRefill(plan:Refill,save:(id:string,patch:{category:BookCategory;expectedRevision:number})=>Promise<unknown>,progress:(n:number)=>void,valid:()=>boolean){
 if(plan.errors.length)throw Error('INVALID_REFILL');
 let done=0;
 for(const {id,category,expectedRevision} of plan.changes){
  if(!valid())return;
  await save(id,{category,expectedRevision});
  progress(++done);
 }
}
