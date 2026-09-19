import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { build } from "vite";

// Never build over an operator's release or use credentials from their local config.
test("a team build omits the fictional workspace and its cached data", async () => {
  Object.assign(process.env, {
    VITE_FIREBASE_MODE: "hosted",
    VITE_FIREBASE_PROJECT_ID: "redhawks-release-check",
    VITE_FIREBASE_API_KEY: "public-test-key",
    VITE_FIREBASE_APP_ID: "1:123:web:abc",
    VITE_FIREBASE_AUTH_DOMAIN: "redhawks-release-check.firebaseapp.com",
    VITE_FIREBASE_APP_ORIGIN: "https://golf.example.test",
  });
  const outDir = ".artifacts/team-build-check";
  await build({ mode: "hosted", logLevel: "error", build: { outDir } });
  const { hosting } = JSON.parse(
    await readFile(outDir + ".firebase.json", "utf8"),
  );
  assert.equal(hosting.public, "team-build-check");
  assert.ok(!JSON.stringify(hosting.rewrites).includes("preview"));
  const files = (await readdir(outDir + "/assets")).filter((file) =>
    file.endsWith(".js"),
  );
  assert.ok(files.length > 0);
  const scripts = await Promise.all(
    files.map((file) => readFile(outDir + "/assets/" + file, "utf8")),
  );
  const worker = await readFile(outDir + "/sw.js", "utf8");
  const samples =
    /PreviewApp|SampleStats|SampleTeam|PracticePreview|View sample app|sample-up-and-down|Cedar Bluff|Avery Brooks|@example\.test/;
  for (const [index, chunk] of [...scripts, worker].entries()) {
    assert.ok(
      !samples.test(chunk),
      "Unexpected sample in " + (files[index] ?? "sw.js"),
    );
  }
  assert.ok(scripts.some((body) => body.includes("https://golf.example.test")));
  assert.ok(scripts.some((body) => body.includes("Sign in")));
  assert.ok(scripts.some((body) => body.includes("PGA Tour stats")));
});
