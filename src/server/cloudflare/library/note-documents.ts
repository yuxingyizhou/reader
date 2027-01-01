import {statement} from '../db';
import {sha256Hex} from '../../../lib/digest';

// Reserved server-only namespace. Device updates cannot submit multi-part private keys.
export const useDocuments=(db:D1Database)=>
 (db as D1Database & {privateNoteDocuments?:boolean}).privateNoteDocuments===true;
export const noteKey=async(id:string)=>'private:notes:'+await sha256Hex(id);

export function removeNoteDocuments(db:D1Database,ids:string,owner?:string){
 if(!useDocuments(db))return [];
 const sql="DELETE FROM device_documents WHERE doc_key LIKE 'private:notes:%' AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.entryId')) IN (SELECT JSON_UNQUOTE(value) FROM json_each(?))";
 return [owner?statement(sql+' AND owner_id=?',ids,owner):statement(sql,ids)];
}
