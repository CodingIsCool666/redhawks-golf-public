import { randomBytes } from "node:crypto";

const projectId = "demo-redhawks-golf";
const authOrigin = "http://127.0.0.1:9099";
const accountsPath =
  "/identitytoolkit.googleapis.com/v1/projects/" + projectId + "/accounts:";
const fixtures = [
  {
    localId: "demo-coach",
    email: "coach@example.test",
    displayName: "Sample Coach",
  },
  {
    localId: "demo-player",
    email: "player@example.test",
    displayName: "Sample Player",
  },
];

async function emulatorRequest(path, options) {
  const response = await fetch(authOrigin + path, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok)
    throw new Error("The Auth emulator returned HTTP " + response.status + ".");
  return response.json();
}

function accountRequest(operation, body) {
  return emulatorRequest(accountsPath + operation, {
    method: "POST",
    headers: {
      authorization: "Bearer owner",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function seed() {
  await emulatorRequest("/emulator/v1/projects/" + projectId + "/config");
  const lookup = await accountRequest("lookup", {
    localId: fixtures.map(({ localId }) => localId),
  });
  const existingUsers = lookup.users ?? [];
  const missing = fixtures.filter((fixture) => {
    const existing = existingUsers.find(
      (user) => user.localId === fixture.localId,
    );
    if (
      existing &&
      (existing.email !== fixture.email || existing.emailVerified !== true)
    ) {
      throw new Error(
        "A demo account conflicts with the seed fixture. Use a fresh emulator session.",
      );
    }
    return !existing;
  });

  if (missing.length > 0) {
    const rawPassword =
      process.env.REDHAWKS_DEMO_PASSWORD ??
      randomBytes(18).toString("base64url");
    if (rawPassword.length < 8)
      throw new Error("Use a demo password with at least eight characters.");

    const result = await accountRequest("batchCreate", {
      allowOverwrite: false,
      sanityCheck: true,
      users: missing.map((fixture) => ({
        ...fixture,
        emailVerified: true,
        rawPassword,
      })),
    });
    if (result.error?.length)
      throw new Error("The emulator could not create all demo accounts.");
  }

  process.stdout.write("Verified Auth fixtures ready for " + projectId + ".\n");
  process.stdout.write(fixtures.map(({ email }) => email).join("\n") + "\n");
}

try {
  await seed();
} catch (error) {
  process.stderr.write(
    "Seed failed. Start the local Auth emulator with npm run emulators. " +
      (error instanceof Error ? error.message : "Unexpected error.") +
      "\n",
  );
  process.exitCode = 1;
}
