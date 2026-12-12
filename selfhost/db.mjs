import mysql from 'mysql2/promise'
import {readFile} from 'node:fs/promises'

export const pool=mysql.createPool({
 host:'db',user:'reader',database:'reader',password:process.env.DB_PASSWORD,
 connectionLimit:4,queueLimit:32,decimalNumbers:true,timezone:'Z',charset:'utf8mb4_0900_bin'
})
export async function transaction(fn){
 const c=await pool.getConnection()
 try{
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
  if(done.length)return
  const sql=await readFile('001.sql','utf8')
  for(const statement of sql.split(/;\s*(?:\n|$)/)){
   if(statement.trim())await c.query(statement)
  }
  await c.query('INSERT IGNORE INTO schema_version VALUES (6,?)',[Date.now()])
  await c.query('INSERT INTO server_migrations VALUES (1)')
 }finally{c.release()}
}

// Only the SQL subset exercised by the isolated reader is enabled.
function dialect(sql){
 return sql.replace("json_extract(e.metadata,'$.title')||' '||json_extract(e.metadata,'$.author')||' '||COALESCE(json_extract(e.metadata,'$.isbn'),'')","CONCAT_WS(' ',JSON_UNQUOTE(JSON_EXTRACT(e.metadata,'$.title')),JSON_UNQUOTE(JSON_EXTRACT(e.metadata,'$.author')),JSON_UNQUOTE(JSON_EXTRACT(e.metadata,'$.isbn')))")
  .replace(') read FROM shelf_entries',') AS `read` FROM shelf_entries')
  .replaceAll('SELECT value FROM json_each(?)',()=>"SELECT item FROM JSON_TABLE(?, '$[*]' COLUMNS(item VARCHAR(160) PATH '$')) AS items")
  .replaceAll("date(started_at/1000,'unixepoch','+8 hours')","DATE_FORMAT(FROM_UNIXTIME(started_at/1000+28800),'%Y-%m-%d')")
  .replaceAll("date(ended_at/1000,'unixepoch','+8 hours')","DATE_FORMAT(FROM_UNIXTIME(ended_at/1000+28800),'%Y-%m-%d')")
  .replaceAll('CAST((started_at+28800000)/86400000 AS INTEGER)','FLOOR((started_at+28800000)/86400000)')
  .replaceAll('min(ended_at,','LEAST(ended_at,')
  .replace(/json_array_length/gi,'JSON_LENGTH')
  .replace('MAX(COALESCE(last_read','GREATEST(COALESCE(last_read')
  .replace(/"([\w]+)"/g,'`$1`')
  .replace(/INSERT OR IGNORE INTO/i,'INSERT IGNORE INTO')
  .replace(/ON CONFLICT\([\w, ]+\) DO UPDATE SET/gi,'ON DUPLICATE KEY UPDATE')
  .replace(/excluded\.(\w+)/gi,'VALUES($1)')
}
class Statement{
 constructor(sql,args=[]){this.sql=dialect(sql);this.args=args}
 bind(...args){return new Statement(this.sql,args)}
 async execute(c){
  if(/^INSERT INTO mutation_guards/i.test(this.sql)){
   const [[row]]=await c.query('SELECT version FROM mutation_versions WHERE scope=? FOR UPDATE',[this.args[0]])
   if(row?.version!==this.args[1])throw Error('VERSION_CONFLICT')
  }
  try{
   const [r]=await c.query(this.sql,this.args)
   return {success:true,results:Array.isArray(r)?r:[],meta:{changes:r.affectedRows??0,last_row_id:r.insertId??0}}
  }catch(e){console.error(e.code,this.sql.slice(0,160));throw Error('SQL_FAILURE')}
 }
 all(){return this.execute(pool)}
 run(){return this.all()}
 async first(col){const [r]=(await this.all()).results;return (col?r?.[col]:r)??null}
}
export const DB={
 getConnection:pool.pool.getConnection.bind(pool.pool),
 prepare:sql=>new Statement(sql),
 pool:pool.pool,
 batch:stmts=>transaction(async c=>{
  const rows=[]
  for(const s of stmts)rows.push(await s.execute(c))
  return rows
 })
}
