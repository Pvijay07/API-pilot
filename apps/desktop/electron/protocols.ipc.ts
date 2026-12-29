import { ipcMain, type WebContents } from "electron";
import WebSocket from "ws";
import { assertTrustedAppFrame } from "./ipc-security";

const wsSessions = new Map<string, WebSocket>();
const sseSessions = new Map<string, AbortController>();

function sendSafe(sender: WebContents, channel: string, payload: unknown) {
  if (!sender.isDestroyed()) sender.send(channel, payload);
}

export function registerProtocolHandlers() {
  ipcMain.handle("ws:connect", async (event, sessionId: string, url: string, headers?: Record<string, string>, protocols?: string[]) => {
    assertTrustedAppFrame(event);
    const existing = wsSessions.get(sessionId);
    if (existing) { existing.close(); wsSessions.delete(sessionId); }
    const parsed = new URL(url);
    if (!["ws:", "wss:"].includes(parsed.protocol)) throw new Error("Only ws:// and wss:// URLs are supported.");
    const socket = new WebSocket(parsed.toString(), protocols?.length ? protocols : undefined, { headers });
    wsSessions.set(sessionId, socket);
    socket.on("open", () => sendSafe(event.sender, "ws:event", { sessionId, type: "open", timestamp: new Date().toISOString() }));
    socket.on("message", (data) => sendSafe(event.sender, "ws:event", { sessionId, type: "message", data: data.toString("utf8"), timestamp: new Date().toISOString() }));
    socket.on("error", (err) => sendSafe(event.sender, "ws:event", { sessionId, type: "error", data: err.message, timestamp: new Date().toISOString() }));
    socket.on("close", (code, reason) => {
      wsSessions.delete(sessionId);
      sendSafe(event.sender, "ws:event", { sessionId, type: "close", data: `Closed (${code})${reason.length ? `: ${reason.toString()}` : ""}`, timestamp: new Date().toISOString() });
    });
  });

  ipcMain.handle("ws:send", async (event, sessionId: string, data: string) => {
    assertTrustedAppFrame(event);
    const socket = wsSessions.get(sessionId);
    if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error("WebSocket is not connected.");
    socket.send(data);
  });

  ipcMain.handle("ws:disconnect", async (event, sessionId: string) => {
    assertTrustedAppFrame(event);
    const socket = wsSessions.get(sessionId);
    if (socket) { socket.close(); wsSessions.delete(sessionId); }
  });

  ipcMain.handle("sse:connect", async (event, sessionId: string, url: string, headers?: Record<string, string>) => {
    assertTrustedAppFrame(event);
    const prev = sseSessions.get(sessionId);
    if (prev) { prev.abort(); sseSessions.delete(sessionId); }
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Only http:// and https:// URLs are supported for SSE.");
    const controller = new AbortController();
    sseSessions.set(sessionId, controller);

    void (async () => {
      try {
        const res = await fetch(parsed, {
          headers: { accept: "text/event-stream", ...(headers ?? {}) },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          sendSafe(event.sender, "sse:event", { sessionId, type: "error", data: `SSE connection failed: HTTP ${res.status}`, timestamp: new Date().toISOString() });
          sseSessions.delete(sessionId);
          return;
        }
        sendSafe(event.sender, "sse:event", { sessionId, type: "open", timestamp: new Date().toISOString() });
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const next = await reader.read();
          if (next.done) break;
          buffer += decoder.decode(next.value, { stream: true });
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() ?? "";
          for (const block of blocks) {
            let evName = "message";
            let evId: string | undefined;
            const dataLines: string[] = [];
            for (const line of block.split(/\r?\n/)) {
              if (line.startsWith("event:")) evName = line.slice(6).trim();
              else if (line.startsWith("id:")) evId = line.slice(3).trim();
              else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
            }
            if (dataLines.length) {
              sendSafe(event.sender, "sse:event", {
                sessionId,
                type: "event",
                event: evName,
                eventId: evId,
                data: dataLines.join("\n"),
                timestamp: new Date().toISOString(),
              });
            }
          }
        }
        sendSafe(event.sender, "sse:event", { sessionId, type: "close", timestamp: new Date().toISOString() });
      } catch (err) {
        if (!controller.signal.aborted) {
          sendSafe(event.sender, "sse:event", { sessionId, type: "error", data: err instanceof Error ? err.message : String(err), timestamp: new Date().toISOString() });
        }
      } finally {
        sseSessions.delete(sessionId);
      }
    })();
  });

  ipcMain.handle("sse:disconnect", async (event, sessionId: string) => {
    assertTrustedAppFrame(event);
    const controller = sseSessions.get(sessionId);
    if (controller) { controller.abort(); sseSessions.delete(sessionId); }
  });
}
