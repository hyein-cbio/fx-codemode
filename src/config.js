import { readFileSync } from 'node:fs';
import { delimiter, isAbsolute, resolve } from 'node:path';
import { DEFAULT_CONCURRENCY, DEFAULT_MAX_QUEUE } from './limits.js';

const NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;

function parseBoundedInt(raw, fallback, min, max) {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Expected an integer between ${min} and ${max}, got "${raw}".`);
  }
  return value;
}

function parseJsonConfig(raw, label, cwd) {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return JSON.parse(trimmed);
  }
  const filePath = resolve(cwd, trimmed);
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function resolveAuthConfig(auth, env) {
  if (!auth || typeof auth !== 'object' || Array.isArray(auth)) return undefined;
  const resolved = {};
  for (const [schemeName, entry] of Object.entries(auth)) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.type === 'bearer') {
      const token = entry.token ?? (entry.env ? env[entry.env] : undefined);
      if (typeof token === 'string' && token.length > 0) {
        resolved[schemeName] = { type: 'bearer', token };
      }
    } else if (entry.type === 'apiKey') {
      const value = entry.value ?? (entry.env ? env[entry.env] : undefined);
      if (typeof value === 'string' && value.length > 0) {
        resolved[schemeName] = { type: 'apiKey', value };
      }
    } else if (entry.type === 'header') {
      const value = entry.value ?? (entry.env ? env[entry.env] : undefined);
      if (typeof entry.name === 'string' && entry.name.length > 0 && typeof value === 'string' && value.length > 0) {
        resolved[schemeName] = { type: 'header', name: entry.name, value };
      }
    } else if (entry.type === 'basic') {
      const username = entry.username ?? (entry.usernameEnv ? env[entry.usernameEnv] : undefined);
      const password = entry.password ?? (entry.passwordEnv ? env[entry.passwordEnv] : undefined);
      if (typeof username === 'string' && typeof password === 'string') {
        resolved[schemeName] = { type: 'basic', username, password };
      }
    }
  }
  return Object.keys(resolved).length > 0 ? resolved : undefined;
}

function parseOpenApiSpecs(raw, env, cwd) {
  if (!raw || !raw.trim()) return [];
  const parsed = parseJsonConfig(raw, 'CODEMODE_OPENAPI_SPECS', cwd);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  const specs = [];
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('Each CODEMODE_OPENAPI_SPECS entry must be an object.');
    }
    if (typeof item.name !== 'string' || !NAME_RE.test(item.name)) {
      throw new Error(`Invalid OpenAPI namespace name: "${item.name}".`);
    }
    const specPath = typeof item.specPath === 'string' ? resolve(cwd, item.specPath) : undefined;
    if (!specPath && (!item.spec || typeof item.spec !== 'object')) {
      throw new Error(`OpenAPI entry "${item.name}" requires either "spec" or "specPath".`);
    }
    specs.push({
      name: item.name,
      ...(specPath ? { specPath } : { spec: item.spec }),
      ...(typeof item.baseUrl === 'string' && { baseUrl: item.baseUrl }),
      ...(item.headers && typeof item.headers === 'object' && !Array.isArray(item.headers) && { headers: item.headers }),
      ...(item.auth && { resolvedAuth: resolveAuthConfig(item.auth, env) }),
    });
  }
  return specs;
}

function parseSkillFiles(raw) {
  if (!raw || !raw.trim()) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('CODEMODE_SKILLS must be a JSON object mapping skill names to absolute SKILL.md paths.');
  }
  const files = {};
  for (const [name, filePath] of Object.entries(parsed)) {
    if (!NAME_RE.test(name) || typeof filePath !== 'string' || !isAbsolute(filePath)) {
      throw new Error(`Invalid CODEMODE_SKILLS entry for "${name}".`);
    }
    files[name] = filePath;
  }
  return files;
}

export function loadConfig({ env = process.env, cwd = process.cwd() } = {}) {
  const disableWorkspace = env.CODEMODE_DISABLE_WORKSPACE === '1' || env.CODEMODE_DISABLE_WORKSPACE === 'true';
  let workspaceRoot = null;
  if (!disableWorkspace) {
    if (env.CODEMODE_ROOT !== undefined) {
      workspaceRoot = env.CODEMODE_ROOT.trim() ? resolve(cwd, env.CODEMODE_ROOT.trim()) : null;
    } else {
      workspaceRoot = resolve(cwd);
    }
  }

  const skillDirs = (env.CODEMODE_SKILL_DIRS ?? '')
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => resolve(cwd, entry));

  const skillFiles = parseSkillFiles(env.CODEMODE_SKILLS);
  const openapiSpecs = parseOpenApiSpecs(env.CODEMODE_OPENAPI_SPECS, env, cwd);
  const concurrency = parseBoundedInt(env.CODEMODE_CONCURRENCY, DEFAULT_CONCURRENCY, 1, 8);
  const maxQueue = parseBoundedInt(env.CODEMODE_MAX_QUEUE, DEFAULT_MAX_QUEUE, 0, 32);

  return {
    workspaceRoot,
    skillDirs,
    skillFiles,
    openapiSpecs,
    concurrency,
    maxQueue,
  };
}
