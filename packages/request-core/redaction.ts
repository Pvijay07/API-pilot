import type { ApiResponse, ApiRequest, AssertionResult, DiagnosisInput } from "./types";

const SECRET_KEY = /authorization|cookie|token|secret|password|api[-_]?key|credential|session/i;
const SECRET_VALUE = /\b(bearer\s+)[A-Za-z0-9._~+/=-]+|\b(sk-[A-Za-z0-9_-]{12,})\b/gi;
const MAX_PREVIEW = 12_000;

function cleanText(text: string) {
  return text.replace(SECRET_VALUE, (_match, bearer: string | undefined) => `${bearer ?? ""}[REDACTED]`).slice(0, MAX_PREVIEW);
}

function redactJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactJson);
  if (!value || typeof value !== "object") return typeof value === "string" ? cleanText(value) : value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, SECRET_KEY.test(key) ? "[REDACTED]" : redactJson(item)]));
}

export function createRedactedDiagnosisInput(request: ApiRequest, response: ApiResponse, failedAssertions: AssertionResult[]): DiagnosisInput {
  let body: unknown = response.bodyEncoding === "base64" ? `[Binary response: ${response.contentType ?? "unknown type"}, ${response.sizeBytes} bytes]` : response.body;
  if (response.bodyEncoding !== "base64") {
    try { body = redactJson(JSON.parse(response.body)); } catch { body = cleanText(response.body); }
  }
  const url = new URL(request.url);
  for (const key of [...url.searchParams.keys()]) if (SECRET_KEY.test(key)) url.searchParams.set(key, "[REDACTED]");
  return {
    method: request.method,
    urlTemplate: `${url.origin}${url.pathname}${url.search}`,
    statusCode: response.status,
    durationMs: response.durationMs,
    responsePreview: (typeof body === "string" ? body : JSON.stringify(body, null, 2)).slice(0, MAX_PREVIEW),
    failedAssertions: failedAssertions.map((item) => ({
      name: cleanText(item.name),
      expected: redactJson(item.expected),
      actual: redactJson(item.actual),
    })),
  };
}
