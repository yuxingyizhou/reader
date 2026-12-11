import {Suspense} from 'react';
import SeriesPage from '@/components/series/SeriesPage';

export default function Page(){
 return <Suspense fallback={<main>正在载入专栏…</main>}><SeriesPage/></Suspense>;
}
