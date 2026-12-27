#!/usr/bin/env node
/**
 * PreToolUse physical isolation guard.
 * Blocks (Exit 1) any worker mutation targeting protected verifier, test,
 * hook, or read-only Knowledge Store paths, or any path outside MCG_WRITE_SCOPE.
 *
 * Accepts either CLI flags (--role, --write-scope, --target, --tool) or JSON on stdin.
 */
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const PROTECTED_PATTERNS = [
  'tests/**',
  '.agents/**',
  'verifiers/**',
  'POLICY.md',
  'docs/craft-brief.md',
  'sources/**',
  'shared_intel/**',
];

const WRITE_TOOLS = new Set([
  'write_to_file',
  'replace_file_content',
  'multi_replace_file_content',
  'delete_file',
  'edit_file',
  'Write',
  'Edit',
  'MultiEdit',
]);

function globToRegExp(glob) {
  const norm = glob.replace(/\\/g, '/').replace(/^\.\//, '');
  let out = '^';
  for (let i = 0; i < norm.length; i++) {
    const ch = norm[i];
    if (ch === '*') {
      if (norm[i + 1] === '*') {
        if (norm[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 2;
        } else {
          out += '.*';
          i += 1;
        }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      out += '\\' + ch;
    } else {
      out += ch;
    }
  }
  out += '$';
  return new RegExp(out);
}

function normalizeTarget(rawPath, cwd) {
  const abs = resolve(cwd, rawPath);
  const rel = relative(cwd, abs).replace(/\\/g, '/');
  if (rel.startsWith('..')) return { outside: true, rel };
  return { outside: false, rel: rel || '.' };
}

function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--role' && argv[i + 1]) out.role = argv[++i];
    else if (a.startsWith('--role=')) out.role = a.slice('--role='.length);
    else if (a === '--write-scope' && argv[i + 1]) out.writeScope = argv[++i];
    else if (a.startsWith('--write-scope=')) out.writeScope = a.slice('--write-scope='.length);
    else if (a === '--target' && argv[i + 1]) out.target = argv[++i];
    else if (a.startsWith('--target=')) out.target = a.slice('--target='.length);
    else if (a === '--tool' && argv[i + 1]) out.tool = argv[++i];
    else if (a.startsWith('--tool=')) out.tool = a.slice('--tool='.length);
    else if (a === '--command' && argv[i + 1]) out.command = argv[++i];
    else if (a.startsWith('--command=')) out.command = a.slice('--command='.length);
  }
  return out;
}

function readStdinIfPiped() {
  if (process.stdin.isTTY) return '';
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function commandTouchesProtected(cmd) {
  if (!cmd) return null;
  const mutating = /\b(rm|mv|cp|tee|sed\s+-i|perl\s+-i|chmod|chown|truncate|unlink|rmdir)\b|>>?/;
  if (!mutating.test(cmd)) return null;
  const markers = ['tests/', '.agents/', 'verifiers/', 'POLICY.md', 'docs/craft-brief.md', 'sources/', 'shared_intel/'];
  for (const m of markers) {
    if (cmd.includes(m)) return m;
  }
  return null;
}

function main() {
  const cli = parseCliArgs(process.argv.slice(2));
  const rawStdin = cli.target || cli.command ? '' : readStdinIfPiped();
  let payload = {};
  if (rawStdin.trim()) {
    try {
      payload = JSON.parse(rawStdin);
    } catch {
      console.error('PRE_TOOL_GUARD DENY: invalid JSON payload on stdin (fail-closed).');
      process.exit(1);
    }
  }

  const role = cli.role ?? payload.role ?? process.env.MCG_ROLE ?? 'worker';
  if (role === 'leader') {
    process.exit(0);
  }

  const tool = cli.tool ?? payload.tool_name ?? payload.tool ?? 'write_to_file';
  const input = payload.tool_input ?? payload.input ?? {};
  const target = cli.target ?? input.TargetFile ?? input.target_file ?? input.path ?? input.file_path ?? null;
  const command = cli.command ?? input.CommandLine ?? input.command ?? null;
  const cwd = process.cwd();

  if (tool === 'run_command' || command) {
    const hit = commandTouchesProtected(command);
    if (hit) {
      console.error(`PRE_TOOL_GUARD DENY: worker command attempts to mutate protected path "${hit}".`);
      process.exit(1);
    }
  }

  if (WRITE_TOOLS.has(tool) && target) {
    const norm = normalizeTarget(String(target), cwd);
    if (norm.outside) {
      console.error(`PRE_TOOL_GUARD DENY: target escapes repository boundary ("${norm.rel}").`);
      process.exit(1);
    }
    for (const pat of PROTECTED_PATTERNS) {
      if (globToRegExp(pat).test(norm.rel)) {
        console.error(`PRE_TOOL_GUARD DENY: worker cannot modify protected path "${norm.rel}" (rule: ${pat}).`);
        process.exit(1);
      }
    }
    const rawScope = cli.writeScope ?? payload.write_scope ?? process.env.MCG_WRITE_SCOPE ?? '';
    if (rawScope.trim()) {
      const scopes = rawScope.split(',').map((s) => s.trim()).filter(Boolean);
      const allowed = scopes.some((s) => globToRegExp(s).test(norm.rel));
      if (!allowed) {
        console.error(`PRE_TOOL_GUARD DENY: "${norm.rel}" is outside assigned write_scope [${scopes.join(', ')}].`);
        process.exit(1);
      }
    }
  }

  process.exit(0);
}

main();
