'use client';
import {useState} from 'react';
import {Music2} from 'lucide-react';

export default function MusicArtwork({url}:{url:string|null}){
 const [failed,setFailed]=useState<string|null>(null);
 return <span className="music-artwork" aria-hidden="true">{url&&failed!==url?<img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(url)}/>:<Music2/>}</span>;
}
