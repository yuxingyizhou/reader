'use client';
import {useCallback,useEffect,useRef,useState} from 'react';

export function useReaderFullscreen(){
 const [active,setActive]=useState(false),[notice,setNotice]=useState('');
 const native=useRef(false),saved=useRef({x:0,y:0,focus:null as HTMLElement|null});
 const restore=useCallback(()=>{setActive(false);setNotice('');native.current=false;requestAnimationFrame(()=>{window.scrollTo(saved.current.x,saved.current.y);saved.current.focus?.focus({preventScroll:true});});},[]);
 const exit=useCallback(async()=>{if(native.current&&document.fullscreenElement){try{await document.exitFullscreen();}catch{/* The browser may already have left fullscreen. */}}restore();},[restore]);
 const enter=useCallback(async()=>{
  saved.current={x:window.scrollX,y:window.scrollY,focus:document.activeElement instanceof HTMLElement?document.activeElement:null};
  setNotice('');setActive(true);
  if(!document.fullscreenEnabled||!document.documentElement.requestFullscreen){setNotice('当前浏览器未开放全屏，已切换为网页内专注阅读。');return;}
  try{native.current=true;await document.documentElement.requestFullscreen();}catch{native.current=false;setNotice('浏览器未允许全屏，已切换为网页内专注阅读。');}
 },[]);
 useEffect(()=>{const changed=()=>{if(native.current&&!document.fullscreenElement)restore();};document.addEventListener('fullscreenchange',changed);return()=>{document.removeEventListener('fullscreenchange',changed);if(native.current&&document.fullscreenElement)void document.exitFullscreen().catch(()=>{});};},[restore]);
 useEffect(()=>{
  if(!active)return;const old=document.documentElement.style.overflow;document.documentElement.style.overflow='hidden';document.body.classList.add('reader-focus-active');
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented&&!document.querySelector('[data-reader-overlay="true"]')){event.preventDefault();void exit();}};document.addEventListener('keydown',key);
  return()=>{document.documentElement.style.overflow=old;document.body.classList.remove('reader-focus-active');document.removeEventListener('keydown',key);};
 },[active,exit]);
 return {active,notice,enter,exit};
}
