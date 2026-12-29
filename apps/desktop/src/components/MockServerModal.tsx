import { useEffect, useState } from "react";
import { Plus, Radio, Square, Trash2, X, Zap } from "lucide-react";
import type { HttpMethod, MockRoute, MockServerStatus } from "../../../../packages/request-core/types";

interface Props {
  open: boolean;
  onClose: () => void;
  routes: MockRoute[];
  onChangeRoutes: (routes: MockRoute[]) => void;
}

const uid = () => Math.random().toString(36).slice(2, 9);

export function MockServerModal({ open, onClose, routes, onChangeRoutes }: Props) {
  const [port, setPort] = useState(4010);
  const [status, setStatus] = useState<MockServerStatus | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!open || !window.apiPilot) return;
    const refresh = () => window.apiPilot?.mock.status().then(setStatus).catch(() => undefined);
    refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => window.clearInterval(timer);
  }, [open]);

  if (!open) return null;

  async function toggleServer() {
    if (!window.apiPilot) return;
    setErr("");
    try {
      const next = status?.running
        ? await window.apiPilot.mock.stop()
        : await window.apiPilot.mock.start(port, routes);
      setStatus(next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not toggle mock server");
    }
  }

  function addRoute() {
    const next: MockRoute[] = [
      ...routes,
      { id: uid(), method: "GET", path: "/api/items", status: 200, headers: { "content-type": "application/json" }, body: '{"items": []}', delayMs: 0, enabled: true },
    ];
    onChangeRoutes(next);
    if (status?.running) void window.apiPilot?.mock.updateRoutes(next);
  }

  function updateRoute(id: string, patch: Partial<MockRoute>) {
    const next = routes.map((r) => (r.id === id ? { ...r, ...patch } : r));
    onChangeRoutes(next);
    if (status?.running) void window.apiPilot?.mock.updateRoutes(next);
  }

  return (
    <div className="assistant-backdrop centered-modal" onClick={onClose}>
      <div className="curl-import-panel wide-modal" onClick={(e) => e.stopPropagation()}>
        <header className="cloud-panel-header">
          <div><Radio size={17} /><span><strong>Local mock server</strong><small>{status?.running ? `Listening on ${status.url}` : "Stopped · binds to 127.0.0.1"}</small></span></div>
          <button className="icon-button" onClick={onClose}><X size={16} /></button>
        </header>
        <div className="curl-import-content">
          <div className="modal-toolbar">
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10 }}>
              Port <input type="number" className="compact-input" style={{ width: 80 }} value={port} disabled={status?.running} onChange={(e) => setPort(Number(e.target.value))} />
            </label>
            <button className="cloud-primary" style={{ padding: "0 12px" }} onClick={() => void toggleServer()}>
              {status?.running ? <><Square size={12} /> Stop server</> : <><Zap size={12} /> Start server</>}
            </button>
            <button className="outline-button" style={{ marginLeft: "auto" }} onClick={addRoute}><Plus size={13} /> Add route</button>
          </div>
          {err && <div className="cloud-error" style={{ margin: 0 }}>{err}</div>}
          <div className="mock-route-list">
            {routes.map((route) => (
              <div className="mock-route-card" key={route.id}>
                <div className="modal-toolbar">
                  <input type="checkbox" checked={route.enabled} onChange={(e) => updateRoute(route.id, { enabled: e.target.checked })} />
                  <select className="compact-select" value={route.method} onChange={(e) => updateRoute(route.id, { method: e.target.value as HttpMethod })}>
                    {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}
                  </select>
                  <input className="compact-input" style={{ flex: 1 }} value={route.path} onChange={(e) => updateRoute(route.id, { path: e.target.value })} placeholder="/users/:id" />
                  <input className="compact-input" style={{ width: 64 }} type="number" value={route.status} onChange={(e) => updateRoute(route.id, { status: Number(e.target.value) })} title="HTTP status" />
                  <input className="compact-input" style={{ width: 70 }} type="number" value={route.delayMs ?? 0} onChange={(e) => updateRoute(route.id, { delayMs: Number(e.target.value) })} title="Delay (ms)" placeholder="ms" />
                  <button className="row-remove" onClick={() => { const next = routes.filter((r) => r.id !== route.id); onChangeRoutes(next); if (status?.running) void window.apiPilot?.mock.updateRoutes(next); }}><Trash2 size={13} /></button>
                </div>
                <textarea style={{ height: 58 }} value={route.body} onChange={(e) => updateRoute(route.id, { body: e.target.value })} placeholder='{"ok": true}' />
              </div>
            ))}
          </div>
          {status && status.logs.length > 0 && (
            <div className="mock-logs">
              <div className="kv-heading"><span>RECENT MOCK REQUESTS</span></div>
              {status.logs.slice(-6).reverse().map((l) => (
                <div key={l.id} className="mock-log-row"><span>{l.method}</span><code>{l.path}</code><span className={l.status < 400 ? "pass-text" : "fail-text"}>{l.status}</span></div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
