import {describe,it,expect} from 'vitest';
import {normalizeCandidate} from '../../src/lib/bookshelf/normalize';
import {parseShelfFile,exportShelfCsv} from '../../src/lib/bookshelf/files';
import type {ShelfItem} from '../../src/lib/bookshelf/types';
describe('extended book imports',()=>{
 it('preserves explicitly provided details while leaving absent fields untouched',()=>{const row=normalizeCandidate({title:'书籍',author:'作者',rating:5,category:null,tags:['文学']},'file',0);expect(row.libraryDetails).toEqual({rating:5,category:null,tags:['文学']});expect(row.libraryDetails).not.toHaveProperty('pages');expect(row.issues).toEqual([]);expect(normalizeCandidate({title:'书籍',author:'作者'},'file',0)).not.toHaveProperty('libraryDetails');});
 it('uses Goodreads personal rating and confirmed Date Read, never Average Rating',()=>{const row=normalizeCandidate({Title:'Title',Author:'Author','Exclusive Shelf':'read','My Rating':'0','Average Rating':'4.7','Date Read':'2024/02/29','Number of Pages':'120','Year Published':'2000'},'file',0);expect(row.libraryDetails).toEqual({rating:null,pages:120,publicationYear:2000,completedDate:'2024-02-29'});expect(row.issues).toEqual([]);const average=normalizeCandidate({title:'T',author:'A','Average Rating':4.7},'file',0);expect(average.libraryDetails).toBeUndefined();});
 it('rejects impossible calendar dates, unsupported status and invalid personal ranges',()=>{const row=normalizeCandidate({title:'T',author:'A',status:'dnf',rating:0,pages:-1,publicationYear:10000,completedDate:'2023-02-29'},'file',0);expect(row.issues.length).toBe(5);});
 it('roundtrips extended CSV and versioned full library JSON without importing private identifiers',()=>{const item={id:'private',title:'中文书',author:'作者',status:'read',details:{rating:5,pages:300,completedDate:'2024-02-29',category:'文学',tags:['小说','中文']}} as unknown as ShelfItem;const csv=exportShelfCsv([item]);const row=parseShelfFile(csv,'csv').items[0];expect(row.issues).toEqual([]);expect(row.libraryDetails).toMatchObject({rating:5,pages:300,tags:['小说','中文']});const json=parseShelfFile(JSON.stringify({version:1,books:[item],content:[],profile:{}}),'json').items[0];expect(json.libraryDetails).toMatchObject({rating:5,completedDate:'2024-02-29'});expect(json).not.toHaveProperty('id');});
});

it('round trips all categories after an empty first row and rejects arbitrary writes',async()=>{
 const {bookCategories}=await import('../../src/lib/bookshelf/categories');
 const {validateImportDetails}=await import('../../src/server/cloudflare/library/import-details');
 const categories=[null,...bookCategories,null];
 const books=categories.map((category,i)=>({title:'测试书'+i,author:'作者',status:'read',...(i?{details:{category}}:{})}));
 const csv=exportShelfCsv(books as unknown as ShelfItem[]);
 const rows=parseShelfFile(csv,'csv').items;
 expect(rows.map(row=>row.issues)).toEqual(books.map(()=>[]));
 expect(rows.map(row=>validateImportDetails(row.libraryDetails).category)).toEqual(categories);
 const json=parseShelfFile(JSON.stringify({version:1,books}),'json').items;
 expect(json.map(row=>row.libraryDetails?.category??null)).toEqual(categories);
 expect(normalizeCandidate({title:'甲',分类:'任意'},'file',0).issues.join()).toContain('分类');
 expect(validateImportDetails({category:''})).toEqual({category:null});
 expect(validateImportDetails({})).toEqual({});
 expect(()=>validateImportDetails({category:'任意'})).toThrow();
});
