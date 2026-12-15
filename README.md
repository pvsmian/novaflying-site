# NoVA Flying Club website

A fast, free, mobile-friendly site for the Northern Virginia Flying Club (N7044S, KHEF).

* **Website**: plain HTML/CSS/JS on **GitHub Pages**. No build step, no monthly fee.
* **Backend**: one **Google Apps Script** project running under the admin's Google account. It's free too.
* **Content lives in Google Drive**:
  * `Gallery (public)` folder: drop photos in and they show up on the Gallery page, newest first. Subfolders become albums. A file's Drive *description* becomes its caption.
  * `Members Docs (private)` folder, with `Club` and `Aircraft` subfolders: only signed-in crew can see or open these. They're never public.
  * `Site Access List` Google Doc: who can sign in. One line per person:
    ```
    jane@example.com - editor
    bob@example.com - member
    ```
    Only the admin (the owner of the doc and script) can change it. Changes apply within about a minute.

## Roles

| Role | Can do |
|---|---|
| **member** | Sign in with an emailed code, read the bulletin, open member documents |
| **editor** | Everything a member can, plus edit page text (Club, Plane, Join, costs, announcement banner, bulletin, links) and upload photos/docs from the site |
| **admin** | Everything, plus see the crew list. Adds/removes people by editing the Site Access List doc |

Sign-in is passwordless: enter your email, get a 6-digit "clearance code" by email, type it in. Sessions last 30 days.

## Widgets

* **KHEF METAR / TAF** (aviationweather.gov, relayed by the backend) with flight category, decoded wind, sky, density altitude.
* **Runway wind check**: favored runway, headwind/crosswind vs. the 182P's 15 kt demonstrated crosswind.
* **Sun & night**: sunrise, sunset, loggable night, night-currency landing window.
* **4-day "should I book it?" outlook** (Open-Meteo).
* **Sky check**: the four nearest VDOT 511 traffic cameras (KHEF has no FAA weather cam). Edit `SKYCAMS` in `assets/js/config.js` to change them.
* **Live 7044S status** (header icon + hero chip): airborne / on the ground / in the hangar, from ADS-B (adsb.fi, adsb.lol).
* **Auto-logbook map**: the backend checks 7044S's ADS-B position every minute and records each flight's track to `flightlog.json` in Drive, shown on a map.
* **Hangar ATIS joke** (new one each visit), **phonetic alphabet** converter, **DC SFRA** reminder.
* **Book 7044S** button links to Flight Schedule Pro (`FSP_URL` in config).

Until the backend is connected, the site runs in **preview mode**: built-in text and photos, a sample flight track, model weather instead of the METAR, and a "preview as member/editor/admin" picker instead of real sign-in.

---

## Setup (about 20 minutes)

### 1. Backend (Google Apps Script)

Do this signed in to the Google account that will be the **admin**. You can start with a personal account and move to the club's Gmail later (see "Moving to the club account").

1. Go to <https://script.google.com>, click **New project**, and name it `NoVA Flying Club site`.
2. Delete the sample code and paste in everything from `backend/Code.gs`.
3. Click the gear icon (**Project Settings**), tick **Show "appsscript.json" manifest file**, go back to the Editor, open `appsscript.json` and replace its contents with `backend/appsscript.json`.
4. In the function dropdown pick **`setup`** and click **Run**. Approve the permissions: Drive, Docs, send email as you, external requests, triggers. Google may say the app is unverified. That's expected for your own script: click *Advanced → Go to project*.
5. Open **Executions** (or the log) and note the links it printed: the website folder, the gallery folder, the members docs folder and the access list doc.
6. Optional: run **`testEmail`** to confirm email sending works.
7. Click **Deploy → New deployment → Select type: Web app**.
   * Execute as: **Me**
   * Who has access: **Anyone**

   Click **Deploy** and copy the **Web app URL** (ends in `/exec`).
8. Open `assets/js/config.js` and paste that URL into `API_URL: ''`.

`setup` creates these in your Drive:
```
NoVA Flying Club Website/
  Gallery (public)/                ← drop photos here (shared "anyone with the link: view")
  Members Docs (private)/
    Club/                          ← bylaws, rules, forms
    Aircraft/                      ← POH, checklists, W&B
  Site Data (do not edit)/         ← content.json, flightlog.json
  Site Access List                 ← Google Doc: email - editor / email - member
```

> **When you change `Code.gs` later**, use *Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy*. That keeps the same URL.

### 2. Website (GitHub Pages)

1. Create a GitHub repository (for example `novaflying-site`) and upload the contents of this folder: `index.html`, `404.html`, `.nojekyll`, `assets/`, `backend/`, `README.md`.
2. Go to repo **Settings → Pages → Build and deployment → Deploy from a branch → `main` / root → Save**.
3. After a minute the site is live at `https://<your-user>.github.io/novaflying-site/`.

### 3. Point novaflying.org at it (when the club is ready)

1. In the repo's **Settings → Pages → Custom domain**, enter `www.novaflying.org` and save. This adds a `CNAME` file.
2. At the domain's DNS provider (currently set up through Wix, or wherever the domain is moved to):
   * `www` → **CNAME** → `<your-user>.github.io`
   * apex `novaflying.org` → **A** records `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
3. Once the certificate is issued, tick **Enforce HTTPS**. Then cancel Wix, timing it near the renewal date.

### Moving to the club account later

1. Signed in as the club Gmail, repeat step 1 (new Apps Script project, run `setup`, deploy).
2. Move the photos and docs into the new folders (or share the old ones and drag them across), and copy the lines from the old access list.
3. Paste the new `/exec` URL into `config.js` and commit. Code emails will then come from the club's Gmail.

### Moving the site to a different GitHub account

Transfer the repository (Settings → General → Transfer ownership). Pages and the custom domain follow it.

## Everyday editing

* **Photos**: drop them in `Gallery (public)` in Drive, or use *Crew → Editor tools → Upload*. They show within about 5 minutes, newest first.
* **Member docs**: drop them in `Members Docs (private)/Club` or `/Aircraft`.
* **Text**: sign in as an editor, click **✎ Edit** on any section, or use *Editor tools → Edit a page section*. The format is simple: `**bold**`, `*italic*`, `[link](https://…)`, lines starting with `- ` for bullets, `## ` for headings.
* **Announcement banner**: edit "Announcement banner" and leave it empty to hide it.
* **People**: the admin edits the *Site Access List* doc.
* **Jokes**: add lines to `assets/js/jokes.js`.

## Limits worth knowing

* Gmail accounts can send ~100 emails a day from Apps Script. That's plenty for sign-in codes.
* The logbook only records flights when 7044S's ADS-B is picked up by the adsb.fi / adsb.lol networks (coverage around KHEF is good). It starts from the day the backend is set up. For older flights, use the ADS-B Exchange link.
* Weather and traffic data are for situational awareness only, not a briefing.
