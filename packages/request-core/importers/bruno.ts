import type { ApiRequest, HttpMethod, KeyValuePair } from "../types";

const uid = () => Math.random().toString(36).slice(2, 10);
const METHODS = new Set<HttpMethod>(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

export function exportBrunoRequest(request: ApiRequest): string {
  const lines: string[] = [
    "meta {",
    `  name: ${request.name}`,
    "  type: http",
    "  seq: 1",
    "}",
    "",
    `${request.method.toLowerCase()} {`,
    `  url: ${request.url}`,
    `  body: ${request.bodyType === "none" ? "none" : request.bodyType === "form" ? "multipartForm" : request.bodyType === "urlencoded" ? "formUrlEncoded" : request.bodyType}`,
    "  auth: none",
    "}",
  ];
  const headers = request.headers.filter((h) => h.enabled && h.key && !/authorization|cookie|token|secret/i.test(h.key));
  if (headers.length) {
    lines.push("", "headers {");
    for (const h of headers) lines.push(`  ${h.key}: ${h.value}`);
    lines.push("}");
  }
  const params = (request.queryParams ?? []).filter((p) => p.enabled && p.key);
  if (params.length) {
    lines.push("", "params:query {");
    for (const p of params) lines.push(`  ${p.key}: ${p.value}`);
    lines.push("}");
  }
  if (request.bodyType === "json" && request.body) {
    lines.push("", "body:json {", request.body, "}");
  } else if (request.bodyType === "text" && request.body) {
    lines.push("", "body:text {", request.body, "}");
  }
  if (request.postResponseScript) {
    lines.push("", "script:post-response {", request.postResponseScript, "}");
  }
  return lines.join("\n") + "\n";
}

export function importBrunoRequest(source: string): ApiRequest {
  const nameMatch = source.match(/meta\s*\{[\s\S]*?name:\s*(.+)/i);
  const name = nameMatch?.[1]?.trim() || "Bruno import";
  const methodMatch = source.match(/^(get|post|put|patch|delete|head|options)\s*\{([\s\S]*?)\}/im);
  const method = (methodMatch?.[1]?.toUpperCase() ?? "GET") as HttpMethod;
  const block = methodMatch?.[2] ?? "";
  const url = block.match(/url:\s*(.+)/i)?.[1]?.trim() || "https://";

  const headers: KeyValuePair[] = [];
  const headerBlock = source.match(/^headers\s*\{([\s\S]*?)\}/im)?.[1] ?? "";
  for (const line of headerBlock.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx > 0) {
      const key = line.slice(0, idx).trim();
      const value = line.slice(idx + 1).trim();
      if (key && !/authorization|cookie/i.test(key)) headers.push({ id: uid(), key, value, enabled: true });
    }
  }

  const queryParams: KeyValuePair[] = [];
  const queryBlock = source.match(/^params:query\s*\{([\s\S]*?)\}/im)?.[1] ?? "";
  for (const line of queryBlock.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx > 0) {
      const key = line.slice(0, idx).trim();
      const value = line.slice(idx + 1).trim();
      if (key) queryParams.push({ id: uid(), key, value, enabled: true });
    }
  }

  let bodyType: ApiRequest["bodyType"] = "none";
  let body = "";
  const jsonBody = source.match(/^body:json\s*\{([\s\S]*?)\n\}/im)?.[1];
  const textBody = source.match(/^body:text\s*\{([\s\S]*?)\n\}/im)?.[1];
  if (jsonBody !== undefined) {
    bodyType = "json";
    body = jsonBody.trim();
  } else if (textBody !== undefined) {
    bodyType = "text";
    body = textBody.trim();
  }

  return {
    id: uid(),
    name,
    collectionName: "Bruno import",
    method: METHODS.has(method) ? method : "GET",
    url,
    queryParams,
    headers,
    body,
    bodyType,
  };
}
