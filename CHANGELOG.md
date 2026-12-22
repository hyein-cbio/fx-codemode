# Changelog

## Unreleased

- Resolve `@opencode/codemode` `2.6.7` (from `2.6.6`) inside the existing `^2.4.3` range. That release still depends on `psychoscript` `0.20.0`, `effect` `4.1.0`, and `acorn` `8.15.0`. Root `acorn` stays `8.15.0`, and psychoscript still pins nested `acorn` `8.16.0`. `effect` `4.1.0`, `@modelcontextprotocol/sdk` `1.32.2`, and `zod` `4.6.7` are unchanged.
- Cover the CodeMode `2.6.7` catalog change: an OpenAPI parameter with an empty enum is listed as `never` instead of an empty type, and a value is still rejected. A misspelled workspace tool remains an `UnknownTool` error and does not run the real tool. fx `v0.0.21` remains the verified host on Node 24 / Linux x86_64.
- Update the lockfile to `@opencode/codemode` `2.6.6` within the existing `^2.4.3` range. Explicitly parse JavaScript during inspection as well as execution. Cover comparisons that TypeScript would turn into extension calls.

- Resolve `@opencode/codemode` `2.6.4` (from `2.5.1`) inside the existing `^2.4.3` range. That release depends on `psychoscript` `0.20.0` (from `0.16.0`). Root `acorn` stays `8.15.0`, and psychoscript still pins nested `acorn` `8.16.0`. `effect` `4.1.0`, `@modelcontextprotocol/sdk` `1.32.2`, and `zod` `4.6.7` are unchanged.
- Keep the server's Acorn source gate. CodeMode `2.6.4` can erase TypeScript, and this server still rejects type annotations as `ParseError`. `execute_js` compiles accepted source as JavaScript before CodeMode runs it, so a semicolonless `readonly` class field and a chained comparison keep their JavaScript meaning. The interpreter now exposes the other typed-array constructors; `globalThis` stays unavailable.
- Record fx `v0.0.21` as the verified host on Node 24 / Linux x86_64. fx `v0.0.20` still passes and is not a new minimum. A snapshot from `psychoscript` `0.16.0` does not resume on `0.20.0` because the build id changed. Snapshot format stays 5. Same-version suspend/resume is unchanged.
- Resolve `@opencode/codemode` `2.5.1` (from `2.5.0`) inside the existing `^2.4.3` range. That release depends on `psychoscript` `0.16.0` (from `0.15.0`). Root `acorn` stays `8.15.0`, and psychoscript still pins nested `acorn` `8.16.0`. `effect` `4.1.0`, `@modelcontextprotocol/sdk` `1.32.2`, and `zod` `4.6.7` are unchanged.
- Record fx `v0.0.20` as the verified host on Node 24 / Linux x86_64. fx `v0.0.19` still passes and is not a new minimum. A snapshot from `psychoscript` `0.15.0` (format 4) does not resume on `0.16.0` (format 5), and the reverse also fails. Same-version suspend/resume is unchanged.
- Require Node.js 24 or later, matching the minimum required by `psychoscript`.
- Resolve `@opencode/codemode` `2.5.0` (from `2.4.3`) inside the existing `^2.4.3` range. The release depends on `psychoscript` `0.15.0` (from `0.3.0`) and a nested `acorn` `8.16.0`. Root `acorn` stays `8.15.0`. `effect` `4.1.0`, `@modelcontextprotocol/sdk` `1.32.2`, and `zod` `4.6.7` are unchanged.
- Follow the CodeMode `2.5.0` static-scan contract: `CodeMode.scanProgram` walks a program parsed by `psychoscript`, and `2.4.x` still receives the source string.
- Keep `hash.Hasher` constructible and snapshot-safe. On `2.5.0` those hooks live on `Host.fn`; on `2.4.x` they stay on the extension.
- Record the Node 24 / fx `v0.0.19` compatibility check in `TESTING.md`. A snapshot saved by `psychoscript` `0.3.0` (format 3) does not resume on `0.15.0` (format 4).
