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

const TITLE_BRACKET_NOISE =
  /[\s\-–—|,:]*[\(\[\{][^\)\]\}]*\b(lyrics?|official|music video|video|audio|visuali[sz]er|m\/?v|hd|4k|cover|remaster(?:ed)?)\b[^\)\]\}]*[\)\]\}]/gi;
const TITLE_PIPE_NOISE = /\b(feat\.?|ft\.?|featuring|official|video|audio|lyrics?|visuali[sz]er|cover|prod\.?)\b/i;
const TITLE_TAIL_NOISE = /\b(feat\.?|ft\.?|featuring|official|video|audio|lyrics?|visuali[sz]er|cover|prod\.?|topic)\b/i;

function plain(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Core song title for player headers. Removes video/credit clutter such as
 * "| feat. ...", "(Lyric Video)", "(Official Music Video)", "cover" tags and a
 * repeated artist after " - ". Full metadata stays available in tooltips/info.
 */
export function cleanTitle(title: string, artist?: string): string {
  const original = title.trim();
  if (!original) return title;
  let out = original.replace(TITLE_BRACKET_NOISE, ' ');

  if (out.includes('|')) {
    const parts = out
      .split('|')
      .map((part) => part.trim())
      .filter(Boolean);
    out = parts.filter((part, index) => index === 0 || !TITLE_PIPE_NOISE.test(part)).join(' ');
  }

  if (out.includes(' - ')) {
    const parts = out.split(' - ');
    const artistKey = artist ? plain(artist) : '';
    while (parts.length > 1) {
      const last = parts[parts.length - 1].trim();
      const lastKey = plain(last);
      const repeatsArtist =
        Boolean(artistKey) &&
        Boolean(lastKey) &&
        (lastKey === artistKey || artistKey.startsWith(`${lastKey} `) || lastKey.startsWith(`${artistKey} `));
      if (repeatsArtist || !lastKey || TITLE_TAIL_NOISE.test(last)) parts.pop();
      else break;
    }
    out = parts.join(' - ');
  }

  out = out.replace(/\s+/g, ' ').replace(/^[\s\-–—|,:]+|[\s\-–—|,:]+$/g, '').trim();
  return out || original;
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
