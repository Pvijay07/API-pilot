import type { ApiRequest, HttpMethod, KeyValuePair } from "../types";

const uid = () => Math.random().toString(36).slice(2, 10);
const METHODS = new Set<HttpMethod>(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

type JsonObj = Record<string, unknown>;
const obj = (v: unknown): JsonObj => (v && typeof v === "object" && !Array.isArray(v) ? (v as JsonObj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export interface ImportResult {
  collectionName: string;
  requests: ApiRequest[];
  variables: Record<string, string>;
  warnings: string[];
}

function buildPostmanUrl(rawUrl: unknown): { url: string; queryParams: KeyValuePair[] } {
  if (typeof rawUrl === "string") {
    return { url: rawUrl, queryParams: [] };
  }
  const u = obj(rawUrl);
  const raw = str(u.raw);
  const queryParams: KeyValuePair[] = Array.isArray(u.query)
    ? u.query.map((q) => {
        const qObj = obj(q);
        return {
          id: uid(),
          key: str(qObj.key),
          value: str(qObj.value),
          enabled: !qObj.disabled,
          description: str(qObj.description) || undefined,
        };
      })
    : [];
  if (raw) return { url: raw.split("?")[0], queryParams };
  const protocol = str(u.protocol) || "https";
  const host = Array.isArray(u.host) ? u.host.map(str).join(".") : str(u.host);
  const path = Array.isArray(u.path) ? u.path.map(str).join("/") : str(u.path);
  return { url: `${protocol}://${host}/${path}`, queryParams };
}

function walkItems(items: unknown[], collectionName: string, requests: ApiRequest[], warnings: string[]) {
  for (const rawItem of items) {
    const item = obj(rawItem);
    if (Array.isArray(item.item)) {
      walkItems(item.item, collectionName, requests, warnings);
      continue;
    }
    const req = obj(item.request);
    if (!Object.keys(req).length) continue;
    const rawMethod = (str(req.method) || "GET").toUpperCase() as HttpMethod;
    const method = METHODS.has(rawMethod) ? rawMethod : "GET";
    const { url, queryParams } = buildPostmanUrl(req.url);
    const headers: KeyValuePair[] = Array.isArray(req.header)
      ? req.header
          .map((h) => {
            const hObj = obj(h);
            return {
              id: uid(),
              key: str(hObj.key),
              value: str(hObj.value),
              enabled: !hObj.disabled,
              description: str(hObj.description) || undefined,
            };
          })
          .filter((h) => h.key && !/authorization|cookie/i.test(h.key))
      : [];

    const bodyObj = obj(req.body);
    const mode = str(bodyObj.mode);
    let bodyType: ApiRequest["bodyType"] = "none";
    let body = "";
    let formData: KeyValuePair[] = [];

    if (mode === "raw") {
      body = str(bodyObj.raw);
      try {
        JSON.parse(body);
        bodyType = "json";
      } catch {
        bodyType = "text";
      }
    } else if (mode === "urlencoded" && Array.isArray(bodyObj.urlencoded)) {
      bodyType = "urlencoded";
      body = bodyObj.urlencoded
        .map((e) => obj(e))
        .filter((e) => !e.disabled && str(e.key))
        .map((e) => `${encodeURIComponent(str(e.key))}=${encodeURIComponent(str(e.value))}`)
        .join("&");
    } else if (mode === "formdata" && Array.isArray(bodyObj.formdata)) {
      bodyType = "form";
      formData = bodyObj.formdata.map((e) => {
        const f = obj(e);
        return {
          id: uid(),
          key: str(f.key),
          value: str(f.value),
          enabled: !f.disabled,
          type: str(f.type) === "file" ? "file" : "text",
        };
      });
    } else if (mode === "graphql") {
      const gql = obj(bodyObj.graphql);
      bodyType = "graphql";
      body = str(gql.query);
    }

    let preRequestScript: string | undefined;
    let postResponseScript: string | undefined;
    if (Array.isArray(item.event)) {
      for (const ev of item.event) {
        const e = obj(ev);
        const script = obj(e.script);
        const exec = Array.isArray(script.exec) ? script.exec.map(str).join("\n") : "";
        if (str(e.listen) === "prerequest" && exec) preRequestScript = exec;
        if (str(e.listen) === "test" && exec) postResponseScript = exec;
      }
    }

    if (req.auth && obj(req.auth).type && obj(req.auth).type !== "noauth") {
      warnings.push(`Request "${str(item.name) || url}" uses ${str(obj(req.auth).type)} auth; configure credentials in the encrypted Auth vault.`);
    }

    requests.push({
      id: uid(),
      name: str(item.name) || `${method} ${url}`,
      collectionName,
      method,
      url,
      queryParams,
      headers,
      body,
      bodyType,
      formData,
      description: str(req.description) || undefined,
      preRequestScript,
      postResponseScript,
      protocol: bodyType === "graphql" ? "graphql" : "http",
    });
  }
}

export function importPostmanCollection(source: string): ImportResult {
  let doc: JsonObj;
  try {
    doc = obj(JSON.parse(source));
  } catch {
    throw new Error("Could not parse Postman collection JSON.");
  }
  const info = obj(doc.info);
  const collectionName = str(info.name) || "Postman import";
  const requests: ApiRequest[] = [];
  const warnings: string[] = [];
  if (Array.isArray(doc.item)) walkItems(doc.item, collectionName, requests, warnings);
  if (!requests.length) throw new Error("No requests found in Postman collection.");

  const variables: Record<string, string> = {};
  if (Array.isArray(doc.variable)) {
    for (const v of doc.variable) {
      const vObj = obj(v);
      if (str(vObj.key) && !/secret|token|password|api[-_]?key/i.test(str(vObj.key))) {
        variables[str(vObj.key)] = String(vObj.value ?? "");
      }
    }
  }
  return { collectionName, requests, variables, warnings };
}

export function importPostmanEnvironment(source: string): { name: string; values: Record<string, string> } {
  const doc = obj(JSON.parse(source));
  const name = str(doc.name) || "Postman environment";
  const values: Record<string, string> = {};
  if (Array.isArray(doc.values)) {
    for (const entry of doc.values) {
      const e = obj(entry);
      if (str(e.key) && e.enabled !== false) values[str(e.key)] = String(e.value ?? "");
    }
  }
  return { name, values };
}

export function exportPostmanCollection(
  collectionName: string,
  requests: ApiRequest[],
  variables: Record<string, string> = {},
): JsonObj {
  return {
    info: {
      name: collectionName,
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    variable: Object.entries(variables).map(([key, value]) => ({ key, value })),
    item: requests.map((req) => {
      const event: JsonObj[] = [];
      if (req.preRequestScript) {
        event.push({ listen: "prerequest", script: { type: "text/javascript", exec: req.preRequestScript.split("\n") } });
      }
      if (req.postResponseScript) {
        event.push({ listen: "test", script: { type: "text/javascript", exec: req.postResponseScript.split("\n") } });
      }
      const query = (req.queryParams ?? []).map((q) => ({
        key: q.key,
        value: q.value,
        disabled: !q.enabled,
        ...(q.description ? { description: q.description } : {}),
      }));
      const headers = req.headers
        .filter((h) => !/authorization|cookie|token|secret|api[-_]?key/i.test(h.key))
        .map((h) => ({ key: h.key, value: h.value, disabled: !h.enabled }));
      let body: JsonObj | undefined;
      if (req.bodyType === "json" || req.bodyType === "text") {
        body = { mode: "raw", raw: req.body, options: { raw: { language: req.bodyType === "json" ? "json" : "text" } } };
      } else if (req.bodyType === "urlencoded") {
        const params = new URLSearchParams(req.body);
        body = { mode: "urlencoded", urlencoded: [...params.entries()].map(([key, value]) => ({ key, value })) };
      } else if (req.bodyType === "form") {
        body = { mode: "formdata", formdata: (req.formData ?? []).map((f) => ({ key: f.key, value: f.value, type: f.type ?? "text", disabled: !f.enabled })) };
      } else if (req.bodyType === "graphql") {
        body = { mode: "graphql", graphql: { query: req.graphql?.query ?? req.body, variables: req.graphql?.variables ?? "{}" } };
      }
      return {
        name: req.name,
        ...(event.length ? { event } : {}),
        request: {
          method: req.method,
          header: headers,
          url: { raw: req.url, ...(query.length ? { query } : {}) },
          ...(body ? { body } : {}),
          ...(req.description ? { description: req.description } : {}),
        },
        response: (req.examples ?? []).map((ex) => ({
          name: ex.name,
          status: ex.statusText,
          code: ex.status,
          body: ex.body,
          header: Object.entries(ex.headers).map(([key, value]) => ({ key, value })),
        })),
      };
    }),
  };
}
