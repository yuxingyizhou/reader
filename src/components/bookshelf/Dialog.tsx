'use client';
import {useEffect,useRef} from 'react';
import type {ReactNode} from 'react';
import './dialog-frame.css';
export default function Dialog({label,onClose,children,className='',role='dialog',header,footer,closeDisabled=false}:{label:string;onClose:()=>void;children:ReactNode;className?:string;role?:'dialog'|'alertdialog';header?:ReactNode;footer?:ReactNode;closeDisabled?:boolean}){
 const ref=useRef<HTMLDialogElement>(null),close=useRef(onClose),opener=useRef<HTMLElement|null>(null);close.current=onClose;
 useEffect(()=>{const active=document.activeElement as HTMLElement|null;if(active&&!ref.current?.contains(active))opener.current=active;ref.current?.showModal();return()=>{ref.current?.close();opener.current?.focus();};},[]);
 const framed=header!==undefined;
 const closeButton=<button className="shelf-dialog-close" aria-label="关闭" disabled={closeDisabled} onClick={onClose}>×</button>;
 return <dialog ref={ref} role={role} aria-modal="true" className={`shelf-dialog ${framed?'shelf-dialog-framed':''} ${className}`} aria-label={label} onCancel={e=>{e.preventDefault();close.current();}}>{framed?<><header className="shelf-dialog-header"><div>{header}</div>{closeButton}</header><div className="shelf-dialog-body">{children}</div>{footer&&<footer className="shelf-dialog-footer">{footer}</footer>}</>:<>{closeButton}{children}</>}</dialog>;
}
