import type {LibraryBook,LibraryStats} from './models';
export function libraryStats(books:LibraryBook[]):LibraryStats {
 const visible=books.filter(b=>!b.hidden),read=visible.filter(b=>b.status==='read'),rated=read.filter(b=>b.details.rating!==null);
 const years=new Map<number,{year:number;count:number;pages:number}>(),categories=new Map<string,number>(),authors=new Map<string,number>();
 for(const b of read){const category=b.details.category||'未分类';categories.set(category,(categories.get(category)||0)+1);authors.set(b.author,(authors.get(b.author)||0)+1);}
 for(const b of read){if(b.details.completedDate){const year=Number(b.details.completedDate.slice(0,4)),v=years.get(year)||{year,count:0,pages:0};v.count++;v.pages+=b.details.pages||0;years.set(year,v);}}
 const localLedgers=new Map<string,number>();for(const b of visible){const key=b.bookId||b.id;localLedgers.set(key,Math.max(localLedgers.get(key)||0,b.seconds));}
 const grouped=(m:Map<string,number>)=>[...m].map(([label,count])=>({label,count})).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label));
 return {readCount:read.length,knownReadPages:read.reduce((n,b)=>n+(b.details.pages||0),0),missingPages:read.filter(b=>b.details.pages===null).length,missingCompletedDate:read.filter(b=>!b.details.completedDate).length,missingRating:read.length-rated.length,averageRating:rated.length?rated.reduce((n,b)=>n+b.details.rating!,0)/rated.length:null,byYear:[...years.values()].sort((a,b)=>b.year-a.year),byCategory:grouped(categories),byAuthor:grouped(authors),byRating:[1,2,3,4,5].map(rating=>({rating,count:read.filter(b=>b.details.rating===rating).length})),localSeconds:[...localLedgers.values()].reduce((a,b)=>a+b,0),wereadSeconds:visible.reduce((n,b)=>n+(b.externalSeconds||0),0),fiveStarIds:visible.filter(b=>b.details.rating===5).map(b=>b.id),readingIds:visible.filter(b=>b.status==='reading').map(b=>b.id)};
}
