import { app, dialog, ipcMain, type BrowserWindow } from "electron";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
import type { GitStatus } from "../../../packages/request-core/types";
import { assertTrustedAppFrame } from "./ipc-security";

const execFileAsync = promisify(execFile);
const configFile = () => path.join(app.getPath("userData"), "git-workspace.json");
let repositoryPath: string | null = null;

async function git(args: string[]) {
  if (!repositoryPath) throw new Error("Choose a local Git repository first.");
  try { return await execFileAsync("git", args, { cwd: repositoryPath, timeout: 30_000, windowsHide: true, maxBuffer: 1_000_000 }); }
  catch (error) {
    const detail = error && typeof error === "object" && "stderr" in error ? String(error.stderr).trim() : "";
    throw new Error(detail || "Git command failed. Check that Git is installed and the repository is available.");
  }
}
async function status(): Promise<GitStatus> {
  const { stdout } = await git(["status", "--porcelain=v1", "--branch"]);
  const lines = stdout.trimEnd().split(/\r?\n/);
  const branchLine = lines.shift() ?? "";
  const branch = branchLine.replace(/^##\s*/, "").split("...")[0] || "HEAD";
  const tracking = branchLine.match(/\[(?:ahead (\d+))?(?:, )?(?:behind (\d+))?\]/);
  const changedFiles = lines.filter(Boolean).map((line) => line.slice(3));
  const remotes = await git(["remote"]);
  return { repositoryPath: repositoryPath!, branch, changedFiles, ahead: Number(tracking?.[1] ?? 0), behind: Number(tracking?.[2] ?? 0), hasRemote: Boolean(remotes.stdout.trim()) };
}
async function loadConfig() {
  try {
    const parsed = JSON.parse(await fs.readFile(configFile(), "utf8")) as { repositoryPath?: string };
    if (parsed.repositoryPath) repositoryPath = parsed.repositoryPath;
  } catch { /* first launch */ }
}
async function saveConfig() {
  await fs.mkdir(path.dirname(configFile()), { recursive: true });
  await fs.writeFile(configFile(), JSON.stringify({ repositoryPath }), { encoding: "utf8", mode: 0o600 });
}
export function registerGitHandlers(getWindow: () => BrowserWindow | null) {
  void loadConfig();
  ipcMain.handle("git:choose", async (event) => {
    assertTrustedAppFrame(event);
    const parent = getWindow();
    const result = parent
      ? await dialog.showOpenDialog(parent, { properties: ["openDirectory", "createDirectory"] })
      : await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
    if (result.canceled || !result.filePaths[0]) return null;
    repositoryPath = result.filePaths[0];
    await saveConfig();
    try { return await status(); } catch { return { repositoryPath, branch: "Not initialized", changedFiles: [], ahead: 0, behind: 0, hasRemote: false } satisfies GitStatus; }
  });
  ipcMain.handle("git:status", async (event) => { assertTrustedAppFrame(event); return status(); });
  ipcMain.handle("git:init", async (event) => { assertTrustedAppFrame(event); await git(["init"]); return status(); });
  ipcMain.handle("git:commit", async (event, message: string) => {
    assertTrustedAppFrame(event);
    if (typeof message !== "string" || !message.trim() || message.length > 200) throw new Error("Enter a commit message (up to 200 characters).");
    await git(["add", "-A"]); await git(["commit", "-m", message.trim()]); return status();
  });
  ipcMain.handle("git:pull", async (event) => { assertTrustedAppFrame(event); await git(["pull", "--ff-only"]); return status(); });
  ipcMain.handle("git:push", async (event) => { assertTrustedAppFrame(event); await git(["push"]); return status(); });
}
