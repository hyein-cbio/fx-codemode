import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { failure } from './result.js';

export function getCodeModeVersion() {
  try {
    let dir = dirname(fileURLToPath(import.meta.resolve('@opencode/codemode')));
    for (let i = 0; i < 6; i++) {
      try {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
        if (pkg.name === '@opencode/codemode' && typeof pkg.version === 'string') {
          return pkg.version;
        }
      } catch {
        // Walk up until we reach the package root.
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
    // Fall back when package metadata is unavailable.
  }
  return 'unknown';
}

function importCodeModePsychoscript() {
  // Use the interpreter that CodeMode resolves, even if it is installed under CodeMode.
  const resolveFromCodeMode = createRequire(import.meta.resolve('@opencode/codemode')).resolve;
  return import(pathToFileURL(resolveFromCodeMode('psychoscript/effect')).href);
}

export async function getBuiltinGlobals() {
  try {
    const mod = await importCodeModePsychoscript();
    if (mod.globalNames && typeof mod.globalNames[Symbol.iterator] === 'function') {
      return new Set(mod.globalNames);
    }
  } catch {
    // Fallback handled by per-extension probing in filterCompatibleExtensions.
  }
  return null;
}

export function filterCompatibleExtensions(extensions, { CodeMode, builtinGlobals } = {}) {
  const compatible = [];
  const deferred = [];

  for (const ext of extensions) {
    const names = Object.keys(ext.globals ?? {});
    if (builtinGlobals) {
      const colliding = names.filter((name) => builtinGlobals.has(name));
      if (colliding.length > 0) {
        deferred.push({ name: ext.name, reason: `built-in global collision: ${colliding.join(', ')}` });
        continue;
      }
      compatible.push(ext);
      continue;
    }

    if (CodeMode?.make) {
      try {
        CodeMode.make({ extensions: [ext] });
        compatible.push(ext);
      } catch (error) {
        if (error instanceof TypeError && /already defined/i.test(error.message)) {
          deferred.push({ name: ext.name, reason: error.message });
          continue;
        }
        throw error;
      }
    } else {
      compatible.push(ext);
    }
  }

  return { compatible, deferred };
}

export function getCatalog(runtime) {
  if (!runtime) return [];
  return typeof runtime.catalog === 'function' ? runtime.catalog() : (runtime.catalog ?? []);
}

export function getVirtualModules(builtinGlobals, activeExtensions = []) {
  const modules = new Set();
  const has = (name) => !builtinGlobals || builtinGlobals.has(name);

  if (has('URL') || has('URLSearchParams')) modules.add('node:url');
  if (has('TextEncoder') || has('TextDecoder')) modules.add('node:util');
  if (has('Buffer') || has('atob') || has('btoa')) modules.add('node:buffer');
  if (has('crypto')) modules.add('node:crypto');
  if (builtinGlobals?.has('path')) modules.add('node:path');
  if (builtinGlobals?.has('fs')) modules.add('node:fs');

  for (const ext of activeExtensions) {
    for (const modName of Object.keys(ext.modules ?? {})) {
      modules.add(modName);
    }
  }
  return [...modules];
}

export function isErrorOfKind(error, ErrorClass, name) {
  if (!error) return false;
  if (typeof ErrorClass === 'function' && error instanceof ErrorClass) return true;
  return error.name === name || error._tag === name;
}

export function normalizeScanResult(scan) {
  if (!scan) return undefined;
  if (scan._tag === 'Failure') return { ok: false, error: scan.failure };
  if (scan._tag === 'Success') return { ok: true, value: scan.success };
  if (scan.ok === false) return { ok: false, error: scan.error };
  if (scan.ok === true) return { ok: true, value: scan.value };
  return { ok: false, error: { kind: 'ExecutionFailure', message: 'Unexpected scanProgram result format.' } };
}

function versionAtLeast(version, major, minor) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version ?? '');
  if (!match) return false;
  const maj = Number(match[1]);
  const min = Number(match[2]);
  return maj > major || (maj === major && min >= minor);
}

// 2.4.x `CodeMode.scanProgram` parses a source string. 2.5.0 walks an Acorn
// program and leaves parsing to psychoscript, which is the interpreter parser.
// CodeMode 2.6 reparses source with TypeScript erasure. Compile with the
// interpreter's JavaScript parser and hand CodeMode the Script, so execute_js
// keeps the meaning checkSource already accepted.
export async function compileGuestJavaScript(code) {
  const psycho = await importCodeModePsychoscript();
  if (typeof psycho.Runtime?.make !== 'function') {
    if (versionAtLeast(getCodeModeVersion(), 2, 6)) {
      return failure('UnsupportedFeature', 'Installed @opencode/codemode cannot compile guest JavaScript.');
    }
    return { ok: true, value: code };
  }

  const runtime = psycho.Runtime.make({ typescript: false });
  if (typeof runtime.compile !== 'function') {
    if (versionAtLeast(getCodeModeVersion(), 2, 6)) {
      return failure('UnsupportedFeature', 'Installed @opencode/codemode cannot compile guest JavaScript.');
    }
    return { ok: true, value: code };
  }

  const compiled = runtime.compile(code, { typescript: false });
  const normalized = normalizeScanResult(compiled);
  if (!normalized?.ok) {
    return normalized ?? failure('ParseError', 'Unable to compile guest JavaScript.');
  }
  return { ok: true, value: normalized.value };
}

export async function scanGuestProgram(code, globals) {
  const codemode = await import('@opencode/codemode');
  if (versionAtLeast(getCodeModeVersion(), 2, 5)) {
    const { parseProgram } = await importCodeModePsychoscript();
    const parsed = parseProgram(code, { typescript: false });
    if (!parsed.ok) return normalizeScanResult(parsed);
    return normalizeScanResult(codemode.CodeMode.scanProgram(parsed.program, globals));
  }
  return normalizeScanResult(codemode.CodeMode.scanProgram(code, globals));
}

export function detectCapabilities(codemodeModule) {
  const cm = codemodeModule?.CodeMode;
  const tool = codemodeModule?.Tool;
  return {
    extensions: typeof codemodeModule?.Extension?.make === 'function',
    openApi: typeof codemodeModule?.OpenAPI?.fromSpec === 'function',
    suspend: typeof codemodeModule?.toBytes === 'function' && typeof codemodeModule?.fromBytes === 'function',
    scanProgram: typeof cm?.scanProgram === 'function',
    scanTools: typeof cm?.scanTools === 'function',
    idempotentTools: typeof tool?.idempotent === 'function',
    durableTools: typeof tool?.durable === 'function',
  };
}
