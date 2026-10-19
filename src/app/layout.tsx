import type {Metadata} from 'next';
import './globals.css';
import './books.css';
import './bookshelf/bookshelf.css';
import './bookshelf/bulk.css';
import './bookshelf/interactions.css';
import './bookshelf/toolbar.css';
import './bookshelf/weread-sync.css';
import './music.css';
import './music-panel.css';
import './amber.css';
import './profile-display.css';
import './reader.css';
import './admin.css';
import './room-responsive.css';
import './reader-tablet.css';
import MusicProvider from '@/components/music/MusicProvider';
export const metadata:Metadata={title:'朝生暮死 · 安静共读书房',description:'把一本书放在手边，与另一个人安静地读一会儿。没有聊天，没有排行，只有阅读的时间。'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="zh-CN"><body><MusicProvider>{children}</MusicProvider></body></html>;}
