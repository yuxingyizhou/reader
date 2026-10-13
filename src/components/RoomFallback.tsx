'use client';
import type { CSSProperties } from 'react';
import type { Avatar, Seat } from '../lib/types';
import './scene.css';

export type RoomSceneProps = {
  seats: Seat[];
  capacity: number;
  onSeat: (seatNo: number) => void;
  lowPower: boolean;
  avatar: Avatar;
  currentUserId?: string;
  currentUserBookTint?: string;
};

export const readingStatus = { reading: '正在阅读', resting: '稍作休息', prompt: '等待回来' };

export function SeatButton({ seatNo, seat, onSeat, currentUserId, style, fallback = false, bookTint }: {
  seatNo: number;
  seat?: Seat;
  onSeat: (seatNo: number) => void;
  currentUserId?: string;
  style?: CSSProperties;
  fallback?: boolean;
  bookTint?: string;
}) {
  const isCurrent = !!seat && seat.userId === currentUserId;
  const status = seat ? readingStatus[seat.state] : '空位';
  return (
    <button
      type="button"
      className={`mekuru-seat ${fallback ? 'mekuru-seat-card' : 'mekuru-seat-label'}`}
      disabled={!!seat}
      data-seat-number={seatNo}
      data-occupied={!!seat}
      data-current-reader={isCurrent}
      aria-label={`座位 ${seatNo}，${seat ? `${seat.nickname}，${status}` : '空位，点击入座'}`}
      title={seat ? `${seat.nickname} · ${status}${isCurrent ? ' · 你的座位' : ''}` : `在 ${seatNo} 号座位坐下`}
      style={style}
      onClick={() => onSeat(seatNo)}
    >
      {fallback && <span className="mekuru-fallback-chair" aria-hidden="true">
        {seat && <svg viewBox="0 0 80 72" className="mekuru-fallback-reader">
          <path d="M18 30 12 5 31 17M48 17 67 5 62 30" fill={seat.avatar === 'fox' ? '#cd8158' : '#8c6757'} stroke="#775646" strokeWidth="2" strokeLinejoin="round" />
          <ellipse cx="40" cy="32" rx="27" ry="24" fill={seat.avatar === 'fox' ? '#dc986b' : '#a7856b'} />
          <ellipse cx="40" cy="45" rx="17" ry="10" fill="#f7e7ce" />
          <path d="m27 34 5 2m16 0 5-2" stroke="#574638" strokeWidth="3" strokeLinecap="round" />
          <ellipse cx="40" cy="42" rx="3" ry="2" fill="#574638" />
          <path d="m15 51 25 5 25-5v15l-25 4-25-4z" fill="#fbf5e7" stroke={bookTint || '#71816b'} strokeWidth="2" />
          <path d="M40 56v13" stroke="#c9b49c" />
        </svg>}
      </span>}
      <span className="mekuru-seat-dot" aria-hidden="true" />
      <span className="mekuru-seat-name">{seat ? seat.nickname : String(seatNo).padStart(2, '0')}</span>
      <span className="mekuru-seat-status">{isCurrent ? '你的座位' : seat ? status : '点击入座'}</span>
    </button>
  );
}

export default function RoomFallback({ seats, capacity, onSeat, currentUserId, currentUserBookTint }: RoomSceneProps) {
  return <div className={`mekuru-room-fallback ${capacity === 1 ? 'mekuru-room-solo' : capacity === 2 ? 'mekuru-room-duo' : capacity === 6 ? 'mekuru-room-group' : ''}`} data-testid="room-fallback">
    <div className="mekuru-fallback-viewport">
    <svg className="mekuru-fallback-decoration" viewBox="0 0 900 600" aria-hidden="true">
      <defs>
        <linearGradient id="mekuru-fallback-sunset" x2="0" y2="1"><stop stopColor="#dca59d" /><stop offset="1" stopColor="#f9dca6" /></linearGradient>
        <pattern id="mekuru-fallback-planks" width="75" height="18" patternUnits="userSpaceOnUse" patternTransform="skewX(-24)"><rect width="75" height="18" fill="#ba8d63" /><path d="M0 0h75M0 0v18M12 6h42M29 13h36" stroke="#ad7d55" strokeWidth="1" opacity=".5" /></pattern>
      </defs>
      <path d="M90 215 420 80 815 228v220L460 570 90 425Z" fill="#e4ceb0" />
      <path d="m90 215 330-135v215L90 425Z" fill="#e9dbc4" />
      <path d="m420 80 395 148v220L420 295Z" fill="#f1e4cf" />
      <path d="m90 425 330-130 395 153-355 122Z" fill="url(#mekuru-fallback-planks)" />
      <path d="m90 425 370 145 355-122v12L460 585 90 438Z" fill="#9c7452" />
      <ellipse cx="462" cy="448" rx="245" ry="92" fill="#dbbe91" />
      <ellipse cx="462" cy="448" rx="230" ry="83" fill="none" stroke="#ead0a5" strokeWidth="3" />
      <path d="m575 181 157 57v130l-157-57Z" fill="url(#mekuru-fallback-sunset)" stroke="#8c735a" strokeWidth="9" />
      <path d="m653 210 0 130m-78-91 157 57" stroke="#8c735a" strokeWidth="5" />
      <circle cx="693" cy="273" r="20" fill="#fff2c4" opacity=".9" />
      <path d="m145 237 145-60v177l-145 58Z" fill="#9a7355" />
      {[0, 1, 2].map(row => <g key={row} transform={`translate(0 ${row * 45})`}>
        <path d="m145 275 145-60v7l-145 59Z" fill="#77543d" />
        {[0, 1, 2, 3, 4, 5, 6].map(n => <path key={n} d={`m${154 + n * 18} ${263 - n * 7.5} 11-5v-30l-11 4Z`} fill={['#688477', '#b7795f', '#dbc79a', '#8c9a9b'][n % 4]} />)}
      </g>)}
      <path d="M764 424v-56" stroke="#617756" strokeWidth="7" />
      <path d="M764 386q-54-8-32-42 41 0 32 42m0 3q46-22 31-48-35 5-31 48m0-20q-29-17-20-42 35 5 20 42" fill="#81936b" />
      <path d="m737 418 53 0-9 40-35-1Z" fill="#bc7b58" />
    </svg>
    <div className="mekuru-fallback-seats" role="group" aria-label="阅读座位">
      {Array.from({ length: capacity }, (_, i) => {
        const seat = seats.find(s => s.seatNo === i + 1);
        return <SeatButton key={i + 1} fallback seatNo={i + 1} seat={seat} onSeat={onSeat} currentUserId={currentUserId} bookTint={seat?.userId === currentUserId ? currentUserBookTint : undefined} />;
      })}
    </div>
    </div>
    <p className="mekuru-fallback-note">静静坐下，翻开手边的书。<span>简约书房 · 每个座位都可以使用</span></p>
  </div>;
}
