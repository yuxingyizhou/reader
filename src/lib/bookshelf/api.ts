import {rpc} from '../api';
import type {Book} from '../types';
import type {WereadTarget} from '../weread/types';
import {openLibraryKeys,type OpenLibraryResult} from './open-library';
import type {ShelfItem,ShelfMetadata,ShelfStatus,ShelfQuery,ShelfPage,ImportCandidate,ImportMatch,ImportBatchRow,ImportBatchResult} from './types';
const editableMetadata=(m:ShelfMetadata):ShelfMetadata=>({...Object.fromEntries(openLibraryKeys.filter(k=>k in m).map(k=>[k,m[k]])),title:m.title,author:m.author,isbn:m.isbn,coverUrl:m.coverUrl,intro:m.intro,sourceUrl:m.sourceUrl});
export const shelfApi={
 lookupIsbn:async(isbn:string,signal?:AbortSignal):Promise<OpenLibraryResult>=>{const r=await fetch('/api/bookshelf/isbn',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({isbn}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000)});const data=await r.json() as OpenLibraryResult&{error?:{code:string}};if(!r.ok)throw Error(data.error?.code||'OPEN_LIBRARY_UNAVAILABLE');return data;},
 wereadTargets:()=>rpc<WereadTarget[]>('my_weread_sync_targets'),
 get:(id:string)=>rpc<ShelfItem>('get_personal_shelf_entry',{p_entry_id:id}),
 removed:(page=1)=>rpc<ShelfPage>('my_removed_shelf',{p_page:page}),
 list:(q:ShelfQuery)=>rpc<ShelfPage>('my_personal_shelf',{p_query:q.query,p_status:q.status,p_sort:q.sort,p_page:q.page,...(q.missing?{p_missing:q.missing}:{})}),
 add:(m:ShelfMetadata,status:ShelfStatus)=>rpc<ShelfItem>('add_shelf_entry',{p_metadata:m,p_status:status}),
 update:(id:string,m:ShelfMetadata,status:ShelfStatus)=>rpc<ShelfItem>('update_shelf_entry',{p_entry_id:id,p_metadata:editableMetadata(m),p_status:status}),
 hide:(id:string)=>rpc<void>('hide_shelf_entry',{p_entry_id:id}),
 deleteMany:(ids:string[])=>rpc<{deleted:number}>('delete_shelf_entries',{p_entry_ids:ids}),
 restore:(id:string)=>rpc<ShelfItem>('restore_shelf_entry',{p_entry_id:id}),
 prepareEpub:(m:ShelfMetadata,status:ShelfStatus='want')=>rpc<{entryId:string;book:Book}>('prepare_private_epub',{p_metadata:m,p_status:status}),
 registerPrivateBook:(id:string)=>rpc<Book>('register_private_shelf_book',{p_entry_id:id}),
 registerBook:(id:string)=>rpc<Book>('register_shelf_book',{p_entry_id:id}),
 readingContext:()=>rpc<{roomId:string;bookId:string|null}|null>('shelf_reading_context'),
 match:async(rows:ImportCandidate[])=>{const results:ImportMatch[]=[];for(let offset=0;offset<rows.length;){let end=Math.min(rows.length,offset+50);while(end>offset&&new TextEncoder().encode(JSON.stringify({method:'preview_shelf_import',args:{p_rows:rows.slice(offset,end)}})).length>500000)end--;if(end===offset)throw Error('PAYLOAD_TOO_LARGE');results.push(...await rpc<ImportMatch[]>('preview_shelf_import',{p_rows:rows.slice(offset,end)}));offset=end;}return results;},
 importBatch:(id:string,rows:ImportBatchRow[])=>rpc<ImportBatchResult>('import_shelf_batch',{p_request_id:id,p_rows:rows}),
};
export function shelfError(e:unknown){const s=String(e);if(/PGRST202|does not exist|Could not find.*function/.test(s))return '书架服务尚未准备就绪，请联系管理员。';if(s.includes('ACTIVE_READING'))return '这本书正在阅读，请先结束阅读，再彻底删除。';if(s.includes('BOOK_IDENTITY_LOCKED'))return '已关联阅读记录的书名和作者需保留，可另建书籍版本。';if(s.includes('FORBIDDEN'))return '无法访问这本书，请重新载入书架。';if(s.includes('RATE_LIMITED'))return '操作太频繁，请稍后重试。';if(/INVALID|TOO_MANY|PAYLOAD/.test(s))return '请检查书名、作者、ISBN 和所选数量。';return '连接暂时中断，请重试；导入可确认上一批结果后继续。';}
