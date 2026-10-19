'use client';
import {useState} from 'react';
import {ApiError} from '@/lib/auth-client';
import Dialog from './bookshelf/Dialog';

export default function AdminDeleteConfirm({kind,label,confirmation,onClose,onDelete}:{kind:'user'|'book';label:string;confirmation:string;onClose:()=>void;onDelete:()=>Promise<void>}){
 const [value,setValue]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function remove(){if(busy||value.trim()!==confirmation)return;setBusy(true);setError('');try{await onDelete();onClose();}catch(e){const code=e instanceof ApiError?e.code:'';setError(code==='ACTIVE_READING'?'仍有相关读者正在阅读，请等阅读结束后再删除。':code==='FORBIDDEN'?'你没有权限删除此项，管理员账号受到保护。':'删除未完成，请刷新列表后重试。');}finally{setBusy(false);}}
 return <Dialog label={kind==='user'?'删除用户账号':'删除公共书目'} onClose={()=>{if(!busy)onClose();}} className="admin-delete-dialog"><h2>{kind==='user'?'删除这个账号？':'删除这本公共书目？'}</h2><p className="admin-delete-target">{label}</p><p className="small-copy">{kind==='user'?'此账号的登录信息、私人书架、阅读记录、笔记、琥珀、讨论和此人上传的共享文件将被永久删除。':'所有读者与这本公共书目关联的阅读记录、笔记、琥珀、讨论、书架关联内容和全部共享 EPUB 文件将被永久删除。'}此操作无法撤销。</p><label className="field">{kind==='user'?'输入邮箱确认':'输入完整书名确认'}<input value={value} autoComplete="off" disabled={busy} onChange={e=>setValue(e.target.value)}/></label><p className="small-copy">{confirmation}</p><div className="admin-delete-actions"><button className="button secondary" disabled={busy} onClick={onClose}>取消</button><button className="button admin-danger" disabled={busy||value.trim()!==confirmation} onClick={()=>void remove()}>{busy?'正在删除…':'确认永久删除'}</button></div>{error&&<p role="alert" className="inline-error">{error}</p>}</Dialog>;
}
