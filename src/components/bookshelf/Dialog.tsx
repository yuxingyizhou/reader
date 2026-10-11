'use client';
import {useEffect,useRef} from 'react';
import type {ReactNode} from 'react';
export default function Dialog({label,onClose,children}:{label:string;onClose:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null),close=useRef(onClose);close.current=onClose;
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;ref.current?.showModal();return()=>{ref.current?.close();previous?.focus();};},[]);
 return <dialog ref={ref} className="shelf-dialog" aria-label={label} onCancel={e=>{e.preventDefault();close.current();}}><button className="shelf-dialog-close" aria-label="关闭" onClick={onClose}>×</button>{children}</dialog>;
}
