'use client';
import { useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react';
import {
  dockPoint,
  dockRatio,
  readDockPosition,
  type DockBounds,
  type DockRatio,
} from '@/lib/music/dock-position';
const key = 'reader-music-dock-position';
export function useDraggableDock() {
  const ref = useRef<HTMLElement>(null),
    handle = useRef<HTMLButtonElement>(null),
    current = useRef<DockRatio | null>(null);
  const [position, setPosition] = useState<DockRatio | null>(null),
    [dragging, setDragging] = useState(false),
    [bounds, setBounds] = useState<DockBounds>({ width: 0, height: 0, dockWidth: 0, dockHeight: 0 });
  const suppressClick = useRef(false);
  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    left: number;
    top: number;
    initial: DockRatio | null;
    moved: boolean;
  } | null>(null);
  const dimensions = (): DockBounds => ({
    width: innerWidth,
    height: innerHeight,
    dockWidth: ref.current?.offsetWidth || 0,
    dockHeight: ref.current?.offsetHeight || 0,
  });
  function update(next: DockRatio | null, persist = false) {
    current.current = next;
    setPosition(next);
    if (persist)
      try {
        if (next) localStorage.setItem(key, JSON.stringify(next));
        else localStorage.removeItem(key);
      } catch {
        /* Position remains usable without storage. */
      }
  }
  useEffect(() => {
    try {
      update(readDockPosition(localStorage.getItem(key)));
    } catch {
      /* Start at the default corner. */
    }
    const measure = () => setBounds(dimensions());
    measure();
    window.addEventListener('resize', measure);
    const observer = new ResizeObserver(measure);
    if (ref.current) observer.observe(ref.current);
    return () => {
      window.removeEventListener('resize', measure);
      observer.disconnect();
    };
  }, []);
  function reset() {
    update(null, true);
    handle.current?.focus();
  }
  function down(event: PointerEvent<HTMLElement>) {
    suppressClick.current = false;
    if (event.button !== 0 || gesture.current) return;
    const button = (event.target as Element).closest('button');
    if (button && !button.matches('.music-open,.music-drag-handle')) return;
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    event.preventDefault();
    button?.focus({ preventScroll: true });
    gesture.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: rect.left,
      top: rect.top,
      initial: current.current,
      moved: false,
    };
    (button || event.currentTarget).setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x,
      dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    suppressClick.current = true;
    setDragging(true);
    update(dockRatio(drag.left + dx, drag.top + dy, dimensions()));
    event.preventDefault();
  }
  function end(event: PointerEvent<HTMLElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    gesture.current = null;
    setDragging(false);
    if (drag.moved) update(current.current, true);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function cancel(event: PointerEvent<HTMLElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    gesture.current = null;
    setDragging(false);
    update(drag.initial);
  }
  function keyboard(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Home') {
      event.preventDefault();
      reset();
      return;
    }
    const direction = (
      { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<
        string,
        number[]
      >
    )[event.key];
    if (!direction) return;
    event.preventDefault();
    const rect = ref.current?.getBoundingClientRect();
    if (rect) {
      const step = event.shiftKey ? 40 : 12;
      update(dockRatio(rect.left + direction[0] * step, rect.top + direction[1] * step, dimensions()), true);
    }
  }
  const point = position && bounds.width ? dockPoint(position, bounds) : null;
  return {
    ref,
    handle,
    dragging,
    moved: position !== null,
    reset,
    style: point ? { left: point.x, top: point.y, right: 'auto', bottom: 'auto' } : undefined,
    handleProps: { onKeyDown: keyboard, onDoubleClick: reset },
    dragProps: {
      onClickCapture: (e: import('react').MouseEvent) => {
        if (suppressClick.current && e.detail) {
          e.preventDefault();
          e.stopPropagation();
          suppressClick.current = false;
        }
      },
      onPointerDown: down,
      onPointerMove: move,
      onPointerUp: end,
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
    },
  };
}
