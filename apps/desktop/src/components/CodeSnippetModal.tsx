import { useMemo, useState } from "react";
import { Check, Code2, Copy, X } from "lucide-react";
import { CODEGEN_LANGUAGES, generateCodeSnippet, type CodegenLanguage } from "../../../../packages/request-core/codegen";
import type { ApiRequest } from "../../../../packages/request-core/types";

interface Props {
  open: boolean;
  onClose: () => void;
  request: ApiRequest;
}

export function CodeSnippetModal({ open, onClose, request }: Props) {
  const [lang, setLang] = useState<CodegenLanguage>("curl");
  const [redact, setRedact] = useState(true);
  const [copied, setCopied] = useState(false);

  const snippet = useMemo(() => generateCodeSnippet(request, lang, { redactSecrets: redact }), [request, lang, redact]);
  if (!open) return null;

  return (
    <div className="assistant-backdrop centered-modal" onClick={onClose}>
      <div className="curl-import-panel wide-modal" onClick={(e) => e.stopPropagation()}>
        <header className="cloud-panel-header">
          <div><Code2 size={17} /><span><strong>Code snippet</strong><small>{request.method} · {request.name}</small></span></div>
          <button className="icon-button" onClick={onClose}><X size={16} /></button>
        </header>
        <div className="curl-import-content">
          <div className="modal-toolbar">
            <select value={lang} onChange={(e) => setLang(e.target.value as CodegenLanguage)} className="compact-select">
              {CODEGEN_LANGUAGES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
            <label className="approval-check">
              <input type="checkbox" checked={redact} onChange={(e) => setRedact(e.target.checked)} />
              Redact secrets
            </label>
            <button
              className="cloud-primary"
              style={{ marginLeft: "auto", padding: "0 12px" }}
              onClick={() => {
                void navigator.clipboard.writeText(snippet);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1400);
              }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <pre className="snippet-pre">{snippet}</pre>
        </div>
      </div>
    </div>
  );
}
