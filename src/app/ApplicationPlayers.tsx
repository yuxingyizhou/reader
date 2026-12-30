'use client';
import {usePathname} from 'next/navigation';
import MusicProvider from '@/components/music/MusicProvider';
import SeriesPlayer from '@/components/series/SeriesPlayer';

export default function ApplicationPlayers({children}:{children:React.ReactNode}){
 const path=usePathname();
 if(path==='/shelf-public'||path==='/shelf-public/')return children;
 return <MusicProvider><SeriesPlayer>{children}</SeriesPlayer></MusicProvider>;
}
