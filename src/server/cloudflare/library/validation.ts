import {isBookCategory} from '../../../lib/bookshelf/categories';
import {fail} from '../errors';
export function record(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))fail('INVALID_INPUT');return v as Record<string,unknown>;}
export function text(v:unknown,max:number,nullable=true):string|null{if(v===null||v===undefined||v===''){if(nullable)return null;fail('INVALID_INPUT');}if(typeof v!=='string'||!v.trim()||Array.from(v.trim()).length>max)fail('INVALID_INPUT');return v.trim();}
export function bookCategory(value:unknown){
 if(value===null||typeof value==='string'&&!value.trim())return null;
 const name=text(value,80,false);
 if(!isBookCategory(name))fail('INVALID_INPUT');
 return name;
}
export function integer(v:unknown,min:number,max:number):number|null{if(v===null)return null;if(typeof v!=='number'||!Number.isInteger(v)||v<min||v>max)fail('INVALID_INPUT');return v;}
export function date(v:unknown):string|null{if(v===null||v==='')return null;if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'0001-01-01'||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail('INVALID_INPUT');return v;}
export function tags(v:unknown):string[]{if(!Array.isArray(v)||v.length>20)fail('INVALID_INPUT');return [...new Set(v.map(t=>text(t,40,false)!))];}
export function url(v:unknown):string|null{if(v===null||v===undefined||v==='')return null;const s=text(v,2000,false)!;try{const u=new URL(s);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)fail('INVALID_INPUT');return u.href;}catch{fail('INVALID_INPUT');}}
export function keys(v:Record<string,unknown>,allowed:string[]){if(Object.keys(v).some(k=>!allowed.includes(k)))fail('INVALID_INPUT');}
export function revision(expected:unknown,current:number){if(!Number.isInteger(expected)||expected!==current)fail('REVISION_CONFLICT',409);}
