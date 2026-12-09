import {sha256Hex} from '../../../../lib/digest';
import type {OrganizerEdition,OrganizerFact} from '../../../../lib/library/book-organizer';
import {canonicalIsbn} from '../../../../lib/bookshelf/normalize';
import {authRuntime} from '../../auth/auth';
import type {Env} from '../../env';
import {DomainError,fail} from '../../errors';
import {limitedOrganizerJson} from './book-organizer-provider';

export type CatalogBook = {
 title: string; author: string; isbn?: string | null; language?: string | null;
 publisher?: string | null; translator?: string | null; openLibraryEditionId?: string | null;
};
type Data = Record<string,unknown>;
type Candidate = OrganizerEdition & {complete: boolean; facts: OrganizerFact[]; subjects: string[]; literary: boolean};
const openLibrary = 'https://openlibrary.org';
const wikidata = 'https://www.wikidata.org';
export const wikidataLicense = wikidata+'/wiki/Wikidata:Licensing';
const editionKey = /^\/books\/OL[1-9]\d{0,15}M$/;
const workKey = /^\/works\/OL[1-9]\d{0,15}W$/;
const authorKey = /^\/authors\/OL[1-9]\d{0,15}A$/;
const itemId = /^Q[1-9]\d{0,15}$/;
const object = (value: unknown): Data => value && typeof value === 'object' && !Array.isArray(value) ? value as Data : {};
const array = (value: unknown) => Array.isArray(value) ? value as unknown[] : [];
const string = (value: unknown) => typeof value === 'string' ? value.trim().slice(0,240) : '';
const strings = (values: unknown[]) => [...new Set(values.map(string).filter(Boolean))];
const keysOf = (value: unknown) => strings(array(value).map(item => object(item).key));
const norm = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const person = (value: string) => norm(value.replace(/^[（(【\[][\p{L}]{1,8}[）)】\]]\s*/u,'').replace(/\s*(?:[，,]\s*)?著$/u,''));
const language = (value: string) => ({zh:'zho',chi:'zho',en:'eng',fre:'fra',ger:'deu',ja:'jpn',jap:'jpn'} as Record<string,string>)[value.toLowerCase()] || value.toLowerCase();
export {canonicalIsbn};

function fields(value: unknown, names: string[]) {
 return Object.fromEntries(Object.entries(object(value)).filter(([name])=>names.includes(name)));
}
function statements(entity: unknown, property: string): unknown[] {
 return array(object(object(entity).claims)[property]).filter(claim=>object(claim).rank!=='deprecated')
  .map(claim=>object(object(object(claim).mainsnak).datavalue).value);
}
const ids = (values: unknown[]) => strings(values.map(value=>object(value).id)).filter(id=>itemId.test(id));
const labels = (entity: unknown) => Object.values(object(object(entity).labels)).map(label=>object(label).value);
const properties = ['P212','P957','P1476','P50','P655','P123','P407','P220','P629','P674','P840','P921','P136'];
function catalogData(url: URL, value: unknown) {
 const row = object(value);
 if(url.origin===wikidata) {
  if(row.error)fail('ORGANIZER_CATALOG_UNAVAILABLE',503,true);
  if(row.entities) return {entities:Object.fromEntries(Object.entries(object(row.entities)).filter(([id])=>itemId.test(id)).map(([id,entity])=>[
   id, {labels:object(entity).labels,aliases:object(entity).aliases,claims:fields(object(entity).claims,properties)}
  ]))};
  return {search:array(row.search).map(entry=>fields(entry,['id'])),more:!!row['search-continue']};
 }
 if(url.pathname==='/search.json')return {total:row.numFound ?? row.num_found,docs:array(row.docs).map(entry=>fields(entry,['key','title','author_name']))};
 const editionFields = ['key','title','isbn_10','isbn_13','authors','languages','publishers','works','contributions','subjects'];
 if(url.pathname.endsWith('/editions.json'))return {size:row.size,entries:array(row.entries).map(entry=>fields(entry,editionFields))};
 if(url.pathname.startsWith('/authors/'))return {name:row.name};
 return fields(row,editionFields);
}

export class OrganizerCatalogRetry extends DomainError {
 readonly retryAfterMs:number;
 constructor(value:string|null){
  super('ORGANIZER_CATALOG_UNAVAILABLE',503,true);
  const wait=value&&/^\d+$/.test(value)?Number(value)*1000:Date.parse(value||'')-Date.now();
  this.retryAfterMs=Number.isFinite(wait)?Math.max(0,Math.min(wait,86400000)):0;
 }
}
export function catalogClient(env: Env, fetcher=fetch, cacheOnly=false) {
 const deadline=Date.now()+22000;
 return async function lookup(origin:string,path:string,redirect=false):Promise<Data|null> {
  const url=new URL(path,origin);
  const key='organizer:v1:'+await sha256Hex(url.href);
  const cached=await env.DB.prepare('SELECT data FROM open_library_cache WHERE cache_key=? AND expires_at>?').bind(key,Date.now()).first<{data:string}>();
  if(cached)return JSON.parse(cached.data);
  if(cacheOnly&&origin===openLibrary)return null;
  if(Date.now()>=deadline)throw new OrganizerCatalogRetry(null);
  if(origin===openLibrary){
   for(let remaining=5;;remaining--){
    const rate=await authRuntime(env).claimOpenLibraryRequest();
    if(rate.allowed)break;
    if(!remaining||Date.now()>=deadline)throw new OrganizerCatalogRetry(null);
    await new Promise(resolve=>setTimeout(resolve,Math.min(rate.retryAfterSeconds*1000,1000)));
   }
  }
  let response:Response;
  try{
   response=await fetcher(url.href,{redirect:'manual',signal:AbortSignal.timeout(Math.max(1,Math.min(8000,deadline-Date.now()))),
    headers:{accept:'application/json','user-agent':'Reader/1.0 (+'+env.APP_ORIGIN+')'}});
  }catch{fail('ORGANIZER_CATALOG_UNAVAILABLE',503,true);}
  if(redirect&&[301,302,303,307,308].includes(response.status)){
   const location=response.headers.get('location');await response.body?.cancel();
   const target=location?new URL(location,url):null;
   if(!target||target.origin!==openLibrary||target.username||target.password||target.search||target.hash||!editionKey.test(target.pathname.replace(/\.json$/,'')))return null;
   const value=await lookup(openLibrary,target.pathname.replace(/\.json$/,'')+'.json');
   await saveCatalog(env,key,value);return value;
  }
  if(response.status===404){await response.body?.cancel();await saveCatalog(env,key,null);return null;}
  if(!response.ok){await response.body?.cancel();throw new OrganizerCatalogRetry(response.headers.get('retry-after'));}
  let value: Data;
  try{value=catalogData(url,await limitedOrganizerJson(response,1000000));}
  catch{fail('ORGANIZER_CATALOG_UNAVAILABLE',503,true);}
  await saveCatalog(env,key,value);
  return value;
 };
}
async function saveCatalog(env: Env,key:string,value:Data|null) {
 await env.DB.prepare('INSERT INTO open_library_cache(cache_key,data,expires_at) VALUES(?,?,?) ON CONFLICT(cache_key) DO UPDATE SET data=excluded.data,expires_at=excluded.expires_at')
  .bind(key,JSON.stringify(value),Date.now()+(value?28*86400000:3600000)).run();
}
type Lookup=ReturnType<typeof catalogClient>;

function authorKeys(value: unknown) {
 return strings(array(value).map(author=>object(author).key||object(object(author).author).key)).filter(key=>authorKey.test(key));
}

async function openCandidate(lookup:Lookup,edition:Data|null,knownAuthors:string[]=[],complete=true):Promise<Candidate|null> {
 const key=string(edition?.key);
 if(!edition||!editionKey.test(key)||!string(edition.title))return null;
 const work=keysOf(edition.works).find(key=>workKey.test(key));
 const workRecord=work?await lookup(openLibrary,work+'.json'):null;
 let authors=knownAuthors;
 if(!authors.length){
  let authorIds=authorKeys(edition.authors);
  if(!authorIds.length)authorIds=authorKeys(workRecord?.authors);
  authors=[];
  for(const id of authorIds.slice(0,6)){
   const name=string((await lookup(openLibrary,id+'.json'))?.name);
   if(name)authors.push(name);
  }
  complete=complete&&authors.length===authorIds.length;
 }
 return {id:key.slice(7),url:openLibrary+key,title:string(edition.title),authors,
  isbns:strings([...array(edition.isbn_10),...array(edition.isbn_13)].map(isbn=>canonicalIsbn(string(isbn)))),
  languages:keysOf(edition.languages).map(key=>language(key.replace(/^\/languages\//,''))),
  publishers:strings(array(edition.publishers)),
  translators:strings(array(edition.contributions).map(string).flatMap(value=>/^(.*),\s*(?:translator|译者)$/i.exec(value)?.[1]||[])),
  complete,facts:[],subjects:strings([...array(edition.subjects),...array(workRecord?.subjects)]).slice(0,12),literary:false};
}
async function openCandidates(lookup:Lookup,book:CatalogBook,isbn:string,editionId:string|null){
 if(editionId&&editionKey.test('/books/'+editionId)){
  const candidate=await openCandidate(lookup,await lookup(openLibrary,'/books/'+editionId+'.json'));
  return candidate?[candidate]:[];
 }
 if(isbn){
  const candidate=await openCandidate(lookup,await lookup(openLibrary,'/isbn/'+isbn+'.json',true));
  return candidate?[candidate]:[];
 }
 const params=new URLSearchParams({title:book.title,fields:'key,title,author_name',limit:'5'});
 if(book.author)params.set('author',book.author);
 const search=await lookup(openLibrary,'/search.json?'+params);
 const matches=array(search?.docs).map(object).filter(row=>workKey.test(string(row.key))&&norm(string(row.title))===norm(book.title)&&
  (!book.author||strings(array(row.author_name)).some(name=>person(name)===person(book.author))));
 const candidates:Candidate[]=[];
 for(const row of matches.slice(0,3)){
  const editions=await lookup(openLibrary,string(row.key)+'/editions.json?limit=8');
  const complete=Number(search?.total)<=5&&matches.length<=3&&Number(editions?.size)<=8;
  for(const entry of array(editions?.entries)){
   const edition=object(entry);
   if(norm(string(edition.title))!==norm(book.title))continue;
   const candidate=await openCandidate(lookup,edition,authorKeys(edition.authors).length?[]:strings(array(row.author_name)),complete);
   if(candidate)candidates.push(candidate);
   if(candidates.length>=8)return candidates.map(value=>({...value,complete:false}));
  }
 }
 return candidates;
}
const wikiQuery = (query:Record<string,string>) => '/w/api.php?'+new URLSearchParams({...query,format:'json',maxlag:'5'});
async function wikiCandidates(lookup:Lookup,book:CatalogBook,editionId:string|null) {
 const lang=/\p{Script=Han}/u.test(book.title)?'zh':'en';
 const get=async (items:string[])=>items.length?object((await lookup(wikidata,wikiQuery({
  action:'wbgetentities',ids:[...new Set(items)].slice(0,40).join('|'),props:'labels|aliases|claims',languages:lang+'|en|zh|zh-hans'
 })))?.entities):{};
 const search=editionId&&itemId.test(editionId)?null:await lookup(wikidata,wikiQuery({
  action:'wbsearchentities',search:book.title,language:lang,limit:'10',type:'item'
 }));
 const keys=editionId&&itemId.test(editionId)?[editionId]:ids(array(search?.search));
 const editions=await get(keys);
 const parentIds=Object.values(editions).flatMap(entity=>ids(statements(entity,'P629')));
 const works=await get(parentIds);
 const linked=['P50','P655','P407','P123','P674','P840','P921','P136'];
 const related=await get([...Object.values(editions),...Object.values(works)].flatMap(entity=>linked.flatMap(p=>ids(statements(entity,p)))));
 const name=(id:string,hints:string[])=>{
  const entity=object(related[id]),aliases=Object.values(object(entity.aliases)).flatMap(array).map(alias=>object(alias).value);
  const candidates=strings([object(object(entity.labels)[lang]).value,...labels(entity),...aliases]);
  return candidates.find(value=>hints.includes(person(value)))||candidates[0];
 };
 const names=(entity:unknown,p:string)=>{
  const hints=p==='P50'?book.author.split(/\s*[/、;；]\s*/).map(person):p==='P655'&&book.translator?[person(book.translator)]:[];
  return strings(ids(statements(entity,p)).map(id=>name(id,hints)));
 };
 return keys.flatMap((id):Candidate[]=>{
  const edition=editions[id];
  const workId=ids(statements(edition,'P629'))[0], work=works[workId];
  const isbns=strings([...statements(edition,'P212'),...statements(edition,'P957')].map(value=>canonicalIsbn(string(value))));
  const titles=strings([...statements(edition,'P1476').map(value=>object(value).text),...labels(edition)]);
  const title=titles.find(value=>norm(value)===norm(book.title))||titles[0];
  if(!title||(!workId&&!isbns.length))return [];
  const authors=names(edition,'P50');
  const facts:OrganizerFact[]=[];
  for(const [kind,p] of [['subject','P921'],['characters','P674'],['setting','P840']] as const){
   const values=names(work||edition,p).slice(0,4);
   if(values.length)facts.push({kind,values,url:wikidata+'/wiki/'+(work?workId:id)});
  }
  return [{id,url:wikidata+'/wiki/'+id,title,isbns,authors:authors.length?authors:names(work,'P50'),
   languages:strings(ids(statements(edition,'P407')).flatMap(id=>statements(related[id],'P220'))).map(language),
   publishers:names(edition,'P123'),translators:names(edition,'P655'),facts,subjects:names(work||edition,'P136'),
   literary:ids(statements(work||edition,'P136')).some(id=>['Q8261','Q5185279','Q482','Q25379','Q80930'].includes(id)),
   complete:!search?.more}];
 });
}
export function verifiedCandidate(book:CatalogBook,candidate:OrganizerEdition,isbn:string) {
 const authors=book.author.split(/\s*[/、;；]\s*/).map(person).filter(Boolean);
 return norm(book.title)===norm(candidate.title)&&authors.length>0&&authors.length===candidate.authors.length&&
  authors.every(author=>candidate.authors.some(name=>person(name)===author))&&
  (!isbn||candidate.isbns.includes(isbn))&&
  (!book.language||candidate.languages.includes(language(book.language)))&&
  (!book.publisher||candidate.publishers.some(value=>norm(value)===norm(book.publisher!)))&&
  (!book.translator||candidate.translators.some(name=>person(name)===person(book.translator!)));
}

function romanizedCandidate(book:CatalogBook,candidate:OrganizerEdition,isbn:string){
 const han=(value:string)=>/\p{Script=Han}/u.test(value);
 const latin=(value:string)=>/\p{Script=Latin}/u.test(value)&&!han(value)&&!/[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{Z}\s]/u.test(value);
 return !!isbn&&candidate.isbns.includes(isbn)&&han(book.title)&&han(book.author)&&latin(candidate.title)&&
  candidate.authors.length>0&&candidate.authors.every(latin)&&
  (!book.language||language(book.language)==='zho')&&(!candidate.languages.length||candidate.languages.includes('zho'))&&
  (!book.publisher||candidate.publishers.some(value=>norm(value)===norm(book.publisher!)))&&
  (!book.translator||candidate.translators.some(name=>person(name)===person(book.translator!)));
}
// 人工确认允许目录缺少某些字段。ISBN 或已知的出版信息明确不符时仍需核对。
function canConfirmEdition(book:CatalogBook,candidate:OrganizerEdition,isbn:string){
 if(romanizedCandidate(book,candidate,isbn))return true;
 return (!isbn||candidate.isbns.includes(isbn))&&norm(candidate.title)===norm(book.title)&&
  (!book.author||book.author.split(/\s*[/、;；]\s*/).every(name=>candidate.authors.some(author=>person(author)===person(name))))&&
  (!book.language||!candidate.languages.length||candidate.languages.includes(language(book.language)))&&
  (!book.publisher||!candidate.publishers.length||candidate.publishers.some(value=>norm(value)===norm(book.publisher!)))&&
  (!book.translator||!candidate.translators.length||candidate.translators.some(name=>person(name)===person(book.translator!)));
}

export async function localOpenLibraryCandidates(db:D1Database,book:CatalogBook,isbn:string,selection:string|null):Promise<Candidate[]>{
 if(selection&&itemId.test(selection))return [];
 const query=selection?'SELECT data FROM library_organizer_catalog_editions WHERE edition_id=?':
  isbn?`SELECT e.data FROM library_organizer_catalog_editions e JOIN library_organizer_catalog_isbns i
   ON i.edition_id=e.edition_id WHERE i.isbn=? LIMIT 9`:'SELECT data FROM library_organizer_catalog_editions WHERE title_key=? LIMIT 25';
 const rows=await db.prepare(query).bind(selection||isbn||norm(book.title)).all<{data:string}>();
 return rows.results.map(row=>{
  const edition=JSON.parse(row.data) as OrganizerEdition&{subjects:string[]};
  return {...edition,languages:edition.languages.map(language),facts:[],literary:false,complete:!!isbn&&rows.results.length<9};
 });
}
export async function matchBook(lookup:Lookup,book:CatalogBook,selection:string|null,db?:D1Database) {
 const isbn=canonicalIsbn(book.isbn);
 const editionId=selection||book.openLibraryEditionId||null;
 if(book.isbn&&!isbn)return {edition:null,candidates:[],reason:'invalid_isbn'};
 const offline=db?await localOpenLibraryCandidates(db,book,isbn,editionId):[];
 const result=await Promise.allSettled([
  (editionId&&itemId.test(editionId))||offline.length?Promise.resolve(offline):openCandidates(lookup,book,isbn,editionId),
  selection&&!itemId.test(selection)?Promise.resolve([]):wikiCandidates(lookup,book,editionId&&itemId.test(editionId)?editionId:null)
 ]);
 const candidates=result.flatMap(value=>value.status==='fulfilled'?value.value:[]).filter(candidate=>
  candidate.id===selection||candidate.isbns.includes(isbn)||norm(candidate.title)===norm(book.title));
 const errors=result.flatMap(value=>value.status==='rejected'?[value.reason]:[]);
 const retry=errors.find(error=>error instanceof OrganizerCatalogRetry);
 if(!candidates.length&&errors.length)throw retry||new OrganizerCatalogRetry(null);
 const options=candidates.slice(0,8).map(candidate=>({...candidate,canConfirm:canConfirmEdition(book,candidate,isbn)}));
 if(!book.author.trim()&&!selection)return {edition:null,candidates:options,reason:'title_only'};
 const verified=candidates.filter(candidate=>verifiedCandidate(book,candidate,isbn));
 const distinct=new Map<string,Candidate>();
 let conflict=false;
 for(const candidate of verified){
  const key=isbn||candidate.isbns[0]||candidate.id, previous=distinct.get(key);
  if(previous&&(['languages','publishers','translators'] as const).some(field=>{
   const registered=previous[field],incoming=candidate[field];
   return registered.length&&incoming.length&&!incoming.some(value=>registered.some(old=>norm(old)===norm(value)));
  }))conflict=true;
  distinct.set(key,previous?{...previous,facts:candidate.facts.length?candidate.facts:previous.facts,
   subjects:strings([...previous.subjects,...candidate.subjects]),literary:previous.literary||candidate.literary,complete:previous.complete&&candidate.complete}:candidate);
 }
 const manual=candidates.find(candidate=>candidate.id===selection&&canConfirmEdition(book,candidate,isbn));
 const single=!conflict&&distinct.size===1?[...distinct.values()][0]:null;
 const matching=manual||(!selection&&single?.complete?single:null);
 const partial=result.some(value=>value.status==='rejected');
 if(partial&&!selection&&!isbn&&distinct.size<=1)throw retry||new OrganizerCatalogRetry(null);
 const edition=matching&&(selection||isbn||!partial)?matching:null;
 let reason=null;
 if(!edition){
  if(!options.length)reason='no_version';
  else if(options.length>1)reason='ambiguous';
  else if(!options[0].canConfirm)reason='edition_conflict';
  else reason=romanizedCandidate(book,options[0],isbn)?'confirm_romanized':'confirm_edition';
 }
 return {edition,candidates:options,reason};
}

export function introFromFacts(facts:OrganizerFact[]) {
 const specific=facts.filter(fact=>fact.values.length);
 if(specific.length<2||new Set(specific.flatMap(fact=>fact.values.map(norm))).size<2)return null;
 const lead={subject:'本书涉及',characters:'书中出现的人物包括',setting:'部分内容以这些地方为背景：'};
 return specific.map(fact=>lead[fact.kind]+fact.values.join('、')+'。').join('');
}
