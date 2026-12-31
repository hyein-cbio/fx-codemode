# Compatibility testing

This file records compatibility checks against `@opencode/codemode` and the fx CLI. It is not a claim that every platform or Node line in the manifest has been proven.

The current manifest requires Node.js 24 or later, matching `psychoscript`. The verified host below is a regression reference for this tree. It is not a new minimum, and there is no documented fx floor.

## Current checkout

On macOS arm64 with Node **26.15.1**, all 54 tests passed via npm test on
both CodeMode **2.6.6** (psychoscript **0.20.0**) and **2.4.3** (isolated
no-save install). The stdio tests check that inspection retains comparison
operands, comparisons do not call extension or workspace functions, and a
successful workspace call is recorded once even if the guest then fails.
Forcing TypeScript parsing and compilation in a disposable **2.6.6** copy
made all four JavaScript regression cases fail as expected.

With a temporary home directory and the **2.6.6** server, fx **0.0.21**
reported ready and listed execute_js, resume_js and inspect_js via fx mcp show.
This discovery check did not repeat the full fx ask probe below.

## Verified fx host (CodeMode 2.7.0)

```json
{
  "fxTag": "v0.0.21",
  "fxVersion": "0.0.21",
  "fxCommit": "1790ba8e60805e815050114481c3110f260ab7d0",
  "fxReleaseId": 488536112
}
```

Checked with `@opencode/codemode` `2.7.0` and `psychoscript` `0.22.0` on Node `v24.24.0` / Linux x86_64. fx `v0.0.21` is the same verified host as the previous CodeMode `2.6.7` record. It is a regression reference, not a minimum. Release: https://github.com/vercel-labs/fx/releases/tag/v0.0.21. Untested fx assets: linux aarch64, macOS aarch64, macOS x86_64.

## Attempt 2026-12-31

- Starting `main`: `3736d5898e7974532e8477c95d3880b99bfa42ce`
- Declared range: `@opencode/codemode` `^2.4.3` (manifest and lockfile root agree)
- Locked CodeMode before this change: `2.6.7` (`psychoscript` `0.20.0`)
- npm `dist-tags.latest` at lookup: `2.7.0` (stable, satisfies `^2.4.3`, greater than `2.6.7`)
- Target CodeMode: `2.7.0`
- Verified host before this change: fx `v0.0.21` (version `0.0.21`, release id `488536112`, peeled commit `1790ba8e60805e815050114481c3110f260ab7d0`). Not a minimum.
- Target fx: `v0.0.21` (unchanged; GitHub latest equals the verified host)
- No open pull request covered these targets
- No documented fx floor

### Provenance

| Artifact | Version | Integrity |
| --- | --- | --- |
| `@opencode/codemode` | 2.6.7 | `sha512-QviqsXeO7X1Xf3BVYgI98/DEwg8lJWHWFl4qUUQCe/ofhOLmthxBDRIpl0rUEHrEZeAV0g/yoc7OwX7Vp2EO0Q==` |
| `@opencode/codemode` | 2.7.0 | `sha512-L3aCsSZfYvcE7eXHk/gCuhZgaCjZ32t2Y6bnrozdpVVe+QniFXRu/6iLIWejgODoWTaFmdpag8DQ5P+9UkoF/Q==` |
| `psychoscript` | 0.20.0 | `sha512-XuQOSsg2hPnbqc6CMougR5RiZTLa+pkvxBtOsqglEUiZ1Ip4cqCEhw9n2REARShZjUlF4NBeI3ArEJ2mEGqYaQ==` |
| `psychoscript` | 0.22.0 | `sha512-/xAt3TPdkwrKZ7LtDYewJLDrqdz2GsGLICc0z/wFL16uFQ1LpsEVJqCDVk0/UVGDzJXzWucsCCfyfzpGXbY0fw==` |
| fx linux x86_64 | tag `v0.0.21` | asset `fx-linux-x86_64.tar.gz` id `903260519`, sha256 `60aed37d851e524c262187e4b7a3403ed6a85581f0dbf735a1f71b01467a22b1` |

Tarballs: `https://registry.npmjs.org/@opencode/codemode/-/codemode-2.6.7.tgz`, `https://registry.npmjs.org/@opencode/codemode/-/codemode-2.7.0.tgz`, `https://registry.npmjs.org/psychoscript/-/psychoscript-0.20.0.tgz`, `https://registry.npmjs.org/psychoscript/-/psychoscript-0.22.0.tgz`. Each packed tarball matched the registry SRI digest before extraction. The fx digest matches the release asset digest and the `.sha256` sidecar. `fx --version` printed `0.0.21`. Node `v24.24.0` linux-x64 matches `https://nodejs.org/dist/v24.24.0/SHASUMS256.txt` (`e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17`). Neither CodeMode package publishes `engines` or `gitHead`. psychoscript `0.22.0` requires Node `>=24` and Bun `>=1.4`, pins `acorn` `8.16.0`, and peers `effect` `^4.1.0`. CodeMode `2.7.0` still depends on `acorn` `8.15.0` and `effect` `4.1.0`.

### What changed, and what was tested

Published CodeMode `2.7.0` differs from `2.6.7` in `package.json` (version and `psychoscript` `0.22.0`), `dist/codemode/scan.js`, and `dist/codemode/tool-schema.js`. Types, exports, README, `codemode.js`, and the other runtime modules are unchanged. Effect and Acorn versions are unchanged. The server and CodeMode still resolve one Effect ESM file.

Behavioral deltas that this server reaches:

- `scan.js` treats a `switch` as one lexical scope and evaluates the discriminant outside that scope. On CodeMode `2.6.7`, `inspect_js` reported `hash` as a global for `switch (1) { case 1: let hash = 1; return hash; }`. On `2.7.0` that scan reports no globals, and a discriminant `switch (search)` still reports `search`. Covered by `test/compat.test.js` and `test/server.test.js`.
- `tool-schema.js` copies a nullable field's description from its one non-null `anyOf`/`oneOf` member, and renders a required-only `anyOf` as the object signature. A loopback OpenAPI fixture produced `label?: string | null` without the member description and `body: unknown` on `2.6.7`, and `nullable label text` plus `id?: string` / `name?: string` on `2.7.0`. Covered by `test/codemode-features.test.js`.
- psychoscript `0.22.0` exposes `AbortController`, `AbortSignal`, and `DOMException`. They are interpreter builtins, not host grants. `fetch`, `process`, `globalThis`, and `EventTarget` stay unknown identifiers. Covered by `test/compat.test.js` and `test/server.test.js`.
- Snapshot `FORMAT` moves from 5 to 6. A snapshot from CodeMode `2.6.7` fails on `2.7.0` with `SnapshotError`: `Invalid snapshot: format 5 is not 6.` The reverse fails with `format 6 is not 5.` Same-version suspend/resume stays covered by `npm test` and the fx probe. Cross-version resume is not a contract.
- CodeMode still passes `maxValueDepth: 256`, so the psychoscript default change from 32 to 256 does not change this server's binding or result caps.

fx `v0.0.21` is unchanged from the previous verified host, so there is no new host tag diff. The host probe still checks project approval, `fx mcp show codemode --json`, toolbox `open`/`run`, arithmetic `42`, runtime version, suspend/resume, and `return process` as an error. `fx mcp call` was not used.

Out of scope: CodeMode `warmup`, unlisted-tool gating, TypeScript as a guest language, experimental sessions, psychoscript streaming-response host handoff, and fx features outside project MCP stdio. No guest grant was added. No server source change was required.

Fail-before, ungated copies of the new assertions on the starting tree (`2.6.7`): AbortController was absent, the switch-case `let hash` scan reported `hash`, the nullable signature omitted `nullable label text`, the required-only `anyOf` signature was `body: unknown`, and `new AbortController()` failed. The same ungated checks passed on `2.7.0`.

### Node 24 lane

Environment: Node `v24.24.0`, npm `11.21.3`, Linux `6.12.120+` x86_64. The server process was that Node binary. npm cache and `HOME` were disposable. Installs used `NPM_CONFIG_ENGINE_STRICT=true npm ci --ignore-scripts --registry=https://registry.npmjs.org/`.

Candidate graph after install:

- `@opencode/codemode@2.7.0`
- `psychoscript@0.22.0` with nested `acorn@8.16.0` and engines `node >=24`
- root `acorn@8.15.0`, `effect@4.1.0`, `@modelcontextprotocol/sdk@1.32.2`, `zod@4.6.7`
- `effect` resolved to `file:///tmp/fx-codemode-run-2026-12-31/cand-install/node_modules/effect/dist/index.js` from the server, CodeMode, and psychoscript

`npm ls --all` exited 0. `npm audit --audit-level=moderate` and `npm audit --omit=dev --audit-level=moderate` both exited 0. Both printed the same pre-existing low advisory `GHSA-fchq-xxfc-3c5m` for `hono` `<4.13.26`. The outputs match because the package has no `devDependencies`. The same two commands on the starting tree also exited 0 with that same low advisory. No moderate or higher finding was present.

`npm test` (`node --test`, unfiltered) on the candidate: exit 0, 60 passed, 0 failed, 0 skipped, duration_ms `16024.51614`. The starting tree (`@opencode/codemode@2.6.7`): exit 0, 56 passed, 0 failed, 0 skipped, duration_ms `12886.24461`. The extra candidate tests are the switch-scope scan, abort builtins, and OpenAPI schema-shape checks.

### fx host on Node 24

Each cell used an isolated `HOME`, the published binary by absolute path, `FX_DISABLE_KEYCHAIN=1`, `FX_AUTO_UPGRADE=0`, `FX_TEST_SKIP_ONBOARDING=1`, `FX_E2E_DISABLE_DOTENV=1`, a fake `AI_GATEWAY_API_KEY`, and a loopback gateway for `/coding-agent/v1/models`, `/coding-agent/v1/credits`, and `/v4/ai/language-model`. The probe ran in a user network namespace with loopback up and non-loopback egress unreachable. No live model was used.

| Cell | Result |
| --- | --- |
| CodeMode 2.6.7 + fx 0.0.21 | Probe exit 0, 8 tool calls, 7 success, 1 error |
| CodeMode 2.7.0 + fx 0.0.21 | Probe exit 0, 8 tool calls, 7 success, 1 error |

On the candidate with fx `0.0.21`: before approval, `fx mcp show codemode --json` was `waiting_for_approval` with no tools, and `fx ask` skipped `codemode`. After `fx mcp approve codemode`, show was `ready` with `execute_js`, `resume_js`, and `inspect_js`. `fx ask --json --auto --no-save` exited 0. Toolbox runs observed arithmetic `42`, `codemodeVersion` `2.7.0`, suspend then resume digest `c0f66f61c9a99fd7f4ab9af4770a7c2024fc3c85ddacbaeef145bf8666086643`, and `return process` with `isError: true`. fx listed that last `mcp_codemode_execute_js` call as `status: error`. The server process was gone after fx exited. The starting cell reported the same behavior for runtime version `2.6.7`.

### Packed bin

`npm pack --dry-run --json --ignore-scripts` lists 16 files: `package.json`, `LICENSE`, `README.md`, and `src/*.js`, including `src/server.js`. It does not list tests, the lockfile, or credentials. A disposable extract with the candidate lockfile staged only in that copy installed with engine-strict `npm ci` on Node 24 (exit 0, CodeMode `2.7.0`). The stdio client against that `src/server.js` listed the three tools, executed `42` with matching text and structured content, reported `codemodeVersion` `2.7.0` from `inspect_js`, returned the `process` reference as an error, and resumed the hasher snapshot. The staged lockfile was not in the tarball.

### Verdict

| Cell | Result |
| --- | --- |
| Node 24 engine-strict install, starting tree and candidate | Exit 0 |
| Node 24 server suite, starting tree CodeMode 2.6.7 | 56 passed, 0 failed, 0 skipped |
| Node 24 server suite, candidate CodeMode 2.7.0 | 60 passed, 0 failed, 0 skipped |
| Node 24 audits, starting tree and candidate | moderate threshold passed; 1 pre-existing low `hono` advisory, both scopes |
| fx 0.0.21 with CodeMode 2.6.7 and 2.7.0 | Host probe passed in both cells |
| Packed bin, candidate, Node 24 | Stdio smoke passed |
| Other fx platforms | Not run |

CodeMode `2.7.0` and fx `v0.0.21` passed on Node 24 / Linux x86_64. fx `v0.0.21` remains the verified host and is not a new minimum.

## Attempt 2026-12-22

- Starting `main`: `e27f20f2f63b5a07fdad4e44159a9a15ace8d008`
- Declared range: `@opencode/codemode` `^2.4.3` (manifest and lockfile root agree)
- Locked CodeMode before this change: `2.6.6` (`psychoscript` `0.20.0`)
- npm `dist-tags.latest` at lookup: `2.6.7` (stable, satisfies `^2.4.3`, greater than `2.6.6`)
- Target CodeMode: `2.6.7`
- Verified host before this change: fx `v0.0.21` (version `0.0.21`, release id `488536112`, peeled commit `1790ba8e60805e815050114481c3110f260ab7d0`). Not a minimum.
- Target fx: `v0.0.21` (unchanged; GitHub latest equals the verified host)
- No open pull request covered these targets
- No documented fx floor

### Provenance

| Artifact | Version | Integrity |
| --- | --- | --- |
| `@opencode/codemode` | 2.6.6 | `sha512-cESBoyGgsOW75dxpFn2S0NUN/Qk4ALMR/KVzZMKUR3EckkHtwgPv+00SnhcYXzqig44aE9BQX540lbam8tDvWQ==` |
| `@opencode/codemode` | 2.6.7 | `sha512-QviqsXeO7X1Xf3BVYgI98/DEwg8lJWHWFl4qUUQCe/ofhOLmthxBDRIpl0rUEHrEZeAV0g/yoc7OwX7Vp2EO0Q==` |
| `psychoscript` | 0.20.0 | `sha512-XuQOSsg2hPnbqc6CMougR5RiZTLa+pkvxBtOsqglEUiZ1Ip4cqCEhw9n2REARShZjUlF4NBeI3ArEJ2mEGqYaQ==` |
| fx linux x86_64 | tag `v0.0.21` | asset `fx-linux-x86_64.tar.gz` id `903260519`, sha256 `60aed37d851e524c262187e4b7a3403ed6a85581f0dbf735a1f71b01467a22b1` |

Tarballs: `https://registry.npmjs.org/@opencode/codemode/-/codemode-2.6.6.tgz`, `https://registry.npmjs.org/@opencode/codemode/-/codemode-2.6.7.tgz`, `https://registry.npmjs.org/psychoscript/-/psychoscript-0.20.0.tgz`. Each packed tarball matched the registry SRI digest before extraction. The fx digest matches the release asset digest and the `.sha256` sidecar. `fx --version` printed `0.0.21`. Node `v24.24.0` linux-x64 matches `https://nodejs.org/dist/v24.24.0/SHASUMS256.txt` (`e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17`). Neither CodeMode package publishes `engines` or `gitHead`. psychoscript `0.20.0` requires Node `>=24` and Bun `>=1.4`, pins `acorn` `8.16.0`, and peers `effect` `^4.1.0`. CodeMode `2.6.7` still depends on `acorn` `8.15.0` and `effect` `4.1.0`.

### What changed, and what was tested

Published CodeMode `2.6.7` differs from `2.6.6` in `package.json` (version only), `dist/codemode/tool-schema.js`, and `dist/codemode/tool-runtime.js`. Types, exports, README, `codemode.js`, `scan.js`, and the other runtime modules are unchanged. `psychoscript` stays `0.20.0`. Snapshot `FORMAT` stays 5. Effect and Acorn versions are unchanged. The server and CodeMode still resolve one Effect ESM file.

Behavioral deltas that this server reaches:

- `tool-schema.js` renders an empty `enum` as `never`. A loopback OpenAPI fixture with `choice: { enum: [] }` produced `choice: ,` on CodeMode `2.6.6` and `choice: never` on `2.6.7`, both in `inspect_js` and in `search()`. Calling that operation with a value still fails. Covered by `test/codemode-features.test.js`. The `never` assertion is gated to CodeMode `2.6.7` and later so older locked or isolated installs keep their previous catalog text.
- `tool-runtime.js` rewrites an `UnknownTool` message when the closest suggestion equals the missing path. Guest calls used by this server still report paths such as `workspace.reads`, and the suggestion remains `tools.workspace.read`. Those messages matched on `2.6.6` and `2.6.7`. `test/workspace.test.js` asserts the error kind, the suggestion, and that no workspace tool ran.

fx `v0.0.21` is unchanged from the previous verified host, so there is no new host tag diff. The host probe still checks project approval, `fx mcp show codemode --json`, toolbox `open`/`run`, arithmetic `42`, runtime version, suspend/resume, and `return process` as an error. `fx mcp call` was not used.

Out of scope: CodeMode `warmup`, unlisted-tool gating, TypeScript as a guest language, experimental sessions, and fx features outside project MCP stdio. No guest grant was added. No server source change was required.

### Node 24 lane

Environment: Node `v24.24.0`, npm `11.21.3`, Linux `6.12.120+` x86_64. The server process was that Node binary. npm cache and `HOME` were disposable. Installs used `NPM_CONFIG_ENGINE_STRICT=true npm ci --ignore-scripts --registry=https://registry.npmjs.org/`.

Candidate graph after install:

- `@opencode/codemode@2.6.7`
- `psychoscript@0.20.0` with nested `acorn@8.16.0` and engines `node >=24`
- root `acorn@8.15.0`, `effect@4.1.0`, `@modelcontextprotocol/sdk@1.32.2`, `zod@4.6.7`
- `effect` resolved to `file:///tmp/fx-codemode-run-2026-12-22/cand-install/node_modules/effect/dist/index.js` from the server, CodeMode, and psychoscript

`npm ls --all` exited 0. `npm audit --audit-level=moderate` and `npm audit --omit=dev --audit-level=moderate` both printed `found 0 vulnerabilities` (exit 0). The outputs match because the package has no `devDependencies`. The same two commands on the starting tree also printed `found 0 vulnerabilities`.

`npm test` (`node --test`, unfiltered) on the candidate: exit 0, 56 passed, 0 failed, 0 skipped, duration_ms `13165.766611`. The starting tree (`@opencode/codemode@2.6.6`): exit 0, 54 passed, 0 failed, 0 skipped, duration_ms `13178.247901`. The extra candidate tests are the empty-enum catalog check and the unknown workspace tool check.

### fx host on Node 24

Each cell used an isolated `HOME`, the published binary by absolute path, `FX_DISABLE_KEYCHAIN=1`, `FX_AUTO_UPGRADE=0`, `FX_TEST_SKIP_ONBOARDING=1`, `FX_E2E_DISABLE_DOTENV=1`, and a loopback gateway for `/coding-agent/v1/models` and `/v4/ai/language-model`. The probe ran in a user network namespace with loopback up and non-loopback egress unreachable. No live model was used.

| Cell | Result |
| --- | --- |
| CodeMode 2.6.6 + fx 0.0.21 | Probe exit 0, 10 tool calls, 9 success, 1 error |
| CodeMode 2.6.7 + fx 0.0.21 | Probe exit 0, 10 tool calls, 9 success, 1 error |

On the candidate with fx `0.0.21`: before approval, `fx mcp show codemode --json` was `waiting_for_approval` with no tools, and `fx ask` skipped `codemode`. After `fx mcp approve codemode`, show was `ready` with `execute_js`, `resume_js`, and `inspect_js`. `fx ask --json --auto --no-save` exited 0. Toolbox runs observed arithmetic `42`, `codemodeVersion` `2.6.7`, suspend then resume digest `c0f66f61c9a99fd7f4ab9af4770a7c2024fc3c85ddacbaeef145bf8666086643`, and `return process` with `isError: true`. fx listed that last `mcp_codemode_execute_js` call as `status: error`. The server process was gone after fx exited. The starting cell reported the same behavior for runtime version `2.6.6`.

### Packed bin

`npm pack --dry-run --json --ignore-scripts` lists 16 files: `package.json`, `LICENSE`, `README.md`, and `src/*.js`, including `src/server.js`. It does not list tests, the lockfile, or credentials. A disposable extract with the candidate lockfile staged only in that copy installed with engine-strict `npm ci` on Node 24 (exit 0, CodeMode `2.6.7`). The stdio client against that `src/server.js` listed the three tools, executed `42` with matching text and structured content, reported `codemodeVersion` `2.6.7` from `inspect_js`, returned the `process` reference as an error, and resumed the hasher snapshot. The staged lockfile was not in the tarball.

### Verdict

| Cell | Result |
| --- | --- |
| Node 24 engine-strict install, starting tree and candidate | Exit 0 |
| Node 24 server suite, starting tree CodeMode 2.6.6 | 54 passed, 0 failed, 0 skipped |
| Node 24 server suite, candidate CodeMode 2.6.7 | 56 passed, 0 failed, 0 skipped |
| Node 24 audits, starting tree and candidate | 0 vulnerabilities, both scopes |
| fx 0.0.21 with CodeMode 2.6.6 and 2.6.7 | Host probe passed in both cells |
| Packed bin, candidate, Node 24 | Stdio smoke passed |
| Other fx platforms | Not run |

CodeMode `2.6.7` and fx `v0.0.21` passed on Node 24 / Linux x86_64. fx `v0.0.21` remains the verified host and is not a new minimum.

## Attempt 2026-12-19

- Starting `main`: `38b318d392d20fad4f9ce9054d7458d97ed5ddba`
- Declared range: `@opencode/codemode` `^2.4.3` (manifest and lockfile root agree)
- Locked CodeMode before this change: `2.5.1` (`psychoscript` `0.16.0`)
- npm `dist-tags.latest` at lookup: `2.6.4` (stable, satisfies `^2.4.3`, greater than `2.5.1`)
- Target CodeMode: `2.6.4`
- Verified host before this change: fx `v0.0.20` (version `0.0.20`, release id `475925034`, peeled commit `1da8221cafc4df7893d5afd78ede6b93f1413837`). Not a minimum.
- Target fx: `v0.0.21` (version `0.0.21`, release id `488536112`, peeled commit `1790ba8e60805e815050114481c3110f260ab7d0`)
- No open pull request covered these targets
- No documented fx floor

### Provenance

| Artifact | Version | Integrity |
| --- | --- | --- |
| `@opencode/codemode` | 2.5.1 | `sha512-vgbMYmYFJ7jTCFt22TzOGBSw7rgTa1xKlEkhXaUlBm/AvSg0sxh0mV/aAr3JCV5xSi66aMUSIi04ln0LCU8NiA==` |
| `@opencode/codemode` | 2.6.4 | `sha512-28aLvT+yInsXJbSyMqlNGIgyjSMWkpiD4gektCc2GRZC4ymz+bPC9J6PK+2WURMiby7uQ9xmkcm63Ht0O7jAbg==` |
| `psychoscript` | 0.16.0 | `sha512-0Wf+o5kut5kLbILX58RqNoF61rqwwD7wdhqPhoVO1oyaDB22Gkn+6Iuz4oABty1hGTZiPunpF0jSN6TlqFrQxg==` |
| `psychoscript` | 0.20.0 | `sha512-XuQOSsg2hPnbqc6CMougR5RiZTLa+pkvxBtOsqglEUiZ1Ip4cqCEhw9n2REARShZjUlF4NBeI3ArEJ2mEGqYaQ==` |
| fx linux x86_64 | tag `v0.0.20` | asset `fx-linux-x86_64.tar.gz` id `857606663`, sha256 `20bd61ac3d0558344d540f114d05088fc9f9f4cfeacfed394e785c9ac5af684a` |
| fx linux x86_64 | tag `v0.0.21` | asset `fx-linux-x86_64.tar.gz` id `903260519`, sha256 `60aed37d851e524c262187e4b7a3403ed6a85581f0dbf735a1f71b01467a22b1` |

Tarballs: `https://registry.npmjs.org/@opencode/codemode/-/codemode-2.5.1.tgz`, `https://registry.npmjs.org/@opencode/codemode/-/codemode-2.6.4.tgz`, `https://registry.npmjs.org/psychoscript/-/psychoscript-0.16.0.tgz`, `https://registry.npmjs.org/psychoscript/-/psychoscript-0.20.0.tgz`. Each packed tarball matched the registry SRI digest before extraction. Both fx digests match the release asset digest and the `.sha256` sidecar. `fx --version` printed `0.0.20` and `0.0.21`. Node `v24.24.0` linux-x64 matches `https://nodejs.org/dist/v24.24.0/SHASUMS256.txt` (`e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17`). Neither CodeMode package publishes `engines` or `gitHead`. Both psychoscript releases require Node `>=24` and Bun `>=1.4`, pin `acorn` `8.16.0`, and peer `effect` `^4.1.0`. CodeMode `2.6.4` still depends on `acorn` `8.15.0` and `effect` `4.1.0`.

### What changed, and what was tested

CodeMode `2.6.4` keeps `effect` `4.1.0` and `acorn` `8.15.0`. It moves the interpreter to `psychoscript` `0.20.0`. Published files that differ from `2.5.1`: `dist/codemode/codemode.js`, `codemode.d.ts`, `scan.js`, `tool-runtime.js`, `tool-runtime.d.ts`, `dist/index.js`, `index.d.ts`, `README.md`, and `package.json`.

Behavioral deltas that this server reaches:

- CodeMode now builds the interpreter with `typescript: true`, and `scanTools` parses with `{ typescript: true }`. Direct CodeMode can run `const x: number = 1; return x;`. This server still parses guest source with root Acorn and, for `inspect_js`, with psychoscript `parseProgram` without TypeScript. `execute_js` and `inspect_js` reject that source as `ParseError`. Covered by `test/server.test.js`.
- TypeScript erasure also changes some valid JavaScript. Before the adapter, `class Config { readonly` followed by `enabled = true }` returned `["readonly","enabled"]` on CodeMode `2.5.1` and `["enabled"]` on `2.6.4`. `const a = 1, b = 2, min = 0; return a < b > (min);` returned `true` on `2.5.1` and failed with `a is not a function` on `2.6.4`. Both inputs pass the Acorn gate. `execute_js` now compiles accepted source with psychoscript `Runtime.compile` in JavaScript mode and passes that `Script` to `CodeMode.program`, so CodeMode does not reparse it as TypeScript. After the adapter, both programs match the `2.5.1` results. Covered by `test/server.test.js`.
- psychoscript `0.20.0` exposes the typed-array constructors `Int8Array`, `Uint8ClampedArray`, `Int16Array`, `Uint16Array`, `Int32Array`, `Uint32Array`, `Float16Array`, `Float32Array`, `Float64Array`, `BigInt64Array`, and `BigUint64Array`. They are interpreter builtins, not host grants. `globalThis` stays absent, and `return globalThis` is an unknown identifier. Covered by `test/compat.test.js` and `test/server.test.js`.
- Snapshot `FORMAT` stays 5. A snapshot from CodeMode `2.5.1` / psychoscript `0.16.0` (build `e0febec91949bea7`) fails on `2.6.4` / `0.20.0` (build `067991b7e834f44a`) with `SnapshotError`: `This state was saved by another psychoscript build`. Same-version suspend/resume stays covered by `npm test` and the fx probe. Cross-version resume is not a contract.
- `CodeMode.make` in `src/worker.js` still passes tools, extensions, hooks, and limits. New CodeMode options (`warmup`, `unlisted`, session `globalObject`) are unused. Existing Effect interop, scan, Hasher suspend/resume, and stdio tests still apply. Root `acorn` stays `8.15.0`.

fx `v0.0.21` compared with tag `v0.0.20`: `fx mcp --help` is unchanged. Project approval is still required. Unapproved `fx mcp show codemode --json` reports `waiting_for_approval` and exits 1 on both releases. After `fx mcp approve codemode`, show is `ready` with `execute_js`, `resume_js`, and `inspect_js`. Ask still uses toolbox `open` then `run` for `mcp_codemode_execute_js`, `mcp_codemode_inspect_js`, and `mcp_codemode_resume_js`. Tool-alias hashing changed for overlapping or long names; these three names stayed the plain `mcp_codemode_*` aliases in the probe. `fx mcp call` was not used. Host diffs that this server does not depend on include elicitation, HTTP login, menu presentation, and built-in tool placement words (`on_demand` / `always`).

Out of scope: CodeMode `warmup`, unlisted-tool gating, TypeScript as a guest language, experimental sessions, and fx features outside project MCP stdio. No guest grant was added. The server change is the JavaScript compile step in `src/codemode-compat.js` and `src/worker.js`.

### Node 24 lane

Environment: Node `v24.24.0`, npm `11.21.3`, Linux `6.12.120+` x86_64. The server process was that Node binary. npm cache and `HOME` were disposable. Installs used `NPM_CONFIG_ENGINE_STRICT=true npm ci --ignore-scripts --registry=https://registry.npmjs.org/`.

Candidate graph after install:

- `@opencode/codemode@2.6.4`
- `psychoscript@0.20.0` with nested `acorn@8.16.0` and engines `node >=24`
- root `acorn@8.15.0`, `effect@4.1.0`, `@modelcontextprotocol/sdk@1.32.2`, `zod@4.6.7`
- `effect` resolved to `file:///tmp/fx-codemode-run-2026-12-19/cand-install/node_modules/effect/dist/index.js` from the server, `src/worker.js`, CodeMode, and psychoscript

`npm ls --all` exited 0. `npm audit --audit-level=moderate` and `npm audit --omit=dev --audit-level=moderate` both printed `found 0 vulnerabilities` (exit 0). The outputs match because the package has no `devDependencies`. The same two commands on the starting tree also printed `found 0 vulnerabilities`.

`npm test` (`node --test`, unfiltered) on the candidate after the JavaScript compile fix: exit 0, 51 passed, 0 failed, 0 skipped, duration_ms `11105.904538`. The starting tree (`@opencode/codemode@2.5.1`): first run exit 1, 47 passed, 1 failed, 0 skipped. The failure was `OpenAPI tools over MCP stdio`, which saw one extra empty `Authorization` header. An immediate retry exited 0, 48 passed, 0 failed, 0 skipped, duration_ms `15846.859867`. The candidate run of that same test passed. The extra candidate tests are the TypeScript gate, the JavaScript-meaning cases, and the typed-array builtins.

### fx hosts on Node 24

Each cell used an isolated `HOME`, the published binary by absolute path, `FX_DISABLE_KEYCHAIN=1`, `FX_AUTO_UPGRADE=0`, `FX_TEST_SKIP_ONBOARDING=1`, `FX_E2E_DISABLE_DOTENV=1`, and a loopback gateway for `/coding-agent/v1/models` and `/v4/ai/language-model`. The probe ran in a user network namespace with loopback up and non-loopback egress unreachable. No live model was used.

| Cell | Result |
| --- | --- |
| CodeMode 2.5.1 + fx 0.0.20 | Probe exit 0 |
| CodeMode 2.5.1 + fx 0.0.21 | Probe exit 0 |
| CodeMode 2.6.4 + fx 0.0.20 | Probe exit 0 |
| CodeMode 2.6.4 + fx 0.0.21 | Probe exit 0 |

On the candidate with fx `0.0.21`: before approval, `fx mcp show codemode --json` was `waiting_for_approval` with no tools, and `fx ask` did not execute guest code. After `fx mcp approve codemode`, show was `ready` with `execute_js`, `resume_js`, and `inspect_js`. `fx ask --json --auto --no-save` exited 0. Toolbox runs observed arithmetic `42`, `codemodeVersion` `2.6.4`, suspend then resume digest `c0f66f61c9a99fd7f4ab9af4770a7c2024fc3c85ddacbaeef145bf8666086643`, and `return process` with `isError: true`. fx listed that last `mcp_codemode_execute_js` call as `status: error`. The server process was gone after fx exited. The other three cells reported the same behavior for their runtime version. Each successful probe recorded 8 tool calls: 3 toolbox opens and 5 MCP tool calls, with the process call classified as error.

### Packed bin

`npm pack --dry-run --json --ignore-scripts` lists 16 files: `package.json`, `LICENSE`, `README.md`, and `src/*.js`, including `src/server.js`. It does not list tests, the lockfile, or credentials. A disposable extract with the candidate lockfile staged only in that copy installed with engine-strict `npm ci` on Node 24 (exit 0, CodeMode `2.6.4`). The stdio client against that `src/server.js` listed the three tools, executed `42` with matching text and structured content, reported `codemodeVersion` `2.6.4` from `inspect_js`, returned the `process` reference as an error, and resumed the hasher snapshot. The same packed server returned `["readonly","enabled"]` and `true` for the two JavaScript cases above. The staged lockfile was not in the tarball.

### Verdict

| Cell | Result |
| --- | --- |
| Node 24 engine-strict install, starting tree and candidate | Exit 0 |
| Node 24 server suite, starting tree CodeMode 2.5.1 | Retry: 48 passed, 0 failed, 0 skipped |
| Node 24 server suite, candidate CodeMode 2.6.4 | 51 passed, 0 failed, 0 skipped |
| Node 24 audits, starting tree and candidate | 0 vulnerabilities, both scopes |
| fx 0.0.20 and 0.0.21 with CodeMode 2.5.1 and 2.6.4 | Host probe passed in all four cells. The two CodeMode 2.6.4 cells were rerun after the JavaScript compile fix and exited 0. |
| Packed bin, candidate, Node 24 | Stdio smoke passed |
| Other fx platforms | Not run |

CodeMode `2.6.4` and fx `v0.0.21` passed on Node 24 / Linux x86_64. fx `v0.0.20` remains a passed previous host, not a minimum.

## Attempt 2026-12-10

- Starting `main`: `02d74b413c238b2a42f2e4944e1eb10d745cf0aa`
- Declared range: `@opencode/codemode` `^2.4.3` (manifest and lockfile root agree)
- Locked CodeMode before this change: `2.5.0` (`psychoscript` `0.15.0`)
- npm `dist-tags.latest` at lookup: `2.5.1` (stable, satisfies `^2.4.3`, greater than `2.5.0`)
- Target CodeMode: `2.5.1`
- Documented passing host from the 2026-12-09 record: fx `v0.0.19` (not a machine-readable `Verified fx host` record on that date, and not a minimum)
- Target fx: `v0.0.20` (version `0.0.20`, release id `475925034`, peeled commit `1da8221cafc4df7893d5afd78ede6b93f1413837`)
- No open pull request covered these targets
- No documented fx floor

### Provenance

| Artifact | Version | Integrity |
| --- | --- | --- |
| `@opencode/codemode` | 2.5.0 | `sha512-pcuQM6zz8XRPzl/fIC+DfwlN4fu0q2iDJKB9lkuCVMvW5/rvPCBKyemtEn/ytil1jLLJJlxzMkxYBkwKuZBmTQ==` |
| `@opencode/codemode` | 2.5.1 | `sha512-vgbMYmYFJ7jTCFt22TzOGBSw7rgTa1xKlEkhXaUlBm/AvSg0sxh0mV/aAr3JCV5xSi66aMUSIi04ln0LCU8NiA==` |
| `psychoscript` | 0.15.0 | `sha512-OgJ860QthpB8zK8VqXEWkV2RGmsZWiVLj6aXx2uJT2DkosjYAgvIWF6vDjr6h+b85oKDFADZV1YJjNjIv6cj8w==` |
| `psychoscript` | 0.16.0 | `sha512-0Wf+o5kut5kLbILX58RqNoF61rqwwD7wdhqPhoVO1oyaDB22Gkn+6Iuz4oABty1hGTZiPunpF0jSN6TlqFrQxg==` |
| fx linux x86_64 | tag `v0.0.19` | asset `fx-linux-x86_64.tar.gz` id `851748220`, sha256 `dd581d9b359150843351428a43fb69bd7837fc94598059c3b4878a638a264cc6` |
| fx linux x86_64 | tag `v0.0.20` | asset `fx-linux-x86_64.tar.gz` id `857606663`, sha256 `20bd61ac3d0558344d540f114d05088fc9f9f4cfeacfed394e785c9ac5af684a` |

Both fx digests match the release asset digest and the `.sha256` sidecar. `fx --version` printed `0.0.19` and `0.0.20`. Node `v24.24.0` linux-x64 matches `https://nodejs.org/dist/v24.24.0/SHASUMS256.txt` (`e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17`). Neither CodeMode package publishes `engines` or `gitHead`. Both psychoscript releases require Node `>=24` and Bun `>=1.4`, and peer `effect` `^4.1.0`.

### What changed, and what was tested

CodeMode `2.5.1` keeps `effect` `4.1.0` and `acorn` `8.15.0`. It moves the interpreter to `psychoscript` `0.16.0`, which still pins `acorn` `8.16.0`. Published `scan.js`, `extension.js`, `tool.js`, and the OpenAPI sources are unchanged. `codemode.js` adds experimental `session.trim`. psychoscript adds `Host.getter` and session trim. The server does not call either, so guest grants stay the same. `dist/runtime/globals.js` is unchanged, so the builtin name set is unchanged. `Host.fn` options used by `hash.Hasher` are unchanged.

`psychoscript` snapshot `FORMAT` moves from 4 to 5. The package README says another build rejects a snapshot. A format 4 snapshot resumes on `2.5.0` and fails on `2.5.1` with `SnapshotError`: `Invalid snapshot: format 4 is not 5.` A format 5 snapshot resumes on `2.5.1` and fails on `2.5.0` with `format 5 is not 4.` Same-version suspend/resume stays covered by `npm test`. Cross-version resume is not a contract, so no compatibility test was added.

fx `v0.0.20` compared with tag `v0.0.19` (`8f46e26e1d69e1843ed7f0c77c114f24ff48b0a9`): `fx mcp` help is unchanged. Project `.mcp.json` loading still accepts a small regular file and skips a link, a non-file, or a file over 1 MiB, with a clearer diagnostic. The ask path still uses `FX_GATEWAY_CHAT_URL` `/v4/ai/language-model`, toolbox `open` then `run`, and `fx mcp approve`. Host diffs that this server does not depend on: connect-status wording, MCP login drop, shared tool-input repair, and `fx mcp call` access isolation. `fx mcp call` was not used.

Out of scope: `Host.getter`, experimental `session.trim`, Google sign-in, themes, and ACP. No guest grant was added. No server source change was required.

### Node 24 lane

Environment: Node `v24.24.0`, npm `11.21.3`, Linux x86_64. The server process was that Node binary. npm cache and `HOME` were disposable. Installs used `NPM_CONFIG_ENGINE_STRICT=true npm ci --ignore-scripts --registry=https://registry.npmjs.org/`.

Candidate graph after install:

- `@opencode/codemode@2.5.1`
- `psychoscript@0.16.0` with nested `acorn@8.16.0` and engines `node >=24`
- root `acorn@8.15.0`, `effect@4.1.0`, `@modelcontextprotocol/sdk@1.32.2`, `zod@4.6.7`
- `effect` resolved to `file:///tmp/fx-run/work/node_modules/effect/dist/index.js` from the server, `src/worker.js`, CodeMode, and psychoscript

`npm audit --audit-level=moderate` and `npm audit --omit=dev --audit-level=moderate` both printed `found 0 vulnerabilities` (exit 0). The outputs match because the package has no `devDependencies`. The same two commands on the starting tree also printed `found 0 vulnerabilities`.

`npm test` (`node --test`, unfiltered) on the candidate: exit 0, 48 passed, 0 failed, 0 skipped. The starting tree (`@opencode/codemode@2.5.0`): exit 0, 48 passed, 0 failed, 0 skipped. Existing assertions cover scan, Hasher suspend/resume, Effect interop, and the stdio tools. No test file changed.

### fx hosts on Node 24

Each cell used an isolated `HOME`, the published binary by absolute path, `FX_DISABLE_KEYCHAIN=1`, `FX_AUTO_UPGRADE=0`, `FX_TEST_SKIP_ONBOARDING=1`, `FX_E2E_DISABLE_DOTENV=1`, and a loopback gateway for `/coding-agent/v1/models` and `/v4/ai/language-model`. Non-loopback egress was unreachable. No live model was used.

| Cell | Result |
| --- | --- |
| CodeMode 2.5.0 + fx 0.0.19 | Probe exit 0 |
| CodeMode 2.5.0 + fx 0.0.20 | Probe exit 0 |
| CodeMode 2.5.1 + fx 0.0.19 | Probe exit 0 |
| CodeMode 2.5.1 + fx 0.0.20 | Probe exit 0 |

On the candidate with fx `0.0.20`: before approval, `fx mcp show codemode --json` was `waiting_for_approval` with no tools, and `fx ask` skipped `codemode`. After `fx mcp approve codemode`, show was `ready` with `execute_js`, `resume_js`, and `inspect_js` (protocol `2025-11-25`). `fx ask --json --auto --no-save` exited 0. Toolbox runs observed arithmetic `42`, `codemodeVersion` `2.5.1`, suspend then resume sum `179999700000` and digest `c0f66f61c9a99fd7f4ab9af4770a7c2024fc3c85ddacbaeef145bf8666086643`, and `return process` with `isError: true`. fx listed that last `mcp_codemode_execute_js` call as `status: error`. The server process was gone after fx exited. The other three cells reported the same behavior for their runtime version.

### Packed bin

`npm pack --dry-run --json --ignore-scripts` lists 16 files: `package.json`, `LICENSE`, `README.md`, and `src/*.js`, including `src/server.js`. It does not list tests, the lockfile, or credentials. A disposable extract with the candidate lockfile staged only in that copy installed with engine-strict `npm ci` on Node 24 (exit 0, CodeMode `2.5.1`). The stdio client against that `src/server.js` listed the three tools, executed `42` with matching text and structured content, reported `codemodeVersion` `2.5.1` from `inspect_js`, returned the `process` reference as an error, and resumed the hasher snapshot.

## Attempt 2026-12-09

- Starting `main`: `896fdf933c611632bd3d5dda989f2077b842e8e4`
- Declared range: `@opencode/codemode` `^2.4.3` (manifest and lockfile root agree)
- Locked CodeMode before this change: `2.4.3`
- npm `dist-tags.latest` at lookup: `2.5.0` (stable, satisfies `^2.4.3`)
- Target CodeMode: `2.5.0`
- fx: bootstrap. No `Verified fx host` record and no documented minimum host with a passing check for an exact release. Published stable release `v0.0.19` (version `0.0.19`, release id `474164706`, peeled commit `8f46e26e1d69e1843ed7f0c77c114f24ff48b0a9`)
- No open pull request already covered these targets
- Host matrix: target `0.0.19` only. No previous verified host and no separate floor

### Provenance

| Artifact | Version | Integrity |
| --- | --- | --- |
| `@opencode/codemode` | 2.4.3 | `sha512-qHn2i6c/AH0Cf5cpyC8dy/1R/MG2HoMol63nrRFi5HmRZFLf7CtSAuX2xGoVUA4dmVjJ3lQNkIVek0DV3q+l8A==` |
| `@opencode/codemode` | 2.5.0 | `sha512-pcuQM6zz8XRPzl/fIC+DfwlN4fu0q2iDJKB9lkuCVMvW5/rvPCBKyemtEn/ytil1jLLJJlxzMkxYBkwKuZBmTQ==` |
| `psychoscript` | 0.3.0 | `sha512-S4VohBlR6aXJtitKUZaYJ0OYs7AHjdKqBGYEL+6YoMU0oBFiVTFw8vTPrFujKBRuhjtj5kNu69CCJ/MBk4eM2g==` |
| `psychoscript` | 0.15.0 | `sha512-OgJ860QthpB8zK8VqXEWkV2RGmsZWiVLj6aXx2uJT2DkosjYAgvIWF6vDjr6h+b85oKDFADZV1YJjNjIv6cj8w==` |
| `acorn` (root and CodeMode) | 8.15.0 | `sha512-NZyJarBfL7nWwIq+FDL6Zp/yHEhePMNnnJ0y3qfieCrmNvYct8uvtiV41UvlSe6apAfk0fY1FbWx+NwfmpvtTg==` |
| `acorn` (nested under psychoscript 0.15.0) | 8.16.0 | `sha512-UVJyE9MttOsBQIDKw1skb9nAwQuR5wuGD3+82K6JgJlm/Y+KI92oNsMNGZCYdDsVtRHSak0pcV5Dno5+4jh9sw==` |
| fx linux x86_64 | tag `v0.0.19` | asset `fx-linux-x86_64.tar.gz` id `851748220`, sha256 `dd581d9b359150843351428a43fb69bd7837fc94598059c3b4878a638a264cc6` (matches the release asset digest and the `.sha256` sidecar) |

`fx --version` on the extracted binary printed `0.0.19`. Node `v24.24.0` was checked against `https://nodejs.org/dist/v24.24.0/SHASUMS256.txt` (`e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17`).

Neither CodeMode package publishes `engines` or `gitHead`. Both `psychoscript` releases require Node `>=24` and Bun `>=1.4`, and peer `effect` `^4.1.0`.

### What changed, and what was tested

CodeMode `2.5.0` keeps `effect` `4.1.0` and its own `acorn` `8.15.0`. It moves the interpreter to `psychoscript` `0.15.0`, which pins `acorn` `8.16.0`. Acorn `8.16.0` adds a `commonjs` source type, Unicode 17, and fixes around `using` / `await using`. The server's size check still parses with root Acorn `8.15.0`. Execution and `scanProgram` use psychoscript's parser. That split is an upstream constraint, not a root Acorn upgrade.

Behavioral deltas that this server reaches:

- `CodeMode.scanProgram` takes a parsed Acorn program. Passing the source string throws `TypeError: container.body is not iterable`. `scanGuestProgram` parses with `psychoscript` `parseProgram` on `2.5.0` and still passes a string on `2.4.x`. Covered by `test/compat.test.js` and the stdio `inspect_js` scan.
- `Extension.async`, `Extension.constructible`, and extension-level `snapshot` hooks are gone. A plain `async` function is still asynchronous. `hash.Hasher` is a `Host.fn` with `constructible: true` and its own snapshot hooks. Covered by `test/config-extensions.test.js`, the stdio suspend/resume test, and the fx resume probe (SHA-256 of `part1-part2`).
- `experimental.session` is new and is not wired into the guest. Builtin names gained `ArrayBuffer`, `Uint8Array`, and `DataView`. They do not include `fs`, `process`, `fetch`, or `child_process`. Covered by `test/compat.test.js`.
- Snapshot bytes are build-specific. A snapshot from `psychoscript` `0.3.0` (format 3) resumed on that runtime and failed on `0.15.0` with `SnapshotError`: `Invalid snapshot: format 3 is not 4.` Same-version suspend/resume is covered. Cross-version resume is not a contract.
- fx `v0.0.19` loads project `.mcp.json` over stdio, keeps an unapproved server unused (`waiting_for_approval`), and invokes MCP tools through the `toolbox` tool (`open`, then `run`). There was no older verified fx tag to diff. The pinned tag's e2e helpers (`tests/e2e/mcp-stdio.test.ts`, `tests/e2e/tmux-helpers.ts`) define the offline gateway used below.

Out of scope: experimental sessions, `Host.durableFn` / `Host.namespace`, fx themes, auto-upgrade, and provider sign-in. No guest grant was added.

### Historical Node 22 checks

The starting tree and initial candidate declared `engines.node` as `>=22`. The locked interpreter already required Node 24.

Unchanged `main` (`psychoscript@0.3.0`), Node `v22.23.5`, npm `11.21.1`:

```sh
NPM_CONFIG_ENGINE_STRICT=true npm ci --ignore-scripts --registry=https://registry.npmjs.org/
```

Exit 1. `EBADENGINE`. `psychoscript@0.3.0` requires Node `>=24`. Actual Node `v22.23.5`.

Initial candidate (`psychoscript@0.15.0`), same command and Node:

Exit 1. `EBADENGINE`. `psychoscript@0.15.0` requires Node `>=24`. Actual Node `v22.23.5`.

The project now declares `engines.node` as `>=24` and rejects older versions at server startup.

### Node 24 lane

Environment: Node `v24.24.0`, npm `11.21.3`, Linux `6.18.67+` x86_64. The server process was that Node binary. npm cache and `HOME` were disposable. Installs used `NPM_CONFIG_ENGINE_STRICT=true npm ci --ignore-scripts --registry=https://registry.npmjs.org/`.

Candidate graph after install:

- `@opencode/codemode@2.5.0`
- `psychoscript@0.15.0` with nested `acorn@8.16.0`
- root `acorn@8.15.0`, `effect@4.1.0`, `@modelcontextprotocol/sdk@1.32.2`, `zod@4.6.7`
- `effect` resolved to `file:///workspace/node_modules/effect/dist/index.js` from the server, `src/worker.js`, CodeMode, and psychoscript

`npm audit --audit-level=moderate` and `npm audit --omit=dev --audit-level=moderate` both printed `found 0 vulnerabilities` (exit 0). The outputs match because the package has no `devDependencies`.

`npm test` (`node --test`, unfiltered) on the candidate: exit 0, 48 passed, 0 failed, 0 skipped.

The same suite on unchanged `main` with CodeMode `2.4.3`: exit 0, 47 passed, 0 failed, 0 skipped. The extra test is the non-executing scan.

Fail-before, on this lockfile with the `main` sources and no compatibility edits: exit 1, 47 tests, 20 passed, 27 failed, 0 skipped. `Extension.constructible` is not a function, and `CodeMode.scanProgram` on a string throws. Those failures are the ones the source edits address.

Unchanged `main` audit on Node 24 was also `found 0 vulnerabilities` for both audit commands.

### fx `v0.0.19` on Node 24

Platform tested: linux x86_64. Not tested: linux aarch64, macOS aarch64, macOS x86_64. Those assets exist on the release and were not executed.

The probe used an isolated `HOME`, the published `v0.0.19` binary by absolute path, `FX_DISABLE_KEYCHAIN=1`, `FX_AUTO_UPGRADE=0`, `FX_TEST_SKIP_ONBOARDING=1`, and a loopback gateway that speaks the tag's AI Gateway SSE protocol (`/coding-agent/v1/models`, `/v4/ai/language-model`). No live model or provider credential was used. `.mcp.json` named `codemode` and launched the isolated Node 24 binary on `src/server.js`.

Candidate server:

- Before approval, `fx mcp show codemode --json` reported `status: waiting_for_approval` and no tools. `fx ask` printed `skipped unapproved project MCP servers: codemode`.
- `fx mcp approve codemode` exited 0.
- After approval, show reported `status: ready`, `error: null`, and tools `execute_js`, `resume_js`, `inspect_js`.
- `fx ask --json --auto --no-save` exited 0. Toolbox `run` calls reached `mcp_codemode_execute_js`, `mcp_codemode_inspect_js`, and `mcp_codemode_resume_js`.
- Observed results: arithmetic `42`; `codemodeVersion` `2.5.0` with the workspace catalog and `path` / `hash` extensions; suspend then resume returned sum `179999700000` and digest `c0f66f61c9a99fd7f4ab9af4770a7c2024fc3c85ddacbaeef145bf8666086643`; `return process` came back `isError: true` with `Unknown identifier 'process'`, and fx listed that tool call as `status: error`.

The same probe against unchanged `main` (`@opencode/codemode@2.4.3`, `inspect_js` version `2.4.3`) also exited 0 with the same arithmetic, suspend/resume, and error classification. There is no older fx release in this matrix. Bootstrap does not treat `0.0.19` as a new minimum.

### Packed bin

`npm pack --dry-run --json --ignore-scripts` lists 16 files: `package.json`, `LICENSE`, `README.md`, and the `src/*.js` runtime files, including `src/server.js`. It does not list tests, the lockfile, or credentials. A disposable extract with the candidate lockfile staged only in that copy installed with engine-strict `npm ci` on Node 24 (exit 0, CodeMode `2.5.0`). The stdio client against that `src/server.js` listed the three tools, executed `42` with matching text and structured content, reported `codemodeVersion` `2.5.0` from `inspect_js`, and returned the `process` reference as an error.

### Verdict

| Cell | Result |
| --- | --- |
| Node 22 engine-strict install, `main` and initial candidate | Rejected by `psychoscript`'s Node `>=24` requirement. Node 22 is outside the current engine range. |
| Node 24 server suite, `main` CodeMode 2.4.3 | 47 passed, 0 failed, 0 skipped |
| Node 24 server suite, candidate before the source edits | 20 passed, 27 failed, 0 skipped |
| Node 24 server suite, candidate | 48 passed, 0 failed, 0 skipped |
| Node 24 audits, `main` and candidate | 0 vulnerabilities, both scopes |
| fx 0.0.19 + Node 24 + `main` | Host probe passed |
| fx 0.0.19 + Node 24 + candidate, including packed bin | Host probe and packed stdio smoke passed |
| Other fx platforms | Not run |

CodeMode `2.5.0` and fx `0.0.19` passed the bootstrap check on Node 24 / Linux x86_64 after the scan and Hasher hook edits. This result covers that release, engine and platform combination.
