import { z } from 'zod';
import {
  MAX_BINDING_BYTES,
  MAX_CODE_BYTES,
  MAX_RESULT_BYTES,
  MAX_RUN_TIMEOUT_MS,
  MAX_SNAPSHOT_BYTES,
  MAX_TOOL_CALLS,
} from './limits.js';

const MAX_BINDING_DEPTH = 32;
const MAX_BINDING_NODES = 16_000;
const IDENTIFIER_RE = /^[$_\p{ID_Start}][$_\u200C\u200D\p{ID_Continue}]*$/u;
const RESERVED_BINDINGS = new Set(['tools', 'search', '__proto__', 'constructor', 'prototype']);
const MAX_SNAPSHOT_BASE64_CHARS = Math.ceil((MAX_SNAPSHOT_BYTES * 4) / 3) + 4;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function boundedJson(value) {
  // Traverse iteratively before stringifying or passing nested data to CodeMode.
  const pending = [{ value, depth: 0 }];
  let visited = 0;
  let stringBytes = 0;
  while (pending.length) {
    const { value: current, depth } = pending.pop();
    if (++visited > MAX_BINDING_NODES || depth > MAX_BINDING_DEPTH) return false;
    if (typeof current === 'number' && !Number.isFinite(current)) return false;
    if (typeof current === 'string') {
      stringBytes += Buffer.byteLength(current);
      if (stringBytes > MAX_BINDING_BYTES) return false;
    } else if (current !== null && typeof current === 'object') {
      if (Object.hasOwn(current, '__proto__')) return false;
      for (const [key, child] of Object.entries(current)) {
        stringBytes += Buffer.byteLength(key);
        if (stringBytes > MAX_BINDING_BYTES) return false;
        if (pending.length + visited >= MAX_BINDING_NODES) return false;
        pending.push({ value: child, depth: depth + 1 });
      }
    }
  }
  return Buffer.byteLength(JSON.stringify(value)) <= MAX_BINDING_BYTES;
}

// Keep the exported JSON Schema free of `propertyNames` and Unicode property escapes
// for broad MCP/LLM provider compatibility, while validating keys and own `__proto__` at runtime.
const PROTO_SENTINEL = Symbol('fx-codemode.proto-rejected');

const bindingsSchema = z.preprocess((value) => {
  if (isPlainObject(value) && Object.hasOwn(value, '__proto__')) {
    return PROTO_SENTINEL;
  }
  return value;
}, z.looseObject({}).superRefine((value, ctx) => {
  for (const key of Object.keys(value)) {
    if (key.length === 0 || key.length > 64 || !IDENTIFIER_RE.test(key)) {
      ctx.addIssue({ code: 'custom', path: [key], message: 'Use a JavaScript identifier (max 64 chars).' });
      return;
    }
    if (RESERVED_BINDINGS.has(key)) {
      ctx.addIssue({ code: 'custom', path: [key], message: 'Reserved binding name.' });
      return;
    }
  }
  if (!boundedJson(value)) {
    ctx.addIssue({ code: 'custom', message: 'Use finite JSON values within 64 KiB and 32 levels.' });
  }
}));

const code = z.string().min(1).max(MAX_CODE_BYTES).regex(/\S/, 'Provide non-blank code.').refine(
  (text) => Buffer.byteLength(text) <= MAX_CODE_BYTES,
  `Code must fit in ${MAX_CODE_BYTES} UTF-8 bytes.`,
).describe('CodeMode source (up to 16 KiB UTF-8).');

const limitsSchema = z.strictObject({
  timeoutMs: z.number().int().min(1).max(MAX_RUN_TIMEOUT_MS).optional(),
  maxToolCalls: z.number().int().min(0).max(MAX_TOOL_CALLS).optional(),
  maxOutputBytes: z.number().int().min(0).max(MAX_RESULT_BYTES).optional(),
}).optional().describe('Optional interpreter budgets; the server still enforces its outer worker and result caps.');

const extensionName = z.string().min(1).max(32).regex(/^[a-z][a-z0-9_-]*$/);

export const executeInput = z.strictObject({
  code,
  bindings: bindingsSchema.optional()
    .describe('Read-only JSON globals for this run, e.g. {"rows":[1,2]}. Cannot replace tools or search.'),
  limits: limitsSchema,
  extensions: z.array(extensionName).max(16).optional()
    .describe('Optional subset of host extensions to enable for this run (defaults to all configured extensions).'),
  suspendAfterMs: z.number().int().min(1).max(MAX_RUN_TIMEOUT_MS).optional()
    .describe('Optionally suspend execution after this many ms and return a resumable base64 snapshot.'),
  includeToolCalls: z.boolean().optional().describe('Include the names and statuses of admitted tool calls in the result.'),
  includeExtensionCalls: z.boolean().optional().describe('Include the names and statuses of host extension calls in the result.'),
});

export const resumeInput = z.strictObject({
  snapshot: z.string().min(1).max(MAX_SNAPSHOT_BASE64_CHARS)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Provide a valid base64 snapshot string.')
    .describe('Base64-encoded snapshot returned by a previous suspended execute_js or resume_js call.'),
  limits: limitsSchema,
  extensions: z.array(extensionName).max(16).optional()
    .describe('Optional subset of host extensions; must match the extensions used when the snapshot was created.'),
  suspendAfterMs: z.number().int().min(1).max(MAX_RUN_TIMEOUT_MS).optional()
    .describe('Optionally suspend again after this many ms and return an updated snapshot.'),
  includeToolCalls: z.boolean().optional().describe('Include the names and statuses of admitted tool calls in the result.'),
  includeExtensionCalls: z.boolean().optional().describe('Include the names and statuses of host extension calls in the result.'),
});

export const inspectInput = z.strictObject({ code: code.optional() });
