import type { Track } from './types';

// OS media controls via the Media Session API (Android, iOS, Windows WebView2/Chromium).

export interface MediaHandlers {
  play: () => void;
  pause: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
}

function session(): MediaSession | null {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return null;
  return navigator.mediaSession;
}

export function bindMediaHandlers(handlers: MediaHandlers): void {
  const s = session();
  if (!s) return;
  const safe = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
    try {
      s.setActionHandler(action, fn);
    } catch {
      /* action not supported in this webview */
    }
  };
  safe('play', () => handlers.play());
  safe('pause', () => handlers.pause());
  safe('nexttrack', () => handlers.next());
  safe('previoustrack', () => handlers.previous());
  safe('seekto', (details) => {
    if (typeof details.seekTime === 'number') handlers.seek(details.seekTime);
  });
}

export function updateMediaMetadata(track: Track | null): void {
  const s = session();
  if (!s) return;
  if (!track) {
    s.metadata = null;
    return;
  }
  try {
    s.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album || 'Lumi Music',
      artwork: track.art ? [{ src: track.art, sizes: '512x512' }] : [],
    });
  } catch {
    /* MediaMetadata may be missing in older webviews */
  }
}

export function updatePlaybackState(state: 'none' | 'paused' | 'playing'): void {
  const s = session();
  if (!s) return;
  s.playbackState = state;
}

export function updatePositionState(duration: number, position: number, rate = 1): void {
  const s = session();
  if (!s) return;
  try {
    if (!Number.isFinite(duration) || duration <= 0) return;
    s.setPositionState({ duration, position: Math.min(duration, Math.max(0, position)), playbackRate: rate || 1 });
  } catch {
    /* ignore invalid state */
  }
}
