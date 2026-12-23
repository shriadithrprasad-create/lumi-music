import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Download,
  Heart,
  Info,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Settings2,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import { useSettings } from '../lib/settings';
import { useApp } from '../lib/store';
import { cleanTitle, formatBytes, formatTime } from '../lib/types';
import { LogoMark, SourceBadge, SourceIcon } from './Brand';
import WaveProgress from './WaveProgress';

const spring = { type: 'spring' as const, stiffness: 300, damping: 32, mass: 0.9 };
const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

function compactError(code: string, message: string): string {
  if (code === 'YT_BOT_CHECK') return 'YouTube bot check blocked this stream. Connect Spotify in Settings to use a fallback, or set YT_MUSIC_COOKIE on the backend.';
  if (code === 'GOOGLE_NOT_CONFIGURED') return 'Google sign-in is not configured on the backend. You can keep listening as a guest.';
  return message;
}

export function NowPlaying({
  tab,
  onTab,
  onClose,
  onOpenSettings,
}: {
  tab: 'queue' | 'info' | null;
  onTab: (tab: 'queue' | 'info' | null) => void;
  onClose: () => void;
  onOpenSettings: () => void;
}) {
  const app = useApp();
  const settings = useSettings();
  const track = app.currentTrack;

  if (!track) return null;
  const liked = app.library.liked.includes(track.key);
  const cached = app.cacheKeys.has(track.key);
  const repeatTitle = app.repeat === 'one' ? 'Repeat one song' : app.repeat === 'all' ? 'Repeat queue' : 'Repeat off';
  const qualityLabel = settings.dataSaver ? 'Data saver' : `Wi-Fi ${settings.qualityWifi} / mobile ${settings.qualityMobile}`;
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(settings.speed) + 1) % SPEEDS.length] ?? 1;
  const closeAfter = (fn: () => void) => () => fn();

  return (
    <motion.div
      className="np glass-strong"
      initial={{ opacity: 0, y: 26, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 20, scale: 0.985 }}
      transition={spring}
      role="dialog"
      aria-modal="true"
      aria-label="Now playing"
    >
      <header className="np-top">
        <button className="lg-icon-btn" onClick={onOpenSettings} aria-label="Playback settings">
          <Settings2 size={19} />
        </button>
        <div className="np-top-label">
          <span>Playing from {track.source === 'spotify' ? 'Spotify' : 'YouTube Music'}</span>
          <SourceBadge source={track.source} label={false} />
        </div>
        <button className="lg-icon-btn" onClick={onClose} aria-label="Close now playing">
          <ChevronDown size={22} />
        </button>
      </header>

      <div className="np-body">
        <div className="np-art-wrap">
          <motion.div className="np-art" layoutId="np-art" transition={spring}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={track.key}
                className="np-art-inner"
                initial={{ opacity: 0, scale: 1.1, rotate: -1.5 }}
                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.28, ease: 'easeOut' }}
              >
                {track.art ? (
                  <img src={track.art} alt={`${track.album || track.title} cover`} draggable={false} referrerPolicy="no-referrer" />
                ) : (
                  <span className="art-fallback">
                    <LogoMark />
                  </span>
                )}
              </motion.span>
            </AnimatePresence>
            <span className="np-art-glare" aria-hidden="true" />
            {app.isPlaying && <span className="np-art-pulse" aria-hidden="true" />}
          </motion.div>
        </div>

        <div className="np-main">
          <div className="np-titles">
            <div className="np-titles-text">
              <motion.h2
                key={track.title}
                title={track.title}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                {cleanTitle(track.title, track.artist)}
              </motion.h2>
              <p>
                {track.artist}
                {track.album ? ` · ${track.album}` : ''}
              </p>
            </div>
            <div className="np-actions">
              <button
                className={`lg-icon-btn ${liked ? 'is-liked' : ''}`}
                onClick={() => app.toggleLike(track.key)}
                aria-label={liked ? 'Remove from liked songs' : 'Add to liked songs'}
                aria-pressed={liked}
                title="Like"
              >
                <Heart size={19} fill={liked ? 'currentColor' : 'none'} />
              </button>
              {track.source === 'ytmusic' && (
                <button
                  className={`lg-icon-btn ${cached ? 'is-cached' : ''}`}
                  onClick={() => {
                    if (!cached) void app.downloadTrack(track.key);
                  }}
                  aria-label={cached ? 'Saved offline' : 'Download for offline play'}
                  title={cached ? 'Saved offline' : 'Download for offline play'}
                >
                  {cached ? <Check size={19} /> : <Download size={19} />}
                </button>
              )}
              <button
                className="lg-icon-btn"
                onClick={() => app.addToQueue(track.key, true)}
                aria-label="Add to queue"
                title="Add to queue"
              >
                <ListMusic size={19} />
              </button>
            </div>
          </div>

          {app.playbackStatus && !app.playError && (
            <motion.div
              className={`np-error np-status np-status--${app.playbackStatus.kind}`}
              role="status"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
              <SourceIcon source="spotify" size={18} />
              <div className="np-error-body">
                <strong>{app.playbackStatus.pill}</strong>
                <p>{app.playbackStatus.detail}</p>
                {app.playbackStatus.externalUrl && (
                  <div className="np-error-actions">
                    <a className="pill-btn pill-btn--ghost" href={app.playbackStatus.externalUrl} target="_blank" rel="noreferrer">
                      Open in Spotify
                    </a>
                  </div>
                )}
              </div>
              <button className="lg-icon-btn np-error-x" onClick={app.dismissError} aria-label="Dismiss playback status" title="Dismiss">
                <X size={15} />
              </button>
            </motion.div>
          )}

          {app.playError && (
            <motion.div
              className="np-error"
              role="alert"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
              <AlertTriangle size={18} />
              <div className="np-error-body">
                <strong>Playback problem{app.playError.code.startsWith('YT_') ? ' · YouTube Music' : ''}</strong>
                <p>{compactError(app.playError.code, app.playError.message)}</p>
                <div className="np-error-actions">
                  <button className="pill-btn" onClick={() => app.playAt(app.queueIndex)}>
                    Try again
                  </button>
                  <button className="pill-btn pill-btn--ghost" onClick={onOpenSettings}>
                    Open settings
                  </button>
                </div>
              </div>
              <button className="lg-icon-btn np-error-x" onClick={app.dismissError} aria-label="Dismiss playback message" title="Dismiss">
                <X size={15} />
              </button>
            </motion.div>
          )}

          <WaveProgress
            getPosition={app.getPosition}
            getDuration={app.getDuration}
            isPlaying={app.isPlaying}
            onSeek={app.seek}
            variant="hero"
            showTimes
            wave={settings.waveProgress}
            animate={!settings.reduceMotion}
            label="Seek in current song"
          />

          <div className="np-controls">
            <motion.button
              className={`lg-icon-btn np-ctrl ${app.shuffle ? 'is-active' : ''}`}
              onClick={app.toggleShuffle}
              whileTap={{ scale: 0.86 }}
              transition={spring}
              aria-label="Shuffle"
              aria-pressed={app.shuffle}
              title="Shuffle"
            >
              <Shuffle size={20} />
            </motion.button>
            <motion.button
              className="lg-icon-btn np-ctrl np-skip"
              onClick={app.previous}
              whileTap={{ scale: 0.86 }}
              transition={spring}
              aria-label="Previous song"
            >
              <SkipBack size={26} fill="currentColor" />
            </motion.button>
            <motion.button
              className="lg-play-btn np-play"
              onClick={app.togglePlay}
              whileHover={{ scale: 1.05 }}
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
                  {app.buffering ? <span className="spinner spinner--lg" /> : app.isPlaying ? <Pause size={28} fill="currentColor" /> : <Play size={28} fill="currentColor" className="nudge" />}
                </motion.span>
              </AnimatePresence>
            </motion.button>
            <motion.button
              className="lg-icon-btn np-ctrl np-skip"
              onClick={app.next}
              whileTap={{ scale: 0.86 }}
              transition={spring}
              aria-label="Next song"
            >
              <SkipForward size={26} fill="currentColor" />
            </motion.button>
            <motion.button
              className={`lg-icon-btn np-ctrl ${app.repeat !== 'off' ? 'is-active' : ''}`}
              onClick={() => app.setRepeat(app.repeat === 'off' ? 'all' : app.repeat === 'all' ? 'one' : 'off')}
              whileTap={{ scale: 0.86 }}
              transition={spring}
              aria-label={repeatTitle}
              aria-pressed={app.repeat !== 'off'}
              title={repeatTitle}
            >
              {app.repeat === 'one' ? <Repeat1 size={20} /> : <Repeat size={20} />}
            </motion.button>
          </div>

          <div className="np-chips">
            <button className={`np-chip ${tab === 'queue' ? 'is-active' : ''}`} onClick={() => onTab(tab === 'queue' ? null : 'queue')} aria-expanded={tab === 'queue'}>
              <ListMusic size={15} />
              Queue <span className="np-chip-count">{app.queue.length}</span>
            </button>
            <button className={`np-chip ${tab === 'info' ? 'is-active' : ''}`} onClick={() => onTab(tab === 'info' ? null : 'info')} aria-expanded={tab === 'info'}>
              <Info size={15} />
              Info
            </button>
            <button className="np-chip" onClick={() => app.updateSettings({ speed: nextSpeed })} title="Cycle playback speed">
              {settings.speed.toFixed(2).replace(/0$/, '')}× speed
            </button>
            <span className="np-chip np-chip--static">{qualityLabel}</span>
            {cached && <span className="np-chip np-chip--ok">Offline copy</span>}
            {app.playbackStatus && <span className="np-chip np-chip--ok np-chip--fallback">{app.playbackStatus.pill}</span>}
          </div>

          <AnimatePresence initial={false} mode="wait">
            {tab === 'queue' && (
              <motion.div
                key="queue"
                className="np-panel"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="np-panel-head">
                  <span>Up next</span>
                  {app.queue.length > 1 && (
                    <button className="text-btn" onClick={app.clearQueue}>
                      Clear queue
                    </button>
                  )}
                </div>
                <ol className="queue-list">
                  {app.queue.map((key, index) => {
                    const item = app.library.tracks[key];
                    if (!item) return null;
                    const active = key === track.key;
                    return (
                      <li key={`${key}-${index}`} className={`queue-row ${active ? 'is-active' : ''}`}>
                        <button className="queue-main" onClick={() => app.playAt(index)} aria-label={`Play ${item.title}`} aria-current={active ? 'true' : undefined}>
                          <span className="queue-index">{active ? <span className="playing-dot" /> : index + 1}</span>
                          <span className="queue-art">
                            {item.art ? <img src={item.art} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <LogoMark small />}
                          </span>
                          <span className="queue-text">
                            <span className="queue-title">{item.title}</span>
                            <span className="queue-artist">{item.artist}</span>
                          </span>
                          <span className="queue-time">{formatTime(item.duration)}</span>
                        </button>
                        <button
                          className="lg-icon-btn queue-remove"
                          onClick={() => app.removeFromQueue(index)}
                          aria-label={`Remove ${item.title} from queue`}
                        >
                          <X size={16} />
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </motion.div>
            )}
            {tab === 'info' && (
              <motion.div
                key="info"
                className="np-panel"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                <dl className="info-grid">
                  <dt>Full title</dt>
                  <dd>{track.title}</dd>
                  <dt>Source</dt>
                  <dd>{track.source === 'spotify' ? 'Spotify Web API' : 'YouTube Music (InnerTube via Lumi backend)'}</dd>
                  <dt>Stream</dt>
                  <dd>
                    {app.playbackStatus
                      ? app.playbackStatus.kind === 'spotify-preview'
                        ? 'Spotify 30-second preview (YouTube Music fallback)'
                        : app.playbackStatus.kind === 'spotify-sdk'
                          ? 'Spotify Web Playback SDK (YouTube Music fallback)'
                          : app.playbackStatus.kind === 'spotify-external'
                            ? 'External Spotify link (YouTube Music blocked this stream)'
                            : 'No Spotify match found for fallback'
                      : track.source === 'spotify'
                        ? 'Spotify Web Playback SDK (Premium)'
                        : cached
                          ? 'Offline copy from IndexedDB cache'
                          : `Streamed through ${app.backendAddress}`}
                  </dd>
                  <dt>Quality rule</dt>
                  <dd>{qualityLabel}</dd>
                  <dt>Track length</dt>
                  <dd>{formatTime(track.duration)}</dd>
                  <dt>Playback</dt>
                  <dd>
                    {settings.normalize ? 'Loudness leveling on' : 'Loudness leveling off'} · {settings.gapless ? 'gapless on' : 'gapless off'} ·{' '}
                    {settings.crossfade > 0 ? `crossfade ${settings.crossfade}s` : 'no crossfade'} · {settings.speed}× speed
                    {settings.preservePitch ? ' with pitch preserved' : ' with pitch shifting'}
                  </dd>
                  <dt>Saved offline</dt>
                  <dd>{cached ? 'Yes' : 'No'}</dd>
                  {app.cacheBytes > 0 && (
                    <>
                      <dt>Cache usage</dt>
                      <dd>
                        {formatBytes(app.cacheBytes)} of {settings.cacheCapMb} MB cap ({app.cacheItems.length} tracks)
                      </dd>
                    </>
                  )}
                </dl>
                {track.source === 'spotify' && (
                  <p className="np-note">Crossfade, loudness leveling and speed belong to the YouTube Music stream pipeline. Spotify handles those in its own app.</p>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <footer className="np-foot">
        <button className="text-btn" onClick={closeAfter(onClose)}>
          <Trash2 size={14} /> Close player
        </button>
      </footer>
    </motion.div>
  );
}
