import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const entry = fileURLToPath(new URL('../src/server.js', import.meta.url));

test('Portable dynamic skill discovery and explicit grants over stdio', { timeout: 25_000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'fx-codemode-skills-'));
  const skillsDir = join(root, 'skills-dir');
  const linkedTarget = join(root, 'shared-skills', 'alpha');
  const explicitDir = join(root, 'explicit', 'beta');
  const explicitFile = join(explicitDir, 'SKILL.md');

  const client = new Client({ name: 'fx-codemode-skills-test', version: '0.2.0' });
  t.after(async () => {
    try { await client.close(); } finally { await rm(root, { recursive: true, force: true }); }
  });

  await mkdir(skillsDir, { recursive: true });
  await mkdir(linkedTarget, { recursive: true });
  await mkdir(explicitDir, { recursive: true });

  const alphaText = '# Alpha Skill\nShared via directory symlink.\n';
  const betaText = '# Beta Skill\nUTF-8 fixture: 한글\n';
  await writeFile(join(linkedTarget, 'SKILL.md'), alphaText);
  await symlink(linkedTarget, join(skillsDir, 'alpha'));
  await writeFile(explicitFile, betaText);

  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: {
      CODEMODE_DISABLE_WORKSPACE: '1',
      CODEMODE_SKILL_DIRS: skillsDir,
      CODEMODE_SKILLS: JSON.stringify({ beta: explicitFile }),
    },
  }));

  const execute = (code, options = {}) => client.callTool({ name: 'execute_js', arguments: { code, ...options } });

  await t.test('catalog dynamically reflects only discovered/granted skill names', async () => {
    const { structuredContent } = await client.callTool({ name: 'inspect_js', arguments: {} });
    const paths = structuredContent.value.catalog.map((item) => item.path);
    assert.deepEqual(paths, ['skills.list', 'skills.read']);
    const readSig = structuredContent.value.catalog.find((item) => item.path === 'skills.read').signature;
    assert.match(readSig, /"alpha"/);
    assert.match(readSig, /"beta"/);
    assert.doesNotMatch(readSig, /"board"|"ccc"/);
  });

  await t.test('lists and batch-reads skills via both object and freeform call syntax', async () => {
    const { structuredContent } = await execute(`
      const { skills } = await tools.skills.list({});
      const alpha = await tools.skills.read('alpha');
      const beta = await tools.skills.read({ name: 'beta' });
      return {
        skills,
        totalBytes: alpha.bytes + beta.bytes,
        betaTitle: beta.text.split('\\n')[0],
      };
    `, { includeToolCalls: true });

    assert.deepEqual(structuredContent, {
      ok: true,
      value: {
        skills: ['alpha', 'beta'],
        totalBytes: Buffer.byteLength(alphaText) + Buffer.byteLength(betaText),
        betaTitle: '# Beta Skill',
      },
      toolCalls: [
        { name: 'skills.list', status: 'success' },
        { name: 'skills.read', status: 'success' },
        { name: 'skills.read', status: 'success' },
      ],
    });
  });

  await t.test('rejects unknown names and refuses final symlinks, oversized files, and invalid UTF-8', async () => {
    const unknown = await execute('return await tools.skills.read({ name: "gamma" });');
    assert.equal(unknown.isError, true);
    assert.equal(unknown.structuredContent.error.kind, 'InvalidToolInput');

    const readBeta = 'return await tools.skills.read("beta");';
    await rm(explicitFile);
    await assertFailure(readBeta);

    await symlink(join(linkedTarget, 'SKILL.md'), explicitFile);
    await assertFailure(readBeta);

    await rm(explicitFile);
    await writeFile(explicitFile, Buffer.alloc(32 * 1024 + 1, 0x61));
    await assertFailure(readBeta);

    await writeFile(explicitFile, Buffer.from([0xff]));
    await assertFailure(readBeta);

    async function assertFailure(code) {
      const result = await execute(code);
      assert.equal(result.isError, true);
      assert.equal(result.structuredContent.error.kind, 'ToolFailure');
      assert.ok(!result.content[0].text.includes(root));
    }
  });
});
