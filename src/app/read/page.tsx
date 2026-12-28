import {Suspense} from 'react';
import type {Metadata} from 'next';
import DirectReader from '@/components/reader/DirectReader';
export const metadata:Metadata={title:'直接阅读 · 朝生暮死',description:'在自己的书架中继续阅读 EPUB，保留进度与私人笔记。'};
export default function Page(){return <Suspense fallback={null}><DirectReader/></Suspense>;}
