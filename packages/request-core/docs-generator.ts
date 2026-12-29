import type { ApiRequest } from "./types";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function generateMarkdownDocs(collectionName: string, requests: ApiRequest[], description?: string): string {
  const lines: string[] = [`# ${collectionName}`, ""];
  if (description) lines.push(description, "");
  lines.push("## Endpoints", "");

  for (const req of requests) {
    lines.push(`### \`${req.method}\` ${req.name}`, "");
    lines.push(`\`${req.url}\``, "");
    if (req.description) lines.push(req.description, "");
    const params = (req.queryParams ?? []).filter((p) => p.enabled && p.key);
    if (params.length) {
      lines.push("**Query Parameters**", "", "| Name | Example | Description |", "| --- | --- | --- |");
      for (const p of params) lines.push(`| \`${p.key}\` | \`${p.value}\` | ${p.description ?? ""} |`);
      lines.push("");
    }
    const headers = req.headers.filter((h) => h.enabled && h.key && !/authorization|cookie|token|secret/i.test(h.key));
    if (headers.length) {
      lines.push("**Headers**", "", "| Header | Value |", "| --- | --- |");
      for (const h of headers) lines.push(`| \`${h.key}\` | \`${h.value}\` |`);
      lines.push("");
    }
    if (req.bodyType !== "none" && req.body) {
      const lang = req.bodyType === "json" ? "json" : req.bodyType === "graphql" ? "graphql" : "";
      lines.push("**Request Body**", "", `\`\`\`${lang}`, req.body, "```", "");
    }
    if (req.examples?.length) {
      lines.push("**Examples**", "");
      for (const ex of req.examples) {
        lines.push(`- **${ex.name}** (\`${ex.status} ${ex.statusText}\`)`);
        if (ex.body) lines.push("```json", ex.body.slice(0, 2000), "```");
      }
      lines.push("");
    }
    lines.push("---", "");
  }

  return lines.join("\n");
}

export function generateHtmlDocs(collectionName: string, requests: ApiRequest[], description?: string): string {
  const sections = requests
    .map((req) => {
      const badgeColor =
        req.method === "GET" ? "#22c55e" : req.method === "POST" ? "#3b82f6" : req.method === "PUT" || req.method === "PATCH" ? "#f59e0b" : "#ef4444";
      return `
      <section class="endpoint">
        <div class="ep-head">
          <span class="badge" style="background:${badgeColor}">${escapeHtml(req.method)}</span>
          <h2>${escapeHtml(req.name)}</h2>
        </div>
        <code class="url">${escapeHtml(req.url)}</code>
        ${req.description ? `<p>${escapeHtml(req.description)}</p>` : ""}
        ${req.body && req.bodyType !== "none" ? `<h3>Request Body</h3><pre>${escapeHtml(req.body)}</pre>` : ""}
        ${(req.examples ?? []).map((ex) => `<h3>Example: ${escapeHtml(ex.name)} (${ex.status})</h3><pre>${escapeHtml(ex.body.slice(0, 4000))}</pre>`).join("")}
      </section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(collectionName)} — API Docs</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #0f1117; color: #e6e8f0; max-width: 920px; margin: 0 auto; padding: 32px 24px; line-height: 1.5; }
  h1 { margin-top: 0; font-size: 28px; }
  .endpoint { background: #171a23; border: 1px solid #262b3a; border-radius: 10px; padding: 20px; margin: 18px 0; }
  .ep-head { display: flex; align-items: center; gap: 10px; }
  .ep-head h2 { margin: 0; font-size: 18px; }
  .badge { color: #091119; font-weight: 700; font-size: 12px; padding: 3px 8px; border-radius: 6px; }
  .url { display: block; margin: 10px 0; padding: 8px 10px; background: #0c0e14; border-radius: 6px; color: #93c5fd; word-break: break-all; }
  pre { background: #0c0e14; padding: 12px; border-radius: 6px; overflow: auto; font-size: 12px; }
</style>
</head>
<body>
  <h1>${escapeHtml(collectionName)}</h1>
  ${description ? `<p>${escapeHtml(description)}</p>` : ""}
  ${sections}
</body>
</html>`;
}
