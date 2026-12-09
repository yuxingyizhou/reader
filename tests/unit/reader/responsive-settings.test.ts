import {describe,it,expect} from 'vitest';
import {defaultReaderSettings} from '../../../src/lib/reader/types';
import {resolveReaderPageSettings} from '../../../src/lib/reader/responsive-settings';

describe('responsive reader page layout',()=>{
 it('always uses a single simulated page on phone widths without changing saved preferences',()=>{
  const saved={...defaultReaderSettings,pageMode:'double' as const};
  const resolved=resolveReaderPageSettings(saved,{mobile:true,tablet:false,portrait:true});
  expect(resolved.pageMode).toBe('single');
  expect(saved.pageMode).toBe('double');
  expect(resolved.animation).toBe(true);
 });
 it('preserves desktop layout preferences',()=>{
  const saved={...defaultReaderSettings,pageMode:'double' as const};
  expect(resolveReaderPageSettings(saved,{mobile:false,tablet:false,portrait:false})).toBe(saved);
 });
 it('keeps the existing tablet orientation and explicit override behavior',()=>{
  expect(resolveReaderPageSettings({...defaultReaderSettings,tabletPageMode:'auto'},{mobile:false,tablet:true,portrait:true}).pageMode).toBe('single');
  expect(resolveReaderPageSettings({...defaultReaderSettings,tabletPageMode:'auto'},{mobile:false,tablet:true,portrait:false}).pageMode).toBe('double');
  expect(resolveReaderPageSettings({...defaultReaderSettings,tabletPageMode:'single'},{mobile:false,tablet:true,portrait:false}).pageMode).toBe('single');
 });
});
