import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import RoomFallback from '../src/components/RoomFallback';
import type { Seat } from '../src/lib/types';

const occupied: Seat = { seatNo: 2, userId: 'reader-a', nickname: '小林', avatar: 'bear', state: 'resting', leaseUntil: '2099-01-01T00:00:00Z' };

describe('the accessible reading room', () => {
  it('keeps every real seat available without inventing readers when WebGL is unavailable', () => {
    const html = renderToStaticMarkup(createElement(RoomFallback, { seats: [], capacity: 10, onSeat: () => {}, lowPower: false, avatar: 'fox' }));
    expect((html.match(/data-seat-number=/g) || [])).toHaveLength(10);
    expect(html).toContain('座位 1，空位，点击入座');
    expect(html).toContain('座位 10，空位，点击入座');
    expect(html).not.toContain('data-occupied="true"');
  });

  it('shows server occupancy and resting state, and prevents taking an occupied chair', () => {
    const html = renderToStaticMarkup(createElement(RoomFallback, { seats: [occupied], capacity: 3, onSeat: () => {}, lowPower: true, avatar: 'fox' }));
    expect(html).toContain('小林');
    expect(html).toContain('稍作休息');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-seat-number="2"[^>]*data-occupied="true"/);
    expect(html).toContain('座位 2，小林，稍作休息');
  });

  it('marks the current reader from their user ID rather than avatar choice', () => {
    const html = renderToStaticMarkup(createElement(RoomFallback, { seats: [occupied], capacity: 3, onSeat: () => {}, lowPower: false, avatar: 'fox', currentUserId: 'reader-a' }));
    expect(html).toContain('data-current-reader="true"');
    expect(html).not.toContain('你的座位');
    const current = html.match(/<button[^>]*data-current-reader="true"[\s\S]*?<\/button>/)?.[0];
    expect(current).toBeDefined();
    expect(current).not.toContain('mekuru-seat-status');
  });
});
