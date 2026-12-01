import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as codemodeMod from '@opencode/codemode';
import { CodeMode, Extension } from '@opencode/codemode';
import { Effect } from 'effect';
import {
  detectCapabilities,
  filterCompatibleExtensions,
  getBuiltinGlobals,
  getCatalog,
  getCodeModeVersion,
  getVirtualModules,
  isErrorOfKind,
  normalizeScanResult,
} from '../src/codemode-compat.js';
import { makeDefaultExtensions } from '../src/extensions.js';

test('reports installed @opencode/codemode version, capabilities, and single-instance Effect interop', async () => {
  const version = getCodeModeVersion();
  assert.match(version, /^\d+\.\d+\.\d+/);

  const capabilities = detectCapabilities(codemodeMod);
  assert.equal(capabilities.extensions, true);
  assert.equal(capabilities.openApi, true);
  assert.equal(capabilities.suspend, true);
  assert.equal(capabilities.scanProgram, true);
  assert.equal(capabilities.scanTools, true);
  assert.equal(capabilities.idempotentTools, true);
  assert.equal(capabilities.durableTools, true);

  // Verify fx-codemode and @opencode/codemode share compatible Effect instances.
  const runtime = CodeMode.make();
  const effect = runtime.execute('return 1');
  assert.equal(Effect.isEffect(effect), true);
  assert.deepEqual(await Effect.runPromise(effect), { ok: true, value: 1, toolCalls: [] });
});

test('defers custom extensions automatically if a future @opencode/codemode adds the same built-in global', async () => {
  const builtinGlobals = await getBuiltinGlobals();
  assert.ok(builtinGlobals instanceof Set);
  assert.ok(builtinGlobals.has('crypto'));

  const colliding = Extension.make({
    name: 'crypto-shadow',
    globals: { crypto: { fake: () => 1 } },
  });
  const defaults = makeDefaultExtensions();

  // Using detected builtinGlobals
  const byGlobals = filterCompatibleExtensions([...defaults, colliding], { CodeMode, builtinGlobals });
  assert.deepEqual(byGlobals.compatible.map((e) => e.name), ['path', 'hash']);
  assert.equal(byGlobals.deferred.length, 1);
  assert.equal(byGlobals.deferred[0].name, 'crypto-shadow');

  // Using fallback CodeMode.make probing (when builtinGlobals is unavailable)
  const byProbe = filterCompatibleExtensions([...defaults, colliding], { CodeMode, builtinGlobals: null });
  assert.deepEqual(byProbe.compatible.map((e) => e.name), ['path', 'hash']);
  assert.equal(byProbe.deferred.length, 1);
  assert.equal(byProbe.deferred[0].name, 'crypto-shadow');

  // Virtual modules adapt dynamically when a future runtime adds native path/fs globals.
  const futureGlobals = new Set([...builtinGlobals, 'path', 'fs']);
  const futureFiltered = filterCompatibleExtensions(defaults, { CodeMode, builtinGlobals: futureGlobals });
  assert.deepEqual(futureFiltered.compatible.map((e) => e.name), ['hash']);
  const modules = getVirtualModules(futureGlobals, futureFiltered.compatible);
  assert.ok(modules.includes('node:path'));
  assert.ok(modules.includes('node:fs'));
  assert.ok(modules.includes('fx:hash'));
});

test('adapts across catalog, error, and scanProgram shape variations', () => {
  assert.deepEqual(getCatalog({ catalog: [{ path: 'a' }] }), [{ path: 'a' }]);
  assert.deepEqual(getCatalog({ catalog: () => [{ path: 'b' }] }), [{ path: 'b' }]);

  class CustomError extends Error {}
  assert.equal(isErrorOfKind(new CustomError('x'), CustomError, 'CustomError'), true);
  assert.equal(isErrorOfKind({ name: 'SnapshotError' }, CustomError, 'SnapshotError'), true);
  assert.equal(isErrorOfKind({ _tag: 'SuspendError' }, CustomError, 'SuspendError'), true);
  assert.equal(isErrorOfKind(new Error('other'), CustomError, 'SnapshotError'), false);

  assert.deepEqual(normalizeScanResult({ _tag: 'Success', success: { tools: ['a'] } }), {
    ok: true,
    value: { tools: ['a'] },
  });
  assert.deepEqual(normalizeScanResult({ _tag: 'Failure', failure: { kind: 'ParseError', message: 'bad' } }), {
    ok: false,
    error: { kind: 'ParseError', message: 'bad' },
  });
  assert.deepEqual(normalizeScanResult({ ok: true, value: { tools: ['b'] } }), {
    ok: true,
    value: { tools: ['b'] },
  });
  assert.deepEqual(normalizeScanResult({ ok: false, error: { kind: 'ParseError', message: 'bad' } }), {
    ok: false,
    error: { kind: 'ParseError', message: 'bad' },
  });
});
