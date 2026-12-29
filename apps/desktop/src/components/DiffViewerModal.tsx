import { useMemo, useState } from "react";
import { GitCompare, Sparkles, X } from "lucide-react";
import { summarizeDiff } from "../../../../packages/request-core/diff";

interface Props {
  open: boolean;
  onClose: () => void;
  currentBody: string;
  historyOptions: Array<{ id: string; label: string; body: string }>;
  aiConfigured: boolean;
}

export function DiffViewerModal({ open, onClose, currentBody, historyOptions, aiConfigured }: Props) {
  const [selectedId, setSelectedId] = useState("");
  const [aiExplanation, setAiExplanation] = useState("");
  const [busy, setBusy] = useState(false);

  const baseline = historyOptions.find((h) => h.id === selectedId) ?? historyOptions[0];
  const diff = useMemo(() => (baseline ? summarizeDiff(baseline.body, currentBody) : null), [baseline, currentBody]);

  if (!open) return null;

  async function explain() {
    if (!diff || !window.apiPilot) return;
    setBusy(true);
    try {
      const summary = diff.isJson
        ? JSON.stringify(diff.jsonEntries.slice(0, 40), null, 2)
        : diff.textLines.filter((l) => l.kind !== "equal").slice(0, 60).map((l) => `${l.kind === "add" ? "+" : "-"} ${l.text}`).join("\n");
      setAiExplanation(await window.apiPilot.aiExplainDiff(summary));
    } catch (e) {
      setAiExplanation(e instanceof Error ? e.message : "Could not explain diff");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="assistant-backdrop centered-modal" onClick={onClose}>
      <div className="curl-import-panel wide-modal" onClick={(e) => e.stopPropagation()}>
        <header className="cloud-panel-header">
          <div><GitCompare size={17} /><span><strong>Response diff</strong><small>Compare current response against a previous run</small></span></div>
          <button className="icon-button" onClick={onClose}><X size={16} /></button>
        </header>
        <div className="curl-import-content">
          <div className="modal-toolbar">
            <select className="compact-select" value={baseline?.id ?? ""} onChange={(e) => { setSelectedId(e.target.value); setAiExplanation(""); }}>
              {historyOptions.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}
            </select>
            {diff && <span style={{ fontSize: 10, color: "#9da3ad" }}>{diff.summary}</span>}
            {aiConfigured && diff && (
              <button className="outline-button" style={{ marginLeft: "auto" }} disabled={busy} onClick={() => void explain()}>
                <Sparkles size={13} /> {busy ? "Explaining…" : "AI Explain diff"}
              </button>
            )}
          </div>
          {!baseline && <div className="muted-empty" style={{ minHeight: 80 }}>Send at least one request to compare responses.</div>}
          {aiExplanation && <pre className="snippet-pre" style={{ maxHeight: 150, whiteSpace: "pre-wrap" }}>{aiExplanation}</pre>}
          {diff?.isJson && (
            <div className="diff-list">
              {diff.jsonEntries.length === 0 && <div className="muted-empty" style={{ minHeight: 60 }}>No structural differences.</div>}
              {diff.jsonEntries.map((entry, idx) => (
                <div key={idx} className={`diff-row diff-${entry.kind}`}>
                  <span className="diff-kind">{entry.kind}</span>
                  <code>{entry.path}</code>
                  <span className="diff-val">
                    {entry.kind === "added" ? JSON.stringify(entry.after) : entry.kind === "removed" ? JSON.stringify(entry.before) : `${JSON.stringify(entry.before)} → ${JSON.stringify(entry.after)}`}
                  </span>
                </div>
              ))}
            </div>
          )}
          {diff && !diff.isJson && (
            <pre className="snippet-pre">
              {diff.textLines.map((line, i) => (
                <div key={i} className={`diff-line-${line.kind}`}>{line.kind === "add" ? "+ " : line.kind === "remove" ? "- " : "  "}{line.text}</div>
              ))}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
