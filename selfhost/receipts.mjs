import {MIN_READING_SECONDS} from '../src/lib/reading-policy.ts'
// Rebuild cached responses under the same transaction as the originating deletion.
// Parsing the arrays here preserves ordering and nulls without SQLite json_each.
export async function refreshReceipts(c,args){
 const scoped=args.length===7
 const owner=scoped?args[6]:null
 const books=new Set(scoped?JSON.parse(args[0]):[args[0]])
 const entries=new Set(JSON.parse(scoped?args[5]:args[1]))
 return updateReceipts(c,owner,books,entries)
}
export async function updateReceipts(c,owner,books,entries=new Set()){
 const scoped=owner!==null
 const [rows]=await c.query('SELECT user_id,request_id,response FROM shelf_import_receipts'+(scoped?' WHERE user_id=?':'')+' FOR UPDATE',scoped?[owner]:[])
 for(const row of rows){
  const data=JSON.parse(row.response)
  let changed=false
  const items=[]
  for(const item of data.items){
   if(entries.has(item.id)||(!scoped&&books.has(item.bookId))){changed=true;continue}
   if(scoped&&books.has(item.bookId)){
    const [[r]]=await c.query(`SELECT
     (SELECT seconds FROM book_totals WHERE user_id=? AND book_id=?) AS seconds,
     (SELECT created_at FROM ambers WHERE user_id=? AND book_id=?) AS amber,
     (SELECT MAX(started_at) FROM reading_visits WHERE user_id=? AND book_id=? AND seconds>=${MIN_READING_SECONDS}) AS last_read,
     (SELECT external_read_at FROM shelf_entries WHERE user_id=? AND id=?) AS external_read`,
     [owner,item.bookId,owner,item.bookId,owner,item.bookId,owner,item.id])
    const last=Math.max(r.last_read||0,r.external_read||0)
    Object.assign(item,{seconds:r.seconds??0,amberCreatedAt:r.amber==null?null:new Date(r.amber).toISOString(),lastReadAt:last?new Date(last).toISOString():null})
    changed=true
   }
   items.push(item)
  }
  if(changed)await c.query('UPDATE shelf_import_receipts SET response=? WHERE user_id=? AND request_id=?',[JSON.stringify({...data,items}),row.user_id,row.request_id])
 }
}
