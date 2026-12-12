import {source} from './schema-source.mjs'
import {betterAuth} from 'better-auth'
import {authOptions} from '../src/server/cloudflare/auth/auth-options.ts'
import {zipSync,strToU8} from 'fflate'
import {mkdirSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {digest} from './files.mjs'
import assert from 'node:assert/strict'
const db=source(),origin='http://localhost:17840'
const auth=betterAuth(authOptions(db,origin,randomUUID()+randomUUID()))
const password=randomUUID()
const logins=[]
for(const name of ['one','two']){
 const email=name+'@example.test'
 const {user}=await auth.api.createUser({body:{name,email,password,role:'user'}})
 const session=await auth.api.signInEmail({body:{email,password}})
 assert.equal(session.user.id,user.id)
 logins.push({id:user.id,email,password})
}
const owner=logins[0].id,book=randomUUID(),upload=randomUUID(),now=Date.now()
const metadata={title:'星河试读',author:'测试作者',isbn:null,coverUrl:null,intro:null,sourceUrl:null}
const epub=zipSync({
 mimetype:strToU8('application/epub+zip'),
 'META-INF/container.xml':strToU8('<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
 'book.opf':strToU8('<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:uuid:'+book+'</dc:identifier><dc:title>星河试读</dc:title><dc:language>zh</dc:language><dc:creator>测试作者</dc:creator><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest><item id="a" href="text.xhtml" media-type="application/xhtml+xml"/><item id="b" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>'),
 'nav.xhtml':strToU8('<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目录</title></head><body><nav epub:type="toc"><ol><li><a href="text.xhtml">第一章</a></li></ol></nav></body></html>'),
 'text.xhtml':strToU8('<html xmlns="http://www.w3.org/1999/xhtml"><head><title>试读</title></head><body><p>迁移后仍能读到星河。</p></body></html>')
},{level:0})
const hash=digest(epub),key='epub/'+upload+'.epub'
db.prepare('insert into books values(?,?,?,?,?)').run(book,metadata.title,metadata.author,book,now)
db.prepare('insert into private_books values(?,?)').run(book,owner)
db.prepare('insert into shelf_entries(id,user_id,book_id,metadata,identity_key,status,source,added_at) values(?,?,?,?,?,?,?,?)').run(randomUUID(),owner,book,JSON.stringify(metadata),book,'reading','file',now)
db.prepare('insert into reader_uploads values(?,?,?,?,?,?,?,?,?,?)').run(upload,book,owner,key,'星河.epub',epub.length,hash,'ready',now,now)
const point={cfi:'epubcfi(/6/2[a]!/4/2/1:3)',sectionHref:'text.xhtml',sectionLabel:'第一章',progress:0.42}
db.prepare('insert into reader_progress values(?,?,?,?,?,?,?,?)').run(owner,book,hash,JSON.stringify(point),3,5,now,randomUUID())
const {progress,...anchor}=point
for(const [table,value] of [['reader_bookmarks',{...anchor,excerpt:'星河'}],['reader_annotations',{cfi:point.cfi,sectionHref:'text.xhtml',sectionIndex:0,quote:'星河',prefix:'读到',suffix:'。',mark:'highlight',color:'green',note:'迁移笔记'}]]){
 db.prepare('insert into '+table+' values(?,?,?,?,?,?,?,?,?)').run(owner,book,hash,randomUUID(),JSON.stringify(value),1,now,now,0)
}
const tables={}
for(const t of ['user','account','books','private_books','shelf_entries','reader_uploads','reader_progress','reader_annotations','reader_bookmarks'])tables[t]=db.prepare('select * from '+t).all()
mkdirSync('selfhost/sample',{recursive:true})
writeFileSync('selfhost/sample/test.json',JSON.stringify({tables,logins,object:Buffer.from(epub).toString('base64')}),{flag:'wx',mode:0o600})
console.log('SQLite: both accounts authenticated. Fixture created.')
