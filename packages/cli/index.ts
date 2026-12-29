import fs from "node:fs/promises";
import { importAnyFormat } from "../request-core/importers";
import { interpolateTemplate } from "../request-core/variables";
import type { ApiRequest } from "../request-core/types";

interface CliResult {
  name: string;
  method: string;
  url: string;
  status?: number;
  durationMs: number;
  passed: boolean;
  error?: string;
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

function toJUnit(name: string, results: CliResult[]): string {
  const failures = results.filter((r) => !r.passed).length;
  const cases = results
    .map((r) => {
      const fail = r.passed ? "" : `<failure message="${(r.error ?? `HTTP ${r.status}`).replace(/"/g, "&quot;")}" />`;
      return `  <testcase classname="${name.replace(/"/g, "&quot;")}" name="${r.method} ${r.name.replace(/"/g, "&quot;")}" time="${(r.durationMs / 1000).toFixed(3)}">${fail}</testcase>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="${name.replace(/"/g, "&quot;")}" tests="${results.length}" failures="${failures}">\n${cases}\n</testsuite>\n`;
}

async function runRequest(req: ApiRequest, env: Record<string, string>): Promise<CliResult> {
  const url = new URL(interpolateTemplate(req.url, { environment: env }));
  for (const p of req.queryParams ?? []) {
    if (p.enabled && p.key) url.searchParams.append(interpolateTemplate(p.key, { environment: env }), interpolateTemplate(p.value, { environment: env }));
  }
  const headers: Record<string, string> = {};
  for (const h of req.headers) {
    if (h.enabled && h.key.trim()) headers[h.key.trim()] = interpolateTemplate(h.value, { environment: env });
  }
  const body = req.method === "GET" || req.method === "HEAD" || req.bodyType === "none" ? undefined : interpolateTemplate(req.body, { environment: env });
  if (req.bodyType === "json" && body && !headers["content-type"] && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const start = performance.now();
  try {
    const res = await fetch(url, { method: req.method, headers, body, signal: AbortSignal.timeout(15_000) });
    await res.text();
    const durationMs = Math.round(performance.now() - start);
    return { name: req.name, method: req.method, url: url.toString(), status: res.status, durationMs, passed: res.status >= 200 && res.status < 400 };
  } catch (err) {
    return { name: req.name, method: req.method, url: url.toString(), durationMs: Math.round(performance.now() - start), passed: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function main() {
  const args = process.argv.slice(2);
  const collectionFile = args.find((a) => !a.startsWith("-") && a !== "run");
  if (!collectionFile) {
    console.error("Usage: npm run cli -- run <collection.json|openapi.yaml> [-e env.json] [--reporter cli|json|junit] [--out report.xml]");
    process.exit(1);
  }
  const raw = await fs.readFile(collectionFile, "utf8");
  const imported = importAnyFormat(raw);
  let env: Record<string, string> = { ...imported.variables };
  const envFile = getArg(args, "-e");
  if (envFile) {
    const envJson = JSON.parse(await fs.readFile(envFile, "utf8")) as Record<string, unknown>;
    if (Array.isArray(envJson.values)) {
      for (const v of envJson.values as Array<{ key?: string; value?: unknown; enabled?: boolean }>) {
        if (v.key && v.enabled !== false) env[v.key] = String(v.value ?? "");
      }
    } else {
      env = { ...env, ...Object.fromEntries(Object.entries(envJson).map(([k, v]) => [k, String(v ?? "")])) };
    }
  }
  const reporter = getArg(args, "--reporter") ?? "cli";
  const outFile = getArg(args, "--out");
  const results: CliResult[] = [];
  for (const req of imported.requests) {
    const result = await runRequest(req, env);
    results.push(result);
    if (reporter === "cli") {
      console.log(`${result.passed ? "PASS" : "FAIL"} ${result.method} ${result.name} (${result.status ?? "ERR"}, ${result.durationMs} ms)${result.error ? ` — ${result.error}` : ""}`);
    }
  }
  const output = reporter === "junit" ? toJUnit(imported.collectionName, results) : reporter === "json" ? JSON.stringify(results, null, 2) : "";
  if (outFile && output) await fs.writeFile(outFile, output, "utf8");
  else if (output) console.log(output);

  const failed = results.filter((r) => !r.passed).length;
  console.log(`\nSummary: ${results.length - failed}/${results.length} passed`);
  if (failed > 0) process.exit(1);
}

void main();
