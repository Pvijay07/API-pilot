import type { ApiRequest, HttpMethod, KeyValuePair } from "../types";
import type { ImportResult } from "./postman";

const uid = () => Math.random().toString(36).slice(2, 10);
const METHODS = new Set<HttpMethod>(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

type JsonObj = Record<string, unknown>;
const obj = (v: unknown): JsonObj => (v && typeof v === "object" && !Array.isArray(v) ? (v as JsonObj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function importHar(source: string): ImportResult {
  let doc: JsonObj;
  try {
    doc = obj(JSON.parse(source));
  } catch {
    throw new Error("Could not parse HAR JSON.");
  }
  const log = obj(doc.log);
  const entries = Array.isArray(log.entries) ? log.entries.map(obj) : [];
  if (!entries.length) throw new Error("No network entries found in HAR file.");

  const requests: ApiRequest[] = [];
  const warnings: string[] = [];

  for (const entry of entries) {
    const req = obj(entry.request);
    const rawUrl = str(req.url);
    if (!rawUrl) continue;
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      continue;
    }
    if (!["http:", "https:"].includes(parsed.protocol)) continue;
    const rawMethod = (str(req.method) || "GET").toUpperCase() as HttpMethod;
    const method = METHODS.has(rawMethod) ? rawMethod : "GET";

    const queryParams: KeyValuePair[] = [...parsed.searchParams.entries()].map(([key, value]) => ({
      id: uid(),
      key,
      value,
      enabled: true,
    }));
    parsed.search = "";

    const headers: KeyValuePair[] = Array.isArray(req.headers)
      ? req.headers
          .map((h) => obj(h))
          .filter((h) => {
            const name = str(h.name);
            return name && !name.startsWith(":") && !/^(authorization|cookie|host|content-length)$/i.test(name);
          })
          .map((h) => ({ id: uid(), key: str(h.name), value: str(h.value), enabled: true }))
      : [];

    const postData = obj(req.postData);
    const mime = str(postData.mimeType);
    const text = str(postData.text);
    let bodyType: ApiRequest["bodyType"] = "none";
    let body = "";
    if (text) {
      body = text;
      bodyType = mime.includes("json") ? "json" : mime.includes("urlencoded") ? "urlencoded" : "text";
    }

    requests.push({
      id: uid(),
      name: `${method} ${parsed.pathname || "/"}`,
      collectionName: "HAR import",
      method,
      url: parsed.toString(),
      queryParams,
      headers,
      body,
      bodyType,
    });
  }

  if (!requests.length) throw new Error("No HTTP(S) entries found in HAR file.");
  return { collectionName: "HAR import", requests: requests.slice(0, 100), variables: {}, warnings };
}
