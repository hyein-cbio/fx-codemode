import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  CodeMode,
  Extension,
  Namespace,
  SuspendError,
  Tool,
  fromBytes,
  searchSignature,
  toBytes,
  toolError,
  toolExpression,
} from '@opencode/codemode';
import { Effect, Fiber, Schema } from 'effect';

const entry = fileURLToPath(new URL('../src/server.js', import.meta.url));

test('OpenAPI tools over MCP stdio (fromSpec, host-side auth, skipped ops)', { timeout: 25_000 }, async (t) => {
  const items = [{ id: '1', title: 'first' }];
  const authSeen = [];

  const httpServer = createServer(async (req, res) => {
    authSeen.push(req.headers.authorization ?? '');
    if (req.headers.authorization !== 'Bearer super-secret-token') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/items') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ items }));
      return;
    }
    if (req.method === 'GET' && url.pathname.startsWith('/items/')) {
      const id = url.pathname.slice('/items/'.length);
      const found = items.find((item) => item.id === id);
      res.writeHead(found ? 200 : 404, { 'content-type': 'application/json' });
      res.end(JSON.stringify(found ?? { error: 'not found' }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/items') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const created = { id: String(items.length + 1), title: body.title };
      items.push(created);
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify(created));
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const spec = {
    openapi: '3.0.3',
    info: { title: 'Test Items API', version: '1.0.0' },
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer' },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      '/items': {
        get: {
          operationId: 'items.list',
          summary: 'List items',
          responses: {
            200: {
              description: 'ok',
              content: {
                'application/json': {
                  schema: { type: 'object', properties: { items: { type: 'array' } } },
                },
              },
            },
          },
        },
        post: {
          operationId: 'items.create',
          summary: 'Create an item',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['title'],
                  properties: { title: { type: 'string' } },
                },
              },
            },
          },
          responses: {
            201: {
              description: 'created',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { id: { type: 'string' }, title: { type: 'string' } },
                  },
                },
              },
            },
          },
        },
      },
      '/items/{id}': {
        get: {
          operationId: 'items.get',
          summary: 'Get one item',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            200: {
              description: 'ok',
              content: {
                'application/json': {
                  schema: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' } } },
                },
              },
            },
          },
        },
      },
      '/events': {
        get: {
          operationId: 'events.stream',
          summary: 'SSE stream (skipped)',
          responses: {
            200: {
              description: 'stream',
              content: { 'text/event-stream': { schema: { type: 'string' } } },
            },
          },
        },
      },
    },
  };

  const client = new Client({ name: 'fx-codemode-openapi-test', version: '0.2.0' });
  t.after(async () => {
    try { await client.close(); } finally { httpServer.close(); }
  });

  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: {
      CODEMODE_DISABLE_WORKSPACE: '1',
      TEST_API_TOKEN: 'super-secret-token',
      CODEMODE_OPENAPI_SPECS: JSON.stringify([{
        name: 'demo',
        spec,
        baseUrl,
        auth: { bearerAuth: { type: 'bearer', env: 'TEST_API_TOKEN' } },
      }]),
    },
  }));

  const { tools } = await client.listTools();
  assert.equal(tools.find((tool) => tool.name === 'execute_js').annotations.openWorldHint, true);

  const inspectRes = await client.callTool({ name: 'inspect_js', arguments: {} });
  const catalogPaths = inspectRes.structuredContent.value.catalog.map((c) => c.path);
  assert.deepEqual(catalogPaths, ['api.demo.items.create', 'api.demo.items.get', 'api.demo.items.list']);
  assert.equal(inspectRes.structuredContent.value.openapiSkipped.demo.length, 1);
  assert.doesNotMatch(inspectRes.content[0].text, /super-secret-token/);

  const execRes = await client.callTool({
    name: 'execute_js',
    arguments: {
      code: `
        const created = await tools.api.demo.items.create({ body: { title: 'second' } });
        const fetched = await tools.api.demo.items.get({ id: created.id });
        const all = await tools.api.demo.items.list({});
        return { created, fetched, count: all.items.length };
      `,
      includeToolCalls: true,
    },
  });

  assert.equal(execRes.isError, false);
  assert.deepEqual(execRes.structuredContent.value, {
    created: { id: '2', title: 'second' },
    fetched: { id: '2', title: 'second' },
    count: 2,
  });
  assert.equal(execRes.structuredContent.toolCalls.length, 3);
  assert.deepEqual(authSeen, ['Bearer super-secret-token', 'Bearer super-secret-token', 'Bearer super-secret-token']);

  // Upstream 404 surfaces cleanly as ToolFailure without leaking auth.
  const notFound = await client.callTool({
    name: 'execute_js',
    arguments: { code: 'return await tools.api.demo.items.get({ id: "999" });' },
  });
  assert.equal(notFound.isError, true);
  assert.equal(notFound.structuredContent.error.kind, 'ToolFailure');
  assert.doesNotMatch(notFound.content[0].text, /super-secret-token/);
});

test('OpenAPI specPath file loading, apiKey auth, and static headers over MCP stdio', { timeout: 25_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'fx-codemode-openapi-'));
  let seenHeaders = null;
  const httpServer = createServer((req, res) => {
    seenHeaders = req.headers;
    if (req.headers['x-api-key'] !== 'key-123') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'bad key' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ pong: true }));
  });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();

  const specPath = join(dir, 'ping-openapi.json');
  await writeFile(specPath, JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Ping API', version: '1.0.0' },
    components: {
      securitySchemes: {
        apiKeyAuth: { type: 'apiKey', name: 'x-api-key', in: 'header' },
      },
    },
    security: [{ apiKeyAuth: [] }],
    paths: {
      '/ping': {
        get: {
          operationId: 'ping',
          responses: {
            200: {
              description: 'ok',
              content: { 'application/json': { schema: { type: 'object', properties: { pong: { type: 'boolean' } } } } },
            },
          },
        },
      },
    },
  }));

  const client = new Client({ name: 'fx-codemode-openapi-file-test', version: '0.2.0' });
  t.after(async () => {
    try { await client.close(); } finally {
      httpServer.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: {
      CODEMODE_DISABLE_WORKSPACE: '1',
      PING_KEY: 'key-123',
      CODEMODE_OPENAPI_SPECS: JSON.stringify([{
        name: 'health',
        specPath,
        baseUrl: `http://127.0.0.1:${port}`,
        headers: { 'x-app': 'fx-codemode' },
        auth: { apiKeyAuth: { type: 'apiKey', env: 'PING_KEY' } },
      }]),
    },
  }));

  const res = await client.callTool({
    name: 'execute_js',
    arguments: { code: 'return await tools.api.health.ping({});' },
  });
  assert.equal(res.isError, false);
  assert.deepEqual(res.structuredContent, { ok: true, value: { pong: true } });
  assert.equal(seenHeaders['x-api-key'], 'key-123');
  assert.equal(seenHeaders['x-app'], 'fx-codemode');
});

test('Suspend and resume across separate workers over MCP stdio (including Extension snapshot hooks)', { timeout: 25_000 }, async (t) => {
  const client = new Client({ name: 'fx-codemode-snapshot-test', version: '0.2.0' });
  t.after(() => client.close());

  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: { CODEMODE_DISABLE_WORKSPACE: '1' },
  }));

  const suspended = await client.callTool({
    name: 'execute_js',
    arguments: {
      code: `
        const h = new hash.Hasher('sha256');
        h.update('part1-');
        let sum = 0;
        for (let i = 0; i < 600000; i++) sum += i;
        h.update('part2');
        return { sum, digest: h.digest('hex') };
      `,
      suspendAfterMs: 10,
      limits: { timeoutMs: 3_000 },
    },
  });

  assert.equal(suspended.isError, false);
  assert.equal(suspended.structuredContent.ok, 'suspended');
  assert.ok(typeof suspended.structuredContent.snapshot === 'string');
  assert.ok(suspended.structuredContent.snapshotBytes > 0);

  const resumed = await client.callTool({
    name: 'resume_js',
    arguments: {
      snapshot: suspended.structuredContent.snapshot,
      limits: { timeoutMs: 3_000 },
    },
  });

  assert.equal(resumed.isError, false);
  assert.equal(resumed.structuredContent.ok, true);
  assert.equal(resumed.structuredContent.value.sum, 179_999_700_000);
  // SHA-256 of "part1-part2"
  assert.equal(
    resumed.structuredContent.value.digest,
    'c0f66f61c9a99fd7f4ab9af4770a7c2024fc3c85ddacbaeef145bf8666086643',
  );

  // Corrupted snapshot returns SnapshotError cleanly.
  const badSnapshot = await client.callTool({
    name: 'resume_js',
    arguments: { snapshot: Buffer.from('not-a-snapshot').toString('base64') },
  });
  assert.equal(badSnapshot.isError, true);
  assert.equal(badSnapshot.structuredContent.error.kind, 'SnapshotError');

  // Mismatched extension subset returns SnapshotError cleanly.
  const wrongExt = await client.callTool({
    name: 'resume_js',
    arguments: { snapshot: suspended.structuredContent.snapshot, extensions: ['path'] },
  });
  assert.equal(wrongExt.isError, true);
  assert.equal(wrongExt.structuredContent.error.kind, 'SnapshotError');

  // Fast execution finishing before suspendAfterMs completes normally without suspending.
  const fast = await client.callTool({
    name: 'execute_js',
    arguments: { code: 'return 10 + 5;', suspendAfterMs: 1_000 },
  });
  assert.equal(fast.isError, false);
  assert.deepEqual(fast.structuredContent, { ok: true, value: 15 });

  // Multi-hop: suspend -> resume + suspend again -> final resume.
  const hop1 = await client.callTool({
    name: 'execute_js',
    arguments: {
      code: 'let acc = 0; for (let i = 0; i < 1200000; i++) acc += 1; return acc;',
      suspendAfterMs: 5,
      limits: { timeoutMs: 4_000 },
    },
  });
  assert.equal(hop1.structuredContent.ok, 'suspended');
  const hop2 = await client.callTool({
    name: 'resume_js',
    arguments: {
      snapshot: hop1.structuredContent.snapshot,
      suspendAfterMs: 5,
      limits: { timeoutMs: 4_000 },
    },
  });
  assert.ok(hop2.structuredContent.ok === 'suspended' || hop2.structuredContent.ok === true);
  if (hop2.structuredContent.ok === 'suspended') {
    const finalHop = await client.callTool({
      name: 'resume_js',
      arguments: { snapshot: hop2.structuredContent.snapshot, limits: { timeoutMs: 4_000 } },
    });
    assert.deepEqual(finalHop.structuredContent, { ok: true, value: 1_200_000 });
  } else {
    assert.equal(hop2.structuredContent.value, 1_200_000);
  }
});

test('Direct @opencode/codemode full-surface features (durable, idempotent, hooks denial, scanTools, helpers)', async () => {
  const startedJobs = new Map();
  const cancelledJobs = [];
  const idempotentKeys = [];
  const hookEvents = [];

  const durableTool = Tool.make({
    description: 'Run a durable job that survives suspend/resume',
    input: Schema.Struct({ label: Schema.String }),
    output: Schema.Struct({ jobId: Schema.String, label: Schema.String }),
    execute: Tool.durable({
      start: ({ label }, { key }) => Effect.sync(() => {
        const jobId = `job-${key}`;
        startedJobs.set(jobId, { label });
        return { jobId };
      }),
      wait: ({ jobId }) => Effect.gen(function* () {
        yield* Effect.sleep('25 millis');
        return { jobId, label: startedJobs.get(jobId).label };
      }),
      cancel: ({ jobId }) => Effect.sync(() => {
        cancelledJobs.push(jobId);
      }),
    }),
  });

  const idempotentTool = Tool.make({
    description: 'Idempotent lookup re-run with identical key on resume',
    freeform: true,
    input: Schema.Struct({ name: Schema.String }),
    output: Schema.Struct({ name: Schema.String, seen: Schema.Number }),
    execute: Tool.idempotent(({ name }, { key }) => Effect.gen(function* () {
      idempotentKeys.push(key);
      yield* Effect.sleep('30 millis');
      return { name, seen: idempotentKeys.length };
    })),
  });

  const ext = Extension.make({
    name: 'guard',
    globals: {
      guarded: (value) => `ok:${value}`,
    },
  });

  const runtime = CodeMode.make({
    tools: {
      jobs: Namespace.make({
        description: 'Background jobs',
        tools: { run: durableTool, lookup: idempotentTool },
      }),
    },
    extensions: [ext],
    hooks: {
      'tool.before': (call) => {
        hookEvents.push(`tool.before:${call.name}`);
        if (call.input?.name === 'denied') return Effect.fail(toolError('Denied by hook'));
        return Effect.void;
      },
      'tool.after': (call, outcome) => Effect.sync(() => {
        hookEvents.push(`tool.after:${call.name}:${outcome.status}`);
      }),
      'extension.before': (call) => {
        hookEvents.push(`ext.before:${call.name}`);
        if (call.args[0] === 'blocked') return Effect.fail(new Error('Extension denied'));
        return Effect.void;
      },
    },
  });

  // 1. Helper exports: scanTools, toolExpression, searchSignature
  const scanned = CodeMode.scanTools('await tools.jobs.run({ label: "a" }); await tools.jobs.lookup("x");');
  assert.equal(scanned._tag, 'Success');
  assert.deepEqual(scanned.success, ['jobs.run', 'jobs.lookup']);
  assert.equal(toolExpression('jobs.run'), 'tools.jobs.run');
  assert.equal(toolExpression('ctx.resolve-id'), 'tools.ctx["resolve-id"]');
  assert.match(searchSignature, /search/);

  // 2. Hook denial for both tool.before and extension.before
  const denied = await Effect.runPromise(runtime.execute(`
    let toolErr = '';
    try { await tools.jobs.lookup('denied'); } catch (e) { toolErr = e.message; }
    let extErr = '';
    try { guarded('blocked'); } catch (e) { extErr = e.message; }
    return { ok: guarded('yes'), toolErr, extErr };
  `));
  assert.equal(denied.ok, true);
  assert.equal(denied.value.ok, 'ok:yes');
  assert.match(denied.value.toolErr, /Denied by hook/);
  assert.match(denied.value.extErr, /Extension denied/);

  // 3. Durable + Idempotent tools across suspend & resume
  const prog = runtime.program(`
    const [job, item] = await Promise.all([
      tools.jobs.run({ label: 'build' }),
      tools.jobs.lookup('alpha'),
    ]);
    return { job, item };
  `, undefined, { runId: 'run-42' });

  const suspended = await Effect.runPromise(Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(prog.run());
    yield* Effect.sleep('10 millis');
    const out = yield* prog.suspend();
    yield* Fiber.join(fiber);
    return out;
  }));

  assert.equal(suspended.ok, 'suspended');
  assert.equal(cancelledJobs.length, 0);

  const bytes = toBytes(suspended.state);
  const resumed = await Effect.runPromise(runtime.resume(fromBytes(bytes)).run());
  assert.equal(resumed.ok, true);
  assert.equal(resumed.value.job.label, 'build');
  assert.equal(resumed.value.item.name, 'alpha');
  // Idempotent tool ran twice (once before suspend, once after resume) with the exact same key!
  assert.equal(idempotentKeys.length, 2);
  assert.equal(idempotentKeys[0], idempotentKeys[1]);
  assert.ok(hookEvents.includes('tool.after:jobs.run:success'));

  // 4. Interrupting a running durable tool triggers its cancel() cleanup callback.
  const cancelProg = runtime.program('return await tools.jobs.run({ label: "abort-me" });', undefined, { runId: 'run-cancel' });
  await Effect.runPromise(Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(cancelProg.run());
    yield* Effect.sleep('10 millis');
    yield* Fiber.interrupt(fiber);
  }));
  assert.equal(cancelledJobs.length, 1);

  // 5. Suspending during a plain (non-idempotent, non-durable) tool raises SuspendError and lets run finish.
  const plainRuntime = CodeMode.make({
    tools: {
      plain: Tool.make({
        description: 'Plain non-suspendable tool',
        input: Schema.Struct({}),
        output: Schema.Struct({ done: Schema.Boolean }),
        execute: () => Effect.sleep('40 millis').pipe(Effect.as({ done: true })),
      }),
    },
  });
  const plainProg = plainRuntime.program('return await tools.plain({});');
  const suspendCheck = await Effect.runPromise(Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(plainProg.run());
    yield* Effect.sleep('10 millis');
    const err = yield* plainProg.suspend().pipe(Effect.flip);
    const finished = yield* Fiber.join(fiber);
    return { isSuspendError: err instanceof SuspendError, finished };
  }));
  assert.equal(suspendCheck.isSuspendError, true);
  assert.deepEqual(suspendCheck.finished, { ok: true, value: { done: true }, toolCalls: [{ name: 'plain' }] });

  // 6. Built-in psychoscript stdlib & unhandled promise rejection warnings.
  const stdlibRes = await Effect.runPromise(runtime.execute(`
    const headers = new Headers({ 'x-test': '1' });
    const params = new URLSearchParams('a=1&b=2');
    const cloned = structuredClone({ nested: [1, 2] });
    const uuid = crypto.randomUUID();
    Promise.reject(new Error('background boom'));
    return { h: headers.get('x-test'), b: params.get('b'), cloned, uuidLen: uuid.length };
  `));
  assert.equal(stdlibRes.ok, true);
  assert.equal(stdlibRes.value.h, '1');
  assert.equal(stdlibRes.value.b, '2');
  assert.deepEqual(stdlibRes.value.cloned, { nested: [1, 2] });
  assert.equal(stdlibRes.value.uuidLen, 36);
  assert.ok(Array.isArray(stdlibRes.warnings) && stdlibRes.warnings.length >= 1);
});

function versionAtLeast(version, major, minor, patch) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version ?? '');
  if (!match) return false;
  const parts = match.slice(1).map(Number);
  if (parts[0] !== major) return parts[0] > major;
  if (parts[1] !== minor) return parts[1] > minor;
  return parts[2] >= patch;
}

test('OpenAPI empty enum signatures stay typed and do not grant a value', { timeout: 20_000 }, async (t) => {
  const httpServer = createServer((req, res) => {
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'empty enum fixture must not be called' }));
  });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();

  const spec = {
    openapi: '3.0.3',
    info: { title: 'Empty Enum API', version: '1.0.0' },
    paths: {
      '/pick': {
        get: {
          operationId: 'pick',
          parameters: [
            { name: 'choice', in: 'query', required: true, schema: { enum: [] } },
            { name: 'label', in: 'query', schema: { type: 'string' } },
          ],
          responses: { 200: { description: 'ok' } },
        },
      },
    },
  };

  const client = new Client({ name: 'fx-codemode-empty-enum-test', version: '0.2.0' });
  t.after(async () => {
    try { await client.close(); } finally { httpServer.close(); }
  });

  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: {
      CODEMODE_DISABLE_WORKSPACE: '1',
      CODEMODE_OPENAPI_SPECS: JSON.stringify([{
        name: 'demo',
        spec,
        baseUrl: `http://127.0.0.1:${port}`,
      }]),
    },
  }));

  const inspect = await client.callTool({ name: 'inspect_js', arguments: {} });
  assert.equal(inspect.isError, false);
  const version = inspect.structuredContent.value.codemodeVersion;
  const pick = inspect.structuredContent.value.catalog.find((item) => item.path === 'api.demo.pick');
  assert.ok(pick, 'empty-enum operation stays in the catalog');
  assert.match(pick.signature, /label\?: string/);

  const searched = await client.callTool({
    name: 'execute_js',
    arguments: { code: 'return search("pick").items.map((item) => item.signature);' },
  });
  assert.equal(searched.isError, false);
  assert.equal(searched.structuredContent.value.length, 1);

  // CodeMode 2.6.7 renders an empty enum as `never` instead of an empty type.
  if (versionAtLeast(version, 2, 6, 7)) {
    assert.match(pick.signature, /choice: never/);
    assert.doesNotMatch(pick.signature, /choice: ,/);
    assert.match(searched.structuredContent.value[0], /choice: never/);
  }

  const rejected = await client.callTool({
    name: 'execute_js',
    arguments: {
      code: 'return await tools.api.demo.pick({ choice: "only", label: "x" });',
      includeToolCalls: true,
    },
  });
  assert.equal(rejected.isError, true);
  assert.equal(rejected.structuredContent.ok, false);
});

test('OpenAPI nullable and required-only anyOf signatures stay typed', { timeout: 20_000 }, async (t) => {
  const httpServer = createServer((req, res) => {
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'schema fixture must not be called' }));
  });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();

  const spec = {
    openapi: '3.0.3',
    info: { title: 'Schema Shape API', version: '1.0.0' },
    paths: {
      '/nullable': {
        get: {
          operationId: 'nullable',
          parameters: [{
            name: 'label',
            in: 'query',
            schema: { anyOf: [{ type: 'string', description: 'nullable label text' }, { type: 'null' }] },
          }],
          responses: { 200: { description: 'ok' } },
        },
      },
      '/either': {
        post: {
          operationId: 'either',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { id: { type: 'string' }, name: { type: 'string' } },
                  anyOf: [{ required: ['id'] }, { required: ['name'] }],
                },
              },
            },
          },
          responses: { 200: { description: 'ok' } },
        },
      },
    },
  };

  const client = new Client({ name: 'fx-codemode-schema-shape-test', version: '0.2.0' });
  t.after(async () => {
    try { await client.close(); } finally { httpServer.close(); }
  });

  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: {
      CODEMODE_DISABLE_WORKSPACE: '1',
      CODEMODE_OPENAPI_SPECS: JSON.stringify([{
        name: 'demo',
        spec,
        baseUrl: `http://127.0.0.1:${port}`,
      }]),
    },
  }));

  const inspect = await client.callTool({ name: 'inspect_js', arguments: {} });
  assert.equal(inspect.isError, false);
  const version = inspect.structuredContent.value.codemodeVersion;
  const nullable = inspect.structuredContent.value.catalog.find((item) => item.path === 'api.demo.nullable');
  const either = inspect.structuredContent.value.catalog.find((item) => item.path === 'api.demo.either');
  assert.ok(nullable, 'nullable operation stays in the catalog');
  assert.ok(either, 'required-only anyOf operation stays in the catalog');
  assert.match(nullable.signature, /label\?: string \| null/);

  const searched = await client.callTool({
    name: 'execute_js',
    arguments: { code: 'return search("demo").items.map((item) => item.signature);' },
  });
  assert.equal(searched.isError, false);

  if (versionAtLeast(version, 2, 7, 0)) {
    assert.match(nullable.signature, /nullable label text/);
    assert.match(either.signature, /id\?: string/);
    assert.match(either.signature, /name\?: string/);
    assert.doesNotMatch(either.signature, /body: unknown/);
    assert.ok(searched.structuredContent.value.some((signature) => /nullable label text/.test(signature)));
    assert.ok(searched.structuredContent.value.some((signature) => /id\?: string/.test(signature)));
  }
});
