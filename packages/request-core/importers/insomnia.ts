import { load as loadYaml } from "js-yaml";
import type { ApiRequest, HttpMethod, KeyValuePair } from "../types";
import type { ImportResult } from "./postman";

const uid = () => Math.random().toString(36).slice(2, 10);
const METHODS = new Set<HttpMethod>(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

type JsonObj = Record<string, unknown>;
const obj = (v: unknown): JsonObj => (v && typeof v === "object" && !Array.isArray(v) ? (v as JsonObj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function importInsomnia(source: string): ImportResult {
  let doc: JsonObj;
  try {
    doc = obj(JSON.parse(source));
  } catch {
    try {
      doc = obj(loadYaml(source));
    } catch {
      throw new Error("Could not parse Insomnia export JSON or YAML.");
    }
  }
  const resources = Array.isArray(doc.resources) ? doc.resources.map(obj) : [];
  if (!resources.length) throw new Error("No resources found in Insomnia export.");

  const workspace = resources.find((r) => str(r._type) === "workspace");
  const collectionName = str(workspace?.name) || "Insomnia import";
  const variables: Record<string, string> = {};
  for (const env of resources.filter((r) => str(r._type) === "environment")) {
    for (const [k, v] of Object.entries(obj(env.data))) {
      if (!/secret|token|password|api[-_]?key/i.test(k)) variables[k] = String(v ?? "");
    }
  }

  const requests: ApiRequest[] = [];
  const warnings: string[] = [];
  for (const res of resources.filter((r) => str(r._type) === "request")) {
    const rawMethod = (str(res.method) || "GET").toUpperCase() as HttpMethod;
    const method = METHODS.has(rawMethod) ? rawMethod : "GET";
    const url = str(res.url) || "https://";
    const headers: KeyValuePair[] = Array.isArray(res.headers)
      ? res.headers
          .map((h) => {
            const hObj = obj(h);
            return { id: uid(), key: str(hObj.name), value: str(hObj.value), enabled: !hObj.disabled };
          })
          .filter((h) => h.key && !/authorization|cookie/i.test(h.key))
      : [];
    const queryParams: KeyValuePair[] = Array.isArray(res.parameters)
      ? res.parameters.map((p) => {
          const pObj = obj(p);
          return { id: uid(), key: str(pObj.name), value: str(pObj.value), enabled: !pObj.disabled };
        })
      : [];
    const bodyObj = obj(res.body);
    const mime = str(bodyObj.mimeType);
    let bodyType: ApiRequest["bodyType"] = "none";
    let body = "";
    if (mime.includes("json")) {
      bodyType = "json";
      body = str(bodyObj.text);
    } else if (mime.includes("graphql")) {
      bodyType = "graphql";
      body = str(bodyObj.text);
    } else if (mime.includes("urlencoded") && Array.isArray(bodyObj.params)) {
      bodyType = "urlencoded";
      body = bodyObj.params.map((p) => obj(p)).map((p) => `${encodeURIComponent(str(p.name))}=${encodeURIComponent(str(p.value))}`).join("&");
    } else if (str(bodyObj.text)) {
      bodyType = "text";
      body = str(bodyObj.text);
    }
    requests.push({
      id: uid(),
      name: str(res.name) || `${method} ${url}`,
      collectionName,
      method,
      url,
      queryParams,
      headers,
      body,
      bodyType,
      description: str(res.description) || undefined,
      protocol: bodyType === "graphql" ? "graphql" : "http",
    });
  }
  if (!requests.length) throw new Error("No HTTP requests found in Insomnia export.");
  return { collectionName, requests, variables, warnings };
}
