// Lumi backend: YouTube Music service layer, Google OAuth and settings sync.
// Real YouTube Music data comes from youtubei.js (InnerTube). When YouTube
// blocks a request (bot check, expired cookies, private playlist), the error is
// returned to the app with an explicit code so the UI can show a setup state.
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Innertube } from 'youtubei.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(ROOT, 'dist');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'server', 'data');
const PORT = Number(process.env.PORT || 8787);
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const APP_URL = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
const YT_COOKIE = process.env.YT_MUSIC_COOKIE || '';
const GOOGLE_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';

fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- small JSON store ----------
function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));
  } catch {
    return fallback;
  }
}
function writeJson(name, value) {
  fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(value, null, 2));
}

// ---------- YouTube Music client ----------
let clientPromise = null;
async function getClient() {
  if (!clientPromise) {
    clientPromise = Innertube.create({
      retrieve_player: true,
      generate_session_locally: true,
      cookie: YT_COOKIE || undefined,
    }).catch((error) => {
      clientPromise = null;
      throw error;
    });
  }
  return clientPromise;
}

function apiError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function sendError(reply, error) {
  const status = error.status || 502;
  const code = error.code || 'UPSTREAM_ERROR';
  if (status >= 500) console.error(`[lumi-server] ${code}:`, error.message);
  reply.status(status).json({ error: { code, message: error.message || 'Request failed' } });
}

const textOf = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  try {
    return value.toString();
  } catch {
    return '';
  }
};

function bestThumb(list) {
  if (!Array.isArray(list) || list.length === 0) return '';
  const sorted = [...list].sort((a, b) => (b.width || 0) - (a.width || 0));
  return sorted[0]?.url || '';
}

function normalizeQuality(value) {
  if (value === 'low' || value === 'normal' || value === 'high' || value === 'lossless') return value;
  return 'high';
}

function mapVideo(item) {
  const id = item.id || item.video_id;
  if (!id) return null;
  const duration = item.duration?.seconds ?? item.duration?.length_seconds ?? 0;
  return {
    id,
    source: 'ytmusic',
    title: textOf(item.title) || 'Unknown title',
    artist: item.author?.name || item.artists?.map((a) => a.name).join(', ') || 'Unknown artist',
    album: item.album?.name || '',
    duration: Number(duration) || 0,
    art: bestThumb(item.thumbnails) || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
}

// New YT Music UI renders playlist tracks and shelves as LockupView.
function mapLockup(item) {
  const id = item.content_id;
  if (!id) return null;
  const meta = item.metadata;
  const rows = meta?.metadata?.metadata_rows ?? [];
  const parts = rows.flatMap((row) => (row.metadata_parts ?? []).map((part) => textOf(part.text)).filter(Boolean));
  const thumb = item.content_image?.primary_thumbnail?.image ?? item.content_image?.image ?? [];
  return {
    id,
    source: 'ytmusic',
    title: textOf(meta?.title) || 'Unknown title',
    artist: parts[0] || 'Unknown artist',
    album: parts[1] && !/^\d/.test(parts[1]) ? parts[1] : '',
    duration: item.duration?.seconds ?? 0,
    art: bestThumb(thumb) || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
}

function mapBrowseItem(item) {
  if (!item) return null;
  if (item.type === 'MusicTwoRowItem') {
    return {
      kind: item.item_type === 'album' ? 'album' : 'playlist',
      id: item.id,
      title: textOf(item.title),
      subtitle: textOf(item.subtitle),
      art: bestThumb(item.thumbnails) || (Array.isArray(item.thumbnail) ? bestThumb(item.thumbnail) : ''),
    };
  }
  if (item.type === 'MusicResponsiveListItem') {
    const track = mapVideo(item);
    const listId = item.playlist_id || item.endpoint?.payload?.playlistId;
    return track ? { ...track, kind: 'track', playlistId: listId || '' } : null;
  }
  return null;
}

// ---------- stream resolution + cache ----------
const streamCache = new Map(); // key -> { url, mime, bitrate, at }
const STREAM_TTL = 90 * 60 * 1000;

async function resolveAudio(videoId, quality) {
  const cacheKey = `${videoId}:${quality}`;
  const cached = streamCache.get(cacheKey);
  if (cached && Date.now() - cached.at < STREAM_TTL) return cached;

  const yt = await getClient();
  let info;
  try {
    info = await yt.getInfo(videoId);
  } catch (error) {
    throw apiError(502, 'YT_RESOLVE_FAILED', `YouTube Music did not return this track: ${error.message}`);
  }
  const status = info.playability_status?.status;
  if (status && status !== 'OK') {
    const reason = info.playability_status?.reason || `YouTube status ${status}`;
    if (status === 'LOGIN_REQUIRED') {
      throw apiError(
        502,
        'YT_BOT_CHECK',
        `YouTube asked this server to sign in (${reason}). Set YT_MUSIC_COOKIE on the backend, or run the backend from a home network.`,
      );
    }
    throw apiError(422, 'YT_UNPLAYABLE', `YouTube Music cannot play this track (${status}: ${reason}).`);
  }

  const formats = (info.streaming_data?.adaptive_formats ?? []).filter((f) => (f.mime_type || '').startsWith('audio/'));
  if (formats.length === 0) throw apiError(502, 'YT_NO_AUDIO', 'YouTube Music returned no audio stream for this track.');
  const sorted = [...formats].sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  const picked =
    quality === 'low'
      ? sorted[sorted.length - 1]
      : quality === 'normal'
        ? sorted.find((f) => (f.bitrate || 0) <= 150000) || sorted[sorted.length - 1]
        : sorted[0];

  const url = picked.url || (await picked.decipher(yt.session.player));
  if (!url) throw apiError(502, 'YT_NO_AUDIO', 'YouTube Music did not give a playable stream URL.');

  const entry = { url, mime: picked.mime_type || 'audio/mp4', bitrate: picked.bitrate || 0, at: Date.now() };
  streamCache.set(cacheKey, entry);
  return entry;
}

// ---------- app ----------
const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', async (_req, reply) => {
  let youtube = 'unknown';
  try {
    await getClient();
    youtube = 'ok';
  } catch (error) {
    youtube = `error: ${error.message}`;
  }
  reply.json({
    ok: true,
    name: 'lumi-server',
    version: '1.0.0',
    youtubeMusic: {
      client: youtube,
      libraryAccount: Boolean(YT_COOKIE),
      libraryHint: YT_COOKIE ? '' : 'Set YT_MUSIC_COOKIE to import your private library. Public playlists and search work without it.',
    },
    googleAuth: {
      configured: Boolean(GOOGLE_ID && GOOGLE_SECRET),
      hint: GOOGLE_ID && GOOGLE_SECRET ? '' : 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the backend.',
    },
    settingsSync: true,
  });
});

// ----- YouTube Music -----
app.get('/api/yt/search', async (req, reply) => {
  const query = String(req.query.q || '').trim();
  if (!query) return reply.json({ tracks: [] });
  try {
    const yt = await getClient();
    const result = await yt.search(query, { type: 'song' });
    const tracks = (result.results || [])
      .filter((item) => item.type === 'Video' || item.type === 'Song')
      .map(mapVideo)
      .filter(Boolean);
    reply.json({ tracks });
  } catch (error) {
    sendError(reply, error);
  }
});

app.get('/api/yt/home', async (_req, reply) => {
  try {
    const yt = await getClient();
    const feed = await yt.music.getHomeFeed();
    const shelves = (feed.sections || [])
      .map((section) => {
        const items = (section.contents || [])
          .map((item) => (item.type === 'MusicTwoRowItem' || item.type === 'MusicResponsiveListItem' ? mapBrowseItem(item) : null))
          .filter(Boolean);
        return { title: textOf(section.header?.title) || textOf(section.title), items };
      })
      .filter((shelf) => shelf.title && shelf.items.length > 0);
    reply.json({ shelves });
  } catch (error) {
    sendError(reply, error);
  }
});

app.get('/api/yt/playlist', async (req, reply) => {
  const raw = String(req.query.url || req.query.id || req.query.q || '').trim();
  let listId = '';
  const match = raw.match(/[?&]list=([\w-]+)/);
  if (match) listId = match[1];
  else if (/^[\w-]{10,}$/.test(raw)) listId = raw;
  try {
    const yt = await getClient();
    if (!listId && raw) {
      // Playlist name search: guests can import a public playlist by name without Google login.
      const result = await yt.search(raw, { type: 'playlist' });
      const items = result.results || [];
      for (const item of items) {
        const isPlaylistLockup = item.type === 'LockupView' && (!item.content_type || /PLAYLIST/i.test(String(item.content_type)));
        const id =
          (isPlaylistLockup && item.content_id) ||
          (item.type === 'MusicTwoRowItem' && item.item_type === 'playlist' && item.id) ||
          (item.type === 'Playlist' && (item.id || item.playlist_id)) ||
          '';
        if (id && /^[\w-]{10,}$/.test(String(id))) {
          listId = String(id);
          break;
        }
      }
      if (!listId) {
        const candidate = items
          .map((item) => item.content_id || item.id || item.playlist_id || '')
          .find((id) => /^(PL|VL|RD|OLAK|LL)/.test(String(id)));
        if (candidate) listId = String(candidate);
      }
    }
    if (!listId) return sendError(reply, apiError(400, 'BAD_PLAYLIST', 'Give a YouTube Music playlist URL, ID or name.'));
    const playlist = await yt.getPlaylist(listId);
    const info = playlist.info || {};
    // First page holds up to 100 tracks, which covers most playlists.
    const items = [...(playlist.items || [])];
    const tracks = [];
    for (const item of items) {
      if (item.type === 'LockupView') {
        const mapped = mapLockup(item);
        if (mapped) tracks.push(mapped);
      } else if (item.type === 'MusicResponsiveListItem' || item.type === 'Video') {
        const mapped = mapVideo(item);
        if (mapped) tracks.push(mapped);
      }
    }
    reply.json({
      playlist: {
        id: listId,
        source: 'ytmusic',
        title: textOf(info.title) || 'YouTube Music playlist',
        subtitle: `YouTube Music · ${tracks.length} tracks`,
        art: bestThumb(info.thumbnails),
        tracks,
      },
    });
  } catch (error) {
    if (/private|unavailable|not found/i.test(error.message || '')) {
      return sendError(reply, apiError(404, 'YT_PLAYLIST_UNAVAILABLE', `YouTube Music did not return this playlist: ${error.message}`));
    }
    sendError(reply, error);
  }
});

app.get('/api/yt/library', async (_req, reply) => {
  if (!YT_COOKIE) {
    return sendError(
      reply,
      apiError(503, 'YT_LIBRARY_NOT_CONFIGURED', 'Set YT_MUSIC_COOKIE on the backend to import your signed-in YouTube Music library.'),
    );
  }
  try {
    const yt = await getClient();
    const library = await yt.music.getLibrary();
    const items = [];
    for (const section of library.contents || []) {
      for (const entry of section.contents || []) {
        const mapped = mapBrowseItem(entry);
        if (mapped && mapped.kind !== 'track') items.push(mapped);
      }
    }
    reply.json({ items });
  } catch (error) {
    sendError(reply, error);
  }
});

const audioHandler = async (req, reply) => {
  const { id } = req.params;
  if (!/^[\w-]{6,20}$/.test(id)) return sendError(reply, apiError(400, 'BAD_ID', 'Invalid track id.'));
  const quality = normalizeQuality(req.query.quality);
  try {
    let stream;
    try {
      stream = await resolveAudio(id, quality);
    } catch (error) {
      throw error;
    }
    const headers = {};
    if (req.headers.range) headers.Range = req.headers.range;
    let upstream = await fetch(stream.url, { headers });
    if (upstream.status === 403) {
      // Stream URL expired: resolve again once.
      streamCache.delete(`${id}:${quality}`);
      stream = await resolveAudio(id, quality);
      upstream = await fetch(stream.url, { headers });
    }
    if (!upstream.ok && upstream.status !== 206) {
      throw apiError(502, 'YT_AUDIO_FETCH_FAILED', `YouTube audio CDN answered ${upstream.status}.`);
    }
    reply.status(upstream.status);
    reply.set('Content-Type', upstream.headers.get('content-type') || stream.mime);
    reply.set('Accept-Ranges', 'bytes');
    reply.set('Cache-Control', 'no-store');
    const len = upstream.headers.get('content-length');
    const range = upstream.headers.get('content-range');
    if (len) reply.set('Content-Length', len);
    if (range) reply.set('Content-Range', range);
    reply.set('X-Lumi-Bitrate', String(stream.bitrate));
    reply.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    sendError(reply, error);
  }
};
app.get('/api/yt/audio/:id', audioHandler);
app.get('/api/yt/stream/:id', audioHandler);

// ----- Google OAuth (Lumi account + settings sync) -----
const pendingStates = new Map();
const sessions = readJson('sessions.json', {});

function googleConfigured() {
  return Boolean(GOOGLE_ID && GOOGLE_SECRET);
}
function authRedirectUri() {
  return `${PUBLIC_URL}/api/auth/google/callback`;
}
function safeRedirect(target) {
  if (!target) return APP_URL;
  try {
    const url = new URL(target);
    const allowed = [new URL(APP_URL).origin];
    if (process.env.ALLOWED_REDIRECT_ORIGINS) {
      for (const origin of process.env.ALLOWED_REDIRECT_ORIGINS.split(',')) allowed.push(origin.trim());
    }
    // Tauri and Capacitor webviews use local/custom schemes.
    allowed.push('http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost', 'capacitor://localhost', 'http://localhost', 'https://localhost');
    if (allowed.includes(url.origin) || url.protocol === 'lumi:') return url.toString();
  } catch {
    /* ignore */
  }
  return APP_URL;
}

app.get('/api/auth/google/start', (req, reply) => {
  if (!googleConfigured()) {
    return sendError(reply, apiError(503, 'GOOGLE_NOT_CONFIGURED', 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the backend to turn on Google sign-in.'));
  }
  const state = crypto.randomBytes(16).toString('hex');
  pendingStates.set(state, { redirect: safeRedirect(String(req.query.redirect || '')), at: Date.now() });
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', GOOGLE_ID);
  url.searchParams.set('redirect_uri', authRedirectUri());
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', state);
  url.searchParams.set('prompt', 'select_account');
  reply.redirect(url.toString());
});

app.get('/api/auth/google/callback', async (req, reply) => {
  const { code, state, error } = req.query;
  const pending = pendingStates.get(String(state));
  pendingStates.delete(String(state));
  const fallback = pending?.redirect || APP_URL;
  if (error || !code || !pending || !googleConfigured()) {
    return reply.redirect(`${fallback}${fallback.includes('?') ? '&' : '?'}auth_error=${encodeURIComponent(String(error || 'google_sign_in_failed'))}`);
  }
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: GOOGLE_ID,
        client_secret: GOOGLE_SECRET,
        redirect_uri: authRedirectUri(),
        grant_type: 'authorization_code',
      }),
    });
    const tokens = await tokenRes.json();
    if (!tokenRes.ok) throw new Error(tokens.error_description || tokens.error || 'Token exchange failed');
    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    const profile = await infoRes.json();
    if (!infoRes.ok) throw new Error(profile.error_description || 'Could not read Google profile');
    const token = crypto.randomBytes(24).toString('hex');
    sessions[token] = { user: { id: profile.sub, name: profile.name, email: profile.email, picture: profile.picture }, createdAt: Date.now() };
    writeJson('sessions.json', sessions);
    reply.redirect(`${fallback}${fallback.includes('?') ? '&' : '?'}session=${token}`);
  } catch (err) {
    console.error('[lumi-server] google callback:', err.message);
    reply.redirect(`${fallback}${fallback.includes('?') ? '&' : '?'}auth_error=${encodeURIComponent(err.message)}`);
  }
});

function currentSession(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  return token ? sessions[token] : null;
}

app.get('/api/auth/me', (req, reply) => {
  const session = currentSession(req);
  if (!session) return sendError(reply, apiError(401, 'NOT_SIGNED_IN', 'No active Google session.'));
  reply.json({ user: session.user });
});

app.post('/api/auth/logout', (req, reply) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (token && sessions[token]) {
    delete sessions[token];
    writeJson('sessions.json', sessions);
  }
  reply.json({ ok: true });
});

// ----- settings sync across devices -----
const settingsFile = 'settings.json';
app.get('/api/settings', (req, reply) => {
  const session = currentSession(req);
  if (!session) return sendError(reply, apiError(401, 'NOT_SIGNED_IN', 'Sign in with Google to sync settings across devices.'));
  const all = readJson(settingsFile, {});
  const doc = all[session.user.id];
  reply.json({ settings: doc?.settings ?? null, updatedAt: doc?.updatedAt ?? 0 });
});

app.put('/api/settings', (req, reply) => {
  const session = currentSession(req);
  if (!session) return sendError(reply, apiError(401, 'NOT_SIGNED_IN', 'Sign in with Google to sync settings across devices.'));
  const incoming = req.body?.settings;
  const updatedAt = Number(req.body?.updatedAt) || Date.now();
  if (!incoming || typeof incoming !== 'object') return sendError(reply, apiError(400, 'BAD_SETTINGS', 'Missing settings object.'));
  const all = readJson(settingsFile, {});
  const current = all[session.user.id];
  if (!current || updatedAt >= (current.updatedAt || 0)) {
    all[session.user.id] = { settings: incoming, updatedAt };
    writeJson(settingsFile, all);
  }
  const doc = all[session.user.id];
  reply.json({ settings: doc.settings, updatedAt: doc.updatedAt });
});

// ----- static web app (production single-origin mode) -----
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.use((req, reply, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    reply.sendFile(path.join(DIST, 'index.html'));
  });
}

app.use((req, reply) => {
  if (req.path.startsWith('/api/')) return sendError(reply, apiError(404, 'NOT_FOUND', `No API route for ${req.method} ${req.path}.`));
  reply.status(404).send('Not found');
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[lumi-server] listening on http://0.0.0.0:${PORT}`);
  console.log(`[lumi-server] public url: ${PUBLIC_URL} | app url: ${APP_URL}`);
  console.log(`[lumi-server] youtube music library account: ${YT_COOKIE ? 'configured' : 'not configured'}`);
  console.log(`[lumi-server] google sign-in: ${googleConfigured() ? 'configured' : 'not configured'}`);
});
