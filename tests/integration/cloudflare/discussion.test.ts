import {expect,it} from 'vitest';
import {validateRpc} from '../../../src/server/cloudflare/rpc-contracts';

it.each(['discussion_list','publish_summary','edit_summary','delete_summary'])('rejects retired RPC %s',method=>{
 expect(()=>validateRpc({method,args:{}})).toThrow('UNKNOWN_METHOD');
});
