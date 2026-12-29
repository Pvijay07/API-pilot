import { ipcMain } from "electron";
import http from "node:http";
import { randomUUID } from "node:crypto";
import type { MockRoute, MockServerStatus } from "../../../packages/request-core/types";
import { assertTrustedAppFrame } from "./ipc-security";

let server: http.Server | null = null;
let currentPort = 4010;
let routes: MockRoute[] = [];
let logs: MockServerStatus["logs"] = [];

function matchPath(pattern: string, actual: string): boolean {
  const pParts = pattern.split("?")[0].split("/").filter(Boolean);
  const aParts = actual.split("?")[0].split("/").filter(Boolean);
  if (pParts.length !== aParts.length) return false;
  return pParts.every((part, i) => part.startsWith(":") || part === "*" || part === aParts[i]);
}

function getStatus(): MockServerStatus {
  return {
    running: Boolean(server),
    port: currentPort,
    url: server ? `http://127.0.0.1:${currentPort}` : undefined,
    routeCount: routes.filter((r) => r.enabled).length,
    logs: logs.slice(-50),
  };
}

export function registerMockServerHandlers() {
  ipcMain.handle("mock:status", async (event) => {
    assertTrustedAppFrame(event);
    return getStatus();
  });

  ipcMain.handle("mock:updateRoutes", async (event, nextRoutes: MockRoute[]) => {
    assertTrustedAppFrame(event);
    routes = Array.isArray(nextRoutes) ? nextRoutes : [];
    return getStatus();
  });

  ipcMain.handle("mock:stop", async (event) => {
    assertTrustedAppFrame(event);
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
    return getStatus();
  });

  ipcMain.handle("mock:start", async (event, port: number, initialRoutes: MockRoute[]) => {
    assertTrustedAppFrame(event);
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
    currentPort = Math.max(1024, Math.min(Number(port) || 4010, 65535));
    routes = Array.isArray(initialRoutes) ? initialRoutes : [];
    logs = [];

    server = http.createServer((req, res) => {
      const method = (req.method ?? "GET").toUpperCase();
      const reqPath = req.url ?? "/";
      const match = routes.find((r) => r.enabled && r.method.toUpperCase() === method && matchPath(r.path, reqPath));
      const respond = () => {
        if (!match) {
          logs.push({ id: randomUUID(), method, path: reqPath, status: 404, timestamp: new Date().toISOString() });
          res.writeHead(404, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "No mock route matched", method, path: reqPath }));
          return;
        }
        logs.push({ id: randomUUID(), method, path: reqPath, status: match.status, timestamp: new Date().toISOString() });
        const headers: Record<string, string> = { "content-type": "application/json", ...match.headers };
        res.writeHead(match.status || 200, headers);
        res.end(match.body ?? "");
      };
      if (match?.delayMs && match.delayMs > 0) setTimeout(respond, Math.min(match.delayMs, 10_000));
      else respond();
    });

    await new Promise<void>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(currentPort, "127.0.0.1", () => resolve());
    });
    return getStatus();
  });
}
