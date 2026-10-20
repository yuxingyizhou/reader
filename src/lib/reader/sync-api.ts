import {apiFetch} from '../auth-client';
import type {ReaderOperation,ReaderOperationResult,ReaderRecentItem,ReaderScope,ReaderStatePage} from './state-types';
const publicScope=({bookId,hash}:ReaderScope)=>({bookId,hash});
export const readerSyncBody=(scope:ReaderScope,operations:ReaderOperation[])=>JSON.stringify({scope:publicScope(scope),operations});
export const readerSyncApi={
 state(scope:ReaderScope,cursor:string|null,signal:AbortSignal,knownVersion?:number){const query=new URLSearchParams(publicScope(scope));if(cursor)query.set('cursor',cursor);else if(knownVersion!==undefined)query.set('knownVersion',String(knownVersion));return apiFetch<ReaderStatePage>('/api/reader/state?'+query,{signal});},
 sync(scope:ReaderScope,operations:ReaderOperation[],signal:AbortSignal){return apiFetch<{results:ReaderOperationResult[];stateVersion:number}>('/api/reader/sync',{method:'POST',body:readerSyncBody(scope,operations),signal});},
 recentBook(bookId:string,signal?:AbortSignal){return apiFetch<{items:ReaderRecentItem[];nextCursor:string|null}>('/api/reader/recent?bookId='+encodeURIComponent(bookId),{signal});},
 recent(cursor:string|null,signal?:AbortSignal){return apiFetch<{items:ReaderRecentItem[];nextCursor:string|null}>('/api/reader/recent'+(cursor?'?cursor='+encodeURIComponent(cursor):''),{signal});}
};
