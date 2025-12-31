# Redhawks Golf — architectural decision log

Baseline: 2026-11-29. Accepted here means recommended engineering baseline, not human approval for real student deployment. Human-approved changes should record date, rationale, alternatives, migration and tests.

| ID | Decision | Rationale / tradeoff |
|---|---|---|
| ADR-001 | PWA, React/TS/Vite static SPA | No Apple fees or Mac requirement; shared mobile/desktop UI. Not an App Store binary; iOS limitations remain. |
| ADR-002 | Firebase Spark, Firestore Standard, Auth, static Hosting | Explicit 1 GiB free database preference; avoids operating servers. No trusted automatic compute or managed backups on assumed free architecture. |
| ADR-003 | Modular monolith, pure domain functions, typed persistence adapters | Protect business logic from vendor/UI changes. Avoid premature packages and microservices. |
| ADR-004 | Team-scoped Firestore paths and seasons | Authorization and historical continuity; no multi-team product UI in V1. |
| ADR-005 | One canonical round document per practice round or official slot | Low read count and simple queries. Separate coach-owned official result from player-owned detail fields within the same private document. Avoid duplicate score stores. |
| ADR-006 | Coach pre-creates official slots and confirms results; deterministic slot IDs | Enforces authoritative tournament identity; supports result entry grids and later imports. Players can attach scorecard detail but cannot create official slots. |
| ADR-007 | No server-side trusted computation in V1 | Coach-authorized browser publishes ranking snapshot; ordinary players cannot publish. Coach is an explicitly trusted actor, not a cryptographically certified source. |
| ADR-008 | One immutable publication batch plus active pointer, audience-specific documents | Atomic publication without leaking coach-only details; small team allows bounded batches. Manual publishing and last-updated status are deliberate. |
| ADR-009 | Separate local draft persistence from Firestore remote cache | Explicit offline status, avoid stale replay and private coach cache. Dexie is local draft store; TanStack Query is in-memory remote state, not another offline DB. |
| ADR-010 | Explicit local date and played-segment model | Nine-hole/back-nine and same-day multi-round handling; immutable historical course snapshots. |
| ADR-011 | Rankings: verified complete 18-hole individual stroke-play results only; normalized metric proposed | Reduces course bias, avoids practice cherry-picking; missing rating excludes normalized metric and is surfaced. Policy is coach-configurable within supported scope. |
| ADR-012 | Missing data is null; ratios from summed eligible opportunities | Prevents biased averages; show coverage and withhold low-sample recommendations. |
| ADR-013 | Minimal data collection, deny-by-default, private coach analytics | High-school students; no DOB, photos, phone, address, advertising, analytics trackers. |
| ADR-014 | Pilot first, API import later | No public TX HS Golf API confirmed. No unauthorized scraping or dependency on third-party availability. |
| ADR-015 | Separate environments, explicit release gates, portable exports | Protects real records and makes graduation handoff possible. No production credentials in CI. |
| ADR-016 | Fixed-size detail map with validation | Bound payload size and make field validation explicit; avoid generic unvalidated arrays. Rules must be tested against emulator limits. |
| ADR-017 | Official scoring and optional detailed stats have independent revisions | Coach corrections and player detail edits may coexist without silent overwrite; optimistic transactions reject same-field conflicts. |
| ADR-018 | No speculative full roster multi-tenancy, paid infrastructure, elaborate AI, or universal golf course database | Scope discipline and maintainability. |

## Owner-approved implementation decisions

Accepted on 2026-11-29 for emulator development. Sporting, privacy, and release gates below still require their designated decision makers.

| ID | Decision | Rationale and verification |
|---|---|---|
| ADR-019 | Define enrollment transitions explicitly. Verified users can get their own request and membership paths, including absent records. A coach reopens denied applications and revoked memberships for a fresh review. Approval and revocation update membership and roster together. | Exact-path reads avoid a wider applicant query or self-granted access. In M1, test absent self reads, each transition, separate role protection, and writes that omit any required partner document. |
| ADR-020 | Validate an official round's authoritative fields independently from supplemental detail in the same document. An unknown-par custom practice snapshot uses null for both pars and total par and supports quick entry. | Rejecting the entire record on supplemental errors would discard a confirmed score. In M2, test invalid and mismatched details, null and zero, and the largest 18-hole write against Rules. A second scoring collection adds synchronization without improving trust. |
| ADR-021 | Establish frozen submissions, owner-scoped retry reconciliation, and revision checks in M2/M3. Scope local drafts by team, user, and round. Keep a minimal deletion marker at the canonical practice ID while that season can accept writes. | A new round has no existing owner field for a read-before-create. A create-only initial revision avoids wider read access. A marker prevents a delayed retry from recreating a removed round. Test first write, lost acknowledgment, replay after deletion, and two local tabs. |
| ADR-022 | In M4, lock an event round's default setup before slot creation and record its expected entries in a coach-only document. Track missing slots separately from pending results. Audit official date and tee corrections on the affected slot. | A list of existing slots cannot show entrants missing from that list. A separate entry list contains no scores and preserves the privacy of team-readable event metadata. Test partial slot creation, missing entries, and immutable before-and-after audit values. The coach determines which DNS entries belong in the list. |
| ADR-023 | Player ranking access is limited to the active season and permitted active audience. Check the largest proposed own-only publication against Rules before choosing an atomic batch or the staged approach. Profile bounded reads and verify indexes in an authorized synthetic environment. | An active pointer gives one place to withdraw sharing. A 60-player own-only write needs limits evidence. Test visibility, roster revocation, stage activation, and deployed indexes before pilot. |

These decisions establish the initial schema, so production migration is unnecessary at bootstrap. M2 must include a draft-schema migration fixture. For later changes, preserve stored IDs, accept the previous schema during rollout where needed, and verify rollback with synthetic data before changing any deployed Rules or discarding a draft.

## M2 storage details

**ADR-024, 2026-11-29.** Keep the approved version 1 Firestore contract. A tee holds up to six named segments, enough for the three standard segments and alternate layouts. Standard segments carry their actual hole numbers. Pars have a defensive range of two through seven. A supplied rating is bounded to 20 through 80 tenths per played hole. Template edits advance the tee version. Archived templates stay available to coaches for review. A saved practice round keeps its copied snapshot, including when its original template is edited or archived.

Practice result and detail revisions start at one and advance together. A terminal deletion marker reserves the same ID. Draft database version two retains the compound primary key and adds a local revision initialized to zero for a valid version one draft. The migration is transactional and preserves score input and operation state. If it fails validation, IndexedDB retains the previous version. A rollback after a successful upgrade requires a version-two-compatible reader. There are no deployed round records to migrate for this milestone.

The emulator enforces a 1,000-expression Rules budget. Practice Rules enforce ownership, active-season writes, revisions, server audit timestamps, gross agreement, basic quick count pairs and exact allowed fields on every detailed hole. Zod checks the nested values, exact segment mapping, full stroke sum and cross-stat consistency before writing and again on reads. A direct write with inconsistent hole arithmetic can fit the Rules shape. The practice repository counts such a record for review and excludes it from analytics. The official-result decoder also validates player detail separately from the coach-confirmed total. Players have no write access to official slots in M2.

## M3 foreground draft access

**ADR-025, 2026-11-29.** Keep local practice drafts accessible during a connection loss in the running player tab after the server has confirmed that account’s active membership. The workspace switches to device drafts while membership is unconfirmed. New round setup, synced history, stats and submission wait for the server check. Coach views still require confirmed membership. A confirmed revocation or identity change closes the workspace. This uses the last confirmed membership in memory and adds no persistent identity records. The post-reload offline identity policy and installed-device checks are deferred to M7. No Firestore schema or Rules migration is required.

## M4 event setup

**ADR-026, 2026-11-30.** Add the specified version-one event and event-round records. Event IDs and round IDs are independent opaque identifiers. The event season, type and format stay fixed after creation. Coaches can rename an open event and edit an unlocked open round. They can close, cancel and reopen through separate status operations in the active season. While slot and result management is pending, closing requires the coach to acknowledge outstanding entries and scores in the form. Course and tee selection copies the exact active library version. A later date or sequence edit may retain the saved snapshot even if the original course or tee changes.

Use server reads and timestamp checks for coach changes. Rules check the parent event and active template as they will exist after the write. A round must belong to the event’s season and pass the calendar date and season bounds checks. Only active verified team members can get safe event metadata by ID. Lists and writes require active coaches. The expected-entry and scoring permissions arrive in their own slices. These collections are additive. Rollback can remove the new routes and Rules permissions while retaining the emulator records for inspection. [Firestore Rules conditions](https://firebase.google.com/docs/firestore/security/rules-conditions) · [Rules timestamp reference](https://firebase.google.com/docs/reference/rules/rules.timestamp)

**ADR-027, 2026-11-30.** Confirm one to 60 expected entrants and lock the round date, sequence and tee in the same transaction. M4.02 makes the confirmed entrant list immutable. Review the selection before confirming. Late additions, withdrawals and DNS handling require coach workflow review before the pilot. The list lives at `eventRoundEntries/{eventRoundId}`, with no score or display name fields. The app rechecks active player membership before confirming. Rules enforce the list shape, size and uniqueness and validate the round lock in the same commit. Checking every player's membership inside this write would exceed the Rules access limit. Rules enforce active player membership and presence on the confirmed list independently for each official slot. [Firestore Rules access limits](https://firebase.google.com/docs/firestore/security/rules-conditions#access_call_limits)

Bulk setup creates independent pending slots from the locked tee. It uses the canonical IDs and reports missing slots separately from pending results. Retries preserve every existing slot. An alternate tee can be handled as an audited slot setup change in the correction slice. Keep `groupAtPlay` unknown during slot creation because the current roster group may change before play. Coaches can read the confirmed entries and list official slots. Active verified players can get their own official slot by ID. The player listing and detail edits come in M4.03. The change adds a collection and begins using the existing version-one official round schema. Rollback can remove the new routes and permissions while retaining locked data. No existing round migration is required.

**ADR-028, 2026-11-30.** Use the existing round editor, team/user/draft key and foreground sync for official supplemental scorecards. Add an official variant to the version-two draft validator and preserve the existing practice shape and indexes. A draft stores the editable scorecard, the played setup required for entry and the two base revisions. It contains no coach score or roster. A rollback can disable new official editing after retaining the compatible draft decoder so existing drafts can still be viewed.

Players list only their own current-season slots. Start the scorecard online using the coach-set date and tee. Players can add detail after play for pending or completed outcomes in the active season when the event and round are eligible for scoring, including closed events. The app and transaction check the scheduled date in the team timezone. Rules independently check access, the fields and detail revision, season and cancellation, and reject scheduled dates beyond the current day in all supported timezones. Timezone-specific same-day entry is an application check. [Firestore Rules timestamps](https://firebase.google.com/docs/reference/rules/rules.Timestamp) · [Rules durations](https://firebase.google.com/docs/reference/rules/rules.duration_)

Keep result and detail revisions independent. Retry identical acknowledged details at the same expected revision. A changed tee or date requires review. If a coach confirms a different total while a draft is pending, preserve the draft and show the discrepancy before sending it. A reviewed mismatched card can be attached for the coach to see. Scoring uses the coach-confirmed total and excludes mismatched detail from official technical metrics. The stored official round schema and existing practice drafts require no migration.

**ADR-029, 2026-11-30.** Add first confirmation for an existing pending slot in an open event and round during the active season. The coach reviews the scores and outcomes entered from posted results, then confirms them in the grid. The app uses one transaction per slot with limited concurrency. Completion requires a gross score. DNS, WD, DQ and cancellation store a null score. The transaction sets the coach identity, server confirmation time and result revision one while preserving the player's supplemental detail. An identical retry reconciles against revision one. Later result changes require the correction workflow. Manual entries use source `coach`. No schema migration is required. Rolling back can remove the confirmation controls and Rules while retaining confirmed records.

**ADR-030, 2026-11-30.** An audited correction updates one confirmed slot and creates one immutable correction at `rounds/{roundId}/corrections/r-{resultRevision}` in the same transaction. The coach supplies a reason. Both writes agree on the exact previous and next result, played date and snapshot. The snapshot pair is present only when the tee setup changes. A selected replacement copies a current active template. The slot keeps its result source. A date or tee change alone preserves the original result confirmation. Each correction advances the result revision and leaves the player's detail revision alone.

Active coaches can audit scores in open or closed events and rounds, including archived seasons. The played date must belong to that season and have occurred. Correction history is coach-only. Stale revisions require review. Retries against the same acknowledged correction preserve its audit record. Existing slots and drafts require no migration. A rollback may remove correction permissions and screens while retaining the audit records.

Rules require the correction to appear in the same write as the result revision change. The audit create rule compares the before and after fields once to stay within the Rules expression budget. Replacement snapshots match the current active tee segment. If a tee change makes existing detail incompatible, the player can re-enter it when the stored detail revision is known and the round is still editable.

**ADR-031, 2026-11-30.** Player stats and coach performance default to current-season, 18-hole tournament results. Both screens let the viewer choose tournament, qualifier or practice and 9 or 18 holes. Official metrics use the canonical confirmed score after checking the event and round status by ID. Cancelled, pending, non-completed and unreadable records are surfaced separately. A mismatched or invalid scorecard is excluded from official technical metrics while its valid confirmed score still counts. Practice continues to use self-reported scores. Queries use the existing season and player indexes. No stored aggregates, Rules changes or migration are required.

## M0 workflow feedback

On 2026-11-29 the owner reported that coaches want a quick read on how players are performing so they can choose tournament entrants. Coach summaries should make the source round, hole count, and coverage easy to see. The coach selects entrants. Players want their own stats to show what they can improve. Show the observed metric and its coverage before connecting it to a coach-approved practice focus.

Players reported that logging feels like extra work, they often forget to do it, and they usually remember only the total score. For M3, put score-only entry on the shortest path and let the player save with optional stats unset. Test the actual entry time and the player's ability to find the saved round before adding more inputs.

The M3 editor defaults to the total score, keeps optional counts collapsed and offers hole-by-hole entry during setup. The separate entry paths follow workflows described in the public help for [18Birdies](https://help.18birdies.com/article/51-entering-a-past-round) and [TheGrint](https://thegrint.com/help/how-to-post-a-score).

The owner found the sample UI visually generic. Review the product layout as one design pass with the first working practice slice. Establish a mobile score-entry hierarchy with the score control and save state in view, and a coach layout that makes player comparisons scannable in one aligned workspace. Use shared typography, spacing and interaction states. Review rendered loading, empty, error and populated screens at phone and laptop widths before advancing.

This is initial workflow feedback. Official scoring workflow, ranking visibility and thresholds, roster process, and retention decisions remain open.

## Decisions requiring human/coach approval

| Gate | Proposed default / unresolved | Needed before |
|---|---|---|
| G1 School ownership/privacy | School-approved project owner, written data access and retention policy; confirm district requirements. | Any real student data |
| G2 Ranking visibility | Private to coach initially; coach explicitly publishes team or own-only views if permitted. | First shared leaderboard |
| G3 Ranking rules | Last 10 eligible 18-hole rounds, min 5, tournament+qualifier, normalized mean, equal displayed tenths tie; no group restrictions until coach decides. | Official team ranking |
| G4 Course data | Coach validates exact played tee/rating category and segment; missing ratings remain null. | Normalized ranking |
| G5 Event entry process | Coach creates slots for all actual starters, then bulk confirms posted results; define treatment of no-show/DQ/WD. | Official module pilot |
| G6 Practice rules | Coach approves drill instructions, target definitions, optional suggestions and low-sample thresholds. | Drill pilot |
| G7 Device rules | Confirm current UIL, local tournament, and school restrictions; default to after-round recording for official competitions. | Tournament usage |
| G8 External integration | Written authorization, documented API/export format, handling and retention terms. | Third-party importer |
| G9 Production access | Human grants deployment approval and ensures adult handoff. | Production deployment |
| G10 Branding | Name fixed as Redhawks Golf. Proposed red/charcoal/white visual theme; obtain permission for official mascot/logo and school branding. | Public-facing branding |
| G11 Historical roster | Decide archive/access/deletion on graduation and transfer; revoke access immediately when required. | Real deployment |
| G12 Age/account administration | Confirm school-approved student account sign-up, consent and eligibility; no assumptions about provider terms or student age. | Real deployment |

## Change procedure
For any change to canonical identity, schema, ranking policy, offline semantics, rule permissions, provider, or billing: add a dated decision, explain why baseline fails, list alternatives, specify backward-compatible migration and rollback, add tests, request approval if changing scope, cost or privacy, and update both spec and agent instructions. Prefer additive changes, never destructive mass migration as an initial approach.
