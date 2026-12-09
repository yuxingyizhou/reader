import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
import {executeBooks} from '../../../src/server/cloudflare/catalog/books';
import type {Actor,ApiRequest} from '../../../src/server/cloudflare/protocol';
const actor:Actor={userId:'discussion-user',sessionId:'session',role:'user',isAnonymous:true};
let h:Awaited<ReturnType<typeof createHarness>>,book:any,posts:any[]=[];
const run=(method:ApiRequest['method'],args:Record<string,unknown>={},who=actor)=>executeBooks(h.db,who,{method,args},1000) as Promise<any>;
const publish=(kind='summary',body='正文',excerpt='手写简介',request=crypto.randomUUID())=>run('publish_summary',{p_book_id:book.id,p_kind:kind,p_body:body,p_excerpt:excerpt,p_request_id:request});
beforeAll(async()=>{h=await createHarness();book=await run('add_book',{p_title:'测试书籍',p_author:'作者'});});afterAll(async()=>{await h?.dispose();});
it('keeps a unique random identity within each book, distinct across books',async()=>{
 const a=await run('discussion_list',{p_book_id:book.id});expect((await run('discussion_list',{p_book_id:book.id})).identity).toEqual(a.identity);
 const other=await run('add_book',{p_title:'另一书籍',p_author:'作者'}),b=await run('discussion_list',{p_book_id:other.id});expect(b.identity.id).not.toBe(a.identity.id);expect(b.identity.alias).not.toBe(a.identity.alias);
});
it('enforces 6000 body/200 excerpt and three summaries plus one reflection',async()=>{
 await expect(publish('reflection')).rejects.toThrow('REFLECTION_NOT_READY');
 await expect(publish('summary','文'.repeat(6001))).rejects.toThrow('INVALID_INPUT');await expect(publish('summary','正文','字'.repeat(201))).rejects.toThrow('INVALID_EXCERPT');
 for(let i=0;i<3;i++)posts.push(await publish('summary','文'.repeat(i===0?6000:10),'简介'));
 await expect(publish()).rejects.toThrow('SUMMARY_LIMIT');posts.push(await publish('reflection'));await expect(publish('reflection')).rejects.toThrow('SUMMARY_LIMIT');
 const publicList=await run('discussion_list',{p_book_id:book.id},{...actor,userId:'another-user'});
 expect(publicList.posts).toHaveLength(4);expect(JSON.stringify(publicList.posts)).not.toContain(actor.userId);expect(JSON.stringify(publicList.posts)).not.toContain('session');
});
it('withdrawal and deletion release slots, replay never resurrects deleted text',async()=>{
 await run('edit_summary',{p_post_id:posts[0].id,p_body:posts[0].body,p_excerpt:posts[0].excerpt,p_withdraw:true});expect((await run('discussion_list',{p_book_id:book.id})).usage.summaries).toBe(2);
 const id=crypto.randomUUID(),replacement=await publish('summary','替代总结','简介',id);await run('delete_summary',{p_post_id:replacement.id});
 await expect(publish('summary','替代总结','简介',id)).rejects.toThrow('POST_DELETED');
 await publish();await expect(run('edit_summary',{p_post_id:posts[0].id,p_body:posts[0].body,p_excerpt:posts[0].excerpt,p_withdraw:false})).rejects.toThrow('SUMMARY_LIMIT');
 await expect(run('delete_summary',{p_post_id:posts[1].id},{...actor,userId:'foreign'})).rejects.toThrow('FORBIDDEN');
});
