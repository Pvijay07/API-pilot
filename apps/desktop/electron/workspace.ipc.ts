import { app, ipcMain } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { assertTrustedAppFrame } from "./ipc-security";

function workspacePath() { return path.join(app.getPath("userData"), "workspace.json"); }

export function registerWorkspaceHandlers() {
  ipcMain.handle("workspace:save", async (event, data: unknown) => {
    assertTrustedAppFrame(event);
    const file = workspacePath();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(data), "utf8");
    return true;
  });
  ipcMain.handle("workspace:load", async (event) => {
    assertTrustedAppFrame(event);
    try { return JSON.parse(await fs.readFile(workspacePath(), "utf8")); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
  });
}
