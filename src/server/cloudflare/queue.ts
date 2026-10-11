import {DomainError} from './errors';
/** Includes running work in the bound. Rejections never poison the tail. */
export class SerialQueue{
 private tail:Promise<unknown>=Promise.resolve();private pending=0;
 constructor(private limit=64){}
 enqueue<T>(work:()=>Promise<T>):Promise<T>{
  if(this.pending>=this.limit)return Promise.reject(new DomainError('BUSY',503,true));
  this.pending++;
  const result=this.tail.then(work);
  this.tail=result.then(()=>undefined,()=>undefined);
  return result.finally(()=>{this.pending--;});
 }
}
