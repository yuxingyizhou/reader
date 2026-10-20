import {one} from './db';
import {fail} from './errors';
import type {Book} from '../../lib/types';
export async function ownedReaderBook(db:D1Database,userId:string,id:unknown):Promise<Book>{
 if(typeof id!=='string')fail('BOOK_NOT_FOUND',404);
 const book=await one<Book>(db,'SELECT b.id,b.title,b.author,EXISTS(SELECT 1 FROM private_books p WHERE p.book_id=b.id) AS private FROM books b WHERE b.id=? AND NOT EXISTS(SELECT 1 FROM private_books p WHERE p.book_id=b.id AND p.user_id<>?)',[id,userId]);
 if(!book)fail('BOOK_NOT_FOUND',404);const {private:privateBook,...result}=book;return privateBook?{...result,private:true}:result;
}
