import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const entry = fileURLToPath(new URL('../src/server.js', import.meta.url));

test('Workspace read-only CodeMode tools over stdio', { timeout: 25_000 }, async (t) => {
  const outer = await mkdtemp(join(tmpdir(), 'fx-codemode-ws-'));
  const workspace = join(outer, 'repo');
  const outsideFile = join(outer, 'secret.txt');

  const client = new Client({ name: 'fx-codemode-ws-test', version: '0.2.0' });
  t.after(async () => {
    try { await client.close(); } finally { await rm(outer, { recursive: true, force: true }); }
  });

  await mkdir(join(workspace, 'src'), { recursive: true });
  await mkdir(join(workspace, 'node_modules', 'pkg'), { recursive: true });
  await writeFile(outsideFile, 'TOP_SECRET_DATA\n');
  await writeFile(join(workspace, '.hidden.txt'), 'secret-hidden\n');
  await writeFile(join(workspace, 'binary.bin'), Buffer.from([0x00, 0x01, 0x02, 0x54, 0x4f, 0x44, 0x4f]));
  await writeFile(join(workspace, 'README.md'), '# Demo\nLine 2: 한글 테스트\nLine 3: TODO fix\n');
  await writeFile(join(workspace, 'src', 'app.js'), 'export const answer = 42;\n// TODO check\n// todo lowercase\n');
  await writeFile(join(workspace, 'node_modules', 'pkg', 'index.js'), '// TODO ignored\n');
  await symlink(outsideFile, join(workspace, 'escape-link.txt'));

  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: { CODEMODE_ROOT: workspace },
  }));

  const execute = (code, options = {}) => client.callTool({ name: 'execute_js', arguments: { code, ...options } });

  await t.test('discovers workspace tools via search() and inspect_js', async () => {
    const inspected = await client.callTool({ name: 'inspect_js', arguments: {} });
    const paths = inspected.structuredContent.value.catalog.map((c) => c.path);
    assert.deepEqual(paths, ['workspace.list', 'workspace.read', 'workspace.search', 'workspace.stat']);

    const found = await execute('return search("workspace").items.map(i => i.path).sort();');
    assert.deepEqual(found.structuredContent, {
      ok: true,
      value: ['tools.workspace.list', 'tools.workspace.read', 'tools.workspace.search', 'tools.workspace.stat'],
    });
  });

  await t.test('a comparison is not a workspace call, but an explicit call runs once before failure', async () => {
    const compared = await execute('const b = 2; return await (tools.workspace.stat < b > ("README.md"));', {
      includeToolCalls: true,
    });
    assert.equal(compared.isError, true);
    assert.equal(compared.structuredContent.error.kind, 'InvalidDataValue');
    assert.deepEqual(compared.structuredContent.toolCalls, []);

    const failed = await execute(`
      const a = 1, b = 2;
      await tools.workspace.stat(a < b > (0) ? 'README.md' : 'missing');
      return null.x;
    `, { includeToolCalls: true });
    assert.equal(failed.isError, true);
    assert.equal(failed.structuredContent.error.kind, 'ExecutionFailure');
    assert.deepEqual(failed.structuredContent.toolCalls, [{ name: 'workspace.stat', status: 'success' }]);
  });

  await t.test('batches list, freeform stat, line-sliced read, and search in one MCP call', async () => {
    const res = await execute(`
      const listed = await tools.workspace.list({ recursive: true });
      const readmeStat = await tools.workspace.stat('README.md');
      const slice = await tools.workspace.read({ path: 'README.md', startLine: 2, endLine: 2 });
      const hits = await tools.workspace.search({ query: 'TODO' });
      return {
        paths: listed.entries.map(e => e.path),
        readmeType: readmeStat.type,
        line2: slice.text,
        totalLines: slice.totalLines,
        matchFiles: hits.matches.map(m => m.path + ':' + m.line),
      };
    `, { includeToolCalls: true });

    assert.equal(res.isError, false);
    const val = res.structuredContent.value;
    assert.ok(val.paths.includes('README.md'));
    assert.ok(val.paths.includes('src/app.js'));
    assert.ok(!val.paths.some((p) => p.includes('node_modules')));
    assert.ok(!val.paths.includes('escape-link.txt'));
    assert.equal(val.readmeType, 'file');
    assert.equal(val.line2, 'Line 2: 한글 테스트');
    assert.deepEqual(val.matchFiles, ['README.md:3', 'src/app.js:2', 'src/app.js:3']);
    assert.equal(res.structuredContent.toolCalls.length, 4);
  });

  await t.test('supports regex/caseSensitive search, hidden listing, maxEntries/maxMatches, and error paths', async () => {
    const res = await execute(`
      const caseOnly = await tools.workspace.search({ query: 'TODO', caseSensitive: true });
      const regexHits = await tools.workspace.search({ query: 'answer\\\\s*=\\\\s*\\\\d+', regex: true });
      const cappedSearch = await tools.workspace.search({ query: 'TODO', maxMatches: 1 });
      const withHidden = await tools.workspace.list({ includeHidden: true });
      const cappedList = await tools.workspace.list({ recursive: true, maxEntries: 1 });
      const dirStat = await tools.workspace.stat('src');
      const pastEnd = await tools.workspace.read({ path: 'README.md', startLine: 99, endLine: 120 });
      return {
        caseCount: caseOnly.matches.length,
        regexMatch: regexHits.matches[0]?.path,
        cappedSearchTrunc: cappedSearch.truncated,
        hasHidden: withHidden.entries.some(e => e.path === '.hidden.txt'),
        cappedListTrunc: cappedList.truncated,
        dirType: dirStat.type,
        pastEndText: pastEnd.text,
      };
    `);
    assert.equal(res.isError, false);
    assert.deepEqual(res.structuredContent.value, {
      caseCount: 2,
      regexMatch: 'src/app.js',
      cappedSearchTrunc: true,
      hasHidden: true,
      cappedListTrunc: true,
      dirType: 'dir',
      pastEndText: '',
    });

    // Error paths: reading a directory, listing a file, empty search query, invalid regex
    for (const badCode of [
      'return await tools.workspace.read({ path: "src" });',
      'return await tools.workspace.list({ dir: "README.md" });',
      'return await tools.workspace.search({ query: "" });',
      'return await tools.workspace.search({ query: "[", regex: true });',
    ]) {
      const errRes = await execute(badCode);
      assert.equal(errRes.isError, true);
      assert.equal(errRes.structuredContent.error.kind, 'ToolFailure');
    }
  });

  await t.test('blocks path traversal and symlink escapes outside workspace root', async () => {
    for (const target of ['../secret.txt', 'escape-link.txt']) {
      const readRes = await execute(`return await tools.workspace.read({ path: ${JSON.stringify(target)} });`);
      assert.equal(readRes.isError, true);
      assert.equal(readRes.structuredContent.error.kind, 'ToolFailure');
      assert.doesNotMatch(readRes.content[0].text, /TOP_SECRET_DATA/);

      const statRes = await execute(`return await tools.workspace.stat(${JSON.stringify(target)});`);
      assert.equal(statRes.isError, true);
      assert.equal(statRes.structuredContent.error.kind, 'ToolFailure');
    }
  });

  await t.test('truncates multi-byte UTF-8 reads cleanly on maxBytes boundary', async () => {
    const res = await execute('return await tools.workspace.read({ path: "README.md", maxBytes: 18 });');
    assert.equal(res.isError, false);
    assert.equal(res.structuredContent.value.truncated, true);
    assert.ok(typeof res.structuredContent.value.text === 'string');
    assert.ok(!res.structuredContent.value.text.includes('\uFFFD'));
  });

  await t.test('unknown workspace tools stay errors and suggest the real tool', async () => {
    const missed = await execute('return await tools.workspace.reads({ path: "README.md" });', {
      includeToolCalls: true,
    });
    assert.equal(missed.isError, true);
    assert.equal(missed.structuredContent.error.kind, 'UnknownTool');
    assert.match(missed.structuredContent.error.message, /Unknown tool 'workspace\.reads'/);
    assert.match(missed.structuredContent.error.message, /Did you mean tools\.workspace\.read\?/);
    assert.deepEqual(missed.structuredContent.toolCalls ?? [], []);
    assert.doesNotMatch(missed.content[0].text, /TOP_SECRET_DATA/);
  });
});
