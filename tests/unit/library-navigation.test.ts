import {describe,it,expect} from 'vitest';
import {readShelfQuery,writeShelfQuery} from '../../src/lib/library/query-state';
import {visualBook} from '../../src/lib/library/visual';
import type {ShelfItem} from '../../src/lib/bookshelf/types';
describe('library navigation',()=>{
 it('preserves Chinese/ISBN keyword and stable filter deep links',()=>{const q=readShelfQuery(new URLSearchParams('q=三体&status=read&sort=author&page=2'));expect(q).toEqual({query:'三体',status:'read',sort:'author',page:2});const url=writeShelfQuery(new URL('https://local/bookshelf?experience=showcase&entry=owned&tab=books#epub-files'),q);expect(url.searchParams.get('entry')).toBe('owned');expect(url.searchParams.get('experience')).toBe('showcase');expect(url.hash).toBe('#epub-files');expect(readShelfQuery(url.searchParams)).toEqual(q);});
 it('rejects unsupported status/sort and noninteger/negative pagination',()=>{expect(readShelfQuery(new URLSearchParams('status=dnf&sort=probability&page=-1')).page).toBe(1);expect(readShelfQuery(new URLSearchParams('status=dnf&sort=probability&page=1.2'))).toEqual({query:'',status:'all',sort:'added',page:1});});
 it('removes defaults while retaining active tab',()=>{const url=writeShelfQuery(new URL('https://local/bookshelf?q=old&status=read&page=4&tab=articles'),{query:'',status:'all',sort:'added',page:1});expect(url.search).toBe('?tab=articles');});
 it('derives material dimensions only from identity, never a fabricated score',()=>{const book={id:'owner-entry-中文',title:'长书名',author:'作者'} as ShelfItem;const a=visualBook(book),b=visualBook({...book,title:'编辑后的书名',author:'作者'});expect([a.height,a.width]).toEqual([b.height,b.width]);expect(a).not.toHaveProperty('score');});
});
