import assert from 'node:assert/strict';
import {readerBrowser} from '../../helpers/reader-browser.mjs';

// Real browser persistence catches lost v1 data, cross-account leakage and late writes.
const fixture=await readerBrowser('<html><body></body></html>');
try {
 const {page}=fixture;
 const migration=await page.evaluate(async()=>{
  const request=indexedDB.open('shijian-reader',1);
  await new Promise((resolve,reject)=>{request.onupgradeneeded=()=>{for(const name of ['files','locations','settings'])request.result.createObjectStore(name);};request.onsuccess=resolve;request.onerror=reject;});
  const db=request.result,transaction=db.transaction(['files','locations','settings'],'readwrite');
  const hash='a'.repeat(64),key=JSON.stringify(['legacy','book']);
  transaction.objectStore('files').put({userId:'legacy',bookId:'book',hash,name:'old.epub',size:3,blob:new Blob(['old']),savedAt:1},key);
  transaction.objectStore('locations').put({hash,cfi:'epubcfi(/6/2!/4/2)',sectionHref:'old.xhtml',updatedAt:1},key);
  transaction.objectStore('settings').put({fontSize:23,lineHeight:2.1,theme:'night',animation:false},'legacy');
  await new Promise((resolve,reject)=>{transaction.oncomplete=resolve;transaction.onerror=reject;});
  const module=await import('/src/lib/reader/local-store.ts');window.store=module.readerStore;window.normalize=module.normalizeReaderSettings;
  let blocked;try{await store.getFile({userId:'legacy',bookId:'book'});}catch(error){blocked=error.code;}
  db.close();
  const file=await store.getFile({userId:'legacy',bookId:'book'});
  return {blocked,settings:await store.getSettings('legacy'),location:await store.getLocation({userId:'legacy',bookId:'book'},hash),text:await file.blob.text()};
 });
 assert.equal(migration.blocked,'STORAGE_UNAVAILABLE');
 assert.deepEqual(migration.settings,{fontSize:23,lineHeight:2.1,theme:'night',animation:false,pageMode:'double',margin:'normal'});
 assert.equal(migration.text,'old');assert.equal(migration.location.cfi,'epubcfi(/6/2!/4/2)');
 const settings=await page.evaluate(async()=>{
  await store.saveSettings('legacy',{fontSize:Infinity,lineHeight:NaN,theme:'night',animation:false,pageMode:'single',margin:'wide'});
  return {saved:await store.getSettings('legacy'),clamped:normalize({fontSize:0,lineHeight:99,pageMode:'invalid',margin:'invalid'})};
 });
 assert.deepEqual(settings.saved,{fontSize:19,lineHeight:1.9,theme:'night',animation:false,pageMode:'single',margin:'wide'});
 assert.deepEqual(settings.clamped,{fontSize:14,lineHeight:2.4,theme:'paper',animation:true,pageMode:'double',margin:'normal'});
 const result=await page.evaluate(async()=>{
  const a={userId:'a',bookId:'book'},otherBook={userId:'a',bookId:'other'},b={userId:'b',bookId:'book'};
  const file=new File(['one'],'book.epub'),first=await store.saveFile(a,file);
  await store.saveFile(otherBook,file);await store.saveFile(b,file);
  const bookmark=(id,cfi='/4/2',hash=first.hash)=>({hash,id,cfi:'epubcfi(/6/2!'+cfi+')',sectionHref:'chapter.xhtml',sectionLabel:'Chapter one',excerpt:'A passage',createdAt:1,updatedAt:1});
  await store.addBookmark(a,bookmark('first'));
  await store.addBookmark(a,bookmark('duplicate'));
  const deduped=await store.getBookmarks(a,first.hash),isolated=[await store.getBookmarks(b,first.hash),await store.getBookmarks(otherBook,first.hash),await store.getBookmarks(a,'b'.repeat(64))];
  await store.saveFile(a,file);const kept=await store.getBookmarks(a,first.hash);
  await store.addBookmark(a,{...bookmark('second','/4/4'),createdAt:2,updatedAt:2});
  await store.removeBookmark(a,'b'.repeat(64),'first');const wrongRemove=await store.getBookmarks(a,first.hash);
  await store.removeBookmark(a,first.hash,'first');const removed=await store.getBookmarks(a,first.hash);
  let invalid=0;
  for(const patch of [{id:''},{cfi:'javascript:alert(1)'},{excerpt:'x'.repeat(1001)},{sectionLabel:'x'.repeat(513)},{sectionHref:'x'.repeat(2049)},{createdAt:Infinity},{updatedAt:NaN},{hash:'bad'},{id:'x'.repeat(129)}]){
   try{await store.addBookmark(a,{...bookmark('invalid','/4/6'),...patch});}catch{invalid++;}
  }
  const afterInvalid=await store.getBookmarks(a,first.hash);
  store.checkpointLocation(a,bookmark('checkpoint'));
  const replacement=await store.saveFile(a,new File(['two'],'new.epub'));
  await store.addBookmark(a,bookmark('late-old'));
  const replaced=await store.getBookmarks(a,replacement.hash),old=await store.getBookmarks(a,first.hash),checkpointAfterReplace=localStorage.getItem('shijian-reader-position:'+JSON.stringify(['a','book']));
  const fresh=bookmark('fresh','/4/2',replacement.hash);await store.addBookmark(a,fresh);
  store.checkpointLocation(a,fresh);
  const pendingRemove=store.removeFile(a),pendingLate=store.addBookmark(a,{...fresh,id:'late'});await Promise.all([pendingRemove,pendingLate]);
  const afterRemove=await store.getBookmarks(a,replacement.hash),checkpointAfterRemove=localStorage.getItem('shijian-reader-position:'+JSON.stringify(['a','book']));
  await store.addBookmark(b,bookmark('account-b'));await store.addBookmark(otherBook,bookmark('account-a'));
  store.checkpointLocation(otherBook,bookmark('checkpoint'));
  await Promise.all([store.addBookmark(otherBook,bookmark('pending','/4/4')),store.clearUser('a')]);
  await store.addBookmark(otherBook,bookmark('late-clear'));
  return {deduped,isolated,kept,wrongRemove,removed,invalid,afterInvalid,replaced,old,checkpointAfterReplace,afterRemove,checkpointAfterRemove,cleared:await store.getBookmarks(otherBook,first.hash),otherAccount:await store.getBookmarks(b,first.hash),checkpointAfterClear:localStorage.getItem('shijian-reader-position:'+JSON.stringify(['a','other']))};
 });
 assert.deepEqual(result.deduped.map(x=>x.id),['first']);assert.deepEqual(result.isolated,[[],[],[]]);
 assert.deepEqual(result.kept.map(x=>x.id),['first']);assert.deepEqual(result.wrongRemove.map(x=>x.id),['second','first']);assert.deepEqual(result.removed.map(x=>x.id),['second']);
 assert.equal(result.invalid,9);assert.deepEqual(result.afterInvalid.map(x=>x.id),['second']);
 for(const key of ['replaced','old','afterRemove','cleared'])assert.deepEqual(result[key],[]);
 for(const key of ['checkpointAfterReplace','checkpointAfterRemove','checkpointAfterClear'])assert.equal(result[key],null);
 assert.deepEqual(result.otherAccount.map(x=>x.id),['account-b']);
 await page.reload({waitUntil:'networkidle'});
 const persisted=await page.evaluate(async()=>{const {readerStore}=await import('/src/lib/reader/local-store.ts');const key={userId:'b',bookId:'book'},file=await readerStore.getFile(key);return readerStore.getBookmarks(key,file.hash);});
 assert.deepEqual(persisted.map(x=>x.id),['account-b']);
 console.log('PASS v1 data migration and blocked-upgrade recovery; finite/default settings; private hash-scoped bookmarks across reload; validation; CFI deduplication; replacement/removal/clear guards.');
}finally{await fixture.close();}
