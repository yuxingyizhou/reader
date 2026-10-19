import {expect,it} from 'vitest';
import {readerInputCounts} from '../../src/lib/reader/reader-activity';
it('counts only trusted, deliberate reading inputs',()=>{expect(readerInputCounts({type:'pointerdown',isTrusted:true})).toBe(true);expect(readerInputCounts({type:'keydown',isTrusted:true})).toBe(true);for(const type of ['pointermove','scroll','relocated','resize','load'])expect(readerInputCounts({type,isTrusted:true})).toBe(false);expect(readerInputCounts({type:'pointerdown',isTrusted:false})).toBe(false);});
