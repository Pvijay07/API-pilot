import type { HttpMethod, KeyValuePair } from "./types";

export interface ParsedCurl {
  method: HttpMethod;
  url: string;
  queryParams: KeyValuePair[];
  headers: KeyValuePair[];
  body: string;
  bodyType: "none" | "json" | "text" | "urlencoded" | "form";
  formData: KeyValuePair[];
  warnings: string[];
  basicAuth?: { type: "basic"; username: string; password: string };
}

const METHOD_SET = new Set<HttpMethod>(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const id = () => Math.random().toString(36).slice(2, 10);

function shellTokens(source: string): string[] {
  const input = source.replace(/\\\r?\n/g, " ").replace(/`\r?\n/g, " ");
  const tokens: string[] = [];
  let token = "";
  let quote: "'" | '"' | null = null;
  let active = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quote === "'") {
      if (char === "'") quote = null;
      else token += char;
      active = true;
      continue;
    }
    if (char === "\\" && i + 1 < input.length) {
      token += input[++i]; active = true; continue;
    }
    if (quote === '"') {
      if (char === '"') quote = null;
      else token += char;
      active = true;
      continue;
    }
    if (char === "'" || char === '"') { quote = char; active = true; continue; }
    if (/\s/.test(char)) {
      if (active) { tokens.push(token); token = ""; active = false; }
      continue;
    }
    token += char; active = true;
  }
  if (quote) throw new Error("The cURL command has an unmatched quote.");
  if (active) tokens.push(token);
  return tokens;
}

export function parseCurlCommand(source: string): ParsedCurl {
  const tokens = shellTokens(source.trim());
  if (!tokens.length || !/^curl(?:\.exe)?$/i.test(tokens[0])) throw new Error("Paste a command that starts with curl.");
  let explicitMethod: string | undefined;
  let url: string | undefined;
  let data: string[] = [];
  const formData: KeyValuePair[] = [];
  let getData = false;
  let jsonFlag = false;
  let basicAuth: ParsedCurl["basicAuth"];
  const headers: KeyValuePair[] = [];
  const warnings: string[] = [];
  const addHeader = (raw: string) => {
    const separator = raw.indexOf(":");
    if (separator <= 0) { warnings.push(`Skipped malformed header: ${raw.slice(0, 60)}`); return; }
    headers.push({ id: id(), key: raw.slice(0, separator).trim(), value: raw.slice(separator + 1).trim(), enabled: true });
  };
  const takeValue = (index: number, flag: string) => {
    const value = tokens[index + 1];
    if (value === undefined) throw new Error(`Missing value after ${flag}.`);
    return value;
  };
  const optionsWithValue = new Set(["-X", "--request", "-H", "--header", "-d", "--data", "--data-raw", "--data-binary", "--data-ascii", "--data-urlencode", "--json", "--url", "-u", "--user", "-A", "--user-agent", "-e", "--referer", "-b", "--cookie", "-F", "--form", "--form-string"]);
  for (let index = 1; index < tokens.length; index++) {
    const token = tokens[index];
    const equalsAt = token.indexOf("=");
    const option = equalsAt > 0 ? token.slice(0, equalsAt) : token;
    const inline = equalsAt > 0 ? token.slice(equalsAt + 1) : undefined;
    if (optionsWithValue.has(option)) {
      const value = inline ?? takeValue(index, option);
      if (inline === undefined) index++;
      if (option === "-X" || option === "--request") explicitMethod = value;
      else if (option === "-H" || option === "--header") addHeader(value);
      else if (["-d", "--data", "--data-raw", "--data-binary", "--data-ascii", "--data-urlencode", "--json"].includes(option)) {
        data.push(option === "--data-urlencode" ? encodeURI(value) : value);
        if (option === "--json") jsonFlag = true;
      } else if (["-F", "--form", "--form-string"].includes(option)) {
        const separator = value.indexOf("=");
        if (separator <= 0) warnings.push(`Skipped malformed form field: ${value.slice(0, 60)}`);
        else if (value.slice(separator + 1).startsWith("@") && option !== "--form-string") warnings.push(`Skipped file upload field ${value.slice(0, separator)}. File contents are not imported.`);
        else formData.push({ id: id(), key: value.slice(0, separator), value: value.slice(separator + 1), enabled: true });
      } else if (option === "--url") url = value;
      else if (option === "-u" || option === "--user") {
        const separator = value.indexOf(":");
        if (separator < 0) warnings.push("Basic auth value has no colon and was skipped.");
        else basicAuth = { type: "basic", username: value.slice(0, separator), password: value.slice(separator + 1) };
      } else if (option === "-A" || option === "--user-agent") addHeader(`User-Agent: ${value}`);
      else if (option === "-e" || option === "--referer") addHeader(`Referer: ${value}`);
      else if (option === "-b" || option === "--cookie") {
        addHeader(`Cookie: ${value}`);
        warnings.push("Imported a Cookie header. Review this credential before saving or syncing the request.");
      }
      continue;
    }
    if (token === "-G" || token === "--get") { getData = true; continue; }
    if (["--compressed", "-s", "-S", "-i", "-v", "--location", "-L", "--globoff"].includes(token)) {
      warnings.push(`${token} was recognized but is not imported as a request setting.`); continue;
    }
    if (token.startsWith("-")) { warnings.push(`Unsupported cURL option skipped: ${token}`); continue; }
    if (!url) url = token;
    else warnings.push(`Extra positional value skipped: ${token.slice(0, 40)}`);
  }
  if (!url) throw new Error("No URL was found in the cURL command.");
  let parsedUrl: URL;
  try { parsedUrl = new URL(url); } catch { throw new Error("The cURL URL must be absolute (for example, https://api.example.com/items)."); }
  if (!["http:", "https:"].includes(parsedUrl.protocol)) throw new Error("Only HTTP and HTTPS cURL URLs are supported.");
  if (parsedUrl.username || parsedUrl.password) throw new Error("Credentials embedded in the cURL URL are not supported. Use an Authorization header instead.");
  const methodRaw = explicitMethod?.toUpperCase() ?? (data.length && !getData || formData.length ? "POST" : "GET");
  if (!METHOD_SET.has(methodRaw as HttpMethod)) throw new Error(`Unsupported HTTP method: ${methodRaw}`);
  let body = data.join("&");
  if (getData && body) {
    const params = new URLSearchParams(body);
    params.forEach((value, key) => parsedUrl.searchParams.append(key, value));
    body = "";
  }
  const queryParams = [...parsedUrl.searchParams.entries()].map(([key, value]) => ({ id: id(), key, value, enabled: true }));
  parsedUrl.search = "";
  if (jsonFlag && !headers.some((item) => item.key.toLowerCase() === "content-type")) addHeader("Content-Type: application/json");
  let bodyType: ParsedCurl["bodyType"] = formData.length ? "form" : body ? "urlencoded" : "none";
  if (body && !formData.length) { try { JSON.parse(body); bodyType = "json"; } catch { /* preserve form fields */ } }
  if (headers.some((item) => item.key.toLowerCase() === "authorization")) warnings.push("Authorization header imported. It will be moved to encrypted request authentication when you apply the import.");
  if (headers.some((item) => item.key.toLowerCase() === "cookie")) warnings.push("Cookie header imported. Review it before saving this request.");
  return { method: methodRaw as HttpMethod, url: parsedUrl.toString(), queryParams, headers, body, bodyType, formData, warnings: [...new Set(warnings)], ...(basicAuth ? { basicAuth } : {}) };
}
