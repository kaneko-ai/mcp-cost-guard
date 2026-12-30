/**
 * Minimal JSONC support: strips // and /* *\/ comments and trailing commas
 * outside of string literals, so configs copied from editors still parse.
 * Linear time, no regex backtracking, zero-allocation fast path for plain JSON.
 */
function needsJsoncStrip(input: string): boolean {
  const n = input.length;
  let inString = false;
  for (let i = 0; i < n; i++) {
    const ch = input.charCodeAt(i);
    if (inString) {
      if (ch === 92 /* \\ */) i++;
      else if (ch === 34 /* " */) inString = false;
      continue;
    }
    if (ch === 34 /* " */) {
      inString = true;
    } else if (ch === 47 /* / */) {
      const next = i + 1 < n ? input.charCodeAt(i + 1) : 0;
      if (next === 47 /* / */ || next === 42 /* * */) return true;
    } else if (ch === 44 /* , */) {
      let j = i + 1;
      while (j < n) {
        const ws = input.charCodeAt(j);
        if (ws === 32 || ws === 9 || ws === 10 || ws === 13 || ws === 12 || ws === 11) j++;
        else break;
      }
      if (j < n) {
        const next = input.charCodeAt(j);
        if (next === 125 /* } */ || next === 93 /* ] */) return true;
      }
    }
  }
  return false;
}

/**
 * Single-pass scan returning whether JSONC stripping is needed and the observed
 * maximum bracket nesting depth outside strings. When `needsStrip` is false,
 * `maxDepth` is exact for the input; when true, re-measure depth after stripping.
 */
export function scanJsoncAndDepth(input: string): { needsStrip: boolean; maxDepth: number } {
  const n = input.length;
  let inString = false;
  let needsStrip = false;
  let depth = 0;
  let maxDepth = 0;
  for (let i = 0; i < n; i++) {
    const ch = input.charCodeAt(i);
    if (inString) {
      if (ch === 92 /* \\ */) i++;
      else if (ch === 34 /* " */) inString = false;
      continue;
    }
    if (ch === 34 /* " */) {
      inString = true;
    } else if (ch === 123 /* { */ || ch === 91 /* [ */) {
      depth++;
      if (depth > maxDepth) maxDepth = depth;
    } else if (ch === 125 /* } */ || ch === 93 /* ] */) {
      if (depth > 0) depth--;
    } else if (!needsStrip && ch === 47 /* / */) {
      const next = i + 1 < n ? input.charCodeAt(i + 1) : 0;
      if (next === 47 /* / */ || next === 42 /* * */) needsStrip = true;
    } else if (!needsStrip && ch === 44 /* , */) {
      let j = i + 1;
      while (j < n) {
        const ws = input.charCodeAt(j);
        if (ws === 32 || ws === 9 || ws === 10 || ws === 13 || ws === 12 || ws === 11) j++;
        else break;
      }
      if (j < n) {
        const next = input.charCodeAt(j);
        if (next === 125 /* } */ || next === 93 /* ] */) needsStrip = true;
      }
    }
  }
  return { needsStrip, maxDepth };
}

export function stripJsonc(input: string): string {
  if (!needsJsoncStrip(input)) return input;
  const parts: string[] = [];
  let start = 0;
  let i = 0;
  const n = input.length;
  let inString = false;
  while (i < n) {
    const ch = input.charCodeAt(i);
    if (inString) {
      if (ch === 92 /* \\ */ && i + 1 < n) {
        i += 2;
        continue;
      }
      if (ch === 34 /* " */) inString = false;
      i++;
      continue;
    }
    if (ch === 34 /* " */) {
      inString = true;
      i++;
      continue;
    }
    if (ch === 47 /* / */ && i + 1 < n && input.charCodeAt(i + 1) === 47 /* / */) {
      parts.push(input.slice(start, i));
      i += 2;
      while (i < n && input.charCodeAt(i) !== 10 /* \n */) i++;
      start = i;
      continue;
    }
    if (ch === 47 /* / */ && i + 1 < n && input.charCodeAt(i + 1) === 42 /* * */) {
      parts.push(input.slice(start, i));
      i += 2;
      while (i < n && !(input.charCodeAt(i) === 42 && i + 1 < n && input.charCodeAt(i + 1) === 47)) {
        if (input.charCodeAt(i) === 10 /* \n */) parts.push('\n');
        i++;
      }
      i += 2;
      start = i;
      continue;
    }
    i++;
  }
  if (start < n) parts.push(input.slice(start));
  return removeTrailingCommas(parts.join(''));
}

function removeTrailingCommas(input: string): string {
  const n = input.length;
  let parts: string[] | null = null;
  let start = 0;
  let inString = false;
  for (let i = 0; i < n; i++) {
    const ch = input.charCodeAt(i);
    if (inString) {
      if (ch === 92 /* \\ */ && i + 1 < n) i++;
      else if (ch === 34 /* " */) inString = false;
      continue;
    }
    if (ch === 34 /* " */) {
      inString = true;
      continue;
    }
    if (ch === 44 /* , */) {
      let j = i + 1;
      while (j < n && /\s/.test(input[j])) j++;
      if (j < n && (input.charCodeAt(j) === 125 /* } */ || input.charCodeAt(j) === 93 /* ] */)) {
        if (!parts) parts = [];
        parts.push(input.slice(start, i), ' ');
        start = i + 1;
      }
    }
  }
  if (!parts) return input;
  if (start < n) parts.push(input.slice(start));
  return parts.join('');
}

/** Convert a 0-based character offset into a 1-based line/column. */
export function offsetToLineCol(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let column = 1;
  const end = Math.min(Math.max(0, offset), text.length);
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) === 10 /* \n */) {
      line++;
      column = 1;
    } else {
      column++;
    }
  }
  return { line, column };
}
