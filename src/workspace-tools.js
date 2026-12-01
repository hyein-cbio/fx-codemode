import { constants } from 'node:fs';
import { open, readdir, realpath, stat } from 'node:fs/promises';
import { posix, relative, resolve, sep } from 'node:path';
import { Namespace, Tool, toolError } from '@opencode/codemode';
import { Effect, Schema } from 'effect';

const DEFAULT_READ_BYTES = 32 * 1024;
const MAX_READ_BYTES = 64 * 1024;
const MAX_SEARCH_FILE_BYTES = 128 * 1024;
const DEFAULT_IGNORED = new Set(['.git', 'node_modules']);

function toPosixRel(rootReal, targetReal) {
  const rel = relative(rootReal, targetReal);
  if (!rel) return '.';
  return rel.split(sep).join(posix.sep);
}

function isWithinRoot(rootReal, targetReal) {
  return targetReal === rootReal || targetReal.startsWith(`${rootReal}${sep}`);
}

async function resolveInsideRoot(rootReal, userPath = '.') {
  if (typeof userPath !== 'string' || userPath.includes('\0')) {
    throw new Error('Invalid workspace path.');
  }
  const candidate = resolve(rootReal, userPath || '.');
  if (!isWithinRoot(rootReal, candidate)) {
    throw new Error('Path escapes the configured workspace root.');
  }
  const resolved = await realpath(candidate);
  if (!isWithinRoot(rootReal, resolved)) {
    throw new Error('Path resolves outside the configured workspace root.');
  }
  return resolved;
}

async function readBoundedUtf8(filePath, maxBytes, signal) {
  signal.throwIfAborted();
  const handle = await open(filePath, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new Error('Target is not a regular file.');
    const readCap = Math.min(info.size, maxBytes + 1);
    const buffer = Buffer.alloc(readCap);
    let offset = 0;
    while (offset < readCap) {
      signal.throwIfAborted();
      const { bytesRead } = await handle.read(buffer, offset, readCap - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    const truncated = offset > maxBytes || info.size > maxBytes;
    let slice = buffer.subarray(0, Math.min(offset, maxBytes));
    // Avoid splitting a multi-byte UTF-8 sequence when truncating.
    if (truncated) {
      let trim = 0;
      while (trim < 4 && slice.length > 0) {
        try {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(slice);
          return { text, bytes: info.size, truncated };
        } catch {
          slice = slice.subarray(0, slice.length - 1);
          trim++;
        }
      }
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(slice);
    return { text, bytes: info.size, truncated };
  } finally {
    await handle.close();
  }
}

async function listEntries(rootReal, options, signal) {
  const startDir = await resolveInsideRoot(rootReal, options.dir ?? '.');
  const startStat = await stat(startDir);
  if (!startStat.isDirectory()) throw new Error('Target is not a directory.');

  const recursive = options.recursive ?? false;
  const includeHidden = options.includeHidden ?? false;
  const maxEntries = Math.min(Math.max(options.maxEntries ?? 100, 1), 500);
  const explicitRel = toPosixRel(rootReal, startDir);
  const queue = [startDir];
  const visitedDirs = new Set([startDir]);
  const entries = [];
  let truncated = false;

  while (queue.length > 0) {
    signal.throwIfAborted();
    const currentDir = queue.shift();
    const dirents = await readdir(currentDir, { withFileTypes: true });
    dirents.sort((a, b) => a.name.localeCompare(b.name));

    for (const dirent of dirents) {
      signal.throwIfAborted();
      if (!includeHidden && dirent.name.startsWith('.')) continue;
      if (recursive && DEFAULT_IGNORED.has(dirent.name) && explicitRel === '.') continue;

      const candidate = resolve(currentDir, dirent.name);
      let resolved;
      try {
        resolved = await realpath(candidate);
      } catch {
        continue;
      }
      if (!isWithinRoot(rootReal, resolved)) continue;

      let info;
      try {
        info = await stat(resolved);
      } catch {
        continue;
      }

      if (entries.length >= maxEntries) {
        truncated = true;
        return { dir: explicitRel, entries, truncated };
      }

      const relPath = toPosixRel(rootReal, resolved);
      if (info.isDirectory()) {
        entries.push({ path: relPath, type: 'dir' });
        if (recursive && !visitedDirs.has(resolved)) {
          visitedDirs.add(resolved);
          queue.push(resolved);
        }
      } else if (info.isFile()) {
        entries.push({ path: relPath, type: 'file', size: info.size });
      }
    }
  }

  return { dir: explicitRel, entries, truncated };
}

async function searchWorkspace(rootReal, options, signal) {
  const startDir = await resolveInsideRoot(rootReal, options.dir ?? '.');
  const startStat = await stat(startDir);
  if (!startStat.isDirectory()) throw new Error('Target is not a directory.');

  const maxMatches = Math.min(Math.max(options.maxMatches ?? 50, 1), 200);
  const maxFiles = Math.min(Math.max(options.maxFiles ?? 200, 1), 500);
  const caseSensitive = options.caseSensitive ?? false;
  const matcher = options.regex
    ? new RegExp(options.query, caseSensitive ? '' : 'i')
    : null;
  const needle = caseSensitive ? options.query : options.query.toLowerCase();

  const queue = [startDir];
  const visitedDirs = new Set([startDir]);
  const matches = [];
  let searchedFiles = 0;
  let truncated = false;

  while (queue.length > 0) {
    signal.throwIfAborted();
    const currentDir = queue.shift();
    const dirents = await readdir(currentDir, { withFileTypes: true });
    dirents.sort((a, b) => a.name.localeCompare(b.name));

    for (const dirent of dirents) {
      signal.throwIfAborted();
      if (dirent.name.startsWith('.') || DEFAULT_IGNORED.has(dirent.name)) continue;

      const candidate = resolve(currentDir, dirent.name);
      let resolved;
      try {
        resolved = await realpath(candidate);
      } catch {
        continue;
      }
      if (!isWithinRoot(rootReal, resolved)) continue;

      let info;
      try {
        info = await stat(resolved);
      } catch {
        continue;
      }

      if (info.isDirectory()) {
        if (!visitedDirs.has(resolved)) {
          visitedDirs.add(resolved);
          queue.push(resolved);
        }
        continue;
      }
      if (!info.isFile() || info.size > MAX_SEARCH_FILE_BYTES) continue;
      if (searchedFiles >= maxFiles) {
        truncated = true;
        return { matches, searchedFiles, truncated };
      }

      let content;
      try {
        const read = await readBoundedUtf8(resolved, MAX_SEARCH_FILE_BYTES, signal);
        if (read.text.includes('\0')) continue;
        content = read.text;
      } catch {
        continue;
      }

      searchedFiles++;
      const relPath = toPosixRel(rootReal, resolved);
      const lines = content.split(/\r?\n/);
      for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        const hit = matcher
          ? matcher.test(line)
          : (caseSensitive ? line : line.toLowerCase()).includes(needle);
        if (hit) {
          matches.push({ path: relPath, line: index + 1, text: line.slice(0, 240) });
          if (matches.length >= maxMatches) {
            truncated = true;
            return { matches, searchedFiles, truncated };
          }
        }
      }
    }
  }

  return { matches, searchedFiles, truncated };
}

export async function makeWorkspaceTools(workspaceRoot) {
  if (!workspaceRoot) return null;
  let rootReal;
  try {
    rootReal = await realpath(workspaceRoot);
    const info = await stat(rootReal);
    if (!info.isDirectory()) return null;
  } catch {
    return null;
  }

  return Namespace.make({
    description: 'Read-only access to files within the configured workspace root.',
    tools: {
      list: Tool.make({
        description: 'List files and directories inside the workspace root.',
        input: Schema.Struct({
          dir: Schema.optionalKey(Schema.String),
          recursive: Schema.optionalKey(Schema.Boolean),
          includeHidden: Schema.optionalKey(Schema.Boolean),
          maxEntries: Schema.optionalKey(Schema.Number),
        }),
        output: Schema.Struct({
          dir: Schema.String,
          entries: Schema.Array(Schema.Struct({
            path: Schema.String,
            type: Schema.Literals(['file', 'dir']),
            size: Schema.optionalKey(Schema.Number),
          })),
          truncated: Schema.Boolean,
        }),
        execute: Tool.idempotent((input) => Effect.tryPromise({
          try: (signal) => listEntries(rootReal, input, signal),
          catch: (error) => toolError(error instanceof Error ? error.message : 'Unable to list workspace directory.'),
        })),
      }),
      stat: Tool.make({
        description: 'Inspect metadata (type, size, mtimeMs) for a path inside the workspace root.',
        freeform: true,
        input: Schema.Struct({ path: Schema.String }),
        output: Schema.Struct({
          path: Schema.String,
          type: Schema.Literals(['file', 'dir', 'other']),
          size: Schema.Number,
          mtimeMs: Schema.Number,
        }),
        execute: Tool.idempotent(({ path }) => Effect.tryPromise({
          try: async (signal) => {
            signal.throwIfAborted();
            const resolved = await resolveInsideRoot(rootReal, path);
            const info = await stat(resolved);
            return {
              path: toPosixRel(rootReal, resolved),
              type: info.isFile() ? 'file' : info.isDirectory() ? 'dir' : 'other',
              size: info.size,
              mtimeMs: Math.trunc(info.mtimeMs),
            };
          },
          catch: (error) => toolError(error instanceof Error ? error.message : 'Unable to stat workspace path.'),
        })),
      }),
      read: Tool.make({
        description: 'Read a UTF-8 file inside the workspace root, with optional 1-based line range and byte limit.',
        input: Schema.Struct({
          path: Schema.String,
          startLine: Schema.optionalKey(Schema.Number),
          endLine: Schema.optionalKey(Schema.Number),
          maxBytes: Schema.optionalKey(Schema.Number),
        }),
        output: Schema.Struct({
          path: Schema.String,
          text: Schema.String,
          bytes: Schema.Number,
          totalLines: Schema.Number,
          startLine: Schema.Number,
          endLine: Schema.Number,
          truncated: Schema.Boolean,
        }),
        execute: Tool.idempotent(({ path, startLine, endLine, maxBytes }) => Effect.tryPromise({
          try: async (signal) => {
            const resolved = await resolveInsideRoot(rootReal, path);
            const cap = Math.min(Math.max(Math.trunc(maxBytes ?? DEFAULT_READ_BYTES), 1), MAX_READ_BYTES);
            const { text, bytes, truncated } = await readBoundedUtf8(resolved, cap, signal);
            const lines = text.split(/\r?\n/);
            const totalLines = lines.length;
            const from = Math.max(1, Math.trunc(startLine ?? 1));
            const to = Math.min(totalLines, Math.trunc(endLine ?? totalLines));
            const sliced = from <= to ? lines.slice(from - 1, to).join('\n') : '';
            return {
              path: toPosixRel(rootReal, resolved),
              text: sliced,
              bytes,
              totalLines,
              startLine: from,
              endLine: to,
              truncated,
            };
          },
          catch: (error) => toolError(error instanceof Error ? error.message : 'Unable to read workspace file.'),
        })),
      }),
      search: Tool.make({
        description: 'Search UTF-8 text files inside the workspace root for a substring or regular expression.',
        input: Schema.Struct({
          query: Schema.String,
          dir: Schema.optionalKey(Schema.String),
          regex: Schema.optionalKey(Schema.Boolean),
          caseSensitive: Schema.optionalKey(Schema.Boolean),
          maxMatches: Schema.optionalKey(Schema.Number),
          maxFiles: Schema.optionalKey(Schema.Number),
        }),
        output: Schema.Struct({
          matches: Schema.Array(Schema.Struct({
            path: Schema.String,
            line: Schema.Number,
            text: Schema.String,
          })),
          searchedFiles: Schema.Number,
          truncated: Schema.Boolean,
        }),
        execute: Tool.idempotent((input) => {
          if (!input.query) return Effect.fail(toolError('Search query must be non-empty.'));
          return Effect.tryPromise({
            try: (signal) => searchWorkspace(rootReal, input, signal),
            catch: (error) => toolError(error instanceof Error ? error.message : 'Unable to search workspace.'),
          });
        }),
      }),
    },
  });
}
