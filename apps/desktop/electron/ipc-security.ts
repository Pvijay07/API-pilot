import { app, type IpcMainInvokeEvent } from "electron";

export function assertTrustedAppFrame(event: IpcMainInvokeEvent) {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error("IPC request must come from the app's main frame");
  let url: URL;
  try { url = new URL(frame.url); } catch { throw new Error("IPC sender URL is invalid"); }
  const trusted = app.isPackaged
    ? url.protocol === "file:" && url.pathname.replaceAll("\\", "/").endsWith("/dist/index.html")
    : url.origin === "http://127.0.0.1:5173";
  if (!trusted) throw new Error("IPC request came from an untrusted page");
}
