'use client';
import {useEffect,useState} from 'react';
import {Monitor, Moon, Sun} from 'lucide-react';
import OverflowMenu from '../shared/OverflowMenu';

type Theme='system'|'light'|'dark';
const options=[{value:'system',label:'跟随系统'},{value:'light',label:'白天'},{value:'dark',label:'夜间'}] as const;

export function LibraryAppearance(){
 const [theme,setTheme]=useState<Theme>('system');
 useEffect(()=>{
  try{
   const saved=localStorage.getItem('library-appearance');
   if(saved==='light'||saved==='dark')setTheme(saved);
  }catch{}
 },[]);
 useEffect(()=>{
  const root=document.documentElement,media=matchMedia('(prefers-color-scheme: dark)');
  const apply=()=>{root.dataset.libraryTheme=theme==='system'?(media.matches?'dark':'light'):theme;};
  apply();media.addEventListener('change',apply);
  return ()=>{media.removeEventListener('change',apply);delete root.dataset.libraryTheme;};
 },[theme]);
 const icon=theme==='dark'?<Moon size={18}/>:theme==='light'?<Sun size={18}/>:<Monitor size={18}/>;
 return <OverflowMenu label={'外观 · '+options.find(option=>option.value===theme)?.label} icon={icon}
  items={options.map(({value,label})=>({label,selected:value===theme,action:()=>{
   setTheme(value);
   try{localStorage.setItem('library-appearance',value);}catch{}
  }}))}/>;
}

export function LibraryFooter(){
 return <footer className="site-footer library-footer"><a href="https://github.com/yuxingyizhou/reader">© 2026 yuxingyizhou · Reader</a><a href="/about">关于</a></footer>;
}
