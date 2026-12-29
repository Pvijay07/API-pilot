import type { ApiRequest } from "./types";

export type CodegenLanguage =
  | "curl"
  | "fetch"
  | "axios"
  | "node_http"
  | "python"
  | "go"
  | "java"
  | "csharp"
  | "php"
  | "rust";

export const CODEGEN_LANGUAGES: Array<{ id: CodegenLanguage; label: string }> = [
  { id: "curl", label: "cURL" },
  { id: "fetch", label: "JavaScript (fetch)" },
  { id: "axios", label: "JavaScript (Axios)" },
  { id: "node_http", label: "Node.js (http)" },
  { id: "python", label: "Python (requests)" },
  { id: "go", label: "Go (net/http)" },
  { id: "java", label: "Java (HttpClient)" },
  { id: "csharp", label: "C# (HttpClient)" },
  { id: "php", label: "PHP (cURL)" },
  { id: "rust", label: "Rust (reqwest)" },
];

const SECRET_HEADER = /^(authorization|proxy-authorization|cookie|x-api-key|api-key)$/i;

function buildUrl(request: ApiRequest): string {
  const params = (request.queryParams ?? []).filter((p) => p.enabled && p.key);
  if (!params.length) return request.url;
  const sep = request.url.includes("?") ? "&" : "?";
  const qs = params.map((p) => `${encodeURIComponent(p.key)}=${encodeURIComponent(p.value)}`).join("&");
  return `${request.url}${sep}${qs}`;
}

function getBody(request: ApiRequest): string {
  if (request.method === "GET" || request.method === "HEAD") return "";
  if (request.bodyType === "none") return "";
  if (request.bodyType === "graphql" && request.graphql) {
    let variables: unknown = {};
    try {
      variables = request.graphql.variables.trim() ? JSON.parse(request.graphql.variables) : {};
    } catch {
      variables = {};
    }
    return JSON.stringify({
      query: request.graphql.query,
      variables,
      ...(request.graphql.operationName ? { operationName: request.graphql.operationName } : {}),
    });
  }
  if (request.bodyType === "form") {
    return (request.formData ?? [])
      .filter((f) => f.enabled && f.key)
      .map((f) => `${encodeURIComponent(f.key)}=${encodeURIComponent(f.value)}`)
      .join("&");
  }
  return request.body ?? "";
}

function getHeaders(request: ApiRequest, redactSecrets: boolean): Array<[string, string]> {
  const list: Array<[string, string]> = request.headers
    .filter((h) => h.enabled && h.key.trim())
    .map((h) => [h.key.trim(), redactSecrets && SECRET_HEADER.test(h.key.trim()) ? "<REDACTED>" : h.value]);
  const hasContentType = list.some(([k]) => k.toLowerCase() === "content-type");
  if (!hasContentType && request.bodyType === "json" && request.body) list.push(["Content-Type", "application/json"]);
  if (!hasContentType && request.bodyType === "graphql") list.push(["Content-Type", "application/json"]);
  if (!hasContentType && request.bodyType === "urlencoded" && request.body) list.push(["Content-Type", "application/x-www-form-urlencoded"]);
  return list;
}

const sq = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
const dq = (s: string) => JSON.stringify(s);

export function generateCodeSnippet(
  request: ApiRequest,
  language: CodegenLanguage,
  options: { redactSecrets?: boolean } = { redactSecrets: true },
): string {
  const redact = options.redactSecrets !== false;
  const url = buildUrl(request);
  const headers = getHeaders(request, redact);
  const body = getBody(request);
  const method = request.method;

  switch (language) {
    case "curl": {
      const lines = [`curl --request ${method} \\`, `  --url ${sq(url)}`];
      for (const [k, v] of headers) lines.push(`  --header ${sq(`${k}: ${v}`)}`);
      if (body) lines.push(`  --data ${sq(body)}`);
      return lines.join(" \\\n").replace(/\\ \\\n/g, "\\\n");
    }
    case "fetch": {
      const headerObj = Object.fromEntries(headers);
      const opts: string[] = [`  method: ${dq(method)}`];
      if (headers.length) opts.push(`  headers: ${JSON.stringify(headerObj, null, 2).replace(/\n/g, "\n  ")}`);
      if (body) opts.push(`  body: ${dq(body)}`);
      return `const response = await fetch(${dq(url)}, {\n${opts.join(",\n")}\n});\nconst data = await response.text();\nconsole.log(response.status, data);`;
    }
    case "axios": {
      const headerObj = Object.fromEntries(headers);
      const lines = [`import axios from "axios";`, ``, `const response = await axios({`, `  method: ${dq(method.toLowerCase())},`, `  url: ${dq(url)},`];
      if (headers.length) lines.push(`  headers: ${JSON.stringify(headerObj, null, 2).replace(/\n/g, "\n  ")},`);
      if (body) lines.push(`  data: ${dq(body)},`);
      lines.push(`});`, `console.log(response.status, response.data);`);
      return lines.join("\n");
    }
    case "node_http": {
      const headerObj = Object.fromEntries(headers);
      return [
        `const https = require("node:https");`,
        `const url = new URL(${dq(url)});`,
        `const req = https.request(url, { method: ${dq(method)}, headers: ${JSON.stringify(headerObj)} }, (res) => {`,
        `  let data = "";`,
        `  res.on("data", (chunk) => (data += chunk));`,
        `  res.on("end", () => console.log(res.statusCode, data));`,
        `});`,
        body ? `req.write(${dq(body)});` : "",
        `req.end();`,
      ].filter(Boolean).join("\n");
    }
    case "python": {
      const h = headers.length ? `headers = ${JSON.stringify(Object.fromEntries(headers), null, 4)}\n` : "";
      const b = body ? `data = ${dq(body)}\n` : "";
      const args = [dq(url)];
      if (headers.length) args.push("headers=headers");
      if (body) args.push("data=data");
      return `import requests\n\n${h}${b}response = requests.request(${dq(method)}, ${args.join(", ")})\nprint(response.status_code, response.text)`;
    }
    case "go": {
      const headerLines = headers.map(([k, v]) => `  req.Header.Add(${dq(k)}, ${dq(v)})`).join("\n");
      return [
        `package main`,
        `import (`,
        `  "fmt"`,
        `  "io"`,
        `  "net/http"`,
        body ? `  "strings"` : "",
        `)`,
        `func main() {`,
        body ? `  payload := strings.NewReader(${dq(body)})` : `  var payload io.Reader`,
        `  req, _ := http.NewRequest(${dq(method)}, ${dq(url)}, payload)`,
        headerLines,
        `  res, _ := http.DefaultClient.Do(req)`,
        `  defer res.Body.Close()`,
        `  b, _ := io.ReadAll(res.Body)`,
        `  fmt.Println(res.StatusCode, string(b))`,
        `}`,
      ].filter(Boolean).join("\n");
    }
    case "java": {
      const headerLines = headers.map(([k, v]) => `    .header(${dq(k)}, ${dq(v)})`).join("\n");
      const bodyExpr = body ? `HttpRequest.BodyPublishers.ofString(${dq(body)})` : `HttpRequest.BodyPublishers.noBody()`;
      return [
        `HttpClient client = HttpClient.newHttpClient();`,
        `HttpRequest request = HttpRequest.newBuilder()`,
        `    .uri(URI.create(${dq(url)}))`,
        headerLines,
        `    .method(${dq(method)}, ${bodyExpr})`,
        `    .build();`,
        `HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());`,
        `System.out.println(response.statusCode() + " " + response.body());`,
      ].filter(Boolean).join("\n");
    }
    case "csharp": {
      const headerLines = headers
        .filter(([k]) => k.toLowerCase() !== "content-type")
        .map(([k, v]) => `request.Headers.TryAddWithoutValidation(${dq(k)}, ${dq(v)});`)
        .join("\n");
      return [
        `using var client = new HttpClient();`,
        `using var request = new HttpRequestMessage(new HttpMethod(${dq(method)}), ${dq(url)});`,
        headerLines,
        body ? `request.Content = new StringContent(${dq(body)}, System.Text.Encoding.UTF8, "application/json");` : "",
        `var response = await client.SendAsync(request);`,
        `Console.WriteLine($"{(int)response.StatusCode} {await response.Content.ReadAsStringAsync()}");`,
      ].filter(Boolean).join("\n");
    }
    case "php": {
      const headerLines = headers.map(([k, v]) => `    ${dq(`${k}: ${v}`)}`).join(",\n");
      return [
        `<?php`,
        `$ch = curl_init();`,
        `curl_setopt_array($ch, [`,
        `  CURLOPT_URL => ${dq(url)},`,
        `  CURLOPT_RETURNTRANSFER => true,`,
        `  CURLOPT_CUSTOMREQUEST => ${dq(method)},`,
        headers.length ? `  CURLOPT_HTTPHEADER => [\n${headerLines}\n  ],` : "",
        body ? `  CURLOPT_POSTFIELDS => ${dq(body)},` : "",
        `]);`,
        `$response = curl_exec($ch);`,
        `curl_close($ch);`,
        `echo $response;`,
      ].filter(Boolean).join("\n");
    }
    case "rust": {
      const headerLines = headers.map(([k, v]) => `    .header(${dq(k)}, ${dq(v)})`).join("\n");
      return [
        `let client = reqwest::Client::new();`,
        `let res = client`,
        `    .request(reqwest::Method::from_bytes(b${dq(method)})?, ${dq(url)})`,
        headerLines,
        body ? `    .body(${dq(body)})` : "",
        `    .send().await?;`,
        `println!("{} {}", res.status(), res.text().await?);`,
      ].filter(Boolean).join("\n");
    }
  }
}
