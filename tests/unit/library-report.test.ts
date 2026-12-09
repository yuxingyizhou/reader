import {describe,it,expect} from 'vitest';
import {annualLibraryReport,completionYear} from '../../src/lib/library/report';
import type {LibraryBook} from '../../src/lib/library/models';
const book=(id:string,date:string|null,extra:Partial<LibraryBook>={}):LibraryBook=>({id,title:id,author:'甲、乙',status:'read',source:'weread',seconds:3600,externalSeconds:90000,addedAt:'2026-01-01',lastReadAt:null,bookId:null,amberCreatedAt:null,isbn:null,coverUrl:null,intro:null,sourceUrl:null,details:{rating:5,pages:120,publicationYear:null,completedDate:date,startedDate:null,category:'文学',tags:[],revision:1,updatedAt:null},...extra});
describe('annualLibraryReport',()=>{
 it('uses valid completion dates rather than import dates, progress or lifetime seconds',()=>{
  const report=annualLibraryReport([book('a','2026-02-28'),book('b',null),book('c','2026-02-30'),book('d','2025-12-31'),book('e','2026-04-01',{status:'reading'})],2026);
  expect(report.count).toBe(1);expect(report.pages).toBe(120);expect(report.undatedCount).toBe(2);expect(report.months).toEqual([0,1,0,0,0,0,0,0,0,0,0,0]);expect(report.timeSeconds).toBeNull();
 });
 it('counts a shelf entry once, excludes hidden books and preserves joint authors',()=>{
  const report=annualLibraryReport([book('a','2026-02-28'),book('a','2026-02-28'),book('b','2026-02-28',{hidden:true}),book('c','2026-06-12')],2026);
  expect(report.count).toBe(2);expect(report.authors).toEqual([{label:'甲、乙',count:2}]);expect(report.fiveStarCount).toBe(2);
 });
 it('distinguishes missing pages and ratings from zero values',()=>{
  const b=book('a','2026-02-28');b.details={...b.details,pages:null,rating:null};const report=annualLibraryReport([b],2026);
  expect(report.missingPages).toBe(1);expect(report.averageRating).toBeNull();
 });
});
describe('completionYear',()=>{it('rejects rolled-over dates and non-date strings',()=>{expect(completionYear('2024-02-29')).toBe(2024);expect(completionYear('2025-02-29')).toBeNull();expect(completionYear('2026-01-01T00:00:00Z')).toBeNull();});});

