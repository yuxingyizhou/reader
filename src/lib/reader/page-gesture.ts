/** A horizontal swipe turns one page; vertical movement remains native scrolling. */
export function horizontalSwipeDirection(deltaX:number,deltaY:number,threshold=48):-1|1|null{
 if(!Number.isFinite(deltaX)||!Number.isFinite(deltaY)||Math.abs(deltaX)<threshold||Math.abs(deltaX)<Math.abs(deltaY)*1.25)return null;
 return deltaX<0?1:-1;
}
