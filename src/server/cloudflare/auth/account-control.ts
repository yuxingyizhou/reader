import type {Actor} from '../protocol';
import {one,commit,version,statement} from '../db';
import {assertNoActiveVisit} from './auth-guard';
import {fail} from '../errors';
async function guarded<T>(db:D1Database,operation:(base:number)=>Promise<T>):Promise<T>{
 for(let attempt=0;attempt<3;attempt++){const base=await version(db,'business');try{return await operation(base);}catch(e){if(e instanceof Error&&e.message==='VERSION_CONFLICT'&&attempt<2)continue;throw e;}}
 fail('BUSY',503,true);
}
export async function reserveChange(db:D1Database,actor:Actor,now:number){return guarded(db,async base=>{
 await assertNoActiveVisit(db,actor);
 const current=await one<{expires_at:number}>(db,'SELECT expires_at FROM account_change_locks WHERE user_id=?',[actor.userId]);
 if(current&&current.expires_at>now)fail('AUTH_CHANGE_IN_PROGRESS',409,true);
 const nonce=crypto.randomUUID();await commit(db,{scope:'business',version:base,statements:[statement('INSERT INTO account_change_locks(user_id,nonce,expires_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET nonce=excluded.nonce,expires_at=excluded.expires_at',actor.userId,nonce,now+60000)],result:null,events:[]});
 return {userId:actor.userId,nonce,expiresAt:now+60000};
});}
export async function releaseChange(db:D1Database,userId:string,nonce:string){await guarded(db,base=>commit(db,{scope:'business',version:base,statements:[statement('DELETE FROM account_change_locks WHERE user_id=? AND nonce=?',userId,nonce)],result:null,events:[]}));}
export async function revokeVisits(db:D1Database,userId:string,now:number){await guarded(db,base=>commit(db,{scope:'business',version:base,statements:[statement('UPDATE reading_visits SET ended_at=?,lease_until=? WHERE user_id=? AND ended_at IS NULL',now,now,userId)],result:null,events:[]}));}
export async function bootstrapAdministrator<T extends {id:string;email:string}>(db:D1Database,create:()=>Promise<T>){
 const base=await version(db,'bootstrap');
 if((await one<{closed:number}>(db,'SELECT closed FROM bootstrap_state WHERE id=1'))?.closed||await one(db,"SELECT id FROM user WHERE role='admin' LIMIT 1"))fail('BOOTSTRAP_CLOSED',409);
 const user=await create();
 await commit(db,{scope:'bootstrap',version:base,statements:[statement("UPDATE user SET role='admin',emailVerified=1 WHERE id=? AND EXISTS(SELECT 1 FROM bootstrap_state WHERE id=1 AND closed=0) AND NOT EXISTS(SELECT 1 FROM user WHERE role='admin')",user.id),statement('UPDATE bootstrap_state SET closed=1 WHERE id=1 AND closed=0'),statement('INSERT INTO admin_audit(id,actor_id,target_id,action,created_at) VALUES(?,?,?,?,?)',crypto.randomUUID(),user.id,user.id,'bootstrap',Date.now())],result:null,events:[]});
 return user;
}
