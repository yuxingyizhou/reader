import {GardenRoom,ThemePicker,type useRoomTheme} from './immortals/Theme';
import Link from 'next/link';
import {ArrowLeft,BookOpen,Music2,RefreshCw,UsersRound} from 'lucide-react';
import type {Book,Room} from '@/lib/types';
import BookPicker from '../bookshelf/BookPicker';
import dynamic from 'next/dynamic';

const Sunroom=dynamic(()=>import('./RoomScene'),{ssr:false});
const emptySeats:never[]=[];
const noop=()=>{};

type Props={theme?:ReturnType<typeof useRoomTheme>;lowPower?:boolean;room:Room;ready:boolean;loading:boolean;error:string;busy:boolean;selectionKey:string;activeReading:boolean;selectedBook:Book|null;onChoose:(book:Book)=>Promise<unknown>;onBack:()=>void;onRefresh:()=>void;onSwitch:()=>void;onClearBook:()=>void;onMusic:()=>void};
export default function RoomEntry({theme,lowPower,room,ready,loading,error,busy,selectionKey,activeReading,selectedBook,onChoose,onBack,onRefresh,onSwitch,onClearBook,onMusic}:Props){
 const full=room.occupied>=room.capacity,blocked=busy||loading||full;
 return <main className="room-preview room-entry">
  <header className="room-entry-heading">
   <button type="button" className="quiet-link" disabled={busy} onClick={onBack}><ArrowLeft size={17}/>房间大厅</button>
   <div><h1>{room.name}</h1><span className="room-entry-state">{loading?'正在读取房间…':error?'暂时无法读取':<><UsersRound size={15}/>{room.occupied} / {room.capacity} 人 · 尚未入座</>}</span></div>
   <div className="room-entry-tools">
    <button type="button" className="room-entry-refresh" aria-label="打开音乐面板" title="音乐" onClick={onMusic}><Music2 size={18}/></button>
    <button type="button" className="room-entry-refresh" aria-label="刷新书房" disabled={busy||loading} onClick={onRefresh}><RefreshCw size={18}/></button>
   </div>
  </header>
  <div className="room-entry-grid">
   <figure className="room-entry-preview">{ready?theme?.enabled[room.capacity]?<GardenRoom capacity={room.capacity} lowPower={lowPower}/>:<Sunroom preview seats={emptySeats} capacity={room.capacity} lowPower={!!lowPower} avatar="fox" onSeat={noop}/>:<div className="room-entry-placeholder" aria-hidden="true"/>}</figure>
   <aside className="room-entry-selection" aria-label="书房入座"><div>
    {ready&&theme&&<ThemePicker capacity={room.capacity} active={!!theme.enabled[room.capacity]} choose={theme.choose}/>}
    {ready&&error&&<div role="alert" className="room-entry-inline-error"><p>{error}</p><button type="button" disabled={busy||loading} onClick={onRefresh}>重试读取</button></div>}
    {!ready&&loading?<p role="status">正在读取房间…</p>:!ready&&error?<div className="room-entry-error" role="alert"><p>{error}</p><button type="button" className="button secondary" disabled={busy||loading} onClick={onRefresh}>重试读取</button></div>:<>
     {full&&<div className="room-entry-full"><h2>书房已满</h2><button type="button" className="button secondary" disabled={busy||loading} onClick={onRefresh}>刷新空位</button></div>}
     {/* Fullness hides the form without losing its query, page or manual draft. */}
     <div hidden={full}>
      {activeReading?<div className="room-entry-switch"><h2>换到这间书房？</h2><p>需要先结束当前阅读，原有记录按十分钟门槛保存。</p><button type="button" className="button primary" disabled={blocked} onClick={onSwitch}>结束当前阅读并换房</button></div>:selectedBook?<div className="room-entry-chosen"><BookOpen size={28}/><h2>{selectedBook.title}</h2><p>{selectedBook.author}</p><button type="button" className="button primary" disabled={blocked} onClick={()=>void onChoose(selectedBook)}>{busy?'正在入座…':'读这本书，入座'}</button><button type="button" className="quiet-link" disabled={blocked} onClick={onClearBook}>重新选书</button></div>:<>
       <BookPicker key={selectionKey} purpose="reading" disabled={blocked} onPick={onChoose}/>
       <Link className="book-picker-shelf-link" href="/bookshelf" aria-disabled={busy} tabIndex={busy?-1:undefined} onClick={e=>{if(busy)e.preventDefault();}}>从我的书架选择 →</Link>
      </>}
     </div>
    </>}
   </div></aside>
  </div>
 </main>;
}
