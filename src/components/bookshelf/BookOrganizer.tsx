'use client';
import {useEffect,useState} from 'react';
import Dialog from './Dialog';
import {libraryApi} from '@/lib/library/api';
import type {OrganizerProposal,OrganizerSettings,OrganizerTerm} from '@/lib/library/book-organizer';
import type {ShelfItem} from '@/lib/bookshelf/types';

type Book=Pick<ShelfItem,'id'|'title'|'author'|'isbn'|'openLibraryEditionId'>;
type Row={book:Book;language:string;edition:string;preview?:OrganizerProposal;intro?:boolean;tags?:boolean;note?:string;failed?:boolean};

function message(cause:unknown){
 const code=cause instanceof Error?cause.message:'';
 if(code==='ORGANIZER_KEY_REQUIRED')return '请先配置连接密钥。更换服务地址时需要重新填写或移除原密钥。';
 if(code==='ORGANIZER_ENDPOINT')return '请填写服务端已允许的 HTTPS 地址。';
 if(code==='ORGANIZER_OUTPUT')return '服务返回的建议无法验证。';
 if(code==='REVISION_CONFLICT'||code==='ORGANIZER_PROPOSAL')return '资料已变更，请重新生成。';
 if(code==='RATE_LIMITED')return '请求过于频繁，请稍后继续。';
 return '暂时无法完成，请重试。';
}
const deepSeek='https://api.deepseek.com';
const listTerms=(terms:OrganizerTerm[])=>terms.map(term=>[term.id,term.kind==='topic'?'主题':'体裁',term.label,term.definition].join(' | ')).join('\n');
function parseTerms(value:string):OrganizerTerm[]{
 return value.split(/\r?\n/).filter(line=>line.trim()).map(line=>{
  const [id,kind,label,definition,...rest]=line.split('|').map(part=>part.trim());
  if(!id||!label||!definition||rest.length||!['主题','体裁'].includes(kind))throw Error('VOCABULARY');
  return {id,kind:kind==='主题'?'topic':'genre',label,definition};
 });
}
export default function BookOrganizer({items,onClose,onChanged}:{items:Book[];onClose:()=>void;onChanged:()=>void}){
 const [rows,setRows]=useState<Row[]>(()=>items.map(book=>({book,language:'',edition:book.openLibraryEditionId||''})));
 const [settings,setSettings]=useState<OrganizerSettings|null>(null),[showSettings,setShowSettings]=useState(false);
 const [vocabulary,setVocabulary]=useState(''),[apiKey,setApiKey]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState(''),[reload,setReload]=useState(0);
 useEffect(()=>{
  const abort=new AbortController();
  void libraryApi.organizerSettings(abort.signal).then(value=>{
   if(abort.signal.aborted)return;
   setSettings(value);setVocabulary(listTerms(value.terms));setShowSettings(!value.configured);
  }).catch(()=>{if(!abort.signal.aborted)setError('整理设置读取失败。');});
  return ()=>abort.abort();
 },[reload]);
 function change(id:string,patch:Partial<Row>){
  setRows(current=>current.map(row=>row.book.id===id?{...row,...patch}:row));
 }
 async function save(removeKey=false){
  if(!settings||busy)return;
  let terms:OrganizerTerm[];
  try{terms=parseTerms(vocabulary);}catch{setError('每行填写 ID | 主题或体裁 | 名称 | 适用定义。');return;}
  setBusy(true);setError('');setStatus('');
  const key=apiKey.trim();setApiKey('');
  try{
   const next=await libraryApi.updateOrganizer({provider:settings.provider,baseUrl:settings.baseUrl,model:settings.model,
    revision:settings.revision,terms,...(key&&!removeKey?{key}:{}),...(removeKey?{removeKey:true}:{})});
   setSettings(next);setVocabulary(listTerms(next.terms));setStatus('已保存设置。');
   setRows(current=>current.map(row=>({...row,preview:undefined,intro:false,tags:false,note:undefined,failed:false})));
  }catch(cause){setError(message(cause));}
  finally{setBusy(false);}
 }
 async function testConnection(){
  if(busy)return;
  setBusy(true);setError('');setStatus('');
  try{await libraryApi.testOrganizer();setStatus('连接测试通过。');}
  catch(cause){setError(message(cause));}finally{setBusy(false);}
 }
 async function generate(targets:Row[]){
  if(!settings?.configured||busy||!targets.length)return;
  setBusy(true);setError('');setStatus('正在生成建议…');
  for(const row of targets){
   try{
    const preview=await libraryApi.generateBookProposal(row.book.id,row.language.trim()||undefined,row.edition.trim()||undefined);
    change(row.book.id,{preview,failed:false,intro:false,tags:false,note:undefined});
   }catch(cause){change(row.book.id,{preview:undefined,intro:false,tags:false,note:message(cause),failed:true});}
  }
  setStatus('建议已返回，请逐项核对。');setBusy(false);
 }
 async function adopt(){
  if(busy)return;
  setBusy(true);setStatus('正在采纳…');setError('');
  let changed=false,failures=0;
  for(const row of rows){
   if(!row.preview||(!row.intro&&!row.tags))continue;
   try{
    const result=await libraryApi.applyBookProposal(row.preview.token,!!row.intro,!!row.tags);
    const saved=[result.intro==='saved'?'简介':'',result.tags==='saved'?'标签':''].filter(Boolean).join('、');
    const conflicts=result.intro==='conflict'||result.tags==='conflict';
    if(saved)changed=true;
    change(row.book.id,{intro:false,tags:false,preview:undefined,note:[saved&&`已采纳${saved}。`,conflicts&&'资料已变更，保留当前值。'].filter(Boolean).join('')||'当前资料已包含所选建议。'});
   }catch(cause){failures++;change(row.book.id,{note:message(cause)});}
  }
  setBusy(false);setStatus(failures?`有 ${failures} 本未采纳，可重新提交所选建议。`:'已处理所选建议。');
  if(changed)onChanged();
 }
 const failedRows=rows.filter(row=>row.failed);
 return <Dialog label="整理资料" header={<h2>整理资料</h2>} closeDisabled={busy} onClose={()=>{if(!busy)onClose();}}
  footer={<><button type="button" className="button secondary" disabled={busy} onClick={onClose}>完成</button>
   {!showSettings&&<button type="button" className="button primary" disabled={busy||!rows.some(row=>row.intro||row.tags)} onClick={()=>void adopt()}>采纳所选字段</button>}</>}>
  {error&&<p role="alert">{error} {!settings&&<button type="button" onClick={()=>{setError('');setReload(value=>value+1);}}>重试</button>}</p>}
  {status&&<p role="status">{status}</p>}
  {!settings&&!error&&<p role="status">正在读取设置…</p>}
  {settings&&<>
   <button type="button" className="quiet-link" aria-expanded={showSettings} disabled={busy} onClick={()=>{setApiKey('');setShowSettings(value=>!value);}}>书目整理设置</button>
   {showSettings?<form onSubmit={event=>{event.preventDefault();void save();}}>
    <label className="field">服务<select value={settings.provider} disabled={busy} onChange={event=>{
     const provider=event.target.value==='deepseek'?'deepseek':'compatible';
     setSettings({...settings,provider,baseUrl:provider==='deepseek'?deepSeek:'',model:provider==='deepseek'?'deepseek-flash':''});
     setApiKey('');
    }}><option value="deepseek">DeepSeek 官方</option><option value="compatible">自定义 OpenAI 兼容</option></select></label>
    <label className="field">Base URL<input type="url" value={settings.baseUrl} disabled={busy} readOnly={settings.provider==='deepseek'} required maxLength={500} onChange={event=>setSettings({...settings,baseUrl:event.target.value})}/></label>
    <label className="field">模型<input value={settings.model} maxLength={100} required disabled={busy} onChange={event=>setSettings({...settings,model:event.target.value})}/></label>
    <label className="field">API Key<input value={apiKey} type="password" autoComplete="new-password" maxLength={1024} placeholder={settings.configured?'已配置，留空保留':'填写密钥'} disabled={busy} onChange={event=>setApiKey(event.target.value)}/></label>
    <label className="field">受控词表<textarea value={vocabulary} rows={5} maxLength={30000} spellCheck={false} disabled={busy}
     placeholder="ID | 主题或体裁 | 名称 | 适用定义" onChange={event=>setVocabulary(event.target.value)}/></label>
    <div className="shelf-actions">
     <button className="button primary" disabled={busy}>保存设置</button>
     <button type="button" className="button secondary" disabled={busy||!settings.configured} onClick={()=>void testConnection()}>测试已保存连接</button>
     {settings.configured&&<button type="button" className="quiet-link" disabled={busy} onClick={()=>void save(true)}>移除密钥</button>}
    </div>
   </form>:<>
    <div className="shelf-actions"><button type="button" className="button secondary" disabled={busy||!settings.configured}
     onClick={()=>void generate(rows)}>生成建议</button>
     {failedRows.length>0&&<button type="button" className="quiet-link" disabled={busy} onClick={()=>void generate(failedRows)}>重试失败项</button>}
    </div>
    {rows.map(row=><section key={row.book.id} className="organizer-book">
     <h3>{row.book.title}</h3><p>{row.book.author}</p>
     {!row.book.isbn&&<details><summary>核对版本</summary>
      <label className="field">语言代码<input value={row.language} maxLength={3} placeholder="例如 eng 或 chi" disabled={busy} onChange={event=>change(row.book.id,{language:event.target.value})}/></label>
      <label className="field">Open Library 版本 ID<input value={row.edition} maxLength={22} placeholder="OL…M" disabled={busy} onChange={event=>change(row.book.id,{edition:event.target.value})}/></label>
     </details>}
     {row.note&&<p role={row.failed?'alert':'status'}>{row.note}</p>}
     {row.preview&&<>
      <fieldset disabled={busy}><legend>简介</legend>
       <div className="organizer-compare"><p>当前　{row.preview.current.intro||'空'}</p><p>建议　{row.preview.intro||'留待补充'}</p></div>
       {row.preview.evidence&&<details><summary>查看来源</summary><p>{row.preview.evidence.excerpt}</p>
        <a href={row.preview.evidence.url} target="_blank" rel="noopener noreferrer">Open Library · {row.preview.evidence.match==='isbn'?'ISBN 一致':'书名、作者与语言一致'}</a></details>}
       {row.preview.intro&&<label><input type="checkbox" checked={!!row.intro} onChange={event=>change(row.book.id,{intro:event.target.checked})}/> 采纳简介</label>}
      </fieldset>
      <fieldset disabled={busy}><legend>标签</legend>
       <div className="organizer-compare"><p>当前　{row.preview.current.tags.join('、')||'空'}</p>
        <p>建议　{row.preview.tags.map(term=>term.label).join('、')||'留待补充'}</p></div>
       {row.preview.tags.length>0&&<label><input type="checkbox" checked={!!row.tags} onChange={event=>change(row.book.id,{tags:event.target.checked})}/> 采纳标签</label>}
      </fieldset>
     </>}
    </section>)}
   </>}
  </>}
 </Dialog>;
}
