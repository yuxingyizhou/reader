import type {ShelfItem} from '@/lib/bookshelf/types';
// Adapted from sunnynanavati/jev-bookshelf 4068b52 (MIT); copyright 2026 Sunny Nanavati.
export type VisualBook=Pick<ShelfItem,'id'|'title'|'author'>&{height:number;width:number;mark:string};
export function visualBook(item:ShelfItem):VisualBook{let seed=7;for(const c of item.id)seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;return {id:item.id,title:item.title,author:item.author,height:150+seed%55,width:32+(seed>>>8)%24,mark:'✦'};}
