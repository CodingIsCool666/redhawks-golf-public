# Redhawks Golf

Redhawks Golf is a private, installable team golf app. The
app supports verified sign-in, coach approval, a course library, and practice
rounds. Approved players can log a total or a hole-by-hole scorecard and see
their stats. They can also submit scorecards for assigned tournament and
qualifier rounds. Players and coaches can compare scores in separate practice,
tournament and qualifier views. Player stats show a scoring trend and the
coverage behind hole-by-hole measures. Coaches can choose entrants and confirm
posted results for tournaments and qualifiers. **Performance** compares players,
shows the coverage behind team averages and opens the coach ranking workflow.
Coaches can review scoring gaps and confirm an immutable ranking publication
for the audience permitted by team settings.
**Home** opens the next unfinished drill and shows practice progress, the next
assigned tournament, recent scores and the player's authorized rank and sample size.
**Practice** lets players browse drills by skill, check the target and due
date, record a session and review results. Coaches can assign drills to
selected players and open **Assignments → Weekly overview** to check
completion, target hits and each player's first and latest scores.
**Team** holds the published standings, scoring policy and publication dates.
The coach can withdraw a ranking or change who can see the next publication.
**Settings** lets coaches edit current season dates and start a new season while preserving the
previous season’s records. Players can export their own history and coaches
can export an approved season package.

In emulator builds, **View sample app** opens the fictional preview without sign-in. Players can
explore a coach assignment, select a skill photo to filter the drill library,
and open sample sessions and scorecards. Coaches can switch to the sample
roster and round history. See the [design notes](docs/DESIGN_REFERENCE.md)
for a short practice walkthrough.

## Run locally

Use the Node version in `.node-version`, npm 11, and Java 21 or later for the
Firestore emulator. From the repository root:

```sh
npm ci
npm run dev
```

Open the address printed by Vite. The sample screens are available at
`/preview/player/home`. The local scripts load `.env.emulator` and use the
reserved `demo-redhawks-golf` project. Startup checks the project and mode
before connecting to the emulators.

To sign in and exercise team access, start the emulators:

```sh
npm run emulators
```

In a second terminal, run `npm run seed:emulator`. For manual Auth testing, set
`REDHAWKS_DEMO_PASSWORD` to a local-only value before the first seed in a fresh
emulator session. Otherwise the script creates a random password and keeps it
out of the logs. The seed also adds six fictional drill protocols. Repeat
seeding keeps existing accounts, passwords and drill revisions.

Sign in as `coach@example.test` to review requests, manage templates in
**Course library**, schedule rounds in **Events**, or manage drills and
assign them to selected players in **Practice**. The verified
`player@example.test` account can request access once invited through
**Team access → Invite players**. After approval, **Practice**
shows the player's assignments, drill library and saved sessions. Players can
compare their latest and best scores for each drill version. Coaches can see who
completed an assignment, review session dates and check how often players met the
target. To try enrollment, invite and register a fictional account and use the verification
link printed by the Auth emulator.

## Verify the preview

```sh
npm run format:check
npm run lint
npm run typecheck
npm run test
npm run test:rules
npm run test:integration
npm run test:hosting
npm run test:release
npm run build
npx playwright install chromium webkit
npm run test:e2e
```

Use `npm run build` followed by `npm run preview` to try the service worker from
the browser. The preview caches the static shell and bundled example assets.
Use a trusted HTTPS origin to verify installation on a physical iPhone.

The lockfile pins a patched gRPC dependency under Firebase's Firestore package
for emulator-side Node tests. Review the override when upgrading Firebase.

## Build for an approved Firebase project

Use `.env.example` to prepare an ignored `.env.hosted.local`. Set the mode to
`hosted` and copy the public project ID, API key, App ID and Auth domain from
the same Firebase Web app. Set `VITE_FIREBASE_APP_ORIGIN` to the exact allowed
origin, without a trailing slash. For the fictional Cloud rehearsal, use
`http://127.0.0.1:4185` and run these commands.

```sh
npm run build:hosted
npm run preview -- --mode hosted --port 4185
```

For a team release, use the approved HTTPS origin and run only `npm run build:hosted`.
Hosted builds omit the sample workspace. Keep the team configuration out of local testing and CI.
The build writes `.artifacts/hosted` and its matching
`.artifacts/hosted.firebase.json`. Keep them together when preparing a release.
The configuration gives the build's hashed files long cache lifetimes.

## Project contract

- [Engineering and product spec](docs/ENGINEERING_SPEC.md)
- [Decisions and approvals](docs/DECISIONS.md)
- [Design reference and feature notes](docs/DESIGN_REFERENCE.md)
- [Coach and player pilot guide](docs/PILOT_GUIDE.md)
- [Pilot approval review](docs/DECISIONS.md#pilot-review-on-2026-12-07)
