// Spotify Web API with Authorization Code + PKCE (no server needed).
// The user creates a free app at developer.spotify.com, pastes the Client ID in Settings,
// and adds this page's address as a Redirect URI.
const AUTH = 'https://accounts.spotify.com/authorize';
const TOKEN = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';
const SCOPES = 'playlist-read-private playlist-read-collaborative playlist-modify-private playlist-modify-public user-library-read';
import { K } from './config.js';
const LS = K('spotify');

export const redirectUri = () => location.origin + location.pathname;
const load = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
const save = (o) => localStorage.setItem(LS, JSON.stringify({ ...load(), ...o }));

export const getClientId = () => load().clientId || '';
export const setClientId = (id) => save({ clientId: id.trim() });
export const isConnected = () => !!load().refresh;
export function disconnect() { const { clientId } = load(); localStorage.setItem(LS, JSON.stringify({ clientId })); }

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function login() {
  const clientId = getClientId();
  if (!clientId) throw new Error('חסר Client ID');
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  sessionStorage.setItem(K('pkce'), JSON.stringify({ verifier, state, hash: location.hash }));
  const p = new URLSearchParams({
    response_type: 'code', client_id: clientId, scope: SCOPES, redirect_uri: redirectUri(),
    code_challenge_method: 'S256', code_challenge: challenge, state,
  });
  location.href = `${AUTH}?${p}`;
}

async function tokenRequest(body) {
  const r = await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description || j.error || 'Spotify auth failed');
  save({ access: j.access_token, refresh: j.refresh_token || load().refresh, expiresAt: Date.now() + (j.expires_in - 60) * 1000 });
}

/** Call on startup: finishes the OAuth redirect if present. Returns true if just connected. */
export async function handleRedirect() {
  const p = new URLSearchParams(location.search);
  if (!p.has('code') && !p.has('error')) return false;
  const pk = JSON.parse(sessionStorage.getItem(K('pkce')) || '{}');
  history.replaceState(null, '', redirectUri() + (pk.hash || '#/'));
  if (p.get('error') || p.get('state') !== pk.state) return false;
  await tokenRequest({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: redirectUri(), client_id: getClientId(), code_verifier: pk.verifier });
  return true;
}

async function accessToken() {
  const s = load();
  if (!s.refresh) throw new Error('Spotify לא מחובר');
  if (!s.access || Date.now() > s.expiresAt) await tokenRequest({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: getClientId() });
  return load().access;
}

async function api(path, opts = {}) {
  const r = await fetch(path.startsWith('http') ? path : API + path, {
    ...opts,
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  if (r.status === 204) return null;
  const j = await r.json().catch(() => null);
  if (!r.ok) { const e = new Error(j?.error?.message || `Spotify ${r.status}`); e.status = r.status; throw e; }
  return j;
}

const mapTrack = (t) => t && t.type === 'track' && ({
  title: t.name,
  artist: t.artists.map((a) => a.name).join(', '),
  spotifyId: t.id,
  spotifyUri: t.uri,
  artwork: t.album?.images?.at(-1)?.url || t.album?.images?.[0]?.url || null,
  source: 'spotify',
});

export async function search(q, limit = 8) {
  const j = await api(`/search?${new URLSearchParams({ q, type: 'track', limit: String(Math.min(limit, 50)) })}`);
  return (j.tracks?.items || []).map(mapTrack).filter(Boolean);
}

export async function myPlaylists() {
  const j = await api('/me/playlists?limit=50');
  return j.items.filter(Boolean).map((p) => ({ id: p.id, name: p.name, image: p.images?.[0]?.url, total: p.items?.total ?? p.tracks?.total }));
}

/** Tries the current endpoint names first and falls back to the older ones. */
async function tryPaths(paths, opts) {
  let err;
  for (const p of paths) {
    try { return await api(p, opts); } catch (e) { err = e; if (![403, 404, 405].includes(e.status)) throw e; }
  }
  throw err;
}

export async function playlistTracks(id) {
  const out = [];
  let next = null, first = true;
  while (first || next) {
    const j = first ? await tryPaths([`/playlists/${id}/items?limit=100`, `/playlists/${id}/tracks?limit=100`]) : await api(next);
    first = false;
    for (const it of j.items) { const t = mapTrack(it.item || it.track); if (t) out.push(t); }
    next = j.next;
  }
  return out;
}

export async function createPlaylist(name, uris) {
  const body = JSON.stringify({ name, public: false, description: 'נבנה באפליקציית ג׳אם אחים 🎸' });
  let pl;
  try { pl = await api('/me/playlists', { method: 'POST', body }); }
  catch (e) {
    if (![403, 404, 405].includes(e.status)) throw e;
    const me = await api('/me');
    pl = await api(`/users/${me.id}/playlists`, { method: 'POST', body });
  }
  for (let i = 0; i < uris.length; i += 100) {
    const chunk = JSON.stringify({ uris: uris.slice(i, i + 100) });
    await tryPaths([`/playlists/${pl.id}/items`, `/playlists/${pl.id}/tracks`], { method: 'POST', body: chunk });
  }
  return pl;
}
