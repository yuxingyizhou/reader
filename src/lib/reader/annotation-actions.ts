import type {AnnotationValue,ReaderRecord} from './state-types';
export function toggleAnnotationMark(value:AnnotationValue,mark:'highlight'|'underline'):AnnotationValue|null{
 if(value.mark!==mark)return {...value,mark};
 return value.note.trim()?{...value,mark:'none'}:null;
}
export function removeAnnotationNote(value:AnnotationValue):AnnotationValue|null{return value.mark==='none'?null:{...value,note:''};}
export function exportAnnotations(records:ReaderRecord<AnnotationValue>[],format:'markdown'|'json',title:string):string{
 const annotations=records.filter(r=>!r.deleted&&r.value).sort((a,b)=>a.value!.sectionIndex-b.value!.sectionIndex||a.createdAt-b.createdAt||a.id.localeCompare(b.id)).map(r=>({id:r.id,...r.value!,createdAt:new Date(r.createdAt).toISOString(),updatedAt:new Date(r.updatedAt).toISOString()}));
 if(format==='json')return JSON.stringify({version:1,title,annotations},null,2);
 return `# ${title}\n\n我的私人阅读笔记\n\n`+annotations.map(a=>`## 第 ${a.sectionIndex+1} 章 · ${a.mark==='none'?'评论':a.mark==='underline'?'下划线':'高亮'}\n\n${a.quote.split(/\r?\n/).map(line=>'> '+line).join('\n')}\n\n${a.note||'（仅标记）'}\n\n${a.createdAt}\n`).join('\n---\n\n');
}
export function downloadReadingText(text:string,filename:string,type:string){const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download=filename.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
