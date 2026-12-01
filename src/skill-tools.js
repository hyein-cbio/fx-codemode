import { constants } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { Namespace, Tool, toolError } from '@opencode/codemode';
import { Effect, Schema } from 'effect';

const MAX_SKILL_BYTES = 32 * 1024;
const SKILL_NAME_RE = /^[a-zA-Z0-9._-]{1,64}$/;

async function readSkillFile(filePath, { noFollow }, signal) {
  signal.throwIfAborted();
  const flags = constants.O_RDONLY | constants.O_NONBLOCK | (noFollow ? constants.O_NOFOLLOW : 0);
  const file = await open(filePath, flags);
  try {
    const stats = await file.stat();
    if (!stats.isFile() || stats.size > MAX_SKILL_BYTES) throw new Error('Invalid skill file');

    // Read one extra byte to detect a file that grew after stat().
    const buffer = Buffer.alloc(MAX_SKILL_BYTES + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      signal.throwIfAborted();
      const { bytesRead } = await file.read(buffer, bytes, buffer.length - bytes, bytes);
      if (bytesRead === 0) break;
      bytes += bytesRead;
    }
    if (bytes > MAX_SKILL_BYTES) throw new Error('Skill file is too large');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytes));
    return { text, bytes };
  } finally {
    await file.close();
  }
}

export async function discoverSkillGrants({ skillDirs = [], skillFiles = {} } = {}) {
  const grants = new Map();

  for (const dir of skillDirs) {
    if (!dir || !isAbsolute(dir)) continue;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!SKILL_NAME_RE.test(entry.name) || entry.name.startsWith('.')) continue;
      const candidate = join(dir, entry.name, 'SKILL.md');
      try {
        const info = await stat(candidate);
        if (!info.isFile()) continue;
      } catch {
        continue;
      }
      if (!grants.has(entry.name)) {
        // Discovered skill subdirectories may themselves be symlinks (e.g. ~/.agents/skills/*),
        // while the final SKILL.md must still be a regular non-symlink file.
        grants.set(entry.name, { path: candidate, noFollow: true });
      }
    }
  }

  for (const [name, filePath] of Object.entries(skillFiles ?? {})) {
    if (!filePath || !SKILL_NAME_RE.test(name) || !isAbsolute(filePath) || basename(filePath) !== 'SKILL.md') {
      continue;
    }
    grants.set(name, { path: filePath, noFollow: true });
  }

  return grants;
}

export async function makeSkillTools(config = {}) {
  const grants = await discoverSkillGrants(config);
  const names = [...grants.keys()].sort();
  if (names.length === 0) return null;

  return Namespace.make({
    description: 'Read explicitly granted SKILL.md documents.',
    tools: {
      list: Tool.make({
        description: 'List the names of all granted skills.',
        input: Schema.Struct({}),
        output: Schema.Struct({ skills: Schema.Array(Schema.String) }),
        execute: Tool.idempotent(() => Effect.succeed({ skills: names })),
      }),
      read: Tool.make({
        description: `Read a granted SKILL.md (${names.join(', ')}). Returns UTF-8 text and byte count. Accepts no path.`,
        freeform: true,
        input: Schema.Struct({ name: Schema.Literals(names) }),
        output: Schema.Struct({ text: Schema.String, bytes: Schema.Number }),
        execute: Tool.idempotent(({ name }) => {
          const grant = grants.get(name);
          if (!grant) {
            return Effect.fail(toolError(`No SKILL.md is granted for ${name}.`));
          }
          return Effect.tryPromise({
            try: (signal) => readSkillFile(grant.path, { noFollow: grant.noFollow }, signal),
            catch: () => toolError(`Cannot read ${name}: expected a regular, non-symlink UTF-8 SKILL.md of at most 32 KiB.`),
          });
        }),
      }),
    },
  });
}
