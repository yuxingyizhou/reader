import type {ImportChoice,ImportMatch,ImportPreviewData,ImportProgress} from '@/lib/bookshelf/types';
import {statusLabel} from './BookCard';

type Props={
 preview:ImportPreviewData;
 matches:ImportMatch[];
 choices:Record<string,ImportChoice>;
 setChoices:(choices:Record<string,ImportChoice>)=>void;
 onLink:()=>void;
 busy:boolean;
 progress:ImportProgress|null;
};

export default function WereadLinks({preview,matches,choices,setChoices,onLink,busy,progress}:Props){
 const items=new Map(preview.items.map(i=>[i.rowId,i]));
 const books=matches.filter(m=>m.duplicateId||m.candidates.length);
 const selected=books.filter(m=>choices[m.rowId].action==='link');
 const locked=busy||!!progress?.pending;
 function choose(ids:ImportMatch[],enable:boolean){
  const next={...choices};
  for(const match of ids){
   if(match.duplicateId)continue;
   const id=match.rowId;
   const targetId=enable?(next[id].targetId??(match.candidates.length===1?match.candidates[0].id:null)):null;
   next[id]={...next[id],action:targetId?'link':'skip',targetId};
  }
  setChoices(next);
 }
 if(!books.length)return <p>书架中没有匹配的书籍。</p>;
 return <section className="weread-links">
  <p>关联后保留本站资料、进度、笔记和计时。同步状态或时长需在「阅读差异」中另行确认。</p>
  <div className="weread-pick">
   <strong>已选 {selected.length} 本</strong>
   <button disabled={locked} onClick={()=>choose(books.filter(m=>m.candidates.length===1&&!m.duplicateId).slice(0,500),true)}>选择唯一匹配</button>
   <button disabled={locked||!selected.length} onClick={()=>choose(books,false)}>清空选择</button>
  </div>
  <div className="weread-link-list">
   {books.map(m=>{
    const item=items.get(m.rowId)!,choice=choices[m.rowId],only=m.candidates.length===1;
    const target=m.candidates.find(t=>t.id===(m.duplicateId||choice.targetId))??(only?m.candidates[0]:null);
    return <article key={m.rowId}>
     <label>
      <input type="checkbox" checked={!!m.duplicateId||choice.action==='link'} disabled={locked||!!m.duplicateId||!only&&!choice.targetId}
       onChange={e=>choose([m],e.target.checked)}/>
      <span>{item.title}<small>{item.author}</small>
       {target&&(target.title!==item.title||target.author!==item.author)&&<small>本站 · {target.title} / {target.author}</small>}
      </span>
     </label>
     {only||m.duplicateId?<span className="weread-local-status">本站 · {target&&statusLabel[target.status]}</span>:
      <select aria-label={'为'+item.title+'选择本站版本'} disabled={locked} value={choice.targetId??''} onChange={e=>{
       const targetId=e.target.value||null;
       setChoices({...choices,[m.rowId]:{...choice,targetId,action:targetId?'link':'skip'}});
      }}>
       <option value="">请选择本站版本</option>
       {m.candidates.map(t=><option key={t.id} value={t.id}>{t.title} · {t.author} · {t.isbn||'无 ISBN'} · {statusLabel[t.status]}</option>)}
      </select>}
     <small>{m.duplicateId?'已关联':choice.targetId?'待关联':only?'已跳过':'待选版本'}</small>
    </article>;
   })}
  </div>
  {progress?.pending&&<p role="alert">已确认 {progress.completed} 本，连接中断，请重试。</p>}
  {selected.length>500&&<p role="alert">每次最多关联 500 本。</p>}
  <button className="button primary" disabled={busy||!selected.length||selected.length>500} onClick={onLink}>
   {progress?.pending?'重试关联':'仅关联已有书籍（'+selected.length+' 本）'}
  </button>
 </section>;
}
