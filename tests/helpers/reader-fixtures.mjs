import {ZipWriter,Uint8ArrayReader,Uint8ArrayWriter,TextReader} from '@zip.js/zip.js';
export async function makeReaderZip(entries){
 const writer=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});
 for(const [path,data] of Object.entries(entries))await writer.add(path,typeof data==='string'?new TextReader(data):new Uint8ArrayReader(data),{level:0});
 return new Blob([await writer.close()],{type:'application/epub+zip'});
}
export function readerEntries(extra={}){
 const chapters=Array.from({length:4},(_,i)=>`<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('');
 return {
 'mimetype':'application/epub+zip',
 'META-INF/container.xml':'<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
 'EPUB/package.opf':`<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">reader-fixture</dc:identifier><dc:title>纸间阅读测试</dc:title><dc:language>zh-CN</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>${chapters}</manifest><spine>${Array.from({length:4},(_,i)=>`<itemref idref="c${i}"/>`).join('')}</spine></package>`,
 'EPUB/nav.xhtml':`<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目录</title></head><body><nav epub:type="toc"><ol>${Array.from({length:4},(_,i)=>`<li><a href="c${i}.xhtml">第${i+1}章</a></li>`).join('')}</ol></nav></body></html>`,
 ...Object.fromEntries(Array.from({length:4},(_,chapter)=>[`EPUB/c${chapter}.xhtml`,`<html xmlns="http://www.w3.org/1999/xhtml"><head><title>第${chapter+1}章</title></head><body><h1>第${chapter+1}章 · 纸间</h1>${Array.from({length:chapter===0?4:32},(_,p)=>`<p id="p${p}">【${chapter}:${p}】读书是一件缓慢的事。翻过这一页，还能找到刚才的段落。风从窗边经过，纸张留下温柔的影子。这是自行编写的中文测试文字，用来核对段落和标点是否完整。</p>`).join('')}</body></html>`])),
 ...extra};
}
