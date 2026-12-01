import { Worker } from 'node:worker_threads';
import {
  DEFAULT_CONCURRENCY,
  DEFAULT_MAX_QUEUE,
  WORKER_RESOURCE_LIMITS,
  WORKER_TIMEOUT_MS,
} from './limits.js';
import { failure } from './result.js';

const workerURL = new URL('./worker.js', import.meta.url);
const cancelled = () => failure('Cancelled', 'Execution cancelled.');

async function executeWorker(url, workerData, signal, timeoutMs, resourceLimits) {
  const worker = new Worker(url, {
    workerData,
    env: {},
    execArgv: [],
    resourceLimits,
  });

  let deadline;
  let onAbort;
  try {
    return await new Promise((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('messageerror', reject);
      worker.once('exit', (code) => reject(new Error(`Worker exited before returning a result (${code})`)));
      deadline = setTimeout(() => {
        resolve(failure('WorkerTimeout', 'Execution exceeded the worker deadline.'));
      }, timeoutMs);
      if (signal) {
        onAbort = () => resolve(cancelled());
        signal.addEventListener('abort', onAbort, { once: true });
        if (signal.aborted) onAbort();
      }
    });
  } finally {
    clearTimeout(deadline);
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    await worker.terminate();
  }
}

// Grants and config come from server configuration, not from MCP tool arguments.
export function createExecutor({
  config = {},
  url = workerURL,
  timeoutMs = WORKER_TIMEOUT_MS,
  concurrency = config.concurrency ?? DEFAULT_CONCURRENCY,
  maxQueue = config.maxQueue ?? DEFAULT_MAX_QUEUE,
  resourceLimits = WORKER_RESOURCE_LIMITS,
  reportError = console.error,
} = {}) {
  const limit = Math.max(1, concurrency);
  const queueCap = Math.max(0, maxQueue);
  let active = 0;
  const queue = [];

  function acquire(signal) {
    if (signal?.aborted) return Promise.resolve('cancelled');
    if (active < limit) {
      active++;
      return Promise.resolve('acquired');
    }
    if (queue.length >= queueCap) {
      return Promise.resolve('busy');
    }
    return new Promise((resolve) => {
      const waiter = {
        resolve,
        cleanup() {
          if (signal && waiter.onAbort) {
            signal.removeEventListener('abort', waiter.onAbort);
          }
        },
      };
      if (signal) {
        waiter.onAbort = () => {
          const index = queue.indexOf(waiter);
          if (index !== -1) queue.splice(index, 1);
          waiter.cleanup();
          resolve('cancelled');
        };
        signal.addEventListener('abort', waiter.onAbort, { once: true });
      }
      queue.push(waiter);
    });
  }

  function release() {
    while (queue.length > 0) {
      const next = queue.shift();
      next.cleanup();
      next.resolve('acquired');
      return;
    }
    active--;
  }

  return async (request, signal) => {
    const slot = await acquire(signal);
    if (slot === 'cancelled') return cancelled();
    if (slot === 'busy') {
      return failure('Busy', 'Too many CodeMode executions are in progress. Try again once one finishes.');
    }

    try {
      return await executeWorker(url, { ...request, config }, signal, timeoutMs, resourceLimits);
    } catch (error) {
      reportError('[fx-codemode] Worker failed:', error);
      if (error?.code === 'ERR_WORKER_OUT_OF_MEMORY') {
        return failure('MemoryLimitExceeded', 'Execution exceeded the worker memory limit.');
      }
      return failure('WorkerFailure', 'The execution worker did not return a result.');
    } finally {
      // Do not admit the next queued run until worker termination has completed.
      release();
    }
  };
}
