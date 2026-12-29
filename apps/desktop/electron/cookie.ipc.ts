import { app, ipcMain } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import type { CookieEntry } from "../../../packages/request-core/types";
import { assertTrustedAppFrame } from "./ipc-security";

const cookiesPath = () => path.join(app.getPath("userData"), "cookies.json");
let memoryCookies: CookieEntry[] | null = null;

async function loadCookies(): Promise<CookieEntry[]> {
  if (memoryCookies) return memoryCookies;
  try {
    memoryCookies = JSON.parse(await fs.readFile(cookiesPath(), "utf8")) as CookieEntry[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") memoryCookies = [];
    else throw error;
  }
  return memoryCookies!;
}

async function saveCookies(cookies: CookieEntry[]): Promise<void> {
  memoryCookies = cookies;
  const file = cookiesPath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(cookies), { encoding: "utf8", mode: 0o600 });
}

export function parseSetCookieHeader(raw: string, requestUrl: URL): CookieEntry | null {
  const parts = raw.split(";").map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  const firstEq = parts[0].indexOf("=");
  if (firstEq <= 0) return null;
  const name = parts[0].slice(0, firstEq).trim();
  const value = parts[0].slice(firstEq + 1).trim();
  let domain = requestUrl.hostname;
  let cookiePath = "/";
  let expires: string | undefined;
  let httpOnly = false;
  let secure = false;
  let sameSite: string | undefined;

  for (const attr of parts.slice(1)) {
    const eq = attr.indexOf("=");
    const k = (eq >= 0 ? attr.slice(0, eq) : attr).trim().toLowerCase();
    const v = eq >= 0 ? attr.slice(eq + 1).trim() : "";
    if (k === "domain" && v) domain = v.replace(/^\./, "");
    else if (k === "path" && v) cookiePath = v;
    else if (k === "expires" && v) expires = v;
    else if (k === "max-age" && v) {
      const secs = Number(v);
      if (Number.isFinite(secs)) expires = new Date(Date.now() + secs * 1000).toISOString();
    } else if (k === "httponly") httpOnly = true;
    else if (k === "secure") secure = true;
    else if (k === "samesite" && v) sameSite = v;
  }
  return { name, value, domain, path: cookiePath, expires, httpOnly, secure, sameSite };
}

export async function getCookieHeaderForUrl(targetUrl: URL): Promise<string> {
  const cookies = await loadCookies();
  const now = Date.now();
  const matching = cookies.filter((c) => {
    if (c.expires && Date.parse(c.expires) <= now) return false;
    if (c.secure && targetUrl.protocol !== "https:") return false;
    const hostMatch = targetUrl.hostname === c.domain || targetUrl.hostname.endsWith(`.${c.domain}`);
    const pathMatch = targetUrl.pathname.startsWith(c.path || "/");
    return hostMatch && pathMatch;
  });
  return matching.map((c) => `${c.name}=${c.value}`).join("; ");
}

export async function storeResponseCookies(setCookieHeaders: string[], targetUrl: URL): Promise<CookieEntry[]> {
  const captured: CookieEntry[] = [];
  if (!setCookieHeaders.length) return captured;
  const cookies = await loadCookies();
  for (const raw of setCookieHeaders) {
    const parsed = parseSetCookieHeader(raw, targetUrl);
    if (!parsed) continue;
    captured.push(parsed);
    const idx = cookies.findIndex((c) => c.domain === parsed.domain && c.path === parsed.path && c.name === parsed.name);
    if (parsed.expires && Date.parse(parsed.expires) <= Date.now()) {
      if (idx >= 0) cookies.splice(idx, 1);
    } else if (idx >= 0) {
      cookies[idx] = parsed;
    } else {
      cookies.push(parsed);
    }
  }
  await saveCookies(cookies.slice(-500));
  return captured;
}

export function registerCookieHandlers() {
  ipcMain.handle("cookies:list", async (event) => {
    assertTrustedAppFrame(event);
    return loadCookies();
  });
  ipcMain.handle("cookies:set", async (event, cookie: CookieEntry) => {
    assertTrustedAppFrame(event);
    if (!cookie || !cookie.name.trim() || !cookie.domain.trim()) throw new Error("Cookie name and domain are required");
    const cookies = await loadCookies();
    const idx = cookies.findIndex((c) => c.domain === cookie.domain && c.path === (cookie.path || "/") && c.name === cookie.name);
    const normalized: CookieEntry = { ...cookie, path: cookie.path || "/" };
    if (idx >= 0) cookies[idx] = normalized;
    else cookies.push(normalized);
    await saveCookies(cookies);
    return cookies;
  });
  ipcMain.handle("cookies:remove", async (event, domain: string, name: string, cookiePath: string) => {
    assertTrustedAppFrame(event);
    const cookies = (await loadCookies()).filter((c) => !(c.domain === domain && c.name === name && c.path === cookiePath));
    await saveCookies(cookies);
    return cookies;
  });
  ipcMain.handle("cookies:clear", async (event) => {
    assertTrustedAppFrame(event);
    await saveCookies([]);
  });
}
