export const MAX_CODE_BYTES = 16 * 1024;
export const MAX_BINDING_BYTES = 64 * 1024;
export const MAX_SNAPSHOT_BYTES = 128 * 1024;
export const MAX_RUN_TIMEOUT_MS = 5_000;
export const MAX_TOOL_CALLS = 64;
export const MAX_AST_NODES = 4_000;
export const MAX_AST_DEPTH = 64;
export const MAX_RESULT_BYTES = 8 * 1024;
export const WORKER_TIMEOUT_MS = 8_000;

export const DEFAULT_CONCURRENCY = 2;
export const DEFAULT_MAX_QUEUE = 8;

export const WORKER_RESOURCE_LIMITS = {
  maxOldGenerationSizeMb: 128,
  maxYoungGenerationSizeMb: 32,
};

export const codeModeLimits = {
  timeoutMs: 1_500,
  maxToolCalls: 16,
  maxOutputBytes: MAX_RESULT_BYTES,
};
