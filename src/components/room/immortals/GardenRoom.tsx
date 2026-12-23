'use client';
import { useEffect, useRef, useState } from 'react';
import { type RoomSceneProps } from '../RoomFallback';
import RoomPoster from '../RoomPoster';
import { mount } from './view';
import { names } from './names';

export default function GardenRoom({
  capacity,
  lowPower = false,
  seats,
  onSeat,
}: Partial<RoomSceneProps> & { capacity: number }) {
  const host = useRef<HTMLDivElement>(null);
  const activeViewer = useRef<ReturnType<typeof mount> | null>(null);
  const move = useRef(onSeat);
  useEffect(() => {
    move.current = onSeat;
  }, [onSeat]);
  const interactive = !!onSeat && capacity > 1;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = host.current;
    if (!el || failed) return;
    const lost = () => setFailed(true);
    try {
      const viewer = mount(
        el,
        capacity,
        lowPower,
        interactive ? (no: number) => move.current?.(no) : undefined,
      );
      activeViewer.current = viewer;
      const canvas = viewer.renderer.domElement;
      canvas.addEventListener('webglcontextlost', lost);
      return () => {
        activeViewer.current = null;
        canvas.removeEventListener('webglcontextlost', lost);
        viewer.dispose();
      };
    } catch {
      el.replaceChildren();
      lost();
    }
  }, [capacity, lowPower, interactive, failed]);
  useEffect(() => {
    activeViewer.current?.syncSeats(seats ?? []);
  }, [seats, capacity, lowPower, interactive, failed]);
  return (
    <div
      ref={host}
      style={{ minHeight: 0, height: '100%', overflow: 'hidden', borderRadius: 16 }}
      role={interactive ? 'group' : 'img'}
      aria-label={names[capacity as keyof typeof names] + '，拖动旋转，滚轮或双指缩放'}
    >
      {failed && <RoomPoster garden capacity={capacity} loading="eager" />}
    </div>
  );
}
