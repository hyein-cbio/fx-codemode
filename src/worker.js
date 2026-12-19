import { parentPort, workerData } from 'node:worker_threads';
import {
  compileGuestJavaScript,
  detectCapabilities,
  filterCompatibleExtensions,
  getBuiltinGlobals,
  getCatalog,
  getCodeModeVersion,
  getVirtualModules,
  isErrorOfKind,
  scanGuestProgram,
} from './codemode-compat.js';
import { codeModeLimits, MAX_SNAPSHOT_BYTES } from './limits.js';
import { failure, publicResult } from './result.js';
import { checkSource } from './source.js';

const {
  mode = 'execute',
  code,
  bindings,
  limits,
  extensions: requestedExtensions,
  suspendAfterMs,
  snapshot,
  includeToolCalls,
  includeExtensionCalls,
  config = {},
} = workerData;

function selectExtensions(allExtensions, names) {
  if (names === undefined) return { ok: true, selected: allExtensions };
  const byName = new Map(allExtensions.map((ext) => [ext.name, ext]));
  const selected = [];
  for (const name of names) {
    const ext = byName.get(name);
    if (!ext) {
      return {
        ok: false,
        error: failure('InvalidExtension', `Unknown extension "${name}". Available: ${[...byName.keys()].join(', ')}.`),
      };
    }
    if (!selected.includes(ext)) selected.push(ext);
  }
  return { ok: true, selected };
}

async function run() {
  if (mode !== 'resume' && code !== undefined) {
    const rejection = checkSource(code);
    if (rejection) {
      parentPort.postMessage(publicResult(rejection));
      return;
    }
  }

  const [
    codemodeMod,
    { Effect, Fiber },
    { FetchHttpClient },
    { makeWorkspaceTools },
    { makeSkillTools },
    { makeOpenApiTools },
    { makeDefaultExtensions },
    builtinGlobals,
  ] = await Promise.all([
    import('@opencode/codemode'),
    import('effect'),
    import('effect/http'),
    import('./workspace-tools.js'),
    import('./skill-tools.js'),
    import('./openapi-tools.js'),
    import('./extensions.js'),
    getBuiltinGlobals(),
  ]);

  const { CodeMode, SnapshotError, SuspendError, fromBytes, searchSignature, toBytes, toolExpression } = codemodeMod;
  const capabilities = detectCapabilities(codemodeMod);

  const [workspace, skills, openapi] = await Promise.all([
    makeWorkspaceTools(config.workspaceRoot),
    makeSkillTools({ skillDirs: config.skillDirs, skillFiles: config.skillFiles }),
    makeOpenApiTools(config.openapiSpecs),
  ]);

  const tools = {
    ...(workspace && { workspace }),
    ...(skills && { skills }),
    ...(openapi.namespace && { api: openapi.namespace }),
  };

  const { compatible: allExtensions } = filterCompatibleExtensions(makeDefaultExtensions(), {
    CodeMode,
    builtinGlobals,
  });
  const extSelection = selectExtensions(allExtensions, requestedExtensions);
  if (!extSelection.ok) {
    parentPort.postMessage(publicResult(extSelection.error));
    return;
  }

  const recordedToolCalls = [];
  const recordedExtensionCalls = [];
  const hooks = {
    'tool.after': (call, outcome) => Effect.sync(() => {
      recordedToolCalls.push({ name: call.name, status: outcome.status });
    }),
    'extension.after': (call, outcome) => Effect.sync(() => {
      recordedExtensionCalls.push({ name: `${call.extension}.${call.name}`, status: outcome.status });
    }),
  };

  const runtime = CodeMode.make({
    tools,
    extensions: allExtensions,
    hooks,
    limits: { ...codeModeLimits, ...limits },
  });

  if (mode === 'inspect') {
    const scanGlobals = ['search', ...allExtensions.flatMap((ext) => Object.keys(ext.globals))];
    const scan = code === undefined || !capabilities.scanProgram
      ? undefined
      : await scanGuestProgram(code, scanGlobals);
    const result = scan && !scan.ok
      ? { ok: false, error: scan.error }
      : {
          ok: true,
          value: {
            codemodeVersion: getCodeModeVersion(),
            capabilities,
            catalog: getCatalog(runtime),
            ...(typeof searchSignature === 'string' && { searchSignature }),
            extensions: allExtensions.map((ext) => ({
              name: ext.name,
              globals: Object.keys(ext.globals),
              modules: Object.keys(ext.modules ?? {}),
            })),
            virtualModules: getVirtualModules(builtinGlobals, allExtensions),
            ...(Object.keys(openapi.skipped).length > 0 && { openapiSkipped: openapi.skipped }),
            ...(scan && {
              references: {
                tools: scan.value.tools,
                toolExpressions: typeof toolExpression === 'function'
                  ? scan.value.tools.map((path) => toolExpression(path))
                  : scan.value.tools.map((path) => `tools.${path}`),
                modules: [...scan.value.modules],
                globals: [...scan.value.globals.keys()],
              },
            }),
          },
        };
    parentPort.postMessage(publicResult(result));
    return;
  }

  const runOptions = { extensions: extSelection.selected };

  let programInput = code;
  if (mode !== 'resume' && code !== undefined) {
    const compiled = await compileGuestJavaScript(code);
    if (!compiled.ok) {
      parentPort.postMessage(publicResult(compiled));
      return;
    }
    programInput = compiled.value;
  }

  let program;
  if (mode === 'resume') {
    if (!capabilities.suspend || typeof runtime.resume !== 'function') {
      parentPort.postMessage(publicResult(failure('UnsupportedFeature', 'Installed @opencode/codemode does not support snapshot resume.')));
      return;
    }
    let state;
    try {
      const bytes = Buffer.from(snapshot, 'base64');
      if (bytes.length === 0 || bytes.length > MAX_SNAPSHOT_BYTES) {
        parentPort.postMessage(publicResult(failure('SnapshotError', 'Snapshot is empty or exceeds size limit.')));
        return;
      }
      state = fromBytes(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    } catch (error) {
      parentPort.postMessage(publicResult(failure(
        'SnapshotError',
        error instanceof Error ? error.message : 'Unable to decode snapshot bytes.',
      )));
      return;
    }
    program = runtime.resume(state, runOptions);
  } else {
    program = runtime.program(programInput, bindings, runOptions);
  }

  const executeEffect = suspendAfterMs === undefined || !capabilities.suspend
    ? program.run()
    : Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(program.run());
        const done = yield* Effect.raceFirst(
          Fiber.await(fiber).pipe(Effect.as('done')),
          Effect.sleep(`${suspendAfterMs} millis`).pipe(Effect.as('timer')),
        );
        if (done === 'done') {
          return yield* Fiber.join(fiber);
        }
        const suspended = yield* program.suspend({ maxBytes: MAX_SNAPSHOT_BYTES }).pipe(
          Effect.catchIf(
            (err) => isErrorOfKind(err, SuspendError, 'SuspendError'),
            () => Fiber.join(fiber),
          ),
        );
        yield* Fiber.join(fiber).pipe(Effect.ignore);
        return suspended;
      });

  const handledEffect = executeEffect.pipe(
    Effect.catchIf(
      (err) => isErrorOfKind(err, SnapshotError, 'SnapshotError'),
      (err) => Effect.succeed(failure('SnapshotError', err.message ?? 'Unable to resume snapshot.')),
    ),
  );

  const providedEffect = openapi.hasOpenApi
    ? handledEffect.pipe(Effect.provide(FetchHttpClient.layer))
    : handledEffect;

  const outcome = await Effect.runPromise(providedEffect);

  if (outcome.ok === 'suspended') {
    const bytes = toBytes(outcome.state);
    parentPort.postMessage(publicResult({
      ok: 'suspended',
      snapshot: Buffer.from(bytes).toString('base64'),
      snapshotBytes: bytes.length,
      toolCalls: recordedToolCalls,
      extensionCalls: recordedExtensionCalls,
    }, { includeToolCalls, includeExtensionCalls }));
    return;
  }

  const mergedToolCalls = recordedToolCalls.length > 0 ? recordedToolCalls : outcome.toolCalls;
  parentPort.postMessage(publicResult({
    ...outcome,
    toolCalls: mergedToolCalls,
    extensionCalls: recordedExtensionCalls,
  }, { includeToolCalls, includeExtensionCalls }));
}

await run();
