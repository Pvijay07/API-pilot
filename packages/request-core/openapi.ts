import type { ApiRequest, HttpMethod, KeyValuePair } from "./types";
import { load as loadYaml } from "js-yaml";

const methods: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const makeId = () => Math.random().toString(36).slice(2, 10);
type JsonObject = Record<string, unknown>;
const object = (value: unknown): JsonObject => value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
const text = (value: unknown) => typeof value === "string" ? value : "";
function resolveRef(document: JsonObject, input: unknown): unknown {
  const ref = text(object(input).$ref);
  if (!ref.startsWith("#/")) return input;
  let value: unknown = document;
  for (const part of ref.slice(2).split("/").map((segment) => segment.replace(/~1/g, "/").replace(/~0/g, "~"))) value = object(value)[part];
  return value ?? input;
}
function exampleOf(schemaValue: unknown, document: JsonObject): unknown {
  const schema = object(resolveRef(document, schemaValue));
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (schema.type === "object") return Object.fromEntries(Object.entries(object(schema.properties)).map(([key, value]) => [key, exampleOf(value, document)]));
  if (schema.type === "array") return [exampleOf(schema.items, document)];
  if (schema.type === "integer" || schema.type === "number") return 0;
  if (schema.type === "boolean") return false;
  return "";
}

export interface OpenApiImportResult {
  requests: ApiRequest[];
  environment: Record<string, string>;
  warnings: string[];
}

export function importOpenApi(source: string): OpenApiImportResult {
  let document: JsonObject;
  try { document = object(JSON.parse(source)); }
  catch { try { document = object(loadYaml(source)); } catch { throw new Error("Could not parse OpenAPI JSON or YAML."); } }
  const version = text(document.openapi);
  if (!version.startsWith("3.")) throw new Error("Only OpenAPI 3.0 and 3.1 specifications are supported.");
  const servers = Array.isArray(document.servers) ? document.servers : [];
  const serverUrl = text(object(servers[0]).url) || "https://api.example.com";
  const environment: Record<string, string> = { baseUrl: serverUrl.replace(/\/$/, "") };
  const requests: ApiRequest[] = [];
  const warnings: string[] = [];
  const paths = object(document.paths);
  for (const [route, pathValue] of Object.entries(paths)) {
      const pathItem = object(resolveRef(document, pathValue));
    for (const method of methods) {
      const rawOperation = pathItem[method.toLowerCase()];
      if (!rawOperation) continue;
      const operation = object(resolveRef(document, rawOperation));
      const headers: KeyValuePair[] = [];
      const query: KeyValuePair[] = [];
      const parameters = [...(Array.isArray(pathItem.parameters) ? pathItem.parameters : []), ...(Array.isArray(operation.parameters) ? operation.parameters : [])];
      let requestPath = route;
      for (const rawParameter of parameters) {
        const parameter = object(resolveRef(document, rawParameter));
        const name = text(parameter.name);
        const location = text(parameter.in);
        if (!name || parameter.$ref) { if (parameter.$ref) warnings.push(`Skipped unresolved parameter reference in ${route}`); continue; }
        const schema = object(resolveRef(document, parameter.schema));
        const value = parameter.example ?? schema.example ?? schema.default ?? "";
        if (location === "path") {
          const variable = `path_${name.replace(/[^A-Za-z0-9_]/g, "_")}`;
          environment[variable] = String(value || "1");
          requestPath = requestPath.replaceAll(`{${name}}`, `{{${variable}}}`);
        } else if (location === "query") query.push({ id: makeId(), key: name, value: String(value), enabled: true });
        else if (location === "header" && !/authorization|cookie|token|secret|password|api[-_]?key/i.test(name)) headers.push({ id: makeId(), key: name, value: String(value), enabled: true });
      }
      const requestBody = object(resolveRef(document, operation.requestBody));
      const content = object(requestBody.content);
      const mediaType = Object.keys(content).find((type) => type === "application/json" || type.endsWith("+json")) ?? Object.keys(content)[0];
      let body = "";
      let bodyType: ApiRequest["bodyType"] = "none";
      let formData: KeyValuePair[] = [];
      if (mediaType) {
        const media = object(resolveRef(document, content[mediaType]));
        const example = media.example ?? exampleOf(media.schema, document);
        if (mediaType.includes("json")) {
          body = JSON.stringify(example, null, 2);
          bodyType = "json";
          if (!headers.some((item) => item.key.toLowerCase() === "content-type")) headers.push({ id: makeId(), key: "Content-Type", value: "application/json", enabled: true });
        } else if (mediaType === "application/x-www-form-urlencoded") {
          body = new URLSearchParams(Object.entries(object(example)).map(([key, value]) => [key, String(value)])).toString();
          bodyType = "urlencoded";
        } else if (mediaType === "multipart/form-data") {
          formData = Object.entries(object(example)).map(([key, value]) => ({ id: makeId(), key, value: String(value), enabled: true }));
          bodyType = "form";
        } else if (typeof example === "string") { body = example; bodyType = "text"; }
        else warnings.push(`Unsupported request body media type ${mediaType} in ${route}`);
      }
      const name = text(operation.summary) || text(operation.operationId) || `${method} ${route}`;
      requests.push({ id: makeId(), name, method, url: `{{baseUrl}}${requestPath}`, headers, body, bodyType, formData });
      // Query values remain parameters in the URL so the current request model keeps them intact.
      requests[requests.length - 1].queryParams = query;
    }
  }
  if (requests.length === 0) throw new Error("No supported HTTP operations were found in the OpenAPI document.");
  return { requests, environment, warnings };
}

export function exportOpenApi(requests: ApiRequest[], environment: Record<string, string>): JsonObject {
  const paths: JsonObject = {};
  let serverUrl = environment.baseUrl || "https://api.example.com";
  for (const request of requests) {
    const markers: string[] = [];
    const resolved = request.url.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_match, key: string) => {
      if (key === "baseUrl") return environment.baseUrl ?? "https://api.example.com";
      const marker = `__APIPILOT_PATH_${markers.length}__`;
      markers.push(key.replace(/^path_/, ""));
      return marker;
    });
    let url: URL;
    try { url = new URL(resolved); } catch { continue; }
    try { serverUrl = new URL(environment.baseUrl || url.origin).origin; } catch { serverUrl = url.origin; }
    const safeHeaders = request.headers.filter((item) => item.enabled && item.key && !/authorization|cookie|token|secret|password|api[-_]?key/i.test(item.key));
    const parameters: JsonObject[] = [
      ...[...url.searchParams.entries(), ...(request.queryParams ?? []).filter((item) => item.enabled && item.key).map((item) => [item.key, item.value] as [string, string])].map(([name, value]) => ({ name, in: "query", required: false, schema: { type: "string" }, example: value })),
      ...safeHeaders.map((item) => ({ name: item.key, in: "header", required: false, schema: { type: "string" }, example: item.value })),
    ];
    const operation: JsonObject = {
      summary: request.name,
      operationId: `${request.method.toLowerCase()}_${request.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`,
      ...(parameters.length ? { parameters } : {}),
      responses: { "200": { description: "Successful response" } },
    };
    if (request.bodyType !== "none" && request.body) {
      let example: unknown = request.body;
      if (request.bodyType === "json") { try { example = JSON.parse(request.body); } catch { /* leave invalid source text as an example */ } }
      let mediaType = "text/plain";
      if (request.bodyType === "json") mediaType = "application/json";
      if (request.bodyType === "urlencoded") { mediaType = "application/x-www-form-urlencoded"; example = Object.fromEntries(new URLSearchParams(request.body)); }
      if (request.bodyType === "form") { mediaType = "multipart/form-data"; example = Object.fromEntries((request.formData ?? []).filter((item) => item.enabled).map((item) => [item.key, item.value])); }
      operation.requestBody = { required: true, content: { [mediaType]: { example } } };
    }
    const openPath = url.pathname.replace(/__APIPILOT_PATH_(\d+)__/g, (_match, index: string) => `{${markers[Number(index)] ?? "id"}}`) || "/";
    const pathItem = object(paths[openPath]);
    pathItem[request.method.toLowerCase()] = operation;
    paths[openPath] = pathItem;
  }
  return { openapi: "3.0.3", info: { title: "API Pilot collection", version: "1.0.0" }, servers: [{ url: serverUrl }], paths };
}
