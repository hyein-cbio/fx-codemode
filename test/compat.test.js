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
  scanGuestProgram,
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

  // Verify fx-codemode and @opencode/codemode share one Effect module and can run it.
  const fromServer = import.meta.resolve('effect');
  const fromCodeMode = import.meta.resolve('effect', import.meta.resolve('@opencode/codemode'));
  assert.equal(fromCodeMode, fromServer);
  const runtime = CodeMode.make();
  const effect = runtime.execute('return 1');
  assert.equal(Effect.isEffect(effect), true);
  assert.deepEqual(await Effect.runPromise(effect), { ok: true, value: 1, toolCalls: [] });
});

test('defers custom extensions automatically if a future @opencode/codemode adds the same built-in global', async () => {
  const builtinGlobals = await getBuiltinGlobals();
  assert.ok(builtinGlobals instanceof Set);
  assert.ok(builtinGlobals.has('crypto'));
  for (const forbidden of ['fs', 'process', 'fetch', 'child_process']) {
    assert.equal(builtinGlobals.has(forbidden), false, forbidden);
  }
  const [major, minor] = getCodeModeVersion().split('.').map(Number);
  if (major > 2 || (major === 2 && minor >= 5)) {
    assert.equal(builtinGlobals.has('ArrayBuffer'), true);
    assert.equal(builtinGlobals.has('Uint8Array'), true);
    assert.equal(builtinGlobals.has('DataView'), true);
  }
  // psychoscript 0.20 / CodeMode 2.6 adds the other typed-array constructors.
  // They are interpreter builtins, not host grants.
  if (major > 2 || (major === 2 && minor >= 6)) {
    for (const name of [
      'Int8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array',
      'Int32Array', 'Uint32Array', 'Float16Array', 'Float32Array',
      'Float64Array', 'BigInt64Array', 'BigUint64Array',
    ]) {
      assert.equal(builtinGlobals.has(name), true, name);
    }
    assert.equal(builtinGlobals.has('globalThis'), false);
  }
  // psychoscript 0.22 / CodeMode 2.7 adds AbortController, AbortSignal, and DOMException.
  // They are interpreter builtins, not host grants.
  if (major > 2 || (major === 2 && minor >= 7)) {
    for (const name of ['AbortController', 'AbortSignal', 'DOMException']) {
      assert.equal(builtinGlobals.has(name), true, name);
    }
    assert.equal(builtinGlobals.has('fetch'), false);
    assert.equal(builtinGlobals.has('EventTarget'), false);
  }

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

test('scans guest source without executing it', async () => {
  const scan = await scanGuestProgram(`
    import path from 'node:path';
    hash.digest('sha256', path.join('a', 'b'));
    search('x');
    throw new Error('scan must not run this program');
  `, ['hash', 'path', 'search']);
  assert.equal(scan.ok, true);
  assert.deepEqual(scan.value.tools, []);
  assert.ok([...scan.value.modules].includes('path'));
  assert.ok([...scan.value.globals.keys()].includes('hash'));
  assert.ok([...scan.value.globals.keys()].includes('search'));
});

test('scan treats a switch-case let as a local binding', async () => {
  const [major, minor] = getCodeModeVersion().split('.').map(Number);
  if (!(major > 2 || (major === 2 && minor >= 7))) return;

  const shadowed = await scanGuestProgram(`
    switch (1) {
      case 1:
        let hash = 1;
        return hash;
    }
  `, ['hash', 'path', 'search']);
  assert.equal(shadowed.ok, true);
  assert.deepEqual([...shadowed.value.globals.keys()], []);

  const discriminant = await scanGuestProgram(`
    switch (search) {
      case 1:
        return 1;
    }
  `, ['hash', 'path', 'search']);
  assert.equal(discriminant.ok, true);
  assert.deepEqual([...discriminant.value.globals.keys()], ['search']);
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
