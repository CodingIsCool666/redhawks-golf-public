# Release quota and cache profile

Measured on 2026-12-07 with the local Firestore emulator under `demo-redhawks-quota`. The fixture had 25 fictional players, 1,600 practice rounds, 400 official slots and 16 locked events. It included nine-hole totals and full 18-hole scorecards. The app adapters ran under authenticated player and coach roles with the checked-in Rules. The fixture represents one score-heavy season. Drill activity, ranking publication writes and account onboarding were outside the measured fixture.

## Measured operations

Counts are documents returned by the real repository calls and their query pages and point reads. Payload sizes use JSON serialization of document paths and data as a transfer estimate. Times describe the local run. They vary with transport, cache state and the emulator host.

| Operation | Documents | Query pages | Point reads | Empty query pages | Local time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Player first practice page | 25 | 1 | 0 | 0 | 0.55 s |
| Player full practice history | 64 | 3 | 0 | 0 | 0.25 s |
| Player tournament stats with event and round definitions | 30 | 1 | 20 | 0 | 0.29 s |
| Coach first practice page | 25 | 1 | 0 | 0 | 0.10 s |
| Coach all practice pages | 1,600 | 65 | 0 | 1 | 3.75 s |
| Coach rankings calculation | 477 | 37 | 20 | 3 | 1.25 s |
| Coach full CSV export | 2,035 | 43 | 35 | 3 | 7.12 s |
| Coach full JSON export | 2,053 | 53 | 19 | 9 | 3.08 s |
| Player saves one practice round | 3 | 0 | 3 | 0 | 0.16 s |

The save wrote one canonical document. Rankings included all 25 players with zero missing slots. Both export formats preserved coverage with zero skipped records. CSV contained all 2,000 score rows and JSON contained 2,051 records including definitions. Both delivered about 4.3 MB of serialized document payload. The CSV and JSON files were generated locally.

Bulk exports now read up to 50 documents per query. The same fixture took 83 CSV query pages and 93 JSON query pages at 25 documents per page. The 50-document pages saved 40 requests per export with the same returned documents. The CSV run took 7.12 seconds after a 10.66-second baseline. A separate trial of parallel event lookup took 10.46 seconds with the original page size. Full history traversal and exports account for the largest read volumes.

## Spark usage estimate

For a busy day, assume two visits per player that each load the first practice page and tournament stats. Add five full coach practice loads, four ranking calculations including publication checks, and one export of each format. That scenario returns about 16,700 documents. Including empty-query minimums, one dependent Rules read per request and one index read per query page brings the estimate to about 19,200 reads. Additional activity and reconnects will change the total. The same workload contributes roughly 1 GB of serialized document payload over 30 days. [Firestore read and transfer billing](https://firebase.google.com/docs/firestore/pricing)

The current Firestore free allowance is 50,000 reads, 20,000 writes and 20,000 deletes per day, 1 GiB stored and 10 GiB outbound per month. Firebase Hosting separately provides 10 GB of content storage and 10 GB of transfer per month. Spark Auth allows 1,000 address verification emails and 150 password reset emails per day. Confirm these limits and measure actual usage against the engineering spec’s pilot thresholds before expanding the roster. [Firestore quotas](https://firebase.google.com/docs/firestore/quotas) · [Hosting quotas](https://firebase.google.com/docs/hosting/usage-quotas-pricing) · [Authentication limits](https://firebase.google.com/docs/auth/limits)

Home reuses the practice and tournament scoring history queries. The earlier measured fixture predates the tournament schedule and weekly practice plan. Measure both during the pilot.

Home reads the published assignment release, one page of up to 25 player links and the corresponding assignments. It checks the first three current assignments for progress. Practice checks six at a time. Assignments for the same drill version share the player's season history, including voluntary sessions. Home can reuse fresh assignment and progress reads for two minutes. Opening a drill checks its history again. Saving or removing a session invalidates the player's practice queries.

Opening **Weekly overview** reads the roster, then member links and assigned sessions for up to four assignments. The coach can request four more at a time. Progress uses the existing limit of 60 pages of 60 sessions per query and withholds totals when the limit is reached. A full roster and long-running drills can cost many more reads than a small rehearsal. Count refreshes and measure active assignments, distinct drill versions and sessions per version during the pilot.

Opening player Practice now requests the first page of up to 25 active drills for the skill photos and counts. This is separate from Home. Drill library uses the same in-memory query within the user and season. An immediate switch reuses the fresh page for up to 15 seconds. Later pages, retries and stale refreshes can add reads. Grouping and searching use the loaded rows. Protocol details load when the player opens a drill. Count the additional first page in pilot measurements.

On Coach Performance, the upcoming card reads one date-ordered page of up to 25 round setups plus the parent events it checks before finding an open round. The coach requests another page if the first contains no eligible round. The results card groups the score slots and event metadata already loaded by the comparison. Include the schedule reads in the pilot profile alongside the player previews.

The practice score rows on Home reuse the loaded history. Opening the Rounds filters or following an archive link requests the team calendar in 25-document pages. The default Rounds visit skips this calendar query. Each selected history uses an owner-scoped page of up to 25 records per list. All types uses both lists. A single type requests only its matching list. Measure season changes, stale refreshes and pagination separately in the pilot.

## Storage and indexes

The fixture estimates to 4.37 MiB of documents and 14.78 MiB of index entries. The `rounds.result` exemption accounts for about 5.37 MiB of index savings on this fixture. The estimate sums Firestore name, field, document and index sizes from the fixture with the checked-in exemptions. It covers the seeded season records. [Firestore storage calculations](https://firebase.google.com/docs/firestore/storage-size)

Reviewed the 17 composite definitions and 22 field exemptions against the repository queries. The round composites cover team and owner histories and the coach event slot grid. Assignment release, drill history and progress queries keep their explicit indexes. The new season calendar uses the descending start-date index and its default document ID ordering. Season exports use those round composites, their dependent collections’ single-field indexes and equality queries. Result maps are read from the validated round after the lookup. [Firestore index definitions](https://firebase.google.com/docs/firestore/query-data/index-overview)

### Cloud rehearsal

On 2026-12-07 the owner authorized the separate `redhawks-rehearsal-33db37fb` project. The Cloud Billing API confirmed that no billing account was attached. Cloud Firestore Standard in `us-central1` reported all 17 composite indexes ready and all 22 field overrides present. The local smoke harness used fictional accounts signed in with Firebase Authentication and the normal repositories. It passed 19 indexed query cases spanning coach and player round history, event setup, roster-scoped session history, assignments and drill progress. Coach and player CSV exports also passed. Real usage and index scan measurements are still needed during the approved pilot. The emulator does not enforce composite indexes. [Firestore emulator differences](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production)

Short-game measurements remain in the exempt `rounds.detail` field. A fully populated 18-hole short-game card adds a JSON value of at most 325 characters plus its field name. The write and query counts stay the same. The original season-scale fixture predates those measurements.

## Cache and install payload

The December 7 build contained 46 same-origin precache entries. The static shell and worker totaled about 2.0 MB uncompressed and 0.65 MB with text assets gzip-compressed. Firebase and the chart chunk accounted for roughly 0.30 MB of the compressed estimate.

On December 12, the local hosted build with fictional configuration listed 74 entries across 70 distinct paths. The three app icons and the manifest appeared twice. Counting each file once and including both worker scripts gives 2,358,876 bytes on disk. Compressing HTML, JavaScript, CSS and the manifest individually with gzip gives an estimated 903,714 bytes in total, including 189,848 bytes for eight photographs and 36,932 bytes for the font. Measure actual transfer and cache reuse on the approved HTTPS origin before the pilot.

The service worker caches the static shell and route assets, and the browser tests verified the same-origin boundary. The only persistent golf records in the browser are the current account’s local drafts. Firestore and authorized query caches live in memory. Standalone Auth retains its session separately. Membership and pending-request watches operate on the signed-in user’s own paths.

Fixture code and raw measurements from this run are in the working checkout’s ignored `.artifacts/m8-quota/` directory. The fixture uses `tests/fixtures/golf.ts` and the regular repositories. Start the profile against a clean loopback emulator under the synthetic project ID and measure the same operations through those adapters when revisiting this estimate.
