import { registerHooks } from "node:module";

// Superstatic's glob-slash dependency uses filesystem separators for URLs.
if (process.platform === "win32") {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier === "path" &&
        context.parentURL?.endsWith("/node_modules/glob-slash/index.js")
      ) {
        return nextResolve("node:path/posix", context);
      }
      return nextResolve(specifier, context);
    },
  });
}
