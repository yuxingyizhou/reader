import type {ImportCandidate,ShelfSource,ShelfStatus} from './types';
import {safeCoverUrl,safeSourceUrl} from './urls';
import {readImportDetails} from './import-details';
import {readOpenLibraryFields,type OpenLibraryFields} from './open-library';
const text=(v:unknown)=>typeof v==='string'?v.trim():typeof v==='number'&&Number.isFinite(v)?String(v):'';
export function validIsbn(s:string){if(/^\d{13}$/.test(s))return [...s].reduce((n,c,i)=>n+Number(c)*(i%2?3:1),0)%10===0;if(/^\d{9}[\dX]$/.test(s))return [...s].reduce((n,c,i)=>n+(c==='X'?10:Number(c))*(10-i),0)%11===0;return false;}
export function canonicalIsbn(input:string|null|undefined){
 const value=input?.replace(/[\s-]/g,'').toUpperCase()||'';
 if(!validIsbn(value))return '';
 if(value.length===13)return /^(978|979)/.test(value)?value:'';
 const base='978'+value.slice(0,9);
 return base+(10-[...base].reduce((sum,n,i)=>sum+Number(n)*(i%2?3:1),0)%10)%10;
}
function identity(t:string,a:string,isbn:string|null){const s=JSON.stringify([t.toLowerCase().replace(/\s+/g,''),a.toLowerCase().replace(/\s+/g,''),isbn]);return [2166136261,2246822519,3266489917,668265263].map(seed=>{let h=seed;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return (h>>>0).toString(16).padStart(8,'0');}).join('');}
export function normalizeCandidate(raw:unknown,source:ShelfSource,index:number):ImportCandidate{
 const r=(raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{}) as Record<string,unknown>;
 const get=(...keys:string[])=>{for(const k of keys)if(r[k]!=null&&r[k]!=='')return r[k];return null;};
 const title=text(get('title','Title','书名')),author=text(get('author','Author','作者'));
 const isbn=text(get('isbn','ISBN13','ISBN','isbn13')).replace(/^="(.*)"$/,'$1').replace(/[\s-]/g,'').toUpperCase()||null;
 const st=text(get('status','Exclusive Shelf','状态'));const statuses:Record<string,ShelfStatus>={want:'want',reading:'reading',read:'read','to-read':'want','currently-reading':'reading','想读':'want','在读':'reading','已读':'read'};
 const provider=source==='file'&&'Exclusive Shelf' in r?'goodreads':source;
 const externalId=text(get('externalId','Book Id','bookId'))||identity(title,author,isbn);
 const intro=text(get('intro','简介'))||null,issues:string[]=[];
 if(!title||[...title].length>120)issues.push('请填写书名，最多 120 字');if(!author||[...author].length>100)issues.push('请填写作者');if(isbn&&!validIsbn(isbn))issues.push('ISBN 无效');if(intro&&[...intro].length>4000)issues.push('简介最多 4000 字');if(externalId.length>200)issues.push('来源 ID 过长');
 const date=get('externalReadAt','Date Read','最后阅读');let externalReadAt:string|null=null;
 if(date!=null&&text(date)){const d=new Date(text(date));if(Number.isFinite(d.getTime()))externalReadAt=d.toISOString();}
 const progress=get('externalProgress'),p=typeof progress==='number'&&Number.isFinite(progress)&&progress>=0&&progress<=100?progress:null;
 const extra=readImportDetails(r);issues.push(...extra.issues);
 if(st&&!statuses[st])issues.push('阅读状态不支持，请映射为想读、在读或已读后重新导入');
 let library:OpenLibraryFields={};try{library=readOpenLibraryFields(r);}catch{issues.push('Open Library 标识无效');}
 return {...library,...(extra.details?{libraryDetails:extra.details}:{}),rowId:String(index),provider,externalId,title,author,isbn,intro,status:statuses[st]||null,coverUrl:safeCoverUrl(get('coverUrl','cover','封面')),sourceUrl:safeSourceUrl(get('sourceUrl','readerLink','链接')),externalReadAt,externalProgress:p,sourcePrivate:get('sourcePrivate','secret')===true||get('sourcePrivate','secret')===1,issues};
}
