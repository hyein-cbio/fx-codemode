import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { test } from 'node:test';
import { CodeMode } from '@opencode/codemode';
import { Effect } from 'effect';
import { loadConfig } from '../src/config.js';
import { makeDefaultExtensions } from '../src/extensions.js';

test('loadConfig handles defaults, workspace disabling, skill dirs/files, concurrency, and all OpenAPI auth types', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'fx-codemode-cfg-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const specConfigFile = join(dir, 'openapi-config.json');
  await writeFile(specConfigFile, JSON.stringify({
    name: 'file_api',
    specPath: './spec.json',
    baseUrl: 'http://127.0.0.1:8080',
    headers: { 'x-client': 'fx' },
    auth: {
      bearerScheme: { type: 'bearer', env: 'TOK' },
      apiKeyScheme: { type: 'apiKey', env: 'API_KEY' },
      headerScheme: { type: 'header', name: 'X-Custom', env: 'CUSTOM_HDR' },
      basicScheme: { type: 'basic', usernameEnv: 'USER', passwordEnv: 'PASS' },
    },
  }));

  // Default cwd workspace root
  const defaults = loadConfig({ env: {}, cwd: dir });
  assert.equal(defaults.workspaceRoot, resolve(dir));
  assert.deepEqual(defaults.skillDirs, []);
  assert.deepEqual(defaults.skillFiles, {});
  assert.deepEqual(defaults.openapiSpecs, []);
  assert.equal(defaults.concurrency, 2);
  assert.equal(defaults.maxQueue, 8);

  // Disabled via empty CODEMODE_ROOT and via CODEMODE_DISABLE_WORKSPACE
  assert.equal(loadConfig({ env: { CODEMODE_ROOT: '   ' }, cwd: dir }).workspaceRoot, null);
  assert.equal(loadConfig({ env: { CODEMODE_DISABLE_WORKSPACE: 'true' }, cwd: dir }).workspaceRoot, null);
  assert.equal(loadConfig({ env: { CODEMODE_ROOT: './sub' }, cwd: dir }).workspaceRoot, resolve(dir, 'sub'));

  // Full env config including JSON file path for CODEMODE_OPENAPI_SPECS
  const full = loadConfig({
    cwd: dir,
    env: {
      CODEMODE_SKILL_DIRS: `./s1${delimiter}./s2`,
      CODEMODE_SKILLS: JSON.stringify({ custom: join(dir, 'SKILL.md') }),
      CODEMODE_OPENAPI_SPECS: specConfigFile,
      CODEMODE_CONCURRENCY: '4',
      CODEMODE_MAX_QUEUE: '12',
      TOK: 'secret-tok',
      API_KEY: 'secret-key',
      CUSTOM_HDR: 'secret-hdr',
      USER: 'alice',
      PASS: 'pw',
    },
  });

  assert.deepEqual(full.skillDirs, [resolve(dir, 's1'), resolve(dir, 's2')]);
  assert.deepEqual(full.skillFiles, { custom: join(dir, 'SKILL.md') });
  assert.equal(full.concurrency, 4);
  assert.equal(full.maxQueue, 12);
  assert.equal(full.openapiSpecs.length, 1);
  assert.equal(full.openapiSpecs[0].name, 'file_api');
  assert.equal(full.openapiSpecs[0].specPath, resolve(dir, 'spec.json'));
  assert.deepEqual(full.openapiSpecs[0].headers, { 'x-client': 'fx' });
  assert.deepEqual(full.openapiSpecs[0].resolvedAuth, {
    bearerScheme: { type: 'bearer', token: 'secret-tok' },
    apiKeyScheme: { type: 'apiKey', value: 'secret-key' },
    headerScheme: { type: 'header', name: 'X-Custom', value: 'secret-hdr' },
    basicScheme: { type: 'basic', username: 'alice', password: 'pw' },
  });
});

test('loadConfig rejects invalid concurrency, queue, skills, and OpenAPI entries', () => {
  assert.throws(() => loadConfig({ env: { CODEMODE_CONCURRENCY: '0' } }), /between 1 and 8/);
  assert.throws(() => loadConfig({ env: { CODEMODE_CONCURRENCY: '9' } }), /between 1 and 8/);
  assert.throws(() => loadConfig({ env: { CODEMODE_MAX_QUEUE: '-1' } }), /between 0 and 32/);
  assert.throws(() => loadConfig({ env: { CODEMODE_SKILLS: '[]' } }), /JSON object/);
  assert.throws(() => loadConfig({ env: { CODEMODE_SKILLS: '{"ok":"relative/SKILL.md"}' } }), /Invalid CODEMODE_SKILLS/);
  assert.throws(() => loadConfig({ env: { CODEMODE_OPENAPI_SPECS: '["bad"]' } }), /must be an object/);
  assert.throws(() => loadConfig({ env: { CODEMODE_OPENAPI_SPECS: '[{"name":"bad name!","spec":{}}]' } }), /Invalid OpenAPI namespace/);
  assert.throws(() => loadConfig({ env: { CODEMODE_OPENAPI_SPECS: '[{"name":"empty"}]' } }), /requires either/);
});

test('default path and hash extensions cover all methods, encodings, validation errors, and snapshot hooks', async () => {
  const extensions = makeDefaultExtensions();
  const [pathExt, hashExt] = extensions;

  // Direct snapshot hook round-trip. 2.4.x stores the hooks on the extension;
  // 2.5+ stores them on the constructible Hasher host function.
  const hasherGlobal = hashExt.globals.hash.Hasher;
  const hasher = typeof hasherGlobal === 'function'
    ? hasherGlobal('sha256')
    : hasherGlobal.run(['sha256'], {});
  const snapshot = hashExt.snapshot ?? hasherGlobal.snapshot;
  assert.equal(typeof snapshot.encode, 'function');
  assert.equal(typeof snapshot.decode, 'function');
  hasher.update('hello');
  const encoded = snapshot.encode(hasher);
  assert.deepEqual(encoded, { algorithm: 'sha256', chunks: ['hello'] });
  const decoded = snapshot.decode(encoded);
  decoded.update(' world');
  assert.equal(decoded.digest('hex'), hashExt.globals.hash.digest('sha256', 'hello world', 'hex'));
  assert.equal(snapshot.encode('plain'), 'plain');
  assert.equal(snapshot.decode('plain'), 'plain');

  // Invalid algorithm / encoding validation
  assert.throws(() => hashExt.globals.hash.digest('sha1', 'x'), /Unsupported hash algorithm/);
  assert.throws(() => hashExt.globals.hash.digest('sha256', 'x', 'latin1'), /Unsupported digest encoding/);
  assert.throws(() => hashExt.globals.hash.hmac('bad', 'k', 'x'), /Unsupported hash algorithm/);
  await assert.rejects(() => hashExt.globals.hash.digestAsync('sha256', 'x', 'bad'), /Unsupported digest encoding/);

  // Full path & hash coverage inside CodeMode runtime
  const runtime = CodeMode.make({ extensions });
  const res = await Effect.runPromise(runtime.execute(`
    const parsed = path.parse('/a/b/file.tar.gz');
    const formatted = path.format({ dir: '/a/b', base: 'out.txt' });
    return {
      sep: path.sep,
      resolved: path.resolve('/a/b', '../c'),
      rel: path.relative('/a/b', '/a/c/d.js'),
      dir: path.dirname('/a/b/c.js'),
      base: path.basename('/a/b/c.js', '.js'),
      norm: path.normalize('/a//b/../c'),
      isAbs: path.isAbsolute('/a'),
      parsedName: parsed.name,
      formatted,
      b64: hash.digest('sha256', 'fx', 'base64'),
      b64url: hash.digest('sha384', 'fx', 'base64url'),
      sha512Len: (await hash.digestAsync('sha512', 'fx', 'hex')).length,
      md5Len: hash.hmac('md5', 'k', 'fx', 'hex').length,
    };
  `));

  assert.equal(res.ok, true);
  assert.equal(res.value.sep, '/');
  assert.equal(res.value.resolved, '/a/c');
  assert.equal(res.value.rel, '../c/d.js');
  assert.equal(res.value.dir, '/a/b');
  assert.equal(res.value.base, 'c');
  assert.equal(res.value.norm, '/a/c');
  assert.equal(res.value.isAbs, true);
  assert.equal(res.value.parsedName, 'file.tar');
  assert.equal(res.value.formatted, '/a/b/out.txt');
  assert.ok(res.value.b64.length > 0);
  assert.ok(!res.value.b64url.includes('+') && !res.value.b64url.includes('/'));
  assert.equal(res.value.sha512Len, 128);
  assert.equal(res.value.md5Len, 32);
  assert.equal(pathExt.name, 'path');
});
