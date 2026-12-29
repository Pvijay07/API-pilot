import { useEffect, useState } from "react";
import { Radio, Send, Square, Trash2, X, Zap } from "lucide-react";
import type { SseEvent, WebSocketMessage } from "../../../../packages/request-core/types";

interface Props {
  open: boolean;
  onClose: () => void;
  initialMode?: "ws" | "sse";
}

export function ProtocolModal({ open, onClose, initialMode = "ws" }: Props) {
  const [mode, setMode] = useState<"ws" | "sse">(initialMode);
  const [wsUrl, setWsUrl] = useState("wss://echo.websocket.events");
  const [wsConnected, setWsConnected] = useState(false);
  const [wsDraft, setWsDraft] = useState('{"hello":"world"}');
  const [wsMessages, setWsMessages] = useState<WebSocketMessage[]>([]);

  const [sseUrl, setSseUrl] = useState("https://");
  const [sseConnected, setSseConnected] = useState(false);
  const [sseEvents, setSseEvents] = useState<SseEvent[]>([]);
  const [err, setErr] = useState("");

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (!window.apiPilot) return;
    const unsubWs = window.apiPilot.ws.onEvent((ev) => {
      if (ev.sessionId !== "main-ws") return;
      if (ev.type === "open") {
        setWsConnected(true);
        setWsMessages((m) => [...m, { id: Math.random().toString(36).slice(2), direction: "system", data: "Connected", timestamp: ev.timestamp }]);
      } else if (ev.type === "close") {
        setWsConnected(false);
        setWsMessages((m) => [...m, { id: Math.random().toString(36).slice(2), direction: "system", data: ev.data ?? "Disconnected", timestamp: ev.timestamp }]);
      } else if (ev.type === "error") {
        setErr(ev.data ?? "WebSocket error");
      } else if (ev.type === "message") {
        setWsMessages((m) => [...m, { id: Math.random().toString(36).slice(2), direction: "received", data: ev.data ?? "", timestamp: ev.timestamp }]);
      }
    });
    const unsubSse = window.apiPilot.sse.onEvent((ev) => {
      if (ev.sessionId !== "main-sse") return;
      if (ev.type === "open") setSseConnected(true);
      else if (ev.type === "close") setSseConnected(false);
      else if (ev.type === "error") { setErr(ev.data ?? "SSE error"); setSseConnected(false); }
      else if (ev.type === "event") {
        setSseEvents((list) => [...list, { id: Math.random().toString(36).slice(2), event: ev.event ?? "message", data: ev.data ?? "", eventId: ev.eventId, timestamp: ev.timestamp }]);
      }
    });
    return () => { unsubWs(); unsubSse(); };
  }, []);

  if (!open) return null;

  async function toggleWs() {
    if (!window.apiPilot) return;
    setErr("");
    try {
      if (wsConnected) await window.apiPilot.ws.disconnect("main-ws");
      else await window.apiPilot.ws.connect("main-ws", wsUrl);
    } catch (e) { setErr(e instanceof Error ? e.message : "WS failed"); }
  }

  async function sendWs() {
    if (!window.apiPilot || !wsConnected) return;
    try {
      await window.apiPilot.ws.send("main-ws", wsDraft);
      setWsMessages((m) => [...m, { id: Math.random().toString(36).slice(2), direction: "sent", data: wsDraft, timestamp: new Date().toISOString() }]);
    } catch (e) { setErr(e instanceof Error ? e.message : "Send failed"); }
  }

  async function toggleSse() {
    if (!window.apiPilot) return;
    setErr("");
    try {
      if (sseConnected) await window.apiPilot.sse.disconnect("main-sse");
      else await window.apiPilot.sse.connect("main-sse", sseUrl);
    } catch (e) { setErr(e instanceof Error ? e.message : "SSE failed"); }
  }

  return (
    <div className="assistant-backdrop centered-modal" onClick={onClose}>
      <div className="curl-import-panel wide-modal" onClick={(e) => e.stopPropagation()}>
        <header className="cloud-panel-header">
          <div><Radio size={17} /><span><strong>Realtime protocols</strong><small>WebSocket &amp; Server-Sent Events (SSE)</small></span></div>
          <button className="icon-button" onClick={onClose}><X size={16} /></button>
        </header>
        <div className="curl-import-content">
          <div className="body-types">
            <button className={mode === "ws" ? "active" : ""} onClick={() => setMode("ws")}>WebSocket</button>
            <button className={mode === "sse" ? "active" : ""} onClick={() => setMode("sse")}>SSE Stream</button>
          </div>
          {err && <div className="cloud-error" style={{ margin: 0 }}>{err}</div>}

          {mode === "ws" ? (
            <>
              <div className="modal-toolbar">
                <input className="compact-input" style={{ flex: 1 }} value={wsUrl} onChange={(e) => setWsUrl(e.target.value)} placeholder="wss://example.com/ws" />
                <button className="cloud-primary" style={{ padding: "0 12px" }} onClick={() => void toggleWs()}>
                  {wsConnected ? <><Square size={12} /> Disconnect</> : <><Zap size={12} /> Connect</>}
                </button>
                <button className="icon-button" title="Clear log" onClick={() => setWsMessages([])}><Trash2 size={14} /></button>
              </div>
              <div className="modal-toolbar">
                <textarea style={{ flex: 1, height: 56 }} value={wsDraft} onChange={(e) => setWsDraft(e.target.value)} />
                <button className="cloud-primary" style={{ padding: "0 14px", height: 56 }} disabled={!wsConnected} onClick={() => void sendWs()}><Send size={14} /></button>
              </div>
              <div className="stream-log">
                {wsMessages.length === 0 && <div className="muted-empty" style={{ minHeight: 80 }}>Connect to start streaming WebSocket messages.</div>}
                {wsMessages.map((m) => (
                  <div key={m.id} className={`stream-row stream-${m.direction}`}>
                    <span className="stream-dir">{m.direction.toUpperCase()}</span>
                    <code>{m.data}</code>
                    <small>{new Date(m.timestamp).toLocaleTimeString()}</small>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="modal-toolbar">
                <input className="compact-input" style={{ flex: 1 }} value={sseUrl} onChange={(e) => setSseUrl(e.target.value)} placeholder="https://example.com/events" />
                <button className="cloud-primary" style={{ padding: "0 12px" }} onClick={() => void toggleSse()}>
                  {sseConnected ? <><Square size={12} /> Disconnect</> : <><Zap size={12} /> Connect</>}
                </button>
                <button className="icon-button" title="Clear log" onClick={() => setSseEvents([])}><Trash2 size={14} /></button>
              </div>
              <div className="stream-log">
                {sseEvents.length === 0 && <div className="muted-empty" style={{ minHeight: 80 }}>Connect to an SSE endpoint to watch live events.</div>}
                {sseEvents.map((ev) => (
                  <div key={ev.id} className="stream-row stream-received">
                    <span className="stream-dir">{ev.event}</span>
                    <code>{ev.data}</code>
                    <small>{new Date(ev.timestamp).toLocaleTimeString()}</small>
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
