import {fail} from './errors';
/** Object-local SQLite counters do not write D1 on every credential attempt. */
export class AuthRate{
 constructor(private storage:DurableObjectStorage){storage.sql.exec('CREATE TABLE IF NOT EXISTS auth_rate(id TEXT PRIMARY KEY,count INTEGER NOT NULL,expires INTEGER NOT NULL)');}
 consume(id:string,limit:number,now=Date.now(),window=600000){
  this.storage.transactionSync(()=>{
   const row=this.storage.sql.exec<{count:number;expires:number}>('SELECT count,expires FROM auth_rate WHERE id=?',id).toArray()[0];
   if(row&&row.expires>now&&row.count>=limit)fail('RATE_LIMITED',429);
   this.storage.sql.exec('INSERT INTO auth_rate(id,count,expires) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET count=excluded.count,expires=excluded.expires',id,row&&row.expires>now?row.count+1:1,row&&row.expires>now?row.expires:now+window);
   this.storage.sql.exec('DELETE FROM auth_rate WHERE expires<?',now);
  });
 }
}
