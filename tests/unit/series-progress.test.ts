import {afterEach,expect,it,vi} from 'vitest';
import {ApiError} from '../../src/lib/auth-client';
import {seriesApi} from '../../src/lib/series/api';
import {seriesProgressWriter} from '../../src/lib/series/progress';

afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});
const initial={revision:1,complete:false,position:0};
it('retries the latest audio position after a gateway failure independently of PDF progress',async()=>{
 vi.useFakeTimers();
 const send=vi.spyOn(seriesApi,'progress').mockRejectedValueOnce(new SyntaxError('Bad Gateway'))
  .mockImplementation(async(_chapter,_kind,value)=>({...value,revision:value.revision+1}));
 const failed=vi.fn(),saved=vi.fn();
 const audio=seriesProgressWriter('lesson','audio',initial,failed,saved);
 audio.update(3,false,true);
 await vi.advanceTimersByTimeAsync(10);
 audio.update(5,false);
 seriesProgressWriter('lesson','pdf',initial,failed).update(2,false,true);
 await vi.advanceTimersByTimeAsync(1100);
 expect(send).toHaveBeenCalledTimes(3);
 expect(send).toHaveBeenLastCalledWith('lesson','audio',{...initial,position:5});
 expect(saved).toHaveBeenCalledOnce();
 expect(failed).not.toHaveBeenCalled();
});
it('never retries over a newer revision',async()=>{
 vi.useFakeTimers();
 const send=vi.spyOn(seriesApi,'progress').mockRejectedValue(new ApiError('REVISION_CONFLICT'));
 const failed=vi.fn();
 const audio=seriesProgressWriter('lesson','audio',initial,failed);
 audio.update(10,false,true);
 await vi.advanceTimersByTimeAsync(20000);
 expect(audio.hasConflict).toBe(true);
 expect(send).toHaveBeenCalledOnce();
 expect(failed).toHaveBeenCalledOnce();
});
