import { useMemo, useState } from "react";
import { BookOpen, FileDown, X } from "lucide-react";
import { generateHtmlDocs, generateMarkdownDocs } from "../../../../packages/request-core/docs-generator";
import type { ApiRequest } from "../../../../packages/request-core/types";

interface Props {
  open: boolean;
  onClose: () => void;
  collectionName: string;
  requests: ApiRequest[];
}

export function DocsModal({ open, onClose, collectionName, requests }: Props) {
  const [format, setFormat] = useState<"markdown" | "html">("markdown");
  const content = useMemo(
    () => (format === "markdown" ? generateMarkdownDocs(collectionName, requests) : generateHtmlDocs(collectionName, requests)),
    [collectionName, requests, format],
  );
  if (!open) return null;

  function download() {
    const ext = format === "markdown" ? "md" : "html";
    const mime = format === "markdown" ? "text/markdown" : "text/html";
    const blob = new Blob([content], { type: mime });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = `${collectionName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "api"}-docs.${ext}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  return (
    <div className="assistant-backdrop centered-modal" onClick={onClose}>
      <div className="curl-import-panel wide-modal" onClick={(e) => e.stopPropagation()}>
        <header className="cloud-panel-header">
          <div><BookOpen size={17} /><span><strong>API documentation</strong><small>{collectionName} · {requests.length} endpoints</small></span></div>
          <button className="icon-button" onClick={onClose}><X size={16} /></button>
        </header>
        <div className="curl-import-content">
          <div className="modal-toolbar">
            <div className="body-types">
              <button className={format === "markdown" ? "active" : ""} onClick={() => setFormat("markdown")}>Markdown</button>
              <button className={format === "html" ? "active" : ""} onClick={() => setFormat("html")}>HTML</button>
            </div>
            <button className="cloud-primary" style={{ marginLeft: "auto", padding: "0 12px" }} onClick={download}>
              <FileDown size={14} /> Download .{format === "markdown" ? "md" : "html"}
            </button>
          </div>
          <pre className="snippet-pre" style={{ whiteSpace: "pre-wrap" }}>{content}</pre>
        </div>
      </div>
    </div>
  );
}
