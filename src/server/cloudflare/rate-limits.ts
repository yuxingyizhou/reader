import {one,statement} from './db';
import {fail} from './errors';
export async function rateStatement(db:D1Database,id:string,limit:number,now:number,window=60000){
 const current=await one<{count:number;expires_at:number}>(db,'SELECT count,expires_at FROM rate_limits WHERE id=?',[id]);
 if(current&&current.expires_at>now&&current.count>=limit)fail('RATE_LIMITED',429);
 return statement('INSERT INTO rate_limits(id,count,expires_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET count=excluded.count,expires_at=excluded.expires_at',id,current&&current.expires_at>now?current.count+1:1,current&&current.expires_at>now?current.expires_at:now+window);
}
