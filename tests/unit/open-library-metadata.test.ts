import {expect,it} from 'vitest';
import {normalizeCandidate} from '../../src/lib/bookshelf/normalize';
import {metadataInput} from '../../src/server/cloudflare/shelf/shelf-store';
import {applyOpenLibraryMetadata,openLibraryCoverUrl} from '../../src/lib/bookshelf/open-library';
import {shelfApi} from '../../src/lib/bookshelf/api';
import {parseShelfFile,exportShelfCsv} from '../../src/lib/bookshelf/files';
const base={title:'原书名',author:'原作者',isbn:null,coverUrl:'https://res.weread.qq.com/cover.jpg',intro:'私人简介',sourceUrl:'https://weread.qq.com/web/reader/123'};
const found={found:true as const,isbn:'9780140328721',title:'Fantastic Mr. Fox',author:'Roald Dahl',openLibraryCoverId:15152634,openLibraryEditionId:'OL7353617M',openLibraryWorkId:'OL45804W',warnings:[]};
it('keeps Cover ID in stored metadata, derives a stable cover URL and retains unrelated metadata',()=>{
 const m=applyOpenLibraryMetadata(base,found,false);
 expect(m).toMatchObject({title:found.title,author:found.author,coverUrl:null,openLibraryCoverId:15152634,intro:base.intro,sourceUrl:base.sourceUrl});
 expect(openLibraryCoverUrl(m,'M')).toBe('https://covers.openlibrary.org/b/id/15152634-M.jpg?default=false');
 expect(metadataInput(m)).toEqual(m);expect(normalizeCandidate(m,'manual',0)).toMatchObject(m);
 const saved=normalizeCandidate(m,'manual',0),csv=exportShelfCsv([{...saved,id:'entry',bookId:null,status:'want',source:'manual',addedAt:'',lastReadAt:null,seconds:0,amberCreatedAt:null}]);expect(parseShelfFile(csv,'csv').items[0]).toMatchObject({openLibraryCoverId:15152634,openLibraryEditionId:'OL7353617M'});
 expect(shelfApi).toHaveProperty('lookupIsbn');
});
it('preserves registered title/author and keeps existing cover if lookup has no cover',()=>{
 const m=applyOpenLibraryMetadata(base,{...found,openLibraryCoverId:null,author:''},true);
 expect(m).toMatchObject({title:base.title,author:base.author,coverUrl:base.coverUrl});expect(openLibraryCoverUrl(m)).toBeNull();
 const withId={...base,coverUrl:null,openLibraryCoverId:15152634};
 expect(openLibraryCoverUrl(applyOpenLibraryMetadata(withId,{...found,openLibraryCoverId:null},false))).toBe('https://covers.openlibrary.org/b/id/15152634-L.jpg?default=false');
});
it('rejects malformed Cover IDs/OLIDs rather than allowing arbitrary image paths',()=>{
 for(const id of [-1,0,1.5,Number.MAX_SAFE_INTEGER+1,'15152634/../../private'])expect(openLibraryCoverUrl({openLibraryCoverId:id} as any)).toBeNull();
 expect(()=>metadataInput({...base,openLibraryCoverId:-1})).toThrow('INVALID_INPUT');
 expect(()=>metadataInput({...base,openLibraryEditionId:'https://evil.com'})).toThrow('INVALID_INPUT');
});
it('applies a validated Jisu cover URL without losing private metadata or linked book identity',()=>{
 const jisu={...found,openLibraryCoverId:null,openLibraryEditionId:null,openLibraryWorkId:null,provider:'jisu' as const,coverUrl:'https://pic1.jisuapi.cn/isbn/upload/1b/book.jpg'};
 const old={...base,coverUrl:null,openLibraryCoverId:15152634},result=applyOpenLibraryMetadata(old,jisu,true);
 expect(result).toMatchObject({title:base.title,author:base.author,intro:base.intro,sourceUrl:base.sourceUrl,coverUrl:jisu.coverUrl,openLibraryCoverId:null});
 expect(metadataInput(result)).toEqual(result);expect(normalizeCandidate(result,'manual',0)).toMatchObject(result);
 expect(applyOpenLibraryMetadata(old,{...jisu,coverUrl:'https://evil.test/private'},true)).toMatchObject({openLibraryCoverId:15152634,coverUrl:null});
});
