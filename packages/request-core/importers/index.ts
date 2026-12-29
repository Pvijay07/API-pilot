import { importOpenApi } from "../openapi";
import { importPostmanCollection, type ImportResult } from "./postman";
import { importInsomnia } from "./insomnia";
import { importSwagger2 } from "./swagger2";
import { importHar } from "./har";
import { importBrunoRequest } from "./bruno";

export {
  importPostmanCollection,
  importPostmanEnvironment,
  exportPostmanCollection,
} from "./postman";
export { importInsomnia } from "./insomnia";
export { importSwagger2 } from "./swagger2";
export { importHar } from "./har";
export { importBrunoRequest, exportBrunoRequest } from "./bruno";

export type DetectedFormat =
  | "postman"
  | "insomnia"
  | "swagger2"
  | "openapi3"
  | "har"
  | "bruno"
  | "unknown";

export function detectApiFormat(source: string): DetectedFormat {
  const trimmed = source.trim();
  if (/^meta\s*\{/i.test(trimmed)) return "bruno";
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (parsed.info && typeof parsed.info === "object" && String((parsed.info as Record<string, unknown>).schema ?? "").includes("getpostman.com")) return "postman";
    if (parsed.log && typeof parsed.log === "object" && Array.isArray((parsed.log as Record<string, unknown>).entries)) return "har";
    if (parsed._type === "export" && Array.isArray(parsed.resources)) return "insomnia";
    if (typeof parsed.swagger === "string" && parsed.swagger.startsWith("2.")) return "swagger2";
    if (typeof parsed.openapi === "string" && parsed.openapi.startsWith("3.")) return "openapi3";
  } catch {
    if (/^openapi:\s*["']?3\./m.test(trimmed)) return "openapi3";
    if (/^swagger:\s*["']?2\./m.test(trimmed)) return "swagger2";
    if (/^_type:\s*export/m.test(trimmed)) return "insomnia";
  }
  return "unknown";
}

export function importAnyFormat(source: string): ImportResult & { format: DetectedFormat } {
  const format = detectApiFormat(source);
  if (format === "postman") return { ...importPostmanCollection(source), format };
  if (format === "insomnia") return { ...importInsomnia(source), format };
  if (format === "har") return { ...importHar(source), format };
  if (format === "bruno") {
    const req = importBrunoRequest(source);
    return { collectionName: "Bruno import", requests: [req], variables: {}, warnings: [], format };
  }
  if (format === "swagger2") {
    const res = importSwagger2(source);
    return { collectionName: "Swagger import", requests: res.requests.map((r) => ({ ...r, collectionName: "Swagger import" })), variables: res.environment, warnings: res.warnings, format };
  }
  if (format === "openapi3") {
    const res = importOpenApi(source);
    return { collectionName: "OpenAPI import", requests: res.requests.map((r) => ({ ...r, collectionName: "OpenAPI import" })), variables: res.environment, warnings: res.warnings, format };
  }
  throw new Error("Unrecognized format. Supported: Postman v2.1, Insomnia v4, OpenAPI 3.x, Swagger 2.0, HAR, Bruno (.bru).");
}
