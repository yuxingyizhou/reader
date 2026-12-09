import {expect,it} from 'vitest';
import {readerInputCounts} from '../../../src/lib/reader/reader-activity';
it('counts only trusted, deliberate reading inputs',()=>{for(const type of ['pointerdown','keydown','wheel'])expect(readerInputCounts({type,isTrusted:true})).toBe(true);for(const type of ['pointermove','scroll','relocated','resize','load'])expect(readerInputCounts({type,isTrusted:true})).toBe(false);for(const type of ['pointerdown','wheel'])expect(readerInputCounts({type,isTrusted:false})).toBe(false);});
