import { app, ipcMain, safeStorage } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { assertTrustedAppFrame } from "./ipc-security";

type Vault = Record<string, string>;
const filePath = () => path.join(app.getPath("userData"), "environment-vault.json");

async function readAll(): Promise<Vault> {
  try { return JSON.parse(await fs.readFile(filePath(), "utf8")) as Vault; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return {}; throw error; }
}
async function writeAll(vault: Vault) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure credential storage is unavailable on this device");
  const file = filePath(); await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(vault), { encoding: "utf8", mode: 0o600 });
}
const vaultKey = (environmentId: string) => `environment:${environmentId}`;

export async function getEnvironmentSecrets(environmentId: string): Promise<Record<string, string>> {
  const encrypted = (await readAll())[vaultKey(environmentId)];
  if (!encrypted) return {};
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure credential storage is unavailable on this device");
  return JSON.parse(safeStorage.decryptString(Buffer.from(encrypted, "base64"))) as Record<string, string>;
}

export function registerEnvironmentVaultHandlers() {
  ipcMain.handle("vault:environment:set", async (event, environmentId: string, key: string, value: string) => {
    assertTrustedAppFrame(event);
    if (!environmentId || environmentId.length > 100 || !key.trim() || key.length > 256 || typeof value !== "string" || value.length > 16_384) throw new Error("Environment secret is invalid or exceeds 16 KB");
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure credential storage is unavailable on this device");
    const vault = await readAll();
    const secrets = await getEnvironmentSecrets(environmentId);
    secrets[key] = value;
    vault[vaultKey(environmentId)] = safeStorage.encryptString(JSON.stringify(secrets)).toString("base64");
    await writeAll(vault);
  });
  ipcMain.handle("vault:environment:remove", async (event, environmentId: string, key: string) => {
    assertTrustedAppFrame(event);
    const vault = await readAll();
    const secrets = await getEnvironmentSecrets(environmentId);
    delete secrets[key];
    if (Object.keys(secrets).length) vault[vaultKey(environmentId)] = safeStorage.encryptString(JSON.stringify(secrets)).toString("base64");
    else delete vault[vaultKey(environmentId)];
    await writeAll(vault);
  });
}
