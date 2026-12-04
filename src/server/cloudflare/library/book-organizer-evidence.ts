import {limitedOrganizerJson} from './book-organizer-provider';

type Edition = {
 key?:string;title?:string;isbn_10?:string[];isbn_13?:string[];
 authors?:{key?:string}[];languages?:{key?:string}[];description?:string|{value?:string};
};
export type BookEvidence={url:string;excerpt:string;match:'isbn'|'identity'};
const editionKey=/^\/books\/OL[1-9][0-9]{0,15}M$/;
const authorKey=/^\/authors\/OL[1-9][0-9]{0,15}A$/;
const origin='https://openlibrary.org';
const normalized=(value:string)=>value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
function isbn13(value:string){
 const number=value.replace(/[-\s]/g,'').toUpperCase();
 if(/^\d{9}[\dX]$/.test(number)){
  if(Array.from(number).reduce((sum,c,i)=>sum+(c==='X'?10:Number(c))*(10-i),0)%11)return '';
  const prefix='978'+number.slice(0,9);
  const checksum=(10-Array.from(prefix).reduce((sum,c,i)=>sum+Number(c)*(i%2?3:1),0)%10)%10;
  return prefix+checksum;
 }
 return /^\d{13}$/.test(number)&&Array.from(number).reduce((sum,c,i)=>sum+Number(c)*(i%2?3:1),0)%10===0?number:'';
}
async function lookup(path:string,fetcher:typeof fetch,signal:AbortSignal,redirect=false):Promise<unknown>{
 const response=await fetcher(origin+path,{redirect:'manual',signal,headers:{accept:'application/json'}});
 if(redirect&&[301,302,303,307,308].includes(response.status)){
  const target=new URL(response.headers.get('location')||'',origin);
  await response.body?.cancel();
  const key=target.pathname.replace(/\.json$/,'');
  if(target.origin!==origin||!editionKey.test(key)||target.search||target.hash)return null;
  return lookup(key+'.json',fetcher,signal);
 }
 return limitedOrganizerJson(response,150_000);
}

export async function bookEvidence(book:{title:string;author:string;isbn?:string|null;openLibraryEditionId?:string|null},
 language:string|null,editionId:string|null,fetcher=fetch):Promise<BookEvidence|null>{
 try{
  const supplied=book.isbn?.trim(),isbn=supplied?isbn13(supplied):'';
  if(supplied&&!isbn)return null;
  const key='/books/'+(editionId||book.openLibraryEditionId||'');
  if(!isbn&&(!language||!editionKey.test(key)))return null;
  const signal=AbortSignal.timeout(9000);
  const edition=await lookup(isbn?'/isbn/'+isbn+'.json':key+'.json',fetcher,signal,!!isbn) as Edition|null;
  if(!edition?.key||!editionKey.test(edition.key))return null;
  if(isbn){
   if(![...(edition.isbn_13||[]),...(edition.isbn_10||[])].some(value=>typeof value==='string'&&isbn13(value)===isbn))return null;
  }else{
   if(edition.key!==key||typeof edition.title!=='string'||normalized(edition.title)!==normalized(book.title)||
    !edition.languages?.some(value=>value.key==='/languages/'+language))return null;
   const authors=edition.authors||[];
   if(!authors.length||authors.length>6||authors.some(value=>typeof value.key!=='string'||!authorKey.test(value.key)))return null;
   const names=await Promise.all(authors.map(async value=>{
    const author=await lookup(value.key+'.json',fetcher,signal) as {name?:string}|null;
    return typeof author?.name==='string'?normalized(author.name):'';
   }));
   if(names.length!==1||names[0]!==normalized(book.author))return null;
  }
  const source=typeof edition.description==='string'?edition.description:edition.description?.value;
  if(typeof source!=='string')return null;
  const excerpt=Array.from(source.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()).slice(0,1200).join('');
  return excerpt?{url:origin+edition.key,excerpt,match:isbn?'isbn':'identity'}:null;
 }catch{return null;}
}
