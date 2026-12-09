import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';

registerHooks({resolve(specifier, context, next) {
 if (specifier.startsWith('.') && context.parentURL && !specifier.endsWith('.ts')) {
  const target = new URL(specifier+'.ts',context.parentURL);
  if (existsSync(target)) return next(target.href,context);
 }
 return next(specifier,context);
}});

const organizer=await import('../../src/server/cloudflare/library/organizer/book-organizer.ts');
const evidence=await import('../../src/server/cloudflare/library/organizer/book-organizer-evidence.ts');

function fixture(t){
 const sql=new DatabaseSync(':memory:');
 t.after(()=>sql.close());
 sql.exec("CREATE TABLE user(id TEXT PRIMARY KEY); INSERT INTO user VALUES('owner'),('other'); CREATE TABLE shelf_entries(id TEXT PRIMARY KEY,user_id TEXT,metadata TEXT,status TEXT,hidden INTEGER,added_at INTEGER)");
 for(const file of ['0009_open_library.sql','0015_library.sql','0023_book_organizer.sql','0024_book_organizer_v1.sql']){
  sql.exec(readFileSync(new URL('../../cloudflare/migrations/'+file,import.meta.url),'utf8'));
 }
 sql.exec('ALTER TABLE shelf_entries ADD COLUMN epub_intro TEXT');
 const DB={prepare(query){return {bind(...values){return {
  all:async()=>({results:sql.prepare(query).all(...values)}),first:async()=>sql.prepare(query).get(...values)||null,
  run:async()=>sql.prepare(query).run(...values)
 };}};}};
 const env={DB,APP_ORIGIN:'https://reader.example',AUTH_SECRET:'local-test-secret-only-not-a-real-key-0123456789'};
 function add(index,group){
  const id='book-'+index, title='试跑书目 '+index, author=group==='review'?'':'测试作者';
  const prefix='9780000000'+String(index).padStart(2,'0');
  const isbn=group==='isbn'?prefix+(10-[...prefix].reduce((sum,digit,i)=>sum+Number(digit)*(i%2?3:1),0)%10)%10:null;
  const editionId='OL'+(index+1)+'M';
  sql.prepare("INSERT INTO shelf_entries(id,user_id,metadata,status,hidden,added_at) VALUES(?,'owner',?,'want',0,1)").run(id,JSON.stringify({title,author,isbn}));
  sql.prepare('INSERT INTO library_organizer_catalog_editions VALUES(?,?,?)').run(editionId,'试跑书目'+index,JSON.stringify({
   id:editionId,url:'https://openlibrary.org/books/'+editionId,title,authors:['测试作者'],isbns:isbn?[isbn]:[],languages:['zho'],
   publishers:['测试出版社'],translators:['测试译者'],subjects:[]
  }));
  if(isbn)sql.prepare('INSERT INTO library_organizer_catalog_isbns VALUES(?,?)').run(isbn,editionId);
  return id;
 }
 const fetcher=async url=>{
  assert.equal(new URL(url).hostname,'www.wikidata.org');
  return Response.json({search:[]});
 };
 function commit(plan){for(const query of plan.statements)sql.prepare(query.sql).run(...query.params);return plan.result;}
 return {sql,env,add,fetcher,commit};
}

test('pilot requires all 30 owned samples, the correct stratification and manual verification with zero misidentifications',async t=>{
 const {sql,env,add,fetcher,commit}=fixture(t);
 const before=await organizer.organizerSettings(env,{userId:'owner',role:'admin'});
 assert.equal(before.autoFill,false);
 const samples=[];
 for(let i=1;i<=30;i++){
  const group=i<=12?'isbn':i<=22?'identity':'review';
  const preview=await organizer.generateBookProposal(env,'owner',{entryId:add(i,group),pilotGroup:group,chineseTranslation:i<=4},fetcher);
  const matched=preview.status==='matched';
  assert.equal(matched,group==='isbn');
  assert.equal(preview.intro,null);
  samples.push({token:preview.pilotToken,decision:matched?'correct':'not_matched'});
 }
 const now=Date.now();
 assert.equal(sql.prepare('SELECT COUNT(*) as n FROM library_organizer_audits').get().n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) as n FROM library_organizer_jobs').get().n,0);
 assert.equal(sql.prepare("SELECT COUNT(*) as n FROM shelf_entries WHERE json_extract(metadata,'$.intro') IS NOT NULL").get().n,0);
 assert.equal((await organizer.organizerSettings(env,{userId:'owner',role:'admin'})).pilotVerified,false);
 await assert.rejects(organizer.verifyOrganizerPilot(env,'other',{samples},now),/ORGANIZER_PILOT_SAMPLE/);
 await assert.rejects(organizer.verifyOrganizerPilot(env,'owner',{samples:[samples[1],...samples.slice(1)]},now),/ORGANIZER_PILOT_SAMPLE/);
 const wrong=[{...samples[0],decision:'incorrect'},...samples.slice(1)];
 assert.equal(commit(await organizer.verifyOrganizerPilot(env,'owner',{samples:wrong},now)).qualified,false);
 assert.deepEqual(commit(await organizer.verifyOrganizerPilot(env,'owner',{samples},now)),{
  qualified:true,correct:12,incorrect:0,publicIntro:0,groups:{isbn:12,identity:10,review:8},translations:4
 });
 assert.equal((await organizer.organizerSettings(env,{userId:'owner',role:'admin'})).pilotVerified,true);
 await assert.rejects(organizer.organizerSettingsChange(env,{userId:'owner',role:'user'},{
  revision:0,provider:'deepseek',model:'test',terms:[],autoPublish:true
 }),/FORBIDDEN/);
});

test('ISBN equivalence, known translation and related content facts require independent evidence',async()=>{
 assert.equal(evidence.canonicalIsbn('0-306-40615-2'),'9780306406157');
 assert.equal(evidence.canonicalIsbn('0-306-40615-9'),'');
 const book={title:'长路',author:'作者',language:'chi',publisher:'出版商',translator:'译者'};
 const edition={title:'长路',authors:['作者'],languages:['zho'],publishers:['出版商'],translators:['译者'],isbns:['9780306406157']};
 assert.equal(evidence.verifiedCandidate(book,edition,'9780306406157'),true);
 assert.equal(evidence.verifiedCandidate(book,{...edition,title:'长路（下卷）'},'9780306406157'),false);
 assert.equal(evidence.verifiedCandidate(book,{...edition,translators:['另一位译者']},'9780306406157'),false);
 assert.equal(evidence.verifiedCandidate(book,{...edition,authors:['其他作者']},'9780306406157'),false);
 const subject={kind:'subject',values:['城市迁徙'],url:'https://www.wikidata.org/wiki/Q1'};
 const location={kind:'setting',values:['上海'],url:'https://www.wikidata.org/wiki/Q1'};
 assert.equal(evidence.introFromFacts([subject]),null);
 assert.equal(evidence.introFromFacts([subject,{...location,values:['城市迁徙']}]),null);
 assert.match(evidence.introFromFacts([subject,location]),/城市迁徙.*上海/);
});

test('allows confirmation of a same-ISBN Chinese edition catalogued in Latin script',async()=>{
 const book={title:'祥瑞：王莽和他的时代',author:'张向荣',isbn:'9787208172036'};
 const id='OL43866137M';
 const lookup=async (origin,path)=>{
  if(origin.includes('wikidata'))return {search:[]};
  if(path.startsWith('/authors/'))return {name:'Xiangrong Zhang'};
  return {key:'/books/'+id,title:'Xiang rui',authors:[{key:'/authors/OL5A'}],isbn_13:[book.isbn],languages:[{key:'/languages/chi'}]};
 };
 const preview=await evidence.matchBook(lookup,book,null);
 assert.equal(preview.reason,'confirm_romanized');
 assert.equal(preview.candidates[0].canConfirm,true);
 const conflict=await evidence.matchBook(lookup,{...book,language:'eng'},null);
 assert.equal(conflict.reason,'edition_conflict');
 assert.equal(conflict.candidates[0].canConfirm,false);
 assert.equal(preview.edition,null);
 assert.equal((await evidence.matchBook(lookup,book,id)).edition?.id,id);
 assert.equal((await evidence.matchBook(lookup,{...book,isbn:'9780306406157'},id)).edition,null);
 assert.equal((await evidence.matchBook(lookup,{...book,translator:'译者'},id)).edition,null);
});

test('ambiguous title and author editions require selection, and failed queries differ from empty results',async()=>{
 const dto={title:'海岸',author:'作者'};
 const search={total:1,docs:[{key:'/works/OL10W',title:dto.title,author_name:[dto.author]}]};
 const editions={size:2,entries:[{key:'/books/OL11M',title:dto.title},{key:'/books/OL12M',title:dto.title}]};
 const lookup=async (origin,path)=>{
  if(origin.includes('wikidata'))return {search:[]};
  if(path.startsWith('/search.json'))return search;
  if(path.startsWith('/works/OL10W/editions.json'))return editions;
  if(path==='/books/OL12M.json')return {...editions.entries[1],authors:[{key:'/authors/OL1A'}]};
  if(path==='/authors/OL1A.json')return {name:dto.author};
  return null;
 };
 const ambiguous=await evidence.matchBook(lookup,dto,null);
 assert.equal(ambiguous.reason,'ambiguous');
 assert.equal(ambiguous.candidates.length,2);
 const nowSelected=await evidence.matchBook(lookup,dto,'OL12M');
 assert.equal(nowSelected.edition.id,'OL12M');
 const empty=await evidence.matchBook(async()=>null,dto,null);
 assert.equal(empty.reason,'no_version');
 await assert.rejects(evidence.matchBook(async()=>{throw new Error('timeout');},dto,null),/ORGANIZER_CATALOG_UNAVAILABLE/);
});

test('Wikidata supplies edition identity and independently attributable work facts',async()=>{
 const prop=value=>[{rank:'normal',mainsnak:{datavalue:{value}}}];
 const item=id=>({id});
 const records={
  Q1:{labels:{zh:{value:'海岸'}},claims:{P212:prop('9780306406157'),P629:prop(item('Q2')),P407:prop(item('Q3')),P655:prop(item('Q4'))}},
  Q2:{claims:{P50:prop(item('Q5')),P674:prop(item('Q6')),P840:prop(item('Q7')),P136:prop(item('Q8261'))}},
  Q3:{claims:{P220:prop('zho')}}, Q4:{labels:{zh:{value:'译者'}}},
  Q5:{labels:{en:{value:'An Author'}},aliases:{zh:[{value:'作者'}]}},
  Q6:{labels:{zh:{value:'阿南'}}}, Q7:{labels:{zh:{value:'上海'}}},
  Q8261:{labels:{zh:{value:'小说'}}}
 };
 const lookUp=async (origin,path)=>{
  if(origin.includes('openlibrary'))return null;
  const {searchParams}=new URL(path,origin);
  if(searchParams.get('action')==='wbsearchentities')return {search:[{id:'Q1'}]};
  const ids=searchParams.get('ids').split('|');
  return {entities:Object.fromEntries(ids.map(id=>[id,records[id]]))};
 };
 const book={title:'海岸',author:'作者',isbn:'0306406152',language:'chi',translator:'译者'};
 const result=await evidence.matchBook(lookUp,book,null);
 assert.equal(result.edition.id,'Q1');
 assert(result.edition.literary);
 assert.deepEqual(result.edition.subjects,['小说']);
 assert(result.edition.facts.every(fact=>fact.url.endsWith('/Q2')));
 assert.match(evidence.introFromFacts(result.edition.facts),/阿南.*上海/);
 assert.equal((await evidence.matchBook(lookUp,{...book,translator:'他人'},null)).reason,'edition_conflict');
});
