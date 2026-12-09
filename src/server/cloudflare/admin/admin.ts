import {fail} from '../errors';
import {one,read} from '../db';
import type {Book} from '../../../lib/types';
export async function adminBooksPage(db:D1Database,url:URL){
 const query=(url.searchParams.get('q')??'').trim().toLowerCase(),requested=Number(url.searchParams.get('page')??1);
 if(Array.from(query).length>120||!Number.isInteger(requested)||requested<1||requested>100000)fail('INVALID_INPUT');
 const total=(await one<{n:number}>(db,"SELECT COUNT(*) n FROM books WHERE instr(lower(title||' '||author),?)>0",[query]))!.n,pageSize=20,pages=Math.max(1,Math.ceil(total/pageSize)),page=Math.min(requested,pages);
 return {items:await read<Book>(db,{sql:"SELECT id,title,author FROM books WHERE instr(lower(title||' '||author),?)>0 ORDER BY title,author,id LIMIT ? OFFSET ?",params:[query,pageSize,(page-1)*pageSize]}),page,pages,total,pageSize};
}
export function accountInput(input:unknown):{email:string;name:string;password:string}{
 const v=input as Record<string,unknown>;
 if(!v||typeof v.email!=='string'||typeof v.name!=='string'||typeof v.password!=='string')fail('INVALID_INPUT');
 const email=v.email.trim().toLowerCase(),name=v.name.trim(),password=v.password;
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!name||Array.from(name).length>40||password.length<12||password.length>128)fail('INVALID_INPUT');
 return {email,name,password};
}
