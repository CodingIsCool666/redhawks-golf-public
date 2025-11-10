# Redhawks Golf

Redhawks Golf is a private, installable team golf app in development. The M0
preview includes a mobile player scorecard and history, a coach workspace and
roster, and an offline app shell. Every player and score shown in the preview is
fictional.

## Run locally

Use the Node version in `.node-version`, npm 11, and Java 21 or later for the
Firestore emulator. From the repository root:

```sh
npm ci
npm run dev
```

Open the address printed by Vite. The preview uses bundled sample data. Its
Firebase clients initialize only for the loopback emulators and the reserved
`demo-redhawks-golf` project. The scripts load `.env.emulator`; configuration
with a different project or mode fails at startup.

To run the emulators and prepare their two fictional Auth accounts:

```sh
npm run emulators
```

In a second terminal, run `npm run seed:emulator`. For manual Auth testing, set
`REDHAWKS_DEMO_PASSWORD` to a local-only value before the first seed in a fresh
emulator session. Otherwise the script creates a random password and keeps it
out of the logs. Repeat seeding keeps existing accounts and passwords. The
seed has no team access to grant. Firestore Rules deny all client reads and
writes in M0.

## Verify the preview

```sh
npm run format:check
npm run lint
npm run typecheck
npm run test
npm run test:rules
npm run test:integration
npm run build
npx playwright install chromium webkit
npm run test:e2e
```

Use `npm run build` followed by `npm run preview` to try the service worker from
the browser. The preview caches the static shell and bundled example assets.
Use a trusted HTTPS origin to verify installation on a physical iPhone.

The lockfile pins a patched gRPC dependency under Firebase's Firestore package
for emulator-side Node tests. Review the override when upgrading Firebase.

## Project contract

- [Engineering and product spec](docs/ENGINEERING_SPEC.md)
- [Decisions and approvals](docs/DECISIONS.md)
