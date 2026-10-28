import Papa from 'papaparse';
import type {ContentInput,ContentKind,ContentStatus} from './models';
export interface ContentImportRow {row:number;input:ContentInput;issues:string[]}
const statusNames:Record<string,ContentStatus>={'待读':'want','想读':'want','在读':'reading','已读':'read','关注中':'following','已暂停':'paused'};
export function parseContentImport(text:string,name:string,kind:ContentKind):ContentImportRow[]{
 let rows:unknown[];
 if(name.toLowerCase().endsWith('.json')){const value:unknown=JSON.parse(text);rows=Array.isArray(value)?value:typeof value==='object'&&value!==null&&'content' in value&&Array.isArray(value.content)?value.content:[];}else{const parsed=Papa.parse<Record<string,string>>(text,{header:true,skipEmptyLines:'greedy'});if(parsed.errors.length)throw Error('CSV 格式错误，请检查列名和引号。');rows=parsed.data;}
 if(!rows.length)throw Error('文件中没有可导入的内容。');if(rows.length>1000)throw Error('每次最多导入 1000 条内容。');
 return rows.map((raw,index)=>{const r=(typeof raw==='object'&&raw!==null?raw:{}) as Record<string,unknown>;const value=(...keys:string[])=>{for(const key of keys)if(r[key]!=null)return String(r[key]).trim();return '';};const rowKind=value('kind','类型')||kind,title=value('title','标题'),sourceUrl=value('sourceUrl','source_url','url','网址','链接')||null,author=value('author','作者','来源')||null,description=value('description','简介')||null,category=value('category','分类')||null;
 const originalStatus=value('status','状态'),status=(statusNames[originalStatus]||originalStatus||(kind==='article'?'want':'following')) as ContentStatus;let tags:string[]=[];if(Array.isArray(r.tags))tags=r.tags.map(String).map(v=>v.trim()).filter(Boolean);else tags=value('tags','标签').split(/[,，;；]/).map(v=>v.trim()).filter(Boolean);
 const issues:string[]=[];if(rowKind!==kind)issues.push(`类型必须为 ${kind}`);if(!title||title.length>300)issues.push('标题必填且不能超过 300 字');if(author&&author.length>200)issues.push('作者过长');if(sourceUrl){try{const url=new URL(sourceUrl);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||sourceUrl.length>2000)issues.push('网址必须为不含凭据的 HTTP(S) 链接');}catch{issues.push('网址格式无效');}}if(!(kind==='article'?['want','reading','read']:['following','paused']).includes(status))issues.push('状态不支持，请修改后重新导入');if(tags.length>20)issues.push('标签不能超过 20 个');
 let readAt:number|null=null;const date=value('readAt','read_at','阅读完成日期');if(date){readAt=typeof r.readAt==='number'?r.readAt:Date.parse(date);if(!Number.isFinite(readAt)||readAt<0){issues.push('阅读日期无效');readAt=null;}}
 return {row:index+1,input:{kind,title,author,sourceUrl,description,category,tags,status,readAt},issues};});
}
export function contentIdentity(input:Pick<ContentInput,'title'|'sourceUrl'>):string{return `${input.sourceUrl||''}\u0000${input.title.normalize('NFKC').trim()}`;}
