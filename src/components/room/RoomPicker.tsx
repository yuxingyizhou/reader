'use client';
import { useState } from 'react';
import { ArrowUpRight, Plus } from 'lucide-react';
import type { Room } from '@/lib/types';
import { ThemePicker } from './immortals/Theme';
import RoomPoster from './RoomPoster';
export default function RoomPicker({
  choose,
  gardens = {},
  rooms,
  mine,
  soloRoomId,
  busy,
  loading,
  onEnter,
  onCreate,
  onResize,
  onInvite,
}: {
  choose: (capacity: number, active: boolean) => void;
  gardens?: Record<number, boolean>;
  rooms: Room[];
  mine: Room[];
  soloRoomId?: string;
  busy: boolean;
  loading: boolean;
  onEnter: (id: string) => void;
  onCreate: (n: number) => void;
  onResize: (room: Room, n: number) => void;
  onInvite: () => void;
}) {
  const [newCapacity, setNewCapacity] = useState(2);
  const own = mine[0],
    publicRooms = rooms.filter((r) => r.id !== own?.id);
  const picker = (capacity: number) => (
    <ThemePicker compact capacity={capacity} active={!!gardens[capacity]} choose={choose} />
  );
  const card = (room: Room, personal = false) => (
    <article className="lobby-room-card" key={room.id}>
      <button
        type="button"
        className="lobby-room-link"
        aria-label={'查看书房 ' + room.name}
        disabled={busy || loading}
        onClick={() => onEnter(room.id)}
      >
        <RoomPoster garden={gardens[room.capacity]} capacity={room.capacity} className="room-miniature" />
        <span className="lobby-room-meta">
          <h3>{room.name}</h3>
          <span className="lobby-occupancy" aria-label={`${room.occupied} / ${room.capacity} 人`}>
            <span aria-hidden="true">
              {Array.from({ length: room.capacity }, (_, i) => (
                <i key={i} className={i < room.occupied ? 'occupied' : ''} />
              ))}
            </span>
            {room.occupied} / {room.capacity}
          </span>
          <ArrowUpRight size={18} aria-hidden="true" />
        </span>
      </button>
      {picker(room.capacity)}
      {personal && (
        <details className="lobby-room-options">
          <summary>调整房型</summary>
          <button disabled={busy || room.capacity === 2} onClick={() => onResize(room, 2)}>
            双人书房
          </button>
          <button disabled={busy || room.capacity === 6} onClick={() => onResize(room, 6)}>
            六人阅读客厅
          </button>
        </details>
      )}
    </article>
  );
  return (
    <section className="room-lobby" aria-label="房间大厅">
      <header>
        <h1>今晚，想在哪里读？</h1>
        <button className="button secondary" onClick={onInvite}>
          邀请链接
        </button>
      </header>
      <div className="lobby-grid">
        <article className="lobby-room-card lobby-solo">
          <button
            className="lobby-room-link"
            type="button"
            aria-label="查看我的书房"
            disabled={!soloRoomId || busy || loading}
            onClick={() => soloRoomId && onEnter(soloRoomId)}
          >
            <RoomPoster garden={gardens[1]} capacity={1} className="room-miniature" />
            <span className="lobby-room-meta">
              <h3>我的书房</h3>
              <span className="lobby-occupancy">单人</span>
              <ArrowUpRight size={18} aria-hidden="true" />
            </span>
          </button>
          {picker(1)}
        </article>
        {own ? (
          card(own, true)
        ) : (
          <article className="lobby-room-card">
            <button
              type="button"
              className="lobby-room-link"
              disabled={busy || loading}
              onClick={() => onCreate(newCapacity)}
            >
              <RoomPoster garden={gardens[newCapacity]} capacity={newCapacity} className="room-miniature" />
              <span className="lobby-room-meta">
                <h3>创建书房</h3>
                <span className="lobby-occupancy">{newCapacity === 2 ? '双人' : '六人'}</span>
                <Plus size={18} aria-hidden="true" />
              </span>
            </button>
            {picker(newCapacity)}
            <select
              className="lobby-room-options"
              aria-label="创建房型"
              value={newCapacity}
              onChange={(e) => setNewCapacity(Number(e.target.value))}
            >
              <option value={2}>双人书房</option>
              <option value={6}>六人客厅</option>
            </select>
          </article>
        )}
        <div className="lobby-open" role="group" aria-label="开放的书房">
          {publicRooms.map((room) => card(room))}
        </div>
      </div>
      {loading && <p role="status">正在更新书房…</p>}
      {!loading && !publicRooms.length && <p className="empty-copy">暂无开放的书房。</p>}
    </section>
  );
}
