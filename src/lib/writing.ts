// PostgreSQL char_length counts Unicode code points, including a full emoji.
export const textLength=(text:string)=>Array.from(text).length;
export const excerptOf=(body:string)=>Array.from(body.replace(/\s+/g,' ').trim()).slice(0,200).join('')||'阅读体会';
export function discussionDraft(raw:string|null):{body:string;excerpt:string}{
 if(!raw)return {body:'',excerpt:''};
 try{const value=JSON.parse(raw);if(typeof value.body==='string')return {body:value.body,excerpt:typeof value.excerpt==='string'?value.excerpt:excerptOf(value.body)};}catch{/* Older drafts contained plain body text. */}
 return {body:raw,excerpt:excerptOf(raw)};
}
