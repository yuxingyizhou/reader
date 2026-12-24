import {refreshReceipts} from './receipts.mjs'
import {expandSnapshot,compactSnapshot} from './rss-storage.mjs'
import {extend} from './migrate.mjs'
import mysql from 'mysql2/promise'
import {readFile} from 'node:fs/promises'

export const pool=mysql.createPool({
 host:'db',user:'reader',database:'reader',password:process.env.DB_PASSWORD,
 connectionLimit:4,queueLimit:32,decimalNumbers:true,jsonStrings:true,timezone:'Z',charset:'utf8mb4_0900_bin'
})
export async function transaction(fn,{readCommitted=false}={}){
 const c=await pool.getConnection()
 try{
  if(readCommitted)await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED')
  await c.beginTransaction()
  const result=await fn(c)
  await c.commit()
  return result
 }catch(e){await c.rollback();throw e}
 finally{c.release()}
}
export async function migrate(){
 const c=await pool.getConnection()
 try{
  await c.query("CREATE TABLE IF NOT EXISTS server_migrations (version INT PRIMARY KEY)")
  const [done]=await c.query('SELECT version FROM server_migrations WHERE version=1')
  if(!done.length){
  const sql=await readFile('001.sql','utf8')
  for(const statement of sql.split(/;\s*(?:\n|$)/)){
   if(statement.trim())await c.query(statement)
  }
  await c.query('INSERT IGNORE INTO schema_version VALUES (6,?)',[Date.now()])
  await c.query('INSERT INTO server_migrations VALUES (1)')
  }
  await extend(c)
 }finally{c.release()}
}

// Only the SQL subset exercised by the isolated reader is enabled.
function dialect(sql){
 return sql.replace("json_extract(e.metadata,'$.title')||' '||json_extract(e.metadata,'$.author')||' '||COALESCE(json_extract(e.metadata,'$.isbn'),'')","CONCAT_WS(' ',JSON_VALUE(e.metadata,'$.title'),JSON_VALUE(e.metadata,'$.author'),JSON_VALUE(e.metadata,'$.isbn'))")
  .replace(') read FROM shelf_entries',') AS `read` FROM shelf_entries')
  .replaceAll('SELECT value FROM json_each(?)',()=>"SELECT item FROM JSON_TABLE(?, '$[*]' COLUMNS(item VARCHAR(2000) PATH '$')) AS items")
  .replaceAll("date(started_at/1000,'unixepoch','+8 hours')","DATE_FORMAT(FROM_UNIXTIME(started_at/1000+28800),'%Y-%m-%d')")
  .replaceAll("date(ended_at/1000,'unixepoch','+8 hours')","DATE_FORMAT(FROM_UNIXTIME(ended_at/1000+28800),'%Y-%m-%d')")
  .replaceAll('CAST((started_at+28800000)/86400000 AS INTEGER)','FLOOR((started_at+28800000)/86400000)')
  .replaceAll('min(ended_at,','LEAST(ended_at,')
  .replaceAll("title||' '||author","CONCAT(title,' ',author)")
  .replaceAll("b.title||' '||b.author","CONCAT(b.title,' ',b.author)")
  .replaceAll("json_extract(e.metadata,'$.title')||' '||coalesce(json_extract(e.metadata,'$.author'),'')","CONCAT_WS(' ',JSON_VALUE(e.metadata,'$.title'),JSON_VALUE(e.metadata,'$.author'))")
  .replaceAll("json_extract(e.metadata,'$.title')||' '||json_extract(e.metadata,'$.author')","CONCAT_WS(' ',JSON_VALUE(e.metadata,'$.title'),JSON_VALUE(e.metadata,'$.author'))")
  .replaceAll("title||' '||COALESCE(author,'')","CONCAT(title,' ',COALESCE(author,''))")
  .replaceAll("json_each(selection_json,'$.contentIds')",()=>"JSON_TABLE(selection_json,'$.contentIds[*]' COLUMNS(value VARCHAR(300) PATH '$')) AS picked")
  .replaceAll("json_each(a.evidence,'$.sources') s",()=>"JSON_TABLE(a.evidence,'$.sources[*]' COLUMNS(value JSON PATH '$')) s")
  .replaceAll("json_each(?)",()=>"JSON_TABLE(?, '$[*]' COLUMNS(value JSON PATH '$')) AS input_rows")
  .replace(/value->>'(\w+)'/g,(_,key)=>"JSON_VALUE(value,'$."+key+"')")
  .replace(/json_extract\((value|s\.value|e\.metadata|article_json),'(\$\.\w+)'\)/gi,(whole,col,path)=>['$.content','$.metadata','$.tags'].includes(path)?whole:"JSON_VALUE("+col+",'"+path+"' RETURNING CHAR(16000))")
  .replace(/json_type\(([^,]+),'(\$\.\w+)'\)/gi,"JSON_TYPE(JSON_EXTRACT($1,'$2'))")
  .replaceAll("json_group_array(","JSON_ARRAYAGG(")
  .replaceAll("epub_intro IS ?","epub_intro <=> ?")
  .replaceAll("'$.entryIds['||CAST(? AS INTEGER)||']'","CONCAT('$.entryIds[',CAST(? AS UNSIGNED),']')")
  .replaceAll("CAST(strftime('%s','now') AS INTEGER)*1000","UNIX_TIMESTAMP()*1000")
  .replaceAll('expiresAt>?','expiresAt>FROM_UNIXTIME(?/1000)')
  .replace(/ON CONFLICT\((\w+)[^)]*\) DO NOTHING/gi,'ON DUPLICATE KEY UPDATE $1=$1')
  .replace(/json_array_length/gi,'JSON_LENGTH')
  .replace('MAX(COALESCE(external_read_at','GREATEST(COALESCE(external_read_at')
  .replace('MAX(COALESCE(last_read','GREATEST(COALESCE(last_read')
  .replace(/"([\w]+)"/g,'`$1`')
  .replace(/INSERT OR IGNORE INTO/i,'INSERT IGNORE INTO')
  .replace(/ON CONFLICT\([\w, ]+\) DO UPDATE SET/gi,'ON DUPLICATE KEY UPDATE')
  .replace(/excluded\.(\w+)/gi,'VALUES($1)')
}
class Statement{
 constructor(sql,args=[]){this.sql=sql;this.args=args}
 bind(...args){return new Statement(this.sql,args)}
 async execute(c){
  if(this.sql.startsWith('UPDATE shelf_import_receipts SET response=json_set(')){
   await refreshReceipts(c,this.args)
   return {success:true,results:[],meta:{changes:0}}
  }
  if(/^INSERT INTO mutation_guards/i.test(this.sql)){
   const [[row]]=await c.query('SELECT version FROM mutation_versions WHERE scope=? FOR UPDATE',[this.args[0]])
   if(row?.version!==this.args[1])throw Error('VERSION_CONFLICT')
  }
  try{
   const args=this.args.slice()
   if(/^\s*INSERT INTO library_rss_article_state\b/i.test(this.sql))args[2]=compactSnapshot(args[2])
   const [r]=await c.query(this.sql,args)
   if(Array.isArray(r)&&r[0]?.article_json)for(const row of r)row.article_json=expandSnapshot(row.article_json)
   return {success:true,results:Array.isArray(r)?r:[],meta:{changes:r.affectedRows??0,last_row_id:r.insertId??0}}
  }catch(e){if(e.code==='ER_SIGNAL_EXCEPTION')throw Error(e.sqlMessage);console.error(e.code,this.sql.slice(0,160));throw Error('SQL_FAILURE')}
 }
 all(){return this.execute(pool)}
 run(){return this.all()}
 async first(col){const [r]=(await this.all()).results;return (col?r?.[col]:r)??null}
}
export const DB={
 getConnection:pool.pool.getConnection.bind(pool.pool),
 prepare:sql=>new Statement(dialect(sql)),
 pool:pool.pool,
 batch:stmts=>transaction(async c=>{
  const rows=[]
  for(const s of stmts)rows.push(await s.execute(c))
  return rows
 })
}
