'use client';
import Link from 'next/link';
import {useEffect} from 'react';
import {useRouter} from 'next/navigation';
export default function SharedLibrary(){const router=useRouter();useEffect(()=>{router.replace('/bookshelf#epub-files');},[router]);return <main className="site"><p>EPUB 已移到你的私人书架。</p><Link href="/bookshelf#epub-files">打开我的书架</Link></main>;}
