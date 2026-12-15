// Talks to the Google Apps Script backend. With no API_URL the site runs in
// "preview mode": sample data, and a role picker instead of a real login.
import { CONFIG } from './config.js';

export const PREVIEW = !CONFIG.API_URL;

// Storage that never throws (private browsing, embedded previews, etc.)
const mem = {};
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return mem[k] ?? null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { mem[k] = v; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { delete mem[k]; } },
};

export async function api(action, params = {}, { post = false } = {}) {
  if (PREVIEW) throw new Error('Preview mode: the club backend is not connected yet.');
  let res;
  if (post) {
    // text/plain avoids a CORS preflight, which Apps Script can't answer.
    res = await fetch(CONFIG.API_URL, {
      method: 'POST', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...params }),
    });
  } else {
    const q = new URLSearchParams({ action, ...params });
    res = await fetch(CONFIG.API_URL + '?' + q.toString(), { redirect: 'follow' });
  }
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

/* ---------------- session ---------------- */

const SKEY = 'nova.session';

export function getSession() {
  try {
    const s = JSON.parse(store.get(SKEY) || 'null');
    if (!s) return null;
    if (s.user && s.user.exp && s.user.exp < Date.now()) { store.del(SKEY); return null; }
    return s;
  } catch (e) { return null; }
}
export function setSession(s) { store.set(SKEY, JSON.stringify(s)); }
export function clearSession() { store.del(SKEY); }

export function role() { const s = getSession(); return s ? s.user.role : null; }
const RANK = { member: 1, editor: 2, admin: 3 };
export function can(minRole) { const r = role(); return !!r && RANK[r] >= RANK[minRole]; }

export async function authed(action, params = {}) {
  const s = getSession();
  if (!s) throw new Error('Please sign in.');
  try {
    return await api(action, { token: s.token, ...params }, { post: true });
  } catch (e) {
    if (/sign in|no longer on the crew list|expired/i.test(e.message)) clearSession();
    throw e;
  }
}

/* ---------------- preview-mode stand-ins ---------------- */

export function previewLogin(r) {
  setSession({ token: 'preview', preview: true,
               user: { email: r + '@preview.local', role: r, exp: Date.now() + 864e5 } });
}

export const PREVIEW_DOCS = [
  { name: 'Club', files: [
    { name: 'Club Bylaws.pdf' }, { name: 'Operating Rules.pdf' }, { name: 'Club Safety Program.pdf' },
    { name: 'Membership Application.pdf' }, { name: 'Insurance Form.pdf' } ] },
  { name: 'Aircraft', files: [
    { name: 'Cessna 182P POH.pdf' }, { name: 'Garmin GNS 430W Quick Reference.pdf' },
    { name: 'Uneven Fuel Flow Note.pdf' }, { name: 'N7044S Weight & Balance Calculator.xlsx' } ] },
];

export const PREVIEW_USERS = [
  { email: 'you@example.com', role: 'admin' },
  { email: 'treasurer@example.com', role: 'editor' },
  { email: 'pilot.one@example.com', role: 'member' },
  { email: 'pilot.two@example.com', role: 'member' },
];

export const PREVIEW_GALLERY = [
  ['hangar-crew.jpg', 'Hangar day crew shot', 'Events'],
  ['7044s-overhead.jpg', '7044S overhead, gear and all', 'The Plane'],
  ['7044s-climbout.jpg', 'Climbing out of Manassas', 'The Plane'],
  ['meetup-1.jpg', 'Holiday hangar flying (the indoor kind)', 'Events'],
  ['ramp-hangout.jpg', 'Ramp hangout', 'Events'],
  ['meetup-2.jpg', 'Club meetup', 'Events'],
  ['meetup-3.jpg', 'Swapping stories', 'Events'],
].map(([f, title, album], i) => ({ src: 'assets/img/gallery/' + f, title, album, t: Date.now() - i * 864e5 }));
