import { app, ipcMain, safeStorage } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import type { AuditLogItem, CloudItem, CloudSession, HttpMethod, TeamInvitation, TeamMember, TeamRole } from "../../../packages/request-core/types";
import { assertTrustedAppFrame } from "./ipc-security";

type StoredSession = { serverUrl: string; email: string; encryptedToken: string };
const sessionPath = () => path.join(app.getPath("userData"), "cloud-session.json");

async function readSession(): Promise<StoredSession | null> {
  try { return JSON.parse(await fs.readFile(sessionPath(), "utf8")) as StoredSession; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}
function normalizeServerUrl(value: string) {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("Use HTTPS for remote API servers; HTTP is allowed for localhost");
  if (url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) throw new Error("Enter the API server origin only, such as https://api.example.com");
  return url.origin;
}
function restoreToken(session: StoredSession) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure token storage is unavailable on this device");
  return safeStorage.decryptString(Buffer.from(session.encryptedToken, "base64"));
}
async function apiFetch<T>(session: StoredSession, route: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`${session.serverUrl}/v1${route}`, {
    method,
    headers: { authorization: `Bearer ${restoreToken(session)}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let result: unknown;
  try { result = text ? JSON.parse(text) : undefined; } catch { throw new Error(`API returned an unreadable response (${response.status})`); }
  if (!response.ok) {
    const message = result && typeof result === "object" && "message" in result ? (result as { message: unknown }).message : `API request failed (${response.status})`;
    throw new Error(Array.isArray(message) ? message.join(", ") : String(message));
  }
  return result as T;
}
async function requireSession() {
  const session = await readSession();
  if (!session) throw new Error("Connect to your API Pilot workspace first");
  return session;
}

export function registerCloudHandlers() {
  ipcMain.handle("cloud:session:get", async (event): Promise<CloudSession> => {
    assertTrustedAppFrame(event);
    const session = await readSession();
    return session ? { connected: true, serverUrl: session.serverUrl, email: session.email } : { connected: false };
  });
  ipcMain.handle("cloud:login", async (event, input: { serverUrl: string; email: string; password: string; register?: boolean; workspaceName?: string }): Promise<CloudSession> => {
    assertTrustedAppFrame(event);
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure token storage is unavailable on this device");
    const serverUrl = normalizeServerUrl(input.serverUrl);
    const route = input.register ? "/auth/register" : "/auth/login";
    const result = await fetch(`${serverUrl}/v1${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input.register ? { email: input.email, password: input.password, workspaceName: input.workspaceName } : { email: input.email, password: input.password }), signal: AbortSignal.timeout(20_000) });
    const payload = await result.json() as { accessToken?: string; user?: { email: string }; message?: string | string[] };
    if (!result.ok || !payload.accessToken) throw new Error(Array.isArray(payload.message) ? payload.message.join(", ") : payload.message ?? `Sign in failed (${result.status})`);
    const session: StoredSession = { serverUrl, email: payload.user?.email ?? input.email, encryptedToken: safeStorage.encryptString(payload.accessToken).toString("base64") };
    await fs.mkdir(path.dirname(sessionPath()), { recursive: true });
    await fs.writeFile(sessionPath(), JSON.stringify(session), { encoding: "utf8", mode: 0o600 });
    return { connected: true, serverUrl, email: session.email };
  });
  ipcMain.handle("cloud:logout", async (event) => {
    assertTrustedAppFrame(event);
    try { await fs.unlink(sessionPath()); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  });
  ipcMain.handle("cloud:workspaces:list", async (event) => { assertTrustedAppFrame(event); return (await apiFetch<{ items: CloudItem[] }>(await requireSession(), "/workspaces")).items; });
  ipcMain.handle("cloud:workspaces:create", async (event, name: string) => { assertTrustedAppFrame(event); return apiFetch<CloudItem>(await requireSession(), "/workspaces", "POST", { name }); });
  ipcMain.handle("cloud:projects:list", async (event, workspaceId: string) => { assertTrustedAppFrame(event); return (await apiFetch<{ items: CloudItem[] }>(await requireSession(), `/workspaces/${encodeURIComponent(workspaceId)}/projects`)).items; });
  ipcMain.handle("cloud:projects:create", async (event, workspaceId: string, name: string) => { assertTrustedAppFrame(event); return apiFetch<CloudItem>(await requireSession(), `/workspaces/${encodeURIComponent(workspaceId)}/projects`, "POST", { name }); });
  ipcMain.handle("cloud:collections:list", async (event, projectId: string) => { assertTrustedAppFrame(event); return (await apiFetch<{ items: CloudItem[] }>(await requireSession(), `/projects/${encodeURIComponent(projectId)}/collections`)).items; });
  ipcMain.handle("cloud:collections:create", async (event, projectId: string, name: string) => { assertTrustedAppFrame(event); return apiFetch<CloudItem>(await requireSession(), `/projects/${encodeURIComponent(projectId)}/collections`, "POST", { name }); });
  ipcMain.handle("cloud:requests:list", async (event, collectionId: string) => { assertTrustedAppFrame(event); return (await apiFetch<{ items: CloudItem[] }>(await requireSession(), `/collections/${encodeURIComponent(collectionId)}/requests`)).items; });
  ipcMain.handle("cloud:requests:sync", async (event, collectionId: string, request: { name: string; method: HttpMethod; url: string; config: Record<string, unknown> }) => { assertTrustedAppFrame(event); return apiFetch<CloudItem>(await requireSession(), `/collections/${encodeURIComponent(collectionId)}/requests`, "POST", request); });
  ipcMain.handle("cloud:members:list", async (event, workspaceId: string) => { assertTrustedAppFrame(event); return (await apiFetch<{ items: TeamMember[] }>(await requireSession(), `/workspaces/${encodeURIComponent(workspaceId)}/members`)).items; });
  ipcMain.handle("cloud:members:invite", async (event, workspaceId: string, email: string, role: Exclude<TeamRole, "owner">) => { assertTrustedAppFrame(event); return apiFetch<TeamInvitation>(await requireSession(), `/workspaces/${encodeURIComponent(workspaceId)}/invitations`, "POST", { email, role }); });
  ipcMain.handle("cloud:invitations:list", async (event, workspaceId: string) => { assertTrustedAppFrame(event); return (await apiFetch<{ items: TeamInvitation[] }>(await requireSession(), `/workspaces/${encodeURIComponent(workspaceId)}/invitations`)).items; });
  ipcMain.handle("cloud:invitations:revoke", async (event, workspaceId: string, inviteId: string) => { assertTrustedAppFrame(event); await apiFetch(await requireSession(), `/workspaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(inviteId)}`, "DELETE"); });
  ipcMain.handle("cloud:members:role", async (event, workspaceId: string, userId: string, role: Exclude<TeamRole, "owner">) => { assertTrustedAppFrame(event); await apiFetch(await requireSession(), `/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`, "PATCH", { role }); });
  ipcMain.handle("cloud:members:remove", async (event, workspaceId: string, userId: string) => { assertTrustedAppFrame(event); await apiFetch(await requireSession(), `/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`, "DELETE"); });
  ipcMain.handle("cloud:audit:list", async (event, workspaceId: string) => { assertTrustedAppFrame(event); return (await apiFetch<{ items: AuditLogItem[] }>(await requireSession(), `/workspaces/${encodeURIComponent(workspaceId)}/audit-logs`)).items; });
}
