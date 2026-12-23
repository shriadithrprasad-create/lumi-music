import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Download,
  Heart,
  Home,
  Library,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Search,
  Settings2,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useSettings } from '../lib/settings';
import { useApp } from '../lib/store';
import { cleanTitle, type Page } from '../lib/types';
import { Equalizer, LogoMark, SourceIcon } from './Brand';
import WaveProgress from './WaveProgress';

const spring = { type: 'spring' as const, stiffness: 300, damping: 32, mass: 0.9 };

function compactError(code: string, message: string): string {
  if (code === 'YT_BOT_CHECK') return 'YouTube bot check blocked this stream. Connect Spotify in Settings for a fallback.';
  if (code === 'GOOGLE_NOT_CONFIGURED') return 'Google sign-in is not configured on the backend.';
  return message;
}

function TrackArt({ art, alt, className }: { art: string; alt: string; className?: string }) {
  if (!art) {
    return (
      <span className={`art-fallback ${className || ''}`}>
        <LogoMark small />
      </span>
    );
  }
  return <img className={className} src={art} alt={alt} draggable={false} referrerPolicy="no-referrer" />;
}

export function PlayerDock({
  nowPlayingOpen,
  onExpand,
  onToggleQueue,
}: {
  nowPlayingOpen: boolean;
  onExpand: () => void;
  onToggleQueue: () => void;
}) {
  const app = useApp();
  const settings = useSettings();
  const track = app.currentTrack;
  if (!track) return null;
  const liked = app.library.liked.includes(track.key);
  const cached = app.cacheKeys.has(track.key);
  const VolumeIcon = app.muted || app.volume <= 0.001 ? VolumeX : app.volume < 0.5 ? Volume1 : Volume2;
  const repeatTitle = app.repeat === 'one' ? 'Repeat one song' : app.repeat === 'all' ? 'Repeat queue' : 'Repeat off';
  const streamNote =
    app.playbackStatus?.detail || (track.source === 'spotify' ? 'Spotify Connect' : 'YouTube Music stream');

  return (
    <section className={`dock glass-strong ${app.isPlaying ? 'is-playing' : ''} ${app.playError ? 'has-error' : ''}`} aria-label="Player">
      <div className="dock-progress-mobile">
        <WaveProgress
          getPosition={app.getPosition}
          getDuration={app.getDuration}
          isPlaying={app.isPlaying}
          onSeek={app.seek}
          variant="mini"
          wave={settings.waveProgress}
          animate={!settings.reduceMotion}
        />
      </div>

      <div className="dock-info">
        <motion.button
          className="dock-art"
          onClick={onExpand}
          whileTap={{ scale: 0.95 }}
          aria-label="Open now playing"
          layoutId={nowPlayingOpen ? undefined : 'np-art'}
          transition={spring}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={track.key}
              className="dock-art-inner"
              initial={{ opacity: 0, scale: 1.08 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
              <TrackArt art={track.art} alt={`${track.album || track.title} cover`} />
            </motion.span>
          </AnimatePresence>
          <span className="dock-art-veil">{app.isPlaying ? <Equalizer active small /> : <Play size={15} fill="currentColor" />}</span>
        </motion.button>

        <div className="dock-meta">
          <span className="dock-title" title={track.title}>
            {cleanTitle(track.title, track.artist)}
          </span>
          <span className="dock-artist" title={track.artist}>
            <SourceIcon source={track.source} size={11} />
            {track.artist}
          </span>
        </div>

        <button
          className={`lg-icon-btn dock-like ${liked ? 'is-liked' : ''}`}
          onClick={() => app.toggleLike(track.key)}
          aria-label={liked ? 'Remove from liked songs' : 'Add to liked songs'}
          aria-pressed={liked}
        >
          <Heart size={17} fill={liked ? 'currentColor' : 'none'} />
        </button>

        <div className="dock-mobile-actions">
          <motion.button
            className="lg-play-btn dock-play dock-play--sm"
            onClick={app.togglePlay}
            whileTap={{ scale: 0.86 }}
            transition={spring}
            aria-label={app.isPlaying ? 'Pause' : 'Play'}
          >
            {app.buffering ? <span className="spinner" /> : app.isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="nudge" />}
          </motion.button>
          <motion.button className="lg-icon-btn" onClick={app.next} whileTap={{ scale: 0.88 }} aria-label="Next song">
            <SkipForward size={19} fill="currentColor" />
          </motion.button>
        </div>
      </div>

      <div className="dock-center">
        <div className="dock-controls">
          <button
            className={`lg-icon-btn dock-small ${app.shuffle ? 'is-active' : ''}`}
            onClick={app.toggleShuffle}
            aria-label="Shuffle"
            aria-pressed={app.shuffle}
            title="Shuffle"
          >
            <Shuffle size={16} />
          </button>
          <button className="lg-icon-btn" onClick={app.previous} aria-label="Previous song" title="Previous">
            <SkipBack size={19} fill="currentColor" />
          </button>
          <motion.button
            className="lg-play-btn dock-play"
            onClick={app.togglePlay}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.86 }}
            transition={spring}
            aria-label={app.isPlaying ? 'Pause' : 'Play'}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={app.buffering ? 'buffering' : app.isPlaying ? 'pause' : 'play'}
                className="play-glyph"
                initial={{ scale: 0.4, opacity: 0, rotate: -30 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                exit={{ scale: 0.4, opacity: 0, rotate: 30 }}
                transition={{ duration: 0.16 }}
              >
                {app.buffering ? <span className="spinner" /> : app.isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="nudge" />}
              </motion.span>
            </AnimatePresence>
          </motion.button>
          <button className="lg-icon-btn" onClick={app.next} aria-label="Next song" title="Next">
            <SkipForward size={19} fill="currentColor" />
          </button>
          <button
            className={`lg-icon-btn dock-small ${app.repeat !== 'off' ? 'is-active' : ''}`}
            onClick={() => app.setRepeat(app.repeat === 'off' ? 'all' : app.repeat === 'all' ? 'one' : 'off')}
            aria-label={repeatTitle}
            aria-pressed={app.repeat !== 'off'}
            title={repeatTitle}
          >
            {app.repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
          </button>
        </div>

        <div className="dock-progress">
          <WaveProgress
            getPosition={app.getPosition}
            getDuration={app.getDuration}
            isPlaying={app.isPlaying}
            onSeek={app.seek}
            variant="dock"
            showTimes
            wave={settings.waveProgress}
            animate={!settings.reduceMotion}
          />
        </div>
      </div>

      {app.playError && (
        <div className="dock-error" role="alert">
          <span className="dock-error-text" title={app.playError.message}>
            {compactError(app.playError.code, app.playError.message)}
          </span>
          <button className="dock-error-x" onClick={app.dismissError} aria-label="Dismiss playback message" title="Dismiss">
            <X size={12} />
          </button>
        </div>
      )}

      {app.playbackStatus && !app.playError && (
        <div className={`dock-error dock-status dock-status--${app.playbackStatus.kind}`} role="status">
          <span className="dock-error-text" title={app.playbackStatus.detail}>
            {app.playbackStatus.pill}
          </span>
          {app.playbackStatus.externalUrl && (
            <a className="dock-status-link" href={app.playbackStatus.externalUrl} target="_blank" rel="noreferrer">
              Open
            </a>
          )}
          <button className="dock-error-x" onClick={app.dismissError} aria-label="Dismiss playback status" title="Dismiss">
            <X size={12} />
          </button>
        </div>
      )}

      <div className="dock-side">
        <span className="dock-quality" title={`${streamNote} · stream quality follows Settings → Audio quality`}>
          {app.playbackStatus ? 'Fallback' : track.source === 'spotify' ? 'Spotify' : settings.dataSaver ? 'Saver' : 'Stream'}
        </span>
        {track.source === 'ytmusic' && (
          <button
            className={`lg-icon-btn ${cached ? 'is-cached' : ''}`}
            onClick={() => {
              if (!cached) void app.downloadTrack(track.key);
            }}
            aria-label={cached ? 'Saved offline' : 'Download for offline play'}
            title={cached ? 'Saved offline' : 'Download for offline play'}
          >
            {cached ? <Check size={17} /> : <Download size={17} />}
          </button>
        )}
        <button className="lg-icon-btn dock-volume-btn" onClick={app.toggleMute} aria-label={app.muted ? 'Unmute' : 'Mute'}>
          <VolumeIcon size={18} />
        </button>
        <input
          className="vol-range"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={app.muted ? 0 : app.volume}
          onChange={(event) => app.setVolume(Number(event.target.value))}
          aria-label="Volume"
        />
        <button
          className={`lg-icon-btn ${nowPlayingOpen ? 'is-active' : ''}`}
          onClick={onToggleQueue}
          aria-label="Open queue"
          title="Queue"
        >
          <ListMusic size={18} />
        </button>
        <button className="lg-icon-btn" onClick={onExpand} aria-label="Open full player" title="Full player">
          <span className="expand-icon" />
        </button>
      </div>
    </section>
  );
}

export function MobileNav({
  page,
  onNavigate,
  onOpenSettings,
}: {
  page: Page;
  onNavigate: (page: Page) => void;
  onOpenSettings: () => void;
}) {
  const app = useApp();
  return (
    <nav className="mobile-nav glass-strong" aria-label="Main navigation">
      <button className={`mobile-nav-item ${page === 'home' ? 'is-active' : ''}`} onClick={() => onNavigate('home')}>
        <Home size={20} />
        <span>Home</span>
      </button>
      <button className={`mobile-nav-item ${page === 'search' ? 'is-active' : ''}`} onClick={() => onNavigate('search')}>
        <Search size={20} />
        <span>Search</span>
      </button>
      <button className={`mobile-nav-item ${page === 'library' ? 'is-active' : ''}`} onClick={() => onNavigate('library')}>
        <Library size={20} />
        <span>Library</span>
      </button>
      <button className="mobile-nav-item" onClick={onOpenSettings}>
        <span className="mobile-nav-badge-wrap">
          <Settings2 size={20} />
          {app.cacheItems.length > 0 && <span className="mobile-nav-dot" />}
        </span>
        <span>Settings</span>
      </button>
    </nav>
  );
}
