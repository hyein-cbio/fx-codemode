import { MAX_RESULT_BYTES, MAX_SNAPSHOT_BYTES } from './limits.js';

const jsonBytes = (value) => Buffer.byteLength(JSON.stringify(value));

export function failure(kind, message, location) {
  return { ok: false, error: { kind, message, ...(location && { location }) } };
}

function clip(text, limit) {
  const string = typeof text === 'string' ? text : String(text ?? '');
  if (string.length <= limit) return { value: string, clipped: false };
  return { value: `${string.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '')}…`, clipped: true };
}

function boundedDiagnostic({ kind, message, location, suggestions }) {
  const text = clip(message, 512);
  const hints = (suggestions ?? []).slice(0, 3).map((hint) => clip(hint, 128));
  const at = location && { line: location.line, column: location.column };
  return {
    value: {
      kind,
      message: text.value,
      ...(at && { location: at }),
      ...(hints.length && { suggestions: hints.map(({ value }) => value) }),
    },
    clipped: text.clipped || hints.some(({ clipped }) => clipped) || hints.length < (suggestions?.length ?? 0),
  };
}

function sanitizeCalls(calls) {
  return calls.map(({ name, status }) => ({ name, ...(status && { status }) }));
}

// Only transfer plain diagnostics to the parent. Drop upstream causes and stacks.
export function publicResult(result, { includeToolCalls = false, includeExtensionCalls = false } = {}) {
  if (result.ok === 'suspended') {
    return {
      ok: 'suspended',
      snapshot: result.snapshot,
      ...(result.snapshotBytes !== undefined && { snapshotBytes: result.snapshotBytes }),
      ...(includeToolCalls && result.toolCalls && { toolCalls: sanitizeCalls(result.toolCalls) }),
      ...(includeExtensionCalls && result.extensionCalls && { extensionCalls: sanitizeCalls(result.extensionCalls) }),
    };
  }

  const { ok, logs } = result;
  const error = ok ? undefined : boundedDiagnostic(result.error);
  const warnings = (result.warnings ?? []).slice(0, 8).map(boundedDiagnostic);
  const truncated = result.truncated === true || error?.clipped ||
    warnings.some(({ clipped }) => clipped) || warnings.length < (result.warnings?.length ?? 0);
  return {
    ok,
    ...(ok ? { value: result.value === undefined ? null : result.value } : { error: error.value }),
    ...(logs?.length && { logs }),
    ...(warnings.length && { warnings: warnings.map(({ value }) => value) }),
    ...(includeToolCalls && result.toolCalls && { toolCalls: sanitizeCalls(result.toolCalls) }),
    ...(includeExtensionCalls && result.extensionCalls && { extensionCalls: sanitizeCalls(result.extensionCalls) }),
    ...(truncated && { truncated: true }),
  };
}

function capResult(result) {
  if (result.ok === 'suspended') {
    const maxPayloadBytes = Math.ceil((MAX_SNAPSHOT_BYTES * 4) / 3) + MAX_RESULT_BYTES;
    if (jsonBytes(result) <= maxPayloadBytes) return result;
    return failure('SnapshotTooLarge', 'Suspended snapshot exceeded the maximum transfer size.');
  }

  if (jsonBytes(result) <= MAX_RESULT_BYTES) return result;

  // Keep the primary error and as many warnings/call records as fit in the metadata budget.
  const base = result.ok
    ? { ok: true, truncated: true }
    : { ok: false, error: result.error, truncated: true };

  if (result.toolCalls && jsonBytes({ ...base, toolCalls: result.toolCalls }) <= MAX_RESULT_BYTES / 2) {
    base.toolCalls = result.toolCalls;
  }
  if (result.extensionCalls && jsonBytes({ ...base, extensionCalls: result.extensionCalls }) <= MAX_RESULT_BYTES / 2) {
    base.extensionCalls = result.extensionCalls;
  }
  for (const warning of result.warnings ?? []) {
    const warnings = [...(base.warnings ?? []), warning];
    if (jsonBytes({ ...base, warnings }) > MAX_RESULT_BYTES / 2) break;
    base.warnings = warnings;
  }
  if (!result.ok) return base;

  // Preserve the original value and its exact JSON type if dropping oversized logs/metadata makes it fit.
  const normalizedValue = result.value === undefined ? null : result.value;
  const preserved = { ok: true, value: normalizedValue, ...base };
  if (jsonBytes(preserved) <= MAX_RESULT_BYTES) {
    return preserved;
  }

  // Otherwise return a bounded string preview, never a pretend complete JSON value.
  const preview = { ok: true, value: '…', ...base };
  const serialized = typeof normalizedValue === 'string' ? normalizedValue : JSON.stringify(normalizedValue);
  let budget = MAX_RESULT_BYTES - jsonBytes(preview);
  let end = 0;
  for (const character of serialized) {
    // Count post-escaping bytes without splitting Unicode code points.
    budget -= jsonBytes(character) - 2;
    if (budget < 0) break;
    end += character.length;
  }
  preview.value = `${serialized.slice(0, end)}…`;
  return preview;
}

export function toolResult(result) {
  const payload = capResult(result);
  return {
    isError: payload.ok === false,
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}
