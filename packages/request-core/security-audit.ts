import type { ApiRequest, ApiResponse, SecurityFinding } from "./types";

const SECRET_QUERY = /^(api[-_]?key|token|access[-_]?token|secret|password|auth|key)$/i;
const LEAK_BODY = /(stack\s*trace|traceback \(most recent call last\)|sql syntax|exception in thread|at .+\(.+:\d+:\d+\))/i;

const mk = (
  id: string,
  severity: SecurityFinding["severity"],
  title: string,
  description: string,
  recommendation: string,
): SecurityFinding => ({ id, severity, title, description, recommendation, source: "static" });

export function runStaticSecurityAudit(request: ApiRequest, response?: ApiResponse): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const lowerUrl = request.url.trim().toLowerCase();
  const isLocal = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/|$)/.test(lowerUrl);

  if (lowerUrl.startsWith("http://") && !isLocal) {
    findings.push(
      mk(
        "insecure-http",
        request.authType && request.authType !== "none" ? "critical" : "high",
        "Unencrypted HTTP endpoint",
        "This request sends data over plain HTTP to a non-local host, exposing payloads and credentials in transit.",
        "Switch the endpoint URL to HTTPS with a valid TLS certificate.",
      ),
    );
  }

  for (const param of request.queryParams ?? []) {
    if (param.enabled && SECRET_QUERY.test(param.key.trim())) {
      findings.push(
        mk(
          `secret-query-${param.key}`,
          "high",
          `Possible secret in query parameter "${param.key}"`,
          "Query parameters are frequently logged in browser history, proxies, and server access logs.",
          "Move secrets to an Authorization header or the encrypted request auth vault.",
        ),
      );
    }
  }

  for (const header of request.headers) {
    if (header.enabled && /^authorization$/i.test(header.key.trim()) && !/\{\{.+\}\}/.test(header.value)) {
      findings.push(
        mk(
          "hardcoded-auth-header",
          "medium",
          "Hardcoded Authorization header",
          "Storing tokens directly in request headers risks accidentally exporting or committing secrets.",
          "Use the encrypted Auth vault or an environment secret variable like {{apiToken}}.",
        ),
      );
    }
  }

  if (request.settings?.verifySsl === false) {
    findings.push(
      mk(
        "ssl-disabled",
        "high",
        "TLS certificate verification is disabled",
        "Disabling SSL verification leaves the request vulnerable to man-in-the-middle interception.",
        "Re-enable SSL verification for production and staging hosts.",
      ),
    );
  }

  if (response) {
    const headers = Object.fromEntries(Object.entries(response.headers).map(([k, v]) => [k.toLowerCase(), v]));
    const acao = headers["access-control-allow-origin"];
    const acac = headers["access-control-allow-credentials"];
    if (acao === "*" && acac === "true") {
      findings.push(
        mk(
          "cors-wildcard-creds",
          "high",
          "Permissive CORS with credentials",
          "Access-Control-Allow-Origin is '*' while Access-Control-Allow-Credentials is true.",
          "Reflect only explicitly allowlisted origins when credentials are enabled.",
        ),
      );
    }
    if (lowerUrl.startsWith("https://") && !headers["strict-transport-security"]) {
      findings.push(
        mk(
          "missing-hsts",
          "low",
          "Missing Strict-Transport-Security header",
          "HSTS prevents protocol downgrade attacks on HTTPS endpoints.",
          "Add Strict-Transport-Security: max-age=31536000; includeSubDomains.",
        ),
      );
    }
    if (!headers["x-content-type-options"]) {
      findings.push(
        mk(
          "missing-nosniff",
          "info",
          "Missing X-Content-Type-Options header",
          "Without nosniff, browsers may MIME-sniff responses into executable content.",
          "Add X-Content-Type-Options: nosniff.",
        ),
      );
    }
    if (response.bodyEncoding !== "base64" && LEAK_BODY.test(response.body)) {
      findings.push(
        mk(
          "verbose-error-leak",
          "medium",
          "Verbose stack trace or internal error detected",
          "The response body appears to contain internal stack traces or database error details.",
          "Return generic error messages to clients and log stack traces server-side only.",
        ),
      );
    }
    if (headers["x-powered-by"]) {
      findings.push(
        mk(
          "x-powered-by",
          "low",
          `Server exposes X-Powered-By: ${headers["x-powered-by"]}`,
          "Exposing backend framework versions helps attackers fingerprint known vulnerabilities.",
          "Remove or mask the X-Powered-By response header.",
        ),
      );
    }
  }

  return findings;
}
