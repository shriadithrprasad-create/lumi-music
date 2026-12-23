import { getSettings } from './settings';
import type { Health, RawBrowse, RawTrack, Shelf, User, YtPlaylistResponse } from './types';

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

/** True inside the Tauri desktop shell, where bundled files have no web origin. */
function isTauri(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { __TAURI_INTERNALS__?: unknown };
  return Boolean(w.__TAURI_INTERNALS__) || window.location.protocol === 'tauri:';
}

function base(): string {
  const configured = getSettings().backendUrl;
  const env = (import.meta.env.VITE_API_URL as string | undefined) || '';
  const chosen = (configured || env || '').trim().replace(/\/$/, '');
  // Desktop app: the bundled UI is not served by the backend, so default to the local server.
  if (!chosen && isTauri()) return 'http://localhost:8787';
  return chosen;
}

/** Absolute or same-origin URL for a backend path. Empty base = same origin. */
export function apiUrl(path: string): string {
  return `${base()}${path}`;
}

export function backendLabel(): string {
  const b = base();
  return b || (typeof window !== 'undefined' ? window.location.origin : 'same origin');
}

export function isNativeShell(): boolean {
  return isTauri();
}

export function audioUrl(videoId: string, quality: string): string {
  return apiUrl(`/api/yt/audio/${encodeURIComponent(videoId)}?quality=${encodeURIComponent(quality)}`);
}

async function request<T>(path: string, init?: RequestInit, token?: string): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let res: Response;
  try {
    res = await fetch(apiUrl(path), { ...init, headers });
  } catch {
    throw new ApiError('BACKEND_UNREACHABLE', `Cannot reach the Lumi backend at ${backendLabel()}. Start the server (npm run server) or set the backend URL in Settings.`);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON response */
  }
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(err?.code || `HTTP_${res.status}`, err?.message || `Backend answered ${res.status}.`, res.status);
  }
  return body as T;
}

/** Downloads the first bytes of a stream to surface backend error codes before playback. */
export async function checkStream(url: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Range: 'bytes=0-1' } });
  } catch {
    throw new ApiError('BACKEND_UNREACHABLE', 'Cannot reach the Lumi backend to resolve the audio stream.');
  }
  if (res.ok || res.status === 206) {
    try {
      await res.body?.cancel();
    } catch {
      /* ignore */
    }
    return;
  }
  let body: { error?: { code?: string; message?: string } } | null = null;
  try {
    body = await res.json();
  } catch {
    /* ignore */
  }
  throw new ApiError(body?.error?.code || `HTTP_${res.status}`, body?.error?.message || `Audio stream failed with status ${res.status}.`, res.status);
}

export const api = {
  health: () => request<Health>('/api/health'),
  ytHome: () => request<{ shelves: Shelf[] }>('/api/yt/home'),
  ytSearch: (query: string) => request<{ tracks: RawTrack[] }>(`/api/yt/search?q=${encodeURIComponent(query)}`),
  ytPlaylist: (input: string) => request<YtPlaylistResponse>(`/api/yt/playlist?url=${encodeURIComponent(input)}`),
  ytLibrary: () => request<{ items: RawBrowse[] }>('/api/yt/library'),
  googleStartUrl(redirect: string) {
    return apiUrl(`/api/auth/google/start?redirect=${encodeURIComponent(redirect)}`);
  },
  me: (token: string) => request<{ user: User }>('/api/auth/me', undefined, token),
  logout: (token: string) => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token),
  getRemoteSettings: (token: string) =>
    request<{ settings: Record<string, unknown> | null; updatedAt: number }>('/api/settings', undefined, token),
  putRemoteSettings: (token: string, settings: unknown, updatedAt: number) =>
    request<{ settings: unknown; updatedAt: number }>('/api/settings', { method: 'PUT', body: JSON.stringify({ settings, updatedAt }) }, token),
};
