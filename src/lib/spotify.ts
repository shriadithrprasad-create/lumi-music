// Spotify integration: OAuth 2.0 PKCE (public client, no secret), Web API library
// import and the Web Playback SDK for in-app playback (requires Spotify Premium).
import { ApiError } from './backend';
import { cleanTitle, trackKey, type Playlist, type RawTrack, type Track } from './types';

const TOKEN_KEY = 'lumi.spotify.v1';
const PKCE_KEY = 'lumi.spotify.pkce';
const SCOPES = [
  'user-read-private',
  'user-read-email',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
  'user-library-modify',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'streaming',
].join(' ');

export interface SpotifyToken {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  clientId: string;
}

export interface SpotifyProfile {
  id: string;
  name: string;
  product?: string;
  image?: string;
}

export interface SpotifyImport {
  profile: SpotifyProfile;
  tracks: Track[];
  playlists: Playlist[];
}

export function spotifyRedirectUri(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

export function getSpotifyToken(): SpotifyToken | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SpotifyToken;
    return parsed?.refreshToken ? parsed : null;
  } catch {
    return null;
  }
}

function storeToken(token: SpotifyToken): void {
  try {
    localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
  } catch {
    /* ignore */
  }
}

export function clearSpotifyToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem('lumi.spotify.profile');
  } catch {
    /* ignore */
  }
}

export function getStoredSpotifyProfile(): SpotifyProfile | null {
  try {
    const raw = localStorage.getItem('lumi.spotify.profile');
    return raw ? (JSON.parse(raw) as SpotifyProfile) : null;
  } catch {
    return null;
  }
}

function storeProfile(profile: SpotifyProfile): void {
  try {
    localStorage.setItem('lumi.spotify.profile', JSON.stringify(profile));
  } catch {
    /* ignore */
  }
}

function randomString(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('');
}

function base64Url(bytes: Uint8Array): string {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

/** Sends the browser to Spotify's consent page. Returns false when PKCE crypto is unavailable. */
export async function beginSpotifyAuth(clientId: string): Promise<boolean> {
  if (!clientId) throw new ApiError('SPOTIFY_NOT_CONFIGURED', 'Add a Spotify client ID in Settings first.');
  if (!crypto.subtle) {
    throw new ApiError('SPOTIFY_INSECURE_ORIGIN', 'Spotify sign-in needs a secure origin (https or localhost) for PKCE encryption.');
  }
  const verifier = randomString(96);
  const state = randomString(24);
  const challenge = await challengeFor(verifier);
  sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, clientId }));
  const url = new URL('https://accounts.spotify.com/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', spotifyRedirectUri());
  url.searchParams.set('scope', SCOPES);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('state', state);
  window.location.assign(url.toString());
  return true;
}

async function tokenRequest(body: Record<string, string>): Promise<SpotifyToken> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError('SPOTIFY_TOKEN_FAILED', data.error_description || data.error || `Spotify token request failed (${res.status}).`, res.status);
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || body.refresh_token || '',
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    clientId: body.client_id,
  };
}

/** Handles the ?code=&state= redirect from Spotify. Returns null when there is no callback. */
export async function completeSpotifyAuth(search: string): Promise<SpotifyProfile | null> {
  const params = new URLSearchParams(search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');
  if (!code && !error) return null;
  if (error) throw new ApiError('SPOTIFY_AUTH_DENIED', `Spotify sign-in was cancelled (${error}).`);
  let saved: { verifier: string; state: string; clientId: string } | null = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(PKCE_KEY) || 'null');
  } catch {
    saved = null;
  }
  if (!saved || saved.state !== state) throw new ApiError('SPOTIFY_STATE_MISMATCH', 'Spotify sign-in state did not match. Start the sign-in again.');
  const token = await tokenRequest({
    grant_type: 'authorization_code',
    code: code as string,
    redirect_uri: spotifyRedirectUri(),
    client_id: saved.clientId,
    code_verifier: saved.verifier,
  });
  sessionStorage.removeItem(PKCE_KEY);
  storeToken(token);
  return fetchSpotifyProfile();
}

export async function getAccessToken(): Promise<string> {
  const token = getSpotifyToken();
  if (!token) throw new ApiError('SPOTIFY_NOT_CONNECTED', 'Connect your Spotify account first.');
  if (Date.now() < token.expiresAt - 60_000) return token.accessToken;
  const fresh = await tokenRequest({ grant_type: 'refresh_token', refresh_token: token.refreshToken, client_id: token.clientId });
  storeToken(fresh);
  return fresh.accessToken;
}

async function spotifyFetch<T>(path: string, init?: RequestInit, retry = true): Promise<T> {
  const token = await getAccessToken();
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    ...init,
    headers: { ...(init?.headers || {}), Authorization: `Bearer ${token}` },
  });
  if (res.status === 401 && retry) {
    const stored = getSpotifyToken();
    if (stored) {
      storeToken({ ...stored, expiresAt: 0 });
      return spotifyFetch<T>(path, init, false);
    }
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data?.error?.message || `Spotify answered ${res.status}.`;
    throw new ApiError(res.status === 403 ? 'SPOTIFY_FORBIDDEN' : 'SPOTIFY_ERROR', message, res.status);
  }
  return data as T;
}

export async function fetchSpotifyProfile(): Promise<SpotifyProfile> {
  const me = await spotifyFetch<{ id: string; display_name?: string; product?: string; images?: { url: string }[] }>('/me');
  const profile: SpotifyProfile = {
    id: me.id,
    name: me.display_name || 'Spotify user',
    product: me.product,
    image: me.images?.[0]?.url,
  };
  storeProfile(profile);
  return profile;
}

interface SpotifyTrackObject {
  id?: string | null;
  name?: string;
  duration_ms?: number;
  is_local?: boolean;
  artists?: { name: string }[];
  album?: { name?: string; images?: { url: string }[] };
}

function mapSpotifyTrack(raw: SpotifyTrackObject | null | undefined): Track | null {
  if (!raw || !raw.id || raw.is_local) return null;
  return {
    key: trackKey('spotify', raw.id),
    id: raw.id,
    source: 'spotify',
    title: raw.name || 'Unknown title',
    artist: raw.artists?.map((a) => a.name).join(', ') || 'Unknown artist',
    album: raw.album?.name || '',
    duration: Math.round((raw.duration_ms || 0) / 1000),
    art: raw.album?.images?.[0]?.url || '',
  };
}

function playlistItemsPath(id: string, offset: number): string[] {
  return [`/playlists/${id}/items?limit=100&offset=${offset}`, `/playlists/${id}/tracks?limit=100&offset=${offset}`];
}

interface Paged<T> {
  items: T[];
  next?: string | null;
  total?: number;
}

/** Imports playlists, saved songs and profile from the Spotify Web API. */
export async function importSpotifyLibrary(onStep?: (text: string) => void): Promise<SpotifyImport> {
  onStep?.('Reading Spotify profile…');
  const profile = await fetchSpotifyProfile();
  const tracks = new Map<string, Track>();
  const playlists: Playlist[] = [];
  const put = (raw: SpotifyTrackObject | null | undefined): string => {
    const track = mapSpotifyTrack(raw);
    if (!track) return '';
    tracks.set(track.key, track);
    return track.key;
  };

  onStep?.('Reading saved songs…');
  try {
    for (let offset = 0; offset < 300; offset += 50) {
      const page = await spotifyFetch<Paged<{ track?: SpotifyTrackObject; item?: SpotifyTrackObject }>>(`/me/tracks?limit=50&offset=${offset}`);
      const items = page.items || [];
      for (const entry of items) put(entry.track || entry.item);
      if (items.length < 50) break;
    }
  } catch (error) {
    if (!(error instanceof ApiError) || error.status >= 500) throw error;
  }

  onStep?.('Reading playlists…');
  const page = await spotifyFetch<Paged<{ id: string; name: string; description?: string; images?: { url: string }[]; owner?: { display_name?: string }; items?: { total?: number } }>>('/me/playlists?limit=50');
  for (const pl of page.items || []) {
    onStep?.(`Reading playlist “${pl.name}”…`);
    const trackKeys: string[] = [];
    try {
      let offset = 0;
      while (offset < 300) {
        let items: { track?: SpotifyTrackObject; item?: SpotifyTrackObject }[] = [];
        const [primary, fallback] = playlistItemsPath(pl.id, offset);
        try {
          const res = await spotifyFetch<Paged<{ track?: SpotifyTrackObject; item?: SpotifyTrackObject }>>(primary);
          items = res.items || [];
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) {
            const res = await spotifyFetch<Paged<{ track?: SpotifyTrackObject; item?: SpotifyTrackObject }>>(fallback);
            items = res.items || [];
          } else {
            throw error;
          }
        }
        for (const entry of items) {
          const key = put(entry.track || entry.item);
          if (key) trackKeys.push(key);
        }
        if (items.length < 100) break;
        offset += 100;
      }
    } catch (error) {
      // A single unavailable playlist must not abort the whole import.
      if (!(error instanceof ApiError)) throw error;
    }
    playlists.push({
      key: `spotify:playlist:${pl.id}`,
      id: pl.id,
      source: 'spotify',
      title: pl.name,
      subtitle: pl.owner?.display_name ? `Spotify · ${pl.owner.display_name}` : 'Spotify playlist',
      art: pl.images?.[0]?.url || '',
      trackKeys,
    });
  }
  return { profile, tracks: [...tracks.values()], playlists: playlists.filter((p) => p.trackKeys.length > 0) };
}

/** Syncs the like state of a Spotify track back to "Your Library" when possible. */
export async function spotifySetSaved(trackId: string, saved: boolean): Promise<void> {
  if (!getSpotifyToken()) return;
  try {
    await spotifyFetch(`/me/tracks?ids=${encodeURIComponent(trackId)}`, { method: saved ? 'PUT' : 'DELETE' });
  } catch {
    /* best effort: liking stays local when the token lacks scope or the network is down */
  }
}

// ---------- Playback fallback matching (used when YouTube Music blocks a stream) ----------

export interface SpotifyMatch {
  id: string;
  title: string;
  artist: string;
  album: string;
  art: string;
  duration: number;
  previewUrl: string;
  externalUrl: string;
}

/** True when a Spotify token is stored (a connected Spotify account is needed for fallback playback). */
export function hasSpotifySession(): boolean {
  return Boolean(getSpotifyToken());
}

interface SpotifySearchTrack {
  id?: string | null;
  name?: string;
  duration_ms?: number;
  preview_url?: string | null;
  external_urls?: { spotify?: string };
  artists?: { name: string }[];
  album?: { name?: string; images?: { url: string }[] };
}

function matchTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((token) => token.length > 1);
}

function spotifyMatchScore(title: string, artist: string, raw: SpotifySearchTrack): number {
  const wantTitle = matchTokens(cleanTitle(title, artist));
  const wantArtist = matchTokens(artist);
  const gotTitle = matchTokens(raw.name || '');
  const gotArtist = matchTokens((raw.artists || []).map((a) => a.name).join(' '));
  const overlap = (want: string[], got: string[]) =>
    want.length ? want.filter((token) => got.includes(token)).length / want.length : 0;
  const titleScore = overlap(wantTitle, gotTitle);
  const artistScore = wantArtist.length ? overlap(wantArtist, gotArtist) : 0.5;
  return titleScore * 0.72 + artistScore * 0.28;
}

/** Searches Spotify for the closest track match. Returns null when no confident match is found. */
export async function searchSpotifyTrack(title: string, artist: string): Promise<SpotifyMatch | null> {
  if (!getSpotifyToken()) return null;
  const core = cleanTitle(title, artist);
  const attempts = [`track:${core}${artist ? ` artist:${artist}` : ''}`, `${core} ${artist}`.trim()];
  for (const q of attempts) {
    try {
      const res = await spotifyFetch<{ tracks?: { items?: (SpotifySearchTrack | null)[] } }>(
        `/search?q=${encodeURIComponent(q)}&type=track&limit=8`,
      );
      const items = (res.tracks?.items || []).filter((item): item is SpotifySearchTrack => Boolean(item && item.id));
      if (!items.length) continue;
      const ranked = items
        .map((item) => ({ item, score: spotifyMatchScore(title, artist, item) }))
        .sort((a, b) => b.score - a.score);
      const best = ranked[0];
      if (!best || best.score < 0.45) continue;
      const raw = best.item;
      return {
        id: raw.id as string,
        title: raw.name || core,
        artist: (raw.artists || []).map((a) => a.name).join(', ') || artist,
        album: raw.album?.name || '',
        art: raw.album?.images?.[0]?.url || '',
        duration: Math.round((raw.duration_ms || 0) / 1000),
        previewUrl: raw.preview_url || '',
        externalUrl: raw.external_urls?.spotify || `https://open.spotify.com/track/${raw.id}`,
      };
    } catch {
      /* try the next query form; auth or network errors end with null */
    }
  }
  return null;
}

// ---------- Web Playback SDK (in-app Spotify playback, Premium only) ----------

export interface SpotifySdkState {
  paused: boolean;
  position: number;
  duration: number;
  trackId: string;
}

interface SdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(event: string, cb: (payload: unknown) => void): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
  seek(positionMs: number): Promise<void>;
}

let sdkPromise: Promise<void> | null = null;

function loadSdk(): Promise<void> {
  if ((window as unknown as { Spotify?: unknown }).Spotify) return Promise.resolve();
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.async = true;
    const timer = window.setTimeout(() => reject(new ApiError('SPOTIFY_SDK_TIMEOUT', 'The Spotify player SDK did not load. Check your network.')), 15000);
    (window as unknown as { onSpotifyWebPlaybackSDKReady?: () => void }).onSpotifyWebPlaybackSDKReady = () => {
      window.clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      reject(new ApiError('SPOTIFY_SDK_FAILED', 'The Spotify player SDK script could not be loaded.'));
    };
    document.body.appendChild(script);
  }).catch((error) => {
    sdkPromise = null;
    throw error;
  });
  return sdkPromise;
}

async function sdkFetch(path: string, init?: RequestInit): Promise<void> {
  const token = await getAccessToken();
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    ...init,
    headers: { ...(init?.headers || {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError('SPOTIFY_PLAYBACK_FAILED', data?.error?.message || `Spotify playback request failed (${res.status}).`, res.status);
  }
}

export class SpotifySdkPlayer {
  private player: SdkPlayer | null = null;
  private deviceId = '';
  private readyWaiters: ((id: string) => void)[] = [];

  constructor(
    private handlers: {
      onState: (state: SpotifySdkState) => void;
      onError: (code: string, message: string) => void;
    },
  ) {}

  async connect(): Promise<void> {
    if (this.player) return;
    await loadSdk();
    const Spotify = (window as unknown as { Spotify: { Player: new (opts: Record<string, unknown>) => SdkPlayer } }).Spotify;
    const player = new Spotify.Player({
      name: 'Lumi Music',
      getOAuthToken: (cb: (token: string) => void) => {
        getAccessToken().then(cb).catch(() => undefined);
      },
      volume: 1,
    });
    this.player = player;
    player.addListener('ready', (payload) => {
      this.deviceId = (payload as { device_id: string }).device_id;
      for (const waiter of this.readyWaiters) waiter(this.deviceId);
      this.readyWaiters = [];
    });
    player.addListener('player_state_changed', (state) => {
      if (!state) return;
      const s = state as { paused: boolean; position: number; duration: number; track_window?: { current_track?: { id?: string } } };
      this.handlers.onState({
        paused: s.paused,
        position: (s.position || 0) / 1000,
        duration: (s.duration || 0) / 1000,
        trackId: s.track_window?.current_track?.id || '',
      });
    });
    player.addListener('initialization_error', (payload) => this.handlers.onError('SPOTIFY_SDK_ERROR', (payload as { message: string }).message));
    player.addListener('authentication_error', (payload) => this.handlers.onError('SPOTIFY_AUTH_ERROR', (payload as { message: string }).message));
    player.addListener('account_error', (payload) =>
      this.handlers.onError('SPOTIFY_PREMIUM_REQUIRED', `${(payload as { message?: string }).message || 'Spotify refused playback'} Spotify in-app playback needs Premium. Library import still works.`),
    );
    await player.connect();
  }

  private waitReady(timeoutMs = 15000): Promise<string> {
    if (this.deviceId) return Promise.resolve(this.deviceId);
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new ApiError('SPOTIFY_DEVICE_TIMEOUT', 'Spotify did not offer a playback device in time. Try again.')), timeoutMs);
      this.readyWaiters.push((id) => {
        window.clearTimeout(timer);
        resolve(id);
      });
    });
  }

  async play(trackId: string): Promise<void> {
    await this.connect();
    const deviceId = await this.waitReady();
    await sdkFetch(`/me/player/play?device_id=${encodeURIComponent(deviceId)}`, {
      method: 'PUT',
      body: JSON.stringify({ uris: [`spotify:track:${trackId}`] }),
    });
  }

  async resume(): Promise<void> {
    await this.player?.resume();
  }

  async pause(): Promise<void> {
    await this.player?.pause();
  }

  async seek(seconds: number): Promise<void> {
    await this.player?.seek(Math.max(0, seconds * 1000));
  }

  disconnect(): void {
    try {
      this.player?.disconnect();
    } catch {
      /* ignore */
    }
    this.player = null;
    this.deviceId = '';
  }
}
