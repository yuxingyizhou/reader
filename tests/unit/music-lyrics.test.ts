import {expect,it} from 'vitest';
import {lyricLines,currentLyric} from '../../src/lib/music/lyrics';

it('follows repeated LRC timestamps, fractions, offset and reverse seeks',()=>{
 const lines=lyricLines('[offset:100]\n[00:03.25][00:01.5]甲\n[00:02.100]乙');
 expect(lines.map(l=>l.ms)).toEqual([1400,2000,3150]);
 expect(currentLyric(lines,1)).toBeUndefined();
 expect(currentLyric(lines,3.15)?.text).toBe('甲');
 expect(currentLyric(lines,2)?.text).toBe('乙');
});
it('hides empty, untimed and instrumental tracks',()=>{
 for(const input of [null,'','untimed','[00:00]作曲者\n[00:01]纯音乐，请欣赏']){
  expect(lyricLines(input)).toEqual([]);
 }
});
