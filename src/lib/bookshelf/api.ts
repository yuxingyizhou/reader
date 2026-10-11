import {rpc} from '../supabase';
import type {Book} from '../types';
import type {ShelfItem,ShelfMetadata,ShelfStatus,ShelfQuery,ShelfPage,ImportCandidate,ImportMatch,ImportBatchRow,ImportBatchResult} from './types';
export const shelfApi={
 get:(id:string)=>rpc<ShelfItem>('get_personal_shelf_entry',{p_entry_id:id}),
 removed:(page=1)=>rpc<ShelfPage>('my_removed_shelf',{p_page:page}),
 list:(q:ShelfQuery)=>rpc<ShelfPage>('my_personal_shelf',{p_query:q.query,p_status:q.status,p_sort:q.sort,p_page:q.page}),
 add:(m:ShelfMetadata,status:ShelfStatus)=>rpc<ShelfItem>('add_shelf_entry',{p_metadata:m,p_status:status}),
 update:(id:string,m:ShelfMetadata,status:ShelfStatus)=>rpc<ShelfItem>('update_shelf_entry',{p_entry_id:id,p_metadata:m,p_status:status}),
 hide:(id:string)=>rpc<void>('hide_shelf_entry',{p_entry_id:id}),
 restore:(id:string)=>rpc<ShelfItem>('restore_shelf_entry',{p_entry_id:id}),
 registerBook:(id:string)=>rpc<Book>('register_shelf_book',{p_entry_id:id}),
 readingContext:()=>rpc<{roomId:string;bookId:string|null}|null>('shelf_reading_context'),
 match:(rows:ImportCandidate[])=>rpc<ImportMatch[]>('preview_shelf_import',{p_rows:rows}),
 importBatch:(id:string,rows:ImportBatchRow[])=>rpc<ImportBatchResult>('import_shelf_batch',{p_request_id:id,p_rows:rows}),
};
export function shelfError(e:unknown){const s=String(e);if(/PGRST202|does not exist|Could not find.*function/.test(s))return '请先执行书架增量迁移 008、009、010，再重试。';if(s.includes('BOOK_IDENTITY_LOCKED'))return '已关联阅读记录的书名和作者需保留，可另建书籍版本。';if(s.includes('FORBIDDEN'))return '无法访问这本书，请重新载入书架。';if(s.includes('RATE_LIMITED'))return '操作太频繁，请稍后重试。';if(/INVALID|TOO_MANY|PAYLOAD/.test(s))return '请检查书名、作者、ISBN 和所选数量。';return '连接暂时中断，请重试；导入可确认上一批结果后继续。';}
