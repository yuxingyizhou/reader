'use client';
import {useEffect,useState,type RefObject} from 'react';
export function useIntersectionActive(ref:RefObject<Element|null>){const [visible,setVisible]=useState(true);useEffect(()=>{const element=ref.current;if(!element||typeof IntersectionObserver==='undefined')return;const observer=new IntersectionObserver(entries=>setVisible(entries.some(entry=>entry.isIntersecting)),{threshold:0});observer.observe(element);return()=>observer.disconnect();},[ref]);return visible;}
