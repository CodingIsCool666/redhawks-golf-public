import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { extname } from "node:path";
import { test } from "node:test";

const hub = process.env.FIREBASE_EMULATOR_HUB ?? "";
assert.match(hub, /^127\.0\.0\.1:\d+$/, "Start the local Hosting test.");
const registry = await fetch("http://" + hub + "/emulators", {
  signal: AbortSignal.timeout(5_000),
});
assert.equal(registry.status, 200);
const { hosting } = await registry.json();
assert.equal(hosting.host, "127.0.0.1");
assert.ok(Number.isInteger(hosting.port));
const origin = new URL("http://127.0.0.1:" + hosting.port);
const index = await readFile(
  new URL("../dist/index.html", import.meta.url),
  "utf8",
);

function get(path, headers) {
  return fetch(new URL(path, origin), {
    redirect: "error",
    headers,
    signal: AbortSignal.timeout(5_000),
  });
}

function expectSafetyHeaders(response) {
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
}

test("root and pasted coach and player links revalidate the app shell", async () => {
  for (const path of [
    "/",
    "/index.html",
    "/login",
    "/register",
    "/forgot-password",
    "/verify-email",
    "/join",
    "/pending",
    "/access-revoked",
    "/preview",
    "/preview/player/practice/tour?view=approach",
    "/preview/player/practice/swing",
    "/player/practice/swing",
    "/coach/practice/swing",
    "/coach/members",
    "/coach/players/sample-player/practice",
    "/player/stats",
    "/preview/player/practice/assignments/sample-up-and-down",
    "/preview/unknown-route",
  ]) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("cache-control"), "no-cache", path);
    assert.match(response.headers.get("content-type") ?? "", /^text\/html/);
    expectSafetyHeaders(response);
    assert.equal(await response.text(), index, path);
  }
});

test("an unchanged deep link can revalidate with its ETag", async () => {
  const path = "/coach/members";
  const first = await get(path);
  const etag = first.headers.get("etag");
  assert.ok(etag);
  await first.arrayBuffer();
  const again = await get(path, { "If-None-Match": etag });
  assert.equal(again.status, 304);
  assert.equal(again.headers.get("cache-control"), "no-cache");
});

test("hashed bundles are immutable and install files revalidate", async () => {
  const assets = (
    await readdir(new URL("../dist/assets/", import.meta.url))
  ).map((file) => `/assets/${file}`);
  const types = new Map([
    [".js", /javascript/],
    [".css", /^text\/css/],
    [".webp", /^image\/webp/],
    [".mp4", /^video\/mp4/],
    [".wasm", /^application\/wasm/],
    [".task", /^application\/octet-stream/],
    [".woff2", /^font\/woff2/],
  ]);
  for (const extension of types.keys()) {
    assert.ok(
      assets.some((path) => path.endsWith(extension)),
      extension,
    );
  }
  for (const [, path] of index.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
    assert.ok(assets.includes(path), path);
  }

  for (const path of assets) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.equal(
      response.headers.get("cache-control"),
      "public, max-age=31536000, immutable",
      path,
    );
    const type = types.get(extname(path));
    if (type) assert.match(response.headers.get("content-type") ?? "", type);
    if (path.startsWith("/assets/pose-worker-")) {
      assert.match(
        response.headers.get("content-security-policy") ?? "",
        /connect-src 'self'/,
      );
    }
    expectSafetyHeaders(response);
    await response.arrayBuffer();
  }

  for (const [path, type] of [
    ["/sw.js", /javascript/],
    ["/manifest.webmanifest", /^application\/manifest\+json/],
    ["/icons/icon-192.png", /^image\/png/],
    ["/dm-sans-license.txt", /^text\/plain/],
    ["/mediapipe-notice.txt", /^text\/plain/],
    ["/mediapipe-license.txt", /^text\/plain/],
  ]) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("cache-control"), "no-cache", path);
    assert.match(response.headers.get("content-type") ?? "", type, path);
    expectSafetyHeaders(response);
    await response.arrayBuffer();
  }
});

test("asset errors return a file error page with a dedicated cache rule", async () => {
  const errorPage = await get("/404.html");
  assert.equal(errorPage.status, 404);
  assert.equal(errorPage.headers.get("cache-control"), "no-store");
  const errorHtml = await errorPage.text();
  assert.match(errorHtml, /File unavailable/);

  for (const [path, policy] of [
    ["/assets", "no-store"],
    ["/assets/", "no-store"],
    ["/assets/missing-QwErTy12.js", "no-store"],
    ["/assets/subfolder/missing.js", "no-store"],
    ["/icons", "no-cache"],
    ["/icons/", "no-cache"],
    ["/icons/missing-check.png", "no-cache"],
    ["/unknown-route", "no-cache"],
  ]) {
    const response = await get(path);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("cache-control"), policy, path);
    expectSafetyHeaders(response);
    assert.equal(await response.text(), errorHtml, path);
  }
});

test("the generated Hosting configuration stays out of the app payload", async () => {
  for (const path of ["/firebase.json", "/dist.firebase.json"]) {
    const response = await get(path);
    assert.equal(response.status, 404);
    assert.match(response.headers.get("content-type") ?? "", /^text\/html/);
    assert.match(await response.text(), /File unavailable/);
  }
  const worker = await get("/sw.js");
  assert.doesNotMatch(await worker.text(), /firebase\.json/);
});
