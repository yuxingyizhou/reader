import {describe,it,expect} from 'vitest';
import {normalizeReaderSettings} from '../../../src/lib/reader/local-store';
describe('independent tablet page preferences',()=>{
 it('keeps a tablet override without replacing the desktop layout',()=>{
  const value=normalizeReaderSettings({pageMode:'single',tabletPageMode:'double'});
  expect(value.pageMode).toBe('single');expect(value.tabletPageMode).toBe('double');
 });
 it('retains automatic orientation when explicitly saved',()=>{
  expect(normalizeReaderSettings({tabletPageMode:'auto'}).tabletPageMode).toBe('auto');
 });
 it('leaves legacy desktop preferences intact and rejects malformed tablet values',()=>{
  expect(normalizeReaderSettings({pageMode:'double'})).not.toHaveProperty('tabletPageMode');
  expect(normalizeReaderSettings({tabletPageMode:'malformed'} as never)).not.toHaveProperty('tabletPageMode');
 });
});
