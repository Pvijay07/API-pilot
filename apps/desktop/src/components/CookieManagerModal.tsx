import { useEffect, useState } from "react";
import { Cookie, Plus, Trash2, X } from "lucide-react";
import type { CookieEntry } from "../../../../packages/request-core/types";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function CookieManagerModal({ open, onClose }: Props) {
  const [cookies, setCookies] = useState<CookieEntry[]>([]);
  const [domain, setDomain] = useState("");
  const [name, setName] = useState("");
  const [value, setValue] = useState("");

  useEffect(() => {
    if (!open) return;
    window.apiPilot?.cookies.list().then(setCookies).catch(() => undefined);
  }, [open]);

  if (!open) return null;

  async function addCookie() {
    if (!domain.trim() || !name.trim() || !window.apiPilot) return;
    const next = await window.apiPilot.cookies.set({ domain: domain.trim(), name: name.trim(), value, path: "/" });
    setCookies(next);
    setName("");
    setValue("");
  }

  return (
    <div className="assistant-backdrop centered-modal" onClick={onClose}>
      <div className="curl-import-panel wide-modal" onClick={(e) => e.stopPropagation()}>
        <header className="cloud-panel-header">
          <div><Cookie size={17} /><span><strong>Cookie jar</strong><small>Stored locally and attached to matching requests</small></span></div>
          <button className="icon-button" onClick={onClose}><X size={16} /></button>
        </header>
        <div className="curl-import-content">
          <div className="cloud-create-row" style={{ marginTop: 0 }}>
            <input placeholder="Domain (e.g. api.example.com)" value={domain} onChange={(e) => setDomain(e.target.value)} />
            <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <input placeholder="Value" value={value} onChange={(e) => setValue(e.target.value)} />
            <button onClick={() => void addCookie()}><Plus size={12} /> Add</button>
          </div>
          <div className="cookie-list">
            {cookies.length === 0 && <div className="muted-empty" style={{ minHeight: 80 }}>No cookies captured yet.</div>}
            {cookies.map((c) => (
              <div className="cookie-row" key={`${c.domain}:${c.path}:${c.name}`}>
                <strong>{c.name}</strong>
                <code>{c.value.slice(0, 48)}{c.value.length > 48 ? "…" : ""}</code>
                <span>{c.domain}{c.path}</span>
                <button className="row-remove" onClick={() => { void window.apiPilot?.cookies.remove(c.domain, c.name, c.path).then(setCookies); }}><Trash2 size={13} /></button>
              </div>
            ))}
          </div>
          <div className="curl-import-actions">
            <button className="outline-button" onClick={() => { void window.apiPilot?.cookies.clear().then(() => setCookies([])); }}>Clear all</button>
            <button className="cloud-primary" onClick={onClose}>Done</button>
          </div>
        </div>
      </div>
    </div>
  );
}
