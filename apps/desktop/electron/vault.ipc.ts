import { app, ipcMain, safeStorage, shell } from "electron";
import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { OAuth2FlowInput, OAuth2TokenResult, RequestAuthInput, RequestAuthStatus } from "../../../packages/request-core/types";
import { assertTrustedAppFrame } from "./ipc-security";

type StoredCredential = { type: RequestAuthStatus["type"]; encrypted: string };
type VaultFile = Record<string, StoredCredential>;
const vaultPath = () => path.join(app.getPath("userData"), "request-vault.json");

async function readVault(): Promise<VaultFile> {
  try { return JSON.parse(await fs.readFile(vaultPath(), "utf8")) as VaultFile; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return {}; throw error; }
}
async function writeVault(vault: VaultFile) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure credential storage is unavailable on this device");
  const file = vaultPath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(vault), { encoding: "utf8", mode: 0o600 });
}
export async function getCredential(requestId: string) {
  const stored = (await readVault())[requestId];
  if (!stored) return null;
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure credential storage is unavailable on this device");
  return JSON.parse(safeStorage.decryptString(Buffer.from(stored.encrypted, "base64"))) as RequestAuthInput;
}

function base64Url(buf: Buffer) {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function exchangeToken(tokenUrl: string, params: Record<string, string>): Promise<OAuth2TokenResult> {
  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const payload = (await res.json()) as Record<string, unknown>;
  if (!res.ok || typeof payload.access_token !== "string") {
    throw new Error(`OAuth token request failed (${res.status}): ${String(payload.error_description ?? payload.error ?? "no access_token returned")}`);
  }
  const expiresIn = typeof payload.expires_in === "number" ? payload.expires_in : undefined;
  return {
    accessToken: payload.access_token,
    refreshToken: typeof payload.refresh_token === "string" ? payload.refresh_token : undefined,
    expiresAt: expiresIn ? Date.now() + expiresIn * 1000 : undefined,
    scope: typeof payload.scope === "string" ? payload.scope : undefined,
    tokenType: typeof payload.token_type === "string" ? payload.token_type : "Bearer",
  };
}

export function registerVaultHandlers() {
  ipcMain.handle("vault:request:get", async (event, requestId: string): Promise<RequestAuthStatus> => {
    assertTrustedAppFrame(event);
    const stored = (await readVault())[requestId];
    return { configured: Boolean(stored), type: stored?.type ?? "none" };
  });

  ipcMain.handle("vault:request:set", async (event, requestId: string, auth: RequestAuthInput): Promise<RequestAuthStatus> => {
    assertTrustedAppFrame(event);
    if (typeof requestId !== "string" || requestId.length > 100) throw new Error("Invalid request id");
    const valid = ["bearer", "basic", "api_key", "oauth2", "digest", "aws_sigv4"];
    if (!auth || !valid.includes(auth.type)) throw new Error("Unsupported authentication type");
    if (auth.type === "bearer" && (!auth.token || auth.token.length > 16_384)) throw new Error("Enter a bearer token up to 16 KB");
    if (auth.type === "basic" && (!auth.username || !auth.password || auth.username.length > 4096 || auth.password.length > 4096)) throw new Error("Enter a username and password");
    if (auth.type === "api_key" && (!auth.key.trim() || auth.key.length > 256 || !auth.value || auth.value.length > 16_384 || !["header", "query"].includes(auth.addTo))) throw new Error("Enter a valid API key name, value, and location.");
    if (auth.type === "oauth2" && (!auth.accessToken || auth.accessToken.length > 16_384)) throw new Error("Enter an OAuth 2.0 access token up to 16 KB.");
    if (auth.type === "digest" && (!auth.username || !auth.password)) throw new Error("Enter digest username and password.");
    if (auth.type === "aws_sigv4" && (!auth.accessKeyId || !auth.secretAccessKey || !auth.region || !auth.service)) throw new Error("Enter AWS Access Key, Secret Key, Region, and Service.");
    const vault = await readVault();
    vault[requestId] = { type: auth.type, encrypted: safeStorage.encryptString(JSON.stringify(auth)).toString("base64") };
    await writeVault(vault);
    return { configured: true, type: auth.type };
  });

  ipcMain.handle("vault:request:clear", async (event, requestId: string) => {
    assertTrustedAppFrame(event);
    const vault = await readVault();
    delete vault[requestId];
    await writeVault(vault);
  });

  ipcMain.handle("vault:oauth2:flow", async (event, input: OAuth2FlowInput): Promise<OAuth2TokenResult> => {
    assertTrustedAppFrame(event);
    if (!input?.tokenUrl || !input?.clientId) throw new Error("Token URL and Client ID are required.");
    if (input.grantType === "client_credentials") {
      return exchangeToken(input.tokenUrl, {
        grant_type: "client_credentials",
        client_id: input.clientId,
        ...(input.clientSecret ? { client_secret: input.clientSecret } : {}),
        ...(input.scope ? { scope: input.scope } : {}),
      });
    }
    if (input.grantType === "password") {
      return exchangeToken(input.tokenUrl, {
        grant_type: "password",
        client_id: input.clientId,
        ...(input.clientSecret ? { client_secret: input.clientSecret } : {}),
        username: input.username ?? "",
        password: input.password ?? "",
        ...(input.scope ? { scope: input.scope } : {}),
      });
    }
    // Authorization Code + PKCE
    if (!input.authorizationUrl) throw new Error("Authorization URL is required for PKCE flow.");
    const verifier = base64Url(randomBytes(32));
    const challenge = base64Url(createHash("sha256").update(verifier).digest());
    const state = base64Url(randomBytes(16));

    const code = await new Promise<string>((resolve, reject) => {
      const callbackServer = http.createServer((req, res) => {
        const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
        if (reqUrl.pathname !== "/callback") { res.writeHead(404); res.end("Not found"); return; }
        const returnedState = reqUrl.searchParams.get("state");
        const authCode = reqUrl.searchParams.get("code");
        const err = reqUrl.searchParams.get("error");
        if (err || !authCode || returnedState !== state) {
          res.writeHead(400, { "content-type": "text/html" });
          res.end("<h3>Authorization failed. You can close this tab.</h3>");
          callbackServer.close();
          reject(new Error(err ?? "Invalid OAuth callback state or missing code"));
          return;
        }
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<h3>Authorized! Return to API Pilot AI.</h3>");
        callbackServer.close();
        resolve(authCode);
      });
      callbackServer.listen(0, "127.0.0.1", () => {
        const addr = callbackServer.address();
        const port = typeof addr === "object" && addr ? addr.port : 0;
        const redirectUri = `http://127.0.0.1:${port}/callback`;
        const authUrl = new URL(input.authorizationUrl!);
        authUrl.searchParams.set("response_type", "code");
        authUrl.searchParams.set("client_id", input.clientId);
        authUrl.searchParams.set("redirect_uri", redirectUri);
        authUrl.searchParams.set("code_challenge", challenge);
        authUrl.searchParams.set("code_challenge_method", "S256");
        authUrl.searchParams.set("state", state);
        if (input.scope) authUrl.searchParams.set("scope", input.scope);
        void shell.openExternal(authUrl.toString());
        // Store redirectUri on server for retrieval
        (callbackServer as unknown as { __redirectUri: string }).__redirectUri = redirectUri;
      });
      const timer = setTimeout(() => { callbackServer.close(); reject(new Error("OAuth authorization timed out (2 minutes).")); }, 120_000);
      callbackServer.on("close", () => clearTimeout(timer));
    });

    return exchangeToken(input.tokenUrl, {
      grant_type: "authorization_code",
      client_id: input.clientId,
      ...(input.clientSecret ? { client_secret: input.clientSecret } : {}),
      code,
      code_verifier: verifier,
    });
  });
}
