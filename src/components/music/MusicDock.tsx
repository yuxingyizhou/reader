'use client';
import { GripVertical, Music2, Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { useEffect, useState } from 'react';
import { currentLyric, type LyricLine } from '@/lib/music/lyrics';
import { musicApi } from '@/lib/music/api';
import { useMusic } from './MusicProvider';
import { useDraggableDock } from './useDraggableDock';
import MusicArtwork from './MusicArtwork';

function Lyrics({ id }: { id: string }) {
  const { currentTime } = useMusic();
  const [lines, setLines] = useState<LyricLine[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    musicApi
      .lyrics(id, controller.signal)
      .then(({ lines }) => {
        if (!controller.signal.aborted) setLines(lines);
      })
      .catch(() => {
        /* Missing lyrics must never interrupt playback. */
      });
    return () => controller.abort();
  }, [id]);
  const line = currentLyric(lines, currentTime);
  if (!line) return null;
  return (
    <div className="dock-lyrics" key={line.ms}>
      <div>{line.text}</div>
    </div>
  );
}

export default function MusicDock() {
  const m = useMusic(),
    dock = useDraggableDock(),
    track = m.currentTrack;
  return (
    <aside
      ref={dock.ref}
      style={dock.style}
      {...dock.dragProps}
      className={[
        'music-dock',
        track ? 'has-song' : '',
        track && m.compact ? 'cover-only' : '',
        dock.dragging ? 'is-dragging' : '',
        m.playing ? 'is-playing' : '',
      ].join(' ')}
      aria-label="音乐播放器"
    >
      <div className="dock-row">
        <button
          ref={dock.handle}
          type="button"
          className="music-drag-handle"
          aria-label="移动音乐播放器"
          title="拖动移动；方向键微调，Home 复位"
          {...dock.handleProps}
        >
          <GripVertical size={16} />
        </button>
        <button
          className="music-open" {...(track&&m.compact?dock.handleProps:{})}
          onClick={() => m.setOpen(!m.open)}
          aria-expanded={m.open}
          aria-label="打开音乐面板"
        >
          {track ? (
            <span className="dock-record">
              <MusicArtwork key={track.id} url={track.coverUrl} />
            </span>
          ) : (
            <Music2 size={19} />
          )}
          <span className="dock-copy">
            {track ? track.title : '音乐'}
            {track && <small>{track.artists.join(' × ')}</small>}
          </span>
        </button>
        {track && (
          <div className="music-dock-controls">
            <button aria-label="上一首" onClick={() => void m.previous()}>
              <SkipBack size={15} />
            </button>
            <button
              aria-label={m.playing ? '暂停音乐' : '播放音乐'}
              disabled={m.loading}
              onClick={() => {
                if (m.playing) m.pause();
                else void m.resume();
              }}
            >
              {m.playing ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <button aria-label="下一首" onClick={() => void m.next()}>
              <SkipForward size={15} />
            </button>
          </div>
        )}
        {dock.moved && (
          <button
            type="button"
            className="music-dock-reset"
            aria-label="恢复音乐浮窗默认位置"
            title="恢复默认位置"
            onClick={dock.reset}
          >
            <RotateCcw size={14} />
          </button>
        )}
      </div>
      {track && !m.compact && m.lyricMode !== 'off' && <Lyrics key={m.epoch + ':' + track.id} id={track.id} />}
      {track && !m.compact && m.duration > 0 && (
        <div
          className="dock-progress"
          style={{ width: Math.min(100, (m.currentTime * 100) / m.duration) + '%' }}
        />
      )}
    </aside>
  );
}
