'use client';
import {Check} from 'lucide-react';
import {avatars} from '@/lib/avatars';
import type {Avatar} from '@/lib/avatars';

export default function AvatarPicker({value,onChange}:{value:Avatar;onChange:(avatar:Avatar)=>void}){
 return <fieldset className="avatar-picker"><legend>选择你的阅读伙伴</legend><div>{avatars.map(item=><button type="button" key={item.id} aria-label={item.label} aria-pressed={value===item.id} onClick={()=>onChange(item.id)}>
  <img src={`/images/avatars/${item.id}.webp`} alt="" width={320} height={320}/><span>{item.label}</span>{value===item.id&&<Check className="avatar-selected" size={14} aria-hidden="true"/>}
 </button>)}</div></fieldset>;
}
