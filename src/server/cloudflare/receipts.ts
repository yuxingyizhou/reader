import {fail} from './errors';
export function canonical(value:unknown):string{
 if(value===null||typeof value!=='object')return JSON.stringify(value);
 if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;
 const object=value as Record<string,unknown>;return `{${Object.keys(object).sort().map(k=>`${JSON.stringify(k)}:${canonical(object[k])}`).join(',')}}`;
}
export function checkedReceipt<T>(receipt:{payload:string;ack:string},payload:string):T{if(receipt.payload!==payload)fail('SEQ_CONFLICT',409);return JSON.parse(receipt.ack);}
