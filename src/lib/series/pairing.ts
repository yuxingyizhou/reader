import type {SeriesChoice,SeriesPreviewGroup,SeriesPreviewFile} from './types';

function stem(file:SeriesPreviewFile){
 return file.name.replace(/\.(pdf|mp3)$/i,'').trim();
}

function normalized(value:string){
 return value.normalize('NFKC').toLowerCase().replace(/[丨|｜·・]/gu,'|').replace(/\s+/gu,'');
}

function heading(value:string){
 const numbered=/^(?:[^丨|｜·・]+[丨|｜·・]\s*)?(\d{1,6})\s*[丨|｜·・]\s*(.+)$/u.exec(value);
 const compact=numbered??/^wwg-\d{4}\s*[丨|｜]\s*(\d{3})(《.+)$/iu.exec(value);
 return compact?{title:compact[2].trim(),number:Number(compact[1])}
  :{title:value.replace(/^wwg-\d{4}\s*[丨|｜]\s*(?=\S)/iu,''),number:null};
}

export function pairSeriesFiles(files:SeriesPreviewFile[]):SeriesPreviewGroup[]{
 const stems=new Set(files.map(file=>normalized(stem(file))));
 const groups=new Map<string,SeriesPreviewGroup>();
 for(const file of files){
  const original=stem(file);
  // 只有同名主干确实存在时才聚合副本候选，避免按编号猜配。
  const base=original.replace(/\s*[（(]\d+[）)]$/u,'');
  const copy=base!==original&&stems.has(normalized(base));
  const key=normalized(copy?base:original)||original;
  const group=groups.get(key)??{key,...heading(copy?base:original),files:[],choice:null};
  group.files.push(file);
  groups.set(key,group);
 }
 const collator=new Intl.Collator('zh-CN',{numeric:true});
 return [...groups.values()].map(group=>{
  group.files.sort((a,b)=>collator.compare(a.name,b.name)||a.path.localeCompare(b.path));
  const pdf=group.files.filter(file=>file.kind==='pdf'),audio=group.files.filter(file=>file.kind==='audio');
  const matchingStems=pdf.length!==1||audio.length!==1||normalized(stem(pdf[0]))===normalized(stem(audio[0]));
  const choice:SeriesChoice|null=pdf.length<=1&&audio.length<=1&&matchingStems
   ?{pdf:pdf[0]?.path??null,audio:audio[0]?.path??null}:null;
  return {...group,choice};
 }).sort((a,b)=>(a.number??Infinity)-(b.number??Infinity)||collator.compare(a.title,b.title)||a.key.localeCompare(b.key));
}
