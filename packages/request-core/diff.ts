export interface JsonDiffEntry {
  path: string;
  kind: "added" | "removed" | "changed" | "type_changed";
  before?: unknown;
  after?: unknown;
}

export function diffJsonValues(before: unknown, after: unknown, basePath = "$"): JsonDiffEntry[] {
  const entries: JsonDiffEntry[] = [];
  if (Object.is(before, after)) return entries;

  const beforeType = before === null ? "null" : Array.isArray(before) ? "array" : typeof before;
  const afterType = after === null ? "null" : Array.isArray(after) ? "array" : typeof after;

  if (beforeType !== afterType) {
    entries.push({ path: basePath, kind: "type_changed", before, after });
    return entries;
  }

  if (beforeType === "array") {
    const a = before as unknown[];
    const b = after as unknown[];
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i++) {
      const itemPath = `${basePath}[${i}]`;
      if (i >= a.length) entries.push({ path: itemPath, kind: "added", after: b[i] });
      else if (i >= b.length) entries.push({ path: itemPath, kind: "removed", before: a[i] });
      else entries.push(...diffJsonValues(a[i], b[i], itemPath));
    }
    return entries;
  }

  if (beforeType === "object") {
    const a = before as Record<string, unknown>;
    const b = after as Record<string, unknown>;
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      const keyPath = `${basePath}.${key}`;
      if (!(key in a)) entries.push({ path: keyPath, kind: "added", after: b[key] });
      else if (!(key in b)) entries.push({ path: keyPath, kind: "removed", before: a[key] });
      else entries.push(...diffJsonValues(a[key], b[key], keyPath));
    }
    return entries;
  }

  entries.push({ path: basePath, kind: "changed", before, after });
  return entries;
}

export interface TextDiffLine {
  kind: "equal" | "add" | "remove";
  text: string;
}

export function diffTextLines(before: string, after: string): TextDiffLine[] {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  const out: TextDiffLine[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (i < a.length && i < b.length) {
      if (a[i] === b[i]) out.push({ kind: "equal", text: a[i] });
      else {
        out.push({ kind: "remove", text: a[i] });
        out.push({ kind: "add", text: b[i] });
      }
    } else if (i < a.length) {
      out.push({ kind: "remove", text: a[i] });
    } else {
      out.push({ kind: "add", text: b[i] });
    }
  }
  return out;
}

export function summarizeDiff(beforeText: string, afterText: string): { isJson: boolean; jsonEntries: JsonDiffEntry[]; textLines: TextDiffLine[]; summary: string } {
  try {
    const a = JSON.parse(beforeText);
    const b = JSON.parse(afterText);
    const jsonEntries = diffJsonValues(a, b);
    return {
      isJson: true,
      jsonEntries,
      textLines: [],
      summary: jsonEntries.length === 0 ? "Responses are structurally identical." : `${jsonEntries.length} JSON difference(s) detected.`,
    };
  } catch {
    const textLines = diffTextLines(beforeText, afterText);
    const changes = textLines.filter((l) => l.kind !== "equal").length;
    return {
      isJson: false,
      jsonEntries: [],
      textLines,
      summary: changes === 0 ? "Responses are identical." : `${changes} changed line(s) detected.`,
    };
  }
}
