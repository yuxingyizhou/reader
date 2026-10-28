import type {ShelfQuery} from '@/lib/bookshelf/types';
const statuses=['all','want','reading','read'] as const,sorts=['added','readAt','title','author'] as const;
/** Only supported query values reach the shelf API; unrelated deep links remain intact. */
export function readShelfQuery(params:URLSearchParams):ShelfQuery{
 const status=params.get('status'),sort=params.get('sort'),page=Number(params.get('page'));
 return {query:(params.get('q')||'').slice(0,120),status:statuses.includes(status as typeof statuses[number])?status as ShelfQuery['status']:'all',sort:sorts.includes(sort as typeof sorts[number])?sort as ShelfQuery['sort']:'added',page:Number.isSafeInteger(page)&&page>0?Math.min(page,100000):1};
}
export function writeShelfQuery(url:URL,query:ShelfQuery):URL{const next=new URL(url);for(const [key,value,defaultValue] of [['q',query.query,''],['status',query.status,'all'],['sort',query.sort,'added'],['page',String(query.page),'1']]){if(value===defaultValue)next.searchParams.delete(key);else next.searchParams.set(key,value);}return next;}
