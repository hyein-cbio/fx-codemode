#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config.js';
import { createExecutor } from './execution.js';
import { executeInput, inspectInput, resumeInput } from './input.js';
import { toolResult } from './result.js';

if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error('fx-codemode requires Node.js 24 or later.');
  process.exit(1);
}

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const config = loadConfig();
const execute = createExecutor({ config });
const server = new McpServer({ name: 'fx-codemode', version });
const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: config.openapiSpecs.length > 0,
};

server.registerTool('execute_js', {
  title: 'Execute CodeMode JavaScript',
  description: 'Run confined CodeMode JavaScript and return JSON. Supports async/await, virtual standard-library modules (node:url, node:util, node:buffer, node:crypto), host extensions (node:path, fx:hash), JSON bindings, search() discovery, read-only workspace/skill/OpenAPI tools, and optional snapshot suspension.',
  inputSchema: executeInput,
  annotations,
}, async (request, { signal }) => toolResult(await execute({ ...request, mode: 'execute' }, signal)));

server.registerTool('resume_js', {
  title: 'Resume suspended CodeMode JavaScript',
  description: 'Resume a previously suspended CodeMode execution from its base64 snapshot and continue until completion or the next suspension.',
  inputSchema: resumeInput,
  annotations,
}, async (request, { signal }) => toolResult(await execute({ ...request, mode: 'resume' }, signal)));

server.registerTool('inspect_js', {
  title: 'Inspect CodeMode catalog and source',
  description: 'List available CodeMode tools, signatures, extensions, virtual modules, and optional OpenAPI skipped operations. Optionally scan source for static tool, module, and global references without executing code.',
  inputSchema: inspectInput,
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
}, async (request, { signal }) => toolResult(await execute({ ...request, mode: 'inspect' }, signal)));

await server.connect(new StdioServerTransport());
