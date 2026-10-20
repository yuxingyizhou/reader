import type {Metadata} from 'next';
import SharedLibrary from '@/components/reader/SharedLibrary';
export const metadata:Metadata={title:'我的 EPUB · 朝生暮死',description:'EPUB 文件现已移入我的私人书架。'};
export default function Page(){return <SharedLibrary/>;}
