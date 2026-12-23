import type { Source } from '../lib/types';

export function SpotifyIcon({ size = 18, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0Zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02Zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2Zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3Z" />
    </svg>
  );
}

export function YTMusicIcon({ size = 20, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#FF3B30" />
      <circle cx="12" cy="12" r="6.6" fill="none" stroke="#fff" strokeWidth="1.7" />
      <path d="M10.1 8.7 15.7 12l-5.6 3.3V8.7Z" fill="#fff" />
    </svg>
  );
}

export function SourceIcon({ source, size = 15 }: { source: Source; size?: number }) {
  return source === 'spotify' ? <SpotifyIcon size={size} /> : <YTMusicIcon size={size + 1} />;
}

export function SourceBadge({ source, label = true }: { source: Source; label?: boolean }) {
  return (
    <span className={`source-badge source-${source}`} title={source === 'spotify' ? 'Spotify' : 'YouTube Music'}>
      <SourceIcon source={source} size={13} />
      {label && <span>{source === 'spotify' ? 'Spotify' : 'YouTube Music'}</span>}
    </span>
  );
}

export function LogoMark({ small = false }: { small?: boolean }) {
  return (
    <span className={`logo-mark ${small ? 'logo-mark--small' : ''}`} aria-hidden="true">
      <span className="logo-mark-glare" />
      <svg viewBox="0 0 32 32" width="100%" height="100%">
        <path d="M8 17.5c0-4.7 3.3-8.5 7.6-8.5 3 0 5 1.6 6.1 4.2.5-3 2.4-4.9 5-4.9 2.6 0 4.4 2.1 4.4 5.4 0 5.4-4.7 9.8-11 9.8-6.9 0-12.1-2.6-12.1-6Z" fill="white" />
      </svg>
    </span>
  );
}

export function Equalizer({ active = true, small = false }: { active?: boolean; small?: boolean }) {
  return (
    <span className={`equalizer ${active ? 'is-active' : ''} ${small ? 'is-small' : ''}`} aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}
