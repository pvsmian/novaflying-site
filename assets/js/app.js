import { CONFIG } from './config.js';
import { DEFAULT_CONTENT, SECTION_LABELS } from './content-defaults.js';
import { api, authed, PREVIEW, getSession, setSession, clearSession, can, previewLogin, store,
         PREVIEW_DOCS, PREVIEW_USERS, PREVIEW_GALLERY } from './api.js';
import * as W from './widgets.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const main = $('#main');

const state = { content: { ...DEFAULT_CONTENT }, meta: {}, gallery: null, loaded: null, timers: [] };

/* ---------------- tiny markdown (safe: escapes first) ---------------- */
function inline(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+|#[^\s)]*)\)/g,
      (m, t, u) => `<a href="${u}"${u.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`);
}
export function md(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  let html = '', list = false, para = [];
  const flush = () => { if (para.length) { html += `<p>${inline(para.join(' '))}</p>`; para = []; } };
  const endList = () => { if (list) { html += '</ul>'; list = false; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^#{1,3}\s/.test(line)) { flush(); endList(); html += `<h3>${inline(line.replace(/^#+\s/, ''))}</h3>`; }
    else if (/^\s*[-*]\s+/.test(line)) { flush(); if (!list) { html += '<ul>'; list = true; } html += `<li>${inline(line.replace(/^\s*[-*]\s+/, ''))}</li>`; }
    else if (!line.trim()) { flush(); endList(); }
    else { endList(); para.push(line.trim()); }
  }
  flush(); endList();
  return html;
}

const text = key => state.content[key] ?? '';

function editable(key, extraClass = '') {
  const meta = state.meta[key];
  return `<div class="prose editable ${extraClass}" data-key="${key}">
    ${md(text(key))}
    ${can('editor') ? `<button class="edit-btn" data-edit="${key}" title="Edit this section">✎ Edit</button>` : ''}
    ${meta && can('editor') ? `<p class="mini meta">Last edited by ${esc(meta.by)} · ${new Date(meta.at).toLocaleDateString()}</p>` : ''}
  </div>`;
}

/* ---------------- data loading ---------------- */
function absorbContent(obj, privateToo) {
  Object.entries(obj || {}).forEach(([k, v]) => {
    if (v && typeof v === 'object') { state.content[k] = v.text ?? ''; state.meta[k] = { by: v.by, at: v.at }; }
    else if (typeof v === 'string') state.content[k] = v;
  });
}

async function loadPublic() {
  if (state.loaded) return state.loaded;
  state.loaded = (async () => {
    if (PREVIEW) {
      try { absorbContent(JSON.parse(store.get('nova.preview.content') || '{}')); } catch (e) { /* ignore */ }
      state.gallery = PREVIEW_GALLERY;
      return;
    }
    try {
      const r = await api('public');
      absorbContent(r.content);
      state.gallery = (r.gallery || []).map(g => ({
        src: `https://lh3.googleusercontent.com/d/${g.id}=w900`,
        full: `https://lh3.googleusercontent.com/d/${g.id}=w2200`,
        title: g.title, album: g.album, t: g.t,
      }));
    } catch (e) {
      console.warn('Backend unavailable, using built-in content', e);
      state.gallery = PREVIEW_GALLERY;
    }
  })();
  return state.loaded;
}

async function loadPrivate() {
  if (PREVIEW || !getSession()) return;
  try { const r = await authed('private'); absorbContent(r.content, true); } catch (e) { /* shown elsewhere */ }
}

function renderNotam() {
  const n = text('announcement').trim();
  const el = $('#notam');
  if (!n) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  el.innerHTML = `<div class="wrap"><span class="notam-tag">NOTAM</span><div class="notam-text">${md(n)}</div>
    ${can('editor') ? `<button class="edit-btn small" data-edit="announcement">✎</button>` : ''}</div>`;
}

/* ---------------- pages ---------------- */
const pages = {
  async home() {
    const s = W.sunTimes();
    main.innerHTML = `
    <section class="hero">
      <picture>
        <source media="(max-width: 700px)" srcset="assets/img/hero-portrait.jpg">
        <img src="assets/img/hero-takeoff.jpg" alt="Club Cessna 182 N7044S lifting off" fetchpriority="high">
      </picture>
      <div class="hero-inner wrap">
        <p class="eyebrow">Manassas · ${CONFIG.AIRPORT.id} · est. by pilots, for pilots</p>
        <h1>Fly with us.</h1>
        <p class="lede">One well-loved Skylane, with costs split the friendly way.</p>
        <div class="cta"><a class="btn" href="#/join">How to join</a><a class="btn ghost" href="#/plane">Meet 7044S</a></div>
      </div>
      <div class="livery" aria-hidden="true"></div>
    </section>

    <section class="band numbers"><div class="wrap">
      <div><b>1</b><span>Cessna 182P Skylane</span></div>
      <div><b>230</b><span>horsepower</span></div>
      <div><b>75</b><span>gallons usable</span></div>
      <div><b>$140</b><span>per hour, wet</span></div>
    </div></section>

    <section class="today wrap">
      <header class="sec-h">
        <h2>Today at ${CONFIG.AIRPORT.id}</h2>
        <p class="clock"><span id="zulu">${W.zulu()}</span> · sunset ${s.sunset ? s.sunset.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }) : '—'}</p>
      </header>
      <div class="grid g3" id="wx-grid"><article class="card loading">Pulling the weather…</article></div>
      <h3 class="sub">Sky check <small>— the nearest VDOT road cams, since ${CONFIG.AIRPORT.id} has no weather cam. Look for cloud bases and wet roads.</small></h3>
      ${W.skycamsHTML()}
      <p class="mini credit">Camera images: VDOT 511 Virginia, refreshed every minute. <a href="https://511.vdot.virginia.gov/" target="_blank" rel="noopener">More cams</a></p>
      <div id="outlook"></div>
    </section>

    <section class="where">
      <div class="wrap">
        <header class="sec-h"><h2>Where's 7044S been?</h2><p class="mini">Auto-logbook from ADS-B · ${W.trackerLinks()}</p></header>
        <div class="map-grid"><div id="map" class="map"></div><div id="loglist"></div></div>
      </div>
    </section>

    <section class="fun wrap">
      <header class="sec-h"><h2>Hangar talk</h2></header>
      <div class="grid g3">
        <div id="joke">${W.jokeCard()}</div>
        ${W.podcastsCard()}
        <article class="card cta-card">
          <header class="card-h"><span class="tag">Inside the DC SFRA</span></header>
          <p>${CONFIG.AIRPORT.id} sits inside the Washington DC Special Flight Rules Area. File, squawk, talk — and keep your SFRA training current.</p>
          <p><a class="btn small" href="https://www.faasafety.gov/gslac/ALC/course_content.aspx?cID=405" target="_blank" rel="noopener">FAA SFRA course</a>
             <a class="btn small ghost" href="https://tfr.faa.gov/" target="_blank" rel="noopener">TFRs</a></p>
        </article>
      </div>
    </section>`;

    // async fills
    W.loadWeather().then(w => {
      $('#wx-grid') && ($('#wx-grid').innerHTML = W.wxCard(w) + W.runwayCard(w) + W.daCard(w) + W.sunCard());
    }).catch(() => { $('#wx-grid') && ($('#wx-grid').innerHTML = `<article class="card">Weather is unavailable right now. <a href="https://aviationweather.gov/data/metar/?id=${CONFIG.AIRPORT.id}" target="_blank" rel="noopener">Check AWC</a>.</article>${W.sunCard()}`); });
    W.outlookCard().then(h => { $('#outlook') && ($('#outlook').innerHTML = h); });
    const live = await W.loadLive();
    setLiveChip(live);
    const { flights, current, sample } = await W.loadFlights();
    if ($('#loglist')) {
      $('#loglist').innerHTML = (sample ? '<p class="note">Preview: showing a <b>sample</b> track. Real flights appear once the backend\'s logger is running.</p>' : '') + W.flightRows(flights);
      const m = await W.mountFlightMap($('#map'), flights, current, live);
      wireLog(m, flights);
    }
    state.timers.push(setInterval(() => { const z = $('#zulu'); if (z) z.textContent = W.zulu(); }, 30000));
    state.timers.push(setInterval(() => W.refreshCams(), 60000));
  },

  async club() {
    main.innerHTML = `
    <section class="page-h"><div class="wrap"><p class="eyebrow">The club</p><h1>Pilots who'd rather share a great airplane than own a lonely one.</h1></div><div class="livery" aria-hidden="true"></div></section>
    <section class="wrap two">
      <div>${editable('about')}</div>
      <aside class="side">
        <figure class="polaroid"><img src="assets/img/gallery/hangar-crew.jpg" alt="Club members in the hangar with N7044S" loading="lazy"><figcaption>Hangar day, the whole crew</figcaption></figure>
        <figure class="polaroid tilt"><img src="assets/img/gallery/meetup-1.jpg" alt="Members at a club meetup" loading="lazy"><figcaption>Debrief, with snacks</figcaption></figure>
      </aside>
    </section>
    <section class="paper"><div class="wrap two">
      <div>${editable('membership')}</div>
      <aside class="side"><div class="card"><header class="card-h"><span class="tag">Home base</span></header>
        <p><b>${CONFIG.AIRPORT.name} (${CONFIG.AIRPORT.id})</b><br>${CONFIG.AIRPORT.address}</p>
        <ul class="freqs">${Object.entries(CONFIG.AIRPORT.freqs).map(([k, v]) => { const m = (CONFIG.AIRPORT.liveatc || {})[k]; return `<li><span>${k}</span><b>${m ? `<a href="https://www.liveatc.net/hlisten.php?mount=${m}&icao=khef" target="_blank" rel="noopener" title="Listen live on LiveATC">${v} 🎧</a>` : v}</b></li>`; }).join('')}<li><span>AWOS phone</span><b><a href="tel:+1${CONFIG.AIRPORT.awosPhone.replace(/\D/g, '')}">${CONFIG.AIRPORT.awosPhone}</a></b></li></ul>
        <p><a class="btn small" href="#/join">Interested? Start here</a></p></div></aside>
    </div></section>`;
  },

  async plane() {
    const live = W.loadLive();
    main.innerHTML = `
    <section class="page-h plane-h"><div class="wrap"><p class="eyebrow">The airplane</p><h1>N7044S, the Skylane.</h1></div><div class="livery" aria-hidden="true"></div></section>
    <section class="wrap two">
      <div>${editable('plane')}
        <figure class="wide-photo"><img src="assets/img/gallery/7044s-overhead.jpg" alt="N7044S flying overhead" loading="lazy"></figure>
      </div>
      <aside class="side">
        <div class="dataplate">
          <p class="dp-title">CESSNA AIRCRAFT CO · WICHITA</p>
          <dl>
            <div><dt>Model</dt><dd>182P Skylane</dd></div><div><dt>Year</dt><dd>1976</dd></div>
            <div><dt>Serial</dt><dd>18265053</dd></div><div><dt>Reg.</dt><dd>N7044S</dd></div>
            <div><dt>Engine</dt><dd>Continental O-470-S</dd></div><div><dt>Power</dt><dd>230 hp @ 2600</dd></div>
            <div><dt>Fuel</dt><dd>80 gal (75 usable)</dd></div><div><dt>Seats</dt><dd>4</dd></div>
            <div><dt>Empty wt</dt><dd>1,844.5 lb</dd></div><div><dt>Useful load</dt><dd>1,105.5 lb</dd></div>
            <div><dt>Mode S</dt><dd>A9665F</dd></div><div><dt>Rate</dt><dd>$140/hr wet</dd></div>
          </dl>
        </div>
        <div class="card"><header class="card-h"><span class="tag">Panel</span></header>
          <ul class="ticks-list"><li>Garmin GNS 430W, WAAS GPS / nav / com</li><li>KX 155 nav / com</li><li>Garmin GTX 345 ADS-B In/Out transponder</li>
          <li>Dual VORs</li><li>KMA 24H audio panel</li><li>EGT and carb temp gauges</li><li>IFR certified</li><li>Club Stratux ADS-B receiver for your tablet</li></ul></div>
      </aside>
    </section>
    <section class="where"><div class="wrap">
      <header class="sec-h"><h2>Recent flights</h2><p class="mini">${W.trackerLinks()}</p></header>
      <div class="map-grid"><div id="map" class="map"></div><div id="loglist"></div></div>
    </div></section>`;
    const l = await live; setLiveChip(l);
    const { flights, current, sample } = await W.loadFlights();
    if ($('#loglist')) {
      $('#loglist').innerHTML = (sample ? '<p class="note">Preview: a <b>sample</b> track is shown.</p>' : '') + W.flightRows(flights);
      const m = await W.mountFlightMap($('#map'), flights, current, l);
      wireLog(m, flights);
    }
  },

  async gallery() {
    await loadPublic();
    const items = state.gallery || [];
    const albums = [...new Set(items.map(i => i.album).filter(Boolean))];
    main.innerHTML = `
    <section class="page-h"><div class="wrap"><p class="eyebrow">Gallery</p><h1>Proof we actually fly.</h1>
      <p class="lede">${items.length} photos, newest first.${can('editor') ? ' Add more from the Crew area, or drop them into the Gallery folder in Google Drive.' : ''}</p></div><div class="livery" aria-hidden="true"></div></section>
    <section class="wrap">
      ${albums.length ? `<div class="chips" role="tablist"><button class="chip on" data-album="">All</button>${albums.map(a => `<button class="chip" data-album="${esc(a)}">${esc(a)}</button>`).join('')}</div>` : ''}
      <div class="masonry" id="masonry">${items.map((g, i) => `
        <figure class="ph" data-i="${i}" data-album="${esc(g.album || '')}">
          <img src="${esc(g.src)}" alt="${esc(g.title || 'Club photo')}" loading="lazy" referrerpolicy="no-referrer">
          ${g.title ? `<figcaption>${esc(g.title)}</figcaption>` : ''}
        </figure>`).join('') || '<p class="note">No photos yet. Drop some into the Gallery folder in Drive.</p>'}</div>
    </section>`;
  },

  async join() {
    main.innerHTML = `
    <section class="page-h"><div class="wrap"><p class="eyebrow">Join</p><h1>Pull up a chair in the hangar.</h1></div><div class="livery" aria-hidden="true"></div></section>
    <section class="wrap two">
      <div>${editable('join', 'checklist')}</div>
      <aside class="side">
        <div class="card cta-card">
          <header class="card-h"><span class="tag">Contact the club</span></header>
          <p>Tell us your certificate, ratings, roughly how much you fly, and what you'd like to do with a Skylane.</p>
          <p><a class="btn" href="mailto:${CONFIG.EMAIL}?subject=${encodeURIComponent("I'd like to know more about the club")}">Email ${CONFIG.EMAIL}</a></p>
          <p class="mini">Or catch us around the ${CONFIG.AIRPORT.id} hangars on a nice Saturday.</p>
        </div>
        <div class="card"><header class="card-h"><span class="tag">The numbers</span></header>${md(text('membership').split('## Reservations')[0])}</div>
      </aside>
    </section>`;
  },

  async crew() {
    const s = getSession();
    if (!s) return renderLogin();
    await loadPrivate();
    const u = s.user;
    main.innerHTML = `
    <section class="page-h crew-h"><div class="wrap">
      <p class="eyebrow">Crew area ${s.preview ? '· <b>preview</b>' : ''}</p>
      <h1>Welcome back${u.email ? ', ' + esc(u.email.split('@')[0]) : ''}.</h1>
      <p class="lede">Signed in as <b>${esc(u.email)}</b> <span class="role role-${u.role}">${u.role}</span>
        <button class="link" data-act="logout">Sign out</button></p></div><div class="livery" aria-hidden="true"></div></section>
    ${s.preview ? `<div class="wrap"><p class="note">Preview mode: documents and edits are stand-ins until the club backend is connected. Edits are saved only in this browser.</p></div>` : ''}
    <section class="wrap two">
      <div>
        <h2 class="h2line">Bulletin</h2>${editable('memberNews')}
        <h2 class="h2line">Documents</h2><div id="docs" class="docs"><p class="mini">Loading documents…</p></div>
      </div>
      <aside class="side">
        <div class="card"><header class="card-h"><span class="tag">Quick links</span></header>${editable('memberLinks', 'compact')}</div>
        ${can('editor') ? editorTools() : ''}
        ${can('admin') ? `<div class="card" id="admin-card"><header class="card-h"><span class="tag">Crew list · admin</span></header><p class="mini">Loading…</p></div>` : ''}
      </aside>
    </section>`;
    renderDocs();
    if (can('admin')) renderAdmin();
  },
};

/* ---------------- shared bits ---------------- */
function setLiveChip(l) {
  const el = $('#live-chip'); if (!el) return;
  const t = W.liveText(l);
  el.className = 'live-chip ' + t.cls;
  el.innerHTML = `<span class="dot"></span><span>${CONFIG.AIRCRAFT.short}: ${esc(t.text)}</span>`;
}

function wireLog(m, flights) {
  $$('.logbtn').forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.i);
    $$('.logbtn').forEach(x => x.classList.toggle('on', x === b));
    if (!m) return;
    m.lines.forEach((ln, j) => ln.setStyle({ opacity: j === i ? 1 : 0.25, weight: j === i ? 5 : 2 }));
    try { m.map.fitBounds(m.lines[i].getBounds().pad(0.2)); } catch (e) { /* noop */ }
  }));
}

/* ---------------- login ---------------- */
function renderLogin(msg = '') {
  main.innerHTML = `
  <section class="page-h crew-h"><div class="wrap"><p class="eyebrow">Crew area</p><h1>Request clearance.</h1>
    <p class="lede">Members and editors sign in with a one-time code sent to their email. No passwords to forget.</p></div><div class="livery" aria-hidden="true"></div></section>
  <section class="wrap narrow">
    ${PREVIEW ? `
    <div class="card">
      <header class="card-h"><span class="tag">Preview mode</span></header>
      <p>The club's backend isn't connected yet, so real sign-in is off. Take a look around as:</p>
      <p class="btnrow"><button class="btn" data-preview="member">Member</button><button class="btn" data-preview="editor">Editor</button><button class="btn ghost" data-preview="admin">Admin</button></p>
    </div>` : `
    <form class="card login" id="login-form">
      <header class="card-h"><span class="tag">Step 1 · who's asking</span></header>
      <label class="field"><span>Email on the crew list</span><input type="email" name="email" required autocomplete="email" placeholder="you@example.com"></label>
      <button class="btn" type="submit">Send my code</button>
      <p class="mini" id="login-msg">${esc(msg)}</p>
    </form>
    <form class="card login" id="code-form" hidden>
      <header class="card-h"><span class="tag">Step 2 · readback</span></header>
      <label class="field"><span>6-digit clearance code</span><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required placeholder="123456" class="codebox"></label>
      <button class="btn" type="submit">Sign in</button>
      <p class="mini" id="code-msg"></p>
    </form>`}
    <p class="mini">Not on the list? Ask the club admin to add you.</p>
  </section>`;

  if (PREVIEW) return;
  let email = '';
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    email = e.target.email.value.trim();
    const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      await api('requestCode', { email }, { post: true });
      $('#login-msg').textContent = 'If that address is on the crew list, a code is on its way. Check spam too.';
      $('#code-form').hidden = false; $('#code-form').code.focus();
    } catch (err) { $('#login-msg').textContent = err.message; }
    btn.disabled = false; btn.textContent = 'Send my code';
  });
  $('#code-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try {
      const r = await api('verify', { email, code: e.target.code.value }, { post: true });
      setSession({ token: r.token, user: r.user });
      state.loaded = null; await loadPublic(); renderNotam(); route();
    } catch (err) { $('#code-msg').textContent = err.message; btn.disabled = false; }
  });
}

/* ---------------- docs ---------------- */
async function renderDocs() {
  const box = $('#docs'); if (!box) return;
  let groups;
  try { groups = PREVIEW || getSession().preview ? PREVIEW_DOCS : (await authed('docs')).groups; }
  catch (e) { box.innerHTML = `<p class="note">${esc(e.message)}</p>`; return; }
  if (!groups.length) { box.innerHTML = '<p class="note">No documents yet. Put files in the Members Docs folder in Drive.</p>'; return; }
  const icon = n => /\.pdf$|pdf/i.test(n) ? 'PDF' : /xls|sheet/i.test(n) ? 'XLS' : /doc|word|document/i.test(n) ? 'DOC' : /jpe?g|png|image/i.test(n) ? 'IMG' : 'FILE';
  box.innerHTML = groups.map(g => `
    <div class="docgroup"><h3>${esc(g.name)}</h3><ul>${g.files.map(f => `
      <li><button class="doc" data-id="${esc(f.id || '')}" data-name="${esc(f.name)}">
        <span class="ext">${icon(f.mime || f.name)}</span><span class="nm">${esc(f.name)}</span>
        ${f.updated ? `<span class="mini">${new Date(f.updated).toLocaleDateString()}</span>` : ''}
      </button></li>`).join('') || '<li class="mini">Empty</li>'}</ul></div>`).join('');
}

async function openDoc(btn) {
  if (!btn.dataset.id) { toast('Preview mode: documents open once the backend is connected.'); return; }
  const isPdf = /\.pdf$/i.test(btn.dataset.name) || !/\.\w+$/.test(btn.dataset.name);
  const win = isPdf ? window.open('', '_blank') : null;
  if (win) win.document.write('<p style="font-family:sans-serif;padding:2rem">Opening document…</p>');
  btn.classList.add('busy');
  try {
    const r = await authed('doc', { id: btn.dataset.id });
    const bytes = Uint8Array.from(atob(r.data), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: r.mime }));
    if (win && /pdf/.test(r.mime)) win.location.href = url;
    else { if (win) win.close(); const a = document.createElement('a'); a.href = url; a.download = r.name; document.body.appendChild(a); a.click(); a.remove(); }
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (e) { if (win) win.close(); toast(e.message); }
  btn.classList.remove('busy');
}

/* ---------------- editor tools ---------------- */
function editorTools() {
  return `
  <div class="card" id="editor-card">
    <header class="card-h"><span class="tag">Editor tools</span></header>
    <label class="field"><span>Edit a page section</span>
      <select id="edit-pick">${Object.entries(SECTION_LABELS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
    <button class="btn small" data-act="edit-picked">Open editor</button>
    <hr>
    <form id="upload-form">
      <label class="field"><span>Upload to</span>
        <select name="target"><option value="gallery">Gallery (public photo)</option><option value="club">Members docs · Club</option><option value="aircraft">Members docs · Aircraft</option></select></label>
      <label class="field"><span>Files</span><input type="file" name="files" multiple required></label>
      <label class="field"><span>Caption (photos, optional)</span><input name="caption" maxlength="140"></label>
      <button class="btn small" type="submit">Upload</button>
      <p class="mini" id="up-msg">Photos are resized to 2400 px. You can also just drop files into the Drive folders.</p>
    </form>
  </div>`;
}

function openEditor(key) {
  const dlg = $('#editor');
  $('#ed-title').textContent = SECTION_LABELS[key] || key;
  const ta = $('#ed-text'); ta.value = text(key);
  const prev = () => { $('#ed-preview').innerHTML = md(ta.value) || '<p class="mini">(empty)</p>'; };
  ta.oninput = prev; prev();
  dlg.dataset.key = key;
  $('#ed-msg').textContent = '';
  dlg.showModal();
  ta.focus();
}

async function saveEditor() {
  const dlg = $('#editor'); const key = dlg.dataset.key; const val = $('#ed-text').value;
  const btn = $('#ed-save'); btn.disabled = true; $('#ed-msg').textContent = 'Saving…';
  try {
    if (getSession().preview) {
      const saved = JSON.parse(store.get('nova.preview.content') || '{}'); saved[key] = val;
      store.set('nova.preview.content', JSON.stringify(saved));
      state.content[key] = val; state.meta[key] = { by: getSession().user.email, at: new Date().toISOString() };
    } else {
      const r = await authed('saveContent', { key, value: val });
      state.content[key] = val; state.meta[key] = { by: r.entry.by, at: r.entry.at };
    }
    dlg.close(); renderNotam(); route(true); toast('Saved. Blue skies.');
  } catch (e) { $('#ed-msg').textContent = e.message; }
  btn.disabled = false;
}

function shrinkImage(file, max = 2400) {
  return new Promise((ok) => {
    if (!/^image\/(jpeg|png|webp)/.test(file.type)) return ok(file);
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      if (s === 1 && file.size < 3e6) { URL.revokeObjectURL(url); return ok(file); }
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => { URL.revokeObjectURL(url); ok(new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })); }, 'image/jpeg', 0.86);
    };
    img.onerror = () => { URL.revokeObjectURL(url); ok(file); };
    img.src = url;
  });
}

const toB64 = file => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = fail; r.readAsDataURL(file); });

async function doUpload(form) {
  const msg = $('#up-msg'); const target = form.target.value; const files = [...form.files.files];
  if (getSession().preview) { msg.textContent = 'Preview mode: uploads go live once the backend is connected.'; return; }
  let n = 0;
  for (const f0 of files) {
    msg.textContent = `Uploading ${n + 1} of ${files.length}…`;
    try {
      const f = target === 'gallery' ? await shrinkImage(f0) : f0;
      await authed('upload', { target, name: f.name, mime: f.type || 'application/octet-stream', data: await toB64(f), caption: form.caption.value });
      n++;
    } catch (e) { msg.textContent = `${f0.name}: ${e.message}`; return; }
  }
  msg.textContent = `Uploaded ${n} file${n === 1 ? '' : 's'}.`;
  form.reset();
  if (target === 'gallery') state.loaded = null; else renderDocs();
}

/* ---------------- admin ---------------- */
async function renderAdmin() {
  const card = $('#admin-card'); if (!card) return;
  let users, docUrl;
  if (getSession().preview) { users = PREVIEW_USERS; docUrl = null; }
  else { try { const r = await authed('users'); users = r.users; docUrl = r.docUrl; } catch (e) { card.innerHTML += `<p class="note">${esc(e.message)}</p>`; return; } }
  card.innerHTML = `<header class="card-h"><span class="tag">Crew list · admin</span><span class="mini">${users.length}</span></header>
    <ul class="crewlist">${users.map(u => `<li><span>${esc(u.email)}</span><span class="role role-${u.role}">${u.role}</span></li>`).join('')}</ul>
    <p class="mini">To add or remove people, edit the <b>Site Access List</b> doc in Drive: one line per person, <code>email - editor</code> or <code>email - member</code>. Changes apply within a minute.</p>
    ${docUrl ? `<p><a class="btn small" href="${esc(docUrl)}" target="_blank" rel="noopener">Open the access list</a></p>` : '<p class="mini">(Opens the Google Doc once the backend is connected.)</p>'}`;
}

/* ---------------- lightbox ---------------- */
let lbIndex = 0, lbItems = [];
function openLightbox(i) {
  lbItems = $$('#masonry .ph').filter(f => !f.hidden).map(f => state.gallery[Number(f.dataset.i)]);
  const pos = lbItems.indexOf(state.gallery[i]); lbIndex = pos < 0 ? 0 : pos;
  showLb(); $('#lightbox').showModal();
}
function showLb() {
  const g = lbItems[lbIndex]; if (!g) return;
  $('#lb-img').src = g.full || g.src; $('#lb-img').alt = g.title || 'Club photo';
  $('#lb-cap').textContent = [g.title, g.album].filter(Boolean).join(' · ');
}
function stepLb(d) { lbIndex = (lbIndex + d + lbItems.length) % lbItems.length; showLb(); }

/* ---------------- toast ---------------- */
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 3500);
}

/* ---------------- router ---------------- */
async function route(keepScroll = false) {
  state.timers.forEach(clearInterval); state.timers = [];
  const name = (location.hash.replace(/^#\/?/, '').split('/')[0] || 'home').toLowerCase();
  const page = pages[name] || pages.home;
  $$('.nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#/' + (pages[name] ? name : '')));
  document.body.classList.remove('nav-open');
  document.title = (name === 'home' || !pages[name] ? '' : name[0].toUpperCase() + name.slice(1) + ' · ') + CONFIG.CLUB;
  const y = window.scrollY;
  await loadPublic();
  renderNotam();
  updateCrewLink();
  await page();
  if (keepScroll) window.scrollTo(0, y); else window.scrollTo(0, 0);
}

/* ---------------- header: live air/ground indicator ---------------- */
async function pollLive() {
  const el = $('#live-ind'); if (!el) return;
  let l;
  try { l = await W.loadLive(); } catch (e) { l = { unknown: true }; }
  const t = W.liveText(l);
  el.className = 'live-ind ' + t.cls;
  const label = t.cls === 'air' ? 'Flying' : t.cls === 'ground' ? 'On ground' : t.cls === 'idle' ? 'Hangar' : '—';
  el.querySelector('.li-label').textContent = label;
  el.title = `${CONFIG.AIRCRAFT.reg}: ${t.text}`;
  el.setAttribute('aria-label', el.title);
  if (t.cls === 'air') el.querySelector('.li-plane').style.transform = `rotate(${Math.round(l.track || 0)}deg)`;
  else el.querySelector('.li-plane').style.transform = '';
}

function updateCrewLink() {
  const s = getSession(); const a = $('#crew-link');
  a.textContent = s ? 'Crew ✓' : 'Crew login';
}

/* ---------------- global events ---------------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-edit],[data-act],[data-preview],.doc,.ph,.chip');
  if (!t) return;
  if (t.dataset.edit) return openEditor(t.dataset.edit);
  if (t.dataset.preview) { previewLogin(t.dataset.preview); return route(); }
  if (t.classList.contains('doc')) return openDoc(t);
  if (t.classList.contains('ph')) return openLightbox(Number(t.dataset.i));
  if (t.classList.contains('chip')) {
    $$('.chip').forEach(c => c.classList.toggle('on', c === t));
    $$('#masonry .ph').forEach(f => { f.hidden = t.dataset.album && f.dataset.album !== t.dataset.album; });
    return;
  }
  switch (t.dataset.act) {
    case 'logout': clearSession(); state.loaded = null; state.content = { ...DEFAULT_CONTENT }; state.meta = {}; return route();
    case 'next-joke': $('#joke').innerHTML = W.jokeCard(); return;
    case 'edit-picked': return openEditor($('#edit-pick').value);
    case 'nav': document.body.classList.toggle('nav-open'); return;
    case 'lb-prev': return stepLb(-1);
    case 'lb-next': return stepLb(1);
    case 'lb-close': return $('#lightbox').close();
    case 'ed-cancel': return $('#editor').close();
    case 'ed-save': return saveEditor();
  }
});

document.addEventListener('input', e => {
  if (e.target.id === 'phon-in') $('#phon-out').textContent = W.toPhonetic(e.target.value) || '—';
});
document.addEventListener('submit', e => {
  if (e.target.id === 'upload-form') { e.preventDefault(); doUpload(e.target); }
});
document.addEventListener('keydown', e => {
  if (!$('#lightbox').open) return;
  if (e.key === 'ArrowLeft') stepLb(-1);
  if (e.key === 'ArrowRight') stepLb(1);
});
let touchX = null;
$('#lightbox').addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
$('#lightbox').addEventListener('touchend', e => {
  if (touchX == null) return; const dx = e.changedTouches[0].clientX - touchX; touchX = null;
  if (Math.abs(dx) > 40) stepLb(dx < 0 ? 1 : -1);
});
$('#lightbox').addEventListener('click', e => { if (e.target.id === 'lightbox') $('#lightbox').close(); });

window.addEventListener('hashchange', () => route());
$('#year').textContent = new Date().getFullYear();
if (PREVIEW) document.body.classList.add('is-preview');
$('#fsp-link').href = CONFIG.FSP_URL;
route();
pollLive();
setInterval(() => { if (!document.hidden) pollLive(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) pollLive(); });
