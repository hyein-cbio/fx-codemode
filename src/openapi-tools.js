import { readFile } from 'node:fs/promises';
import { Namespace, OpenAPI } from '@opencode/codemode';
import { Effect } from 'effect';

const MAX_SPEC_BYTES = 2 * 1024 * 1024;

function makeAuthResolver(resolvedAuth) {
  if (!resolvedAuth) return undefined;
  return {
    resolve: ({ name }) => Effect.succeed(resolvedAuth[name]),
  };
}

export async function makeOpenApiTools(openapiSpecs = []) {
  if (!openapiSpecs.length) {
    return { namespace: null, skipped: {}, hasOpenApi: false };
  }

  const namespaces = {};
  const skipped = {};

  for (const entry of openapiSpecs) {
    let spec = entry.spec;
    if (!spec && entry.specPath) {
      const raw = await readFile(entry.specPath, 'utf8');
      if (Buffer.byteLength(raw, 'utf8') > MAX_SPEC_BYTES) {
        throw new Error(`OpenAPI spec "${entry.name}" exceeds ${MAX_SPEC_BYTES} bytes.`);
      }
      spec = JSON.parse(raw);
    }

    const built = OpenAPI.fromSpec({
      spec,
      baseUrl: entry.baseUrl,
      headers: entry.headers,
      auth: makeAuthResolver(entry.resolvedAuth),
    });

    namespaces[entry.name] = Namespace.make({
      description: typeof spec?.info?.title === 'string'
        ? `OpenAPI tools for ${spec.info.title}.`
        : `OpenAPI tools for ${entry.name}.`,
      tools: built.tools,
    });
    if (built.skipped.length > 0) {
      skipped[entry.name] = built.skipped;
    }
  }

  return {
    namespace: Namespace.make({
      description: 'Configured OpenAPI HTTP APIs.',
      tools: namespaces,
    }),
    skipped,
    hasOpenApi: true,
  };
}
