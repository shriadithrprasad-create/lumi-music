import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, ExternalLink, Heart, LogIn, RefreshCw, X } from 'lucide-react';
import { useApp, type ConnectionInfo } from '../lib/store';
import { LogoMark, SourceIcon } from './Brand';
import type { Source } from '../lib/types';

const spring = { type: 'spring' as const, stiffness: 380, damping: 32 };

function pillText(info: ConnectionInfo): string {
  switch (info.state) {
    case 'on':
      return 'Connected';
    case 'off':
      return 'Ready to connect';
    case 'unavailable':
      return 'Needs setup';
    case 'checking':
      return 'Checking…';
    default:
      return 'Backend offline';
  }
}

export function Onboarding() {
  const app = useApp();
  const [playlistDraft, setPlaylistDraft] = useState('');
  const [showHelp, setShowHelp] = useState(false);

  function close() {
    try {
      localStorage.setItem('lumi.onboarded.v1', '1');
    } catch {
      /* ignore */
    }
    app.setOnboardingOpen(false);
  }

  const cards: {
    id: 'google' | 'ytmusic' | 'spotify';
    name: string;
    icon: ReactNode;
    info: ConnectionInfo;
    body: string;
    action: ReactNode;
  }[] = [
    {
      id: 'google',
      name: 'Google account',
      icon: <span className="ob-google">G</span>,
      info: app.connections.google,
      body: 'Sign in with Google for your Lumi profile and to sync settings across devices. No YouTube password ever reaches the app.',
      action: app.user ? (
        <button className="pill-btn pill-btn--ghost" onClick={app.signOutGoogle}>
          Sign out
        </button>
      ) : (
        <button className="pill-btn" onClick={app.signInGoogle} disabled={app.connections.google.state === 'unavailable' || app.connections.google.state === 'error'}>
          <LogIn size={15} /> Sign in with Google
        </button>
      ),
    },
    {
      id: 'ytmusic',
      name: 'YouTube Music',
      icon: <SourceIcon source={'ytmusic' as Source} size={20} />,
      info: app.connections.ytmusic,
      body: 'Search, the home feed and public playlists work through the Lumi backend. Your private library needs YT_MUSIC_COOKIE set on the backend.',
      action: (
        <div className="ob-actions">
          <button
            className="pill-btn"
            onClick={() => void app.syncYoutubeLibrary()}
            disabled={!app.health?.youtubeMusic.libraryAccount || app.syncing}
          >
            <RefreshCw size={15} /> Sync my library
          </button>
        </div>
      ),
    },
    {
      id: 'spotify',
      name: 'Spotify',
      icon: <SourceIcon source={'spotify' as Source} size={20} />,
      info: app.connections.spotify,
      body: 'OAuth PKCE sign-in imports your playlists and saved songs. In-app Spotify playback uses the Web Playback SDK and needs Premium.',
      action: app.spotifyProfile ? (
        <div className="ob-actions">
          <button className="pill-btn" onClick={() => void app.syncSpotify()} disabled={app.syncing}>
            <RefreshCw size={15} /> Sync Spotify now
          </button>
        </div>
      ) : (
        <button className="pill-btn" onClick={app.connectSpotify} disabled={!app.spotifyClientId}>
          <LogIn size={15} /> Connect Spotify
        </button>
      ),
    },
  ];

  return (
    <AnimatePresence>
      {app.onboardingOpen && (
        <motion.div className="ob-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}>
          <motion.div
            className="ob glass-strong"
            role="dialog"
            aria-modal="true"
            aria-label="Welcome to Lumi Music"
            initial={{ opacity: 0, y: 26, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.97 }}
            transition={spring}
            onClick={(event) => event.stopPropagation()}
          >
            <button className="lg-icon-btn ob-close" onClick={close} aria-label="Close welcome dialog">
              <X size={20} />
            </button>
            <div className="ob-head">
              <LogoMark />
              <div>
                <h2>Welcome to Lumi Music</h2>
                <p>Real playback, real libraries. Connect what you use — each source shows its true state below.</p>
              </div>
            </div>

            {app.syncing && (
              <div className="set-sync-line ob-sync">
                <span className="spinner" /> {app.syncStep || 'Working…'}
              </div>
            )}

            <div className="ob-cards">
              {cards.map((card) => (
                <div key={card.id} className={`ob-card glass ob-card--${card.info.state}`}>
                  <div className="ob-card-head">
                    <span className="ob-card-icon">{card.icon}</span>
                    <span className="ob-card-name">{card.name}</span>
                    <span className={`status-pill status-${card.info.state}`}>{pillText(card.info)}</span>
                  </div>
                  <p className="ob-card-title">{card.info.title}</p>
                  <p className="ob-card-body">{card.body}</p>
                  {card.action}
                </div>
              ))}
            </div>

            <div className="ob-import">
              <label htmlFor="ob-playlist">Or import a YouTube Music playlist</label>
              <div className="set-inline">
                <input
                  id="ob-playlist"
                  className="text-input"
                  placeholder="https://music.youtube.com/playlist?list=…"
                  value={playlistDraft}
                  onChange={(event) => setPlaylistDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      void app.importYtPlaylist(playlistDraft).then((key) => {
                        if (key) setPlaylistDraft('');
                      });
                    }
                  }}
                />
                <button
                  className="pill-btn pill-btn--ghost"
                  onClick={() => {
                    void app.importYtPlaylist(playlistDraft).then((key) => {
                      if (key) setPlaylistDraft('');
                    });
                  }}
                  disabled={!playlistDraft.trim() || app.syncing}
                >
                  Import
                </button>
              </div>
            </div>

            <div className="ob-help">
              <button className="text-btn" onClick={() => setShowHelp((v) => !v)} aria-expanded={showHelp}>
                <ExternalLink size={14} /> {showHelp ? 'Hide' : 'Show'} setup help (API keys & cookies)
              </button>
              {showHelp && (
                <ul className="ob-help-list">
                  <li>
                    <code>GOOGLE_CLIENT_ID</code> + <code>GOOGLE_CLIENT_SECRET</code> on the backend turn on Google sign-in. Add{' '}
                    <code>{`${window.location.origin}/api/auth/google/callback`}</code> as redirect URI (use your backend's public URL in
                    production).
                  </li>
                  <li>
                    <code>YT_MUSIC_COOKIE</code> on the backend links your YouTube Music account for private library import. Public
                    playlists and search need no cookie. If YouTube asks for sign-in on playback, this server's IP is flagged as a bot.
                  </li>
                  <li>
                    <code>VITE_SPOTIFY_CLIENT_ID</code> at build time, or the field in Settings → Connections, enables Spotify PKCE. No
                    client secret is stored.
                  </li>
                  <li>The README has the full local build, Tauri, Capacitor and CI/CD instructions.</li>
                </ul>
              )}
            </div>

            <div className="ob-foot">
              <button className="pill-btn pill-btn--primary" onClick={close}>
                <Heart size={15} /> Continue with what's connected <ArrowRight size={15} />
              </button>
              <span className="ob-foot-note">Nothing is faked: a source that is not connected shows a setup state, not a fake library.</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
