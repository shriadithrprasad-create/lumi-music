import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError, audioUrl, backendLabel, checkStream } from './backend';
import {
  cacheClear,
  cacheDelete,
  cacheEnforceCap,
  cacheGet,
  cacheList,
  cachePut,
  type CacheMeta,
} from './cache';
import { AudioEngine } from './engine';
import {
  bindMediaHandlers,
  updateMediaMetadata,
  updatePlaybackState,
  updatePositionState,
} from './mediaSession';
import {
  applyRemoteSettings,
  connectionType,
  effectiveQuality,
  getSettings,
  settingsUpdatedAt,
  subscribeSettings,
  updateSettings,
  useSettings,
} from './settings';
import {
  beginSpotifyAuth,
  clearSpotifyToken,
  completeSpotifyAuth,
  fetchSpotifyProfile,
  getSpotifyToken,
  getStoredSpotifyProfile,
  hasSpotifySession,
  importSpotifyLibrary,
  searchSpotifyTrack,
  spotifySetSaved,
  SpotifySdkPlayer,
  type SpotifyProfile,
  type SpotifySdkState,
} from './spotify';
import {
  ytTrack,
  type Health,
  type Playlist,
  type RepeatMode,
  type Shelf,
  type Source,
  type Track,
  type User,
} from './types';

export interface LibraryState {
  tracks: Record<string, Track>;
  playlists: Playlist[];
  liked: string[];
  recent: string[];
}

export type ConnState = 'on' | 'off' | 'unavailable' | 'checking' | 'error';

export interface ConnectionInfo {
  state: ConnState;
  title: string;
  detail: string;
}

export interface Connections {
  google: ConnectionInfo;
  ytmusic: ConnectionInfo;
  spotify: ConnectionInfo;
}

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error' | 'success';
}

export interface PlayError {
  code: string;
  message: string;
  trackKey?: string;
}

export type PlaybackStatusKind = 'spotify-preview' | 'spotify-sdk' | 'spotify-external' | 'spotify-unavailable';

export interface PlaybackStatus {
  kind: PlaybackStatusKind;
  pill: string;
  detail: string;
  externalUrl?: string;
}

interface AppApi {
  settings: ReturnType<typeof getSettings>;
  updateSettings: typeof updateSettings;
  health: Health | null;
  backendError: string;
  backendAddress: string;
  user: User | null;
  spotifyProfile: SpotifyProfile | null;
  spotifyClientId: string;
  connections: Connections;
  onboardingOpen: boolean;
  setOnboardingOpen: (open: boolean) => void;
  signInGoogle: () => void;
  signOutGoogle: () => void;
  connectSpotify: () => void;
  disconnectSpotify: () => void;
  refreshBackend: () => void;
  syncYoutubeLibrary: () => Promise<void>;
  syncSpotify: () => Promise<void>;
  syncing: boolean;
  syncStep: string;
  homeShelves: Shelf[];
  homeStatus: 'idle' | 'loading' | 'ready' | 'error';
  homeError: string;
  refreshHome: () => void;
  // library
  library: LibraryState;
  importYtPlaylist: (input: string) => Promise<string | null>;
  removePlaylist: (key: string) => void;
  toggleLike: (key: string) => void;
  addTracks: (tracks: Track[]) => void;
  // playback
  queue: string[];
  queueIndex: number;
  currentTrack: Track | null;
  isPlaying: boolean;
  buffering: boolean;
  playError: PlayError | null;
  playbackStatus: PlaybackStatus | null;
  dismissError: () => void;
  repeat: RepeatMode;
  shuffle: boolean;
  volume: number;
  muted: boolean;
  playTracks: (tracks: Track[], startIndex?: number) => void;
  playPlaylist: (key: string, startIndex?: number) => void;
  playQueueKeys: (keys: string[], startIndex?: number) => void;
  playAt: (index: number) => void;
  togglePlay: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  retire: () => void;
  setRepeat: (mode: RepeatMode) => void;
  toggleShuffle: () => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  addToQueue: (key: string, next?: boolean) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  getPosition: () => number;
  getDuration: () => number;
  refreshQueueOrder: () => void;
  // cache
  cacheItems: CacheMeta[];
  cacheBytes: number;
  cacheKeys: Set<string>;
  downloadTrack: (key: string) => Promise<boolean>;
  removeDownload: (key: string) => Promise<void>;
  clearAllCache: () => Promise<void>;
  // toasts
  toasts: Toast[];
  toast: (text: string, tone?: Toast['tone']) => void;
}

const AppCtx = createContext<AppApi | null>(null);

export function useApp(): AppApi {
  const value = useContext(AppCtx);
  if (!value) throw new Error('useApp must be used inside AppProvider');
  return value;
}

const LIB_KEY = 'lumi.library.v1';
const SESSION_KEY = 'lumi.session.v1';
const ONBOARD_KEY = 'lumi.onboarded.v1';

function loadLibrary(): LibraryState {
  try {
    const raw = localStorage.getItem(LIB_KEY);
    if (!raw) return { tracks: {}, playlists: [], liked: [], recent: [] };
    const parsed = JSON.parse(raw) as Partial<LibraryState>;
    return {
      tracks: parsed.tracks && typeof parsed.tracks === 'object' ? parsed.tracks : {},
      playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
      liked: Array.isArray(parsed.liked) ? parsed.liked : [],
      recent: Array.isArray(parsed.recent) ? parsed.recent : [],
    };
  } catch {
    return { tracks: {}, playlists: [], liked: [], recent: [] };
  }
}

function readSession(): string {
  try {
    return localStorage.getItem(SESSION_KEY) || '';
  } catch {
    return '';
  }
}

function errorInfo(error: unknown, fallbackCode: string, fallbackMessage: string): PlayError {
  if (error instanceof ApiError) return { code: error.code, message: error.message };
  if (error instanceof Error) return { code: fallbackCode, message: error.message || fallbackMessage };
  return { code: fallbackCode, message: fallbackMessage };
}

const envSpotify = (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined) || '';

export function AppProvider({ children }: { children: ReactNode }) {
  const settings = useSettings();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // ---------- connection state ----------
  const [health, setHealth] = useState<Health | null>(null);
  const [backendError, setBackendError] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [sessionToken, setSessionToken] = useState(readSession);
  const [spotifyProfile, setSpotifyProfile] = useState<SpotifyProfile | null>(getStoredSpotifyProfile);
  const [spotifyBusy, setSpotifyBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncStep, setSyncStep] = useState('');
  const [onboardingOpen, setOnboardingOpen] = useState(() => {
    try {
      return !localStorage.getItem(ONBOARD_KEY);
    } catch {
      return true;
    }
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastIdRef = useRef(0);

  const toast = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = (toastIdRef.current += 1);
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);

  // ---------- library ----------
  const [library, setLibrary] = useState<LibraryState>(loadLibrary);
  const libraryRef = useRef(library);
  libraryRef.current = library;
  useEffect(() => {
    try {
      localStorage.setItem(LIB_KEY, JSON.stringify(library));
    } catch {
      /* quota or private mode: library stays in memory */
    }
  }, [library]);

  // ---------- home feed ----------
  const [homeShelves, setHomeShelves] = useState<Shelf[]>([]);
  const [homeStatus, setHomeStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [homeError, setHomeError] = useState('');

  // ---------- cache info ----------
  const [cacheInfo, setCacheInfo] = useState<{ items: CacheMeta[]; totalBytes: number }>({ items: [], totalBytes: 0 });
  const refreshCacheInfo = useCallback(async () => {
    const items = await cacheList();
    setCacheInfo({ items, totalBytes: items.reduce((sum, item) => sum + item.size, 0) });
  }, []);

  // ---------- queue ----------
  const [queue, setQueue] = useState<string[]>([]);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [playError, setPlayError] = useState<PlayError | null>(null);
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus | null>(null);
  const [repeat, setRepeatState] = useState<RepeatMode>('off');
  const [shuffle, setShuffle] = useState(false);
  const [volume, setVolumeState] = useState(1);
  const [muted, setMuted] = useState(false);

  const queueRef = useRef(queue);
  queueRef.current = queue;
  const indexRef = useRef(queueIndex);
  indexRef.current = queueIndex;
  const currentKeyRef = useRef(currentKey);
  currentKeyRef.current = currentKey;
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  const shuffleRef = useRef(shuffle);
  shuffleRef.current = shuffle;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const playErrorRef = useRef(playError);
  playErrorRef.current = playError;
  const playbackStatusRef = useRef<PlaybackStatus | null>(playbackStatus);
  playbackStatusRef.current = playbackStatus;

  const engineRef = useRef<AudioEngine | null>(null);
  if (!engineRef.current) engineRef.current = new AudioEngine();
  const spotifyPlayerRef = useRef<SpotifySdkPlayer | null>(null);
  const spotifyPosRef = useRef({ position: 0, at: 0, playing: false, duration: 0 });
  const playModeRef = useRef<'engine' | 'spotify-sdk' | 'spotify-preview' | 'spotify-external'>('engine');
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewEndedRef = useRef<() => void>(() => undefined);
  const previewFailedRef = useRef<() => void>(() => undefined);
  const fallbackTryingRef = useRef(false);
  const spotifyProfileRef = useRef(spotifyProfile);
  spotifyProfileRef.current = spotifyProfile;
  const loadingRef = useRef(0);
  const blobUrlRef = useRef<string | null>(null);
  const preloadedRef = useRef<{ index: number; key: string; url: string; objectUrl: boolean } | null>(null);
  const crossfadeArmedRef = useRef(false);
  const crossfadingRef = useRef(false);

  const releaseBlob = useCallback(() => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  }, []);

  const clearPreloaded = useCallback(() => {
    const pre = preloadedRef.current;
    if (pre?.objectUrl) URL.revokeObjectURL(pre.url);
    preloadedRef.current = null;
  }, []);

  const qualityNow = useCallback(() => effectiveQuality(settingsRef.current, connectionType() === 'wifi'), []);

  const updateMediaSessionPosition = useCallback((position: number, duration?: number) => {
    const dur = duration ?? getDurationValue();
    updatePositionState(dur, position, settingsRef.current.speed);
    function getDurationValue(): number {
      const track = currentKeyRef.current ? libraryRef.current.tracks[currentKeyRef.current] : null;
      const live = track?.source === 'spotify' ? spotifyPosRef.current.duration : engineRef.current?.getDuration() || 0;
      return live || track?.duration || 0;
    }
  }, []);

  const markRecent = useCallback((key: string) => {
    if (!settingsRef.current.watchHistory) return;
    setLibrary((prev) => {
      if (prev.recent[0] === key) return prev;
      return { ...prev, recent: [key, ...prev.recent.filter((k) => k !== key)].slice(0, 24) };
    });
  }, []);

  const ensurePreviewAudio = useCallback((): HTMLAudioElement => {
    if (previewAudioRef.current) return previewAudioRef.current;
    const audio = new Audio();
    audio.preload = 'auto';
    audio.setAttribute('playsinline', '');
    audio.addEventListener('timeupdate', () => {
      if (playModeRef.current !== 'spotify-preview') return;
      updateMediaSessionPosition(audio.currentTime, Number.isFinite(audio.duration) ? audio.duration : undefined);
    });
    audio.addEventListener('playing', () => {
      if (playModeRef.current !== 'spotify-preview') return;
      setBuffering(false);
      setIsPlaying(true);
      updatePlaybackState('playing');
    });
    audio.addEventListener('pause', () => {
      if (playModeRef.current !== 'spotify-preview') return;
      setIsPlaying(false);
      updatePlaybackState('paused');
    });
    audio.addEventListener('waiting', () => {
      if (playModeRef.current === 'spotify-preview') setBuffering(true);
    });
    audio.addEventListener('canplay', () => {
      if (playModeRef.current === 'spotify-preview') setBuffering(false);
    });
    audio.addEventListener('ended', () => previewEndedRef.current());
    audio.addEventListener('error', () => previewFailedRef.current());
    previewAudioRef.current = audio;
    return audio;
  }, [updateMediaSessionPosition]);

  const ensureSpotifyPlayer = useCallback((): SpotifySdkPlayer => {
    if (spotifyPlayerRef.current) return spotifyPlayerRef.current;
    const player = new SpotifySdkPlayer({
      onState: (state: SpotifySdkState) => {
        spotifyPosRef.current = {
          position: state.position,
          at: performance.now(),
          playing: !state.paused,
          duration: state.duration,
        };
        const track = currentKeyRef.current ? libraryRef.current.tracks[currentKeyRef.current] : null;
        if (track?.source !== 'spotify') return;
        updatePositionState(state.duration, state.position);
        if (state.trackId && state.trackId !== track.id) return;
        setIsPlaying(!state.paused);
        updatePlaybackState(state.paused ? 'paused' : 'playing');
      },
      onError: (code, message) => {
        // A failed Spotify SDK attempt during fallback falls through to a preview or link.
        if (fallbackTryingRef.current) return;
        setPlayError({ code, message, trackKey: currentKeyRef.current ?? undefined });
        setBuffering(false);
        setIsPlaying(false);
      },
    });
    spotifyPlayerRef.current = player;
    return player;
  }, []);

  const fail = useCallback((error: unknown, key?: string) => {
    const info = errorInfo(error, 'PLAYBACK_FAILED', 'Playback could not start.');
    setPlayError({ ...info, trackKey: key });
    setBuffering(false);
    setIsPlaying(false);
    updatePlaybackState('paused');
    playModeRef.current = 'engine';
    engineRef.current?.stop();
    previewAudioRef.current?.pause();
  }, []);

  const resolveUrl = useCallback(async (track: Track, quality: string): Promise<{ url: string; objectUrl: boolean }> => {
    const blob = await cacheGet(track.key);
    if (blob) return { url: URL.createObjectURL(blob), objectUrl: true };
    if (settingsRef.current.offlineOnly) {
      throw new ApiError('OFFLINE_NOT_CACHED', 'Offline-only mode is on. Download this track on Wi-Fi first, or turn offline-only mode off in Settings.');
    }
    const url = audioUrl(track.id, quality);
    await checkStream(url);
    return { url, objectUrl: false };
  }, []);

  /**
   * Spotify fallback: when YouTube Music blocks a stream, match the track on Spotify
   * and play it through the Web Playback SDK (Premium), a 30-second preview, or an external link.
   */
  const applySpotifyFallback = useCallback(
    async (track: Track, token: number, autoplay: boolean): Promise<void> => {
      setBuffering(true);
      setPlayError(null);
      engineRef.current?.stop();
      releaseBlob();
      const match = await searchSpotifyTrack(track.title, track.artist);
      if (token !== loadingRef.current) return;
      if (!match) {
        playModeRef.current = 'spotify-external';
        const status: PlaybackStatus = {
          kind: 'spotify-unavailable',
          pill: 'Spotify fallback: no match',
          detail: `YouTube Music blocked “${track.title}”. Spotify is connected, but no close match was found. Try searching for this song on Spotify, or set YT_MUSIC_COOKIE on the backend.`,
        };
        playbackStatusRef.current = status;
        setPlaybackStatus(status);
        setBuffering(false);
        setIsPlaying(false);
        updatePlaybackState('paused');
        return;
      }
      const premium = spotifyProfileRef.current?.product === 'premium';
      if (premium && autoplay) {
        fallbackTryingRef.current = true;
        try {
          const player = ensureSpotifyPlayer();
          spotifyPosRef.current = { position: 0, at: performance.now(), playing: false, duration: match.duration || track.duration };
          await player.play(match.id);
          fallbackTryingRef.current = false;
          if (token !== loadingRef.current) return;
          playModeRef.current = 'spotify-sdk';
          const status: PlaybackStatus = {
            kind: 'spotify-sdk',
            pill: 'Spotify fallback playing',
            detail: `YouTube Music blocked this stream. Playing the Spotify match “${match.title}” by ${match.artist} with the Spotify Web Playback SDK.`,
            externalUrl: match.externalUrl,
          };
          playbackStatusRef.current = status;
          setPlaybackStatus(status);
          setBuffering(false);
          updatePlaybackState('playing');
          markRecent(track.key);
          return;
        } catch {
          fallbackTryingRef.current = false;
          /* fall through to preview or external link */
          if (token !== loadingRef.current) return;
        }
      }
      if (match.previewUrl && autoplay) {
        try {
          const audio = ensurePreviewAudio();
          audio.volume = mutedRef.current ? 0 : volumeRef.current;
          audio.src = match.previewUrl;
          audio.currentTime = 0;
          playModeRef.current = 'spotify-preview';
          const status: PlaybackStatus = {
            kind: 'spotify-preview',
            pill: 'Spotify preview',
            detail: `YouTube Music blocked this stream. Playing a 30-second Spotify preview match: “${match.title}” by ${match.artist}.`,
            externalUrl: match.externalUrl,
          };
          playbackStatusRef.current = status;
          setPlaybackStatus(status);
          await audio.play();
          if (token !== loadingRef.current) return;
          setBuffering(false);
          updatePlaybackState('playing');
          markRecent(track.key);
          return;
        } catch {
          /* fall through to external link */
          if (token !== loadingRef.current) return;
        }
      }
      playModeRef.current = 'spotify-external';
      const status: PlaybackStatus = {
        kind: 'spotify-external',
        pill: 'Open in Spotify',
        detail: `YouTube Music blocked this stream. Spotify matched “${match.title}” by ${match.artist}, but in-app streaming is not available for it. In-app Spotify playback needs Premium with a registered redirect URI, and previews may be missing for this track.`,
        externalUrl: match.externalUrl,
      };
      playbackStatusRef.current = status;
      setPlaybackStatus(status);
      setBuffering(false);
      setIsPlaying(false);
      updatePlaybackState('paused');
    },
    [ensurePreviewAudio, ensureSpotifyPlayer, markRecent, releaseBlob],
  );

  const downloadTrack = useCallback(async (key: string): Promise<boolean> => {
    const track = libraryRef.current.tracks[key];
    if (!track) return false;
    if (track.source !== 'ytmusic') {
      toast('Spotify decides what can be downloaded. Offline cache works for YouTube Music tracks.', 'info');
      return false;
    }
    try {
      const res = await fetch(audioUrl(track.id, qualityNow()), { headers: { Range: 'bytes=0-' } });
      if (!res.ok) {
        let body: { error?: { code?: string; message?: string } } | null = null;
        try {
          body = await res.json();
        } catch {
          /* ignore */
        }
        throw new ApiError(body?.error?.code || `HTTP_${res.status}`, body?.error?.message || 'Download failed.');
      }
      const blob = await res.blob();
      await cachePut(key, blob, { title: track.title, artist: track.artist });
      await cacheEnforceCap(settingsRef.current.cacheCapMb * 1024 * 1024);
      await refreshCacheInfo();
      toast(`Saved “${track.title}” for offline play.`, 'success');
      return true;
    } catch (error) {
      const info = errorInfo(error, 'DOWNLOAD_FAILED', 'Download failed.');
      toast(info.message, 'error');
      return false;
    }
  }, [qualityNow, refreshCacheInfo, toast]);

  const maybeAutoCache = useCallback((track: Track) => {
    if (!settingsRef.current.autoCacheWifi || track.source !== 'ytmusic') return;
    if (connectionType() !== 'wifi') return;
    void cacheGet(track.key).then((blob) => {
      if (!blob) void downloadTrack(track.key);
    });
  }, [downloadTrack]);

  const maybePreloadNext = useCallback((index: number) => {
    const s = settingsRef.current;
    clearPreloaded();
    if (!s.gapless || s.crossfade > 0) return;
    const nextKey = queueRef.current[index + 1];
    const nextTrack = nextKey ? libraryRef.current.tracks[nextKey] : null;
    if (!nextTrack || nextTrack.source !== 'ytmusic') return;
    const token = loadingRef.current;
    void (async () => {
      try {
        const { url, objectUrl } = await resolveUrl(nextTrack, qualityNow());
        if (token !== loadingRef.current || queueRef.current[indexRef.current + 1] !== nextKey) {
          if (objectUrl) URL.revokeObjectURL(url);
          return;
        }
        engineRef.current?.preload(url);
        preloadedRef.current = { index: index + 1, key: nextKey, url, objectUrl };
      } catch {
        /* preload is best effort; normal end-of-track handling still runs */
      }
    })();
  }, [clearPreloaded, qualityNow, resolveUrl]);

  const loadTrack = useCallback(async (index: number, autoplay = true) => {
    const key = queueRef.current[index];
    if (!key) return;
    const track = libraryRef.current.tracks[key];
    if (!track) {
      setPlayError({ code: 'TRACK_MISSING', message: 'This track is not in your library anymore.', trackKey: key });
      return;
    }
    const token = (loadingRef.current += 1);
    // Show the track in the dock at once, so a failed load still has a visible error state.
    indexRef.current = index;
    setQueueIndex(index);
    currentKeyRef.current = key;
    setCurrentKey(key);
    updateMediaMetadata(track);
    setPlayError(null);
    playbackStatusRef.current = null;
    setPlaybackStatus(null);
    setBuffering(true);
    crossfadeArmedRef.current = false;
    clearPreloaded();
    previewAudioRef.current?.pause();
    playModeRef.current = track.source === 'spotify' ? 'spotify-sdk' : 'engine';
    try {
      if (track.source === 'spotify') {
        engineRef.current?.stop();
        releaseBlob();
        const player = ensureSpotifyPlayer();
        spotifyPosRef.current = { position: 0, at: performance.now(), playing: false, duration: track.duration };
        await player.play(track.id);
        if (token !== loadingRef.current) return;
      } else {
        const s = settingsRef.current;
        try {
          const { url, objectUrl } = await resolveUrl(track, qualityNow());
          if (token !== loadingRef.current) {
            if (objectUrl) URL.revokeObjectURL(url);
            return;
          }
          releaseBlob();
          if (objectUrl) blobUrlRef.current = url;
          await engineRef.current!.load(url, {
            autoplay,
            volume: mutedRef.current ? 0 : volumeRef.current,
            rate: s.speed,
            preservePitch: s.preservePitch,
            normalize: s.normalize,
          });
          if (token !== loadingRef.current) return;
        } catch (streamError) {
          if (token !== loadingRef.current) return;
          const code = streamError instanceof ApiError ? streamError.code : '';
          const blocked = code.startsWith('YT_') || code === 'AUDIO_ERROR';
          if (settingsRef.current.spotifyFallback && blocked && hasSpotifySession()) {
            await applySpotifyFallback(track, token, autoplay);
            return;
          }
          throw streamError;
        }
      }
      indexRef.current = index;
      setQueueIndex(index);
      currentKeyRef.current = key;
      setCurrentKey(key);
      updateMediaMetadata(track);
      updatePlaybackState(autoplay ? 'playing' : 'paused');
      setBuffering(false);
      markRecent(key);
      maybeAutoCache(track);
      maybePreloadNext(index);
    } catch (error) {
      if (token !== loadingRef.current) return;
      fail(error, key);
    }
  }, [applySpotifyFallback, clearPreloaded, ensureSpotifyPlayer, fail, markRecent, maybeAutoCache, maybePreloadNext, qualityNow, releaseBlob, resolveUrl]);

  const runCrossfade = useCallback(async (nextIndex: number, track: Track, seconds: number) => {
    if (crossfadingRef.current) return;
    crossfadingRef.current = true;
    clearPreloaded();
    try {
      const { url, objectUrl } = await resolveUrl(track, qualityNow());
      const token = loadingRef.current;
      const ok = await engineRef.current!.crossfadeTo(url, seconds);
      if (!ok || token !== loadingRef.current) {
        if (objectUrl) URL.revokeObjectURL(url);
        return;
      }
      releaseBlob();
      if (objectUrl) blobUrlRef.current = url;
      indexRef.current = nextIndex;
      setQueueIndex(nextIndex);
      currentKeyRef.current = track.key;
      setCurrentKey(track.key);
      updateMediaMetadata(track);
      updatePlaybackState('playing');
      setIsPlaying(true);
      markRecent(track.key);
      maybeAutoCache(track);
      maybePreloadNext(nextIndex);
    } catch {
      /* next track could not be resolved: current track keeps playing, normal end handling follows */
    } finally {
      crossfadingRef.current = false;
    }
  }, [clearPreloaded, markRecent, maybeAutoCache, maybePreloadNext, qualityNow, releaseBlob, resolveUrl]);

  const handleEnded = useCallback(() => {
    const q = queueRef.current;
    const i = indexRef.current;
    if (i < 0 || !q.length) return;
    const pre = preloadedRef.current;
    if (pre && pre.index === i + 1 && pre.key === q[pre.index] && engineRef.current?.promotePreloaded()) {
      const track = libraryRef.current.tracks[pre.key];
      preloadedRef.current = null;
      releaseBlob();
      if (pre.objectUrl) blobUrlRef.current = pre.url;
      indexRef.current = pre.index;
      setQueueIndex(pre.index);
      currentKeyRef.current = pre.key;
      setCurrentKey(pre.key);
      if (track) {
        updateMediaMetadata(track);
        markRecent(pre.key);
        maybeAutoCache(track);
      }
      updatePlaybackState('playing');
      setIsPlaying(true);
      maybePreloadNext(pre.index);
      return;
    }
    preloadedRef.current = null;
    if (repeatRef.current === 'one') {
      if (playModeRef.current === 'spotify-preview') {
        const audio = previewAudioRef.current;
        if (audio) {
          audio.currentTime = 0;
          void audio.play().catch(() => undefined);
        }
        return;
      }
      engineRef.current?.seek(0);
      void engineRef.current?.play();
      return;
    }
    const nextIndex = i + 1;
    if (nextIndex < q.length) {
      void loadTrack(nextIndex, true);
    } else if (repeatRef.current === 'all') {
      void loadTrack(0, true);
    } else {
      setIsPlaying(false);
      updatePlaybackState('none');
    }
  }, [loadTrack, markRecent, maybeAutoCache, maybePreloadNext, releaseBlob]);

  const handleTime = useCallback((position: number, duration: number) => {
    updateMediaSessionPosition(position, duration);
    const s = settingsRef.current;
    if (s.crossfade <= 0 || duration <= 0 || crossfadeArmedRef.current) return;
    const remaining = duration - position;
    if (remaining > s.crossfade || remaining <= 0.15) return;
    crossfadeArmedRef.current = true;
    const nextIndex = indexRef.current + 1;
    const nextKey = queueRef.current[nextIndex];
    const nextTrack = nextKey ? libraryRef.current.tracks[nextKey] : null;
    if (!nextTrack || nextTrack.source !== 'ytmusic' || repeatRef.current === 'one') return;
    void runCrossfade(nextIndex, nextTrack, Math.min(s.crossfade, remaining + 0.4));
  }, [runCrossfade, updateMediaSessionPosition]);

  const handlePlayingChange = useCallback((playing: boolean) => {
    setIsPlaying(playing);
    updatePlaybackState(playing ? 'playing' : 'paused');
  }, []);

  useEffect(() => {
    engineRef.current?.setHandlers({
      onTime: handleTime,
      onPlayingChange: handlePlayingChange,
      onEnded: handleEnded,
      onError: (error) => fail(error, currentKeyRef.current ?? undefined),
      onBuffering: setBuffering,
    });
  });

  // Preview audio events use refs so they always see the latest handlers.
  useEffect(() => {
    previewEndedRef.current = () => {
      if (playModeRef.current !== 'spotify-preview') return;
      handleEnded();
    };
    previewFailedRef.current = () => {
      if (playModeRef.current !== 'spotify-preview') return;
      const status = playbackStatusRef.current;
      if (status?.externalUrl) {
        const nextStatus: PlaybackStatus = {
          kind: 'spotify-external',
          pill: 'Open in Spotify',
          detail: 'The Spotify preview could not play in this app. Open the matched track in Spotify instead.',
          externalUrl: status.externalUrl,
        };
        playbackStatusRef.current = nextStatus;
        setPlaybackStatus(nextStatus);
      } else {
        playbackStatusRef.current = null;
        setPlaybackStatus(null);
      }
      playModeRef.current = 'spotify-external';
      setBuffering(false);
      setIsPlaying(false);
      updatePlaybackState('paused');
    };
  });

  const getPosition = useCallback((): number => {
    const key = currentKeyRef.current;
    const track = key ? libraryRef.current.tracks[key] : null;
    if (track?.source === 'spotify') {
      const s = spotifyPosRef.current;
      const extra = s.playing ? (performance.now() - s.at) / 1000 : 0;
      return Math.max(0, s.position + extra);
    }
    if (playModeRef.current === 'spotify-preview') {
      const audio = previewAudioRef.current;
      return audio && Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    }
    return engineRef.current?.getPosition() ?? 0;
  }, []);

  const getDuration = useCallback((): number => {
    const key = currentKeyRef.current;
    const track = key ? libraryRef.current.tracks[key] : null;
    if (track?.source === 'spotify') return spotifyPosRef.current.duration || track.duration || 0;
    if (playModeRef.current === 'spotify-preview') {
      const audio = previewAudioRef.current;
      return (audio && Number.isFinite(audio.duration) && audio.duration) || track?.duration || 0;
    }
    return engineRef.current?.getDuration() || track?.duration || 0;
  }, []);

  const seek = useCallback((seconds: number) => {
    const key = currentKeyRef.current;
    const track = key ? libraryRef.current.tracks[key] : null;
    if (!track) return;
    const clamped = Math.max(0, seconds);
    if (track.source === 'spotify') {
      void spotifyPlayerRef.current?.seek(clamped).catch((error) => fail(error, key ?? undefined));
      spotifyPosRef.current = { ...spotifyPosRef.current, position: clamped, at: performance.now(), playing: isPlayingRef.current };
    } else if (playModeRef.current === 'spotify-preview') {
      const audio = previewAudioRef.current;
      if (audio && Number.isFinite(audio.duration)) audio.currentTime = Math.min(clamped, audio.duration);
    } else {
      engineRef.current?.seek(clamped);
    }
    updatePositionState(getDuration(), clamped, settingsRef.current.speed);
  }, [fail]);

  const playQueueKeys = useCallback((keys: string[], startIndex = 0) => {
    if (!keys.length) return;
    const start = Math.min(Math.max(0, startIndex), keys.length - 1);
    queueRef.current = keys;
    setQueue(keys);
    void loadTrack(start, true);
  }, [loadTrack]);

  const playTracks = useCallback((tracks: Track[], startIndex = 0) => {
    if (!tracks.length) return;
    setLibrary((prev) => {
      const nextTracks = { ...prev.tracks };
      for (const t of tracks) nextTracks[t.key] = t;
      return { ...prev, tracks: nextTracks };
    });
    libraryRef.current = { ...libraryRef.current, tracks: { ...libraryRef.current.tracks, ...Object.fromEntries(tracks.map((t) => [t.key, t])) } };
    playQueueKeys(tracks.map((t) => t.key), startIndex);
  }, [playQueueKeys]);

  const playPlaylist = useCallback((key: string, startIndex = 0) => {
    const playlist = libraryRef.current.playlists.find((p) => p.key === key);
    if (!playlist) return;
    const keys = playlist.trackKeys.filter((k) => libraryRef.current.tracks[k]);
    playQueueKeys(keys, startIndex);
  }, [playQueueKeys]);

  const playAt = useCallback((index: number) => {
    void loadTrack(index, true);
  }, [loadTrack]);

  const togglePlay = useCallback(() => {
    const key = currentKeyRef.current;
    if (!key) return;
    const track = libraryRef.current.tracks[key];
    if (!track) return;
    if (playErrorRef.current) {
      void loadTrack(indexRef.current, true);
      return;
    }
    if (track.source === 'spotify') {
      const player = spotifyPlayerRef.current;
      if (!player) {
        void loadTrack(indexRef.current, true);
        return;
      }
      if (isPlayingRef.current) void player.pause().catch((error) => fail(error, key));
      else void player.resume().catch((error) => fail(error, key));
      return;
    }
    if (playModeRef.current === 'spotify-external') {
      const url = playbackStatusRef.current?.externalUrl;
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (playModeRef.current === 'spotify-preview') {
      const audio = previewAudioRef.current;
      if (!audio) {
        void loadTrack(indexRef.current, true);
        return;
      }
      if (isPlayingRef.current) audio.pause();
      else void audio.play().catch((error) => fail(error, key));
      return;
    }
    if (isPlayingRef.current) engineRef.current?.pause();
    else void engineRef.current?.play();
  }, [fail, loadTrack]);

  const next = useCallback(() => {
    const q = queueRef.current;
    if (!q.length) return;
    const i = indexRef.current;
    let target = i + 1;
    if (target >= q.length) {
      if (repeatRef.current === 'all') target = 0;
      else {
        playModeRef.current = 'engine';
        previewAudioRef.current?.pause();
        engineRef.current?.stop();
        setIsPlaying(false);
        updatePlaybackState('none');
        return;
      }
    }
    void loadTrack(target, true);
  }, [loadTrack]);

  const previous = useCallback(() => {
    const i = indexRef.current;
    if (getPosition() > 3 && i >= 0) {
      seek(0);
      return;
    }
    if (i <= 0) {
      seek(0);
      return;
    }
    void loadTrack(i - 1, true);
  }, [loadTrack, seek]);

  const retire = useCallback(() => {
    loadingRef.current += 1;
    clearPreloaded();
    playModeRef.current = 'engine';
    engineRef.current?.stop();
    previewAudioRef.current?.pause();
    spotifyPlayerRef.current?.pause().catch(() => undefined);
    releaseBlob();
    playbackStatusRef.current = null;
    setPlaybackStatus(null);
    setIsPlaying(false);
    setBuffering(false);
    setQueue([]);
    queueRef.current = [];
    indexRef.current = -1;
    setQueueIndex(-1);
    currentKeyRef.current = null;
    setCurrentKey(null);
    updateMediaMetadata(null);
    updatePlaybackState('none');
  }, [clearPreloaded, releaseBlob]);

  const dismissError = useCallback(() => {
    setPlayError(null);
    playbackStatusRef.current = null;
    setPlaybackStatus(null);
  }, []);

  const setRepeat = useCallback((mode: RepeatMode) => {
    repeatRef.current = mode;
    setRepeatState(mode);
  }, []);

  const toggleShuffle = useCallback(() => {
    const nextShuffle = !shuffleRef.current;
    shuffleRef.current = nextShuffle;
    setShuffle(nextShuffle);
    if (nextShuffle && queueRef.current.length > 1) {
      const i = indexRef.current;
      const head = queueRef.current.slice(0, i + 1);
      const tail = queueRef.current.slice(i + 1);
      for (let x = tail.length - 1; x > 0; x -= 1) {
        const y = Math.floor(Math.random() * (x + 1));
        [tail[x], tail[y]] = [tail[y], tail[x]];
      }
      const shuffled = [...head, ...tail];
      queueRef.current = shuffled;
      setQueue(shuffled);
    }
  }, []);

  const setVolume = useCallback((value: number) => {
    const v = Math.min(1, Math.max(0, value));
    volumeRef.current = v;
    setVolumeState(v);
    if (mutedRef.current) {
      mutedRef.current = false;
      setMuted(false);
    }
    engineRef.current?.setVolume(v);
    if (previewAudioRef.current) previewAudioRef.current.volume = v;
  }, []);

  const toggleMute = useCallback(() => {
    const nextMuted = !mutedRef.current;
    mutedRef.current = nextMuted;
    setMuted(nextMuted);
    engineRef.current?.setVolume(nextMuted ? 0 : volumeRef.current);
    if (previewAudioRef.current) previewAudioRef.current.volume = nextMuted ? 0 : volumeRef.current;
  }, []);

  const addToQueue = useCallback((key: string, playNext = false) => {
    const q = [...queueRef.current];
    const i = indexRef.current;
    if (playNext && i >= 0) q.splice(i + 1, 0, key);
    else q.push(key);
    queueRef.current = q;
    setQueue(q);
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    const q = [...queueRef.current];
    if (index < 0 || index >= q.length) return;
    const removingCurrent = index === indexRef.current;
    q.splice(index, 1);
    queueRef.current = q;
    setQueue(q);
    if (index < indexRef.current) {
      indexRef.current -= 1;
      setQueueIndex(indexRef.current);
    } else if (removingCurrent) {
      if (q.length === 0) retire();
      else void loadTrack(Math.min(index, q.length - 1), true);
    }
  }, [loadTrack, retire]);

  const clearQueue = useCallback(() => {
    const key = currentKeyRef.current;
    const i = indexRef.current;
    const q = key ? [key] : [];
    queueRef.current = q;
    setQueue(q);
    indexRef.current = q.length ? 0 : -1;
    setQueueIndex(q.length ? 0 : -1);
    void i;
  }, []);

  const refreshQueueOrder = useCallback(() => {
    // Re-renders from queue state changes are enough; placeholder for parity with UI.
  }, []);

  // ---------- apply live settings to the engine ----------
  useEffect(() => {
    engineRef.current?.setRate(settings.speed, settings.preservePitch);
  }, [settings.speed, settings.preservePitch]);
  useEffect(() => {
    engineRef.current?.setNormalize(settings.normalize);
  }, [settings.normalize]);
  useEffect(() => {
    engineRef.current?.setVolume(muted ? 0 : volume);
    if (previewAudioRef.current) previewAudioRef.current.volume = muted ? 0 : volume;
  }, [muted, volume]);

  // ---------- media session ----------
  useEffect(() => {
    bindMediaHandlers({
      play: () => {
        const key = currentKeyRef.current;
        if (!key) return;
        const track = libraryRef.current.tracks[key];
        if (track?.source === 'spotify') {
          if (spotifyPlayerRef.current) void spotifyPlayerRef.current.resume().catch((e) => fail(e, key));
          else void loadTrack(indexRef.current, true);
        } else if (playModeRef.current === 'spotify-external') {
          const url = playbackStatusRef.current?.externalUrl;
          if (url) window.open(url, '_blank', 'noopener,noreferrer');
        } else if (playModeRef.current === 'spotify-preview') {
          const audio = previewAudioRef.current;
          if (audio) void audio.play().catch((e) => fail(e, key));
          else void loadTrack(indexRef.current, true);
        } else if (playErrorRef.current) void loadTrack(indexRef.current, true);
        else void engineRef.current?.play();
      },
      pause: () => {
        const key = currentKeyRef.current;
        const track = key ? libraryRef.current.tracks[key] : null;
        if (track?.source === 'spotify') void spotifyPlayerRef.current?.pause().catch(() => undefined);
        else if (playModeRef.current === 'spotify-preview') previewAudioRef.current?.pause();
        else engineRef.current?.pause();
      },
      next: () => next(),
      previous: () => previous(),
      seek: (seconds) => seek(seconds),
    });
  }, [fail, loadTrack, next, previous, seek]);

  // ---------- backend health (live reconnect status) ----------
  const refreshBackend = useCallback(() => {
    let cancelled = false;
    void (async () => {
      try {
        const h = await api.health();
        if (cancelled) return;
        setHealth(h);
        setBackendError('');
      } catch (error) {
        if (cancelled) return;
        setHealth(null);
        setBackendError(errorInfo(error, 'BACKEND_UNREACHABLE', 'Cannot reach the Lumi backend.').message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const cancel = refreshBackend();
    const timer = window.setInterval(() => refreshBackend(), 30_000);
    return () => {
      cancel?.();
      window.clearInterval(timer);
    };
  }, [refreshBackend, settings.backendUrl]);

  // ---------- Google session validation ----------
  useEffect(() => {
    if (!sessionToken) {
      setUser(null);
      return;
    }
    let cancelled = false;
    void api
      .me(sessionToken)
      .then((res) => {
        if (!cancelled) setUser(res.user);
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          try {
            localStorage.removeItem(SESSION_KEY);
          } catch {
            /* ignore */
          }
          setSessionToken('');
          setUser(null);
          toast('Google session expired. Sign in again to sync settings.', 'info');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sessionToken, settings.backendUrl, toast]);

  // ---------- library sync helpers ----------
  const mergeIntoLibrary = useCallback((tracks: Track[], playlists: Playlist[]) => {
    setLibrary((prev) => {
      const nextTracks = { ...prev.tracks };
      for (const t of tracks) nextTracks[t.key] = t;
      const byKey = new Map(prev.playlists.map((p) => [p.key, p]));
      for (const p of playlists) byKey.set(p.key, p);
      return { ...prev, tracks: nextTracks, playlists: [...byKey.values()] };
    });
  }, []);

  const syncSpotify = useCallback(async () => {
    if (!getSpotifyToken()) {
      toast('Connect Spotify first.', 'info');
      return;
    }
    setSyncing(true);
    setSyncStep('Reading Spotify library…');
    try {
      const result = await importSpotifyLibrary((step) => setSyncStep(step));
      setSpotifyProfile(result.profile);
      mergeIntoLibrary(result.tracks, result.playlists);
      toast(`Spotify synced: ${result.tracks.length} tracks, ${result.playlists.length} playlists.`, 'success');
    } catch (error) {
      const info = errorInfo(error, 'SPOTIFY_SYNC_FAILED', 'Spotify sync failed.');
      if (info.code === 'SPOTIFY_NOT_CONNECTED' || (error instanceof ApiError && error.status === 401)) {
        clearSpotifyToken();
        setSpotifyProfile(null);
      }
      toast(info.message, 'error');
    } finally {
      setSyncing(false);
      setSyncStep('');
    }
  }, [mergeIntoLibrary, toast]);

  const importYtPlaylist = useCallback(async (input: string): Promise<string | null> => {
    const value = input.trim();
    if (!value) return null;
    setSyncing(true);
    setSyncStep('Reading YouTube Music playlist…');
    try {
      const res = await api.ytPlaylist(value);
      const tracks = res.playlist.tracks.map(ytTrack);
      const playlist: Playlist = {
        key: `ytmusic:playlist:${res.playlist.id}`,
        id: res.playlist.id,
        source: 'ytmusic',
        title: res.playlist.title,
        subtitle: res.playlist.subtitle || 'YouTube Music playlist',
        art: res.playlist.art || tracks[0]?.art || '',
        trackKeys: tracks.map((t) => t.key),
      };
      mergeIntoLibrary(tracks, [playlist]);
      toast(`Imported “${playlist.title}” (${tracks.length} tracks).`, 'success');
      return playlist.key;
    } catch (error) {
      toast(errorInfo(error, 'YT_IMPORT_FAILED', 'Playlist import failed.').message, 'error');
      return null;
    } finally {
      setSyncing(false);
      setSyncStep('');
    }
  }, [mergeIntoLibrary, toast]);

  const syncYoutubeLibrary = useCallback(async () => {
    if (!health) {
      toast('Start the Lumi backend first.', 'error');
      return;
    }
    setSyncing(true);
    try {
      if (health.youtubeMusic.libraryAccount) {
        setSyncStep('Reading your YouTube Music library…');
        const res = await api.ytLibrary();
        const items = res.items.filter((item) => item.kind === 'playlist').slice(0, 12);
        if (!items.length) {
          toast('Your YouTube Music library has no playlists to import.', 'info');
          return;
        }
        let imported = 0;
        let trackCount = 0;
        for (const item of items) {
          setSyncStep(`Importing “${item.title}”…`);
          try {
            const pl = await api.ytPlaylist(item.id);
            const tracks = pl.playlist.tracks.map(ytTrack);
            mergeIntoLibrary(tracks, [{
              key: `ytmusic:playlist:${pl.playlist.id}`,
              id: pl.playlist.id,
              source: 'ytmusic',
              title: pl.playlist.title,
              subtitle: pl.playlist.subtitle || 'YouTube Music playlist',
              art: pl.playlist.art || tracks[0]?.art || item.art || '',
              trackKeys: tracks.map((t) => t.key),
            }]);
            imported += 1;
            trackCount += tracks.length;
          } catch {
            /* skip playlists that are private or unavailable */
          }
        }
        toast(`YouTube Music library synced: ${imported} playlists, ${trackCount} tracks.`, 'success');
        return;
      }
      // Guest path: no Google or YouTube login. Refresh the playlists already saved in this library.
      const saved = libraryRef.current.playlists.filter((p) => p.source === 'ytmusic');
      if (!saved.length) {
        toast('No saved YouTube Music playlists yet. Import a playlist link or name (for example “Viva La Vida”) to keep it in your library. No Google login needed.', 'info');
        return;
      }
      let refreshed = 0;
      let trackCount = 0;
      for (const playlist of saved) {
        setSyncStep(`Refreshing “${playlist.title}”…`);
        try {
          const pl = await api.ytPlaylist(playlist.id);
          const tracks = pl.playlist.tracks.map(ytTrack);
          mergeIntoLibrary(tracks, [{
            key: `ytmusic:playlist:${pl.playlist.id}`,
            id: pl.playlist.id,
            source: 'ytmusic',
            title: pl.playlist.title || playlist.title,
            subtitle: pl.playlist.subtitle || playlist.subtitle || 'YouTube Music playlist',
            art: pl.playlist.art || tracks[0]?.art || playlist.art || '',
            trackKeys: tracks.map((t) => t.key),
          }]);
          refreshed += 1;
          trackCount += tracks.length;
        } catch {
          /* keep the saved copy when a playlist is unavailable right now */
        }
      }
      if (refreshed) {
        toast(`YouTube Music playlists refreshed: ${refreshed} playlists, ${trackCount} tracks. Saved without Google login.`, 'success');
      } else {
        toast('Your saved YouTube Music playlists stay in your library. None could be refreshed right now.', 'info');
      }
    } catch (error) {
      toast(errorInfo(error, 'YT_LIBRARY_FAILED', 'YouTube Music library sync failed.').message, 'error');
    } finally {
      setSyncing(false);
      setSyncStep('');
    }
  }, [health, mergeIntoLibrary, toast]);

  // ---------- first-launch OAuth callback handling ----------
  const bootRef = useRef(false);
  useEffect(() => {
    if (bootRef.current) return;
    bootRef.current = true;
    const url = new URL(window.location.href);
    const params = url.searchParams;
    const clean = () => window.history.replaceState({}, '', `${url.pathname}${url.hash}`);

    const session = params.get('session');
    const authError = params.get('auth_error');
    const code = params.get('code');
    const spotifyError = params.get('error');
    if (!session && !authError && !code && !spotifyError) return;

    if (session) {
      try {
        localStorage.setItem(SESSION_KEY, session);
      } catch {
        /* ignore */
      }
      setSessionToken(session);
    }
    if (authError) toast(`Google sign-in failed: ${authError}`, 'error');
    const redirectError = params.get('redirect_uri') ? 'Spotify redirect URI is not registered in the Spotify app.' : '';
    if (spotifyError) toast(`Spotify sign-in failed: ${spotifyError}`, 'error');
    clean();

    if (code) {
      setSpotifyBusy(true);
      void (async () => {
        try {
          const profile = await completeSpotifyAuth(`?${params.toString()}`);
          if (profile) {
            setSpotifyProfile(profile);
            toast(`Connected Spotify as ${profile.name}.`, 'success');
            await syncSpotify();
          }
        } catch (error) {
          const info = errorInfo(error, 'SPOTIFY_AUTH_FAILED', 'Spotify sign-in failed.');
          toast(redirectError || info.message, 'error');
        } finally {
          setSpotifyBusy(false);
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Prompt to connect libraries right after Google sign-in.
  useEffect(() => {
    if (!user) return;
    try {
      const key = `lumi.prompted.${user.id}`;
      if (!localStorage.getItem(key)) {
        localStorage.setItem(key, '1');
        setOnboardingOpen(true);
      }
    } catch {
      /* ignore */
    }
  }, [user]);

  // ---------- home feed ----------
  const refreshHome = useCallback(() => {
    let cancelled = false;
    setHomeStatus('loading');
    setHomeError('');
    void api
      .ytHome()
      .then((res) => {
        if (cancelled) return;
        setHomeShelves(res.shelves || []);
        setHomeStatus('ready');
      })
      .catch((error) => {
        if (cancelled) return;
        setHomeError(errorInfo(error, 'YT_HOME_FAILED', 'Could not load the YouTube Music home feed.').message);
        setHomeStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!health) {
      setHomeStatus('idle');
      return;
    }
    const cancel = refreshHome();
    return () => cancel?.();
  }, [health, settings.backendUrl, refreshHome]);

  // ---------- settings sync across devices (signed-in + live sync on) ----------
  const pushTimerRef = useRef(0);
  useEffect(() => {
    if (!sessionToken || !health || !settings.liveSync) return;
    let lastSeen = settingsUpdatedAt();
    let cancelled = false;
    const pull = async () => {
      try {
        const remote = await api.getRemoteSettings(sessionToken);
        if (cancelled || remote.settings == null) return;
        const changed = applyRemoteSettings(remote.settings as never, remote.updatedAt);
        if (changed) {
          lastSeen = settingsUpdatedAt();
          toast('Settings updated from another device.', 'info');
        }
      } catch {
        /* offline: next poll retries */
      }
    };
    void pull();
    let pushing = false;
    const unsubscribe = subscribeSettings(() => {
      const stamp = settingsUpdatedAt();
      if (pushing || stamp === lastSeen) return;
      lastSeen = stamp;
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = window.setTimeout(() => {
        pushing = true;
        void api
          .putRemoteSettings(sessionToken, getSettings(), stamp)
          .catch(() => undefined)
          .finally(() => {
            pushing = false;
          });
      }, 700);
    });
    const poll = window.setInterval(() => void pull(), 15_000);
    return () => {
      cancelled = true;
      unsubscribe();
      window.clearInterval(poll);
      window.clearTimeout(pushTimerRef.current);
    };
  }, [sessionToken, health, settings.liveSync, toast]);

  // ---------- cache cap ----------
  useEffect(() => {
    void cacheEnforceCap(settings.cacheCapMb * 1024 * 1024).then(() => refreshCacheInfo());
  }, [settings.cacheCapMb, refreshCacheInfo]);

  useEffect(() => {
    void refreshCacheInfo();
  }, [refreshCacheInfo]);

  const removeDownload = useCallback(async (key: string) => {
    await cacheDelete(key);
    if (preloadedRef.current?.key === key) clearPreloaded();
    if (blobUrlRef.current && currentKeyRef.current === key) {
      // Playing from cache: keep the blob URL alive until the track changes.
    }
    await refreshCacheInfo();
  }, [clearPreloaded, refreshCacheInfo]);

  const clearAllCache = useCallback(async () => {
    try {
      await cacheClear();
      await refreshCacheInfo();
      toast('Offline cache cleared.', 'success');
    } catch {
      toast('Could not clear the offline cache.', 'error');
    }
  }, [refreshCacheInfo, toast]);

  // ---------- account actions ----------
  const signInGoogle = useCallback(() => {
    if (!health) {
      toast(backendError || 'Start the Lumi backend first.', 'error');
      return;
    }
    if (!health.googleAuth.configured) {
      toast(health.googleAuth.hint || 'Google sign-in is not configured on the backend.', 'error');
      return;
    }
    window.location.assign(api.googleStartUrl(`${window.location.origin}${window.location.pathname}`));
  }, [backendError, health, toast]);

  const signOutGoogle = useCallback(() => {
    const token = sessionToken;
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
    setSessionToken('');
    setUser(null);
    if (token) void api.logout(token).catch(() => undefined);
    toast('Signed out of Google.', 'info');
  }, [sessionToken, toast]);

  const spotifyClientId = settings.spotifyClientId || envSpotify;

  const connectSpotify = useCallback(() => {
    if (!spotifyClientId) {
      toast('Add your Spotify client ID in Settings → Connections first.', 'error');
      return;
    }
    setSpotifyBusy(true);
    void beginSpotifyAuth(spotifyClientId).catch((error) => {
      setSpotifyBusy(false);
      toast(errorInfo(error, 'SPOTIFY_AUTH_FAILED', 'Could not start Spotify sign-in.').message, 'error');
    });
  }, [spotifyClientId, toast]);

  const disconnectSpotify = useCallback(() => {
    clearSpotifyToken();
    setSpotifyProfile(null);
    spotifyPlayerRef.current?.disconnect();
    spotifyPlayerRef.current = null;
    toast('Disconnected Spotify.', 'info');
  }, [toast]);

  const toggleLike = useCallback((key: string) => {
    const track = libraryRef.current.tracks[key];
    if (!track) return;
    const isLiked = libraryRef.current.liked.includes(key);
    setLibrary((prev) => ({
      ...prev,
      liked: isLiked ? prev.liked.filter((k) => k !== key) : [...prev.liked, key],
    }));
    if (track.source === 'spotify') void spotifySetSaved(track.id, !isLiked);
  }, []);

  const removePlaylist = useCallback((key: string) => {
    setLibrary((prev) => ({ ...prev, playlists: prev.playlists.filter((p) => p.key !== key) }));
  }, []);

  const addTracks = useCallback((tracks: Track[]) => {
    if (!tracks.length) return;
    setLibrary((prev) => {
      const nextTracks = { ...prev.tracks };
      for (const t of tracks) nextTracks[t.key] = t;
      return { ...prev, tracks: nextTracks };
    });
  }, []);

  const connections = useMemo<Connections>(() => {
    const google: ConnectionInfo = user
      ? { state: 'on', title: `Signed in as ${user.name}`, detail: user.email }
      : !health
        ? { state: 'error', title: 'Backend offline', detail: backendError || 'Start the Lumi backend to sign in.' }
        : health.googleAuth.configured
          ? { state: 'off', title: 'Not signed in', detail: 'Sign in with Google to sync settings across devices.' }
          : { state: 'unavailable', title: 'Google sign-in not configured', detail: health.googleAuth.hint || 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the backend.' };

    const ytmusic: ConnectionInfo = !health
      ? { state: 'error', title: 'Backend offline', detail: backendError || 'Start the Lumi backend to connect YouTube Music.' }
      : health.youtubeMusic.client !== 'ok'
        ? { state: 'error', title: 'YouTube Music unavailable', detail: health.youtubeMusic.client }
        : health.youtubeMusic.libraryAccount
          ? { state: 'on', title: 'YouTube Music library linked', detail: 'Your private playlists can be imported.' }
          : { state: 'off', title: 'YouTube Music public access', detail: health.youtubeMusic.libraryHint || 'Set YT_MUSIC_COOKIE to import your private library.' };

    const spotify: ConnectionInfo = spotifyProfile && getSpotifyToken()
      ? {
          state: 'on',
          title: `Connected as ${spotifyProfile.name}`,
          detail: spotifyProfile.product === 'premium' ? 'Premium: in-app playback is available.' : 'Free account: library import works, in-app playback needs Premium.',
        }
      : !spotifyClientId
        ? { state: 'unavailable', title: 'Spotify not configured', detail: 'Add a Spotify client ID in Settings → Connections (PKCE, no secret needed).' }
        : { state: 'off', title: 'Not connected', detail: 'Connect Spotify to import playlists and saved songs.' };

    return { google, ytmusic, spotify };
  }, [backendError, health, spotifyClientId, spotifyProfile, user]);

  const currentTrack = currentKey ? library.tracks[currentKey] ?? null : null;
  const cacheKeys = useMemo(() => new Set(cacheInfo.items.map((i) => i.key)), [cacheInfo.items]);

  const apiValue = useMemo<AppApi>(() => ({
    settings,
    updateSettings,
    health,
    backendError,
    backendAddress: backendLabel(),
    user,
    spotifyProfile,
    spotifyClientId,
    connections,
    onboardingOpen,
    setOnboardingOpen,
    signInGoogle,
    signOutGoogle,
    connectSpotify,
    disconnectSpotify,
    refreshBackend,
    syncYoutubeLibrary,
    syncSpotify,
    syncing: syncing || spotifyBusy,
    syncStep,
    homeShelves,
    homeStatus,
    homeError,
    refreshHome,
    library,
    importYtPlaylist,
    removePlaylist,
    toggleLike,
    addTracks,
    queue,
    queueIndex,
    currentTrack,
    isPlaying,
    buffering,
    playError,
    playbackStatus,
    dismissError,
    repeat,
    shuffle,
    volume,
    muted,
    playTracks,
    playPlaylist,
    playQueueKeys,
    playAt,
    togglePlay,
    next,
    previous,
    seek,
    retire,
    setRepeat,
    toggleShuffle,
    setVolume,
    toggleMute,
    addToQueue,
    removeFromQueue,
    clearQueue,
    getPosition,
    getDuration,
    refreshQueueOrder,
    cacheItems: cacheInfo.items,
    cacheBytes: cacheInfo.totalBytes,
    cacheKeys,
    downloadTrack,
    removeDownload,
    clearAllCache,
    toasts,
    toast,
  }), [
    settings, health, backendError, user, spotifyProfile, spotifyClientId, connections, onboardingOpen, signInGoogle,
    signOutGoogle, connectSpotify, disconnectSpotify, refreshBackend, syncYoutubeLibrary, syncSpotify, syncing, syncStep,
    homeShelves, homeStatus, homeError, refreshHome, library, importYtPlaylist, removePlaylist, toggleLike, addTracks,
    queue, queueIndex, currentTrack, isPlaying, buffering, playError, playbackStatus, dismissError, repeat, shuffle, volume, muted, playTracks,
    playPlaylist, playQueueKeys, playAt, togglePlay, next, previous, seek, retire, setRepeat, toggleShuffle, setVolume,
    toggleMute, addToQueue, removeFromQueue, clearQueue, getPosition, getDuration, refreshQueueOrder, cacheInfo, cacheKeys,
    downloadTrack, removeDownload, clearAllCache, toasts, toast,
  ]);

  return <AppCtx.Provider value={apiValue}>{children}</AppCtx.Provider>;
}

export type { Source as AppSource };
