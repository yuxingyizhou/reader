'use client';
import styles from './theme.module.css';
import dynamic from 'next/dynamic';
import {useState,useEffect} from 'react';
import {names} from './names';

export const GardenRoom=dynamic(()=>import('./GardenRoom'),{ssr:false});
export function useRoomTheme(){
 const [enabled,setEnabled]=useState<Record<number,boolean>>({});
 useEffect(()=>{
  try{
   setEnabled(Object.fromEntries(Object.keys(names).map(n=>[n,localStorage.getItem('reader-garden-'+n)==='true'])));
  }catch{/* Storage may be disabled. */}
 },[]);
 function choose(capacity:number,value:boolean){
  setEnabled(old=>({...old,[capacity]:value}));
  try{localStorage.setItem('reader-garden-'+capacity,String(value));}catch{/* Session only. */}
 }
 return {enabled,choose};
}
export function ThemePicker({capacity,active,choose,compact=false}:{compact?:boolean;capacity:number;active:boolean;choose:(n:number,v:boolean)=>void}){
 const title=names[capacity as keyof typeof names];
 if(!title)return null;
 return <div className={compact?styles.compact:styles.picker} role="group" aria-label="书房布景">
  {!compact&&<span>书房布景</span>}
  <div>
   <button type="button" aria-pressed={!active} onClick={()=>choose(capacity,false)}>日光书房</button>
   <button type="button" aria-pressed={!!active} onClick={()=>choose(capacity,true)}>{title}</button>
  </div>
 </div>;
}
