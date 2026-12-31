import {describe,it,expect} from 'vitest';
import {makeReaderZip,readerEntries} from '../../helpers/reader-fixtures.mjs';
import {openReaderArchive,resolveReaderPath} from '../../../src/lib/reader/archive';
describe('reader archive boundaries',()=>{
 it('reads the declared package and internal chapter without a remote request',async()=>{const a=await openReaderArchive(await makeReaderZip(readerEntries()),new AbortController().signal);expect(a.packagePath).toBe('EPUB/package.opf');expect(new TextDecoder().decode(await a.read('EPUB/c0.xhtml'))).toContain('【0:0】');a.dispose();await expect(a.read('EPUB/c0.xhtml')).rejects.toThrow();});
 it.each(['../escape','/absolute','EPUB/../../escape','EPUB\\..\\escape','EPUB/%2e%2e/%2e%2e/escape','EPUB/%252e%252e/x'])('rejects dangerous ZIP entry %s',async name=>{await expect(openReaderArchive(await makeReaderZip(readerEntries({[name]:'bad'})),new AbortController().signal)).rejects.toThrow('INVALID_EPUB');});
 it('rejects an external package and XML entities',async()=>{for(const container of ['<container><rootfile full-path="https://evil.invalid/x"/></container>','<!DOCTYPE x [<!ENTITY a "bad">]><container><rootfile full-path="EPUB/package.opf"/></container>'])await expect(openReaderArchive(await makeReaderZip(readerEntries({'META-INF/container.xml':container})),new AbortController().signal)).rejects.toThrow('INVALID_EPUB');});
 it('opens mixed books with fixed artwork and reflowable chapters',async()=>{
  const entries=readerEntries();
  entries['EPUB/package.opf']=entries['EPUB/package.opf'].replace('<itemref ','<itemref properties="rendition:layout-pre-paginated rendition:spread-none" ');
  const archive=await openReaderArchive(await makeReaderZip(entries),new AbortController().signal);
  expect(archive.packagePath).toBe('EPUB/package.opf');
  archive.dispose();
 });
 it('allows metadata extraction but not reading when all spine items are fixed',async()=>{
  const entries=readerEntries();
  entries['EPUB/package.opf']=entries['EPUB/package.opf'].replaceAll('<itemref ','<itemref properties="rendition:layout-pre-paginated" ');
  const file=await makeReaderZip(entries),signal=new AbortController().signal;
  await expect(openReaderArchive(file,signal)).rejects.toThrow('UNSUPPORTED_LAYOUT');
  const archive=await openReaderArchive(file,signal,'metadata');
  archive.dispose();
 });
 it('rejects unsupported fixed layout and encrypted EPUBs',async()=>{const entries=readerEntries();for(const extra of [{'EPUB/package.opf':entries['EPUB/package.opf'].replace('<metadata','<metadata').replace('</metadata>','<meta property="rendition:layout">pre-paginated</meta></metadata>')},{'META-INF/encryption.xml':'<encryption/>'}])await expect(openReaderArchive(await makeReaderZip(readerEntries(extra)),new AbortController().signal)).rejects.toThrow(/UNSUPPORTED_LAYOUT|DRM_UNSUPPORTED/);});
 it('rejects a file above 30 MiB before parsing',async()=>{await expect(openReaderArchive(new Blob([new Uint8Array(30*1024*1024+1)]),new AbortController().signal)).rejects.toThrow('TOO_LARGE');});
 it('rejects a ZIP whose advertised expansion exceeds 150 MiB',async()=>{const bytes=new Uint8Array(await(await makeReaderZip(readerEntries())).arrayBuffer());const view=new DataView(bytes.buffer);for(let i=0;i<bytes.length-46;i++)if(view.getUint32(i,true)===0x02014b50){view.setUint32(i+24,150*1024*1024+1,true);break;}await expect(openReaderArchive(new Blob([bytes]),new AbortController().signal)).rejects.toThrow('TOO_LARGE');});
 it('rejects more than 10000 entries and malformed data',async()=>{const many=Object.fromEntries(Array.from({length:10001},(_,i)=>['e'+i,'']));await expect(openReaderArchive(await makeReaderZip(many),new AbortController().signal)).rejects.toThrow('TOO_LARGE');await expect(openReaderArchive(new Blob(['broken']),new AbortController().signal)).rejects.toThrow('INVALID_EPUB');});
 it('aborts without keeping an open archive',async()=>{const c=new AbortController();c.abort();await expect(openReaderArchive(await makeReaderZip(readerEntries()),c.signal)).rejects.toThrow();});
 it('resolves internal chapter fragments and rejects network/protocol paths',()=>{expect(resolveReaderPath('EPUB/nav.xhtml','c1.xhtml#p2')).toBe('EPUB/c1.xhtml#p2');expect(resolveReaderPath('EPUB/style/main.css','../c0.xhtml')).toBe('EPUB/c0.xhtml');for(const p of ['https://bad/x','//bad/x','javascript:alert(1)','data:text/html,x','../../bad','%252e%252e/x','x\\y'])expect(resolveReaderPath('EPUB/c0.xhtml',p)).toBeNull();});
});
