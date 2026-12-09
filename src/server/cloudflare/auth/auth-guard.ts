import {one} from '../db';
import {fail} from '../errors';
import type {Actor} from '../protocol';
export async function assertNoActiveVisit(db:D1Database,actor:Actor){
 if(await one(db,'SELECT id FROM reading_visits WHERE user_id=? AND ended_at IS NULL AND lease_until>?',[actor.userId,Date.now()]))fail('ACTIVE_READING',409);
}
export function requireAdmin(actor:Actor|null):Actor{if(!actor||actor.role!=='admin'||actor.isAnonymous)fail('FORBIDDEN',403);return actor;}
