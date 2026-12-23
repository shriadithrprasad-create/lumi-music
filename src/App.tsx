import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  CircleCheck,
  Clock3,
  CloudDownload,
  Download,
  Heart,
  Home,
  Info,
  Library,
  ListPlus,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  UserRound,
  WifiOff,
  X,
} from 'lucide-react';
import { api, backendLabel } from './lib/backend';
import { useSettings } from './lib/settings';
import { AppProvider, useApp } from './lib/store';
import { formatBytes, formatTime, ytTrack, type Page, type RawBrowse, type Track } from './lib/types';
import AmbientLayer, { useTrackTint } from './components/Ambient';
import { LogoMark, SourceBadge, SourceIcon } from './components/Brand';
import { NowPlaying } from './components/NowPlaying';
import { Onboarding } from './components/Onboarding';
import { MobileNav, PlayerDock } from './components/PlayerDock';
import { SettingsSheet } from './components/SettingsSheet';

const spring = { type: 'spring' as const, stiffness: 300, damping: 32, mass: 0.9 };

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return 'Late night listening';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

function Cover({
  art,
  title,
  className = '',
}: {
  art?: string;
  title: string;
  className?: string;
}) {
  if (!art) {
    return (
      <span className={`cover-fallback ${className}`} aria-label={title}>
        <LogoMark small />
      </span>
    );
  }
  return <img className={className} src={art} alt={`${title} cover`} loading="lazy" draggable={false} referrerPolicy="no-referrer" />;
}

function EmptyState({
  icon,
  title,
  body,
  children,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty glass">
      <span className="empty-icon">{icon}</span>
      <h3>{title}</h3>
      <p>{body}</p>
      {children && <div className="empty-actions">{children}</div>}
    </div>
  );
}

function SongRow({ track, index, onPlay, highlight = false }: { track: Track; index: number; onPlay: () => void; highlight?: boolean }) {
  const app = useApp();
  const active = app.currentTrack?.key === track.key;
  const liked = app.library.liked.includes(track.key);
  const cached = app.cacheKeys.has(track.key);
  const [saving, setSaving] = useState(false);

  return (
    <li className={`song-row glass ${active ? 'is-active' : ''} ${highlight ? 'is-highlight' : ''}`}>
      <span className="song-index" aria-hidden="true">
        {active && app.isPlaying ? (
          <span className="playing-bars">
            <span />
            <span />
            <span />
          </span>
        ) : (
          index + 1
        )}
      </span>
      <button className="song-main" onClick={onPlay} aria-label={`Play ${track.title} by ${track.artist}`}>
        <span className="song-art">
          <Cover art={track.art} title={track.title} />
          <span className="song-art-play">
            <Play size={16} fill="currentColor" />
          </span>
        </span>
        <span className="song-text">
          <span className="song-title">{track.title}</span>
          <span className="song-artist">
            <SourceIcon source={track.source} size={11} />
            {track.artist}
            {track.album ? ` · ${track.album}` : ''}
          </span>
        </span>
        <span className="song-time">{formatTime(track.duration)}</span>
      </button>
      <span className="song-actions">
        <button
          className={`lg-icon-btn ${liked ? 'is-liked' : ''}`}
          onClick={() => app.toggleLike(track.key)}
          aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
          aria-pressed={liked}
        >
          <Heart size={16} fill={liked ? 'currentColor' : 'none'} />
        </button>
        <button className="lg-icon-btn" onClick={() => app.addToQueue(track.key, true)} aria-label={`Play ${track.title} next`} title="Play next">
          <ListPlus size={17} />
        </button>
        {track.source === 'ytmusic' ? (
          <button
            className={`lg-icon-btn ${cached ? 'is-cached' : ''}`}
            onClick={async () => {
              if (cached || saving) return;
              setSaving(true);
              await app.downloadTrack(track.key);
              setSaving(false);
            }}
            aria-label={cached ? `${track.title} is saved offline` : `Download ${track.title} for offline play`}
            title={cached ? 'Saved offline' : 'Download for offline play'}
          >
            {saving ? <span className="spinner spinner--sm" /> : cached ? <CircleCheck size={17} /> : <Download size={17} />}
          </button>
        ) : (
          <span className="song-spotify-tag" title="Spotify tracks play through the Spotify Player SDK">
            Spotify
          </span>
        )}
      </span>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Sidebar + Topbar                                                    */
/* ------------------------------------------------------------------ */

const NAV: { page: Page; label: string; icon: ReactNode }[] = [
  { page: 'home', label: 'Home', icon: <Home size={19} /> },
  { page: 'search', label: 'Search', icon: <Search size={19} /> },
  { page: 'library', label: 'Library', icon: <Library size={19} /> },
];

function Sidebar({
  page,
  onNavigate,
  onOpenSettings,
  onOpenOnboarding,
}: {
  page: Page;
  onNavigate: (page: Page) => void;
  onOpenSettings: () => void;
  onOpenOnboarding: () => void;
}) {
  const app = useApp();
  const connected = [app.connections.google, app.connections.ytmusic, app.connections.spotify].filter((c) => c.state === 'on').length;
  const playlists = app.library.playlists.slice(0, 7);

  return (
    <aside className="sidebar" aria-label="Sidebar">
      <div className="brand">
        <LogoMark />
        <div className="brand-text">
          <strong>Lumi</strong>
          <span>Music</span>
        </div>
      </div>

      <nav className="side-nav" aria-label="Pages">
        {NAV.map((item) => (
          <button
            key={item.page}
            className={`side-link ${page === item.page ? 'is-active' : ''}`}
            onClick={() => onNavigate(item.page)}
            aria-current={page === item.page ? 'page' : undefined}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="side-section">
        <div className="side-section-head">
          <span>Your playlists</span>
          <button className="lg-icon-btn lg-icon-btn--sm" onClick={() => onNavigate('library')} aria-label="Open library">
            <Plus size={16} />
          </button>
        </div>
        {playlists.length === 0 ? (
          <p className="side-empty">No playlists yet. Import one or connect a source.</p>
        ) : (
          <ul className="side-playlists">
            {playlists.map((playlist) => (
              <li key={playlist.key}>
                <button className="side-playlist" onClick={() => app.playPlaylist(playlist.key)} title={`Play ${playlist.title}`}>
                  <span className="side-playlist-art">
                    <Cover art={playlist.art} title={playlist.title} />
                  </span>
                  <span className="side-playlist-text">
                    <span className="side-playlist-title">{playlist.title}</span>
                    <span className="side-playlist-sub">{playlist.subtitle}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="side-bottom">
        <button className={`side-conn glass ${connected > 0 ? 'is-on' : ''}`} onClick={onOpenOnboarding}>
          <span className="side-conn-dots">
            <span className={`conn-dot dot-${app.connections.google.state}`} />
            <span className={`conn-dot dot-${app.connections.ytmusic.state}`} />
            <span className={`conn-dot dot-${app.connections.spotify.state}`} />
          </span>
          <span>
            {connected} of 3 connected
            <small>{app.health ? 'Tap to manage connections' : 'Backend offline'}</small>
          </span>
        </button>
        <button className={`side-link side-settings ${app.settings.liveSync && app.user ? 'is-synced' : ''}`} onClick={onOpenSettings}>
          <Settings2 size={19} />
          <span>Settings</span>
          {app.user && app.settings.liveSync && <span className="sync-dot" title="Settings sync is on" />}
        </button>
      </div>
    </aside>
  );
}

function TopBar({
  title,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onOpenSettings,
  onOpenOnboarding,
}: {
  title: string;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onOpenSettings: () => void;
  onOpenOnboarding: () => void;
}) {
  const app = useApp();
  const connected = [app.connections.google, app.connections.ytmusic, app.connections.spotify].filter((c) => c.state === 'on').length;
  return (
    <header className="topbar">
      <div className="topbar-brand">
        <LogoMark small />
        <span>Lumi</span>
      </div>
      <h1 className="topbar-title">{title}</h1>
      <form
        className="search-bar top-search glass"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          onSearchSubmit();
        }}
      >
        <button type="submit" className="search-icon-glass" aria-label="Search YouTube Music">
          <Search size={18} />
        </button>
        <input
          id="search-input"
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Search songs, artists or albums"
          aria-label="Search YouTube Music"
          autoComplete="off"
          enterKeyHint="search"
        />
        {searchQuery && (
          <button type="button" className="lg-icon-btn search-clear" onClick={() => onSearchChange('')} aria-label="Clear search">
            <X size={16} />
          </button>
        )}
      </form>
      <div className="topbar-actions">
        <button className={`connect-pill glass ${connected > 0 ? 'is-on' : ''}`} onClick={onOpenOnboarding}>
          <span className={`conn-dot dot-${app.health ? 'on' : 'error'}`} />
          <span className="connect-pill-text">{connected}/3 connected</span>
        </button>
        <button className="lg-icon-btn topbar-settings" onClick={onOpenSettings} aria-label="Open settings">
          <Settings2 size={19} />
        </button>
        <button className="avatar" onClick={onOpenSettings} aria-label="Account and settings">
          {app.user?.picture ? (
            <img src={app.user.picture} alt="" referrerPolicy="no-referrer" />
          ) : app.user ? (
            <span>{app.user.name.slice(0, 1).toUpperCase()}</span>
          ) : (
            <UserRound size={17} />
          )}
        </button>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */

function HomePage({ onNavigate, onOpenOnboarding }: { onNavigate: (page: Page) => void; onOpenOnboarding: () => void }) {
  const app = useApp();
  const [importDraft, setImportDraft] = useState('');
  const [busyId, setBusyId] = useState('');

  const shelves = app.homeShelves
    .map((shelf) => ({ title: shelf.title, items: shelf.items.filter((item) => item.kind === 'playlist') }))
    .filter((shelf) => shelf.items.length > 0);
  const recent = app.library.recent.map((key) => app.library.tracks[key]).filter(Boolean).slice(0, 12);
  const playlists = app.library.playlists;
  const liked = app.library.liked.map((key) => app.library.tracks[key]).filter(Boolean);

  async function openShelfItem(item: RawBrowse) {
    if (busyId) return;
    setBusyId(item.id);
    const key = await app.importYtPlaylist(item.id);
    setBusyId('');
    if (key) app.playPlaylist(key);
  }

  async function submitImport(event: FormEvent) {
    event.preventDefault();
    const key = await app.importYtPlaylist(importDraft);
    if (key) {
      setImportDraft('');
      app.playPlaylist(key);
    }
  }

  return (
    <div className="home">
      <section className="hero glass">
        <div className="hero-text">
          <span className="eyebrow">Ember glass player</span>
          <h1>{greeting()}</h1>
          <p>
            Music from YouTube Music{app.spotifyProfile ? ' and Spotify' : ''}, streamed for real. Search, import a playlist or play your
            library.
          </p>
          <div className="hero-actions">
            {recent.length > 0 ? (
              <button className="pill-btn pill-btn--primary" onClick={() => app.playTracks(recent, 0)}>
                <Play size={15} fill="currentColor" /> Play recently played
              </button>
            ) : liked.length > 0 ? (
              <button className="pill-btn pill-btn--primary" onClick={() => app.playTracks(liked, 0)}>
                <Play size={15} fill="currentColor" /> Play liked songs
              </button>
            ) : (
              <button className="pill-btn pill-btn--primary" onClick={() => onNavigate('search')}>
                <Search size={15} /> Find a song
              </button>
            )}
            <button className="pill-btn pill-btn--ghost" onClick={onOpenOnboarding}>
              Connect libraries
            </button>
          </div>
        </div>
        <div className="hero-badges">
          <button className="hero-badge glass" onClick={onOpenOnboarding}>
            <span className={`conn-dot dot-${app.connections.ytmusic.state}`} />
            <span>
              <strong>YouTube Music</strong>
              <small>{app.connections.ytmusic.title}</small>
            </span>
          </button>
          <button className="hero-badge glass" onClick={onOpenOnboarding}>
            <span className={`conn-dot dot-${app.connections.spotify.state}`} />
            <span>
              <strong>Spotify</strong>
              <small>{app.connections.spotify.title}</small>
            </span>
          </button>
          <button className="hero-badge glass" onClick={onOpenOnboarding}>
            <span className={`conn-dot dot-${app.connections.google.state}`} />
            <span>
              <strong>Google</strong>
              <small>{app.connections.google.title}</small>
            </span>
          </button>
        </div>
      </section>

      {!app.health && app.backendError && (
        <section className="notice glass notice--error" role="alert">
          <WifiOff size={20} />
          <div>
            <strong>The Lumi backend is offline</strong>
            <p>{app.backendError}</p>
            <p className="notice-sub">
              Run <code>npm run server</code> in the project folder (it listens on port 8787; dev mode proxies <code>/api</code> to it), or
              set a backend URL in Settings. Current address: <code>{backendLabel()}</code>.
            </p>
            <div className="notice-actions">
              <button className="pill-btn" onClick={app.refreshBackend}>
                <RefreshCw size={15} /> Retry connection
              </button>
              <button className="pill-btn pill-btn--ghost" onClick={() => onNavigate('library')}>
                Open library
              </button>
            </div>
          </div>
        </section>
      )}

      {recent.length > 0 && (
        <section className="shelf">
          <div className="shelf-head">
            <h2>
              <Clock3 size={17} /> Jump back in
            </h2>
            <button className="text-btn" onClick={() => onNavigate('library')}>
              See all
            </button>
          </div>
          <div className="card-rail">
            {recent.map((track, index) => (
              <button key={track.key} className="media-card glass" onClick={() => app.playTracks(recent, index)} title={`Play ${track.title}`}>
                <span className="media-card-art">
                  <Cover art={track.art} title={track.title} />
                  <span className="media-card-play">
                    <Play size={18} fill="currentColor" />
                  </span>
                </span>
                <span className="media-card-title">{track.title}</span>
                <span className="media-card-sub">{track.artist}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {playlists.length > 0 && (
        <section className="shelf">
          <div className="shelf-head">
            <h2>
              <Library size={17} /> Your playlists
            </h2>
            <button className="text-btn" onClick={() => onNavigate('library')}>
              Manage
            </button>
          </div>
          <div className="card-rail">
            {playlists.slice(0, 10).map((playlist) => (
              <button key={playlist.key} className="media-card glass" onClick={() => app.playPlaylist(playlist.key)} title={`Play ${playlist.title}`}>
                <span className="media-card-art">
                  <Cover art={playlist.art} title={playlist.title} />
                  <span className="media-card-play">
                    <Play size={18} fill="currentColor" />
                  </span>
                </span>
                <span className="media-card-title">{playlist.title}</span>
                <span className="media-card-sub">
                  {playlist.trackKeys.length} tracks · {playlist.source === 'spotify' ? 'Spotify' : 'YouTube Music'}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {app.health && app.homeStatus === 'error' && (
        <section className="notice glass notice--error" role="alert">
          <AlertTriangle size={20} />
          <div>
            <strong>YouTube Music home feed did not load</strong>
            <p>{app.homeError}</p>
            <div className="notice-actions">
              <button className="pill-btn" onClick={app.refreshHome}>
                <RefreshCw size={15} /> Try again
              </button>
              <button className="pill-btn pill-btn--ghost" onClick={() => onNavigate('search')}>
                Search instead
              </button>
            </div>
          </div>
        </section>
      )}

      {app.health && app.homeStatus === 'loading' && shelves.length === 0 && (
        <section className="shelf">
          <div className="shelf-head">
            <h2>From YouTube Music</h2>
          </div>
          <div className="card-rail">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="media-card skeleton" aria-hidden="true">
                <span className="media-card-art shimmer" />
                <span className="skeleton-line shimmer" />
                <span className="skeleton-line skeleton-line--short shimmer" />
              </div>
            ))}
          </div>
        </section>
      )}

      {shelves.map((shelf) => (
        <section className="shelf" key={shelf.title}>
          <div className="shelf-head">
            <h2>{shelf.title}</h2>
            <span className="shelf-note">Real YouTube Music feed · click to import and play</span>
          </div>
          <div className="card-rail">
            {shelf.items.map((item) => (
              <button
                key={item.id}
                className={`media-card glass ${busyId === item.id ? 'is-busy' : ''}`}
                onClick={() => void openShelfItem(item)}
                title={`Import and play ${item.title}`}
                disabled={Boolean(busyId)}
              >
                <span className="media-card-art">
                  <Cover art={item.art} title={item.title} />
                  <span className="media-card-play">{busyId === item.id ? <span className="spinner" /> : <Play size={18} fill="currentColor" />}</span>
                </span>
                <span className="media-card-title">{item.title}</span>
                <span className="media-card-sub">{item.subtitle || 'YouTube Music playlist'}</span>
              </button>
            ))}
          </div>
        </section>
      ))}

      {playlists.length === 0 && recent.length === 0 && (
        <section className="start-card glass">
          <div>
            <span className="eyebrow">Start your library</span>
            <h2>Import a YouTube Music playlist</h2>
            <p>Paste any public playlist link or ID, or type a playlist name. Lumi reads its real tracks through the backend and adds them to your library. No Google login needed.</p>
          </div>
          <form className="start-form" onSubmit={submitImport}>
            <input
              className="text-input"
              placeholder="Playlist link, ID or name (e.g. Viva La Vida)"
              value={importDraft}
              onChange={(event) => setImportDraft(event.target.value)}
              aria-label="YouTube Music playlist link, ID or name"
            />
            <button className="pill-btn pill-btn--primary" type="submit" disabled={!importDraft.trim() || app.syncing}>
              {app.syncing ? <span className="spinner spinner--sm" /> : <CloudDownload size={15} />} Import & play
            </button>
          </form>
          <div className="start-links">
            <button className="text-btn" onClick={() => onNavigate('search')}>
              Search YouTube Music
            </button>
            <span>·</span>
            <button className="text-btn" onClick={onOpenOnboarding}>
              Connect Google or Spotify
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

const SEARCH_KEY = 'lumi.searches.v1';

function readHistory(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(SEARCH_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

const DISCOVER_QUERY = 'new music';

function SearchPage({
  query,
  nonce,
  onQueryChange,
}: {
  query: string;
  nonce: number;
  onQueryChange: (value: string) => void;
}) {
  const app = useApp();
  const settings = useSettings();
  const [shownQuery, setShownQuery] = useState(DISCOVER_QUERY);
  const [results, setResults] = useState<Track[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [history, setHistory] = useState<string[]>(readHistory);
  const [hiddenExplicit, setHiddenExplicit] = useState(0);
  const seqRef = useRef(0);
  const debounceRef = useRef(0);

  const run = useCallback(
    async (raw: string) => {
      const value = raw.trim();
      const discover = !value;
      const term = discover ? DISCOVER_QUERY : value;
      const seq = (seqRef.current += 1);
      setStatus('loading');
      setError('');
      setShownQuery(term);
      try {
        const res = await api.ytSearch(term);
        if (seq !== seqRef.current) return;
        const all = res.tracks.map(ytTrack);
        const explicit = /\(explicit\)|\bexplicit\b|uncensored|dirty version/i;
        const visible = settings.explicitFilter ? all.filter((t) => !explicit.test(t.title)) : all;
        setHiddenExplicit(settings.explicitFilter ? all.length - visible.length : 0);
        setResults(visible);
        setStatus('ready');
        app.addTracks(visible);
        if (!discover && settings.searchHistory) {
          setHistory((prev) => {
            const next = [term, ...prev.filter((item) => item !== term)].slice(0, 8);
            try {
              localStorage.setItem(SEARCH_KEY, JSON.stringify(next));
            } catch {
              /* ignore */
            }
            return next;
          });
        }
      } catch (err) {
        if (seq !== seqRef.current) return;
        setError(errorText(err));
        setStatus('error');
      }
    },
    [app, settings.explicitFilter, settings.searchHistory],
  );

  const runRef = useRef(run);
  runRef.current = run;
  const mountedRef = useRef(false);
  const lastNonceRef = useRef(0);

  // Auto-load when the Search view opens (empty input = discovery feed).
  // Typing is debounced; pressing Enter (nonce) searches at once.
  useEffect(() => {
    const firstRun = !mountedRef.current;
    const submitRun = nonce !== lastNonceRef.current;
    mountedRef.current = true;
    lastNonceRef.current = nonce;
    window.clearTimeout(debounceRef.current);
    if (firstRun || submitRun) {
      void runRef.current(query);
    } else {
      debounceRef.current = window.setTimeout(() => {
        void runRef.current(query);
      }, 420);
    }
    return () => window.clearTimeout(debounceRef.current);
  }, [query, nonce]);

  return (
    <div className="search-page">
      {history.length > 0 && !query.trim() && status !== 'error' && (
        <div className="search-history">
          <span className="search-history-label">Recent</span>
          {settings.searchHistory &&
            history.map((item) => (
              <button key={item} className="chip glass" onClick={() => onQueryChange(item)}>
                {item}
              </button>
            ))}
          {settings.searchHistory && (
            <button
              className="text-btn"
              onClick={() => {
                setHistory([]);
                try {
                  localStorage.removeItem(SEARCH_KEY);
                } catch {
                  /* ignore */
                }
              }}
            >
              Clear
            </button>
          )}
        </div>
      )}

      {status === 'loading' && results.length === 0 && (
        <EmptyState
          icon={<span className="spinner" />}
          title="Loading YouTube Music results"
          body="Searching the real YouTube Music catalogue through the Lumi backend."
        />
      )}

      {status === 'error' && (
        <section className="notice glass notice--error" role="alert">
          <AlertTriangle size={20} />
          <div>
            <strong>Search failed</strong>
            <p>{error}</p>
            <div className="notice-actions">
              <button className="pill-btn" onClick={() => void run(query)}>
                <RefreshCw size={15} /> Try again
              </button>
            </div>
          </div>
        </section>
      )}

      {status === 'ready' && results.length === 0 && (
        <EmptyState icon={<Info size={24} />} title={`No results for “${query.trim()}”`} body="Try another spelling, an artist name, or a song title." />
      )}

      {results.length > 0 && (
        <section className="results">
          <div className="shelf-head">
            <h2>
              {status === 'loading'
                ? 'Searching…'
                : shownQuery === DISCOVER_QUERY
                  ? 'Discover on YouTube Music'
                  : `Results for “${shownQuery}”`}
            </h2>
            <div className="results-head-actions">
              {hiddenExplicit > 0 && <span className="shelf-note">{hiddenExplicit} explicit results hidden by your filter</span>}
              <button className="pill-btn pill-btn--ghost" onClick={() => app.playTracks(results, 0)}>
                <Play size={15} fill="currentColor" /> Play all
              </button>
            </div>
          </div>
          <ol className="song-list">
            {results.map((track, index) => (
              <SongRow key={track.key} track={track} index={index} onPlay={() => app.playTracks(results, index)} />
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Library                                                             */
/* ------------------------------------------------------------------ */

function LibraryPage({ onOpenOnboarding }: { onOpenOnboarding: () => void }) {
  const app = useApp();
  const [importDraft, setImportDraft] = useState('');

  const playlists = app.library.playlists;
  const liked = app.library.liked.map((key) => app.library.tracks[key]).filter(Boolean);
  const recent = app.library.recent.map((key) => app.library.tracks[key]).filter(Boolean);
  const isEmpty = playlists.length === 0 && liked.length === 0 && recent.length === 0 && app.cacheItems.length === 0;

  async function submitImport(event: FormEvent) {
    event.preventDefault();
    const key = await app.importYtPlaylist(importDraft);
    if (key) {
      setImportDraft('');
      app.playPlaylist(key);
    }
  }

  return (
    <div className="library-page">
      <section className="lib-toolbar glass">
        <form className="start-form start-form--tight" onSubmit={submitImport}>
          <input
            className="text-input"
            placeholder="Playlist link, ID or name (e.g. Viva La Vida)"
            value={importDraft}
            onChange={(event) => setImportDraft(event.target.value)}
            aria-label="YouTube Music playlist link, ID or name"
          />
          <button className="pill-btn pill-btn--primary" type="submit" disabled={!importDraft.trim() || app.syncing}>
            {app.syncing ? <span className="spinner spinner--sm" /> : <Plus size={15} />} Import
          </button>
        </form>
        <div className="lib-toolbar-actions">
          <button className="pill-btn pill-btn--ghost" onClick={onOpenOnboarding}>
            <RefreshCw size={15} /> Sync & connections
          </button>
        </div>
      </section>

      {app.syncing && (
        <div className="lib-sync glass" role="status">
          <span className="spinner" /> {app.syncStep || 'Syncing…'}
        </div>
      )}

      {isEmpty && (
        <EmptyState
          icon={<Library size={26} />}
          title="Your library is empty"
          body="Nothing here is pre-filled. Import a YouTube Music playlist above, or connect Google and Spotify to bring in your own playlists and liked songs."
        >
          <button className="pill-btn pill-btn--primary" onClick={onOpenOnboarding}>
            Connect libraries
          </button>
        </EmptyState>
      )}

      {playlists.length > 0 && (
        <section className="lib-section">
          <div className="shelf-head">
            <h2>
              <Library size={17} /> Playlists <span className="count-pill">{playlists.length}</span>
            </h2>
          </div>
          <div className="playlist-grid">
            {playlists.map((playlist) => {
              const active = app.currentTrack?.key ? playlist.trackKeys.includes(app.currentTrack.key) : false;
              return (
                <article key={playlist.key} className={`playlist-card glass ${active ? 'is-active' : ''}`}>
                  <button className="playlist-main" onClick={() => app.playPlaylist(playlist.key)} aria-label={`Play ${playlist.title}`}>
                    <span className="playlist-art">
                      <Cover art={playlist.art} title={playlist.title} />
                      <span className="media-card-play">
                        <Play size={20} fill="currentColor" />
                      </span>
                    </span>
                    <span className="playlist-text">
                      <span className="playlist-title">{playlist.title}</span>
                      <span className="playlist-sub">
                        {playlist.trackKeys.length} tracks · {playlist.source === 'spotify' ? 'Spotify' : 'YouTube Music'}
                      </span>
                    </span>
                  </button>
                  <button
                    className="lg-icon-btn playlist-remove"
                    onClick={() => app.removePlaylist(playlist.key)}
                    aria-label={`Remove ${playlist.title} from library`}
                    title="Remove from library"
                  >
                    <Trash2 size={15} />
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {liked.length > 0 && (
        <section className="lib-section">
          <div className="shelf-head">
            <h2>
              <Heart size={17} /> Liked songs <span className="count-pill">{liked.length}</span>
            </h2>
            <button className="pill-btn pill-btn--ghost" onClick={() => app.playTracks(liked, 0)}>
              <Play size={15} fill="currentColor" /> Play all
            </button>
          </div>
          <ol className="song-list">
            {liked.slice(0, 30).map((track, index) => (
              <SongRow key={track.key} track={track} index={index} onPlay={() => app.playTracks(liked, index)} />
            ))}
          </ol>
        </section>
      )}

      {recent.length > 0 && (
        <section className="lib-section">
          <div className="shelf-head">
            <h2>
              <Clock3 size={17} /> Recently played
            </h2>
          </div>
          <ol className="song-list">
            {recent.slice(0, 12).map((track, index) => (
              <SongRow key={track.key} track={track} index={index} onPlay={() => app.playTracks(recent, index)} />
            ))}
          </ol>
        </section>
      )}

      <section className="lib-section">
        <div className="shelf-head">
          <h2>
            <CloudDownload size={17} /> Downloads <span className="count-pill">{app.cacheItems.length}</span>
          </h2>
          <span className="shelf-note">
            {formatBytes(app.cacheBytes)} saved offline{app.settings.offlineOnly ? ' · offline-only mode is on' : ''}
          </span>
        </div>
        {app.cacheItems.length === 0 ? (
          <p className="lib-note">No downloads yet. Use the download icon on a YouTube Music track, or turn on Smart downloads on Wi-Fi in Settings.</p>
        ) : (
          <ul className="download-list glass">
            {app.cacheItems.map((item) => (
              <li key={item.key}>
                <span className="download-icon">
                  <Check size={15} />
                </span>
                <span className="cache-text">
                  <span className="cache-title">{item.title}</span>
                  <span className="cache-artist">
                    {item.artist} · {formatBytes(item.size)}
                  </span>
                </span>
                <button className="lg-icon-btn" onClick={() => void app.removeDownload(item.key)} aria-label={`Remove ${item.title} from offline cache`}>
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="lib-section">
        <div className="shelf-head">
          <h2>
            <Info size={17} /> Source status
          </h2>
        </div>
        <div className="source-status-grid">
          {(['google', 'ytmusic', 'spotify'] as const).map((key) => {
            const info = app.connections[key];
            const name = key === 'google' ? 'Google' : key === 'ytmusic' ? 'YouTube Music' : 'Spotify';
            return (
              <div key={key} className="source-status-card glass">
                <div className="conn-title">
                  <span className={`conn-dot dot-${info.state}`} />
                  {key !== 'google' && <SourceIcon source={key} size={15} />}
                  {name}
                  <span className={`status-pill status-${info.state}`}>
                    {info.state === 'on' ? 'Connected' : info.state === 'off' ? 'Not connected' : info.state === 'unavailable' ? 'Not configured' : 'Offline'}
                  </span>
                </div>
                <p className="conn-detail">{info.title}</p>
                <p className="conn-detail conn-detail--muted">{info.detail}</p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Toasts + Shell                                                      */
/* ------------------------------------------------------------------ */

function Toasts() {
  const app = useApp();
  return (
    <div className="toasts" aria-live="polite">
      <AnimatePresence>
        {app.toasts.map((item) => (
          <motion.div
            key={item.id}
            className={`toast glass-strong toast-${item.tone}`}
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={spring}
          >
            {item.tone === 'error' ? <AlertTriangle size={16} /> : item.tone === 'success' ? <CircleCheck size={16} /> : <Info size={16} />}
            <span>{item.text}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

const PAGE_TITLES: Record<Page, string> = { home: 'Home', search: 'Search', library: 'Library' };

function Shell() {
  const app = useApp();
  const settings = useSettings();
  const [page, setPage] = useState<Page>('home');
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [npTab, setNpTab] = useState<'queue' | 'info' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchNonce, setSearchNonce] = useState(0);
  const scrollRef = useRef<HTMLElement>(null);
  const tintStyle = useTrackTint(app.currentTrack?.art);

  const navigate = useCallback((next: Page) => {
    setPage(next);
    scrollRef.current?.scrollTo({ top: 0, behavior: settings.reduceMotion ? 'auto' : 'smooth' });
    if (next === 'search') window.setTimeout(() => document.getElementById('search-input')?.focus(), 60);
  }, [settings.reduceMotion]);

  const updateSearchQuery = useCallback((value: string) => {
    setSearchQuery(value);
    setPage((prev) => (prev === 'search' ? prev : 'search'));
    scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const submitSearch = useCallback(() => {
    setPage('search');
    setSearchNonce((n) => n + 1);
  }, []);

  const openQueue = useCallback(() => {
    setNpTab('queue');
    setNowPlayingOpen(true);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));
      if (event.key === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        else if (app.onboardingOpen) app.setOnboardingOpen(false);
        else if (nowPlayingOpen) setNowPlayingOpen(false);
        return;
      }
      if (typing) return;
      if (event.code === 'Space' && app.currentTrack) {
        event.preventDefault();
        app.togglePlay();
      } else if (event.code === 'ArrowRight' && app.currentTrack) {
        event.preventDefault();
        app.seek(app.getPosition() + 5);
      } else if (event.code === 'ArrowLeft' && app.currentTrack) {
        event.preventDefault();
        app.seek(app.getPosition() - 5);
      } else if (event.key === '/') {
        event.preventDefault();
        setPage('search');
        window.setTimeout(() => document.getElementById('search-input')?.focus(), 40);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [app, nowPlayingOpen, settingsOpen]);

  // Close now playing if the queue is emptied.
  useEffect(() => {
    if (!app.currentTrack && nowPlayingOpen) setNowPlayingOpen(false);
  }, [app.currentTrack, nowPlayingOpen]);

  return (
    <div className={`app ${settings.reduceMotion ? 'reduce-motion' : ''} ${app.currentTrack ? 'has-track' : ''}`} style={tintStyle}>
      <AmbientLayer boost={nowPlayingOpen} />
      <div className="app-frame">
        <Sidebar page={page} onNavigate={navigate} onOpenSettings={() => setSettingsOpen(true)} onOpenOnboarding={() => app.setOnboardingOpen(true)} />

        <div className="app-main">
          <TopBar
            title={PAGE_TITLES[page]}
            searchQuery={searchQuery}
            onSearchChange={updateSearchQuery}
            onSearchSubmit={submitSearch}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenOnboarding={() => app.setOnboardingOpen(true)}
          />
          <main className="page" ref={scrollRef} id="page-scroll">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={page}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: settings.reduceMotion ? 0.01 : 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                {page === 'home' && <HomePage onNavigate={navigate} onOpenOnboarding={() => app.setOnboardingOpen(true)} />}
                {page === 'search' && <SearchPage query={searchQuery} nonce={searchNonce} onQueryChange={updateSearchQuery} />}
                {page === 'library' && <LibraryPage onOpenOnboarding={() => app.setOnboardingOpen(true)} />}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        <PlayerDock nowPlayingOpen={nowPlayingOpen} onExpand={() => setNowPlayingOpen(true)} onToggleQueue={openQueue} />
        <MobileNav page={page} onNavigate={navigate} onOpenSettings={() => setSettingsOpen(true)} />
      </div>

      <AnimatePresence>
        {nowPlayingOpen && app.currentTrack && (
          <NowPlaying
            tab={npTab}
            onTab={setNpTab}
            onClose={() => setNowPlayingOpen(false)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
      </AnimatePresence>

      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <Onboarding />
      <Toasts />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
