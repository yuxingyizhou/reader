'use client';
import {clientId as newClientId} from '../../lib/client-id';
import {useCallback,useEffect,useRef,useState,type RefObject} from 'react';
import type {ReaderDocumentContext} from '@/lib/reader/types';
import type {AnnotationValue,ReaderAccountScope,ReaderAnchor,ReaderRecord} from '@/lib/reader/state-types';
import {readerStateStore,readerScopeKey,type LocalReaderState} from '@/lib/reader/state-store';
import type {ReaderInteraction} from '@/lib/reader/interaction';
import type {ReaderSyncController} from '@/lib/reader/sync-controller';
import ReaderAnnotationMenu from './ReaderAnnotationMenu';
import ReaderNotes,{type ReaderNoteEditor} from './ReaderNotes';
type Capture={anchor:ReaderAnchor;rects:DOMRectReadOnly[]};
type Modules={anchor:typeof import('@/lib/reader/annotation-anchor');layer:typeof import('@/lib/reader/annotation-layer')};
type Bound={context:ReaderDocumentContext;layer?:ReturnType<Modules['layer']['createAnnotationLayer']>;cleanup?:()=>void};
type Options={scope:ReaderAccountScope|null;root:RefObject<HTMLElement|null>;interaction:ReaderInteraction;state:LocalReaderState;controller:ReaderSyncController|null;onOpenNotes:()=>void;onGo:(anchor:ReaderAnchor)=>Promise<boolean>;onMessage:(text:string)=>void};
type Menu={key:string;selection:Capture|null;id:string|null;point:{x:number;y:number};bounds:DOMRect;avoid?:{top:number;bottom:number}};
export function useReaderAnnotations(options:Options){
 const current=useRef(options);current.current=options;const documents=useRef(new Map<Document,Bound>()),modules=useRef<Modules|null>(null),menuDoc=useRef<Document|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),draftWrite=useRef<Promise<void>>(Promise.resolve());
 const [menu,setMenu]=useState<Menu|null>(null),[editor,setEditor]=useState<ReaderNoteEditor|null>(null),[draftError,setDraftError]=useState(false),failedDraft=useRef(false),editorRef=useRef(editor),scopeKey=options.scope?readerScopeKey(options.scope):'';
 editorRef.current=editor;
 const clearSelections=useCallback(()=>{if(timer.current)clearTimeout(timer.current);timer.current=null;for(const doc of documents.current.keys())doc.getSelection()?.removeAllRanges();current.current.interaction.setSelection(false);},[]);
 const closeMenu=useCallback(()=>{menuDoc.current=null;setMenu(null);current.current.interaction.setMenu(false);clearSelections();},[clearSelections]);
 const keepEditor=useCallback(async()=>{await draftWrite.current.catch(()=>{});if(editorRef.current&&failedDraft.current)return false;editorRef.current=null;setEditor(null);current.current.interaction.setEditor(false);return true;},[]);
 const keeper=useRef(keepEditor);keeper.current=keepEditor;
 const bind=useRef<(entry:Bound)=>void>(()=>{});
 bind.current=entry=>{
  if(entry.cleanup||!modules.current)return;const {context}=entry,{doc}=context,layer=modules.current.layer.createAnnotationLayer(context);entry.layer=layer;layer.update(current.current.state.annotations);
  const selected=()=>[...documents.current.keys()].some(d=>!!d.getSelection()?.toString());
  const openMenu=(event:{clientX:number;clientY:number},selection:Capture|null,id:string|null)=>{
   if(editorRef.current)return;const root=current.current.root.current,scope=current.current.scope;if(!root||!scope)return;const r=root.getBoundingClientRect(),f=context.frame.getBoundingClientRect(),left=Math.max(8,-r.left+8),top=Math.max(8,-r.top+8),right=Math.min(r.width,innerWidth-r.left)-8,bottom=Math.min(r.height,innerHeight-r.top)-8;
   const rects=selection?.rects.filter(rect=>rect.right>0&&rect.left<context.pageWidth&&rect.bottom>0&&rect.top<context.pageHeight)||[],avoid=matchMedia('(pointer:coarse)').matches&&rects.length?{top:f.top-r.top+Math.max(0,Math.min(...rects.map(rect=>rect.top))),bottom:f.top-r.top+Math.min(context.pageHeight,Math.max(...rects.map(rect=>rect.bottom)))}:undefined;
   menuDoc.current=doc;current.current.interaction.setMenu(true);setMenu({key:readerScopeKey(scope),selection,id,avoid,point:{x:f.left+event.clientX-r.left,y:f.top+event.clientY-r.top+10},bounds:new DOMRect(left,top,Math.max(0,right-left),Math.max(0,bottom-top))});
  };
  const selectionChanged=()=>{
   current.current.interaction.setSelection(selected());if(timer.current)clearTimeout(timer.current);
   if(!matchMedia('(pointer:coarse)').matches||editorRef.current)return;
   timer.current=setTimeout(()=>{timer.current=null;const selection=modules.current?.anchor.captureReaderSelection(context);if(!selection||!current.current.scope)return;const rect=selection.rects.find(r=>r.right>0&&r.left<context.pageWidth&&r.bottom>0&&r.top<context.pageHeight);if(rect)openMenu({clientX:Math.max(8,rect.left),clientY:Math.min(context.pageHeight,rect.bottom)},selection,null);},150);
  };
  const contextMenu=(event:MouseEvent)=>{
   const target=event.target as Element;if(target?.closest?.('img,svg,a'))return;const selection=modules.current?.anchor.captureReaderSelection(context)||null,id=selection?current.current.state.annotations.find(item=>!item.deleted&&item.value?.cfi===selection.anchor.cfi&&item.value.quote===selection.anchor.quote)?.id||null:layer.hitTest(event.clientX,event.clientY);if(!selection&&!id){if((doc.getSelection()?.toString().length||0)>4000)current.current.onMessage('一次最多标注 4,000 个字符，可以分段记录。');return;}event.preventDefault();event.stopPropagation();openMenu(event,selection,id);
  };
  const down=(event:PointerEvent)=>{if(event.button===0&&layer.hitTest(event.clientX,event.clientY))current.current.interaction.setSelection(true);};
  const up=()=>{current.current.interaction.setSelection(selected());};
  const click=(event:MouseEvent)=>{if(event.button!==0||event.defaultPrevented||doc.getSelection()?.toString()||editorRef.current)return;const id=layer.hitTest(event.clientX,event.clientY);if(id){event.preventDefault();event.stopPropagation();openMenu(event,null,id);}};
  const dismiss=(event:Event)=>{if((event.target as Element)?.closest?.('.reader-annotation-menu,.reader-note-editor'))return;if(current.current.interaction.consumeDismissPointer(event as PointerEvent)){event.preventDefault();event.stopImmediatePropagation();closeMenu();}};
  const escape=(event:KeyboardEvent)=>{if(event.key!=='Escape')return;if(editorRef.current){event.preventDefault();event.stopImmediatePropagation();void keeper.current();}else if(menuDoc.current){event.preventDefault();event.stopImmediatePropagation();closeMenu();}};
  doc.addEventListener('selectionchange',selectionChanged);doc.addEventListener('contextmenu',contextMenu);doc.addEventListener('pointerdown',down,true);doc.addEventListener('pointerup',up);doc.addEventListener('click',click);
  for(const type of ['pointerdown','pointerup','pointercancel','click'])doc.addEventListener(type,dismiss,true);doc.addEventListener('keydown',escape,true);
  entry.cleanup=()=>{layer.dispose();doc.removeEventListener('selectionchange',selectionChanged);doc.removeEventListener('contextmenu',contextMenu);doc.removeEventListener('pointerdown',down,true);doc.removeEventListener('pointerup',up);doc.removeEventListener('click',click);for(const type of ['pointerdown','pointerup','pointercancel','click'])doc.removeEventListener(type,dismiss,true);doc.removeEventListener('keydown',escape,true);if(menuDoc.current===doc)closeMenu();};
 };
 const registerDocument=useCallback((doc:Document,context?:ReaderDocumentContext)=>{if(!context)return()=>{};const entry:Bound={context};documents.current.set(doc,entry);bind.current(entry);return()=>{entry.cleanup?.();documents.current.delete(doc);current.current.interaction.setSelection([...documents.current.keys()].some(d=>!!d.getSelection()?.toString()));};},[]);
 useEffect(()=>{
  let live=true;closeMenu();editorRef.current=null;setEditor(null);setDraftError(false);failedDraft.current=false;current.current.interaction.setEditor(false);
  if(scopeKey)void Promise.all([import('@/lib/reader/annotation-anchor'),import('@/lib/reader/annotation-layer')]).then(([anchor,layer])=>{if(!live)return;modules.current={anchor,layer};for(const entry of documents.current.values())bind.current(entry);}).catch(()=>current.current.onMessage('标注工具暂时无法加载，请刷新后重试。'));
  return()=>{live=false;for(const entry of documents.current.values())entry.cleanup?.();documents.current.clear();closeMenu();current.current.interaction.setEditor(false);};
 },[scopeKey,closeMenu]);
 useEffect(()=>{for(const entry of documents.current.values())entry.layer?.update(options.state.annotations);},[options.state.annotations]);
 useEffect(()=>{if(!draftError||!editor)return;const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[draftError,editor]);
 useEffect(()=>{
  const dismiss=(event:Event)=>{if((event.target as Element)?.closest?.('.reader-annotation-menu,.reader-note-editor'))return;if(current.current.interaction.consumeDismissPointer(event as PointerEvent)){event.preventDefault();event.stopImmediatePropagation();closeMenu();}};
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&(menuDoc.current||editorRef.current)){event.preventDefault();event.stopImmediatePropagation();if(editorRef.current)void keeper.current();else closeMenu();}};
  const moved=()=>{if(menuDoc.current)closeMenu();};for(const type of ['pointerdown','pointerup','pointercancel','click'])document.addEventListener(type,dismiss,true);document.addEventListener('keydown',key,true);window.addEventListener('resize',moved);window.addEventListener('scroll',moved,true);
  return()=>{for(const type of ['pointerdown','pointerup','pointercancel','click'])document.removeEventListener(type,dismiss,true);document.removeEventListener('keydown',key,true);window.removeEventListener('resize',moved);window.removeEventListener('scroll',moved,true);};
 },[closeMenu]);
 const edit=(item:ReaderRecord<AnnotationValue>)=>{if(!item.value)return;closeMenu();const value=options.state.draftAnchors[item.id]||{...item.value,note:options.state.drafts[item.id]??item.value.note};setDraftError(false);failedDraft.current=false;editorRef.current={id:item.id,value};setEditor(editorRef.current);options.interaction.setEditor(true);options.onOpenNotes();};
 const save=async(id:string,value:AnnotationValue)=>{const {controller,scope}=current.current;if(!controller||!scope)throw new Error('Not ready');await controller.putAnnotation(id,value.mark==='none'&&!value.note.trim()?null:value);if(current.current.controller!==controller)return;await readerStateStore.saveDraft(scope,id,'');await controller.refreshLocal();if(current.current.controller!==controller)return;setDraftError(false);failedDraft.current=false;editorRef.current=null;setEditor(null);current.current.interaction.setEditor(false);closeMenu();};
 const remove=async(id:string)=>{const {controller,scope}=current.current;if(!controller||!scope)throw new Error('Not ready');await controller.putAnnotation(id,null);if(current.current.controller!==controller)return;await readerStateStore.saveDraft(scope,id,'');await controller.refreshLocal();if(current.current.controller===controller)closeMenu();};
 const onDraft=async(id:string,text:string)=>{
  const active=editorRef.current,scope=current.current.scope;if(!active||active.id!==id||!scope)return;const next={...active,value:{...active.value,note:text}};editorRef.current=next;setEditor(next);
  const write=readerStateStore.saveDraft(scope,id,text,next.value);draftWrite.current=write;
  try{await write;if(current.current.scope&&readerScopeKey(current.current.scope)===readerScopeKey(scope)){setDraftError(false);failedDraft.current=false;await current.current.controller?.refreshLocal();}}catch{if(current.current.scope&&readerScopeKey(current.current.scope)===readerScopeKey(scope)){failedDraft.current=true;setDraftError(true);current.current.onMessage('草稿尚未保存到此设备，请先复制或导出。');}}
 };
 const shownMenu=menu?.key===scopeKey?menu:null,activeAnnotation=options.state.annotations.find(item=>item.id===shownMenu?.id)||null;
 const exportDraft=()=>{const active=editorRef.current;if(!active)return;const url=URL.createObjectURL(new Blob([active.value.quote+'\n\n'+active.value.note],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='我的阅读草稿.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return {registerDocument,active:!!shownMenu||!!editor,editorActive:!!editor,draftError,closeMenu,keepEditor,notes:<ReaderNotes items={options.state.annotations} drafts={options.state.drafts} draftAnchors={options.state.draftAnchors} draftError={draftError} conflicts={options.state.conflicts} editor={editor} onEdit={edit} onSave={save} onDelete={remove} onDraft={onDraft} onKeep={()=>void keepEditor()} onDiscard={()=>{const scope=current.current.scope,id=editorRef.current?.id;if(scope&&id)void readerStateStore.saveDraft(scope,id,'').then(()=>{setDraftError(false);editorRef.current=null;setEditor(null);current.current.interaction.setEditor(false);return current.current.controller?.refreshLocal();}).catch(()=>current.current.onMessage('未能清理草稿，文字仍然保留。'));}} onExport={exportDraft} onResolve={async(id,choice)=>{await options.controller?.resolve(id,choice);}} onGo={anchor=>{closeMenu();return options.onGo(anchor);}}/>,menu:shownMenu&&<ReaderAnnotationMenu selection={shownMenu.selection} annotation={activeAnnotation} point={shownMenu.point} bounds={shownMenu.bounds} avoid={shownMenu.avoid} onSave={save} onDelete={remove} onClose={closeMenu} onNote={()=>{const value=activeAnnotation?.value||(shownMenu.selection?{...shownMenu.selection.anchor,mark:'highlight' as const,color:'yellow' as const,note:''}:null);if(value)edit({id:activeAnnotation?.id||newClientId(),value,revision:activeAnnotation?.revision||0,createdAt:Date.now(),updatedAt:Date.now(),deleted:false});}} onCopy={async()=>{const text=shownMenu.selection?.anchor.quote||activeAnnotation?.value?.quote;if(!text)return;try{await navigator.clipboard.writeText(text);closeMenu();}catch{current.current.onMessage('复制没有完成，可以使用浏览器的复制功能。');}}}/>};
}
