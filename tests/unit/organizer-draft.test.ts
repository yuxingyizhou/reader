import {expect,it,vi} from 'vitest';
import {organizerChat,organizerChoice} from '../../src/server/cloudflare/library/organizer/book-organizer-provider';

const proposed={categoryId:null,tagIds:[],intro:'依据核实的资料整理。'.repeat(16),evidenceIds:['source_1']};
const parse=(patch:object)=>organizerChoice(JSON.stringify({...proposed,...patch}),[],['source_1']);

it('requires supplied evidence and drops drafts marked for review',()=>{
 expect(parse({})).toMatchObject(proposed);
 expect(parse({needsReview:true})).toEqual({categoryId:null,tagIds:[]});
 for(const evidenceIds of [[],['fake'],['source_1','source_1']])expect(()=>parse({evidenceIds})).toThrow('ORGANIZER_OUTPUT');
 expect(()=>parse({intro:'文'.repeat(301)})).toThrow('ORGANIZER_OUTPUT');
 expect(()=>organizerChoice('{',[])).toThrow('ORGANIZER_OUTPUT');
});

it('does not retry timeouts or leak provider errors',async()=>{
 const fetcher=vi.fn(async()=>{throw new DOMException('private upstream data','TimeoutError');});
 await expect(organizerChat('https://api.deepseek.com/chat/completions','fixture','deepseek-flash',[],fetcher)).rejects.toThrow(/^ORGANIZER_UPSTREAM$/);
 expect(fetcher).toHaveBeenCalledTimes(1);
});
