import { dialog, ipcMain } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Agent, ProxyAgent, fetch as undiciFetch, type Dispatcher } from "undici";
import type { ApiResponse, ConsoleLogEntry, ExecuteInput, RedirectHop } from "../../../packages/request-core/types";
import { interpolateTemplate } from "../../../packages/request-core/variables";
import { getCredential } from "./vault.ipc";
import { assertTrustedAppFrame } from "./ipc-security";
import { getEnvironmentSecrets } from "./environment-vault.ipc";
import { getCookieHeaderForUrl, storeResponseCookies } from "./cookie.ipc";
import { signAwsSigV4 } from "./aws-sigv4";

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const methods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const activeControllers = new Map<string, AbortController>();

function setHeader(headers: Record<string, string>, name: string, value: string) {
  for (const key of Object.keys(headers)) if (key.toLowerCase() === name.toLowerCase()) delete headers[key];
  headers[name] = value;
}

function validateInput(input: ExecuteInput) {
  if (!input || typeof input.url !== "string" || input.url.length > 8192) throw new Error("Enter a valid request URL");
  if (!methods.has(input.method)) throw new Error("Unsupported HTTP method");
  if (!Array.isArray(input.headers) || input.headers.length > 200) throw new Error("Too many request headers");
  if (typeof input.body !== "string" || input.body.length > 10 * 1024 * 1024) throw new Error("Request body exceeds the 10 MB limit");
  if ((input.formData?.length ?? 0) > 500) throw new Error("Too many form fields");
}

function createDispatcher(verifySsl: boolean, proxyUrl?: string): Dispatcher | undefined {
  if (proxyUrl?.trim()) {
    return new ProxyAgent({
      uri: proxyUrl.trim(),
      requestTls: verifySsl ? undefined : { rejectUnauthorized: false },
    });
  }
  if (!verifySsl) {
    return new Agent({ connect: { rejectUnauthorized: false } });
  }
  return undefined;
}

export function registerRequestHandlers() {
  ipcMain.handle("request:cancel", async (event, requestId?: string) => {
    assertTrustedAppFrame(event);
    if (requestId && activeControllers.has(requestId)) {
      activeControllers.get(requestId)?.abort();
      activeControllers.delete(requestId);
    } else if (!requestId) {
      for (const c of activeControllers.values()) c.abort();
      activeControllers.clear();
    }
  });

  ipcMain.handle("dialog:pickFile", async (event) => {
    assertTrustedAppFrame(event);
    const result = await dialog.showOpenDialog({ properties: ["openFile"] });
    if (result.canceled || !result.filePaths[0]) return null;
    return result.filePaths[0];
  });

  ipcMain.handle("request:execute", async (event, input: ExecuteInput): Promise<ApiResponse> => {
    assertTrustedAppFrame(event);
    validateInput(input);
    const consoleLogs: ConsoleLogEntry[] = [];
    const log = (level: ConsoleLogEntry["level"], message: string) =>
      consoleLogs.push({ id: randomUUID(), level, message, timestamp: new Date().toISOString(), source: "request" });

    const envSecrets = input.environmentId ? await getEnvironmentSecrets(input.environmentId) : {};
    const scopes = {
      global: input.globalVariables ?? {},
      collection: input.collectionVariables ?? {},
      environment: { ...input.environment, ...envSecrets },
    };
    const sub = (text: string) => interpolateTemplate(text, scopes);

    let targetUrl = new URL(sub(input.url));
    for (const parameter of input.queryParams ?? []) {
      if (parameter.enabled && parameter.key) {
        targetUrl.searchParams.append(sub(parameter.key), sub(parameter.value));
      }
    }
    if (!["http:", "https:"].includes(targetUrl.protocol)) throw new Error("Only HTTP and HTTPS URLs are supported");
    if (targetUrl.username || targetUrl.password) throw new Error("Credentials in URLs are not allowed");

    let headers: Record<string, string> = {};
    for (const header of input.headers) {
      if (header.enabled && header.key.trim()) headers[header.key.trim()] = sub(header.value);
    }

    const sendCookies = input.settings?.sendCookies !== false;
    if (sendCookies && !Object.keys(headers).some((k) => k.toLowerCase() === "cookie")) {
      const cookieHeader = await getCookieHeaderForUrl(targetUrl);
      if (cookieHeader) headers["Cookie"] = cookieHeader;
    }

    let body: string | Buffer | undefined;
    if (input.bodyType === "graphql" && input.graphql) {
      let variables: unknown = {};
      try {
        variables = input.graphql.variables.trim() ? JSON.parse(sub(input.graphql.variables)) : {};
      } catch {
        throw new Error("GraphQL variables must be valid JSON");
      }
      body = JSON.stringify({
        query: sub(input.graphql.query),
        variables,
        ...(input.graphql.operationName ? { operationName: input.graphql.operationName } : {}),
      });
      if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) headers["content-type"] = "application/json";
    } else if (input.bodyType === "form") {
      const boundary = `----ApiPilotAI${randomUUID().replaceAll("-", "")}`;
      const chunks: Buffer[] = [];
      let totalSize = 0;
      for (const field of input.formData ?? []) {
        if (!field.enabled || !field.key.trim()) continue;
        const name = field.key.replace(/[\r\n"\\]/g, "_");
        if (field.type === "file" && field.filePath) {
          const stat = await fs.stat(field.filePath);
          if (stat.size > 10 * 1024 * 1024) throw new Error(`File "${path.basename(field.filePath)}" exceeds the 10 MB limit`);
          const fileBuf = await fs.readFile(field.filePath);
          const filename = path.basename(field.filePath).replace(/[\r\n"\\]/g, "_");
          const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`, "utf8");
          const tail = Buffer.from("\r\n", "utf8");
          totalSize += head.length + fileBuf.length + tail.length;
          if (totalSize > 12 * 1024 * 1024) throw new Error("Multipart form data exceeds limit");
          chunks.push(head, fileBuf, tail);
        } else {
          const value = sub(field.value);
          const chunk = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`, "utf8");
          totalSize += chunk.length;
          if (totalSize > 12 * 1024 * 1024) throw new Error("Form data exceeds limit");
          chunks.push(chunk);
        }
      }
      chunks.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
      body = Buffer.concat(chunks);
      setHeader(headers, "content-type", `multipart/form-data; boundary=${boundary}`);
    } else if (input.bodyType !== "none") {
      body = sub(input.body);
      if (input.bodyType === "json" && body) {
        JSON.parse(body);
        if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) headers["content-type"] = "application/json";
      }
      if (input.bodyType === "urlencoded" && body && !Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
        headers["content-type"] = "application/x-www-form-urlencoded";
      }
    }

    if (input.method === "GET" || input.method === "HEAD") body = undefined;

    if (input.requestId) {
      const credential = await getCredential(input.requestId);
      if (credential?.type === "bearer") setHeader(headers, "Authorization", `Bearer ${credential.token}`);
      if (credential?.type === "basic") setHeader(headers, "Authorization", `Basic ${Buffer.from(`${credential.username}:${credential.password}`).toString("base64")}`);
      if (credential?.type === "oauth2") setHeader(headers, "Authorization", `Bearer ${credential.accessToken}`);
      if (credential?.type === "api_key") {
        if (credential.addTo === "header") setHeader(headers, credential.key, sub(credential.value));
        else targetUrl.searchParams.set(sub(credential.key), sub(credential.value));
      }
      if (credential?.type === "aws_sigv4") {
        headers = signAwsSigV4({
          method: input.method,
          url: targetUrl.toString(),
          headers,
          body: typeof body === "string" ? body : body ? body.toString("utf8") : "",
          accessKeyId: credential.accessKeyId,
          secretAccessKey: credential.secretAccessKey,
          sessionToken: credential.sessionToken,
          region: credential.region,
          service: credential.service,
        });
      }
    }

    const timeoutMs = Math.max(1000, Math.min(input.settings?.timeoutMs ?? input.timeoutMs ?? 15_000, 120_000));
    const followRedirects = Boolean(input.settings?.followRedirects);
    const maxRedirects = Math.max(1, Math.min(input.settings?.maxRedirects ?? 10, 20));
    const verifySsl = input.settings?.verifySsl !== false;
    const dispatcher = createDispatcher(verifySsl, input.settings?.proxyUrl);

    if (!verifySsl) log("warn", "SSL certificate verification is disabled for this request.");
    log("info", `→ ${input.method} ${targetUrl.origin}${targetUrl.pathname}`);

    const controller = new AbortController();
    const cancelKey = input.requestId ?? randomUUID();
    activeControllers.set(cancelKey, controller);
    const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeoutMs} ms`)), timeoutMs);

    const started = performance.now();
    let ttfbAt = started;
    const redirectChain: RedirectHop[] = [];
    const capturedCookies = [];

    try {
      let currentMethod = input.method;
      let currentBody = body;
      let response;

      for (let hop = 0; hop <= maxRedirects; hop++) {
        const fetchBody = Buffer.isBuffer(currentBody) ? Uint8Array.from(currentBody).buffer as ArrayBuffer : currentBody;
        response = await undiciFetch(targetUrl, {
          method: currentMethod,
          headers,
          body: currentMethod === "GET" || currentMethod === "HEAD" ? undefined : fetchBody,
          signal: controller.signal,
          redirect: "manual",
          ...(dispatcher ? { dispatcher } : {}),
        });
        const setCookie = response.headers.getSetCookie?.() ?? [];
        if (setCookie.length) {
          const saved = await storeResponseCookies(setCookie, targetUrl);
          capturedCookies.push(...saved);
        }
        const isRedirect = [301, 302, 303, 307, 308].includes(response.status);
        const location = response.headers.get("location");
        if (followRedirects && isRedirect && location && hop < maxRedirects) {
          redirectChain.push({ url: targetUrl.toString(), status: response.status, location });
          log("info", `↪ ${response.status} redirect to ${location}`);
          targetUrl = new URL(location, targetUrl);
          if (response.status === 303 || ((response.status === 301 || response.status === 302) && currentMethod === "POST")) {
            currentMethod = "GET";
            currentBody = undefined;
          }
          continue;
        }
        break;
      }

      if (!response) throw new Error("No response received");
      ttfbAt = performance.now();

      const chunks: Buffer[] = [];
      let sizeBytes = 0;
      let truncated = false;
      const reader = response.body?.getReader();
      try {
        while (reader) {
          const next = await reader.read();
          if (next.done) break;
          const data = Buffer.from(next.value);
          const remaining = MAX_RESPONSE_BYTES - sizeBytes;
          if (data.length > remaining) {
            if (remaining > 0) { chunks.push(data.subarray(0, remaining)); sizeBytes += remaining; }
            truncated = true;
            await reader.cancel();
            break;
          }
          chunks.push(data);
          sizeBytes += data.length;
        }
      } finally {
        reader?.releaseLock();
      }

      const ended = performance.now();
      const responseHeaders = Object.fromEntries(response.headers.entries());
      const contentType = response.headers.get("content-type") ?? "application/octet-stream";
      const isText = /^(text\/|application\/(json|[^;]+\+json|xml|[^;]+\+xml|javascript|x-www-form-urlencoded))/i.test(contentType);
      const responseBytes = Buffer.concat(chunks);
      log("info", `← ${response.status} ${response.statusText} (${Math.round(ended - started)} ms, ${sizeBytes} B)`);

      return {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
        body: isText ? responseBytes.toString("utf8") : responseBytes.toString("base64"),
        durationMs: Math.round(ended - started),
        sizeBytes,
        truncated,
        bodyEncoding: isText ? "utf8" : "base64",
        contentType,
        cookies: capturedCookies,
        redirectChain,
        timing: {
          totalMs: Math.round(ended - started),
          ttfbMs: Math.round(ttfbAt - started),
          downloadMs: Math.max(0, Math.round(ended - ttfbAt)),
        },
        consoleLogs,
      };
    } finally {
      clearTimeout(timer);
      activeControllers.delete(cancelKey);
    }
  });
}
