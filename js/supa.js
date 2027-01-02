// A small Supabase client: just what sync needs, using fetch (no library to download).
//   Sign in:  Supabase Auth (/auth/v1) with email + password. A session is
//             { access_token, refresh_token, expires_at (seconds), user: { id, email } }.
//   Data:     the sync_items table through Supabase's REST API (/rest/v1).
// Errors are thrown as SupaError with a plain-words message.

import { SUPABASE_URL, SUPABASE_KEY } from './sync-config.js';
import { readUsage, SERVER_FULL_MESSAGE } from './quota.js';

// No request is allowed to hang for ever: a frozen or stalled connection would hold the sync lock (and every other tab) with it.
// The timeout has its own code, so it isn't taken for anything else.
const REQUEST_TIMEOUT = 180000;          // (a page of 1,000 changes can be many MB; sync.js asks for smaller pages after a timeout)
const timeoutSignal = ms => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); return { signal: c.signal, done: () => clearTimeout(t) }; };
const timedOut = () => new SupaError("The sync server took too long to answer. It will be tried again.", { code: 'timeout' });

// Shown when pictures or sounds are still on the server after we tried to remove them (Delete account / Delete my synced data).
// Also what the server's delete_my_account() raises as 'media_left' when files remain.
export const MEDIA_LEFT = 'Couldn’t remove your pictures from the server. Nothing was deleted. Try again.';

export class SupaError extends Error {
  constructor(message, { status = 0, code = '', retryAfter = 0 } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;          // seconds to wait, when the server said ("you can only request this after N seconds")
  }
}

async function call(path, { method = 'GET', body, token, headers = {} } = {}) {
  let res;
  const limit = timeoutSignal(REQUEST_TIMEOUT);
  try {
    res = await fetch(SUPABASE_URL + path, {
      signal: limit.signal,
      method,
      headers: {
        apikey: SUPABASE_KEY,
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch (err) {
    limit.done();
    if (limit.signal.aborted) throw timedOut();
    throw new SupaError(navigator.onLine === false
      ? 'You’re offline. Sync will catch up when you’re back online.'
      : 'Couldn’t reach the sync server. Your cards are safe on this device and will sync when it’s back.',
    { code: 'network' });
  }
  let text;
  try { text = await res.text(); } catch { if (limit.signal.aborted) throw timedOut(); throw new SupaError("Couldn’t reach the sync server.", { code: 'network' }); } finally { limit.done(); }
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    // (The server's own refusals. supabase/limits.sql: a person's synced data is full, or the whole project is. share.sql: why a deck can't get a link.)
    const code = (/sync_data_full|sync_server_full|media_left|share_(?:too_big|limit|full|bad)/.exec(json?.message || '') || [])[0] || json?.error_code || json?.code || json?.error || '';
    const raw = json?.msg || json?.message || json?.error_description || text;
    throw new SupaError(explain(res.status, code, raw), { status: res.status, code, retryAfter: Number((/only request this after (\d+) seconds/.exec(raw || '') || [])[1]) || 0 });
  }
  return json;
}

// Supabase's error codes, in plain words.
function explain(status, code, raw) {
  // GoTrue's one-email-a-minute rule says how long is left; that is worth more than the general "too many emails".
  const wait = /only request this after (\d+) seconds/.exec(raw || '');
  if (wait) return `Wait ${wait[1]} seconds, then try again.`;
  const known = {
    invalid_credentials: 'Wrong email or password. Check both, or tap Forgot password?',
    invalid_grant: 'Wrong email or password. Check both, or tap Forgot password?',
    user_already_exists: 'There’s already an account with that email. Tap Sign in instead. You can reset your password there.',
    email_exists: 'There’s already an account with that email. Tap Sign in instead. You can reset your password there.',
    signup_disabled: 'New accounts can’t be made right now. Sign in with your existing account.',
    captcha_failed: 'The “are you a person?” check didn’t go through. Try again.',
    email_address_not_authorized: 'Study Sprint can’t send emails to that address yet. Please tell the person who shared the app with you.',
    user_banned: 'This account has been blocked. See Settings → About to contact the developer.',
    email_provider_disabled: 'New accounts can’t be made right now. Sign in with your existing account.',
    sync_items_data_size: 'One of your cards is too big to sync (over 64 KB). Shorten its text and try again.',
    sync_data_full: 'Your account’s synced data is full. New changes are kept on this device and will sync when there’s room.',
    sync_server_full: 'The sync server is full right now. Everything is safe on this device and will sync when there’s room.',
    PGRST202: 'This isn’t available on the sync server yet. Nothing was changed. Try again later.',
    '25006': 'The sync server is full right now. Everything is safe on this device and will sync when there’s room.',
    media_left: MEDIA_LEFT,
    weak_password: 'That password is too weak. Use at least 8 characters, with a letter and a number.',
    email_address_invalid: 'That email address doesn’t look right.',
    validation_failed: 'Check the email and password.',
    email_not_confirmed: 'Confirm your email first: open the link we sent to this address (check your spam folder too), then sign in here.',
    over_request_rate_limit: 'Too many tries from this network. Wait a few minutes and try again.',
    over_email_send_rate_limit: 'Too many emails were sent just now. Wait a few minutes (it can take up to an hour) and try again.',
    over_signup_rate_limit: 'Too many new accounts from this network. Wait a few minutes and try again.',
    same_password: 'That’s already your password. Pick a different one.',
    user_not_found: 'There’s no account with that email.',
    otp_expired: 'That link has expired. Ask for a new one.',
    refresh_token_not_found: 'You’ve been signed out. Sign in again to keep syncing.',
    refresh_token_already_used: 'You’ve been signed out. Sign in again to keep syncing.',
    session_not_found: 'You’ve been signed out. Sign in again to keep syncing.',
    PGRST205: 'The sync server isn’t ready yet. Your cards are safe on this device and will sync when it is.',
    '42P01': 'The sync server isn’t ready yet. Your cards are safe on this device and will sync when it is.'
  };
  if (known[code]) return known[code];
  if (status === 401 || code === 'PGRST301' || code === 'PGRST303') return 'You’ve been signed out. Sign in again to keep syncing.';
  if (status === 429) return /email/i.test(raw || '') ? known.over_email_send_rate_limit : known.over_request_rate_limit;
  if (/sync_items_data_size/.test(raw || '')) return known.sync_items_data_size;
  if (status >= 500) return 'The sync server had a problem. It will try again later.';
  return raw || `Sync error (${status}).`;
}
// Errors that mean the saved sign-in no longer works (the person has to sign in again).
export const isSignedOutError = err => err instanceof SupaError &&
  (err.status === 401 || /^(refresh_token_not_found|refresh_token_already_used|session_not_found|PGRST301|PGRST303)$/.test(err.code));

// ---------- sign in ----------
const session = json => {
  if (!json?.access_token) return null;
  return {
    access_token: json.access_token,
    refresh_token: json.refresh_token,
    expires_at: json.expires_at || Math.floor(Date.now() / 1000) + (json.expires_in || 3600),
    user: { id: json.user?.id, email: json.user?.email }
  };
};

// With a captcha set up in Supabase, every sign-up, sign-in and password reset must carry a fresh token
// (see captcha.js); without one, captcha is undefined and nothing is added.
const withCaptcha = (body, captcha) => (captcha ? { ...body, gotrue_meta_security: { captcha_token: captcha } } : body);

// Returns { session } when the account is ready, or { pending: true } when Supabase has emailed a confirmation
// link first (the person confirms, then signs in). redirectTo is where that link opens: the app.
export async function signUp(email, password, { captcha, redirectTo } = {}) {
  const query = redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : '';
  const json = await call('/auth/v1/signup' + query, { method: 'POST', body: withCaptcha({ email, password }, captcha) });
  const s = session(json);
  if (s) return { session: s };
  // With "Confirm email" on, Supabase answers 200 for an address that already has an account, with a made-up user whose
  // identities list is empty, and sends no email. Say so instead of "Check your email".
  // (Telling someone that an address already has an account is a deliberate choice: the alternative, "Check your email" with no email ever
  // coming, leaves a stranger stuck. It does let anyone test whether an address is registered; sign-in and reset answers still don't.)
  const ids = json?.identities ?? json?.user?.identities;
  if (Array.isArray(ids) && ids.length === 0) {
    throw new SupaError(explain(422, 'user_already_exists'), { status: 422, code: 'user_already_exists' });
  }
  return { pending: true };
}

// Which box on the sign-in form an error is about: 'email', 'password' or null (not about one box).
export function authErrorField(code) {
  if (/^(email_address_invalid|user_already_exists|email_exists|email_not_confirmed|user_not_found|email_address_not_authorized)$/.test(code || '')) return 'email';
  if (/^(invalid_credentials|invalid_grant|weak_password|same_password)$/.test(code || '')) return 'password';
  return null;
}
// The words for an error from sign-in, create account or forgot password. (The sync status keeps its own wording: there,
// cards are already on the device and "will sync when it's back" is true.)
export function authMessage(err, { online = true } = {}) {
  if (err?.code === 'network') {
    return online
      ? 'Couldn’t reach the sync server. Check your connection and try again. You can keep studying meanwhile.'
      : 'You’re offline. Connect to the internet to sign in. You can keep studying while offline.';
  }
  if (err?.code === 'timeout') return 'The sync server took too long to answer. Try again in a moment.';
  if (/failed to fetch|dynamically imported module|networkerror|load failed/i.test(err?.message || '')) return authMessage({ code: 'network' }, { online });
  return err?.message || 'Something went wrong. Try again.';
}
// Sends the confirmation email again (Supabase allows one a minute per address).
export async function resendSignup(email, { captcha, redirectTo } = {}) {
  const query = redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : '';
  await call('/auth/v1/resend' + query, { method: 'POST', body: withCaptcha({ type: 'signup', email }, captcha) });
}
export async function signIn(email, password, { captcha } = {}) {
  return session(await call('/auth/v1/token?grant_type=password', { method: 'POST', body: withCaptcha({ email, password }, captcha) }));
}
export async function refresh(refreshToken) {
  const s = session(await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refreshToken } }));
  if (!s) throw new SupaError('You’ve been signed out. Sign in again to keep syncing.', { status: 401, code: 'session_not_found' });
  return s;
}
// Forgot password: Supabase emails a link that opens the app (redirectTo) signed in, ready to set a new
// password. The app reads the sign-in from the link: see recoveryFromLink() in sync.js.
export async function sendPasswordReset(email, redirectTo, { captcha } = {}) {
  await call(`/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`, { method: 'POST', body: withCaptcha({ email }, captcha) });
}
export async function setPassword(accessToken, password) {
  await call('/auth/v1/user', { method: 'PUT', token: accessToken, body: { password } });
}
// Who a sign-in belongs to ({ id, email }).
export async function getUser(accessToken) {
  const u = await call('/auth/v1/user', { token: accessToken });
  return { id: u.id, email: u.email };
}
export async function signOut(accessToken) {
  // (scope=local: only this device's sign-in ends. The default, global, would sign the person out of all their other devices.)
  try { await call('/auth/v1/logout?scope=local', { method: 'POST', token: accessToken }); } catch { /* signed out here either way */ }
}

// ---------- data ----------
// Rows changed after a server change number (seq), oldest first.
export function getChanges(token, afterSeq, limit = 1000) {
  return call(`/rest/v1/sync_items?select=store,id,data,deleted,updated_at,seq&seq=gt.${afterSeq}&order=seq.asc&limit=${limit}`, { token });
}
// Add or update rows. The server keeps whichever version is newest (see supabase/setup.sql).
export function putRows(token, rows) {
  return call('/rest/v1/sync_items?on_conflict=user_id,store,id', {
    method: 'POST', token, body: rows,
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }
  });
}
// What this account uses and may use (supabase/limits.sql my_usage()): { data, media, limit } in bytes. null when
// limits.sql hasn't been run on the project yet.
export async function myUsage(token) {
  try {
    return readUsage(await call('/rest/v1/rpc/my_usage', { method: 'POST', token, body: {} }));
  } catch (err) {
    if (err.code === 'PGRST202' || err.code === '42883') return null;
    throw err;
  }
}
// Delete the signed-in account itself, with its files and data (supabase/limits.sql delete_my_account()).
// The server refuses ('media_left') while any file is still in the account's folder: nothing is deleted then.
// (Its own code, so it isn't taken for sync.js's "pictures on this device are missing", which offers Delete anyway.)
export async function deleteAccount(token) {
  try {
    await call('/rest/v1/rpc/delete_my_account', { method: 'POST', token, body: {} });
  } catch (err) {
    if (err?.code === 'media_left') throw new SupaError(MEDIA_LEFT, { status: err.status, code: 'server_media_left' });
    throw err;
  }
}
// Delete every row of this account (Settings → Sync → delete my data on the server).
export function deleteAllRows(token, userId) {
  return call(`/rest/v1/sync_items?user_id=eq.${encodeURIComponent(userId)}`, { method: 'DELETE', token });
}

// ---------- decks shared with a link (supabase/share.sql) ----------
// What these throw is put into words by shareError() in share-link.js.
const rpc = (name, body, token) => call(`/rest/v1/rpc/${name}`, { method: 'POST', token, body });
export const shareDeck = (token, deck, data) => rpc('share_deck', { deck, data }, token);          // the link's id
export const mySharedDecks = async token => (await rpc('my_shared_decks', {}, token)) || [];       // [{ id, deck, name, cards }]
export const unshareDeck = (token, link) => rpc('unshare_deck', { link }, token);
export const unshareAllDecks = token => rpc('unshare_all_decks', {}, token);
export const getSharedDeck = link => rpc('get_shared_deck', { link });                            // no sign-in needed; null when there is no such link

// ---------- pictures (Supabase Storage: bucket "media", one folder per account) ----------
// Set up by supabase/media.sql. Pictures are files, so these send and receive bytes, not JSON.
const MEDIA_MISSING = 'Pictures can’t sync yet because the sync server isn’t ready for them. Everything else is syncing.';
// ms: how long the request may take (until the answer starts; with keepTimer, until the caller has read it and calls res.limit.done()).
async function storage(path, { method = 'GET', token, body, type, ms = 60000, keepTimer = false } = {}) {
  let res;
  const limit = timeoutSignal(ms);
  try {
    res = await fetch(`${SUPABASE_URL}/storage/v1/${path}`, {
      signal: limit.signal,
      method,
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, ...(type ? { 'Content-Type': type } : {}), ...(method === 'POST' && type && !type.includes('json') ? { 'x-upsert': 'true' } : {}) },
      body
    });
  } catch {
    if (limit.signal.aborted) throw timedOut();
    throw new SupaError("Couldn’t reach the sync server.", { code: 'network' });
  } finally { if (!keepTimer) limit.done(); }
  res.limit = limit;
  if (!res.ok) {
    limit.done();
    let json = null, raw = '';
    try { raw = await res.text(); json = JSON.parse(raw); } catch { /* not JSON */ }
    const msg = String(json?.message || json?.error || '');
    // The project is over its ceiling for files: a trigger on storage.objects raises media_server_full, and the Storage API passes
    // it on as a 400 or a 500 (so look for it whatever the status, in the body however it is shaped).
    if (/media_server_full/.test(raw)) throw new SupaError(SERVER_FULL_MESSAGE, { status: res.status, code: 'media_server_full' });
    // The bucket turns away a kind of file it isn't set up for (a sound, before supabase/media.sql was run again).
    if (String(json?.statusCode) === '415' || /invalid_mime_type|mime type/i.test(`${json?.error} ${msg}`)) throw new SupaError('The sync server doesn’t take this kind of file yet.', { status: res.status, code: 'media_type' });
    if (/bucket not found/i.test(msg)) throw new SupaError(MEDIA_MISSING, { status: res.status, code: 'bucket_missing' });
    if (/row-level security|unauthorized/i.test(msg) && res.status !== 401) throw new SupaError(MEDIA_MISSING, { status: res.status, code: 'media_policy' });
    throw new SupaError(explain(res.status, json?.error || '', msg), { status: res.status, code: String(json?.statusCode || json?.error || '') });
  }
  return res;
}
// Whether the account already has this file. (A HEAD request: no bytes come back.)
export async function mediaExists(token, userId, id) {
  try {
    await storage(`object/authenticated/media/${userId}/${encodeURIComponent(id)}`, { method: 'HEAD', token });
    return true;
  } catch (err) {
    if (err.status === 400 || err.status === 404) return false;
    throw err;
  }
}
// A picture's id is never reused, so a file that is already there is the same file: nothing to send. The server checks the
// "add" rule (with the account's space limit) even for a replace, so at a full account a retry of a file it already holds would
// be refused: when that happens, ask whether the file is there, and if it is, the upload is done.
export async function uploadMedia(token, userId, id, type, data) {
  try {
    await storage(`object/media/${userId}/${encodeURIComponent(id)}`, { method: 'POST', token, body: data, type, ms: 60000 + (data?.byteLength || 0) / 20 });          // (a slow uplink: 20 KB a second)
  } catch (err) {
    if (err.code === 'media_policy' && await mediaExists(token, userId, id).catch(() => false)) return;
    throw err;
  }
}
// { type, data } of a picture, or null if the account doesn't have it.
export async function downloadMedia(token, userId, id) {
  try {
    const res = await storage(`object/authenticated/media/${userId}/${encodeURIComponent(id)}`, { token, ms: 5 * 60000, keepTimer: true });
    try {
      return { type: res.headers.get('content-type') || 'image/jpeg', data: await res.arrayBuffer() };
    } catch (err) {
      if (res.limit.signal.aborted) throw timedOut();
      throw err;
    } finally { res.limit.done(); }
  } catch (err) {
    if (err.status === 400 || err.status === 404) return null;
    throw err;
  }
}
export async function deleteMedia(token, userId, ids) {
  for (let i = 0; i < ids.length; i += 100) {         // a hundred at a time (the server limits how many one call may remove)
    await storage('object/media', { method: 'DELETE', token, type: 'application/json', body: JSON.stringify({ prefixes: ids.slice(i, i + 100).map(id => `${userId}/${id}`) }) });
  }
}
// The ids of every picture in the account (for Delete my synced data, and the held-file check in sync-quota.js). Sorted by name so
// the pages don't overlap. Paging stops only at an empty page, because a server may cap a page below the limit asked for (100, say),
// and it moves on by the number of entries it got. A server that ignores `offset` would repeat the first page for ever, so after
// MAX_LIST_PAGES pages it gives up with an error (callers fall back to something else). A sub-folder (an entry with id null) is listed
// inside, so files in it count (and are removed with their path), instead of being missed.
const MAX_LIST_PAGES = 500;
export async function listMedia(token, userId, folder = '', depth = 0) {
  const ids = [];
  for (let n = 0, offset = 0; n < MAX_LIST_PAGES; n++) {
    const res = await storage('object/list/media', { method: 'POST', token, type: 'application/json', body: JSON.stringify({ prefix: `${userId}/${folder}`, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }) });
    const page = await res.json();
    if (!page.length) return ids;
    for (const f of page) {
      if (f.id === null) { if (depth < 3) ids.push(...await listMedia(token, userId, `${folder}${f.name}/`, depth + 1)); }
      else ids.push(folder + f.name);
    }
    offset += page.length;
  }
  throw new SupaError('The list of pictures never ended.', { code: 'list_too_long' });
}
