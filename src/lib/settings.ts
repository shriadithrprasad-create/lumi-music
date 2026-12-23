import { useSyncExternalStore } from 'react';
import type { Quality } from './types';

export interface Settings {
  // Audio quality per connection type
  qualityWifi: Quality;
  qualityMobile: Quality;
  // Playback processing
  normalize: boolean;
  gapless: boolean;
  crossfade: number;
  speed: number;
  preservePitch: boolean;
  // Downloads and cache
  autoCacheWifi: boolean;
  cacheCapMb: number;
  offlineOnly: boolean;
  // Content and account
  explicitFilter: boolean;
  restrictedMode: boolean;
  watchHistory: boolean;
  searchHistory: boolean;
  dataSaver: boolean;
  // Ambient and UI
  ambient: boolean;
  ambientIntensity: number;
  reduceMotion: boolean;
  waveProgress: boolean;
  // Connections
  backendUrl: string;
  spotifyClientId: string;
  spotifyFallback: boolean;
  liveSync: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  qualityWifi: 'high',
  qualityMobile: 'normal',
  normalize: true,
  gapless: true,
  crossfade: 0,
  speed: 1,
  preservePitch: true,
  autoCacheWifi: false,
  cacheCapMb: 1024,
  offlineOnly: false,
  explicitFilter: false,
  restrictedMode: false,
  watchHistory: true,
  searchHistory: true,
  dataSaver: false,
  ambient: true,
  ambientIntensity: 70,
  reduceMotion: false,
  waveProgress: true,
  backendUrl: '',
  spotifyClientId: '',
  spotifyFallback: true,
  liveSync: true,
};

const KEY = 'lumi.settings.v1';

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitize(input: Partial<Settings>): Settings {
  const s = { ...DEFAULT_SETTINGS, ...input };
  const quality = (q: unknown, fallback: Quality): Quality =>
    q === 'low' || q === 'normal' || q === 'high' || q === 'lossless' ? q : fallback;
  return {
    ...s,
    qualityWifi: quality(s.qualityWifi, DEFAULT_SETTINGS.qualityWifi),
    qualityMobile: quality(s.qualityMobile, DEFAULT_SETTINGS.qualityMobile),
    crossfade: clamp(s.crossfade, 0, 12, 0),
    speed: clamp(s.speed, 0.5, 2, 1),
    cacheCapMb: Math.round(clamp(s.cacheCapMb, 100, 20480, 1024)),
    ambientIntensity: Math.round(clamp(s.ambientIntensity, 0, 100, 70)),
    normalize: Boolean(s.normalize),
    gapless: Boolean(s.gapless),
    preservePitch: Boolean(s.preservePitch),
    autoCacheWifi: Boolean(s.autoCacheWifi),
    offlineOnly: Boolean(s.offlineOnly),
    explicitFilter: Boolean(s.explicitFilter),
    restrictedMode: Boolean(s.restrictedMode),
    watchHistory: Boolean(s.watchHistory),
    searchHistory: Boolean(s.searchHistory),
    dataSaver: Boolean(s.dataSaver),
    ambient: Boolean(s.ambient),
    reduceMotion: Boolean(s.reduceMotion),
    waveProgress: Boolean(s.waveProgress),
    spotifyFallback: s.spotifyFallback !== false,
    liveSync: Boolean(s.liveSync),
    backendUrl: String(s.backendUrl || '').trim().replace(/\/$/, ''),
    spotifyClientId: String(s.spotifyClientId || '').trim(),
  };
}

function readStored(): { settings: Settings; updatedAt: number } {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { settings: sanitize({}), updatedAt: 0 };
    const parsed = JSON.parse(raw);
    return { settings: sanitize(parsed.settings || {}), updatedAt: Number(parsed.updatedAt) || 0 };
  } catch {
    return { settings: sanitize({}), updatedAt: 0 };
  }
}

let current = readStored();
const listeners = new Set<() => void>();
function emit() {
  for (const listener of listeners) listener();
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ settings: current.settings, updatedAt: current.updatedAt }));
  } catch {
    /* storage may be blocked; settings stay in memory */
  }
}

export function getSettings(): Settings {
  return current.settings;
}

export function settingsUpdatedAt(): number {
  return current.updatedAt;
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function updateSettings(patch: Partial<Settings>): void {
  current = { settings: sanitize({ ...current.settings, ...patch }), updatedAt: Date.now() };
  persist();
  emit();
}

/** Applies settings pulled from another device. Returns true when they were newer. */
export function applyRemoteSettings(remote: Partial<Settings>, remoteAt: number): boolean {
  if (!remoteAt || remoteAt <= current.updatedAt) return false;
  current = { settings: sanitize({ ...current.settings, ...remote }), updatedAt: remoteAt };
  persist();
  emit();
  return true;
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribeSettings, getSettings, getSettings);
}

/** Wi-Fi quality, lowered to data-saver limits when data saver is on. */
export function effectiveQuality(settings: Settings, wifi: boolean): Quality {
  if (settings.dataSaver) {
    return wifi ? (settings.qualityWifi === 'low' ? 'low' : 'normal') : 'low';
  }
  return wifi ? settings.qualityWifi : settings.qualityMobile;
}

export type ConnectionType = 'wifi' | 'mobile' | 'unknown';

export function connectionType(): ConnectionType {
  const conn = (navigator as unknown as { connection?: { type?: string; saveData?: boolean } }).connection;
  const type = conn?.type;
  if (type === 'wifi' || type === 'ethernet') return 'wifi';
  if (type === 'cellular') return 'mobile';
  // Desktop browsers without the Network Information API: treat as unmetered.
  if (typeof window !== 'undefined' && !conn) return 'wifi';
  return 'unknown';
}
