import Papa from 'papaparse';
import {openLibraryKeys} from './open-library';
import {normalizeCandidate} from './normalize';
import type {ImportPreviewData,ShelfItem} from './types';
export const FILE_LIMIT=2_000_000;
const columns=new Set([...openLibraryKeys,'title','author','isbn','isbn13','coverUrl','intro','sourceUrl','externalId','status','externalReadAt','externalProgress','sourcePrivate','Title','Author','ISBN','ISBN13','Book Id','Exclusive Shelf','Date Read','Date Added','Bookshelves','My Rating','Average Rating','Publisher','Binding','Number of Pages','Year Published','Original Publication Year','My Review','Spoiler','Private Notes','Read Count','Owned Copies','Bookshelves with positions','书名','作者','状态','简介','封面','链接','最后阅读']);
export function parseShelfFile(text:string,format:'csv'|'json'):ImportPreviewData{
 if(new TextEncoder().encode(text).byteLength>FILE_LIMIT)throw Error('FILE_TOO_LARGE');
 let rows:unknown[];
 if(format==='json'){let data:unknown;try{data=JSON.parse(text.replace(/^\ufeff/,''));}catch{throw Error('INVALID_JSON');}
 rows=Array.isArray(data)?data: data&&typeof data==='object'&&Object.keys(data).length===1&&Array.isArray((data as {items:unknown}).items)?(data as {items:unknown[]}).items:[];
 if(!Array.isArray(data)&&!(data&&typeof data==='object'&&Object.keys(data).length===1&&Array.isArray((data as {items:unknown}).items)))throw Error('INVALID_JSON');
 if(rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)||Object.keys(r).some(k=>!columns.has(k))))throw Error('UNKNOWN_FIELD');
 }else{const parsed=Papa.parse<Record<string,string>>(text.replace(/^\ufeff/,''),{header:true,dynamicTyping:false,skipEmptyLines:'greedy'});if(parsed.errors.length)throw Error('INVALID_CSV');rows=parsed.data;}
 if(rows.length>500)throw Error('TOO_MANY_ITEMS');if(!rows.length)throw Error('EMPTY_FILE');
 const items=rows.map((r,i)=>normalizeCandidate(r,'file',i));return {items,total:items.length,invalid:items.filter(x=>x.issues.length).length,detected:{ebooks:items.length,albums:0,articleCollection:false},warnings:[]};
}
export function exportShelfCsv(items:ShelfItem[]){return '\ufeff'+Papa.unparse(items.map(({title,author,isbn,status,coverUrl,intro,sourceUrl,openLibraryCoverId,openLibraryEditionId,openLibraryWorkId})=>({title,author,isbn,status,coverUrl,intro,sourceUrl,openLibraryCoverId,openLibraryEditionId,openLibraryWorkId})),{escapeFormulae:true});}
