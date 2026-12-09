import type {Mutation,Statement} from './protocol';
import {DomainError,mapError} from './errors';
export async function read<T>(db:D1Database,statement:Statement):Promise<T[]>{
 validate(statement);const result=await db.prepare(statement.sql).bind(...statement.params).all<T>();return result.results;
}
export async function one<T>(db:D1Database,sql:string,params:unknown[]=[]):Promise<T|null>{return (await read<T>(db,{sql,params}))[0]??null;}
export async function version(db:D1Database,scope:string):Promise<number>{return (await one<{version:number}>(db,'SELECT version FROM mutation_versions WHERE scope=?',[scope]))?.version??0;}
export function statement(sql:string,...params:unknown[]):Statement{return {sql,params};}
function validate(s:Statement){if(s.params.length>100||new TextEncoder().encode(s.sql).length>100000)throw new DomainError('BATCH_TOO_LARGE');}
export async function commit<T>(db:D1Database,m:Mutation<T>):Promise<T>{
 if(m.statements.length+4>50)throw new DomainError('BATCH_TOO_LARGE');
 // 版本检查、业务变更和版本递增必须在同一个 D1 批次内提交。
 const statements=[
  statement('INSERT OR IGNORE INTO mutation_versions(scope,version) VALUES(?,0)',m.scope),
  statement('INSERT INTO mutation_guards(scope,expected) VALUES(?,?)',m.scope,m.version),
  ...m.statements,
  statement('UPDATE mutation_versions SET version=version+1 WHERE scope=?',m.scope),
  statement('DELETE FROM mutation_guards WHERE scope=?',m.scope)
 ];
 try{await db.batch(statements.map(s=>{validate(s);return db.prepare(s.sql).bind(...s.params);}));return m.result;}
 catch(e){throw mapError(e);}
}
