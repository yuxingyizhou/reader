import type {ShelfMetadata} from './types';
import {safeCoverUrl} from './urls';
export type OpenLibraryFields={openLibraryCoverId?:number|null;openLibraryEditionId?:string|null;openLibraryWorkId?:string|null};
export type OpenLibraryResult={found:false;isbn:string}|({found:true;isbn:string;title:string;author:string;warnings:string[];coverUrl?:string|null;provider?:'openlibrary'|'jisu'|'openlibrary+jisu'}&Required<OpenLibraryFields>);
export const openLibraryKeys=['openLibraryCoverId','openLibraryEditionId','openLibraryWorkId'] as const;
export function coverId(value:unknown):number|null{return typeof value==='number'&&Number.isSafeInteger(value)&&value>0?value:null;}
export function libraryId(value:unknown,kind:'M'|'W'):string|null{return typeof value==='string'&&new RegExp('^OL[1-9][0-9]{0,15}'+kind+'$').test(value)?value:null;}
export function readOpenLibraryFields(raw:Record<string,unknown>):OpenLibraryFields{
 const fields:OpenLibraryFields={};
 for(const key of openLibraryKeys){if(!(key in raw))continue;const value=raw[key];if(value===null||value===undefined||value===''){fields[key]=null;continue;}
  if(key==='openLibraryCoverId'){const id=coverId(typeof value==='string'&&/^[1-9][0-9]*$/.test(value)?Number(value):value);if(!id)throw Error('INVALID_OPEN_LIBRARY');fields[key]=id;}
  else{const id=libraryId(value,key==='openLibraryEditionId'?'M':'W');if(!id)throw Error('INVALID_OPEN_LIBRARY');fields[key]=id;}
 }
 return fields;
}
export function openLibraryCoverUrl(item:OpenLibraryFields,size:'M'|'L'='L'):string|null{const id=coverId(item.openLibraryCoverId);return id?`https://covers.openlibrary.org/b/id/${id}-${size}.jpg?default=false`:null;}
export function applyOpenLibraryMetadata<T extends ShelfMetadata>(current:T,result:Extract<OpenLibraryResult,{found:true}>,identityLocked:boolean):T&OpenLibraryFields{
 return {...current,isbn:result.isbn,title:identityLocked?current.title:result.title||current.title,author:identityLocked?current.author:result.author||current.author,
  openLibraryEditionId:result.openLibraryEditionId,openLibraryWorkId:result.openLibraryWorkId,
  ...(result.openLibraryCoverId?{coverUrl:null,openLibraryCoverId:result.openLibraryCoverId}:safeCoverUrl(result.coverUrl)?{coverUrl:safeCoverUrl(result.coverUrl),openLibraryCoverId:null}:{}),
  sourceUrl:current.sourceUrl||(result.openLibraryEditionId?`https://openlibrary.org/books/${result.openLibraryEditionId}`:null)};
}
export function isbnLookupError(error:unknown):string{const code=error instanceof Error?error.message:'';return ({INVALID_ISBN:'ISBN 无效，请检查 10 位或 13 位号码及校验位。',UNAUTHENTICATED:'请先进入书架或登录后查询。',OPEN_LIBRARY_UNAVAILABLE:'Open Library 暂时无法连接，资料保持不变，可稍后重试或手动填写。',OPEN_LIBRARY_BUSY:'Open Library 查询繁忙，请稍后重试。',OPEN_LIBRARY_INVALID:'Open Library 返回的资料暂时无法使用，请手动填写。',ISBN_FALLBACK_UNAVAILABLE:'兜底资料服务暂时不可用，请稍后重试或手动填写。',ISBN_FALLBACK_INVALID:'兜底资料暂时无法使用，请核对 ISBN 或手动填写。',ISBN_FALLBACK_BUSY:'兜底查询繁忙或已达调用上限，请稍后再试。',RATE_LIMITED:'查询过于频繁，请稍后再试。'} as Record<string,string>)[code]||'查询失败，资料保持不变，可手动填写。';}
