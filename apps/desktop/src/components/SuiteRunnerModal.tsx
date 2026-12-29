import { useState } from "react";
import { Check, FileDown, ListChecks, ShieldCheck, X, Zap } from "lucide-react";
import { evaluateAssertions } from "../../../../packages/request-core/assertions";
import type { ApiRequest, Assertion, AssertionResult } from "../../../../packages/request-core/types";

export interface SuiteRunRow {
  id: string;
  iteration: number;
  name: string;
  status?: number;
  duration?: number;
  passed: number;
  total: number;
  error?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  collectionName: string;
  requests: ApiRequest[];
  assertionsByRequest: Record<string, Assertion[]>;
  fallbackAssertions: Assertion[];
  environmentId: string;
  environmentValues: Record<string, string>;
}

const uid = () => Math.random().toString(36).slice(2, 9);

function parseDataFile(text: string): Array<Record<string, string>> {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    const arr = JSON.parse(trimmed) as Array<Record<string, unknown>>;
    return arr.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, String(v ?? "")])));
  }
  const lines = trimmed.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = line.split(",").map((c) => c.trim());
    return Object.fromEntries(headers.map((h, i) => [h, cols[i] ?? ""]));
  });
}

function toJUnitXml(collectionName: string, rows: SuiteRunRow[]): string {
  const failures = rows.filter((r) => r.error || r.passed !== r.total).length;
  const cases = rows
    .map((r) => {
      const failed = r.error || r.passed !== r.total;
      const body = failed ? `<failure message="${(r.error ?? `${r.passed}/${r.total} assertions passed`).replace(/"/g, "&quot;")}" />` : "";
      return `  <testcase classname="${collectionName.replace(/"/g, "&quot;")}" name="[#${r.iteration}] ${r.name.replace(/"/g, "&quot;")}" time="${((r.duration ?? 0) / 1000).toFixed(3)}">${body}</testcase>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="${collectionName.replace(/"/g, "&quot;")}" tests="${rows.length}" failures="${failures}">\n${cases}\n</testsuite>`;
}

export function SuiteRunnerModal({
  open,
  onClose,
  collectionName,
  requests,
  assertionsByRequest,
  fallbackAssertions,
  environmentId,
  environmentValues,
}: Props) {
  const [iterations, setIterations] = useState(1);
  const [delayMs, setDelayMs] = useState(0);
  const [stopOnError, setStopOnError] = useState(false);
  const [dataRows, setDataRows] = useState<Array<Record<string, string>>>([]);
  const [dataLabel, setDataLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<SuiteRunRow[]>([]);

  if (!open) return null;

  async function runSuite() {
    if (!window.apiPilot || busy) return;
    setBusy(true);
    setRows([]);
    const out: SuiteRunRow[] = [];
    const totalIters = dataRows.length > 0 ? dataRows.length : Math.max(1, Math.min(iterations, 50));

    outer: for (let iter = 0; iter < totalIters; iter++) {
      const iterEnv = { ...environmentValues, ...(dataRows[iter] ?? {}) };
      for (const req of requests) {
        const assertions = assertionsByRequest[req.id] ?? fallbackAssertions;
        try {
          const res = await window.apiPilot.executeRequest({
            requestId: req.id,
            method: req.method,
            url: req.url,
            queryParams: req.queryParams,
            headers: req.headers,
            body: req.body,
            bodyType: req.bodyType,
            formData: req.formData,
            graphql: req.graphql,
            settings: req.settings,
            environment: iterEnv,
            environmentId,
          });
          let assertionResults: AssertionResult[] = evaluateAssertions(res, assertions);
          if (req.postResponseScript?.trim()) {
            const scriptRes = await window.apiPilot.runScript({
              phase: "post",
              script: req.postResponseScript,
              request: { method: req.method, url: req.url, headers: req.headers, queryParams: req.queryParams ?? [], body: req.body, bodyType: req.bodyType },
              response: { status: res.status, statusText: res.statusText, headers: res.headers, body: res.body, durationMs: res.durationMs, sizeBytes: res.sizeBytes },
              environment: iterEnv,
              collectionVariables: {},
              globalVariables: {},
            });
            assertionResults = [...assertionResults, ...scriptRes.assertions];
          }
          const passed = assertionResults.filter((a) => a.passed).length;
          out.push({ id: uid(), iteration: iter + 1, name: req.name, status: res.status, duration: res.durationMs, passed, total: assertionResults.length });
          setRows([...out]);
          if (stopOnError && passed !== assertionResults.length) break outer;
        } catch (e) {
          out.push({ id: uid(), iteration: iter + 1, name: req.name, passed: 0, total: assertions.filter((a) => a.enabled).length, error: e instanceof Error ? e.message : "Failed" });
          setRows([...out]);
          if (stopOnError) break outer;
        }
        if (delayMs > 0) await new Promise((r) => setTimeout(r, Math.min(delayMs, 10_000)));
      }
    }
    setBusy(false);
  }

  function download(name: string, content: string, mime: string) {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const passedCount = rows.filter((r) => !r.error && r.passed === r.total).length;
  const failedCount = rows.length - passedCount;

  return (
    <div className="assistant-backdrop centered-modal" onClick={onClose}>
      <div className="suite-panel wide-suite" onClick={(e) => e.stopPropagation()}>
        <header className="cloud-panel-header">
          <div><ListChecks size={17} /><span><strong>Collection runner v2</strong><small>{collectionName} · {requests.length} requests</small></span></div>
          <button className="icon-button" onClick={onClose}><X size={16} /></button>
        </header>
        <div className="suite-content">
          <div className="suite-description"><ShieldCheck size={15} /><span>Supports iterations, delays, CSV/JSON data files, post-response scripts, and JUnit XML/JSON report export.</span></div>
          <div className="modal-toolbar">
            <label style={{ fontSize: 10 }}>Iterations <input className="compact-input" style={{ width: 56 }} type="number" min={1} max={50} value={dataRows.length || iterations} disabled={dataRows.length > 0} onChange={(e) => setIterations(Number(e.target.value))} /></label>
            <label style={{ fontSize: 10 }}>Delay (ms) <input className="compact-input" style={{ width: 68 }} type="number" min={0} max={10000} value={delayMs} onChange={(e) => setDelayMs(Number(e.target.value))} /></label>
            <label className="approval-check"><input type="checkbox" checked={stopOnError} onChange={(e) => setStopOnError(e.target.checked)} /> Stop on error</label>
          </div>
          <div className="modal-toolbar">
            <label className="outline-button" style={{ cursor: "pointer" }}>
              Load CSV/JSON data
              <input type="file" hidden accept=".csv,.json" onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((txt) => {
                  const parsed = parseDataFile(txt);
                  setDataRows(parsed);
                  setDataLabel(`${file.name} (${parsed.length} rows)`);
                });
                e.currentTarget.value = "";
              }} />
            </label>
            {dataLabel && <span style={{ fontSize: 9, color: "#72cba0" }}>{dataLabel}</span>}
            {dataRows.length > 0 && <button className="text-action" onClick={() => { setDataRows([]); setDataLabel(""); }}>Clear data</button>}
          </div>
          <button className="cloud-primary" disabled={busy || !requests.length} onClick={() => void runSuite()}>
            <Zap size={14} /> {busy ? "Running…" : `Run ${requests.length} requests × ${dataRows.length || iterations}`}
          </button>
          {rows.length > 0 && (
            <>
              <div className="suite-summary">
                <strong>{passedCount} passed</strong>
                <span>{failedCount} failed</span>
                <small>{rows.length} total</small>
                <button className="outline-button" onClick={() => download("test-report.xml", toJUnitXml(collectionName, rows), "application/xml")}><FileDown size={12} /> JUnit</button>
                <button className="outline-button" onClick={() => download("test-report.json", JSON.stringify(rows, null, 2), "application/json")}><FileDown size={12} /> JSON</button>
              </div>
              <div className="suite-results">
                {rows.map((r) => (
                  <div className="suite-result" key={r.id}>
                    <span className={`test-result-icon ${!r.error && r.passed === r.total ? "pass" : "fail"}`}>{!r.error && r.passed === r.total ? <Check size={13} /> : <X size={13} />}</span>
                    <div><strong>#{r.iteration} {r.name}</strong><p>{r.error ?? `${r.passed}/${r.total} assertions · ${r.status ?? "—"} · ${r.duration ?? "—"} ms`}</p></div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
