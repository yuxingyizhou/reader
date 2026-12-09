import {expect,it} from 'vitest';
import {splitShanghai,confirmedWindow} from '../../../src/server/cloudflare/clock';
it('caps confirmed intervals and never fills a lease gap',()=>{
 expect(confirmedWindow(0,45000,30000,'reading')).toEqual({start:10000,end:30000,seconds:20});
 expect(confirmedWindow(0,45000,46000,'reading')).toBeNull();
 expect(confirmedWindow(0,45000,15000,'resting')).toBeNull();
});
it('splits confirmed seconds at the Shanghai midnight boundary',()=>{
 expect(splitShanghai(Date.parse('2026-10-11T15:59:55Z'),Date.parse('2026-10-11T16:00:05Z'))).toEqual([{day:'2026-10-11',seconds:5},{day:'2026-10-12',seconds:5}]);
});
