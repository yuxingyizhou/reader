import {openLibraryCoverUrl,type OpenLibraryFields} from './open-library';
import {safeCoverUrl} from './urls';
export type StoredCover={localCoverUrl?:string|null};
export function localCoverUrl(id:string,state:string,generation:number){return ['queued','saving','ready','failed'].includes(state)?`/api/book-covers/entries/${encodeURIComponent(id)}?v=${generation}`:null;}
export function coverImageUrl(item:OpenLibraryFields&StoredCover&{coverUrl?:string|null},size:'M'|'L'='L'){
 if('localCoverUrl' in item){const url=item.localCoverUrl;return typeof url==='string'&&/^\/api\/book-covers\/entries\/[A-Za-z0-9%_.~-]+\?v=[0-9]+$/.test(url)?url:null;}
 return openLibraryCoverUrl(item,size)||safeCoverUrl(item.coverUrl);
}
