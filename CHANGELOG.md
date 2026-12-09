# Changelog

## Unreleased

- Require Node.js 24 or later, matching the minimum required by `psychoscript`.
- Resolve `@opencode/codemode` `2.5.0` (from `2.4.3`) inside the existing `^2.4.3` range. The release depends on `psychoscript` `0.15.0` (from `0.3.0`) and a nested `acorn` `8.16.0`. Root `acorn` stays `8.15.0`. `effect` `4.1.0`, `@modelcontextprotocol/sdk` `1.32.2`, and `zod` `4.6.7` are unchanged.
- Follow the CodeMode `2.5.0` static-scan contract: `CodeMode.scanProgram` walks a program parsed by `psychoscript`, and `2.4.x` still receives the source string.
- Keep `hash.Hasher` constructible and snapshot-safe. On `2.5.0` those hooks live on `Host.fn`; on `2.4.x` they stay on the extension.
- Record the Node 24 / fx `v0.0.19` compatibility check in `TESTING.md`. A snapshot saved by `psychoscript` `0.3.0` (format 3) does not resume on `0.15.0` (format 4).
