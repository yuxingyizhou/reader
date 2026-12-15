'use client';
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
export function ThemePicker({capacity,active,choose}:{capacity:number;active:boolean;choose:(n:number,v:boolean)=>void}){
 const title=names[capacity as keyof typeof names];
 if(!title)return null;
 return <label style={{display:'flex',alignItems:'center',gap:'1rem',marginBottom:'1rem'}}>书房布景
  <select style={{flex:1,minWidth:0}} value={active?'garden':'day'} onChange={e=>choose(capacity,e.target.value==='garden')}>
   <option value="day">日光书房</option><option value="garden">{title}</option>
  </select>
 </label>;
}
