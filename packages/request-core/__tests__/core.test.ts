import { describe, expect, it } from "vitest";
import { generateCodeSnippet } from "../codegen";
import { summarizeDiff } from "../diff";
import { runStaticSecurityAudit } from "../security-audit";
import { detectApiFormat, exportPostmanCollection, importAnyFormat, exportBrunoRequest } from "../importers";
import type { ApiRequest, ApiResponse } from "../types";

const sampleReq: ApiRequest = {
  id: "r1",
  name: "Create user",
  method: "POST",
  url: "https://api.example.com/users",
  queryParams: [{ id: "q1", key: "dryRun", value: "true", enabled: true }],
  headers: [
    { id: "h1", key: "Content-Type", value: "application/json", enabled: true },
    { id: "h2", key: "Authorization", value: "Bearer secret-token-123", enabled: true },
  ],
  body: '{"name":"Ada"}',
  bodyType: "json",
};

describe("codegen", () => {
  it("redacts secrets in generated snippets by default", () => {
    const curl = generateCodeSnippet(sampleReq, "curl");
    expect(curl).toContain("POST");
    expect(curl).toContain("<REDACTED>");
    expect(curl).not.toContain("secret-token-123");

    const py = generateCodeSnippet(sampleReq, "python");
    expect(py).toContain("import requests");
    expect(py).not.toContain("secret-token-123");

    const go = generateCodeSnippet(sampleReq, "go");
    expect(go).toContain("http.NewRequest");
  });
});

describe("diff", () => {
  it("detects structural JSON changes", () => {
    const result = summarizeDiff('{"id":1,"name":"Ada","old":true}', '{"id":1,"name":"Grace","extra":2}');
    expect(result.isJson).toBe(true);
    expect(result.jsonEntries.map((e) => `${e.kind}:${e.path}`).sort()).toEqual([
      "added:$.extra",
      "changed:$.name",
      "removed:$.old",
    ]);
  });
});

describe("security audit", () => {
  it("flags insecure HTTP, secret query params, and permissive CORS", () => {
    const req: ApiRequest = {
      ...sampleReq,
      url: "http://prod.example.com/data",
      queryParams: [{ id: "1", key: "api_key", value: "abc", enabled: true }],
      settings: { verifySsl: false },
    };
    const res: ApiResponse = {
      status: 200,
      statusText: "OK",
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-credentials": "true",
        "x-powered-by": "Express",
      },
      body: "Traceback (most recent call last): boom",
      durationMs: 25,
      sizeBytes: 38,
      truncated: false,
    };
    const findings = runStaticSecurityAudit(req, res);
    const ids = findings.map((f) => f.id);
    expect(ids).toContain("insecure-http");
    expect(ids).toContain("secret-query-api_key");
    expect(ids).toContain("ssl-disabled");
    expect(ids).toContain("cors-wildcard-creds");
    expect(ids).toContain("verbose-error-leak");
    expect(ids).toContain("x-powered-by");
  });
});

describe("importers", () => {
  it("round-trips Postman v2.1 collections and strips secrets", () => {
    const exported = JSON.stringify(exportPostmanCollection("Demo", [sampleReq], { baseUrl: "https://api.example.com" }));
    expect(detectApiFormat(exported)).toBe("postman");
    const imported = importAnyFormat(exported);
    expect(imported.format).toBe("postman");
    expect(imported.requests).toHaveLength(1);
    expect(imported.requests[0].headers.some((h) => h.key.toLowerCase() === "authorization")).toBe(false);
  });

  it("round-trips Bruno .bru format", () => {
    const bru = exportBrunoRequest(sampleReq);
    expect(detectApiFormat(bru)).toBe("bruno");
    const imported = importAnyFormat(bru);
    expect(imported.format).toBe("bruno");
    expect(imported.requests[0].name).toBe("Create user");
    expect(imported.requests[0].method).toBe("POST");
  });
});
