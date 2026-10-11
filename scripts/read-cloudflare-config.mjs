import {readFileSync} from 'node:fs';
import {parse, printParseErrorCode} from 'jsonc-parser';

export function readCloudflareConfig(path='wrangler.jsonc') {
 const text=readFileSync(path,'utf8').replace(/^\uFEFF/,'');
 const errors=[];
 const config=parse(text,errors,{allowTrailingComma:true});
 if(errors.length){
  const error=errors[0],before=text.slice(0,error.offset);
  const line=before.split(/\r\n|\r|\n/).length;
  const column=error.offset-Math.max(before.lastIndexOf('\n'),before.lastIndexOf('\r'));
  throw new SyntaxError(`${path}:${line}:${column}: ${printParseErrorCode(error.error)}`);
 }
 if(!config||typeof config!=='object'||Array.isArray(config))throw new SyntaxError(`${path}:1:1: Configuration must be an object.`);
 return config;
}
