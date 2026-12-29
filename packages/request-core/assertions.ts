import type { ApiResponse, Assertion, AssertionResult } from "./types";

export function readJsonPath(value: unknown, path: string): unknown {
  const segments = path
    .replace(/^\$\.?/, "")
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .filter(Boolean);
  return segments.reduce<unknown>((current, segment) => {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== "object") return undefined;
    return (current as Record<string, unknown>)[segment];
  }, value);
}

function getHeaderCaseInsensitive(headers: Record<string, string>, name: string): string | undefined {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

export function evaluateAssertions(response: ApiResponse, assertions: Assertion[]): AssertionResult[] {
  let json: unknown;
  try {
    json = JSON.parse(response.body);
  } catch {
    json = undefined;
  }

  return assertions
    .filter((assertion) => assertion.enabled)
    .map((assertion) => {
      let actual: unknown;
      if (assertion.type === "status") {
        actual = response.status;
      } else if (assertion.type === "response_time") {
        actual = response.durationMs;
      } else if (assertion.type === "header") {
        actual = assertion.path ? getHeaderCaseInsensitive(response.headers, assertion.path) : undefined;
      } else {
        actual = assertion.path ? readJsonPath(json, assertion.path) : undefined;
      }

      let passed = false;
      const op = assertion.operator;
      if (op === "exists") {
        passed = actual !== undefined && actual !== null;
      } else if (op === "not_exists") {
        passed = actual === undefined || actual === null;
      } else if (op === "equals") {
        passed = actual === assertion.expected || (assertion.type === "header" && String(actual) === String(assertion.expected));
      } else if (op === "not_equals") {
        passed = actual !== assertion.expected;
      } else if (op === "contains") {
        passed = typeof actual === "string"
          ? actual.includes(String(assertion.expected ?? ""))
          : Array.isArray(actual)
            ? actual.includes(assertion.expected)
            : false;
      } else if (op === "matches") {
        try {
          passed = typeof actual === "string" && new RegExp(String(assertion.expected ?? "")).test(actual);
        } catch {
          passed = false;
        }
      } else if (op === "greater_than") {
        passed = typeof actual === "number" && typeof assertion.expected === "number" && actual > assertion.expected;
      } else if (op === "less_than") {
        passed = typeof actual === "number" && typeof assertion.expected === "number" && actual < assertion.expected;
      }

      const message = passed
        ? op === "exists"
          ? "Value exists"
          : op === "not_exists"
            ? "Value does not exist"
            : `${op} check passed`
        : op === "exists"
          ? `No value found at ${assertion.path ?? "path"}`
          : op === "not_exists"
            ? `Expected ${assertion.path ?? "path"} to be absent, received ${JSON.stringify(actual)}`
            : `${op} check failed: expected ${JSON.stringify(assertion.expected)}, received ${JSON.stringify(actual)}`;

      return {
        id: assertion.id,
        name: assertion.name,
        passed,
        actual,
        expected: assertion.expected,
        message,
      };
    });
}
