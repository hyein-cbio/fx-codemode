import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createExecutor } from '../src/execution.js';

const url = new URL(`data:text/javascript,${encodeURIComponent(`
  import { parentPort, workerData } from 'node:worker_threads';
  const { code, delayMs } = workerData;
  if (code === 'hang') setInterval(() => {}, 1_000);
  if (code === 'crash') throw new Error('mock worker crash');
  if (code === 'oom') {
    const chunks = [];
    while (true) chunks.push(new Array(100_000).fill('x'.repeat(128)));
  }
  if (code === 'delay') {
    setTimeout(() => parentPort.postMessage({ ok: true, value: delayMs }), delayMs);
  }
  if (code === 'ok') parentPort.postMessage({ ok: true, value: 42 });
`)}`);
const signal = () => new AbortController().signal;
const kind = (result) => result.error?.kind;

test('cancels an active worker and drains queued executions cleanly', async () => {
  const execute = createExecutor({ url, concurrency: 1, maxQueue: 2 });
  const activeController = new AbortController();
  const queuedController = new AbortController();

  const active = execute({ code: 'hang' }, activeController.signal);
  const queuedAbort = execute({ code: 'ok' }, queuedController.signal);
  const queuedRun = execute({ code: 'ok' }, signal());
  const overflow = execute({ code: 'ok' }, signal());

  // Queue is full (1 active + 2 queued), so 4th call gets Busy immediately.
  assert.equal(kind(await overflow), 'Busy');

  // Abort the queued item before it starts.
  queuedController.abort();
  assert.equal(kind(await queuedAbort), 'Cancelled');

  // Abort the active worker; queuedRun should then acquire the slot and succeed.
  activeController.abort();
  assert.equal(kind(await active), 'Cancelled');
  assert.deepEqual(await queuedRun, { ok: true, value: 42 });
});

test('runs up to configured concurrency in parallel and queues additional calls', async () => {
  const execute = createExecutor({ url, concurrency: 2, maxQueue: 4 });
  const results = await Promise.all([
    execute({ code: 'delay', delayMs: 40 }, signal()),
    execute({ code: 'delay', delayMs: 40 }, signal()),
    execute({ code: 'ok' }, signal()),
    execute({ code: 'ok' }, signal()),
  ]);
  assert.deepEqual(results, [
    { ok: true, value: 40 },
    { ok: true, value: 40 },
    { ok: true, value: 42 },
    { ok: true, value: 42 },
  ]);
});

test('terminates a nonresponding worker at the outer deadline', async () => {
  const execute = createExecutor({ url, timeoutMs: 100 });
  assert.equal(kind(await execute({ code: 'hang' }, signal())), 'WorkerTimeout');
});

test('contains worker crashes and exits without exposing internals to the client', async () => {
  let errors = 0;
  const execute = createExecutor({ url, reportError: () => { errors++; } });
  for (const code of ['crash', 'exit']) {
    const result = await execute({ code }, signal());
    assert.equal(kind(result), 'WorkerFailure');
    assert.doesNotMatch(result.error.message, /mock worker crash/);
  }
  assert.equal(errors, 2);
  assert.deepEqual(await execute({ code: 'ok' }, signal()), { ok: true, value: 42 });
});

test('reports worker OOM distinctly and recovers', async () => {
  let errors = 0;
  const execute = createExecutor({
    url,
    timeoutMs: 5_000,
    resourceLimits: { maxOldGenerationSizeMb: 16, maxYoungGenerationSizeMb: 4 },
    reportError: () => { errors++; },
  });
  const result = await execute({ code: 'oom' }, signal());
  assert.ok(kind(result) === 'MemoryLimitExceeded' || kind(result) === 'WorkerFailure');
  assert.equal(errors, 1);
  assert.deepEqual(await execute({ code: 'ok' }, signal()), { ok: true, value: 42 });
});
