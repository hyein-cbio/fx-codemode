import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const entry = fileURLToPath(new URL('../src/server.js', import.meta.url));

test('Codemode over stdio', { timeout: 30_000 }, async (t) => {
  const client = new Client({ name: 'fx-codemode-test', version: '0.2.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: { CODEMODE_DISABLE_WORKSPACE: '1' },
  });
  t.after(() => client.close());

  const startup = performance.now();
  await client.connect(transport);

  function execute(code, options = {}) {
    return client.callTool({ name: 'execute_js', arguments: { code, ...options } });
  }

  await t.test('lists read-only tools with provider-compatible JSON Schemas', async (t) => {
    const { tools } = await client.listTools();
    t.diagnostic(`Launch, connect and list: ${Math.round(performance.now() - startup)} ms`);
    assert.deepEqual(tools.map(({ name }) => name), ['execute_js', 'resume_js', 'inspect_js']);
    assert.ok(tools.every((tool) => tool.annotations.readOnlyHint));
    assert.ok(tools.every((tool) => tool.annotations.openWorldHint === false));
    assert.deepEqual(tools[0].inputSchema.required, ['code']);

    // Ensure exported JSON Schema avoids propertyNames and Unicode property escapes.
    const serialized = JSON.stringify(tools[0].inputSchema);
    assert.ok(!serialized.includes('propertyNames'));
    assert.ok(!serialized.includes('ID_Start'));
  });

  await t.test('returns 42 and agrees with the text fallback', async (t) => {
    const start = performance.now();
    const result = await execute('return 40 + 2');
    t.diagnostic(`Arithmetic tool call: ${Math.round(performance.now() - start)} ms`);
    assert.notEqual(result.isError, true);
    assert.deepEqual(result.structuredContent, { ok: true, value: 42 });
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  });

  await t.test('transforms data and captures console output', async () => {
    const result = await execute('const xs = [1, 2, 3]; console.log("doubling"); return { values: xs.map(n => n * 2) };');
    assert.deepEqual(result.structuredContent, { ok: true, value: { values: [2, 4, 6] }, logs: ['doubling'] });
  });

  await t.test('rejects blank and oversized source, including multi-byte source', async () => {
    for (const code of ['   ', 'a'.repeat(16_385), 'あ'.repeat(6_000)]) {
      const result = await execute(code);
      assert.equal(result.isError, true);
    }
  });

  await t.test('reports empty, malformed, and overly complex programs distinctly', async () => {
    for (const [code, kind] of [
      ['// comment only', 'EmptySource'],
      ['return (', 'ParseError'],
      [`return ${'1 + '.repeat(70)}1`, 'SourceTooComplex'],
      ['0;'.repeat(2_100), 'SourceTooComplex'],
    ]) {
      const result = await execute(code);
      assert.equal(result.isError, true);
      assert.equal(result.structuredContent.error.kind, kind);
      if (kind === 'ParseError') assert.equal(result.structuredContent.error.location.line, 1);
    }
  });

  await t.test('supports virtual stdlib modules, host extensions (path, hash), and JSON bindings', async () => {
    const result = await execute(`
      import { URL } from 'node:url';
      import path from 'node:path';
      import { digest, hmac, digestAsync, Hasher } from 'fx:hash';
      const { Buffer } = await import(moduleName);
      const { TextEncoder } = require('node:util');

      const hasher = new Hasher('sha256');
      hasher.update(input.text);
      return {
        hostname: new URL(input.url).hostname,
        base64: Buffer.from(input.text).toString('base64'),
        bytes: new TextEncoder().encode(input.text).length,
        joined: path.join('a', 'b', '..', 'c.js'),
        ext: path.extname('src/server.js'),
        syncHash: digest('sha256', input.text),
        asyncHash: await digestAsync('sha256', input.text),
        streamHash: hasher.digest('hex'),
        hmacLen: hmac('sha256', 'secret', input.text).length,
      };
    `, {
      bindings: { input: { url: 'https://example.test/', text: 'fx' }, moduleName: 'node:buffer' },
      includeExtensionCalls: true,
    });
    assert.equal(result.isError, false);
    const val = result.structuredContent.value;
    assert.equal(val.hostname, 'example.test');
    assert.equal(val.base64, 'Zng=');
    assert.equal(val.bytes, 2);
    assert.equal(val.joined, 'a/c.js');
    assert.equal(val.ext, '.js');
    assert.equal(val.syncHash, val.asyncHash);
    assert.equal(val.syncHash, val.streamHash);
    assert.equal(val.hmacLen, 64);
    assert.ok(result.structuredContent.extensionCalls.some((c) => c.name === 'path.path.join'));
    assert.ok(result.structuredContent.extensionCalls.some((c) => c.name === 'hash.hash.digestAsync'));
  });

  await t.test('supports selecting a subset of extensions and rejects unknown extension names', async () => {
    const onlyPath = await execute('return path.basename("/a/b/c.txt");', { extensions: ['path'] });
    assert.deepEqual(onlyPath.structuredContent, { ok: true, value: 'c.txt' });

    const missingHash = await execute('return hash.digest("sha256", "x");', { extensions: ['path'] });
    assert.equal(missingHash.isError, true);

    const unknown = await execute('return 1;', { extensions: ['nonexistent'] });
    assert.equal(unknown.isError, true);
    assert.equal(unknown.structuredContent.error.kind, 'InvalidExtension');
  });

  await t.test('does not load host modules, installed packages, or local files', async () => {
    for (const code of [
      'return require("node:fs")',
      'return await import("node:child_process")',
      'import "effect";',
      'return await import("./package.json")',
    ]) {
      const result = await execute(code);
      assert.equal(result.isError, true);
      assert.match(result.structuredContent.error.message, /Cannot import/);
    }
  });

  await t.test('enforces per-run budgets and preserves small values when logs overflow', async () => {
    const blocked = await execute('return search("workspace");', { limits: { maxToolCalls: 0 } });
    assert.equal(blocked.structuredContent.error.kind, 'ToolCallLimitExceeded');

    const short = await execute('return "x".repeat(1000)', { limits: { maxOutputBytes: 64 } });
    assert.equal(short.structuredContent.truncated, true);

    const preserved = await execute(`
      for (let i = 0; i < 64; i++) search("x");
      console.log("a".repeat(7200));
      return 42;
    `, { limits: { maxToolCalls: 64 }, includeToolCalls: true });
    assert.equal(preserved.isError, false);
    assert.equal(preserved.structuredContent.value, 42);
    assert.equal(typeof preserved.structuredContent.value, 'number');
    assert.equal(preserved.structuredContent.truncated, true);
  });

  await t.test('rejects oversized bindings, reserved names, __proto__ (top-level & nested), and over-budget limits', async () => {
    let nested = 0;
    for (let index = 0; index < 34; index++) nested = [nested];
    for (const options of [
      { bindings: { text: '가'.repeat(22_000) } },
      { bindings: { nested } },
      { bindings: { tools: {} } },
      { bindings: { constructor: 1 } },
      { bindings: JSON.parse('{"__proto__":{"polluted":true}}') },
      { bindings: { ok: JSON.parse('{"__proto__":{"polluted":true}}') } },
      { limits: { timeoutMs: 5_001 } },
      { limits: { maxToolCalls: 65 } },
      { limits: { maxOutputBytes: 8_193 } },
    ]) {
      const result = await execute('return 1;', options);
      assert.equal(result.isError, true);
    }
  });

  await t.test('inspects truthful empty catalog, extensions, virtual modules, and static references without executing', async () => {
    const inspect = (args) => client.callTool({ name: 'inspect_js', arguments: args });
    const overview = (await inspect({})).structuredContent.value;
    assert.match(overview.codemodeVersion, /^\d+\.\d+\.\d+/);
    assert.equal(overview.capabilities.suspend, true);
    assert.equal(overview.capabilities.openApi, true);
    assert.deepEqual(overview.catalog, []);
    assert.match(overview.searchSignature, /search/);
    assert.deepEqual(overview.extensions.map((e) => e.name), ['path', 'hash']);
    assert.ok(overview.virtualModules.includes('node:url'));
    assert.ok(overview.virtualModules.includes('path'));
    assert.ok(overview.virtualModules.includes('fx:hash'));

    const { structuredContent } = await inspect({
      code: `
        import { URL } from 'node:url';
        import path from 'node:path';
        search("test");
        hash.digest("sha256", path.join("a", "b"));
        while (true) {}
      `,
    });
    assert.equal(structuredContent.ok, true);
    assert.deepEqual(structuredContent.value.references.tools, []);
    assert.ok(structuredContent.value.references.modules.includes('url'));
    assert.ok(structuredContent.value.references.modules.includes('path'));
    assert.ok(structuredContent.value.references.globals.includes('search'));
    assert.ok(structuredContent.value.references.globals.includes('hash'));
  });

  await t.test('does not expose process or fetch', async () => {
    for (const name of ['process', 'fetch']) {
      const result = await execute(`return ${name}`);
      assert.equal(result.isError, true);
      assert.match(result.structuredContent.error.message, /Unknown identifier/);
    }
  });

  await t.test('keeps the Acorn source gate ahead of CodeMode TypeScript erasure', async () => {
    const code = 'const x: number = 1; return x;';
    const executed = await execute(code);
    assert.equal(executed.isError, true);
    assert.equal(executed.structuredContent.error.kind, 'ParseError');

    const inspected = await client.callTool({ name: 'inspect_js', arguments: { code } });
    assert.equal(inspected.isError, true);
    assert.equal(inspected.structuredContent.error.kind, 'ParseError');
  });

  await t.test('keeps JavaScript meaning when CodeMode would otherwise erase TypeScript', async () => {
    const readonlyField = 'class Config {\n  readonly\n  enabled = true\n}\nreturn Object.keys(new Config());';
    const fields = await execute(readonlyField);
    assert.equal(fields.isError, false);
    assert.deepEqual(fields.structuredContent.value, ['readonly', 'enabled']);

    const chained = await execute('const a = 1, b = 2, min = 0; return a < b > (min);');
    assert.equal(chained.isError, false);
    assert.equal(chained.structuredContent.value, true);

    const nested = await execute(`
      const a = 1, b = 2, min = 0;
      return [(a < b > (min)) === (b < a > (min)), a < b > (min) ? 7 : 8, a < b > (min) && b > a];
    `);
    assert.deepEqual(nested.structuredContent, { ok: true, value: [false, 7, true] });
  });

  await t.test('inspect_js retains globals in comparison operands, not erased type arguments', async () => {
    const code = 'const a = 1; return a < hash > (0);';
    const inspected = await client.callTool({ name: 'inspect_js', arguments: { code } });
    assert.equal(inspected.isError, false);
    assert.deepEqual(inspected.structuredContent.value.references.globals, ['hash']);
    assert.deepEqual((await execute(code)).structuredContent, { ok: true, value: false });
  });

  await t.test('a comparison with an extension function never calls it', async () => {
    // TypeScript erasure would turn the comparison into path.basename("a/b").
    const compared = await execute('const b = 2; return path.basename < b > ("a/b");', {
      includeExtensionCalls: true,
    });
    assert.equal(compared.isError, true);
    assert.equal(compared.structuredContent.error.kind, 'InvalidDataValue');
    assert.deepEqual(compared.structuredContent.extensionCalls, []);
  });

  await t.test('runs interpreter typed arrays without granting host globals', async () => {
    const inspect = await client.callTool({ name: 'inspect_js', arguments: {} });
    const version = inspect.structuredContent.value.codemodeVersion;
    const [major, minor] = version.split('.').map(Number);
    if (!(major > 2 || (major === 2 && minor >= 6))) return;

    const typed = await execute('return new Int8Array([1, 2, 3]).length;');
    assert.equal(typed.isError, false);
    assert.equal(typed.structuredContent.value, 3);

    const globalThisResult = await execute('return globalThis');
    assert.equal(globalThisResult.isError, true);
    assert.match(globalThisResult.structuredContent.error.message, /Unknown identifier/);
  });

  await t.test('runs interpreter abort builtins without granting host APIs', async () => {
    const inspect = await client.callTool({ name: 'inspect_js', arguments: {} });
    const version = inspect.structuredContent.value.codemodeVersion;
    const [major, minor] = version.split('.').map(Number);
    if (!(major > 2 || (major === 2 && minor >= 7))) return;

    const aborted = await execute(`
      const controller = new AbortController();
      const before = controller.signal.aborted;
      controller.abort('stop');
      const made = new DOMException('boom', 'AbortError');
      return {
        before,
        after: controller.signal.aborted,
        reason: String(controller.signal.reason),
        madeName: made.name,
        madeIsDom: made instanceof DOMException,
      };
    `);
    assert.equal(aborted.isError, false);
    assert.deepEqual(aborted.structuredContent.value, {
      before: false,
      after: true,
      reason: 'stop',
      madeName: 'AbortError',
      madeIsDom: true,
    });

    for (const name of ['fetch', 'process', 'globalThis', 'EventTarget']) {
      const denied = await execute(`return ${name}`);
      assert.equal(denied.isError, true);
      assert.match(denied.structuredContent.error.message, /Unknown identifier/);
    }
  });

  await t.test('inspect_js does not treat a switch-case let as a host global', async () => {
    const inspectMeta = await client.callTool({ name: 'inspect_js', arguments: {} });
    const version = inspectMeta.structuredContent.value.codemodeVersion;
    const [major, minor] = version.split('.').map(Number);
    if (!(major > 2 || (major === 2 && minor >= 7))) return;

    const inspected = await client.callTool({
      name: 'inspect_js',
      arguments: {
        code: `
          switch (1) {
            case 1:
              let hash = 1;
              return hash;
          }
        `,
      },
    });
    assert.equal(inspected.isError, false);
    assert.deepEqual(inspected.structuredContent.value.references.globals, []);
    assert.deepEqual(inspected.structuredContent.value.references.tools, []);
  });

  await t.test('caps serialized output after accounting for markers and escaped text', async () => {
    for (const character of ['x', '\\']) {
      const result = await execute(`return ${JSON.stringify(character)}.repeat(16000)`);
      const payload = result.structuredContent;
      assert.equal(payload.ok, true);
      assert.equal(payload.truncated, true);
      assert.ok(payload.value.includes(character.repeat(4)));
      assert.ok(Buffer.byteLength(JSON.stringify(payload), 'utf8') <= 8_192);
      assert.deepEqual(JSON.parse(result.content[0].text), payload);
    }
  });

  await t.test('handles parallel MCP tool calls via concurrency and queueing without Busy', async () => {
    const results = await Promise.all([
      execute('return 1 + 1'),
      execute('return 2 + 2'),
      execute('return 3 + 3'),
      execute('return 4 + 4'),
    ]);
    assert.deepEqual(results.map((r) => r.structuredContent), [
      { ok: true, value: 2 },
      { ok: true, value: 4 },
      { ok: true, value: 6 },
      { ok: true, value: 8 },
    ]);
  });

  await t.test('times out infinite loop and recovers cleanly', async () => {
    const timedOut = await execute('while (true) {}', { limits: { timeoutMs: 250 } });
    assert.equal(timedOut.isError, true);
    assert.equal(timedOut.structuredContent.error.kind, 'TimeoutExceeded');
    assert.deepEqual((await execute('return 7')).structuredContent, { ok: true, value: 7 });
  });
});
