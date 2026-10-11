import {fail} from './errors';
export function accountInput(input:unknown):{email:string;name:string;password:string}{
 const v=input as Record<string,unknown>;
 if(!v||typeof v.email!=='string'||typeof v.name!=='string'||typeof v.password!=='string')fail('INVALID_INPUT');
 const email=v.email.trim().toLowerCase(),name=v.name.trim(),password=v.password;
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!name||Array.from(name).length>40||password.length<12||password.length>128)fail('INVALID_INPUT');
 return {email,name,password};
}
