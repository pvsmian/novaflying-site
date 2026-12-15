// Site configuration. The only line you normally change is API_URL.
export const CONFIG = {
  // Paste the Google Apps Script web-app URL here (ends in /exec).
  // Leave empty to run the site in "preview mode" with sample data.
  API_URL: 'https://script.google.com/macros/s/AKfycbxwbWgqaSHwgXrs9Q6Kp9YGcFsUNzTw4V5ozQAXvtKNHYESNoemBTuV8FHVQ9VSfqmv0g/exec',

  CLUB: 'Northern Virginia Flying Club',
  SHORT: 'NoVA Flying Club',
  EMAIL: 'novaflyingclub@gmail.com',
  YOUTUBE: 'https://www.youtube.com/channel/UCSllC1i50Y-nNxbTFO6yLaA',
  FACEBOOK: '', // add the club's Facebook page URL when there is one

  // Flight Schedule Pro — members book 7044S here. Shown as a button in the header.
  FSP_URL: 'https://app.flightschedulepro.com/',

  AIRPORT: {
    id: 'KHEF', name: 'Manassas Regional', city: 'Manassas, VA',
    address: '10600 Harry J Parrish Blvd, Manassas, VA 20110',
    lat: 38.7210, lon: -77.5151, elev: 192,
    // True headings (METAR winds are true).
    runways: [
      { ids: ['16L', '34R'], hdg: 151, len: 6200 },
      { ids: ['16R', '34L'], hdg: 151, len: 3715 },
    ],
    freqs: { Tower: '133.1', Ground: '121.8', ATIS: '125.175' },
    liveatc: { Tower: 'khef', Ground: 'khef', ATIS: 'khef2_atis' },   // LiveATC.net stream names
    awosPhone: '703-361-6160',
  },

  // KHEF has no FAA weather camera, so we borrow the nearest VDOT 511 traffic cameras.
  // Find others on the 511 map: https://511.vdot.virginia.gov/  (image = snapshot.vdotcameras.com/thumbs/<ID>.flv.png)
  SKYCAMS: [
    { id: 'FairfaxVideo3815', name: 'VA-28 · Bristow', looking: '1.5 mi NW of the field' },
    { id: 'NO0419', name: 'VA-234 · Limstrong', looking: '2.7 mi E of the field' },
    { id: 'NO0479', name: 'VA-234 · Bataan Village', looking: '3.3 mi NNW of the field' },
    { id: 'NO0342', name: 'Sudley Manor Dr', looking: '3.8 mi N of the field' },
  ],

  AIRCRAFT: {
    reg: 'N7044S', short: '7044S', hex: 'a9665f',
    type: '1976 Cessna 182P Skylane', maxXwind: 15,
  },
};
