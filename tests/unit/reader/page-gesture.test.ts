import {describe,it,expect} from 'vitest';
import {horizontalSwipeDirection} from '../../../src/lib/reader/page-gesture';

describe('single-page touch gestures',()=>{
 it('turns forward and backward on a decisive horizontal swipe',()=>{
  expect(horizontalSwipeDirection(-90,8)).toBe(1);
  expect(horizontalSwipeDirection(90,8)).toBe(-1);
 });
 it('does not turn on taps, short drags or vertical scrolling',()=>{
  expect(horizontalSwipeDirection(-20,0)).toBeNull();
  expect(horizontalSwipeDirection(-47,0)).toBeNull();
  expect(horizontalSwipeDirection(-80,100)).toBeNull();
  expect(horizontalSwipeDirection(0,120)).toBeNull();
 });
 it('rejects non-finite pointer deltas',()=>{
  expect(horizontalSwipeDirection(Number.NaN,0)).toBeNull();
 });
});
