export type Source = 'spotify' | 'ytmusic';
export type RepeatMode = 'off' | 'all' | 'one';
export type Quality = 'low' | 'normal' | 'high' | 'lossless';
export type Page = 'home' | 'search' | 'library';

/** A playable track. `key` is `${source}:${id}` and is unique across sources. */
export interface Track {
  key: string;
  id: string;
  source: Source;
  title: string;
  artist: string;
  album: string;
  duration: number;
  art: string;
}

export interface Playlist {
  key: string;
  id: string;
  source: Source;
  title: string;
  subtitle: string;
  art: string;
  trackKeys: string[];
}

/** Raw shapes returned by the Lumi backend (see server/src/index.js). */
export interface RawTrack {
  id: string;
  source: Source;
  title: string;
  artist?: string;
  album?: string;
  duration?: number;
  art?: string;
}

export interface RawBrowse {
  kind: 'playlist' | 'album' | 'track';
  id: string;
  title: string;
  subtitle?: string;
  art?: string;
}

export interface Shelf {
  title: string;
  items: RawBrowse[];
}

export interface YtPlaylistResponse {
  playlist: {
    id: string;
    source: Source;
    title: string;
    subtitle?: string;
    art?: string;
    tracks: RawTrack[];
  };
}

export interface Health {
  ok: boolean;
  name: string;
  version: string;
  youtubeMusic: { client: string; libraryAccount: boolean; libraryHint?: string };
  googleAuth: { configured: boolean; hint?: string };
  settingsSync: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  picture?: string;
}

export function trackKey(source: Source, id: string): string {
  return `${source}:${id}`;
}

export function ytTrack(raw: RawTrack): Track {
  return {
    key: trackKey('ytmusic', raw.id),
    id: raw.id,
    source: 'ytmusic',
    title: raw.title || 'Unknown title',
    artist: raw.artist || 'Unknown artist',
    album: raw.album || '',
    duration: raw.duration || 0,
    art: raw.art || `https://i.ytimg.com/vi/${raw.id}/hqdefault.jpg`,
  };
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 MB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
