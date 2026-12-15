// Starting text for every editable section. Once the backend is connected,
// editors change these from the Crew area and the saved version wins.
export const DEFAULT_CONTENT = {
  announcement: '',

  about: `We're a member-owned, non-profit flying club (a 501(c)(7) social club) based at **Manassas Regional, KHEF**.

Together we own one honest, well-equipped airplane — **N7044S, a 1976 Cessna 182P Skylane** — so that flying stays affordable for everyone. Members get the airplane, a hangar full of other pilots to fly with and learn from, and a calendar of fly-outs, safety talks and the occasional very serious hamburger run.

## What we care about
- **Affordable flying.** Costs are shared, the airplane is billed by tach time, and there's no charge for overnight or weekend trips.
- **Safety first.** A club safety program, a thorough checkout, and pilots who talk openly about what they learned.
- **Camaraderie.** Hangar talk counts as continuing education.`,

  membership: `## What it costs
- **Membership share: $9,000** — it's your equity in the club and it's transferable when you leave.
- **Initiation fee: $500**, one time, non-refundable.
- **Monthly dues: $125** — covers insurance, the hangar and the Garmin database subscription.
- **Flying: $140 per hour, wet**, billed on tach time.

## Reservations
- Up to **5 reservations** at a time, plus backups beyond that.
- Up to **2 weekend reservations** at a time.
- Same-day flying is encouraged whenever the airplane is free.
- Overnight and weekend trips don't cost extra — you pay for tach time only.
- Please avoid last-minute cancellations; someone else may have wanted that slot.`,

  plane: `N7044S is a 1976 Cessna 182P Skylane — a roomy, stable, go-places airplane that's IFR certified and equipped with a Garmin GNS 430W WAAS navigator and a GTX 345 ADS-B transponder.

Extended-range tanks mean **75 usable gallons**, so long cross-countries are very much on the table. A Stratux ADS-B receiver is available to all members for traffic and weather on your tablet.`,

  join: `## Before-joining checklist
- **Private Pilot certificate or higher.** We don't offer primary instruction.
- **DC SFRA training.** KHEF sits inside the Washington DC Special Flight Rules Area, so the FAA's free SFRA course is required.
- **High-performance endorsement.** The Skylane has 230 hp. If you don't have the endorsement yet, you can get it during your club checkout.

Send us a note at [novaflyingclub@gmail.com](mailto:novaflyingclub@gmail.com?subject=Joining%20the%20club) and tell us a little about your flying. We'll get back to you about openings and the waitlist.

Once you've joined, you'll do a club checkout in 7044S with one of our instructors.`,

  memberNews: `## Welcome aboard
This is the member bulletin. Editors can post updates here: maintenance status, fly-outs, safety meeting dates, squawks to watch for.`,

  memberLinks: `- [FAA DC SFRA course](https://www.faasafety.gov/gslac/ALC/course_content.aspx?cID=405)
- [TFRs (FAA)](https://tfr.faa.gov/)
- [Aviation Weather Center](https://aviationweather.gov/)
- [SkyVector flight planning](https://skyvector.com/)
- [LiveATC](https://www.liveatc.net/)
- [Garmin aviation alerts](https://www.garmin.com/en-US/aviation/)`,
};

// Labels shown in the editor.
export const SECTION_LABELS = {
  announcement: 'Announcement banner (public; leave empty to hide)',
  about: 'The Club page',
  membership: 'Costs & reservation rules (public)',
  plane: 'The Plane page',
  join: 'Join page',
  memberNews: 'Member bulletin (members only)',
  memberLinks: 'Member quick links (members only)',
};
