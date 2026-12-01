# fx-codemode

A local MCP server that brings the `@opencode/codemode` JavaScript interpreter to `fx`. Run confined programs with `execute_js`, resume suspended snapshots with `resume_js`, or inspect tool catalogs, extensions, and static references with `inspect_js`.

## Getting started

From the project root, with Node.js 22 or later on `PATH`:

```sh
npm ci --ignore-scripts
fx mcp approve codemode
fx mcp show codemode
fx
```

The project's `.mcp.json` starts the server over `stdio` without any personal or machine-specific paths hardcoded. In an interactive `fx` session you can also run `/mcp approve codemode` and `/mcp show codemode`.

The tools appear in `fx` as `mcp_codemode_execute_js`, `mcp_codemode_resume_js`, and `mcp_codemode_inspect_js`.

## Capabilities

### 1. Confined JS interpreter + built-in virtual modules & host extensions

`execute_js` runs the JavaScript subset supported by `@opencode/codemode` (`psychoscript`) with `async`/`await`, promises, JSON `bindings`, `search()`, virtual standard-library modules (`node:url`, `node:util`, `node:buffer`, `node:crypto`), and pure host extensions (`Extension.make`):

- **`path` (`node:path`)**: pure POSIX path utilities (`join`, `resolve`, `relative`, `dirname`, `basename`, `extname`, `normalize`, `parse`, `format`, `isAbsolute`).
- **`hash` (`fx:hash`)**: pure cryptographic helpers (`digest`, `hmac`, async `digestAsync`, and constructible, snapshot-safe `new Hasher(alg)`).

```json
{
  "code": "import path from 'node:path'; import { digestAsync } from 'fx:hash'; return { file: path.join('src', 'server.js'), sha: await digestAsync('sha256', text) };",
  "bindings": { "text": "fx-codemode" },
  "includeExtensionCalls": true
}
```

Pass `extensions: ["path"]` to restrict which host extensions are exposed for a run.

### 2. Read-only workspace tools (`tools.workspace.*`)

Enabled by default against the server working directory (override with `CODEMODE_ROOT`, or disable with `CODEMODE_DISABLE_WORKSPACE=1`). Every path is verified with `realpath` to prevent directory traversal or symlink escapes outside the root, and every tool is marked `Tool.idempotent`:

- `tools.workspace.list({ dir?, recursive?, includeHidden?, maxEntries? })`
- `tools.workspace.stat(path)` (supports freeform string or `{ path }`)
- `tools.workspace.read({ path, startLine?, endLine?, maxBytes? })`
- `tools.workspace.search({ query, dir?, regex?, caseSensitive?, maxMatches?, maxFiles? })`

Example — batch-search and inspect multiple files in a single MCP round-trip:

```js
const hits = await tools.workspace.search({ query: 'TODO' });
const files = [...new Set(hits.matches.map((m) => m.path))];
const stats = await Promise.all(files.map((f) => tools.workspace.stat(f)));
return { count: hits.matches.length, files: stats };
```

### 3. Portable dynamic skill grants (`tools.skills.*`)

No personal skill paths or names are hardcoded. Configure skills via environment variables when desired:

- `CODEMODE_SKILL_DIRS`: `:`-separated (or `;` on Windows) directories containing `<skill-name>/SKILL.md` (directory symlinks to a shared skills folder are supported; the final `SKILL.md` must still be a regular, non-symlink UTF-8 file `<= 32 KiB`).
- `CODEMODE_SKILLS`: JSON object mapping skill names to absolute `SKILL.md` paths (e.g. `{"my-skill":"/abs/path/SKILL.md"}`).

When no skills are configured, `tools.skills` is omitted from the catalog entirely. When configured, `tools.skills.list({})` and `tools.skills.read(name)` expose only the granted names.

### 4. Configurable OpenAPI tools (`tools.api.*`)

Configure OpenAPI 3.x JSON specs via `CODEMODE_OPENAPI_SPECS` (inline JSON or path to a JSON file). Credentials are resolved host-side from environment variables and are never exposed to guest JS or tool signatures:

```json
[
  {
    "name": "petstore",
    "specPath": "/abs/path/to/openapi.json",
    "baseUrl": "https://api.example.test",
    "auth": {
      "bearerAuth": { "type": "bearer", "env": "PETSTORE_API_TOKEN" }
    }
  }
]
```

Operations that `OpenAPI.fromSpec` cannot represent (such as SSE or binary responses) are reported under `openapiSkipped` in `inspect_js`.

### 5. Suspend & resume snapshots (`resume_js`)

Pass `suspendAfterMs` to `execute_js` (or `resume_js`) to suspend execution at a step boundary and return `{ ok: "suspended", snapshot: "<base64>", snapshotBytes }`. Pass that `snapshot` to `resume_js` to continue in a new worker with VM state, local variables, idempotent tools, and snapshot-aware extension values (such as `hash.Hasher`) intact.

### 6. Static inspection (`inspect_js`)

- `inspect_js({})` returns the installed `codemodeVersion`, detected `capabilities`, truthful `catalog`, `searchSignature`, available `extensions`, `virtualModules`, and any `openapiSkipped` operations.
- `inspect_js({ code })` additionally runs `CodeMode.scanProgram` without executing code and returns static `tools`, `toolExpressions`, `modules`, and `globals`.

## Upgrading `@opencode/codemode`

`@opencode/codemode`, `effect`, `acorn`, and `@modelcontextprotocol/sdk` use caret semver ranges (`^`) rather than exact pins, and `src/codemode-compat.js` dynamically detects built-in globals, runtime capabilities, and extension collisions (automatically deferring custom extensions if a future release adds them natively).

To pick up a new `@opencode/codemode` release and verify compatibility:

```sh
npm run update:codemode
```

## Execution, concurrency, and limits

- **Isolation**: Workers run with `env: {}`, `execArgv: []`, and V8 heap limits (`128 MiB` old gen / `32 MiB` young gen). Guest code has no direct access to host `fs`, `child_process`, `process`, `fetch`, or package loaders.
- **Concurrency & queueing**: Up to `CODEMODE_CONCURRENCY` (default `2`, max `8`) workers run in parallel, with a bounded FIFO queue (`CODEMODE_MAX_QUEUE`, default `8`, max `32`) supporting `AbortSignal` cancellation both while queued and while running.
- **Source & binding limits**: Source up to `16 KiB` UTF-8, `4,000` AST nodes, `64` nesting depth. Bindings up to `64 KiB` JSON and `32` levels; reserved names (`tools`, `search`, `__proto__`, `constructor`, `prototype`) and own `__proto__` keys are rejected.
- **Run & output limits**: Defaults `1,500 ms` timeout (ceiling `5,000 ms`), `16` tool calls (ceiling `64`), `8 KiB` output budget, and `8,000 ms` outer worker deadline. When oversized logs are dropped to stay within `8 KiB`, the exact `value` and JSON type are preserved whenever they fit; otherwise a Unicode-safe preview is returned with `truncated: true`.

## Testing

```sh
npm test
```

Runs unit and real `stdio` MCP integration tests covering execution concurrency/queueing/OOM, result capping, workspace tools, portable skills, OpenAPI + host auth, suspend/resume snapshots, and direct `@opencode/codemode` primitives (`Tool.durable`, `Tool.idempotent`, `hooks`, `Extension`, `scanTools`, `toolExpression`).

## License

[MIT](./LICENSE)
