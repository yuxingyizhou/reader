import type {Metadata} from 'next';
import SharedLibrary from '@/components/reader/SharedLibrary';
export const metadata:Metadata={title:'共享书库 · 朝生暮死',description:'分享和阅读 EPUB，回到书房，在房间下方展开书页。'};
export default function Page(){return <SharedLibrary/>;}
