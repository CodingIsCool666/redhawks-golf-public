import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { extname } from "node:path";
import { parseArgs } from "node:util";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";

const projectId = "demo-redhawks-restore";
const sourceRoot = new URL("../src/", import.meta.url);

async function loadRecovery() {
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        context.parentURL?.startsWith(sourceRoot.href) &&
        specifier.startsWith(".") &&
        extname(specifier) === ""
      ) {
        const target = new URL(specifier + ".ts", context.parentURL);
        if (target.href.startsWith(sourceRoot.href)) {
          return nextResolve(target.href, context);
        }
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    return await import("../src/infrastructure/firebase/seasonRecovery.ts");
  } finally {
    hook.deregister();
  }
}

async function readPackage(path) {
  let text;
  try {
    text = await readFile(path, "utf8");
  } catch {
    throw new Error("The selected season package could not be read.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("The selected file does not contain valid JSON.");
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    options: { apply: { type: "boolean" }, help: { type: "boolean" } },
    allowPositionals: true,
  });
  if (values.help) {
    process.stdout.write(
      "Usage: npm run restore:emulator -- <coach-season.json> [--apply]\n",
    );
    return;
  }
  if (positionals.length !== 1) {
    throw new Error(
      "Select one coach season JSON package. Use --help for usage.",
    );
  }
  const { inspectSeasonPackage, applySeasonRecovery } = await loadRecovery();
  const recovery = inspectSeasonPackage(await readPackage(positionals[0]));
  const summary = { counts: recovery.counts, checksum: recovery.checksum };
  if (!values.apply) {
    process.stdout.write(
      JSON.stringify({ mode: "dry-run", ...summary }, null, 2) + "\n",
    );
    return;
  }

  const match = /^127\.0\.0\.1:(\d{1,5})$/.exec(
    process.env.FIRESTORE_EMULATOR_HOST ?? "",
  );
  const port = Number(match?.[1]);
  if (!match || port < 1 || port > 65535) {
    throw new Error(
      "Set FIRESTORE_EMULATOR_HOST to the loopback address of the recovery emulator.",
    );
  }
  const environment = await initializeTestEnvironment({
    projectId,
    firestore: { host: "127.0.0.1", port },
  });
  try {
    await environment.withSecurityRulesDisabled(async (context) => {
      const outcome = await applySeasonRecovery(context.firestore(), recovery);
      process.stdout.write(
        JSON.stringify(
          { mode: "applied", counts: recovery.counts, ...outcome },
          null,
          2,
        ) + "\n",
      );
    });
  } finally {
    await environment.cleanup();
  }
}

main().catch((error) => {
  const message =
    error instanceof Error ? error.message : "Season recovery failed.";
  process.stderr.write(message + "\n");
  process.exitCode = 1;
});
