import {describe,it,expect} from 'vitest';
import {dockPoint,dockRatio,readDockPosition} from '../../src/lib/music/dock-position';
describe('music dock placement',()=>{
 const box={width:1440,height:900,dockWidth:240,dockHeight:72};
 it('clamps a drag to reachable viewport edges and retains position across resize',()=>{
  expect(dockRatio(-99,2000,box)).toEqual({x:0,y:1});
  expect(dockPoint({x:0,y:1},box)).toEqual({x:12,y:816});
  expect(dockPoint({x:1,y:1},{...box,width:800,height:1120})).toEqual({x:548,y:1036});
 });
 it('handles a narrow viewport and rejects corrupt stored positions',()=>{
  expect(dockPoint({x:1,y:1},{width:100,height:60,dockWidth:130,dockHeight:80})).toEqual({x:0,y:0});
  for(const value of ['bad','null','{}','{"x":-1,"y":2}','{"x":"1","y":0}'])expect(readDockPosition(value)).toBeNull();
  expect(readDockPosition('{"x":0.2,"y":0.7}')).toEqual({x:.2,y:.7});
 });
});
