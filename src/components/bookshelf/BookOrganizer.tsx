'use client';
import {useEffect,useState,useRef} from 'react';
import Dialog from '../shared/Dialog';
import BookOrganizerPilot from './BookOrganizerPilot';
import {libraryApi} from '@/lib/library/api';
import {organizerStarterTerms} from '@/lib/library/book-organizer-vocabulary';
import type {OrganizerActivity,OrganizerAuthorization,OrganizerBookSummary,OrganizerField,OrganizerFields,OrganizerProposal,OrganizerReceipt,OrganizerSettings,OrganizerTerm} from '@/lib/library/book-organizer';
import {fieldNames,organizerMessage} from './book-organizer-copy';

type Row={book:OrganizerBookSummary;language:string;publisher:string;translator:string;editionId:string;
 preview?:OrganizerProposal;fields:OrganizerFields;authorization?:Omit<OrganizerAuthorization,'confirmed'>&{confirmed:boolean};
 locked?:OrganizerField[];note?:string;failed?:boolean};
const fields=['intro','category','tags'] as const;
const unchecked={intro:false,category:false,tags:false};
const cleanAuthorization={description:'',url:'',licenseUrl:'',credit:'',confirmed:false};
const makeRow=(book:OrganizerBookSummary):Row=>({book,language:'',publisher:'',translator:'',editionId:'',fields:unchecked});
const kindLabels={category:'主类',topic:'主题',genre:'体裁'};
const listTerms=(terms:OrganizerTerm[])=>terms.filter(term=>term.kind!=='category').map(term=>[term.id,kindLabels[term.kind],term.label,term.definition].join(' | ')).join('\n');
function parseTerms(value:string):OrganizerTerm[]{
 return value.split(/\r?\n/).filter(line=>line.trim()).map(line=>{
  const [id,kind,label,definition,...rest]=line.split('|').map(part=>part.trim());
  if(!id||!label||!definition||rest.length||!['主题','体裁'].includes(kind))throw Error('VOCABULARY');
  return {id,kind:kind==='主题'?'topic':'genre',label,definition};
 });
}

export default function BookOrganizer({items,onClose,onChanged}:{items:OrganizerBookSummary[];onClose:()=>void;onChanged:()=>void}){
 const [rows,setRows]=useState<Row[]>(()=>items.map(makeRow));
 const [settings,setSettings]=useState<OrganizerSettings|null>(null);
 const [panel,setPanel]=useState<'preview'|'settings'|'queue'|'pilot'>(items.length?'preview':'queue');
 const [pilotOpened,setPilotOpened]=useState(false);
 const [vocabulary,setVocabulary]=useState(''),[apiKey,setApiKey]=useState('');
 const [busy,setBusy]=useState(false),[pilotRunning,setPilotRunning]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState('');
 const [activity,setActivity]=useState<OrganizerActivity|null>(null),[receipt,setReceipt]=useState<{id:string;value:OrganizerReceipt}|null>(null);
 const [filter,setFilter]=useState<OrganizerField|'all'>('all'),[query,setQuery]=useState(''),[selectedOnly,setSelectedOnly]=useState(!!items.length);
 const [batch,setBatch]=useState<{total:number;cacheOnly:boolean;examples?:OrganizerBookSummary[]}|null>(null);
 const stop=useRef(false);
 const busyAny=busy||pilotRunning;
 function loadSettings(){
  return libraryApi.organizerSettings().then(value=>{setSettings(value);setVocabulary(listTerms(value.terms));});
 }
 const refreshActivity=()=>libraryApi.organizerActivity().then(setActivity);
 useEffect(()=>{
  const abort=new AbortController();
  void libraryApi.organizerSettings(abort.signal).then(value=>{if(!abort.signal.aborted){setSettings(value);setVocabulary(listTerms(value.terms));}})
   .catch(cause=>{if(!abort.signal.aborted)setError(organizerMessage(cause));});
  return ()=>abort.abort();
 },[]);
 useEffect(()=>{
  if(panel!=='queue')return;
  const abort=new AbortController();
  void libraryApi.organizerActivity(abort.signal).then(setActivity)
   .catch(cause=>{if(!abort.signal.aborted)setError(organizerMessage(cause));});
  return ()=>abort.abort();
 },[panel]);
 function change(id:string,patch:Partial<Row>){
  setRows(current=>current.map(row=>row.book.id===id?{...row,...patch}:row));
 }
 function editPreviewInputs(id:string,patch:Partial<Row>){
  change(id,{...patch,preview:undefined,fields:unchecked,note:undefined,failed:false});
 }
 async function save(removeKey=false){
  if(!settings||busyAny)return;
  let terms:OrganizerTerm[];
  try{terms=parseTerms(vocabulary);}catch{setError('每行填写 ID | 主题或体裁 | 名称 | 适用定义。');return;}
  setBusy(true);setError('');setStatus('');
  const key=apiKey.trim();setApiKey('');
  try{
   const {provider,baseUrl,model,revision,autoFill,autoPublish}=settings;
   const next=await libraryApi.updateOrganizer({provider,baseUrl,model,revision,terms,autoFill,autoPublish,
    ...(key&&!removeKey?{key}:{}),...(removeKey?{removeKey:true}:{})});
   setSettings(next);setVocabulary(listTerms(next.terms));setStatus('已保存设置。');
   setRows(current=>current.map(row=>({...row,preview:undefined,fields:unchecked,note:undefined,failed:false})));
  }catch(cause){setError(organizerMessage(cause));}finally{setBusy(false);}
 }
 async function testConnection(){
  setBusy(true);setError('');setStatus('');
  try{await libraryApi.testOrganizer();setStatus('连接测试通过。');}
  catch(cause){setError(organizerMessage(cause));}finally{setBusy(false);}
 }
 async function generate(targets:Row[],optimize=false){
  if(busyAny||!targets.length)return;
  setBusy(true);setError('');stop.current=false;setStatus('正在核对书目与来源…');
  try{
   for(const [index,row] of targets.entries()){
    if(stop.current)break;
    setStatus('正在核对 '+(index+1)+' / '+targets.length);
    const grant=row.authorization;
    try{
     if(grant?.description&&!grant.confirmed){change(row.book.id,{note:'请先确认简介的储存和公开展示授权。',failed:true});continue;}
     const [preview,{locked}]=await Promise.all([
      libraryApi.generateBookProposal({optimize,entryId:row.book.id,language:row.language.trim()||undefined,publisher:row.publisher.trim()||undefined,
       translator:row.translator.trim()||undefined,editionId:row.editionId.trim()||undefined,
       authorization:grant?.description&&grant.confirmed?{...grant,confirmed:true}:undefined}),
      libraryApi.organizerLocks(row.book.id)
     ]);
     change(row.book.id,{preview,locked,fields:unchecked,note:undefined,failed:false});
    }catch(cause){change(row.book.id,{preview:undefined,fields:unchecked,note:organizerMessage(cause),failed:true});}
   }
   setStatus(stop.current?'已停止后续查询。':'预览结束。');
  }finally{setBusy(false);}
 }
 async function adopt(){
  if(busyAny)return;
  setBusy(true);setStatus('');setError('');
  let written=0,protectedCount=0,failed=0;
  try{
   for(const row of rows.filter(row=>row.preview?.token&&Object.values(row.fields).some(Boolean))){
    try{
     const result=await libraryApi.applyBookProposal(row.preview!.token,row.fields);
     written+=fields.filter(field=>result[field]==='saved').length;
     protectedCount+=fields.filter(field=>result[field]==='conflict').length;
     change(row.book.id,{fields:unchecked,preview:undefined,note:result.auditId?'已写入私人书架。':'保留当前资料，请重新预览。'});
    }catch(cause){failed++;change(row.book.id,{note:organizerMessage(cause),failed:true});}
   }
   setStatus('已补齐 '+written+' 个字段'+(protectedCount?'，'+protectedCount+' 个字段保留当前内容':'')+(failed?'，'+failed+' 本处理失败':'')+'。');
   if(written)onChanged();
  }finally{setBusy(false);}
 }
 async function batchAction(enqueue:boolean){
  const input={entryIds:selectedOnly?items.map(book=>book.id):undefined,field:filter,q:query};
  setBusy(true);setError('');setStatus('');
  try{
   const result=await (enqueue?libraryApi.organizerEnqueue(input):libraryApi.organizerBatchPreview(input));
   setBatch(result);
   if(enqueue){setStatus('已提交后台批量补齐。');await refreshActivity();}
  }catch(cause){setError(organizerMessage(cause));}finally{setBusy(false);}
 }
 async function activityAction(id:string,undo:boolean){
  setBusy(true);setError('');setStatus('');
  try{
   if(undo){
    const result=await libraryApi.organizerUndo(id);
    setStatus('已撤回 '+result.restored+' 个书架字段、'+result.publicRestored+' 个公开字段。');
    await refreshActivity();onChanged();
   }else setReceipt({id,value:await libraryApi.organizerReceipt(id)});
  }catch(cause){setError(organizerMessage(cause));}finally{setBusy(false);}
 }
 async function withdraw(id:string,url:string){
  if(!window.confirm('撤回此来源的公开授权？访客将无法再看到使用该来源的简介。'))return;
  setBusy(true);setError('');setStatus('');
  try{await libraryApi.organizerWithdraw(id,url);setStatus('已撤回来源的公开授权。');}
  catch(cause){setError(organizerMessage(cause));}finally{setBusy(false);}
 }
 async function loadLocks(row:Row){
  try{change(row.book.id,await libraryApi.organizerLocks(row.book.id));}catch(cause){setError(organizerMessage(cause));}
 }
 async function updateLock(row:Row,field:OrganizerField,checked:boolean){
  setBusy(true);setError('');
  const locked=checked?[...row.locked||[],field]:(row.locked||[]).filter(value=>value!==field);
  try{
   const result=await libraryApi.updateOrganizerLocks(row.book.id,locked);
   change(row.book.id,{locked:result.locked,fields:{...row.fields,[field]:false}});
  }catch(cause){setError(organizerMessage(cause));}finally{setBusy(false);}
 }
 const failed=rows.filter(row=>row.failed);
 const tabs=[['preview','只预览'],['queue','批量补齐与待核对'],['pilot','30 本试跑'],['settings','书目整理设置']] as const;
 return <Dialog label="整理资料" className="organizer-dialog" header={<h2>整理资料</h2>} closeDisabled={busyAny}
  onClose={()=>{if(!busyAny)onClose();}}
  footer={<><button type="button" className="button secondary" disabled={busyAny} onClick={onClose}>完成</button>
   {panel==='preview'&&<button type="button" className="button primary" disabled={busyAny||!rows.some(row=>row.preview?.token&&Object.values(row.fields).some(Boolean))}
    onClick={()=>void adopt()}>采纳所选字段</button>}</>}>
  <nav className="shelf-actions organizer-tabs" aria-label="整理资料选项">
   {tabs.map(([id,label])=><button key={id} type="button" className={'button '+(panel===id?'primary':'secondary')} disabled={busyAny}
    aria-pressed={panel===id} onClick={()=>{setPanel(id);if(id==='pilot')setPilotOpened(true);setStatus('');setError('');setApiKey('');}}>{label}</button>)}
  </nav>
  {error&&<p role="alert">{error} {!settings&&<button type="button" className="quiet-link" onClick={()=>void loadSettings().catch(cause=>setError(organizerMessage(cause)))}>重试</button>}</p>}
  {status&&<p role="status">{status}</p>}
  {panel==='settings'&&settings&&<form className="organizer-panel" onSubmit={event=>{event.preventDefault();void save();}}>
   <div className="organizer-controls">
    <label className="field">服务<select value={settings.provider} disabled={busy} onChange={event=>{
     const provider=event.target.value==='deepseek'?'deepseek':'compatible';
     setSettings({...settings,provider,baseUrl:provider==='deepseek'?'https://api.deepseek.com':'',model:provider==='deepseek'?'deepseek-flash':''});setApiKey('');
    }}><option value="deepseek">DeepSeek 官方</option><option value="compatible">自定义 OpenAI 兼容</option></select></label>
    <label className="field">模型<input value={settings.model} maxLength={100} required disabled={busy} onChange={event=>setSettings({...settings,model:event.target.value})}/></label>
    {settings.provider==='compatible'&&<label className="field">服务地址<input type="url" value={settings.baseUrl} required maxLength={500} disabled={busy} onChange={event=>setSettings({...settings,baseUrl:event.target.value})}/></label>}
    <label className="field">API Key<input value={apiKey} type="password" autoComplete="new-password" maxLength={1024}
     placeholder={settings.configured?'已配置，留空保留':'填写密钥'} disabled={busy} onChange={event=>setApiKey(event.target.value)}/></label>
   </div>
   <label className="field">主题与体裁词表<textarea value={vocabulary} rows={7} maxLength={30000} spellCheck={false} disabled={busy}
    placeholder="ID | 主题或体裁 | 名称 | 适用定义" onChange={event=>setVocabulary(event.target.value)}/></label>
   <button type="button" className="quiet-link" disabled={busy} onClick={()=>setVocabulary(listTerms(organizerStarterTerms))}>载入首发中文词表</button>
   <fieldset className="organizer-options" disabled={busy}>
    <legend>自动整理</legend>
    <label><input type="checkbox" checked={settings.autoFill} disabled={!settings.pilotVerified}
     onChange={event=>setSettings({...settings,autoFill:event.target.checked})}/> 新书入架后补齐私人书架</label>
    {settings.canPublish&&<label><input type="checkbox" checked={settings.autoPublish} disabled={!settings.pilotVerified}
     onChange={event=>setSettings({...settings,autoPublish:event.target.checked})}/> 同步到已经公开的书</label>}
    <small>{settings.pilotVerified?'查询仅使用书目识别信息。模型只收到本书的书目信息、可复用事实与候选词表。':'完成并通过 30 本试跑后可启用。'}</small>
   </fieldset>
   <div className="shelf-actions">
    <button className="button primary" disabled={busy}>保存设置</button>
    <button type="button" className="button secondary" disabled={busy||!settings.configured} onClick={()=>void testConnection()}>测试已保存连接</button>
    {settings.configured&&<button type="button" className="quiet-link" disabled={busy} onClick={()=>void save(true)}>移除密钥</button>}
   </div>
  </form>}
  {pilotOpened&&<div hidden={panel!=='pilot'}>
   <BookOrganizerPilot onRunning={setPilotRunning} onVerified={result=>setSettings(current=>current?{
    ...current,pilotVerified:result.qualified,autoFill:result.qualified&&current.autoFill,autoPublish:result.qualified&&current.autoPublish
   }:current)}/>
  </div>}
  {panel==='queue'&&<section className="organizer-panel">
   <div className="organizer-controls">
    <label className="field">查找书目<input value={query} disabled={busy} onChange={event=>{setQuery(event.target.value);setBatch(null);}}/></label>
    <label className="field">缺项<select value={filter} disabled={busy} onChange={event=>{setFilter(event.target.value as typeof filter);setBatch(null);}}>
     <option value="all">任一字段为空</option>{fields.map(field=><option key={field} value={field}>缺{fieldNames[field]}</option>)}
    </select></label>
   </div>
   {items.length>0&&<label><input type="checkbox" checked={selectedOnly} disabled={busy}
    onChange={event=>{setSelectedOnly(event.target.checked);setBatch(null);}}/> 仅限所选 {items.length} 本</label>}
   <div className="shelf-actions">
    <button type="button" className="button secondary" disabled={busy} onClick={()=>void batchAction(false)}>预览批量范围</button>
    <button type="button" className="button primary" disabled={busy||!batch?.total||!settings?.pilotVerified} onClick={()=>void batchAction(true)}>批量补齐</button>
   </div>
   {batch&&<p role="status">共 {batch.total} 本有缺项。{batch.cacheOnly?' Open Library 使用已缓存的目录资料。':''}{!settings?.pilotVerified?' 通过试跑后可入队。':''}</p>}
   {!!batch?.examples?.length&&<button type="button" className="quiet-link" disabled={busy} onClick={()=>{
    setRows(batch.examples!.map(makeRow));setPanel('preview');
   }}>核对范围内前 {batch.examples.length} 本</button>}
   <div className="shelf-actions"><h3>任务与待核对</h3>
    <button type="button" className="quiet-link" disabled={busy} onClick={()=>void refreshActivity().catch(cause=>setError(organizerMessage(cause)))}>刷新</button></div>
   {activity&&<><p>后台待处理 {activity.pending} 本</p><ul className="organizer-list organizer-scroll" tabIndex={0} aria-label="整理任务">
    {activity.jobs.map(job=><li key={job.entryId}><span><strong>{job.title}</strong><small>{
     {queued:'排队中',running:'处理中',needs_review:'待核对',no_evidence:'资料不足',applied:'已补齐',skipped:'已跳过',failed:'失败'}[job.status]
    }{job.reason&&' · '+organizerMessage(job.reason)}</small></span>
     <button type="button" className="quiet-link" disabled={busy} onClick={()=>{
      setRows(current=>current.find(row=>row.book.id===job.entryId)?current:[makeRow({id:job.entryId,title:job.title,author:'',isbn:null}),...current]);
      setPanel('preview');
     }}>打开</button></li>)}
   </ul></>}
   <h3>整理记录</h3>
   <ul className="organizer-list organizer-scroll" tabIndex={0} aria-label="整理记录">
    {activity?.audits.map(audit=><li key={audit.id}><span><strong>{audit.title}</strong><small>{audit.fields.map(field=>fieldNames[field]).join('、')} · {new Date(audit.createdAt).toLocaleDateString()}</small></span>
     <div className="shelf-actions">
      <button type="button" className="quiet-link" disabled={busy} onClick={()=>void activityAction(audit.id,false)}>查看证据</button>
      <button type="button" className="quiet-link" disabled={busy||!!audit.undoneAt} onClick={()=>void activityAction(audit.id,true)}>{audit.undoneAt?'已撤回':'撤回'}</button>
     </div>
     {receipt?.id===audit.id&&<div className="organizer-sample-evidence"><a href={receipt.value.evidence.edition.url} target="_blank" rel="noreferrer">核对版本 {receipt.value.evidence.edition.id}</a>
      <small>词表版本 {receipt.value.evidence.vocabularyRevision}</small>
      {receipt.value.evidence.sources.map(source=><p key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.credit}</a>{' · '}
       <a href={source.licenseUrl} target="_blank" rel="noreferrer">{source.license==='CC0'?'CC0':'公开展示许可'}</a>
       {source.license==='public-display-permitted'&&<button type="button" className="quiet-link" disabled={busy}
        onClick={()=>void withdraw(audit.id,source.url)}>撤回来源授权</button>}</p>)}
      {receipt.value.fields.map(field=><p key={field.field}>{fieldNames[field.field]}：{displayValue(JSON.parse(field.after_value))}</p>)}
     </div>}
    </li>)}
   </ul>
  </section>}
  {panel==='preview'&&<>
   <div className="shelf-actions">
    <button type="button" className="button secondary" disabled={busy||!rows.length} onClick={()=>void generate(rows)}>预览建议</button>
    {busy&&<button type="button" onClick={()=>{stop.current=true;}}>停止后续查询</button>}
    {failed.length>0&&<button type="button" className="quiet-link" disabled={busy} onClick={()=>void generate(failed)}>重试失败项</button>}
   </div>
   {!rows.length&&<p>从书架或整理任务中选择一本书开始。</p>}
   {rows.map(row=><section key={row.book.id} className="organizer-book">
    <h3>{row.book.title}</h3>{row.book.author&&<p>{row.book.author}</p>}
    <details><summary>核对版本</summary>
     <div className="organizer-controls">
      <label className="field">语言代码<input value={row.language} maxLength={3} placeholder="例如 eng 或 zho" disabled={busy} onChange={event=>editPreviewInputs(row.book.id,{language:event.target.value})}/></label>
      <label className="field">版次 ID<input value={row.editionId} maxLength={22} placeholder="Open Library OL…M 或 Wikidata Q…" disabled={busy} onChange={event=>editPreviewInputs(row.book.id,{editionId:event.target.value})}/></label>
      <label className="field">译者<input value={row.translator} maxLength={100} disabled={busy} onChange={event=>editPreviewInputs(row.book.id,{translator:event.target.value})}/></label>
      <label className="field">出版社<input value={row.publisher} maxLength={120} disabled={busy} onChange={event=>editPreviewInputs(row.book.id,{publisher:event.target.value})}/></label>
     </div>
     <button type="button" className="quiet-link" disabled={busy} onClick={()=>void generate([row],true)}>优化简介</button>
     {row.editionId&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void generate([row])}>核对所填版本</button>}
    </details>
    <details><summary>已获授权的简介</summary>
     <label className="field">简介<textarea maxLength={2100} value={row.authorization?.description||''} disabled={busy} onChange={event=>
      editPreviewInputs(row.book.id,{authorization:{...row.authorization||cleanAuthorization,description:event.target.value,confirmed:false}})}/></label>
     {([['url','原文链接'],['licenseUrl','许可说明链接'],['credit','署名']] as const).map(([key,label])=>
      <label className="field" key={key}>{label}<input value={row.authorization?.[key]||''} type={key==='credit'?'text':'url'} maxLength={key==='credit'?200:650} disabled={busy}
       onChange={event=>editPreviewInputs(row.book.id,{authorization:{...row.authorization||cleanAuthorization,[key]:event.target.value,confirmed:false}})}/></label>)}
     <label className="field">许可有效至（可选，北京时间）<input type="date" value={row.authorization?.validThrough||''} disabled={busy}
      onChange={event=>editPreviewInputs(row.book.id,{authorization:{...row.authorization||cleanAuthorization,validThrough:event.target.value,confirmed:false}})}/></label>
     <label><input type="checkbox" checked={row.authorization?.confirmed||false} disabled={busy}
      onChange={event=>editPreviewInputs(row.book.id,{authorization:{...row.authorization||cleanAuthorization,confirmed:event.target.checked}})}/> 已确认此版本简介允许储存及公开展示，并按要求署名</label>
    </details>
    <details onToggle={event=>{if(event.currentTarget.open&&!row.locked)void loadLocks(row);}}><summary>保留空白字段</summary>
     {row.locked&&fields.map(field=><label key={field}><input type="checkbox" checked={row.locked!.includes(field)} disabled={busy}
      onChange={event=>void updateLock(row,field,event.target.checked)}/> 锁定{fieldNames[field]}</label>)}
    </details>
    {row.note&&<p role={row.failed?'alert':'status'}>{row.note}</p>}
    {row.preview&&<>
     {row.preview.reason&&<p>{organizerMessage(row.preview.reason)}{' '}
      <a href={'https://search.douban.com/book/subject_search?search_text='+encodeURIComponent(row.book.title)} target="_blank" rel="noreferrer">去豆瓣人工核对</a></p>}
     {row.preview.status==='needs_review'&&row.preview.candidates.length>0&&<ul className="organizer-list">
      {row.preview.candidates.map(candidate=><li key={candidate.id}><span><a href={candidate.url} target="_blank" rel="noreferrer">{candidate.title} · {candidate.id}</a>
       <small>{[...candidate.authors,...candidate.publishers,...candidate.translators,...candidate.isbns].join(' · ')}</small></span>
       {candidate.canConfirm!==false&&<button type="button" className="button secondary" disabled={busy} onClick={()=>{const next={...row,editionId:candidate.id};editPreviewInputs(row.book.id,{editionId:candidate.id});void generate([next]);}}>确认此版本</button>}</li>)}
     </ul>}
     {row.preview.edition&&<details><summary>匹配版本和来源</summary>
      <a href={row.preview.edition.url} target="_blank" rel="noreferrer">{row.preview.edition.title} · {row.preview.edition.id}</a>
      {row.preview.facts.map(fact=><p key={fact.kind}>{fact.values.join('、')}</p>)}
      {row.preview.sources.map(source=><p key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.credit}</a>{' · '}
       <a href={source.licenseUrl} target="_blank" rel="noreferrer">{source.license==='CC0'?'CC0':'公开展示许可'}</a></p>)}
     </details>}
     {fields.map(field=>{
      const preview=row.preview!;
      const suggestion=field==='intro'?preview.intro:field==='category'?preview.category?.label:preview.tags.map(tag=>tag.label);
      const visible=displayValue(suggestion);
      const protectedField=row.locked?.includes(field);
      const reason=field==='intro'?preview.introReason:preview.classificationReason;
      return <fieldset key={field} disabled={busy}><legend>{fieldNames[field]}</legend>
       <div className="organizer-compare"><p>{field==='intro'&&preview.current.introSource==='epub'?'EPUB 文件':'当前'}　{displayValue(preview.current[field])||'空'}</p>
        {reason!=='already_filled'&&<p>建议　{protectedField?'已锁定':visible||(reason?organizerMessage(reason):'留待补充')}</p>}</div>
       {!!visible&&!protectedField&&<label><input type="checkbox" checked={row.fields[field]} onChange={event=>
        change(row.book.id,{fields:{...row.fields,[field]:event.target.checked}})}/> {field==='intro'&&preview.current.intro?'替换现有':'采纳'}{fieldNames[field]}</label>}
      </fieldset>;
     })}
    </>}
   </section>)}
  </>}
 </Dialog>;
}

function displayValue(value:string|string[]|null|undefined){return Array.isArray(value)?value.join('、'):value||'';}
