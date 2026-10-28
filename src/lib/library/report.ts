import type {LibraryBook} from './models';
export function completionYear(value:string|null):number|null {
 if(!value||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
 const date=new Date(`${value}T12:00:00Z`);
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?Number(value.slice(0,4)):null;
}
export function visibleBooks(books:LibraryBook[]){return [...new Map(books.filter(b=>!b.hidden).map(b=>[b.id,b])).values()];}
export function groupBooks(books:LibraryBook[],field:'author'|'category'){
 const values=new Map<string,number>();for(const b of books){const label=(field==='author'?b.author:b.details.category)?.trim()||(field==='author'?'未知作者':'未分类');values.set(label,(values.get(label)||0)+1);}
 return [...values].map(([label,count])=>({label,count})).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'zh-CN'));
}
export function annualLibraryReport(input:LibraryBook[],year:number){
 const read=visibleBooks(input).filter(b=>b.status==='read'),books=read.filter(b=>completionYear(b.details.completedDate)===year),rated=books.filter(b=>typeof b.details.rating==='number'&&b.details.rating>=1&&b.details.rating<=5);
 const months=Array<number>(12).fill(0);for(const b of books)months[Number(b.details.completedDate!.slice(5,7))-1]++;
 return {year,source:'library' as const,books,count:books.length,pages:books.reduce((n,b)=>n+(b.details.pages||0),0),missingPages:books.filter(b=>b.details.pages===null).length,undatedCount:read.filter(b=>completionYear(b.details.completedDate)===null).length,averageRating:rated.length?rated.reduce((n,b)=>n+b.details.rating!,0)/rated.length:null,fiveStarCount:rated.filter(b=>b.details.rating===5).length,months,authors:groupBooks(books,'author'),categories:groupBooks(books,'category'),timeSeconds:null};
}
