import { app, BrowserWindow } from "electron";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { registerRequestHandlers } from "./request.ipc";
import { registerWorkspaceHandlers } from "./workspace.ipc";
import { registerAiHandlers } from "./ai.ipc";
import { registerCloudHandlers } from "./cloud.ipc";
import { registerVaultHandlers } from "./vault.ipc";
import { registerEnvironmentVaultHandlers } from "./environment-vault.ipc";
import { registerGitHandlers } from "./git.ipc";
import { registerCookieHandlers } from "./cookie.ipc";
import { registerScriptRunnerHandlers } from "./script-runner.ipc";
import { registerProtocolHandlers } from "./protocols.ipc";
import { registerMockServerHandlers } from "./mock-server.ipc";

function createWindow() {
  const window = new BrowserWindow({
    width: 1520,
    height: 980,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: "#101216",
    title: "API Pilot AI",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, targetUrl) => {
    const localDevUrl = "http://127.0.0.1:5173/";
    const packagedUrl = pathToFileURL(path.join(__dirname, "../../../dist/index.html")).href;
    const isTrusted = app.isPackaged
      ? targetUrl === packagedUrl
      : targetUrl === localDevUrl;
    if (!isTrusted) event.preventDefault();
  });
  window.webContents.on("will-attach-webview", (event) => event.preventDefault());

  if (!app.isPackaged) void window.loadURL("http://127.0.0.1:5173");
  else void window.loadFile(path.join(__dirname, "../../../dist/index.html"));
}

app.whenReady().then(() => {
  registerRequestHandlers();
  registerWorkspaceHandlers();
  registerAiHandlers();
  registerCloudHandlers();
  registerVaultHandlers();
  registerEnvironmentVaultHandlers();
  registerCookieHandlers();
  registerScriptRunnerHandlers();
  registerProtocolHandlers();
  registerMockServerHandlers();
  registerGitHandlers(() => BrowserWindow.getAllWindows()[0] ?? null);
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
