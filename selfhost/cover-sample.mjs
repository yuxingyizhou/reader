import {digest} from './files.mjs'
export function withCover(sample){
 const entry=sample.tables.shelf_entries[0]
 const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')
 const key='covers/'+entry.id+'/'+digest(bytes)
 return {...sample,cover:bytes.toString('base64'),coverHash:digest(bytes),
  tables:{...sample.tables,book_covers:[{
   entry_id:entry.id,source_json:'{}',resolved_source:null,state:'ready',generation:1,
   object_key:key,mime:'image/png',bytes:bytes.length,attempts:0,retry_at:0,
   updated_at:entry.added_at,saved_at:entry.added_at,last_error:null,epub_embedded:1
  }]}}
}
