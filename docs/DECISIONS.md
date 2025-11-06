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
