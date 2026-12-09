import {it,expect} from 'vitest';
import {parseIsbnBatch,lookupIsbnBatch} from '../../src/lib/bookshelf/isbn-batch';
it('normalizes pasted numbers and deduplicates equivalent ISBN10/13 without hiding invalid input',()=>{
 expect(parseIsbnBatch('ISBN: 978-0-14032872-1\n0140328726,9787212058937; wrong')).toEqual({isbns:['9780140328721','9787212058937'],duplicates:1,invalid:['wrong']});
 expect(parseIsbnBatch('9780140328721 9787212058937').isbns).toHaveLength(2);
 expect(()=>parseIsbnBatch('')).toThrow('EMPTY_ISBN_BATCH');
 const numbers=Array.from({length:21},(_,n)=>{const b='978'+String(n).padStart(9,'0'),sum=[...b].reduce((s,c,i)=>s+Number(c)*(i%2?3:1),0);return b+(10-sum%10)%10;});
 expect(()=>parseIsbnBatch(numbers.join('\n'))).toThrow('TOO_MANY_ISBNS');
});
it('queries sequentially, keeps partial results and pauses on quota instead of flooding the service',async()=>{
 const calls:string[]=[],results:unknown[]=[];
 const next=await lookupIsbnBatch(['a','b','c'],async isbn=>{calls.push(isbn);if(isbn==='b')throw Error('RATE_LIMITED');return {found:false,isbn};},new AbortController().signal,row=>results.push(row));
 expect(calls).toEqual(['a','b']);expect(results).toMatchObject([{isbn:'a',result:{found:false}},{isbn:'b',error:'RATE_LIMITED'}]);expect(next.paused).toBe(true);
});
it('stops when closed or cancelled and does not publish an aborted result',async()=>{
 const controller=new AbortController(),results:unknown[]=[];
 await lookupIsbnBatch(['a','b'],async isbn=>{controller.abort();return {found:false,isbn};},controller.signal,row=>results.push(row));
 expect(results).toEqual([]);
});
