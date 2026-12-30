import {bookCategories,isBookCategory} from './categories';
import type {LibraryImportDetails} from './types';
/** Parse only explicit personal/edition metadata. Source average ratings never become personal ratings. */
export function readImportDetails(record:Record<string,unknown>):{details?:LibraryImportDetails;issues:string[]}{
 const nested=record.libraryDetails??record.details;const r={...record,...(nested&&typeof nested==='object'&&!Array.isArray(nested)?nested:{})} as Record<string,unknown>;
 const details:LibraryImportDetails={},issues:string[]=[];let present=false;
 function read(keys:string[]){for(const key of keys)if(Object.prototype.hasOwnProperty.call(r,key)){present=true;return {found:true,value:r[key],key};}return {found:false,value:undefined,key:''};}
 for(const [field,keys,min,max] of [['rating',['rating','myRating','My Rating','我的评分'],1,5],['pages',['pages','Number of Pages','页数'],1,100000],['publicationYear',['publicationYear','Year Published','出版年份'],1,9999]] as const){const raw=read([...keys]);if(!raw.found)continue;if(raw.value==null||raw.value===''||field==='rating'&&raw.key==='My Rating'&&Number(raw.value)===0){details[field]=null;continue;}const n=Number(raw.value);if(!Number.isInteger(n)||n<min||n>max)issues.push(`${{rating:'我的评分',pages:'页数',publicationYear:'出版年份'}[field]}无效`);else details[field]=n;}
 for(const [field,keys] of [['completedDate',['completedDate','Date Read','完成日期']],['startedDate',['startedDate','开始日期']]] as const){const raw=read([...keys]);if(!raw.found)continue;if(raw.value==null||raw.value===''){details[field]=null;continue;}const date=String(raw.value).trim().replace(/\//g,'-');const match=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(date);if(!match){issues.push(`${field==='completedDate'?'完成':'开始'}日期无效`);continue;}const normalized=`${match[1]}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`,parsed=new Date(normalized+'T00:00:00Z');if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==normalized)issues.push(`${field==='completedDate'?'完成':'开始'}日期无效`);else details[field]=normalized;}
 const category=read(['category','分类']);
 if(category.found){
  const value=typeof category.value==='string'?category.value.trim():category.value;
  if(value==null||value==='')details.category=null;
  else if(isBookCategory(value))details.category=value;
  else issues.push('分类请填写'+bookCategories.join('、')+'，或留空');
 }
 const tags=read(['tags','标签']);if(tags.found){if(tags.value==null||tags.value==='')details.tags=[];else{const values=Array.isArray(tags.value)?tags.value:typeof tags.value==='string'?tags.value.split(/[,，;；]/):null;if(!values||values.length>20||values.some(v=>typeof v!=='string'||v.trim().length>100))issues.push('标签无效');else details.tags=[...new Set(values.map(v=>String(v).trim()).filter(Boolean))];}}
 if(nested!=null&&(typeof nested!=='object'||Array.isArray(nested)))issues.push('扩展阅读资料无效');
 return {details:present?details:undefined,issues};
}
