# Smart Ovitrap: Project Plan (v6)

Status: DRAFT. Items marked **[CONFIRM]** still need a decision.

## 1. Decisions made

| # | Decision |
|---|---|
| 1 | The IR wingbeat sensor is dropped entirely. Evidence comes from eggs (photo) and environment (temperature, humidity, water temperature). |
| 2 | The phone camera stands in for an ESP32-CAM. The phone uploads photos straight to the cloud, through an endpoint designed so a real ESP32-CAM could use it later without changes. |
| 3 | Eggs are counted automatically from the photo by pattern recognition. |
| 4 | One trap is real. The others are simulated and labelled as simulated on the dashboard. |
| 5 | MQTT broker: Mosquitto on a Compute Engine VM. Database: PostgreSQL with PostGIS on the same VM (section 5). |
| 6 | Demo scope: 20 traps, all in Gelugor, mostly seeded mock data. Nothing is deployed. The real trap runs on a desk with real sensors, and the egg photos are printed images (no real mosquitoes or eggs). Study area: Penang Island. Wi-Fi is available. |
| 7 | Regions are named zones (localities such as Gelugor and Jelutong), not 200 m circles. A budget-based placement advisor (section 7) suggests where to add or remove traps. |
| 8 | Alerts through Telegram only. |
| 9 | Dashboard: JavaScript, Leaflet, Chart.js. |
| 10 | Cloud budget: about 10 USD in total. |
| 11 | Sampling: wake often, send rarely, send immediately on a jump (section 3). |
| 12 | The egg counter is tested on public labelled images plus our own printed images photographed by the phone (section 4). |
| 13 | Database: self-hosted PostgreSQL with PostGIS, because the demo data is mostly seeded history and needs spatial and time-series queries (section 5). |
| 14 | Zone boundaries come from OpenStreetMap. The demo uses one zone, Gelugor, with a placement budget of N = 20 traps. |
| 15 | Printed demo images are printed at true size (1:1 scale) from the dataset photos (section 4). |
| 16 | Egg counter: a modest counter that looks only at the wooden stick region (`ml/egg_counter.py`), with manual correction (section 4). |
| 17 | Gelugor design (cells, 14 seeded traps, suggestions for N = 20) is in `sim/` and `docs/gelugor_design.png` (section 7). |

## 2. Architecture

```
NodeMCU 32S (DHT11, DS18B20)
   |  Wi-Fi, MQTT over TLS (8883)
   v
Mosquitto (Compute Engine e2-micro VM)
   |  subscribe
   v
Ingest worker (Node.js, same VM) --> PostgreSQL/PostGIS (same VM) <-- API + analysis (Node.js, same VM)
                                         ^                 |  risk levels, zones, placement
Phone (web page) --HTTPS--> Cloud Run "upload" --> Cloud Storage (photos)
                                |
                                +--> Cloud Run "egg counter" (Python, OpenCV) --> PostgreSQL (through the API over HTTPS)
                                         
Dashboard (Firebase Hosting; Leaflet + Chart.js) <-- API (Caddy with HTTPS)
Telegram bot (Cloud Run) <-- Analysis service (alerts)
Simulator (script) --MQTT--> Mosquitto (virtual traps)
```

MQTT topics:
- `ovitrap/{trap_id}/telemetry` for readings.
- `ovitrap/{trap_id}/status` for a retained online/offline message, with a last-will message so the broker marks a dead trap offline.
- `ovitrap/{trap_id}/config` for a retained message holding the trap's settings.

Telemetry example:
```json
{"trap_id":"T01","ts":"2026-12-20T10:15:00Z","samples":[
 {"t":"10:05","air_c":29.4,"rh":78,"water_c":27.9},
 {"t":"10:10","air_c":29.5,"rh":78,"water_c":27.9},
 {"t":"10:15","air_c":29.6,"rh":77,"water_c":28.0}],
 "rssi":-61,"reason":"batch"}
```

## 3. Sensing and sampling (NodeMCU 32S)

Sensors: DHT11 (air temperature and humidity), DFRobot waterproof DS18B20 (water temperature). The DS18B20 needs a 4.7 kOhm pull-up on its data line unless the DFRobot adapter board already has one. The DHT11 is low accuracy (about 2 degrees C, 5% RH), so state this in the report.

Method (better than a plain fixed timer):

1. Wake from deep sleep every 5 minutes. Read both sensors. This takes about 1 to 2 seconds and does not need Wi-Fi.
2. Store each sample in RTC memory, which survives deep sleep.
3. Turn on Wi-Fi and publish only when one of these is true:
   - **Batch:** 3 samples are stored (every 15 minutes).
   - **Exception:** a value changed by more than a threshold since the last published sample (for example 2 degrees C or 10% RH).
   - **Heartbeat:** nothing was sent for an hour.
4. On each connection, read the retained `config` message, which can change the sampling interval and thresholds without reflashing. During an alert the cloud can shorten the interval.
5. If Wi-Fi or the broker is unreachable, keep samples in RTC memory (up to the memory limit) and send them on the next successful connection.
6. Photos are not part of this loop. They come from the phone (section 4).

Wi-Fi is the main energy cost on an ESP32, so reading often and connecting rarely saves most of the battery. Check the memory limit and confirm it on the real board. Mains power makes this optional, but the logic is worth keeping because the trap may be outdoors.

## 4. Photo capture and automatic egg counting

**Capture.** The phone opens a small web page (hosted with the dashboard). The page asks for the trap ID, opens the camera, and sends the JPEG to the Cloud Run `upload` endpoint with a per-trap token. The endpoint saves the file in Cloud Storage and calls the egg counter. A real ESP32-CAM would send the same HTTPS request, so the cloud side needs no change. A phone can't take a photo on a timer from a web page, so for the demo the photo is taken on a tap, at a fixed time each day. State this in the report.

**Counting.** Pattern recognition with OpenCV in a Python container on Cloud Run:
1. Fixed capture setup: a holder at a fixed distance, even light, and a pale paddle surface (or pale paper liner), because eggs are small, dark and elongated. Add four corner markers (for example ArUco) so the program can crop and straighten the paddle area.
2. Convert to grayscale and flatten uneven lighting. Apply an adaptive threshold.
3. Find connected dark blobs. Keep blobs whose area and shape (elongated, about 2 to 3 times longer than wide) match an egg. Reject dust and dirt that are too large, too small or round.
4. Split clumps: when a blob is larger than one egg, estimate its egg count from the median single-egg area.
5. Output: egg count, a marked-up image with each counted blob, and a confidence value. Low confidence goes to the dashboard for manual correction. The person can overwrite the count.

**Data for the egg counter (no real eggs).** The demo uses printed images, so the counter is built and tested on printed images photographed with the phone. Two public sets are in the repository. Both give only a count per photo, not egg locations, so they can validate a counter but cannot train a detector directly.

| | `data-2`: Zenodo, Cordoba (Argentina) | `data`: Mendeley, Brazil |
|---|---|---|
| Source | [zenodo.org/records/6962536](https://zenodo.org/records/6962536) | [data.mendeley.com/datasets/jd5txz2f7d/1](https://data.mendeley.com/datasets/jd5txz2f7d/1) |
| Images | 300, all matched to the CSV | 683 files for 686 CSV rows (4 rows have no file, and 1 file has no row) |
| Label | One count per image, made by a technician with a magnifier | One count per pallet. 173 pallets, about 4 photos each, with and without flash, sharing the same count. I did not check whether the count covers both faces |
| Counts | 1 to 305, median 7. 182 of 300 are 10 or fewer | 50 to 4000, median 99. None below 50 |
| Surface | Wooden stick on a green wall, with black marks on the stick | Eucatex hardboard (394 rows), white cotton (192), brown cotton (100), on a white sheet with a QR code |
| Camera | One phone (iPhone 7 per the Zenodo page), 1536 x 2048 | Five phone models, 1280 x 720 up to 1200 x 1600 |
| Licence | Not shown on the page I fetched. Check it | Not shown on the page I fetched. Check it |

**Choice: use `data-2` (Zenodo) as the main real-image set.** Reasons:
1. The wooden stick is close to a standard ovitrap paddle, and the images are higher resolution.
2. The counts are realistic for field traps and include the low counts where the alert thresholds matter.
3. Each image has its own count, so errors can be computed per image.

Use `data` (Mendeley) as a second set to stress-test the counter against other phones, flash, and surface materials, and evaluate it at pallet level. Its counts start at 50, so it has no sparse cases, and the dense counts (up to 4000) are far above any alert threshold. On the dark Eucatex and brown cotton pallets I could not see eggs in the downsized sample images, so contrast may be a problem there. Neither set contains empty paddles, so test false positives on printed blank paddles.

**Baseline check I ran.** A simple OpenCV counter (`ml/baseline_zenodo.py`) separates the stick from the green wall and counts dark specks that are darker than the local background. With a first guess at the thresholds it counted about 450 specks per image whatever the true count (Spearman correlation -0.03), because wood grain triggers it. A small threshold search on 90 images (`ml/tune_zenodo.py`) reached a Spearman correlation of about 0.25, with a mean absolute error of 16 against a mean of 17 eggs. That is weak, and optimistic because the thresholds were tuned on those same images. I did not test the Mendeley set. So a plain threshold counter is not enough.

**Counter built: `ml/egg_counter.py` (stick region only).** It segments the stick from the green wall, shrinks the mask to drop edges and shadows, finds small dark specks with a black top-hat filter at several contrast levels, and maps the speck counts and areas to an egg count with a small ridge regression. Results of 5-fold cross-validation on `data-2` (300 images, each image scored by a model that did not see it):

| Measure | Result |
|---|---|
| Spearman rank correlation | 0.46 |
| Mean absolute error | 14.5 eggs, against 15.7 for always guessing the median |
| Low (10 or fewer) vs more | 67% correct, against 61% for always guessing "low" |
| Three bands (10 or fewer, 11 to 50, above 50) | 59% correct. It never predicts the top band |
| Dense sticks (above 50 eggs, 26 images) | Mean estimate 17 against a true mean of 104 |

This is weak. It separates sparse from busy sticks only a little better than guessing, and it under-counts dense ones. Because of this the counter returns a wide range (the true count was between 0.29 and 3.8 times the estimate for 80% of images) and flags estimates of 15 or more for manual review. It does not return a confidence score, because a score based on feature ranges was high even when the estimate was wrong. For the demo, choose printed photos with low or medium counts, show the range, and use the dashboard's manual correction. Say in the report that the counter is a prototype with these measured limits.

**Printed demo images.** Print photos from `data-2` at true size (1:1 scale) on matte paper at high resolution, with the known count as the label, and photograph them with the phone from the distance a real paddle would be. Check first that the eggs are still visible after printing and re-photographing, because each step loses detail. Also generate synthetic paddle images (a script places N egg-like ellipses with clumps and dirt specks, so N is exact) to add dense and blank cases.
Report the mean absolute error overall and by egg-count range. Published work reports that errors grow with egg count and clumping and that dirt gets counted as eggs, so the printed set must include dense clumps and dirt specks. Say clearly in the report and the video that the demo uses printed images.

A learned detector (a small YOLO or CNN model) can handle clumps better, but it needs hundreds of labelled images. With four weeks, start with the classical method and move to a model only if the error is too high.

Eggs of the main Aedes species look alike, so the count is genus-level evidence only.

## 5. Cloud design and the 10 USD budget

I checked Google's Free Tier page (docs.cloud.google.com/free/docs/free-cloud-features) for these limits.

| Service | Use | Free Tier limit | Expected use |
|---|---|---|---|
| Compute Engine | Mosquitto and ingest worker | One e2-micro VM per month and 30 GB standard disk, **only in us-west1, us-central1 or us-east1** | Within the limit |
| PostgreSQL + PostGIS (Docker on the VM) | Readings, traps, zones, egg counts, alerts, users | No per-read or per-write limits. Uses the VM disk and RAM | See memory note below |
| Cloud Run | Upload, egg counter, analysis, Telegram bot | 2 million requests per month and 180,000 vCPU-seconds | Far below the limit |
| Cloud Storage | Photos | 5 GB-months, **US regions only** | A few hundred JPEGs, a few hundred MB |
| Secret Manager | Tokens | 6 active secret versions | Within the limit |
| Firebase Hosting | Dashboard | Not on the page I checked | **[CONFIRM]** on the Firebase pricing page |

**Why PostgreSQL.** The demo data is mostly seeded: 20 traps in Gelugor with weeks of history. Seeding is one SQL script (`generate_series` can make the time series), and the database can be reset and re-seeded in seconds. PostGIS gives point-in-polygon for zone assignment and distance queries for the placement advisor, and plain SQL gives daily summaries and correlations between traps. There are no daily read limits, which matters because a dashboard that loads weeks of seeded history for 20 traps would use many reads on Firestore.

**Memory note.** The e2-micro has about 1 GB of RAM, and it must hold Mosquitto, PostgreSQL, the Node API and Caddy. This is my estimate, not a measurement: run them in Docker Compose, set PostgreSQL's `shared_buffers` to about 64 MB, add a 2 GB swap file, and keep the OpenCV egg counter off the VM (on Cloud Run, posting its result to the API over HTTPS), so it cannot starve the database. Measure memory with `free -m` once everything runs.

**Setup needed.** The dashboard (Firebase Hosting, static files) calls the API over HTTPS, so the VM needs a hostname and a certificate. Use a free dynamic DNS name and Caddy, which fetches certificates automatically. Close the PostgreSQL port to the internet. Back up with a nightly `pg_dump` to Cloud Storage. Cloud SQL stays out because it is not free.

**Time risk.** This adds server work compared with Firestore. If nobody on the team has set up Docker and PostgreSQL before, budget a full day for it.
The VM, the bucket and Cloud Run must be placed in a US region to stay free. The delay to Malaysia is only a few hundred milliseconds, which does not matter for readings sent every 15 minutes. I'd keep everything in one US region.

Costs that may still appear:
- The VM's external IP address. I believe Google charges for external IPv4 addresses (roughly 3 to 4 USD a month), even for a free-tier VM. **[CONFIRM]** in the pricing calculator.
- Network egress above the free allowance, which is small for this traffic.
- New accounts may get a free trial credit, which would cover all of it.

So the project should cost about 0 to 5 USD for the month, inside your 10 USD limit. To keep it that way:
1. Set a budget with alerts at 3, 5 and 8 USD, and a billing alert email.
2. Don't use Cloud SQL, Vision API, or load balancers.
3. Stop the simulator when not demonstrating.

A billing account with a payment method is still needed for the Free Tier to work. **[CONFIRM]** One is available.

## 6. Analysis and risk levels

The analysis service recalculates a trap's risk level when a reading or an egg count arrives.

| Level | Colour | Condition (starting values, to be tuned) |
|---|---|---|
| 0 Low | Green | Conditions unfavourable, no eggs |
| 1 Watch | Yellow | Air 25 to 32 degrees C and humidity above 70% for several hours a day, no eggs |
| 2 Elevated | Orange | Eggs found, or favourable conditions for several consecutive days with water at 24 to 30 degrees C |
| 3 High | Red | Egg count above a threshold, or rising over consecutive photos |

Eggs are the only direct evidence, so levels 2 and 3 depend mainly on them. Thresholds must be set from sources and test data, not guessed.

**Zones (named localities).** Penang Island has two districts (Northeast and Southwest), divided into mukims and localities such as Gelugor and Jelutong. Each trap is assigned to a zone by point-in-polygon (Turf.js `booleanPointInPolygon`) against zone boundary polygons. A zone is high alert if any trap in it is level 3, or if two or more traps in it are level 2 or higher. A zone with one trap takes that trap's level. Zone polygons: draw about 10 to 15 localities as GeoJSON with Leaflet.draw over the OpenStreetMap base map, or extract them from OpenStreetMap boundary data. **[CONFIRM]** the zone list.
Other analysis for the detail layer: daily minimum, maximum and average; hours per day in the favourable range; degree-days from water temperature; and comparison with the zone average. An offline notice is raised when no message arrives for three report intervals.

## 7. Placement advisor (new feature)

This fits as a third analysis step and a map overlay. It suggests where to **add**, **move** or **remove** traps.

**Inputs**
- Trap locations and their risk history (from PostgreSQL).
- The zone polygons (section 6) and the number of traps now in each.
- A trap budget N set by the user (for example 30 traps for the island). Covering all of Penang Island (roughly 293 square km, to be verified) with 200 m circles would take on the order of 2,000 traps, so the advisor spreads a limited budget instead of covering everything.
- A priority weight per zone. All zones start with equal weight. The weight then moves with incoming data: higher risk levels, rising egg counts and long favourable conditions raise it, and long periods at level 0 lower it. Weights are recalculated weekly.

**Add suggestions**
1. Split Gelugor into 400 m cells (23 cells, 2.93 square km). The weight of a cell is 1 (equal start) plus the highest risk level among its traps, plus half the average highest level of the neighbouring cells. The target for a cell is N x weight / sum of weights, rounded by the largest remainder method. With N smaller than the number of cells, some cells get a target of 0.
2. A cell below its target gets "add" suggestions, ranked by the size of the gap, and never more than the budget allows.
3. Inside the zone, the suggested site is the candidate point farthest from the zone's existing traps, so traps spread out. Candidates are a grid over the zone polygon, or supplied sites such as drains and buildings.
4. A zone with a level 2 or 3 trap and no other trap within 200 m also gets an "add" suggestion nearby, so the source can be located. The 200 m distance is used only in this local check.

**Remove or move suggestions**
Suggest removing or moving a trap only when all of these hold:
- Its zone has more traps than the zone target, and this trap is the one closest to a neighbour (the most redundant).
- Its risk stayed at level 0 for several weeks.
- Its readings are strongly correlated with a neighbour's, so it adds little information.
- It is not in or next to a high-alert zone.
A trap that is often offline is flagged for a check or a move instead.

**Gelugor demo design (synthetic).** Built by `sim/design_gelugor.py` from the OpenStreetMap boundary in `geo/gelugor.geojson` (relation 11203703, OpenStreetMap contributors, ODbL: show this attribution on the dashboard). Preview: `docs/gelugor_design.png`.
- 14 seeded traps (the real trap is T10, near the centre; the other 13 are simulated), placed unevenly on purpose: 7 in the north, 5 in the middle including a redundant level-0 pair, and 2 in the south. Seed risk levels are higher in the north, so cell weights rise there.
- With N = 20 the advisor suggests 8 additions and 2 removals, leaving 20 traps. Two additions go to the high-risk northern cell and six fill empty cells in the middle and south. The two removals are level-0 traps about 138 m from a neighbour in cells whose target is lower than their current count.
- Area within 200 m of a trap rises from 34% to 53% (design check only).
- Files: `sim/gelugor_traps.json` (ID, name, latitude, longitude, cell, real or simulated, seed risk level), `sim/gelugor_cells.geojson`, `sim/gelugor_suggestions.json`. Every position and risk level is made up. Check the coordinates on the map before the demo, because some points may fall on roads, water or non-residential land.
**Output**
Dashed circles on the map. Green marks a proposed new trap, grey marks a candidate for removal. Each suggestion has a reason ("Gelugor has 1 trap, target is 3") and an Accept or Dismiss button. Results are stored in a `suggestions` collection. The calculation runs as a scheduled Cloud Run job (daily or weekly) using Turf.js, so no extra service is needed.

**Limit.** With one real trap and simulated others, the advisor demonstrates the method and does not provide evidence. Label the output "demo data". Real use would need many traps over several weeks.

## 8. Dashboard (JavaScript, Leaflet, Chart.js)

**Layer 1: region view**
- Leaflet map with a marker per trap, coloured by risk level. Simulated traps have a distinct outline.
- Zone outlines from the clustering, shaded by zone alert level.
- Summary cards: traps online and offline, count at each risk level, high-alert zones, eggs this week.
- Ranked list of zones by risk.
- Toggle for the placement advisor overlay.

**Layer 2: detail view** (click a trap)
- Charts for air temperature, humidity and water temperature over 24 hours, 7 days and 30 days.
- Risk level history with the reasons for the current level.
- Photo gallery with marked-up egg counts, an egg count trend, and manual correction.
- Analysis: favourable hours per day, degree-days, comparison with the zone average, device health (last report, signal strength).

## 9. Telegram alerts

- A bot on Cloud Run with a webhook.
- A user sends `/start`, then shares a location or picks a zone. They receive alerts for traps within a chosen distance (for example 500 m) or for the selected zone.
- Alert message: trap name, risk level, reason (for example "egg count 85, up from 40"), and a dashboard link.
- Cooldown: no repeat for the same trap and level within a set time. Send an all-clear when it drops.
- The bot token goes in Secret Manager.

## 10. Simulation

A Node.js script publishes MQTT messages for about 12 virtual traps at fixed coordinates around the study area, using daily temperature and humidity curves with noise, and generated egg counts that rise and fall so that high-alert zones and placement suggestions appear. It must mark every message `"simulated": true`.

## 11. Test plan

| Test | Method | Target |
|---|---|---|
| Sensors | Compare the DHT11 and DS18B20 with a reference thermometer | Report the error |
| Sampling | Check samples per hour and radio-on time | Batches and exceptions work as described |
| Offline buffer | Disconnect Wi-Fi, reconnect | No readings lost |
| Egg counter | 30+ photos with known counts | Report average error |
| End-to-end delay | Reading to dashboard | Under about 1 minute |
| Zones | Move simulated traps | Zones and alert levels update |
| Alerts | Raise egg count | Telegram message arrives once, all-clear after |
| Placement advisor | Known layouts with obvious gaps and overlaps | Expected suggestions |
| Cost | Check the billing report after the demo | Under 10 USD |
| Reliability | Several days running | No data loss |

## 12. Timeline (deadline 3 Jan 2027, 11.59 pm)

**Schedule warning.** File dates on this machine show 23 Dec 2026, so if that is today, the first two weeks of the table below are used up and about 11 days remain. Suggested priority order if time is short:
1. Sensors to MQTT to PostgreSQL, with seeded data for 20 Gelugor traps.
2. Dashboard: region view (map and zone) and detail view (trends).
3. Risk levels and Telegram alerts.
4. Phone photo upload and egg counter, with confidence and manual correction.
5. Placement advisor, then the report, README and video (record by 30 Dec).

| Week | Dates | Work |
|---|---|---|
| 1 | 6 to 12 Dec | Answer open questions. GCP project, budget alerts, VM and Mosquitto with TLS. Read both sensors. Photo jig and test photos. |
| 2 | 13 to 19 Dec | Firmware (sampling, deep sleep, buffer, config). Ingest worker and PostgreSQL. Phone upload page and egg counter first version. Simulator. |
| 3 | 20 to 26 Dec | Risk logic and zones. Dashboard region and detail layers. Telegram bot. Placement advisor. |
| 4 | 27 Dec to 2 Jan | End-to-end test, egg counter validation, cost check. Report, README, video. Submit 1 to 2 Jan. |

Roles: hardware and firmware; cloud, MQTT and egg counting; dashboard, Telegram and placement advisor.

## 13. Open questions

1. Should the demo's printed images be limited to `data-2` photos with low or medium counts (up to about 50), since the counter is weak above that?
2. Do you accept the seeded layout and the N = 20 result in `docs/gelugor_design.png`, or do you want a different layout (for example more traps in the south)?
3. Licences: neither dataset page showed one. Check both before printing or publishing images, and cite them in the report.
4. Which Telegram users and areas are registered for the demo?

## 14. Limits to state in the report

- Environmental readings show favourable conditions, not mosquito presence.
- The DHT11 is low accuracy.
- Egg counting is genus-level, and accuracy depends on the capture setup.
- Only one trap is real, so zones, risk and placement suggestions on the others are demonstrations.
- One trap over a few weeks cannot show that warnings come earlier than outbreaks.
- Stagnant water is a breeding risk, so the trap needs weekly emptying and a mesh cover.
