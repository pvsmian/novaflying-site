// Aviation widgets: weather, runway winds, density altitude, sun/night times,
// 3-day outlook, sky cams, live 7044S position, logbook map, jokes, phonetics.
import { CONFIG } from './config.js';
import { api, PREVIEW, store } from './api.js';
import { JOKES } from './jokes.js';

const A = CONFIG.AIRPORT;
const $ = (sel, root = document) => root.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r0 = n => Math.round(n);
const fmtTime = d => d ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }) : '—';
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`; };

async function withTimeout(promise, ms = 8000) {
  let t; const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), ms); });
  try { return await Promise.race([promise, timeout]); } finally { clearTimeout(t); }
}

/* ================= math ================= */

export function flightCategory(ceilFt, visSM) {
  const c = ceilFt ?? 99999, v = visSM ?? 99;
  if (c < 500 || v < 1) return 'LIFR';
  if (c < 1000 || v < 3) return 'IFR';
  if (c <= 3000 || v <= 5) return 'MVFR';
  return 'VFR';
}

export function windComponents(wdir, spd, rwyHdg) {
  const a = (wdir - rwyHdg) * Math.PI / 180;
  return { head: spd * Math.cos(a), cross: spd * Math.sin(a) }; // cross > 0 = from the right
}

export function densityAltitude(elevFt, tempC, altimInHg) {
  const pa = elevFt + (29.92 - altimInHg) * 1000;
  const isa = 15 - 1.98 * pa / 1000;
  return { pa, da: pa + 118.8 * (tempC - isa), isa };
}

/** NOAA "Almanac for Computers" sunrise/sunset. zenith 90.833 = official, 96 = civil twilight. */
export function sunEvent(date, lat, lon, zenith, rising) {
  const rad = Math.PI / 180, deg = 180 / Math.PI;
  const y = date.getFullYear(), mo = date.getMonth(), d = date.getDate();
  const N = Math.floor((Date.UTC(y, mo, d) - Date.UTC(y, 0, 0)) / 864e5);
  const lngHour = lon / 15;
  const t = N + ((rising ? 6 : 18) - lngHour) / 24;
  const M = 0.9856 * t - 3.289;
  let L = M + 1.916 * Math.sin(M * rad) + 0.020 * Math.sin(2 * M * rad) + 282.634;
  L = (L + 360) % 360;
  let RA = deg * Math.atan(0.91764 * Math.tan(L * rad));
  RA = (RA + 360) % 360;
  RA = (RA + Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90) / 15;
  const sinDec = 0.39782 * Math.sin(L * rad);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(zenith * rad) - sinDec * Math.sin(lat * rad)) / (cosDec * Math.cos(lat * rad));
  if (cosH > 1 || cosH < -1) return null;
  let H = rising ? 360 - deg * Math.acos(cosH) : deg * Math.acos(cosH);
  H /= 15;
  const T = H + RA - 0.06571 * t - 6.622;
  let UT = (T - lngHour + 48) % 24;
  let ms = Date.UTC(y, mo, d) + UT * 3600e3;
  if (!rising && UT < 12) ms += 864e5;      // evening events after 00Z
  return new Date(ms);
}

export function sunTimes(date = new Date()) {
  return {
    civilDawn: sunEvent(date, A.lat, A.lon, 96, true),
    sunrise: sunEvent(date, A.lat, A.lon, 90.833, true),
    sunset: sunEvent(date, A.lat, A.lon, 90.833, false),
    civilDusk: sunEvent(date, A.lat, A.lon, 96, false),
  };
}

const PHON = { A: 'Alfa', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot', G: 'Golf', H: 'Hotel',
  I: 'India', J: 'Juliett', K: 'Kilo', L: 'Lima', M: 'Mike', N: 'November', O: 'Oscar', P: 'Papa', Q: 'Quebec',
  R: 'Romeo', S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey', X: 'X-ray', Y: 'Yankee', Z: 'Zulu',
  0: 'Zero', 1: 'One', 2: 'Two', 3: 'Tree', 4: 'Fower', 5: 'Fife', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Niner' };
export const toPhonetic = s => String(s).toUpperCase().split('').map(c => PHON[c] || (c === ' ' ? '/' : '')).filter(Boolean).join(' ');

/* ================= weather ================= */

function parseVis(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  const s = String(v).replace('+', '');
  if (s.includes('/')) { const [a, b] = s.split('/'); return Number(a) / Number(b); }
  return Number(s);
}

function normMetar(m) {
  const clouds = (m.clouds || []).map(c => ({ cover: c.cover, base: c.base }));
  const ceil = clouds.filter(c => /BKN|OVC|OVX|VV/.test(c.cover)).map(c => c.base).sort((a, b) => a - b)[0];
  let altim = m.altim;
  if (altim > 100) altim = altim * 0.0295300; // hPa -> inHg
  const vis = parseVis(m.visib);
  const obs = m.obsTime ? (m.obsTime > 1e12 ? m.obsTime : m.obsTime * 1000) : Date.parse(m.reportTime);
  return {
    source: 'metar', station: m.icaoId, raw: m.rawOb, obs,
    wdir: m.wdir === 'VRB' ? 'VRB' : Number(m.wdir), wspd: Number(m.wspd || 0), wgst: m.wgst ? Number(m.wgst) : null,
    vis, ceil: ceil ?? null, clouds, temp: m.temp, dew: m.dewp, altim, wx: m.wxString || '',
    cat: m.fltCat || flightCategory(ceil, vis),
  };
}

let wxCache = null, omCache = null;

async function openMeteo() {
  if (omCache && Date.now() - omCache.t < 10 * 60e3) return omCache.data;
  const q = new URLSearchParams({
    latitude: A.lat, longitude: A.lon, timezone: 'America/New_York', forecast_days: 4,
    wind_speed_unit: 'kn',
    current: 'temperature_2m,dew_point_2m,pressure_msl,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max',
  });
  const data = await withTimeout(fetch('https://api.open-meteo.com/v1/forecast?' + q).then(r => r.json()));
  omCache = { t: Date.now(), data };
  return data;
}

export async function loadWeather() {
  if (wxCache && Date.now() - wxCache.t < 5 * 60e3) return wxCache.data;
  let data = null;
  if (!PREVIEW) {
    try {
      const r = await withTimeout(api('wx'));
      if (r.wx && r.wx.metar) data = { ...normMetar(r.wx.metar), taf: r.wx.taf, history: r.wx.history };
    } catch (e) { /* fall back below */ }
  }
  if (!data) {
    const om = await openMeteo();
    const c = om.current;
    data = {
      source: 'model', station: A.id, raw: null, obs: Date.parse(c.time) || Date.now(),
      wdir: r0(c.wind_direction_10m), wspd: r0(c.wind_speed_10m),
      wgst: c.wind_gusts_10m > c.wind_speed_10m + 5 ? r0(c.wind_gusts_10m) : null,
      vis: c.visibility != null ? Math.min(10, c.visibility / 1609.34) : null,
      ceil: null, cover: c.cloud_cover, temp: c.temperature_2m, dew: c.dew_point_2m,
      altim: c.pressure_msl * 0.02953, wx: '', cat: null,
    };
  }
  wxCache = { t: Date.now(), data };
  return data;
}

export function decodeWind(w) {
  if (w.wspd < 3 && w.wdir !== 'VRB') return 'Calm';
  const dir = w.wdir === 'VRB' ? 'Variable' : String(w.wdir).padStart(3, '0') + '°';
  return `${dir} at ${w.wspd} kt` + (w.wgst ? `, gusting ${w.wgst}` : '');
}

function skyText(w) {
  if (w.source !== 'metar') return w.cover != null ? `${w.cover}% cloud cover (model)` : '—';
  if (!w.clouds.length) return 'Clear';
  return w.clouds.map(c => `${c.cover}${c.base != null ? ' ' + c.base.toLocaleString() : ''}`).join(', ');
}

const cToF = c => c * 9 / 5 + 32;

/* ================= cards ================= */

export function wxCard(w) {
  const cat = w.cat;
  const strip = w.source === 'metar'
    ? `<code class="raw">${esc(w.raw)}</code>`
    : `<p class="note">No official observation loaded — showing model data from Open-Meteo. The KHEF METAR appears here once the club backend is connected.</p>`;
  return `
  <article class="card strip ${cat ? 'cat-' + cat : 'cat-none'}">
    <header class="card-h">
      <span class="tag">${esc(w.station)} · ${w.source === 'metar' ? 'METAR' : 'Model wx'}</span>
      ${cat ? `<span class="cat-badge">${cat}</span>` : ''}
    </header>
    ${strip}
    <dl class="kv">
      <div><dt>Wind</dt><dd>${esc(decodeWind(w))}</dd></div>
      <div><dt>Visibility</dt><dd>${w.vis != null ? (w.vis >= 10 ? '10+ sm' : w.vis.toFixed(w.vis < 3 ? 1 : 0) + ' sm') : '—'}</dd></div>
      <div><dt>Sky</dt><dd>${esc(skyText(w))}</dd></div>
      <div><dt>Temp / dew</dt><dd>${w.temp != null ? `${r0(w.temp)}° / ${r0(w.dew)}°C` : '—'} <small>(${w.temp != null ? r0(cToF(w.temp)) + '°F' : ''})</small></dd></div>
      <div><dt>Altimeter</dt><dd>${w.altim ? w.altim.toFixed(2) : '—'}</dd></div>
      <div><dt>Observed</dt><dd>${ago(w.obs)}</dd></div>
    </dl>
    ${w.taf ? `<details class="taf"><summary>TAF ${esc(w.taf.station)}${w.taf.station !== A.id ? ' (nearest)' : ''}</summary><code class="raw">${esc(w.taf.raw)}</code></details>` : ''}
    <p class="links"><a href="https://aviationweather.gov/data/metar/?id=${A.id}&hours=6&decoded=yes" target="_blank" rel="noopener">AWC</a> · AWOS ${A.awosPhone}</p>
  </article>`;
}

export function runwayCard(w) {
  const hdgs = [];
  A.runways.forEach(r => { hdgs.push({ id: r.ids[0], hdg: r.hdg, pair: r }); hdgs.push({ id: r.ids[1], hdg: (r.hdg + 180) % 360, pair: r }); });
  const calm = w.wspd < 3 && w.wdir !== 'VRB';
  let best = null, msg = '';
  if (calm) msg = 'Calm wind — take your pick (or the one tower gives you).';
  else if (w.wdir === 'VRB') msg = `Variable at ${w.wspd} kt — plan for up to ${w.wspd} kt of crosswind.`;
  else {
    const ends = hdgs.map(h => ({ ...h, ...windComponents(w.wdir, w.wspd, h.hdg) }));
    best = ends.sort((a, b) => b.head - a.head)[0];
    const same = hdgs.filter(h => h.hdg === best.hdg).map(h => h.id).join(' / ');
    const xg = w.wgst ? Math.abs(windComponents(w.wdir, w.wgst, best.hdg).cross) : null;
    const side = best.cross >= 0 ? 'right' : 'left';
    msg = `<b>Favored: ${same}</b><br>${r0(Math.abs(best.head))} kt ${best.head >= 0 ? 'headwind' : 'TAILWIND'}, ` +
          `${r0(Math.abs(best.cross))} kt crosswind from the ${side}` + (xg ? ` (${r0(xg)} in gusts)` : '');
  }
  const maxX = CONFIG.AIRCRAFT.maxXwind;
  const xw = best ? Math.abs(best.cross) : (w.wdir === 'VRB' ? w.wspd : 0);
  const xwG = best && w.wgst ? Math.abs(windComponents(w.wdir, w.wgst, best.hdg).cross) : xw;
  const pct = Math.min(100, (Math.max(xw, xwG) / maxX) * 100);
  const lvl = pct >= 100 ? 'hot' : pct >= 66 ? 'warm' : 'ok';
  const P = (b, r) => [100 + r * Math.sin(b * Math.PI / 180), 100 - r * Math.cos(b * Math.PI / 180)];
  const arrow = (!calm && w.wdir !== 'VRB') ? (() => {
    const [x1, y1] = P(w.wdir, 92), [x2, y2] = P(w.wdir, 48);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="wind-arrow" marker-end="url(#ah)"/>`;
  })() : '';
  const ticks = Array.from({ length: 36 }, (_, i) => { const [a, b] = P(i * 10, 96), [c, d] = P(i * 10, i % 9 === 0 ? 86 : 91); return `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}"/>`; }).join('');
  return `
  <article class="card">
    <header class="card-h"><span class="tag">Runway wind check</span><span class="mini">winds true</span></header>
    <div class="rwy-wrap">
      <svg viewBox="0 0 200 200" class="rwy-svg" role="img" aria-label="Runway diagram with wind arrow">
        <defs><marker id="ah" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="ah"/></marker></defs>
        <circle cx="100" cy="100" r="96" class="dial"/>
        <g class="ticks">${ticks}</g>
        <text x="100" y="24" class="cardinal">N</text>
        <g transform="rotate(${A.runways[0].hdg} 100 100)">
          <rect x="86" y="38" width="12" height="124" rx="1" class="rwy"/>
          <rect x="104" y="58" width="9" height="84" rx="1" class="rwy short"/>
          <line x1="92" y1="46" x2="92" y2="154" class="cl"/>
          <text x="92" y="172" class="rwy-num">16</text><text x="92" y="34" class="rwy-num">34</text>
        </g>
        ${arrow}
      </svg>
      <div class="rwy-info">
        <p>${msg}</p>
        <div class="xbar ${lvl}"><span style="width:${pct}%"></span></div>
        <p class="mini">Crosswind vs. the 182P's ${maxX} kt demonstrated limit</p>
      </div>
    </div>
  </article>`;
}

export function daCard(w) {
  if (w.temp == null || !w.altim) return '';
  const { pa, da } = densityAltitude(A.elev, w.temp, w.altim);
  const daR = Math.round(da / 10) * 10;
  const line = da < 0 ? 'Below sea level, effectively. Cold, dense air — the Skylane will leap off the runway.'
    : da < 1500 ? 'Crisp air. Expect book-ish performance.'
    : da < 3000 ? 'Warm-ish. Lean for best power on the runup, and use the numbers.'
    : 'Summer-mode air: longer rolls, lazier climbs. Run the takeoff numbers.';
  const pct = Math.max(0, Math.min(100, (da + 2000) / 80));
  return `
  <article class="card">
    <header class="card-h"><span class="tag">Density altitude</span><span class="mini">field elev ${A.elev} ft</span></header>
    <p class="big">${daR.toLocaleString()} <small>ft</small></p>
    <div class="dagauge"><span style="left:${pct}%"></span></div>
    <p class="mini">Pressure altitude ${Math.round(pa).toLocaleString()} ft</p>
    <p>${line}</p>
  </article>`;
}

export function sunCard() {
  const s = sunTimes(new Date());
  const plus = (d, m) => d ? new Date(d.getTime() + m * 60000) : null;
  const now = Date.now();
  const status = s.sunset && now > s.sunset.getTime() + 3600e3 ? 'Night currency landings count now (full stop).'
    : s.civilDusk && now > s.civilDusk.getTime() ? 'Loggable night time now.'
    : s.sunset && now > s.sunset.getTime() ? 'Position lights on — sun is down.'
    : s.sunset ? `Daylight left: ${Math.max(0, Math.floor((s.sunset - now) / 3600e3))} h ${Math.max(0, Math.floor(((s.sunset - now) % 3600e3) / 60000))} min` : '';
  return `
  <article class="card">
    <header class="card-h"><span class="tag">Sun & night</span><span class="mini">KHEF local</span></header>
    <ul class="sunlist">
      <li><span>Sunrise</span><b>${fmtTime(s.sunrise)}</b></li>
      <li><span>Sunset · lights on</span><b>${fmtTime(s.sunset)}</b></li>
      <li><span>Night (loggable) begins</span><b>${fmtTime(s.civilDusk)}</b></li>
      <li><span>Night currency landings after</span><b>${fmtTime(plus(s.sunset, 60))}</b></li>
    </ul>
    <p class="mini">${status}</p>
  </article>`;
}

const WMO = c => c >= 95 ? 'Thunderstorms' : c >= 85 ? 'Snow showers' : c >= 80 ? 'Showers' : c >= 71 ? 'Snow'
  : c >= 61 ? 'Rain' : c >= 51 ? 'Drizzle' : c >= 45 ? 'Fog' : c >= 3 ? 'Overcast' : c === 2 ? 'Partly cloudy' : c === 1 ? 'Mostly clear' : 'Clear';

export async function outlookCard() {
  try {
    const om = await openMeteo();
    const d = om.daily;
    const days = d.time.map((t, i) => {
      const code = d.weather_code[i], pop = d.precipitation_probability_max[i] ?? 0;
      const gust = d.wind_gusts_10m_max[i], wind = d.wind_speed_10m_max[i];
      let score = 'go';
      if (code >= 95 || code === 45 || code === 48 || pop >= 70 || gust >= 30) score = 'no';
      else if (pop >= 40 || gust >= 22 || code >= 51) score = 'maybe';
      const label = { go: 'Go fly', maybe: 'Maybe', no: 'Hangar flying' }[score];
      const dt = new Date(t + 'T12:00:00');
      return `<li class="day ${score}">
        <b>${i === 0 ? 'Today' : dt.toLocaleDateString('en-US', { weekday: 'short' })}</b>
        <span class="dl">${label}</span>
        <span>${WMO(code)}</span>
        <span>${r0(cToF(d.temperature_2m_max[i]))}° / ${r0(cToF(d.temperature_2m_min[i]))}°F</span>
        <span>Wind ${r0(wind)} G${r0(gust)} kt</span>
        <span>Precip ${pop}%</span></li>`;
    }).join('');
    return `<article class="card wide">
      <header class="card-h"><span class="tag">4-day "should I book it?" outlook</span><span class="mini">Open-Meteo model · not a weather briefing</span></header>
      <ul class="outlook">${days}</ul></article>`;
  } catch (e) { return ''; }
}

/* ================= sky cams ================= */

export function skycamsHTML() {
  const t = Math.floor(Date.now() / 60000);
  return `<div class="cams">${CONFIG.SKYCAMS.map(c => `
    <figure class="cam" data-cam="${esc(c.id)}">
      <img src="https://snapshot.vdotcameras.com/thumbs/${esc(c.id)}.flv.png?t=${t}" alt="Traffic camera: ${esc(c.name)}" referrerpolicy="no-referrer" loading="lazy">
      <figcaption><b>${esc(c.name)}</b><span>${esc(c.looking)}</span></figcaption>
    </figure>`).join('')}</div>`;
}

export function refreshCams(root = document) {
  const t = Date.now();
  root.querySelectorAll('.cam img').forEach(img => {
    const base = img.src.split('?')[0];
    img.src = base + '?t=' + t;
  });
}

/* ================= live 7044S + logbook ================= */

function normLive(a, source) {
  if (!a || a.lat == null) return { seen: false, checked: Date.now(), source };
  return { seen: true, checked: Date.now(), source, lat: a.lat, lon: a.lon,
           alt: a.alt_baro === 'ground' ? 0 : (a.alt_baro ?? a.alt_geom ?? null), onGround: a.alt_baro === 'ground',
           gs: a.gs ?? null, track: a.track ?? null, ageSec: a.seen ?? 0 };
}

export async function loadLive() {
  if (!PREVIEW) {
    try { const r = await withTimeout(api('live'), 6000); if (r.live) return r.live; } catch (e) { /* try direct */ }
  }
  try {
    const j = await withTimeout(fetch('https://opendata.adsb.fi/api/v2/hex/' + CONFIG.AIRCRAFT.hex).then(r => r.json()), 6000);
    return normLive((j.ac || j.aircraft || [])[0], 'adsb.fi');
  } catch (e) {
    return { seen: false, unknown: true };
  }
}

export function liveText(l) {
  if (!l || l.unknown) return { cls: 'unk', text: 'Status unknown — check the trackers' };
  if (!l.seen) return { cls: 'idle', text: 'Not on ADS-B — probably tucked in the hangar' };
  if (l.onGround) return { cls: 'ground', text: 'On the ground, transponder on' };
  return { cls: 'air', text: `Airborne · ${Math.round(l.alt || 0).toLocaleString()} ft · ${Math.round(l.gs || 0)} kt · hdg ${String(Math.round(l.track || 0)).padStart(3, '0')}°` };
}

export function trackerLinks() {
  const h = CONFIG.AIRCRAFT.hex, reg = CONFIG.AIRCRAFT.reg;
  return `<a href="https://globe.adsbexchange.com/?icao=${h}" target="_blank" rel="noopener">ADS-B Exchange</a> ·
          <a href="https://adsb.lol/?icao=${h}" target="_blank" rel="noopener">adsb.lol</a> ·
          <a href="https://flightaware.com/live/flight/${reg}" target="_blank" rel="noopener">FlightAware</a>`;
}

/** A clearly-labelled sample track (KHEF → Winchester → KHEF) for preview mode. */
function sampleFlights() {
  const legs = [[A.lat, A.lon], [38.95, -77.85], [39.1435, -78.1444], [38.98, -77.75], [A.lat, A.lon]];
  const pts = []; const t0 = Date.now() - 3 * 864e5; let k = 0;
  for (let i = 0; i < legs.length - 1; i++) {
    for (let s = 0; s < 12; s++) {
      const f = s / 12, lat = legs[i][0] + (legs[i + 1][0] - legs[i][0]) * f, lon = legs[i][1] + (legs[i + 1][1] - legs[i][1]) * f;
      const leg = ((i * 12 + s) % 24) / 24;                       // each way out/back
      const alt = Math.round(Math.min(4500, 9000 * Math.sin(Math.PI * leg)) / 100) * 100;
      pts.push([Math.round(t0 / 1000) + k * 60, lat, lon, Math.max(300, alt), 125]);
      k++;
    }
  }
  pts.push([Math.round(t0 / 1000) + k * 60, A.lat, A.lon, 300, 70]);
  return [{ sample: true, start: t0, end: t0 + k * 60000, minutes: k, maxAlt: 4500, nm: 92, pts }];
}

export async function loadFlights() {
  if (!PREVIEW) {
    try { const r = await withTimeout(api('flights'), 9000); return { flights: r.flights || [], current: r.current, sample: false }; }
    catch (e) { /* fall through */ }
  }
  return { flights: sampleFlights(), current: null, sample: true };
}

function nearKHEF(lat, lon) { return Math.abs(lat - A.lat) < 0.05 && Math.abs(lon - A.lon) < 0.06; }

export function flightRows(flights) {
  if (!flights.length) return `<p class="note">No flights recorded yet. The logbook fills in automatically as 7044S flies (ADS-B, 1-minute samples).</p>`;
  return `<ol class="loglist">${flights.slice(0, 12).map((f, i) => {
    const d = new Date(f.start);
    const p0 = f.pts[0], p1 = f.pts[f.pts.length - 1];
    const route = `${p0 && nearKHEF(p0[1], p0[2]) ? A.id : '…'} → ${p1 && nearKHEF(p1[1], p1[2]) ? A.id : '…'}`;
    return `<li><button class="logbtn" data-i="${i}">
      <span class="d">${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}${f.sample ? ' <em>sample</em>' : ''}</span>
      <span>${route}</span><span>${(f.minutes / 60).toFixed(1)} h</span><span>${(f.maxAlt || 0).toLocaleString()} ft</span><span>${f.nm || 0} nm</span>
    </button></li>`;
  }).join('')}</ol>`;
}

let leafletPromise = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletPromise) {
    leafletPromise = new Promise((ok, fail) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
      document.head.appendChild(css);
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
      s.onload = () => ok(window.L); s.onerror = fail;
      document.head.appendChild(s);
    });
  }
  return leafletPromise;
}

export async function mountFlightMap(el, flights, current, live) {
  let L;
  try { L = await loadLeaflet(); } catch (e) { el.innerHTML = '<p class="note">Map couldn\'t load.</p>'; return null; }
  const map = L.map(el, { scrollWheelZoom: false, attributionControl: true }).setView([A.lat, A.lon], 9);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 15,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  // DC SFRA ring (30 nm around DCA) for context
  L.circle([38.8521, -77.0377], { radius: 30 * 1852, color: '#c9973f', weight: 1.5, dashArray: '6 6', fill: false, interactive: false }).addTo(map);
  L.circleMarker([A.lat, A.lon], { radius: 6, color: '#0b4f3c', fillColor: '#ffffff', fillOpacity: 1, weight: 3 })
    .addTo(map).bindTooltip(A.id + ' · home', { permanent: false });
  const lines = flights.slice(0, 12).map((f, i) => L.polyline(f.pts.map(p => [p[1], p[2]]), {
    color: i === 0 ? '#0e7a5a' : '#5b8def', weight: i === 0 ? 4 : 2.5, opacity: i === 0 ? 0.95 : 0.5,
    dashArray: f.sample ? '2 7' : null,
  }).addTo(map));
  if (current && current.pts && current.pts.length) {
    lines.push(L.polyline(current.pts.map(p => [p[1], p[2]]), { color: '#d6452f', weight: 4 }).addTo(map));
  }
  if (live && live.seen) {
    const icon = L.divIcon({ className: 'plane-icon', html: `<span style="transform:rotate(${live.track || 0}deg)">✈︎</span>`, iconSize: [28, 28] });
    L.marker([live.lat, live.lon], { icon }).addTo(map).bindTooltip(CONFIG.AIRCRAFT.short + ' now');
  }
  if (lines.length) {
    try { map.fitBounds(L.featureGroup(lines).getBounds().pad(0.15)); } catch (e) { /* keep default view */ }
  }
  return { map, lines };
}

/* ================= fun ================= */

export function jokeCard() {
  let last = Number(store.get('nova.joke') ?? -1);
  let i = Math.floor(Math.random() * JOKES.length);
  if (i === last) i = (i + 1) % JOKES.length;
  store.set('nova.joke', String(i));
  const letter = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random() * 26)];
  return `
  <article class="card joke">
    <header class="card-h"><span class="tag">Hangar ATIS · information ${toPhonetic(letter)}</span></header>
    <blockquote>${esc(JOKES[i])}</blockquote>
    <p class="mini"><button class="link" data-act="next-joke">Request another →</button> Advise on initial contact you have ${toPhonetic(letter)}.</p>
  </article>`;
}

const PODCASTS = [
  { name: 'AOPA Never Again', by: 'AOPA', blurb: 'Real pilots, real close calls, told in their own words.', url: 'https://aopa.org/news-and-media/podcasts/podcasts/never-again' },
  { name: 'I Learned About Flying From That', by: 'FLYING Magazine', blurb: 'The classic column, now in your ears.', url: 'https://www.flyingmag.com/ilafft-podcast/' },
  { name: 'Opposing Bases', by: 'Air Traffic Talk', blurb: 'Two controllers who are also pilots, on both sides of the mic.', url: 'https://opposingbases.com/' },
];

export function podcastsCard() {
  return `
  <article class="card">
    <header class="card-h"><span class="tag">Our fav podcasts</span></header>
    <ul class="pods">${PODCASTS.map(p => `
      <li><a href="${p.url}" target="_blank" rel="noopener"><b>${p.name}</b><span>${p.by}</span></a><p>${p.blurb}</p></li>`).join('')}
    </ul>
  </article>`;
}

export function zulu() {
  const d = new Date();
  return String(d.getUTCHours()).padStart(2, '0') + String(d.getUTCMinutes()).padStart(2, '0') + 'Z';
}
