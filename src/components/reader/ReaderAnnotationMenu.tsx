'use client';
import {clientId as newClientId} from '../../lib/client-id';
import {useLayoutEffect,useRef,useState} from 'react';
import type {AnnotationValue,ReaderAnchor,ReaderRecord} from '@/lib/reader/state-types';
import {toggleAnnotationMark,removeAnnotationNote} from '@/lib/reader/annotation-actions';
type Props={selection:{anchor:ReaderAnchor;rects:DOMRectReadOnly[]}|null;annotation:ReaderRecord<AnnotationValue>|null;point:{x:number;y:number};bounds:DOMRectReadOnly;avoid?:{top:number;bottom:number};onSave:(id:string,value:AnnotationValue)=>Promise<void>;onDelete:(id:string)=>Promise<void>;onNote:()=>void;onCopy:()=>Promise<void>;onClose:()=>void};
export default function ReaderAnnotationMenu(props:Props){
 const ref=useRef<HTMLDivElement>(null),[size,setSize]=useState({width:292,height:170}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useLayoutEffect(()=>{const r=ref.current?.getBoundingClientRect();if(r)setSize({width:r.width,height:r.height});},[error,props.annotation?.id]);
 const value=props.annotation?.value||(props.selection?{...props.selection.anchor,mark:'highlight' as const,color:'yellow' as const,note:''}:null);
 async function run(action:()=>Promise<void>){if(busy)return;setBusy(true);setError('');try{await action();}catch{setError('尚未保存，请重试或先保留选文。');}finally{setBusy(false);}}
 if(!value)return null;const id=props.annotation?.id||newClientId(),mark=(type:AnnotationValue['mark'],color=value.color)=>run(()=>props.onSave(id,{...value,mark:type,color}));
 const changeMark=(type:'highlight'|'underline')=>run(async()=>{const next=props.annotation?toggleAnnotationMark(value,type):{...value,mark:type};if(next)await props.onSave(id,next);else await props.onDelete(id);});
 const removeNote=()=>run(async()=>{const next=removeAnnotationNote(value);if(next)await props.onSave(id,next);else await props.onDelete(id);});
 const preferredTop=props.avoid?(props.avoid.bottom+10+size.height<=props.bounds.bottom?props.avoid.bottom+10:props.avoid.top-10-size.height>=props.bounds.top?props.avoid.top-10-size.height:props.point.y):props.point.y;
 return <div ref={ref} className="reader-annotation-menu" role="menu" aria-label="标注原文" data-reader-overlay="true" style={{left:Math.max(props.bounds.left,Math.min(props.point.x,props.bounds.right-size.width)),top:Math.max(props.bounds.top,Math.min(preferredTop,props.bounds.bottom-size.height))}} onContextMenu={e=>e.preventDefault()}>
  <div className="reader-annotation-actions"><button role="menuitem" disabled={busy} onClick={()=>void changeMark('underline')}>{props.annotation?.value?.mark==='underline'?'取消下划线':'下划线'}</button><button role="menuitem" disabled={busy} onClick={()=>void changeMark('highlight')}>{props.annotation?.value?.mark==='highlight'?'取消高亮':'高亮'}</button><button role="menuitem" disabled={busy} onClick={props.onNote}>{value.note?'编辑评论':'写笔记'}</button><button role="menuitem" disabled={busy} onClick={()=>void run(props.onCopy)}>复制</button></div>
  <div className="reader-mark-colors" aria-label="标注颜色">{([['yellow','浅黄'],['green','浅绿'],['rose','浅玫瑰']] as const).map(([color,label])=><button key={color} role="menuitemradio" aria-checked={value.color===color} aria-label={'高亮：'+label} data-color={color} disabled={busy} onClick={()=>void mark('highlight',color)}><i/>{label}</button>)}</div>
  <footer><small>仅自己可见</small>{props.annotation&&value.note&&<button role="menuitem" disabled={busy} onClick={()=>void removeNote()}>删除评论</button>}{props.annotation&&<button role="menuitem" disabled={busy} onClick={()=>void run(()=>props.onDelete(props.annotation!.id))}>删除标注</button>}<button role="menuitem" onClick={props.onClose}>关闭</button></footer>{error&&<p role="alert">{error}</p>}
 </div>;
}
