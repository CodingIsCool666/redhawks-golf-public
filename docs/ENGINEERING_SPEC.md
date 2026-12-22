# Redhawks Golf — canonical engineering and product specification

**Version:** 1.0 | **Date:** 2026-11-29 | **Status:** implementation baseline; no production code or deployment yet.

**Audience:** human developer, AI coding agents, future maintainers, coach and school technical reviewers. This is the source of truth for implementation. Requirements marked MUST are mandatory for the relevant release; SHOULD are defaults to follow unless a documented reason exists; MAY is optional. Proposed coach policies are not approved merely by appearing here. `DECISIONS.md` records design rationale and unresolved approvals. Do not implement later phases just because they are described.

## 1. Product charter

Redhawks Golf is a private, no-cost golf performance and practice platform for one high-school team. The core loop is record → understand → practice → measure improvement. It complements, rather than replaces, the official TX HS Golf tournament-scoring system. It must remain maintainable after the student developer graduates.

Primary personas:
- Player: wants fast entry, clear performance trends, fair team comparisons, and relevant practice assignments. May be on a phone outdoors, have poor connection, or not know technical statistical terms.
- Coach: wants trustworthy tournament scores, team/individual trends, practice priorities, progress, simple administration and exports. Often uses laptop; mobile still works.
- Technical maintainer: manages deployments, security, account recovery escalation, backups, ownership and documentation. Not an everyday app role; cloud IAM is separate from team role.

Product priorities: fast reliable score recording, meaningful personal stats, coach visibility, trusted rankings and measurable drills. Secondary requirements include installability, offline drafts, privacy, season archives and data portability. A feature must change a decision, reduce friction or improve practice. Do not build chat, social feed, swing video storage or sharing, player photos, shot GPS, live tournament scoring, badges/streaks, paid services, automatic lineup selection or cross-school comparisons. Do not optimize for arbitrary engagement.

ADR-081 allows AI across the app where it improves the player or coach experience and the app remains free and functional. Preserve privacy, accessibility, coach authority and useful fallbacks if a model cannot run. Keep private media on device. Existing approvals for integrations, production changes and use of student records still apply.

ADR-078 permits local swing review in Practice. Players and coaches can watch a clip at 1×, ½×, ¼× or 0.1× speed, scrub and step through it without a scan or required marks. Analyze swing, Impact replay and adding a second clip can estimate takeaway, top, delivery and impact from visible playback for clips from 0.6 to 30 seconds. Open detected moments for visual review without requiring four taps. Allow independent adjustment and optional manual marking when automatic analysis fails. Choose face-on or down the line to match the guide and attributed professional footage to the camera angle. Tap a preview image to enlarge a position. Keep this workflow free of coaching tips and technique questions. Pro view plays the licensed video alongside the first swing using a shared timeline. Match at the available checkpoints, clearly flag incomplete footage and omit professional timing. Switching angles preserves the playhead and marks. Support side-by-side playback with a second selected clip. Keep elapsed time separate from visual comparisons and require confirmation of estimates and original speed before showing timing. Never transmit, log or persist clips, filenames, extracted frames, drawings, marks or timing. Keep the review separate from team records.

ADR-082 allows optional camera capture inside Swing review. Only opening the camera can request video permission. Start recording explicitly, never use a microphone and release tracks on cancellation, loss of visibility, navigation, failure and before replay. Limit capture to 25 seconds. Detect one swing and allow time for follow-through before automatic stop. Always provide manual stop, cancellation and file import. Open the result in a slow local loop. Automatically isolate clear swings in padded clips without changing original media or preventing full playback. Cancel a preliminary scan on interaction. A trim must never take over a user’s chosen position. Allow restoring a detected loop before or after analysis. During explicit analysis only, allow a bounded sample of wrist, hand and torso positions to corroborate or refine estimates. Keep motion-only fallback and correction. Apply the same privacy and deletion rules to camera output as to selected files.

Keep exactly four jumps. Delivery is the frame closest to shaft parallel to the ground on the downswing. Use credible shaft observations in the image plane, discriminate rotating shafts from static features, and mark inferred positions with ≈ if the shaft is unclear. Recheck at most 20 exposures around Delivery for supported clips with trustworthy frame timing. Use bounded MOV or MP4 presentation tables for frame stepping where available, otherwise estimate from playback cadence. Allow pinch, pan, reset, a selected loop and a one-tap ¼× loop around the estimated strike.

Allow a synchronized A/B overlay, opacity and a temporary B-only hold. Optional Match setup reads only the four marks from each clip in sequence. Use visible ankle center and projected height to align similar camera views. Reject incompatible setups. Offer a jump to a visible projected change in hand position, head, hips or shoulders when supported. Keep the unaligned overlay and split view available. Do not grade technique.

Guides work without marking positions. Pause for placement. Inspect at most one bounded frame per setup check for a shaft beside a visible white ball. Suggest a shaft line and, face-on, a ball line. Require explicit acceptance, offer manual placement when detection fails, and allow correction, undo and clear. On Auto, reuse the frame for local pose estimation. Suggest a head circle in either view and a down-the-line hip reference only if the golfer’s outline is clear. Preserve existing drawings. Discard unfinished suggestions when the camera or frame changes. Support manual drawing if tracking fails. Fix guides to the uncropped first video through resizing, seeking and comparison. Switching camera angles drops the angle-specific vertical line. These fixed drawing tools do not move with the golfer.

ADR-080 permits optional on-device full-body pose estimation from one video. Show both arms and legs, the head, shoulders and hips in the rotatable figure. Use distinct shoulder and hip guides to compare movement across checkpoints. Label estimates and uncertain poses. Never treat single-camera depth as a calibrated measurement. Process bounded frames only while enabled and discard joint data on exit. Only app-owned runtime files and the public model may be cached. No upload, telemetry or external analysis.

The articulated 3D viewer uses a faceless golfer in a red shirt, slate trousers and a plain cap with optional shoulder and hip lines. Open in the camera direction. Respect the video aspect ratio and visible joint positions when fitting the figure. Estimate hidden depth conservatively and use a common grip only when the image supports it. Preserve separated hands in the camera overlay. Show the 3D golfer only for credible two-handed swings. Check limb reach, turn direction and shoe height while preserving toe pivots. Suppress suspect frames and label gaps. During continuous playback, use the local tracker’s video mode when supported and fall back to individual frames. Smooth adjacent estimates according to visibility and movement. A held pose is brief, labeled and exclusive to the figure. Never reuse it on the video. Pause stops interpolation at the selected frame. In live tracking, a seek or step resets the fit and starts a fresh estimate. Optional Trace paths and Smooth 3D share a local pass of up to 61 samples. Focus the pass around marked positions, or up to six seconds around the playhead for unmarked clips. Use the live tracker outside that window. Keep the raw landmarks for the video overlay. Smooth supported depth across neighboring frames. For the figure alone, damp isolated shoulder, hip or foot direction spikes around the observed center while preserving the current hand position. Withhold the figure across missing or unreliable intervals. Offer the original and model side by side. Show paths only for visible points and break at tracking gaps. Keep the 3D surface opaque and the last drawing stationary while updating, then show the selected pose or an uncertainty message. A nearby direction may veto a sudden reversal for up to 220 ms of clip time. Retry unclear stills locally using the same frame, subject to the same body and grip checks. This processing has no effect on scoring, rankings or checkpoints.

In Joints, show the frame that supplied the estimates. Gold marks the golfer’s left and white the right. Angles toggles estimates of the visible knee angles, torso tilt from vertical and compact knee traces on the timeline. All three are camera projections. Skip uncertain angles and interrupt the trace across missed samples. In Joints and the original 3D view, Trail uses the estimated grip and shaft contrast in the frame. Show the shaft where supported and a short green trace from neighboring visible tips. Retain a continuous trace on pause. Suppress the projected club when turned or overhead. Clear fit history, angle traces and temporary frame buffers on exit.

Enable a separate estimated clubhead trail by default on the first swing. Sample displayed playback locally, with bounded resolution and memory. Analysis uses the same video and builds the trace for immediate scrubbing when enabled. Reuse only the motion summaries of a continuous watch if available. Show the trace up to the current playhead. Leave gaps for missed sections. Use orange for the backswing and teal for the downswing once Top is known. Hiding the trail stops trail recording. An explicit scan can still inspect the shaft for Delivery. Keep playback available even if tracking fails. Discard all samples and positions when the review ends.

### 1.1 Scope by release

| Release | Required | Explicitly deferred |
|---|---|---|
| Prototype | Auth, approval, practice round, correct personal analytics, coach read, deployable shell with fake data | Official ranking, drills, imports |
| V1 pilot | Full practice/official round model, event roster and coach verification, player/coach dashboards, basic ranking publication, drill results/assignments, local drafts and installability, access controls, export, onboarding, privacy approval | Third-party import, advanced analytics, automated notifications |
| V1.1 | Improvements validated through pilot; optional authorized CSV import | Automatic import without credentials/authorization |
| Later | Multiple teams only if actual need; advanced metrics only if required inputs and trust exist | Anything unrelated to team performance |

### 1.2 Acceptance metrics (proposals; pilot validates)

Measure manually or with school-approved minimal instrumentation. Suggested goals: ≥80% of invited players activate; ≥70% of eligible team rounds captured (denominator from known schedules, not app logs alone); median quick entry ≤60 seconds, hole entry ≤10 seconds; coach can find key player or team issues within 60 seconds; no lost drafts in tested offline scenarios; no unauthorized reads/writes; coach reports at least one useful changed practice decision and wants ongoing use. Do not interpret low engagement as need for notifications without investigating. No third-party analytics SDK in V1.

## 2. Architecture and cost boundaries

### 2.1 Locked technical baseline

React, strict TypeScript, Vite static SPA, Tailwind CSS, React Router, TanStack Query, Zod, Firebase modular Web SDK (Auth, Firestore), Firebase Hosting, Dexie/IndexedDB, Recharts, vite-plugin-pwa/Workbox, Vitest, React Testing Library, Playwright, Firebase Emulator Suite, Git/GitHub. React Hook Form is optional for complex forms. Lucide icons optional. Papa Parse only when authorized CSV import is scheduled. Use maintained compatible versions, verify install instructions against current docs and record versions in lockfile and Node version file. Do not hardcode guessed latest version. Use npm, not multiple package managers. Use `npm ci` in CI. Prefer browser-native primitives where adequate. No Redux or separate server unless a later approved ADR establishes a need.

Firestore Standard Spark quota: 1 GiB stored data, 50k reads/day, 20k writes/day, 20k deletes/day, 10 GiB/month outbound transfer at time of specification. One free database per project. Hosting has separate storage and transfer limits; check current quotas before launch. Auth email/password subject to service and email-send limits. Remain on Spark; do not link billing or accept cloud trials. Quota exhaustion may make operations unavailable rather than generate overage bills. No cloud functions, scheduled jobs, managed export, storage buckets, Firebase App Hosting, SMS auth or paid AI assumptions. A static hosting site does not mean data is public: rules govern Firestore.

### 2.2 Dependency flow

```
Route/page -> feature hooks and UI -> application services/use cases
                                     |                 |
                                     v                 v
                             domain calculations     repository ports
                              (pure functions)         |
                                                       v
                                               Firebase adapters
                                                       |
                                               Firestore + Auth

Round editor -> draft repository (Dexie) -> foreground sync use case
                                         -> remote repository transaction
Service worker -> static assets only (never Firestore/Auth/student records)
```

Use pure domain functions for score normalization, aggregation, rankings, date filtering, consistency, drill completion and advice. No Firebase imports from domain. Use case functions accept dependencies and typed inputs. Adapters translate `Timestamp` to domain representations and validate data on read/write. UI never writes Firestore directly. No generic CRUD abstraction that bypasses domain constraints. Define narrow repositories for rounds, memberships, events, courses, seasons, drills, rankings, exports. Implement the Firebase adapter first; do not create fake SQL providers. Avoid rewriting if technology changes: domain and application logic are transport-independent, but migration is still work.

### 2.3 Repository layout (single application)

```
redhawks-golf/
  README.md
  docs/ENGINEERING_SPEC.md
  docs/DECISIONS.md
  docs/coach-guide.md              # create during M9
  docs/backup-restore.md           # create during M8
  public/icons/                   # original approved icon assets
  src/
    app/                          # router, providers, app initialization
    domain/                       # types, schemas, golf math, ranking policy
      golf/                       # round, hole, course, result, statistics
      ranking/                    # eligibility, tie, improvement
      practice/                   # drills and assignments
      identity/                   # roles, season, membership
    application/                  # use cases, repository interfaces, errors
    infrastructure/
      firebase/                   # config, adapters, converters, auth
      local/                      # Dexie schemas, draft adapter, migrations
    features/
      auth/                       # login/register/verify/pending
      player-home/
      rounds/
      statistics/
      coach/
      events/
      rankings/
      practice/
      settings/
    components/ui/                # shared accessible primitives
    components/layout/            # mobile tabs, sidebar, safe-area shell
    shared/                       # date, format, query keys, constants
    styles/
    main.tsx
  tests/unit/                     # deterministic pure domain tests
  tests/rules/                    # emulator security tests
  tests/integration/              # adapters/use cases against emulator
  tests/e2e/                      # Playwright flows
  tests/fixtures/                 # fictional golf data only
  scripts/                        # local emulator seed, approved admin tools
  .github/workflows/ci.yml
  .env.example
  .gitignore
  .firebaserc                     # explicit environment aliases, no secrets
  firebase.json
  firestore.rules
  firestore.indexes.json
  vite.config.ts
  package.json
  package-lock.json
```

Keep feature components with their feature; only promote shared UI when reused. Do not generate empty directory trees just for compliance. Avoid dependency cycles; feature imports domain/application and shared UI, not other feature internals. Define path aliases only after configuring TS/Vite/test tooling consistently. Use strict TypeScript, `noUncheckedIndexedAccess` if adopted from start, lint rules and formatter; don't disable rules wholesale. Domain dates are plain validated local date strings or epoch milliseconds for instant times; adapter handles Firestore `Timestamp`. Error categories: unauthenticated, forbidden, validation, not-found, conflict, offline, quota, transient, unexpected; map to friendly UI without leaking backend detail.

### 2.4 Environments, initialization and dependencies

Local development uses emulator-only project ID `demo-redhawks-golf` or equivalent; no production fallback. Explicit environment flag and startup assertion; connect Auth and Firestore emulators before first SDK use; Auth emulator and test fake verification flow. Optional separate staging Spark project with fake data and its own auth; only production uses approved student data. Explicit CLI alias on all deploy commands; never depend on current implicit project. Public config validated at startup; admin scripts run separately with approved IAM, not in bundled code. No secrets in Vite variables. Use `firebase-tools` devDependency or pinned CLI; confirm required Java runtime for emulator. CI checks dependency lock, lint, typecheck, unit, rules, build; run e2e for relevant workflows. No auto production deployment.

Use `QueryClient` scoped to current identity/session; clear on account change, revoke, logout. Query keys include teamId, uid when user-specific, seasonId, filters, cursor. Suggested stale times 60 seconds personal, 2–5 min course templates/published board; refresh explicitly after writes. Auth/membership may use one narrow live subscription to reflect revocation promptly while online. Do not subscribe to all rounds. Disable persistent Firestore disk cache for sensitive remote data; default memory cache only. Never persist TanStack Query state. Offline local draft is the sole durable client copy intentionally maintained.

## 3. User experience contract

### 3.1 Branding and usability

Name is exactly **Redhawks Golf**, including manifest and application title. Slug `redhawks-golf`. Proposed design: red (#B91C1C or darker for contrast), charcoal (#171717), warm white (#FAFAF9), subtle gray surfaces, green/red trend accents with arrows/text not color alone. Use the owner-supplied mark in the private preview and install assets. Confirm school permission under G10 before public-facing use. System/locally hosted font, no external font trackers. WCAG AA contrast targets, 44px minimum touch targets, keyboard navigation, visible focus, form labels, screen reader semantics, reduced motion, responsive layout. Large numeric controls; no elaborate animations outdoors. Use actual iPhone testing. Never show fake zero stats in empty state. Use `—`/Not recorded and explain sample size. Loading skeleton, actionable retry, offline banner, permission denied state, not-found and unexpected error fallback on all major screens. Charts have text summaries/accessible tables. Support portrait phones and landscape/tablet/desktop without forced orientation. Account/logout via header/settings; avoid a six-tab bottom bar.

Use real, licensed golf photographs on Home and for drill skill groups. Bundle those assets and the DM Sans typeface locally for the install cache. Keep the font license with the app. [Photo credits](PHOTO_CREDITS.md) · [Font license](../public/dm-sans-license.txt)

### 3.2 Routes and screen requirements

Routes: `/login`, `/register`, `/verify-email`, `/forgot-password`, `/join`, `/pending`, `/access-revoked`, `/player/home`, `/player/rounds`, `/player/rounds/new`, `/player/rounds/:roundId`, `/player/rounds/:roundId/edit`, `/player/stats`, `/player/team`, `/player/practice`, `/player/practice/:drillId`, `/player/settings`, `/coach/overview`, `/coach/players`, `/coach/players/:playerId`, `/coach/players/:playerId/practice`, `/coach/events`, `/coach/events/:eventId`, `/coach/rounds/:roundId`, `/coach/rankings`, `/coach/practice`, `/coach/assignments/:assignmentId`, `/coach/courses`, `/coach/seasons`, `/coach/members`, `/coach/settings`. Root routes after session initialization; preserve requested safe path only if permitted. Route guards are UX, not security. No open redirect from email or URL parameters.

| Screen | Required contents/actions | Empty/error behavior |
|---|---|---|
| Login/register | Email/password, verify, reset; no role selector; password-manager support | Generic auth error, retry, resend cooldown |
| Join/pending | Display name, team request, status, refresh; no student list | Denied or revoked explicit; no sensitive data |
| Player home | Current season, tournament average + count, latest authorized rank + as-of, recent score trend, active drill, log button | No tournaments → practice view link; no rank → provisional/unpublished |
| Rounds list | Date, course, type, length, score/status; local draft and official slots; season/type filter; pagination | New entry and resume actions; local vs server clearly labeled |
| Round setup | Practice or available official slot; date/tee/segment; quick or detailed; no arbitrary official creation | Missing template → practice custom course; official contact coach |
| Round editor | Large strokes, putts, FIR, GIR, penalties; save locally; skip optional stats; prev/next/scorecard; resume | Invalid input inline, no silent defaults; offline status |
| Review | Scorecard, totals, coverage, warnings, submit/save; official reported score versus confirmed score if present | Conflict/mismatch instructions, no false success |
| Personal stats | Scoring, GIR/FIR, putts, 3-putts, scrambling, penalties, scoring distribution; period/length/type filters; coverage | Metric unavailable when insufficient data |
| Team | Published leaderboard only, policy summary, eligible rounds, publication time, own provisional status | Coach-only/unpublished/own-only state, no bypass |
| Practice | Active assignments, library, log result, recent progress | No assignments → coach-approved library; failed write retry |
| Coach overview | Team trends, eligible player count, coverage, outstanding official results, key observations, sortable comparisons | Missing/low coverage flags, not fabricated data |
| Coach player | Profile, stats, rounds, practice history, assignment action | Revoked/historical state; access only as approved |
| Coach events | Create event, round definitions and player slots, bulk result grid, verify/WD/DQ/DNS, correction history | Missing result status, prevent publish as complete unless acknowledged |
| Coach rankings | Policy preview, excluded/missing result counts, compute and publish, visibility, as-of | Show stale/changed source warnings; never auto publish from player |
| Coach practice | Create/version drills, assign cohort, due date, progress per player | No results: not started, not 0% performance |
| Coach settings | Member approval/revocation, seasons, courses, export, privacy and ranking settings | Confirm destructive actions; no role self-grant |

Player tabs are Home, Practice, Rounds, Stats and Team. Coach tabs are Performance, Practice, Events, Team access (Team on phones) and Courses. Place the five tabs within thumb reach on phones. Show the parent tab on detail screens and hide the player bar during round entry. Tapping the current tab at its root returns focus and scroll to the start without resetting filters. Keep real controls and enough space to clear the bottom bar, including system insets. Season and export controls are in Settings. One primary action per screen. No routine notifications in V1. Pending work is visible within the app.

Players can open Schedule, Log a round or Swing review directly from Home. Keep the next drill and assigned tournament visible when available. For standard holes, present the available full 18, front nine and back nine options as an explicitly required single choice. Use the course selector for custom segments. No automatic hole selection or inference from scores. Total score remains the initial entry mode. Sign-in and registration have a keyboard-accessible password visibility toggle. The field starts masked and returns to that state on submission.

Emulator builds include a read-only player sample at `/preview/player/home` with the same five tabs. Hosted builds omit its routes, links, fixtures and service worker assets (ADR-072). The sample works without signing in or loading team records. Its Stats tab starts with two fictional nine-hole practice scores, lets the visitor switch to an 18-hole total and links to sample drills. Team displays a separate fictional publication. On narrow screens, each player's name stays with the labeled rank, mean and rounds used.

Switching workspace tabs starts at the top and focuses main content. A destination with its own focus target, such as a player heading or a returning roster row, takes priority. Editing a filter on the current screen preserves focus. Home and Rounds align gross scores over their difference from the played setup’s par, using E for even and omitting the difference when par is unknown. Official rows show only the coach’s result alongside the outcome. Saved scorecards show total strokes and the relation to par when available above the hole table. Stats filters reflow as available width shrinks. When the coach comparison or ranking table needs more room, the table scrolls within the page and supports keyboard focus.

Signed-in Home provides a Practice shortcut with the next unfinished drill when available, the player's next assigned round, recent saved practice scores with hole counts, a confirmed 18-hole tournament average and the authorized season rank. The upcoming card checks the player's date in the team timezone and checks that the assigned event and round are open. It links to the full Rounds list when the first page or related records cannot establish the next date. Home and Practice share the current player's private assignment list. The practice plan uses the team calendar and ADR-077. The tournament summary uses the same coverage and cancellation rules as Stats and labels a partial average as loaded results. Home links to the full scoring trend in Stats and standings in Team.

Below the three recent practice scorecards, Home shows up to five completed practice scores per length, oldest first with the newest highlighted. Use the player's existing loaded pages for the active season and the same ordering as Stats. If more pages remain or a record needs review, label the preview as loaded scores. Each row opens Practice in Stats for that length with the full season selected. With no practice scores, offer a practice link defaulting to 18 holes. A fresh visit from the Stats tab defaults to 18-hole tournaments. The preview limit never limits the Stats calculations or changes their coverage notices.

The countdown uses the calendar day difference between the team’s current golf date and the scheduled date, including across daylight saving changes. A round on the current date shows Today. A player without a confirmed upcoming date receives no countdown.

Player Rounds starts with all types in the active season. The filter row opens controls for season and type. Selecting practice, tournament or qualifier loads only the corresponding history for the signed-in player. The list and scorecard links preserve the filters. An earlier season must match a validated archived entry on the team calendar. Indicate read-only history and identify the active season for new rounds. Filter changes never hide local drafts or grant editing rights. If the calendar cannot load, keep the current season usable, offer retry and allow a return to the active season.

The sign-in-free sample uses bundled fictional records. Its player Home leads to Practice, where visitors can see a coach assignment, browse by skill, search the drill library, read drill instructions and inspect example sessions. The sample uses the same Practice cards and directory as the signed-in app. The link to log a session opens sign-in.

Team shows the active season dates and displays the standings table whenever the active publication is visible to the whole team. The personal row is identified in the table. Ranking rules are available in a disclosure and the computed and published times stay visible. The personal Stats page places recorded short-game measures beside or directly below its scoring summary. Recent scores share a section with the scoring trend. From an empty official view, players can switch to practice stats and retain the selected period and hole count.

Players can browse Short game and Approach drills from the short-game summary. Both links are fixed and available for score-only rounds. They open the existing filtered library without reading assignments or drills on Stats. Back restores the latest visit’s round type, period and hole count in the same signed-in session and active season. The dedicated Stats tab keeps its tournament default. The coach’s player profile retains its own Practice view. Each short-game trend row pairs the result with the number of chances or shots recorded.

From Performance, a coach can open an active player's round stats at `/coach/players/:playerId` or switch to their Practice history at `/coach/players/:playerId/practice`. The comparison and profile keep their respective filters while the coach switches views. Practice reads bounded pages of valid sessions for that player and the active season. Each row shows the drill, date, score and whether the session was assigned or voluntary. The profile's Assign drill action opens the active library. The existing assignment form preselects the player after checking the current roster and lets the coach review dates, target and recipients before publishing.

Coach Performance shows the next open round from today through the season end in the team timezone. The coach can open that round's entries before selecting entrants. The date-ordered query reads up to 25 round setups per page and checks the candidate's active season and parent event. When the first page has no eligible round, the coach can check later dates. The results card groups pending slots in the loaded comparison by round. It shows the round type, hole count and recent window, and qualifies counts when the comparison has more pages or unreadable records. An open event and round with a played date through today can link to the existing result grid. Confirmed changes invalidate the comparison so the pending count refreshes on return. See ADR-068.

## 4. Identity, membership and privacy

ADR-075 supersedes open requests. Under the team, `invitations/{digest}` contains the standard audit fields, a roster display name and the digest, never the email. Only coaches can create, list or withdraw invitations. A verified holder can get their own invitation and consume it atomically with a pending request matching its name and digest. Rules recompute the digest from the verified token. The additive `inviteId` field on a join request is mandatory when opening, reopening and approving requests. Existing memberships stay valid. Firebase Auth sign-up and team admission are separate.

ADR-074 allows active-season date edits under Settings. Preserve the season ID, name, status and creation audit. Check for calendar overlap, saved activity outside the proposed range and concurrent changes. Warn about unsent drafts. No edits to archived seasons or historical scores.

For the initial team deployment, the owner confirmed school authorization to serve as the first coach (ADR-073). The app still requires a verified account and explicit membership. Project ownership alone grants no app role.

For additional staff, a technical administrator can preapprove an exact address under ADR-079. Only that verified email/password account may read its own approval. The record uses the ADR-075 digest as ID and version-one audit fields. In one transaction consume the approval and create an active Coach membership at the caller's UID with the sponsoring coach as creator and approver, group `unassigned` and server timestamps. Require a provisioned team, a different active sponsor, an approval less than 30 days old and no existing membership, request or roster entry. No client can issue or edit approvals. Wait for the server-confirmed membership before showing coach data. Other applicants continue through ADR-075.

Use Firebase Auth verified email/password, password reset, sign-out, resend cooldown and email verification refresh (`reload` and refresh token). Never store passwords. Email identity in Auth only unless school specifically approves additional storage. Collect display name, UID, team group only; no phone, DOB, address, photos, location, health or private coaching notes in V1. School approves how minors enroll. No anonymous auth. A project admin bootstraps team and first coach using approved console/admin script after verifying identity; no ordinary client can grant coach. Additional coach roles require technical admin. A coach cannot revoke or change another coach via ordinary player-management UI. Do not use client-editable custom claims as authorization; membership document is authoritative. Admin SDK bypasses rules; restrict credentials and scripts.

A verified applicant may get their own invitation, request and membership paths even when no document exists yet or their membership is revoked. For a provisioned team, opening a pending request or resubmitting a cancelled or coach-reset request consumes a matching invitation in the same transaction. A different, active coach can deny or approve a pending request. Approval or reinstatement updates the request, player membership and roster together. Only a coach can reset a denied request, or reset an approved request after revocation, for fresh review. A player may cancel their own pending request. Revocation updates membership status and roster active in one atomic write, with the coach identity and timestamp recorded. Roster remains private to coach and the player who owns their profile. Team documents readable by players contain only fields permitted for that audience. Revocation blocks subsequent server reads when Rules evaluate. Clear memory caches on sign-out or revocation, and recheck membership before any draft upload.

On Team access, a pending revocation keeps the roster entry unchanged. When the transaction succeeds, the coach’s loaded roster shows the affected player as inactive while the normal refresh runs. A failed transaction offers a retry and makes no local change. A late acknowledgement cannot repopulate a cleared roster. Firestore membership continues to control access.

## 5. Canonical data model — version 1

### 5.1 Naming, identifiers, schema evolution

Firestore document IDs are strings, not display names; UID from Auth; random UUID for practice round, generated once locally; official round ID deterministic `o_{eventId}_{eventRoundId}_{playerUid}` using unambiguous ID alphabet/length restriction (IDs generated UUID or base64url-safe and forbid underscore in event IDs; UID may contain underscore but is final segment; enforce lengths and compare exact constructed ID in rules). Alternatively use nested event slots only via an approved ADR; do not implement both. Practice round IDs `p_{uuid}`. IDs do not reveal student names. Team ID stable configured. Local calendar dates `YYYY-MM-DD`; timestamps server-side for audit. `schemaVersion: 1` on persisted root docs; version 1 validators accept only documented fields; incompatible changes use explicit migrations. Fields marked nullable must be persisted null, not omitted or undefined. Document id not duplicated unless needed for verification (playerId, team context in path). All list pagination deterministic `date DESC, documentId DESC`; event same-day sort uses event round sequence, then ID. Document limits checked by emulator, bound maps/lists and text lengths. No unbounded history arrays. Disable indexes for detail/scorecard maps, notes, snapshots, large entries maps if never queried. Keep field naming exact; use shared constants where appropriate.

### 5.2 Collections

```
/users/{uid}                             # private preferences
/teams/{teamId}                          # settings, active season, timezone
/teams/{teamId}/joinRequests/{uid}       # applicant + coach
/teams/{teamId}/members/{uid}            # authorization, own/coach reads
/teams/{teamId}/coachApprovals/{digest}  # administrator-issued, single use
/teams/{teamId}/roster/{uid}             # minimized display profile
/teams/{teamId}/seasons/{seasonId}
/teams/{teamId}/courses/{courseId}
/teams/{teamId}/tees/{teeId}              # team-wide flat, links courseId
/teams/{teamId}/events/{eventId}
/teams/{teamId}/eventRounds/{eventRoundId}
/teams/{teamId}/eventRoundEntries/{eventRoundId} # coach-only expected entries
/teams/{teamId}/tournamentLineups/{eventRoundId} # ADR-076 shared selections
/teams/{teamId}/rounds/{roundId}          # canonical private score + detail
/teams/{teamId}/rounds/{roundId}/corrections/{correctionId}
/teams/{teamId}/drills/{drillId}
/teams/{teamId}/drillVersions/{versionId}
/teams/{teamId}/assignments/{assignmentId}
/teams/{teamId}/assignmentMembers/{assignmentMemberId}
/teams/{teamId}/practiceAssignmentState/preparation # coach-only unfinished release
/teams/{teamId}/practiceAssignmentState/release     # last visible release number
/teams/{teamId}/drillResults/{resultId}
/teams/{teamId}/rankingPolicies/{policyId} # immutable version definitions
/teams/{teamId}/rankingPublications/{publicationId} # coach-only metadata
/teams/{teamId}/rankingPublications/{publicationId}/build/manifest
/teams/{teamId}/rankingPublications/{publicationId}/teamChunks/{chunkId}
/teams/{teamId}/rankingPublications/{publicationId}/teamParts/{partId}
/teams/{teamId}/rankingPublications/{publicationId}/audiences/{audienceId}
/teams/{teamId}/rankingState/{seasonId}    # active publication pointer
```

All team collections require team-scoped authorization; no global player data queries. Flat `tees` simplifies lookup; queries filter courseId and active. No additional stats/summary collections initially; compute from canonical rounds. Add only if profiling shows a real quota bottleneck; never make derived data a second source of truth.

### 5.3 Supporting document field contracts

All docs have `schemaVersion:1`; unless otherwise stated audit metadata `createdAt` and `updatedAt` server timestamps, `createdBy` when user-created. Validate exact keys, types, status values, size bounds, ownership and immutable identity. Max 80 chars display names, 120 course/event/drill names, 1,000 instructions, 500 optional notes. Trim on write, no markup HTML rendering.

| Document | Fields besides audit/schema | Rules/invariants |
|---|---|---|
| user | displayName, preferences:{defaultRoundType, defaultLength} | Own read/write allowlist; no role/team status fields |
| team | name, timezone, activeSeasonId nullable, rankingVisibility:`coachOnly|team|ownOnly`, activePolicyId nullable | Coach read/write settings allowlist; ordinary players only read safe team fields; keep admin contact separate |
| joinRequest | uid, displayName, status:`pending|approved|denied|cancelled|reset`, decidedBy nullable, decidedAt nullable | Verified own creation and cancellation; coach decides and resets; owner resubmits only from cancelled/reset; no role field |
| member | uid, role:`player|coach`, status:`active|revoked`, group:`varsity|jv|unassigned`, joinedAt, approvedBy, revokedAt nullable, revokedBy nullable | Coach creates or reinstates a different player's membership only; no ordinary creation or promotion of coach |
| roster | uid, displayName, group, active | Coach owned; paired updates with membership; minimized fields |
| season | name, startsOn, endsOn, status:`active|archived` | Non-overlapping by policy; coach checks date; old seasons retained; active pointer changed with transaction |
| course | name, active | Coach owned; archived instead of delete if referenced |
| tee | courseId, label, ratingCategory, segments map, active, version | Coach owned; exact segment par/order/rating, historical copies in rounds |
| event | seasonId, name, type:`tournament|qualifier`, format:`individualStrokePlay`, status:`open|closed|cancelled` | Coach owned, no unsupported formats in ranking |
| eventRound | eventId, seasonId, sequence, playedOn, courseSnapshot, setupLockedAt nullable, status:`open|closed|cancelled` | Coach owned; lock default setup before slot creation and audit scoring corrections on the affected slots |
| eventRoundEntries | expectedPlayerIds (unique, bounded), confirmedAt, confirmedBy | Coach-only, actual expected entries verified separately from created slots; no score fields |
| tournamentLineups | schemaVersion 1, playerIds, displayNames, updatedAt | One ordered list of 1–60 unique IDs paired by position with roster names. Current-season tournament only. A coach can publish, replace or withdraw before lock. Locked IDs must match official entries. |

ADR-076 supersedes the previous upcoming card and coach-only calendar list restriction for current-season tournaments. Active verified members may list tournament metadata for the active season and bounded rounds of those events, then get individual posted lineups. Never list rosters or private entries for teammates. Home prioritizes the earliest open tournament round on or after the team date with the player's ID. Show today or calendar days remaining. Retain access to the player's own assigned scorecards. The Schedule page includes unassigned, past, cancelled and multi-round tournaments. Never infer a selection from a display name, a cancelled round or a missing document. Mark incomplete data and suppress uncertain countdowns. Do not persist the schedule.
| correction | roundId, resultRevision, oldResult, newResult, oldSnapshot nullable, newSnapshot nullable, oldPlayedOn, newPlayedOn, reason, correctedBy, correctedAt | Coach creates only, immutable; snapshot pair present for tee/setup corrections; date fields capture the before and after values; linked atomically to official correction |

Season date range inclusive; archived seasons read-only to players except explicitly permitted detail correction policy (default no new submissions; coach may make audited corrections). Coach may backdate within configured season; reject future completed dates in UI, enforce what rules can safely validate; no UTC-midnight off-by-one. Round stores `groupAtPlay` optionally copied from roster by coach for historical group filtering; if null, do not infer historical group from current roster. For V1 ranking group filter default team-wide and current group labeled as such if used; do not silently rewrite historical group.

In Coach Settings, review the previous season and the proposed date range before starting a new season. The transaction creates the next season, archives the prior season, changes the active season and clears both ranking pointers. An already provisioned later season can still be started from ranking settings. Historical rounds stay available through authorized reads and exports. See ADR-061.

### 5.4 Course and played segment

A played segment is not merely `holesPlayed=9`. A tee has segments `full18`, `front9`, `back9`, or another stable custom segment key when actually played. Segment fields: `holeNumbers` ordered unique actual numbers 1–18; `pars` map keyed h01..h18 with exactly those numbers; `length:9|18`; `parTotal`; `courseRatingTenths:int|null`; `slopeRating:int|null`; `ratingCategory:string|null`; `ratingSourceLabel:string|null`. For a custom practice course, rating/par may be unknown; require a known per-hole par for detailed recording, otherwise quick score allowed with `pars:null` and `parTotal:null`. When pars are known, persist the complete keyed map and its sum. Official course/tee/segment is a coach-created snapshot (rating may still be missing). Use USGA/course scorecard verified source where permitted, never assume tee color determines category or ratings. Store rating in integer tenths for stable numeric input. Slope valid 55–155; rating must be finite positive, practical bounds validated per segment; null pair allowed, one missing yields no normalization. Do not double 9-hole ratings. Snapshot includes `courseId`, `teeId`, `teeVersion`, `courseName`, `teeLabel`, `segmentKey`, `holeNumbers`, `pars`, `length`, `parTotal`, `courseRatingTenths`, `slopeRating`, `ratingCategory`, `ratingSourceLabel`; custom practice IDs/version null. Historical snapshot independent of template edits. No commercial course database/API.

M2 supports one to six segments per tee. Standard segments use their actual hole numbers in order. Pars are bounded from 2 through 7. An entered course rating is bounded from 20 through 80 tenths per played hole. The coach can archive and restore a course or tee, and tee edits advance its version. See ADR-024 for validation and migration details.

### 5.5 Canonical round type (TypeScript-like contract)

This is a storage contract, not copy-paste compiled code. Define Zod schema with discriminated unions and invariant refinements, and domain model with id derived from path. Store practice and official rounds together to simplify filters and avoid duplicate results.

```ts
 type RoundKind = 'practice' | 'tournament' | 'qualifier';
 type Outcome = 'pending' | 'completed' | 'dns' | 'wd' | 'dq' | 'cancelled';
 type Fairway = 'hit' | 'miss' | 'na' | 'unknown';
 type HoleKey = 'h01' | 'h02' | /* ... explicit all through h18 */ 'h18';
 type HoleDetail = {
   strokes: number;             // positive integer; includes penalties
   putts: number | null;        // 0 is legitimate (hole-out)
   fairway: Fairway;
   gir: boolean | null;
   penaltyStrokes: number | null;
 };
 type QuickCounts = {
   firHits: number | null; firOpportunities: number | null;
   girHits: number | null; girRecordedHoles: number | null;
   putts: number | null; puttingRecordedHoles: number | null;
   threePuttHoles: number | null; threePuttRecordedHoles: number | null;
   scrambleSuccesses: number | null; scrambleOpportunities: number | null;
   penalties: number | null; penaltyRecordedHoles: number | null;
 };
 type RoundDetail =
   | { mode: 'none' }
   | { mode: 'quick'; reportedGross: number; counts: QuickCounts }
   | { mode: 'detailed'; reportedGross: number; holes: Partial<Record<HoleKey,HoleDetail>> };
 type RoundResult = {
   outcome: Outcome;
   grossScore: number | null;
   confirmedAt: Timestamp | null;
   confirmedBy: string | null;
   source: 'player' | 'coach' | 'csv' | 'api';
   externalKey: string | null;  // provider identity only; not a secret
 };
 type RoundDoc = {
   schemaVersion: 1;
   recordState: 'active';
   playerId: string;
   seasonId: string;
   kind: RoundKind;
   playedOn: string;
   eventId: string | null;
   eventRoundId: string | null;
   eventSequence: number | null;
   groupAtPlay: 'varsity'|'jv'|'unassigned'|null;
   courseSnapshot: CourseSnapshot;
   result: RoundResult;
   resultRevision: number;
   detail: RoundDetail;
   detailRevision: number;
   detailUpdatedAt: Timestamp | null;
   detailUpdatedBy: string | null;
   resultUpdatedAt: Timestamp;
   lastCorrectionId: string | null;
   createdAt: Timestamp;
   createdBy: string;
   updatedAt: Timestamp;
 };
```

No derived percentages, normalized scores, player rank, aggregateStats or arbitrary notes in canonical doc. Derive from data at runtime. Store full completed practice round on submission, not partially entered holes remotely. Partial draft is local. Detailed map keys correspond exactly to segment hole numbers on submission; quick mode `reportedGross` and count pairs; mode none allowed on coach slot/result and score-only practice if intentionally supported (prefer quick counts all null for a player score). No duplicate raw score rows. For official round, `detail.reportedGross` is explicitly supplemental claim, never ranking authority. Result gross can differ until corrected. Show mismatch in UI and exclude mismatched optional detail from trusted official technical metrics; keep official gross in scoring stats. For pending official result, player can submit detail, show it as pending, exclude from default official performance/rank. For outcome DNS/WD/DQ/cancelled, gross null in V1; no rank, no completed round stats; keep detail for review but exclude. Do not represent disqualification as a numerical score. For canceled event or event round, ranking eligibility excludes regardless of result; surface coach reconciliation. Practice: `kind=practice`, event fields null, result outcome completed, source player, confirmedAt/By null, grossScore equals detail.reportedGross if detail present; practice edits update result and detail revisions atomically; no coach verification or ranking. Coach can view practice, not silently change player's submitted practice score (request player correction). A player may remove their own practice round in the active season using an online, revision-checked transaction and explicit confirmation. Replace it at the same ID with a terminal record containing only schemaVersion, recordState:'deleted', kind:'practice', playerId, seasonId, and deletedAt. Hide markers from normal queries and calculations. Retain markers while the season accepts writes, then purge under the approved retention policy. Official rounds never player-deletable. Details on archived rounds read-only to player by default.

### 5.6 Authoritative official workflow

Coach creates each event and event round, confirms the expected entries in the coach-only entry document, and locks the default played date, tee snapshot, sequence and identity before slot creation. Include DNS entries as the coach's policy specifies. Compare expected entries with created deterministic slots and show missing slots separately from pending outcomes. Slot creation uses the locked setup or a coach-approved alternate tee snapshot. Player sees their own pending slot and may add detail post-round. Coach confirms each sourced official outcome without relying on the player's claim. Record confirmation time and coach identity for each confirmed outcome, with gross score only for completed rounds. When a confirmed result or scoring setup changes, require an immutable correction record with the reason, matching result revision and before/after values in the same transaction. The audited round snapshot and date are authoritative for that slot. A correction preserves player detail and re-evaluates mismatch. Close or publish only with complete entries/results or a coach acknowledgment of outstanding items. A cancelled event is excluded until reopened and reviewed. Source csv/api is reserved for a later authorized importer.

Event setup uses separate event and round IDs. Within an event, display rounds by sequence and use the round ID to break ties. Coaches can schedule a future date within the active season. Event type and season are fixed after creation. An unlocked open round can retain its saved tee snapshot during a date or sequence change. Selecting a new setup requires an active course and an exact match to the current tee version and segment. See ADR-026.

In M4.02 the coach confirms one to 60 expected entrants and locks the setup together. The confirmed list is coach-only and immutable in this slice. The grid creates missing slots with the locked tee and leaves existing records intact. Report missing slots and pending results separately. Review late entrant changes and DNS handling with the coach before the pilot. See ADR-027.

After Firestore acknowledges an entrant confirmation, load the locked round and entrant list together from the server. If this read fails, show that the confirmation succeeded and allow the coach to retry loading the saved setup. See ADR-051.

The assigned-round list is owner-scoped within the current season. The player can attach a scorecard after play while the season is active and the slot is pending or completed. A closed event still allows supplemental details for eligible rounds. A cancelled event or round blocks changes. The player editor uses the existing draft key and foreground sync. It checks the slot and both revisions on submission. When only the coach result changed, the player can reopen the existing draft to review the new result with the same played setup. Read the assigned slot, event and round together from the server when opening the scorecard. During a refresh of an empty card, show the opening state until the saved scorecard is loaded. See ADR-028 and ADR-054.

The coach results grid reviews first confirmations as a group and records each outcome independently. The player's card can be seen alongside an empty result field. It stays supplemental after confirmation. Pending slots begin at result revision zero and first confirmation advances to revision one with the coach and server timestamp. Only a completed outcome carries a gross score. See ADR-029.

After the confirmation attempts finish, report the acknowledged count and load the attempted score slots by their canonical IDs. If the load fails, the coach can retry loading the saved slots. See ADR-054.

After confirmation, a coach corrects the individual slot with a reason and an audit record. A date or tee change preserves the event round’s default setup. If an existing player card no longer fits the corrected setup, its detail is excluded. An eligible player can start a fresh card using the new setup when the previous detail revision is known. See ADR-030.

Show **Correction saved** as soon as Firestore acknowledges the transaction. Read the current slot and the immutable correction for the accepted revision together. Use the verified score in the grid and the matching audit entry in history. If another coach has already made a later correction, keep the latest score. Until the read succeeds, withhold the old score and the next edit action. A retry reads the saved records without resubmitting the change. See [ADR-070](DECISIONS.md#coach-correction-acknowledgement).

### 5.7 Detailed and quick validation

- Strokes integer ≥1, defensive upper bound (proposed 100 per hole, 500 per round; coach exception requires explicit supported policy, never silently cap score). Hole strokes include penalty strokes; never add penalties again. Putts integer 0..strokes or null; penalties integer 0..strokes-1 or null; if both known sum ≤strokes. Hole-in-one/holed chip can be 0 putts. GIR explicit (do not infer from strokes-putts: penalty strokes and non-putter shots can complicate interpretation); UI help states ball on putting green in ≤par-2 strokes. FIR N/A on par 3, hit/miss/unknown otherwise; no false auto-filled success. Par from snapshot; for custom detailed practice provide pars at setup.
- All submitted detailed holes present, keys unique and exactly match played segment, sum of strokes equals reportedGross; no empty hole object. Fixed max 18 keys and explicit rules validation helper per present slot (see security); verify bounds via emulator. Optional stats default null/unknown, not 2 putts/zero penalties; player can explicitly confirm defaults if UI offers shortcuts.
- Quick count pairs: both numerator and denominator present or both null; denominators within 0..length, FIR opportunities ≤ known non-par3 count (if unknown ≤length and label self-reported), numerator 0..denominator; 0 opportunities legitimate but ratio unavailable. Putts sum can exceed hole count; if coverage 0 sum must be 0, otherwise within reportedGross; three-putt counts ≤ recorded holes, coverage not greater than putting coverage if both recorded; scramble opportunities ≤ known missed GIR when both full relevant coverage (otherwise avoid implying overlap), successes ≤ attempts. Penalty totals ≤ reportedGross, coverage bounded; quick input defaults to full coverage only when user explicitly states whole-round stat. No fake detailed derived distributions for quick rounds; scoring distribution only known holes. All fields explicit null for unrecorded. Coach or player sees invalid records instead of silently coercing.
- Client Zod catches full mathematical consistency. Rules independently protect authorization, immutable fields, basic shape/types/bounds; implement fixed key validation and essential practice gross equality, not assume array loop support. Official result/ranking trust does not depend on player data validation. For malformed legacy or bypassed supplemental data, adapter validates the authoritative official fields independently and reports malformed supplemental detail separately. A valid confirmed total remains eligible for scoring and ranking. Quarantine invalid supplemental data from technical metrics and offer a repair path. Do not claim client validation guarantees truth.

For an 18-hole practice card, Rules check that the hole keys agree with the snapshot par keys and each hole has the five allowed fields. The domain validator checks types, bounds and relationships inside each hole, the mapping to the ordered segment and the score sum. Template validation checks segment counts and map sizes in Rules and complete par and rating consistency in the domain. The emulator suite exercises both full payloads and quarantine on reads.

In the app and local drafts, both quick and detailed scorecards can carry an optional `shortGame` map keyed by played hole. Each present entry has nullable `upAndDown` (boolean), `proximityFeet` (whole feet, 0–999), and `strokesInside160` (whole strokes, 1–100). At least one value must be recorded to keep the entry. The app checks that measured strokes fit the round total and any detailed score for that hole. Older cards can omit the field. The observations travel with the scorecard through local drafts, revision checks, JSON exports and restore. See ADR-063.

Firestore stores `detail.shortGame` as a canonical JSON string with one slot per hole in `courseSnapshot.holeNumbers` order. A slot is `null` or `[upAndDown, proximityFeet, strokesInside160]`. The repository decodes it to named fields keyed by hole for validation and use. The portable season package carries the Firestore representation. Rules check the wire shape and ranges, and domain validation checks arithmetic across the round.

### 5.8 Revision and sync model

Practice updates transactionally read canonical doc from server, compare base result/detail revisions (both), write both revisions incremented exactly once, stable ID. Official player detail updates compare `detailRevision` only; only `detail`, `detailRevision`, `detailUpdatedBy/At`, `updatedAt` may change, preserving current official result. Coach official result updates compare `resultRevision` only, preserving detail. Concurrent updates touching different fields may retry Firestore transaction and succeed; same-field edits conflict and require explicit reload/reapply. A player cannot modify `resultRevision`, source, gross, date, course, event, status or verification of official slot. Use server timestamps; transactions online only. Never queue Firestore blind offline writes for conflicts. Store `operationId` locally for retry reconciliation or compare exact expected payload and revision on ambiguous response; if server already has the identical desired version, mark synced, otherwise conflict. See offline protocol in section 10. No silent last-write-wins.

## 6. Golf analytics contract

### 6.1 Selection and data quality

All calculations operate on validated records and explicit filter criteria: team, player(s), season, round kind, segment length, date window, and trust level. Default home/coach view: current-season coach-confirmed completed tournament 18-hole individual stroke-play rounds; practice and qualifier options separately selectable. Do not mix 9/18 raw scores or official/practice by default. For player personal stats practice is legitimate self-reported data and labeled accordingly. Pending official claims may appear as pending entries, not in confirmed official scoring averages. Include only completed, noncancelled rounds; unknowns never become zero. `confirmedAt` and `confirmedBy` nonnull, source coach/csv/api, result outcome completed required for official trust. Coach result confirmation validates score, identity, snapshot and event state, not every optional player's claim; technical metrics labeled self-reported even when score confirmed. Details matching confirmed score are eligible for technical metrics after schema validation; exclude unmatched details with a count. Dashboard presents count of completed rounds and per-metric coverage. No fabricated aggregates for imported score-only rows.

Define a reusable `Metric` return shape `{ value: number|null, numerator:number|null, denominator:number|null, eligibleCount:number, coverageCount:number, unit:string }` or a typed variant for averages. Keep UI formatting separate. Ratio aggregation uses total numerator / total known opportunity denominator across selected rounds, not average of percentages. Coverage count is known holes or rounds as appropriate; eligible count includes relevant opportunities, when determinable. For quick aggregate with unknown overlap do not invent a precise combined measure. Exclude data outside filters consistently in both charts and cards.

The current-season stats and coach performance screens default to 18-hole tournament scores. They offer separate Tournament, Qualifier and Practice views. An official score is eligible only after the event and event round metadata are both verified. The views explain omitted pending results, incomplete outcomes, cancellations, unreadable records and incompatible scorecards. Coach-confirmed totals stay eligible when optional detail is excluded. See ADR-031.

### 6.2 Metric definitions and edge cases

| Metric | Calculation | Display / eligibility |
|---|---|---|
| Scoring average | Sum grossScore / completed rounds | Separate 9 and 18; show n; one decimal |
| Average score to par | Sum (gross - segment par) / known-par rounds | Missing par excluded, sign displayed |
| Best round | Minimum gross among comparable length | Date/course, ties allowed; not cross-length |
| Normalized score | 113 / slope × (gross − courseRatingTenths/10) | Only complete 18-hole stroke play with valid rating; internal metric, not official handicap |
| FIR | Σ confirmed fairways hit / Σ known fairway opportunities ×100 | Par 3 N/A; unknown excluded; sample coverage |
| GIR | Σ greens hit / Σ holes with known GIR ×100 | Unknown excluded |
| Putts per round | Sum full-coverage putts / number of rounds with full putting coverage | Separate length; partial totals not represented as full-round average |
| Three-putt rate | Σ holes with putts≥3 / Σ holes known for 3-putts ×100 | Quick numerator + explicit coverage allowed; per-18 display = rate×18/100, labeled estimate |
| Scrambling | Σ known missed GIR holes with strokes≤par / Σ known missed GIR holes ×100 | Par or better after miss; 0 opportunities gives null |
| Up-and-downs | Holes finished in two strokes or fewer from a recorded recovery opportunity / recorded opportunities ×100 | Count from the first recovery shot around the green regardless of the hole’s score against par |
| Proximity from 100 yards and in | Sum recorded feet remaining after the first qualifying approach / recorded approaches | Zero is a holed shot. Display average feet with the shot count |
| Three or better from 160 yards and in | Recorded holes finished in at most three strokes from the first qualifying shot / recorded chances ×100 | Include the qualifying shot and penalties afterward. Show both counts |
| Penalty strokes per round | Sum fully recorded penalty strokes / full-coverage rounds | Partial data excluded from per-round average; show rate per known hole optionally |
| Birdies or better, pars, bogeys, doubles+ | Count detailed holes by strokes-par: ≤−1, 0, +1, ≥+2 | Scoring distribution based only on known detailed hole scores; categories exhaustive |
| Par-type scoring | Mean strokes-par for holes of par 3/4/5/etc. | Only detailed known par; defer if not useful |
| Improvement | Earlier mean minus recent mean | Nonoverlapping periods, same length and selection; positive better |
| Consistency | Population standard deviation of selected normalized scores | At least 8 eligible rounds suggested; lower variation not synonymous with better skill |
| Drill success | Σ successes / Σ attempts or session result depending on drill metric | Compare identical drill version/protocol; show sample |

Round count and metric coverage are separate. A zero penalty count is data; null is missing. If all GIR unknown, result null. If player hits eight greens of 12 known holes, GIR is 66.7%, not 44.4% across 18. FIR 2/4 plus 9/10 = 11/14 = 78.57%, not 70%. Normalized 76, rating 73.5, slope 138 = 2.0471...; 74, rating 70.0, slope 115 = 3.9304...; lower is better. USGA official calculation uses adjusted gross and PCC; ours does not. Do not calculate Handicap Index or call this an official Score Differential. Never double nine-hole raw scores or pretend equivalent official handicap performance.

### 6.3 Trends and comparisons

Sort rounds ascending playedOn, eventSequence if present, then deterministic document ID. Use last five completed rounds moving mean; first four positions show growing-window means only if labeled, otherwise no moving mean until five. Recent/previous improvement default last five vs immediately preceding five, same type and length and metric, require five each; no overlap. Season-long chart shows points for actual rounds (or monthly aggregates with n); don't interpolate gaps or treat unplayed months as zero. Team view default equal-player-weighted average of player averages among those with valid data, labeled n players; optional round-weighted average labeled separately. Team trends may change due to roster composition: display participant counts, no causal claim. For coach stat comparisons show numerator/denominator or coverage on hover/tap and support sorting with null last. For team avg GIR/FIR default equal-player-weighted average of each valid player's ratios, distinguish from pooled team opportunities if added. Do not compare raw 9-hole and 18-hole scores in charts. Use accessible chart color and labels; table fallback.

Player stats and coach player profiles offer the full active season or the last 30 or 90 calendar days. Recent periods include today in the team's timezone and stay within the selected season. The same selection drives score summaries, trends, distribution and game stats. Chart points follow round order, with dates and values available in the table. The rolling average first appears on the fifth completed round in the view. Show how many holes contributed to distribution and how many opportunities or completed rounds contributed to game stats. A total-only round contributes to scoring and leaves hole-level measures unknown.

The coach performance page applies the same round and period filters to team averages and player comparisons. Each team average uses one value per active player with sufficient data for that measure and shows the number of contributing players. The player table can sort by scoring average, fairways hit or greens in regulation in either direction and puts missing values last. The two technical comparisons show hits and recorded opportunities from player scorecards. Opening a player starts their profile with the same filters.

Short-game summaries and round trends use those same filters and qualified scorecards. Players can record the measures on individual holes without entering a full hole-by-hole score. Unrecorded opportunities are omitted from the denominators. Coaches can compare the three measures with their sample sizes from the existing player table. The measures do not affect ranking publication.

### 6.4 Practice suggestions (optional pilot after core)

Any suggested focus must be explainable from the player's results. Avoid diagnoses and medical advice. Proposed thresholds coach reviews: ≥54 holes of putting coverage and >2 estimated three-putts per 18 → consider lag putting; low FIR with adequate coverage → driving accuracy review; low GIR → investigate approach and tee-shot position; low scrambling → short-game review; high penalty rate → course management. Do not infer swing mechanics, causation, or prescribe a drill solely from a low metric. Suggest at most 1–2 focus areas, label data sample and threshold, let coach override. Suppress if insufficient data or active relevant assignment. Do not create fake normalized 0–100 skill scores. Practice effectiveness compare subsequent performance descriptively, not claim causal improvement.

## 7. Ranking system — authoritative publication

### 7.1 Policy schema

Immutable `rankingPolicies/{policyId}`: `schemaVersion`, `version` positive int, `seasonId`, `name`, `eligibleKinds` (subset tournament/qualifier, nonempty), `length:18`, `metric:'normalizedMean'|'grossMean'`, `windowSize` default 10 range 5–30, `minimumRounds` default 5, range 1 through windowSize, `tieDecimals:1`, `groupMode:'team'|'currentGroup'`, `createdBy`, `createdAt`. Proposed normalized metric; coach may choose raw score only with explicit disclosure of course bias. A policy change creates new ID/version; never mutate past policy. Practice rounds never qualify. Nine-hole ranking separate future ADR. MVP one overall leaderboard; improvement/consistency optional after feedback, never create ranks for every golf metric. Coach remains final lineup decision maker.

### 7.2 Algorithm (pure deterministic function)

Inputs: validated roster/member status, selected season, policy, valid event/event-round statuses, canonical rounds, explicit as-of timestamp. First restrict to active approved player cohort and season; require official kind, confirmed completed individual stroke play, correct 18 holes, event not cancelled, nonnull gross, unique deterministic slot. Filter metric validity; report eligible/invalid/missing ratings and pending event result counts separately. Sort eligible rounds descending playedOn, eventSequence, ID; select most recent up to windowSize (most recent eligible, not best scores). Provisional if fewer than minimum valid rounds; include provisional own status where permitted but no rank. Average using full precision; quantize mean once to integer tenths via explicit rounding (half away from zero, tests for negative and ties; avoid arbitrary float drift using decimal helper or documented epsilon); ranking order ascending quantized value; equal values share rank (competition style 1,2,2,4). Stable secondary presentation by normalized display name then UID, never changes tied rank. Raw average for selected rounds may be displayed only if audience approves. Include rounds used count and policy explanation. If active roster changes, board is stale until republished; revoked users cannot read board remotely, but old display names may remain until coach republishes; policy revocation/privacy handling below.

Example: 3 players with display metrics 1.2, 1.2, 2.0 get ranks 1,1,3. Four qualifying rounds at a min of five = provisional. A low practice round doesn't alter rank. A DQ does not become zero. Unknown rating excludes normalized ranking but not raw confirmed scoring history. Coach preview shows why each exclusion happened; no invisible selection bias. Make official roster coverage visible to deter selective submission; rankings are incomplete if known event slots have pending results. Coach must acknowledge any unresolved results before publishing, with status label. Do not require entering all practice rounds for rankings.

The calculation uses exact integer fractions for the gross and normalized mean, then rounds once to integer tenths. Repeated slot IDs are excluded and counted once. The cutoff bounds confirmation and correction times in the supplied source records. The supplied event and roster records describe the preview snapshot. See ADR-033.

### 7.3 Privacy-safe publication design

An authorized coach browser fetches server-confirmed canonical data, computes the preview and stages its audience documents privately. One transaction creates the immutable policy and publication, advances the season pointer and records the active policy on the team. The client uses the same publication ID to reconcile a retry. The coach is trusted to apply the approved ranking formula. Rules enforce authorization, audience shape and readiness. Ordinary players only read permitted published snapshots.

`rankingPublications/{pubId}` (coach only): seasonId, policyId, policyVersion, rankingType `'overall'`, cohort description, visibility `'coachOnly'|'team'|'ownOnly'`, computedAt, publishedAt, publishedBy, eligibleCount, provisionalCount, pendingSlotCount, exclusionCounts, acknowledgedIncomplete boolean, sourceFingerprint (deterministic hash of ordered relevant record IDs/revisions and roster/policy settings for stale detection), sourceCutoffLabel, schemaVersion. The policy ID and publication ID match. The snapshot holds up to 60 player entries and excludes source scorecards.

`rankingPublications/{pubId}/audiences/{audienceId}` holds `audienceType:'coach'|'team'|'player'`, `playerId:null|uid`, `seasonId`, `policyId`, `computedAt`, `entries` and `schemaVersion`. Each entry has `playerId`, `displayName`, `rank|null`, `provisional`, `eligibleRounds`, `roundsUsed`, `metricTenths|null` and `group|null`. The eligible count includes all rounds that meet the policy filters. The used count applies the policy window. Team visibility creates the `team` audience. Own-only creates one `p_{uid}` audience with exactly one entry. Coach-only creates the private `coach` audience. Group audiences require a future permission design. Coach-only is the default pending explicit school visibility approval.

The version 2 coach-only manifest fixes `seasonId`, `policyId`, `visibility`, `sourceFingerprint`, `playerIds`, `cursor`, `computedAt`, `createdBy`, `createdAt`, `teamUpdatedAt` and `schemaVersion`. Activation requires the same team audit time as staging. Own-only staging creates each audience and advances the cursor in the same write. Rules require the next planned player and a complete cursor for activation. Coach-only and team staging validate up to four entries in each chunk. Five chunks form each of three parts. Rules verify that the audience equals the three parts in order. Each part and chunk holds `entries` and `schemaVersion`. The build records remain coach-only. See ADR-035 and ADR-037.

`rankingState/{seasonId}` version 2 holds `activePublicationId|null`, `policyId|null`, `publishedAt|null`, `sharing|null` and `schemaVersion`. A shared snapshot includes `sharing.visibility`, `sharing.computedAt` and a `sharing.policy` projection with `metric`, `eligibleKinds`, `windowSize` and `minimumRounds`. Rules check the projection against the new publication and policy. Coach-only pointers use `sharing:null`. The coach reader accepts version 1 for existing emulator snapshots. Sharing a dated ranking in the player workspace requires a version 2 publication. See ADR-036.

Rules require active membership for pointer reads; audiences readable only when publication is active pointer for its season AND current team visibility permits that audience AND player ownership for own-only. Coach can see historical publications for audit. Ordinary players cannot list publication metadata or archived audiences. Changing privacy setting must atomically clear active pointer (or republish allowed audience) so obsolete wider board is immediately inaccessible to future server reads. On membership revocation or sensitive display-name removal, clear active pointer for affected published seasons or republish redacted board according to school policy; do not claim already seen data can be revoked. Player publication access is limited to the active season. Historical official personal rounds remain available where approved. Coach publication writes use create-only docs, validated pointer referencing new publication and matching season/policy, `getAfter` checks as appropriate; max batch size/Rules access limits must be tested. Use server timestamp and online-only publication. On stale source after preview, refetch/check revisions and show changed data; atomic snapshot pointer means readers never see half-published boards, not that every source read is globally transaction-isolated. State exact as-of and last-updated, do not auto-refresh from a player.

The **My team** ranking summary and the protected **Team** screen read the current pointer and one permitted audience from the server. The home summary shows the player's rank or provisional progress and the computation time. **Team** includes the scoring criteria and publication time. Team visibility adds a team standings disclosure there. Both summaries mark the rank as tied when another entry in the visible team snapshot shares that place. A newly active player without an entry can still see the shared snapshot date. Coach-only, unpublished and unavailable states show a status in place of scores. All ranking reads stay in memory and the player cannot recompute standings.

### 7.4 Coach UX and stale handling

Coach views preview with sorting, eligibility, excluded counts, pending slots, selected policy, visibility. Confirm publish; disabled offline. After official score correction, event cancellation, roster change or policy change, prompt coach to recompute; display last published time. Do not silently pretend previous board is current. Coach UI compares source fingerprint to live records when opened. Players see only snapshot and timestamp, no speculative live rank. If current season changes, old board remains coach archive; new board starts unpublished. Clear pointers on privacy changes. Test repeated publish, incomplete batch, malformed audience, direct player write, cross-player read, historical access and tie behavior.

The coach preview reads every source page and requires a valid active season on both sides of the read. It shows the proposed audience without changing team settings. The coverage check reports missing slots, pending scores, incomplete entrant setup and unrated rounds. Acknowledgment applies to that preview and its fingerprint. Checking for changes refreshes the fingerprint from server reads and requires a new preview when the inputs change. See ADR-034.

The coach reviews the intended audience before confirming publication. The client checks the preview against fresh source reads before and after staging. A changed fingerprint or active policy requires a new preview. Shared publication requires the matching team setting. The coach sees the last acknowledged publication time and audience after reload. The release time comes from the server and the as-of time identifies the source snapshot.

Opening the coach ranking workspace checks the active snapshot against current scoring records. The page shows whether the source still matches, needs review, or is unavailable. Changing visibility and withdrawing a snapshot clear the active pointer in the same transaction as the team audit update. Revoking membership clears the pointer in the same write as the member and roster change. When the coach starts a new or already provisioned season, the rollover clears both pointers atomically. These transitions preserve immutable coach history. See ADR-037 and ADR-061.

After a sharing or season change, reload the team and active season along with the active publication. Show that the publication is being checked until these reads finish. See ADR-055.

The player ranking checks the active snapshot and audience on entry and when the page refreshes on return to the foreground or reconnect. While the check is pending, show the checking or reconnect status in place of the previous standings. The player view reads the active pointer and its authorized audience together in a read-only transaction on demand. A denied read gets one fresh check for a concurrent publication change. See ADR-050 and ADR-052.

## 8. Practice and drills — versioned protocol

### 8.1 Data design

`drills/{drillId}` root: title, category (`putting|shortGame|approach|driving|courseManagement|other`), active, currentVersionId, audit, schema. `drillVersions/{versionId}` immutable: drillId, versionNumber, title, category, instructions, measurementType (`successCount|strokeCount` in V1), attemptsRequired nullable int, targetSuccesses nullable int, targetStrokes nullable int, estimatedMinutes nullable int, setup/protocol text, createdAt/By, schema. Success drill protocol fixes attempts and target criteria; e.g., 20 attempts at 3 feet, target 18; compare only same version. StrokeCount defines same challenge and lower better; no arbitrary unit changes. Edits create new version; existing assignments reference exact version. Archive rather than delete referenced drill. No embedded images/videos initially. Seed six coach-reviewed suggestions: short putt, lag ladder, up-and-down, wedge distance, driving corridor, approach target. Instructions must specify setup, attempt count, scoring and success condition; actual targets coach-adjusted.

A coach creates a protocol and its current pointer in one transaction. A revision adds the next numbered protocol and moves the pointer. Rules match the title, category, drill ID and version number in the two writes. The library reader checks each persisted version's shape. Active players can read active drill roots and their current versions. Previous and archived versions remain available to coaches. A player with a released assignment link can read the exact assigned protocol through that assignment. Local seed protocols are fictional and repeat seeding preserves revisions. See ADR-038 and ADR-039.

The coach's Practice area shows the drill directory, current protocol and version history. A revision starts with the current instructions and saves only when at least one field changes. Archiving requires confirmation against the version reviewed. The archive removes the drill from the active library and preserves its protocols for coach review. A retry after an ambiguous version save can acknowledge its immutable record even after a newer version becomes current.

`assignments/{assignmentId}`: seasonId, drillId, versionId, title, requiredSessions 1–50, targetSuccesses or targetStrokes nullable consistent with measurement, startsOn, dueOn nullable, status `active|closed|cancelled`, releaseNumber, protocol, audit and schema. The stored protocol matches the immutable version at publication. Assignment dates stay within the active season. `assignmentMembers/{assignmentId}_{uid}`: assignmentId, playerId, seasonId, versionId, assignedAt, status `active|cancelled`, releaseNumber and schema. The coach freezes the selected roster for publication. New players join only when explicitly selected for a new assignment.

The coach can prepare one unpublished assignment at a time and resume or discard it. Server transactions prepare up to three recipient links at a time against active player memberships. The final transaction publishes the assignment and all prepared links together from the player's perspective. It creates the assignment, advances the team release number and removes the preparation. The Rules check the current season, team audit time and selected drill version against the effective state of that transaction. Discard removes only unreleased links. See ADR-039.

The player query constrains `playerId` and `releaseNumber <= published releaseNumber` and is paged by season. A player opening an assignment by ID needs the matching released link. The readable assignment carries its exact protocol, with recipient IDs confined to separately authorized links. In the active season the coach can close or cancel an active assignment or cancel a player's link to it. These changes preserve read access to the published history for the authorized player.

`drillResults/{resultId}` uses a stable UUID. An active result stores playerId, seasonId, drillId, versionId, the version's drillTitle, nullable assignmentId, performedOn local date, measurement type, nullable attempts/successes/strokes, nullable notes (500 characters), revision, recordState, audit and schema. Only an active player can write their own result. Coaches can read results. Rules check the immutable version, exact fixed attempt count, success count between zero and attempts, or positive total strokes. Fields for the other measurement stay null.

Players open their released assignments and the active library from Practice. Session entry is online and defaults to the current team date. The editor takes the number of attempts from the protocol. Saving waits for a confirmed result. Voluntary sessions start against the active drill's current version. Existing results retain their original version after revisions. An assigned session also requires an active assignment and link, matches the assignment's version, and can be logged from its start date through the active season. A session after its due date remains eligible for the separate late-session count.

An assigned drill displays the coach’s estimated minutes for one session on the card and in the details when supplied. Read the saved assignment protocol even if the library version has changed. Omit unknown estimates. Estimates do not affect completion, target checks or due dates.

Practice includes a read-only Tour stats guide for players, coaches and the fictional player sample. Use one static, attributed set of published observations with selected nearest-foot putting rates, mean proximity by starting yardage and lie, and a separate table of representative longer fairway approaches. Players can open the corresponding skill in the library. No background lookup, new player fields or scoring decisions. The guide cannot set targets or affect rankings, assignments or eligibility. The player’s existing proximity statistic spans multiple starting distances and lies, so do not calculate a personal difference from any one Tour row. See [reference notes](DESIGN_REFERENCE.md#tour-stats-in-practice).

Player Home links to Practice from the active season. Practice opens on assignments and puts active assignments first, with the required sessions, due date and target per session when available. Browse by skill follows that work and shares the active drill query with the library. Each available skill has a photo and count. Qualify counts for incomplete pages and keep pagination, retry and unreadable-record notices available. Closed and cancelled assignments appear in Past assignments. A skill link filters the exact validated category. Editing Search drills switches to a local search by name or skill. Search retains pagination and stays in place when a player returns from a drill. Sessions show the recorded score and date. Coaches can switch between their drill library and assignment list from either view.

Drill instructions appear before session history on phones and beside progress on wide screens. Label library entry as voluntary. When the complete assignment list already loaded for this player and season has exactly one active match by drill ID, offer a shortcut to that assignment. The destination rechecks the player link and opens the original version. An incomplete list or more than one match leads to Assignments for a choice. Never attach a voluntary session to an assignment implicitly.

Show whether each session is assigned or voluntary during entry and in history. When the date is after the assignment deadline, explain late credit before saving. In a version's history, distinguish the current assignment from other assignments that used it.

Players can edit or remove their own unlocked sessions with revision checks. Closing or cancelling an assignment, cancelling the player link, archiving the drill or ending the season makes its existing sessions read-only. Removal records a minimal tombstone with no score or notes. The assigned protocol and owner history remain readable as permitted. See ADR-040.

### 8.2 Completion and progress

Count distinct valid result IDs linked to assignment with date within start/due interval (late results shown separately; policy coach approves; default late completion labeled, counts separately). Required sessions independent of hitting target; target attainment distinct from completion. Never reward merely submitting unlimited duplicates; UI warn same-day duplicate, coach sees dates, no global one-per-day restriction if multiple sessions allowed. Completion percent = min(valid sessions/required,1)×100; team completion = assigned active players with required sessions / active assigned players. Cancelled members excluded from denominator and shown separately if coach needs history. No results → not started, not 0% skill. Show latest/best and history of same protocol; for successes higher better, strokes lower better. No leaderboards for practice by default. No inference that improved drill scores caused tournament improvements.

The assignment shows the player's on-time session count, late sessions and target hits separately. Target hits use all valid sessions linked to that assignment, with the sample size shown. Personal latest and best compare assigned and voluntary sessions from the same exact version during the current season. Sessions sort by most recent date, creation time and document ID. Equal best scores use the same order. A saved session can open that version's history after the library moves forward. The coach's table shows on-time counts, late sessions and target hits by assigned player, with dates and scores available on demand. The table appears before assignment management actions. Cancelled and revoked players keep their history outside the active denominator. Completion stays unavailable when the roster, protocol or session read needs review. See ADR-041.

The weekly plan uses Monday through Sunday in the team time zone. Include active assignments that have opened and overlap the week, for active recipients only. Plan completion uses on-time credit from each assignment's start, capped per requirement. Show weekly activity by date performed and count hits against targets only when a target exists. Late sessions stay separate from credit. An overview must flag incomplete coverage and withhold overall totals until all relevant rows are available. The coach can compare first and latest scores from the week on an individual assignment. See ADR-077.

## 9. Security Rules and authorization implementation

### 9.1 Threat model

Threats: guessed URLs, public app bundle, unverified applicants, malicious player SDK requests, self-promotion, cross-team queries, impersonation, fabricated statistics, stale offline overwrite, replay/duplicate result, unauthorized publication, revoked access, cached shared-device data, leaked admin credentials, quota exhaustion, accidental production deployment. Security Rules + Auth are the real boundary; UI and Zod help data quality but cannot prevent direct SDK attempts. Coach is trusted for official scoring/publication; technical admin can bypass rules and must be limited. No app can guarantee that a player truthfully reports optional personal statistics. Do not assert perfect prevention. Consider Firebase App Check after monitoring with supported web provider within free quota; verify installed iOS PWA works before enforcement. App Check is abuse mitigation, not identity or authorization. Do not enable paid features or block users accidentally.

### 9.2 Rule patterns

Use `rules_version = '2';` and deny by default; no global authenticated allow. Specific match for every path and subcollection. Helpers `verified()`, `memberPath(teamId)`, `activeMember(teamId)`, `coach(teamId)`, `isSelf(uid)`, `isActiveSeason(teamId,seasonId)`, `onlyKeys`, `changedOnly`, server timestamp equality `request.time`, type/range predicates. Check auth nonnull before token/UID access. For owner lists constrain `where('playerId','==',uid)`; queries must satisfy rules, rules are not filters. Distinguish get/list and constrain list sizes where feasible; coach list queries season-filtered by app and bounded. Cross-team ID cannot substitute for membership. Membership lookups consume access calls and may count reads; keep helper lookups bounded, emulator tests verify limits (single doc/query max 10; batched writes/transactions overall max 20 plus per-op cap). Do not rely on unspecified caching to exceed limits; split bulk operations into bounded chunks if necessary, and show partial success. Publication pointer switch remains one bounded batch; if limits exceed, stage immutable audiences then atomically activate pointer only after coach verifies completeness. Staged audiences inaccessible until pointer is active. Document exact batch approach during implementation.

For shape validation use `keys().hasAll` AND `keys().hasOnly`, type checks, immutable path IDs, bounded values, diff allowlist and revision increments. Rules cannot iterate arbitrary arrays/maps with a general loop; use fixed hole keys and explicit calls per present key, test expression/access limits. For official details enforce metadata unchanged, valid detail shape and revision; detailed arithmetic also verified in domain. Practice create/update validate gross/reportedGross agreement, mode, counts and fixed holes; if full sum validation too complex for rules, quarantine inconsistent records on reads and record documented residual trust (practice is self-reported, not ranking). Do not loosen authorization to make validation pass. Never trust a user-provided role, playerId or confirmedBy without comparing identity/role. Do not expose private fields in readable docs: rules cannot redact fields. Use audience docs and member roster separation. No broad wildcard that unintentionally grants subcollection access.

### 9.3 Permission matrix (normative)

| Resource | Applicant | Active player | Active coach | Admin |
|---|---|---|---|---|
| Own user profile | R/W safe fields | R/W safe fields | R/W own safe fields | approved IAM |
| Join request | own create/get/cancel | own get | list/decide | bootstrap/repair |
| Membership | verified own exact-path get | own exact-path get | list, approve/revoke player only | coach bootstrap |
| Roster | none | own get; no list by default | read/manage players | repair |
| Safe team/season/course/tee | none | read | read/write validated | repair |
| Events/event rounds | none | get authorized safe metadata (no private roster fields) | manage | repair |
| Expected event round entries | none | none | get and confirm with round lock | repair |
| Practice round | none | own create/read/edit/remove active season; read own approved history | team read; not edit player score | approved retention |
| Official round | none | own read, detail-only update active season | create/confirm/correct/read | approved repair |
| Corrections | none | own read if needed/approved | create/read; no update/delete | audited recovery |
| Drills/versions | none | read approved library/linked historical version | create/version/archive | repair |
| Assignment members | none | own released read | create/read/cancel | repair |
| Assignment | none | get only linked membership | manage | repair |
| Assignment state | none | exact release number read | prepare, release, discard unpublished preparation | repair |
| Drill results | none | own CRUD within policy | read | approved retention |
| Ranking policies | none | safe current policy get if needed | create/read immutable | repair |
| Publication metadata | none | none | read/create immutable | repair |
| Active ranking state | none | safe active season get | read/update | repair |
| Ranking audience | none | permitted active audience get only | read/create immutable | repair |

R/W shorthand does not imply unrestricted writes. Revoked user may get own membership status but no other private team data. User profile separate from team authorization; membership active required for team access. Coach cannot grant another coach, modify member UID or promote player. Approval and roster linkage validated atomically via `getAfter` or equivalent checks. Coach-only correction audit records must be append-only and required for changing already-confirmed official result; rules verify correction ID, new revision and coach identity and matching old/new values within supported limits. If a rule cannot express necessary invariant, redesign restricted operation, not a permissive fallback. Admin SDK bypasses rules: document and require explicit human approval for operations.

### 9.4 Security and privacy release gates

School/district decides data controller/ownership, retention, consent, acceptable student accounts, coach access, roster sharing and applicable student privacy requirements; do not claim FERPA compliance based on Firebase alone. No real data until approved. No public repository with data, no analytics identifiers, ads, profile photo, email exposure or sensitive notes. Coach data export contains private records; warn about storage and sharing. Export is not permission to email it or upload to AI. Account removal and data deletion are separate; document approved retention and deletion procedures, including subcollections, copies and backups. Firestore deletion of parent does not automatically delete subcollections. Revocation is not erasure. Technical admin ownership transfer uses IAM, not password sharing. Record audit metadata for official corrections and membership decisions. No logging raw student records to browser console, error reporting or CI. Add simple privacy notice and contact method approved by school.

## 10. Offline drafts, synchronization and PWA

### 10.1 Installability contract

Use vite-plugin-pwa with generated Workbox service worker and prompt update flow. Manifest: `id:'/'`, `name:'Redhawks Golf'`, `short_name:'Redhawks Golf'`, `start_url:'/'`, `scope:'/'`, `display:'standalone'`, theme/background from approved design, icons 192/512 PNG and maskable variant, Apple touch icon 180px, HTTPS via Firebase Hosting. Do not force portrait orientation. `viewport-fit=cover`; CSS `env(safe-area-inset-*)` for header/nav. No pinch zoom disable. Home screen installation: Safari Share → Add to Home Screen → Open as Web App if shown. Do not promise native App Store installation. Add install instructions in settings; detect standalone display mode only as UX hint, not security signal. Android/Desktop support optional native install prompts. App shell assets precached; navigation fallback `/index.html` for app routes; exclude auth callback paths and any external network requests from service worker interception/caching. Do not cache Firebase responses, Auth endpoints, or exported data. Prefer static local assets; no external script except required approved Firebase/App Check. Show offline readiness. Test new deployment and rollback with old client/DB schema compatibility.

Offer an explicit update action. Invalid edits or an incomplete local write in the open scorecard disable it. A fully saved draft can survive reload, including a frozen submission waiting to retry. Reload only the tab that accepted the update and wait for the new worker to control that tab. Other tabs keep their open workspace.

During local scorecard creation or an edit, wait for the device write before applying an update. Keep the update notice in the page flow below the scorecard at phone widths so the score entry and review controls stay available. Use a rollback build that reads the installed draft schema. Preserve drafts and recover with a compatible forward build if an older app cannot open the current database version.

Offer installation instructions on the browser sign-in screen and under Settings for both roles. Settings marks the app files ready for offline use after the service worker controls the page. The installed view confirms the app is open in standalone mode. Draft access and sync follow the account and membership checks in §10.4.

The signed-in iPhone test uses a separate emulator build at a matching private LAN HTTPS origin. Both Firebase emulators keep their loopback bind, and the temporary relay serves synthetic fixture data. See ADR-048.

### 10.2 Local database

Dexie database `redhawks-golf-local` with explicit integer versions. Table `roundDrafts`: primary key `[teamId+uid+roundId]`; compound index `[teamId+uid]`, `syncState`, `updatedAt`; fields `uid`, `teamId`, `seasonId`, `roundId`, `kind`, `draftSchemaVersion`, `mode`, `courseSnapshot`, `playedOn`, `draftDetail` (partial allowed), `baseResultRevision|null`, `baseDetailRevision|null`, `createdAt`, `updatedAt`, `syncState`, `operationId|null`, `frozenSubmission|null`, `lastErrorCode|null`, `attemptCount`, `lastAttemptAt|null`. Local content validated with a draft schema distinct from submitted schema. For official draft only fields editable by player and a minimal snapshot needed for editing; do not persist other team data. Store local draft on each deliberate edit (debounce modestly if necessary; flush on next/prev/review and visibility change), await commit before moving to next hole where practical. Handle quota/storage failure explicitly: warn cannot save, do not advance silently. `navigator.onLine` hint only, actual server ack required. Browser may evict IndexedDB; do not promise permanence. Optional storage persistence request if supported, not required. Do not depend on background sync or service-worker background tasks on iOS.

If IndexedDB reports that the device is out of space, keep the entered values visible and explain how to retry. Review and submission wait for the current edit to reach local storage.

### 10.3 Draft state machine

`editing -> pending -> syncing -> synced` with branches `failedRetryable`, `blocked`, `conflict`; `editing` may be discarded only by explicit confirmation; `pending` frozen payload not silently editable while request in progress. State transitions:
- Create practice ID `p_uuid` once, store before entry; official ID from coach-created slot already fetched online. New offline official slot creation is unsupported. Starting a new offline practice is allowed only if minimal saved course snapshot/season and last known approved identity are available; otherwise allow resume only. MVP may require online start, explicitly state in UI.
- Save each edit locally; on Submit, full validation, freeze immutable payload with operation ID and base revisions. Show `Saved on this device — waiting to sync` when offline. Draft may remain editing while not submitted.
- On authenticated foreground online sync, recheck active membership and correct uid/team, then verify the current season or slot. On first practice submission, use an online transaction with the initial revision permitted only on document creation. Do not require a pre-read of a nonexistent round whose read authorization depends on its stored owner. On an ambiguous acknowledgment, use an owner-scoped server read and reconcile only identical stable content at the expected revision. A terminal deletion marker blocks retries, and other changed revisions require conflict review. Edits check expected revisions. An official detail update preserves the current result and validates the latest editable slot and setup. If a confirmed score now mismatches, show it for review before submitting supplemental data. Firestore audit timestamps are excluded from stable payload comparison.
- On success await transaction acknowledgment, optionally verify server state on ambiguous response, invalidate scoped query keys, mark synced and clear draft after durable acknowledgement. If app crashes after server commit before local clear, retry sees identical content/revision and reconciles, not duplicate.
- On transient connection failure keep frozen payload; retry foreground with exponential backoff bounded (e.g., 1s,2s,4s,... max 30s) and explicit retry button. No endless tight loop. Auth/permission/archived season blocked; preserve draft for human resolution while policy permits, never replay under another uid. Quota shows service limit, no billing upgrade. Validation failure return to editing after user acknowledges. Conflict: display server and local versions side-by-side, let user reload or explicitly reapply changes to latest revision; no last-write-wins. Do not force merge different official metadata with outdated detail; revalidate against current snapshot.
- Use a Dexie transaction with a local revision to protect edits, freezing and clearing across tabs. A foreground lease or Web Locks can reduce duplicate sync attempts. Server transactions and Rules protect the canonical round. A second attempt reconciles an identical commit, stops at a deletion marker, or presents a conflict.

The sync queue observes a bounded batch of the signed-in player's oldest eligible drafts. The recent-draft list can stay short while older queued rounds remain eligible. A claim returns to pending if the tab loses foreground or verified access before its server request starts. A new attempt retains the same frozen request after lease recovery. Local reads check the full frozen scorecard and tee against the validated draft before retrying. See ADR-042.

After an ambiguous practice edit, an owner-scoped server read at the submitted base revisions preserves the original error. An exact match at the expected next revision confirms the write. A different payload, another revision or a deletion marker requires review. See ADR-043.

Conflict review loads the team’s current scorecard for the frozen submission. It keeps the local score visible while the server check runs. Offer retry on read failure, and allow local discard without overwriting the server revision.

### 10.4 Session/offline behavior

Firestore memory cache only, no persistent sensitive query cache. Offline installed shell can resume local round drafts associated with current authenticated identity/last approved session, but cannot guarantee current membership; show limited offline mode, no fresh private team reads until reconnection. Coach portal requires online for sensitive reads and writes; no persisted coach student dataset. On logout warn unsynced drafts; choose sync if online, cancel logout, or discard after explicit confirmation. On forced revoke clear access/query cache; preserve or delete local draft only per approved privacy policy (default delete on revoked membership, warn when possible). Account switch clears previous identity UI and query cache; never expose another uid draft. No export on a revoked session. On shared device recommend logout; browser storage is not encrypted by app, no promises of remote wipe. Offline acceptance tests include airplane mode, force close/reopen, screen lock, storage failure, duplicate retries, revoked member reconnect, coach edits while offline, new app version, switching accounts, multi-tab conflict, and ambiguous transaction result.

During M3, a player whose membership was confirmed in the running tab can edit and queue an existing draft while the server is unavailable. The app hides server-backed views during revalidation and checks membership again before uploading. A fresh offline launch and the installed-device identity lifecycle remain part of M7. See ADR-025.

If revalidation interrupts a new round setup, retain the entered values in the open view’s memory. Hide the form and pause course reads until the player regains confirmed access to the same season. See ADR-056.

When a player reopens an interrupted send without confirmed team access, show that the round is saved on this device and waiting to sync. The saved draft stays eligible for foreground reconciliation once access returns and the lease expires.

After an offline reload, the current verified Firebase Auth session can open an existing draft under its own UID and team. The app shows the local workspace until Firestore confirms membership. A confirmed missing or revoked membership closes local access. The app stores the draft and uses Firebase Auth's session state for identity. See ADR-044.

The standalone emulator app can restore its Firebase Auth session from IndexedDB. Ordinary tabs use session storage. A player with saved drafts can open Rounds, stay signed in, or explicitly discard local drafts and sign out. Confirmed revocation clears that account's device drafts under the default cleanup policy. The school approves the policy before real student data use. See ADR-045 and ADR-046.

An expired Firebase ID token can require network access to refresh. Startup uses Firebase Auth's restored user profile to find that user's local drafts. Fresh team membership and the verified token remain required for server reads and sync. In the offline workspace, pending scorecards show their saved-on-device status. The manual retry action returns after the team connection is confirmed. See ADR-049.

## 11. Repository queries, indexes and performance

Use explicit Firestore queries with bounded result sizes and cursor pagination. V1 estimated 20 players×100 rounds/year=2,000 round documents/year; with 4 years and assumed 12 KiB each incl indexes ~93.75 MiB (estimate, not measured); practice results and overhead add storage. 1 GiB likely enough; daily reads and transfer are more relevant. Design for up to 60 active players but pilot actual roster. A coach overview fetching 2,000 round docs every refresh costs about 2,000 reads plus rules/index costs; avoid constant polling. Use bounded season pages (e.g., 100–250 for coach, 25–50 history) and a single in-memory season data fetch reused across tabs; lazy load detailed history, explicit refresh and stale label. Personal dashboard can fetch own bounded current season records and compute, not every team record. Use cache scoped to auth, invalidate only affected keys. No realtime whole-team listener. Batch official confirmations within rules access limits; show progress and per-row failure recovery; never present partial batch as complete. Historical exports are intentional coach operations, paginated and quota-aware. Monitor actual Firestore usage and hosting transfer weekly during pilot. Budget guardrail alert human when >50% typical daily reads or >70% storage; no automated billing. Optimize only after measuring. If sustained read pressure, propose derived coach-owned summaries or approved infrastructure change as ADR; canonical records remain source of truth.

Initial composite query candidates (verify against actual SDK query and emulator/production index error; do not create speculative indexes):

| Collection | Query | Index candidate |
|---|---|---|
| rounds | own season list | playerId ASC, seasonId ASC, playedOn DESC, document ID DESC |
| rounds | own season/kind | playerId ASC, seasonId ASC, kind ASC, playedOn DESC |
| rounds | coach season | seasonId ASC, playedOn DESC |
| rounds | coach event round slots | eventRoundId ASC, playerId ASC |
| rounds | own event slot list | playerId ASC, eventId ASC, playedOn DESC |
| eventRounds | event rounds | eventId ASC, sequence ASC |
| events | season event list | seasonId ASC, createdAt DESC |
| tees | course active templates | courseId ASC, active ASC |
| assignments | coach season | seasonId ASC, releaseNumber DESC |
| assignmentMembers | own released season links | playerId ASC, seasonId ASC, releaseNumber DESC |
| drillResults | active session history by player and season | playerId ASC, seasonId ASC, recordState ASC, performedOn DESC |
| drillResults | coach assignment progress | assignmentId ASC, seasonId ASC, recordState ASC, document ID ASC |
| drillResults | personal protocol history | playerId ASC, seasonId ASC, recordState ASC, versionId ASC, document ID ASC |
| drillResults | personal same-day warning | playerId ASC, seasonId ASC, recordState ASC, versionId ASC, performedOn ASC |

Use explicit deterministic cursors, never offset-based pagination. Exempt nested detail/holes, courseSnapshot, nonquery notes, ranking entries and sourceFingerprint from automatic indexes when appropriate. Index config version-controlled. Rules may require query constraints independent of index. For coach totals, calculate from validated complete data, not just currently displayed page; if dataset not fully loaded show partial coverage and disable official publish. Use `getDocsFromServer` or verified online reads for official publication and correction, not cached preview alone. No unbounded `getDocs` across seasons. Normal round lists select active records, using recordState in query indexes where needed. Verify deployed composite indexes in an authorized synthetic environment because the emulator does not enforce them.

## 12. TX HS Golf external data integration

No public documented API confirmed as of baseline. TX HS Golf app is operated by iWanamaker; contact official support for authorized team data export/API and terms. Do not reverse engineer private endpoints, bypass authentication/paywalls, scrape, borrow credentials, or republish third-party data without permission. An export available in a different association does not establish availability for Texas. Core app must work without integration. Request a sample with synthetic/redacted data, column definitions, stable event/player/round identifiers, score status conventions, permitted storage/redistribution, rate limits and support contact. Ask coach about official scoring workflow and whether authorized CSV export is possible. V1 manual bulk results grid is sufficient.

If permission and sample obtained, implement optional import module (V1.1):
1. Coach selects season/event/round and local CSV file; parse locally with Papa Parse or equivalent. Limit bytes/rows; never send file to unrelated server or AI; handle BOM, delimiter, quoted fields, missing headers, malformed records. Treat cells as text, not HTML or formulas. Map provider schema to internal typed `ImportCandidate` with source, externalKey, eventId/eventRoundId, playerId nullable, playedOn, score/outcome, tee metadata. Keep original file out of database unless approved. Use explicit mapping; never guess column meaning.
2. Resolve team player IDs via approved mapping; names not primary identity; ambiguous/unmatched rows require coach manual review. Filter other schools' records before persistence; do not retain unnecessary data. Stable external key includes provider/event/round/player IDs when available. If absent, use selected event/round/UID canonical slot; coach reviews ambiguous matches. Never use only name/date for identity.
3. Preview create/update/duplicate/no-change/conflict/invalid/out-of-team counts; show existing confirmed score and candidate side by side, require explicit selection. Validate ratings/segment; import score-only if detail absent. Do not manufacture GIR/FIR/putts. Re-import identical payload no changes. Changed confirmed result requires correction reason and audit, not silent overwrite. Do not overwrite player detail. No source `csv` without actual import.
4. Commit using same coach official result service/transactions as manual entry; bounded batches, per-row status, retry only failed rows with same IDs. Partial imports clearly reported. Coach confirms before ranking publication. Test duplicate, same-day two-round event, ambiguous names, malformed score, DQ, changed result, missing data, quota/interruption, unsafe formula-like text. Export CSV escape dangerous leading characters `=`, `+`, `-`, `@`, tabs/CR/LF in textual cells; numeric signed fields handled as typed numeric data, document escape strategy.

If official API uses private credentials or scheduled sync, cannot safely place secret in client or VITE variables. Stop and propose separate trusted integration layer, cost/privacy/security analysis and human approval. No API implementation until authorized. No automatic external network requests in V1.

## 13. Testing strategy and required fixtures

Test pure functions before UI; fixtures synthetic and deterministic. Domain fixture examples: 18-hole par-72 practice with gross 76; official gross 76, rating 73.5, slope 138; back nine holes 10–18; event with two rounds same day; pending/DNS/WD/DQ/cancelled; official gross 74 but detail reported 75; unknown rating; all stats null; all misses, zero putts, penalty counted within gross; 4 vs 5 eligible rounds; tie at displayed tenths; negative normalized result; different course difficulty; roster membership revoked; drill version change; own-only publication. Use deterministic clock and IDs in tests. No real student names or records.

| Test | Required expected behavior |
|---|---|
| Score average [76,74,78,72,75] | 75.0 |
| Empty selected rounds | null, n=0 |
| 9/18 mixed | separate raw average groups; only chosen length |
| GIR 8/12 known | 66.666…%, not 8/18 |
| FIR 2/4 + 9/10 | 78.571…%, not 70% |
| Par 3 fairway | N/A, excluded from opportunities |
| 3 scrambles / 7 misses | 42.857…% |
| Zero missed greens | no scrambling denominator; null |
| Partial putting coverage | no full-round putt average, known-hole three-putt rate valid |
| Hole-out with 0 putts | valid if total stroke data consistent |
| Putts+penalties > strokes | rejected |
| Detailed score sum mismatch | validation fails/quarantine |
| Official/detail mismatch | confirmed score included; optional detail excluded |
| Pending/DQ/WD/DNS/cancelled | no rank; no fabricated score |
| Missing rating | raw score eligible, normalized null |
| 76/73.5/138 | 2.0471… internal normalized |
| Five recent vs five previous | positive difference when recent lower; no overlap |
| Fewer than required rounds | provisional, no rank |
| Equal quantized rank | competition rank 1,1,3; stable order |
| Same day two rounds | both unique and sorted by sequence |
| Correct official result | new resultRevision and immutable audit; detail preserved |
| New season | old results excluded from current dashboard; retained under policy |
| Drill version changed | history compared only within version |
| 3 required sessions, 2 valid | 2/3 completion, not target success |

### 13.1 Rules tests (mandatory, direct SDK against emulator)

Test unauthenticated, unverified, pending, active player A, active player B, coach, revoked player, other-team coach. Tests must assert `assertFails` and `assertSucceeds` on operations and actual query shapes. Include own profile safe fields; reject role injection; own pending request only; reject approval by player; coach approves player transaction; reject coach promotion by ordinary client; membership/roster atomic consistency; no private roster list; own vs other round get/list; reject unscoped list; deny cross-team data; player creates valid practice only; reject forged official slot or ID, coach confirmation fields, changed playerId/season/event/course on official; permit detail-only update; reject extra fields, invalid enum, malformed counts/holes, oversized text; revision increment checks; archived season writes denied; coach official create, confirm, correct with audit; reject correction without matching audit; immutable correction docs; players cannot write publication/pointer; team audience read only active/current visibility; own-only cross-player denial; stale historical audience denied; coach-only board unavailable; revocation denies subsequent reads; assignment link validation; other player drill read/write denied; invalid result protocol/version rejected; non-admin cannot delete historical official data. Test rule access limits for batches and queries. If some arithmetic invariant intentionally client-only, test domain quarantine and document residual risk; do not state server validation covers it.

### 13.2 Integration and component tests

Emulator repositories: create/update with server timestamp, idempotent retry, optimistic conflict, event correction audit, stale pointer, cursor pagination, invalid doc parse and friendly error, approval transaction, season archive, assignment create and result validation. UI: role-aware nav, form labels, required vs optional missing, keyboard/screen-reader behavior, loading/empty/error states, filter consistency, ranking as-of label, unknown vs zero, save button disabled while syncing, confirm delete, coach review mismatch, update prompt not mid-round. Test responsive phone and desktop. Run browser automation on Chromium and WebKit when supported, but actual installed iPhone remains required.

### 13.3 End-to-end release scenarios

E01 register → verified email → pending → coach approves → player dashboard; E02 practice quick entry → stats correct → coach read; E03 detailed back-nine and 18-hole → edit → scorecard and metrics; E04 event created with slots → player attaches detail → coach confirms → rank published → player sees only approved audience; E05 coach changes result → audit → mismatch flag → player corrects detail → republish; E06 DQ/WD/DNS and cancelled event excluded; E07 drill created/versioned → assignment → result → coach sees completion; E08 install on iPhone → start draft online → airplane mode → close/reopen → submit pending → reconnect → exactly one server record; E09 concurrent edit same-field conflict and different-field merge-safe transaction; E10 unauthorized SDK attempt + direct URL; E11 revoke while user online/offline then reconnect; E12 new season and old data isolation; E13 export synthetic records and restore into emulator with counts and checksum; E14 service worker update with active draft; E15 two accounts on same device, no data leakage. Keep results in release checklist with actual tested device/browser versions. No release claim unless tests executed.

## 14. Deployment, observability, export and continuity

### 14.1 Bootstrap commands (illustrative; verify versions before executing)

```
npm create vite@latest redhawks-golf -- --template react-ts
cd redhawks-golf
npm install
npm install firebase react-router-dom @tanstack/react-query zod
npm install tailwindcss @tailwindcss/vite
npm install dexie recharts lucide-react
npm install -D vite-plugin-pwa vitest jsdom @testing-library/react \
  @testing-library/jest-dom @testing-library/user-event \
  @firebase/rules-unit-testing firebase-tools @playwright/test
```

Install optional dependencies only when needed. Use current documented Tailwind Vite plugin setup; do not mix v3 and v4 installation patterns. Define scripts `dev`, `build`, `preview`, `lint`, `typecheck`, `test` (nonwatch), `test:rules` (emulators:exec with demo project), `test:integration`, `test:e2e`, `emulators`, `seed:emulator`. CI `npm ci`, lint, typecheck, tests, build; run emulator with demo project and synthetic fixtures. `firebase init` selects Firestore, Hosting, Auth/Firestore emulators; production rules initially deny all. Hosting public `dist`, SPA rewrite `**` → `/index.html`; cache hashed assets long, index/service worker revalidate; use supported security headers (nosniff, suitable referrer policy, frame-ancestors/CSP carefully tested with Firebase Auth and App Check; no overly broad unsafe-inline/eval exceptions without documented need). Do not add Firebase App Hosting. `.env.example` public client config variables and explicit emulator flag; `.env.local` ignored. Firebase web API key is public configuration, not admin secret. Validate env at startup. Pin explicit project alias, dry run review. No production deploy unless human explicitly approves release gates.

### 14.2 Release checklist

Use `npm run build:hosted` for a reviewed Firebase project. It validates the public Web app config and writes an isolated static artifact to `.artifacts/hosted`. The browser checks the configured origin before initializing Firebase. The standard local and CI build uses the emulator project and writes `dist`. Both builds use the same app routes and data adapters. See ADR-066.

Start the fictional sample from bundled fixtures. Load Firebase Auth for account routes and open the team repositories after the verified session is known. Keep the first route's modules ahead of service worker registration and verify that the install cache still supports offline launch and saved drafts. See ADR-067.

Hosting revalidates the root and deep links, the install files, and other stable URLs. Rewrite the player, coach and preview route trees and named account routes to the app shell. Each build generates a matching Hosting configuration outside the web directory. Only hashed `/assets/` files in that build receive the immutable cache policy. Missing bundle URLs return the Hosting 404 page with `no-store`. Missing icons also use the 404 page, and the service worker excludes both static paths from its navigation fallback. The install cache includes the bundled Home photo. Check the shell, service worker and missing-asset response headers on the approved HTTPS origin. See ADR-065, ADR-069 and ADR-071.

- Approved privacy/ownership, ranking visibility, coach policy and actual device restrictions; no student data before approval.
- Spark verified, no billing account, correct project and region, Auth authorized domains, password policy, verified emails, production rules deny by default, indexes deployed, coach bootstrap via approved IAM.
- Build/lint/typecheck/unit/rules/integration/e2e checks pass; actual iPhone install/offline/update test; desktop coach test; access denied scenarios; export/restore test in emulator.
- Review dependency vulnerabilities and licenses, no leaked secrets or fixtures from real students, logs sanitized, no unapproved trackers, data cache isolation verified.
- Backup before schema changes, release notes, rollback plan, coach guide and ownership handoff. Deploy rules/indexes in backward-compatible order before app if required; allow old client versions to update safely; incompatible migration needs planned maintenance and rollback. Explicit project command `npx firebase deploy --project <approved-alias> --only firestore:rules,firestore:indexes` then hosting after verification. Do not copy placeholder literally. Hosting rollback does not roll back database; schema changes must support old data or documented migration. Verify smoke test with approved test accounts only.

### 14.3 Operational monitoring

Coach/maintainer monthly review Auth account access, Firestore reads/writes/storage, Hosting transfer, failed submissions, ranking freshness, privacy requests and dependency updates. No third-party tracking by default; use built-in Firebase console quota metrics and user-reported failures. Log only technical error categories, operation IDs that don't encode names, and context necessary to troubleshoot; never raw student stats or email in remote logs. Incident: restrict affected access with rules, preserve minimal approved evidence, notify school owner, rotate leaked admin credentials, restore if necessary, document corrective action. No auto upgrade billing to resolve quota. Report service interruption clearly and preserve local draft where permitted.

### 14.4 Export and recovery

Coach can export filtered CSV for rounds/statistics and JSON package for portable backup. Player can export own approved data. JSON package includes `exportVersion`, schema versions, team/season identifiers, generatedAt, source project label (no secrets), collection arrays preserving document IDs and timestamp ISO strings, counts, optional checksum; include official corrections, event slots, course snapshots, policies, drill versions, assignments/results, roster/membership only as school approves. Exclude Auth credentials, tokens, password hashes, API keys and unrelated data. Managed Firestore export/import may need billing; do not depend on it. Browser export is not a complete disaster-recovery solution unless actual restore tested. Authorized maintenance restore script runs only in emulator by default; validates schema, references and duplicate IDs, dry-run counts and checksums, chunked writes, explicit admin human approval for real project. Preserve IDs and date semantics. Auth users are separate; document UID mapping/recovery process with school admin; never assume JSON restores authentication. Encrypt/store approved backup per school policy outside repo; no personal cloud accounts without permission. Test recovery with synthetic data and record results. Deletion must include relevant subcollections and backup lifecycle according to approved policy. Do not silently retain indefinite student data.

Settings prepares an export for the selected season after checking the signed-in account’s current role. CSV filters by round type and length and prints recorded counts and their coverage separately. A personal JSON file projects the owner’s rounds and drill results. The coach’s version-one JSON file preserves the selected season’s authorized records and supporting course and drill definitions. Published assignments retain their member links and protocol snapshots. Its checksum covers the compact JSON payload before adding `checksum`. Rankings can be recomputed from the exported policies and official scores. The export scope excludes enrollment documents, account profiles and unsent rounds. See ADR-059.

The recovery command defaults to validating a synthetic coach package without a connection. An explicit apply uses the dedicated recovery emulator project, writes missing records and confirms equivalent stored values. An existing document with different data requires review before proceeding. The maintainer provisions team settings and authorized identities separately. See ADR-060.

### 14.5 Handoff

School-approved adult owner controls project IAM and repo; use least privilege, individual accounts, recovery contacts, no shared passwords. Maintain README (setup/config), architecture spec, decision log, security runbook, coach guide (approval, event entry, verification, publish, drills, export, season archive), backup/restore instructions, deployment/rollback, known limitations. Future maintainer can run emulator from a clean clone, execute tests, seed fake roster and deploy only after approval. Document exact Spark quota behavior and ownership. App should remain useful without developer operating it every week.

## 15. Outstanding policy questions and boundaries

Name fixed by human: Redhawks Golf. All other defaults explicitly proposed: frontend stack, red visual palette, team size cap, coach approval, verified email, course normalization, five/ten ranking policy, tie quantization, privacy defaults, practice protocol, official slot workflow, archive policy, offline start constraints. Coach/school approvals are release gates, not reasons to block emulator prototyping. API not verified; no integration guarantee. Code examples/contracts are design guidance; actual implementation, security rules, data migrations, quota performance and iPhone behavior need verification. No architecture can guarantee zero future rewrites; stable identifiers, explicit ownership, versioned policies/protocols, adapters and migration procedures reduce risk while avoiding speculative complexity. If actual coach needs differ, update ADR before changing foundational contracts.

## 16. Reference documentation (verify during implementation)

Official sources consulted for baseline; links rather than embedded copies. Review current docs and installed versions before use.
- Firestore quotas: https://firebase.google.com/docs/firestore/quotas
- Firestore pricing: https://firebase.google.com/docs/firestore/pricing
- Firebase pricing plans: https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
- Firebase Hosting quotas: https://firebase.google.com/docs/hosting/usage-quotas-pricing
- Firebase Auth limits: https://firebase.google.com/docs/auth/limits
- Firestore rules conditions: https://firebase.google.com/docs/firestore/security/rules-conditions
- Firestore field restrictions: https://firebase.google.com/docs/firestore/security/rules-fields
- Firestore secure queries: https://firebase.google.com/docs/firestore/security/rules-query
- Firestore transactions: https://firebase.google.com/docs/firestore/manage-data/transactions
- Firestore offline access: https://firebase.google.com/docs/firestore/manage-data/enable-offline
- Rules structure and limits: https://firebase.google.com/docs/firestore/security/rules-structure
- Firebase App Check web: https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider
- Vite PWA React integration: https://vite-pwa-org.netlify.app/frameworks/react.html
- Apple Home Screen web apps: https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios
- USGA Score Differential (official formula differs from internal metric): https://www.usga.org/content/usga/home-page/handicapping/world-handicap-system/world-handicap-system-usga-golf-faqs/faqs---what-is-a-score-differential.html
- UIL golf FAQ and current tournament restrictions: https://www.uiltexas.org/golf/faq ; https://www.uiltexas.org/golf/manual
- TX HS Golf listing: https://play.google.com/store/apps/details?id=com.iwanamaker.uil
