import { createHash, createHmac } from 'node:crypto';
import { posix } from 'node:path';
import { Extension } from '@opencode/codemode';

const ALLOWED_ALGORITHMS = new Set(['sha256', 'sha384', 'sha512', 'md5']);
const ALLOWED_ENCODINGS = new Set(['hex', 'base64', 'base64url']);
const HASHER_STATE = Symbol('fx-codemode.hasher');

function assertAlgorithm(algorithm) {
  if (typeof algorithm !== 'string' || !ALLOWED_ALGORITHMS.has(algorithm)) {
    throw new TypeError(`Unsupported hash algorithm: ${String(algorithm)}. Use sha256, sha384, sha512, or md5.`);
  }
  return algorithm;
}

function assertEncoding(encoding = 'hex') {
  if (typeof encoding !== 'string' || !ALLOWED_ENCODINGS.has(encoding)) {
    throw new TypeError(`Unsupported digest encoding: ${String(encoding)}. Use hex, base64, or base64url.`);
  }
  return encoding;
}

function makeHasher(algorithm, initialChunks = []) {
  const alg = assertAlgorithm(algorithm);
  const chunks = [...initialChunks];
  return {
    [HASHER_STATE]: { algorithm: alg, chunks },
    algorithm: alg,
    update(data) {
      chunks.push(typeof data === 'string' ? data : String(data));
      return chunks.length;
    },
    digest(encoding = 'hex') {
      const enc = assertEncoding(encoding);
      const hasher = createHash(alg);
      for (const chunk of chunks) hasher.update(chunk);
      return hasher.digest(enc);
    },
  };
}

export function makeDefaultExtensions() {
  const pathExtension = Extension.make({
    name: 'path',
    modules: { path: 'path' },
    globals: {
      path: {
        sep: posix.sep,
        delimiter: posix.delimiter,
        join: (...parts) => posix.join(...parts),
        resolve: (...parts) => posix.resolve(...parts),
        relative: (from, to) => posix.relative(from, to),
        dirname: (p) => posix.dirname(p),
        basename: (p, ext) => posix.basename(p, ext),
        extname: (p) => posix.extname(p),
        normalize: (p) => posix.normalize(p),
        parse: (p) => posix.parse(p),
        format: (obj) => posix.format(obj),
        isAbsolute: (p) => posix.isAbsolute(p),
      },
    },
  });

  const hashExtension = Extension.make({
    name: 'hash',
    modules: { 'fx:hash': 'hash' },
    globals: {
      hash: {
        digest: (algorithm, data, encoding = 'hex') => {
          const alg = assertAlgorithm(algorithm);
          const enc = assertEncoding(encoding);
          return createHash(alg).update(typeof data === 'string' ? data : String(data)).digest(enc);
        },
        hmac: (algorithm, key, data, encoding = 'hex') => {
          const alg = assertAlgorithm(algorithm);
          const enc = assertEncoding(encoding);
          return createHmac(alg, typeof key === 'string' ? key : String(key))
            .update(typeof data === 'string' ? data : String(data))
            .digest(enc);
        },
        digestAsync: Extension.async(async (algorithm, data, encoding = 'hex') => {
          const alg = assertAlgorithm(algorithm);
          const enc = assertEncoding(encoding);
          return createHash(alg).update(typeof data === 'string' ? data : String(data)).digest(enc);
        }),
        Hasher: Extension.constructible((algorithm = 'sha256') => makeHasher(algorithm)),
      },
    },
    snapshot: {
      encode: (value) => {
        if (value && typeof value === 'object' && HASHER_STATE in value) {
          return value[HASHER_STATE];
        }
        return value;
      },
      decode: (data) => {
        if (data && typeof data === 'object' && typeof data.algorithm === 'string' && Array.isArray(data.chunks)) {
          return makeHasher(data.algorithm, data.chunks);
        }
        return data;
      },
    },
  });

  return [pathExtension, hashExtension];
}
