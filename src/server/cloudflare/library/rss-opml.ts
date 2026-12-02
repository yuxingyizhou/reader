import {DOMParser,type Element as XmlElement} from '@xmldom/xmldom';
import type {RssImportPreview} from '../../../lib/library/rss';
import {read,statement} from '../db';
import {fail} from '../errors';
import {feedUrl} from './rss';
import {text} from './validation';

export const OPML_FILE_LIMIT=1024*1024;
const MAX_OUTLINES=12_000;
const MAX_FEEDS=1000;
const encoder=new TextEncoder();
type Subscription={title:string;url:string;category:string|null};

function subscriptionUrl(raw:string){
 try{
  const url=new URL(raw);
  const upgraded=url.protocol==='http:';
  if(upgraded)url.protocol='https:';
  return {url:feedUrl(url.href),upgraded};
 }catch{return null;}
}
function outlineName(element:XmlElement){
 return element.getAttribute('title')?.trim()||element.getAttribute('text')?.trim()||'';
}
function clip(value:string,max:number){return Array.from(value).slice(0,max).join('');}
function outlines(parent:XmlElement){
 const children:XmlElement[]=[];
 for(let node=parent.firstChild;node;node=node.nextSibling){
  if(node.nodeType===1&&(node as XmlElement).localName==='outline')children.push(node as XmlElement);
 }
 return children;
}
function parseOpml(value:unknown,keepGroups:boolean){
 if(typeof value!=='string'||!value.trim()||/<!DOCTYPE|<!ENTITY/i.test(value))fail('OPML_INVALID');
 if(encoder.encode(value).byteLength>OPML_FILE_LIMIT)fail('OPML_TOO_LARGE',413);
 let root:XmlElement;
 try{root=new DOMParser({onError:()=>{throw Error('XML');}}).parseFromString(value,'application/xml').documentElement!;}
 catch{fail('OPML_INVALID');}
 if(root?.localName!=='opml')fail('OPML_INVALID');
 let body:XmlElement|null=null;
 for(let node=root.firstChild;node;node=node.nextSibling){
  if(node.nodeType===1&&(node as XmlElement).localName==='body'){body=node as XmlElement;break;}
 }
 if(!body)fail('OPML_INVALID');
 const stack=outlines(body).reverse().map(element=>({element,path:''}));
 const entries:Subscription[]=[];
 const seen=new Set<string>();
 let total=0,invalid=0,duplicates=0,upgraded=0,visited=0;
 while(stack.length){
  if(++visited>MAX_OUTLINES)fail('OPML_TOO_LARGE',413);
  const {element,path}=stack.pop()!;
  const name=outlineName(element);
  const raw=element.getAttribute('xmlUrl')??element.getAttribute('xmlurl');
  if(raw!==null){
   if(++total>MAX_FEEDS)fail('OPML_TOO_LARGE',413);
   const address=subscriptionUrl(raw.trim());
   if(!address){invalid++;continue;}
   if(seen.has(address.url)){duplicates++;continue;}
   seen.add(address.url);
   if(address.upgraded)upgraded++;
   entries.push({title:clip(name||new URL(address.url).hostname,300),url:address.url,category:keepGroups&&path?path:null});
   continue;
  }
  const category=name?clip(path?`${path} / ${name}`:name,80):path;
  for(const child of outlines(element).reverse())stack.push({element:child,path:category});
 }
 return {entries,total,invalid,duplicates,upgraded};
}

export async function planRssImport(db:D1Database,owner:string,input:Record<string,unknown>){
 if(typeof input.keepGroups!=='boolean')fail('INVALID_INPUT');
 const parsed=parseOpml(input.opml,input.keepGroups);
 const current=await read<{source_url:string}>(db,statement(
  "SELECT source_url FROM library_content_items WHERE owner_id=? AND kind='newsletter' AND source_url IS NOT NULL",owner
 ));
 const addresses=new Set(current.map(row=>subscriptionUrl(row.source_url)?.url));
 const entries=parsed.entries.filter(entry=>!addresses.has(entry.url));
 const preview:RssImportPreview={
  total:parsed.total,valid:entries.length,invalid:parsed.invalid,
  skipped:parsed.duplicates+parsed.entries.length-entries.length,upgraded:parsed.upgraded,
  groups:new Set(entries.map(entry=>entry.category).filter(Boolean)).size,
  sample:entries.slice(0,6).map(({title,category})=>({title,category})),
 };
 return {entries,preview};
}
export async function rssImportChange(db:D1Database,owner:string,input:Record<string,unknown>,now:number){
 const {entries,preview}=await planRssImport(db,owner,input);
 const rows=entries.map(entry=>({...entry,id:crypto.randomUUID()}));
 return {
  result:{added:entries.length,skipped:preview.skipped,invalid:preview.invalid},
  statement:statement(
   `INSERT INTO library_content_items(id,owner_id,kind,title,source_url,status,category,saved_at)
    SELECT value->>'id',?,'newsletter',value->>'title',value->>'url','following',value->>'category',?
    FROM json_each(?)`,owner,now,JSON.stringify(rows)
  ),
 };
}
export function rssGroups(db:D1Database,owner:string){
 return read<{name:string;count:number}>(db,statement(
  "SELECT category AS name,COUNT(*) AS count FROM library_content_items WHERE owner_id=? AND kind='newsletter' AND category IS NOT NULL AND category<>'' GROUP BY category ORDER BY category",owner
 ));
}
export function rssGroupDelete(owner:string,input:Record<string,unknown>){
 const group=text(input.name,80,false)!;
 return {
  result:{ok:true},
  statement:statement(
   "UPDATE library_content_items SET category=NULL,revision=revision+1 WHERE owner_id=? AND kind='newsletter' AND category=?",owner,group
  ),
 };
}
