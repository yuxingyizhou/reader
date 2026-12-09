import {it,expect} from 'vitest';
import {libraryStats} from '../../../src/lib/library/stats';
import type {LibraryBook} from '../../../src/lib/library/models';
it('counts entries but never sums the same shared local book ledger twice',()=>{
 const details={rating:5,pages:100,publicationYear:null,completedDate:'2025-02-01',startedDate:null,category:'文学',tags:[],revision:1,updatedAt:0};
 const first:LibraryBook={id:'one',bookId:'same-book',hidden:false,title:'一本书',author:'作者',status:'read',seconds:600,externalSeconds:20,details,isbn:null,coverUrl:null,intro:null,sourceUrl:null,addedAt:'2025-01-01',lastReadAt:null,amberCreatedAt:null,source:'manual'};
 const result=libraryStats([first,{...first,id:'two'},{...first,id:'hidden',hidden:true,seconds:999},{...first,id:'want',bookId:null,status:'want',seconds:0,details:{...details,rating:null}}]);
 expect(result.readCount).toBe(2);expect(result.localSeconds).toBe(600);expect(result.byCategory).toEqual([{label:'文学',count:2}]);expect(result.byRating.find(r=>r.rating===5)?.count).toBe(2);expect(result.averageRating).toBe(5);
});
