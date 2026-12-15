/**
 * NoVA Flying Club — website backend (Google Apps Script)
 * =========================================================
 * Free, runs under the admin's Google account. It does five things:
 *   1. Email-code login (no passwords) for people listed in the "Site Access List" Google Doc.
 *   2. Gallery: lists the public "Gallery" Drive folder (newest first).
 *   3. Members-only docs: lists/serves the "Members Docs" folder ONLY to signed-in crew.
 *   4. Editable page text (content.json) for editors; uploads of photos/docs for editors.
 *   5. Aviation relays: KHEF METAR/TAF, live position of N7044S, and an automatic
 *      flight logbook (a 1-minute trigger records 7044S's ADS-B track).
 *
 * First-time setup: open this project in script.google.com, run `setup` once,
 * approve the permissions, then Deploy > New deployment > Web app
 * (Execute as: Me, Who has access: Anyone). Paste the /exec URL into assets/js/config.js.
 * See README.md for the full walkthrough.
 */

const CFG = {
  SITE_NAME: 'NoVA Flying Club',
  ROOT_FOLDER_NAME: 'NoVA Flying Club Website',
  CODE_TTL_SEC: 600,          // login codes valid 10 minutes
  MAX_CODE_TRIES: 5,
  MAX_CODE_REQUESTS: 4,       // per email per 15 minutes
  TOKEN_DAYS: 30,
  AIRPORT: 'KHEF',
  TAF_FALLBACK: 'KIAD',
  AIRCRAFT_HEX: 'a9665f',     // N7044S Mode S code
  AIRCRAFT_REG: 'N7044S',
  HOME: { lat: 38.7210, lon: -77.5151 },
  LOG_KEEP: 40,               // flights kept in the logbook
  MAX_UPLOAD_MB: 20,
  CONTENT_KEYS: ['announcement', 'about', 'membership', 'plane', 'join', 'memberNews', 'memberLinks'],
  PRIVATE_KEYS: ['memberNews', 'memberLinks'],
};

const ROLE_RANK = { member: 1, editor: 2, admin: 3 };
const PROPS = PropertiesService.getScriptProperties();
const CACHE = CacheService.getScriptCache();

/* ------------------------------------------------------------------ *
 *  ONE-TIME SETUP
 * ------------------------------------------------------------------ */

/** Run once from the editor. Safe to run again: it reuses what already exists. */
function setup() {
  const me = Session.getEffectiveUser().getEmail();
  const root = getOrCreateFolder_(DriveApp.getRootFolder(), CFG.ROOT_FOLDER_NAME);

  const gallery = getOrCreateFolder_(root, 'Gallery (public)');
  gallery.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  const docs = getOrCreateFolder_(root, 'Members Docs (private)');
  getOrCreateFolder_(docs, 'Club');
  getOrCreateFolder_(docs, 'Aircraft');

  const data = getOrCreateFolder_(root, 'Site Data (do not edit)');

  let usersId = PROPS.getProperty('USERS_DOC_ID');
  if (!usersId || !exists_(usersId)) {
    const doc = DocumentApp.create('Site Access List');
    doc.getBody().setText([
      '# NoVA Flying Club website — who can sign in',
      '# One person per line:   email - editor   or   email - member',
      '#   editor = can sign in, see member docs, edit site text, upload photos/docs',
      '#   member = can sign in and see member docs',
      '# Lines starting with # are ignored. Only the admin (owner of this doc) can change it.',
      '# Changes take effect within about a minute.',
      '',
      'someone@example.com - member',
    ].join('\n'));
    doc.saveAndClose();
    const f = DriveApp.getFileById(doc.getId());
    f.moveTo(root);
    usersId = doc.getId();
  }

  const contentId = ensureJsonFile_(data, 'content.json', 'CONTENT_FILE_ID', {});
  const logId = ensureJsonFile_(data, 'flightlog.json', 'FLIGHTLOG_FILE_ID', { flights: [] });

  PROPS.setProperties({
    ROOT_FOLDER_ID: root.getId(),
    GALLERY_FOLDER_ID: gallery.getId(),
    DOCS_FOLDER_ID: docs.getId(),
    DATA_FOLDER_ID: data.getId(),
    USERS_DOC_ID: usersId,
    CONTENT_FILE_ID: contentId,
    FLIGHTLOG_FILE_ID: logId,
  });
  if (!PROPS.getProperty('ADMIN_EMAILS')) PROPS.setProperty('ADMIN_EMAILS', me);
  if (!PROPS.getProperty('TOKEN_SECRET')) {
    PROPS.setProperty('TOKEN_SECRET', Utilities.getUuid() + Utilities.getUuid());
  }

  // Flight logger: every minute, check where 7044S is.
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'pollAircraft')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('pollAircraft').timeBased().everyMinutes(1).create();

  Logger.log('Setup complete.');
  Logger.log('Admin: ' + PROPS.getProperty('ADMIN_EMAILS'));
  Logger.log('Website folder: ' + root.getUrl());
  Logger.log('Gallery folder (drop photos here): ' + gallery.getUrl());
  Logger.log('Members docs folder: ' + docs.getUrl());
  Logger.log('Access list doc: https://docs.google.com/document/d/' + usersId + '/edit');
}

/** Optional: run to send yourself a test email (confirms mail permission works). */
function testEmail() {
  const me = Session.getEffectiveUser().getEmail();
  MailApp.sendEmail({ to: me, subject: CFG.SITE_NAME + ' backend test', body: 'Mail works. Blue skies!' });
}

/* ------------------------------------------------------------------ *
 *  WEB ENTRY POINTS
 * ------------------------------------------------------------------ */

function doGet(e) { return handle_((e && e.parameter) || {}); }

function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (x) { /* ignore */ }
  return handle_(Object.assign({}, (e && e.parameter) || {}, body));
}

function handle_(p) {
  try {
    const out = route_(p) || {};
    return json_(Object.assign({ ok: true }, out));
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

function route_(p) {
  switch (p.action) {
    case 'public':      return publicData_();
    case 'wx':          return { wx: weather_() };
    case 'live':        return { live: live_(true) };
    case 'flights':     return flights_();
    case 'requestCode': return requestCode_(p.email);
    case 'verify':      return verify_(p.email, p.code);
    case 'me':          return { user: auth_(p.token, 'member') };
    case 'private':     auth_(p.token, 'member'); return { content: readContent_(true) };
    case 'docs':        auth_(p.token, 'member'); return { groups: listDocs_() };
    case 'doc':         auth_(p.token, 'member'); return getDoc_(p.id);
    case 'saveContent': return saveContent_(auth_(p.token, 'editor'), p.key, p.value);
    case 'upload':      return upload_(auth_(p.token, 'editor'), p);
    case 'users':       auth_(p.token, 'admin'); return usersInfo_();
    default:            throw new Error('Unknown action');
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ *
 *  ACCESS LIST + LOGIN
 * ------------------------------------------------------------------ */

function normEmail_(e) { return String(e || '').trim().toLowerCase(); }

/** Parses the Site Access List doc into { email: role }. Cached 60 s. */
function readUsers_() {
  const hit = CACHE.get('users');
  if (hit) return JSON.parse(hit);
  const text = DocumentApp.openById(PROPS.getProperty('USERS_DOC_ID')).getBody().getText();
  const map = parseUsers_(text);
  CACHE.put('users', JSON.stringify(map), 60);
  return map;
}

function parseUsers_(text) {
  const map = {};
  String(text).split(/\r?\n/).forEach(raw => {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) return;
    const m = line.match(/([A-Za-z0-9._%+\-']+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})\s*(?:[-–—:,|]\s*)?(editor|member)?/i);
    if (!m) return;
    const email = normEmail_(m[1]);
    const role = (m[2] || 'member').toLowerCase();
    // If someone is listed twice, the higher role wins.
    if (!map[email] || ROLE_RANK[role] > ROLE_RANK[map[email]]) map[email] = role;
  });
  return map;
}

function admins_() {
  return String(PROPS.getProperty('ADMIN_EMAILS') || '').split(/[,\s]+/).map(normEmail_).filter(Boolean);
}

function roleFor_(email) {
  email = normEmail_(email);
  if (!email) return null;
  if (admins_().indexOf(email) >= 0) return 'admin';
  return readUsers_()[email] || null;
}

function requestCode_(email) {
  email = normEmail_(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Please enter a valid email address.');

  // Light rate limiting per address.
  const rlKey = 'rl:' + email;
  const n = Number(CACHE.get(rlKey) || 0);
  if (n >= CFG.MAX_CODE_REQUESTS) throw new Error('Too many code requests. Try again in 15 minutes.');
  CACHE.put(rlKey, String(n + 1), 900);

  const role = roleFor_(email);
  if (role) {
    const code = sixDigitCode_();
    CACHE.put('code:' + email, JSON.stringify({ h: hash_(code), tries: 0 }), CFG.CODE_TTL_SEC);
    MailApp.sendEmail({
      to: email,
      name: CFG.SITE_NAME,
      subject: 'Your ' + CFG.SITE_NAME + ' clearance code: ' + code,
      htmlBody:
        '<div style="font-family:Arial,sans-serif;max-width:420px">' +
        '<p style="color:#0B4F3C;font-size:13px;letter-spacing:2px;margin:0">NOVA FLYING CLUB · CREW AREA</p>' +
        '<h2 style="margin:8px 0 4px">Cleared to sign in.</h2>' +
        '<p>Your clearance code is:</p>' +
        '<p style="font-size:34px;letter-spacing:8px;font-weight:bold;background:#F5F0E3;' +
        'border-left:6px solid #0E7A5A;padding:12px 16px;margin:8px 0">' + code + '</p>' +
        '<p style="color:#555">It expires in 10 minutes. If you didn\'t ask for it, ignore this email.</p>' +
        '<p style="color:#555">Blue skies,<br>' + CFG.SITE_NAME + '</p></div>',
    });
  }
  // Same answer either way, so the form can't be used to discover who is on the list.
  return { sent: true };
}

function verify_(email, code) {
  email = normEmail_(email);
  code = String(code || '').replace(/\D/g, '');
  const key = 'code:' + email;
  const raw = CACHE.get(key);
  if (!raw) throw new Error('That code has expired. Request a new one.');
  const rec = JSON.parse(raw);
  if (rec.h !== hash_(code)) {
    rec.tries++;
    if (rec.tries >= CFG.MAX_CODE_TRIES) CACHE.remove(key);
    else CACHE.put(key, JSON.stringify(rec), CFG.CODE_TTL_SEC);
    throw new Error('Code doesn\'t match. Check the email and try again.');
  }
  CACHE.remove(key);
  const role = roleFor_(email);
  if (!role) throw new Error('This email is no longer on the crew list.');
  const exp = Date.now() + CFG.TOKEN_DAYS * 864e5;
  const payload = email + '|' + exp;
  const token = b64u_(Utilities.newBlob(payload).getBytes()) + '.' + sign_(payload);
  return { token: token, user: { email: email, role: role, exp: exp } };
}

/** Verifies a token and returns the CURRENT role (so removal from the list takes effect quickly). */
function auth_(token, minRole) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) throw new Error('Please sign in.');
  const payload = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString();
  if (sign_(payload) !== parts[1]) throw new Error('Please sign in again.');
  const bits = payload.split('|');
  if (Number(bits[1]) < Date.now()) throw new Error('Your session expired. Please sign in again.');
  const email = bits[0];
  const role = roleFor_(email);
  if (!role) throw new Error('This email is no longer on the crew list.');
  if (ROLE_RANK[role] < ROLE_RANK[minRole]) throw new Error('You need ' + minRole + ' access for that.');
  return { email: email, role: role, exp: Number(bits[1]) };
}

function sixDigitCode_() {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Date.now());
  let n = 0;
  for (let i = 0; i < 4; i++) n = (n * 256 + (bytes[i] & 255)) % 1000000;
  return ('000000' + n).slice(-6);
}

function hash_(s) {
  return b64u_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, PROPS.getProperty('TOKEN_SECRET') + '|' + s));
}

function sign_(payload) {
  return b64u_(Utilities.computeHmacSha256Signature(payload, PROPS.getProperty('TOKEN_SECRET')));
}

function b64u_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }

function usersInfo_() {
  CACHE.remove('users');
  const map = readUsers_();
  const list = Object.keys(map).sort().map(e => ({ email: e, role: map[e] }));
  admins_().forEach(a => list.unshift({ email: a, role: 'admin' }));
  return { users: list, docUrl: 'https://docs.google.com/document/d/' + PROPS.getProperty('USERS_DOC_ID') + '/edit' };
}

/* ------------------------------------------------------------------ *
 *  PUBLIC DATA: gallery + public page text
 * ------------------------------------------------------------------ */

function publicData_() {
  return { gallery: gallery_(), content: readContent_(false) };
}

function gallery_() {
  const hit = CACHE.get('gallery');
  if (hit) return JSON.parse(hit);
  const root = DriveApp.getFolderById(PROPS.getProperty('GALLERY_FOLDER_ID'));
  const items = [];
  const add = (folder, album) => {
    const it = folder.getFiles();
    while (it.hasNext()) {
      const f = it.next();
      if (!/^image\//.test(f.getMimeType())) continue;
      items.push({
        id: f.getId(),
        title: (f.getDescription() || prettyName_(f.getName())).slice(0, 140),
        album: album,
        t: f.getDateCreated().getTime(),
      });
    }
  };
  add(root, '');
  const sub = root.getFolders();
  while (sub.hasNext()) { const s = sub.next(); add(s, s.getName()); }
  items.sort((a, b) => b.t - a.t);   // newest first
  try { CACHE.put('gallery', JSON.stringify(items), 300); } catch (x) { /* very large galleries skip the cache */ }
  return items;
}

function prettyName_(name) {
  const base = name.replace(/\.[^.]+$/, '');
  if (/^(img|dsc|pxl|kimg|photo|image)?[_\- ]?\d+/i.test(base)) return '';
  return base.replace(/[_\-]+/g, ' ').trim();
}

function readContent_(includePrivate) {
  const id = PROPS.getProperty('CONTENT_FILE_ID');
  let all = {};
  try { all = JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString() || '{}'); } catch (x) { all = {}; }
  if (includePrivate) return all;
  const pub = {};
  Object.keys(all).forEach(k => { if (CFG.PRIVATE_KEYS.indexOf(k) < 0) pub[k] = all[k]; });
  return pub;
}

/* ------------------------------------------------------------------ *
 *  EDITOR ACTIONS
 * ------------------------------------------------------------------ */

function saveContent_(user, key, value) {
  if (CFG.CONTENT_KEYS.indexOf(key) < 0) throw new Error('That section can\'t be edited.');
  value = String(value == null ? '' : value);
  if (value.length > 30000) throw new Error('That text is too long.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const file = DriveApp.getFileById(PROPS.getProperty('CONTENT_FILE_ID'));
    let all = {};
    try { all = JSON.parse(file.getBlob().getDataAsString() || '{}'); } catch (x) { all = {}; }
    all[key] = { text: value, by: user.email, at: new Date().toISOString() };
    file.setContent(JSON.stringify(all, null, 2));
    return { saved: key, entry: all[key] };
  } finally {
    lock.releaseLock();
  }
}

function upload_(user, p) {
  const targets = {
    gallery: () => DriveApp.getFolderById(PROPS.getProperty('GALLERY_FOLDER_ID')),
    club: () => subfolder_('Club'),
    aircraft: () => subfolder_('Aircraft'),
  };
  if (!targets[p.target]) throw new Error('Unknown upload target.');
  const name = String(p.name || 'upload').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120);
  const mime = String(p.mime || 'application/octet-stream');
  if (p.target === 'gallery' && !/^image\//.test(mime)) throw new Error('Gallery uploads must be images.');
  const bytes = Utilities.base64Decode(String(p.data || ''));
  if (!bytes.length) throw new Error('Empty file.');
  if (bytes.length > CFG.MAX_UPLOAD_MB * 1048576) throw new Error('File is over ' + CFG.MAX_UPLOAD_MB + ' MB.');
  const file = targets[p.target]().createFile(Utilities.newBlob(bytes, mime, name));
  if (p.caption) file.setDescription(String(p.caption).slice(0, 140));
  if (p.target === 'gallery') CACHE.remove('gallery');
  return { id: file.getId(), name: file.getName(), by: user.email };
}

function subfolder_(name) {
  return getOrCreateFolder_(DriveApp.getFolderById(PROPS.getProperty('DOCS_FOLDER_ID')), name);
}

/* ------------------------------------------------------------------ *
 *  MEMBERS DOCS (never public)
 * ------------------------------------------------------------------ */

function listDocs_() {
  const root = DriveApp.getFolderById(PROPS.getProperty('DOCS_FOLDER_ID'));
  const groups = [];
  const filesOf = folder => {
    const out = [];
    const it = folder.getFiles();
    while (it.hasNext()) {
      const f = it.next();
      out.push({ id: f.getId(), name: f.getName(), mime: f.getMimeType(), size: f.getSize(),
                 updated: f.getLastUpdated().getTime() });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  };
  const top = filesOf(root);
  const subs = [];
  const it = root.getFolders();
  while (it.hasNext()) subs.push(it.next());
  subs.sort((a, b) => a.getName().localeCompare(b.getName()));
  subs.forEach(s => groups.push({ name: s.getName(), files: filesOf(s) }));
  if (top.length) groups.push({ name: 'General', files: top });
  return groups;
}

function getDoc_(id) {
  const file = DriveApp.getFileById(String(id || ''));
  if (!isInside_(file, PROPS.getProperty('DOCS_FOLDER_ID'))) throw new Error('Not a member document.');
  const mime = file.getMimeType();
  let blob;
  if (mime.indexOf('application/vnd.google-apps.') === 0) {
    blob = file.getAs('application/pdf');
    blob.setName(file.getName() + '.pdf');
  } else {
    blob = file.getBlob();
  }
  const bytes = blob.getBytes();
  if (bytes.length > 35 * 1048576) throw new Error('File is too large to open here; ask the admin for a Drive link.');
  return { name: blob.getName(), mime: blob.getContentType(), data: Utilities.base64Encode(bytes) };
}

function isInside_(file, folderId) {
  const seen = {};
  const queue = [];
  const p = file.getParents();
  while (p.hasNext()) queue.push(p.next());
  while (queue.length) {
    const f = queue.shift();
    const fid = f.getId();
    if (fid === folderId) return true;
    if (seen[fid]) continue;
    seen[fid] = true;
    const up = f.getParents();
    while (up.hasNext()) queue.push(up.next());
  }
  return false;
}

/* ------------------------------------------------------------------ *
 *  AVIATION RELAYS
 * ------------------------------------------------------------------ */

function fetchJson_(url) {
  const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true,
                                     headers: { 'User-Agent': 'NoVAFlyingClub-site/1.0' } });
  if (r.getResponseCode() !== 200) return null;
  const txt = r.getContentText();
  if (!txt) return null;
  try { return JSON.parse(txt); } catch (x) { return null; }
}

function weather_() {
  const hit = CACHE.get('wx');
  if (hit) return JSON.parse(hit);
  const base = 'https://aviationweather.gov/api/data/';
  const metars = fetchJson_(base + 'metar?ids=' + CFG.AIRPORT + '&format=json&hours=3') || [];
  const tafs = fetchJson_(base + 'taf?ids=' + CFG.AIRPORT + ',' + CFG.TAF_FALLBACK + '&format=json') || [];
  const taf = tafs.filter(t => t.icaoId === CFG.AIRPORT)[0] || tafs[0] || null;
  const out = {
    metar: metars[0] || null,
    history: metars.slice(0, 6).map(m => m.rawOb),
    taf: taf ? { station: taf.icaoId, raw: taf.rawTAF } : null,
    fetched: Date.now(),
  };
  CACHE.put('wx', JSON.stringify(out), 300);
  return out;
}

function live_(useCache) {
  if (useCache) { const hit = CACHE.get('live'); if (hit) return JSON.parse(hit); }
  const sources = [
    ['adsb.fi', 'https://opendata.adsb.fi/api/v2/hex/' + CFG.AIRCRAFT_HEX],
    ['adsb.lol', 'https://api.adsb.lol/v2/hex/' + CFG.AIRCRAFT_HEX],
  ];
  let out = { seen: false, checked: Date.now(), source: null };
  for (let i = 0; i < sources.length; i++) {
    const j = fetchJson_(sources[i][1]);
    if (!j) continue;
    out.source = sources[i][0];
    const list = j.ac || j.aircraft || [];
    const a = list[0];
    if (a && a.lat != null) {
      out = {
        seen: true, checked: Date.now(), source: sources[i][0],
        lat: a.lat, lon: a.lon,
        alt: a.alt_baro === 'ground' ? 0 : (a.alt_baro || a.alt_geom || null),
        onGround: a.alt_baro === 'ground',
        gs: a.gs || null, track: a.track || null, squawk: a.squawk || null, ageSec: a.seen || 0,
      };
    }
    break;
  }
  CACHE.put('live', JSON.stringify(out), 20);
  return out;
}

/**
 * Trigger (every minute): builds the logbook from ADS-B.
 * The flight in progress lives in a script property; finished flights go to flightlog.json.
 */
function pollAircraft() {
  const now = Date.now();
  const s = live_(false);
  const cur = JSON.parse(PROPS.getProperty('CUR_FLIGHT') || 'null');
  const airborne = s.seen && !s.onGround && (s.gs || 0) > 35 && (s.alt || 0) > 0;

  if (airborne) {
    const pt = [Math.round(now / 1000), round_(s.lat, 4), round_(s.lon, 4), Math.round(s.alt), Math.round(s.gs || 0)];
    const f = cur || { start: now, pts: [] };
    f.last = now;
    f.pts.push(pt);
    if (f.pts.length > 240) f.pts = f.pts.filter((p, i) => i % 2 === 0 || i === f.pts.length - 1);
    PROPS.setProperty('CUR_FLIGHT', JSON.stringify(f));
    return;
  }
  // Not airborne: close an open flight if we've not seen it airborne for 6 minutes.
  if (cur && now - cur.last > 6 * 60000) {
    if (cur.pts.length >= 3) appendFlight_(cur);
    PROPS.deleteProperty('CUR_FLIGHT');
  }
}

function appendFlight_(f) {
  const file = DriveApp.getFileById(PROPS.getProperty('FLIGHTLOG_FILE_ID'));
  let log = { flights: [] };
  try { log = JSON.parse(file.getBlob().getDataAsString() || '{"flights":[]}'); } catch (x) { /* reset */ }
  let dist = 0, maxAlt = 0;
  for (let i = 0; i < f.pts.length; i++) {
    maxAlt = Math.max(maxAlt, f.pts[i][3]);
    if (i) dist += nm_(f.pts[i - 1][1], f.pts[i - 1][2], f.pts[i][1], f.pts[i][2]);
  }
  log.flights.unshift({
    start: f.start, end: f.last, minutes: Math.round((f.last - f.start) / 60000),
    maxAlt: maxAlt, nm: Math.round(dist), pts: f.pts,
  });
  log.flights = log.flights.slice(0, CFG.LOG_KEEP);
  file.setContent(JSON.stringify(log));
  CACHE.remove('flights');
}

function flights_() {
  const hit = CACHE.get('flights');
  let log;
  if (hit) log = JSON.parse(hit);
  else {
    try { log = JSON.parse(DriveApp.getFileById(PROPS.getProperty('FLIGHTLOG_FILE_ID')).getBlob().getDataAsString()); }
    catch (x) { log = { flights: [] }; }
    const str = JSON.stringify(log);
    if (str.length < 90000) CACHE.put('flights', str, 120);
  }
  const cur = JSON.parse(PROPS.getProperty('CUR_FLIGHT') || 'null');
  return { flights: log.flights || [], current: cur };
}

function nm_(lat1, lon1, lat2, lon2) {
  const R = 3440.065, toR = Math.PI / 180;
  const dLat = (lat2 - lat1) * toR, dLon = (lon2 - lon1) * toR;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function round_(x, d) { const m = Math.pow(10, d); return Math.round(x * m) / m; }

/* ------------------------------------------------------------------ *
 *  DRIVE HELPERS
 * ------------------------------------------------------------------ */

function getOrCreateFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function ensureJsonFile_(folder, name, propKey, initial) {
  const id = PROPS.getProperty(propKey);
  if (id && exists_(id)) return id;
  const it = folder.getFilesByName(name);
  if (it.hasNext()) return it.next().getId();
  return folder.createFile(name, JSON.stringify(initial), 'application/json').getId();
}

function exists_(id) {
  try { DriveApp.getFileById(id).getName(); return true; } catch (x) { return false; }
}
