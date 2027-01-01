import {expect,it,vi} from 'vitest';
import {categoryRefill,applyRefill} from '../../src/lib/bookshelf/category-refill';
import {exportShelfCsv} from '../../src/lib/bookshelf/files';
import type {LibraryBook} from '../../src/lib/library/models';
import {bookCategories} from '../../src/lib/bookshelf/categories';
import {Vector3,Box3} from 'three';
import {varyCircuit} from '../../src/components/library/atlas/voyage';

const book=(id:string,category:string|null=null)=>({id,title:'同名,书',author:'作者',status:'reading',details:{category,revision:4,rating:5,tags:['保留']}} as LibraryBook);
it('roundtrips all six categories by stable ID and only patches missing categories',async()=>{
 const books=bookCategories.map((_,i)=>book(String(i)));
 const csv=exportShelfCsv([...bookCategories.map((c,i)=>book(String(i),c)),book('blank'),book('old','历史')]);
 const plan=categoryRefill(csv,[...books.reverse(),book('blank'),book('old','文学')]);
 expect(plan).toMatchObject({blank:1,existing:1,errors:[]});
 const save=vi.fn(async(rows:{id:string}[])=>rows.map(({id})=>({id,status:'saved' as const})));
 await applyRefill(plan,save,()=>{},()=>true);
 expect(save.mock.calls[0][0]).toEqual(bookCategories.map((category,i)=>({id:String(i),category,expectedRevision:4})));
 expect(categoryRefill(csv,bookCategories.map((c,i)=>book(String(i),c)).concat(book('old','文学'))).changes).toHaveLength(0);
});
it('rejects invalid, duplicate, foreign, renamed or ambiguous rows before any writes',async()=>{
 const csv=exportShelfCsv([book('a','文学'),book('a','历史'),book('foreign','历史'),book('b','哲学')]);
 const plan=categoryRefill(csv.replace('哲学','无效'),[book('a'),book('b')]);
 expect(plan.errors).toHaveLength(3);
 const save=vi.fn();
 await applyRefill(plan,save,()=>{},()=>true);
 expect(save).not.toHaveBeenCalled();
 expect(categoryRefill(csv.replace('同名','更名'),[book('a')]).errors.length).toBeGreaterThan(0);
 const old='title,author,category\n"同名,书",作者,历史';
 expect(categoryRefill(old,[book('a'),book('b')]).errors).toHaveLength(1);
 expect(categoryRefill(old,[book('a')]).changes[0].id).toBe('a');
});
it('keeps varied tracks inside the reserved corridor and preserves anchors',()=>{
 const base=Array.from({length:385},(_,i)=>new Vector3(24*Math.cos(i*Math.PI/192),0,12*Math.sin(i*Math.PI/192)));
 const bounds=new Box3().setFromPoints(base);
 const a=varyCircuit(base,()=>true,()=>.2),b=varyCircuit(base,()=>true,()=>.8);
 expect(Math.max(...a.map((p,i)=>p.distanceTo(b[i])))).toBeGreaterThan(2);
 expect(a.every((p,i)=>bounds.containsPoint(p)&&p.distanceTo(base[i])<=2.80001)).toBe(true);
 for(const i of [0,192,384])expect(a[i].distanceTo(base[i])).toBeLessThan(1e-8);
 expect(varyCircuit(base,()=>false)).toBe(base);
});

it('processes all valid rows across batches, waits on throttling and continues past conflicts',async()=>{
 const books=Array.from({length:537},(_,i)=>book(String(i)));
 const plan=categoryRefill(exportShelfCsv(books.map(b=>book(b.id,'历史')))+'\r\nwrong',books);
 expect(plan.errors.length).toBeGreaterThan(0);
 const wait=vi.fn(async()=>{});
 const progress=vi.fn();
 let calls=0;
 await applyRefill(plan,async rows=>{
  if(!calls++)throw Error('RATE_LIMITED');
  return rows.map(({id})=>({id,status:id==='10'?'changed':'saved'}));
 },progress,()=>true,wait);
 expect(wait).toHaveBeenCalledOnce();
 expect(progress.mock.lastCall![0]).toMatchObject({saved:536,waiting:false,failed:[expect.stringContaining('资料已更新')]});
});
