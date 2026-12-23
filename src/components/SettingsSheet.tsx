import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownToLine,
  ChevronRight,
  CloudDownload,
  LogIn,
  LogOut,
  RefreshCw,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import { useSettings } from '../lib/settings';
import { useApp, type ConnectionInfo } from '../lib/store';
import { formatBytes, type Quality } from '../lib/types';

const spring = { type: 'spring' as const, stiffness: 300, damping: 34, mass: 0.9 };

function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className={`set-row ${disabled ? 'is-disabled' : ''}`}>
      <span className="set-text">
        <span className="set-label">{label}</span>
        {hint && <span className="set-hint">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`switch ${checked ? 'is-on' : ''}`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-knob" />
      </button>
    </div>
  );
}

function SliderRow({
  label,
  hint,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}) {
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <div className="set-block">
      <div className="set-row set-row--plain">
        <span className="set-text">
          <span className="set-label">{label}</span>
          {hint && <span className="set-hint">{hint}</span>}
        </span>
        <span className="set-value">{display}</span>
      </div>
      <input
        className="set-range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        style={{ ['--fill' as string]: `${fill}%` }}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

function QualityPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Quality;
  onChange: (value: Quality) => void;
}) {
  const options: { value: Quality; label: string }[] = [
    { value: 'low', label: 'Low' },
    { value: 'normal', label: 'Normal' },
    { value: 'high', label: 'High' },
    { value: 'lossless', label: 'Best*' },
  ];
  return (
    <div className="set-block">
      <div className="set-label">{label}</div>
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            className={`seg-item ${value === option.value ? 'is-active' : ''}`}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function StatusPill({ info }: { info: ConnectionInfo }) {
  const text =
    info.state === 'on' ? 'Connected' : info.state === 'off' ? 'Not connected' : info.state === 'checking' ? 'Checking…' : info.state === 'unavailable' ? 'Not configured' : 'Offline';
  return <span className={`status-pill status-${info.state}`}>{text}</span>;
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="set-section">
      <h3>
        <span className="set-section-icon">{icon}</span>
        {title}
      </h3>
      <div className="set-card glass">{children}</div>
    </section>
  );
}

export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const app = useApp();
  const settings = useSettings();
  const [backendDraft, setBackendDraft] = useState(settings.backendUrl);
  const [clientDraft, setClientDraft] = useState(settings.spotifyClientId);
  const [importDraft, setImportDraft] = useState('');

  useEffect(() => {
    if (open) {
      setBackendDraft(settings.backendUrl);
      setClientDraft(settings.spotifyClientId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function applyQuality(key: 'qualityWifi' | 'qualityMobile', value: Quality) {
    app.updateSettings({ [key]: value });
    if (app.currentTrack?.source === 'ytmusic' && app.queueIndex >= 0) {
      // Live stream switching: reload the current track with the new quality rule.
      app.playAt(app.queueIndex);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="sheet-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            className="sheet glass-strong"
            role="dialog"
            aria-modal="true"
            aria-label="Settings"
            initial={{ x: '104%' }}
            animate={{ x: 0 }}
            exit={{ x: '104%' }}
            transition={spring}
          >
            <header className="sheet-head">
              <div>
                <h2>Settings</h2>
                <p>Changes apply at once and stay on this device.</p>
              </div>
              <button className="lg-icon-btn" onClick={onClose} aria-label="Close settings">
                <X size={20} />
              </button>
            </header>

            <div className="sheet-scroll">
              {/* ---------- Connections ---------- */}
              <Section icon={<RefreshCw size={15} />} title="Connections & live sync">
                {app.syncing && (
                  <div className="set-sync-line">
                    <span className="spinner" /> {app.syncStep || 'Syncing…'}
                  </div>
                )}

                <div className="conn-row">
                  <div className="conn-main">
                    <div className="conn-title">
                      <span className={`conn-dot dot-${app.connections.google.state}`} />
                      Google <StatusPill info={app.connections.google} />
                    </div>
                    <p className="conn-detail">{app.connections.google.title}</p>
                    <p className="conn-detail conn-detail--muted">{app.connections.google.detail}</p>
                  </div>
                  {app.user ? (
                    <button className="pill-btn pill-btn--ghost" onClick={app.signOutGoogle}>
                      <LogOut size={15} /> Sign out
                    </button>
                  ) : (
                    <button className="pill-btn" onClick={app.signInGoogle}>
                      <LogIn size={15} /> Sign in
                    </button>
                  )}
                </div>

                <div className="conn-row">
                  <div className="conn-main">
                    <div className="conn-title">
                      <span className={`conn-dot dot-${app.connections.ytmusic.state}`} />
                      YouTube Music <StatusPill info={app.connections.ytmusic} />
                    </div>
                    <p className="conn-detail">{app.connections.ytmusic.title}</p>
                    <p className="conn-detail conn-detail--muted">{app.connections.ytmusic.detail}</p>
                  </div>
                  <button className="pill-btn" onClick={() => void app.syncYoutubeLibrary()} disabled={app.syncing}>
                    <RefreshCw size={15} /> Sync library
                  </button>
                </div>
                <div className="set-inline">
                  <input
                    className="text-input"
                    placeholder="Playlist link, ID or name (e.g. Viva La Vida)"
                    value={importDraft}
                    onChange={(event) => setImportDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        void app.importYtPlaylist(importDraft).then((key) => {
                          if (key) setImportDraft('');
                        });
                      }
                    }}
                    aria-label="YouTube Music playlist link, ID or name"
                  />
                  <button
                    className="pill-btn"
                    onClick={() => {
                      void app.importYtPlaylist(importDraft).then((key) => {
                        if (key) setImportDraft('');
                      });
                    }}
                    disabled={!importDraft.trim() || app.syncing}
                  >
                    Import
                  </button>
                </div>

                <div className="conn-row">
                  <div className="conn-main">
                    <div className="conn-title">
                      <span className={`conn-dot dot-${app.connections.spotify.state}`} />
                      Spotify <StatusPill info={app.connections.spotify} />
                    </div>
                    <p className="conn-detail">{app.connections.spotify.title}</p>
                    <p className="conn-detail conn-detail--muted">{app.connections.spotify.detail}</p>
                  </div>
                  {app.spotifyProfile ? (
                    <div className="conn-actions">
                      <button className="pill-btn" onClick={() => void app.syncSpotify()} disabled={app.syncing}>
                        <RefreshCw size={15} /> Sync now
                      </button>
                      <button className="pill-btn pill-btn--ghost" onClick={app.disconnectSpotify}>
                        Disconnect
                      </button>
                    </div>
                  ) : (
                    <button className="pill-btn" onClick={app.connectSpotify} disabled={!app.spotifyClientId}>
                      <LogIn size={15} /> Connect
                    </button>
                  )}
                </div>

                <div className="set-inline">
                  <input
                    className="text-input"
                    placeholder="Spotify client ID (PKCE, no secret)"
                    value={clientDraft}
                    onChange={(event) => setClientDraft(event.target.value)}
                    aria-label="Spotify client ID"
                  />
                  <button
                    className="pill-btn pill-btn--ghost"
                    onClick={() => {
                      app.updateSettings({ spotifyClientId: clientDraft.trim() });
                      app.toast(clientDraft.trim() ? 'Spotify client ID saved.' : 'Spotify client ID cleared.', 'info');
                    }}
                  >
                    Save
                  </button>
                </div>
                <p className="set-note">
                  Spotify redirect URI to allow in your Spotify app: <code>{`${window.location.origin}${window.location.pathname}`}</code>
                </p>

                <Toggle
                  label="Live sync across devices"
                  hint="When signed in with Google, settings push to the backend and pull every 15 seconds on your other devices."
                  checked={settings.liveSync}
                  onChange={(value) => app.updateSettings({ liveSync: value })}
                />

                <div className="set-block">
                  <div className="set-label">
                    <Server size={14} /> Lumi backend URL
                  </div>
                  <div className="set-inline">
                    <input
                      className="text-input"
                      placeholder="Same origin (dev: Vite proxy to :8787)"
                      value={backendDraft}
                      onChange={(event) => setBackendDraft(event.target.value)}
                      aria-label="Backend URL"
                    />
                    <button
                      className="pill-btn pill-btn--ghost"
                      onClick={() => {
                        app.updateSettings({ backendUrl: backendDraft.trim() });
                        app.toast('Backend URL saved. Reconnecting…', 'info');
                      }}
                    >
                      Save
                    </button>
                  </div>
                  <p className="set-note">
                    Status:{' '}
                    {app.health
                      ? `online at ${app.backendAddress} · YouTube Music client ${app.health.youtubeMusic.client}`
                      : app.backendError || 'not checked yet'}
                  </p>
                </div>
              </Section>

              {/* ---------- Audio quality ---------- */}
              <Section icon={<CloudDownload size={15} />} title="Audio quality">
                <QualityPicker label="Wi-Fi" value={settings.qualityWifi} onChange={(value) => applyQuality('qualityWifi', value)} />
                <QualityPicker label="Mobile data" value={settings.qualityMobile} onChange={(value) => applyQuality('qualityMobile', value)} />
                <p className="set-note">
                  * YouTube Music tops out below lossless. “Best” streams the highest bitrate YouTube offers (about 256 kbps). Lossless
                  applies only where a connected source can provide it. Changing quality reloads the current track with the new rule.
                </p>
              </Section>

              {/* ---------- Playback ---------- */}
              <Section icon={<ArrowDownToLine size={15} />} title="Playback">
                <Toggle
                  label="Spotify playback fallback"
                  hint="When YouTube Music blocks a stream (for example a bot check), match the song on Spotify and play it through the Web Playback SDK or a 30-second preview if Spotify is connected. No Google sign-in needed."
                  checked={settings.spotifyFallback}
                  onChange={(value) => app.updateSettings({ spotifyFallback: value })}
                />
                <Toggle
                  label="Audio normalization (loudness leveling)"
                  hint="Runs a compressor/limiter on the stream to even out loud and quiet tracks."
                  checked={settings.normalize}
                  onChange={(value) => app.updateSettings({ normalize: value })}
                />
                <Toggle
                  label="Gapless playback"
                  hint="Preloads the next track into a second audio deck and starts it with no pause."
                  checked={settings.gapless}
                  onChange={(value) => app.updateSettings({ gapless: value })}
                />
                <SliderRow
                  label="Crossfade"
                  hint="Fades the current track out while the next one fades in."
                  value={settings.crossfade}
                  min={0}
                  max={12}
                  step={1}
                  display={settings.crossfade === 0 ? 'Off' : `${settings.crossfade}s`}
                  onChange={(value) => app.updateSettings({ crossfade: value })}
                />
                <SliderRow
                  label="Playback speed"
                  hint="Applies at once to the active stream."
                  value={settings.speed}
                  min={0.5}
                  max={2}
                  step={0.05}
                  display={`${settings.speed.toFixed(2)}×`}
                  onChange={(value) => app.updateSettings({ speed: Number(value.toFixed(2)) })}
                />
                <Toggle
                  label="Preserve pitch when changing speed"
                  hint="Off = tape-style speed change, so pitch drops at slow speeds and rises at fast speeds."
                  checked={settings.preservePitch}
                  onChange={(value) => app.updateSettings({ preservePitch: value })}
                />
              </Section>

              {/* ---------- Downloads & cache ---------- */}
              <Section icon={<ArrowDownToLine size={15} />} title="Downloads & cache">
                <Toggle
                  label="Smart downloads on Wi-Fi"
                  hint="Automatically saves a YouTube Music track for offline play when it starts on Wi-Fi."
                  checked={settings.autoCacheWifi}
                  onChange={(value) => app.updateSettings({ autoCacheWifi: value })}
                />
                <SliderRow
                  label="Cache size cap"
                  hint="The oldest downloads are removed first when the cache reaches the cap."
                  value={settings.cacheCapMb}
                  min={128}
                  max={8192}
                  step={128}
                  display={`${settings.cacheCapMb} MB`}
                  onChange={(value) => app.updateSettings({ cacheCapMb: value })}
                />
                <Toggle
                  label="Offline-only mode"
                  hint="Plays only downloaded tracks. Streaming is blocked with a clear message."
                  checked={settings.offlineOnly}
                  onChange={(value) => app.updateSettings({ offlineOnly: value })}
                />
                <div className="cache-summary">
                  <span>
                    {app.cacheItems.length} saved {app.cacheItems.length === 1 ? 'track' : 'tracks'} · {formatBytes(app.cacheBytes)} of {settings.cacheCapMb} MB
                  </span>
                  <button className="pill-btn pill-btn--ghost pill-btn--danger" onClick={() => void app.clearAllCache()} disabled={app.cacheItems.length === 0}>
                    <Trash2 size={15} /> Clear cache
                  </button>
                </div>
                {app.cacheItems.length > 0 && (
                  <ul className="cache-list">
                    {app.cacheItems.slice(0, 30).map((item) => (
                      <li key={item.key}>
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
              </Section>

              {/* ---------- Content & account ---------- */}
              <Section icon={<ChevronRight size={15} />} title="Content & account">
                <Toggle
                  label="Explicit content filter"
                  hint="Hides search results that are marked explicit. Stored and synced with your settings."
                  checked={settings.explicitFilter}
                  onChange={(value) => app.updateSettings({ explicitFilter: value })}
                />
                <Toggle
                  label="Restricted mode"
                  hint="Saved with your settings. YouTube Music's InnerTube API has no official safe-search flag, so the app cannot enforce it on the source."
                  checked={settings.restrictedMode}
                  onChange={(value) => app.updateSettings({ restrictedMode: value })}
                />
                <Toggle
                  label="Watch history"
                  hint="Keeps a “Recently played” list on this device."
                  checked={settings.watchHistory}
                  onChange={(value) => app.updateSettings({ watchHistory: value })}
                />
                <Toggle
                  label="Search history"
                  hint="Keeps recent search terms on this device."
                  checked={settings.searchHistory}
                  onChange={(value) => app.updateSettings({ searchHistory: value })}
                />
                <Toggle
                  label="Data saver"
                  hint="Uses Low quality on mobile data and caps Wi-Fi at Normal."
                  checked={settings.dataSaver}
                  onChange={(value) => app.updateSettings({ dataSaver: value })}
                />
              </Section>

              {/* ---------- Ambient & UI ---------- */}
              <Section icon={<Server size={15} />} title="Ambient lighting & UI">
                <Toggle
                  label="Ambient glow"
                  hint="Soft drifting monochrome light behind the app. The player surface takes a subtle tint from the active artwork."
                  checked={settings.ambient}
                  onChange={(value) => app.updateSettings({ ambient: value })}
                />
                <SliderRow
                  label="Ambient intensity"
                  value={settings.ambientIntensity}
                  min={0}
                  max={100}
                  step={5}
                  display={`${settings.ambientIntensity}%`}
                  onChange={(value) => app.updateSettings({ ambientIntensity: value })}
                />
                <Toggle
                  label="Reduce motion"
                  hint="Stops ambient drift and wave animation."
                  checked={settings.reduceMotion}
                  onChange={(value) => app.updateSettings({ reduceMotion: value })}
                />
                <Toggle
                  label="Wave progress bar"
                  hint="Shows animated wave lines inside the progress fill. Off = plain rounded bar."
                  checked={settings.waveProgress}
                  onChange={(value) => app.updateSettings({ waveProgress: value })}
                />
              </Section>

              <p className="sheet-foot">Lumi Music 1.0.0 · dark theme · ember accent #FF5A1F</p>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
