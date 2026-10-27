'use client';
import {useEffect,useRef} from 'react';
import type {ReactNode} from 'react';
export default function Dialog({label,onClose,children,className='',role='dialog'}:{label:string;onClose:()=>void;children:ReactNode;className?:string;role?:'dialog'|'alertdialog'}){
 const ref=useRef<HTMLDialogElement>(null),close=useRef(onClose);close.current=onClose;
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;ref.current?.showModal();return()=>{ref.current?.close();previous?.focus();};},[]);
 return <dialog ref={ref} role={role} aria-modal="true" className={`shelf-dialog ${className}`} aria-label={label} onCancel={e=>{e.preventDefault();close.current();}}><button className="shelf-dialog-close" aria-label="关闭" onClick={onClose}>×</button>{children}</dialog>;
}
