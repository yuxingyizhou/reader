'use client';
import type {ReaderPoint,ReaderSyncStatus} from '@/lib/reader/state-types';
export default function ReaderSyncStatusView({status,resume,onRetry,onChoose}:{status:ReaderSyncStatus;resume:ReaderPoint|null;onRetry:()=>void;onChoose:(choice:'local'|'remote')=>void}){
 const label={local:'本机保存',saved:'已同步',pending:'待同步',offline:'离线，已保存在此设备',error:'暂未保存，请保留文件',conflict:'有其他设备的改动'}[status];
 return <><span className="reader-sync-status" data-status={status} role="status" title={status==='local'?'登录邮箱账户后，可以同步到自己的其他设备。':label}>{label}{['offline','error'].includes(status)&&<button type="button" onClick={onRetry}>重试</button>}</span>{resume&&<div className="reader-sync-resume" role="status"><p>另一台设备读到了「{resume.sectionLabel||'正文'}」约 {Math.round(resume.progress*100)}%。</p><div><button type="button" onClick={()=>onChoose('remote')}>接着那里读</button><button type="button" onClick={()=>onChoose('local')}>继续这里</button></div></div>}</>;
}
