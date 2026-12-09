# Compatibility testing

This file records compatibility checks against `@opencode/codemode` and the fx CLI. It is not a claim that every platform or Node line in the manifest has been proven.

The heading `Verified fx host` is reserved for a run whose required engine and platform cells all passed. This attempt does not use that heading. Node 22 cannot engine-strict install the starting tree or this candidate, and that lane is still required by the manifest.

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

### Node 22 lane

Manifest `engines.node` is `>=22`. The locked interpreter is not installable there.

Unchanged `main` (`psychoscript@0.3.0`), Node `v22.23.5`, npm `11.21.1`:

```sh
NPM_CONFIG_ENGINE_STRICT=true npm ci --ignore-scripts --registry=https://registry.npmjs.org/
```

Exit 1. `EBADENGINE`. `psychoscript@0.3.0` requires Node `>=24`. Actual Node `v22.23.5`.

This candidate (`psychoscript@0.15.0`), same command and Node:

Exit 1. `EBADENGINE`. `psychoscript@0.15.0` requires Node `>=24`. Actual Node `v22.23.5`.

This is the same support-policy conflict on both trees. It is not a regression from `2.5.0`. The suite was not run on Node 22. Passing on Node 24 does not cover this lane. Maintainer decision: raise `engines.node` to `>=24` to match `psychoscript`, or keep the manifest and accept that engine-strict install fails on Node 22. This change does not edit `engines`.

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
| Node 22 engine-strict install, `main` and candidate | Failed. Pre-existing `psychoscript` Node `>=24` requirement. Suite not run. |
| Node 24 server suite, `main` CodeMode 2.4.3 | 47 passed, 0 failed, 0 skipped |
| Node 24 server suite, candidate before the source edits | 20 passed, 27 failed, 0 skipped |
| Node 24 server suite, candidate | 48 passed, 0 failed, 0 skipped |
| Node 24 audits, `main` and candidate | 0 vulnerabilities, both scopes |
| fx 0.0.19 + Node 24 + `main` | Host probe passed |
| fx 0.0.19 + Node 24 + candidate, including packed bin | Host probe and packed stdio smoke passed |
| Other fx platforms | Not run |

CodeMode `2.5.0` and fx `0.0.19` passed on Node 24 / linux x86_64 after the scan and Hasher hook edits. The candidate is not marked verified overall while the Node 22 lane fails. The verified fx host record is unchanged because this repository did not have one, and this attempt does not create one.
