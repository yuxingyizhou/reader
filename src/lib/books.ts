import {rpc} from './api';
import type {Book,ShelfBook,JournalEntry,JournalPage} from './types';
export const booksApi={
 get:(id:string)=>rpc<Book>('get_book',{p_book_id:id}),
 catalog:(query='',offset=0)=>rpc<Book[]>('catalog_books',{p_query:query,p_offset:offset}),
 catalogPage:(query='',page=1)=>rpc<{items:Book[];total:number;page:number;pages:number;pageSize:number}>('catalog_books_page',{p_query:query,p_page:page}),
 add:(title:string,author:string)=>rpc<Book>('add_book',{p_title:title,p_author:author}),
 shelf:()=>rpc<ShelfBook[]>('my_book_shelf'),
 history:(bookId?:string,offset=0)=>rpc<JournalEntry[]>('my_reading_history',{p_book_id:bookId||null,p_offset:offset}),
 note:(id:string,body:string)=>rpc<void>('save_reading_note',{p_visit_id:id,p_body:body}),
 deleteNote:(id:string)=>rpc<void>('delete_reading_note',{p_visit_id:id}),
 deleteRecord:(id:string)=>rpc<void>('delete_reading_record',{p_visit_id:id}),
 oneLines:(offset=0)=>rpc<JournalEntry[]>('my_reading_one_lines',{p_offset:offset}),
 historyPage:(bookId?:string,page=1)=>rpc<JournalPage>('my_reading_history_page',{p_book_id:bookId||null,p_page:page}),
 oneLinesPage:(page=1)=>rpc<JournalPage>('my_reading_one_lines_page',{p_page:page}),
};
export function bookError(e:unknown){const s=String(e);if(s.includes('READING_TOO_SHORT'))return '单次阅读满 10 分钟后才能保存记录和笔记。';if(s.includes('ACTIVE_READING'))return '请先结束本次阅读，再删除记录。';if(/PGRST202|does not exist|Could not find.*function/.test(s))return '书籍服务尚未准备就绪，请联系管理员。';if(s.includes('BOOK_REQUIRED'))return '请先选择这次阅读的书。';if(s.includes('BOOK_MISMATCH'))return '请先结束当前阅读，再换一本书。';if(s.includes('SUMMARY_LIMIT'))return '这本书的发表名额已用完。你仍可修改已有内容。';if(s.includes('REFLECTION_NOT_READY'))return '先完成三篇总结，再追加后续感想。';if(s.includes('POST_DELETED'))return '这篇内容已删除，请重新发表新的内容。';if(s.includes('NOTE_TOO_LONG'))return '一句话最多 50 字，请缩短后保存。';if(s.includes('NOTE_REQUIRED'))return '请写下一句话，最多 50 字。';if(s.includes('INVALID_EXCERPT'))return '请填写阅读简介，最多 200 字。';if(s.includes('INVALID_INPUT'))return '请检查文字长度：简介最多 200 字，阅读总结最多 6000 字。';if(s.includes('INVALID_BOOK'))return '请填写书名与作者。';if(s.includes('SEQ_CONFLICT'))return '上一次保存结果还需确认，请使用原来的内容重试。';if(s.includes('FORBIDDEN'))return '无法访问这份记录。';return '暂时连接不到服务，请重试；填写的内容会保留。';}
