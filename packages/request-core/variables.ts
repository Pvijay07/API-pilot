export interface VariableScopes {
  global?: Record<string, string>;
  collection?: Record<string, string>;
  environment?: Record<string, string>;
  local?: Record<string, string>;
}

export interface ResolvedVariable {
  key: string;
  value: string;
  source: "dynamic" | "local" | "environment" | "collection" | "global";
}

function randomHex(length: number): string {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < length; i++) out += chars[Math.floor(Math.random() * 16)];
  return out;
}

function randomGuid(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  return `${randomHex(8)}-${randomHex(4)}-4${randomHex(3)}-a${randomHex(3)}-${randomHex(12)}`;
}

const FIRST_NAMES = ["Aarav", "Priya", "Maya", "Liam", "Noah", "Sophia", "Elena", "Kiran", "Rohan", "Zara"];
const LAST_NAMES = ["Sharma", "Patel", "Chen", "Smith", "Garcia", "Reddy", "Nair", "Kim", "Brown", "Miller"];
const CITIES = ["Hyderabad", "Bengaluru", "Mumbai", "London", "Tokyo", "Austin", "Berlin", "Toronto", "Singapore", "Sydney"];

const pick = <T,>(items: T[]): T => items[Math.floor(Math.random() * items.length)];

export function resolveDynamicVariable(name: string): string | undefined {
  switch (name) {
    case "$guid":
    case "$uuid":
    case "$randomUUID":
      return randomGuid();
    case "$timestamp":
      return String(Math.floor(Date.now() / 1000));
    case "$timestampMs":
      return String(Date.now());
    case "$isoTimestamp":
      return new Date().toISOString();
    case "$randomInt":
      return String(Math.floor(Math.random() * 1000));
    case "$randomFloat":
      return (Math.random() * 1000).toFixed(2);
    case "$randomBoolean":
      return Math.random() > 0.5 ? "true" : "false";
    case "$randomFirstName":
      return pick(FIRST_NAMES);
    case "$randomLastName":
      return pick(LAST_NAMES);
    case "$randomFullName":
      return `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
    case "$randomEmail":
      return `${pick(FIRST_NAMES).toLowerCase()}.${pick(LAST_NAMES).toLowerCase()}${Math.floor(Math.random() * 999)}@example.com`;
    case "$randomCity":
      return pick(CITIES);
    case "$randomHexColor":
      return `#${randomHex(6)}`;
    case "$randomUrl":
      return `https://example.com/${randomHex(6)}`;
    case "$randomAlphaNumeric":
      return randomHex(12);
    default:
      return undefined;
  }
}

export function mergeVariableScopes(scopes: VariableScopes): Record<string, string> {
  return {
    ...(scopes.global ?? {}),
    ...(scopes.collection ?? {}),
    ...(scopes.environment ?? {}),
    ...(scopes.local ?? {}),
  };
}

export function lookupVariable(key: string, scopes: VariableScopes): ResolvedVariable | undefined {
  const dynamic = resolveDynamicVariable(key);
  if (dynamic !== undefined) return { key, value: dynamic, source: "dynamic" };
  if (scopes.local && key in scopes.local) return { key, value: scopes.local[key], source: "local" };
  if (scopes.environment && key in scopes.environment) return { key, value: scopes.environment[key], source: "environment" };
  if (scopes.collection && key in scopes.collection) return { key, value: scopes.collection[key], source: "collection" };
  if (scopes.global && key in scopes.global) return { key, value: scopes.global[key], source: "global" };
  return undefined;
}

export function interpolateTemplate(value: string, scopes: VariableScopes | Record<string, string>, isFlat = false): string {
  const normalized: VariableScopes = isFlat ? { environment: scopes as Record<string, string> } : (scopes as VariableScopes);
  return value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (match, rawKey: string) => {
    const key = rawKey.trim();
    const resolved = lookupVariable(key, normalized);
    return resolved !== undefined ? resolved.value : match;
  });
}

export function extractTemplateKeys(value: string): string[] {
  const keys = new Set<string>();
  value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_match, rawKey: string) => {
    keys.add(rawKey.trim());
    return "";
  });
  return [...keys];
}
